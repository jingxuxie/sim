"""Optical trains in drawing coordinates: east/right, north/up, mm."""
import math
import numpy as np
from bench import Bench
import mounts, machines, furniture, drivers, cards

E=(1,0); W=(-1,0); N=(0,1); S=(0,-1)
NE=(1,1); SW=(-1,-1); NW=(-1,1); SE=(1,-1)
Z=(0,0,1); D=(0,0,-1)


def unit(p):
    p=np.array((*p,0) if len(p)==2 else p,dtype=float)
    return p/np.linalg.norm(p)


class Layout(Bench):
    def __init__(self,id,w,d):
        super().__init__(id)
        self.w=w;self.d=d
        self.level=130
        self.group="Main table"
        self.origin=[0,0,0]
        self.place("table","table","Isolated optical table",(w/2,d/2,0),N,w=w,d=d)

    def place(self,id,kind,title,p,direction=N,**kw):
        n=unit(direction)
        yaw=math.degrees(math.atan2(-n[0],n[1]))
        pitch=math.degrees(math.asin(n[2]))
        if len(p)==2:p=(*p,self.level)
        x,y,z=[float(a+b) for a,b in zip(p,self.origin)]
        c=dict(id=id,kind=kind,title=title,pos=[x,y,z],height=p[2],yaw=yaw,pitch=pitch,
               group=self.group,grid=[25*round(a/25)-a for a in (x,y)])
        c.update(kw)
        b=self.add(c)
        if kind in ('table','board','pole','hood','tube','services'): furniture.build(b,c)
        elif kind in ('laser','opo','insight','detector','montana','atto','spec','fiber_in','fiber_out','gemini'):
            machines.build(b,c)
        else:mounts.build(b,c)
        return b

    def bend(self,id,title,p,src,dst,kind="mirror",**kw):
        return self.place(id,kind,title,p,unit(dst)-unit(src),**kw)

    def lift(self,id,title,p,axis,z1,z2,side):
        # The schematic step represents the vertical leg of a periscope.
        vert=Z if z2>z1 else D
        self.bend(id+"1",title+" · first mirror",(*p,z1),axis,vert,periscope=side)
        self.bend(id+"2",title+" · second mirror",(*p,z2),vert,axis,periscope=-side)
        self.place(id,"pole",title+" · column",(p[0]-65*side*axis[1],p[1]+65*side*axis[0],0),
                   length=max(z1,z2)+62)

    def preset(self,title,joints=None,settings=None,detector=None):
        self.presets.append(dict(title=title,q=joints or {},settings=settings or {},detector=detector))


