"""Montana alignment iris kit: a sliding drawer and six independently free parts.

The shank fits through the real washer and fork into one of three table taps.
Welds model docking / the threaded stud, not contact between thread crests.
The unlocked TR3 post slides through a hollow PH3E. Distances in mm.
"""
from math import sin, cos, radians
import numpy as np
import mujoco as mj
from bench import O, q
from fasteners import cf125, drive, thread, wrench_head
from mounts import grip, iris_head

X = 790
OFFSET = 35
TAPS = (275, 300, 325)
STACK = ("kit_holder", "kit_fork", "kit_washer", "kit_bolt", "kit_post", "kit_iris")
HOLDER,FORK,WASHER,BOLT,POST,IRIS = STACK
PULL = 180


def tapped_surface(b,w,d):
    """Only the three installation taps have depth. Square contact bores,
    6.2 wide, 12 deep. Keep a solid, thick skin everywhere else."""
    def slab(x1,x2,y1,y2,top=0):
        b.contact('box',((x1+x2-w)/2,(y1+y2-d)/2,(top-282.5)/2),
                  (x2-x1,y2-y1,282.5+top))
    x=X+OFFSET
    a,c=x-3.1,x+3.1
    slab(0,a,0,d)
    slab(c,w,0,d)
    start=0
    for y in TAPS:
        slab(a,c,start,y-3.1)
        slab(a,c,y-3.1,y+3.1,-12)
        start=y+3.1
    slab(a,c,start,d)


def housing(b):
    # Cabinet suspended just under the front rail. Rear mounting flange,
    # folded case, ball guides and a full-extension drawer with a D pull.
    for sign in (-1,1):
        b.box((sign*136,4,32),(5,149,66),"anodized",hit=True,bevel=.9)
        b.box((sign*144,4,66.1),(20,149,2.5),"steel",hit=True,bevel=.4)
        b.box((sign*132,5,23),(3,142,30),"steel",hit=True,bevel=.5)
        for y in (-48,56):
            b.cyl((sign*147,y,62.8),3.9,4,'black')
    b.box((0,4,0),(266,149,3),"anodized",hit=True,bevel=.7)
    b.box((0,76,32),(267,4,65),"anodized",hit=True)
    tray=b.child('tray').joint('pull',(0,-1,0),0,PULL,kind='slide',mass=1.45,
                               step=1,title="Drawer extension")
    for sign in (-1,1):
        # Middle runners follow the tray at half extension.
        follower=b.child('runner'+str(sign))
        follower.driver('pull',(0,-1,0),.5,kind='slide')
        follower.box((sign*129,3,22),(3,140,26),"brushed",bevel=.5)
        tray.box((sign*126,0,21),(3,144,23),"steel",hit=True,bevel=.4)
        tray.box((sign*122.5,0,22),(3,144,38),"anodized",hit=True)
        for y in (-54,56):
            tray.cyl((sign*128,y,22),2.2,1.1,"silver",(0,90,0),n=16)
    tray.box((0,0,5),(243,144,4),"black",hit=True)
    tray.box((0,70.4,23),(243,3,36),"anodized",hit=True)
    tray.box((0,-75,32),(276,6,64),"#395269",hit=True,bevel=1.6)
    tray.box((0,0,8),(241,136,2),"rubber",hit=True)
    tray.box((0,0,14),(241,2,10),"#2e3941",hit=True,bevel=.5)
    for x in (-34,4,40):
        tray.box((x,-34,14),(2,65,10),"#2e3941",hit=True,bevel=.5)
    tray.box((0,34,14),(2,65,10),"#2e3941",hit=True,bevel=.5)
    for x in (-39,39):
        tray.cyl((x,-92.7,32),5.5,30,"brushed",(90,0,0),hit=True)
        tray.cyl((x,-79.7,32),8,3,"silver",(90,0,0))
    tray.cyl((0,-107.3,32),5.5,88,"brushed",(0,90,0),hit=True)
    tray.label('ALIGNMENT',(-88,-78.07,34),54,9,(90,0,0))
    tray.label('IRIS    /    25 mm',(88,-78.07,34),55,8,(90,0,0))
    for x,y,text in [(-62,8,'PH3E'),(62,8,'TR3'),(-80,-60,'CF125'),(-15,-60,'M6 × 12'),
                     (22,-60,'WASHER'),(82,-60,'ID25')]:
        tray.label(text,(x,y,9.05),25,5)
    # Low pads under the metal parts leave space below their grasp points.
    for x in (-95,-39):
        tray.box((x,35,13),(8,27,8),'#30393e',hit=True,bevel=1)
    for x in (37,86):
        tray.box((x,35,13),(8,15,8),'#30393e',hit=True,bevel=1)
    for x in (-85,-53):
        tray.box((x,-28,11),(6,24,4),'#30393e',hit=True,bevel=.6)
    tray.cyl((22,-29,12),4.5,6,'steel',hit=True)
    tray.ring((-15,-29,16),7.3,3.24,14,'#30393e',hit=True)
    tray.ring((82,-28,12),18,14,6,'#30393e',hit=True)


