"""Reconstruct a single continuous pilot volume from the original turnaround art."""

from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from orbit_mesh import ASPECTS, PIVOTS


SIZE = (160,176,160)
MIN = (-.57,-.46,-.57)
MAX = (.57,.62,.57)


def _cel(directory, index):
    if index == 0:
        file = "pilot-hover.png"
        column, columns = 0, 1
    elif index % 2:
        file = "pilot-intermediate.png"
        column, columns = (index-1)//2, 4
    else:
        file = "pilot-turn.png"
        column, columns = index//2-1, 3

    with Image.open(directory / file) as image:
        a = image.getchannel("A")
        width, height = image.size
        section = a.crop((round(width*column/columns), 0,
                          round(width*(column+1)/columns), height))
        return np.array(section)


def _silhouette(alpha):
    mask = (alpha >= 112).astype("uint8")
    interior = cv2.distanceTransform(mask, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    exterior = cv2.distanceTransform(1-mask, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    return (interior-exterior) / alpha.shape[0]


def _projection(x, z, y, image, index):
    angle = index * np.pi/4
    horizontal = (x*np.cos(angle) + z*np.sin(angle))/ASPECTS[index]
    u = horizontal + PIVOTS[index, 0]
    v = y + PIVOTS[index, 1]
    h, w = image.shape
    xi = np.clip(u * (w-1), 0, w-1)
    yi = np.clip(v * (h-1), 0, h-1)
    x0 = xi.astype("int32")
    y0 = yi.astype("int32")
    x1, y1 = np.minimum(x0+1,w-1), np.minimum(y0+1,h-1)
    dx, dy = xi-x0, yi-y0
    return (x0, x1, y0, y1, dx, dy)


def _capsules(values, axes, points, radii):
    """Union a tapered 3D limb or accessory into the surface."""
    xv, yv, zv = axes
    for a,b,ra,rb in zip(points,points[1:],radii,radii[1:]):
        a,b = np.array(a,dtype="f4"),np.array(b,dtype="f4")
        margin = max(ra,rb)+.012
        lower,upper = np.minimum(a,b)-margin,np.maximum(a,b)+margin
        x,y,z = [slice(int(np.searchsorted(axis,lo)),int(np.searchsorted(axis,hi,"right")))
                 for axis,lo,hi in zip(axes,lower,upper)]
        qx = xv[x][None,None,:]-a[0]
        qy = yv[y][None,:,None]-a[1]
        qz = zv[z][:,None,None]-a[2]
        dx,dy,dz = b-a
        u = np.clip((qx*dx+qy*dy+qz*dz)/(dx*dx+dy*dy+dz*dz),0,1)
        d = (ra+(rb-ra)*u) - np.sqrt((qx-dx*u)**2+(qy-dy*u)**2+(qz-dz*u)**2)
        block = values[z,y,x]
        np.maximum(block,d,out=block)


def _keep_connected(volume):
    """Remove disconnected mask intersections before adding fine geometry."""
    solid = volume>0.
    labels = np.zeros_like(solid,dtype="int32")
    parent = [0]
    sizes = [0]

    def root(n):
        while parent[n]!=n:
            parent[n]=parent[parent[n]]
            n=parent[n]
        return n

    for z, section in enumerate(solid):
        n, local, stats, _ = cv2.connectedComponentsWithStats(section.astype("uint8"),8)
        offset=len(parent)-1
        parent.extend(range(offset+1,offset+n))
        sizes.extend(stats[1:,cv2.CC_STAT_AREA].tolist())
        labels[z]=np.where(local>0,local+offset,0)
        if z>0:
            previous=labels[z-1]
            current=labels[z]
            both=(previous!=0)&(current!=0)
            pairs=np.unique(np.column_stack((previous[both],current[both])),axis=0)
            for a,b in pairs:
                left,right=root(a),root(b)
                if left!=right:
                    parent[right]=left
                    sizes[left]+=sizes[right]
    if len(parent)<2:
        return
    main=max(range(1,len(parent)),key=lambda n:sizes[n] if parent[n]==n else 0)
    keep=np.array([root(n)==main for n in range(len(parent))])
    volume[solid & ~keep[labels]]=-.0038


def _restore_details(values, axes):
    for side in (-1,1):
        horn=[(side*.046,-.307,-.008),(side*.071,-.334,-.021),
              (side*.091,-.378,-.037),(side*.080,-.414,-.057)]
        _capsules(values,axes,horn,[.019,.015,.008,.0018])

    braid=[(.038,-.247,-.015),(.097,-.262,-.060),(.151,-.327,-.121),
           (.199,-.366,-.182),(.244,-.385,-.227),(.277,-.381,-.258),
           (.301,-.352,-.272),(.302,-.326,-.259),(.280,-.336,-.238)]
    _capsules(values,axes,braid,[.014,.016,.015,.013,.012,.010,.008,.006,.003])
    tail=[(.004,.126,-.061),(-.079,.246,-.127),(-.139,.365,-.176),
          (-.153,.464,-.142),(-.092,.511,-.076),(.005,.519,.002),
          (.105,.483,.064),(.188,.453,.143),(.227,.459,.171)]
    _capsules(values,axes,tail,[.027,.023,.020,.017,.014,.011,.008,.005,.0028])

    left=[(-.036,.260,.016),(-.050,.379,.036),(-.042,.458,.046),(-.028,.493,.058)]
    right=[(.038,.278,-.029),(.037,.397,-.025),(.009,.504,-.030),(.012,.542,-.004)]
    _capsules(values,axes,left,[.032,.023,.014,.005])
    _capsules(values,axes,right,[.034,.024,.016,.005])

def reconstruct(directory: Path):
    nx, ny, nz = SIZE
    xv = np.linspace(MIN[0],MAX[0],nx,dtype="f4")
    yv = np.linspace(MIN[1],MAX[1],ny,dtype="f4")
    zv = np.linspace(MIN[2],MAX[2],nz,dtype="f4")
    x, z = np.meshgrid(xv,zv)
    casts = [_silhouette(_cel(directory,index)) for index in range(8)]
    sides = [_projection(x,z,yv,cast,index) for index,cast in enumerate(casts)]
    volume = np.empty((nz,ny,nx),dtype="f4")
    candidates = np.empty((8,nz,nx),dtype="f4")
    for row in range(ny):
        for i, cast in enumerate(casts):
            x0,x1,y0,y1,dx,dy = sides[i]
            upper = cast[y0[row],x0]*(1-dx)+cast[y0[row],x1]*dx
            lower = cast[y1[row],x0]*(1-dx)+cast[y1[row],x1]*dx
            candidates[i] = upper*(1-dy[row])+lower*dy[row]
        ranked = np.partition(candidates,2,axis=0)
        volume[:,row,:] = .18*ranked[0]+.49*ranked[1]+.33*ranked[2]

    # Smooth the intersecting masks into one surface without adding shape changes over time.
    kernel=np.ones((3,3),dtype="uint8")
    for plane in volume:
        closed=cv2.morphologyEx(plane,cv2.MORPH_CLOSE,kernel)
        plane[:]=cv2.GaussianBlur(closed,(5,5),.92)
    for row in range(ny):
        volume[:,row,:]=cv2.GaussianBlur(volume[:,row,:],(5,5),.86)
    _keep_connected(volume)
    _restore_details(volume,(xv,yv,zv))
    return np.clip(volume,-.12,.12).astype("f4")
