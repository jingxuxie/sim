"""Cryostat, source and detection hardware for the two spectroscopy benches.

Authoring frame: mm, +Y out the port, +Z up. These are parametric models
made from the supplied photographs, diagrams and the vendor references below,
not manufacturer CAD. Unseen internals and optical prescriptions are estimates.
"""
from math import atan2, cos, degrees, hypot, pi, sin


# Dimensional anchors for the housings. Labels identify families when an
# exact part number could not be read; the optical train follows the drawings.
REFERENCES = {
    "attoDRY2100": "https://www.attocube.com/en/products/cryostats/closed-cycle-cryostats/attodry2100",
    "attoDRY2100 envelope": "https://www.attocube.com/application/files/7417/1472/2467/closed_cycle_cryostat_attodry_attodry2100-dimensions.png",
    "Cryostation window": "https://www.montanainstruments.com/support/product-documentation",
    "InSight X3+": "https://www.spectra-physics.com/medias/sys_master/spresources/h56/he8/10008166268958/InSightX3Plus2022-Datasheet/InSightX3Plus2022-Datasheet.pdf",
    "SolsTiS": "https://m2lasers.com/images/SolsTIS_Datasheet_0818.2.pdf",
    "GEMINI": "https://nireos.com/product/gemini-interferometer/",
    "Kymera": "https://andor.oxinst.com/products/kymera-spectrographs",
    "Dual-port spectrograph": "https://andor.oxinst.com/downloads/uploads/Andor_Shamrock-303_Manual.pdf",
}

Z = (0, 0, 1)
Y = (0, 1, 0)
X = (1, 0, 0)
O = (0, 0, 0)
FRONT = (90, 0, 180)  # local XY decal facing +Y
RIGHT = (90, 0, 90)
AX = (0, 90, 0)
AY = (-90, 0, 0)
SIDE = (0, 0, 90)
GRAPHITE = "#414653"
COOL = "#606873"
GREY = "#a8abb0"
LIGHT = "#cecec6"
DARK = "#212630"
CREAM = "#d7d4c1"
ORANGE = "#f59d33"


def circle(r, count, offset=0):
    return [(r*cos(2*pi*(i+offset)/count), r*sin(2*pi*(i+offset)/count))
            for i in range(count)]


def screw(b, p, r=2, rot=O, material="steel"):
    b.cyl(p, r, r*.65, material, rot, n=12)
    b.cyl(p, .52*r, r*.7, "rubber", rot, n=6)


def panel(b, center, width, height, depth, hole, mat):
    """Flat plate in XZ with centered square clearance for a port flange."""
    x,y,z = center
    for i in (-1,1):
        b.box((x+i*(width+hole)/4,y,z), ((width-hole)/2,depth,height), mat, hit=True)
        b.box((x,y,z+i*(height+hole)/4), (hole,depth,(height-hole)/2), mat, hit=True)


def feet(b, p, w, d, h, r):
    x,y,bottom = p
    for dx in (-w/2,w/2):
        for dy in (-d/2,d/2):
            fx,fy = x+dx,y+dy
            b.cyl((fx,fy,bottom+.12*h), r,.24*h,"rubber",hit=True,n=24)
            b.cyl((fx,fy,bottom+.62*h), r*.60,.76*h,"steel",hit=True,n=20)
            b.cyl((fx,fy,bottom+.31*h), r*.85,.14*h,"silver",n=16)
            b.cyl((fx,fy,bottom+.72*h), r*.78,.17*h,"anodized",n=6)


def rim_y(b, y, ro, ri, depth, mat="black", hit=False):
    b.ring((0,y,0), ro,ri,depth, mat, AY,hit=hit, n=40)


def port(b, name, p, rot=O, r=18, clear=7, depth=10):
    q = b.child(name,p,rot)
    rim_y(q,-depth/2,r,clear,depth,"black",True)
    rim_y(q,-.55,r-.4,r-1.1,1.15,"steel")
    rim_y(q,-.45,clear+1,clear-.15,1.05,"anodized")
    for x,z in circle((r+clear)/2, 4, .5):
        screw(q,(x,.22,z),1.1,AY)
    return q


def objective(q):
    """Generic infinity-corrected 50x, 4 mm effective focal length.

    The principal plane is the site; the front element is recessed above
    the sample. The flange and barrel have a continuous clear bore.
    """
    rim_y(q,22,11,4,34,"silver",True)
    rim_y(q,40,10,5,4,"anodized")
    rim_y(q,32,11.6,10.9,6,"black")
    for y in (29,30.4,33.6,35):
        rim_y(q,y,11.8,10.9,.45,"steel")
    rim_y(q,8,11.3,10.9,1.8,"blue")
    rim_y(q,3,7.8,3,4,"anodized")
    rim_y(q,.5,5.9,2.4,1,"silver")
    q.cyl((0,.2,0),2.38,.28,"blueglass",AY)
    q.label("50×   0.50", (0,18,11.05), 14,2.9, SIDE, color="#202631")
    q.site("objective",kind="lens",radius=2,outer=11, f=4)


def specimen(b, pos, vertical):
    """Small XYZ nanopositioner with independent world-up (Z) and X/Y slides."""
    stage = b.child("piezo",pos)
    for axis,code in zip((X,Y,Z),"xyz"):
        stage = stage.child(code+"_slide")
        travel = 1.
        focus = code == ("z" if vertical else "y")
        stage.joint(code,axis,-travel,travel,kind="slide",step=.001,
                    title="Sample "+code.upper()+(" · focus" if focus else ""), mass=.11)
        # Keep enough gap between sections for the depth axis at its stops.
        depth = dict(x=24,y=15,z=6)[code]
        pl = stage.child("carriage_"+code,rot=(90,0,0) if vertical else O)
        pl.box((0,-depth,0),(24,7.5,24), "anodized",hit=True,bevel=.7)
        pl.box((0,-depth,0),(24.3,1.5,24.3), "gold",bevel=.4)
        for x in (-9,9):
            screw(pl,(x,-depth,12),.82)
            screw(pl,(12,-depth,x),.82,AX)
        for i in range(6):
            pl.box((12.25,-depth,-4+1.6*i),(.55,4.4,.62),"steel")
        pl.cyl((-12.5,-depth,0),1.5,2,"gold",AX,n=12)
        pl.cable([(-13,-depth,0),(-15,-depth,0),(-16,-depth,4),
                  (-15,-depth,9),(-12,-depth,9)],.33,"red")
    plate = stage.child("chip",rot=(90,0,0) if vertical else O)
    plate.box((0,-1.4,0),(19,1.72,19),"gold",hit=True,bevel=.3)
    plate.box((0,-.27,0),(9,.54,9),"#334979",hit=True)
    for x in (-7,7):
        plate.box((x,-.14,0),(3,.8,14),"steel",bevel=.15)
        screw(plate,(x,.26,0),1,AY)
    for x in (-2.7,2.7):
        for z in (-2.7,2.7):
            plate.box((x,.005,z),(.42,.01,.42),"gold")
    plate.site("sample",kind="sample",radius=4.5,outer=12)


