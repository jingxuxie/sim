"""Differential-drive Panda platforms. SI throughout, including the display parts."""
import math
import xml.etree.ElementTree as ET

import numpy as np

RADIUS = .095
HALF_TRACK = .227
LOW, HIGH = .68, 1.88
N = 4
LIMITS = [[-.38,.38],[-1.,1.],[LOW,HIGH]]

def fmt(values):
    return ' '.join(f'{x:.10g}' for x in values)


def cart(root,side,arm,base,bay,visual):
    """Insert a free chassis, two motorized tires, ball supports and a mast.

    Return the keyframe and the same shell primitives used by the web renderer.
    The stages telescope inside each other. Use different collision masks per
    side so they still collide with the opposite robot and the instruments.
    """
    sub=ET.SubElement
    x,y,z,yaw=base
    if not LOW<=z<=HIGH:raise ValueError(f'Mobile height must be between {LOW} and {HIGH} m')
    bit=4 if side=='left' else 8
    joints,actuators,parts=[],[],[]
    Y=(math.sqrt(.5),-math.sqrt(.5),0,0)
    black,graphite,silver,white='#181d24','#373e47','#b4c0ca','#ebeced'
    stripe='#0ea69a' if side=='left' else '#407ecc'
    pose=[x,y,0,math.cos(yaw/2),0,0,math.sin(yaw/2)]
    world=root.find('worldbody')
    trunk=sub(world,'body',name=side+'_cart',pos=fmt(pose[:3]),quat=fmt(pose[3:]))
    sub(trunk,'freejoint',name=side+'_chassis')
    # Battery and counterweight low and behind the column.
    sub(trunk,'inertial',pos='-.035 0 .129',mass='137',diaginertia='3.7 5.2 7.6')
    def part(parent,shape,size,pos,color,q=(1,0,0,0),hit=None,**extra):
        if hit:
            sub(parent,'geom',name=side+'_'+hit,type=shape,pos=fmt(pos),size=fmt(size),
                quat=fmt(q),contype=str(bit),conaffinity=str(15^bit),group='3',mass='0',**extra)
        if color:
            parts.append([parent.get('name'),shape,size,pos,q,color])
            if visual:
                rgba=[int(color[i:i+2],16)/255 for i in (1,3,5)]+[1.]
                sub(parent,'geom',type=shape,pos=fmt(pos),size=fmt(size),quat=fmt(q),
                    rgba=fmt(rgba),contype='0',conaffinity='0',group='2',mass='0')
    def box(parent,size,pos,color,hit=None):
        part(parent,'box',[v/2 for v in size],pos,color,hit=hit)
    def motor(kind,name,**attrs):
        joints.append(name)
        actuators.append(name+'_drive')
        sub(root.find('actuator'),kind,name=actuators[-1],joint=name,**attrs)

    box(trunk,(.606,.393,.15),(0,0,.148),graphite,'battery')
    box(trunk,(.63,.514,.043),(0,0,.22),white,'deck')
    box(trunk,(.604,.485,.008),(0,0,.246),graphite)
    for s in (1,-1):
        box(trunk,(.196,.51,.117),(s*.216,0,.144),white,'guard'+str(s))
        box(trunk,(.028,.511,.046),(s*.314,0,.133),black,'bumper'+str(s))
        box(trunk,(.004,.374,.009),(s*.314,0,.183),stripe)
        for j in range(5):
            for k in (-1,1):
                box(trunk,(.009,.001,.041),(s*(.17+j*.017),k*.255,.164),graphite)
        # Low-friction ball transfer units carry pitch loads; the tires
        # supply longitudinal traction and lateral friction.
        part(trunk,'cylinder',(.045,.026),(s*.269,0,.062),silver)
        part(trunk,'sphere',(.037,),(s*.269,0,.037),black,hit='ball'+str(s),
             priority='2',condim='1',solref='.006 1')
        name=side+('_port' if s==1 else '_starboard')
        w=sub(trunk,'body',name=name,pos=fmt([0,s*HALF_TRACK,RADIUS]))
        sub(w,'joint',name=name,axis='0 1 0',type='hinge',limited='false',damping='.025')
        sub(w,'inertial',pos='0 0 0',mass='2.8',diaginertia='.008 .013 .008')
        part(w,'cylinder',(RADIUS-.004,.026),(0,0,0),black,Y,hit='rim'+str(s))
        part(w,'ellipsoid',(RADIUS,.029,RADIUS),(0,0,0),black,hit='tire'+str(s),
             priority='2',condim='3',friction='1.12 .001 .001',solref='.006 1')
        for radius,depth,dy,col in [(.068,.003,.028,silver),(.059,.003,.031,graphite),
                                    (.028,.005,.035,silver),(.017,.001,.040,stripe)]:
            part(w,'cylinder',(radius,depth),(0,s*dy,0),col,Y)
        for i in range(6):
            a=i*math.pi/3
            part(w,'cylinder',(.004,.001),(.044*math.cos(a),s*.035,.044*math.sin(a)),silver,Y)
        motor('velocity',name,kv='26',ctrlrange='-7 7',forcerange='-30 30')
    box(trunk,(.286,.258,.021),(0,0,.258),silver)
    for sx in (-1,1):
        for sy in (-1,1):
            part(trunk,'cylinder',(.009,.006),(sx*.125,sy*.112,.272),black)
    part(trunk,'cylinder',(.033,.012),(-.225,0,.262),'#edb429')
    part(trunk,'cylinder',(.022,.014),(-.225,0,.282),'#be2634',hit='stop_button')
    parent=trunk
    for i in range(N+1):
        width=.212-.024*i
        top=LOW-.02-.012*N if not i else 0.
        if i:
            name=f'{side}_lift{i}'
            dz=(LOW-.02-.012*(N-1)) if i==1 else .012
            parent=sub(parent,'body',name=name,pos=fmt([0,0,dz]))
            sub(parent,'joint',name=name,type='slide',axis='0 0 1',range='0 .30',armature='.8')
            sub(parent,'inertial',pos='0 0 -.17',mass='3',diaginertia='.048 .048 .025')
            motor('position',name,kp='180000',kv='2600',ctrlrange='0 .3',forcerange='-950 950')
        box(parent,(width,width,.344),(0,0,top-.172),graphite if not i else silver,'tube'+str(i))
        box(parent,(width+.013,width+.013,.012),(0,0,top-.006),black)
        for s in (-1,1):
            box(parent,(.022,.001,.312),(0,s*width/2,top-.168),stripe if not i else graphite)
    arm.set('pos','.04 0 .02')
    arm.set('quat','1 0 0 0')
    world.remove(arm)
    parent.append(arm)
    drive=dict(joints=joints,actuators=actuators,home=[0,0,z],limits=LIMITS,
               radius=RADIUS,track=HALF_TRACK,travelRate=.12,wheelAccel=5.5,
               bay=bay,parts=parts)
    offsets=[0.,0.]+[(z-LOW)/N]*N
    return pose+offsets,offsets,drive


