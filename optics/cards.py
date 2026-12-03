"""Free Thorlabs laser viewing cards. Local origin: front sensing strip.
Dimensions and nominal 4 g mass follow the CAD drawings. +Y points into
the card, +Z towards the lanyard slot, +X right when viewing the front.
"""
from math import cos, sin, pi
import numpy as np
from scipy.spatial import Delaunay
from scipy.spatial.transform import Rotation
from drivers import park, obstruction

FACE = (90, 0, 0)
W, H, A = 53.3, 86.4, 30.5
CORNER, COATING, BACK = 2.5, .3, 1.1
SLOT = (13.6, 3.2, H-A/2-5)  # width, height, center Z
CARDS = {
    "vrc3": ("UV / VIS", [[300,540]], 580, "#f5f1d4", "#ffcc35"),
    "vrc2": ("VIS / NIR", [[400,640],[800,1700]], 650, "#ed716b", "#ff3928"),
    "vrc7": ("NIR", [[700,1400]], 645, "#ffa934", "#ff4928")
}


def arc(x,z,r,start,end):
    return [(x+r*cos(a),z+r*sin(a)) for a in np.linspace(start*pi,end*pi,13)]


def sheet(b,outer,hole,y0,y1,mat):
    # Concentric flat skins with separate wall normals for crisp laminated
    # edges. All slot vertices lie in a convex hole: omit its interior.
    pts=outer+hole
    n=len(pts)
    verts=[(x,y,z) for y in (y0,y1) for x,z in pts]
    faces=[]
    for i,j,k in Delaunay(pts).simplices:
        if min(i,j,k)<len(outer):
            faces.extend(((i,j,k),(k+n,j+n,i+n)))
    for boundary in [outer,hole[::-1]]:
        for a,c in zip(boundary,boundary[1:]+boundary[:1]):
            i=len(verts)
            verts.extend([(x,y,z) for x,z in (a,c) for y in (y0,y1)])
            faces.extend(((i,i+1,i+2),(i+2,i+1,i+3)))
    b.mesh(verts,faces,mat)


def card(b):
    half=W/2
    lo,edge,hi=-A/2,A/2,H-A/2
    r=CORNER
    sw,sh,sz=SLOT
    bottom=arc(-half+r,lo+r,r,1,1.5)+arc(half-r,lo+r,r,1.5,2)
    top=arc(half-r,hi-r,r,0,.5)+arc(-half+r,hi-r,r,.5,1)
    slot=arc((sw-sh)/2,sz,sh/2,-.5,.5)+arc((sh-sw)/2,sz,sh/2,.5,1.5)
    sheet(b,bottom+top,slot,COATING,BACK,"plastic")
    sheet(b,bottom+[(half,edge),(-half,edge)],[],0,COATING,b.c["pad"])

    # Solid grip, rounded outside corners and open lanyard slot. The
    # convex contact pieces approximate the slot ends as square.
    def solid(x,w,z0,z1,y):
        b.contact("box",(x,(y+BACK)/2,(z0+z1)/2),(w,BACK-y,z1-z0))
    def end(z,inward,y):
        solid(0,W-2*r,z+min(0,inward*r),z+max(0,inward*r),y)
        for sign in (-1,1):
            b.contact("cylinder",(sign*(half-r),(y+BACK)/2,z+inward*r),(r,BACK-y),FACE)
    solid(0,W,lo+r,edge,0)
    end(lo,1,0)
    solid(0,W,edge,sz-sh/2,COATING)
    for sign in (-1,1):
        solid(sign*(W+sw)/4,(W-sw)/2,sz-sh/2,sz+sh/2,COATING)
    solid(0,W,sz+sh/2,hi-r,COATING)
    end(hi,-1,COATING)
    # Approximate PVC + phosphor layers at uniform density.
    fraction=A*COATING/(H*(BACK-COATING)+A*COATING)
    center=(1-fraction)*(hi+lo)/2
    var=fraction*(A*A/12+center**2)+(1-fraction)*(H*H/12+((hi+lo)/2-center)**2)
    mass=.004
    b.rec["free"]=dict(rack="cards.root",mass=mass,
        center=[0,(BACK+COATING-fraction*BACK)/2,center],
        inertia=[mass*1e-6*a for a in (var,var+W*W/12,W*W/12+BACK*BACK/12)])
    b.site()

    for sign in (-1,1):
        x,z=sign*(half-6.5),lo+6.5
        for radius in (3.6,.75):
            b.ring((x,-.025,z),radius+.06,radius-.06,.025,"plastic",FACE)
        for side in (-1,1):
            b.box((x+side*3.625,-.025,z),(5.75,.025,.12),"plastic")
            b.box((x,-.025,z+side*3.625),(.12,.025,5.75),"plastic")
    def print_(text,x,down,w,h,color="#f5f5f5"):
        b.label(text,(x,COATING-.08,hi-down),w,h,FACE,color)
    print_("THOR",-10.4,13.4,24.2,11,"#f51b26")
    print_("LABS",11.3,13.4,21.2,11)
    b.box((0,COATING-.04,hi-17.6),(43,.04,.42),"#ed1b23")
    print_("Detector Card",-9.4,21.8,24.6,4.3)
    b.box((-20,COATING-.05,hi-26.6),(2.4,.05,2.4),b.c["pad"])
    key=b.c["id"].upper()
    for i,(mn,mx) in enumerate(b.c["bands"]):
        prefix=key+": " if i==0 else ""
        print_(f"{prefix}{mn} - {mx} nm",-.8 if i==0 else 4,26.7+3.4*i,
               33 if i==0 else 22,3.6)
    print_("Always take appropriate safety",-5.2,43,33,2.6)
    print_("precautions when working with lasers",-1.8,46.5,40,2.6)
    b.box((0,BACK+.025,edge-1),(W,.025,.15),"rubber")
    b.label("THORLABS   "+key,(16,BACK+.08,42),39,4.8,(90,-90,180))


