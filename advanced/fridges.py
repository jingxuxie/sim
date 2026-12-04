"""LD service configurations. New geometry in mm; no Bluefors or QM mesh assets.

Stage sequence, nominal MXC size and options:
https://bluefors.com/products/dilution-refrigerator-measurement-systems/ld-dilution-refrigerator-measurement-system/
Carrier, Q423 and BF78 envelopes (pp. 1, 4, 3 respectively):
https://quantummicrowave.com/wp-content/uploads/2025/12/QCage-Configurations-Catalog.pdf
Cornell open CAD: D. Low et al. (2021), https://doi.org/10.5281/zenodo.4768358,
CC BY 3.0 US. Adapted by tessellating, placing and coloring selected STEP parts.
"""
import math

import numpy as np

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
    body.cyl((x,y,z+side*.32*r), r, .64*r, mat)
    body.cyl((x,y,z+side*.64*r), .47*r, .08, 'black', n=6)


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


def frame(f,top):
    """Floor-standing extrusion frame, channel inserts and leveling feet."""
    for i in SIDES:
        for j in SIDES:
            x,y=590*i,510*j
            h=top-28
            f.box((x,y,h/2+76),(90,90,h),'aluminum',hit=True,bevel=3)
            f.box((x,y,h+78),(90,90,4),'plastic',bevel=2)
            for k in (-22,22):
                for sign in SIDES:
                    f.box((x+k,y+sign*45,h/2+76),(5,.5,h-6),'anodized')
                    f.box((x+sign*45,y+k,h/2+76),(.5,5,h-6),'anodized')
            f.cyl((x,y,12),63,24,'rubber',hit=True)
            f.cyl((x,y,32),51,16,'black',r2=30)
            f.cyl((x,y,57),14,38,'silver',hit=True)
            f.cyl((x,y,65),22,12,'brushed',n=6)
            f.box((x-175*i,y,top-220),(66,60,382),'aluminum',
                  (0,-45*i,0),hit=True,bevel=2)
        y=510*i
        f.box((0,y,top-25),(1090,90,146),'aluminum',bevel=2,hit=True)
        for dz in (-70,-25,20):
            f.box((0,y+i*45,top+dz),(1087,.5,5),'anodized')
        f.box((590*i,0,top-25),(90,930,146),'aluminum',bevel=2,hit=True)
        # The two rails support the room flange at the rim, outside the can.
        f.box((0,315*i,top-59),(1090,100,90),'brushed',bevel=2,hit=True)
    f.box((0,-557,top-25),(162,5,94),'black',bevel=4)
    f.label('BLUEFORS',(0,-559.7,top-24),140,23,FACE)


def flange(body,z,r,h,mat,slotted):
    if not slotted:
        body.cyl((0,0,z),r,h,mat,n=96,hit=True)
        return
    # Each disk minus two open-sided wiring cutouts is three convex solids.
    # Leave the apertures open in the contact model as well as the visual mesh.
    body.box((0,0,z),(144,86,h),mat,hit=True)
    theta=math.asin(43/r)
    for side in SIDES:
        angles=np.linspace(theta,math.pi-theta,49)
        xy=side*r*np.column_stack((np.cos(angles),np.sin(angles)))
        n=len(xy)
        # Separate cap vertices keep the machined rims sharp.
        verts=[(x,y,z+dz) for dz in (-h/2,h/2,-h/2,h/2) for x,y in xy]
        faces=[(n,n+i,n+i+1) for i in range(1,n-1)]+[(0,i+1,i) for i in range(1,n-1)]
        for i in range(n):
            a,c=2*n+i,2*n+(i+1)%n
            faces.extend(((a,c,c+n),(a,c+n,a+n)))
        body.mesh(verts,faces,mat,hit=True)


# Approximate vertical centers relative to the center of the MXC.
STAGES = [(0,147,12),(167,150,13),(330,153,15),(595,176,20),(882,223,24),(1059,300,28)]


