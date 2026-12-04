"""Two parametric, lab-scale STM installations. All scene lengths in mm.

Coe, Li & Andrei: arXiv:2404.05002 (Figs. 1–8), arXiv:2403.01530
(Figs. 1–6); Scienta Omicron LT STM III brochure pp. 4–10; PSI flag
drawing 30040.41.1351. These are reconstructions, not vendor CAD.
"""
from math import sin, cos, pi, sqrt, atan2, asin, radians, degrees
import numpy as np

O = (0, 0, 0)
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
NX, NY = (-1, 0, 0), (0, -1, 0)
AX, AY, FRONT = (0, 90, 0), (-90, 0, 0), (90, 0, 0)


def _materials(b):
    b.material('cf', '#a9a8a2', .94, .185)
    b.material('dewar', '#aba9a4', .90, .32)
    b.material('jacket', '#b7b3a8', .89, .235)
    b.material('cabinet', '#9aaab4', .42, .42)
    b.material('spring', '#a79b80', .89, .235)
    b.material('alumina', '#ddd7c2', .05, .24)
    b.material('ceramic', '#42382b', .32, .22)
    b.material('enamel', '#74271d', .6, .26)
    b.material('kapton', '#ab531e', .59, .21)
    b.material('gunmetal', '#5f666a', .79, .34)
    b.material('foil', '#dab26e', .9, .24)
    b.material('ofc', '#bf744f', .86, .26)
    b.material('pzt', '#e5d9b6', .19, .36)
    b.material('sapphire', '#348095', .4, .15)
    b.material('ti', '#98938a', .79, .27)
    b.material('cobalt', '#226791', .62, .27)
    b.material('peek', '#234338', .42, .28)
    # Glass uses the renderer's dielectric shader (transmission in Cycles,
    # low opacity in the live view); windows have a real bore behind them.
    b.material('glass', '#424850', .59, .065, .28)


def _polar(r, a, z=0):
    return (r*cos(radians(a)), r*sin(radians(a)), z)


def _plus(p, q):
    return tuple(x+y for x, y in zip(p, q))


def _line(t, p, q, r, mat='steel', hit=False, n=24):
    d = np.subtract(q,p)
    rot = (0, degrees(atan2(np.hypot(*d[:2]), d[2])), degrees(atan2(d[1], d[0])))
    t.cyl((np.asarray(p)+q)*.5, r, np.linalg.norm(d), mat, rot, hit, n)


def _stud(t, p, r=4, mat='silver', rot=O, socket=True):
    # External hex or recessed socket. p is the base, local +Z points out.
    a, b, c = map(radians, rot)
    z = np.array((cos(c)*sin(b)*cos(a)+sin(c)*sin(a),
                  sin(c)*sin(b)*cos(a)-cos(c)*sin(a), cos(b)*cos(a)))
    t.cyl(p+.42*r*z, r, .84*r, mat, rot, n=12 if socket else 6)
    if socket:
        t.cyl(p+.844*r*z, .54*r, .018*r, 'black', rot, n=6)


def _flange(t, z, ro, bore, n=8, thick=12, window=False, cap=False, solid=True):
    """Double ConFlat flange and gasket in port coordinates, +z outboard."""
    for dz in (-.53, .53):
        t.ring((0,0,z+thick*dz),ro,bore,thick,'cf',n=72)
    t.ring((0,0,z),ro-.7,bore,.061*thick,'ti',n=72)
    end = z+1.03*thick
    bolt = min(7.2,max(3,(ro-bore)*.22))
    for i in range(n):
        x,y,_=_polar(ro-1.5*bolt,(i+.5)*360/n)
        if ro>=35:
            t.cyl((x,y,end+.1*bolt),1.22*bolt,.20*bolt,'ti',n=16)
        # Hex nuts rarely line up after torqueing.
        _stud(t,(x,y,end+(.2*bolt if ro>=35 else 0)),bolt,'steel',
              (0,0,(29*i+int(z))%60),socket=False)
    if window:
        # Recessed braze, retaining lip and optical window. The dark
        # perimeter in the portal photos is the seal, not opaque glass.
        t.ring((0,0,end-.8),bore+1.3,bore-1,2.8,'silver',n=72)
        t.ring((0,0,end-2),bore-1,bore-2.2,3.9,'gunmetal',n=72)
        t.ring((0,0,end-3),bore-2.16,bore-2.86,1.2,'spring',n=72)
        t.cyl((0,0,end-5.5),bore-2.2,4,'glass',n=72)
    elif cap:
        t.cyl((0,0,end-.5*thick),bore,thick,'brushed',n=72)
    if solid:
        t.contact('cyl',(0,0,z+bolt*.28),(ro,2.06*thick+.56*bolt))


def _port(body,name,a,r,z,bore,ro,end,*,el=0,window=False,cap=False,n=8,thick=10):
    """A radial welded nozzle and through-bored flange, local origin on axis."""
    t=body.child(name,(0,0,z),(0,90-el,a))
    length=end-r
    t.ring((0,0,end-length/2),bore+3,bore,length,'dewar',n=72)
    t.ring((0,0,end-1.035*thick-1),bore+4.4,bore+2.8,2.2,'spring')
    t.contact('cyl',(0,0,end-length/2),(bore+3,length))
    _flange(t,end,ro,bore,n,thick,window,cap)
    return t


def _shell(t, r, h, ports, *, ellipsoid=False, wall=3, trunc=.968, mat='dewar'):
    """Hollow welded jacket with equatorial circular through-ports.

    Intersect each radial bore with each meridian analytically. The upper
    and lower halves start at the intersection height, so that there is
    actual line of sight through viewport glass. ports: (azimuth, radius).
    """
    ang = {round(2*pi*i/72,7) for i in range(72)}
    for a, w in ports:
        # Extra samples near the vertical tangents of the bore.
        for k in range(-8,9):
            ang.add(round((radians(a)+asin(w/r)*sin(k*pi/16))%(2*pi),7))
    angles=sorted(ang)
    verts, faces=[], []
    bands=7 if ellipsoid else 1
    for radius, inside in [(r,False),(r-wall,True)]:
        for sign in [1,-1]:
            base=len(verts)
            for i, a in enumerate(angles):
                cut=0.
                for center,w in ports:
                    delta=a-radians(center)
                    x=radius*sin(delta)
                    if cos(delta)>0 and abs(x)<w:
                        cut=max(cut,sqrt((w*w-x*x)/(1-x*x/h**2 if ellipsoid else 1)))
                for j in range(bands+1):
                    if ellipsoid:
                        lat=asin(cut/h)*(1-j/bands)+asin(trunc)*j/bands
                        dz,rad=h*sin(lat),radius*cos(lat)
                    else:
                        dz,rad=(cut if j==0 else h),radius
                    verts.append((rad*cos(a),rad*sin(a),sign*dz))
                    if j==bands:continue
                    u=base+i*(bands+1)+j
                    v=base+((i+1)%len(angles))*(bands+1)+j
                    if (sign<0)^inside:u,v=v,u
                    faces.extend([(u,v,v+1),(u,v+1,u+1)])
    t.mesh(verts,faces,mat)
    # Exterior contact envelope. Internal contacts use controlled travel
    # and interlocks rather than colliding against a filled vacuum region.
    if ellipsoid:
        for i in range(-4,5):
            t.contact('cyl',(0,0,2*h*trunc*i/9),
                      (r*sqrt(1-(max(0,abs(i)-.45)*2*trunc/9)**2),2*h*trunc/9))
    else:t.contact('cyl',O,(r,2*h))


def _bellows(t, lo, hi, r, n):
    t.ring((0,0,(lo+hi)/2),r-1,r-3,hi-lo,'ti')
    for i in range(n):
        t.ring((0,0,lo+(hi-lo)*(i+.5)/n),r+1,r-1.1,(hi-lo)*.42/n,'steel')

def _socket(t,p,r=6,rot=O,ceramic=False):
    """Thru-panel BNC / SMA connector. Returns the cable takeoff."""
    a,b,c=map(radians,rot)
    axis=np.array([cos(c)*sin(b)*cos(a)+sin(c)*sin(a),
                   sin(c)*sin(b)*cos(a)-cos(c)*sin(a),cos(b)*cos(a)])
    z=0
    for h,ro,mat,n in [(.36,1.16,'ti',6),(.82,.72,'alumina' if ceramic else 'silver',24),
                        (1.35,.93,'cf',20),(.19,.87,'ti',24),
                        (.64,.78,'silver',20),(1.18,.64,'rubber',16)]:
        t.cyl(np.asarray(p)+r*(z+.5*h)*axis,ro*r,h*r,mat,rot,n=n)
        z+=h
    return np.asarray(p)+r*z*axis


def _plate_bolts(t,rx,ry,z,rad,mat='steel'):
    for x in (-rx,rx):
        for y in (-ry,ry):
            _stud(t,(x,y,z),rad,mat)


def _handwheel(t, p, r=26, depth=26, material='anodized'):
    t.cyl(p,r,depth,material,hit=True)
    for i in range(24):
        t.cyl(_plus(p,_polar(r,i*15)),.82,depth-3,material,n=6)
    t.cyl(_plus(p,(0,0,depth/2)),r*.61,2,'brushed')
    t.box(_plus(p,(0,r*.8,depth/2+.1)),(1.1,r*.28,.16),'white')


def _slide(t,name,axis,travel,title,*,mass=.1,start=0,follow=None,lo=0):
    t.joint(name,axis,lo,travel,kind='slide',title=title,mass=mass,start=start,follow=follow)
    return t


def _sector(t,z,r,w,h,a,b,mat):
    # Open arc with distinct wall, rim and end normals.
    steps=max(4,round((b-a)/4))
    cross=[(r,z-h/2),(r,z+h/2),(r-w,z+h/2),(r-w,z-h/2)]
    v,f=[],[]
    for i,p in enumerate(cross):
        q=cross[(i+1)%4]
        for j in range(steps+1):
            theta=a+(b-a)*j/steps
            k=len(v)
            v.extend([_polar(p[0],theta,p[1]),_polar(q[0],theta,q[1])])
            if j<steps:f.extend([(k,k+2,k+1),(k+1,k+2,k+3)])
    for theta,seq in [(a,cross),(b,cross[::-1])]:
        k=len(v)
        v.extend(_polar(rad,theta,height) for rad,height in seq)
        f.extend([(k,k+1,k+2),(k,k+2,k+3)])
    t.mesh(v,f,mat)


def _valve(t, distance, aperture, travel):
    """Guillotine gate, fitted inboard of a +X transfer pipe."""
    for side in (-1,1):
        t.box((distance,side*(aperture+8),travel*.5),
              (34,12,travel+2*aperture+15),'brushed',hit=True,bevel=2)
        for x in (-10,10):
            for z in (1-aperture,travel+aperture):
                _stud(t,(distance+x,side*(aperture+14),z),3,'ti',FRONT if side<0 else AY)
    # Hollow bonnet around the moving shutter (visible in section).
    t.contact('box',(distance,0,aperture+travel*.5+6),(34,2*aperture+28,travel+12))
    for x in (-12,12):
        t.box((distance+x,0,aperture+travel*.5+6),(10,2*aperture+4,travel+12),'steel',bevel=1.4)
    for y in (-1,1):
        t.box((distance,y*(aperture*.5+4.2),aperture+travel+9),(14,aperture-4.4,6),'cf',bevel=.4)
    t.ring((distance,0,aperture+travel+11.2),9.8,6.3,1.6,'cf')
    t.ring((distance,0,aperture+travel+13),10,6.3,2,'gunmetal')
    gate=_slide(t.child('blade',(distance,0,0)),'valve',Z,travel,'Load lock · gate lift',mass=.65)
    gate.cyl(O,aperture+1.5,5,'cf',AX)
    gate.ring((2.5,0,0),aperture+.8,aperture-.8,.32,'rubber',AX)
    gate.cyl((0,0,aperture+travel*.5+15),6,travel+30,'silver')
    gate.cyl((0,0,aperture+travel+26),10,76,'black',AY,True)
    for s in (-1,1):
        gate.cyl((0,s*38,aperture+travel+26),10.3,2,'cobalt',AY)
        _stud(gate,(0,s*39,aperture+travel+26),2.5,'gunmetal',FRONT if s<0 else AY)
    t.label('GATE',(distance,-aperture-14.1,travel*.65),26,13,FRONT,'#213c65')
    return gate

def _lid(t,r,thickness,holes,mat='cf'):
    """Circular end plate with stable triangulations around offset ports."""
    from scipy.spatial import Delaunay
    xy=[]
    for x,y,a in [(0,0,r),*holes]:
        n=max(24,int(a))
        xy.extend((x+a*cos(2*pi*i/n),y+a*sin(2*pi*i/n)) for i in range(n))
    v=np.array(xy); faces=Delaunay(v).simplices
    centers=v[faces].mean(axis=1)
    keep=np.ones(len(faces),dtype=bool)
    for x,y,a in holes:
        keep &= ((centers-(x,y))**2).sum(axis=1)>a*a
    for d in (-1,1):
        t.mesh([(x,y,d*thickness/2) for x,y in v],faces[keep,::d],mat)
    t.ring(O,r+.4,r,thickness,mat,n=72)
    for x,y,a in holes:t.ring((x,y,0),a,a-.3,thickness,mat)
    t.contact('cyl',O,(r,thickness))


