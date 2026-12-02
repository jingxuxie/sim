"""One-inch optomechanics. All parts are original geometry in mm.

References are Thorlabs' *CAD PDF* and product photographs (URLs below).
These are families matching the bench photos, not verified serial/model numbers.
Use +Y for the optical face; XZ angle is measured from X toward Z.
"""
from functools import lru_cache
from math import asin, atan2, cos, degrees, hypot, pi, radians, sin, sqrt

O = (0, 0, 0)
FACE = (-90, 0, 0)             # cylinder +Z points along +Y
FRONT = (90, 0, 180)           # text faces +Y, +Z up
BACK = (90, 0, 0)             # text faces -Y, +Z up
TRUE_BLACK = "#08090b"

# Manufacturer drawings consulted. Landing pages include product photographs.
DRAWINGS = {
    "PH2E": "p/ph/ph2/ph2e/6555-e0w", "PH3E": "p/ph/ph3/ph3e/6556-e0w",
    "TR2": "t/tr/tr2/tr2/0335-e0w", "CF125": "c/cf/cf1/cf125/cf125-e0w",
    "KM100": "k/km/km1/km100/6628-e0w", "BB1-E02": "b/bb/bb1/bb1-e02/3541-e0w",
    "ID25": "i/id/id2/id25/0154-e0w", "TRF90": "t/tr/trf/trf90/12129-e0w",
    "FM90": "f/fm/fm9/fm90/6597-e0w", "LB1": "l/lb/lb1/lb1/0179-e0w",
    "LMR1": "l/lm/lmr/lmr1/0001-e0w", "CP02": "c/cp/cp0/cp02/0774-e0w",
    "MT1": "m/mt/mt1/mt1/3061-e0w", "P50K": "p/p5/p50/p50k/ttn236915-e0w",
    "LB1676-A": "l/lb/lb1/lb1676-a/4641-e0w", "BSW10": "b/bs/bsw/bsw10/8673-e0w",
    "RSP1": "r/rs/rsp/rsp1/0131-e0w", "WPH10E-633": "w/wp/wph/wph10e-633/ctn002062-e0w",
    "WPQ10E-633": "w/wp/wpq/wpq10e-633/ctn001522-e0w",
    "NDC-50C-4M": "n/nd/ndc/ndc-50c-4m/10656-e0w",
    "FW1A": "f/fw/fw1/fw1a/0186-e0w", "MC1F10": "m/mc/mc1/mc1f10/2597-e0w",
}
SOURCES = {k: ("https://www.thorlabs.com/item/" + k,
               "https://media.thorlabs.com/globalassets/items/" + pdf + ".pdf")
           for k, pdf in DRAWINGS.items()}


def mesh(vertices, faces):
    return ["mesh", [[round(a, 5) for a in v] for v in vertices], faces]


def radial(r, phi):
    a = radians(phi)
    return r*cos(a), r*sin(a)


def rim(r, phi, y=0):
    x, z = radial(r, phi)
    return x, y, z


def strip(pairs, width, loop=False):
    """Extrude a ribbon in XY. Its interior lies to the left of its first edge."""
    v, f = [], []
    for (ax,ay),(bx,by) in pairs:
        v.extend([(ax,ay,-width/2),(ax,ay,width/2),(bx,by,width/2),(bx,by,-width/2)])
    for k in range(0,len(v) if loop else len(v)-4,4):
        end=(k+4)%len(v)
        for i in range(4):
            j=(i+1)%4
            f.extend([[k+i,end+i,end+j],[k+i,end+j,k+j]])
    if not loop:
        e=len(v)-4
        f.extend([[0,1,2],[0,2,3],[e,e+2,e+1],[e,e+3,e+2]])
    return mesh(v,f)


@lru_cache(None)
def sector(outer, inner, lo, hi, thickness, segments=12):
    pairs=[]
    for j in range(segments+1):
        angle=lo+(hi-lo)*j/segments
        pairs.append((radial(outer,angle),radial(inner,angle)))
    return strip(pairs,thickness)


def socket(b, pos, r=3.5, rot=O, mat="steel", depth=None):
    """Chamfered lip and dark hexagonal socket, origin at outer surface."""
    from bench import q
    w,x,y,z=q(rot)
    axis=(2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y))
    def loc(depth):
        return tuple(a-depth*d for a,d in zip(pos,axis))
    d=depth or r*.29
    b.cyl(loc(d*.5),r,d,mat,rot,n=16,r2=r*.93)
    b.cyl(loc(-.016),r*.52,.04,TRUE_BLACK,rot,n=6)


@lru_cache(None)
def grip(r, width, count):
    pairs=[]
    for i in range(2*count):
        a=180*i/count
        pairs.append((radial(r-i%2*.23,a),radial(r-.3,a)))
    return strip(pairs,width,True)