def stack(b,mxc,sl=False):
    b.material('au','#e6b95e',.93,.225)
    b.material('cu','#c57d55',.91,.28)
    b.material('nickel','#c0bcc2',.8,.29)
    b.material('enamel','#eeeae3',.18,.36)
    b.material('oxide','#98402e',.62,.33)
    b.material('loom','#e4d9be',.19,.49)
    b.material('pcb','#14664e',.19,.39)
    b.material('si','#575484',.75,.19)
    root=b.base()
    top=mxc+1059
    frame(root.child('frame'),top)
    core=root.child('core',(0,0,mxc))
    for i,(z,r,h) in enumerate(STAGES):
        mat='au' if i<4 else 'silver'
        flange(core,z,r,h,mat,sl and i<5)
        for x,y in circle(r-6,24,7.5):
            if not (sl and i<5 and abs(y)<49):
                bolt(core,x,y,z+h/2,2.9 if i<4 else 4)
        # Registration and threaded holes on both accessible faces.
        for rad,n in [(r*.82,24),(r*.63,16),(r*.42,12)]:
            for x,y in circle(rad,n):
                if sl and abs(y)<43 and abs(x)>69: continue
                for sign in SIDES:
                    core.cyl((x,y,z+sign*h/2),1.85,.09,'black',n=10)
        if not i: continue
        below,_,thick=STAGES[i-1]
        low=below+thick/2
        high=z-h/2
        for x,y in circle(min(r-30,138),4,45):
            core.cyl((x,y,(high+low)/2),5.5,high-low,'au' if i<3 else 'steel',hit=True)
            for end,sgn in [(low,1),(high,-1)]:
                core.cyl((x,y,end+sgn*8),8,16,'silver')
                core.cyl((x,y,end+sgn*4),13,8,'au',n=6)
        # A separate thermometry bundle follows the front strut.
        for x in (68,72,76):
            core.cable([(x,-87,low),(x,-102,low+30),(x-26,-105,(high+low)/2),
                        (x,-91,high-24),(x,-87,high)],.8,'loom',6)
        core.box((72,-87,low+3),(17,11,6),'au',bevel=.7)
    # Off-center dilution unit and its circumferential cooling coils.
    x,y=0,66
    core.cyl((x,y,164),29,316,'silver',hit=True,n=64)
    for k in range(16):
        core.cyl((x,y,23+k*18),31,5,'brass',n=64)
    for z,h,r in [(15,18,46),(315,17,45),(335,20,40)]:
        core.cyl((x,y,z),r,h,'au',hit=True)
        for dx,dy in circle(r-5,10):bolt(core,x+dx,y+dy,z+h/2,2.5)
    for x,r in [(0,9),(38,3),(-39,3)]:
        core.cyl((x,72,687),r,704,'steel',hit=r>5)
    # Pulse tube, thermalization straps and vacuum feedthroughs.
    for z,r,h,mat in [(760,32,292,'steel'),(961,65,150,'brushed'),(1060,66,46,'steel'),
                       (1110,87,70,'anodized'),(1151,94,12,'black'),(1180,62,46,'black')]:
        core.cyl((0,-105,z),r,h,mat,n=64,hit=True)
    for z in (595,882):
        core.cyl((0,-105,z+20),44,25,'cu')
        for k in SIDES:
            for j in range(6):
                yy=-96+5*j
                core.cable([(22*k,yy,z+24),(42*k,yy,z+40),(58*k,yy,z+34),(68*k,yy,z+13)],2,'cu',6)
    for x,y in [(-163,66),(165,67),(0,107)]:
        core.cyl((x,y,1101),44,56,'brushed',hit=True)
        core.cyl((x,y,1134),53,11,'silver')
        for dx,dy in circle(44,8):bolt(core,x+dx,y+dy,1140,3)
        for dx,dy in circle(25,6):core.cyl((x+dx,y+dy,1151),5.5,23,'au',n=6)
    # Return hoses route over the right rail, clear of both loading paths.
    for x in (-34,34):
        core.cyl((x,-105,1222),21,39,'silver',n=6)
        core.cable([(x,-105,1240),(x,-66,1312),(x+80,130,1325),
                    (x+355,287,1241),(x+420,345,1110)],12,'rubber')
        core.cyl((x+420,345,1081),20,72,'steel',n=6)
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
    c.label('QCage.24',(0,-9.44,0),19.5,3.7,FACE,color='#242933')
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
            loom.cyl((x,y,513),1.04,1014,'steel',n=10)
            loom.cyl((x,y,1005),4.5,21,'au',n=6)
    loom.contact('box',(0,0,493),(37,54,1054))
    # Under-flange keeper stays below the plates through the whole slide.
    loom.box((0,-46,-9.5),(38,27,7),'au',bevel=2,hit=True)
    if side<0:
        screw(loom,'loom_screw',(0,-51,-18.5),(180,0,0),
              'RF keeper · unscrew',8.2,11,.7)
        loom.site('wiring_grip',(-33,0,0))
        # A horizontal service rail supports the disconnected wiring module
        # by its top plate as the operator pulls it out to the left.
        core.box((-240,65,1037),(350,24,16),'anodized',hit=True,bevel=1.5)
        core.box((-240,65,1026),(345,14,6),'brushed',bevel=1)
        loom.box((0,60,1017.75),(44,36,10.5),'black',hit=True,bevel=1)
        for x in (-17,17):
            bolt(loom,x,65,1012.5,2.4,-1)
    else:
        bolt(loom,0,-50,-13,3.3,-1)
    # Cable loops at the service break: no fictitious leads to the carrier.
    for j,y in enumerate((-26,-13,0,13,26)):
        if side<0 or j in (0,4):
            dz=3*j
            loom.cable([(-17,y,-36),(-16,y-dz,-77),(2,y-dz,-100+dz),
                        (19,y,-77+dz),(17,y,-36)],.78,'loom')
        else:
            # Connected leads terminate on the stationary Q423 feedthrough,
            # above the moving shield and clear of the extraction path.
            a=math.radians(7.5+15*(j-2))
            dx,dy=39.5*math.cos(a),39.5*math.sin(a)
            core.cable([(88,y,-36),(85,y,-50),(71,y,-55),(60,dy,-43),
                        (dx+5,dy,-37),(dx,dy,-56.5)],.78,'loom')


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