def _ltstm_bench(t):
    cx,cy=164,-35
    t.box((cx,cy,785),(1240,1000,50),'dewar',hit=True,bevel=4)
    for x in (cx-470,cx+470):
        t.box((x,cy,809.96),(1.2,990,.18),'gunmetal')
    # The split inspection panel and blanked service ports are visible
    # behind the probe on the upgradable S bench (brochure p. 10).
    for x,y,r in [(410,222,74),(604,176,23),(698,15,42)]:
        t.cyl((x,y,810.25),r,.6,'anodized',n=48)
        t.cyl((x,y,810.8),r-1,1.1,'brushed',n=48)
        for i in range(6):_stud(t,_plus((x,y,811.32),_polar(r-6,60*i)),2.6,'gunmetal')
    t.box((cx,cy,458),(1176,925,596),'anodized',hit=True,bevel=3)
    for i in (-1,1):
        t.box((cx+289*i,cy-464,463),(572,18,565),'dewar',bevel=2)
        t.box((cx+289*i,cy-473,467),(509,3,462),'cabinet',bevel=1)
        for j in (-1,1):
            x,y=cx+550*i,cy+407*j
            t.box((x,y,127),(88,88,152),'dewar',hit=True,bevel=5)
            t.cyl((x,y,37),26,35,'steel',hit=True)
            t.cyl((x,y,11),49,22,'rubber',hit=True)
            for z in (196,725):
                _stud(t,(cx+289*i+262*j,cy-474,z),4,rot=FRONT)
        for j in range(17):
            t.box((cx+i*589,120-j*26,385),(2,11,225),'plastic',bevel=.5)
        x=cx+i*32
        t.box((x,cy-475,465),(14,7,70),'gunmetal',bevel=2)
        for z in (437,493):t.box((x,cy-484,z),(9,18,10),'cf',bevel=2.3)
        t.cyl((x,cy-492,465),5,63,'cf')
        t.box((cx+289*i,cy+462,457),(565,11,574),'dewar',bevel=2)
        for z in [-251,251]:
            for x in (-247,247):
                _stud(t,(cx+289*i+x,cy+468,457+z),4,rot=AY)
    t.label('LOW T',(cx-380,cy-475,613),152,52,FRONT,'#071422')
    t.label('STM',(cx-209,cy-475,613),179,52,FRONT,'#be3502')
    t.label('VACUUM  /  SCANNING PROBE',(cx+293,cy-475,632),321,33,FRONT,'#192231')
    for x in (-352,245,540,704):
        for y in (-417,325):
            t.cyl((x,y,810.12),17,.7,'brushed')
            _stud(t,(x,y,810.5),4,'gunmetal')
    # Brace supporting the tip of the long magnetically coupled probe.
    for y in [-460,112]:
        _line(t,(783,y,763),(1062,-176,1086),9,hit=True)
        t.box((785,y,747),(14,43,80),'steel',hit=True,bevel=2)
        for z in (721,771):_stud(t,(792,y,z),6,'ti',AX)
    t.box((1062,-176,1103),(14,30,90),'aluminum',hit=True,bevel=2)
    for z in (1078,1120):_stud(t,(1069,-176,z),6.8,'steel',AX)


def _ltstm_shell(root):
    t=root.child('chamber')
    ports=[(-90,115),(180,41),(0,30),(45,35),(90,46),(135,25)]
    _shell(t,158,307,ports)
    t.ring((0,0,-301),172,136,18,'cf',n=72)
    for i,(a,r) in enumerate(ports[1:]):
        vp=_port(t,'viewport%d'%i,a,149,0,r,r+20,195,window=i!=3,cap=i==3)
        if i==0:
            # Viewfinder and focusing barrel on the large lateral port.
            vp.ring((0,0,210),43,37,10,'ti')
            vp.ring((0,0,254),36,28,83,'anodized')
            vp.ring((0,0,296),39,28,8,'steel')
            vp.cyl((0,0,296),27.9,4,'darkglass')
            vp.contact('cyl',(0,0,254),(39,90))
            for k in range(8):vp.ring((0,0,250+3*k),37.3,35.8,1.2,'black')
    # Front transfer manifold. The lateral bore really connects to the
    # load lock, and the pincer travels between two off-axis viewports.
    nose=t.child('nose',(0,-176,0),FRONT)
    _shell(nose,115,73,[(0,23)])
    _flange(nose,69,137,111,24,13)
    lid=nose.child('manifold',(0,0,78))
    holes=[(-46,54,32),(60,19,19),(0,0,11),(-61,-36,12),(35,-64,10)]
    _lid(lid,111,10,holes)
    for i,(x,y,r) in enumerate(holes):
        cap=lid.child('feed%d'%i,(x,y,8))
        _flange(cap,0,r+10,r,n=6,thick=4.5,window=i<2,cap=i>2)
    nose.ring((0,0,110),19,8,42,'anodized')
    nose.ring((0,0,133),24,8,10,'silver')
    for j in range(7):nose.ring((0,0,98+j*4.5),20.2,18.9,1.8,'spring')
    nose.ring((0,0,139),10,5,6,'ti')
    # Wiring emerges below the operator window rather than crossing
    # the pincer shaft. A pump and gauge occupy the lower service ports.
    for i,(x,z) in enumerate([(-61,-36),(35,-64)]):
        q=_socket(t,(x,-266.61,z),8,FRONT,ceramic=True)
        t.contact('cyl',(x,-281,z),(8,28),FRONT)
        t.cable([q,(x,-319,z-15),(x,-322,z-79),(x-124,-299,-247),
                 (-307+i*18,-175,-227),(-329+i*18,-111,-307)],3.3)
        t.cyl((-329+i*18,-111,-305),8.4,10,'black')
    for i,(a,height) in enumerate([(180,-174),(-140,-193),(-89,-174),(-28,-168),(13,-212)]):
        port=_port(t,'aux%d'%i,a,148,height,21 if i else 47,35 if i else 69,195,cap=True)
        if i==0:
            port.cyl((0,0,264),60,129,'cf',hit=True)
            for j in range(11):
                port.cyl((0,0,251+6*j),61.3,1.5,'gunmetal')
            port.cyl((0,0,316),61.5,15,'red')
            port.box((0,0,343),(100,100,52),'gunmetal',hit=True,bevel=7)
            t.cable([(-357,0,-196),(-384,11,-220),(-361,75,-301),(-288,158,-307)],8)
        if i==3:
            port.cyl((0,0,225),20,50,'steel',hit=True)
            port.cyl((0,0,253),24,28,'black',hit=True)
            t.cable([_polar(264,a,height),_polar(280,a,height-19),
                     (242,-54,-257),(199,5,-307)],3.9)
    t.box((0,-157,171),(98,5,31),'anodized',bevel=1.15)
    t.label('LT   /   STM',(0,-160,171),83,15,FRONT,'#f4f4e9')
    for a in (-140,-45,78):
        aux=_port(t,'angle%d'%a,a,163,55,14,26,218,el=28,cap=True,n=6,thick=7)
        if a != -140:continue
        aux.cyl((0,0,241),12,34,'steel',hit=True)
        aux.cyl((0,0,264),16,16,'gunmetal',n=16)
        aux.cyl((0,0,288),10,34,'brushed')
        for j in range(8):aux.cyl((0,0,276+j*3),10.25,.55,'anodized',n=20)
        aux.cyl((0,0,311),17,19,'black',n=16,hit=True)
    t=root.child('bath')
    # Adjustable mounting flange and stainless cryostat.
    _flange(t,306,174,127,24,13)
    _bellows(t,321,383,137,14)
    _flange(t,395,170,122,24,12)
    for i in range(3):
        x,y,z=_polar(167,i*120+30,347)
        t.cyl((x,y,z),6,128,'silver')
        for zz in (288,365,418):
            t.cyl((x,y,zz),9,7,'ti',n=6)
    t.ring((0,0,582),123,109,352,'dewar',n=72)
    t.contact('cyl',(0,0,574),(123,371))
    t.ring((0,0,411),124.4,121,9,'brushed')
    t.ring((0,0,333),140,136,10,'gunmetal',n=72)
    _flange(t,758,146,91,22,14,cap=True)
    # Fill ports, valve cartridges, pressure gauges, cable feedthroughs.
    for i,(x,y,a,tilt,h) in enumerate([(0,12,0,0,214),(65,9,0,22,140),
                              (-52,23,165,23,206),(29,-55,-65,17,150),(-37,-39,-150,26,116)]):
        stub=t.child('cryoline%d'%i,(x,y,772),(0,tilt,a))
        stub.cyl((0,0,h/2),13,h,'silver',hit=True)
        for k in [.21,.69]:
            _flange(stub,k*h,21,10,6,4)
        if i==1:
            dial=stub.child('meter',(0,0,h),FRONT)
            dial.cyl((0,0,4),30,19,'silver',hit=True)
            dial.cyl((0,0,14),26,1,'white')
            for k in range(17):
                theta=215-k*15
                dial.box(_polar(22,theta,14.61),(3,.42,.15),'black',(0,0,theta))
            dial.box((-7.5,5.3,15),(20,1,.45),'red',(0,0,145))
        elif i==2:
            stub.box((0,0,h-9),(67,64,121),'cobalt',hit=True,bevel=4)
            stub.box((0,0,h+50),(67.3,64.3,4),'silver',bevel=1.2)
            _plate_bolts(stub,26,25,h+52,2.85)
            for j in range(8):stub.box((-33.46,0,h+28-5*j),(.3,46,2),'black')
        else:stub.cyl((0,0,h),18,9,'black',n=10)
    t.box((-137,-4,690),(37,65,97),'brushed',hit=True,bevel=3)
    t.cable([(-32,-38,871),(-123,-19,858),(-160,-28,791),(-139,-14,739)],4)
    loom=t.child('bath_cables')
    for i in range(4):
        d=i*11
        q=_socket(t,(57-d,55,772),4.7,ceramic=True)
        loom.cable([q,(73-d,81,862),(160,96+d*.6,842),
                 (153,87+d*.6,574),(195,86+d*.65,314),(223,98+d*.75,42),
                 (245,106+d,-209),(254,102+d,-307)],2.8,'rubber' if i else 'cobalt')
        loom.cyl((254,102+d,-305),5.4,9,'black')
    for x,y,z in [(153,97,574),(195,97,314),(223,110,42)]:
        loom.box((x,y,z),(12,34,6),'rubber',bevel=2)
    loom.cable([(-138,-8,642),(-161,0,582),(-147,98,303),(-161,99,51),(-181,119,-282),(-171,164,-307)],4)
    # Nested cold sleeves extend down through the bellows. Hollow rings
    # preserve the cross section; only the outer envelope is documented.
    t.ring((0,0,248),108,104,318,'cf',n=72)
    t.ring((0,0,89),107.5,80,10,'steel',n=72)
    t.ring((0,0,82),78,71,35,'cobalt',n=72)
    t.ring((0,0,351),73,68,520,'dewar',n=72)
    t.cyl((0,0,90),72,5,'foil',n=64)
    t.ring((0,0,75),63,57,30,'foil')
    for i in range(16):_stud(t,_polar(95,22.5*i,84),2,'gunmetal',(180,0,0))
    return t


def _shield(root):
    # Concentric radiation shields with four optical slots. Sector shutters
    # slide *outside* the fixed skins, avoiding overlap with the cold stage.
    fixed=root.child("thermal")
    selector=root.child("selector").joint("shield",Z,-34,34,mass=.13,
                  title="Shields · evaporate −34 / run 0 / exchange +34")
    for k,r in enumerate((66,71)):
        bottom=-72-3*k
        fixed.cyl((0,0,bottom),r,1.6,'foil')
        top=62+3*k
        for z in (bottom+2,top-2):
            fixed.ring((0,0,z),r+1,r-.5,3.5,'brass',n=72)
        for a in range(0,360,60):
            _stud(fixed,_polar(r+.97,a,bottom+2),1.18,'cf',(0,90,a))
        fixed.ring((0,0,(top+9)/2),r,r-1,top-9,'foil',n=72)
        fixed.ring((0,0,(bottom-21)/2),r,r-1,-21-bottom,'foil',n=72)
        # Exchange slot faces the pincer. The opposite slot is an
        # idealized evaporation port. Only one opens at either endpoint.
        for a,c in [(-76,80),(100,256)]:
            _sector(fixed,0,r,1,18,a,c,'foil')
        for a in (-45,45,135,225):
            _sector(fixed,-15,r,1,12,a+6,a+84,'foil')
        _sector(selector,0,r+1.5,1,19,-107,-41,'foil')
        _sector(selector,0,r+1.5,1,19,45,102,'foil')
        for a in [-71,68]:
            for z in (-6,6):_stud(selector,_polar(r+1.5,a,z),.96,'ti',(0,90,a))
    selector.box(_polar(73,-46,0),(2,6.5,17),'brass',(0,0,-46),bevel=.55)
    return fixed,selector


def _rails(t):
    # A PSI-style plate (18 by 15 by 1) moves axially with its flag
    # toward the operator. Side ledges retain the face-down specimen.
    for side in (-1,1):
        t.box((side*8.4,0,0),(1.6,14,4.4),'ti',bevel=.22)
        for z in (-1.4,1.4):
            t.box((side*6.95,0,z),(1.4,14,1.54),'foil',bevel=.14)
        for y in (-4.6,4.6):_stud(t,(side*8.26,y,2.23),.71,'silver')


