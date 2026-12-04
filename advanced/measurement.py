"""Transport puck and atom-probe specimen exchange (mm, degrees).

Original parameterized geometry. QD 1307-110 D0 §§1.5, 2.3, chamber
application note and 1307-010 G0; P. Felfer et al., Microsc. Microanal.
28 (2022), doi:10.1017/S1431927621013702; FAU Oxcart A-12 v129.
"""
from math import cos, sin, radians

import numpy as np
from scipy.spatial.transform import Rotation

O = (0, 0, 0)
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
FRONT, EAST = (90, 0, 0), (0, 90, 0)


def circle(r, n, start=0):
    for i in range(n):
        a = start + 360*i/n
        yield a, r*cos(radians(a)), r*sin(radians(a))


def bolt(body, pos, r=3, rot=O, mat='steel', hexhead=False):
    """Pos is the mounting face; the head projects along local +z."""
    norm = Rotation.from_euler('xyz', rot, degrees=True).apply(Z)
    p = np.array(pos)
    body.cyl(p+norm*r*.1, r*1.25, r*.2, 'brushed', rot, n=16)
    body.cyl(p+norm*r*.65, r, r*.9, mat, rot, n=6 if hexhead else 16)
    if not hexhead:
        body.cyl(p+norm*r*1.1, r*.45, .055, 'black', rot, n=6)


def arc(body, pos, ro, ri, height, start, end, mat, hit=False, taper=1):
    """An annular sector, optionally narrower around the circumference at bottom."""
    count = max(3, int((end-start)/5)+1)
    verts, faces = [], []
    mid = (start+end)/2
    paths = []
    for a in np.linspace(start, end, count):
        path = []
        for radius, h in ((ri, -1), (ro, -1), (ro, 1), (ri, 1)):
            angle = radians(mid+(a-mid)*(taper if h < 0 else 1))
            path.append(np.array(pos)+[radius*cos(angle), radius*sin(angle), height*h/2])
        paths.append(path)
    # Split normals on the machined edges, smooth normals around the circumference.
    for k in range(4):
        for j, path in enumerate(paths):
            i = len(verts)
            verts.extend([path[k], path[(k+1) % 4]])
            if j:
                faces.extend([(i-2, i, i+1), (i-2, i+1, i-1)])
    for cap in (paths[0], paths[-1][::-1]):
        i = len(verts)
        verts.extend(cap)
        faces.extend([(i, i+1, i+2), (i, i+2, i+3)])
    body.mesh(verts, faces, mat)
    if hit:
        edges = np.linspace(start, end, max(2, int((end-start)/14)+1))
        half = radians(edges[1]-edges[0])/2
        for angle in (edges[:-1]+edges[1:])/2:
            a = radians(angle)
            r = .5*(ro*cos(half)+ri)
            body.contact('box', np.array(pos)+[r*cos(a), r*sin(a), 0],
                         (max(.2, ro*cos(half)-ri), 2*ro*sin(half), height),
                         (0, 0, angle))


def slide(a, name, axis, stop, title, mass=.2, step=.5, follow=None):
    return a.joint(name, axis, 0, stop, title=title, kind='slide', mass=mass, step=step, follow=follow)


def _target(**values):
    return {'lab.'+key: val if isinstance(val, tuple) else (val, .5)
            for key, val in values.items()}


def _gate(b, name, reason, *options, **common):
    b.gate('lab.'+name, [_target(**{**common, **alt}) for alt in (options or ({},))], reason)


def _qd_case(b):
    b.material('enamel', '#e6e3d9', .13, .3)
    b.material('shell', '#353740', .34, .35)
    b.material('shield', '#aaa392', .84, .38)
    b.material('ruby', '#ac182b', .32, .23)
    b.material('pcb', '#168456', .16, .28)
    b.material('plated', '#e9c16d', .82, .23)
    unit = b.base('ppms')
    case = unit.child('cover')
    for _, x, y in circle(342, 6, 0):
        case.cyl((x, y, 37), 36, 36, 'rubber', EAST, True)
        case.cyl((x, y, 37), 25, 41, 'brushed', EAST)
        for d in (-24, 24):
            case.box((x+d, y, 57), (7, 47, 52), 'enamel', bevel=3)
        case.cyl((x, y, 84), 32, 17, 'enamel')
        case.cyl((x, y, 116), 17, 50, 'steel', hit=True)
    case.cyl((0, 0, 163), 460, 46, 'shell', hit=True, n=72)
    case.cyl((0, 0, 188), 458, 4, 'rubber', n=72)
    case.ring((0, 0, 351), 275, 260, 322, 'shield', n=72)
    for z in (215, 292, 396, 492):
        bolt(case, (0, -275, z), 3.5, FRONT)
    case.ring((0, 0, 785), 322, 296, 546, 'shell', n=72)
    # Thick proxy rings leave the chamber and gripper approach hollow.
    case.ring((0, 0, 351), 270, 232, 322, 'shield', n=72, hit=True)
    case.ring((0, 0, 785), 320, 258, 546, 'shell', n=72, hit=True)
    arc(case, (0,0,829), 331, 321, 450, -119, -61, 'enamel', taper=.66)
    arc(case, (0,0,612), 332, 328, 9, -109, -71, 'aluminum')
    for sign, z, txt in [(-1,1012,'0.000'), (1,781,'298.00')]:
        a = -90+sign*8.7
        arc(case, (0,0,z), 333, 330, 24, a-7, a+7, 'black')
        case.label(txt, (334*cos(radians(a)),334*sin(radians(a)),z), 60, 17,
                   (90,0,a+90), '#ff463f', '#310c10')
        case.box((sign*11,-332,898), (7,3,252), 'black', bevel=1)
        case.box((sign*11,-334,898), (2,1,217 if sign>0 else 3), 'red')
    for z, ro, ri, h, mat in [(1061,327,300,6,'black'), (1142,339,17,156,'enamel'),
            (1222,336,126,4,'shell'), (1222,128,14,5,'black'),
            (1225,123,14,2,'anodized'), (1226,127,125,3,'ruby')]:
        case.ring((0,0,z),ro,ri,h,mat,n=72,hit=(ri==17))
    for left in (-1, 1):
        a = 0 if left==1 else 180
        arc(case,(0,0,1245),339,236,46,a-64,a+64,'enamel',hit=True)
        arc(case,(0,0,1269),336,232,2,a-64,a+64,'shell')
        arc(case,(0,0,1247),237,232,43,a-64,a+64,'ruby')
    for _, x, y in circle(98,4,45):
        bolt(case,(x,y,1226),3,mat='black')
    # Electronics bay and two outriggers. Full deck-to-rack width 1230 mm.
    for z in (568,902):
        case.box((425,0,z),(231,71,53),'anodized',hit=True,bevel=5)
    case.box((650,30,761),(240,493,608),'enamel',hit=True,bevel=24)
    case.box((650,30,1067),(233,481,10),'aluminum',bevel=4)
    case.box((651,-177,1075),(131,17,9),'black',bevel=4)
    _qd_logo(case, 652,-217.5,941,120)
    for k in range(7):
        case.box((649,277,938-15*k),(172,2,7),'shell')
    for x in (605,676):
        case.box((x,-217,496),(33,3,17),'black',bevel=1)
    for y in (85,135):
        case.cyl((310,y,990),14,55,'silver',EAST)
        case.cable([(338,y,990),(399,y,1005),(474,y,1072),(545,y,1050)],5)
    _qd_station(unit)
    # Rack for the insertion tool, clear of the deck and the front port.
    for z in (521,1017):
        case.box((-407,0,z),(174,39,19),'steel',hit=True,bevel=2)
        case.ring((-510,0,z),25,16,24,'anodized')
    case.ring((-510,0,784),18,16,902,'steel',hit=True,n=56)
    case.ring((-510,0,1235),21,16,16,'plastic',hit=True)
    case.cyl((-510,0,330),19,6,'rubber',hit=True)
    for z in (904,1017):
        case.box((-310,-232.5,z),(149,28,12),'steel',(0,0,36.87),hit=True,bevel=2)
        case.ring((-384,-288,z),22,17,15,'anodized')
    case.ring((-384,-288,1054),18.5,15,370,'steel',hit=True)
    case.ring((-384,-288,1240),24,15,6,'plastic',hit=True)
    # Port manifold, KF shoulder and unobstructed stepped tube.
    for sign in (-1,1):
        case.box((0,sign*51,1228),(73,67,4),'brushed',bevel=1)
        case.box((sign*27,0,1228),(19,35,4),'brushed')
        for x in (-30,30):
            bolt(case,(x,sign*77,1230),2)
    case.ring((0,0,1233),21,13.78,12,'steel',n=64)
    case.ring((0,0,1241),27.5,20,4,'silver',n=64,hit=True)
    tube = unit.child('tube')
    tube.ring((0,0,847.3),16.5,13.78,783.4,'steel',n=64,hit=True)
    tube.ring((0,0,396.05),16.5,13.46,119.1,'brass',n=64,hit=True)
    # Top of blank puck = 1243 - 891.5 = 351.5; bottom at 341.5.
    unit.cyl((0,0,337.9),13.1,7,'brass',hit=True)
    unit.cyl((0,0,341.4),7.5,.12,'plastic')
    for _,x,y in circle(4.8,12,15):
        unit.cyl((x,y,342.37),.43,2,'plated',n=12)
    arc(unit,(0,0,343.5),13,11.76,4,188,532,'plated')
    unit.site('seat',(0,0,351.5))
    return [case.id,tube.id]


