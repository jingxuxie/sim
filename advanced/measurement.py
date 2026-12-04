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
FRONT, EAST, BACK = (90, 0, 0), (0, 90, 0), (90, 0, 180)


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


def union(s, pos, rot, radius, sleeve='steel'):
    """Fluted coupling, hex wrench flats and hose ferrule. Returns its free end."""
    axis=Rotation.from_euler('xyz',rot,degrees=True).apply(Z)
    p=np.array(pos)
    for r,h,metal,n in ((1.32,.55,'brushed',32),(1.52,.68,'steel',6),
                         (1.35,.95,'silver',32),(1.42,.64,'steel',6),
                         (1.14,1.34,sleeve,32),(1.18,.22,'steel',32)):
        s.cyl(p+h*.5*radius*axis,r*radius,h*radius,metal,rot,n=n)
        p=p+h*radius*axis
    return p


def gauge(s, xyz, r, angle, rot=FRONT):
    """Panel manometer with chrome bezel, divisions, glass and pointer."""
    R=Rotation.from_euler('xyz',rot,degrees=True)
    p=np.asarray(xyz)
    local=lambda x,y,z:p+r*R.apply((x,y,z))
    s.cyl(local(0,0,-.3),r,r*.6,'steel',rot,n=48)
    s.ring(local(0,0,.11),r,.91*r,.23*r,'silver',rot,n=48)
    s.cyl(local(0,0,.02),r*.92,r*.04,'white',rot,n=48)
    for i in range(31):
        a=radians(225-9*i)
        inner=.63 if i%5==0 else .748
        s.cable([local(d*cos(a),d*sin(a),.046) for d in (inner,.825)],.012*r,
                'red' if i>=26 else 'black',6)
    s.label('psi',local(0,-.375,.048),.5*r,.19*r,rot,'#292e3b')
    a=radians(angle)
    s.cable([local(d*cos(a),d*sin(a),.087) for d in (-.2,.7)],.027*r,'black')
    s.cyl(local(0,0,.1),.097*r,.09*r,'brass',rot)
    s.cyl(local(0,0,.18),.91*r,.038*r,'waveglass',rot,n=48)


def _qd_led(s,a,z,digits):
    rot=(90,0,a+90)
    R=Rotation.from_euler('xyz',rot,degrees=True)
    face=lambda x,y,d: np.array([0,0,z])+R.apply((x,y,d))
    s.box(face(0,0,331),(80,25,8),'plastic',rot,bevel=3)
    s.box(face(0,0,335),(75,21,.8),'smoke',rot)
    x=-27
    # Red seven-segment displays behind the curved front mask.
    for digit in digits:
        if digit=='.':
            s.cyl(face(x-4,-6.4,335.58),1.16,.18,'display',rot,n=12)
            x+=3
            continue
        pattern={'0':'abcdef','2':'abged','8':'abcdefg','9':'abfgcd'}[digit]
        for mark,u,v in zip('abcdefg',(0,4,4,0,-4,-4,0),(7,3.6,-3.6,-7,-3.6,3.6,0)):
            size=(6.9,1.08,.16) if mark in 'adg' else (1.08,5.8,.16)
            s.box(face(x+u,v,335.55),size,'display' if mark in pattern else 'smoke',rot)
        x+=13


def _qd_case(b):
    b.material('enamel', '#e6e3d9', .13, .3)
    b.material('shell', '#353740', .34, .35)
    b.material('shield', '#aaa392', .84, .38)
    b.material('ruby', '#ac182b', .32, .23)
    b.material('pcb', '#168456', .16, .28)
    b.material('plated', '#e9c16d', .82, .23)
    b.material('helium', '#286862', .26, .34)
    b.material('smoke', '#230808', .18, .135)
    b.material('display', '#ff3122', .01, .32)
    b.material('winding', '#a9613f', .74, .29)
    unit = b.base('cryo')
    case = unit.child('cover')
    for _, x, y in circle(342, 6, 0):
        case.cyl((x, y, 37), 37, 36, 'rubber', EAST, True)
        case.cyl((x, y, 37), 25, 41, 'brushed', EAST)
        for d in (-24, 24):
            case.box((x+d, y, 57), (7, 47, 52), 'enamel', bevel=3)
        case.cyl((x, y, 84), 32, 17, 'enamel')
        case.cyl((x, y, 116), 17, 50, 'steel', hit=True)
        case.box((x,y,135),(66,71,10),'brushed',bevel=5)
        case.cyl((x,y,99),21,7,'steel',n=6)
        case.cyl((x,y,82),32.3,4,'brushed')
        for sign in (-1,1):
            bolt(case,(x+28*sign,y,38),6.6,(0,sign*90,0))
        case.box((x,y-32,72),(23,41,6),'shell',(-14,0,0),bevel=2)
        case.box((x,y-44,78),(17,9,3),'ruby',(-14,0,0),bevel=.7)
    case.ring((0,0,113),220,211,154,'shield',n=72,hit=True)
    case.cyl((0,0,37),219,7,'brushed',n=72)
    case.ring((0,0,163),460,221,46,'shell',hit=True,n=72)
    case.ring((0,0,188),458,221,4,'rubber',n=72)
    for a,x,y in circle(331,6,30):
        bolt(case,(x,y,190),6)
        if abs(x)>200:
            case.cyl((x,y,92),7.1,94,'steel')
            case.cyl((x,y,115),14,17,'brushed',n=6)
            case.cyl((x,y,42),27,8,'black')
            case.cyl((x,y,46),21,6,'brushed')
    case.ring((0, 0, 351), 275, 260, 322, 'shield', n=72)
    for z in (215, 292, 396, 492):
        bolt(case, (0, -275, z), 3.5, FRONT)
    case.ring((0, 0, 785), 322, 296, 546, 'shell', n=72)
    # Thick proxy rings leave the chamber and gripper approach hollow.
    case.ring((0,0,351),270,232,322,'shield',n=72,hit=True)
    case.ring((0,0,785),320,258,546,'shell',n=72,hit=True)
    for z in (195,507):
        case.ring((0,0,z),275.65,274.9,3.6,'brushed',n=72)
    arc(case,(0,0,829),328,320,457,-119.8,-60.2,'black',taper=.66)
    arc(case, (0,0,829), 331, 321, 450, -119, -61, 'enamel', taper=.66)
    arc(case, (0,0,612), 332, 328, 9, -109, -71, 'aluminum')
    for sign, z, txt in [(-1,1012,'0.0000'), (1,781,'298.00')]:
        _qd_led(case,-90+sign*8.72,z,txt)
        case.box((sign*11,-332,898), (7,3,252), 'black', bevel=1)
        case.box((sign*11,-334,898), (2.2,1,214 if sign>0 else 3), 'display')
        case.label('K' if sign>0 else 'T',(sign*104,-315,z),10,10,
                   (90,0,sign*17),'#22212c')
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
    _qd_bay(unit)
    _qd_cryo(unit)
    _qd_he(unit)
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
    return [case.id,tube.id,'cryo.thermal','cryo.bay','cryo.bay_lid','cryo.supply']