def atto(fiber=False):
    t=Layout("atto-fiber" if fiber else "atto-free",3500,2050)
    a,m=t.place,t.bend
    t.group="Tunable & fixed lasers"
    a("x3","insight","Spectra-Physics InSight X3+",(935,300),E,wavelength=700)
    # The shared flag spans both output ports, as drawn.
    a("shutter","dump","Two-beam shutter",(1000,300),W,out=not fiber,dual=True)
    m("fix1","Fixed output fold",(1090,260),E,N)
    a("fhwp","hwp","Fixed output λ/2",(1090,476),S)
    m("fpbs","Fixed output PBS",(1090,622),N,W,"bs",pbs=True)
    m("fix2","Fixed return fold",(1090,775),N,W)
    a("fix_i","iris","Fixed return iris",(935,775),E)
    m("fix3","Fixed output dogleg",(810,775),W,N)
    a("fix_j","iris","Dogleg iris",(810,861),S)
    m("fix4","Main rail fold",(810,950),N,E)
    m("tun1","Tunable output fold",(1215,340),E,N)
    a("thwp","hwp","Tunable output λ/2",(1215,515),S,angle=45)
    m("tpbs","Tunable output PBS",(1215,640),N,E,'bs',pbs=True)
    m("tun2","Tunable return fold",(1510,640),E,N)
    for i,y in enumerate([732,838]):
        a("tun_i"+str(i),"iris","Tunable alignment "+str(i+1),(1510,y),S)
    m("tun_pick","Select tunable laser",(1510,950),N,E,"flip_mirror")
    a("rail","iris","Main rail iris",(1680,950),W,baseAngle=180)
    a("vnd","nd","Continuous ND attenuator",(2580,950),W,baseAngle=180)
    t.group="Fiber launchers"
    a("ms","laser","M Squared SolsTiS",(1680,204),E,variant='msquared',wavelength=700)
    a("chop1","chopper","SolsTiS chopper",(1840,204),W)
    m("ms_fold1","SolsTiS fold 1",(2050,204),E,N)
    m("ms_fold2","SolsTiS fold 2",(2050,503),N,W)
    a("ms_fc","fiber_in","SolsTiS objective & fiber",(1830,503),E)
    a("green","laser","532 nm DPSS",(2440,204),E,variant='532')
    m("g1","DPSS fold 1",(2690,204),E,N)
    a("chop2","chopper","DPSS chopper",(2690,362),S)
    m("g2","DPSS fold 2",(2690,503),N,W,baseAngle=180)
    a("green_fc","fiber_in","532 nm fiber",(2480,503),E,link='port.optic' if fiber else None)
    t.group="Transfer tubes & periscopes"
    m("ex_up","Excitation rail end",(2930,950),E,S,baseAngle=180)
    t.lift('up','Excitation lift',(2930,730),S,130,525,-1)
    m("ex_tube","To raised board",(2930,420,525),S,E)
    a("ex_tube_i","iris","Tube inlet",(3325,420,525),W,sign=-1)
    a("ret_i","iris","Tube outlet",(3400,502,525),E)
    m("ret_m","Return fold",(3245,502,525),W,N)
    t.lift("down","Collection drop",(3245,730),N,525,230,-1)
    if not fiber:a("tube","tube","Transfer tubes",(3530,461,525))

    t.group="Detection"
    t.level=230
    m("d1","Collection switch rail",(3245,1085),N,W)
    m("time","Select GEMINI",(3125,1085),W,N,"flip_mirror",out=True)
    m("ultra","Select streak camera",(2940,1085),W,N,"flip_mirror",out=True)
    m("sm1","Spectrometer fold 1",(2515,1085),W,N)
    m("sm2","Spectrometer fold 2",(2515,1265),N,E)
    for i,x in enumerate([2605,2700]):
        a("sp_i"+str(i),"iris","Spectrometer iris "+str(i+1),(x,1265),W)
    m("sm3","Spectrometer fold 3",(2810,1265),E,N)
    m("sm4","Slit fold",(2810,1530),N,W)
    a("focus","stage_lens","Slit lens · 125 mm",(2660,1530),E,f=125)
    a("spec","spec","Spectrometer · CCD / CMOS",(2535,1530),E,variant='ccd',port_out=90,fiber=fiber)
    m("t1","Interferometer fold 1",(3125,1340),N,E)
    m("t2","Interferometer fold 2",(3330,1340),E,N)
    a("t_i","iris","Interferometer entrance",(3330,1450),S)
    a("gemini","gemini","GEMINI interferometer",(3330,1580),S)
    a("t_j","iris","APD acceptance",(3330,1740),S)
    a("apd","detector","Avalanche photodiode",(3330,1865),S,variant="apd")
    m("s1","Streak launch",(2940,1950),N,W,baseAngle=180)
    a("s_i","iris","Streak high rail iris",(2230,1950),E)
    t.lift("sd","Streak drop",(1975,1950),W,230,130,1)
    t.level=130
    a("s_j","iris","Streak low rail iris",(1670,1950),E)
    m("s2","Streak slit fold",(1350,1950),W,S)
    a("s_l","stage_lens","Streak lens · 150 mm",(1350,1810),N,f=150)
    a("streak","spec","Spectrometer · streak / CMOS",(1350,1660),N,variant="streak",port_out=90)
    t.group="Raised board"
    t.origin=[4080,640,400]
    t.level=125
    a("board","board","Removable breadboard",(-75,-155,0),w=800,d=650,cage=not fiber)
    a("cryo","atto","attocube attoDRY2100",(0,0),S)
    a("cold_i","iris","Cold axis iris",(0,-93),S,compact=True)
    y=-239 if fiber else -142
    # On the free-space board the closest tap sits directly under the
    # thumbscrew. Aim the fork farther east to leave room for bit withdrawal.
    m("img_pick","Imaging pickoff",(0,y),S,E,"flip_mirror" if fiber else "flip_bs",
      out=True,baseAngle=0 if fiber else 18)
    a("led","laser","White LED",(114,y+105),S,variant='led',on=False,sign=-1)
    m("led_bs","Camera combiner",(114,y),S,W,"bs")
    a("flir","detector","Camera",(210,y),W,variant="flir")

    if not fiber:
        a("port_i","iris","Excitation entrance",(-438,-220),W,compact=True)
        a("exit_i","iris","Detection exit",(-395,-138),E,baseAngle=180)
        m("r1","Board inlet",(-350,-220),E,S)
        m("r2","Spatial filter fold",(-350,-418),S,E,baseAngle=180)
        a("b1","iris","Input iris",(-245,-418),W)
        a("l1","lens","Spatial focus · 75 mm",(-160,-418),W,f=75,cage=True)
        a("pinhole","pinhole","Fourier plane pinhole",(-85,-418),W,cage=True,radius=.030)
        a("l2","lens","Recollimator · 100 mm",(15,-418),W,f=100,cage=True)
        a("b2","iris","Output iris",(105,-418),W)
        m("r3","Spatial filter outlet",(210,-418),E,N)
        a("stop","dump","Board beam dump",(210,-350),S,out=True,sign=-1)
        a("clean","flip_filter","Excitation bandpass",(210,-283),S,min=650,max=710,out=True)
        m("r4","Pump fold",(210,-218),N,W)
        a("b3","iris","Injection iris",(115,-218),E,compact=True)
        m("bs","Injection beamsplitter",(0,-218),W,N,'bs')
        m("r5","Collection fold",(0,-319),S,W)
        m("r6","Collection dogleg",(-222,-319),W,N)
        m("r7","Tube return",(-222,-138),N,W)
        t.preset("Tunable · CCD spectrum",detector="spec.ccd")
        t.preset("Fixed output · sample",{"tun_pick.flip":90},detector="cryo.sample")
        t.preset("Tunable · streak camera",{"ultra.flip":0},detector="streak.streak")
        t.preset("Tunable · GEMINI / APD",{"time.flip":0},detector="apd.optic")
    else:
        a("port","fiber_out","Excitation collimator",(-51,-406),W,baseAngle=-90)
        a("atten","nd_wheel","Launch wheel",(-181,-406),E)
        m("f1","Input fold",(-347,-406),W,N)
        a("half","hwp","λ/2 transverse stage",(-347,-324),S,stage=True)
        a("quarter","qwp","λ/4 transverse stage",(-347,-239),S,stage=True)
        m("f2","Pump fold",(-347,-157),N,E)
        m("bs","Injection beamsplitter",(0,-157),E,N,"bs")
        m("r1","Collection fold",(0,-319),S,E)
        m("r2","Fiber fold",(225,-319),E,S)
        a("receive","fiber_in","Collection fiber",(225,-404),N,link="spec.fiber")
        t.preset("DPSS fiber · CCD spectrum",detector="spec.ccd")
        t.preset("SolsTiS fiber · CCD spectrum",settings={"green_fc.optic":{"link":None},
                 "ms_fc.optic":{"link":"port.optic"}},detector="spec.ccd")
        t.preset("DPSS fiber · circular polarization",{"quarter.rotate":45},detector="cryo.sample")
    t.preset("White LED · Camera",{"img_pick.flip":0},{"led.optic":{"on":True}},detector="flir.optic")
    t.group="Table & light shields"
    t.origin=[0,0,0]
    a("hood","hood","Removable blackout panels",(0,0,0),model=t.id)
    a("services","services","Fiber leads & wiring",(0,0,0),model=t.id)
    drivers.rack(t)
    cards.rack(t)
    return t