def _qd_logo(body,x,y,z,size):
    body.label('Q',(x,y,z),size,size,FRONT,'#fff9ee','#b32232')
    body.label('Quantum Design',(x,y,z-.62*size),1.16*size,.15*size,FRONT,'#70212a')


def _qd_station(unit):
    rack=unit.child('station',(1210,180,0))
    rack.box((0,0,254),(589,606,490),'shell',bevel=23,hit=True)
    rack.box((0,0,742),(700,670,486),'enamel',bevel=31,hit=True)
    rack.box((0,0,992.5),(697,667,15),'anodized',bevel=6,hit=True)
    rack.label('PPMS',( -165,-336,926),97,21,FRONT,'#252832')
    rack.label('DYNA',(-106,-336,884),210,46,FRONT,'#901523')
    rack.label('COOL',(107,-336,884),211,46,FRONT,'#272933')
    _qd_logo(rack,0,-336,651,109)
    for i in range(11):
        rack.box((0,304,154+i*17),(464,3,7),'black')
    for i in range(4):
        yy=55*i
        unit.cyl((915,256+yy,396),17,40,'steel',EAST)
        unit.cable([(895,256+yy,396),(729,258+yy,245),(593,394+yy,105),
                    (349,506+yy,94),(165-i*51,513,216),(130-i*48,232,294)],11,'rubber')
    rack.box((0,115,1007),(252,144,14),'black',bevel=6,hit=True)
    rack.box((0,116,1101),(50,30,189),'shell',bevel=4,hit=True)
    rack.box((0,95,1215),(509,37,319),'plastic',bevel=5,hit=True)
    rack.box((0,75.5,1218),(478,3,285),'darkglass')
    rack.label('PPMS   /   MultiVu', (0,73,1294),369,37,FRONT,'#dee3ef')
    for s,z in [('Temperature       298.0 K',1226),('Field                  0.00 T',1187),
                ('Chamber            Exchange',1148)]:
        rack.label(s,(0,73,z),343,22,FRONT,'#badad7')
    rack.box((-52,-198,1010),(426,136,20),'plastic',hit=True,bevel=5)
    for iy in range(6):
        for ix in range(21):
            if iy==0 and 3<=ix<=8:
                continue
            rack.box((ix*19.3-243,-251+iy*21.3,1024),(16.4,17.9,7),'shell',bevel=1)
    rack.box((-137,-251,1024),(113,18,7),'shell',bevel=1)
    rack.box((246,-190,1020),(61,99,40),'black',bevel=16,hit=True)
    rack.cable([(246,-142,1019),(230,-35,1004),(292,180,1004),(313,292,1004)],2)

def _qd_clamp(base):
    # Hinged KF clamp, right-hand nut and pivoting captive bolt. The split
    # of the clamp faces the operator; the two yokes are linked symmetrically.
    for sign in (1,-1):
        name = 'jaw' if sign>0 else 'opposite'
        jaw=base.child(name,(0,34,1245)).joint(
            name,(0,0,sign),0,60,mass=.09,step=1,title='KF clamp · spread',
            follow=None if sign>0 else ('jaw',1))
        a = 0 if sign>0 else 180
        for z,ri,h in [(0,28.4,13),(8,24,3),(-8,24,3)]:
            arc(jaw,(0,-34,z),38,ri,h,a-79,a+79,'anodized',hit=True)
        jaw.box((sign*5,0,sign*4),(13,10,7),'anodized',bevel=2)
        for z in (-6,6):
            jaw.box((9*sign,-74,z),(11,17,5),'anodized',bevel=1,hit=True)
        if sign<0:
            continue
        jaw.cyl((0,0,0),4.1,18,'anodized')
        bolt(jaw,(0,0,9),3)
        latch=jaw.child('latch',(9,-77,0)).joint('latch',Z,0,85,step=1,title='Swing bolt · release')
        latch.cyl(O,3,19,'steel')
        latch.cyl((-21,0,0),2.65,42,'silver',EAST,hit=True)
        for i in range(20):
            latch.ring((-41+i,0,0),3,2.57,.54,'steel',EAST,n=16)
        nut=latch.child('nut',(-28,0,0)).joint('nut',(-1,0,0),0,1440,step=30,
                                              title='Clamp nut · unwind',mass=.02)
        slide(nut,'nut_feed',(-1,0,0),4,'Thread',mass=.02,follow=('nut',1/360))
        nut.ring(O,8,3,8,'black',EAST,n=56)
        nut.contact('cyl',O,(8,8),EAST)
        for a,yy,zz in circle(7.9,32):
            nut.box((0,yy,zz),(6,.5,.6),'black',rot=(a,0,0))
        nut.box((-4.05,0,6),(0.2,1,2),'white')
    # The model carries the removable centering seal with the plug.
    cap=base.child('plug',(0,0,1243))
    slide(cap,'plug',Z,410,'Baffles · lift',.31)
    slide(cap,'stow',(-.8,-.6,0),480,'Baffles · align with sleeve',.31)
    cap.ring((0,0,2.1),23,20,4,'rubber')
    cap.ring((0,0,2.1),20,17,4,'brushed')
    cap.cyl((0,0,6.2),27.5,4,'silver',hit=True,n=64)
    cap.cyl((0,0,10.2),21,4,'brushed',hit=True,n=64)
    cap.cyl((0,0,12.3),20,.2,'steel',n=64)
    cap.cyl((0,0,-175),1.75,358,'steel',hit=True)
    for z in (-82,-135,-188,-241,-294,-347):
        cap.cyl((0,0,z),11.3,1.6,'brushed',hit=True)
        cap.cyl((0,0,z),2.9,5,'steel',n=6)
    cap.cyl((0,0,-357),2.8,8,'silver',hit=True)
    cap.site('flange_grip',(0,0,10))