def holder(b):
    b.cyl((0,0,2.35),15.86,4.7,"steel",hit=True,n=48)
    b.cyl((0,0,13.3),12.5,17.2,"anodized",hit=True,n=48)
    b.ring((0,0,49.825),12.5,6.49,55.85,"anodized",hit=True,n=48)
    b.ring((0,0,79.325),11.6,6.49,3.15,"black",hit=True,n=48)
    b.ring((0,0,80.94),7.13,6.45,.08,"rubber",n=48)
    b.label('PH3E',(0,-12.56,18),11,3,(90,0,0))
    screw=drive(b,'screw',(0,23.35,68.2),(-90,0,0),thumb=True)
    screw.part(grip(7.27,6.92,38),(0,0,-4.04),O,'black')
    # Constraint frame moves axially; the TR post remains a separate
    # graspable body, welded to this slide only after insertion.
    b.child('slide').joint('height',(0,0,1),-10,10,kind='slide',lock='screw',
                           step=.1,title='Post height',start=-10,mass=.008)


def fork(b):
    b.part(cf125(),O,O,'brushed')
    b.box((67.3,0,.55),(2.8,9.8,1.1),'brushed',hit=True,bevel=.35)
    # Split the jaw and shoulder so the holder flange, M6 shank and
    # washer all have clearance (a convex mesh hull fills both slots).
    for s in (-1,1):
        b.contact('box',(43,s*9,6.55),(41,4,11))
        b.contact('box',(43,s*5.16,3.30),(40,3.68,2.65))
        b.contact('box',(4,s*15,8.48),(15,3.7,7.48))
        b.contact('box',(15.75,s*11.6,7),(5.2,3.7,9.7))
    b.contact('box',(19.5,0,6.55),(5.3,22,11))
    b.contact('box',(67.9,0,6.55),(3.2,8,11))
    for i,ch in enumerate("THORLABS CF125"):
        if ch==' ':continue
        a=(i-6.5)*8.7
        b.label(ch,(58.2+9.75*cos(radians(a)),9.75*sin(radians(a)),12.23),
                1.36,2.32,(0,0,a+90),color="#515356")


def bolt(b):
    slide=b.child('lead',(0,0,12.15))
    slide.joint('screw_lead',(0,0,1),None,None,kind='slide',mass=.001,follow=('screw',1/360))
    head=slide.child('head')
    head.joint('screw',(0,0,1),0,2160,start=2160,step=1,mass=.005,title='Fork bolt')
    wrench_head(head,5.,6.,'black')
    head.cyl((0,0,-12),2.54,12,'steel')
    head.contact('cyl',(0,0,-12),(2.98,12))
    head.part(thread(11),(0,0,-17.5),O,'steel')
    head.label("12.9",(0,3.77,.018),2.65,.82,color="#9199a4")
    head.cyl((3.9,0,.012),.37,.024,'silver',n=12)


def post(b):
    b.cyl((0,0,38.1),6.35,76.2,'steel',hit=True,n=48)
    b.cyl((0,0,77.6),1.67,2.8,'steel',n=24)
    b.part(thread(3,.7,2),(0,0,76.42),O,'steel')
    for s in (-1,1):
        b.cyl((0,s*6.24,67.2),1.54,.34,'black',(90,0,0))