def shroud_flange(b,cy,z,d,r,mat):
    # A clipped square, not a regular octagon. The broad faces of the
    # vacuum body are wider than the bevels; match both without open gaps.
    edge=((122,84),(84,122),(-84,122),(-122,84),(-122,-84),
          (-84,-122),(84,-122),(122,-84))
    corner=.75
    verts=[]
    for scale,dz in ((1-corner/122,-d/2),(1,-d/2+corner),(1,d/2-corner),
                     (1-corner/122,d/2),(r/hypot(84,122),d/2),
                     (r/hypot(84,122),-d/2)):
        verts.extend((x*scale,y*scale+cy,z+dz) for x,y in edge)
    faces=[]
    for i in range(6):
        k=8*((i+1)%6)
        for j in range(8):
            u=(j+1)%8
            a,h=8*i+j,k+u
            faces += [(a,8*i+u,h),(a,h,k+j)]
    b.mesh(verts,faces,mat)


def montana(b,c):
    """Octagonal vacuum shroud and separate upright cryocooler, photo 308."""
    height = c["height"]
    shell = b.child("cover")
    cy = -130
    # Round side windows on three faces, port axis clear to the objective.
    for j,(pos,yaw) in enumerate([((0,-13,0),0), ((117,cy,0),-90), ((-117,cy,0),90)]):
        w = shell.child("window"+str(j),pos,(0,0,yaw))
        panel(w, (0,0,0),166,145,7,48,GRAPHITE)
        w.box((0,0,-81), (166,7,17),GRAPHITE,hit=True)
        panel(w, (0,4,0),100,100,2,48,COOL)
        rim_y(w, 9,40,22.4,8,"anodized",True)
        rim_y(w, 12,30,26.8,2.5,"black")
        w.cyl((0,8,0),22.4,2,"glass",AY)
        for x in (-42,42):
            for z in (-42,42):
                screw(w,(x,5,z),2,AY)
        for x,z in circle(36,6):
            screw(w,(x,12.95,z),1.6,AY,"black")
    for x in (-1,1):
        for y in (-1,1):
            shell.box((x*100,cy+100*y,-8.5),(52,7,162),GRAPHITE,
                      rot=(0,0,-45*x*y),hit=True,bevel=.6)
    b.box((0,cy-117,-8.5),(166,7,162),GRAPHITE,hit=True)
    # Octagonal lid with central top viewport, captured between two flanges.
    shroud_flange(shell,cy,74,3,33,"black")
    shroud_flange(shell,cy,81,11,33,COOL)
    shell.contact("cyl",(0,cy,78.5),(122,13))
    shell.ring((0,cy,89.5),39,24,6,"anodized",hit=True)
    shell.cyl((0,cy,87.5),24,1.5,"glass")
    for x,y in circle(101,8,.5):
        screw(shell,(x,cy+y,86.4),3)
    shell.label("MONTANA  INSTRUMENTS",(0,cy+63,86.53),87,9,(0,0,180),bg="#20252d")
    shroud_flange(b,cy,-95,11,37,COOL)
    b.contact("cyl",(0,cy,-95),(127,11))
    feet(b,(0,cy,-height),146,146,height-100.5,17)
    b.cyl((0,cy,-68),63,43,"aluminum",n=40,hit=True)
    b.cyl((0,cy,-43),60,7,"gold",n=40,hit=True)
    for x,y in circle(51,8,.5):
        screw(b,(x,cy+y,-39.4),2.8,material="brass")
    for x in (-36,-25,25,36):
        for y in (-24,-12,0,12,24):
            b.cyl((x,cy+y,-39.49),1.6,.05,"black",n=14)
            b.ring((x,cy+y,-39.43),1.94,1.56,.14,"brass",n=14)
    for j,col in enumerate(("rubber","red","gold")):
        x=-34-4*j
        z=-7+4*j
        b.cyl((x,-242,-26),1.6,4,"steel",AY,n=12)
        b.cyl((-22,cy-34,z),1.7,3.2,"steel",AX,n=12)
        b.cable([(x,-240,-26),(x-7,-211,-27),(x,-182,-35),
                 (x,-138+3*j,-36),(x+6,cy-10,-17+3*j),
                 (-26,cy-34,z),(-23,cy-34,z)],.75,col,8)
    b.box((0,cy-34,-11),(41,12,57),"brass",hit=True,bevel=1)
    # L bracket and clamp carrying the objective in front of the sample.
    b.box((0,cy+27,-29),(27,9,21),"steel",hit=True)
    b.ring((0,cy+27,0),19,11.1,9,"black",AY)
    b.cyl((0,cy+27,19.7),2.3,4,"steel",n=16)
    screw(b,(0,cy+27,22),3.2)
    for x in (-16,16):
        for z in (-33,12):
            screw(b,(x,cy-27.6,z),2,AY)
        b.box((x,cy+27,-37),(8,19,5),"anodized",bevel=.4)
        screw(b,(x,cy+33,-34.4),2.1)
    objective(b.child("cryo_lens",(0,cy+4,0)))
    specimen(b,(0,cy,0),False)
    # Thermal bridge and high vertical shroud with rounded split cheeks.
    b.cyl((0,-309,-42),37,119,"anodized",AY,hit=True)
    for y in range(-360,-252,9):
        b.ring((0,y,-42),39.7,36,3.2,"steel",AY,n=32)
    ty = -483
    feet(b,(0,ty,-height),171,166,18,18)
    b.box((0,ty,-height+26),(256,252,16),"anodized",hit=True,bevel=5)
    b.box((0,ty,-height+173),(243,240,278),GRAPHITE,hit=True,bevel=29)
    b.box((0,ty,-height+418),(264,276,218),GRAPHITE,hit=True,bevel=24)
    b.box((0,ty,-height+420),(118,285,217),"#333840",bevel=12)
    b.box((0,ty+145,-height+414),(110,6,184),"#25292e",bevel=3)
    b.cyl((0,ty,-height+529),97,10,"steel",n=64)
    b.cyl((0,ty,-height+535),89,2,GRAPHITE,n=64)
    b.label("MONTANA  INSTRUMENTS",(0,ty+148.15,-height+439),
            92,22,FRONT,bg="#101319")
    b.label("Cryostation",(0,ty+148.15,-height+395),58,10,FRONT,color=DARK,bg=LIGHT)
    for side in (-1,1):
        # Two visible feedthroughs and corrugated link to the remote cooler.
        x = 58*side
        b.cyl((x,-262,21),10,22,"steel",AY,n=24)
        b.cyl((x,-355,18),13,20,"steel",AY,n=24)
        b.cable([(x,-266,21),(x,-278,21),(x+side*23,-302,32),
                 (x+side*16,-332,26),(x,-345,18),(x,-352,18)],5.4,"rubber")
    cryostation_lines(b,cy,ty,height)


def braided(b,points,r,step=7.8):
    """Corrugated steel pressure line. Cosmetic; no hose contact dynamics."""
    from scipy.interpolate import PchipInterpolator
    from math import dist
    t=[0.]
    for p,q in zip(points,points[1:]):
        t.append(t[-1]+dist(p,q))
    # Height-preserving interpolation; no negative sag through a bench.
    curve=PchipInterpolator(t,points,axis=0)
    n=max(12,int(t[-1]/step))
    pts=[curve(t[-1]*i/n).tolist() for i in range(n+1)]
    b.cable(pts[::2]+([pts[-1]] if n%2 else []),r,"aluminum",12)
    for i in range(2,n-2):
        dx,dy,dz=(p-q for p,q in zip(pts[i+1],pts[i-1]))
        rot=(0,degrees(atan2(hypot(dx,dy),dz)),degrees(atan2(dy,dx)))
        b.cyl(pts[i],r+.65,1.5,"steel",rot,n=14)


