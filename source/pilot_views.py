"""Project the painted turnaround onto depth meshes for a continuous camera move."""

import math

import cv2
import moderngl
import numpy as np
from PIL import Image

from avatar_volume import MIN, MAX, SIZE, reconstruct
from orbit_mesh import ASPECTS, BORDER, LANDMARKS, MAXIMUM, MINIMUM, PIVOTS, map_to_views



VERTEX = """
#version 330
uniform vec2 cameraSide;
in vec3 position;
in vec2 uv;
out vec2 imagePoint;
void main() {
    float x=dot(position.xz,cameraSide);
    float depth=dot(position.xz,vec2(-cameraSide.y,cameraSide.x));
    float fy=(position.y+.465)/1.095;
    gl_Position=vec4(x/.63,1.-2.*fy,-depth/.72,1.);
    imagePoint=uv;
}
"""

FRAGMENT = """
#version 330
uniform sampler2D paint;
in vec2 imagePoint;
out vec4 color;
void main() {
    vec4 raw=texture(paint,imagePoint);
    if(raw.a<.12) discard;
    color=raw;
}
"""


def _view_asset(index):
    if index==0:
        return "pilot-hover.png",0,1
    if index%2==1:
        return "pilot-intermediate.png",(index-1)//2,4
    return "pilot-turn.png",index//2-1,3


def _read_view(directory,index):
    file,column,columns=_view_asset(index)
    with Image.open(directory/file) as image:
        rgba=image.convert("RGBA")
        x0=round(image.width*column/columns)
        x1=round(image.width*(column+1)/columns)
        return rgba.crop((x0,0,x1,image.height))


def _index(values,lo,hi,size):
    return np.clip(np.round((values-lo)/(hi-lo)*(size-1)),0,size-1).astype("int32")


def _project_depth(volume, width, height, index):
    y,u=np.meshgrid(np.linspace(0,1,height),np.linspace(0,1,width),indexing="ij")
    facing=index*np.pi/4
    c,s=np.cos(facing),np.sin(facing)
    x=(u[0]-PIVOTS[index,0])*ASPECTS[index]
    heights=y[:,0]+(-PIVOTS[index,1])
    layers=np.linspace(.56,-.56,144,dtype="f4")
    xw=x[None]*c-layers[:,None]*s
    zw=x[None]*s+layers[:,None]*c
    ix=_index(xw,MIN[0],MAX[0],volume.shape[2])
    iy=_index(heights,MIN[1],MAX[1],volume.shape[1])
    iz=_index(zw,MIN[2],MAX[2],volume.shape[0])
    section=volume[iz[:,None,:],iy[None,:,None],ix[:,None,:]]
    hits=section>.0013
    known=np.any(hits,axis=0)
    front=layers[np.argmax(hits,axis=0)]
    if not known.any():
        raise ValueError(f"No projected surface for view {index}")

    # Extend depth to the fine illustrated edges that do not survive multi-view carving.
    labels=cv2.distanceTransformWithLabels(
        (~known).astype("uint8"),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL,
    )[1]
    samples=np.zeros(int(labels.max())+1,dtype="f4")
    samples[labels[known]]=front[known]
    full=samples[labels]
    full=cv2.GaussianBlur(full,(13,13),2.65)
    full=cv2.bilateralFilter(full,7,.065,2.4)
    return (u.astype("f4"),y.astype("f4"),x,heights,full)


def _mesh(directory, volume, context, shader, index):
    source=_read_view(directory,index)
    h=250
    w=round(h*ASPECTS[index])
    u,v,x,y,depth=_project_depth(volume,w,h,index)
    depth=depth*.69
    angle=index*np.pi/4
    c,s=math.cos(angle),math.sin(angle)
    xw=x[None]*c-depth*s
    zw=x[None]*s+depth*c
    yw=np.broadcast_to(y[:,None],depth.shape)
    vertices=np.dstack((xw,yw,zw,u,v)).reshape(-1,5).astype("f4")
    anchors=np.arange(w*h,dtype="uint32").reshape(h,w)[:-1,:-1].ravel()
    triangles=np.column_stack((anchors,anchors+w,anchors+1,anchors+1,anchors+w,anchors+w+1))
    vbo=context.buffer(vertices.tobytes())
    ibo=context.buffer(triangles.astype("uint32").tobytes())
    draw=context.vertex_array(shader,[(vbo,"3f 2f","position","uv")],index_buffer=ibo)
    paint=context.texture(source.size,4,source.tobytes())
    paint.repeat_x=paint.repeat_y=False
    paint.filter=(moderngl.LINEAR,moderngl.LINEAR)
    uv=LANDMARKS[index]
    xs=np.round(uv[:,0]*(w-1)).astype("int32")
    ys=np.round(uv[:,1]*(h-1)).astype("int32")
    guides=np.column_stack((xw[ys,xs],yw[ys,xs],zw[ys,xs]))
    return (draw,paint,vbo,ibo,guides)


def _reproject(points, direction):
    return np.column_stack((points[:,0]*direction[0]+points[:,2]*direction[1],points[:,1]))


class PilotViews:
    def __init__(self, context, directory):
        self.context=context
        self.shader=context.program(vertex_shader=VERTEX,fragment_shader=FRAGMENT)
        solid=reconstruct(directory)
        self.views=[_mesh(directory,solid,context,self.shader,i) for i in range(8)]
        self.body=context.texture3d(SIZE,1,solid.astype("f4").tobytes(),dtype="f4")
        self.body.repeat_x=self.body.repeat_y=self.body.repeat_z=False
        self.body.filter=(moderngl.LINEAR,moderngl.LINEAR)
        self.body.use(11)
        size=(1180,1024)
        self.color=[context.texture(size,4) for _ in range(2)]
        step=88
        axes=[np.linspace(lo,hi,step) for lo,hi in zip(MINIMUM,MAXIMUM)]
        self.grid=np.column_stack([v.ravel() for v in np.meshgrid(*axes)])
        self.gauges=context.texture((step,step),4,dtype="f4")
        self.gauges.repeat_x=self.gauges.repeat_y=False
        self.gauges.filter=(moderngl.LINEAR,moderngl.LINEAR)
        self.gauges.use(10)
        depth=context.depth_renderbuffer(size)
        self.framebuffer=[context.framebuffer(color_attachments=[color],depth_attachment=depth)
                          for color in self.color]
        for i,color in enumerate(self.color,8):
            color.repeat_x=color.repeat_y=False
            color.filter=(moderngl.LINEAR,moderngl.LINEAR)
            color.use(i)

    def update(self, phase):
        a=int(phase)%8
        az=phase*np.pi/4
        self.context.enable(moderngl.DEPTH_TEST)
        direction=(math.cos(az),math.sin(az))
        self.shader["cameraSide"]=direction
        left=np.vstack((_reproject(self.views[a][4],direction),BORDER))
        right=np.vstack((_reproject(self.views[(a+1)%8][4],direction),BORDER))
        fraction=phase-int(phase)
        anchor=left+(right-left)*fraction
        field=map_to_views(anchor,left,right,self.grid)
        self.gauges.write(field.tobytes())
        self.shader["paint"]=12
        for framebuffer,index in zip(self.framebuffer,(a,(a+1)%8)):
            framebuffer.use()
            framebuffer.clear(0,0,0,0,depth=1.0)
            draw,paint,*_=self.views[index]
            paint.use(12)
            draw.render()
        self.context.disable(moderngl.DEPTH_TEST)