def drawer(bench):
    base=np.array([X,75,-350])
    group='Alignment iris kit'
    b=bench.add(dict(id='drawer',kind='drawer',title='Parts drawer · alignment iris',
        pos=base.tolist(),height=0,yaw=0,group=group,stack=STACK,taps=TAPS,
        station=[X,300],offset=OFFSET,pull=PULL))
    first=len(bench.joints)
    housing(b)
    def part(id,title,stored,rot,parent,pos,mass,center,radii,target=O):
        r=bench.add(dict(id=id,kind='kit_part',title=title,group=group,
                         pos=(base+stored).tolist(),yaw=0,height=0))
        r.rec['rot']=q(rot)
        r.rec['free']=dict(rack='drawer.tray',mass=mass,center=center,
                           inertia=(mass*1e-6*np.square(radii)).tolist(),
                           mate=dict(body=parent,pos=pos,rot=q(target)))
        return r
    holder(part(HOLDER,'PH3E · pedestal holder',(-20,35,29.57),(90,0,-90),
                'world',(X,300,.025),.097,(0,0,38),(25,25,9)))
    fork(part(FORK,'CF125 · clamping fork',(-112,-28,12.08),O,
              HOLDER+'.root',O,.077,(30,0,6.5),(10,21,23)))
    w=part(WASHER,'M6 · flat washer',(22,-29,15.75),O,
           FORK+'.root',(OFFSET,0,5.41),.0011,O,(3.7,3.7,5.1))
    w.ring(O,6.55,3.15,1.4,'silver',hit=True,n=48)
    bolt(part(BOLT,'M6 × 12 · cap screw',(-15,-29,10.97),O,
              FORK+'.root',(OFFSET,0,0),.001,(0,0,8),(6,6,3)))
    post(part(POST,'TR3 · steel post',(22,35,23.41),(0,90,0),
              HOLDER+'.slide',(0,0,31.95),.075,(0,0,38.1),(22.2,22.2,4.49)))
    i=part(IRIS,'ID25 · alignment iris',(82,-28,18.46),(90,0,0),
           POST+'.root',(0,0,98.05),.022,O,(12,16.8,12),target=(0,0,45))
    iris_head(i,i.c)
    for j in bench.joints[first:]:j['kit']=True