def thumb(b, pos, rot, r, width):
    # Knurled knob body plus a recessed driver socket and angular index.
    b.cyl(pos,r-.15,width,"black",rot,n=40)
    b.part(grip(r,width-.85,34),pos,rot,"anodized")
    b.contact("cyl",pos,[r,width],rot)
    face=b.child(b.id.rsplit('.',1)[-1]+"Cap",pos,rot)
    face.ring((0,0,width/2),r-.28,2.35,.34,"black",n=32)
    face.cyl((0,0,width/2+.03),2.31,.08,TRUE_BLACK,n=6)
    face.label("THORLABS",(0,3.67,width/2+.22),9.1,1.55)
    face.cyl((0,-.79*r,width/2+.19),.54,.10,"white",n=10)


@lru_cache(None)
def fork_half(top,side):
    """Stepped pedestal recess and open, counterbored CF125 slot."""
    bite=13.05 if top else 16.25
    slot=7.32 if top else 3.32
    cap=11.5
    first,last=27.55,59.05
    samples=sorted(set([-3.8,0,15,19,24,34,43,50,56,last,69.6] +
                       [bite*sin(i*pi/16) for i in range(9)] +
                       [first-slot*cos(i*pi/12) for i in range(7)] +
                       [last+slot*sin(i*pi/12) for i in range(7)] +
                       [58.2+cap*sin(i*pi/16) for i in range(1,8)]))
    pairs=[]
    for x in samples:
        jaw=sqrt(max(0,bite*bite-min(x,bite)**2)) if x>=0 else bite
        clear=sqrt(max(0,slot*slot-max(0,first-x,x-last)**2))
        outer=11+7.15*max(0,1-max(x,0)/42)**1.45+.5*max(0,(x-42)/16.2)
        if x>58.2:
            outer=sqrt(cap*cap-(x-58.2)**2)
        inner=max(jaw,clear)
        lo,hi=(inner,outer) if side>0 else (-outer,-inner)
        pairs.append(((x,lo),(x,hi)))
    return strip(pairs,7 if top else 4.7)


def grid(c,x,y):
    """Offsets from the pedestal to real taps on the 25 mm table grid."""
    a=radians(c.get("yaw",0))
    gx,gy=c.get("grid",(0,0))
    dx=gx-x*cos(a)+y*sin(a)
    dy=gy-y*cos(a)-x*sin(a)
    dx-=25*round(dx/25)
    dy-=25*round(dy/25)
    for i in range(-3,4):
        for j in range(-3,4):
            X,Y=dx+25*i,dy+25*j
            yield X*cos(a)+Y*sin(a),Y*cos(a)-X*sin(a)


def fork(b,c,x,y,h):
    u,v=radial(1,c.get("baseAngle",0 if c.get("sign",1)>0 else 180))
    holes=[(i,j,hypot(i,j)) for i,j in grid(c,x,y) if 27.54<=hypot(i,j)<=59.06]
    i,j,d=max(holes,key=lambda p:(p[0]*u+p[1]*v)/p[2]-.00005*abs(p[2]-44))
    angle=degrees(atan2(j,i))
    c["clampAngle"]=angle
    anchor=b.child("fork",(x,y,h),(0,0,angle))
    for top in (False,True):
        for side in (-1,1):
            anchor.part(fork_half(top,side),(0,0,8.2 if top else 2.35),O,"steel")
    anchor.contact("box",(39,0,5.9),(44,22,11.6))
    anchor.contact("cyl",(58.2,0,5.9),(11.5,11.6))
    anchor.contact("box",(7,0,5.9),(20,32,11.6))
    anchor.cyl((d,0,3.4),2.93,6.8,"steel",n=12)
    anchor.cyl((d,0,5.4),6.55,1.4,"silver",n=24)
    socket(anchor,(d,0,12.1),5,mat="black",depth=6)
    anchor.label("CF125",(68.1,0,11.76),6.7,1.45,(0,0,90),color="#27272b")


