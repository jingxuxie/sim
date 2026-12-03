"""One-inch optomechanics. All parts are original geometry in mm.

References are Thorlabs' *CAD PDF* and product photographs (URLs below).
These are families matching the bench photos, not verified serial/model numbers.
Use +Y for the optical face; XZ angle is measured from X toward Z.
"""
from functools import lru_cache
from math import asin, atan2, cos, degrees, hypot, pi, radians, sin, sqrt

from fasteners import drive, hold_down, thread, wrench_head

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


# Pedestals with operating room for lateral alignment. Cage rods, anchored
# fibers and two-bolt stages stay fixed. The two attoDRY layouts share a rail.
ATTO_MOVABLE = {"tun_i0","tun_i1","g1","sm2","t_i","s_i","fix_i","cold_i"}
MOVABLE = {
    "montana": {"entry","align","ex1","ex2","ex3","ex4","ex5","ex_iris","c_lens","pick_iris","ci1","green_m"},
    "atto-free": ATTO_MOVABLE | {"b1","b2","r2"},
    "atto-fiber": ATTO_MOVABLE | {"f1","r1","r2"},
}


def fork(b,c,x,y,h):
    u,v=radial(1,c.get("baseAngle",0 if c.get("sign",1)>0 else 180))
    holes=[(i,j,hypot(i,j)) for i,j in grid(c,x,y) if 27.54<=hypot(i,j)<=59.06]
    i,j,d=max(holes,key=lambda p:(p[0]*u+p[1]*v)/p[2]-.00005*abs(p[2]-44))
    angle=degrees(atan2(j,i))
    c["clampAngle"]=angle
    if c['id'] not in MOVABLE.get(b.bench.id, ()):
        hold_down(b.child("fork",(x,y,h),(0,0,angle)),d)
        return b

    # The bolt and washer remain at the original table tap. The whole fork
    # slides around its shank in the long slot and swivels about the same
    # tap. A counter-rotation at the round pedestal holds optical heading
    # while the operator moves in XY. No synthetic change to optical poses.
    c['forkDistance']=d
    tap=b.child("tap",(x+i,y+j,h),(0,0,angle))
    pivot=tap.child("pivot").joint("arc",(0,0,1),-20,20,lock="clamp",
                                   step=.05,title="Swivel about bolt",mass=.005)
    anchor=pivot.child("fork",(-d,0,0)).joint("slot",(-1,0,0),
          round(27.55-d,2),round(59.05-d,2),kind="slide",lock="clamp",
          step=.01,title="Fork slide",mass=.101)
    hold_down(anchor,d,tap=tap)
    foot=anchor.child("pedestal",rot=(0,0,-angle)).joint(
          "heading",(0,0,1),None,None,follow=("arc",-1),mass=.096)
    return foot.child("mount",(-x,-y,-h))


def stage_mount(b,c,x,y,h,axis):
    """Crossed-roller carriage with powered translation and side actuator."""
    sign=c.get('sign',1)
    travel=10 if axis=="y" else 5
    # The plate can be fixed on the grid independently of the carriage angle.
    plate=b.child("base",(x,y,h))
    # Extend the two adapter wings to real taps, beyond the carriage's
    # swept volume and side drive, so a hex driver can reach both screws.
    holes=[(i,j) for i,j in grid(c,x,y) if abs(i)<75 and abs(j)<22.5]
    edges=[]
    for side,key in [(-1,'clamp1'),(1,'clamp2')]:
        clearance=46 if side==sign else 36
        i,j=min(((i,j) for i,j in holes if i*side>clearance),
                key=lambda p:abs(p[0])+.05*abs(p[1]))
        edges.append(i+side*8.0)
        plate.ring((i,j,5.7),6.55,3.12,1.4,'silver',n=40)
        drive(plate,key,(i,j,12.4))
    plate.box(((edges[0]+edges[1])*.5,0,2.5),(edges[1]-edges[0],59,5),
              "black",hit=True,bevel=1)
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


