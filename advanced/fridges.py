"""LD service configurations. New geometry in mm; no Bluefors or QM mesh assets.

Stage sequence, nominal MXC size and options:
https://bluefors.com/products/dilution-refrigerator-measurement-systems/ld-dilution-refrigerator-measurement-system/
Carrier, Q423 and BF78 envelopes (pp. 1, 4, 3 respectively):
https://quantummicrowave.com/wp-content/uploads/2025/12/QCage-Configurations-Catalog.pdf
Scanning SQUID CAD: D. Low et al. (2021), https://doi.org/10.5281/zenodo.4768358,
CC BY 3.0 US. Adapted by tessellating, placing and coloring selected STEP parts.
"""
import math

import numpy as np
from scipy.spatial import Delaunay
from scipy.spatial.transform import Rotation

UP = (0, 0, 1)
DOWN = (0, 0, -1)
FRONT = (0, -1, 0)
FACE = (90, 0, 0)
O = (0, 0, 0)
SIDES = (-1, 1)


def circle(r, n, phase=0):
    for i in range(n):
        phi = math.radians(phase + 360*i/n)
        yield r*math.cos(phi), r*math.sin(phi)


def rod(body, a, b, r, mat, hit=False):
    a, b = np.asarray(a), np.asarray(b)
    v = b-a
    angle = np.degrees([0, math.atan2(math.hypot(*v[:2]), v[2]), math.atan2(v[1], v[0])])
    body.cyl(.5*(a+b), r, np.linalg.norm(v), mat, rot=angle, hit=hit)


def bolt(body, x, y, z, r=3, side=1, mat='steel'):
    body.cyl((x,y,z+side*.32*r), r, .64*r, mat,n=16)
    body.cyl((x,y,z+side*.64*r), .47*r, .08, 'black', n=6)


def trim_screw(body, pos, rot, r=4):
    axis=Rotation.from_euler('xyz',rot,degrees=True).apply(UP)
    body.cyl(pos,r*1.35,1.1,'silver',rot,n=16)
    body.cyl(pos+axis*(r*.42),r,r*.85,'steel',rot,n=16)
    body.cyl(pos+axis*(r*.85),r*.48,.16,'black',rot,n=6)


def knob(body, r, h, mat='steel'):
    body.cyl(O,r,h,mat,n=64)
    body.contact('cyl',O,(r,h-.1))
    for x,y in circle(r,32):
        body.cyl((x,y,0),r*.042,h*.85,mat,n=8)
    body.cyl((0,0,h/2),r*.82,.3,mat,n=64)
    body.box((0,.57*r,h*.5+.18),(.55,.4*r,.1),'black')


def screw(owner, name, pos, rot, title, r=6, h=6, pitch=.5):
    """Retained leftward release about local +Z with physical helical advance."""
    head = owner.child(name,pos,rot)
    head.joint(name,UP,0,720,mass=.012,title=title,step=15)
    head.joint(name+'_lead',UP,0,2*pitch,kind='slide',mass=.012,follow=(name,pitch/360))
    knob(head,r,h)
    head.cyl((0,0,-.5*h-pitch),.36*r,2.05*pitch,'brushed')
    head.site(name+'_grip')
    return head


def extrusion(f,pos,length,rot=O,width=90):
    """90/45 series suspended frame, with recessed dark T-slot channels."""
    orient=Rotation.from_euler('xyz',rot,degrees=True)
    f.box(pos,(width-6,width-6,length),'anodized',rot,bevel=1.6)
    f.contact('box',pos,(width,width,length),rot)
    count=width//45
    for side in SIDES:
        for axis in (0,1):
            lo=-width*.5
            for j in range(count+1):
                hi=width*.5 if j==count else -width*.5+(j+.5)*45-4
                delta=[side*(width*.5-2),.5*(hi+lo),0]
                size=[4,hi-lo,length]
                if axis:
                    delta[:2]=delta[1::-1];size[:2]=size[1::-1]
                f.box(pos+orient.apply(delta),size,'profile',rot,bevel=1.0)
                lo=hi+8


def frame(f,top,isolated=False):
    """Split front beam gives a clear sight line to the room-temperature flange."""
    for i in SIDES:
        for j in SIDES:
            x,y=677*i,510*j
            extrusion(f,(x,y,(top-21)/2),top-51)
            f.box((x,y,7.5),(171,127,15),'anodized',hit=True,bevel=4)
            for k in SIDES:
                f.box((x,y+48*k,44),(91,6,60),'black',bevel=1.6)
                for dx in (-22.5,22.5):
                    for z in (33,56):trim_screw(f,(x+dx,y+51.5*k,z),(-90*k,0,0),5)
                for dx in (-67,67):
                    bolt(f,x+dx,y+46*k,15,6)
                    f.box((x+dx*.81,y+48*k,40),(20,7,57),'black',(0,-dx*.28,0),bevel=1)
            extrusion(f,(x-162*i,y,top-153),370,(0,-45*i,0),45)
            extrusion(f,(x,y-142*j,top-133),312,(45*j,0,0),45)
            for zz in (top-216,top-262):
                trim_screw(f,(x-21*i,y+45.2*j,zz),(-90*j,0,0),5)
        # Ends of the two front rails turn rearward, outside the vacuum can.
        extrusion(f,(499*i,-510,top+9),446,(0,90,0))
        for xx in (274,724):
            f.box((xx*i,-510,top+9),(4,90,90),'plastic',bevel=2)
        extrusion(f,(677*i,0,top+9),930,FACE)
        extrusion(f,(677*i,0,584),930,FACE,45)
        extrusion(f,(328*i,0,top+11),930,FACE,45)
        for yy in (() if isolated else (-118,118)):
            # Bridge from the top of the side rails to the flange rim. No
            # beam crosses the working envelope of the sl wiring module.
            f.box((287*i,yy,top+44),(140,61,21),'anodized',bevel=3,hit=True)
            f.cyl((248*i,yy,top+24),19,20,'rubber')
            f.cyl((248*i,yy,top+61),12,13,'steel',n=6)
            for dy in (-19,19):bolt(f,328*i,yy+dy,top+54.5,6)
    extrusion(f,(0,510,top+9),1444,(0,90,0))
    # Twin receivers and the clamped stainless distribution hoses.
    x,y=-503,-323
    f.box((x,y,top+56),(392,137,8),'anodized',bevel=2,hit=True)
    f.box((x,y,top+211),(80,138,302),'black',bevel=5,hit=True)
    for n,z in enumerate((top+119,top+256)):
        f.cyl((x,y,z),54,244,'silver',(0,90,0),hit=True,n=56)
        for s in SIDES:
            for d,r,length,r2 in [(116,55.7,5,55.7),(129,54,14,49),
                                  (141,49,10,36),(148,36,4,25)]:
                f.cyl((x+s*d,y,z),r,length,'silver',(0,s*90,0),r2=r2,n=48)
        f.cyl((x+165,y,z),12,32,'steel',(0,90,0),n=6)
        vx=-157+76*n
        f.cable([(x+180,y,z),(-203,-325,z+17),(-171+n*127,-285,top+383),
                 (vx+103,-234,top+362),(vx,-197,top+132),(vx,-197,top+70)],5.8,'steel')
        f.cyl((vx,-197,top+35),13,42,'steel')
        f.cyl((vx,-197,top+65),9,25,'silver',n=6)
    # In the microscope configuration the pulse-tube motor is in a
    # separate enclosure carried by the outer vibration frame.
    dz=410 if isolated else 0
    f.box((495,179,top+55+dz),(363,221,13),'black',bevel=2)
    f.box((492,182,top+106+dz),(245,197,89),'anodized',bevel=3,hit=True)
    for dx in (-74,-12,50):
        f.cyl((492+dx,72,top+102+dz),17,23,'steel',FACE,n=6)
    for s in SIDES:
        # PT isolator, hex unions, arcing pair of flexible supply lines.
        vx=449+31*s
        f.cable([(29*s,-105,top+239),(32*s,-96,top+318),(vx-139,-37,top+277+.56*dz),
                 (vx,19,top+137+dz),(vx,61,top+102+dz)],13,'rubber')
    f.cable([(542,61,top+102+dz),(568,-86,top+78+dz),(491,-304,top+66+dz*.5),
             (235,-225,top+88+dz*.22),(64,-134,top+189)],3,'blue')
    if isolated: vibration_frame(f,top)


def vibration_frame(f,top):
    """Outer pulse assembly bridge, inner mass blocks and air springs."""
    for s in SIDES:
        x=s*902
        extrusion(f,(x,0,top+413),1342,FACE)
        extrusion(f,(0,s*626,top+413),1714,(0,90,0))
        extrusion(f,(0,179+s*66,top+413),1714,(0,90,0))
        for t in SIDES:
            y=626*t
            f.box((x,y,8),(168,140,16),'black',hit=True,bevel=2)
            extrusion(f,(x,y,.5*(top+384)),top+352)
            extrusion(f,(x,y-t*135,top+246),268,(t*45,0,0),45)
            for dy in (-48,48):
                for dx in (-65,65):bolt(f,x+dx,y+dy,16,6)
            trim_screw(f,(x,y+t*45.1,top+330),(-90*t,0,0),7.2)
            # The right and left plates rest on pneumatic isolators.
            x1=430*s
            y1=(165 if t>0 else -138)
            f.box((497*s,y1,top+55),(386,103,13),'brushed',bevel=1.9)
            for z in (top+66,top+142):f.cyl((x1,y1,z),54,9,'silver')
            for z in (top+86,top+102,top+121):
                f.cyl((x1,y1,z),49,35,'rubber',n=48)
                f.cyl((x1,y1,z),52,8,'black',n=48)
            f.box((300*s,t*115,top+165),(149,46,34),'anodized',bevel=1.8,hit=True)
            f.cyl((246*s,t*115,top+108),12,188,'steel')
            f.cyl((246*s,t*115,top+19),21,10,'steel')
            f.cyl((246*s,t*115,top+190),18,16,'silver',n=6)
        f.box((477*s,18,top+218.5),(300,458,144),'anodized',hit=True,bevel=5)
        for j in range(3):
            f.box((477*s,18,top+170.5+48*j),(302,461,46.8),'brushed',bevel=3)
        for yy in (-171,194):
            for xx in (369,590):bolt(f,s*xx,yy,top+291,7.1)
    # Slim rails leave the hoses an open route between bridge and flange.
    for x in (-60,60):
        f.box((x,-2,top+360),(19,311,16),'brushed',bevel=1)
        f.cyl((x,-105,top+284),5.1,138,'brushed')
        f.box((.775*x,-105,top+213),(40,36,9),'brushed',bevel=2)
    for i in range(9):f.ring((0,-105,top+39+i*4),42,37.99,1.5,'steel',n=52)


