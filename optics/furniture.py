"""Optical bench, isolation, cage, shields and inter-bench leads. Units mm."""
from math import sin,cos,pi
from bench import O


def screws(b,p,r,rot=O):
    b.cyl(p,r,1.5,"silver",rot,n=16)
    b.cyl(p,.47*r,1.58,"black",rot,n=6)


def table(b,c):
    w,d=c["w"],c["d"]
    b.box((0,0,-140),(w-2,d-2,267),"anodized",bevel=9)
    b.box((0,0,-3.25),(w,d,6.5),"holes",bevel=1)
    b.box((0,0,-278),(w,d,9),"aluminum",bevel=3)
    # A dropped card can travel more than half the top skin in one step.
    # Use one solid slab so contact always pushes it out of the tabletop.
    if b.bench.id=='montana':
        from assembly import tapped_surface
        tapped_surface(b,w,d)
    else:b.contact("box",(0,0,-141.25),(w,d,282.5))
    for j in [-1,1]:
        for i in [-1,0,1]:
            x=.395*w*i;y=.355*d*j
            z=-900
            for r,h,m in [(136,14,'steel'),(128,496,'black'),(130,33,'anodized'),
                          (87,41,'rubber'),(122,24,'black'),(139,9.5,'silver')]:
                b.cyl((x,y,z+h/2),r,h,m,hit=True,n=48)
                z+=h
            for dz in [-.5,6.5,13.5,20.5]:
                b.cyl((x,y,dz-348),96,5,'plastic')
            b.label("I S O L A T O R",(x,y-128,-590),85,11,(90,0,0))
        y=j*d/2
        for i in range(1,15):
            x=-w/2+i*w/15
            for z in [-23,-259]:screws(b,(x,y,z),3.6,(90,0,0))
        for sign in [-1,1]:
            b.box((sign*(w/2-30),y,-140),(59,7,269),'rubber',bevel=2.8)
        b.label("THORLABS",(0,y,-106),232,39,(90,0,0 if j<0 else 180),bg="#b21d2d")
        b.label("OPTICAL TABLE    •    M6    /    25 mm",(0,y,-154),222,11,(90,0,0 if j<0 else 180))


def board(b,c):
    # Four pieces forming one continuous skin with a true opening through
    # the objective tower, not a dark dot or an invisible physics wall.
    for x1,y1,x2,y2 in [(-400,-325,25,325),(125,-325,400,325),
                          (25,-325,125,105),(25,205,125,325)]:
        b.box(((x1+x2)/2,(y1+y2)/2,-12.5),(x2-x1,y2-y1,25),"blackholes",hit=True)
    for x in [-380,380]:
        for y in [-301,0,301]:screws(b,(x,y,.22),5)
    b.label("attoDRY2100     /     "+("FREE SPACE" if c["cage"] else "FIBER COUPLED"),
            (0,-325.1,-12.5),136,8,(90,0,0))
    if c['cage']:
        for y in [-15,15]:
            for z in [-15,15]:
                b.cyl((2.5,-263+y,125+z),3,218,'steel',(0,90,0),n=16,hit=True)


def pole(b,c):
    L=c["length"]
    b.cyl((0,0,L/2),12.7,L,"steel",n=44,hit=True)
    b.cyl((0,0,17),21,34,"anodized",hit=True)
    b.box((0,0,4),(90,72,8),"black",hit=True,bevel=3)
    b.cyl((0,0,L+.1),3,.2,"black",n=12)
    dx,dy=c["grid"]
    # Through the two ends of the plate; avoid the pole socket.
    for sx in [-1,1]:
        for sy in [-1,1]:
            x,y=25*sx+dx,25*sy+dy
            if x*x+y*y>27**2 and abs(y)<30.9:screws(b,(x,y,8.2),5)


def tube(b,c):
    for y in [-41,41]:
        b.ring((0,y,0),22,19,168,'black',(0,90,0),hit=True,n=56)
        for x in [-75,75]:
            b.ring((x,y,0),24,22,18,'anodized',(0,90,0))
    b.box((-63,0,-31),(21,134,15),'black',hit=True,bevel=1)
    b.cyl((-63,0,-280),13,485,"steel",hit=True,n=40)
    b.box((-63,0,-518),(49,100,14),'black',bevel=2,hit=True)