def _qd_sample(base):
    carried=base.child('carried',(-510,0,356))
    slide(carried,'across',X,510,'Loaded tool · align',.16)
    slide(carried,'raise',Z,954,'Loaded tool · lift',.16)
    carried.joints[-1]['speed'] = 435
    seated=slide(carried.child('seated'),'seat',(0,0,-1),4.5,'Connector · press',.07,.05)
    puck=seated.child('puck').joint('index',Z,0,90,mass=.037,step=.5,title='Key · align')
    puck.site('sample',(0,0,.35))
    puck.cyl((0,0,-4.65),10.96,8.8,'plated',hit=True,n=64)
    for a,_,_ in circle(0,12,15):
        arc(puck,(0,0,-6.8),11.48,10.85,6.3,a-13,a+13,'plated')
    for z in (-2.9,-1.2):
        puck.ring((0,0,z),11.5,10.87,.85,'plated',n=64)
    puck.cyl((0,0,-9.25),7.8,.9,'plastic')
    for _,x,y in circle(4.8,12,15):
        puck.ring((x,y,-9.77),.78,.49,.18,'plated',n=16)
    puck.box((0,11.46,-8),(1.9,1.8,3.6),'plated',hit=True,bevel=.2)
    puck.cyl((0,0,-.34),11.48,.62,'pcb',n=64)
    puck.box((0,0,-.025),(11.8,11.8,.05),'plated')
    puck.box((0,0,.23),(5.4,4.7,.45),'darkglass',bevel=.07,hit=True)
    for sign in (-1,1):
        bolt(puck,(sign*8,sign*5.8,-.02),.79,mat='plated')
        for i in range(6):
            x=sign*8.5
            y=-3.75+i*1.5
            puck.box((x,y,0),(2.1,.76,.07),'plated')
            if i in (1,4):
                puck.cable([(x,y,.04),(x*.82,y,.75),(sign*3,y*.82,.96),
                            (sign*2,y*.77,.48)],.038,'plated',6)
    puck.label('RESISTIVITY OPTION',(0,8,.02),11.3,1.4)
    # Coordinates for the independent empty tool live on the indexed puck.
    # They unlock only at 90°; +local Y then points back to the rack (-world X).
    tool=slide(puck.child('inserter'),'withdraw',Z,958.5,'Empty tool · withdraw',.29)
    tool.joints[-1]['speed'] = 435
    slide(tool,'park',Y,510,'Empty tool · park',.29)
    tool.ring((0,0,30),12.4,11.6,65,'silver',n=64)
    tool.contact('cyl',(0,0,30),(12.4,65))
    tool.cyl((0,0,63),12.4,3,'brushed')
    tool.cyl((0,0,513),2.65,901,'steel',hit=True)
    for z in (72,947):
        tool.cyl((0,0,z),4.8,14,'anodized')
    tool.cyl((0,0,1004),14,90,'plastic',hit=True,n=72)
    tool.cyl((0,0,959),14.4,4,'aluminum')
    for i in range(27):
        tool.ring((0,0,965+i*3),14.32,13.9,1.5,'rubber')
    tool.cyl((0,0,1048),14.6,3,'brushed')
    tool.box((12,0,958),(4,1.2,3),'red')
    tool.site('tool_grip',(0,0,1005))
    lever=tool.child('lever',(-8,0,1052)).joint('lever',(0,-1,0),0,90,
                  title='Tool lever · release',mass=.012,step=1)
    lever.box((14,0,1),(30,8,4),'plastic',bevel=1.5,hit=True)
    lever.cyl(O,3,10,'anodized',FRONT)
    bolt(lever,(0,-5,0),1.8,FRONT)
    return tool


def dynacool(b):
    hidden = _qd_case(b)
    lab=b.base()
    _qd_clamp(lab)
    tool=_qd_sample(lab)
    closed=dict(jaw=0,plug=0,stow=0)
    _gate(b,'nut','Bring the jaws and swing bolt together.',latch=0,**closed)
    _gate(b,'latch','Back off the nut with both jaws shut.',nut=(1440,36),**closed)
    _gate(b,'jaw','Seat the blank and swing the bolt clear.',plug=0,stow=0,latch=(85,2))
    rack=[dict(across=0),dict(park=510)]
    _gate(b,'plug','Park the tool and center the baffles over the open port or sleeve.',
          *[dict(**opt,stow=x) for opt in rack for x in (0,480)],jaw=60)
    _gate(b,'stow','Raise the baffles clear with the tool parked.',*rack,plug=410)
    clear=dict(plug=0,stow=480,jaw=60,lever=0,withdraw=0,park=0)
    _gate(b,'raise','Align the tool over the rack or the open port.',dict(across=0),
          dict(across=(510,.22),**clear),seat=(0,.24),index=0)
    _gate(b,'across','Raise the tool and clear the baffles.',**{'raise':954},**clear)
    low=dict(across=(510,.22),**{'raise':(0,.18)})
    _gate(b,'index','Lower to the connector before rotating.',**low,seat=(0,.1),**clear)
    _gate(b,'seat','Index the key before pressing the connector.',**low,index=(90,.18),**clear)
    _gate(b,'lever','Seat the connector and bring the cup to the puck.',seat=(4.5,.08),withdraw=(0,.13),park=0)
    _gate(b,'withdraw','Release the lever and align the empty tool.',dict(park=0),dict(park=510),
          lever=(90,2),seat=(4.5,.24))
    _gate(b,'park','Withdraw the empty cup above the open port.',withdraw=958.5,stow=480,plug=0)
    b.robot=(0,-55,1243)
    b.view('DynaCool',(-1550,-3230,2070),(446,0,704))
    b.view('KF clamp',(-145,-216,1472),(0,-5,1247))
    b.view('Tool rack',(-698,-386,1544),(-510,0,1341))
    b.view('Sample exchange',(-1107,-2090,1785),(-255,0,1556))
    b.view('Seat · cutaway',(-60,-79,396),(0,0,353),hidden+[tool.id])
    b.view('Transport puck · rack',(-535,-39,389),(-510,0,356),hidden+[tool.id])
    unclamp=[('Back off the captive nut',_target(nut=1440)),('Swing the bolt free',_target(latch=85)),
             ('Spread the hinged clamp',_target(jaw=60)),('Lift the baffles out',_target(plug=410)),
             ('Center the baffles over the sleeve',_target(stow=480)),
             ('Lower the assembly into the sleeve',_target(plug=0,stow=480))]
    opened={'lab.nut':1440,'lab.latch':85,'lab.jaw':60,'lab.stow':480}
    insert=[('Lift the loaded rod out of the rack',_target(**{'raise':954})),
            ('Center the cup above the port',_target(across=(510,.22))),
            ('Lower the puck to the indexing ring',_target(**{'raise':(0,.18)})),
            ('Find the keyway',_target(index=(90,.18))),('Seat the twelve sockets',_target(seat=(4.5,.08))),
            ('Flip the tool lever up',_target(lever=90)),('Withdraw the empty cup',_target(withdraw=958.5)),
            ('Return the tool to the rack',_target(park=510)),('Lower the parked tool',_target(withdraw=0))]
    seal=[('Lift the baffles out of storage',_target(plug=410)),
          ('Center the baffles over the port',_target(stow=0)),('Replace the blank and seal',_target(plug=0)),
          ('Bring the jaws together',_target(jaw=0)),('Close the swing bolt',_target(latch=0)),
          ('Tighten the clamp nut',_target(nut=0,seat=(4.5,.12),park=510,withdraw=0))]
    b.task('open','Open the sample port','Unlatch the KF-40 clamp and clear the baffles.',unclamp,view='KF clamp')
    b.task('index','Index and seat the puck','Start at the indexing ring. Align, seat and release the keyed puck.',
           insert[3:6],start={**opened,'lab.across':510},view='Seat · cutaway',robot=(0,0,1360))
    b.task('exchange','Install a transport puck','Load the resistivity puck, park the tool and reseal the port.',
           unclamp+insert+seal,view='Sample exchange',robot=(-235,0,1670))
    b.notes=[
        '9 T PPMS DynaCool at 298 K, zero field and vented. The 23 mm keyed puck seats 891.5 mm below the port. The test stops at mechanical closure.',
        'The cup starts with the sample attached. Guided axes and interlocks represent pickup, keying and release; the clamp halves move together and the removable seal travels with the baffles.',
        'Rack, shaft lengths, seating travel and contact forces are estimates. Connector pins, wiring and hoses are visual details. The full transfer needs overhead reach; indexing and the clamp have separate tasks.']