def lock(b,pos,sign):
    # TS6H/M, local +Z outward from the socket. The screw remains
    # operable on cage mounts even though the rods constrain their height.
    x,y,z=pos
    knob=drive(b,'screw',(x+sign*3.95,y,z),(0,90*sign,0),thumb=True)
    knob.part(grip(7.27,6.92,38),(0,0,-4.04),O,"black")


def post(b,c,pos=(0,0,-25.4),*,stage=None,locked=False):
    """Return a child at the nominal origin, carried on a lockable TR post."""
    x,y,end=pos
    h=-c["height"]
    if stage:
        b=stage_mount(b,c,x,y,h,stage)
        h+=25
    else:
        b=fork(b,c,x,y,h)
    def flange():
        moving="forkDistance" in c
        b.cyl((x,y,h+2.35),15.875,4.7,"steel",hit=not moving,n=24)
        # A planar guide already supports the flange. Keep its contact
        # proxy 20 µm above the table to avoid a redundant resting contact.
        if moving:b.contact("cyl",(x,y,h+2.36),(15.875,4.68))
    if end-h>145:
        # Rigid 1-inch riser below the holder for the elevated return rail.
        span=25*round((end-h-103)/25)
        flange()
        b.cyl((x,y,h+(span+4.7)/2),12.7,span-4.7,"steel",hit=True,n=32)
        b.cyl((x,y,h+span-3),15.8,6,"anodized",hit=True,n=24)
        h+=span
    length=end-h
    H=max((s for s in (30.1,42.8,55.5,80.9,106.3) if s<=length-13),default=length-12)
    H=max(H,length-40)
    top=h+H
    flange()
    b.cyl((x,y,h+(H+1.55)/2),12.5,H-7.85,"anodized",hit=True,n=32)
    b.cyl((x,y,top-1.575),12.5,3.15,"black",n=32,r2=10.75,hit=True)
    b.ring((x,y,top+.035),7.1,6.35,.13,"rubber",n=24)
    sign=c.get("sign",1)
    lock(b,(x+19.4*sign,y,top-12.7),sign)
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
        # Mouth frame: +Z points out, local -Z preserves the KM100
        # controls' positive clockwise turn and inward slide.
        lead=b.child(name+"Lead",(x,-38.8,z),BACK)
        lead.joint(name+"_lead",(0,0,-1),None,None,kind="slide",mass=.003,
                   follow=(name,.3175/360))
        screw=lead.child(name+"Screw").joint(name,(0,0,-1),-2880,2880,
                     title=txt,mass=.009,step=1)
        wrench_head(screw,7.17,7.4,"black",size=2,pitch=.3175,shoulder=.42)
        screw.part(grip(7.4,6.5,54),(0,0,-3.7),O,"anodized")
        screw.cyl((0,0,-9.0),5.7,3.5,"black",n=36)
        screw.cyl((0,0,-19.7),3.03,22.4,"steel",n=32)
        screw.part(thread(26,.3175,3.175),(0,0,-18.92),O,"steel")
        for i,ch in enumerate("THORLABS"):
            angle=22.5*(3.5-i)
            screw.label(ch,(*radial(4.79,90+angle),.019),1.83,2.32,(0,0,angle))
        screw.cyl((0,-5.07,.016),.78,.032,"white",n=16)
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
    iris_head(b,c)


def iris_head(b,c):
    """The detachable ID25, without its supporting post."""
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
    b.site(kind="iris",radius=12.5,outer=21.85)


@lru_cache(None)
def tick_marks(r,zero,step):
    vertices,faces=[],[]
    for a in range(0,360,step):
        depth=(3.56 if a%10==0 else 1.92) if step==2 else (
            3.02 if a%10==0 else 2.04 if a%5==0 else 1.17)
        w=.195 if step==2 else .126
        k=len(vertices)
        vertices.extend(rim(d,zero-a+t) for d,t in [
            (r,w),(r,-w),(r-depth,-w),(r-depth,w)])
        faces.extend([[k,k+1,k+2],[k,k+2,k+3]])
    return mesh(vertices,faces)


def scale(b,r,y,zero=90,step=2,clockwise=True):
    b.part(tick_marks(r,zero,step),(0,y,0),O,"white")
    for angle in range(0,360,step*10):
        height=3.54 if step==2 else 2.52
        at=zero+(angle if clockwise else -angle)
        b.label(str(angle),rim(r-1.73*height,at,y+.014),
                (.53 if step==2 else .51)*height*len(str(angle)),height,(90,at-90,180))