def stage_mount(b,c,x,y,h,axis):
    """Crossed-roller carriage with powered translation and side actuator."""
    sign=c.get('sign',1)
    travel=10 if axis=="y" else 5
    # The plate can be fixed on the grid independently of the carriage angle.
    plate=b.child("base",(x,y,h))
    plate.box((0,0,2.5),(89,59,5),"black",hit=True,bevel=1)
    # Countersunk heads. Depending on grid phase one or both sit under the
    # carriage rather than overhanging the adapter or missing a table tap.
    holes=[(i,j) for i,j in grid(c,x,y) if abs(i)<39.8 and abs(j)<24.6]
    for side in [-1,1]:
        i,j=max(holes,key=lambda p:p[0]*side-.015*abs(p[1]))
        socket(plate,(i,j,5.016),4.55,mat="steel")
    rot=(0,0,90 if axis=="x" else 0)
    case=plate.child("rail",rot=rot)
    case.box((0,0,10),(48,54,10),"anodized",hit=True,bevel=.65)
    for side in [-1,1]:
        case.box((side*19.3,0,15.55),(3.4,52,1.2),"silver",bevel=.25)
        case.cyl((side*19.3,0,16),.74,50,"steel",FACE,n=10)
        for j in [-21,21]:
            socket(case,(side*15.0,j,15.12),1.85,mat="black")
    plate.box((32*sign,0,13.6),(13.3,44,16.7),"black",hit=True,bevel=.8)
    plate.label("Z8   |   12 V",(32*sign,0,22.06),29,4.2,(0,0,90))
    plate.cyl((32*sign,25,14),4,6,"steel",FACE,hit=True,n=20)
    plate.cyl((32*sign,28.3,14),3.2,.8,"rubber",FACE,n=16)
    carriage=b.child("carriage").joint("stage",(axis=="x",axis=="y",0),-travel,travel,
                      kind="slide",mass=.13,step=.05,title="Axial travel" if axis=="y" else "Cross slide")
    carriage.box((x,y,h+20.9),(48,40,8.2),"black",rot,hit=True,bevel=.8)
    for i in [-16,16]:
        for j in [-16,16]:
            socket(carriage,(x+i,y+j,h+25.04),2.15)
    return carriage


def lock(b,pos,sign,locked=False):
    knob=b.child("thumb",pos)
    if not locked:
        knob.joint("screw",(sign,0,0),0,180,title="Post lock · loosen ≥60°",mass=.009,step=5)
    knob.cyl((-4*sign,0,0),3,9,"steel",(0,90,0),n=16)
    thumb(knob,O,(0,90*sign,0),7.45,7.9)


def post(b,c,pos=(0,0,-25.4),*,stage=None,locked=False):
    """Return a child at the nominal origin, carried on a lockable TR post."""
    x,y,end=pos
    h=-c["height"]
    if stage:
        b=stage_mount(b,c,x,y,h,stage)
        h+=25
    else:
        fork(b,c,x,y,h)
    if end-h>145:
        # Rigid 1-inch riser below the holder for the elevated return rail.
        span=25*round((end-h-103)/25)
        b.cyl((x,y,h+2.35),15.875,4.7,"steel",hit=True,n=24)
        b.cyl((x,y,h+(span+4.7)/2),12.7,span-4.7,"steel",hit=True,n=32)
        b.cyl((x,y,h+span-3),15.8,6,"anodized",hit=True,n=24)
        h+=span
    length=end-h
    H=max((s for s in (30.1,42.8,55.5,80.9,106.3) if s<=length-13),default=length-12)
    H=max(H,length-40)
    top=h+H
    b.cyl((x,y,h+2.35),15.875,4.7,"steel",hit=True,n=24)
    b.cyl((x,y,h+(H+1.55)/2),12.5,H-7.85,"anodized",hit=True,n=32)
    b.cyl((x,y,top-1.575),12.5,3.15,"black",n=32,r2=10.75,hit=True)
    b.ring((x,y,top+.035),7.1,6.35,.13,"rubber",n=24)
    sign=c.get("sign",1)
    lock(b,(x+19.4*sign,y,top-12.7),sign,locked)
    shaft=b.child("post")
    if not locked:
        shaft.joint("height",(0,0,1),-10,10,kind="slide",lock="screw",
                    step=.1,title="Post height",mass=.095)
    inserted=min(H-16,34)
    shaft.cyl((x,y,(end+top-inserted)/2),6.35,end-top+inserted,"steel",n=28)
    # No artificial contacts hidden inside the bonded sleeve.
    shaft.contact("cyl",(x,y,(end+top-10)/2),(6.35,end-top+10))
    for side in [-1,1]:
        shaft.cyl((x,y+side*6.23,end-9),1.54,.35,TRUE_BLACK,FACE,n=16)
    return shaft


def periscope(b,c):
    """The tilt heads share a vertical column beside, never in, the light path."""
    s=c["periscope"]
    y,z=radial(-16.55,c["pitch"])
    collar=b.child("clasp").joint("height",(0,0,1),-10,10,kind="slide",
                                 title="Lift clamp",mass=.19,lock="screw",step=.10)
    collar.ring((65*s,0,z),19.5,13.16,21.6,"black",hit=True)
    collar.box((46.5*s,y*.5,z),(10.2,27.5,21),"black",hit=True,bevel=1)
    collar.cyl((34*s,y,z),5.45,17.7,"steel",(0,90,0),hit=True,n=24)
    collar.cyl((27*s,y,z),6.4,3.1,"black",(0,90,0),n=24)
    socket(collar,(46*s,y,z+10.55),3.1)
    lock(collar,(91*s,0,z),s)
    return collar.child("angled",rot=(c["pitch"],0,0))