def qcage(core):
    hub=core.child('q423',(0,0,-6))
    hub.box((0,0,-5),(64,74.5,10),'au',bevel=4,hit=True)
    for x in (-20,20):
        for y in (-25,25):
            hub.cyl((x,y,-33.5),4,47,'au',hit=True)
            hub.cyl((x,y,-13),6.2,6,'au',n=6)
    hub.cyl((0,0,-65),56.7,15,'oxide',n=80,hit=True)
    hub.cyl((0,0,-68),50,12,'au',n=72)
    hub.label('QM',(0,-56.78,-65),9,5,FACE)
    for x,y in circle(49,16):
        bolt(hub,x,y,-57.5,2.3)
    for x,y in circle(39.5,24,7.5):
        for z in (-54,-77):
            hub.cyl((x,y,z),3.25,7,'au',n=6)
        hub.cyl((x,y,-83.5),1.95,6.1,'loom')
        # Short parked plug tails stay above the ends of the removable rails.
        hub.cable([(x,y,-86),(x,y,-90),(.96*x,.96*y,-93),(.93*x,.93*y,-93.8)],.72,'steel',6)
    for s in SIDES:
        # Short front-open saddles; the two guide pins slide free towards -Y.
        hub.box((28*s,0,-88),(9,10,28),'au',bevel=1,hit=True)
        hub.box((28*s,6.5,-111),(9,4,18),'brass',bevel=.5,hit=True)
    card=hub.child('carrier',(0,0,-149))
    card.joint('carrier',FRONT,0,103,kind='slide',mass=.093,title='QCage.24 · withdraw carrier')
    carrier(card,94)
    # Disconnected at the feedthrough in this service state. Sleeved
    # jumpers remain plugged into the carrier and move with it.
    for s in SIDES:
        card.box((s*13.5,-10,38),(22,7,6),'brass',bevel=.8)
        rod(card,(28*s,0,38),(22*s,-10,38),1.9,'au')
        for k in range(6):
            z,x=(k-2.5)*3,s*17.94
            end=s*(21-3*k)
            card.cyl((x,-16,z),1.31,7,'loom',FACE)
            card.cable([(x,-19,z),(x,-24,z+3),(x+s*(7-k*2),-27,z+15),
                        (end,-22,26),(end,-10,35)],.6,'steel',6)
            card.cyl((end,-10,42),1.38,4,'au',n=6)

    shield=hub.child('shield')
    shield.joint('shield',DOWN,0,175,kind='slide',mass=.74,start=175,title='Q423 shields · lower')
    for ro,ri,mat,h in [(53.8,51.65,'brushed',143),(50.7,48.55,'silver',141),(48.05,45.75,'cu',139)]:
        shield.ring((0,0,-72.5-h/2),ro,ri,h,mat,n=72)
    # One hollow contact envelope preserves the entire access cavity.
    for x,y in circle(49.75,24):
        shield.contact('box',(x,y,-144),(8.0,13.7,142.88),(0,0,math.degrees(math.atan2(y,x))))
    shield.cyl((0,0,-219),53.9,7,'nickel',hit=True,n=72)
    for z in (-75,-213.25):shield.ring((0,0,z),54.2,53.6,3,'silver',n=72)
    for x in (-1,1):
        # Lift brackets stand proud of the cylinder, as on the removable can.
        shield.box((62*x,0,-145),(5,11,71),'steel',bevel=2,hit=True)
        for z in (-112,-178):
            shield.box((57*x,0,z),(12,11,5),'steel',bevel=1,hit=True)
    shield.site('shield_grip',(-62,0,-145))
    ret=screw(shield,'retainer',(0,0,-225.6),(180,0,0),'Shield retainer · unscrew',7.5,6.2)
    ret.joints[0]['start']=720
    lift_arm(shield,54,-205,149)
    shield.ring((0,0,-205),56.5,53.9,8,'anodized',n=72)
    # Receiving fork outside the shield envelope, attached to the same jack.
    fork=hub.child('receiver_fork')
    fork.box((55.5,149,-212),(70,11,9),'brushed',bevel=1.5,hit=True)
    fork.box((86.5,23,-212),(11,246,9),'anodized',bevel=1.5,hit=True)
    fork.box((27.5,-99,-212),(126,10,9),'brushed',bevel=1.5,hit=True)
    for s in SIDES:
        fork.box((s*28,-99,-202),(12,58,11),'anodized',bevel=1.5,hit=True)
        fork.box((s*28,-99,-196.25),(11,56,.5),'rubber')