def plate(outline,bores,h):
    """Extrude a convex plate with a set of disjoint round bores."""
    loops=[list(outline)]
    for x,y,r in bores:
        loops.append([(x+dx,y-dy) for dx,dy in circle(r,32)])
    xy=np.round(np.asarray([p for ring in loops for p in ring],dtype=float),5)
    # Each open disk has an empty circumcircle. Thus the only triangles
    # removed are those with all three vertices on the same bore.
    groups=np.repeat(np.arange(len(loops)),list(map(len,loops)))
    n=len(xy)
    verts=[(x,y,dz) for dz in (-h/2,h/2,-h/2,h/2) for x,y in xy]
    faces=[]
    for a,c,d in Delaunay(xy).simplices.tolist():
        if groups[a] and groups[a]==groups[c]==groups[d]:continue
        faces.extend(((a,d,c),(n+a,n+c,n+d)))
    offset=2*n
    for ring in loops:
        for i in range(len(ring)):
            a,c=offset+i,offset+(i+1)%len(ring)
            faces.extend(((a,c,c+n),(a,c+n,a+n)))
        offset+=len(ring)
    return ['mesh',verts,faces]


def flange(body,z,r,h,mat,slotted):
    ports=[(x*112,y*62,14) for x in SIDES for y in SIDES] if z<595 else []
    center=[(0,0,18)] if z<595 else []
    if not slotted:
        if ports:
            body.part(plate(circle(r,120),ports+center,h),(0,0,z),O,mat)
            body.contact('cyl',(0,0,z),(r,h))
        else:
            body.cyl((0,0,z),r,h,mat,n=112,hit=True)
    else:
        # Leave both RF notches open to the gripper. Smaller registration
        # bores are visual, with a solid convex contact envelope per lobe.
        middle=[(-72,-43),(72,-43),(72,43),(-72,43)]
        body.part(plate(middle,center,h),(0,0,z),O,mat)
        body.contact('box',(0,0,z),(144,86,h))
        theta=math.asin(43/r)
        angles=np.linspace(theta,math.pi-theta,49)
        xy=r*np.column_stack((np.cos(angles),np.sin(angles)))
        section=plate(xy,[p for p in ports if p[1]>0],h)
        for rot in [O,(0,0,180)]:
            body.part(section,(0,0,z),rot,mat,hit=True)
    for x,y,rad in ports+center:
        body.ring((x,y,z+h/2),rad+.64,rad,.32,mat,n=32)
    return ports+center


# Approximate vertical centers relative to the center of the MXC.
STAGES = [(0,147,12),(167,150,13),(330,153,15),(595,176,20),(882,223,24),(1059,300,28)]


def stack(b,mxc,sl=False,isolated=False):
    b.material('au','#efbb5d',.96,.192)
    b.material('cu','#db7a48',.91,.237)
    b.material('cu_braid','#b24e20',.868,.34)
    b.material('profile','#d1d4d8',.59,.296)
    b.material('capton','#ba6822',.18,.39)
    b.material('nickel','#c0bcc2',.8,.29)
    b.material('enamel','#edeeeb',.13,.288)
    b.material('oxide','#98402e',.62,.33)
    b.material('loom','#e4d9be',.19,.49)
    b.material('pcb','#14664e',.19,.39)
    b.material('si','#575484',.75,.19)
    root=b.base()
    top=mxc+1059
    f=root.child('frame')
    frame(f,top,isolated)
    core=root.child('core',(0,0,mxc))
    for i,(z,r,h) in enumerate(STAGES):
        mat='au' if i<4 else 'silver'
        bores=flange(core,z,r,h,mat,sl and i<5)
        for x,y in circle(r-6,24,7.5):
            if not (sl and i<5 and abs(y)<49) and all(math.hypot(x-a,y-c)>d+4 for a,c,d in bores):
                bolt(core,x,y,z+h/2,2.9 if i<4 else 4)
        # M3 tapped grid on the lower stages; bolt circles on the upper
        # stages. The bores and removable side blocks interrupt the grid.
        coords=((x,y) for x in range(-120,121,20) for y in range(-120,121,20)
                if math.hypot(x,y)<r-11) if i<3 else (
                    p for k in (.82,.61,.44) for p in circle(r*k,24))
        for x,y in coords:
            if sl and i<5 and abs(y)<46 and abs(x)>69:continue
            if any(math.hypot(x-a,y-c)<d+3 for a,c,d in bores):continue
            core.cyl((x,y,z),1.48,h+.08,'black',n=10)
        if not i: continue
        below,_,thick=STAGES[i-1]
        low=below+thick/2
        high=z-h/2
        for x,y in circle(119 if i<3 else 138,4,45):
            core.cyl((x,y,(high+low)/2),6.2,high-low,'au' if i==1 else 'steel',hit=True)
            for end,sgn in [(low,1),(high,-1)]:
                length=62 if sgn==1 and i in (2,3) else 16
                core.cyl((x,y,end+sgn*length*.5),7.85,length,'au' if i<4 else 'silver')
                core.cyl((x,y,end+sgn*3),10.7,6,'au' if i<4 else 'brushed',n=6)
            if i in (2,3):
                core.box((x,y,low+61),(22,18,13),'au',bevel=1.2)
                trim_screw(core,(x,y-9,low+61),FACE,2.6)
                for s in SIDES:bolt(core,x+s*8,y,low+67.5,2.2)
        if i<=3:
            # Ceramic vacuum feedthroughs, polyimide wraps and thermometer
            # wires. Fan each harness down onto an individually bolted pad.
            for side in SIDES:
                x,y=side*46,-73
                core.cyl((x,y,high-13),13.6,26,'brushed')
                core.cyl((x,y,high-26),12.5,3,'au')
                core.box((x,y,low+3),(23,15,6),'au',bevel=.5)
                for j in (-1,0,1):
                    dx=x+7*j
                    core.cyl((dx,y,high-31),2.15,10,'black')
                    core.cable([(dx,y,high-35),(dx+2*side,y-3,high-51),
                                (x+16*side+1.55*j,y-14,(low+high)/2),
                                (x-3*side+1.55*j,y-13,low+33),(dx,y,low+6)],.72,'loom',6)
                    bolt(core,dx,y+4,low+6,1.55)
                core.cyl((x+16*side,y-14,(low+high)/2),2.56,3.3,'capton',n=16)
    # Stacked heat exchanger, jacketed capillaries and coiled return line.
    x,y=0,66
    core.cyl((x,y,164),7,316,'silver',hit=True,n=40)
    for k in range(5):
        core.cyl((x,y,45+k*24),23,13,'silver',n=56,hit=True)
    for xx,yy in circle(19,3):
        core.cyl((x+xx,y+yy,95),1.8,137,'silver',n=12)
    coil=[(x+16*math.cos(t),y+16*math.sin(t),236+8*t/math.tau)
          for t in np.linspace(0,8*math.tau,97)]
    core.cable([(0,66,185),(15,57,229),*coil,(14,71,309)],2.8,'steel',8)
    for side in SIDES:
        rod(core,(25*side,66,177),(54*side,78,323),3.5,'black')
        core.cable([(8*side,49,24),(16*side,36,93),(26*side,41,158),
                    (26*side,41,185),(37*side,36,250),(21*side,47,310)],1.25,'silver',6)
    for z,h,r in [(15,18,45),(29,10,32),(315,17,42),(335,20,40)]:
        core.cyl((x,y,z),r,h,'au',hit=True)
        for dx,dy in circle(r-5,12):bolt(core,x+dx,y+dy,z+h/2,2.82)
    for x,r in [(0,9),(38,3),(-39,3)]:
        core.cyl((x,72,687),r,704,'steel',hit=r>5)
    core.cyl((0,72,620),22,74,'au')
    for s in SIDES:rod(core,(29*s,66,342),(72*s,84,585),2.9,'anodized')
    # Bellows and copper heat links run between the suspended pulse tube
    # and the first two flanges. A braid curves from one lug to the other.
    for z,r,h,mat in [(746,22,256,'steel'),(965,49,160,'brushed'),(1063,64,44,'steel'),
                       (1087,67,12,'anodized'),(1118,38,55,'steel'),(1142,50,8,'nickel'),
                       (1206,34,126,'silver'),(1269,35,6,'steel')]:
        core.cyl((0,-105,z),r,h,mat,n=64,hit=True)
    for z in range(906,1037,7):
        core.cyl((0,-105,z),53,3.3,'silver',n=48)
    for z in range(659,848,10):
        core.cyl((0,-105,z),24,2.7,'silver',n=32)
    for z,r,h in [(623,36,36),(641,39,8),(854,42,32),(838,45,8),(1029,61,13)]:
        core.cyl((0,-105,z),r,h,'cu',n=48)
        for dx,dy in circle(r-4,10):bolt(core,dx,dy-105,z+h/2,2.3)
    for z in (595,882):
        for s in SIDES:
            a,lo=(35,1) if z==595 else (39,-1)
            for x in (a,72):
                cy=z+lo*(30 if x==a else 25)
                core.box((x*s,-105,cy),(10,42,27),'cu',bevel=.85)
                for dy in (-13,13):bolt(core,x*s,-105+dy,cy+lo*13.5,3,lo)
            for j in range(8):
                yy=-122.5+j*5
                for t in SIDES:
                    off=1.25*t
                    core.cable([(a*s,yy+off,z+lo*40),((a+4)*s,yy-off,z+lo*53),
                                ((a+8)*s,yy+off,z+lo*65),(55*s,yy-off,z+lo*69),
                                (65*s,yy+off,z+lo*63),(70*s,yy-off,z+lo*51),
                                (72*s,yy+off,z+lo*38)],1.34,'cu_braid' if t<0 else 'cu',6)
    for x,y in [(-163,66),(165,67),(0,107)]:
        core.cyl((x,y,1101),44,56,'brushed',hit=True)
        core.cyl((x,y,1134),53,11,'silver')
        for dx,dy in circle(44,8):bolt(core,x+dx,y+dy,1140,3)
        for dx,dy in circle(25,6):core.cyl((x+dx,y+dy,1151),5.5,23,'au',n=6)
    for s in SIDES:
        core.cyl((29*s,-105,1277),16,42,'silver',n=6)
        core.cyl((29*s,-105,1298),16,8,'brushed')
        core.cyl((49*s,-134,1248),7,31,'steel',(0,90,0),n=6)
        x,y=s*217,-51
        core.cyl((x,y,1088),16,28,'silver')
        core.ring((x,y,1112),20,13,8,'red',FACE,n=32)
    for k in range(4):
        x=56+k*38
        core.cyl((x,-179,1079),10,12,'brass',n=6)
        core.cyl((x,-179,1091),6.4,14,'red')
    for s in SIDES:
        core.cable([(165*s,44,1158),(162*s,34,1210),(87*s,45,1252),
                    (40*s,106,1205),(25*s,107,1160)],3.4,'brushed')
    if not sl:
        for s in SIDES:
            for j in range(7):
                x,y=110*s,(j-3)*9
                core.cyl((x,y,540),.92,1080,'silver',n=10)
                for z,_,h in STAGES[:-1]:
                    core.cyl((x,y,z+h/2+6),3.45,12,'au',n=6)
                    core.cyl((x,y,z-h/2-7),3.25,14,'steel',n=6)
    return root,core