def mirror(b,c):
    """KM100: two 1/4-80 screw leads and a ball-seat pivot, 1.50 in spacing."""
    s=c.get("periscope",-1)
    if c.get("periscope"):
        b=periscope(b,c)
    else:
        b=post(b,c,(0,-16.55,-25.4))
    a=19.05*s
    tilt=degrees(.3175/38.1)/360
    pivot=(a,-9.70,-19.05)
    tip=b.child("seat",pivot).joint("pitch",(1,0,0),None,None,
                                    follow=("tip",-tilt),mass=.004)
    tip=tip.child("tipBody").joint("yaw",(0,0,1),None,None,
                                    follow=("tilt",-s*tilt),mass=.048)
    plate=tip.child("plate",tuple(-v for v in pivot))
    # The L at the rear leaves access to the clear aperture.
    for frame,depth,t in [(b,-16.55,10.2),(plate,-3.75,8.4)]:
        frame.box((0,depth,-19.05),(50.8,t,12.7),"anodized",hit=True,bevel=1.6)
        frame.box((a,depth,5.70),(12.7,t,39.4),"anodized",hit=True,bevel=1.65)
    b.cyl(pivot,3.55,5.6,"steel",FACE,n=18)
    socket(plate,(a,.56,-19.05),3.8,FACE)
    # The front carrier holds the 1-inch optic by a nylon-tipped setscrew.
    plate.ring((0,-3.4,0),15.6,12.7,7.7,"anodized",FACE,n=48)
    plate.ring((0,-7.5,0),15.32,12.1,1.35,"black",FACE,n=40)
    plate.cyl((0,-3.18,0),12.69,6.3,"darkglass",FACE,n=48)
    plate.cyl((0,-.06,0),12.45,.12,"mirror",FACE,n=48)
    plate.contact("cyl",(0,-3.75,0),(15.6,8.4),FACE)
    socket(plate,(-s*11.1,-3.75,11.1),1.9,(0,-s*45,0))
    plate.site(radius=12.1)
    for name,x,z,txt in (("tip",a,19.05,"Vertical adjuster"),("tilt",-a,-19.05,"Horizontal adjuster")):
        b.ring((x,-21.75,z),4.65,3.2,2.2,"brass",FACE,n=24)
        # The return springs sit between stationary and floating frame plates.
        sx,sz=(x,z-11) if name=="tip" else (x+s*11,z)
        b.cyl((sx,-10.6,sz),2.18,7.2,"black",FACE,n=12)
        for yy in (-11.28,-10.34,-9.40,-8.46):
            b.cyl((sx,yy,sz),2.33,.44,"steel",FACE,n=12)
        b.cyl((sx,-21.79,sz),2.06,.59,TRUE_BLACK,FACE,n=16)
        b.box((sx,-22.1,sz),(.66,.72,7.2) if name=="tip" else (7.2,.72,.66),"silver")
        drive=b.child(name+"Lead",(x,-35.1,z))
        drive.joint(name+"_lead",(0,1,0),None,None,kind="slide",mass=.003,
                    follow=(name,.3175/360))
        screw=drive.child(name+"Screw").joint(name,(0,1,0),-2880,2880,
                     title=txt,mass=.009,step=1)
        screw.cyl((0,16,0),3.15,22.4,"steel",FACE,n=18)
        screw.cyl((0,5.3,0),5.7,3.5,"black",FACE,n=24)
        thumb(screw,O,BACK,7.4,7.4)
    b.label("KM100",(0,-21.73,-23.3),7.2,1.4,BACK)


def retainer(b,y,front=True):
    b.ring((0,y,0),12.82,11.5,1.18,"black",FACE,n=40)
    for x in [-12.18,12.18]:
        b.box((x,y+(.62 if front else -.62),0),(1.23,.13,.86),TRUE_BLACK)


@lru_cache(None)
def singlet(f):
    """Biconvex profile; nominal focal length from the thin lens equation."""
    R=max(20,2*.517*abs(f))
    rings=6
    n=40
    v,faces=[],[]
    for k,side in enumerate([-1,1]):
        origin=len(v)
        for j in range(rings+1):
            r=12.66*j/rings
            depth=1.2+sqrt(R*R-r*r)-sqrt(R*R-12.66**2)
            for i in range(n if j else 1):
                v.append(rim(r,360*i/n,side*depth))
        for i in range(n):
            b,c=origin+1+i,origin+1+(i+1)%n
            tri=[[origin,b,c]]
            for j in range(1,rings):
                tri.extend([[b,b+n,c+n],[b,c+n,c]])
                b+=n
                c+=n
            if k:
                tri=[p[::-1] for p in tri]
                tri.extend([[b,c,c-origin],[b,c-origin,b-origin]])
            faces.extend(tri)
    return mesh(v,faces)