def cryostation_lines(b,cy,ty,height):
    # Vacuum gauge and feedthroughs beside the shroud's lid.
    cover=b.bench.byid[b.key("cover")]
    x,y=-67,cy-51
    for r,d,z,mat in ((17,4,88,"anodized"),(14,4,92,"silver"),(7.5,22,105,"steel"),
                      (13.4,6,117,"steel"),(11.5,21,128,"black"),(11.7,3.2,140,"red")):
        cover.cyl((x,y,z),r,d,mat,hit=True,n=24)
    cover.cable([(x,y,138),(x,y-7,154),(x-22,y-44,166),
                 (x-33,y-63,142),(x-34,-292,114),(x-21,-362,87)],2.6)
    for k,col in enumerate(("rubber","red","rubber")):
        z=33+k*17
        cover.cyl((96,cy-103,z),7,19,"steel",(90,0,45),n=12)
        cover.cyl((104,cy-111,z),5.5,10,"rubber",(90,0,45),n=20)
        cover.cable([(107,cy-114,z),(117,cy-124,z),(158,-269,z-27),
                     (180,-328,z-59),(148,-393,z-45),(126,-401,z-32)],2.5,col)
    # Two pressure lines leave the tower to a bench-edge junction.
    for y in (-421,-523):
        for x,z in ((133,75),(820,68-height)):
            b.cyl((x,y,z),18,28,"steel",AX,n=6,hit=True)
            b.cyl((x,y,z),14.5,41,"brass",AX,n=24)
            b.cyl((x,y,z),13.3,51,"black",AX,n=20)
        braided(b,[(151,y,75),(199,y,74),(255,y-19,43),
                   (359,y-42,15-height),(497,y-45,13-height),
                   (699,y+3,13-height),(761,y+3,61-height),(798,y,68-height)],11)
    box=b.child("distribution",(914,-472,-height))
    box.box((0,0,40),(164,172,80),GRAPHITE,bevel=4,hit=True)
    box.box((0,0,86),(164,172,12),"black",bevel=3,hit=True)
    box.label("MONTANA", (9,0,92.04),119,20,SIDE)
    for a in (-69,69):
        for d in (-74,74):
            screw(box,(a,d,92),3.4)
    for i in (-1,1):
        box.cyl((85,43*i,31),10,12,"steel",AX,n=6)
        box.cyl((93,43*i,31),7,7,"black",AX,n=16)
    # Small instrument loop meets both external connectors.
    box.cable([(96,-43,31),(112,-43,32),(135,-22,27),(131,14,25),
               (113,42,29),(96,43,31)],4.4)


def cage_fold(b,zbase):
    """Kinematic 90° bend into the vertical probe; +Y points at the board."""
    plate = b.child("cage_foot",(0,0,zbase+5),(90,0,0))
    panel(plate,O,144,144,10,33,"blue")
    rim_y(plate,6,30,14,6,"anodized")
    for x in (-62,62):
        for y in (-62,62):
            screw(b,(x,y,zbase+10),4)
    # Four pillars support the out-of-plane fold and a capped cage tower.
    for x in (-35,35):
        for y in (-31,31):
            b.cyl((x,y,(zbase+46)/2),5,26-zbase,"steel",n=24,hit=True)
            b.cyl((x,y,zbase+15),7,10,"anodized",n=16)
        b.box((x,0,0),(12,74,66),"anodized",hit=True,bevel=1.5)
    for z in (-32,36):
        top = b.child("cage_at_"+str(z),(0,0,z),(90,0,0))
        panel(top,O,82,74,8,34,"black")
        for x in (-35,35):
            for y in (-31,31):
                screw(b,(x,y,z+4),2.8)
    arm = b.child("diagonal",(0,0,0),(-45,0,0))
    arm.box((0,-17,0),(59,7,47),"black",hit=True,bevel=2)
    for name,x,z in (("steer_x",21,-15),("steer_z",-21,-15)):
        adj = arm.child("dial_"+name,(x,-26,z))
        adj.joint(name,Y,-540,540,step=.05,title="Probe fold · "+name[-1].upper())
        adj.cyl((0,4,0),2.4,10,"brass",AY,n=14)
        adj.cyl((0,-4,0),5.4,10,"steel",AY,n=28,hit=True)
        screw(adj,(0,-9,0),2.75,AY)
        adj.box((3.3,-9,0),(2.2,.4,.9),"black")
    face = arm.child("mirror_face")
    face.joint("tilt_x",X,-2,2,follow=("steer_x",.0021))
    face.joint("tilt_z",Z,-2,2,follow=("steer_z",.00175))
    rim_y(face,-4,23,19.1,9,"black",True)
    face.cyl((0,-2,0),19.05,4,"mirror",AY,hit=True)
    face.site("turn",kind="mirror",radius=18.5,outer=23)
    for x in (-15,15):
        for y in (-15,15):
            b.cyl((x,y,123),3,166,"steel",n=12)
    for z in (45,158,202):
        b.ring((0,0,z),29,13,9,"black",hit=True,n=24)
        for x in (-15,15):
            for y in (-15,15):
                screw(b,(x,y,z+4.5),2.6)
    b.ring((0,0,126),14,10,158,"anodized",n=24)
    b.cyl((0,0,220),27,28,"red",hit=True,n=40)
    b.cyl((0,0,235),24.5,2,"black",n=40)
    b.box((30,0,219),(10,12,8),"rubber",bevel=1)
    b.cable([(33,0,219),(44,0,218),(65,-13,187),(64,-29,119),(64,-35,14),
             (60,-40,zbase+52),(46,-46,zbase+18)],2.25)
    b.cyl((46,-46,zbase+15),6,10,"rubber",n=20)