def carrier(c,rail_length):
    """Q401/402/403. Local Z along the rails, microwave connectors face -Y."""
    for x in (-28,28):
        c.cyl((x,0,0),4.5,rail_length,'au',hit=True)
        for dz in SIDES:
            c.cyl((x,0,dz*rail_length/2),1.9,.1,'black',n=16)
        for z in (-17,17):
            rod(c,(x,0,z),(.83*x,0,z),2.3,'brass')
            c.cyl((x,-4.5,z),1.78,.17,'black',FACE,n=14)
    c.box((0,0,0),(47,10,65.4),'steel',bevel=1.8,hit=True)
    c.box((0,7,0),(33,5,50.4),'brushed',bevel=.6,hit=True)
    c.box((0,-6,0),(46,3,50.4),'au',bevel=1.2)
    c.box((0,-8,0),(46.5,2.8,50),'brushed',bevel=1,hit=True)
    for x in (-20,20):
        for z in (-29,-22,22,29):
            y=-5.3 if abs(z)>26 else -9.6
            c.cyl((x,y,z),2,.65,'silver',FACE)
            c.cyl((x,y-.36,z),1.06,.1,'black',FACE,n=6)
    for side in SIDES:
        for zrow in (True,False):
            for k in range(6):
                x,z=(3*(k-2.5),side*17.94) if zrow else (side*17.94,3*(k-2.5))
                c.cyl((x,-9.42,z),1.44,.1,'black',FACE)
                c.cyl((x,-11,z),1.27,3.14,'au',FACE)
                c.cyl((x,-12.59,z),.82,.11,'black',FACE)
                c.cyl((x,-12.66,z),.31,.13,'silver',FACE)
    c.label('24  /  RF',(0,-9.44,0),19.5,3.7,FACE,color='#242933')
    c.site('carrier_face',(0,-11,0),FACE)


def wiring(core,side):
    loom=core.child('loom' if side<0 else 'fixed_rf',(105*side,0,0))
    if side<0:
        loom.joint('wiring',(-1,0,0),0,260,kind='slide',mass=2.8,title='Left RF loom · withdraw')
    for z,_,h in STAGES[:-1]:
        loom.box((0,0,z),(64,85,h),'au' if z<800 else 'steel',bevel=1.9,hit=True)
        for x in (-25,25):
            for y in (-37,37):bolt(loom,x,y,z+h/2,2.7)
        for x in (-17,0,17):
            for y in (-26,-13,0,13,26):
                loom.cyl((x,y,z-h/2-14.5),4.05,29,'silver')
                loom.cyl((x,y,z-h/2-27),4.6,6,'au',n=6)
                loom.cyl((x,y,z+h/2+4.5),4.5,9,'au',n=6)
    # Top terminator seats below the room-temperature flange. All lines
    # belong to the removable loom and stay anchored at every temperature.
    loom.box((0,0,1030),(67,85,29),'brushed',bevel=4,hit=True)
    for x in (-17,0,17):
        for y in (-26,-13,0,13,26):
            cuts=[(6,1020)] if x>0 else [(6,51),(97,212),(258,1020)]
            for lo,hi in cuts:
                loom.cyl((x,y,(lo+hi)*.5),.87,hi-lo,'steel',n=10)
            loom.cyl((x,y,1005),4.5,21,'au',n=6)
            for z in (74,235):
                # Thermal expansion loops on the semirigid coax lines.
                if x>0:continue
                loop=[(x+7-7*math.cos(t),y-2+4*t/math.tau,z+13*math.sin(t))
                      for t in np.linspace(0,math.tau,11)]
                loom.cable([(x,y,z-23),*loop,(x,y,z+23)],.87,'silver',6)
    loom.contact('box',(0,0,493),(37,54,1054))
    # Under-flange keeper stays below the plates through the whole slide.
    loom.box((0,-46,-9.5),(38,27,7),'au',bevel=2,hit=True)
    if side<0:
        screw(loom,'loom_screw',(0,-51,-18.5),(180,0,0),
              'RF keeper · unscrew',8.2,11,.7)
        loom.site('wiring_grip',(-33,0,0))
        # A horizontal service rail supports the disconnected wiring module
        # by its top plate as the operator pulls it out to the left.
        rack=core.child('rf_rack')
        rack.box((-240,65,1037),(350,24,16),'anodized',hit=True,bevel=1.5)
        rack.box((-240,65,1026),(345,14,6),'brushed',bevel=1)
        saddle=loom.child('rf_saddle')
        saddle.box((0,60,1017.75),(44,36,10.5),'black',hit=True,bevel=1)
        for x in (-17,17):
            bolt(saddle,x,65,1012.5,2.4,-1)
    else:
        bolt(loom,0,-50,-13,3.3,-1)
    # Cable loops at the service break: no fictitious leads to the carrier.
    tails=loom.child('loops_left' if side<0 else 'loops_right')
    for j,y in enumerate((-26,-13,0,13,26)):
        if side<0 or j in (0,4):
            dz=3*j
            tails.cable([(-17,y,-36),(-16,y-dz,-77),(2,y-dz,-100+dz),
                        (19,y,-77+dz),(17,y,-36)],.78,'loom')
        else:
            # Connected leads terminate on the stationary Q423 feedthrough,
            # above the moving shield and clear of the extraction path.
            a=math.radians(7.5+15*(j-2))
            dx,dy=39.5*math.cos(a),39.5*math.sin(a)
            tails.cable([(-17,y,-36),(-20,y,-50),(-34,y,-55),(-45,dy,-43),
                         (dx-100,dy,-37),(dx-105,dy,-56.5)],.78,'loom')


def support(body,top,y):
    """Weighted lab jack with a narrow vertical dovetail and floor pads."""
    body.box((0,y-65,23),(262,274,26),'anodized',bevel=5,hit=True)
    for x in (-110,110):
        for yy in (y-180,y+50):
            body.cyl((x,yy,5),11,10,'rubber',hit=True)
            bolt(body,x,yy,36,4)
    body.box((0,y,(top+36)/2),(41,41,top-36),'brushed',bevel=1.6,hit=True)
    body.box((0,y-24,top-176),(18,8,348),'steel',bevel=1)
    body.box((0,y,49),(66,66,26),'anodized',bevel=2)
    body.box((0,y,top+1.5),(42,42,3),'plastic',bevel=1)
    for k in (-1,1):
        body.box((k*20.5,y,(top+62)/2),(.1,5,top-62),'black')
        for yy in (y-25,y+25):bolt(body,25*k,yy,62,4)


def lift_arm(part,radius,z,y):
    part.box((0,y-35,z),(36,14,39),'anodized',hit=True,bevel=2.8)
    part.box((0,.5*(radius+y-42),z),(19,y-42-radius,14),'brushed',hit=True,bevel=2)
    for x in (-12,12):
        for dz in (-13,13):
            part.cyl((x,y-42.5,z+dz),2.6,1.2,'steel',FACE)