def _plate(t):
    t.box(O,(15,18,1),'ti',hit=True,bevel=.14)
    t.box((0,-10.5,0),(4,3,1),'ti',hit=True,bevel=.14)
    t.box((0,0,-.87),(5,5,.72),'black',hit=True,bevel=.09)
    t.cyl((1,-1,-1.232),.38,.008,'foil')
    for x in (-4,4):
        t.box((x,0,-.65),(1.4,5,.3),'silver',bevel=.1)
        _stud(t,(x,1.55,-.81),.42,'ti',(180,0,0))


def _xyz(t,spans):
    for name,axis,span in zip("xyz",(X,Y,Z),spans):
        name="tip_"+name
        lo=0 if axis==Z else -.5*span
        t=_slide(t.child(name),name,axis,span+lo,"Tip · coarse "+name[-1].upper(),lo=lo,mass=.009)
        t.bench.motor(t.key(name))
    return t


def _ltstm_head(root):
    t=root.child('spm')
    t.cyl((0,0,54),58,12,'ofc')
    t.cyl((0,0,42),54,11,'foil')
    t.ring((0,0,49.5),63,54,5,'brushed',n=72)
    for j in range(12):_stud(t,_polar(59.5,30*j,47),1.42,'ti',(180,0,0))
    # LT STM III, brochure p. 4: suspension hidden inside three
    # polished sleeves, machined side lugs and a gap in the front rim.
    for a in (205,335,78):
        x,y,z=_polar(50,a,2)
        t.ring((x,y,3),4.3,3.7,66,'cf')
        for zz,mat in [(35,'foil'),(-18.6,'ti'),(-29.9,'silver')]:
            t.ring((x,y,zz),5.2,3.7,3.6,mat)
        t.cable([(x+3*cos(j*pi/4),y+3*sin(j*pi/4),-30+j*.97)
                 for j in range(69)],.37,'spring',6)
        t.box(_polar(42.5,a,-24),(25,12,9),'dewar',(0,0,a),bevel=1.4)
        t.cyl((x,y,-32.3),4.4,1.8,'brass')
        _stud(t,(x,y,-33.2),2.6,'cf',(180,0,0))
        _stud(t,_polar(41,a,-19.5),2.6,'ti')
    t.ring((0,0,-32),35.8,14,5,'dewar',n=72)
    t.ring((0,0,-24.5),21,10,10,'gunmetal')
    _sector(t,-24.5,35.8,14.8,10,-77,257,'dewar')
    for x in (-3.7,3.7):_stud(t,(x,-20.73,-25),1.9,'silver',FRONT)
    # Eddy-current damper: thin vanes fitted to an open cylinder.
    t.ring((0,0,-36),34.6,30,3,'silver')
    t.ring((0,0,-47.5),33,31,20,'ti',n=72)
    for i in range(18):
        a=20*i
        t.box(_polar(41,a,-47.5),(16,1.22,19.4),'foil',(0,0,a),bevel=.21)
        if i%2==0:_stud(t,_polar(33,a+10,-47),1.25,'spring',(0,90,a+10))
    for i in [0,40,130,170,220,320]:_stud(t,_polar(32,i,-19.45),1.8,'gunmetal')
    for side in (-1,1):
        x=14.6*side
        t.box((x,0,-17.87),(10.8,15.6,3.24),'dewar',bevel=.4)
        t.box((x,1,3),(9.5,17,11.8),'foil',bevel=.52)
        for y in (-4.5,4.5):
            t.cyl((x,y,-9.6),3.3,13.4,'brass')
            t.cyl((x,y,-10.6),3.55,1.1,'kapton')
            t.cyl((x,y,-4),3.45,.84,'silver')
        for xx in (-2.5,2.5):
            _stud(t,(x+xx,-7.52,.5),.88,'spring',FRONT)
            _stud(t,(x+xx,-7.81,-17.87),.82,'ti',FRONT)
        # Coarse approach adjusters lean outward on each side.
        motor=t.child('coarse_side'+str(side),(side*24,-1,-17),(0,side*20,0))
        motor.box((0,0,3),(5,17,11.9),'steel',bevel=.66)
        motor.box((-side*4.5,0,6),(4,11,10),'brass',bevel=.45)
        for zz in (.3,5.1):_stud(motor,(0,-8.51,zz),1.38,'cf',FRONT)
        # Ceramic terminals and fine leads pass behind the sample, away
        # from the 18 mm exchange path. Wire loops also span the underside.
        t.box((27*side,7,32),(10,7,10),'foil',bevel=.42)
        for i in range(5):
            x0=side*(23.8+1.6*i)
            t.cyl((x0,7,26.4),.59,1.4,'alumina',n=12)
            t.cable([(x0,7,25.8),(side*(32+i*.7),11+i,19-i*.6),
                     (side*(29+i),15+i,-.7-i),(side*18,8+i*.35,1)],.15,'ofc',6)
        t.box((side*28.3,0,-51),(5.3,14,5),'alumina',bevel=.34)
        for i in range(6):
            y=2.15*(i-2.5)
            t.cyl((side*28.3,y,-54.5),.68,2.3,'foil',n=12)
            t.cable([(side*28.3,y,-55.5),(side*22,y,-60-i*.84),
                     (side*9,2*y,-59-i*1.2),(side*6.8,2*y+6,-48),
                     (side*13,y+12,-34.4)],.21,'ofc' if i%2 else 'enamel',7)
    t.box((0,2,23.6),(37,28,25.25),'brass',bevel=1.28)
    t.box((0,2,12.75),(34,26,4),'ti',bevel=.35)
    for x in (-12.8,12.8):_stud(t,(x,-12.01,15.8),1.46,'spring',FRONT)
    t.box((0,1,7),(28,20,8),'foil',bevel=1.3)
    t.box((0,-9.05,6.2),(22,.88,6.2),'gunmetal',bevel=.3)
    for x in (-6.5,6.5):_stud(t,(x,-9.52,6.5),1.62,'foil',FRONT)
    t.box((0,10,0),(16,1.5,4),'ti',bevel=.3)
    _rails(t)
    tip=_xyz(t,(5,5,10))
    tip.cyl((0,0,-29),3,23,'pzt')
    tip.cyl((0,0,-17),4.7,1.6,'foil')
    tip.cyl((0,0,-15.43),2.05,1.76,'ofc')
    tip.cyl((0,0,-14),2.05,1.22,'cf',r2=.59)
    for zz in (-23,-19):tip.cyl((0,0,zz),3.1,1.15,'kapton')
    for a in [0,90,180,270]:
        _sector(tip,-27.8,3.04,.09,15,a+2,a+88,'brass')
        _stud(tip,_polar(3.6,a,-16.2),.61,'steel')
    tip.cyl((0,0,-12.4),.12,1.98,'silver',n=20)
    tip.cyl((0,0,-11.3375),.12,.145,'silver',n=20,r2=.002)
    tip.site('apex',(0,0,-11.265))

def _pincer(t):
    # Jaw center at local origin; the handle remains outside the jacket.
    t.cyl((0,-217,0),4.5,396,'silver',AY,True)
    t.cyl((0,-17,0),5,14,'ti',AY)
    t.box((0,-7.5,0),(5.7,5,4.5),'foil',bevel=.5)
    for z in (-1,1):
        name='lower' if z<0 else 'upper'
        q=_slide(t.child(name,(0,0,1.85*z)),name,(0,0,-z),1.,name,
                 follow=('grip',.2),mass=.0015)
        q.box((0,-2,0),(3.5,6.2,.70),'foil',bevel=.10)
    t.cyl((0,-408,0),14,58,'anodized',AY,True)
    t.cyl((0,-406,0),14.4,23,'brushed',AY)
    t.cyl((0,-438,0),13.1,2,'silver',AY)
    for y in (-426,-423,-392,-389):t.cyl((0,y,0),14.08,.85,'ti',AY)
    t.cyl((0,-439,0),11.7,1,'anodized',AY)
    _stud(t,(0,-439.5,0),4.3,'cf',FRONT)
    trigger=_slide(t.child('trigger',(0,-364,0)),'grip',NY,5,'Pincer · squeeze trigger',mass=.035)
    trigger.cyl(O,11.5,16,'ti',AY,True)
    trigger.cyl((0,2,0),18,8,'black',AY,True)
    trigger.cyl((0,6,0),15,.7,'cobalt',AY)


def _ltstm_loader(root):
    load=root.child('load',(0,-176,0))
    sh=load.child('pipe',O,AX)
    for a,c in [(110,167.3),(172.7,265),(354,387)]:
        sh.ring((0,0,(a+c)/2),25,21,c-a,'dewar',n=72)
        sh.contact('cyl',(0,0,(a+c)/2),(25,c-a))
    for z in (142,198,247,378):_flange(sh,z,41,21,8,8)
    pot=sh.child('pot',(0,0,308),(0,-90,0))
    _shell(pot,52,56,[(0,21),(180,21)])
    _flange(pot,59,61,37,10,7,window=True)
    _flange(pot,-57,61,27,10,7)
    pot.cyl((0,0,-152),24,177,'steel',hit=True)
    pot.cyl((0,0,-247),31,29,'cf')
    pot.cyl((0,0,-276),18,57,'brushed')
    pot.cyl((0,0,-304),38,12,'anodized')
    pot.cyl((0,114,-250),18,212,'cf',AY,True)
    pot.cyl((0,212,-270),18,66,'steel',hit=True)
    pot.cyl((0,212,-304),32,12,'black')
    # Two quick couplings, a short expansion bellows and a pumping elbow.
    _flange(pot,-90,40,21,6,7)
    _bellows(pot,-204,-116,26,15)
    valve=pot.child('roughing',(0,0,-250),AY)
    for u in [43,166]:
        valve.ring((0,0,u),27,17,13,'silver')
        valve.ring((0,0,u),29,26,8,'brushed')
        valve.box((0,-28,u),(24,6,8),'cf',bevel=1)
        _stud(valve,(12,-28,u),4,'ti',AX)
    pot.cyl((0,212,-235),20,35,'steel')
    pot.cyl((0,212,-199),9,39,'cf')
    _handwheel(pot,(0,212,-179),23,16)
    for x in [-46,46]:
        pot.box((x,-41,51),(18,21,26),'steel',bevel=2.1)
        pot.cyl((x,-47,54),8,23,'ti',AX)
        _stud(pot,(x,-41,64),4.25,'gunmetal')
    sh.ring((0,0,724),13.5,10.5,668,'silver',n=64)
    sh.contact('cyl',(0,0,724),(13.5,668))
    _valve(load,170,21,56)
    rod=_slide(load.child('probe',(308,0,0)),'feed',NX,265,'Magnetic probe · deliver plate',mass=.32)
    rod=_slide(rod.child('return'),'return',X,265,'Magnetic probe · withdraw empty',mass=.19)
    rod.cyl((261,0,0),4.3,484,'steel',AX)
    rod.box((16,0,0),(8,6,5),'ti',bevel=.35)
    for side in [-1,1]:
        rod.box((10.52,0,side*1.10),(3,5,1),'foil',bevel=.12)
    rod.ring((504,0,0),28,13.8,69,'anodized',AX)
    for x in (476,532):
        rod.ring((x,0,0),28.6,27.7,10,'dewar',AX)
        for dx in (-2.4,2.4):rod.ring((x+dx,0,0),28.65,28.23,.58,'gunmetal',AX)
    for j in range(20):
        y,z,_=_polar(27.82,j*18)
        rod.cyl((504,y,z),.55,43,'black',AX,n=8)
    rod.contact('cyl',(504,0,0),(28.6,69),AX)
    rotor=root.child('carousel',(43,-133,0)).joint('index',(0,0,-1),0,90,
                        mass=.27,title='Carousel · rod 0 / pincer 90')
    rotor.cyl((0,0,-51),8,81,'steel')
    # The 10 mm pincer head passes right through the used pocket.
    # Standoffs leave a trough underneath the 1 mm flag plane.
    rotor.cyl((0,0,-10.2),54,5,'steel',n=72)
    rotor.ring((0,0,-7.2),22,11,1.1,'ti')
    rotor.cyl((0,0,-6.66),10.9,1.88,'gunmetal')
    _stud(rotor,(0,0,-5.7),3.65,'silver')
    for i in range(6):
        pocket=rotor.child('slot%d'%i,_polar(43,-90+i*60),(0,0,90+i*60))
        _rails(pocket)
        for side in (-1,1):
            pocket.box((side*8.4,0,-4.94),(1.6,13.7,5.52),'steel',bevel=.21)
            pocket.box((side*11.1,0,-6.4),(4.7,12,2.6),'gunmetal',bevel=.36)
            for y in (-3.1,3.1):_stud(pocket,(side*11,y,-5.1),1.16,'silver')
        _stud(rotor,_polar(18,i*60,-6.6),1.7)
        rotor.label(str(i+1),_polar(28,-90+i*60,-7.65),4,5,(0,0,i*60),'#302716')
    flag=rotor.child('distribution',(265,-43,0),(0,0,90))
    _slide(flag,'rod_plate',Y,265,'Plate in rod',follow=('feed',1),mass=.0014)
    move=_slide(flag.child('insertion'),'to_head',Y,133,'Plate in pincer',follow=('seat',1),mass=.0014)
    _plate(move)
    move.site("sample",(1,-1,-1.236))
    handle=_slide(root.child('pincer',(0,-235.5,0)),'reach',Y,92,'Pincer · reach the flag',mass=.14)
    handle=_slide(handle.child('to_stage'),'seat',Y,133,'Pincer · seat plate',mass=.065)
    handle=_slide(handle.child('clear'),'clear',NY,225,'Pincer · withdraw empty',mass=.075)
    _pincer(handle)