def insert(b,c):
    kind=c["kind"]
    r=c.get("radius",11.45)
    b.contact("cyl",O,[12.6,4.5],FACE)
    if "lens" in kind:
        b.part(singlet(c["f"]),O,O,"glass")
    elif kind=="flip_mirror":
        b.cyl((0,-2.12,0),12.6,4.18,"darkglass",FACE,n=48)
        b.cyl((0,-.05,0),12.43,.1,"mirror",FACE,n=48)
    elif kind=="pinhole":
        r=c.get("radius",.025)
        b.ring(O,12.68,3.7,2.52,"black",FACE)
        b.ring(O,3.72,r,.1,"steel",FACE,n=32)
        b.label(f"Ø{2000*r:g} µm",(0,1.31,-7.55),7,1.48,FRONT)
    else:
        b.cyl(O,12.6,3.0,"blueglass",FACE,n=48)
    b.site(radius=r)


@lru_cache(None)
def lmr_body():
    # Extend each tangent of the round SM1 barrel to its flat, 10 mm foot.
    r=15.25
    tangent=asin(r/hypot(5,22.1))-atan2(5,22.1)
    toe=degrees(atan2(5,22.1))
    edges=sorted([270-toe,270+toe,*range(0,360,6)])
    pairs=[]
    for a in edges:
        x,y=radial(1,a)
        outer=min(r/(cos(tangent)*abs(x)-sin(tangent)*y),-22.1/y) if -y>sin(tangent) else r
        pairs.append((radial(outer,a),radial(12.7,a)))
    return strip(pairs,10,True)


def cage_plate(b):
    """CP02 cage, leaving physical clearance for all four rods."""
    for s in [-1,1]:
        b.box((s*16.58,0,0),(7.45,9,23.5),"anodized",hit=True,bevel=.25)
        b.box((0,0,s*16.58),(23.5,9,7.45),"anodized",hit=True,bevel=.25)
        for u in [-1,1]:
            b.ring((15*s,0,15*u),5.29,3.09,9,"anodized",FACE,n=24)
            socket(b,(20.34*s,0,15*u),1.62,(0,s*90,0))
    b.ring(O,17.6,12.7,9,"anodized",FACE,n=40)
    b.contact("cyl",O,[17.58,9],FACE)
    b.label("THORLABS   CP02",(0,0,20.36),18,2.13)


def cell(b,c):
    cage=c.get("cage",False)
    stage=c.get("axis","y") if c["kind"]=="stage_lens" else None
    b=post(b,c,(0,0,-20.3 if cage else -22.1),stage=stage,locked=cage)
    if cage:
        cage_plate(b)
    else:
        b.part(lmr_body(),O,BACK,"anodized")
        b.contact("box",(0,0,-16.3),(13,10,11.4))
        b.contact("cyl",O,[15.25,10],FACE)
        b.label("THORLABS",(0,5.06,-16.25),11.9,2.15,FRONT)
        b.label("LMR1",(0,5.06,-19.2),6.7,1.72,FRONT)
    retainer(b,3.35)
    retainer(b,-3.35,False)
    insert(b,c)


def flip(b,c):
    """Thin TRF90 on a brass pivot, rotating sideways into the beam."""
    s=c.get("sign",1)
    b=post(b,c,(0,0,-37.5))
    z=-25.4
    b.box((0,0,-35.1),(11,12.0,4.8),"anodized",bevel=.62,hit=True)
    for u in (-1,1):
        b.ring((0,u*4.9,z),10.05,5.35,2.9,"black",FACE,n=32)
        b.ring((0,u*6.41,z),5.47,3.15,.2,"brass",FACE,n=24)
    b.ring((0,0,z),5.33,3.1,12.8,"brass",FACE,n=28)
    b.contact("cyl",(0,0,z),[10,12.76],FACE)
    for x,dz in [(0,7.95),(-s*8,0)]:
        socket(b,(x,6.45,z+dz),1.34,FACE)
    b.label("TRF90",(0,6.16,z-10.29),7.75,1.36,FRONT)
    pivot=b.child("flipper",(0,0,z)).joint("flip",(0,s,0),0,90,step=1,
             start=90 if c.get("out") else 0,title="Flip mount · out at 90°",mass=.027)
    pivot.ring(O,9.91,5.33,6.72,"anodized",FACE,n=32)
    pivot.box((0,0,9.38),(17,6.68,5.3),"anodized",bevel=.58)
    body=pivot.child("cell",(0,0,-z))
    body.ring(O,15.25,12.7,12.5,"anodized",FACE)
    retainer(body,4.85)
    retainer(body,-4.85,False)
    body.contact("cyl",O,[15.25,12.5],FACE)
    insert(body,c)