def ldsl(b):
    root,core=stack(b,1060,True)
    for side in SIDES:wiring(core,side)
    support(root.child('service_jack'),900,149)
    qcage(core)
    b.robot=(0,-45,855)
    b.view('Service frame',(1232,-4059,1742),(0,0,1170))
    b.view('Mixing chamber',(-318,-721,918),(0,0,1057),hide=['lab.frame'])
    b.view('Sample holder',(200,-558,833),(0,0,848))
    b.view('Carrier',(64,-238,928),(0,-40,907))
    b.view('Wiring port',(-460,-925,1160),(-171,0,1294))
    b.view('Exposed stack',(650,-2410,1100),(0,0,1490),hide=['lab.frame'])
    shell,card,nut,loom,lock=['lab.'+s for s in ('shield','carrier','retainer','wiring','loom_screw')]
    b.gate(shell,{card:(0,.8),nut:(720,12)},'Seat the carrier and back off the shield retainer first.')
    b.gate(nut,{shell:(0,.8)},'Raise the shields to their flange before turning the retainer.')
    b.gate(card,{shell:(175,2)},'Lower the shields fully to clear both carrier rails.')
    b.gate(loom,{lock:(720,12)},'Back off the RF keeper before withdrawing the wiring module.')
    b.gate(lock,{loom:(0,.9)},'Seat the left RF module before turning its keeper.')
    b.task('expose','Expose and withdraw the sample carrier',
           'Release the Q423 stack, lower it clear of the sample, and slide out the QCage.24.',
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
        'Warm service view of the LD450sl (formerly LD400sl), with vacuum cans off. The two side-loading ports are for wiring, not samples.',
        'The 294 mm mixing plate and Q423 envelope follow published dimensions. Stage spacing, frame and port details are estimates.',
        'The exchange jack, fork, guides, coupled shield layers and captive hand screws represent laboratory service fixtures. Carrier leads are unplugged at the feedthrough. Cables are visual; cooling and microwave signals are not modeled.'
    ]


def sleeve(front,back,z,h,ro,ri,mat,contact=True):
    """Annular tube in two halves for section views; bore open in MuJoCo."""
    if contact:
        # Contact-only sectors with inner faces tangent to the opening.
        for i,(x,y) in enumerate(circle((ri+ro)/2,24,7.5)):
            front.contact('box',(x,y,z),(ro-ri,2*ro*math.sin(math.pi/24),h),(0,0,7.5+i*15))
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
        body.part(['mesh',verts,faces],(0,0,z),(0,0,a),mat)


