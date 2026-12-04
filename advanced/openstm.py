"""Third-generation OpenSTM. Hardware derived from Weilin Ma's OpenSTM,
revision f418005, CC BY-SA 4.0 (see SOURCES.md). Local datum = metal base top.
"""
import math
import numpy as np
from kit import REFS
X=(0,90,0)
Z=(0,0,0)
HEAD=(98,-14,1122)

def screw(a,p,r,h,rot=Z):
    a.ring(p,r,r*.53,h,'anodized',rot,n=24)
    a.cyl(p,r*.54,h*.52,'black',rot,n=6)

def rail(a,p,h,axis=2):
    # Black anodized T-slot profiles with a recessed slot in each face.
    a.box(p,np.roll([13,13,h],axis-2),'anodized',bevel=.25)
    a.contact("box",p,np.roll([20,20,h],axis-2))
    for i in [-1,1]:
        for j in [-1,1]:
            d=np.roll([6.5*i,6.5*j,0],axis-2)
            a.box(d+p,np.roll([7,7,h],axis-2),'anodized',bevel=.55)

def bench(a):
    a.box((0,0,724),(640,520,32),'white',hit=True,bevel=3)
    for x in (-273,273):
        for y in (-210,210):
            a.box((x,y,368),(42,42,680),'brushed',hit=True,bevel=3)
            a.cyl((x,y,14),29,28,'rubber',hit=True)
    for x in (-240,240):
        for y in (-190,190):rail(a,(x,y,1140),800)
    for z in (750,1530):
        for x in (-240,240):rail(a,(x,0,z),360,1)
        for y in (-190,190):rail(a,(0,y,z),460,0)
    a.box((0,0,1025),(434,332,14),'wood',hit=True,bevel=3)
    a.box((0,0,1051),(418,306,38),'stone',hit=True,bevel=3)
    for x in (-202,202):
        for ysgn in (-1,1):
            y=159*ysgn
            a.box((x,y,1028),(24,14,20),'ember',bevel=3)
            a.box((x,175*ysgn,1528),(24,43,13),'ember',bevel=2)
            a.box((x,y,1320),(17,4,404),'rubber',hit=True,bevel=.6)
            for z in (1116,1525):
                a.box((x,y,z),(20,7,12),'black',bevel=1)
                a.cyl((x,y,z),3,9,'steel',(90,0,0))
            turn=np.linspace(0,32*math.pi,144)
            spring=[(x+5*math.cos(t),y+5*math.sin(t),1045+61*t/turn[-1]) for t in turn]
            a.cable([(x,y,1034),*spring,(x,y,1115)],.9,'steel',7)
            a.contact('cyl',(x,y,1076),(5.9,84))
    for i in range(3):
        z=1070+13*i
        for x in (13,183):
            for y in (-85,85):a.cyl((x,y,z+1.5),7,3,'rubber')
        a.box((98,0,z+8),(200,200,10),'brushed',hit=True,bevel=.7)

def electronics(a):
    pcb=a.child("controller",(-96,-27,1070))
    for i in range(3):
        z=14+i*16
        for x in (-44,44):
            for y in (-47,47):
                pcb.cyl((x,y,z-7),3,14,'brass',n=6)
                if i==2:screw(pcb,(x,y,z+2.3),2.7,3)
        pcb.box((0,0,z),(98,105,1.6),'pcb',hit=True,bevel=.4)
        for x in (-26,0,26):
            for y in (-25,0,25):
                pcb.box((x,y,z+1.8),(14,10,2),'plastic',bevel=.45)
                for s in (-1,1):
                    for k in range(10):
                        pcb.box((x-5.5+k*1.2,y+5.7*s,z+1),(0.5,1.5,.4),'steel')
                    for k in range(3):
                        px=x+10*s
                        pcb.box((px,y-4+k*4,z+1.4),(2.5,1.65,1.15),'chip',bevel=.18)
                        for off in (-1.1,1.1):
                            pcb.box((px+off,y-4+k*4,z+1.45),(.6,1.72,1.18),'steel')
        pcb.box((-48,0,z+4),(5,67,6),'plastic',bevel=.5)
    pcb.label("OpenSTM     /     CTRL",(-10,-41,46.88),49,4)
    for x in (-26,-12,2,16):
        pcb.cyl((x,42,52),5,10,'anodized')
        pcb.cyl((x,42,57.1),4.45,.2,'aluminum')
    for i in range(7):
        y=-36+12*i
        pcb.box((42,y,49),(6.1,6.1,4),'brass',bevel=.5)
        pcb.cyl((42,y,54.4),4,7,'gold',n=6)
        pcb.cyl((42,y,59.8),2.7,4,'steel')
        a.cable([(-54,y-27,1131),(-52,y-16,1171-i*3),(-36+4*i,7+i*7,1195-6*i),
                 (24,2+4*i,1148-i*2),(48,-22.1+i*2.7,1117),(60,-22.1+i*2.7,1117),
                 (74,-22.1+i*2.7,1117)],.62,'rubber')