def atto(b,c):
    """Two separate floor cabinets. The optical insert hangs through a 49.7 mm bore."""
    bz = -c["height"]
    bench = bz-400
    top = bench+160
    floor = bench-900
    cover = b.child("cover")
    for name,y,d in (("DRY",0,640),("SU",-560,476)):
        shell = (cover if y==0 else b).child("shell_"+name,(0,y,top))
        feet(b,(0,y,floor),539,d-94,56,33)
        # End panels and rolled front/back returns create the rounded
        # profile without a solid box through the probe.
        for s in (-1,1):
            shell.box((0,s*(d/2-4.5),-502),(622,9,985),GREY,bevel=4,hit=True)
            shell.box((s*313,0,-502),(14,d,920),GREY,bevel=3,hit=True)
            for z in (-42,-962):
                shell.cyl((s*278,0,z),42,d-1,GREY,AY,n=48)
            for z in (-52,-952):
                shell.box((s*320,0,z),(.75,d-3,2.1),GRAPHITE)
                for yy in (-d/2+15,d/2-15):
                    screw(shell,(s*320,yy,z+(10 if z < -500 else -10)),2.8,AX)
        shell.box((0,0,-994),(558,d,20),GREY,hit=True)
        shell.box((0,0,-989),(628,d-14,12),GRAPHITE,bevel=5)
        for row in ((-103,) if not y else (-812,-874)):
            for x in range(-255,256,10):
                shell.box((x,d/2+.1 if not y else -d/2-.1,row),(4,.3,44),DARK)
        if y:
            shell.box((0,0,-5),(558,d,10),GREY,hit=True)
        else:
            port_plate = shell.child("top",rot=(90,0,0))
            panel(port_plate,(0,-5,0),558,d,10,67,GREY)
            rim_y(port_plate,1,88,24.85,13,"steel",True)
            rim_y(port_plate,12,52,24.85,10,"silver")
            for x0,y0 in circle(74,12):
                screw(shell,(x0,y0,7),4)
            for x0 in (-105,105):
                shell.cyl((x0,-54,16),11,32,"steel",n=20)
                shell.cyl((x0,-54,32),14,8,"anodized",n=20)
        shell.label("attoDRY2100" if not y else "attoDRY2100 / SU",
                    (320.3,d/2-63,-699 if not y else -328),
                    476,67,(180,-90,0),color="#383b45")
        shell.box((320.1,d/2-63,-252 if not y else -777),(.4,2.2,323),GRAPHITE)
        shell.label("attocube",(320.3,-d/3,-78),96,23,RIGHT,color="#363944")
    # Umbilical hoses divide the two sections. The inside arcs clear the
    # board underside and the plug ends meet their respective cabinet tops.
    for x in (-95,95):
        for y in (-212,-523):
            b.cyl((x,y,top+3),36,8,"black")
        pts=[(x,-367.5+155.5*cos(i*pi/16),top+164*sin(i*pi/16)) for i in range(17)]
        b.cable(pts,20,"rubber",18)
    # The photos show two vacuum lines leaving the base and a handheld
    # red readout on the top deck beside the probe insert.
    for i in (0,1):
        x,y=140-85*i,-510-104*i
        for pos,rot in (((x,330,floor+96),AY),((331,y,floor+126),AX)):
            cover.cyl(pos,25,42,"steel",rot,n=6,hit=True)
            cover.cyl(pos,17,67,"anodized",rot,n=20)
        braided(cover,[(x,359,floor+96),(x,392+30*i,floor+94),
                       (x+99,474+64*i,floor+36),(385,429+70*i,floor+22),
                       (436+58*i,221,floor+17),(442+51*i,-257,floor+17),
                       (425+52*i,y+88,floor+91),(408,y,floor+123),
                       (360,y,floor+126)],14,12)
    hand=cover.child("readout",(68,236,top+15))
    hand.box(O,(147,94,30),"red",hit=True,bevel=6)
    hand.box((0,0,15),(135,82,1),"black",bevel=.3)
    hand.box((24,0,15.58),(73,65,.5),"darkglass",bevel=.24)
    hand.label("POSITION", (24,-17,16.03),58,8,(0,0,180))
    hand.cyl((-41,-12,20),14,10,"steel",n=40)
    hand.cyl((-41,-12,25),12,1.6,"black",n=32)
    for x in (-55,-41,-27):
        hand.cyl((x,24,17),4.1,4,"plastic",n=16)
    hand.cyl((-76,2,0),6.8,12,"steel",AX,n=24)
    cover.cable([(46,-46,bz),(46,-46,top+175),(62,-41,top+113),
                 (71,17,top+36),(73,98,top+16),(42,137,top+12),
                 (-64,181,top+10),(-47,232,top+12),(-12,238,top+15)],2.3)
    cover.cable([(-105,-54,top+33),(-105,-52,top+52),(-182,-27,top+61),
                 (-198,111,top+43),(-83,154,top+23),(11,189,top+21)],3.2)
    hand.box((-58,-49,4),(12,10,11),"black",bevel=1)
    display = b.child("touch",(173,-640,top+37),(0,20,0))
    display.box(O,(118,177,33),"black",bevel=8,hit=True)
    display.box((0,0,16.9),(93,150,.7),"darkglass")
    display.label("attoDRY2100",(-28,0,17.5),115,16,SIDE,bg="#bd7133")
    display.label("T     4.20 K",(0,0,17.5),134,18,SIDE,bg="#242d37")
    display.label("B     0.00 T",(26,0,17.5),134,16,SIDE,bg="#242d37")
    # Standoff pedestals meet the actual underside of the upper optical board.
    for x in (-244,248):
        for y in (-125,269):
            q = b.child("riser%d_%d"%(x,y),(x,y,top))
            q.cyl((0,0,107.5),16,195,"black",hit=True,n=32)
            for z in (5,210):
                q.cyl((0,0,z),30,10,"anodized",hit=True)
                for a,v in circle(23,4):
                    screw(q,(a,v,10 if z==5 else 205),3)
    cover.ring((0,0,top+109),32,18,192,"anodized",n=40,hit=True)
    for z in (22,66,150,205):
        cover.ring((0,0,top+z),40,18,9,"steel")
    cover.ring((0,0,top+223),31,17,34,"black")
    for x in (-36,36):
        cover.box((x,0,top+66),(19,39,29),"anodized",bevel=2)
        for dy in (-10,10):
            cover.cyl((x*1.42,dy,top+66),4.8,13,"silver",AX,n=20)
    sample_z = top-524
    cover.ring((0,0,top-282),24.85,21,564,"silver",n=44)
    cover.ring((0,0,sample_z+70),37,24.85,11,"gold",n=40)
    cover.ring((0,0,sample_z),150,70,240,"steel",n=40)
    cover.cyl((0,0,top-19),21,2,"glass")
    cover.cyl((0,0,sample_z+59),21,2,"glass")
    b.cyl((0,0,sample_z-34),20,12,"brass")
    b.ring((0,0,sample_z+20),21,11.12,5,"brass")
    for x,y in circle(17,6):
        screw(b,(x,y,sample_z+17.5),1.4)
        screw(b,(x,y,sample_z-28),1.55)
    for x in (-17,17):
        b.cyl((x,-3,sample_z-5.25),1.2,45.5,"silver",n=16)
        b.cable([(x,-4,sample_z-19),(x,-7,sample_z-9),
                 (x,-6,sample_z+8),(x,-3,sample_z+17.5)],.28,"gold",6)
    objective(b.child("probe_lens",(0,0,sample_z+4),(90,0,0)))
    specimen(b,(0,0,sample_z),True)
    cage_fold(cover,bz)