def band(vertices,faces,first,last,loop):
    """Connect two profiles; split vertices at machined creases for flat faces."""
    start=len(vertices)
    for p,q in zip(first,last):
        vertices.extend((p,q))
    end=len(vertices)
    for i in range(start,end if loop else end-2,2):
        j=i+2 if i+2<end else start
        faces.extend([[i,j,j+1],[i,j+1,i+1]])


def turned(profile,n=84):
    """Lathe a stepped closed profile; callable radius permits milled flutes."""
    v,f=[],[]
    def points(r,z):
        for i in range(n):
            a=i*360/n
            yield (*radial(r(a) if callable(r) else r,a),z)
    for prev,nxt in zip(profile,profile[1:]+profile[:1]):
        band(v,f,points(*prev),points(*nxt),True)
    return mesh(v,f)


@lru_cache(None)
def hex_hub(r,height,across):
    # A small bevel around both the top edge and a real recessed hex socket.
    opening=lambda a:.5*across/cos(radians(a%60-30))
    return turned([(r,0),(r,height-.23),(r-.23,height),
                   (lambda a:opening(a)+.14,height),(opening,height-.14),(opening,0)])


@lru_cache(None)
def rsp_dial():
    return turned([(26.19,5.63),(26.19,7.99),(26,8.14),(16.26,8.14),
                   (15.74,7.63),(13.01,7.63),(12.71,7.30),(12.71,5.63)])


def rotating(b,c,hub,title,mass=.04,step=.1,*,axis=-1):
    return b.child('rotor',hub).joint('rotate',(0,axis,0),None,None,start=c.get('angle',0),
                                     title=title,step=step,mass=mass)


def waveplate(b,c):
    stage=c.get("axis","x") if c.get("stage") else None
    b=post(b,c,(0,-3,-27.7),stage=stage)
    b.ring((0,-3,0),28.15,14.4,7.2,"dial",FACE,hit=True,n=72)
    b.ring((0,2.98,0),25.76,14.44,4.72,"black",FACE,n=64)
    # Fixed overhanging arcs leave the milled edge exposed at the sides.
    for a in [90,270]:
        b.part(sector(28.16,26.75,a-36,a+36,7.86,48),(0,4.53,0),BACK,"dial")
        b.box((0,8.50,27.39 if a==90 else -27.39),(.19,.06,1.40),"white")
    b.contact("box",(0,4.43,27.28),(13,7.7,1.62))
    socket(b,(0,-.23,28.20),1.82,mat="black")
    # Lettering wraps the fixed tab instead of floating tangent to its crown.
    for i,ch in enumerate("THORLABS"):
        a=(3.5-i)*3.94
        b.label(ch,rim(28.19,90-a,5.23),2.05,3.61,(0,-a,180))
    # Positive rotation brings the clockwise scale past the fixed top index.
    wheel=rotating(b,c,O,"Rotation · axis",axis=1)
    wheel.ring((0,-.46,0),14.36,12.69,12.17,"black",FACE,n=64)
    wheel.part(rsp_dial(),O,FACE,"dial")
    wheel.part(grip(26.45,2.23,144),(0,6.81,0),FACE,"black")
    wheel.contact("cyl",(0,6.9,0),(26.45,2.46),FACE)
    scale(wheel,25.90,8.178)
    retainer(wheel,4.3)
    retainer(wheel,-4.3,False)
    wheel.ring(O,12.64,9.98,5.9,"black",FACE,n=40)
    wheel.cyl(O,9.97,1.92,"waveglass",FACE,n=40)
    wheel.contact("cyl",O,(14.32,12.1),FACE)
    for s in [-1,1]:
        wheel.box((10.74*s,3.0,0),(1.31,.085,.29),"white")
        wheel.box((10.74*s,-3.0,0),(1.31,.085,.29),"white")
    wheel.site(radius=9.98,outer=28.2)