def _targets(**values):
    """User units (mm / degrees); tight checkpoints for indexing."""
    return {'lab.'+k: v if isinstance(v,tuple) else (v,.04 if k in ('index','tip_x','tip_y','tip_z') else .12)
            for k,v in values.items()}


def _gate(b,name,why,*options,**conditions):
    b.gate('lab.'+name,[_targets(**d) for d in options] if options else _targets(**conditions),why)


def _ltstm_tasks(b):
    ret={'return':265}
    _gate(b,'valve','Clear the magnetic rod first.',{'feed':0},ret)
    _gate(b,'feed','Open the load lock and align the carousel.',index=0,valve=56,**{'return':0})
    _gate(b,'return','Seat the plate before separating the rod.',feed=265,index=0,valve=56)
    _gate(b,'index','Withdraw the probe, isolate the lock and park the pincer.',
          valve=0,feed=265,reach=0,**ret)
    _gate(b,'shield','Retract the pincer and tip.',dict(reach=0,tip_z=0),dict(clear=225,tip_z=0))
    _gate(b,'reach','Turn to the pincer, open the shields and jaws.',index=90,shield=34,grip=0,seat=0)
    _gate(b,'grip','Grip or release only at a receiver.',
          dict(reach=92,seat=0,clear=0),dict(reach=92,seat=133,clear=0))
    _gate(b,'seat','Grip the flag with the shield open.',index=90,shield=34,grip=5,reach=92,clear=0)
    _gate(b,'clear','Release the plate at the scanner.',grip=0,seat=133,shield=34)
    _gate(b,'tip_z','Seat the plate, withdraw the pincer and close the shield.',seat=133,clear=225,shield=0)
    b.motor('lab.shield')
    b.motor('lab.index')
    to_carousel=[
        ('Open the isolation valve',_targets(valve=56)),
        ('Move the plate to pocket 1 with the magnetic rod',_targets(feed=265)),
        ('Retract the empty rod',_targets(**ret)),
        ('Close the load lock',_targets(valve=0)),
        ('Turn the occupied pocket toward the pincer',_targets(index=90))]
    to_head=[
        ('Select the exchange port',_targets(shield=34)),
        ('Reach the flag with open jaws',_targets(reach=92)),
        ('Close the pincer',_targets(grip=5)),
        ('Slide the plate into the head',_targets(seat=133)),
        ('Release the flag',_targets(grip=0)),
        ('Withdraw from the shielding',_targets(clear=225)),
        ('Set the shields to measurement',_targets(shield=0))]
    align=[('Locate the fiducial',_targets(tip_x=1,tip_y=-1)),
           ('Coarse approach to the standoff',_targets(tip_z=10,tip_x=1,tip_y=-1))]
    start={j:x for _,g in to_carousel for j,(x,tol) in g.items()}
    b.task('load','Load the six-slot carousel','Insert a plate from the fast-entry load lock and isolate it before indexing.',
           to_carousel,view='Rod & carousel',robot=(502,-275,1120))
    b.task('sample','Seat a sample in the STM','Use the pincer to load the downward-facing sample behind the thermal shields.',
           to_head,start=start,view='Plate exchange')
    b.task('transfer','Load lock to coarse approach','Move the same plate through both handoffs, close the shields and position the tip.',
           to_carousel+to_head+align,view='Rod & carousel',robot=(244,-375,1120))


def ltstm(b):
    _materials(b)
    base=b.base()
    _ltstm_bench(base)
    root=base.child('station',(0,0,1120))
    first=len(b.bodies)
    _ltstm_shell(root)
    ids=[t.id for t in b.bodies[first:]]
    shell=ids[:ids.index('lab.bath')]
    shields=_shield(root)
    first=len(b.bodies)
    _ltstm_head(root)
    stage=[t.id for t in b.bodies[first:]]
    _ltstm_loader(root)
    manifold=shell+['lab.root','lab.pipe','lab.pot','lab.roughing','lab.load','lab.bath_cables']
    # Isolate the head without changing the pose of the jaw, plate or tip.
    head=stage+['lab.insertion','lab.clear','lab.upper','lab.lower']
    covers=[t.id for t in b.bodies if t.id not in head]
    b.layer('Installed')
    b.layer('Transfer path',manifold,'Vacuum housing and probe tube hidden. Gate, rod and pincer remain live.')
    b.layer('Cryostat insert',[t.id for t in b.bodies if t.id not in
             stage+ids[len(shell):]+[s.id for s in shields]+['lab.insertion']]+['lab.bath_cables'],
            'Bench and operator hardware hidden. The two shield pairs surround the suspended stage.')
    b.layer('Suspended stage',covers,'Vacuum housing and shields hidden. The sample enters from the front.')
    b.layer('Plate seated',covers,'Sample facing down, coarse tip raised 8 mm.',static=True,pose={
        'lab.feed':265,'lab.return':265,'lab.index':90,'lab.reach':92,
        'lab.seat':133,'lab.clear':225,'lab.tip_x':1,'lab.tip_y':-1,'lab.tip_z':8})
    b.layer('Pincer handoff',manifold+['lab.blade'],'Plate removed from the carousel, entering the open shields.',
            static=True,pose={'lab.feed':265,'lab.return':265,'lab.index':90,'lab.reach':92,
                              'lab.grip':5,'lab.shield':34,'lab.seat':52})
    b.robot=(0,-525,1120)
    b.view("Installation",(1335,-3190,1664),(179,-55,991),layer='Installed')
    b.view("Hand controls",(641,-1065,1500),(173,-208,1111),layer='Installed')
    b.view("Rod & carousel",(335,-526,1463),(154,-137,1113),layer='Transfer path')
    b.view("Plate exchange",(-193,-257,1279),(13,-133,1118),['lab.blade'],layer='Transfer path')
    b.view("Suspended head",(16,-227,1120),(0,0,1120),layer='Suspended stage')
    b.view("Tip & sample",(6,-35,1109),(0,0,1115),layer='Suspended stage')
    b.view("Bath cryostat",(574,-1530,1719),(0,0,1594),layer='Cryostat insert')
    b.view("Underside wiring",(64,-130,945),(0,0,1118),layer='Suspended stage')
    b.view("Chamber section",(880,-403,1569),(47,-109,1120),layer='Installed',section=('-x',50))
    b.view("Shield section",(-41,-228,1140),(0,0,1118),layer='Cryostat insert',section=('y',-8))
    b.view("Loaded scanner",(5,-29,1109),(0,0,1116),layer='Plate seated')
    b.view("Plate in transit",(-67,-160,1171),(0,-87,1118),layer='Pincer handoff')
    _ltstm_tasks(b)
    b.notes=[
        'Six-port entry system; 18 × 15 × 1 mm compatible plate. Table, carriers, strokes and shield angles are estimates from diagrams.',
        'One guided plate, one active carousel pocket. Rod and pincer constrain its path; release is interlocked at each receiver. Jaw force and latch retention are not measured.',
        'Grip the external handles in robot mode. Carousel indexing and shield selection use command inputs instead of reproducing the full multi-axis wobble-stick linkage.',
        'The tip travels 5 × 5 × 10 mm; at full Z the geometric gap at the marker is 29 µm. Vacuum, cooling, evaporation and tunnel current are not simulated.',
        'Spring sleeves, eddy-current fins and cold-shield windows follow the published section drawings. Internal reservoir sizes and wire paths are estimates; springs and cables are visual.',
    ]

def _transfer_plate(t,z):
    # Two pinch cutouts on the upper pickup plate.
    t.box((0,1.8,z),(21.3,16.7,1.6),'ti',hit=True,bevel=.55)
    for side in (-1,1):
        for y in (-4.94,8.52):
            t.box((side*11.89,y,z),(3.38,3.2,1.6),'ti',hit=True,bevel=.65)
        for y in (-3,7):
            t.ring((side*8.5,y,z+.794),1.3,.86,.09,'cf')
            _stud(t,(side*8.5,y,z+.81),.89,'black')


def _flag(t,p,mat):
    t.box((p[0],p[1]+1.4,p[2]),(4.2,2.6,1.),mat,bevel=.12)
    t.ring((p[0],p[1],p[2]),2.08,.88,1,mat)
    t.contact('box',p,(4.2,4.1,1))


def _pin_map():
    for i in range(6):
        for j in range(5):
            yield (i-2.5)*2.62,(j-2)*2.86
    for side in [-1,1]:
        for y in (-2.1,2.1):
            yield side*10,y


def _plug(t,r,z):
    # Hermetic glass plug: 30 signal pins, four isolated pins, two
    # tapered guideposts. The two stations have matching connectors.
    t.ring((0,0,z-1),r+.1,r-1.4,1,'ti')
    t.cyl((0,0,z+.025),13.34,.05,'gunmetal')
    for x,y in _pin_map():
        t.ring((x,y,z+.13),.74,.37,.18,'alumina',n=16)
        t.cyl((x,y,z+1.68),.38,3.27,'spring',n=16)
    for x in (-11.8,11.8):
        t.cyl((x,0,z+1.79),.84,3.5,'silver')
        t.cyl((x,0,z+3.75),.84,.43,'silver',r2=.16)
    for i in range(12):
        _stud(t,_polar(r-2.1,15+i*30,z),1.04,'steel')


def _socket_blocks(t):
    # Head Fig. 3: white ceramic sockets in a scalloped gold frame.
    # Build from ring sleeves and a shallow back to leave room for pins.
    t.ring((0,0,2.6),16.65,13.34,5.2,'foil',n=72)
    for a in (90,270):
        for da in (-36,-18,0,18,36):
            _sector(t,2.6,17.98,1.34,5.2,a+da-6,a+da+6,'foil')
        for da in (-58,58):
            p=_polar(12.54,a+da,3.3)
            _stud(t,p,.68,'ti',(180,0,0))
    for side in (-1,1):
        t.box((side*4.25,0,4.28),(8.08,14.49,1.75),'alumina',bevel=.36)
        t.box((side*10,0,4.35),(2.63,6.7,1.15),'alumina',bevel=.39)
        t.ring((side*11.8,0,2.68),1.43,.88,5,'foil')
        for y in (-8.2,8.2):
            t.box((side*4.3,y,4),(8.1,1.1,1.74),'ti',bevel=.26)
    for x,y in _pin_map():
        t.ring((x,y,2.64),1.21,.68,2.64,'alumina',n=16)
        t.ring((x,y,2.5),.68,.42,1.84,'spring',n=16)


def _modular_frame(head):
    # Open-sided gold cage. A fork fits the groove between z=5.2
    # and 9.2, and the bottom socket fits over the pins on the dock.
    _socket_blocks(head)
    head.cyl((0,0,7.2),11.4,4.05,'foil',hit=True,n=72)
    head.ring((0,0,10.25),17.4,7.7,2.1,'foil',n=72)
    head.contact('cyl',(0,0,2.7),(16.9,4.8))
    head.contact('cyl',(0,0,10.21),(17.36,2.02))
    for a in [90,270]:
        _stud(head,_polar(11.39,a,7.24),.88,'ti',(0,90,a))
    # Smaller, rounded inspection windows in the front and rear belt
    # allow access to the walker without removing the side plates.
    for z in (12.35,27.38):
        head.ring((0,0,z),17.35,12.75,2.1,'ti',n=72)
    for i in range(4):
        a=45+i*90
        _sector(head,20,17.35,2.1,13.85,a-14,a+14,'ti')
        head.contact('box',_polar(16.27,a,20),(2,5,14),(0,0,a))
    for a in (90,270):
        _sector(head,14.72,17.35,2.1,2.73,a-31,a+31,'ti')
        _sector(head,24.82,17.35,2.1,3.22,a-31,a+31,'ti')
        for s in (-1,1):
            head.box((s*1.87,9.13*sin(radians(a)),19.83),(.81,.74,5.68),'alumina',bevel=.08)
        head.box((0,9.89*sin(radians(a)),19.76),(7,.87,6.18),'foil',bevel=.22)
        for x in (-2.84,2.84):
            for h in (-1.93,1.93):
                _stud(head,(x,10.33*sin(radians(a)),19.76+h),.63,'gunmetal',(0,90,a))
    head.ring((0,0,29.45),17.6,13.4,2.04,'foil',n=72)
    for i in range(8):_stud(head,_polar(15.52,i*45,30.47),1.05,'steel')
    head.box((0,-16,26.1),(8.8,1.55,2.3),'steel',bevel=.3)
    _flag(head,(0,-18.58,26.25),'ti')
    for s in (-1,1):
        for y in (-8.5,10):
            head.box((s*12.48,y,40.76),(2.2,2.5,20.8),'foil',hit=True,bevel=.38)
    head.box((0,.75,51.64),(27.2,21.1,2.9),'foil',hit=True,bevel=.55)
    _transfer_plate(head,53.91)
    for s in (-1,1):
        # Holder guides leave a real slot for the sliding sample.
        head.box((s*9.49,0,48.34),(2.82,18.8,3.66),'ti',hit=True,bevel=.25)
        head.box((s*7.65,0,47.02),(1.17,17.6,1),'steel',bevel=.18)
    head.box((0,1.42,49.78),(16,14,.69),'steel',bevel=.16)
    head.box((0,8.7,48),(15,1.34,2.75),'pzt',bevel=.14)
    for i in range(8):
        x=1.33*(i-3.5)
        head.cyl((x,7.72,47.4),.32,1.07,'foil',AY,n=12)
        # Fan out the receiver wiring onto the two rear posts; leave
        # the sample's forward withdrawal and support's side entry free.
        end=(1 if x>0 else -1)*(10.0+.25*(i%4))
        head.cable([(x,9.3,47.4),(x,10.12,47.3),(end*.82,10.27,45),
                    (end,10.36,42),(end,10.2,35),(end,10.27,30.42)],.079,'enamel',6)
    for s in [-1,1]:
        head.box((10.82*s,10.31,36.5),(1.77,.45,1.86),'kapton',bevel=.18)
        for y in (-8.51,10.01):
            head.box((s*12.48,y,30.91),(2.51,2.85,1.06),'foil',bevel=.34)
        for y in (-7,7):
            _stud(head,(s*9.44,y,46.5),.61,'silver',(180,0,0))