def _field_label(body,x,y,z,size):
    s=size
    for i in range(14):
        body.box((x,y,z+(i-6.5)*s/14),(s,.15,s/16),'ruby')
    body.label('9 T',(x,y-.13,z),.82*s,.53*s,FRONT,'#f9f8f3')


def _qd_bay(unit):
    s=unit.child('bay')
    lid=unit.child('bay_lid')
    s.contact('box',(650,30,763),(240,493,612))
    s.box((650,30,710),(240,493,506),'enamel',bevel=10)
    for sign in (-1,1):
        s.box((650,30+241.5*sign,1005),(240,10,101),'enamel',bevel=4)
    s.box((765,30,1006),(10,477,100),'enamel',bevel=3)
    # Open slots in the left wall pass the LEMO leads into the covered bay.
    for a,b in [(-210,-52),(-27,180),(203,271)]:
        s.box((535,(a+b)/2,1007),(10,b-a,98),'enamel',bevel=2)
    lid.box((650,30,1057),(235,485,5),'plastic',bevel=1)
    lid.box((650,30,1065),(238,490,13),'brushed',bevel=3)
    lid.box((629,-177,1075),(90,16,9),'black',bevel=4)
    for y in (-92,187):
        s.cyl((766,y,1054),8,48,'steel',FRONT)
        lid.box((750,y,1060),(36,46,6),'aluminum',bevel=2)
        for dy in (-13,13):
            bolt(s,(763,y+dy,1036),2.8,(0,-90,0))
    _field_label(s,649,-216.8,951,130)
    s.label('MEASUREMENT',(649,-217.1,869),134,14,FRONT,'#692226')
    s.box((589,-218,513),(38,4,25),'black',bevel=1)
    s.box((589,-221,513),(27,7,15),'plastic',(9,0,0),bevel=1.1)
    s.cyl((657,-219,513),5,4,'steel',FRONT)
    s.cyl((657,-221,513),3,1,'green',FRONT)
    s.label('POWER',(681,-217,513),28,4.8,FRONT,'#2d2c28')
    s.box((647,30,964),(211,467,18),'shell',bevel=6)
    for i in range(8):
        y=232-57*i
        s.box((647,y,973),(204,56,3),'brushed',bevel=.6)
        for x in (558,738):
            s.cyl((x,y,979),2.55,9,'steel')
            bolt(s,(x,y,983),3.26)
        if i not in (0,4):continue
        s.label('TEMPERATURE' if not i else 'RESISTIVITY',(693,y+15,974.59),
                54,7,color='#383943')
        for j in range(3):
            s.cyl((700+j*7,y-9,975),2.42,2,'black')
            s.cyl((700+j*7,y-9,976),1.74,1,'green' if j==0 else 'black')
        s.box((624,y,977),(49,17,5),'silver',bevel=2)
        s.box((624,y,986),(35,15,16),'brushed',bevel=2)
        for x in (604,644):s.cyl((x,y,986),2.8,21,'steel')
        s.cyl((624,y,998),6.5,11,'black')
        port=191 if i==0 else -39.5
        yy=93 if not i else -32
        start=union(s,(321 if i==0 else 337,yy,1119),EAST,7.5)
        s.cable([start,(423,yy,1099),(490,port,1031),(538,port,1018),
                 (562,port,1017),(608,y,1033),(624,y,1003)],4.7,'aluminum')
    for i in range(10):
        s.box((649,277,951-12*i),(171,1,6.5),'plastic')
    s.box((649,277,604),(197,5,180),'brushed',bevel=4)
    for x in (557,741):
        for z in (522,686):bolt(s,(x,280,z),2.6,BACK)
    for x in (709,726):
        for z in (613,641):
            s.cyl((x,285,z),6,10,'black',BACK)
            s.box((x,290.1,z),(5.8,.4,1),'brushed')
    s.label('CAN NETWORK',(663,279.8,659),51,5,BACK,'#25252b')
    s.label('MAGNET',(669,279.8,592),44,5,BACK,'#25252b')
    for i in range(3):
        for j in range(3 if i==0 else 2):
            x,z=640+22*j,(560,610,637)[i]
            s.box((x,283,z),(13,7,39 if i==0 else 21),'silver',bevel=2)
            s.box((x,287,z),(9,3,33 if i==0 else 16),'plastic',bevel=1)
    for j in range(3):
        s.box((583,282,550+55*j),(32,7,41),'plastic',bevel=2)
    s.box((583,288,659),(24,5,19),'red',bevel=1)


def _qd_cryo(unit):
    # Functional schematic, 1307-110 Fig. 4-1: sample annulus inside
    # the solenoid, offset two-stage cooler/bucket and return exchanger.
    s=unit.child('thermal')
    for z,h,ro,ri,mat in [(639,648,25.1,23.7,'silver'),(640,696,31,30.3,'brushed'),
           (636,702,36.9,35.3,'shield'),(355,238,47,45,'winding'),
           (356,216,124,47.2,'winding'),(356,216,128,124.4,'aluminum'),
           (240,15.6,136,46,'brass'),(472,15.6,136,46,'brass'),
           (620,815,224,218,'brushed'),(976,18,110,22,'plated')]:
        s.ring((0,0,z),ro,ri,h,mat,n=64)
    for i in range(26):
        s.ring((0,0,250+i*8.3),124.2,47.15,.54,'shield',n=48)
    s.cyl((0,0,209),223,7,'brushed')
    s.cyl((0,0,314),25.1,2,'silver')
    s.cyl((0,0,282),10,62,'brass')
    s.box((146,0,470),(104,72,14),'winding',bevel=4)
    s.ring((154,0,753),46,44,544,'steel',n=56)
    for z,r,h in [(480,46,8),(658,24,11),(842,33,11),(1037,51,52)]:
        s.cyl((154,0,z),r,h,'winding')
    for side in (-1,1):
        s.cyl((154+side*11,0,747),7,173,'silver')
        s.cyl((154+side*13,0,937),8.7,180,'steel')
    coil=[(135+21*cos(a),98+21*sin(a),504+4.1*a) for a in np.linspace(0,32*np.pi,193)]
    s.cable([(154,24,481),(154,68,481),*coil,(156,98,1064)],2.75,'winding')
    s.cable([(1,3,254),(48,3,222),(129,3,224),(156,3,293),(156,3,480)],2.5,'winding')
    s.cable([(2,13,314),(7,18,268),(9,46,222),(124,92,224),(141,108,308),coil[0]],
            1.72,'brushed')