def gratings_and_mirrors(b,c):
    """Openable Czerny–Turner housing: primary slit and two 328 mm paths.

    The reference grating normal bisects the chief rays. trace.mjs applies
    an equivalent facet/ruling offset for first-order dispersion. The hinge
    rotates the grating plate AND the optical site about the plate center.
    """
    # The two orthogonal port switches retract below the light rather than
    # disappearing. The lateral fiber slit is usable with the first out.
    for name,p,yaw,j,start in (("input",(0,-55,-20),45,"port_in",90 if c.get("fiber") else 0),
                               ("output",(-30,-231,-20),135,"port_out",90)):
        frame = b.child(name+"_axis",p,(0,0,yaw))
        frame.box((0,3,-32),(35,14,56),"black",bevel=2)
        frame.cyl(O,5,36,"steel",AX,n=16)
        frame.box((0,2,-57),(36,31,6),"anodized",bevel=1)
        frame.cyl((22,0,-6),8.5,12,"anodized",AX,n=24)
        for x in (-14,14):
            for y in (-9,13):
                screw(frame,(x,y,-54),1.9)
        wing = frame.child(name+"_fold")
        wing.joint(j,X,0,90,start=c.get(j,start),step=.25,title=name.title()+" mirror · 0° in / 90° out")
        wing.box((0,-6,18),(31,7,36),"anodized",bevel=2,hit=True)
        wing.cyl((0,-2,20),14,4,"mirror",AY,n=40,hit=True)
        for x in (-13,13):
            for z in (8,33):
                screw(wing,(x,-2.25,z),1.35,AY)
        wing.site(name,(0,0,20),kind="mirror",radius=13.5,outer=15)
    alpha = .5*degrees(atan2(88,208))
    for name,y,rot in (("collimate",-55,-90-alpha),("focus",-231,-90+alpha)):
        q = b.child(name,(-273,y,0),(0,0,rot))
        q.box((0,-12,0),(72,10,76),"anodized",bevel=3,hit=True)
        q.box((0,-10,-59),(39,19,43),"black",bevel=1)
        q.box((0,-2,-77.5),(52,37,5),"steel",bevel=1)
        for x in (-20,20):
            screw(q,(x,9,-75),2.65,material="black")
        rim_y(q,-3,36,33,10,"steel")
        q.cyl((0,-4,0),33,6.5,"anodized",AY,n=32)
        # Wound toward +Y. Sag of a thin paraboloid at transverse radius r.
        verts = [(0,0,0)]
        faces = [(0,(i+1)%32+1,i+1) for i in range(32)]
        for j in range(1,6):
            r = 33*j/5
            verts.extend((x,r*r/(4*328),z) for x,z in circle(r,32))
            if j>1:
                for i in range(32):
                    a = 1+32*(j-2)+i
                    d = 1+32*(j-2)+(i+1)%32
                    faces.extend(((a,d,d+32),(a,d+32,a+32)))
        q.mesh(verts,faces,"mirror")
        for x in (-32,32):
            for z in (-33,33):
                screw(q,(x,-6.7,z),2.4,AY)
        q.site(name,kind="mirror",radius=32.7,outer=38,f=328)
    q = b.child("turret",(-65,-143,0),(0,0,90))
    q.cyl((0,0,-62),40,38,"anodized",hit=True,n=40)
    rot = q.child("grating_mount")
    rot.joint("grating",Z,-9,14,title="Grating scan",step=.001,mass=.29)
    rot.cyl((0,0,-39.5),35,7,"steel",n=40)
    rot.box((0,-12,0),(74,15,72),"black",bevel=2,hit=True)
    rot.box((0,-2.5,0),(65,5,64),"mirror",hit=True)
    for s in (-1,1):
        for t in (-1,1):
            screw(rot,(s*34,-4.3,t*33),1.8,AY)
    rot.label("600 lines/mm", (0,-11,36.03),53,7,(0,0,180))
    rot.site("grating",kind="grating",radius=32,outer=37,joint="grating",
             lines=600,f=328,wavelength=720,cosHalfAngle=208/hypot(208,88))
    q.cyl((0,0,-77),47,6,"black",n=44)
    for x,y in circle(43.7,8):
        screw(q,(x,y,-74.1),2.3)
    b.box((-206,-143,-22),(132,2,116),"rubber")
    b.box((-206,-143,-77),(132,13,6),"anodized",bevel=1)
    for y in (-138.5,-147.5):
        for x in (-258,-154):
            screw(b,(x,y,-74),1.6)
    for u,col in ((0,"red"),(4,"rubber"),(8,"blue")):
        b.cable([(-26,-145,-62+u),(-10,-144,-62+u),(21,-118,-76+u),
                 (27,-95,-76+u),(28,-45-u,-55+u),(17,-35-u,-30)],.95,col)
        b.cable([(-28,-158,-62+u),(3,-169,-67+u),(1,-193,-75+u),
                 (-25,-203,-74+u),(-41+u,-203,-51+u),(-49+u,-213,-31)],.95,col)


def fan(b,x,y,z,r):
    """Concentric steel wire grille over a recessed dark fan."""
    b.cyl((x,y,z),r,1.2,"rubber",AY,n=32)
    for i in (1.,.78,.59,.38):
        b.ring((x,y-1.1,z),r*i,r*i-.9,.9,"steel",AY,n=28)
    b.cyl((x,y-1,z),r*.22,1.3,GRAPHITE,AY,n=24)
    for a in (45,-45):
        b.box((x,y-1.1,z),(2*r,.8,1.4),"steel",(0,a,0))
    for a,h in circle(r*1.13,4,.5):
        screw(b,(x+a,y,z+h),1.5,AY)


def instrument_cam(q,name,streak=False):
    """Cooled detector or Hamamatsu streak unit behind the spectrograph."""
    if streak:
        # relay and streak housing leading to the screen and digital readout
        for y,r,d,m in ((-19,49,38,"black"),(-44,55,12,"silver"),
                         (-69,47,38,GRAPHITE),(-92,61,8,"steel")):
            q.cyl((0,y,0),r,d,m,AY,hit=True)
        q.box((0,-223,14),(218,254,236),CREAM,bevel=7,hit=True)
        for z in (-52,86):
            q.box((0,-223,z),(219,249,2),GRAPHITE)
        q.box((-113,-225,14),(8,179,117),LIGHT,bevel=3)
        for z in (31,8,-15):
            q.cyl((-119,-295,z),6,8,"steel",AX,n=18)
            q.cyl((-123,-295,z),3,1.2,"gold",AX,n=16)
        for i in range(12):
            q.box((40,-231+i*5,132.15),(91,2,.45),GRAPHITE)
        q.label("HAMAMATSU",(-109.25,-176,102),96,16,(90,0,-90),color="#b5352d")
        q.label("STREAK  CAMERA", (109.25,-203,18),122,17,RIGHT,color=DARK)
        q.cyl((0,-365,0),45,30,"steel",AY,n=40)
        q.cyl((0,-387,0),35,15,"anodized",AY,n=32)
        q.box((0,-431,0),(82,74,75),"black",hit=True,bevel=5)
        fan(q,0,-468,0,29)
        feet(q,(0,-221,-q.c["height"]),163,179,q.c["height"]-104,13)
        for i,col in enumerate(("blue","white")):
            z=31-46*i
            q.cyl((-43,-438,z-6),6,10,"steel",AX,n=6)
            q.cable([(-123,-295,z),(-137,-297,z),(-162,-314,z-17),
                     (-175,-361,z-57),(-136,-407,z-48),
                     (-68,-438,z-6),(-47,-438,z-6)],2.6,col)
    else:
        q.box((0,-55,0),(111,102,108),GRAPHITE,hit=True,bevel=10)
        q.cyl((0,-6,0),52,12,"anodized",AY,n=40)
        q.cyl((0,-110,0),44,9,"plastic",AY,n=32)
        fan(q,0,-115,0,38)
        for x in (-53,53):
            for z in range(-35,36,7):
                q.box((x,-55,z),(8,75,4),"black",bevel=1)
        q.label("Cooled  "+name.upper(), (0,-48,54.12),79,13,SIDE,bg="#191e25")
        for x in (-45,45):
            for z in (-44,44):
                screw(q,(x,-104,z),2.6,AY)
        q.cyl((0,-55,-58),7,13,"steel",n=20)
        q.box((0,-37,-58),(16,10,11),"black")
        sign=1 if name=="ccd" else -1
        bulk=8 if name=="ccd" else 38
        for k,col in enumerate(("rubber","blue")):
            x=sign*(92-k*16)
            z=-22-k*10
            q.cyl((x,bulk-3,z),5.6,9,"steel",AY,n=6)
            q.cyl((x,bulk-9,z),4.9,11,"black",AY,n=18)
            q.cable([(0,-55+18*k,-62),(0,-55+18*k,-77),(x*.32,-85+20*k,-102),
                     (x*.81,-97+20*k,-110),(x*1.1,-80+17*k,-89),
                     (x,bulk-35,z),(x,bulk-14,z)],2.4 if k else 3)
    q.site(name,kind="detector",radius=13.3 if name!="streak" else 9,outer=42)