@lru_cache(None)
def nd_dial():
    """63.5 mm dial with 12 milled grooves and a recessed glass seat."""
    def outer(a):
        return 31.75-.67*max(0.,1-abs((a+15)%30-15)/2)
    return turned([(31.0,-2.15),(outer,-1.57),(outer,1.57),(31.0,2.15),
                   (23.56,2.15),(23.1,1.58),(23.1,-1.58),(23.54,-2.15)],360)


def nd(b,c):
    """NDC-50C-4M. A clear sector, then OD 0.04..4 over 270 degrees."""
    cx=-14
    b=post(b,c,(cx,-14,-8.45))
    b.box((cx,-12.54,-4.23),(9.5,19.5,8.46),"dial",hit=True,bevel=.29)
    b.cyl((cx,-12.54,0),4.75,19.5,"dial",FACE,hit=True,n=36)
    for sign in (-1,1):
        socket(b,(cx+4.77*sign,-9.48,-4.86),1.42,(0,90*sign,0),mat="black")
    for y,r,h,mat in [(-2.43,3.25,.73,"steel"),(-23.09,3.54,1.6,"black"),
                      (-25.22,4.2,2.67,"anodized"),(-27.8,4.54,2.5,"black")]:
        b.cyl((cx,y,0),r,h,mat,FACE,n=32)
    b.part(grip(4.75,2.1,36),(cx,-27.8,0),FACE,"brushed")
    wheel=rotating(b,c,(cx,0,0),"ND angle · 270° ramp",mass=.023)
    wheel.part(nd_dial(),O,FACE,"dial")
    wheel.cyl((0,.38,0),4.75,4.92,"anodized",FACE,n=36)
    wheel.cyl((0,3.31,0),3.94,.94,"silver",FACE,n=36)
    wheel.part(hex_hub(3.3,2.87,2.38),(0,3.78,0),FACE,"steel")
    wheel.cyl((0,3.80,0),1.36,.02,TRUE_BLACK,FACE,n=12)
    # The local XY coordinates are dial XZ (BACK); OD grows toward -Z
    # from +X. At the stationary beam (+X), this equals the rotor angle.
    wheel.ring(O,23.10,4.75,2.0,"ndgradient",BACK,n=128)
    wheel.contact("cyl",O,(31.75,4.30),FACE)
    wheel.contact("cyl",(0,4.36,0),(3.65,4.60),FACE)
    # Counterclockwise graduations. As on the NDC drawing, the marked
    # 0..90 degree quadrant is clear; joint zero is the low-OD boundary.
    scale(wheel,30.93,2.196,90,1,clockwise=False)
    b.site(radius=8.5,outer=31.75,diskRadius=22.75)


@lru_cache(None)
def wheel_sector():
    """FW1A finger cuts, rounded into the 100 mm perimeter with a bevel.

    Repeat at 60° intervals. Sector edges remain coplanar, without a
    hidden radial side wall bending the normals of the anodized face.
    """
    def radius(a):
        d=radians(30-abs(a))
        chord=12.7**2-(57.9*sin(d))**2
        if chord<=0:return 50.
        groove=57.9*cos(d)-sqrt(chord)
        return min(50.,groove)-max(0.,3.2-abs(groove-50))**2/12.8
    def seq(a,b,n):
        return (a+(b-a)*i/n for i in range(n))
    arc=[(radius(a),a) for a in range(-30,31)]
    border=[radial(x,-30) for x in seq(6,radius(-30)-.34,22)]
    border += [radial(x-.34,a) for x,a in arc[:-1]]
    border += [radial(x,30) for x in seq(radius(30)-.34,6,22)]
    border += [radial(6,a) for a in seq(30,-30,6)]
    hole=[degrees(atan2(y,x-34.8)) for x,y in border]
    v,f=[],[]
    def bore(r,z):
        return [(34.8+r*cos(radians(a)),r*sin(radians(a)),z) for a in hole]
    lip=[bore(r,z) for r,z in [(13.40,3.2),(13.14,2.94),(13.14,-2.94),(13.4,-3.2)]]
    lip=[[(x,y,3.2) for x,y in border],*lip,[(x,y,-3.2) for x,y in border]]
    for prev,nxt in zip(lip,lip[1:]):
        band(v,f,prev,nxt,True)
    wall=[[(*radial(r-c,a),z) for r,a in arc]
          for c,z in [(.34,-3.20),(0,-2.86),(0,2.86),(.34,3.20)]]
    for prev,nxt in zip(wall,wall[1:]):
        band(v,f,prev,nxt,False)
    return mesh(v,f)