def _qd_he(unit):
    s=unit.child('supply')
    # Supply bottle and two-stage regulator on a strapped trolley.
    x,y=1737,289
    for dx in (-117,117):
        s.box((x+dx,y+61,568),(27,39,994),'enamel',bevel=5,hit=True)
        for dy in (-108,109):
            s.cyl((x+dx,y+dy,23),23,21,'rubber',EAST)
            bolt(s,(x+dx+12,y+dy,24),4.5,EAST)
    s.box((x,y,64),(259,284,28),'enamel',bevel=12,hit=True)
    s.box((x,y+124,567),(260,31,980),'enamel',bevel=6,hit=True)
    s.cyl((x,y,655),103,1154,'helium',n=56,hit=True)
    for t1,t2 in zip(range(0,72,9),range(9,81,9)):
        z1,z2=84*sin(radians(t1)),84*sin(radians(t2))
        s.cyl((x,y,1232+(z1+z2)/2),103*cos(radians(t1)),z2-z1,
              'helium',r2=103*cos(radians(t2)),n=56)
    s.cyl((x,y,1316),33,14,'helium')
    for z in (483,981):
        s.ring((x,y,z),106,103,44,'rubber',n=56)
        for i in (-1,1):
            s.box((x+i*106,y+19,z),(6,76,43),'rubber')
        s.box((x,y-108,z),(62,12,49),'plastic',bevel=4)
        s.box((x,y-115,z),(25,4,44),'black',bevel=2)
    arc(s,(x,y,1129),103.4,102.95,61,-116,-64,'white')
    s.label('He',(x,y-103.55,1136),38,21,FRONT,'#184546')
    s.label('HELIUM',(x,y-103.5,1113),49,9,FRONT,'#16222e')
    s.cyl((x,y,1338),34,33,'brushed')
    s.cyl((x,y,1382),17,55,'brass',n=6)
    s.cyl((x,y,1412),28,14,'black')
    for a,dx,dy in circle(26,6):
        s.cyl((x+dx,y+dy,1412),7.2,14,'plastic',n=12)
    union(s,(x,y-12,1382),FRONT,10,'brass')
    s.cyl((x,y-81,1382),36,54,'brass',FRONT)
    s.cyl((x,y-112,1382),36,13,'silver',FRONT)
    s.cyl((x,y-130,1382),29,24,'plastic',FRONT)
    s.cyl((x,y-146,1382),23,8,'ruby',FRONT)
    for side in (-1,1):
        s.cyl((x+36*side,y-80,1424),9,61,'brass',(0,40*side,0),n=6)
        gauge(s,(x+56*side,y-91,1449),33,105-41*side)
    end=union(s,(x-33,y-78,1384),(0,-90,0),6,'brass')
    s.cable([end,(1627,219,1366),(1594,291,1184),(1613,451,748),
             (1572,567,341),(1460,577,292),(1382,530,345)],4,'rubber')
    union(s,(1382,484,345),BACK,10.65,'brass')
    # CP2800 helium compressor. Illustrative placement behind the cryostat.
    s.box((126,1032,371),(577,647,612),'brushed',hit=True,bevel=8)
    s.box((126,709,376),(549,5,594),'aluminum',bevel=2)
    for u in (-108,346):
        for v in (771,1295):
            s.cyl((u,v,33),33,28,'rubber',EAST)
            bolt(s,(u+14,v,33),7,EAST)
    for i in range(27):
        s.box((415,1051,221+i*13.4),(2,457,3.8),'plastic')
    for i,(xx,c) in enumerate([(104,'blue'),(298,'red')]):
        sx=-43+86*i
        gauge(s,(xx,703,597),31,138-i*96)
        end=union(s,(xx,706,523),FRONT,15.6,c)
        inlet=union(s,(sx,212,93),BACK,15.6,c)
        s.cable([inlet,(sx,361,93),(sx+i*42,478,94),
                 (xx,538,175),(xx,532,408),(xx,576,496),end],14.9,'brushed')
        s.label('HIGH' if i else 'LOW',(xx,706,644),46,8,FRONT,'#332e34')
    s.label('HELIUM',(198,706,386),280,38,FRONT,'#8a3135')
    s.label('CONTROL',(-64,706,635),117,17,FRONT,'#452237')
    s.label('COMPRESSOR  ON',(-70,705,595),84,16,FRONT,'#eefefa','#232432')
    for z,mat in [(620,'green'),(586,'black')]:
        s.cyl((-3,700,z),7.3,13,mat,FRONT)
    for i in range(14):
        s.box((-110+7*i,706,540),(4,2,23),'plastic')
    for z in (246,351):
        s.box((-83,700,z),(43,17,39),'enamel',bevel=2)
        s.box((-83,688,z),(33,11,11),'plastic',bevel=2)
    end=union(s,(-22,706,405),FRONT,8)
    s.cable([end,(-119,604,392),(-211,543,238),(-208,328,229),(-162,257,290)],6)
    union(s,(-162,222,290),BACK,8)


def _qd_screen(s):
    # Original primitives evoke the MultiVu tiled sequence and historical
    # data windows (Fig. 3-2). The plotted curve is illustrative, not live.
    def rect(x,z,w,h,m,depth=0):
        s.box((x,74-depth,z),(w,.1,h),m)
    def txt(line,x,z,w,h=5,c='#21314a'):
        s.label(line,(x,72.98,z),w,h,FRONT,c)
    rect(0,1218,475,284,'brushed')
    rect(0,1351,475,15,'blue',.2)
    txt('Measurement    -    Transport',-133,1351,190,7,'#f5ffff')
    txt('File      View      Sample      Sequence      Measure      Graph      Instrument      Window      Help',
        -84,1337,304,5.9)
    rect(0,1213,368,225,'shell',.14)
    rect(210,1250,45,148,'white',.18)
    for x,z,w,h,t in [(-71,1282,217,72,'Sequence 1'),(-84,1176,166,106,'History     R(T)'),
                       (89,1174,161,110,'Record     /     Transport')]:
        rect(x,z,w,h,'enamel',.28)
        rect(x,z+h/2-7,w-5,9,'blue',.42)
        txt(t,x,z+h/2-7,w-10,5,'#fafafa')
    txt('Wait for temperature, delay 0 sec',-111,1298,127,5)
    txt('End Sequence',-147,1289,64,5)
    txt('Control Center',-212,1314,42)
    txt('Commands',210,1314,41)
    for i,t in enumerate(('Chamber','Purge','Wait','Set Field','Standby','Measure')):
        txt(t,209,1300-i*10,36,4.5)
    for i in range(8):
        rect(-82,1137+i*10,135,.32,'aluminum',.44)
        rect(-149+i*19.23,1172,.37,70,'aluminum',.5)
        rect(89,1127+i*12,155,.53,'aluminum',.48)
    rect(101,1169,.52,84,'aluminum',.44)
    s.cable([(-147+129*u,72.82,1141+59*u*(.45+.55*u)) for u in np.linspace(0,1,13)],.5,'ruby')
    txt('Temperature (K)',-81,1130,60,4.4)
    for i,(title,val) in enumerate([('Field Name','Field Value'),('Temperature (K)','298.000'),
                           ('Field (Oe)','0.0'),('Position (deg)','0.0'),('Channel 1','Idle'),
                           ('Channel 2','Idle'),('Channel 3','Idle')]):
        txt(title,57,1205-12*i,78)
        txt(val,132,1205-12*i,53)
    for i,t in enumerate(('Sequence Idle','298.000 K   Stable','0.0 Oe   Holding','Chamber    Vented')):
        rect(-175+116*i,1089,113,16,'shell',.4)
        txt(t,-175+116*i,1089,107,5.7,'#eeeef3')