def dump(b,c):
    """LB1 absorber carried by a flip plate. Dual-port model spans both outputs."""
    s=c.get('sign',1)
    wide=c.get("dual",False)
    w=123 if wide else 43
    # Hinge toward the edge, so the lifted plate clears the stationary base.
    hinge=(0,-10,-27) if wide else (10*s,0,-27)
    axis=(1,0,0) if wide else (0,s,0)
    b=post(b,c,(0,0,-40))
    b.box((0,0,-33.65),(24.2,24.2,12.7),"black",bevel=2.2,hit=True)
    b.cyl(hinge,3.7,23.7,"anodized",(0,90,0) if wide else FACE,n=24)
    socket(b,(12.0,-10,-27) if wide else (10*s,12.0,-27),2.25,
           (0,90,0) if wide else FACE)
    flag=b.child("hinge",hinge).joint("flip",axis,0,90,step=1,
             start=90 if c.get("out") else 0,title="Beam block · out at 90°",mass=.094)
    m=flag.child("block",tuple(-p for p in hinge))
    m.box((0,0,-24),(24.6,24.6,5.75),"black",bevel=.93,hit=True)
    m.cyl((0,0,-15.28),6.35,11.74,"steel",hit=True,n=20)
    for a in [-1,1]:
        m.box((0,0,8.77*a),(w,22.9,1.35),"black",bevel=.42)
        m.box(((w/2-1.25)*a,0,0),(2.4,19.7,16.5),"steel",bevel=.4)
        for z in (-9.5,9.5):
            m.cyl((.294*w*a,0,z),3.18,1.05,"steel",n=20)
    m.box((0,-4.9,0),(w-4.6,9.86,16.3),TRUE_BLACK)
    m.label("CAUTION   ·   HOT",(0,7.63,9.48),23,2.1,(0,0,180))
    m.label("THORLABS",(0,-7.66,9.48),17.6,2.5)
    m.contact("box",O,[w,22.9,18.8])
    m.site(radius=w/2,rectangle=[w-5,16])


def iris(b,c):
    """ID25. The inscribed opening follows the tip of the innermost arc.

    Blade pivot at 16 mm; rotating by a moves the centre of its 12.5 mm
    inner arc by 32 sin(a/2). Limits match the current drawing (Ø1.4–25).
    The case and operating lever are collidable. Thin, overlapping blades
    are animated followers, not separate bodies in the dynamics solver.
    """
    stage=c.get('axis','x') if c.get("stage") else None
    b=post(b,c,(0,0,-21.85),stage=stage)
    b.ring(O,20.62,19.61,6.1,"black",FACE,n=44)
    for s in (-1,1):
        b.ring((0,2.1*s,0),21.85,12.54,2.3,"anodized",FACE,n=48)
        b.ring((0,3.19*s,0),18.62,17.88,.37,"black",FACE,n=48)
    b.part(sector(21.82,20.58,129,411,1.89,40),O,BACK,"anodized")
    # Contact sectors leave the bore genuinely open.
    for i in range(12):
        b.contact("box",rim(16.86,30*i),(8.59,6.49,11.31),(0,-30*i,0))
    lever=b.child("lever").joint("lever",(0,1,0),0,60,step=.1,
              start=c.get("lever",0),title="Iris lever · close",mass=.004)
    lever.cyl(rim(24,120),.84,7.98,"steel",(0,-30,0),hit=True,n=16)
    lever.cyl(rim(28.43,120),1.46,4.06,"silver",(0,-30,0),hit=True,n=16)
    lever.cyl(rim(29.37,120),1.49,.35,"steel",(0,-30,0),n=16)
    ratio=degrees(2*asin((12.5-.7)/32))/60
    n=14
    for j in range(n):
        a=j*360/n+90
        b.cyl(rim(16,a,3.28),.71,.12,TRUE_BLACK,FACE,n=10)
        blade=b.child(f'leaf{j}',rim(16,a,(2*j-n+1)*.051),(0,-a,0))
        blade.driver('lever',(0,-1,0),ratio)
        blade.part(sector(19.13,12.5,0,109,.10,20),(-16,0,0),BACK,
                   '#293039' if j%2 else '#252c34')
    b.label('ID25',(0,3.30,-19.92),7.0,1.7,FRONT)
    b.site(radius=12.5,outer=21.85)