def holder_hub(core):
    hub=core.child('carrier_hub',(0,0,-6))
    park=hub.child('parked_plugs')
    feeds=hub.child('installed_feeds')
    hub.box((0,0,-5),(64,74.5,10),'au',bevel=4,hit=True)
    for x in (-20,20):
        for y in (-25,25):
            hub.cyl((x,y,-33.5),4,47,'au',hit=True)
            hub.cyl((x,y,-13),6.2,6,'au',n=6)
    hub.cyl((0,0,-65),56.7,15,'oxide',n=80,hit=True)
    hub.cyl((0,0,-68),50,12,'au',n=72)
    hub.label('RF',(0,-56.78,-65),9,5,FACE)
    for x,y in circle(49,16):
        bolt(hub,x,y,-57.5,2.3)
    for x,y in circle(39.5,24,7.5):
        for z in (-54,-77):
            hub.cyl((x,y,z),3.25,7,'au',n=6)
        hub.cyl((x,y,-83.5),1.95,6.1,'loom')
        # Short parked plug tails stay above the ends of the removable rails.
        park.cable([(x,y,-86),(x,y,-90),(.96*x,.96*y,-93),(.93*x,.93*y,-93.8)],.72,'steel',6)
    # RF looms fan out around the two sides of the four mounting pillars.
    # The service configuration breaks these connections before extraction.
    for s in SIDES:
        for k in range(12):
            ang=(k-5.5)*math.pi/12
            x,y=39.5*math.cos(ang),39.5*math.sin(ang)
            xx,yy=(88+17*(k%3)),13*(-2+k//3+(k>=6))
            feeds.cable([(s*xx,yy,-30),(s*(xx-2),yy,-52-2*(k%3)),
                         (s*66,1.45*y,-51),(s*(x+12),1.33*y,-34),(s*x,y,-50.5)],.81,'loom',6)
            # Route the front fan to the top/side connectors; bottom
            # jumpers come around the far side of each 9 mm rail.
            if k<3:
                px,pz=s*(1.5+k*3),-131.06
                way=[(s*x,y*.85,-102),(px,-26,-123)]
            elif k<9:
                px,pz=s*17.94,-141.5-(k-3)*3
                way=[(s*37,y*.72,-102),(s*(26.5+k),-19,-118),(px+s*5,-27,pz+5)]
            else:
                px,pz=s*(7.5-(k-9)*3),-166.94
                way=[(s*29,24,-109),(s*(35.5+2.1*(k-9)),0,-148),
                     (s*29,-22,-167.5-2.4*(k-9)),(px,-26,-171)]
            feeds.cyl((px,-15.3,pz),1.31,5.8,'loom',FACE,n=12)
            feeds.cable([(s*x,y,-86),*way,(px,-18,pz)],.59,'silver',6)
    for s in SIDES:
        # Short front-open saddles; the two guide pins slide free towards -Y.
        hub.box((28*s,0,-88),(9,10,28),'au',bevel=1,hit=True)
        hub.box((28*s,6.5,-111),(9,4,18),'brass',bevel=.5,hit=True)
    card=hub.child('carrier',(0,0,-149))
    card.joint('carrier',FRONT,0,103,kind='slide',mass=.093,title='24-port carrier · withdraw')
    carrier(card,94)
    # Disconnected at the feedthrough in this service state. Sleeved
    # jumpers remain plugged into the carrier and move with it.
    leads=card.child('jumpers')
    for s in SIDES:
        leads.box((s*13.5,-10,38),(22,7,6),'brass',bevel=.8)
        rod(leads,(28*s,0,38),(22*s,-10,38),1.9,'au')
        for k in range(6):
            z,x=(k-2.5)*3,s*17.94
            end=s*(21-3*k)
            leads.cyl((x,-16,z),1.31,7,'loom',FACE)
            leads.cable([(x,-19,z),(x,-24,z+3),(x+s*(7-k*2),-27,z+15),
                        (end,-22,26),(end,-10,35)],.6,'steel',6)
            leads.cyl((end,-10,42),1.38,4,'au',n=6)

    shield=hub.child('shield')
    shield.joint('shield',DOWN,0,175,kind='slide',mass=.74,start=175,title='Carrier shields · lower')
    for ro,ri,mat,h in [(53.8,51.65,'brushed',143),(50.7,48.55,'silver',141),(48.05,45.75,'cu',139)]:
        shield.ring((0,0,-72.5-h/2),ro,ri,h,mat,n=72)
    # One hollow contact envelope preserves the entire access cavity.
    for x,y in circle(49.75,24):
        shield.contact('box',(x,y,-144),(8.0,13.7,142.88),(0,0,math.degrees(math.atan2(y,x))))
    shield.cyl((0,0,-219),53.9,7,'nickel',hit=True,n=72)
    for z in (-76,-213.25):shield.ring((0,0,z),54.6,53.5,4,'silver',n=72)
    for a in (45,135,225,315):
        x,y=math.cos(math.radians(a)),math.sin(math.radians(a))
        shield.box((53.8*x,53.8*y,-142),(2.2,6.5,129),'nickel',(0,0,a),bevel=1.1)
        shield.cyl((52.65*x,52.65*y,-72.53),1.65,.16,'oxide')
        for z in (-81,-198):trim_screw(shield,(54.9*x,54.9*y,z),(0,90,a),1.6)
    for x in (-1,1):
        # Lift brackets stand proud of the cylinder, as on the removable can.
        shield.box((62*x,0,-145),(5,11,71),'steel',bevel=2,hit=True)
        for z in (-112,-178):
            shield.box((57*x,0,z),(12,11,5),'steel',bevel=1,hit=True)
    shield.site('shield_grip',(-62,0,-145))
    ret=screw(shield,'retainer',(0,0,-225.6),(180,0,0),'Shield retainer · unscrew',7.5,6.2)
    ret.joints[0]['start']=720
    jack=shield.child('lift_arm')
    lift_arm(jack,54,-205,149)
    jack.ring((0,0,-205),56.5,53.9,8,'anodized',n=72)
    # Receiving fork outside the shield envelope, attached to the same jack.
    fork=hub.child('receiver_fork')
    fork.box((55.5,149,-212),(70,11,9),'brushed',bevel=1.5,hit=True)
    fork.box((86.5,23,-212),(11,246,9),'anodized',bevel=1.5,hit=True)
    fork.box((27.5,-99,-212),(126,10,9),'brushed',bevel=1.5,hit=True)
    for s in SIDES:
        fork.box((s*28,-99,-202),(12,58,11),'anodized',bevel=1.5,hit=True)
        fork.box((s*28,-99,-196.25),(11,56,.5),'rubber')


def dilution(b):
    mxc=1060
    root,core=stack(b,mxc,True)
    enclosure(root,mxc)
    for side in SIDES:wiring(core,side)
    support(root.child('service_jack'),900,149)
    holder_hub(core)
    service=['lab.'+x for x in ('service_jack','receiver_fork','lift_arm','rf_rack','rf_saddle',
                                 'parked_plugs','jumpers','loops_left','loops_right')]
    b.layer('Warm service',CANS+SHROUDS+['lab.installed_feeds'],
            'Cans off. The exchange jack supports the shields; the cable ends are parked.')
    for name,hide,note in [
        ('Installed',[],'Outer vacuum jacket and internal shields installed.'),
        ('Radiation shields',CANS,'Vacuum jacket off. Each nested shell hangs from a cold stage.'),
        ('Wired stack',CANS+SHROUDS,'Both RF modules are seated and connected to the shielded holder.'),
        ('Carrier wiring',CANS+SHROUDS+['lab.shield','lab.retainer'],
         'Concentric covers removed to show the 24 patch cables.')]:
        b.layer(name,service+hide,note,static=True,pose={'lab.shield':0,'lab.retainer':0})
    b.robot=(0,-45,855)
    b.view('Service frame',(1232,-4059,1742),(0,0,1170))
    b.view('Mixing chamber',(-318,-721,918),(0,0,1057),hide=['lab.frame'])
    b.view('Sample holder',(200,-558,833),(0,0,848))
    b.view('Carrier',(64,-238,928),(0,-40,907))
    b.view('Wiring port',(-460,-925,1160),(-171,0,1294))
    b.view('Exposed stack',(650,-2410,1100),(0,0,1490),hide=['lab.frame'])
    b.view('Vacuum jacket',(900,-4037,1520),(0,0,1177),layer='Installed')
    b.view('Cold shields',(560,-2220,1395),(0,0,1375),hide=['lab.frame','lab.thermal_front'],
           layer='Radiation shields')
    b.view('Mixing plate and RF links',(277,-708,856),(0,0,1192),hide=['lab.frame'],layer='Wired stack')
    b.view('24-channel holder',(89,-273,864),(0,-6,943),layer='Carrier wiring')
    b.view('Through the cold stages',(0,-2360,1373),(0,0,1373),hide=['lab.frame'],
           layer='Installed',section=('y',0))
    b.view('Sample shields · section',(235,-84,935),(0,0,929),layer='Wired stack',section=('-x',0))
    b.view('Pulse tube and heat straps',(-192,-780,1590),(0,0,1840),hide=['lab.frame'],layer='Wired stack')
    shell,card,nut,loom,lock=['lab.'+s for s in ('shield','carrier','retainer','wiring','loom_screw')]
    b.gate(shell,{card:(0,.8),nut:(720,12)},'Seat the carrier and back off the shield retainer first.')
    b.gate(nut,{shell:(0,.8)},'Raise the shields to their flange before turning the retainer.')
    b.gate(card,{shell:(175,2)},'Lower the shields fully to clear both carrier rails.')
    b.gate(loom,{lock:(720,12)},'Back off the RF keeper before withdrawing the wiring module.')
    b.gate(lock,{loom:(0,.9)},'Seat the left RF module before turning its keeper.')
    b.task('expose','Expose and withdraw the sample carrier',
           'Release the shields, lower them clear of the sample and slide the 24-port carrier forward.',
           [('Back off the bottom retainer two turns',{nut:(720,8)}),
            ('Lower the concentric shields',{shell:(175,1.5)}),
            ('Withdraw the carrier along the service guide',{card:(103,1)})],
           start={shell:0,nut:0},view='Sample holder')
    b.task('seat','Install and shield a carrier',
           'Seat both rails before raising and retaining the magnetic shield.',
           [('Slide the carrier into both saddles',{card:(0,.5)}),
            ('Raise the shields to the red flange',{shell:(0,.55)}),
            ('Tighten the bottom retainer',{nut:(0,7)})],
           start={card:103},view='Sample holder')
    b.task('wiring','Reseat a side-loading wiring module',
           'Withdraw one preassembled RF loom, return its blocks to the matching notches, then secure the keeper.',
           [('Release the keeper below the left slot',{lock:(720,8)}),
            ('Slide the module out to the left',{loom:(260,2)}),
            ('Return the loom to all five notches',{loom:(0,.5)}),
            ('Secure the keeper',{lock:(0,7)})],view='Wiring port',robot=(-180,-34,1080))
    b.notes=[
        'In the warm service setup, the outer vacuum jacket is off. The two side-loading ports are for wiring, not samples.',
        'The 294 mm mixing plate and sample shield envelope follow published dimensions. Stage spacing comes from a published cutaway. Frame, port details and shield thicknesses are estimates. Small bores are visual; the wiring notches have open contacts.',
        'The exchange jack, fork, guides, coupled shield layers and captive hand screws represent laboratory service fixtures. Carrier leads are unplugged at the feedthrough. Cables are visual; cooling and microwave signals are not modeled.'
    ]


def sleeve(front,back,z,h,ro,ri,mat,contact=True):
    """Annular tube in two halves for section views; bore open in MuJoCo."""
    if contact:
        # Contact-only sectors with inner faces tangent to the opening.
        for i,(x,y) in enumerate(circle((ri+ro)/2,24,7.5)):
            part=front if y<0 else back
            if part is not None:
                part.contact('box',(x,y,z),(ro-ri,2*ro*math.sin(math.pi/24),h),(0,0,7.5+i*15))
    angles=np.linspace(0,math.pi,49)
    verts,faces=[],[]
    # Reuse a centered back half on both sides. Separate normals at each
    # machined edge; outward winding on all four surfaces.
    section=[(ro,-h*.5),(ro,h*.5),(ri,h*.5),(ri,-h*.5)]
    for start,end in zip(section,section[1:]+section[:1]):
        first=len(verts)
        for a in angles:
            for r,t in [start,end]:
                verts.append([round(r*math.cos(a),5),round(r*math.sin(a),5),t])
        for k in range(first,len(verts)-2,2):
            faces.extend([[k,k+2,k+1],[k+1,k+2,k+3]])
    for side in (1,-1):
        k=len(verts)
        verts.extend([side*r,0,t] for r,t in (section if side>0 else section[::-1]))
        faces.extend([[k,k+1,k+2],[k,k+2,k+3]])
    for body,a in [(front,180),(back,0)]:
        if body is not None:
            body.part(['mesh',verts,faces],(0,0,z),(0,0,a),mat)


def wordmark(body,z,ro):
    """Paint the block lettering on the cylindrical jacket, not a flat card."""
    paths={
        'C':[[(.46+.46*math.cos(t),.52+.52*math.sin(t)) for t in np.linspace(.78,math.tau-.78,26)]],
        'R':[[(0,0),(0,1),(.56,1),(.76,.95),(.86,.84),(.86,.65),(.76,.52),(.59,.46),(0,.46)],
             [(.48,.46),(.9,0)]],
        'Y':[[(0,1.02),(.47,.49),(.94,1.02)],[(.47,.49),(.47,0)]],
        'O':[[(.46+.48*math.sin(t),.52+.52*math.cos(t)) for t in np.linspace(0,math.tau,32)]]}
    verts,faces=[],[]
    for col,char in enumerate('CRYO'):
        x=(col-1.5)*61-14
        for stroke in paths[char]:
            a=np.asarray(stroke,dtype=float)
            d=np.diff(a,axis=0)[:,::-1]*(-1,1)
            t=d/np.linalg.norm(d,axis=1)[:,None]
            closed=np.allclose(a[0],a[-1])
            prev=np.vstack((t[-1 if closed else 0],t))
            after=np.vstack((t,t[0 if closed else -1]))
            miter=.081*(prev+after)/(1+np.sum(prev*after,axis=1))[:,None]
            start=len(verts)
            # Keep chord error below the lacquer thickness at long edges.
            for j in range(len(a)-1):
                for u in np.linspace(0,1,7)[:7 if j==len(a)-2 else 6]:
                    for s in SIDES:
                        xy=a[j:j+2]+s*miter[j:j+2]
                        dx,dy=(1-u)*xy[0]+u*xy[1]
                        rad=(x+44*dx)/ro
                        verts.append(((ro+.33)*math.sin(rad),-(ro+.33)*math.cos(rad),z+46*dy))
            for i in range(start,len(verts)-2,2):faces.extend(((i,i+2,i+1),(i+1,i+2,i+3)))
    body.mesh(np.round(verts,4),faces,'dial')
    t=-153/ro
    body.ring(((ro+.1)*math.sin(t),-(ro+.1)*math.cos(t),z+41),
              12.2,5.5,1.45,'blue',(90,0,math.degrees(t)),n=32)


CANS=['lab.cans','lab.can_back']
SHROUDS=['lab.thermal_front','lab.thermal_back']


def enclosure(root,mxc,*,loader=False,magnet=False):
    """Only the bottom-loader cart works with the vacuum jacket installed."""
    cans=root.child('cans')
    back=root.child('can_back')
    bottom=-648 if magnet else (-360 if loader else -438)
    for lo,hi,ro in [(497,1045,258),(bottom,497,206)]:
        sleeve(cans,back,mxc+(hi+lo)/2,hi-lo,ro,ro-7,'enamel',loader)
    for z,ro,ri,mat in [(1038,281,249,'steel'),(497,274,199,'enamel'),
                        (bottom,211,48 if loader else .1,'steel' if loader else 'enamel')]:
        sleeve(cans,back,mxc+z,14,ro,ri,mat,loader)
        for x,y in circle(ro-7,24,7.5):bolt(cans if y<0 else back,x,y,mxc+z-7,4.45,-1)
    for z,ro,mat in [(1031,275,'brushed'),(1028,261,'enamel'),(509,271,'enamel'),
                     (506,270,'steel'),(491,270,'brushed'),(488,266,'enamel'),(bottom+34,207,'enamel')]:
        sleeve(cans,back,mxc+z,3.1,ro,ro-15,mat,False)
    for x,y in circle(265,6):
        half=cans if y<0 else back
        half.cyl((x,y,mxc+489),4.8,42,'steel')
        half.cyl((x,y,mxc+478),7.5,8,'steel',n=6)
        for s in SIDES:
            rod(half,(x,y,mxc+478),(x+13*s,y,mxc+463),2.7,'steel')
    wordmark(cans,mxc+828,258)
    # Stage-mounted radiation shields are separate from the vacuum can.
    front=root.child('thermal_front')
    rear=root.child('thermal_back')
    ri=47 if loader else .1
    for low,high,ro,inner,mat in [
            (520,870,219,215,'brushed'),(516,520,219,185,'brushed'),
            (bottom+32,516,189,185,'brushed'),(bottom+28,bottom+32,189,ri,'brushed'),
            (bottom+60,585,173,169,'au'),(bottom+56,bottom+60,173,ri,'au'),
            (-231 if magnet else bottom+84,322.5,157,154,'au'),
            (-234 if magnet else bottom+81,-231 if magnet else bottom+84,157,35 if magnet else ri,'au')]:
        sleeve(front,rear,mxc+(low+high)/2,high-low,ro,inner,mat,False)


def loader_port(root):
    # Upper and lower gate collars remain visible when the cans are hidden.
    port=root.child('gate_port')
    for z,r,h in [(1007,75,12),(995,59,12),(963,60,30),(941.5,80,13)]:
        port.ring((0,0,z),r,46,h,'steel',hit=True,n=72)
    for x,y in circle(68,8,22.5):
        bolt(port,x,y,948,3)
    port.ring((0,0,934.55),53,47,.9,'rubber',n=72)
    # Slide travels into a hollow side pocket with unobstructed central bore.
    port.box((0,-53,983.5),(115,12,11),'brushed',hit=True)
    for x in SIDES:
        port.box((x*53,68,983.5),(11,230,11),'brushed',hit=True)
    for z in (976.5,990.5):
        port.box((0,124, z),(117,119,3),'steel',hit=True)
    port.box((0,185.5,983.5),(116,5,16),'steel',hit=True)
    for x in SIDES:
        rod(port,(x*44,188,983.5),(x*44,251,983.5),6,'brushed')
    port.box((0,238,983.5),(71,98,38),'anodized',bevel=4,hit=True)
    for x,y in circle(66,8,22.5):bolt(port,x,y,1001,4,-1)
    for zz,rr in ((997,59),(958,60),(970,60)):
        port.ring((0,0,zz),rr+.72,rr,2.2,'brushed',n=96)
    for s in SIDES:
        for y in (80,113,147,173):bolt(port,s*52,y,992,2.9)
        port.cyl((s*41,235,986),7,13,'brass',(0,90,0),n=6)
        port.cable([(s*48,235,986),(s*79,231,988),(s*98,222,1037),
                    (s*60,242,1159),(s*33,215,1191)],4.1,'black')
        port.box((s*33,210,1191),(24,16,29),'brushed',bevel=2.2)
    blade=port.child('blade',(0,0,983.5))
    blade.joint('gate',(0,1,0),0,110,kind='slide',mass=.54,title='Gate valve · open')
    blade.box(O,(94,94,8),'brushed',bevel=1,hit=True)
    blade.ring((0,0,4),45,43,1,'rubber',n=48)
    rod(blade,(0,47,0),(0,193,0),3,'steel')
    blade.site('gate_center')
    receiver=root.child('receiver',(0,0,1370))
    receiver.cyl((0,0,1.2),45,5.6,'au',hit=True,n=72)
    receiver.ring((0,0,-7.8),45,39.1,12.4,'au',n=80)
    receiver.ring((0,0,-2.8),39.1,37.8,2.4,'brushed',n=80)
    for x,y in circle(42,14):bolt(receiver,x,y,-14,1.9,-1)
    for side in SIDES:
        for k in range(7):
            y=(k-3)*9.
            x=side*math.sqrt(45**2-y**2)
            receiver.cable([(x,y,-6),(x+side*12,y,-11),(side*76,y,-38),
                            (side*104,y,-29),(side*110,y,-10)],1.4,'loom',8)
            receiver.cyl((x+side*1.9,y,-6),2.9,6,'brass',(0,90,0),n=6)
    receiver.site('insert_seat',(0,0,-4))


def toggle(cart,s,name):
    # The operating lever swivels outwards to release. A cam follower
    # withdraws the pad sideways far enough to clear the docking flange.
    pivot=cart.child('pivot_'+name,(s*149,0,893))
    pivot.box((-s*30,0,0),(62,32,26),'brushed',bevel=3,hit=True)
    cam=pivot.child('cam_'+name)
    cam.joint(name,(0,-s,0),0,52,start=52,mass=.16,
              title=('Left' if s<0 else 'Right')+' clamp · release')
    cam.cyl(O,13,41,'steel',FACE)
    for sign in SIDES:
        cam.box((s*3,sign*19,-23),(14,4,53),'silver',bevel=1)
        for x,z in [(0,0),(s*3,-42)]:
            cam.cyl((x,sign*21.3,z),6,3,'nickel',FACE,n=32)
            cam.cyl((x,sign*23,z),4.6,2,'steel',FACE,n=6)
            cam.cyl((x,sign*24.05,z),1.9,.25,'anodized',FACE,n=6)
        pivot.box((-s*26,sign*15.3,4),(57,3,27),'silver',bevel=1.4)
        for x,z in [(-s*38,-3),(-s*38,12)]:trim_screw(pivot,(x,sign*17,z),(-sign*90,0,0),3)
    cam.box((s*2,0,-24),(12,18,28),'red',bevel=2)
    cam.box((s*2,0,-30),(12,11,17),'black',bevel=1)
    cam.box((s*4,0,-46),(16,40,13),'brushed',bevel=3)
    cam.box((s*4,0,-99),(24,25,100),'rubber',hit=True,bevel=9)
    for yy in (-12.2,12.2):cam.box((s*4,yy,-98),(16,2.2,85),'blue',bevel=1.08)
    cam.contact('box',(s*3,0,-30.25),(14,42,33.5))
    cam.site(name+'_grip',(s*4,0,-100))
    hook=cart.child('hook_'+name,(s*94,0,911))
    hook.joint(name+'_hook',(s,0,0),0,30,kind='slide',follow=(name,30/52),mass=.063)
    hook.box((0,0,16.85),(8,18,43.3),'silver',bevel=2,hit=True)
    hook.box((-s*11,0,41.5),(30,18,8),'steel',bevel=1,hit=True)
    hook.cyl((0,0,0),6,27,'steel',FACE)
    hook.cyl((0,0,49),3.8,9.4,'brushed')
    hook.cyl((0,0,46.5),6.2,3.9,'steel',n=6)
    for k in range(5):hook.ring((0,0,49+k),4.22,3.72,.44,'silver',n=24)


def loader_cart(root):
    cart=root.child('cart')
    cart.joint('cart',FRONT,0,435,start=320,kind='slide',mass=27,title='Loader cart · roll out')
    cart.joints[0]['speed']=230
    # Twin casters, foot brakes, rolling outriggers. Each swiveling fork is
    # fixed in the straight-ahead position on this guided workspace.
    for s in SIDES:
        x=s*177
        cart.box((x,-71,95),(33,403,25),'black',bevel=9,hit=True)
        for y in (-244,102):
            cart.cyl((x,y,76),19,24,'plastic')
            cart.box((x,y,47),(24,61,47),'plastic',bevel=9)
            cart.box((x,y-34,26),(26,38,8),'blue',bevel=3)
            for k in SIDES:
                cart.cyl((x+k*20,y,38),38,15,'rubber',(0,90,0),hit=True)
                cart.cyl((x+k*28,y,38),32.4,3,'plastic',(0,90,0))
                cart.cyl((x+k*30,y,38),12,2,'anodized',(0,90,0))
                cart.ring((x+k*29.8,y,38),31.5,29,1.2,'black',(0,90,0),n=48)
            cart.cyl((x,y,82),20.8,5.8,'brushed')
            bolt(cart,x,y,107.6,5.6)
            for dy in range(5):
                cart.box((x,y-31-4*dy,30),(22,2,1.8),'blue',bevel=.84)
    for y in (-153,26):
        cart.box((0,y,103),(355,21,22),'black',bevel=4,hit=True)
    panels=cart.child('cart_panels')
    back=cart.child('chassis')
    back.box((0,-93,106),(240,187,20),'black',bevel=6,hit=True)
    sleeve(None,back,106,20,123,.2,'black')
    for side in SIDES:
        panels.box((side*119,-91.5,469),(8,183,722),'anodized',hit=True,bevel=2)
        panels.box((side*108,-186,469),(32,23,722),'enamel',hit=True,bevel=3)
        panels.box((side*132,-77,380),(20,91,10),'blue',bevel=5,hit=True)
        panels.label('SAMPLE',(side*123.3,-116,780),61,16,(90,0,side*90))
        panels.label('EXCHANGE',(side*123.3,-116,761),61,16,(90,0,side*90))
    sleeve(None,back,469,722,123,115,'anodized')
    sleeve(None,back,130,6,124.4,121,'black',False)
    sleeve(None,back,824,4,124.4,121,'black',False)
    panels.box((0,-190,469),(191,10,722),'black',hit=True,bevel=4)
    panels.box((0,-195.3,711),(30,1.5,119),'blue',bevel=.7)
    for i in range(5):
        panels.cyl((0,-203,666+i*22),8,15,'black',FACE)
        panels.cyl((0,-210.8,666+i*22),2,.4,'green' if i==4 else 'darkglass',FACE)
    panels.box((0,-196,557),(16,2,90),'white',bevel=1)
    panels.box((0,-252,271),(110,120,340),'anodized',bevel=6,hit=True)
    panels.label('VACUUM  /  I/O',(0,-312.3,130),77,9,FACE)
    for i in range(6):
        z=273+27*i
        panels.cyl((17,-315,z),10.6,6,'silver',FACE,n=6)
        panels.ring((17,-321,z),8,6.6,7,'silver',FACE,n=32)
        for r in (0,1,2):panels.ring((17,-321-r,z),8.3,7.92,.43,'steel',FACE,n=24)
        panels.cyl((17,-319,z),6.5,2,'plastic',FACE)
        for dx,dz in circle(3.8,6):
            panels.cyl((17+dx,-321,z+dz),.65,2.9,'au',FACE,n=8)
        panels.label('L'+str(1+i),(38,-312.15,z),7,5,FACE)
    panels.box((-19,-315,349),(13,6,40),'brushed',bevel=2)
    panels.box((-19,-318,349),(7.5,1.7,27),'black',bevel=.8)
    for dx in SIDES:
        for i in range(9):panels.cyl((-19+dx*1.55,-319,338+2.65*i+dx*.6),.48,1.2,'au',FACE,n=8)
    for z in (273,306,393,408,168):
        panels.cyl((-19,-317,z),5,10,'steel',FACE,n=6)
        panels.cyl((-19,-322,z),3,2,'black',FACE)
    for z in (422,254,153,111):
        for x in SIDES:trim_screw(panels,(x*45,-312.56,z),FACE,2.15)
    panels.cyl((18,-317,170),13,10,'brushed',FACE,n=32)
    panels.cyl((18,-324,170),11,6,'silver',FACE,n=6)
    panels.cyl((18,-327.25,170),7.7,.8,'black',FACE)
    panels.label('VAC IN      HE RETURN',(0,-312.2,191),65,6,FACE)
    for x in (-82,82):
        for z in (131,355,571,806):
            panels.cyl((x,-196,z),3,2,'steel',FACE)
            panels.cyl((x,-197,z),1.5,.2,'black',FACE,n=6)
    sleeve(panels,back,833,9,127,46,'black')
    panels.box((0,-130,833),(266,164,9),'black',bevel=3,hit=True)
    panels.cyl((0,-182,842),17,6,'gold')
    panels.cyl((0,-182,850),12,14,'red')
    panels.cyl((0,-182,857),14,3,'red')
    for s in SIDES:
        # Exposed handles stand clear of the toggle lever's sweep.
        x=s*168
        for y in (-185,-100):rod(panels,(s*124,y,830),(x,y,830),6,'black',True)
        rod(panels,(x,-185,830),(x,-100,830),7.5,'rubber',True)
        cart.site(('left' if s<0 else 'right')+'_push',(x,-142,830))
    for z,ro,ri,h,mat in [(872,88,48,72,'black'),(915,85,46,16,'brushed'),
                           (928,72,46,11,'silver'),(491,62,47,681,'steel')]:
        sleeve(panels,back,z,h,ro,ri,mat)
    panels.box((0,-107,886),(100,46,95),'anodized',bevel=6,hit=True)
    panels.box((0,-113,928.5),(111,53,18),'brushed',bevel=1.5)
    for s in SIDES:
        panels.box((36*s,-132,876),(33,8,78),'silver',bevel=.75)
        for x in (22,49):bolt(panels,s*x,-126,937.5,3)
        panels.box((s*22,-134,878),(2.1,6,75),'brushed',bevel=.6)
        panels.cyl((s*32,-101,944),6.8,14,'steel',n=6)
        panels.ring((s*32,-101,959),12.9,8.1,7,'steel',FACE,n=32)
    panels.box((0,-132,876),(28,8,78),'brushed',bevel=1)
    panels.label('SERVICE',(0,-139.64,925),42,6,FACE,'#1a2025')
    for x,y in circle(65,8,22.5):
        panels.cyl((x,y,933.45),2.91,.15,'black',n=24)
    for ro in (59.7,48.7):sleeve(panels,back,933.51,.12,ro,ro-.22,'brushed',False)
    for s in SIDES:
        toggle(cart,s,'left' if s<0 else 'right')
    return cart


def insert(cart):
    tube=cart.child('capsule',(0,0,917))
    tube.joint('insert',UP,0,449,kind='slide',mass=2.1,title='78 mm insert · lift')
    tube.joints[0]['speed']=146
    tube.site('insert_face')
    tube.cyl((0,0,-8),38.7,16,'au',n=72)
    tube.contact('cyl',(0,0,-8.05),(38.7,15.9))
    tube.cyl((0,0,-310),38.7,10,'au',hit=True,n=72)
    tube.cyl((0,0,-538),21,446,'steel',hit=True,n=48)
    tube.cyl((0,0,-326),29,22,'brass')
    # End face geometry is based on the BF78 option, not the legacy FSE photo.
    for x in (-6.72,6.72):
        tube.box((x,0,.41),(9.8,36.32,.82),'silver',bevel=.32)
        tube.box((x,0,.88),(7.4,27.8,.14),'anodized')
        for s in SIDES:
            tube.box((x+s*4,0,1.5),(.46,27.9,1.36),'nickel',bevel=.18)
            tube.box((x,s*14.05,1.5),(8.32,.48,1.36),'nickel',bevel=.18)
        for s in SIDES:
            tube.cyl((x,s*16,1.44),1.55,1.28,'brushed',n=6)
            tube.cyl((x,s*16,2.04),.65,.11,'black',n=16)
        for y in range(-6,7):
            for dx in (-1.6,0,1.6):tube.cyl((x+dx,2*y,1.45),.32,1.,'au',n=8)
    for x,y in circle(34,8):
        tube.ring((x,y,.06),2.85,1.85,.12,'brass',n=32)
        tube.cyl((x,y,.01),1.96,.05,'anodized',n=24)
    for s in SIDES:
        for x in (18*s,26*s):
            for j in range(6):
                y=7*(j-2.5)
                tube.ring((x,y,.91),2.85,2.15,1.84,'silver',n=32)
                tube.ring((x,y,.24),3.15,2.75,.39,'steel',n=32)
                tube.cyl((x,y,.17),2.12,.33,'black')
                tube.cyl((x,y,.86),.49,1.1,'au')
        tube.box((s*35.7,0,-160.5),(4,13,289),'au',hit=True,bevel=.7)
        for z in range(-290,-19,12):
            tube.cyl((s*35.7,-6.52,z),1.15,.1,'black',FACE,n=10)
    rack=tube.child('payload',(0,0,-188),(0,90,0))
    carrier(rack,67)
    for side in SIDES:
        for z in (-160,-216):
            tube.cyl((side*34,0,z),2.1,4.5,'steel',(0,90,0))
            tube.cyl((side*37.76,0,z),1.45,.11,'black',(0,90,0),n=6)
        for z in (-40,-274):
            if side>0:tube.box((0,7.4,z),(69,4,6),'au',bevel=1.1)
            trim_screw(tube,(side*29,5.2,z),FACE,1.32)
    # Removable, split 78 mm insert jacket. A real bore surrounds the
    # payload; the drawing also shows the back as a semicylindrical tray.
    sleeve(tube.child('insert_front'),tube.child('insert_back'),-160.5,289,39,37.9,'au')
    # Wires move with both the carrier and the contact head.
    for k in range(6):
        for side in SIDES:
            x=side*17.94
            z=-188+3*(k-2.5)
            tube.cyl((x,-15,z),1.38,5,'loom',FACE)
            tube.cable([(x,-17,z),(x+side*4,-23,z+5),(side*(13+k*1.85),-22,z+27),
                        (side*(15+k*1.75),-17,-57),(side*26,7*(k-2.5),-16)],.62,'steel',6)
            xx=side*(k%3+.5)*3
            zz=-188+(17.94 if k<3 else -17.94)
            yy=-24 if k<3 else -29
            tube.cyl((xx,-15,zz),1.31,5,'loom',FACE)
            tube.cable([(xx,-17,zz),(xx,yy,zz+6),(xx,yy,-144),
                        (side*(3.4+1.75*k),-17,-56),(side*18,7*(k-2.5),-16)],.6,'silver',6)


def loader(b):
    root,_=stack(b,1380)
    enclosure(root,1380,loader=True)
    loader_port(root)
    insert(loader_cart(root))
    cart,left,right,gate,lift=['lab.'+x for x in ('cart','left','right','gate','insert')]
    for j in (gate,lift):b.motor(j)
    b.gate(cart,{left:(52,1),right:(52,1),gate:(0,.65),lift:(0,.8)},
           'Retract the insert, close the gate and open both docking clamps.')
    for clamp in (left,right):
        b.gate(clamp,{cart:(0,.85),gate:(0,.65),lift:(0,.8)},
               'Center the cart, retract the insert and close the gate.')
    b.gate(gate,{cart:(0,.85),left:(0,1),right:(0,1),lift:(0,.8)},
           'Lock both clamps on the docked cart. Keep the insert below the gate.')
    b.gate(lift,{cart:(0,.85),gate:(110,.9),left:(0,1),right:(0,1)},
           'Clamp the cart and open the gate completely.')
    b.robot=(0,-155,880)
    half=['lab.cans','lab.thermal_front','lab.cart_panels','lab.insert_front']
    installed={cart:0,left:0,right:0,gate:110,lift:449}
    b.layer('Installed')
    b.layer('Cold stages',CANS+SHROUDS,'Vacuum jacket and radiation shields hidden.')
    b.layer('Open front',half,'Front half of each shell and cart hidden. The gate and insert remain live.')
    b.layer('Carrier seated',half+['lab.frame'],
            'Clamps closed, valve open and insert docked to the mixing plate.',static=True,pose=installed)
    b.layer('Cart docked',[], 'The two toggle clamps secure the cart to the gate flange.',
            static=True,pose=installed)
    b.layer('Insert exposed',['lab.frame','lab.cart_panels','lab.insert_front'],
            'Cart and cartridge opened for inspection with the insert retracted.',static=True)
    b.view('Installed frame',(1190,-4190,1740),(0,0,1280))
    b.view('Sample exchange cart',(1421,-1840,1125),(0,-245,629),hide=['lab.frame'])
    b.view('Docking clamps',(531,-1117,1215),(0,-200,886))
    b.view('Insert cutaway',(569,-1650,1105),(0,-105,1030),
           hide=['lab.frame'],layer='Open front')
    b.view('Exchange port',(-431,-197,817),(0,76,982))
    b.view('Through valve and cart',(0,-2036,856),(0,0,856),
           hide=['lab.frame'],layer='Cart docked',section=('y',0))
    b.view('Docked carrier',(102,-727,1262),(0,0,1194),hide=['lab.gate_port'],layer='Carrier seated')
    b.view('Paired lever clamps',(-720,-477,1004),(0,0,898),hide=['lab.frame'],layer='Cart docked')
    b.view('24-port insert',(43,-714,753),(0,-320,746),layer='Insert exposed')
    b.view('Connector pins',(-79,-366,1055),(0,-321,922))
    b.view('Cart connector panel',(76,-1151,327),(0,-633,283))
    b.view('Insert section',(0,-662,1201),(0,0,1201),hide=['lab.frame'],
           layer='Cart docked',section=('y',0))
    b.task('load','Dock the cart and load the sample',
           'Align the insert with the bottom port, engage both hand clamps, then raise the insert past the open valve.',
           [('Roll the cart under the bottom port',{cart:(0,.5)}),
            ('Lock both clamps',{left:(0,.65),right:(0,.65)}),
            ('Open the gate valve',{gate:(110,.5)}),
            ('Lift the insert to its mixing chamber seat',{lift:(449,.6)})],
           view='Docking clamps')
    b.task('recover','Recover the insert and undock',
           'Lower the carrier clear of the valve, isolate the port, then take the cart to the service position.',
           [('Retract the insert into the cart',{lift:(0,.55)}),
            ('Close the gate',{gate:(0,.5)}),
            ('Release both clamps',{left:(52,.65),right:(52,.65)}),
            ('Wheel the cart out',{cart:(435,1.6)})],
           start={cart:0,left:0,right:0,gate:110,lift:449},view='Insert cutaway')
    b.notes=[
        'A bottom-loading configuration. The carrier travels through a gate below the outer can, not through a side wiring port.',
        'Insert and module dimensions follow published specifications. The cart, valve, pin contacts and lift distance are estimates. Cart travel uses a straight guide; cam followers approximate the two toggle clamps.',
        'Powered gate and insert movements are interlocked. Pressure, precooling, electrical continuity and cable dynamics are not simulated. Cutaways hide surfaces but keep their contacts.'
    ]


def component(body,name,mat='au',pos=O,rot=FACE):
    body.bench.cad(body,'scanning_squid/step/'+name+'.stp',mat,pos,rot,center=False)


def magnet(base):
    """68 mm bore centered at the sample's height. Removable for service.

    The paper gives the bore diameter and shows the axial and radial
    envelopes. Internal coils stand for the winding packs, not a field model.
    """
    a,b=[base.child('magnet_'+side) for side in ('front','back')]
    h=93
    for t in SIDES:
        sleeve(a,b,h+146*t,12,156,34,'brushed',False)
        sleeve(a,b,h+140*t,3,152,130,'au',False)
        for x,y in circle(143,24,7.5):
            bolt(a if y<0 else b,x,y,h+152*t,3.95,t)
    sleeve(a,b,h,278,41,34,'steel',False)
    sleeve(a,b,h,279,154,146,'steel',False)
    for r_0,r_1,d,mat in [(43,76,274,'oxide'),(76,82,278,'au'),(82,140,274,'cu')]:
        sleeve(a,b,h,d,r_1,r_0,mat,False)
    for z in (0,31,60,93,126,155,186):
        sleeve(a,b,z,2,154.6,153,'brushed',False)
    for x,y in circle(163,4,45):
        side=a if y<0 else b
        side.cyl((x,y,662),3.4,833,'brushed')
        side.cyl((x,y,1080),5.6,10,'au',n=6)
        side.box((x*.948,y*.948,249),(27,18,7.8),'steel',(0,0,math.degrees(math.atan2(y,x))),bevel=2)
        side.cyl((x,y,242),5.4,8,'steel',n=6)
    # Inner light shield beneath the feedthrough box. Match the STEP
    # tube envelope and replace the enlarged service screws with flush
    # heads before fitting it.
    for id in ['light_front','light_back']:
        half=base.child(id)
        pair=(half,None) if id.endswith('front') else (None,half)
        sleeve(*pair,114.16,313.69,31.5,31,'au',False)
        sleeve(*pair,-44.59,3.8,31.5,.1,'au',False)
        sleeve(*pair,-40.79,3.8,30.5,16.5,'au',False)
        sleeve(*pair,272.2,2.4,31.5,29,'au',False)


def puck_screws(housing,side):
    """Use the measured 4.699 mm stagger of the two adjacent screw banks."""
    name='right_bank' if side else 'front_bank'
    for i in range(4):
        offset=5.715*(1 if i%2 else -1)
        z=(i+1)*4.699
        pos=(28.25,offset,z) if side else (offset,-28.25,z)
        grip=housing.child(name+str(i),pos,(0,90,0) if side else FACE)
        joint=name if not i else name+str(i)
        grip.joint(joint,UP,0,1080,follow=(name,1) if i else None,mass=.003,step=15,
                   title=('Right' if side else 'Front')+' screw bank · back out')
        grip.joint(joint+'_lead',UP,0,2.4,kind='slide',mass=.003,follow=(name,.8/360))
        grip.cyl((0,0,-3.38),1.8,5.12,'brass')
        grip.cyl((0,0,1.1),3.4,4,'brass',n=48)
        # Interior of the countersink is intentionally not a solid collider.
        grip.contact('cyl',(0,0,1.8),(3.4,2.6))
        grip.cyl((0,0,3.12),1.79,.09,'black',n=6)
        if not i:
            for x,y in circle(3.34,28):
                grip.cyl((x,y,1.1),.15,3.7,'brass',n=8)
            grip.site(name+'_grip',(0,0,3.13))


def microscope_chassis(base):
    housing=base.child('housing')
    component(housing,'microscope',rot=O)
    # Keep the bottom extraction bore and both inspection windows open.
    # Tangential boxes give a conservative hollow housing, not a solid hull.
    for i,(x,y) in enumerate(circle(27.45,32)):
        angle=i*11.25
        mid=abs((angle+45)%90-45)
        ranges=[(0,57),(101.4,134.425)] if mid<34 and (x>18 or y<-18) else [(0,134.425)]
        for lo,hi in ranges:
            housing.contact('box',(x,y,(lo+hi)/2),(2.23,5.6,hi-lo),(0,0,angle))
    # Service configuration: front and right windows are off, left is closed.
    lids=base.child('inspection_covers')
    for k,side in enumerate([housing,lids,lids]):
        component(side,'microscope_windows',pos=(0,0,51.875),rot=(90,0,-90+k*90))
        for a in (-34,0,34):
            for z in (54.415,103.945):
                phi=180+k*90+a
                v=np.array((math.cos(math.radians(phi)),math.sin(math.radians(phi)),0))
                rot=(0,90,phi)
                side.cyl(v*28.6+(0,0,z),1.1,.54,'brass',rot)
                side.cyl(v*28.87+(0,0,z),.49,.05,'anodized',rot,n=6)
    for side in (False,True):puck_screws(housing,side)
    for s in (0,1):
        rot=FACE if s==0 else (0,90,0)
        for i in range(4):
            dx=5.715*(1 if i%2 else -1)
            z=4.699*(i+1)
            pos=(dx,-26.2,z) if not s else (26.2,dx,z)
            trim_screw(lids,pos,rot,1.65)
    holder=base.child('sample_holder')
    component(holder,'sampleholder',pos=(0,0,134.425),rot=(90,0,-90))
    holder.contact('cyl',(0,0,136.0125),(28.56,3.175))
    holder.contact('cyl',(0,0,119.6),(15.9,29.6))
    holder.contact('box',(0,-11.8,98.8),(16,21,9.2))
    holder.box((0,-11.99,93.852),(15,12,.5),'cu',bevel=.17,hit=True)
    holder.box((0,-11.99,93.301),(10,9,.602),'si',bevel=.08,hit=True)
    for s in SIDES:
        for k in range(5):
            y=-15.99+2*k
            holder.box((6*s,y,93.56),(1.64,.59,.086),'au',bevel=.033)
            holder.cable([(5*s,y,93.18),(5.42*s,y,93.09),(6.32*s,y,93.52)],.027,'au',6)
    holder.site('sample_surface',(0,-11.99,93),(180,0,0))
    # The sample mount is sandwiched between the housing and cold finger.
    cold=base.child('cold_finger',(0,0,137.60))
    component(cold,'coldfinger')
    for z,h,r in [(68.25,136.5,28.55),(275,150,17.78),(352.425,6.35,30)]:
        cold.contact('cyl',(0,0,z),(r,h))
    cold.contact('box',(0,0,168.25),(63.5,69.85,69.85))
    for sign in SIDES:
        component(cold,'coldfinger_windows',pos=(0,sign*31.75,168.275),rot=(-sign*90,0,0))
        for x in (-28.575,28.575):
            for z in (139.7,196.85):
                cold.cyl((x,34.93*sign,z),1.56,.5,'steel',FACE)
                cold.cyl((x,35.21*sign,z),.87,.09,'black',FACE,n=6)
        for k in range(3):
            y=(k-1)*9
            cold.cyl((sign*35,y,168),2.9,6.8,'brass',(0,90,0),n=6)
            cold.cable([(110*sign,y,341),(104*sign,y,292),
                        (70*sign,y+8,220+k*7),(53*sign,y,170),(38*sign,y,168)],.8,'loom')
        for k in SIDES:
            for y in (18*k,27*k):
                cold.cyl((sign*35,y,181),2.9,6.8,'steel',(0,90,0),n=6)
                cold.cable([(110*sign,y,341),(94*sign,y,306),(46*sign,y*1.35,264),
                            (46*sign,y,206),(38*sign,y,181)],.76,'silver')
        for z in (21,116):
            cold.box((sign*12,4,z),(3.55,13,3.42),'brass',bevel=.69)
        for k in (-3,-1,1):
            y=2*k
            points=[(13*sign,y,136),(11.4*sign,y,116),(10*sign,y+2,82),
                    (10*sign,y,57),(12*sign,y+2,21),(8*sign,y,0)]
            cold.cable(points,.66,'capton' if k<0 else 'blue',6)
        cold.cable([(38*sign,0,165),(33*sign,7,144),(15*sign,3,101),
                    (5*sign,-7,50),(6*sign,4,0)],.96,'brushed')
    for x,y in circle(21.59,6,30):bolt(cold,x,y,349.25,3,-1)


def probe_board(body):
    """Color the pads, cantilever and chip of the one-piece STEP board."""
    from kit import REFS
    from cad import triangles
    v,f=triangles(REFS/'scanning_squid/step/squidpcb.stp')
    # Board normal in the original drawing is +Y. Its pads extend 1 µm
    # above the 0.8 mm substrate. Reuse these surfaces, avoiding overlaps.
    height=v[f,1].max(axis=1)
    groups=np.digitize(height,[.8005,.802,1.001])
    for i,mat in enumerate(('pcb','au','cu','si')):
        ids,index=np.unique(f[groups==i],return_inverse=True)
        body.part(['mesh',np.round(v[ids],5).tolist(),index.reshape(-1,3).tolist()],
                  (0,-4.835,85.394),(90,0,90),mat)


def scanner(puck):
    # The CAD base seats 2.413 mm inside the housing: the 2.286 mm
    # hole center in the base then meets the 4.699 mm hole in the shell.
    component(puck,'scannerbase',pos=(0,0,2.413))
    puck.contact('cyl',(0,0,4.699),(23.8,4.572))
    for sign in SIDES:
        puck.contact('box',(sign*20.57,0,14.22),(7.62,16,14.47))
        puck.contact('box',(0,sign*20.57,14.22),(16,7.62,14.47))
    q=puck
    for idx,axis in enumerate([(1,0,0),(0,1,0)]):
        name='coarse_'+('x' if not idx else 'y')
        z=6.985+idx*12.5075
        q.box((0,0,z+3.8),(23,23,7.6),'brushed',bevel=.7,hit=True)
        q.box((0,0,z+7.93),(23,23,.66),'anodized',bevel=.25)
        for x in (-8,8):
            q.cyl((x,-11.62,z+3.8),1.5,.48,'steel',FACE)
            q.cyl((x,-11.9,z+3.8),.72,.11,'black',FACE,n=6)
        q.label('X' if not idx else 'Y',(0,-11.56,z+3.8),3.9,2.9,FACE,'#434854')
        for s in SIDES:
            q.box((s*11.49,0,z+3.1),(.22,14,2.2),'anodized',bevel=.1)
            rod(q,(s*11.62,-6,z+3.1),(s*11.62,6,z+3.1),.53,'steel')
        q=q.child(name).joint(name,axis,-3,3,kind='slide',step=.01,mass=.033,
                               title='Coarse '+name[-1].upper())
        q.box((0,0,z+10.38375),(23.5,23.5,4.2475),'nickel',bevel=.55,hit=True)
    component(q,'scanner_T_bracket',pos=(0,0,32),rot=O)
    q.contact('box',(0,0,33.59),(29,29,3.18))
    q.contact('box',(0,0,50),(27,3.18,30))
    q.box((0,-5.7,52.8),(23.5,8.2,24),'brushed',bevel=.75,hit=True)
    q.box((0,-10,52.8),(23,.4,24),'anodized')
    z=q.child('coarse_z').joint('coarse_z',UP,0,6,kind='slide',mass=.035,step=.01,title='Coarse Z · approach')
    z.joints[0]['speed']=2
    z.box((0,-11.32,51.7),(23.4,2.24,23.9),'nickel',hit=True,bevel=.45)
    component(z,'scanner_L_bracket',pos=(0,-14.028,39.7025))
    z.contact('box',(0,-14,55),(24.4,3.1,30.5))
    # Both glass-ceramic apertures face the back, leaving the bender array
    # behind the vertical positioner. The four spring screw axes coincide.
    for name,y,zz in [('macor_bottomplate',0,70.5),('macor_topplate',8.426,78.9)]:
        component(z,name,'enamel',(0,y,zz),(90,0,180))
        z.contact('box',(0,y,zz+1.5875),(24,16 if y else 31.8,3.175))
    for xx in (-9.779,9.779):
        for yy in (2.769,11.303):
            z.cyl((xx,yy,77),.9,10.4,'brushed')
            bolt(z,xx,yy,82.075,1.75,mat='brass')
            points=[(xx+1.55*math.cos(k*math.pi/4),yy+1.55*math.sin(k*math.pi/4),
                     73.9+k*.099) for k in range(49)]
            z.cable(points,.22,'silver',6)
    for xx in (-9.398,9.398):
        for yy in (-7.366,-13.716):bolt(z,xx,yy,73.675,1.88,mat='brass')
    for side in SIDES:
        z.box((5.08*side,9.5,62.95),(.432,6.35,38.1),'anodized')
        z.box((0,9.5+2.78*side,62.95),(6.35,.432,38.1),'brushed')
        z.box((5.308*side,9.5,56.8),(.032,5.96,23.1),'brass')
    z.box((0,9.5,43.1),(10.16,6.985,1.6),'enamel',bevel=.1)
    z.box((0,9.5,81.7),(7.8,6.25,2.8),'enamel',bevel=.25)
    z.box((0,-.4,83.31),(6.35,25.4,.42),'nickel',bevel=.06)
    sensor=z.child('probe').joint('fine_z',UP,0,.1,kind='slide',step=.001,
                                  mass=.006,title='Piezo Z · final approach')
    component(sensor,'macor_squidboardholder','enamel',(0,-6.106,84.60025))
    sensor.box((0,-6.106,84.06),(6.33,4.42,1.07),'nickel',bevel=.07)
    probe_board(sensor)
    for s in SIDES:
        belt=12.84*s
        z.box((belt,-5.2,73.1),(.64,13.61,5.32),'pcb',bevel=.21)
        for a in range(6):
            y=-10.92+2.12*a
            z.ring((13.19*s,y,74.48),.63,.36,.085,'au',(0,90,0),n=16)
            z.cyl((13.18*s,y,74.48),.35,.07,'black',(0,90,0),n=16)
            z.box((13.22*s,y,71.59),(.22,1.44,.73),'au',bevel=.06)
        for color,phase in (('oxide',0),('cu',math.pi)):
            points=[]
            for t in np.linspace(0,1,45):
                x=13.5+.22*math.sin(12*math.pi*t+phase)+1.4*math.sin(math.pi*t)
                y=-10.75+.22*math.cos(12*math.pi*t+phase)+2.8*t
                points.append((x*s,y,71.59-21*t))
            z.cable([*points,(13.6*s,.6,48),(12*s,6.5,47),(5.33*s,8.5,48)],.16,color,6)
        sensor.cyl((4.98*s,-6.106,86.36),1.17,.36,'brass',n=24)
        sensor.box((4.98*s,-6.11,86.54),(1.82,.278,.015),'black',(0,0,38))
        for k in range(3 if s<0 else 4):
            y=-11.9343+k*.762
            sensor.cable([(2.413*s,y,86.199),(1.58*s,y-.34,86.68),
                          (.497*s,-12.23+k*.30,86.62)],.018,'au',6)
        for k in range(4 if s<0 else 5):
            x=s*(4-k)*1.524+.12984
            sensor.cable([(x,-2.03,86.20),(s*8.2,-1.4+1.28*k,86.54),
                          (s*15.42,-5+1.96*k,81.36),(s*13.3,-10.92+2.12*k,74.49)],.057,'cu_braid',6)
    sensor.contact('box',(0,-7.25,85.79),(14.41,11.9,.78))
    sensor.contact('box',(0,-11.99,86.647),(1,1.667,.49))
    sensor.site('pickup_loop',(0,-11.99,86.894))


def squid(b):
    mxc=1110
    bottom=mxc-6-355.6-3.175-134.425
    root,_=stack(b,mxc,isolated=True)
    enclosure(root,mxc,magnet=True)
    base=root.child('insert',(0,0,bottom))
    magnet(base)
    microscope_chassis(base)
    support(root.child('service_jack'),bottom+12,114)
    puck=base.child('puck').joint('puck',DOWN,0,152,kind='slide',mass=.27,title='Scanner puck · lower')
    puck.cyl((0,0,-3.29),16,11.4,'brushed',hit=True)
    puck.cyl((0,0,-16),24,14,'black',hit=True)
    puck.cyl((0,0,-24),25.2,2,'steel',hit=True)
    puck.site('puck_grip',(0,-24,-16),FACE)
    lift_arm(puck,22,-16,114)
    scanner(puck.child('scanner_base'))
    x,y,z,f,p,fa,fb=['lab.'+s for s in ('coarse_x','coarse_y','coarse_z','fine_z','puck','front_bank','right_bank')]
    parked={x:(0,.075),y:(0,.075),z:(0,.06),f:(0,.004)}
    seated={p:(0,.06),fa:(0,12),fb:(0,12)}
    for j in (x,y,z,f): b.motor(j)
    for j in (fa,fb):
        b.gate(j,parked|{p:(0,.06)},'Retract and center the positioners with the puck seated first.')
    b.gate(p,parked|{fa:(1080,12),fb:(1080,12)},'Back out both screw banks before sliding the puck.')
    for j in (x,y):
        b.gate(j,seated|{z:(0,.055)},'Secure the puck and retract coarse Z before a lateral move.')
    b.gate(z,seated|{f:(0,.004)},'Secure the puck and retract fine Z before moving coarse Z.')
    b.gate(f,seated|{z:(6,.001)},'Bring the coarse Z stage to its approach stop first.')
    outer=['lab.inspection_covers','lab.magnet_front','lab.magnet_back',
           'lab.light_front','lab.light_back']+CANS+SHROUDS
    screws=['lab.%s_bank%d'%(side,j) for side in ('front','right') for j in range(4)]
    service=['lab.service_jack','lab.puck']+screws
    b.layer('Warm service',outer,'Vacuum jacket, shields, magnet and two window covers removed.')
    b.layer('Scanner exposed',outer+screws+['lab.housing'],'Microscope barrel hidden to reveal the positioners.')
    b.layer('Installed',service,'The bore surrounds the scanner at sample height.',static=True)
    b.layer('Magnet exposed',service+CANS+SHROUDS,'Radiation shields removed to reveal the vector magnet.',static=True)
    b.layer('Inside magnet',service+CANS+SHROUDS+['lab.frame','lab.magnet_front','lab.light_front','lab.inspection_covers'],
            'Front winding pack, light shield and window covers hidden.',static=True)
    b.layer('Puck removed',outer+['lab.frame'],'Probe retracted and puck lowered on its service guide.',
            static=True,pose={fa:1080,fb:1080,p:152})
    b.layer('Probe in position',outer+screws+['lab.housing'],'Probe centered below the face-down sample.',
            static=True,pose={z:6,f:.090})
    b.view('Service frame',(1559,-4655,1917),(0,0,1365))
    b.view('Inspection windows',(103,-173,bottom+94),(0,0,bottom+66))
    b.view('Puck exchange',(250,-472,bottom+68),(0,0,bottom-13))
    b.view('Probe and sample',(4,-50,bottom+87),(0,-8,bottom+87))
    b.view('Positioners',(114,-98,bottom+76),(0,0,bottom+59),layer='Scanner exposed')
    b.view('Cold finger',(244,-922,858),(0,0,872),hide=['lab.frame'])
    b.view('Vacuum jacket',(1500,-4738,1833),(0,0,1324),layer='Installed')
    b.view('Through the cryostat',(0,-2713,1325),(0,0,1325),layer='Installed',
           hide=['lab.frame'],section=('y',0))
    b.view('Vector magnet',(248,-1171,856),(0,0,874),hide=['lab.frame'],layer='Magnet exposed')
    b.view('Inside the bore',(115,-529,bottom+104),(0,0,bottom+112),layer='Inside magnet')
    b.view('Isolated flange',(149,-2182,2598),(0,0,mxc+1103))
    b.view('Scanner section',(185,7,bottom+59),(0,0,bottom+59),section=('-x',0))
    b.view('Exposed scanner',(89,-134,bottom-54),(0,0,bottom-106),layer='Puck removed')
    b.view('Sensor board',(-12,-22,bottom-44),(0,-7,bottom-66),layer='Puck removed')
    b.view('Sample gap',(0,-15.43,bottom+92.992),(0,-12.75,bottom+92.72),layer='Probe in position')
    b.view('Through the side window',(76,2,bottom+76),(0,0,bottom+79))
    b.view('Bender mechanism',(71,60,bottom+54),(0,5,bottom+60),
           hide=['lab.service_jack','lab.frame'],layer='Scanner exposed')
    b.robot=(0,-21,bottom-25)
    b.task('remove','Remove the scanner puck',
           'Retract the probe, center the stack, release both screw banks and lower the scanner clear of the housing.',
           [('Retract the piezo actuator',{f:(0,.002)}),
            ('Retract coarse Z',{z:(0,.025)}),
            ('Center the coarse XY stages',{x:(0,.035),y:(0,.035)}),
            ('Back out the two retaining screw banks',{fa:(1080,8),fb:(1080,8)}),
            ('Lower the scanner onto its service jack',{p:(152,.45)})],
           start={f:.086,z:6,x:1.2,y:-.8},view='Puck exchange')
    b.task('install','Install and secure the scanner puck',
           'Raise the centered scanner through the lower bore, align the holes and retain it from two adjacent sides.',
           [('Raise the puck into its indexed position',{p:(0,.03)}),
            ('Secure the front bank',{fa:(0,8)}),
            ('Secure the right bank',{fb:(0,8)})],start={p:152,fa:1080,fb:1080},view='Puck exchange')
    b.task('position','Position the probe beneath the sample',
           'Move laterally while retracted, then approach from below and stop at a nominal 16 µm gap.',
           [('Position over the selected XY offset',{x:(1.2,.03),y:(-.8,.03)}),
            ('Make the coarse approach',{z:(6,.003)}),
            ('Approach to a 16 µm gap',{f:(.09,.002),z:(6,.0015)})],view='Probe and sample')
    b.notes=[
        'Warm service with front and right window covers removed. See sources for the published housing, cold finger, holder, scanner and probe CAD.',
        'The service jig supports the guided lower puck. Four enlarged captive screws move together on each side; installed equipment uses flush screws. The vector magnet has a 68 mm bore centered at sample height. The winding packs, vibration frame, leads and mounting offsets are estimates.',
        'The powered XYZ stages each have 6 mm of coarse travel. Fine Z represents 100 µm of motion; a stop leaves nominal clearance. This models positioning, not magnetic sensing, thermal behavior, sensor contact or a calibrated tip height.'
    ]