# A-12 coordinates: +z here is +Y in the assembly; -x is +Z and
# -y (operator side) is +X. Heights below are relative to the specimen axis.
APT_Z = 1055


def _flange(s,pos,ro,ri,depth,rot=O,window=False,bolts=8,coupled=True):
    """Paired ConFlat flanges with a visible parting line and bolt circle."""
    R=Rotation.from_euler('xyz',rot,degrees=True)
    p=np.asarray(pos)
    norm=R.apply(Z)
    if coupled:
        s.ring(p,ro-1,ri,1.2,'anodized',rot,n=64)
    layers=[(k*(depth+1)/4,(depth-1)/2) for k in (-1,1)] if coupled else [(0,depth)]
    for d,h in layers:
        s.ring(p+d*norm,ro,ri,h,'titanium',rot,n=64)
        s.ring(p+(d-h*.34)*norm,ro+.13,ro-.25,.65,'brushed',rot,n=64)
    if window:
        s.cyl(p+(depth*.43)*norm,ri,3,'glass',rot,n=64)
        s.ring(p+(depth*.44)*norm,ri+.8,ri-1.6,3,'silver',rot,n=64)
        s.contact('cyl',p,(ro,depth),rot)
    for _,x,y in circle(ro-min(11,(ro-ri)/2),bolts,180/bolts):
        bolt(s,p+R.apply((x,y,depth/2)),min(5.3,(ro-ri)*.26),rot,hexhead=True)


def _table(b):
    s=b.base('optical_table')
    x0,y0=487.6,115
    s.box((x0,y0,704),(1800,900,194),'anodized',bevel=7,hit=True)
    s.box((x0,y0,803),(1799,899,4),'holes',hit=True)
    for z in (618,780):
        s.box((x0,y0,z),(1802,902,3),'aluminum',bevel=1)
    for x in (-94,1068):
        for y in (-150,380):
            s.cyl((x,y,52),104,104,'black',hit=True)
            s.cyl((x,y,294),98,380,'anodized',hit=True)
            for z,r,d,m in [(488,100,8,'steel'),(527,101,70,'black'),
                            (570,104,16,'steel'),(592.5,81,29,'rubber')]:
                s.cyl((x,y,z),r,d,m,hit=True)
            for i in range(5):
                s.ring((x,y,494+14*i),103,99,5,'rubber')
        s.box((x,115,185),(81,357,93),'black',hit=True)
    for y in (-150,380):
        s.box((487,y,185),(982,73,90),'anodized',hit=True)
    s.label('FAU     /     OXCART',(884,-336.25,713),299,35,FRONT,'#c7d5da')
    # Freestanding cryocooler support, T-slot face channels and hoist.
    for x in (-362,583):
        s.cyl((x,695,21),55,40,'black',hit=True)
    s.box((111,695,100),(1118,120,120),'anodized',hit=True,bevel=3)
    s.box((111,695,1004),(120,120,1688),'black',hit=True,bevel=3)
    s.box((111,574,1908),(120,626,120),'anodized',hit=True,bevel=3)
    for sign in (-1,1):
        for offset in (-43,0,43):
            s.box((111+60*sign,695+offset,1003),(1,10,1686),'rubber')
            s.box((111+60*sign,577,1907+offset),(1,621,10),'black')
        for z in (158,1838):
            s.box((111+65*sign,687,z),(9,131,205),'anodized',bevel=2)
            for y in (642,732):
                for h in (-82,-31,30,83):
                    bolt(s,(111+70*sign,y,z+h),5.4,(0,90*sign,0))
    s.box((111,193,1908),(154,141,332),'brushed',hit=True,bevel=5)
    s.box((111,197,2145),(101,109,148),'anodized',hit=True,bevel=4)
    s.box((111,197,2235),(103,111,36),'black',hit=True,bevel=4)
    s.box((111,80,1916),(198,86,190),'aluminum',hit=True,bevel=3)
    s.box((111,1,1884),(216,119,156),'white',hit=True,bevel=4)
    for k in (-1,1):
        for y in (156,224):
            s.box((111+k*78,y,1908),(4,11,315),'anodized')
        s.cyl((111+k*73,2,1749),9,114,'silver',hit=True)
        bolt(s,(111+k*73,-59,1880),7,FRONT)
    # Vibration-isolated lines on the back of the mast.
    for dx in (-31,31):
        s.cable([(111+dx,33,1716),(111+dx,308,1615),(111+dx,490,1600),
                 (225+dx,682,1521),(225+dx,714,990),(250+dx,787,276),
                 (543+dx,800,220),(760+dx,627,370)],12,'brushed')
    s.box((782,665,350),(316,138,449),'anodized',bevel=9,hit=True)
    for x in (690,880):
        s.box((x,665,68),(65,83,138),'black',bevel=3,hit=True)
    return s


def _barrel(s,pos,ro,ri,lo,hi,ports,rot=O):
    """Hollow chamber with cutouts where the welded transfer ports join.
    ports: (angle at inner wall, half angular aperture, axial low, axial high).
    """
    levels=sorted({lo,hi,*[a for port in ports for a in port[2:]]})
    R=Rotation.from_euler("xyz",rot,degrees=True)
    for z1,z2 in zip(levels,levels[1:]):
        cuts=sorted([(a-w,a+w) for a,w,l,u in ports if l<=z1 and z2<=u])
        h=z2-z1
        if not cuts:
            s.ring(np.array(pos)+R.apply((0,0,(z1+z2)/2)),ro,ri,h,'titanium',rot,n=72,hit=True)
            continue
        for (_,start),(end,_) in zip(cuts,cuts[1:]+[(cuts[0][0]+360,0)]):
            if end-start<.1:
                continue
            first=len(s.hit)
            arc(s,(0,0,(z1+z2)/2),ro,ri,h,start,end,'titanium',hit=True)
            # arc creates a local mesh. Place the entire piece on the tube axis.
            x,y,z,w=R.as_quat()
            s.draw[-1][1:3]=[list(pos),[w,x,y,z]]
            for sector in s.hit[first:]:
                q=Rotation.from_quat(np.roll(sector[2],-1))
                sector[1]=(R.apply(sector[1])+pos).tolist()
                sector[2]=np.roll((R*q).as_quat(),1).tolist()