def _qd_station(unit):
    rack=unit.child('station',(1210,180,0))
    rack.box((0,0,254),(589,606,490),'shell',bevel=23,hit=True)
    rack.box((0,0,742),(700,670,486),'enamel',bevel=31,hit=True)
    rack.box((0,0,992.5),(697,667,15),'anodized',bevel=6,hit=True)
    rack.label('SYSTEM',(-206,-335.6,926),92,15,FRONT,'#252832')
    rack.label('TRANSPORT',(-113,-335.6,890),292,36,FRONT,'#a51c23')
    _field_label(rack,-226,-335.6,588,66)
    for t,z in [('M A G N E T',603),('S U P P L Y',575)]:
        rack.label(t,(-117,-335.6,z),128,18,FRONT,'#54242a')
    for k in (-1,1):
        rack.box((k*238,-302.6,271),(9,2,432),'plastic',bevel=.9)
        rack.box((k*240,-303.6,271),(2,1.3,423),'black')
        rack.box((k*240,0,4.5),(75,486,9),'rubber')
    for i in range(11):
        rack.box((0,304,154+i*17),(464,3,7),'black')
    lines=unit.child('patch')
    for i,(x,z) in enumerate([(583,550),(640,560),(662,637)]):
        yy=270+42*i
        p=union(lines,(916,yy,393),(0,-90,0),7)
        lines.box((x,301,z),(15,32,28),'plastic',bevel=2)
        lines.cable([p,(811,yy,320),(729,393+30*i,308),(x,397+42*i,452),
                     (x,342,z),(x,315,z)],5.4)
    for i in range(2):
        y=137+56*i
        p=union(lines,(916,y,300),(0,-90,0),12)
        q=union(lines,(249-i*37,y,326),EAST,10)
        lines.cable([p,(737,y,245),(568,y,203),(447,y,240),(364,y,310),q],9.8)
    for x,z in ((662,560),(640,610)):
        lines.box((x,302,z),(14,30,28),'plastic',bevel=2)
        p=union(lines,(228,222,z+56),BACK,7)
        lines.cable([(x,315,z),(608,371,z-33),(426,380,z-111),(294,353,z-36),p],5.1)
    rack.box((0,115,1007),(252,144,14),'black',bevel=6,hit=True)
    rack.box((0,116,1101),(50,30,189),'shell',bevel=4,hit=True)
    rack.box((0,95,1215),(509,37,319),'plastic',bevel=5,hit=True)
    rack.box((0,75.5,1218),(486,2,295),'black')
    rack.cyl((238,75.9,1065),2,2,'green',FRONT)
    _qd_screen(rack)
    rack.box((-52,-198,1010),(426,136,20),'plastic',hit=True,bevel=5)
    for iy,row in enumerate(('', ' ZXCVBNM,./', ' ASDFGHJKL;', ' QWERTYUIOP[]',' 1234567890-=', '')):
        for ix in range(21):
            if iy==0 and 3<=ix<=8:
                continue
            x,y=ix*19.3-243,-251+iy*21.3
            rack.box((x,y,1023.5),(16.4,17.9,7),'shell',bevel=1)
            if 0<ix<len(row):
                rack.label(row[ix],(x-2.3,y+1.5,1027.06),4.6,5.2,color='#afb0bd')
    rack.box((-137,-251,1024),(113,18,7),'shell',bevel=1)
    rack.box((246,-190,1020),(61,99,40),'black',bevel=16,hit=True)
    rack.cyl((246,-162,1037),8,6,'rubber',EAST)
    rack.cyl((232,279,1000),26,4,'black')
    rack.cable([(246,-142,1019),(222,-60,1003),(226,-7,1003),(273,137,1003),(246,275,1001)],2)
    rack.cable([(110,-131,1014),(115,-53,1004),(152,42,1004),(161,197,1004),(222,276,1001)],2.6)
    rack.cable([(64,111,1168),(92,188,1078),(170,244,1006),(234,276,1001)],4)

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
        arc(jaw,(0,-34,9.5),37.65,36.58,.23,a-68,a+68,'black')
        jaw.label('KF 40' if sign>0 else 'VACUUM',(30.83*sign,-34,9.61),17,3.4,
                  (0,0,sign*90),'#d7d8cc')
        jaw.box((sign*5,0,sign*4),(13,10,7),'anodized',bevel=2)
        for z in (-6,6):
            jaw.box((9*sign,-74,z),(11,17,5),'anodized',bevel=1,hit=True)
        if sign<0:
            continue
        jaw.cyl((0,0,0),4.1,18,'anodized')
        bolt(jaw,(0,0,9),3)
        latch=jaw.child('latch',(9,-77,0)).joint('latch',Z,0,85,step=1,title='Swing bolt · release')
        latch.cyl(O,3,19,'steel')
        bolt(latch,(0,0,9.4),2.58)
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
    cap.ring((0,0,12.41),18.6,18.22,.04,'silver',n=64)
    for z in (9.23,11.13):cap.ring((0,0,z),21.1,20.85,.23,'silver',n=64)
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
            puck.ring((x+sign*.66,y,.061),.225,.095,.066,'plated',n=16)
            puck.cyl((x+sign*.66,y,.042),.094,.012,'shield',n=16)
            puck.label(str((5-i if sign==1 else i+6)+1),(6.67*sign,y,-.014),
                       1.14,.59,color='#f6f1dc')
            if i in (1,4):
                puck.cyl((sign*2,y*.77,.478),.155,.05,'plated',n=16)
                puck.cable([(x,y,.04),(x*.82,y,.75),(sign*3,y*.82,.96),
                            (sign*2,y*.77,.48)],.038,'plated',6)
    puck.label('RESISTIVITY OPTION',(0,8,.02),11.3,1.4)
    puck.label('12   TERMINALS',(0,-8,.02),11.3,.75)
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