def _walls(t,z,w,d,h,mat):
    for s in (-1,1):
        t.box((0,s*d/2,z),(w+1.0,1,h),mat,bevel=.19)
        t.box((s*w/2,0,z),(1,d,h),mat,bevel=.19)
        t.box((s*(w/2+.57),0,z),(.26,d*.9,h-.8),'foil',bevel=.075)
        for y in (-1,1):
            for dz in (-1,1):
                _stud(t,(s*(w/2+.68),.29*d*y,z+.31*h*dz),.67,'black',(0,90*s,0))


def _modular_head(head,active,passive='cold'):
    _modular_frame(head)
    key=head.joints[0]['name'] if head.joints else passive
    x=head.child(key+'_x')
    y=x.child(key+'_y')
    z=y.child(key+'_z')
    if active:
        # The X shell carries Y, which carries the vertical piezo scanner.
        for t,axis,lo,hi,j in [(x,X,-4.,4.,'x'),(y,Y,-2.25,2.25,'y'),(z,Z,0,10.,'z')]:
            _slide(t,'tip_'+j,axis,hi,"Tip · coarse "+j.upper(),mass=.004,lo=lo)
            t.bench.motor(t.key("tip_"+j))
    _walls(x,19.6,13.3,16.5,12,'peek')
    _walls(y,19.5,8.5,8.5,10.7,'ti')
    for s in (-1,1):
        x.box((6.02*s,0,19.6),(.21,12.86,7),'sapphire',bevel=.12)
        for dy in (-2,2):
            y.box((5.61*s,dy,19.5),(.58,1.35,6.6),'alumina',bevel=.08)
        x.box((7.58*s,0,19.6),(.42,9.96,8.73),'spring',bevel=.26)
        for dy in (-3.2,3.2):
            for h in (16.62,22.58):_stud(x,(7.8*s,dy,h),.72,'gunmetal',(0,90*s,0))
    for a in (60,180,300):
        # Coarse Z walker contacts the three flats of the sapphire prism.
        for h in (16.26,22.81):
            y.box(_polar(1.96,a,h),(1.09,1.57,.93),'pzt',(0,0,a),bevel=.09)
    z.cyl((0,0,19.17),2.83,18,'sapphire',n=3)
    z.cyl((0,0,26.7),1.74,6,'pzt')
    z.cyl((0,0,30.11),1.76,.85,'foil')
    z.box((0,0,30.77),(5.13,4.22,.53),'ti',bevel=.12)
    for s in (-1,1):z.box((s*2.18,0,31.99),(.74,4.22,2.15),'steel',bevel=.14)
    tip=z.child('tip_holder' if active else passive+'_tip')
    sample=head.child('sample_holder' if active else passive+'_sample')
    if active:
        _slide(sample,"sample",NY,54,"Sample flag · withdraw",mass=.004)
        _slide(tip,"tip_flag",NY,25,"Tip holder · withdraw",mass=.002)
    tip.box((0,0,31.98),(3.49,4.12,1.76),'ofc',hit=True,bevel=.12)
    tip.box((0,-3.55,32),(1.1,3,1.6),'ofc',hit=True,bevel=.12)
    tip.box((0,-5.6,31.87),(1,1.9,3.4),'ofc',hit=True,bevel=.15)
    tip.cyl((0,0,33.72),.125,1.76,'silver',n=24)
    tip.cyl((0,0,34.7825),.125,.365,'silver',r2=.002,n=24)
    sample.box((0,-1,48.32),(16,16,1.4),'ti',hit=True,bevel=.16)
    sample.box((0,-1,47),(12.1,11.2,1.3),'ofc',bevel=.46)
    sample.box((0,0,46.04),(6.85,7,.64),'sapphire',bevel=.13)
    sample.box((0,0,45.36),(5,5,.72),'black',bevel=.08)
    for i in range(8):
        sample.cyl((1.33*(i-3.5),5.93,47.4),.26,2.68,'foil',AY,n=10)
    for side in (-1,1):_stud(sample,(side*4.5,-3,46.35),.79,'steel',(180,0,0))
    _flag(sample,(0,-10.84,48.27),'steel')
    for s in (-1,1):
        for i in range(4):
            dy=i-1.5
            sample.box((3.04*s,dy,45.694),(.49,.51,.052),'foil',bevel=.018)
            sample.cable([(3.04*s,dy,45.68),(2.75*s,dy,45.1),
                          (2.44*s,dy,44.91),(2.21*s,dy,44.98)],.011,'foil',6)
    _stud(tip,(0,-5.6,33.57),.37,'ti')
    tip.ring((0,0,33.11),.33,.122,.5,'ti')
    if active:
        sample.cyl((1.25,-.7,44.998),.43,.004,'foil')
        tip.site('apex',(0,0,34.965))
        sample.site('target',(1.25,-.7,44.996))


def _brace(root):
    # Tool rest on the same base as the dock. Support the web from
    # below at the parked height, leaving the flag clear for a gripper.
    root.cyl((47,0,-111.6),5.8,3.2,'gunmetal',hit=True)
    root.cyl((47,0,-36.5),2.3,147.8,'ti',hit=True)
    root.box((47,0,38.05),(6.6,4.4,3.0),'anodized',hit=True,bevel=.3)
    root.box((47,0,39.75),(5.8,4.1,.67),'rubber',hit=True,bevel=.1)
    base=_slide(root.child('support',(31,0,0)),'brace',NX,31,'Support · slide onto frame',mass=.005)
    t=_slide(base.child('hooks'),'latch',(0,0,-1),1.1,'Support · lower hooks',mass=.008)
    t.box((16,1,47.5),(2.6,10.4,14.8),'peek',hit=True,bevel=.38)
    t.box((7.1,3.7,39.8),(20,1.94,1.2),'peek',bevel=.3)
    for side in (-1,1):
        t.box((side*3.26,.61,39.8),(1.29,4.4,1.2),'peek',bevel=.14)
        t.box((14.5,1+side*2.7,54.8),(5.38,1.83,1.18),'peek',bevel=.25)
        _stud(t,(17.4,1+side*2.7,50.1),1.,'silver',AX)
    t.box((18.3,1.1,46.2),(2.3,4,1.22),'steel',bevel=.2)
    t.ring((20.75,1.1,46.2),2.02,.8,1.2,'steel')
    t.contact('box',(20.8,1,46.2),(4,4,1.2))


def _desktop(t):
    # A separate, atmospheric workstation. Guided translation approximates
    # parts under continuous tool support, rather than free-floating objects.
    t.box((0,0,-154),(450,350,30),'anodized',hit=True,bevel=4)
    for x in (-201,201):
        for y in (-152,152):
            t.box((x,y,-578),(33,33,824),'brushed',hit=True,bevel=2.5)
            t.cyl((x,y,-995),23,10,'black',hit=True)
    t.box((0,0,-131),(164,144,16),'black',hit=True,bevel=2)
    for x in (-67,67):
        for y in (-58,58):
            _stud(t,(x,y,-123),3.15)
    t.cyl((0,0,-118),54,10,'dewar',hit=True,n=72)
    t.cyl((0,0,-5),25,10,'steel',hit=True,n=72)
    _plug(t,25,0)
    for i in range(3):
        a=90+i*120
        t.cyl(_polar(20,a,-61.5),3.58,103,'silver',hit=True)
        t.cyl(_polar(20,a,-111),5.28,3.5,'gunmetal',n=6)
        _stud(t,_polar(46,a,-112.99),3.06,'ti')
    t.box((135,97,-96),(112,102,84),'brushed',hit=True,bevel=4)
    t.box((135,45.4,-96),(108,2.4,78),'gunmetal',bevel=1)
    t.label('STM   /   PREAMP',(134,44,-72),87,8,FRONT)
    for i,name in enumerate(["TIP","BIAS","AUX"]):
        x=101+33*i
        t.cyl((x,36,-99),6,19,'silver',AY)
        t.cyl((x,25,-99),4.2,12,'black',AY)
        t.label(name,(x,43.99,-114),17,5,FRONT)
        t.cable([(7+i,1-2*i,-10),(19+i,5-5*i,-53),(62+i,-6*i,-91),
                 (x-7,-10-8*i,-103),(x,19,-99)],1.75,'black' if i!=1 else 'cobalt')
    head=_slide(t.child('head'),'dock',Z,28,'Head · lift off connector',mass=.074)
    _modular_head(head,True)
    _brace(t)


def _desktop_tasks(b):
    _gate(b,'dock','Retract the tip, seat both flags and remove the support.',tip_z=0,sample=0,brace=0,tip_flag=0)
    for j in ('tip_x','tip_y'):
        _gate(b,j,'Dock the head and retract the tip.',dock=0,tip_z=0,brace=0)
    _gate(b,'tip_z','Dock and seat the sample for approach, or brace the empty head for exchange.',
          dict(dock=0,sample=0,brace=0,tip_flag=0),
          dict(dock=0,sample=54,brace=31,latch=1.1,tip_flag=0))
    _gate(b,'sample','Dock the head and withdraw the tip and support.',dock=0,tip_z=0,brace=0)
    _gate(b,'brace','Center and retract the tip, clear the sample and raise the hooks.',
          tip_z=0,tip_x=0,tip_y=0,sample=54,latch=0)
    _gate(b,'latch','Insert the support and retract the tip first.',tip_z=0,brace=31)
    _gate(b,'tip_flag','Support the receiver at Z = 7 mm.',latch=1.1,tip_z=7,brace=31)
    b.task('dock','Dock and align the STM head','Seat the 92 g head on the ambient plug, locate the marker and stop at the coarse standoff.',
           [('Seat the connector',_targets(dock=0)),
            ('Move beneath the gold marker',_targets(tip_x=1.25,tip_y=-.7)),
            ('Raise the tip to the standoff',_targets(tip_z=10,tip_x=1.25,tip_y=-.7))],
           start={'lab.dock':28},view='Desktop dock')
    b.task('exchange','Service the tip holder','Brace the scanner while unseating and reseating the tip holder. Refit the sample.',
           [('Pull out the sample flag',_targets(sample=54)),
            ('Slide in the support',_targets(brace=31)),
            ('Lower its hooks onto the frame',_targets(latch=1.1)),
            ('Lift the receiver into the support',_targets(tip_z=7)),
            ('Extract the tip holder',_targets(tip_flag=25)),
            ('Reseat the holder',_targets(tip_flag=0)),
            ('Lower the scanner out of the support',_targets(tip_z=0)),
            ('Raise the hooks',_targets(latch=0)),
            ('Remove the support',_targets(brace=0)),
            ('Seat the sample',_targets(sample=0))],view='Exchange detail')

def _post(t,x,y,z0,h):
    """40 mm T-slot framing with dark inset channels."""
    z=z0+h/2
    t.box((x,y,z),(40,40,h),'brushed',hit=True,bevel=1.4)
    for a in (-1,1):
        t.box((x+20*a,y,z),(.25,5,h-8),'anodized')
        t.box((x,y+20*a,z),(5,.25,h-8),'anodized')


def _rails_xy(t,cx,rx,ry,z,mat='brushed'):
    for side in (-1,1):
        t.box((cx+rx*side,0,z),(40,ry*2+40,40),mat,hit=True,bevel=1)
        t.box((cx,side*ry,z),(rx*2-39.8,40,40),mat,hit=True,bevel=1)
        t.box((cx,side*(ry+20),z),(rx*2-43,.25,5),'black')