def _apt_main(outer):
    s=outer.child('main')
    # Transverse titanium tube, cold head, detector end and paired getters.
    _barrel(s,O,104,100,-197.7,197.7,[(270,17,-21,41),(180,44,-16,136)],EAST)
    for sign in (-1,1):
        end=(210*sign,0,0)
        _flange(s,end,126.6,101,49.2,(0,90*sign,0),bolts=24)
        s.contact('cyl',end,(126,47),EAST)
        x=221.4*sign
        s.box((x,0,-244),(70,290,12),'brushed',bevel=3,hit=True)
        for y in (-112,112):
            s.box((x,y,-163),(15,44,148),'brushed',bevel=2,hit=True)
            s.box((x-7*sign,y,-88),(46,41,15),'titanium',bevel=2)
            bolt(s,(x+22,y,-238),6)
    s.cyl((-237,0,0),121,8,'titanium',EAST,n=72)
    for i,(yy,zz) in enumerate(((71,0),(-71,0),(0,71),(0,-71),(0,0))):
        s.cyl((-259,yy,zz),24,36,'silver',EAST)
        _flange(s,(-280,yy,zz),31,13,13,(0,-90,0),bolts=6,coupled=False)
        s.cyl((-301,yy,zz),11,32,'brass',EAST)
        s.cyl((-321,yy,zz),7,12,'anodized',EAST)
        s.cable([(-328,yy,zz),(-363,yy+5,zz-2),(-386,yy+23,zz-42),
                 (-362,154,-209),(-251,254+13*i,-228),(-66,410,-209)],3.5,'rubber')
    s.cyl((236,0,0),119,8,'titanium',EAST,n=72)
    for y in (-57.5,57.5):
        s.cyl((249,y,0),35,25,'steel',EAST)
        _flange(s,(269,y,0),56.7,32,35,EAST)
        s.cyl((272,y,0),31.8,29,'steel',EAST)
        s.cyl((296,y,0),9,20,'white',EAST)
        s.cable([(306,y,0),(365,y,-44),(409,112,-219),(336,336,-221),(106,417,-180)],4.5)
    for sign in (1,-1):
        s.ring((10,sign*117,0),40,27,74,'titanium',FRONT,n=56)
        _flange(s,(10,sign*150,0),56.7,30.6,34,(90*-sign,0,0),sign==1)
    # Lid welded to the transverse tube and major service flanges.
    s.ring((60,0,107),102.5,96,100,'titanium',n=72)
    _flange(s,(60,0,170),126.6,102,49.2,bolts=24)
    s.cyl((60,0,192),105,6,'brushed',n=72)
    s.contact('cyl',(60,0,133),(126,122))
    for x,y in [(-7,-56),(-7,56),(48,-89),(52,89)]:
        _flange(s,(x,y,208),16.8,5,20,bolts=4)
        s.cyl((x,y,226),5,17,'brass')
        s.cable([(x,y,232),(x-21,y*1.6,258),(x-114,y*1.95,189),
                 (x-151,181,55),(-42,418,-161)],2.1,'red' if y<0 else 'rubber')
    # Thermal link isolation bellows and cryocooler directly above the stage.
    for z,r,h,m in [(215,55,40,'steel'),(245,74,21,'shield_apt'),(277,57,49,'anodized'),
                    (330,86,58,'brushed'),(435,93,154,'titanium'),(535,88,52,'brushed'),
                    (604,79,91,'aluminum'),(658,92,17,'brushed'),(679,85,25,'anodized')]:
        s.cyl((110,10,z),r,h,m,n=72,hit=True)
    for z in (231,298,526,652):
        _flange(s,(110,10,z),97,73,17,bolts=12)
    for _,x,y in circle(88,4,45):
        s.cyl((110+x,10+y,266),5,66,'steel')
        s.cyl((110+x,10+y,592),6,123,'steel')
    for i in range(13):
        s.ring((110,10,251+i*3.3),62,56,1.8,'silver',n=56)
    s.box((110,11,718),(119,111,60),'brushed',bevel=4,hit=True)
    s.cyl((110,-112,601),46,111,'white',FRONT,True)
    for d in range(6):
        s.ring((110,-116-d*9,601),47.7,42,4,'aluminum',FRONT)
    s.cable([(110,-162,602),(106,-197,580),(260,-129,454),(287,210,16),(124,427,-172)],6)
    # Side camera, focus barrel and rear feed-through rack.
    s.cyl((10,239,0),28,143,'anodized',FRONT,True)
    for y in (178,195,249,261,295):
        s.ring((10,y,0),33,26,9,'plastic',FRONT)
    s.box((10,346,0),(82,84,61),'black',hit=True,bevel=4)
    s.box((10,318,-129),(34,59,195),'brushed',bevel=2,hit=True)
    s.box((10,318,-238),(92,106,24),'black',bevel=1,hit=True)
    s.box((29,459,-155),(235,91,182),'shell_apt',hit=True,bevel=7)
    s.cable([(10,387,0),(20,465,-1),(31,496,-91)],4)
    return s


def _apt_lock(s):
    # Load lock (A-12 LL2) and long/short linear-rotary magnetic shafts.
    _barrel(s,(314.3,-440,0),42,38,-49,49,
            [(0,34,-23,23),(90,34,-23,23),(180,34,-23,23),(270,34,-23,23)])
    for z in (-59,59):
        _flange(s,(314.3,-440,z),56.75,33,29,(0,0,0) if z>0 else (180,0,0),
                window=z>0,bolts=8)
    for x in (256,373):
        s.ring((x,-440,0),34,23,61,'titanium',EAST,hit=True)
    for x in (225,394):
        _flange(s,(x,-440,0),56.75,29,34,EAST,bolts=8)
    s.cyl((314,-388,0),32,56,'steel',FRONT,True)
    _flange(s,(314,-354,0),56.75,32,26,FRONT)
    s.cyl((314,-302,0),54,82,'anodized',FRONT,True)
    for i in range(8):
        s.cyl((314,-338+i*9,0),56.2,2.9,'brushed',FRONT)
    s.box((314,-233,0),(117,64,99),'plastic',bevel=4,hit=True)
    s.cyl((314,-193,0),38,20,'black',FRONT)
    s.cable([(314,-181,2),(363,-146,-28),(414,97,-225),(206,400,-197),(128,417,-204)],6)
    s.cyl((314,-527,0),31,116,'titanium',FRONT,True)
    _flange(s,(314,-599,0),56.75,31,35,FRONT)
    s.cyl((314,-618,0),37,12,'silver',FRONT)
    s.cyl((314,-733,0),9,234,'steel',FRONT,True)
    s.cyl((314,-796,0),17,81,'black',FRONT,True)
    for y in (-845,-764,-789):
        s.ring((314,y,0),16,9,7,'silver',FRONT)
    s.cyl((314,-550,-72),19,96,'silver',hit=True)
    _flange(s,(314,-550,-86),32,18,12,(180,0,0),bolts=6)
    s.box((314,-550,-142),(61,61,65),'blue',hit=True,bevel=4)
    # Stock Y and X ferromagnetic drive envelopes are stationary. The
    # collars slide/rotate outside; the specimen and rod move inside.
    s.ring((419,-440,0),33,22,18,'brushed',EAST)
    s.ring((432,-440,0),29,4,9,'steel',EAST,n=64)
    s.ring((649,-440,0),9,6.5,426,'steel',EAST,n=56)
    s.contact('cyl',(649,-440,0),(9,426),EAST)
    s.cyl((862,-440,0),13,7,'anodized',EAST,hit=True)
    # Clamp under the load lock, connected to the optical table.
    s.box((314,-343,-240),(82,252,20),'brushed',bevel=3,hit=True)
    for x in (287,341):
        s.cyl((x,-440,-151),12,157,'steel',hit=True)
        bolt(s,(x,-260,-229.9),5)
    s.cyl((314,-440,-74),32,7,'aluminum')
    s.cyl((314,-440,-99),14,42,'steel')
    s.cable([(314,-440,-119),(307,-419,-168),(249,-320,-200),
             (397,-43,-228),(375,301,-238),(100,416,-196)],2,'red')