def transport(b):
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
    b.layer('Installed')
    b.layer('CAN modules',['cryo.bay_lid'],'Electronics lid hidden. Temperature and resistivity modules shown.')
    b.layer('Cryostat', ['cryo.cover','cryo.supply','cryo.patch','cryo.bay','cryo.bay_lid','cryo.station'],
            'Exposed cryostat. Magnet, cooling annulus and two-stage cooler follow the manual schematic; internal dimensions are estimates.')
    b.layer('Sample path',hidden+[tool.id], 'Housing, bore and insertion tool hidden. The puck follows the guided tool.')
    b.layer('Puck installed',hidden+[tool.id],'Puck indexed and seated on the chamber connector.',static=True,
            pose={'lab.across':510,'lab.index':90,'lab.seat':4.5,'lab.park':510,'lab.lever':90})
    b.view('Installation',(-245,-2539,1409),(573,76,704),layer='Installed')
    b.view('KF clamp',(-83,-104,1368),(0,-5,1247),layer='Installed')
    b.view('Tool rack',(-698,-386,1544),(-510,0,1341),layer='Installed')
    b.view('Sample exchange',(-1107,-2090,1785),(-255,0,1556),layer='Installed')
    b.view('Seat · cutaway',(-30,-41,377),(0,0,348),layer='Sample path')
    b.view('Transport puck · rack',(-526,-26,378),(-510,0,351),layer='Sample path')
    b.view('Vented sample port',(-865,-880,1904),(52,-91,1086),layer='Installed')
    b.view('Module bay',(507,-401,1675),(592,4,1008),layer='CAN modules')
    b.view('Measurement console',(1038,-735,1572),(1253,126,1140),layer='Installed')
    b.view('Chamber section',(-261,-1643,806),(5,14,712),layer='Cryostat',section=('y',0))
    b.view('Resistivity option',(13,-29,373),(0,0,348),layer='Puck installed')
    b.view('Regulator',(1490,-108,1461),(1730,218,1390),layer='Installed')
    b.view('Compressor',(-532,255,595),(136,737,369),hide=['cryo.cover','cryo.thermal'],layer='Installed')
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
        '9 T system at 298 K, zero field and vented. The 23 mm keyed puck seats 891.5 mm below the port. The test stops at mechanical closure.',
        'The cup starts with the sample attached. Guided axes and interlocks represent pickup, keying and release; the clamp halves move together and the removable seal travels with the baffles.',
        'Rack, shaft lengths, seating travel and contact forces are estimates. Connector pins, wiring and hoses are visual details. The full transfer needs overhead reach; indexing and the clamp have separate tasks.',
        'Magnet, cooling annulus and offset cooler are schematic (1307-110 Fig. 4-1). The console, helium supply and gauges are illustrative; no field, thermal, pressure or transport measurements are simulated.']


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
    s.label('ATOM PROBE',(884,-336.25,713),275,29,FRONT,'#c7d5da')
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
    s.box((111,193,1945),(154,141,258),'brushed',hit=True,bevel=5)
    s.box((111,197,2145),(101,109,148),'anodized',hit=True,bevel=4)
    s.box((111,197,2235),(103,111,36),'black',hit=True,bevel=4)
    s.box((111,80,1916),(198,86,190),'aluminum',hit=True,bevel=3)
    s.box((111,1,1884),(216,119,156),'white',hit=True,bevel=4)
    for k in (-1,1):
        for y in (156,224):
            s.box((111+k*78,y,1945),(4,11,245),'anodized')
        s.cyl((111+k*73,2,1749),9,114,'silver',hit=True)
        bolt(s,(111+k*73,-59,1880),7,FRONT)
    # Service module supplied by the two flexible helium lines on the mast.
    s.box((782,665,350),(316,138,449),'anodized',bevel=9,hit=True)
    for x in (690,880):
        s.box((x,665,68),(65,83,138),'black',bevel=3,hit=True)
    for dx in (-31,31):
        union(s,(782+dx,735,440),(270,0,0),14)
    for i in range(10):
        s.box((782,735,194+i*16),(207,2,6),'black',bevel=2)
    s.label('RETURN', (751,735,488),49,10,(90,0,180))
    s.label('SUPPLY', (813,735,488),49,10,(90,0,180))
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


def _apt_feedthroughs(s):
    # Detector flange: three SHV sockets above two groups of coax.
    n=0
    west=(0,-90,0)
    for cy,cz,count in [(0,48,3),(-41.5,-23.6,4),(41.5,-23.6,4)]:
        _flange(s,(-245,cy,cz),34.7,23,10,west,bolts=6,coupled=False)
        s.cyl((-245,cy,cz),23.1,10,'brushed',EAST,n=56)
        s.contact('cyl',(-267,cy,cz),(22,36),EAST)
        for _,dy,dz in circle(12.6,count,45):
            y,z=cy+dy,cz+dz
            s.cyl((-252,y,z),6.7,4,'steel',EAST,n=6)
            s.cyl((-257,y,z),4.8,6,'ceramic',EAST)
            s.cyl((-266,y,z),5.6,12,'brass',EAST,n=36)
            for x in (-264,-269):
                s.cyl((x,y,z),5.9,.84,'silver',EAST,n=36)
            s.cyl((-276,y,z),4.2,9,'rubber',west,r2=2.45)
            # Inner cables turn sooner. Keep the order around both
            # bends to preserve clearance along the rear edge.
            j=(5,6,4,8,10,9,7,1,3,2,0)[n]
            s.cable([(-280,y,z),(-312-6.4*j,y,z),(-332-6.4*j,y+6,z-46),
                     (-306-6.4*j,154,-224),(-244-5*j,273+4*j,-240),
                     (-163-2.8*j,393+6*j,-187),(-120,426+6*j,-158),
                     (-96,426+6*j,-156)],
                     1.75 if count==4 else 2.1,'red' if n==0 else 'rubber')
            s.cyl((-91,426+6*j,-156),2.7,10,'brass',EAST)
            n+=1
    s.label('HV',(-241.13,0,95),24,10,(90,0,-90),'#582d21')


def _apt_inner(lab):
    # The delay-line stack and the two getter cartridges sit inside
    # opposite end flanges. Keep them visible when the tube is hidden.
    s=lab.child('detector')
    for x,ro,ri,h,m in [
        (-192.3,61,44,5,'steel'),(-132,65,44,6,'brushed'),
        (-120.8,63,41,13.3,'titanium_raw'),(-113.7,57,40,1.3,'steel'),
        (-113,43,40,.38,'CuCrZr')]:
        s.ring((x,0,0),ro,ri,h,m,EAST,n=72)
    for x in (-116.25,-118):
        s.cyl((x,0,0),42.5,1.5,'silicon',EAST,n=72)
    for i,(_,y,z) in enumerate(circle(52.5,9,90)):
        bolt(s,(-113,y,z),2.45,EAST)
        if i%3==0:
            for x,r,l,m in [(-162.3,3.5,55,'tan'),(-208.5,3.9,28,'brushed'),
                             (-227,6,10,'steel')]:
                s.cyl((x,y,z),r,l,m,EAST,n=6)
    s.cyl((-167.2,0,0),42,50,'black',EAST,n=72)
    for i in range(3):
        rot=Rotation.from_euler('x',i*120,degrees=True)
        def wire(*p):
            return rot.apply(np.array(p))
        for side in (-1,1):
            for y in (0,7):
                s.cable([wire(-142,y-8,43*side),wire(-150,y-4,47*side),
                         wire(-170,y+4,49*side),wire(-202,y+8,29*side),
                         wire(-226,y+4,30*side)],.7,'brass')
    s=lab.child('getters')
    for y in (-57.5,57.5):
        for x,r,h,m in [(246,14,42,'silver'),(223,23,6,'steel'),(178,22,84,'anodized'),
                         (133,23,5,'steel'),(129,5,3,'brass')]:
            s.cyl((x,y,0),r,h,m,EAST,n=56)
        for j in range(26):
            s.ring((139+j*3,y,0),24,21,1.05,'brushed',EAST,n=40)