def chassis(b,a):
    def cad(name,pos,rot=(90,0,0),body=a):
        b.cad(body,'openstm/3DModels/CNC/'+name+'.STEP','brushed',pos,rot)
    # The shell has a stepped seat; the upper ledge is 3 mm deep.
    shell=REFS/'openstm/3DModels/3DPrint/Shell.STL'
    raw=np.frombuffer(shell.read_bytes(),offset=84,dtype=[('v','<f4',(4,3)),('pad','u2')])
    v=raw['v'][:,1:].reshape(-1,3)[:,[0,2,1]]
    v=v[:,[1,0,2]]-[32.5,32.5,13] # cable slot faces the controller (-X)
    a.mesh(v,np.arange(len(v)).reshape(-1,3),'resin')
    a.contact('box',(0,0,-7),(65,65,12))
    for i in (-1,1):
        a.contact('box',(30.75*i,0,.5),(3.5,65,3))
        a.contact('box',(0,30.75*i,.5),(58,3.5,3))
    cad("Base",(0,0,-4))
    a.contact("box",(0,0,-4),(45,45,8))
    cad("Scanner_Mount",(-5,0,12))
    a.contact("box",(-5,0,12),(10,36,24))
    cad("Scanner_cover",(-8.5,0,15),(0,0,90))
    cad("Preamp_cover",(1,0,5.25),(90,-90,0))
    a.contact('box',(1,0,5.25),(2,36,10.5))
    for y in (-8,8):screw(a,(-12.2,y,15),2.45,2.6,X)
    for y in (-14.5,14.5):
        a.box((-10.5,y,12),(1,6.95,24),'cream',bevel=.10)
        for z in (3,21):screw(a,(-12,y,z),1.8,2,X)
    a.box((-10.5,0,3.5),(1,22,7),'cream',bevel=.10)
    for i,(y,z) in enumerate([(-14.5,15),(-9.7,3),(-4.85,3),(0,3),(4.85,3),(9.7,3),(14.5,15)]):
        a.cyl((-12,y,z),1.55,2,'gold',X)
        a.cyl((-13,y,z),1.28,.8,'steel',X)
        a.cable([(-13,y,z),(-16,y,z+1),(-20,y,3),(-20,-8.1+i*2.7,-2),
                 (-24,-8.1+i*2.7,-5)],.52,'rubber')
    a.cyl((-6.55,0,15),5.8,.78,'brass',X)
    a.cyl((-3,0,15),2.45,6.4,'anodized',X)
    a.ring((.8,0,15),1.68,.24,1.32,'gold',X)
    # Platinum tip faces the sample horizontally. No vertical Z crash axis.
    a.cyl((3,0,15),.15,3.4,'silver',X,hit=True)
    a.cyl((4.92,0,15),.15,.44,'silver',X,r2=.004,hit=True)
    cad('PZM_Base',(12.5,0,4),(90,0,90))
    a.contact('box',(12.5,0,4),(20,36,8))
    # Sample connector board on the raised end of the slide.
    a.box((12.5,13,6.68),(18,8.9,1.36),'cream',bevel=.08)
    for x in (6.5,18.5):
        for y in (10.25,15.75):screw(a,(x,y,8.35),1.7,2)
    for x in (10.5,14.5):
        a.cyl((x,12,8.2),1.37,1.6,'gold')
        a.cable([(x,12,9),(x,18,11),(x-2,20,7),(x,20,-1)],.5)
    a.box((12,0,4.05),(15,6.8,2.1),'steel',bevel=.25)
    a.box((12.5,-7.5,4.1),(1.7,5,1.7),'cream',bevel=.05)
    stage=a.child('slider').joint('approach',(-1,0,0),0,2.1,kind='slide',
            mass=.006,title='Piezo slider · advance toward tip')
    stage.box((13,0,5.8),(12,7,1.4),'steel',bevel=.16)
    cad("Sample_Table",(13,0,8.5),(90,0,90),stage)
    stage.box((13,0,11.05),(10,15,1.1),'cream',bevel=.1,hit=True)
    for y in (-3.5,3.5):screw(stage,(16.4,y,12.6),1.72,2)
    # Fixed magnet and removable carrier sit side-by-side, never tip-first.
    stage.box((11.7,0,14.1),(2,10,5),'silver',hit=True,bevel=.12)
    holder=stage.child('holder').joint('lift_sample',(0,0,1),0,18,kind='slide',
        mass=.0009,title="Lift magnetic sample")
    carrier=holder.child("specimen").joint('transfer',(0,-1,0),0,56,kind='slide',
        title="Sample to front nest",mass=.00095)
    carrier.box((9.7,0,14.1),(2,10,5),'steel',hit=True,bevel=.11)
    carrier.box((8.02,0,14.65),(1.36,7,3.9),'graphite',bevel=.07,hit=True)
    a.box((9.7,-56,-.7),(18,22,24.6),'anodized',bevel=1,hit=True)
    for y in (-64,-48):screw(a,(9.7,y,11.78),1.4,.36)
    a.label("HOPG",(9.7,-67.06,-.3),10,2.4,(90,0,0))
    a.box((0,76,-7),(60,60,12),'plastic',bevel=1,hit=True)
    raise_lid=a.child('vertical').joint('lift_cover',(0,0,1),0,38,
        kind='slide',mass=.01,title='Dust cover · lift')
    hood=raise_lid.child('hood').joint('park_cover',(0,1,0),0,76,
        start=76,kind='slide',mass=.039,title='Dust cover · to back tray')
    for s in (-1,1):
        hood.box((27.45*s,0,19),(3,57.9,40),'cover',hit=True,bevel=.19)
        hood.box((0,27.45*s,19),(51.9,3,40),'cover',hit=True,bevel=.19)
    hood.box((0,0,40.5),(57.9,57.9,3),'cover',hit=True,bevel=.4)
    b.motor('lab.approach')
    a.site('tip',(5.14,0,15))
    carrier.site('sample',(7.34,0,15))