def _apt_buffer(s):
    # Upright buffer with two perpendicular transfer bores; the carousel
    # axis is offset 35 mm from each, matching the tangential dovetail rails.
    _barrel(s,(45,-405,0),65,61,-211,141,
            [(124,22,-24,24),(236,22,-24,24),(326,22,-24,24)])
    for z,r in [(164,44),(-235,31)]:
        _flange(s,(45,-405,z),76, r,44,O if z>0 else (180,0,0),z>0,12)
    for sign in (-1,1):
        _flange(s,(10,-415+sign*115,0),56.75,29,35,(90*-sign,0,0))
        s.ring((10,-405+sign*(84-5*sign),0),35,26,84-10*sign,'titanium',FRONT)
        # Sloping observation ports, angled toward the center of the carousel.
        direction=np.array([sign,-1,1])/np.sqrt(3)
        rot=(0,54.7356,-45 if sign>0 else -135)
        center=np.array([45,-405,40])
        s.ring(center+direction*104,34,30,78,'silver',rot)
        _flange(s,center+direction*149,56.75,29,36,rot,True)
    s.ring((123,-440,0),35,25,66,'titanium',EAST)
    _flange(s,(155,-440,0),56.75,30,35,EAST)
    # Main transfer tube and bellows.
    s.ring((10,-263,0),40,30,75,'steel',FRONT,hit=True)
    for i in range(9):
        s.ring((10,-239-i*5,0),44.3,40,2.3,'silver',FRONT)
    s.ring((10,-600,0),36,28,115,'steel',FRONT,hit=True)
    for i in range(16):
        s.ring((10,-565-i*4.4,0),40,35.6,2.5,'silver',FRONT)
    _flange(s,(10,-660,0),56.75,26,34,FRONT)
    s.ring((10,-677,0),38,10,7,'steel',FRONT)
    for dx in (-46,46):
        s.cyl((10+dx,-603,0),3.5,114,'brass',FRONT)
    s.ring((10,-1029,0),14.7,9,704,'steel',FRONT,n=56)
    s.contact('cyl',(10,-1029,0),(14.7,704),FRONT)
    s.cyl((10,-1380,0),18.8,7,'black',FRONT,True)
    # Vertical magnetic feed-through extends below the table overhang.
    s.ring((45,-405,-301),31,18,88,'brushed')
    _flange(s,(45,-405,-329),43,21,25,(180,0,0),bolts=6)
    s.ring((45,-405,-516),17,12.7,340,'steel')
    s.contact('cyl',(45,-405,-516),(17,340))
    s.cyl((45,-405,-686),24,6,'anodized',hit=True)
    # Turbo pump and overhanging support rails.
    for x in (-55,145):
        s.box((x,-291,-241),(40,429,18),'brushed',bevel=3,hit=True)
        for y in (-320,-270,-121):
            bolt(s,(x,y,-232),5)
        s.box((x/2+22.5,-405,-223),(100,24,18),'titanium')
    s.cyl((-51,-405,-143),49,90,'steel',EAST,True)
    _flange(s,(-102,-405,-143),76,50,39,(0,-90,0),bolts=12)
    s.cyl((-180,-405,-143),70,125,'aluminum',EAST,True)
    s.box((-270,-393,-140),(72,143,143),'anodized',hit=True,bevel=5)
    s.label('nEXT',(-254,-465,-125),36,11,FRONT,'#ffefde')
    s.box((-207,-402,-66),(115,115,15),'plastic',bevel=4)
    s.cyl((-207,-402,-56),51,7,'black')
    for i in range(7):
        s.ring((-207,-402,-51),51-i*6,49.6-i*6,1,'anodized',n=64)
    for k in (-1,1):
        s.box((-207,-402,-50),(2,132,1.1),'steel',(0,0,45*k))
    s.cyl((-316,-397,-139),18,29,'steel',EAST)
    s.cable([(-330,-397,-139),(-430,-394,-154),(-464,-361,-259),
             (-479,116,-387),(-441,431,-244),(-276,507,-212),(-70,477,-166)],12,'steel')


def _apt_valve(b,root,s,name,pos,rot,title):
    # Released blade slides into the hollow rear of the gate body.
    valve=root.child(name,pos,rot)
    R=Rotation.from_euler('xyz',rot,degrees=True)
    p=np.array(pos)
    for side in (-1,1):
        s.box(p+R.apply((side*48,56,0)),(21,226,47),'brushed',rot,True,3)
        s.box(p+R.apply((0,106,side*18)),(80,122,11),'brushed',rot,True,2)
        s.ring(p+R.apply((0,0,side*18)),56,32,11,'titanium',rot)
    s.box(p+R.apply((0,-49,0)),(78,20,47),'brushed',rot,True,3)
    s.box(p+R.apply((0,217,0)),(111,96,42),'anodized',rot,True,6)
    for u in (-47,47):
        for v in (27,91,142):
            bolt(s,p+R.apply((u,v,24)),3,rot)
    s.label('GATE',p+R.apply((0,209,22)),68,14,rot)
    slide(valve,name,Y,82,title,.34)
    valve.cyl(O,37,9,'brushed',hit=True,n=64)
    valve.ring((0,0,-4.7),36,34,1.2,'rubber',n=64)
    valve.cyl((0,96,0),7,123,'silver',FRONT,True)
    b.motor('lab.'+name)


LL_STROKE = 297.58
BC_APPROACH = 77
BC_STROKE = 406.5