def _apt_main(outer):
    s=outer.child('main')
    # Transverse titanium tube, cold head, detector end and paired getters.
    _barrel(s,O,104,100,-197.7,197.7,[(270,17,-21,41),(180,44,-16,136),
              (90,16,-18,38),(0,14,-24,24)],EAST)
    for sign in (-1,1):
        end=(210*sign,0,0)
        _flange(s,end,126.6,101,49.2,(0,90*sign,0),bolts=24)
        s.contact('cyl',end,(126,47),EAST)
        x=221.4*sign
        s.box((x,0,-244),(70,290,12),'brushed',bevel=3,hit=True)
        for y in (-123,-88,0,88,123):
            for dx in (-23,23):
                s.ring((x+dx,y,-237.3),7,4.3,1.4,'silver')
                s.cyl((x+dx,y,-237.95),4.3,.06,'black')
                if abs(y)>95:bolt(s,(x+dx,y,-236.6),4.8)
        s.box((x,0,-205),(11,193,66),'brushed',bevel=2.4,hit=True)
        for y in (-112,112):
            s.box((x,y,-163),(15,44,148),'brushed',bevel=2,hit=True)
            s.box((x-7*sign,y,-88),(46,41,15),'titanium',bevel=2)
            bolt(s,(x+7.6*sign,y,-110),5,(0,90*sign,0))
    s.cyl((-237,0,0),121,8,'titanium',EAST,n=72)
    _apt_feedthroughs(s)
    s.cyl((236,0,0),119,8,'titanium',EAST,n=72)
    # Low-profile breakout fixed to the table beside the getter ports.
    s.box((438,-72,-239),(59,174,22),'blue',hit=True,bevel=2)
    for dx in (-24,24):
        for y in (-153,9):
            bolt(s,(438+dx,y,-228),2)
    for y in (-57.5,57.5):
        s.cyl((249,y,0),35,25,'steel',EAST)
        _flange(s,(269,y,0),56.7,32,35,EAST)
        s.cyl((272,y,0),31.8,29,'steel',EAST)
        s.ring((286.6,y,0),30,13,1,'brushed',EAST,n=64)
        s.cyl((293.2,y,0),10,14,'black',EAST)
        s.cyl((305,y,0),7,17,'anodized',EAST)
        for dx in range(4):
            s.ring((302+dx*3.5,y,0),7.9,6.8,1.5,'rubber',EAST)
        s.contact('cyl',(269,y,0),(56.75,35),EAST)
        s.contact('cyl',(302,y,0),(10,28),EAST)
        yy=y*.77-72
        s.cyl((438,yy,-224),7,8,'steel',n=6)
        s.cyl((438,yy,-215),6,13,'black')
        s.label('A' if y<0 else 'B',(459,yy,-227.8),6,7,color='#ffffff')
        s.cable([(310,y,0),(372,y,-8),(418,yy+18,-65),(437,yy+3,-145),
                 (438,yy,-208)],3.9)
    p=union(s,(438,15,-239),BACK,5)
    s.cable([p,(438,110,-237),(427,258,-238),(276,391,-231),(147,418,-184)],3.2)
    for sign in (1,-1):
        s.ring((10,sign*117,0),40,27,74,'titanium',FRONT,n=56)
        _flange(s,(10,sign*150,0),56.7,30.6,34,(90*-sign,0,0),sign==1)
    # Lid welded to the transverse tube and major service flanges.
    s.ring((60,0,107),102.5,96,100,'titanium',n=72)
    _flange(s,(60,0,170),126.6,102,49.2,bolts=24)
    s.cyl((60,0,192),105,6,'brushed',n=72)
    s.contact('cyl',(60,0,133),(126,122))
    for i,(x,y) in enumerate([(-7,-56),(-7,56),(48,-89),(52,89)]):
        _flange(s,(x,y,208),16.8,5,20,bolts=4)
        s.cyl((x,y,226),5,17,'brass')
        path=([(x-21,y*1.3,258),(-143+i*22,-87-i*13,189),(-165+i*22,60,128)]
              if y<0 else [(x-21,y*1.45,258),(x-90,y*1.9,181)])
        end=union(s,(-62+12*i,413,-161),FRONT,3.1)
        s.cable([(x,y,232),*path,(-157+i*23,215,41),
                 (-72+i*12,363,-156),end],2.1,'red' if y<0 else 'rubber')
    # Rear connection box. The tube cameras view through the side window
    # and, via a right-angle mirror, upward through the bottom window.
    _apt_cooler(s)
    _apt_optics(s)
    s.box((29,459,-155),(235,91,182),'shell_apt',hit=True,bevel=7)
    return s


def _apt_cooler(s):
    # Pumping sleeve, short elastomer coupling and tall welded bellows.
    for z,r,h,m in [(216,51,42,'brushed'),(245,75,20,'shield_apt'),
                    (267,75,22,'shield_apt'),(306,49,60,'black'),
                    (334,75,16,'silver'),(445,86,206,'anodized'),
                    (608,80,114,'brushed')]:
        s.ring((110,10,z),r,44,h,m,n=72)
        s.contact('cyl',(110,10,z),(r,h))
    for _,x,y in circle(66,16,11.25):
        bolt(s,(110+x,10+y,278),5.4,hexhead=True)
    for z in (286,321):
        s.ring((110,10,z),49.8,48.9,4,'silver')
        s.box((110,-40,z),(19,3,6),'brushed',bevel=.94)
    for i in range(61):
        s.ring((110,10,354+i*3.05),89.3,85.95,1.16,'steel',n=56)
    for z in (343,548):
        for dz,r,h,m in [(-5,90,10,'silver'),(1,87,2,'anodized'),(7,90,10,'brushed')]:
            s.ring((110,10,z+dz),r,44,h,m,n=72)
        for a,x,y in circle(92,6,30):
            s.box((110+x,10+y,z),(11,17,31),'aluminum',(0,0,a),bevel=2)
            bolt(s,(110+x,10+y,z+15.5),5,hexhead=True)
    # Blue horizontal motor and two rigid hose fittings, as installed.
    s.box((110,10,706),(163,162,88),'brushed',bevel=4,hit=True)
    s.label('COLD HEAD',(192,10,720),92,10,(90,0,90),'#242832')
    s.cyl((110,142,704),42,102,'blue',FRONT,True)
    for y in (94,188):
        s.cyl((110,y,704),46,12,'silver',FRONT)
    for _,x,z in circle(43,6):
        s.cyl((110+x,144,704+z),2.4,91,'steel',FRONT)
    for dx in (-31,31):
        start=union(s,(110+.66*dx,194,704),(270,0,0),11)
        s.cable([start,(110+dx,317,696),(48+dx,401,742),(-50+dx,432,841),
                 (-17+dx,587,895),(-52+dx,811,831),(65+dx,936,378),
                 (123+dx,933,-619),(215+dx,1022+dx,-915),
                 (656+dx,1001+dx,-885),(782+dx,970,-638),
                 (782+dx,796.32,-615)],11.8,'brushed')



