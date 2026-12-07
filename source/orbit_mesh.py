"""Periodic landmark motion and silhouette-aware inverse maps for the turn."""

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image


TURN_START = 2.67
TURN_END = 4.14
WARP_SIZE = 96
MINIMUM = np.array((-.69, -.53), dtype=np.float64)
MAXIMUM = np.array((.69, .66), dtype=np.float64)

# Coordinates are normalized within each reference cel. Points mark the same
# facial, clothing and wing features across the four camera directions.
ANCHORS = np.array((
    (
        (.499,.115), (.498,.149), (.507,.174), (.499,.213),
        (.432,.239), (.563,.235), (.496,.279), (.516,.328),
        (.500,.410), (.499,.510), (.343,.374), (.657,.373),
        (.275,.453), (.721,.450), (.327,.172), (.674,.169),
        (.012,.381), (.983,.399), (.102,.507), (.889,.514),
        (.179,.600), (.839,.608), (.110,.743), (.875,.745),
        (.472,.670), (.517,.696), (.467,.843), (.481,.935),
        (.780,.087), (.872,.065), (.312,.875), (.742,.850),
    ),
    (
        (.528,.101), (.559,.142), (.574,.176), (.534,.212),
        (.505,.230), (.548,.244), (.558,.280), (.580,.352),
        (.577,.423), (.575,.535), (.519,.380), (.591,.414),
        (.544,.475), (.628,.486), (.420,.183), (.507,.214),
        (.319,.467), (.402,.346), (.379,.530), (.485,.475),
        (.340,.612), (.582,.625), (.293,.785), (.482,.740),
        (.560,.675), (.581,.697), (.537,.868), (.553,.942),
        (.376,.089), (.321,.103), (.367,.884), (.700,.891),
    ),
    (
        (.495,.107), (.500,.146), (.503,.179), (.505,.213),
        (.429,.248), (.576,.247), (.502,.283), (.503,.358),
        (.507,.416), (.512,.532), (.383,.392), (.616,.395),
        (.329,.482), (.672,.482), (.370,.172), (.632,.174),
        (.085,.423), (.913,.427), (.157,.545), (.836,.550),
        (.195,.629), (.814,.631), (.171,.802), (.830,.806),
        (.474,.697), (.522,.694), (.475,.863), (.514,.948),
        (.327,.073), (.245,.103), (.328,.895), (.713,.888),
    ),
    (
        (.355,.104), (.330,.141), (.319,.176), (.358,.209),
        (.335,.243), (.382,.234), (.350,.285), (.321,.350),
        (.318,.422), (.315,.539), (.286,.413), (.369,.384),
        (.263,.484), (.345,.478), (.403,.216), (.487,.186),
        (.485,.345), (.580,.479), (.416,.470), (.530,.537),
        (.307,.633), (.520,.625), (.449,.741), (.590,.789),
        (.302,.688), (.331,.700), (.331,.862), (.347,.943),
        (.527,.090), (.603,.109), (.516,.895), (.193,.897),
    ),
), dtype=np.float64)
IN_BETWEEN = np.array((
    (
        (.587,.115), (.633,.145), (.633,.178), (.588,.214),
        (.541,.239), (.672,.238), (.604,.282), (.640,.346),
        (.630,.412), (.617,.523), (.470,.384), (.744,.394),
        (.428,.482), (.814,.486), (.469,.170), (.702,.176),
        (.102,.445), (.941,.458), (.195,.571), (.883,.584),
        (.273,.625), (.854,.624), (.239,.818), (.892,.831),
        (.567,.688), (.641,.699), (.552,.864), (.592,.958),
        (.340,.088), (.313,.115), (.376,.906), (.841,.890),
    ),
    (
        (.545,.115), (.588,.146), (.585,.182), (.538,.215),
        (.462,.236), (.610,.235), (.532,.281), (.541,.351),
        (.541,.419), (.533,.520), (.431,.386), (.652,.393),
        (.369,.482), (.748,.479), (.420,.170), (.654,.177),
        (.083,.462), (.916,.478), (.178,.574), (.835,.590),
        (.192,.633), (.822,.634), (.164,.817), (.818,.833),
        (.505,.699), (.561,.701), (.502,.884), (.522,.963),
        (.338,.076), (.285,.109), (.312,.907), (.749,.891),
    ),
    (
        (.469,.115), (.405,.142), (.418,.181), (.477,.212),
        (.406,.234), (.534,.244), (.465,.282), (.449,.350),
        (.458,.417), (.465,.519), (.347,.395), (.587,.394),
        (.263,.484), (.637,.482), (.350,.168), (.600,.170),
        (.071,.467), (.912,.477), (.163,.576), (.813,.590),
        (.172,.631), (.803,.634), (.172,.827), (.808,.820),
        (.419,.699), (.478,.700), (.425,.876), (.487,.959),
        (.664,.080), (.711,.116), (.678,.907), (.257,.892),
    ),
    (
        (.407,.115), (.353,.145), (.353,.180), (.409,.219),
        (.320,.239), (.460,.243), (.388,.284), (.349,.347),
        (.365,.411), (.370,.521), (.243,.383), (.522,.393),
        (.185,.478), (.566,.485), (.302,.177), (.520,.166),
        (.064,.448), (.930,.469), (.126,.571), (.813,.577),
        (.148,.623), (.727,.626), (.122,.830), (.773,.825),
        (.348,.696), (.416,.688), (.442,.872), (.400,.957),
        (.628,.081), (.667,.120), (.641,.901), (.169,.894),
    ),
), dtype=np.float64)
LANDMARKS = np.stack((ANCHORS, IN_BETWEEN),axis=1).reshape(8, -1, 2)
PIVOTS = np.array(((.50,.411),(.630,.415),(.545,.415),(.541,.415),
                   (.507,.414),(.458,.415),(.365,.415),(.365,.415)))