def _apt_plate(p):
    """Dovetail specimen carrier 25 x 19.5 x 9, with open transfer-pin slot."""
    # Four-sided frusta; edges slope inward to mate with the two rails.
    def segment(x1,x2,low,high):
        pts=[]
        for z,edges in ((-2.5,low),(2.5,high)):
            a,b,c,d=edges
            pts.extend([(x1,a,z),(x2,b,z),(x2,c,z),(x1,d,z)])
        faces=[]
        verts=[]
        orders=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
        for order in orders:
            k=len(verts)
            verts.extend(pts[i] for i in order)
            faces.extend([(k,k+1,k+2),(k,k+2,k+3)])
        p.mesh(verts,faces,'CuCrZr')
    segment(-12.5,-4.98,(-7.16,-9.75,9.75,7.16),(-4.57,-7.16,7.16,4.57))
    segment(-4.98,3,(-9.75,-9.75,9.75,9.75),(-7.16,-7.16,7.16,7.16))
    for a,b,gap in ((3,8,1.56),(8,11,4),(11,12.5,1.56)):
        segment(a,b,(-9.75,-9.75,-gap,-gap),(-7.16,-7.16,-gap,-gap))
        segment(a,b,(gap,gap,9.75,9.75),(gap,gap,7.16,7.16))
    p.contact('box',(-1,0,0),(22,14.31,5))
    p.label('OXBA',(-9.5,0,2.51),7,2.3,(0,0,90),'#633624')
    p.box((0,0,4.5),(11,8,4),'CuCrZr',(0,0,45),True,.42)
    for u in (-2.47,0,2.47):
        p.cyl((u,u,6.48),1.28,.06,'black')
        p.ring((u,u,6.54),1.49,1,.12,'CuCrZr')
        bolt(p,(u+2.79,u-2.79,4.57),.7,(90,0,45))
    p.cyl((0,0,9.3),.98,5.6,'brushed')
    p.cyl((0,0,12.7),.975,1.2,'silver',r2=.44)
    p.cyl((0,0,14.15),.25,1.7,'silver')
    p.cyl((0,0,16.3),.25,2.6,'silver',r2=.006)
    p.site('specimen',(0,0,17.6))


def _apt_carousel(base):
    shaft=base.child('carousel',(45,-405,0))
    shaft.joint('index',(0,0,-1),0,90,mass=1.8,step=.5,title='Carousel · face buffer arm')
    shaft.cyl((0,0,-290),9.5,618,'steel',hit=True)
    shaft.cyl((0,0,17),13.6,7,'tan',n=48)
    shaft.ring((0,0,-571),32,18,150,'anodized',n=48)
    for z in (-492,-646):
        shaft.ring((0,0,z),38,18,14,'black',n=48)
    shaft.contact('cyl',(0,0,-571),(32,150))
    shaft.box((0,-34,-570),(22,8,108),'steel',bevel=3,hit=True)
    shaft.box((0,-39,-530),(2,1,13),'red')
    # Five 30 mm high carousel stages, with four tangential slideways each.
    for j in range(4):
        side=shaft.child('channel'+str(j),rot=(0,0,90*j))
        for level in range(5):
            z=-30*level
            if j==0:
                shaft.ring((0,0,z),15.1,13.8,29.7,'CuCrZr')
                shaft.ring((0,0,z),13.8,9.55,29.9,'tan')
            # Relieve the centre of the guide for the cross-pin in its
            # release orientation. Webs at the corners leave open windows.
            for k in (-1,1):
                side.box((0,-29.5,z+k*8.7),(35,5.85,12.4),'CuCrZr',hit=True,bevel=.35)
                side.box((23,-23,z+k*12.65),(20.8,5.6,4.45),'CuCrZr',(0,0,45),bevel=.4)
                side.box((15.8,-15.8,z+k*12.65),(15.7,5.6,4.45),'CuCrZr',(0,0,-45),bevel=.4)
            for dz in ((14.9,-14.9) if level==0 else (-14.9,)):
                side.box((0,-35,z+dz),(43,5,9.7),'steel',bevel=.36)
                for x in (-15,15):
                    bolt(side,(x,-37.55,z+dz),1.6,FRONT)
                for k in (-1,1):
                    side.box((0,-36.7,z+dz+k*5.5),(43,1.4,1.3),'steel')
    # Separate handle and puck axes share the capture phase. Withdrawal
    # axes act on the empty handles only. The parked puck rotates with the
    # carousel; its second straight transfer is then toward the stage.
    carriage=shaft.child('carrier',(299.08,-35,0))
    slide(carriage,'carry_ll',(-1,0,0),LL_STROKE,'Loading',.021,follow=('push',1))
    carriage=carriage.child('rail_carriage')
    slide(carriage,'carry_bc',(-1,0,0),BC_STROKE,'Transport',.021,follow=('deliver',1))
    puck=carriage.child('puck')
    puck.joint('face',X,0,90,mass=.024,follow=('roll',1))
    _apt_plate(puck)


def _apt_rod(base,load):
    # Both magnetic collars surround a stationary tube. Reference dimensions
    # for LL tip 57.5 x 6 and BC tip 150 x 10 from the part drawings.
    if load:
        a=base.child('ll_rod',(344.08,-440,0))
        slide(a,'push',(-1,0,0),LL_STROKE,'Load lock · insert',.31,.01)
        a.joints[-1]['speed']=160
        slide(a,'leave',X,LL_STROKE,'Load lock · retract empty',.31,.01)
        a.joints[-1]['speed']=160
        a.joint('roll',X,0,90,step=1,mass=.31,title='Load lock · roll upright')
        a=a.child('ll_bayonet').joint('release',X,0,90,step=1,mass=.22,title='Load lock · unlock pin')
        length,ro,ri=79.2,17.5,10.2
        offset=450.6
        ranges=[(19.5,53.5,3,'steel'),(53.5,61,1.5,'brushed'),(61,offset,2.5,'steel')]
    else:
        a=base.child('bc_rod',(10,-483.5,0),(0,0,-90))
        for n,k,L,title in [('reach',-1,BC_APPROACH,'Buffer arm · dock'),
                            ('deliver',-1,BC_STROKE,'Buffer arm · deliver'),
                            ('return',1,BC_APPROACH+BC_STROKE,'Buffer arm · withdraw')]:
            slide(a,n,(k,0,0),L,title,.51)
            a.joints[-1]['speed']=150
        a.joint('grip',X,0,90,mass=.51,step=1,title='Buffer arm · lock pin')
        length,ro,ri=93,27,15.8
        offset=833.5
        ranges=[(19.5,43.5,3,'tan'),(43.5,153.5,5,'steel'),(153.5,offset,6.8,'steel')]
    for lo,hi,r,m in [(4.5,19.5,1.49,'silver'),*ranges]:
        a.cyl(((lo+hi)/2,0,0),r,hi-lo,m,EAST,True)
    a.cyl((4,0,0),.65,1,'silver',EAST,n=36,r2=1.49)
    a.cyl((9.5,0,0),.75,6,'silver',FRONT,True)
    for x in (25,49):
        a.cyl((x,0,2.95 if load or x<40 else 4.95),.83,.14,'black',n=6)
    a.ring((offset,0,0),ro,ri,length,'anodized',EAST,n=56)
    a.contact('cyl',(offset,0,0),(ro,length),EAST)
    for sign in (-1,1):
        a.ring((offset+sign*(length/2-6),0,0),ro+.6,ri,5,'brushed',EAST)
    for i in range(-4,5):
        a.ring((offset+i*5,0,0),ro+.25,ro-.25,1.5,'rubber',EAST)
    a.box((offset,0,ro+.3),(length*.58,1.8,.65),'red')
    a.site('ll_grasp' if load else 'bc_grasp',(offset,0,0))