class Assembly:
    """Native contact API. Undock a part, move it via external contact,
    then dock at a verified mating pose. act() is the separate guided fixture.
    """
    def __init__(self,lab):
        self.lab=lab
        m=lab.model
        self.park={k:m.equality(k+'.park').id for k in STACK}
        self.mount={k:m.equality(k+'.mount').id for k in STACK}
        self.home={k:m.joint(k+'.pose').qposadr[0] for k in STACK}
        self.weights={k:m.body_subtreemass[m.body(k+'.root').id] for k in (POST,IRIS)}
        self.slide=np.where(lab._carrier==m.body(HOLDER+'.slide').id)[0][0]
        self.held=None

    def reset(self):
        self.held=None
        self.tap=300
        self.lab.model.eq_data[self.mount[HOLDER],4]=.300

    def mounted(self,k):
        return bool(self.lab.data.eq_active[self.mount[k]])

    def payload(self,mass):
        carried=mass.copy()
        carried[self.slide]+=sum(w for k,w in self.weights.items() if self.mounted(k))
        return carried

    def observe(self):
        return dict(mounted=[k for k in STACK if self.mounted(k)],
                    parked=[k for k in STACK if self.lab.data.eq_active[self.park[k]]],
                    held=self.held,tap=self.tap if self.mounted(HOLDER) else None)

    def target(self,k,storage=False,tap=None):
        """Target free-joint pose (meters and wxyz) in the current frame."""
        m,d=self.lab.model,self.lab.data
        if storage:
            i=self.home[k]
            pose=m.qpos0[i:i+7].copy()
            pose[1]-=d.joint('drawer.pull').qpos[0]
            return pose
        eq=self.mount[k]
        parent=m.eq_obj1id[eq]
        pose=m.eq_data[eq,3:10].copy()
        if k==HOLDER and tap is not None:pose[1]=.001*tap
        pose[:3]=d.xpos[parent]+d.xmat[parent].reshape(3,3)@pose[:3]
        mj.mju_mulQuat(pose[3:],d.xquat[parent],pose[3:].copy())
        return pose

    def sync(self,requests):
        """Carry the parts on a manually commanded slide. step() instead
        uses the real MuJoCo weld constraints and never calls sync()."""
        m,d=self.lab.model,self.lab.data
        if 'drawer.pull' in requests:
            for k in STACK:
                if d.eq_active[self.park[k]]:
                    d.joint(k+'.pose').qpos[:]=self.target(k,storage=True)
        if 'kit_holder.height' in requests:
            for k in (POST,IRIS):
                if self.mounted(k):
                    mj.mj_kinematics(m,d)
                    d.joint(k+'.pose').qpos[:]=self.target(k)

    def check(self,op,k,tap):
        lab=self.lab
        if k not in STACK or op not in ('pick','place','remove','return'):
            raise ValueError('Unknown part or operation')
        if tap not in TAPS:raise ValueError('Choose a drilled tap')
        stored=lab.data.eq_active[self.park[k]]
        if op in ('pick','return'):
            if lab.value('drawer.pull')<169.9:raise ValueError('Open drawer fully')
            if bool(stored)!=(op=='pick'):raise ValueError('Check drawer contents')
        if op=='place':
            if not all(self.mounted(j) for j in STACK[:STACK.index(k)]):
                raise ValueError('Fit the preceding parts first')
        if op=='remove':
            if not self.mounted(k) or any(self.mounted(j) for j in STACK[STACK.index(k)+1:]):
                raise ValueError('Remove the upper parts first')
        if op in ('place','return') and (stored or self.mounted(k)):
            raise ValueError('Undock the part first')
        if k==BOLT and lab.value(BOLT+'.screw')<2159:raise ValueError('Back bolt out six turns')
        if k==POST and op in ('place','remove'):
            if lab.value(BOLT+'.screw')>5:raise ValueError('Tighten the fork bolt first')
            if lab.value(HOLDER+'.screw')<60-1e-6:raise ValueError('Release the holder screw')

    def undock(self,k):
        """Release a stored or installed part without changing its pose."""
        self.check('remove' if self.mounted(k) else 'pick',k,self.tap)
        self.lab.data.eq_active[[self.park[k],self.mount[k]]]=0
        self.lab.forward()

    def obstruction(self,k):
        m,d=self.lab.model,self.lab.data
        for c in d.contact:
            if c.dist>=-3e-5:continue
            a,b=[m.geom(i).name.split('.')[0] for i in c.geom]
            if k in (a,b):return a if b==k else b

    def dock(self,k,*,storage=False,tap=None):
        """Engage a mate only within 0.35 mm and 1 degree of its pose.
        No qpos writes. Gravity is active until the parts are docked.
        """
        lab=self.lab
        tap=self.tap if tap is None else tap
        self.check('return' if storage else 'place',k,tap)
        lab.forward()
        pose=lab.data.joint(k+'.pose').qpos
        target=self.target(k,storage,tap)
        if (np.linalg.norm(target[:3]-pose[:3])>.00035 or
            abs(target[3:]@pose[3:])<cos(radians(.5))):
            raise ValueError('Part outside mating tolerance')
        if obstacle:=self.obstruction(k):raise ValueError('Part blocked by '+obstacle)
        if not storage and k==HOLDER:
            self.tap=tap
            lab.model.eq_data[self.mount[k],4]=.001*tap
        lab.data.eq_active[(self.park if storage else self.mount)[k]]=1
        if self.held==k:self.held=None
        lab.forward()

    def act(self,request):
        """Lift, transfer and lower with sampled clearance checks. On failure
        restore the original pose and weld. This is a fixture, not a grasp."""
        lab=self.lab
        m,d=lab.model,lab.data
        op,k=request['op'],request['part']
        tap=request.get('tap',self.tap)
        self.check(op,k,tap)
        take=op in ('pick','remove')
        if self.held!=(None if take else k):raise ValueError('Check held part')
        j=d.joint(k+'.pose')
        original=j.qpos.copy()
        start=original if take else self.target(k,op=='return',tap)
        # Lift clear of the drawer lip before rotating. Slide the CF125
        # sideways to clear its stepped fingers before vertical withdrawal.
        route=[start]
        if op in ('place','remove') and k==FORK:
            p=route[-1].copy();p[0]+=.034;route.append(p)
        p=route[-1].copy();p[2]=.176;route.append(p)
        rot=m.eq_data[self.mount[k],6:10]
        route.append(np.array([.001*(X-28),.225,.176,*rot]) if take else original)
        if not take:route.reverse()
        flags=[self.park[k],self.mount[k]]
        previous=d.eq_active[flags].copy()
        d.eq_active[flags]=0
        try:
            for a,b in zip(route,route[1:]):
                if a[3:]@b[3:]<0:b=np.r_[b[:3],-b[3:]]
                step=.004 if min(a[1],b[1])>.25 else .015
                n=max(1,int(np.ceil(np.linalg.norm(b[:3]-a[:3])/step)))
                for i in range(1,n+1):
                    j.qpos[:]=a+(b-a)*(i/n)
                    j.qpos[3:]/=np.linalg.norm(j.qpos[3:])
                    mj.mj_kinematics(m,d)
                    mj.mj_collision(m,d)
                    if obstacle:=self.obstruction(k):raise ValueError(f'{k} obstructed by {obstacle}')
            if take:self.held=k
            else:self.dock(k,storage=op=='return',tap=tap)
            j.qvel[:]=0
        except ValueError:
            j.qpos[:]=original
            d.eq_active[flags]=previous
            raise
        finally:lab.forward()