def _supports(t):
    for cx,rx,ry in [(0,391,353),(733,274,268)]:
        for x in (cx-rx,cx+rx):
            for y in (-ry,ry):
                t.cyl((x,y,14),32,28,'black',hit=True)
                t.cyl((x,y,46),9.5,39,'steel',hit=True)
                _post(t,x,y,65,1222)
                t.cyl((x,y,1297),24,26,'brass' if cx else 'black')
        for z in (91,1246):_rails_xy(t,cx,rx,ry,z)
    # A two-level isolated table has a genuine opening for the UHV insert.
    for z in (1088,1322):
        for a in (-1,1):
            t.box((733+193*a,0,z),(202,574,26),'blackholes',hit=True,bevel=1.2)
            t.box((733,192*a,z),(184,190,26),'blackholes',hit=True,bevel=1.2)
        for i in range(4):
            x,y,_=_polar(369,i*90+45)
            t.cyl((x+733,y,z+18),20,13,'brass')
            t.cyl((x+733,y,z+27),17,8,'rubber')
    for i in (-1,1):
        t.box((0,i*206,1310),(772,50,52),'brushed',hit=True)
        for x in (-202,202):
            _post(t,x,206*i,1335,107)
    # Main ion pump, electrical controller and cable loops.
    t.cyl((0,0,1303),90,156,'steel',hit=True)
    t.box((0,0,1122),(314,290,231),'brushed',hit=True,bevel=9)
    t.box((0,-146,1120),(233,7,119),'cabinet',bevel=3)
    t.label("ION    /    400 L/s",(0,-150,1123),191,30,FRONT,'#243353')
    t.cable([(117,2,1007),(156,-22,918),(-89,12,837),(-494,-57,909),(-550,-84,752)],6)
    rack=t.child("gauges",(-724,-160,0))
    rack.box((0,0,496),(518,441,854),'black',hit=True,bevel=7)
    for x in (-219,219):
        for y in (-177,177):rack.cyl((x,y,34),32,70,'rubber',hit=True)
    for side in (-1,1):rack.box((side*238,-223,474),(18,18,804),'steel')
    for j,name in enumerate(['CHILLER','HEATER','ION PUMP','VACUUM','TURBO','GAUGE']):
        z=179+j*124
        rack.box((0,-224,z),(455,19,115),'brushed' if j%3!=0 else 'gunmetal',bevel=2.4)
        for x in [-207,206]:
            for dz in (-42,42):_stud(rack,(x,-234,z+dz),4,'steel',FRONT)
        rack.label(name,(-124,-234,z+36),122,14,FRONT,'#15283b')
        rack.box((-75,-235,z-8),(197,7,53),'anodized',bevel=2)
        rack.label(['READY','  300.0   K','ION  ON','UHV','RUN   98 %','  7.0 E-10'][j],
                   (-77,-239.3,z-8),165,28,FRONT,'#56d6cd')
        rack.cyl((103,-246,z),26,24,'anodized',AY)
        rack.cyl((103,-258.6,z),20,1.4,'silver',AY)
        for k in (-20,0,20):
            rack.cyl((168,-236,z+k),6,5,'green' if k==20 else 'plastic',AY)
    for k in range(3):
        t.cable([(-628+22*k,59,691),(-700+8*k,120,962),
                 (-742+8*k,178,1192),(-657,167,1440+k*8)],3.2,'cobalt' if not k else 'rubber')


def _lagging(t):
    # The jacket in the installation photographs is insulated with foil.
    # Long, narrow wrinkles broken by circumferential seams, rather than
    # an even cylindrical highlight. Fixed seed keeps all exports aligned.
    rng=np.random.default_rng(783)
    v,f=[],[]
    n=112
    for j in range(23):
        for i in range(n):
            r=199.8+rng.uniform(-.64,.64)+.56*sin(i*5.1+j*.16)
            v.append(_polar(r,360*(i+rng.uniform(-.33,.33))/n,147+j*31.35))
            if j:
                a,b=(j-1)*n+i,(j-1)*n+(i+1)%n
                f.extend([(a,b,b+n),(a,b+n,a+n)])
    t.mesh(v,f,'silver')
    for h in (149,381,610,829):t.ring((0,0,h),201.2,199.8,9,'steel',n=96)


def _cryostat(base):
    t=base.child('dewar',(733,0,0))
    t.box((0,0,108),(508,455,43),'gunmetal',hit=True,bevel=4)
    t.ring((0,0,489),198,190,720,'dewar',n=72)
    t.contact('cyl',(0,0,490),(199,725))
    for h in (136,843):t.ring((0,0,h),202,189,17,'silver',n=72)
    _flange(t,856,214,71,24,12)
    t.cyl((0,0,125),192,7,'anodized')
    _lagging(t)
    pipe=t.child('dewar_neck')
    pipe.ring((0,0,956),61,26,197,'steel',n=72)
    _bellows(pipe,1011,1151,46,18)
    _flange(pipe,1102,65,34,10,10)
    pipe.ring((0,0,1261),43,26,226,'cf')
    for z in (1170,1271,1359):_flange(pipe,z,59,26,8,8.5)
    for a in [0,180,270]:_port(pipe,'fill'+str(a),a,39,1205,15,34,112,cap=True,n=6)
    _thermal_stack(t)
    # Helium lines turn outboard, passing below the lower optical table.
    tower=base.child('cooling',(1310,0,0))
    tower.box((0,0,511),(430,583,910),'brushed',hit=True,bevel=8)
    for s in [-1,1]:
        tower.box((s*204,0,512),(23,590,922),'gunmetal',bevel=3)
        for y in [-248,248]:tower.cyl((s*182,y,28),27,56,'anodized',hit=True)
    tower.box((0,-293,502),(371,4,842),'cabinet',bevel=1)
    tower.box((0,-299,801),(305,8,113),'anodized',bevel=4)
    tower.label('CRYO   /   He',(0,-303.6,825),218,27,FRONT)
    tower.label('PULSE   TUBE   /   4 K',(0,-303.6,776),186,15,FRONT,'#72d8b3')
    for n in range(18):tower.box((0,-296,244+n*17),(311,5,7),'gunmetal',bevel=2)
    pump=t.child('pulse_tube',(113,0,877))
    pump.cyl((0,0,43),44,97,'red',hit=True)
    for i in (-1,1):
        pump.cyl((31,i*21,61),13,32,'silver',AX)
        t.cable([(156,21*i,938),(271,84*i,1033),(332,143*i,1120),
                 (430,176*i,1164),(499,162*i,986)],11,'red',12)
        t.cyl((499,i*162,979),17,29,'cf')
    for i in range(8):
        # Coaxes run in front of the two supports. Unions below the
        # isolating table and colored bands identify the bias leads.
        x=58-i*16
        h=635+(i%3)*21
        takeoff=_socket(t,(x,-155,869),6)
        t.cable([takeoff,(x,-202,966),(x-55,-282,937),(x-96,-326,h-14),
                 (x-77,-332,h-106),(x-48,-330,h)],2.65)
        t.cyl((x-48,-330,h+12),5.5,24,'cf',n=6)
        for w in (7,17):t.cyl((x-48,-330,h+w),5.8,3,'foil')
        t.cable([(x-48,-330,h+24),(x-48,-330,864),(x-10,-337,1214),
                 (x-12,-329,1353),(x-16,-266,1398),(x-21,-250,1353)],2.85)
        t.cyl((x-48,-330,851),3.24,12,'red' if i<2 else 'kapton')
        t.cyl((x-21,-250,1344),5,18,'anodized')


def _thermal_stack(dewar):
    # Platform Figs. 5–7. Keep nested vessels as separate bodies for
    # inspection. Bore and tube diameters from the paper, axial positions
    # estimated from the field-center drawing.
    jacket=dewar.child('jacket')
    jacket.ring((0,0,390),175,173,464,'brushed')
    jacket.cyl((0,0,157),175,2,'brushed')
    upper=jacket.child('stage_40',(0,0,623))
    _lid(upper,174,8,[(0,0,41.7),(110,0,42)],'foil')
    for x in (90,130):
        jacket.cyl((x,0,745),18,242,'enamel')
        jacket.cyl((x,0,533),12.4,170,'ofc')
        for z in (454,615,632):jacket.ring((x,0,z),18.7,11.8,7,'foil')
    magnet=jacket.child('magnet')
    magnet.ring((0,0,315),137,32.985,220,'cobalt')
    for z in (198,432):magnet.ring((0,0,z),141,32.985,14,'ofc')
    magnet.ring((0,0,444),154,40.6,10,'foil')
    for j in range(12):
        a=15+j*30
        _stud(magnet,_polar(134,a,449),4.3,'silver')
        magnet.cyl(_polar(139,a,319),2,240,'steel')
    outer=jacket.child('exchange')
    outer.ring((0,0,322),32.9,32.4,254,'silver')
    outer.ring((0,0,663),41.42,40.42,429,'silver')
    for z in (531,649,753):_bellows(outer,z,z+36,43.82,9)
    outer.ring((0,0,448),41.42,32.4,2,'silver')
    second=outer.child('secondary')
    second.ring((0,0,645.25),25.42,24.84,898.5,'dewar',n=72)
    second.ring((0,0,316),25.5,25.42,185,'ofc')
    insert=second.child('tube')
    insert.ring((0,0,814),23.9,22.9,1084,'cf',n=72)
    for z in (451,461,592,602,612,622,632,642):
        # Fanned copper strips touch the secondary jacket; the outer
        # fringe stays clear of the vibration-sensitive 40 K insert.
        second.ring((0,0,z),35.6,25.41,.48,'ofc')
        insert.ring((0,0,z),24.84,23.91,6.3,'ofc')
    for z in range(287,363,8):insert.ring((0,0,z),24.82,23.94,2.5,'ofc')
    for i in range(25):
        p=_polar(24.37,240+2.4*i,722.5)
        insert.cyl(p,.32 if i<6 else .17,891,'ofc' if i<6 else 'enamel',n=10)
    t=insert.child('isolator',(0,0,288))
    _plug(t,20.95,0)
    t.cyl((0,0,-4.8),20.95,9.6,'cf',n=72)
    _bellows(t,-37,-10,16.76,27)
    t.ring((0,0,-37.4),23.06,13.4,4.1,'cf')
    for a in range(0,360,60):
        _sector(t,-23,20.89,2.2,24.75,a-18,a+18,'dewar')
        _stud(t,_polar(20.89,a,-16),1.14,'gunmetal',(0,90,a))
    for z in (-12.4,-33.74):t.ring((0,0,z),20.8,19.53,2.08,'ti')
    t.cyl((0,0,-31),.86,43,'steel')
    t.cyl((0,0,-51),5.6,1.23,'silver')
    t.cyl((0,0,-84),24.1,2.24,'cf')
    t.ring((0,0,-70),20.4,9.3,1.83,'alumina')
    t.box((0,0,-69.75),(12,12,26.23),'brushed',bevel=.56)
    t.cyl((0,0,-55.12),7,2.7,'cf')
    for i in range(4):
        a=i*90
        _line(t,_polar(20.81,a,-83),_polar(20.81,a,-39),1.24,'ti')
        for h in (-75,-49):t.cyl(_polar(20.81,a,h),1.29,4.6,'kapton')
        # Leaf-spring attachment on the isolator beam.
        _line(t,_polar(1,a,-46),_polar(13,a,-46),.36,'silver')
        t.box(_polar(13,a,-42),(4,3,11),'ti',(0,0,a),bevel=.5)
        for k in range(7):
            t.ring(_polar(k*.91+4,a,-46),1.17,.9,.26,'cf',(0,90,a),n=16)
    for i in range(28):
        a=360*(i+.5)/28
        t.cyl(_polar(17.3,a,-69.05),.43,9.23,'foil',n=12)
        t.ring(_polar(17.3,a,-68.81),1.04,.43,.57,'spring',n=16)
        if i%2:
            t.cable([_polar(13.4,a-26,-38),_polar(14.4,a-27,-56),
                     _polar(17.28,a,-64.7)],.079,'enamel',6)


def _baffles(t,length):
    """Removable radiation shield, compressed or hanging on its guides."""
    t.cyl((0,0,2.6),17.4,5.2,'foil')
    t.cyl((0,0,7.22),11.34,4.06,'foil')
    t.cyl((0,0,12.58),17.4,6.58,'ofc')
    for j in range(4):
        z=16+(j+1)*(length-21)/5
        t.cyl((0,0,z),18,1.4,'ofc')
        # Kerfs around the two vertical rails in the 45.8 mm insert.
        for start in (9,189):
            _sector(t,z,22.78,4.96,.083,start,start+162,'kapton')
        for a in (45,135,225,315):_stud(t,_polar(15.4,a,z+.69),.6,'gunmetal')
    for a in (45,135,225,315):t.cyl(_polar(15.4,a,(16+length-5)*.5),.33,length-20,'ti',n=8)
    for x in (-5.7,5.7):t.cyl((x,0,26),.78,22.16,'cf')
    t.cyl((0,0,length-4.3),18,1.5,'ofc')
    t.cyl((0,0,length-1.98),7.23,3.9,'steel')


def _drop_tool(t,anchor):
    t.cyl((0,0,12),17.46,24,'dewar')
    t.cyl((0,0,22.68),17.94,2.65,'cf')
    for side in (-1,1):
        _stud(t,(side*13,.5,24),1.26,'gunmetal')
        _line(t,(side*4,0,24),(side*4,0,anchor),.49,'spring')
        t.box((side*12,0,-4.4),(4.3,14.18,9.11),'brushed',bevel=.77)
    t.box((0,0,-2.57),(18.12,22.75,5.42),'ti',bevel=.57)
    t.ring((0,0,-7.25),9.14,7.33,4.26,'cf')