def enclosure(root):
    cans=root.child('cans')
    back=root.child('can_back')
    for z,h,ro in [(2151,548,258),(1447,860,206)]:
        sleeve(cans,back,z,h,ro,ro-7,'enamel')
    for z,ro,ri in [(2417,264,250),(1877,260,199),(1020,211,48)]:
        sleeve(cans,back,z,14,ro,ri,'silver')
        for x,y in circle(ro-5,30):bolt(cans if y<0 else back,x,y,z-7,3.5,-1)
    for z,ro in [(1888,259),(1884,259),(1870,207),(1032,207)]:
        sleeve(cans,back,z,2.2,ro,ro-2,'brushed',False)
    # Nested thermal shields. The can is the external contact envelope.
    for low,high,ro,ri,mat in [(1900,2250,219,215,'brushed'),(1896,1900,219,185,'brushed'),
                               (1052,1896,189,185,'brushed'),(1048,1052,189,47,'brushed'),
                               (1080,1965,173,169,'au'),(1076,1080,173,45,'au')]:
        sleeve(cans,back,(low+high)/2,high-low,ro,ri,mat,False)
    for dz,word in [(24,'BLUE'),(-26,'FORS')]:
        # Small individual tangent planes follow the curvature of the can.
        for j,l in enumerate(word):
            a=(j-1.5)*.14
            cans.label(l,(259*math.sin(a),-259*math.cos(a),2160+dz),32,44,
                       (90,0,math.degrees(a)),color='#192129')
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
    blade=port.child('blade',(0,0,983.5))
    blade.joint('gate',(0,1,0),0,110,kind='slide',mass=.54,title='Gate valve · open')
    blade.box(O,(94,94,8),'brushed',bevel=1,hit=True)
    blade.ring((0,0,4),45,43,1,'rubber',n=48)
    rod(blade,(0,47,0),(0,193,0),3,'steel')
    blade.site('gate_center')
    receiver=root.child('receiver',(0,0,1370))
    receiver.cyl(O,45,8,'au',hit=True,n=72)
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
        cam.cyl((0,sign*21.3,0),6,3,'steel',FACE,n=6)
    cam.box((s*4,0,-46),(16,40,13),'brushed',bevel=3)
    cam.box((s*4,0,-99),(24,25,100),'rubber',hit=True,bevel=9)
    cam.box((s*4,-12.4,-98),(16,2,86),'blue',bevel=1)
    cam.contact('box',(s*3,0,-30.25),(14,42,33.5))
    cam.site(name+'_grip',(s*4,0,-100))
    hook=cart.child('hook_'+name,(s*94,0,911))
    hook.joint(name+'_hook',(s,0,0),0,30,kind='slide',follow=(name,30/52),mass=.063)
    hook.box((0,0,16.85),(8,18,43.3),'silver',bevel=2,hit=True)
    hook.box((-s*11,0,41.5),(30,18,8),'steel',bevel=1,hit=True)
    hook.cyl((0,0,0),6,27,'steel',FACE)


def fse_cart(root):
    cart=root.child('cart')
    cart.joint('cart',FRONT,0,435,start=320,kind='slide',mass=27,title='FSE cart · roll out')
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
    for y in (-153,26):
        cart.box((0,y,103),(355,21,22),'black',bevel=4,hit=True)
    panels=cart.child('cart_panels')
    back=cart.child('chassis')
    back.box((0,-53,106),(240,262,20),'black',bevel=8,hit=True)
    for side in SIDES:
        panels.box((side*119,-55,469),(8,256,722),'anodized',hit=True,bevel=4)
        panels.box((side*108,-186,469),(32,23,722),'enamel',hit=True,bevel=3)
        panels.box((side*132,-77,380),(20,91,10),'blue',bevel=5,hit=True)
        panels.label('BLUE',(side*123.3,-116,780),61,16,(90,0,side*90))
        panels.label('FORS',(side*123.3,-116,761),61,16,(90,0,side*90))
    back.box((0,73,469),(235,9,722),'anodized',bevel=4,hit=True)
    panels.box((0,-190,469),(191,10,722),'black',hit=True,bevel=4)
    panels.box((0,-195.3,711),(30,1.5,119),'blue',bevel=.7)
    for i in range(5):
        panels.cyl((0,-203,666+i*22),8,15,'black',FACE)
        panels.cyl((0,-210.8,666+i*22),2,.4,'green' if i==4 else 'darkglass',FACE)
    panels.box((0,-196,557),(16,2,90),'white',bevel=1)
    panels.box((0,-252,271),(110,120,340),'anodized',bevel=6,hit=True)
    panels.label('FSE  /  GEN 2',(0,-312.3,130),77,9,FACE)
    for i in range(6):
        panels.cyl((17,-317,273+27*i),9,10,'silver',FACE,n=6)
        panels.cyl((17,-322.4,273+27*i),6,1,'brass',FACE)
    panels.box((-19,-315,349),(13,6,40),'brushed',bevel=2)
    for z in (273,306,393,408,168):
        panels.cyl((-19,-317,z),5,10,'steel',FACE,n=6)
        panels.cyl((-19,-322,z),3,2,'black',FACE)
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
    for s in SIDES:
        toggle(cart,s,'left' if s<0 else 'right')
    return cart