def openstm(b):
    for mat,col,m,r in [('wood','#b79569',.02,.58),('stone','#93989c',.05,.58),
            ('ember','#dd5c1f',.18,.41),('resin','#dbccb0',.04,.45),
            ('cream','#dfcb99',.13,.39),('pcb','#146443',.2,.36),('chip','#98774f',.2,.45),
            ('graphite','#34363f',.48,.23),('cover','#e9ebe8',.04,.29)]:
        b.material(mat,col,m,r)
    root=b.base()
    bench(root);electronics(root)
    chassis(b,root.child('head',HEAD))
    b.robot=(98,-70,1110)
    b.view('Isolation stand',(565,-2154,1429),(0,0,804))
    def view(label,offset,target=Z,hide=()):
        b.view(label,(np.array(HEAD)+offset).tolist(),(np.array(HEAD)+target).tolist(),hide)
    view("Microscope",(72,-98,72),(0,6,12))
    view("Dust cover",(74,-182,140),(0,6,23))
    view("Tip and sample",(12,-27,21),(4.3,0,14.5),['lab.hood'])
    view("Signal board",(-101,-95,77),(-1,0,10),['lab.hood'])
    view("Suspended deck",(-175,-520,265),(-108,0,10))
    L,Y,A,H,D=('lab.'+s for s in ['lift_cover','park_cover','approach','lift_sample','transfer'])
    zero=(0,.10);out=(76,.12);unloaded=(56,.1);off=(0,.015)
    b.gate(Y,{L:(33,5.15)},'Lift the cover above the scanner block.')
    b.gate(L,[{Y:out,H:zero,A:off},{Y:(0,.025),H:zero,A:off}],
           'Retract the slider and align the cover over a seat.')
    b.gate(H,[{Y:out,L:zero,D:x,A:off} for x in [zero,unloaded]],
           'Park the cover and retract the slider. Align the carrier above a nest.')
    b.gate(D,{Y:out,L:zero,H:(16,2.15),A:off},'Lift the magnet above the shell first.')
    b.gate(A,{L:zero,Y:zero,D:zero,H:zero},'Load the sample and close the dust cover.')
    take_off=[('Lift above the scanner',{L:(38,.28)}),
              ('Move to the back tray',{Y:out}),
              ('Set the cover down',{Y:out,L:zero})]
    close=[('Lift the empty cover',{L:(38,.3)}),('Center over the shell',{Y:(0,.02)}),
           ('Seat the cover inside the lip',{Y:(0,.02),L:zero})]
    release=[('Lift the sample off the table',{H:(18,.1)}),
             ('Carry to the front nest',{D:unloaded}),
             ('Set the sample down',{D:unloaded,H:zero})]
    load=[('Raise the sample from the front nest',{H:(18,.1)}),
          ('Align over the magnet',{D:zero}),
          ('Seat the sample facing the tip',{D:zero,H:zero})]
    b.task('unload','Remove the sample','Release the magnet and park the graphite sample clear of the tip.',
           release,view='Microscope')
    b.task('load','Load and advance',
           'Seat the sample, close the hood, then reduce the mechanical gap from 2.2 mm to 0.1 mm.',
           load+close+[('Advance to a 0.10 mm gap',{A:(2.1,.01),D:zero,H:zero})],
           start={D:56},view='Dust cover')
    b.task('retract','Retract and uncover','Retract the piezo slider, then move the dust cover into its tray.',
           [('Back away from the tip',{A:off})]+take_off,start={Y:0,A:2.1},view='Dust cover')
    b.notes=['Weilin Ma’s third-generation OpenSTM, CC BY-SA 4.0. CAD for the six machined blocks and the lower shell.',
             'The back tray, sample nest and guided paths are fixtures for this benchmark. The frame, stone and cable routes are static.',
             'The assembly and magnetic retention are approximated. Motion stops at a 100 μm gap. This task scores coarse approach only; the tunnel current and atomic image are not simulated.']