@lru_cache(None)
def tick_marks(r,zero,step):
    vertices,faces=[],[]
    for a in range(0,360,step):
        depth=2.46 if a%10==0 else 1.46
        k=len(vertices)
        vertices.extend(rim(d,zero-a+t) for d,t in [
            (r,.245),(r,-.245),(r-depth,-.245),(r-depth,.245)])
        faces.extend([[k,k+1,k+2],[k,k+2,k+3]])
    return mesh(vertices,faces)


def scale(b,r,y,zero=90,step=2):
    b.part(tick_marks(r,zero,step),(0,y,0),O,"white")
    for angle in range(0,360,20):
        b.label(str(angle),rim(r-4.24,zero-angle,y+.021),
                1.54*len(str(angle)),2.36,(90,zero-angle-90,180))


def rotating(b,c,hub,title,mass=.04,step=.1):
    return b.child('rotor',hub).joint('rotate',(0,-1,0),None,None,start=c.get('angle',0),
                                       title=title,step=step,mass=mass)


def waveplate(b,c):
    stage=c.get("axis","x") if c.get("stage") else None
    b=post(b,c,(0,-3,-27.7),stage=stage)
    b.ring((0,-3,0),28.2,14.4,7.2,"anodized",FACE,hit=True,n=56)
    b.box((0,0,-26.17),(12,11.2,3.08),"anodized",bevel=.56)
    b.box((0,1.6,26.4),(13,8.65,2.65),"black",hit=True,bevel=.83)
    b.box((0,5.96,26.48),(.34,.08,1.69),"white")
    socket(b,(0,-2.83,28.37),2.31)
    b.label("THORLABS",(0,2.8,27.78),10.3,1.85)
    wheel=rotating(b,c,O,"Rotation · axis")
    wheel.ring((0,.08,0),14.36,12.69,13.78,"black",FACE,n=48)
    wheel.ring((0,6.89,0),26.4,12.69,2.44,"black",FACE,n=64)
    wheel.part(grip(26.56,2.14,96),(0,6.88,0),FACE,"anodized")
    wheel.contact("cyl",(0,6.9,0),(26.45,2.46),FACE)
    scale(wheel,26.06,8.16)
    retainer(wheel,4.3)
    retainer(wheel,-4.3,False)
    wheel.ring(O,12.64,9.98,5.9,"black",FACE,n=40)
    wheel.cyl(O,9.97,1.92,"blueglass",FACE,n=40)
    wheel.contact("cyl",O,(14.32,12.1),FACE)
    for s in [-1,1]:
        wheel.box((10.76*s,3.0,0),(1.29,.085,.38),"white")
    wheel.site(radius=9.98,outer=28.2)


def nd(b,c):
    """NDC-50C-4M. A clear sector, then OD 0.04..4 over 270 degrees."""
    cx=-14
    b=post(b,c,(cx,-14,-8.6))
    b.box((cx,-14,-2),(9.6,20,13.2),"black",hit=True,bevel=1)
    b.cyl((cx,-15.8,0),4.76,28,"steel",FACE,n=24)
    b.cyl((cx,-27.4,0),5.12,4.8,"black",FACE,n=24)
    wheel=rotating(b,c,(cx,0,0),"ND angle · 270° ramp")
    wheel.ring(O,31.8,23.1,4.85,"black",FACE,n=72)
    wheel.cyl(O,4.75,6.1,"anodized",FACE,n=28)
    socket(wheel,(0,4.04,0),3.94,FACE)
    # Allocate more visual bands to the low-density end. The physical
    # attenuation is continuous; these colors only depict the coating.
    for j in range(9):
        lo=-270*((j+1)/9)**2
        hi=-270*(j/9)**2
        wheel.part(sector(23.1,4.75,lo,hi,2.0,max(2,round((hi-lo)/4))),
                   O,BACK,"nd"+str(j))
    wheel.part(sector(23.1,4.75,0,90,2,20),O,BACK,"glass")
    wheel.contact("cyl",O,(31.8,4.85),FACE)
    scale(wheel,31.52,2.47,0)
    b.site(radius=8.5,outer=31.8,diskRadius=23.1)


@lru_cache(None)
def wheel_sector():
    """One sixth of a scalloped wheel, with a true off-axis circular hole."""
    def radius(a):
        return 50.05-4.06*abs(sin(radians(a*3)))**8
    def seq(a,b,n):
        return (a+(b-a)*i/n for i in range(n))
    outline=[radial(x,-30) for x in seq(6,radius(-30),10)]
    outline +=[radial(radius(a),a) for a in seq(-30,30,20)]
    outline +=[radial(x,30) for x in seq(radius(30),6,10)]
    outline +=[radial(6,a) for a in seq(30,-30,4)]
    pairs=[]
    for x,y in outline:
        d=13.16/hypot(x-34.8,y)
        pairs.append(((x,y),(34.8+d*(x-34.8),d*y)))
    return strip(pairs,6.4,True)