def montana():
    t=Layout("montana",3050,2400)
    a,m=t.place,t.bend
    t.group="Sources"
    a("tisa","laser","Ti:sapphire pump",(160,1115),N,variant="tisa",wavelength=800)
    a("opo","opo","Optical parametric oscillator",(160,1570),N,wavelength=1150)
    off=(970,225)
    m("opo_turn","OPO fold",(160,1785),N,off)
    a("wl","laser","Broadband white source",(1480,2200),S,variant="wl")
    m("wl1","Broadband · first fold",(1480,2130),S,W)
    m("wl2","Broadband · second fold",(1130,2130),W,S)
    m("opo_pick","Select OPO",(1130,2010),off,S,"flip_mirror",out=True)
    a("green","laser","532 nm DPSS",(1480,1810),N,variant="532")
    m("green_m","Pump fold",(1480,1905),N,W)
    a("clean","flip_filter","532 nm cleanup",(1325,1905),E,min=522,max=542)
    m("pump_pick","Select DPSS",(1130,1905),W,S,"flip_mirror")
    t.group="Excitation"
    for id,k,y,title in [
        ("entry","iris",1830,"Entrance iris"),("stop","dump",1760,"Excitation dump"),
        ("pump_spec","spec_wheel",1685,"Pump spectrum"),("pump_pol","hwp",1625,"Pump polarization"),
        ("align","iris",1565,"Alignment iris"),("nd1","nd_wheel",1505,"ND wheel 1"),
        ("nd2","nd_wheel",1450,"ND wheel 2"),("nd3","nd_wheel",1395,"ND wheel 3")]:
        a(id,k,title,(1130,y),N,compact=True,out=k=="dump")
    folds=[(1130,1320),(940,1320),(940,1235),(715,1235),(810,1160)]
    prev=S
    for i,pt in enumerate(folds):
        dst=SW if i==4 else np.subtract(folds[i+1],pt)
        m("ex"+str(i+1),"Steering mirror "+str(i+1),pt,prev,dst)
        prev=dst
    a("ex_iris","iris","Expander iris",(755,1105),NE)
    a("exp1","lens","Expander input · 75 mm",(705,1055),NE,f=75)
    a("stop_xy","iris","Transverse stop",(652,1002),NE,stage=True)
    a("exp2","stage_lens","Expander output · 125 mm",(705-200/2**.5,1055-200/2**.5),NE,f=125)
    m("meter_pick","Sample power pickoff",(483,833),SW,N,"flip_mirror",out=True)
    a("meter_l","lens","Power sensor lens",(483,1015),S,f=125)
    a("meter","detector","Power meter head",(483,1140),S,variant="power",baseAngle=90)
    a("launch","iris","Launch iris",(421,771),NE)
    m("m1","Polarization rail · entry",(370,720),SW,SE)
    t.group="Cryostation & imaging"
    a("led2","laser","LED 2 · illumination",(590,64),E,variant='led',on=False,baseAngle=180)
    m("led2_fold","LED 2 fold",(872,64),E,N)
    m("led2_bs","LED 2 combiner",(872,218),N,SE,'flip_bs',out=True)
    m("m2","Polarization rail · exit",(990,100),SE,NE)
    for i,u in enumerate([55,220]):
        a("window"+str(i),"iris","Window iris "+str(i+1),(990+u,100+u),SW)
    m("bs","Sample beamsplitter",(1280,390),NE,NW,"bs")
    a("cryo","montana","Montana Cryostation",(1200,470),SE)
    a("tube_l","lens","Imaging lens · 300 mm",(1340,330),NW,f=300)
    m("collect_pick","Select detection train",(1420,250),SE,NE,"flip_mirror")
    m("flir_bs","LED 1 combiner",(1490,180),NE,NW,"bs")
    a("flir","detector","Camera",(1340+300/2**.5,330-300/2**.5),NW,variant="flir")
    a("led1","laser","LED 1 · camera illumination",(1250,50),E,variant='led',on=False,baseAngle=180)
    m("led1_fold","LED 1 fold",(1360,50),E,NE)
    a("led1_field","iris","LED 1 field stop",(1425,115),SW)

    t.group="Collection relay"
    m("c1","Image relay 1",(1520,350),NE,SE)
    m("c2","Image relay 2",(1760,110),SE,NE)
    m("c3","Image relay 3",(1940,290),NE,NW)
    a("c_iris","iris","Relay iris",(1890,340),SE)
    ds=1050/2**.5-600
    a("c_lens","lens","Relay lens · 750 mm",(1940-ds,290+ds),SE,f=750)
    a("pick_iris","iris","Fiber alignment iris",(1715,515),SE)
    m("fiber_pick","Select main relay",(1660,570),NW,E,"flip_mirror")
    m("fib1","Fiber relay 1",(1530,700),NW,E)
    m("fib2","Fiber relay 2",(1660,700),E,N)
    a("fiber","fiber_in","Auxiliary fiber",(1660,845),S)
    for i,mn in enumerate([550,600,650]):
        a("lp"+str(i),"flip_filter",f"Long pass · {mn} nm",(1785+i*93,570),W,min=mn,out=i>0)
    m("c4","Filter rail inlet",(2140,570),E,N)
    for i,(y,f) in enumerate([(685,100),(885,100),(1060,175)]):
        a("cl"+str(i),"flip_lens","Relay lens · "+str(f)+" mm",(2140,y),S,f=f,out=i==2)
    for i,y in enumerate([762,1225]):
        a("ci"+str(i),"iris","Detection iris "+str(i+1),(2140,y),S,compact=True)
    for i,y in enumerate([965,1145]):
        a("cw"+str(i),"spec_wheel","Analysis wheel "+str(i+1),(2140,y),S,compact=True)
    m("c5","Analyzer rail inlet",(2140,1320),N,E)
    a("retarder","qwp","Retarder",(2265,1320),W)
    a("analyzer","polarizer","Analyzer",(2390,1320),W)
    t.group="Detection"
    m("g2_pick","Select correlation fiber",(2560,1320),E,N,"flip_mirror",out=True)
    a("g2","fiber_in","g² correlation fiber",(2560,1550),S)
    m("to_spec","Spectrometer relay",(2670,1320),E,S)
    a("objective_l","stage_lens","Slit focus · 250 mm",(2670,1120),N,f=250)
    m("apd_pick","Select APD",(2670,975),S,W,"flip_mirror",out=True)
    a("apd","detector","XY avalanche photodiode",(2565,975),E,stage=True,variant='apd')
    a("spec","spec","Spectrometer · CCD / CMOS",(2670,870),N,variant="ccd",port_out=90,cream=True)
    t.group="Table & light shields"
    a("hood","hood","Removable blackout panels",(0,0,0),model=t.id)
    a("services","services","Fiber leads & wiring",(0,0,0),model=t.id)
    drivers.rack(t)
    cards.rack(t)
    import assembly
    assembly.drawer(t)
    t.preset("DPSS · emission spectrum",detector="spec.ccd")
    t.preset("Broadband spot · Camera",{"pump_pick.flip":90,"collect_pick.flip":90},detector="flir.optic")
    t.preset("OPO · power meter",{"pump_pick.flip":90,"opo_pick.flip":0,"meter_pick.flip":0},detector="meter.optic")
    t.preset("DPSS · photon counting",{"apd_pick.flip":0},detector="apd.optic")
    t.preset("DPSS · g² fiber",{"g2_pick.flip":0},detector="g2.optic")
    t.preset("DPSS · auxiliary fiber",{"fiber_pick.flip":90},detector="fiber.optic")
    t.preset("LED 1 · inspect sample",{"collect_pick.flip":90,"stop.flip":0},{"led1.optic":{"on":True}},detector="flir.optic")
    t.preset("LED 2 + DPSS · Camera",{"led2_bs.flip":0,"collect_pick.flip":90},
             {"led2.optic":{"on":True}},detector="flir.optic")
    t.preset("LED 2 + broadband · Camera",
             {"pump_pick.flip":90,"led2_bs.flip":0,"collect_pick.flip":90},
             {"led2.optic":{"on":True}},detector="flir.optic")
    return t