def spectrometer(b,c):
    variant = c["variant"]
    cream = c.get("cream",False)
    streak = variant=="streak"
    cover = b.child("cover")
    h = c["height"]
    case = CREAM if cream else DARK if streak else GRAPHITE
    name = "SPECTROMETER" if cream else "SpectraPro  HR" if streak else "Kymera"
    # Four telescoping support legs bridge the low and high input rail choices.
    feet(b,(-136,-143,-h),305,215,h-98,19)
    b.box((-136,-143,-89),(366,268,18),"black",bevel=4,hit=True)
    b.box((-316,-143,10),(6,267,181),case,hit=True)
    cover.box((-136,-143,106),(366,268,12),case if cream or streak else GREY,bevel=4,hit=True)
    for x in (-303,-148,31):
        for y in (-22,-264):
            screw(cover,(x,y,112),3.7)
    # Slitted front plane; front/back and two orthogonal side apertures.
    def pane(q,pos,rot,left,right,openings):
        sh = q.child("portside_" + str(rot),pos,(0,0,rot))
        for z,depth in ((-52.5,55),(62.5,75)):
            sh.box(((left+right)/2,0,z),(right-left,7,depth),case,hit=True)
        here = left
        for u in openings:
            sh.box(((here+u-25)/2,0,0),(u-25-here,7,50),case,hit=True)
            here = u+25
        sh.box(((here+right)/2,0,0),(right-here,7,50),case,hit=True)
    pane(b,(0,-12,0),0,-315,46,[0])
    pane(b,(0,-274,0),180,-46,315,[30])
    pane(b,(43,0,0),-90,16,270,[55,231])
    if cream or streak:
        b.label(name,(-196,-8.41,40),162,22,FRONT,color="#9b292c" if cream else LIGHT)
    else:
        b.label(name,(-236,-8.41,-49),109,26,FRONT)
        cover.cyl((-148,-143,114),58,5,DARK,n=48)
        cover.cyl((-148,-143,117),41,3,"black",n=48)
        cover.box((-148,-143,121),(68,12,11),ORANGE,bevel=3)
    cover.label(name,(-191,-53,112.15),148,21,(0,0,180),color=DARK if cream or not streak else LIGHT)
    for i in range(9):
        b.box((-319.05,-179+9*i,24),(.3,3,67),"black")
    for x,yaw,sensor,p in ((0,0,"slit",(0,0,0)),(54,-90,"side",(54,-55,0))):
        frame = port(b,"rim_"+sensor,p,(0,0,yaw),r=37,clear=15,depth=10)
        frame.site(sensor,kind="slit",radius=12,outer=37,width=.10,joint="slit")
        if not x:
            barrel = frame.child("micrometer",(0,-4,36))
            barrel.cyl((0,0,8),7,18,"anodized",hit=True,n=20)
            barrel.cyl((0,0,18),5.6,10,"steel",n=16)
            knob = barrel.child("slit_dial",(0,0,19))
            knob.joint("slit",Z,.01,1.5,start=.10,kind="slide",step=.005,title="Entrance slit width")
            shell = knob.child("slit_knurl")
            shell.driver("slit",Z,720)
            shell.cyl((0,0,10),8,20,"steel",n=32)
            knob.contact("cyl",(0,0,10),(8,20))
            shell.box((0,5,20),(.8,5,.5),"black")
            for a,d in circle(7.9,16):
                shell.cyl((a,d,9),.46,14,"black",n=6)
        for side in (-1,1):
            jaw = frame.child(sensor+"_leaf"+str(side)).driver("slit",X,.5*side,kind="slide")
            jaw.box((7.5*side,-.42,0),(15,.84,26),"steel")
    if c.get("fiber"):
        plug = b.child("fiber_jack",(62,-55,0),(0,0,90))
        rim_y(plug,4,26,10,8,"black")
        plug.cyl((0,-10,0),13,20,"steel",AY,n=24,hit=True)
        fc_end(plug,62)
        plug.site("fiber",kind="fiber_out",radius=4,beam=.009,waistAt=8)
    port(b,"optical_exit",(55,-231,0),(0,0,-90),r=48,clear=17)
    port(b,"cmos_exit",(-30,-316,0),(0,0,180),r=48,clear=17,depth=40)
    gratings_and_mirrors(b,c)
    instrument_cam(b.child("direct_detector",(55,-231,0),(0,0,90)),variant,streak)
    instrument_cam(b.child("aux_detector",(-30,-316,0)),"cmos")


def emitter(b,nm,name="optic",p=O,white=False,w=.7):
    b.site(name,p,kind="source",radius=7,outer=18,wavelength=nm,
           power=b.c.get("power",1),fwhm=145 if white else 0,beam=w,
           polarization=None if white else 0,on=b.c.get("on",True))


def control_box(b,p,w,d,h,label):
    q=b.child("controller",p)
    feet(q,O,w-32,d-28,7,7)
    q.box((0,0,7+h/2),(w,d,h),"black",bevel=4,hit=True)
    q.box((0,0,7+h),(w-4,d-4,3),GRAPHITE,bevel=1)
    q.label(label,(0,.17*d,8.62+h),w*.72,12,(0,0,180))
    for i in range(8):
        q.box((0,-.17*d+4*(i-3),8.55+h),(.55*w,2,.18),"rubber")
    q.box((.13*w,d/2,7+.58*h),(.5*w,1,.40*h),"darkglass")
    q.label("ON",(.13*w,d/2+.56,7+.58*h),.26*w,.18*h,FRONT,color="#80ed4f")
    q.cyl((-.26*w,d/2+4,7+.5*h),.2*h,11,"silver",AY,n=20)
    q.cyl((-.26*w,d/2+9,7+.5*h),.13*h,3,"plastic",AY,n=16)
    for s in (-1,1):
        for t in (-1,1):
            screw(q,(s*(w/2-12),t*(d/2-9),h+8.6),2.3)
    return q


def hazard_badge(b,x,y,z,w):
    # Warning label from the photos, rendered as geometry + a printed legend.
    b.box((x,y,z),(w,.53*w,.18),"#f1bb32",bevel=.08)
    b.label("LASER   APERTURE",(x,y,z+.15),w*.90,w*.14,(0,0,180),color="#141920")
    for s in (-1,1):
        b.box((x,y+s*.195*w,z+.1),(.9*w,.045*w,.03),"black")


def insight(b,c):
    """InSight X3+ enclosure. The paired beam spacing is an estimate."""
    h,w,d = c["height"],502,900.8
    feet(b,(0,-d/2,-h),399,758,h-107,25)
    b.box((0,-455,-38),(w-6,d-13,138),"#384250",bevel=10,hit=True)
    b.box((0,-455,35),(w-2,d-11,15),"black",bevel=7)
    b.box((0,-455,46),(w,d-10,36),"#617083",bevel=15,hit=True)
    b.label("Spectra-Physics",(158,-524,64.15),658,81,SIDE,color="#adb6c2")
    b.label("InSight  X3+",(248.13,-445,-31),430,74,RIGHT,color="#182432")
    b.label("InSight  X3+",(-248.13,-464,-31),430,74,(90,0,-90),color="#182432")
    b.box((0,-11,0),(178,9,53),"black",bevel=4)
    for name,x,nm in (("red",-40,c.get("wavelength",700)),("green",40,1040)):
        port(b,"out_"+name,(x,0,0),r=19,clear=7,depth=6.5)
        b.cyl((x,-5.75,0),7,.8,"blueglass",AY,n=24)
        emitter(b,nm,name,(x,0,0))
        hazard_badge(b,x,-57,64.1,51)
    b.label("TUNABLE",(-40,-5.8,-22),45,6,FRONT)
    b.label("FIXED", (40,-5.8,-22),39,6,FRONT)
    for s in (-1,1):
        for y in (-36,-426,-864):
            screw(b,(s*248,y,-86),3,AX)
        b.box((s*247,-87,-83),(3,89,18),"black")
    for z in (-4,-37,-69):
        b.cyl((-151,-901,z),10,7,"brass",AY,n=16)
        b.cyl((-151,-905,z),7,2,"black",AY,n=16)
    for x in (-46,87):
        fan(b,x,-899,-29,42)
    control_box(b,(-407,-664,-h),217,264,110,"Spectra-Physics")
    for i in (0,1):
        y=-412+i*38
        dest=-622+i*34
        z=54+21*i-h
        b.cyl((-247,y,-26),12,9,"brass",AX,n=6)
        b.cyl((-256,y,-26),8,15,"black",AX,n=24)
        b.cyl((-301,dest,z),9,11,"brass",AX,n=6)
        b.cable([(-263,y,-26),(-301-i*28,y,-26),(-324-i*44,y-45,-42+25*i),
                 (-279-i*14,-505,z+20),(-267-i*13,dest+38,z),
                 (-281,dest,z),(-298,dest,z)],5,"rubber")