def _apt_optics(s):
    _flange(s,(0,0,-112),56,23.5,17,(180,0,0),True)
    # Fold the lower optical path into the horizontal objective.
    s.box((0,0,-154),(42,64,6),'mirror',(-45,0,0),bevel=.65)
    s.cyl((0,0,-208),14,48,'anodized',hit=True)
    s.box((0,169,-241),(68,396,18),'brushed',bevel=2,hit=True)
    s.box((10,263,51),(85,192,8),'steel',bevel=2,hit=True)
    s.box((10,177,33),(84,18,33),'brushed',bevel=2,hit=True)
    for top,x,z,dy in [(True,10,0,0),(False,0,-153,-89)]:
        def sleeve(y,ro,ri,length,m):
            s.ring((x,y+dy,z),ro,ri,length,m,FRONT,n=56)
        sleeve(243,23.3,19,137,'anodized')
        sleeve(323,20.8,14,33,'black')
        s.cyl((x,179+dy,z),17.8,3,'darkglass',FRONT,n=64)
        sleeve(185,27.5,22,21,'black')
        for y in (203,234,244,290,298,305,333):
            sleeve(y,24,18,2.8,'plastic')
        sleeve(281,25,21,16,'black')
        for _,u,v in circle(25,34):
            s.cyl((x+u,281+dy,z+v),1.45,14,'anodized',FRONT,n=8)
        for y in (258,321):
            sleeve(y,35,23 if y==258 else 20,15,'brushed')
            s.box((x,y+dy,39 if top else -207),(62,15,18 if top else 50),
                  'brushed',bevel=2,hit=True)
            for sign in (-1,1):
                s.box((x+sign*34,y+dy,z),(9,15,26),'brushed',bevel=2)
                bolt(s,(x+sign*34,y+dy,z+13),3.3)
                if top: bolt(s,(x+sign*28,y,55),3)
        s.contact('cyl',(x,255+dy,z),(25,167),FRONT)
        for y in (258,321):s.contact('cyl',(x,y+dy,z),(36,15),FRONT)
        s.cyl((x,343+dy,z),16,12,'anodized',FRONT)
        s.box((x,365+dy,z),(34,37,29),'white',bevel=2,hit=True)
        s.label('SIDE' if top else 'BASE',(x+17.1,364+dy,z),19,6,(90,0,90),'#24232a')
        s.box((x,383+dy,z),(33,6,28),'black',bevel=2)
        s.box((x,392+dy,z),(18,13,6),'shell_apt',bevel=.9)
        s.cable([(x,398+dy,z),(x+4,422+dy,z+3),(x+40,439+dy,z-2),
                 (x+75,450+dy,z-14),(91,458 if top else 399,-62 if top else -159)],2.4)
    s.box((91,407,-159),(13,18,8),'black',bevel=.7)
    s.box((91,458,-64),(13,9,13),'black',bevel=.7)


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
    s.cable([(314,-181,2),(363,-146,-28),(392,97,-222),(224,358,-222),(127,413,-208)],6)
    s.cyl((314,-527,0),31,116,'titanium',FRONT,True)
    _flange(s,(314,-599,0),56.75,31,35,FRONT)
    s.cyl((314,-618,0),37,12,'silver',FRONT)
    s.cyl((314,-733,0),9,234,'steel',FRONT,True)
    s.cyl((314,-796,0),17,81,'black',FRONT,True)
    for y in (-845,-764,-789):
        s.ring((314,y,0),16,9,7,'silver',FRONT)
    s.cyl((314,-550,-72),19,96,'silver',hit=True)
    _flange(s,(314,-550,-86),32,18,12,(180,0,0),bolts=6)
    s.cyl((314,-550,-112),29,14,'brushed')
    s.box((314,-550,-146),(61,61,60),'red',hit=True,bevel=6)
    s.box((314,-550,-168),(60.7,60.7,18),'plastic',bevel=3)
    s.label('VACUUM',(314,-580.7,-137),44,7,FRONT,'#f8f6dd')
    s.label('LOAD LOCK',(314,-580.7,-146),39,4,FRONT)
    s.cyl((314,-550,-180),9,8,'brass',n=6)
    s.cyl((314,-550,-189),6,11,'black')
    s.cable([(314,-550,-194),(327,-548,-241),(434,-437,-248),(490,-317,-215),
             (489,-106,-238),(481,85,-240),(410,372,-229),(147,447,-190)],3.4,'rubber')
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
             (360,-43,-228),(287,245,-238),(104,413,-196)],2,'red')


def _apt_buffer(s):
    # Upright buffer with two perpendicular transfer bores; the carousel
    # axis is offset 35 mm from each, matching the tangential dovetail rails.
    _barrel(s,(45,-405,0),65,61,-211,141,
            [(124,22,-24,24),(236,22,-24,24),(326,22,-24,24),
             (225,22,54,111),(315,22,54,111)])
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
        s.contact('cyl',center+direction*111,(34,61),rot)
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
    s.label('TURBO',(-254,-465,-125),38,9,FRONT,'#ffefde')
    s.label('BUFFER',(-254,-465,-136),34,5,FRONT)
    for j in range(9):
        s.ring((-225+j*4.7,-405,-143),71.5,69.9,2,'brushed',EAST,n=56)
    for j in range(2):
        p=union(s,(-281-16*j,-465,-147),FRONT,5)
        s.cable([p,(-285-16*j,-521,-195),(-331-16*j,-503,-246),
                 (-408-11*j,-274,-203),(-386-10*j,311,-235),
                 (-233-7*j,419+8*j,-233),(-89,452+10*j,-208)],2.7)
    s.box((-207,-402,-66),(115,115,15),'plastic',bevel=4)
    s.cyl((-207,-402,-56),51,7,'black')
    for i in range(7):
        s.ring((-207,-402,-51),51-i*6,49.6-i*6,1,'anodized',n=64)
    for k in (-1,1):
        s.box((-207,-402,-50),(2,132,1.1),'steel',(0,0,45*k))
    s.cyl((-316,-397,-139),18,29,'steel',EAST)
    for x in (-309,-324):
        s.ring((x,-397,-139),21,17.7,5,'brushed',EAST)
        bolt(s,(x,-403,-119.1),2.4,hexhead=True)
    s.cable([(-330,-397,-139),(-430,-394,-154),(-464,-361,-259),
             (-479,116,-387),(-441,431,-244),(-276,507,-223),(-89,489,-219)],12,'steel')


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
    # Pneumatic gate head with end blocks and tie rods. Leave a slot
    # under the face for the disk to retract without crossing its wall.
    s.box(p+R.apply((0,175,0)),(107,15,46),'brushed',rot,True,3)
    zrot=(rot[0]-90,rot[1],rot[2])
    s.cyl(p+R.apply((0,235,0)),22,105,'aluminum',zrot,True)
    s.box(p+R.apply((0,295,0)),(55,16,55),'anodized',rot,True,4)
    for u in (-20,20):
        for v in (-20,20):
            s.cyl(p+R.apply((u,236,v)),3.1,109,'steel',zrot)
            bolt(s,p+R.apply((u,303,v)),3.55,zrot)
    for k in (-1,1):
        s.box(p+R.apply((k*35,177,17)),(18,12,14),'anodized',rot,bevel=2)
        pin=p+R.apply((k*34,180,24))
        s.cyl(pin,4,8,'blue',rot)
        s.cyl(p+R.apply((k*12,294,30)),4,9,'black',rot)
        s.cable([p+R.apply(v) for v in [(k*34,180,27),(k*39,201,39),
                                         (k*28,284,47),(k*12,294,34)]],2,'blue')
    for u in (-47,47):
        for v in (27,91,142):
            bolt(s,p+R.apply((u,v,24)),3,rot)
    s.label('ISOLATION',p+R.apply((0,124,23.62)),59,8,rot,'#43464a')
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
    p.label('01',(-9.5,0,2.51),4,2.3,(0,0,90),'#633624')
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
    s.box((17.45,2,0),(8,43,58),'CuCrZr',bevel=1.1,hit=True)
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
    # Sapphire isolation, grounded backplate, ceramic spacers and piezo
    # carriage. The thin window at the front clears the cross-pin.
    s.box((25,8.75,.7),(3,42.5,35),'glass',bevel=.55)
    s.box((31.5,5,1.2),(2,35,36),'steel',bevel=.4)
    for z in (-15.7,15.7):
        for y in (-8,17):
            s.cyl((27.6,y,z),2.75,16,'tan',EAST)
            bolt(s,(35.6,y,z),2.05,EAST)
    for x in (36.5,66.5):
        s.box((x,0,9),(4.2,31,49),'brushed',bevel=.5)
    for i in range(7):
        s.box((40+i*3.75,0,4),(3.7,27,32),'tan' if i%2 else 'anodized',bevel=.42)
    for y in (-14.5,14.5):
        for z in (-10,22):
            s.cyl((51,y,z),2.25,28.4,'steel',EAST)
            bolt(s,(68.75,y,z),1.7,EAST)
    s.box((32,0,34.5),(107,42,2),'steel',bevel=.8)
    s.box((29,0,37.3),(122,69,4),'brushed',bevel=1)
    s.box((0,0,52.2),(69,69,4),'anodized',bevel=1)
    for x,y in ((-8,-30),(-8,30),(27,0)):
        s.cyl((x,y,44.7),5.1,10.8,'steel')
        s.cyl((x,y,119.6),2.35,131,'steel')
        for z in (59,183.5):
            s.cyl((x,y,z),4.2,9.6,'brass',n=6)
        bolt(s,(x,y,35),2.75,(180,0,0))
    s.box((-20,0,28.6),(22,35,12),'CuCrZr',bevel=1.2)
    for x,y in [(-25,24),(-25,-24),(20,26),(20,-26),(76,20),(76,-20)]:
        bolt(s,(x,y,54.2 if x<35 else 39.3),2.6)
    for z,r,h,m in [(63,15,12,'steel'),(73,33,8,'CuCrZr'),(86,30,18,'brushed'),
                    (131,16,72,'brass'),(176,34,18,'CuCrZr'),(185,24,1.8,'steel'),
                    (227.7,26,83.3,'brushed'),(358,34,180,'CuCrZr')]:
        s.cyl((104.5,10,z),r,h,m,n=48)
    s.box((33,29,0),(6.5,14,23),'CuCrZr',bevel=.6)
    for z in (-7,7):
        bolt(s,(29.74,29,z),2,(0,-90,0))
    for i in range(9):
        t=i-4
        s.cable([(33,35,t),(42,45,t),(63,43,-8+t),
                 (85,28,-8+t),(105+t,13,5),(104+t,10,57)],.66,'CuCrZr',n=6)
    for k in range(4):
        s.cable([(41+4*k,-16,1),(41+4*k,-38,21),(41+4*k,-43,62),
                 (44+2*k,-61,130),(46+k,-80,187)],.42,'ceramic' if k%2 else 'rubber',n=6)
    s.ring((-20,0,0),24,4,8,'brushed',EAST)
    s.ring((-15,0,0),6.8,1,2,'silver',EAST)
    for _,y,z in circle(18,8):
        bolt(s,(-16,y,z),1.7,EAST)
    s.site('analysis',(10,0,0))
    s.site('electrode',(-14,0,0))