def wheel(b,c):
    """FW1A wheel and hub on a post bracket (shaft axis parallel to beam)."""
    cx=-34.8
    b=post(b,c,(cx,-11.2,-21.4))
    b.box((cx,-11.2,-10.4),(17.7,12.3,22),"anodized",hit=True,bevel=1.2)
    b.cyl((cx,-10.74,0),9.68,13.5,"anodized",FACE,n=32,hit=True)
    socket(b,(cx,-17.64,0),3.49,BACK)
    r=rotating(b,c,(cx,0,0),"Filter wheel · 60° per slot",.125,.1)
    r.cyl(O,6.01,8.3,"black",FACE,n=24)
    r.contact("cyl",O,(21.6,6.4),FACE)
    r.cyl((0,7.6,0),12.7,6.25,"black",FACE,hit=True,n=32)
    r.part(grip(12.84,5.58,40),(0,7.6,0),FACE,"steel")
    socket(r,(0,10.82,0),3.0,FACE,mat="black")
    r.label("FW1A",(0,10.82,8.99),6.6,1.55,FRONT)
    for i in range(6):
        a=-60*i
        x,z=radial(34.8,a)
        r.part(wheel_sector(),O,(90,-a,0),"anodized")
        for y in (-2.52,2.52):
            r.ring((x,y,z),13.22,12.05,1.24,"black",FACE,n=32)
        r.label(str(i+1),rim(16.59,a,3.25),1.68,2.87,(90,a-90,180))
        # The six individually editable inserts occupy the same station
        # centers used by the ray model. Slot 1 is clear by default.
        r.cyl((x,0,z),12.68,2.98,"filter"+str(i),FACE,n=36)
        if i:
            r.contact("cyl",(x,0,z),(14.8,6.4),FACE)
        else:
            r.ring((x,2.56,z),13.18,12.05,1.27,"black",FACE,hit=True,n=32)
        r.contact("box",rim(31.78,a+30),(24.85,6.4,9.96),(0,-a-30,0))
        for k in (-17,0,17):
            r.contact("box",rim(48 if k else 48.6,a+k),(2.3,6.4,13.53),(0,-a-k,0))
    b.site(radius=12.05,outer=50.05)


def chopper(b,c):
    """MC1F10: 4-inch blade, ten equal open sectors and an optical encoder."""
    cx=-34
    b=post(b,c,(cx,-28,-29))
    b.box((cx,-28,-19),(27,34,20),"black",hit=True,bevel=1.5)
    b.cyl((cx,-25,0),15.25,40.6,"anodized",FACE,hit=True,n=32)
    b.cyl((cx,-47,0),13.4,3.56,"plastic",FACE,n=24)
    b.cyl((cx,-3.9,0),4.15,6.4,"steel",FACE,n=24)
    b.box((cx,-8,-34),(11.6,7,40.2),"black",hit=True,bevel=.44)
    b.box((cx,0,-54),(12.1,18.5,4.35),"black",hit=True,bevel=.5)
    b.box((cx,6,-50),(8.4,5.67,7.36),"black",hit=True,bevel=.5)
    r=rotating(b,c,(cx,0,0),"Chopper phase")
    r.cyl(O,17.11,.254,"anodized",FACE,n=36,hit=True)
    r.ring(O,50.8,49.49,.254,"anodized",FACE,n=100,hit=True)
    r.cyl(O,7.45,1.55,"black",FACE,n=32)
    r.cyl((0,.95,0),2.8,1.85,"steel",FACE,n=20)
    for i in range(10):
        a=18+36*i
        r.part(sector(49.5,17.09,-9,9,.254,5),O,(90,-a,0),"anodized",hit=True)
    for i in range(3):
        socket(r,rim(7.60,90+120*i,1.61),2.48,FACE)
        r.cyl(rim(11.94,270+120*i,.15),1.51,.09,TRUE_BLACK,FACE,n=10)
    r.label("MC1F10",(0,.20,13.58),10,1.54,FRONT)
    b.site(radius=15.5,outer=50.8)


KINDS = {
    "mirror":mirror, "flip_mirror":flip, "flip_lens":flip, "flip_filter":flip,
    "flip_bs":flip, "dump":dump, "iris":iris, "lens":cell, "stage_lens":cell,
    "pinhole":cell, "bs":cell, "hwp":waveplate, "qwp":waveplate,
    "polarizer":waveplate, "nd":nd, "nd_wheel":wheel,
    "spec_wheel":wheel, "chopper":chopper,
}


def build(b,c):
    KINDS[c["kind"]](b,c)