def hood(b,c):
    def wall(p,w,h,depth=False,z=0):
        x,y=p
        M=max(1,round(w/430))
        for i in range(M):
            t=w/M*(i+.5)-w/2
            mid=(x,y+t) if depth else (x+t,y)
            for dz,a,u,v,mat in [(h/2,h,w/M-1,4,"rubber"),(5,10,w/M-2,12,"anodized"),
                                (h,3,w/M,6,"plastic")]:
                b.box((*mid,z+dz), (v,u,a) if depth else (u,v,a),mat,bevel=.75,hit=True)
    if c['model']=='montana':
        wall((2200,20),1280,240)
        wall((3026,960),1550,292,True)
        wall((2660,1730),740,292)
        wall((1900,1420),800,242)
        wall((1440,1000),760,242,True)
        wall((480,1460),585,210,True)
        wall((750,2230),865,200)
    else:
        wall((2010,48),1730,150)
        wall((2170,603),1030,163)
        wall((990,1024),1400,200)
        wall((2460,2015),1970,288)
        wall((3460,1560),922,275,True)
        wall((3090,772),346,555,True)
        wall((3990,789),724,202,False,400)
        wall((4395,529),519,195,True,400)


def lead(b,name,pts,mat,start=None,end=None,patch=None):
    o=b.child(name)
    o.cable(pts,1.6,mat)
    o.rec.update(start=start,end=end,patch=patch)


def services(b,c):
    if c['model']=='montana':
        for name,x,y,edge,z in [('fiber',1660,937,1420,242),('g2',2560,1642,1730,292)]:
            # Route over the rail, rest on the worktop and fall only after
            # rounding the table lip. Extra landing knots bound spline sag.
            X=x-90
            b.box((X,edge,z+3.3),(14,20,3.6),'rubber',bevel=1)
            pts=[(x,y,130),(x,y+28,130)]
            if name=='fiber':pts.extend([(x-25,1075,90),(x-72,1290,119)])
            else:pts.append((x-22,1682,149))
            pts.extend([(X,edge-27,z-12),(X,edge-10,z+7.6),(X,edge+10,z+7.6),
                        (X,edge+42,z-32),(x-46,edge+117,61),(x+4,edge+174,9),
                        (x+33,edge+211,2.75),(x+63,edge+264,2.75),
                        (x+203,2267,2.75),(x+254,2363,2.75),(x+268,2403,2.75),
                        (x+277,2420,-7),(x+280,2440,-200)])
            lead(b,name,pts,'gold',name)
        return
    fiber=c['model']=='atto-fiber'
    # Input sources share a patch position at the edge of the table.
    for name,x,y,col in [('green_fc',2388,546,'gold'),('ms_fc',1738,571,'blue')]:
        lead(b,name,[(x,503,130),(x-35,503,130),(x-96,511,67),(x-72,y-3,11),
                     (x-36,y,2.75),(x+8,y,2.75),(2680,y+5,2.75),(2980,y+1,2.75),
                     (3287,y,2.75),(3327,y,3),(3357,y,17),(3380,y,31),
                     (3403,y,32)],col,name)
        b.cyl((3419,y,32),6.1,6,'steel',(0,90,0),n=6)
        b.cyl((3414,y,32),4.75,6,'steel',(0,90,0),n=24)
        b.cyl((3407,y,32),2.4,8,col,(0,90,0),n=20,r2=3.2)
    b.box((3446,561,25),(48,75,50),'black',hit=True,bevel=3)
    b.label("FC / PC",(3446,561,50.1),31,6)
    for y in (530,592):
        for x in (3429,3463):screws(b,(x,y,50),1.75)
    b.cyl((3473,562,32),6,6,'steel',(0,90,0),n=6)
    b.cyl((3479,562,32),4.75,7,'steel' if fiber else 'rubber',(0,90,0),n=24)

    if fiber:
        b.cyl((3486,562,32),3.3,8,'gold',(0,90,0),n=20,r2=2.4)
        lead(b,'excite',[(3490,562,32),(3518,562,32),(3540,504,40),(3580,96,240),(4024,59,435),
                         (4204,164,485),(4155,234,525),(4121,234,525)],'gold',None,'port')
        lead(b,'collect',[(4305,144,525),(4305,108,525),(4220,18,338),(3840,5,73),
                          (3540,125,12),(3512,900,7),(3440,992,4),(2930,1004,3),
                          (2620,1004,3),(2490,1004,3),(2450,1007,3),
                          (2380,1133,22),(2469,1320,218),(2480,1370,230),(2480,1406,230)],
                          'blue','receive')


def build(b,c):
    globals()[c["kind"]](b,c)