def insert(cart):
    tube=cart.child('bf78',(0,0,917))
    tube.joint('insert',UP,0,449,kind='slide',mass=2.1,title='BF78 insert · lift')
    tube.joints[0]['speed']=146
    tube.site('insert_face')
    tube.cyl((0,0,-8),38.7,16,'au',n=72)
    tube.contact('cyl',(0,0,-8.05),(38.7,15.9))
    tube.cyl((0,0,-310),38.7,10,'au',hit=True,n=72)
    tube.cyl((0,0,-538),21,446,'steel',hit=True,n=48)
    tube.cyl((0,0,-326),29,22,'brass')
    # End face geometry is based on the BF78 option, not the legacy FSE photo.
    for x in (-6.72,6.72):
        tube.box((x,0,-.04),(9.8,36.32,.18),'silver',bevel=.08)
        tube.box((x,0,.04),(7.4,29.2,.07),'anodized')
        for y in range(-6,7):
            for dx in (-1.6,0,1.6):tube.cyl((x+dx,2*y,.09),.29,.05,'au',n=8)
    for s in SIDES:
        for x in (18*s,26*s):
            for j in range(6):
                y=7*(j-2.5)
                tube.ring((x,y,.03),3.2,2.35,.13,'silver',n=16)
                tube.cyl((x,y,.045),2.24,.1,'black')
                tube.cyl((x,y,.08),.58,.07,'au')
        tube.box((s*35.7,0,-160.5),(4,13,289),'au',hit=True,bevel=.7)
        for z in range(-290,-19,12):
            tube.cyl((s*35.7,-6.52,z),1.15,.1,'black',FACE,n=10)
    rack=tube.child('payload',(0,0,-188),(0,90,0))
    carrier(rack,67)
    # Wires move with both the carrier and the contact head.
    for k in range(6):
        for side in SIDES:
            x=side*17.94
            z=-188+3*(k-2.5)
            tube.cyl((x,-15,z),1.38,5,'loom',FACE)
            tube.cable([(x,-17,z),(x+side*4,-23,z+5),(side*(13+k*1.85),-22,z+27),
                        (side*(12+k*1.75),-16,-57),(side*18,7*(k-2.5),-16)],.62,'steel',6)


def fse(b):
    root,_=stack(b,1380)
    enclosure(root)
    insert(fse_cart(root))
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
    b.view('Installed frame',(1190,-4190,1740),(0,0,1280))
    b.view('Fast Sample Exchange',(1421,-1840,1125),(0,-245,629),hide=['lab.frame'])
    b.view('Docking clamps',(531,-1117,1215),(0,-200,886))
    b.view('Insert cutaway',(569,-1650,1105),(0,-105,1030),
           hide=['lab.frame','lab.cans','lab.cart_panels'])
    b.view('Exchange port',(420,-941,1229),(0,0,1084),hide=['lab.cans'])
    b.task('load','Dock the cart and load the sample',
           'Align the BF78 with the bottom port, engage both hand clamps, then raise the insert past the open valve.',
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
        'Conventional LD450 (formerly LD400) with Gen. 2 Fast Sample Exchange. This bottom loader is separate from the LD450sl wiring configuration.',
        'BF78 and QCage.24 dimensions follow the Quantum Machines catalog. The cart, valve, contact layout and lift distance are estimates. Cart motion follows a straight guide; cams approximate the toggle links.',
        'Powered gate and insert movements are interlocked. Pressure, precooling, electrical continuity and cable dynamics are not simulated. Cutaways hide surfaces but keep their contacts.'
    ]