def support(b,c,pos,stage=None):
    # A post mounted peripheral uses the same table taps, slide, fork and
    # locking screw as the Thorlabs optics, so it can be physically moved.
    if __package__:
        from .mounts import post
    else:
        from mounts import post
    return post(b,c,pos=pos,stage=stage)


def lamp(b,c,wl):
    r,d = (40.,140.) if wl else (24.,73.)
    m = support(b,c,(0,-.53*d,-r-4))
    m.box((0,-.53*d,-r),(1.18*r,22,8),"anodized",bevel=2,hit=True)
    m.cyl((0,-.61*d,0),r,.73*d,"anodized",AY,n=36,hit=True)
    for i in range(8):
        rim_y(m,-d*(.54+.056*i),r+2,r-.1,.019*d)
    rim_y(m,-.11*d,.73*r,.42*r,.23*d,"anodized",True)
    rim_y(m,-.226*d,.88*r,.44*r,.044*d,"steel")
    rim_y(m,-.48*d,r+.5,r-.2,2.8,"red")
    m.cyl((0,-4,0),r*.41,3,"blueglass",AY,n=32)
    m.cyl((0,-.96*d,0),.42*r,.09*d,"black",AY,n=24)
    m.cyl((0,-d,0),5.5,10,"steel",AY,n=20)
    m.label("WHITE LIGHT" if wl else "LED",(0,-.37*d,r+.05),.2*d,5,SIDE)
    emitter(m,c.get("wavelength",555),white=True,w=1.4 if wl else .95)


def laser(b,c):
    name = c.get("variant","opo")
    if name in ("wl","led"):
        return lamp(b,c,name=="wl")
    w,d,lower,upper,mat,top,badge,nm = {
        "msquared": (142,243.2,54,34,"aluminum","steel","SolsTiS",700),
        "tisa": (298,548,91,73,GRAPHITE,"black","Ti:sapphire",800),
        "opo": (216,380,76,65,COOL,GREY,"OPO",1150),
        "532": (78,179,39,31,"black","anodized","DPSS · 532 nm",532),
    }[name]
    if name=="532":
        feet(b,(0,-d*.50,-c["height"]),58,135,c["height"]-lower-7,10)
        b.box((0,-d*.50,-lower-3.5),(88,164,7),"steel",bevel=1,hit=True)
    else:
        feet(b,(0,-d*.5,-c["height"]),.74*w,.77*d,c["height"]-lower,14)
    h = lower+upper
    b.box((0,-d/2,(upper-lower)/2-2),(w,d-24,h-4),mat,bevel=4,hit=True)
    b.box((0,-d/2,upper-2),(w,d-24,4),top,bevel=1.7)
    port(b,"shutter_port",O,r=19,clear=6,depth=12)
    b.cyl((0,-10,0),5.95,1.5,"blueglass",AY,n=24)
    for x in (-w/2+7,w/2-7):
        for y in (-19,-d*.48,19-d):
            screw(b,(x,y,upper),2.1)
    nm = c.get("wavelength",nm)
    if name=="opo":
        q = port(b,"pump_port",(0,-d,0),(0,0,180),r=21,clear=7,depth=12)
        q.cyl((0,-10,0),7,1.3,"blueglass",AY,n=24)
        q.site("pump",kind="fiber_in",link=c["id"]+".optic",radius=6,outer=21)
        b.site("optic",kind="fiber_out",radius=6,opo=True,wavelength=nm,conversion=.12,beam=.85)
    else:
        emitter(b,nm)
    if name=="msquared":
        b.label("M²",(0,-154,upper+.13),57,48,SIDE,bg="#b71921")
        b.label("SolsTiS",(0,-74,upper+.13),82,23,SIDE,color="#262d36")
        b.box((68,-102,-9),(10,76,27),"brass",bevel=2)
        control_box(b,(0,-326,-c["height"]),140,109,63,"M²")
        for i,y in enumerate((-82,-120)):
            rear=-347+42*i
            h=37-c["height"]
            b.cyl((71,y,-8),6,11,"silver",AX,n=6)
            b.cyl((72,rear,h),6,11,"silver",AX,n=6)
            b.cable([(75,y,-8),(89,y,-8),(114-i*17,y-25,-15),(127-i*19,y-96,-57),
                     (126-i*21,rear+32,h-5),(94,rear,h),(76,rear,h)],4.5,"#29787e")
    else:
        for s in (-1,1):
            for k in range(8):
                b.box((.5*s*w,-.61*d,upper-h*(.80-.073*k)),(3,.54*d,.028*h),
                      "black" if name!="532" else GRAPHITE,bevel=.6)
            b.box((s*w*.43,-d*.5,upper+.11),(2,.63*d,.25),"steel")
        b.label(badge,(0,-.56*d,upper+.14),.48*d,.16*w,SIDE,
                color=GRAPHITE if name=="opo" else "#e8e6df")
        if name!="opo":
            fan(b,0,-d+12,0,h*.28)
    if name=="tisa":
        control_box(b,(0,-701,-c["height"]),198,137,75,"OSCILLATOR")
        for i in (-1,1):
            x=102*i
            b.cyl((x,-540,-36),11,12,"brass",AY,n=6)
            b.cyl((x,-555,-36),8,20,"black",AY,n=20)
            b.cyl((x,-683,35-c["height"]),10,11,"steel",AX,n=12)
            b.cable([(x,-560,-36),(x,-576,-36),(x+i*42,-613,-57),
                     (x+i*50,-664,-79),(x+i*22,-682,-94),(x,-683,35-c["height"])],
                     5.3,"rubber")
    if name=="532":
        control_box(b,(0,-264,-c["height"]),117,101,51,"LASER   DRIVER")
        b.cyl((38,-51,-21),5.3,10,"steel",AX,n=16)
        b.cyl((61,-271,30-c["height"]),6.1,12,"steel",AX,n=16)
        b.cable([(42,-51,-21),(66,-51,-21),(92,-101,-54),
                 (111,-177,-97),(101,-261,-98),(86,-270,30-c["height"]),
                 (67,-271,30-c["height"])],3.6)
    hazard_badge(b,0,-26 if name in ("532","msquared") else -49,upper+.12,min(54,w*.35))


def fc_end(b,end):
    """Coupling nut, keyed ferrule, and strain relief. Cable abuts -end."""
    for offset,r,length,mat,n in ((38,9,8,"steel",24),(31,7.2,7,"brass",24),
                                   (23,8,9,"steel",32),(16,5.8,6,"black",24),
                                   (7,4,14,"rubber",20)):
        b.cyl((0,offset-end,0),r,length,mat,AY,n=n,hit=True)
    for x,z in circle(7.9,18):
        b.cyl((x,23-end,z),.42,7,"steel",AY,n=6)
    for y in range(5,14,2):
        rim_y(b,y-end,4.48,3.95,.96)