def init(e):
    m=e.m
    e.arrived=False
    e.platforms={}
    for side,s in e.rig['arms'].items():
        g=s['drive']
        def dofs(names):
            return [int(m.joint(n).dofadr[0]) for n in names]
        j=m.joint(side+'_chassis')
        e.platforms[side]=dict(
            pos=int(j.qposadr[0]),vel=int(j.dofadr[0]),axle=dofs(g['joints'][:2]),
            lift=[int(m.joint(n).qposadr[0]) for n in g['joints'][2:]],
            act=[m.actuator(n).id for n in g['actuators']],
            gravity=dofs(g['joints'][2:]+s['joints']),
            target=list(g['home']),travel=0.,bay=g['bay'],path=0.,parking=0)


def command(e,drive):
    for side,v in drive.items():
        if side not in e.platforms or np.shape(v)!=(3,) or not all(
                lo<=x<=hi for x,(lo,hi) in zip(v,LIMITS)):
            raise ValueError('drive: expected [speed ±0.38 m/s, turn ±1 rad/s, height 0.68–1.88 m]')
        e.platforms[side]['target']=list(v)


def advance(e):
    d=e.d
    for side,a in e.platforms.items():
        g=e.rig['arms'][side]['drive']
        v,w,z=a['target']
        target=[(v-HALF_TRACK*w)/RADIUS,(v+HALF_TRACK*w)/RADIUS]+[(z-LOW)/N]*N
        for i,x in enumerate(target):
            k=a['act'][i]
            step=.01*(g['wheelAccel'] if i<2 else g['travelRate']/N)
            d.ctrl[k]+=max(-step,min(step,x-d.ctrl[k]))
        # Feed forward gravity/Coriolis to the powered joints only. The
        # weight and reactions of the arm still load the free chassis.
        dofs=a['gravity']
        d.qfrc_applied[dofs]=d.qfrc_bias[dofs]


def sample(e):
    """Score the approach on measured displacement, pose and speed, not commands."""
    d=e.d
    for side,a in e.platforms.items():
        p=a['pos']
        x,y,z,w,i,j,k=d.qpos[p:p+7]
        yaw=math.atan2(2*(w*k+i*j),1-2*(j*j+k*k))
        a['pose']=[x,y,yaw]
        a['height']=LOW+sum(d.qpos[a['lift']])
        a['wheels']=d.qvel[a['axle']].tolist()
        v=a['vel']
        speed=math.hypot(*d.qvel[v:v+2])
        a['velocity']=[*d.qvel[v:v+2],d.qvel[v+5]]
        a['path']+=speed*.01
        bx,by,r=a['bay']
        a['distance']=math.hypot(x-bx,y-by)
        sx,sy=e.rig['arms'][side]['base'][:2]
        a['travel']=max(a['travel'],math.hypot(x-sx,y-sy))
        docked=(a['distance']<=r and a['travel']>=.30 and speed<.025 and abs(d.qvel[v+5])<.06)
        a['parking']=a['parking']+1 if docked else 0
        if a['parking']>=15:e.arrived=True
        if 1-2*(i*i+j*j)<.96:
            e.failure_reason='Platform tipped'
            e.failed=True


def observe(e):
    return {k:{n:v[n].copy() if isinstance(v[n],list) else v[n]
               for n in ('pose','height','wheels','velocity','path','travel','bay','distance','target')}
            for k,v in e.platforms.items()}