def cornell(body,name,mat='au',pos=O,rot=FACE):
    body.bench.cad(body,'scanning_squid/step/'+name+'.stp',mat,pos,rot,center=False)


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
    cornell(housing,'microscope',rot=O)
    # Keep the bottom extraction bore and both inspection windows open.
    # Tangential boxes give a conservative hollow housing, not a solid hull.
    for i,(x,y) in enumerate(circle(27.45,32)):
        angle=i*11.25
        mid=abs((angle+45)%90-45)
        ranges=[(0,57),(101.4,134.425)] if mid<34 and (x>18 or y<-18) else [(0,134.425)]
        for lo,hi in ranges:
            housing.contact('box',(x,y,(lo+hi)/2),(2.23,5.6,hi-lo),(0,0,angle))
    # Service configuration: front and right windows are off, left is closed.
    cornell(housing,'microscope_windows',pos=(0,0,51.875),rot=(90,0,-90))
    for a in (-34,0,34):
        for z in (54.415,103.945):
            v=-math.cos(math.radians(a)),math.sin(math.radians(a))
            housing.cyl((28.6*v[0],28.6*v[1],z),1.1,.54,'brass',(0,-90,-a))
    for side in (False,True):puck_screws(housing,side)
    holder=base.child('sample_holder')
    cornell(holder,'sampleholder',pos=(0,0,134.425),rot=(90,0,-90))
    holder.contact('cyl',(0,0,136.0125),(28.56,3.175))
    holder.contact('cyl',(0,0,119.6),(15.9,29.6))
    holder.contact('box',(0,-11.8,98.8),(16,21,9.2))
    holder.box((0,-11.99,93.852),(15,12,.5),'cu',bevel=.17,hit=True)
    holder.box((0,-11.99,93.301),(10,9,.602),'si',bevel=.08,hit=True)
    holder.site('sample_surface',(0,-11.99,93),(180,0,0))
    # The sample mount is sandwiched between the housing and cold finger.
    cold=base.child('cold_finger',(0,0,137.60))
    cornell(cold,'coldfinger')
    for z,h,r in [(68.25,136.5,28.55),(275,150,17.78),(352.425,6.35,30)]:
        cold.contact('cyl',(0,0,z),(r,h))
    cold.contact('box',(0,0,168.25),(63.5,69.85,69.85))
    for sign in SIDES:
        cornell(cold,'coldfinger_windows',pos=(0,sign*31.75,168.275),rot=(-sign*90,0,0))
        for x in (-28.575,28.575):
            for z in (139.7,196.85):
                cold.cyl((x,34.93*sign,z),1.56,.5,'steel',FACE)
                cold.cyl((x,35.21*sign,z),.87,.09,'black',FACE,n=6)
        for k in range(3):
            y=(k-1)*9
            cold.cyl((sign*35,y,168),2.9,6.8,'brass',(0,90,0),n=6)
            cold.cable([(110*sign,y,341),(104*sign,y,292),
                        (70*sign,y+8,220+k*7),(53*sign,y,170),(38*sign,y,168)],.8,'loom')
        cold.cable([(38*sign,0,165),(33*sign,7,144),(15*sign,3,101),
                    (5*sign,-7,50),(6*sign,4,0)],.96,'brushed')
    for x,y in circle(21.59,6,30):bolt(cold,x,y,349.25,3,-1)