def _apt_stage(s):
    # Analysis receptacle in transfer pose; microelectrode faces -x detector.
    # Recess behind the guide to clear the unlocking cross-pin.
    s.box((21.4,0,0),(16,44,65),'CuCrZr',bevel=1.2,hit=True)
    for sign in (-1,1):
        s.box((13,0,sign*17.4),(.85,44,29.8),'CuCrZr',bevel=.3,hit=True)
        z=sign*15.3
        s.box((10,0,z),(5,36,10.8),'CuCrZr',bevel=.45,hit=True)
        s.box((8.1,0,sign*9.2),(1.2,35,1.6),'CuCrZr')
        s.box((11,0,sign*24.8),(4,37,6),'silver',bevel=.35)
        for y in (-12,12):
            bolt(s,(7.5,y,z),1.65,(0,-90,0))
            bolt(s,(9,y,sign*24.8),1.8,(0,-90,0))
    s.box((11,16.4,0),(6,7.72,19),'brushed',bevel=.3)
    s.box((38,0,14),(16,59,67),'tan',bevel=2)
    s.box((31,0,55),(57,69,16),'anodized',bevel=2)
    for y in (-25,25):
        for x in (10,49):
            s.cyl((x,y,123),5,122,'steel')
    s.box((-20,0,30),(22,37,13),'CuCrZr',bevel=1)
    s.cyl((-22,0,102),6,136,'brushed')
    s.ring((-20,0,0),24,4,8,'brushed',EAST)
    s.ring((-15,0,0),6.8,1,2,'silver',EAST)
    for _,y,z in circle(18,8):
        bolt(s,(-16,y,z),1.7,EAST)
    s.site('analysis',(10,0,0))
    s.site('electrode',(-14,0,0))


def oxcart(b):
    b.material('titanium','#c3b49b',.86,.255)
    b.material('shield_apt','#c79744',.92,.28)
    b.material('CuCrZr','#c88458',.81,.29)
    b.material('tan','#c0a577',.18,.36)
    b.material('shell_apt','#343842',.61,.27)
    _table(b)
    lab=b.base(pos=(0,0,APT_Z))
    main=_apt_main(lab)
    buf=lab.child('buffer')
    ll=lab.child('ll')
    _apt_buffer(buf)
    _apt_lock(ll)
    _apt_valve(b,lab,ll,'gate_ll',(190,-440,0),(180,-90,0),'Gate · load lock')
    _apt_valve(b,lab,buf,'gate_mc',(10,-195,0),FRONT,'Gate · analysis')
    for y in (-221,-169):
        buf.ring((10,y,0),36,27,11,'steel',FRONT)
    _apt_stage(lab)
    _apt_rod(lab,True)
    _apt_rod(lab,False)
    _apt_carousel(lab)
    # Interlocks keep each sheath clear of the two valve blades and
    # prevent either magnetic drive turning the parked specimen.
    L=LL_STROKE
    P=BC_APPROACH
    D=BC_STROKE
    _gate(b,'gate_ll','Isolate analysis and withdraw the load-lock shaft.',
          dict(push=0),dict(leave=L),gate_mc=0,index=0)
    _gate(b,'roll','Park the specimen in the load lock before turning it.',push=0)
    _gate(b,'push','Open the load-lock gate and align the specimen with the upper rail.',
          roll=(90,.35),gate_ll=82,release=0,leave=0,index=(0,.09))
    _gate(b,'release','Dock in the upper rail with the pin fully inserted.',
          push=(L,.25),leave=(0,.2),index=(0,.09))
    _gate(b,'leave','Unlock the pin and keep the load-lock gate open.',
          release=90,push=(L,.25),gate_ll=82,index=(0,.09))
    _gate(b,'index','Retract both shafts and close both gates.',leave=L,gate_ll=0,reach=0,gate_mc=0)
    _gate(b,'reach','Index the upper rail toward the buffer arm. Release the pin to dock.',
          index=(90,.09),grip=0,deliver=0,gate_ll=0)
    _gate(b,'grip','Dock the buffer pin with the specimen on a rail.',
          dict(deliver=0),dict(deliver=(D,.24)),reach=(P,.24),**{'return':0})
    _gate(b,'gate_mc','Index the carousel, isolate the load lock and clear the blade.',
          dict(deliver=0),{'return':P+D},index=(90,.09),gate_ll=0)
    _gate(b,'deliver','Lock the specimen and open the analysis gate.',
          reach=(P,.24),grip=90,index=(90,.09),gate_mc=82,**{'return':0})
    _gate(b,'return','Seat the specimen, unlock the pin and keep the analysis gate open.',
          deliver=(D,.24),grip=0,gate_mc=82)
    b.robot=(651,-440,APT_Z)
    cut=[main.id,buf.id,ll.id]
    b.view('Oxcart',(-2220,-3070,2020),(247,-63,1058))
    b.view('Chambers',(-966,-1234,1805),(122,-274,1062))
    b.view('Load lock',(652,-1043,1454),(588,-433,1055))
    b.view('Transfer · cutaway',(-387,-760,1470),(142,-302,1044),cut)
    b.view('Load-lock puck · cutaway',(310,-483,1098),(342,-440,1058),cut)
    b.view('Carousel · cutaway',(-85,-600,1195),(29,-410,1024),cut)
    b.view('Analysis · cutaway',(-61,-118,1114),(1,-13,1060),cut)
    load=[
        ('Turn the carrier upright',_target(roll=90)),
        ('Open the load-lock gate',_target(gate_ll=82)),
        ('Slide the specimen onto the upper carousel rail',_target(push=(L,.22))),
        ('Release the load-lock pin',_target(release=90)),
        ('Withdraw the empty load-lock shaft',_target(leave=L)),
        ('Isolate the load lock',_target(gate_ll=0,leave=L))]
    dock=[('Rotate the carousel to face the buffer shaft',_target(index=(90,.07))),
          ('Advance the buffer pin into the slot',_target(reach=(P,.21))),
          ('Turn the pin to capture the specimen',_target(grip=90))]
    analyze=[('Open the analysis gate',_target(gate_mc=82)),
             ('Slide the specimen into the cold stage',_target(deliver=(D,.22))),
             ('Release the buffer pin',_target(grip=0)),
             ('Withdraw the empty shaft',_target(**{'return':P+D})),
             ('Isolate analysis with the specimen seated',_target(gate_mc=0,gate_ll=0,
                     deliver=(D,.25),index=(90,.09),**{'return':P+D}))]
    on_rail=dict(roll=90,push=L,release=90,leave=L)
    held=dict(**on_rail,index=90,reach=P,grip=90)
    def state(**kw):
        return {'lab.'+k:v for k,v in kw.items()}
    b.task('buffer','Load the buffer carousel','Transfer the specimen through the load lock; release and isolate it.',
           load,view='Transfer · cutaway')
    b.task('dock','Dock the buffer arm','Turn the upper rail and capture the specimen with the buffer pin.',
           dock,start=state(**on_rail),view='Carousel · cutaway',robot=(10,-960,891))
    b.task('stage','Load the analysis stage','Deliver the carrier to the stage and close the gate behind the shaft.',
           analyze,start=state(**held),view='Transfer · cutaway',robot=(10,-1127,1055))
    b.task('exchange','Load lock to analysis','Hand off a specimen at the carousel, load the stage and isolate both gates.',
           load+dock+analyze,view='Transfer · cutaway',robot=(248,-928,954))
    b.notes=[
        'FAU Oxcart · original parametric reconstruction from installation photos and A-12 v129. Titanium voltage-pulse configuration; the laser upgrade and cryogenic suitcase are omitted.',
        'One regular 25 × 19.5 × 9 mm carrier, upper carousel level at transfer height. The collars are manual and the two gates powered. The stage stays in its transfer pose.',
        'Hand-offs use guided joints. Pin angles, friction, tolerances and mass are estimates. Cable shapes and the needle are illustrative. Chamber pressure is assumed equalized; no field evaporation or vacuum dynamics.',
        'Design: P. Felfer et al., Microscopy and Microanalysis 28 (2022), 1255–1263. ERC HydMet 805065; DFG laser upgrade 516600907.']