def atom(b):
    b.material('titanium','#c4bdae',.91,.235)
    b.material('titanium_raw','#c1b7a6',.84,.30)
    b.material('silicon','#313546',.76,.14)
    b.material('ceramic','#dbceba',.075,.31)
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
    _apt_inner(lab)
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
    on_rail=dict(roll=90,push=L,release=90,leave=L)
    held=dict(**on_rail,index=90,reach=P,grip=90)
    def state(**kw):
        return {'lab.'+k:v for k,v in kw.items()}
    cut=[main.id,buf.id,ll.id]
    b.layer('Installed')
    b.layer('Transfer path',cut,'Chamber walls hidden. The two gates, collars, carousel and carrier remain live.')
    b.layer('Buffer open',[buf.id],'Open buffer. Four channels per level; only the upper channel receives the carrier.')
    b.layer('Detector exposed',[main.id],'Vacuum wall hidden. The detector faces the stage along the horizontal analysis axis.')
    b.layer('Captured carrier',cut,'Buffer cross-pin engaged in the dovetail slot.',static=True,pose=state(**held))
    b.layer('Specimen seated',cut,'Carrier seated at the cold stage with the tool withdrawn.',static=True,
            pose=state(**{**held,'grip':0,'deliver':D,'return':P+D}))
    b.view('Installation',(-2010,-2719,1952),(319,-77,1053),layer='Installed')
    b.view('Chambers',(816,457,1760),(55,-168,1094),layer='Installed')
    b.view('Load lock',(755,-921,1454),(558,-471,1048),layer='Installed')
    b.view('Transfer · cutaway',(-387,-760,1470),(142,-302,1044),layer='Transfer path')
    b.view('Load-lock puck · cutaway',(314,-473,1085),(345,-440,1059),layer='Transfer path')
    b.view('Carousel · cutaway',(-85,-600,1195),(29,-410,1024),layer='Transfer path')
    b.view('Analysis · cutaway',(-58,-124,1088),(11,-3,1060),layer='Transfer path')
    b.view('Cold head',(1016,254,1742),(103,12,1565),layer='Installed')
    b.view('Positioning cameras',(491,420,992),(10,215,982),layer='Installed')
    b.view('Delay-line detector',(43,191,1142),(-146,0,1055),layer='Detector exposed')
    b.view('Buffer pin',(-42,-459,1070),(3,-412,1055),layer='Captured carrier')
    b.view('Analysis stage',(-53,-140,1021),(21,0,1062),layer='Specimen seated')
    b.view('Needle and aperture',(-5,37,1058),(-6,0,1055),layer='Specimen seated')
    b.view('Transfer section',(32,-305,2177),(54,-228,1055),layer='Installed',section=('-z',1055))
    b.view('Analysis section',(-24,-760,1196),(16,0,1138),layer='Installed',section=('y',0))
    b.view('Buffer section',(201,-1058,1259),(164,-430,1050),layer='Installed',section=('y',-440))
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
    b.task('buffer','Load the buffer carousel','Transfer the specimen through the load lock; release and isolate it.',
           load,view='Transfer · cutaway')
    b.task('dock','Dock the buffer arm','Turn the upper rail and capture the specimen with the buffer pin.',
           dock,start=state(**on_rail),view='Carousel · cutaway',robot=(10,-960,891))
    b.task('stage','Load the analysis stage','Deliver the carrier to the stage and close the gate behind the shaft.',
           analyze,start=state(**held),view='Transfer · cutaway',robot=(10,-1127,1055))
    b.task('exchange','Load lock to analysis','Hand off a specimen at the carousel, load the stage and isolate both gates.',
           load+dock+analyze,view='Transfer · cutaway',robot=(248,-928,954))
    b.notes=[
        'Titanium voltage-pulse atom probe. The laser upgrade and cryogenic suitcase are omitted.',
        'One regular 25 × 19.5 × 9 mm carrier, upper carousel level at transfer height. The collars are manual and the two gates powered. The stage stays in its transfer pose.',
        'Hand-offs use guided joints. Pin angles, friction, tolerances and mass are estimates. Cables, positioning optics, detector, cold link and needle are illustrative. Chamber pressure is assumed equalized; no field evaporation or vacuum dynamics.']