def fiber(b,c):
    q = support(b,c,(0,-35,-24))
    # 30 mm cage mount, focusing objective and rear FC/PC termination.
    q.box((0,-35,0),(43,16,48),"anodized",bevel=2,hit=True)
    q.cyl((0,-25,0),16,4,"black",AY,n=36)
    rim_y(q,-14,11,6,18,"silver",True)
    rim_y(q,-19,11.35,10.85,2,"green" if c["kind"]=="fiber_in" else "blue")
    rim_y(q,-2.5,9.5,5,5,"anodized",True)
    q.cyl((0,-1.45,0),4.95,1.7,"blueglass",AY,n=32)
    q.cyl((0,-46.5,0),12.4,7,"black",AY,n=32,hit=True)
    q.label("FC", (0,-35,24.06),10,5)
    for x in (-15,15):
        for z in (-15,15):
            screw(q,(x,-27,z),2.8,AY)
    fc_end(q,92)
    q.site(kind=c["kind"],radius=4.9,outer=11,link=c.get("link"),beam=1.,f=8)


def detector(b,c):
    name = c["variant"]
    if name=="power":
        q = support(b,c,(0,-11,-30))
        q.box((0,-12,0),(55,18,60),"black",hit=True,bevel=5)
        rim_y(q,-1.6,19,5,3.2,"anodized",True)
        rim_y(q,-.4,6.3,5.2,.8,"steel")
        q.cyl((0,-1,0),5,1,"darkglass",AY,n=24)
        q.label("Si    POWER", (0,-2.98,24),35,5,FRONT)
        q.cyl((23,-12,-31),3,9,"black",n=12)
        q.cable([(23,-12,-34),(23,-14,-42),(30,-17,-51),(34,-27,-63),
                 (34,-38,-79),(34,-54,-86),(36,-70,-83)],1.9)
        q.site(kind="detector",radius=5,outer=28)
    elif name=="apd":
        staged = c.get("stage",False)
        q = support(b,c,(0,-46,-48 if staged else -27),stage="x" if staged else None)
        if staged:
            q.box((0,-46,-43),(43,58,10),"anodized",bevel=1,hit=True)
            for side in (-1,1):
                q.box((17*side,-46,-37.5),(3,53,2),"steel")
            q.box((25,-46,-42),(12,49,11),"black",bevel=.9)
            q.cyl((25,-76,-42),5.3,12,"steel",AY,n=24)
            q = q.child("axial")
            q.joint("axial",Y,-5,5,kind="slide",title="APD axial slide",step=.05)
            q.box((0,-46,-32),(41,48,10),"black",bevel=1,hit=True)
        q.box((0,-42,0),(56,64,54),"anodized",bevel=5,hit=True)
        rim_y(q,-5,21,9.8,10,"steel",True)
        rim_y(q,-1,17,9.5,2.2)
        q.cyl((0,-2,0),9.3,2.3,"blueglass",AY,n=32)
        q.cyl((0,-4,0),1,.3,"gold",AY,n=16)
        for x in (-15,15):
            q.cyl((x,-76,0),6.35,6,"steel",AY,n=6)
            q.cyl((x,-82,0),4.5,8,"brass",AY,n=20)
        for s in (-1,1):
            for z in range(-17,20,5):
                q.box((27.8*s,-44,z),(3,46,2),"black",bevel=.45)
            screw(q,(21*s,-42,26.8),2)
        q.label("APD",(0,-42,27.06),30,12,(0,0,180))
        q.label("DETECTOR", (0,-54,27.06),32,4,(0,0,180),color="#f4ab3b")
        q.site(kind="detector",radius=.5,outer=25)
    elif name=="flir":
        q = support(b,c,(0,-37,-22))
        q.box((0,-35,-18.5),(29,29,7),"steel",hit=True,bevel=1.3)
        q.box((0,-34,0),(35,35,32),"black",hit=True,bevel=2.4)
        q.box((0,-17,0),(35,4,32),"anodized",bevel=1.5)
        rim_y(q,-7.5,14.5,9,15,"anodized",True)
        rim_y(q,-1,14.6,10,2,"steel")
        q.box((0,-5,0),(11.4,.6,8.4),"blueglass")
        for s in (-1,1):
            for i in (-40,-37,-34,-31,-28,-25):
                q.box((17.5*s,i,0),(1.8,1.25,23),GRAPHITE,bevel=.33)
            for z in (-12,12):
                screw(q,(14*s,-14.9,z),1.4,AY)
        q.label("CAMERA", (0,-32,16.05),26,6,(0,0,180))
        q.box((7,-57,0),(11,14,8),"rubber",bevel=1)
        q.cyl((-7,-53,0),4,4,"silver",AY,n=12)
        q.cyl((-11,-52,11),1.1,.9,"green",AY,n=12)
        q.cable([(7,-61,0),(7,-71,0),(9,-81,-6),(12,-83,-38),
                 (15,-83,-87),(41,-82,-106)],2.1)
        q.site(kind="detector",radius=5.7,outer=16)
    else:
        raise ValueError(name)


def gemini(b,c):
    """176 × 44 × 54.5 mm common-path interferometer with sliding wedges."""
    q = support(b,c,(0,-22,-27.25))
    shell = q.child("cover")
    for y in (-2,-42):
        panel(shell,(0,y,0),176,54.5,4,12,DARK)
        rim_y(shell,y,13,5,5,"steel",True)
    for x in (-84,84):
        shell.box((x,-22,0),(8,36,54.5),DARK,hit=True,bevel=1)
    q.box((0,-22,-25),(163,36,4.5),"anodized",hit=True)
    shell.box((0,-22,25),(163,36,4.5),GRAPHITE,hit=True)
    shell.label("GEMINI",(-44,.05,8),60,11,FRONT)
    shell.label("NIREOS",(45,.05,7),38,8,FRONT,color="#efbe51")
    shell.box((53,-22,28),(11,14,3),"steel")
    for y in (-38,-6):
        for x in (-78,78):
            screw(shell,(x,y,27.1),2)
    q.box((0,-16,-19),(143,12,7.5),"steel",bevel=.5)
    slide = q.child("wedge_slide")
    slide.joint("delay",X,-25,25,kind="slide",step=.0005,title="Delay wedge travel")
    for side,holder in ((1,slide),(-1,q)):
        y = -22+side*7
        holder.box((0,y,-12),(71,12,7),"black",bevel=.6,hit=True)
        # Parallel slanted faces stay separated throughout the 50 mm sweep.
        verts=[(x,y+v,z) for z in (-9,9) for x,v in
               [(-33,-5 if side==-1 else -1),
                (33,-5), (33,5 if side==1 else 1),(-33,5)]]
        holder.mesh(verts,[(0,2,1),(0,3,2),(4,5,6),(4,6,7),(0,1,5),(0,5,4),
                           (1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,0,4),(3,4,7)],"glass")
    q.site(pos=(0,-22,0),kind="gemini",radius=5,outer=27,joint="delay",fsPerMm=30)


BUILDERS = dict(montana=montana, atto=atto, spec=spectrometer, insight=insight,
                laser=laser, opo=laser, gemini=gemini, detector=detector,
                fiber_in=fiber, fiber_out=fiber)


def build(b,c):
    BUILDERS[c["kind"]](b,c)