ASPECTS = np.array((.748,.734,1.,.734,1.,.734,1.,.734))
BORDER = np.array(
    ((-.68,-.52),(0,-.52),(.68,-.52),(-.68,.07),(.68,.07),
     (-.68,.65),(0,.65),(.68,.65)),
    dtype=np.float64,
)


def phase(second: float) -> float:
    """Turn at a nearly constant speed, with eased angular acceleration at each end."""
    p = min(1.0, max(0.0, (second - TURN_START) / (TURN_END - TURN_START)))
    shoulder = .14
    if p < shoulder:
        u = p / shoulder
        progress = shoulder * (u**3 - .5*u**4)
    elif p > 1.0 - shoulder:
        u = (1.0-p) / shoulder
        progress = 1.0-shoulder-shoulder*(u**3-.5*u**4)
    else:
        progress = p - shoulder*.5
    return 8.0*progress/(1.0-shoulder)


def spline(previous, a, b, after, fraction):
    """Periodic Catmull-Rom positions with matching velocity at the view boundaries."""
    u = fraction
    return .5 * ((2*a) + (b-previous)*u + (2*previous-5*a+4*b-after)*u*u
                  + (-previous+3*a-3*b+after)*u*u*u)


def map_to_views(control, a, b, grid):
    """Evaluate a regularized inverse displacement field for both neighboring views."""
    width = .126
    distance = np.sum((control[:,None] - control[None,:])**2, axis=-1)
    kernel = np.exp(-distance / (2*width**2))
    values = np.column_stack((a-control,b-control))
    weights = np.linalg.solve(kernel + np.eye(len(control))*.19, values)
    distance = np.sum((grid[:,None] - control[None,:])**2, axis=-1)
    projected = np.tile(grid, (1,2)) + np.exp(-distance/(2*width**2)) @ weights
    return projected.astype("f4")

def distance_texture(context, file):
    """Return a normalized signed distance field for the cel's actual alpha edge."""
    with Image.open(file) as image:
        image = image.convert("RGBA")
        width, height = image.size
        coverage = np.array(image.getchannel("A"))
    binary = (coverage >= 126).astype("uint8")
    front = cv2.distanceTransform(binary, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    outside = cv2.distanceTransform(1-binary, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    signed = np.clip((front-outside) / height, -.085, .085).astype("f4")
    return context.texture((width,height), 1, signed.tobytes(), dtype="f4")


@dataclass
class TurnMesh:
    texture: object

    @classmethod
    def prepare(cls, context, asset_dir: Path, texture_type):
        shape = (WARP_SIZE,WARP_SIZE)
        mesh = cls(context.texture(shape, 4, dtype="f4"))
        mesh.texture.repeat_x = mesh.texture.repeat_y = False
        mesh.texture.filter = (texture_type.LINEAR,texture_type.LINEAR)
        axes = [np.linspace(lo,hi,WARP_SIZE) for lo,hi in zip(MINIMUM,MAXIMUM)]
        mesh.grid = np.column_stack([a.ravel() for a in np.meshgrid(*axes)])
        points = (LANDMARKS-PIVOTS[:,None,:]) * np.stack((ASPECTS,np.ones_like(ASPECTS)),axis=1)[:,None,:]
        mesh.views = [np.concatenate((view,BORDER)) for view in points]
        mesh.edges = []

        for index, file in enumerate(("pilot-hover.png", "pilot-turn.png", "pilot-intermediate.png")):
            field = distance_texture(context, asset_dir / file)
            field.filter = (texture_type.LINEAR,texture_type.LINEAR)
            field.repeat_x = field.repeat_y = False
            field.use((8,9,11)[index])
            mesh.edges.append(field)
        mesh.texture.use(10)
        return mesh

    def update(self, value):
        if not 0.0 < value < 8.0:
            return
        index = int(value)
        a, b = self.views[index], self.views[(index+1) % 8]
        target = spline(self.views[(index-1) % 8],a,b,self.views[(index+2) % 8],value-index)
        field = map_to_views(target,a,b,self.grid)
        self.texture.write(field.tobytes())