@lru_cache(None)
def wheel_stop():
    # Opposed spanner slots on the retaining ring's outer face.
    return sector(13.08,12.05,2.65,177.35,.54,40)


def wheel(b,c):
    """FW1A on a short post; axle 60.3 mm above the split mounting rail."""
    cx=-34.8
    b=post(b,c,(cx,-11.2,-60.3))
    for y in [-17.6,-1.4]:
        b.box((cx,y,-55.7),(76.2,9.2,9.2),"dial",hit=True,bevel=.48)
    b.box((cx,-9.50,-55.7),(22,7.0,9.2),"dial",bevel=.12)
    b.box((cx,-9.91,-46.46),(42,12.53,9.3),"dial",hit=True,bevel=.89)
    b.box((cx,-9.91,-21.12),(25.2,12.5,42.24),"dial",hit=True,bevel=.45)
    b.cyl((cx,-9.89,0),12.61,12.48,"dial",FACE,n=48,hit=True)
    for dx in (-16.5,16.5):socket(b,(cx+dx,-9.83,-41.79),2.28,mat="black")
    b.label("THORLABS",(cx,-16.20,-27.5),22.0,4.20,BACK)
    b.label("FW1A",(cx,-16.20,-32.4),10.6,3.06,BACK)
    socket(b,(cx,-16.18,0),3.49,BACK)
    r=rotating(b,c,(cx,0,0),"Filter wheel · 60° per slot",.125,.1,axis=1)
    r.cyl((0,.21,0),6.02,7.72,"black",FACE,n=36)
    r.contact("cyl",O,(21.6,6.4),FACE)
    r.cyl((0,4.64,0),12.65,1.20,"brushed",FACE,n=64)
    r.part(hex_hub(12.47,6.05,4.0),(0,5.25,0),FACE,"dial")
    r.part(grip(12.70,5.39,104),(0,8.11,0),FACE,"black")
    r.cyl((0,5.43,0),2.33,.31,TRUE_BLACK,FACE,n=24)
    r.contact("cyl",(0,7.71,0),(12.7,7.22),FACE)
    r.label("FW1",(0,11.34,-10.32),4.36,1.78,(90,180,180))
    for j,ch in enumerate("THORLABS"):
        ang=(j-3.5)*6.85
        r.label(ch,rim(10.46,90+ang,11.34),1.37,1.92,(90,ang,180))
    for i in range(6):
        a=60*i
        x,z=radial(34.8,a)
        r.part(wheel_sector(),O,(90,-a,0),"dial")
        r.ring((x,-2.68,z),13.13,12.05,.84,"black",FACE,n=72)
        r.ring((x,1.47,z),13.11,12.05,1.42,"black",FACE,n=72)
        for t in [a,a+180]:
            r.part(wheel_stop(),(x,2.45,z),(90,-t,0),"anodized")
        r.label(str(i+1),rim(15.17,a,3.25),1.74,2.82,(90,a-90,180))
        # The six individually editable inserts occupy the same station
        # centers used by the ray model. Slot 1 is clear by default.
        r.cyl((x,-.74,z),12.68,2.98,"filter"+str(i),FACE,n=72)
        if i:
            r.contact("cyl",(x,0,z),(14.8,6.4),FACE)
        else:
            for j in range(12):
                ang=j*30
                u,w=radial(13.33,ang)
                r.contact("box",(x+u,0,z+w),(2.56,6.4,7.03),(0,-ang,0))
        r.contact("box",rim(32.21,a+30),(25.93,6.4,9.65),(0,-a-30,0))
        for k in (-17,0,17):
            r.contact("box",rim(48 if k else 48.6,a+k),(2.3,6.4,13.53),(0,-a-k,0))
    b.site(radius=12.05,outer=50.0)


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