def _field_pose(b,base):
    """Alternative inspection state, baffles hung and the transfer puck
    on the field-center plug. Not a second puck in the live mechanism."""
    first=len(b.bodies)
    head=base.child('field_head',(733,0,288))
    _modular_head(head,False,'field')
    _baffles(base.child('hanging',(733,0,469)),116)
    _drop_tool(base.child('lowered',(733,0,590.4)),1015.6)
    for p in b.bodies[first:]:
        p.hit.clear()
    return [p.id for p in b.bodies[first:]]


def _vertical_drive(t,z,height,r):
    t.cyl((0,0,z+height*.425),r*.91,height*.85,'dewar',hit=True)
    for frac in (0.06,.39,.76):
        h=z+frac*height
        t.cyl((0,0,h),r+7,7,'cf')
        t.cyl((0,0,h-4.5),r+6,2,'gunmetal')
        for a in range(15,360,60):
            _stud(t,_polar(r+2.5,a,h+3.5),2.76,'steel')
    t.cyl((0,0,z+.696*height),r*.98,.308*height,'gunmetal')
    for i in range(28):
        t.box(_polar(.984*r,360*i/28,z+.648*height),
              (r*.048,2,.168*height),'black',(0,0,360*i/28),bevel=.5)
    t.box((0,0,z+height),(1.61*r,1.61*r,.32*height),'black',hit=True,bevel=3)
    t.box((0,0,z+height*1.16),(1.62*r,1.62*r,5),'aluminum',bevel=1)
    _plate_bolts(t,.62*r,.62*r,z+height*1.16+2.51,2.64,'steel')


def _rtta_shell(root):
    t=root.child('rtta_shell')
    ports=[(i*45,59) for i in range(8)]
    _shell(t,325,150,ports,ellipsoid=True)
    _flange(t,148,99,47,12,11)
    _flange(t,-146,98,58,12,11)
    for a,r in ports:
        open_arm=a in (0,90,180,315)
        port=_port(t,'spoke'+str(a),a,295,0,58,78,368,window=not open_arm,n=12,thick=12)
        if open_arm:
            far={0:582,90:491,180:491,315:453}[a]
            port.ring((0,0,(368+far)/2),61,58,far-368,'dewar',n=72)
            port.contact('cyl',(0,0,(368+far)/2),(61,far-368))
            if a!=315:
                port.box((0,0,399),(169,144,44),'ti',hit=True,bevel=4)
                # Fixed closed gate serves a satellite outside the active leg.
                port.box((0,120,399),(163,153,35),'gunmetal',bevel=4)
                port.cyl((0,229,399),9,77,'silver',AY,True)
                port.cyl((0,266,399),34,31,'anodized',AY,True)
            if a==0:_bellows(port,453,507,68,11)
            _flange(port,far-26,77,58,12,10)
        sky=t.child('crown'+str(a),_polar(212,a,0))
        sky.cyl((0,0,132),30,67,'cf',hit=True)
        _flange(sky,162,49,29,8,8,cap=True)
        sky.cyl((0,0,170.33),28,.15,'jacket')
        if a in (45,135,180):
            # Service transducers above the rear half of the manifold.
            sky.cyl((0,0,191.4),13.4,43,'cf')
            _flange(sky,214,24.9,12,6,6,cap=True)
            sky.cyl((0,0,246),16.7,49,'steel',hit=True)
            sky.box((0,0,276),(38,38,39),'cobalt' if a==135 else 'gunmetal',bevel=1.8)
            sky.label('ION' if a==135 else 'HV',(0,-19.15,275),23,9,FRONT)
            p=_socket(sky,(0,19,271),4.8,AY)
            dx=51 if a==45 else -80
            by=353-sky.rec['pos'][1]
            sky.cable([p,(dx,85,312),(dx+26,.75*by,274),
                       (dx+5,by+54,81),(dx+30,by+18,-168),(dx+30,by,-236)],2.4)
            sky.cyl((dx+30,by,-242.1),5,14,'steel')
    t.box((-113,-268,67),(99,5,20),'white',(0,0,-23),bevel=.7)
    t.label('UHV   /   TRANSFER',(-114,-271,67),94,11,(90,0,-23),'#243c63')
    _vertical_drive(t,169,333,41)
    _flange(t,280,90,35,12,12)
    t.box((-49,0,293),(114,69,14),'cf',bevel=3)
    drive=t.child('drive_b',(-78,0,0))
    _vertical_drive(drive,298,116,27)
    for a in (30,150,210,330):
        t.cyl(_polar(61,a,215),4.28,109,'ti')
        t.cyl(_polar(61,a,189),6.28,12,'gunmetal',n=6)
    t.cyl((0,0,227),42.4,22,'ti')
    for j in range(32):
        a=j*360/32
        t.box(_polar(42.37,a,222),( .32,.55,5 if j%4 else 9),'black',(0,0,a))
    t.label('AZIMUTH',(-78,-22,416),34,6,FRONT)
    t.label('LINEAR',(0,-33.5,495),43,9,FRONT)
    t.cable([(-24,0,510),(-127,-7,572),(-224,-17,524),(-352,21,199),
             (-422,83,146),(-621,173,69)],5,'pzt')
    t.cable([(-81,7,392),(-79,83,490),(-30,103,450),(11,122,263),
             (108,196,243),(208,319,44),(242,336,-383)],3.7)
    return t

def _wobble_base(p,z):
    p.cyl((0,0,z),20,24,'black')
    p.cyl((0,0,z+38),12,58,'steel')
    p.cyl((0,0,z+168),6.25,269,'silver',hit=True)
    p.cyl((0,0,z+266),15.2,71,'black',hit=True)
    p.cyl((0,0,z+255),15.7,26,'brushed')
    p.cyl((0,0,z+223),18,11,'anodized')
    p.cyl((0,0,z+303),12,4,'silver')


def _satellites(root):
    prep=root.child("prep",(-642,0,0))
    _shell(prep,160,160,[(0,59),(-50,36),(-90,28),(-129,50),(180,17),(135,37),(90,41)],ellipsoid=True)
    _port(prep,'prep_front',-129,140,0,49,72,205,window=True,n=12)
    _port(prep,'prep_window',135,148,0,35,56,181,window=True)
    stage=_port(prep,'heater',-90,145,0,27,47,207)
    _bellows(stage,211,339,29,21)
    stage.box((0,0,357),(143,141,54),'brushed',hit=True,bevel=5)
    for x in (-56,56):
        for y in (-50,50):
            stage.cyl((x,y,290),6,145,'silver')
            _stud(stage,(x,y,384),6,'black')
    _vertical_drive(stage,382,151,36)
    for i in [0,90]:
        gear=stage.child("knob"+str(i),(0,0,353),(0,90,i))
        gear.cyl((0,0,101),8,52,'silver')
        _handwheel(gear,(0,0,127),25,27)
    beam=_port(prep,'ion',-50,143,0,34,54,189)
    beam.cyl((0,0,244),24,91,'cf',hit=True)
    beam.cyl((0,0,308),35,47,'anodized',hit=True)
    source=_port(prep,'rga',45,147,0,14,33,203,el=53)
    source.cyl((0,0,298),19,170,'silver')
    source.box((0,0,440),(109,82,200),'gunmetal',hit=True,bevel=6)
    for j in range(12):source.box((0,-41.3,416+j*7),(78,1,2.3),'black')
    _flange(prep,160,82,46,12)
    prep.cyl((0,0,275),62,213,'cf',hit=True)
    for i in range(13):prep.cyl((0,0,191+i*10),63.6,2.15,'gunmetal')
    prep.cyl((0,0,330),62.5,18,'red')
    prep.box((0,0,385),(119,112,47),'brushed',bevel=4)
    for dx,dy in [(51,44),(-51,44),(-51,-44),(51,-44)]:
        _stud(prep,(dx,dy,408.5),3.28,'gunmetal')
    for s in (-1,1):
        prep.cyl((s*85,0,288),16,56,'steel',AX)
        prep.cyl((s*104,0,288),17.5,43,'cobalt',AX)
        prep.cyl((s*126,0,288),14,3,'black',AX)
    for i in range(3):
        x=-37+i*33
        p=_socket(prep,(x,-56,384),6,FRONT)
        prep.cable([p,(x,-106,366),(-144,-132-i*9,222),
                    (-228,-146-i*9,110),(-235,-287,-128-i*16),
                    (-205,-301,-366-i*9),(-225+i*26,-260,-572)],3.06,'rubber')
        prep.cyl((-225+i*26,-260,-582),7.5,21,'cf')
    _flange(prep,-155,66,26)
    _vertical_drive(prep.child('prep_lift',O,(180,0,0)),164,203,30)
    _wobble_base(_port(prep,'prep_stick',180,149,0,16,35,186),204)
    p=_port(prep,'prep_back',90,145,0,40,57,180)
    p.cyl((0,0,251),42,130,'cf',hit=True)
    p.box((0,0,315),(98,89,53),'cobalt',hit=True,bevel=5)
    prep.cable([(15,5,391),(97,10,468),(120,170,355),(15,326,22)],5,'black')
    prep.cable([(27,-362,16),(92,-371,-79),(47,-375,-414),(-106,-212,-597)],6)
    lock=root.child("loadlock",(0,551,0))
    _shell(lock,83,103,[(-90,59),(180,54),(0,21)])
    _flange(lock,104,91,44,12,10,window=True)
    _flange(lock,-104,91,43,12,10)
    _vertical_drive(lock.child('loadlift',O,(180,0,0)),105,256,34)
    hatch=_port(lock,'fast_entry',180,60,0,52,80,130,window=True,n=12)
    _handwheel(hatch,(-70,0,152),16,28)
    hatch.ring((0,0,141.7),63.1,50,3.6,'steel',n=72)
    for y in (-13,13):hatch.box((73,y,131.5),(21,20,26),'brushed',bevel=4.2)
    hatch.cyl((79,0,131),5.28,58,'cf',AY)
    for i in range(6):_stud(hatch,_polar(58,30+i*60,143.53),2.47,'gunmetal')
    hatch.label('FAST   /   ENTRY',(56,0,143.55),30,5,(0,0,90),'#26394c')
    _port(lock,'pumpline',0,74,0,20,38,109,cap=True)
    lock.cable([(108,0,0),(204,0,0),(267,2,-79),(227,-50,-408),(288,-208,-709)],15,'gunmetal')
    hub=root.child('hub',(733,0,0))
    _shell(hub,160,160,[(180,59),(-90,59),(0,39),(90,31)],ellipsoid=True)
    _flange(hub,-157,63,25,10)
    _flange(hub,157,61,25,10)
    _port(hub,'hub_front',-90,141,0,57,80,201,n=12,window=True)
    _port(hub,'hub_side',0,145,0,38,57,193,window=True)
    drive=_port(hub,'drum',90,141,0,24,41,213)
    _vertical_drive(drive,223,106,25)
    for side in (-1,1):
        x=side*88
        hub.cyl((x,-9,154),14,66,'cf')
        plug=hub.child('topcap'+str(side),(x,-9,0))
        _flange(plug,191,30,14,6,6,cap=True)
        plug.cyl((0,0,209),14,24,'black')
        _socket(plug,(0,0,221),6,ceramic=True)
    _vertical_drive(hub,165,192,28)
    hub.cable([(7,6,340),(90,-11,414),(119,-90,257),(153,-122,-32),
               (106,-253,-160),(8,-278,-176)],3.3)
    inner=root.child("hoist",(733,0,0))
    for s in (-1,1):
        inner.cyl((s*19.4,0,-557),1.18,1335,'silver')
        inner.cyl((s*19.4,0,113),3,12,'ti')
        inner.box((s*16,20,108),(4.9,55,56),'brushed',bevel=3.)
        inner.cyl((s*4,20,91),19.5,7.36,'gunmetal',AX)
        for x in (-1,1):inner.cyl((s*4+x*3.27,20,91),21.6,.94,'cf',AX)
        _stud(inner,(s*18.46,20,91),4.3,'gunmetal',(0,90*s,0))
        inner.cable([(s*4,0,91),(s*4,5.9,105),(s*4,20,111),
                     (s*4,68,105),(s*4,99,51),(s*4,102,5)],.49,'spring',8)
    inner.cyl((0,20,91),6,37,'cf',AX)
    inner.box((0,9,138),(43,37,6),'steel',bevel=.51)
    inner.cyl((0,0,153.5),19,25,'steel')
    inner.cyl((0,102,5),19.4,65,'gunmetal',AY)
    _drop_tool(inner.child('parked_tool',(0,0,3)),88)
    inner.ring((0,0,-44),76,21,4,'brushed')
    for i in range(8):_stud(inner,_polar(66,i*45+22.5,-42),2.35,'gunmetal')
    _baffles(inner.child('collapsed',(-48,0,-42)),41)
    for i in range(2):
        _shuttle(inner.child('tool'+str(i),_polar(54,68*i-5,-42)),i)
    return hub