def rack(bench):
    # Behind the Montana driver tray, clear of the braided pressure lines;
    # in front of the large InSight chassis on the other benches.
    x,y=(640,395) if bench.id=="montana" else (970,25)
    group="Laser viewing cards"
    b=bench.add(dict(id="cards",kind="card_rack",title="Viewing card stand",
                     group=group,pos=[x,y,0],height=0,yaw=0))
    b.box((0,0,2.5),(184,23,5),"anodized",bevel=1.2,hit=True)
    for side in (-1,1):
        b.box((0,side*4.6,6.6),(182,6.8,3.2),"plastic",bevel=.6,hit=True)
    for dx in (-90,-30,30,90):
        b.box((dx,0,9),(3.3,16,8),"anodized",bevel=.6,hit=True)
    for i,(id,(name,bands,peak,pad,glow)) in enumerate(CARDS.items()):
        dx=(i-1)*60
        z=A/2+5.15
        b.label(id.upper(),(dx,-11.56,2.45),14.6,3.8,FACE)
        card(bench.add(dict(id=id,kind="card",title=f"Thorlabs {id.upper()} · {name}",
            group=group,pos=[x+dx,y-BACK/2,z],height=z,yaw=0,
            rectangle=[W,A],length=H,corner=CORNER,coating=COATING,depth=BACK,slot=SLOT,
            pad=pad,glow=glow,bands=bands,emission=peak)))


def place(lab,tool,segment,fraction=.5,*,uv=(0,0),roll=0,reverse=False):
    """Unpark at a point along a traced segment, rejecting intersecting poses.

    uv (mm) is the desired spot on the front plane. Roll is in degrees
    around the inward normal. The free joint remains subject to gravity;
    a robot must support the card once physics advances. Use park(lab,tool)
    to return it to its stand.
    """
    if tool not in CARDS:raise ValueError("Unknown viewing card: "+tool)
    a,b=np.asarray(segment["a"]),np.asarray(segment["b"])
    u,v=uv
    length=np.linalg.norm(b-a)
    if not 0<=fraction<=1 or length<1e-6 or not np.isfinite([length,u,v,roll]).all():
        raise ValueError("Invalid card position or segment")
    y=(a-b if reverse else b-a)/length
    x=np.cross(y,[0,-1,0] if abs(y[2])>.99 else [0,0,1])
    x/=np.linalg.norm(x)
    R=Rotation.from_matrix(np.column_stack([x,y,np.cross(x,y)]))
    R=R*Rotation.from_euler('y',roll,degrees=True)
    p=a+fraction*(b-a)-R.apply([u,0,v])
    j=lab.data.joint(tool+".pose")
    weld=lab.model.equality(tool+".park").id
    active=lab.data.eq_active
    old=j.qpos.copy(),j.qvel.copy(),active[weld]
    j.qpos[:3]=.001*p
    j.qpos[3:]=np.roll(R.as_quat(),1)
    j.qvel[:]=0
    active[weld]=False
    lab.forward()
    if blocked:=obstruction(lab,tool):
        j.qpos[:],j.qvel[:],active[weld]=old
        lab.forward()
        raise ValueError(tool+" obstructed by "+blocked)
    return j