def scanner(puck):
    # The CAD base seats 2.413 mm inside the housing: the 2.286 mm
    # hole center in the base then meets the 4.699 mm hole in the shell.
    cornell(puck,'scannerbase',pos=(0,0,2.413))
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
        q=q.child(name).joint(name,axis,-3,3,kind='slide',step=.01,mass=.033,
                               title='Coarse '+name[-1].upper())
        q.box((0,0,z+10.38375),(23.5,23.5,4.2475),'nickel',bevel=.55,hit=True)
    cornell(q,'scanner_T_bracket',pos=(0,0,32),rot=O)
    q.contact('box',(0,0,33.59),(29,29,3.18))
    q.contact('box',(0,0,50),(27,3.18,30))
    q.box((0,-5.7,52.8),(23.5,8.2,24),'brushed',bevel=.75,hit=True)
    q.box((0,-10,52.8),(23,.4,24),'anodized')
    z=q.child('coarse_z').joint('coarse_z',UP,0,6,kind='slide',mass=.035,step=.01,title='Coarse Z · approach')
    z.joints[0]['speed']=2
    z.box((0,-11.32,51.7),(23.4,2.24,23.9),'nickel',hit=True,bevel=.45)
    cornell(z,'scanner_L_bracket',pos=(0,-14.028,39.7025))
    z.contact('box',(0,-14,55),(24.4,3.1,30.5))
    # Both Macor apertures face the back, leaving the bender array
    # behind the vertical positioner. The four spring screw axes coincide.
    for name,y,zz in [('macor_bottomplate',0,70.5),('macor_topplate',8.426,78.9)]:
        cornell(z,name,'enamel',(0,y,zz),(90,0,180))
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
    z.box((0,9.5,43.1),(10.16,6.985,1.6),'enamel',bevel=.1)
    z.box((0,9.5,81.7),(7.8,6.25,2.8),'enamel',bevel=.25)
    z.box((0,-.4,83.31),(6.35,25.4,.42),'nickel',bevel=.06)
    sensor=z.child('probe').joint('fine_z',UP,0,.1,kind='slide',step=.001,
                                  mass=.006,title='Piezo Z · final approach')
    sensor.box((0,-5,84.45),(14.25,4.77,1.88),'enamel',bevel=.24)
    cornell(sensor,'squidpcb','pcb',(0,-4.835,85.394),(90,0,90))
    sensor.box((0,-9,86.39),(3.08,7.88,.023),'cu')
    sensor.box((0,-11.99,86.888),(1.03,1.67,.017),'blue')
    for s in SIDES:
        for k in range(5):
            sensor.box((3*s,-11.9+k*.77,86.21),(1.07,.46,.05),'au')
        sensor.cable([(s*5,-4.1,86.2),(s*13,-5,85.5),(s*14.5,5,65),
                      (s*11.5,12,57)],.22,'cu',6)
    sensor.contact('box',(0,-7.25,85.79),(14.41,11.9,.78))
    sensor.contact('box',(0,-11.99,86.647),(1,1.667,.49))
    sensor.site('pickup_loop',(0,-11.99,86.894))


def squid(b):
    mxc=1110
    bottom=mxc-6-355.6-3.175-134.425
    root,_=stack(b,mxc)
    base=root.child('insert',(0,0,bottom))
    microscope_chassis(base)
    support(root.child('service_jack'),bottom+12,114)
    puck=base.child('puck').joint('puck',DOWN,0,152,kind='slide',mass=.27,title='Scanner puck · lower')
    puck.cyl((0,0,-3.29),16,11.4,'brushed',hit=True)
    puck.cyl((0,0,-16),24,14,'black',hit=True)
    puck.cyl((0,0,-24),25.2,2,'steel',hit=True)
    puck.site('puck_grip',(0,-24,-16),FACE)
    lift_arm(puck,22,-16,114)
    scanner(puck)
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
    b.view('Service frame',(1046,-4240,1711),(0,0,1205))
    b.view('Inspection windows',(117,-262,bottom+88),(0,0,bottom+65))
    b.view('Puck exchange',(250,-472,bottom+68),(0,0,bottom-13))
    b.view('Probe and sample',(13,-87,bottom+87),(0,-4,bottom+87))
    b.view('Positioners',(80,-165,bottom+87),(0,0,bottom+61),hide=['lab.housing'])
    b.view('Cold finger',(244,-922,858),(0,0,872),hide=['lab.frame'])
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
        'Cornell BF-LD400 service configuration with front and right window covers off. Open STEP parts: D. Low et al. (2021), doi:10.5281/zenodo.4768358, CC BY 3.0 US. Tessellated, colored and assembled here.',
        'The jig supports the guided lower puck; four captive screws move together on each side. The titanium stages, cables, spring screws, chip, contacts and mounting offsets are approximations.',
        'The powered XYZ stages each have 6 mm of coarse travel. Fine Z represents 100 µm of motion; a stop leaves nominal clearance. This models positioning, not magnetic sensing, thermal behavior, sensor contact or a calibrated tip height.'
    ]
