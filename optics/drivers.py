"""Free 5 and 2 mm hex drivers. +Z points from the bit tip to the grip."""
from math import cos, sin, pi
import numpy as np
import mujoco as mj


def bit(b,length):
    # 'hex' is across flats. Small insertion chamfer; six torque faces.
    size=b.c['hex']
    corners=size/3**.5
    p=[(a*cos(t),a*sin(t),z) for a,z in ((size*.51,0),(corners,size*.058),(corners,length))
       for t in (pi/6+i*pi/3 for i in range(6))]
    f=[]
    for i in range(1,5):
        f.extend([(0,i+1,i),(12,12+i,13+i)])
    for k in (0,6):
        for i in range(k,k+6):
            j=k+(i+1)%6
            f.extend([(i,j,i+6),(j,j+6,i+6)])
    b.mesh(p,f,'steel',hit=True)


def compact(b):
    from mounts import grip
    precision=b.c['hex']==2
    shaft,r,finish=(5,6.4,'red') if precision else (6,6.5,'blue')
    end=b.c['length']
    center=(shaft+end)/2
    b.rec['free']=(dict(mass=.010,center=[0,0,9.7],inertia=[2e-7]*3) if precision else
                   dict(mass=.013,center=[0,0,9],inertia=[4e-7,4e-7,2e-7]))
    bit(b,shaft)
    b.contact('cyl',(0,0,center),[r,end-shaft])
    b.cyl((0,0,shaft+.5),r-1.15,1,'anodized',r2=r-.25)
    b.cyl((0,0,center),r-.25,end-shaft-2,finish)
    b.part(grip(r,6,32),(0,0,center-.5),(0,0,0),finish)
    b.cyl((0,0,end-.5),r-.25,1,finish,r2=r-1.2)
    b.ring((0,0,end-2),r-.22,r-.5,.42,'silver')
    b.cyl((0,0,end+.01),4.67,.04,'black')
    b.label(str(b.c['hex'])+' mm',(0,0,end+.06),7.4,2.5)
    b.box((4.48,0,end+.07),(1.3,.53,.05),'white')


def long(b):
    b.rec['free']=dict(mass=.052,center=[0,0,73],inertia=[6e-5,6e-5,1.15e-6])
    bit(b,35)
    b.cyl((0,0,45),2.4,20,'silver',hit=True)
    b.contact('cyl',(0,0,88.5),[9.75,67])
    for start,end,r,s,mat in [
       (55,58,5.3,6,'steel'),(58,62,8.5,9.7,'blue'),(62,75,9.7,7.8,'blue'),
       (75,90,7.8,9,'rubber'),(90,113,9,9,'rubber'),(113,115,9,8,'rubber'),
       (115,116,7.5,7.5,'silver'),(116,120,9.4,9.4,'blue'),(120,122,9.4,7.8,'blue')]:
        b.cyl((0,0,(start+end)/2),r,end-start,mat,r2=s,n=48)
    for k in range(8):
        t=k*pi/4
        b.box((8.9*cos(t),8.9*sin(t),101),(.88,3.85,20),
              'white' if not k else 'blue',rot=(0,0,45*k),bevel=.42)
    b.label("HEX  5",(0,0,122.04),12,3.1)
    b.box((6.88,0,122.02),(1.6,.7,.03),'white')


def rack(bench):
    x,y=(640,178) if bench.id=='montana' else (1175,145)
    def add(id,title,dx=0,z=0,**info):
        return bench.add(dict(id=id,kind='rack' if id=='rack' else 'driver',
                              title=title,group='Hex drivers',pos=[x+dx,y,z],height=z,yaw=0,**info))
    b=add("rack","Magnetic driver stand")
    b.box((0,0,8),(80,47,16),"anodized",bevel=2,hit=True)
    b.label("HEX DRIVERS",(0,-23.54,8),43,5.4,(90,0,0))
    for id,title,size,length,dx,n in [
        ('fine','mirror',2,15,-26,4.1),('short','compact',5,17,0,4.85),('long','long',5,122,26,23)
    ]:
        b.ring((dx,0,16+n/2),8,1.62 if size==2 else 3.42,n,"brushed",hit=True)
        b.label(str(size)+" mm",(dx,-14.5,16.04),13,3.5)
        tool=add(id,f"{size} mm hex · {title}",dx,16.08,hex=size,length=length)
        (long if id=='long' else compact)(tool)


def park(lab,tool):
    """Return a driver to its magnetic seat. The weld is off when in use."""
    j=lab.data.joint(tool+".pose")
    a=lab.model.joint(tool+".pose").qposadr[0]
    j.qpos[:]=lab.model.qpos0[a:a+7]
    j.qvel[:]=0
    lab.data.eq_active[lab.model.equality(tool+".park").id]=True
    lab.forward()


def seat(lab,joint,tool=None):
    """Initialize a grasp at the socket, without welding the bit to the bolt.

    To drive by contact a robot must hold the tool and maintain engagement.
    This is an initial pose for such tasks, not an approach trajectory.
    """
    socket=lab.joints[joint]["socket"]
    if tool is None:
        tool="fine" if socket["hex"]==2 else "short"
    if not any(c['id']==tool and c.get('hex')==socket['hex'] for c in lab.spec['components']):
        raise ValueError(f"{joint} needs a {socket['hex']} mm hex driver")
    d,m=lab.data,lab.model
    head=d.body(socket["body"])
    j=d.joint(tool+".pose")
    park_id=m.equality(tool+".park").id
    q,dq,active=j.qpos.copy(),j.qvel.copy(),int(d.eq_active[park_id])
    d.eq_active[park_id]=0
    j.qpos[:3]=head.xpos-.001*socket["depth"]*head.xmat.reshape(3,3)[:,2]
    j.qpos[3:]=head.xquat
    j.qvel[:]=0
    lab.forward()
    driver=m.body(tool+".root").id
    for c in d.contact:
        g1,g2=c.geom1,c.geom2
        if c.dist>=-1e-6 or driver not in (m.geom_bodyid[g1],m.geom_bodyid[g2]):continue
        obstruction=m.geom(g2 if driver==m.geom_bodyid[g1] else g1).name
        j.qpos[:]=q;j.qvel[:]=dq;d.eq_active[park_id]=active
        lab.forward()
        raise ValueError(f"{tool} driver obstructed by {obstruction} at {joint}")
    return j
