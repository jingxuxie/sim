"""Shared lithography layout, mm in the local chip frame.

The A/B pair is the working pair. The other row makes pad selection
observable both at the table and through the microscope.
"""
def pattern(asset):
    if asset=='probe':
        return [(x,y) for y in (-.35,.32) for x in (.20,1.05)]
    return [(x,y) for y in (0.,.70) for x in (-1.,1.)]


def artwork(a,asset):
    a.use('chip')
    names={'probe':['left_pad','right_pad'],'bonder':['bond_pad_1','bond_pad_2']}[asset]
    for i,(x,y) in enumerate(pattern(asset)):
        if i<2:a.site(names[i],(x,y,.5))
        a.box('Gold pad '+chr(65+i),(x,y,.50045),(.2,.2,.0009),'gold',0)
        a.text('Lithography '+chr(65+i),chr(65+i),(x,y-.195,.50055),.105,'gold','top')
    if asset=='probe':
        a.box('Thin film resistor',(.625,-.35,.5004),(.652,.032,.0007),'darkmetal',0)
    a.use('base')


def c_mount(a,p):
    x,y,z=p
    up=(0,0,1)
    a.turn('C mount photo relay',p,up,[(-2,13),(4,15),(8,15),(9,13),(26,13),(29,17),(37,17)],'black',96)
    a.cyl('Camera lock collar',(x,y,z+17),up,14,11,'graphite',72)
    a.cyl('Sensor flange',(x,y,z+37),up,18,4,'steel')
    a.box('Color CMOS camera',(x,y,z+56),(48,48,35),'darkmetal',2.8,True)
    for t in range(4):
        a.box('Cooling vane',(x,y,z+66+t*2),(50,50,1.2),'black',.4)
    for i in (-1,1):
        for j in (-1,1):a.screw('Mounting socket',(x+19*i,y+19*j,z+73.5),up,1.6)
    a.text('Camera identification','CMOS    USB 3.0',(x,y-24.1,z+55),3,'paper')
    a.cyl('Activity light',(x+16,y-24,z+46),(0,-1,0),1,.6,'green')
    a.box('USB recess',(x,y+24,z+57),(13,.8,8),'black',1)
    a.site('camera_center',(x,y,z+55))