def _rt_shell(t):
    shell=t.child('rt_shell')
    _shell(shell,148,148,[(180,59),(0,17),(-54,48),(-111,41),(67,48)],ellipsoid=True)
    _flange(shell,148,85,60,12,11,window=True)
    _flange(shell,-146,68,36,10)
    for a,rr in [(-54,47),(-111,40),(67,47)]:
        _port(shell,'rt'+str(a),a,133,0,rr,rr+20,176,window=True,n=10)
    p=_port(shell,'rt_stick',0,141,0,17,35,173)
    _wobble_base(p,184)
    _line(shell,(175,0,0),(90,0,0),3,'silver')
    shell.box((82,0,0),(17,6,4),'foil',bevel=.6)
    # Long-working-distance alignment optics under the side window.
    port=_port(shell,'scope',-83,142,0,20,36,173,el=-35)
    port.cyl((0,0,256),26,130,'anodized',hit=True)
    for j in range(10):port.cyl((0,0,253+4*j),27.2,1.7,'black')
    port.cyl((0,0,204),26.4,5,'foil')
    port.box((0,0,336),(62,59,49),'white',hit=True,bevel=4)
    port.cyl((0,0,364),18,11,'black')
    shell.cable([(37,-264,-215),(53,-307,-297),(71,-229,-518),(39,-94,-487)],4)
    # Sleeve and moving lift collar outside the lower flange.
    _bellows(shell,-213,-156,25,11)
    for x in (-32,32):shell.cyl((x,0,-244),4,185,'silver')
    shell.ring((0,0,-332),41,27,11,'steel')
    return shell


def _shuttle(t,variant):
    """Storage pucks on the warm and vertical transfer carousels."""
    t.cyl((0,0,2.6),17.4,5.2,'cf')
    t.cyl((0,0,7.2),11.38,4,'foil')
    t.cyl((0,0,11.03),17.4,3.66,'cf')
    for a in (45,135,225,315):_stud(t,_polar(15.16,a,12.86),.87,'gunmetal')
    if variant==0:
        for x in (-10.65,10.65):
            t.box((x,0,23.03),(4.8,13.65,20.4),'brushed',bevel=.48)
            for k in (16,21,26,31):
                t.box((x*.72,0,k),(1.57,12.65,2.4),'spring',bevel=.13)
        for k in [18,28]:
            t.box((0,0,k),(16,14,1.55),'steel',bevel=.18)
            _flag(t,(0,-9,k),'ti')
            t.box((0,0,k+.94),(4.64,4.64,.32),'gunmetal')
    else:
        t.box((0,0,20.45),(21.65,6.32,15.35),'ti',bevel=.44)
        for i in range(3):
            x=(i-1)*6.28
            t.box((x,0,28.61),(4.23,5.2,2.63),'ofc',bevel=.22)
            t.box((x,-3.22,28.44),(1.09,1.6,2.56),'ofc',bevel=.16)
            t.cyl((x,0,31.08),.173,2.81,'silver',n=12)
            _stud(t,(x,-3.16,24.19),1.02,'steel',FRONT)


def _radial(root,rt):
    b=root.bench
    # The room-temperature leg is 594 mm center-to-center. The active
    # landing pad is 42 mm inboard. A loaded fork parks at radius 130.
    lift=_slide(rt.child("carriage"),"lift",Z,49.8,'Carousel · raise pad',mass=.6)
    tray=_slide(lift.child("settle"),"settle",Z,1,'Carousel · lift head free',mass=.28)
    tray.cyl((0,0,-61),61,6,'brushed',n=72)
    tray.cyl((0,0,-175),9,223,'silver')
    tray.ring((0,0,-286),27,9,17,'steel')
    tray.cyl((0,0,-351),19,131,'steel')
    _handwheel(tray,(0,0,-416),32,33)
    tray.cyl((-42,0,-58.01),18.8,.05,'ti')
    for j in (45,135,225,315):
        _stud(tray,_polar(34,j,-58),1.81,'gunmetal')
        tray.cyl(_polar(58,j,-57.97),1.95,.16,'anodized')
    tray.cyl((0,0,-57.9),7.1,.24,'black')
    _stud(tray,(0,0,-57.73),4.56,'cf')
    for j in (0,90,270):
        tool=tray.child("rt_fixture%d"%j,_polar(40,j,-58))
        _shuttle(tool,j==90)
    yaw=root.child("rtta").joint("arm",Z,-180,180,title="Transfer fork · azimuth",mass=2)
    yaw.cyl((0,0,94),34,126,'cf')
    yaw.ring((0,0,33),51,30,10,'gunmetal')
    for h in (36,49,54):yaw.ring((0,0,h),42,33.9,2.73,'cf')
    for i in range(40):yaw.box(_polar(42,9*i,54),(1.04,2.67,1.83),'ti',(0,0,9*i))
    for i in range(16):_stud(yaw,_polar(46.85,i*22.5,38),1.79,'silver')
    yaw.box((-4,0,23),(210,40,13),'ti',bevel=2.5)
    # Both rail stages retract after handoff; the deposited head remains.
    half=_slide(yaw.child("half"),"half",X,211,"Stage 1",mass=.13,follow=("extend",.5))
    half=_slide(half.child("back"),"back",NX,211,"Return 1",mass=.09,follow=("retract",.5))
    carry=_slide(yaw.child("carry"),"extend",X,422,'Transfer fork · deliver head',mass=.27)
    fork=_slide(carry.child("empty"),"retract",NX,422,'Transfer fork · withdraw empty',mass=.17)
    for t,width,z0 in [(half,37,11),(fork,32,2.7)]:
        t.box((-29,0,z0),(256,width,7.75),'steel',bevel=.75)
        for side in (-1,1):
            t.box((-31,width*side*.48,z0),(237,1.8,5.4),'gunmetal',bevel=.18)
            t.box((-29,width*side*.506,z0),(223,1.22,1.42),'silver',bevel=.29)
            for dx in (-142,-98,18,83):
                _stud(t,(dx,width*side*.522,z0),1.63,'cf',FRONT if side<0 else AY)
        for x in (-131,85):
            t.cyl((x,0,z0+3.88),6.94,.018,'gunmetal')
            t.cyl((x,0,z0+3.93),5.25,.12,'silver')
            t.cyl((x,0,z0+4.00),1.78,.06,'black',n=6)
    fork.box((103,0,0),(9,35,2),'steel',bevel=.5)
    for s in (-1,1):fork.box((124,s*14.33,0),(36,4.6,2),'steel',bevel=.44)
    head=_slide(carry.child('sealed_head',(130,0,-8.2)),'pickup',Z,1,'Puck',mass=.092,follow=('settle',1))
    _modular_head(head,False)
    for name in ['arm','extend','retract']:b.motor('lab.'+name)
    _gate(b,'arm','Park the loaded fork at the center.',extend=0)
    _gate(b,'extend','Face the warm station (−45°) and lower its tray.',
          arm=(-45,.04),lift=0,retract=0)
    _gate(b,'lift','Extend the loaded fork over the landing pad.',
          extend=422,settle=(0,.015),retract=0)
    _gate(b,'settle','Raise the carousel into contact with the puck.',
          lift=(49.8,.025),retract=0)
    _gate(b,'retract','Lift the puck clear of the fork tines.',settle=(1,.03))
    b.task('deliver','Hand off the UHV head','Turn the loaded fork toward the warm chamber and lift its carousel to accept the puck.',
         [('Face the warm station',_targets(arm=(-45,.032))),
          ('Extend the fork',_targets(extend=422)),
          ('Bring the carousel up under the head',_targets(lift=(49.8,.02))),
          ('Lift the puck off the tines',_targets(settle=(1,.025))),
          ('Retract the empty fork',_targets(retract=422))],
         view='Radial transfer',robot=(420,-545,1130))


def modular(b):
    _materials(b)
    base=b.base()
    _supports(base)
    _cryostat(base)
    root=base.child('vacuum',(0,0,1515))
    hub=_satellites(root)
    rt=root.child('warm',_polar(594,-45),(0,0,-45))
    skins=len(b.bodies)
    _rtta_shell(root)
    _rt_shell(rt)
    cut=[s.id for s in b.bodies[skins:]]
    bench=len(b.bodies)
    _desktop(base.child('desktop',(-324,-642,1000)))
    desk=[p.id for p in b.bodies[bench:]]
    _desktop_tasks(b)
    _radial(root,rt)
    field=_field_pose(b,base)
    def only(names):
        return [p.id for p in b.bodies if p.id not in names]
    hub_shell=[hub.id]+[x.id for x in b.bodies if x.parent==hub]
    deployed=['lab.parked_tool','lab.collapsed','lab.sealed_head',
              'lab.pickup_x','lab.pickup_y','lab.pickup_z','lab.cold_tip','lab.cold_sample']
    inner=field+['lab.isolator','lab.hoist','lab.tool0','lab.tool1']
    b.layer('Installed',field)
    b.layer('Transfer path',field+cut,'Central chamber and warm-receiver shell hidden.')
    b.layer('Vertical hub',field+hub_shell,'Hub enclosure hidden. The baffle stack is parked on the carousel.')
    b.layer('Desktop dock',only(desk),'Ambient connector and guided head, with the installation hidden.')
    b.layer('Head landed',field+cut,'Vacuum head delivered to the warm chamber with the fork parked.',
            static=True,pose={'lab.arm':-45,'lab.extend':422,'lab.lift':49.8,'lab.settle':1,'lab.retract':422})
    b.layer('Fork extended',field+cut,'Head on the extended fork, just above the landing pad.',
            static=True,pose={'lab.arm':-45,'lab.extend':422,'lab.lift':38.})
    b.layer('Cold configuration',deployed,'Head seated inside the magnet. The 116 mm baffles hang above it.',static=True)
    b.layer('Cold insert',only(inner),'Insert walls and magnet hidden, with the head on the field-center connector.',
            static=True)
    b.layer('Undocked',only(desk),'Head lifted above the 34-pin connector.',static=True,pose={'lab.dock':28})
    b.layer('Support engaged',only(desk),'Tip holder partly withdrawn, with the scanner braced.',
            static=True,pose={'lab.sample':54,'lab.brace':31,'lab.latch':1.1,'lab.tip_z':7,'lab.tip_flag':8})
    b.robot=(-324,-680,1036)
    b.view('Installation',(1557,-3035,2011),(198,-63,1076),layer='Installed')
    b.view('Chambers',(-427,-1825,2287),(35,-44,1512),layer='Installed')
    b.view('Desktop dock',(-399,-774,1075),(-323,-642,1038),layer='Desktop dock')
    b.view('Exchange detail',(-391,-767,1097),(-307,-662,1039),layer='Desktop dock')
    b.view('Scanner',(-316,-682,1032),(-324,-643,1039),layer='Desktop dock')
    b.view('Radial transfer',(-239,-628,2368),(183,-194,1515),layer='Transfer path')
    b.view('Carousel',(278,-580,1611),(401,-399,1511),layer='Transfer path')
    b.view('Vertical hub',(822,-346,1631),(736,0,1552),layer='Vertical hub')
    b.view('Warm handoff',(286,-555,1631),(405,-417,1532),layer='Head landed')
    b.view('Cryostat section',(781,-1495,649),(733,0,585),layer='Cold configuration',section=('y',0))
    b.view('Chamber section',(84,-248,3079),(21,0,1515),layer='Installed',section=('-z',1558))
    b.view('Field-center connector',(618,-209,285),(733,0,272),layer='Cold insert')
    b.view('Hanging baffles',(857,-216,652),(733,0,541),layer='Cold insert')
    b.view('Magnet section',(648,-470,357),(733,0,314),layer='Cold configuration',section=('y',-4))
    b.view('Plug & socket',(-371,-763,1105),(-324,-642,1043),layer='Undocked')
    b.view('Walker section',(-324,-702,1041),(-324,-642,1027),layer='Desktop dock',section=('y',-642))
    b.view('Chamber windows',(-795,-1160,1896),(66,-35,1525),layer='Installed')
    b.view('Quick-connect head',(-358,-732,1041),(-324,-642,1027),layer='Desktop dock')
    b.view('Head on fork',(222,-501,1586),(386,-395,1528),layer='Fork extended')
    b.view('Braced scanner',(-294,-709,1035),(-321,-644,1041),['lab.sample_holder'],layer='Support engaged')
    b.notes=[
        '4 K / 9 T installation with a modified closed-cycle cryostat. Two copies of the plug-in head illustrate distinct desktop and UHV stations.',
        'Desktop dimensions: 36 mm envelope, 55.5 mm high, 92 g. Flags, head and scanner support use guided motions. Grip on their exposed handles; pins and springs have no calibrated retention force.',
        'Coarse tip travel is 8 × 4.5 × 10 mm. At the marker the final geometric gap is 31 µm; fine piezo approach and tunneling are not simulated.',
        'The fork is limited to the 422 mm warm-station leg in this model. The hardware has a 760 mm rated stroke. Lift the modeled collar directly through 49.8 + 1 mm instead of turning the leadscrew.',
        'Chamber shells have outer contact envelopes. Vacuum, cryogenics, satellite tools and gauges illustrate the installation; only the warm-station handoff is active in vacuum.',
        'Cold inspection views show a 65.97 mm magnet bore, a 45.8 mm inner insert, field-center isolator and deployed baffles. Heights and spring hardware are estimated. Vertical descent of the head is not simulated.',
    ]
