"""Free metric hex screwdrivers and L keys. The socket axis is local +Z."""
from math import cos, sin, pi
import numpy as np
import mujoco as mj
from bench import O, q
from fasteners import Surface


def hex_ring(size, x, z, tilt=0):
    # Across flats, not corners. Face 0 has its normal along local +X.
    r=size/3**.5
    return [(x+r*cos(t)*cos(tilt),r*sin(t),z-r*cos(t)*sin(tilt))
            for t in (pi/6+i*pi/3 for i in range(6))]


def stock(b,rings):
    """One convex length of bent hex stock. Split vertices at the six flats."""
    out=Surface()
    for i in range(6):
        a,c=([r[j] for r in rings] for j in ((i+1)%6,i))
        out.band(a,c)
    for ring in (rings[0][::-1],rings[-1]):
        n=len(out.vertices)
        out.vertices.extend(ring)
        out.faces.extend((n,n+i,n+i+1) for i in range(1,5))
    b.part(out.geometry(),O,O,'steel',hit=True)


def bit(b,length):
    size=b.c['hex']
    stock(b,[hex_ring(size*.88,0,0),hex_ring(size,0,size*.058),hex_ring(size,0,length)])


def screwdriver(b,shaft,r):
    """Hardened hex tip, shank, two-tone fluted handle and marked end cap."""
    size=b.c['hex']
    end=b.c['length']
    precision=size==2
    finish='red' if precision else 'blue'
    shank=1.45 if precision else 2.9
    b.rec['free']=(dict(mass=.024,center=[0,0,95],inertia=[2.9e-5,2.9e-5,6.5e-7]) if precision else
                   dict(mass=.065,center=[0,0,107],inertia=[1.28e-4,1.28e-4,3.1e-6]))
    tip=12 if precision else 19
    bit(b,tip)
    b.cyl((0,0,(tip+shaft)/2),shank,shaft-tip,'silver',hit=True)
    b.contact('cyl',(0,0,shaft+2),[r*.55,4])
    b.contact('cyl',(0,0,(end+shaft+4)/2),[r,end-shaft-4])
    # Ferrule, finger stop, waist, rubber grip and shoulder.
    profile=[(shaft,.49),(shaft+4,.55),(shaft+4,.79),(shaft+8,1),
             (shaft+13,1),(shaft+20,.72),(shaft+32,.68),
             (end-43,.92),(end-15,.92),(end-11,.77),
             (end-10,.77),(end-8,1),(end-3,1),(end,.79)]
    colors=['steel',finish,finish,finish,finish,'rubber','rubber','rubber',
            'rubber','silver',finish,finish,finish]
    for ((start,a),(stop,s)),mat in zip(zip(profile,profile[1:]),colors):
        if stop>start:
            b.cyl((0,0,(start+stop)/2),r*a,stop-start,mat,r2=r*s,n=48)
    for k in range(8):
        t=k*pi/4
        b.box((r*.918*cos(t),r*.918*sin(t),end-29),(.095*r,.50*r,26),
              finish,rot=(0,0,k*45),bevel=.045*r)
    b.label(f"HEX  {size} mm",(-r*.968,0,end-29),23,.46*r,(0,-90,0))
    b.label(f"{size} mm",(0,0,end+.03),1.26*r,.34*r)
    b.box((r*.69,0,end+.015),(.17*r,.07*r,.03),'white')
    return shank


def allen(b):
    """Short leg driven end; the free crossbar can be gripped on its flats."""
    size,reach=b.c['hex'],b.c['reach']
    radius=size*1.35
    z=b.c['length']-size*.5
    knee=z-radius
    bit(b,knee)
    rings=[hex_ring(size,radius*(1-cos(t)),knee+radius*sin(t),t)
           for t in np.linspace(0,pi/2,9)]
    # Separate convex pieces keep the inside of the L open for contact.
    stock(b,rings[:5])
    stock(b,rings[4:])
    stock(b,[rings[-1],hex_ring(size,reach-size*.058,z,pi/2),
             hex_ring(size*.88,reach,z,pi/2)])
    # Uniform steel rod, approximate diagonal body inertia. Integrate the
    # off-axis weight of the long leg instead of balancing the key at the bit.
    pts=np.array([[0,0,0],*[np.mean(r,axis=0) for r in rings],[reach,0,z]])
    legs=np.diff(pts,axis=0)
    weights=np.linalg.norm(legs,axis=1)*7.85e-6*(3**.5/2)*size**2
    mid=pts[:-1]+legs*.5
    center=np.average(mid,weights=weights,axis=0)
    second=weights@((mid-center)**2+legs**2/12)
    inertia=(second.sum()-second+weights.sum()*size**2/12)*1e-6
    b.rec['free']=dict(mass=weights.sum(),center=center.tolist(),inertia=inertia.tolist())


def rack(bench):
    x,y=(640,285) if bench.id=='montana' else (1175,145)
    def add(id,title,dx=0,dy=0,z=0,rot=O,**info):
        tool=bench.add(dict(id=id,kind='rack' if id=='rack' else 'driver',
                            title=title,group='Hex tools',pos=[x+dx,y+dy,z],height=z,yaw=0,**info))
        tool.rec['rot']=q(rot)
        return tool
    b=add("rack","Magnetic hex tool tray")
    b.box((0,0,5),(190,112,10),"anodized",bevel=2,hit=True)
    b.label("HEX TOOLS",(0,-56.03,5),37,5.3,(90,0,0))
    for id,size,shaft,length,r,dy,name in [
        ('fine',2,60,145,8,5,'MIRROR'),('long',5,78,172,11.8,34,'POST / CLAMP')
    ]:
        tool=add(id,f"{size} mm hex screwdriver",-length/2,dy,10.1+r,(0,90,0),hex=size,length=length)
        shank=screwdriver(tool,shaft,r)
        # Raised magnetic saddle beneath the shaft, with the bit fully visible.
        h=r-shank
        b.box((-34,dy,10+h/2),(11,10,h),'black',bevel=.8,hit=True)
        b.label(f"{size} mm   {name}",(-44,dy-10,10.04),65,5.4)
    for size,length,reach,dx in [(2,14,50,-77),(5,25,80,2)]:
        # Raise the keys on two magnetic studs. Leave the middle of each
        # crossbar clear for a parallel gripper, including underneath it.
        for px in (dx+size*2+2,dx+reach-6):
            b.cyl((px,-37+size/2,14.5),3.6,9,'black',hit=True)
            b.cyl((px,-37+size/2,19),2.7,.04,'brushed')
        tool=add('allen'+str(size),f"{size} mm Allen key",dx,-37+length,19.1+size/3**.5,
                 (90,0,0),hex=size,length=length,reach=reach)
        allen(tool)
        b.label(f"{size} mm   ALLEN KEY",(dx+reach/2,-46,10.04),54,5.4)


def park(lab,tool):
    """Return a driver to its magnetic seat. The weld is off when in use."""
    j=lab.data.joint(tool+".pose")
    a=lab.model.joint(tool+".pose").qposadr[0]
    j.qpos[:]=lab.model.qpos0[a:a+7]
    j.qvel[:]=0
    lab.data.eq_active[lab.model.equality(tool+".park").id]=True
    lab.forward()


def obstruction(lab,tool):
    """First foreign body penetrating the driver by more than one micron."""
    d,m=lab.data,lab.model
    driver=m.body(tool+".root").id
    for c in d.contact:
        g1,g2=c.geom1,c.geom2
        if c.dist < -1e-6 and driver in (m.geom_bodyid[g1],m.geom_bodyid[g2]):
            return m.geom(g2 if driver==m.geom_bodyid[g1] else g1).name


def follow(lab,joint,tool,index=0,offset=None):
    """Fixture only: match the bit to the measured socket pose. Return
    a blocking geom if any. The caller handles retraction or rollback.
    """
    d,m=lab.data,lab.model
    socket=lab.joints[joint]["socket"]
    head=d.body(socket["body"])
    pose=d.joint(tool+".pose").qpos
    z=-socket["depth"] if offset is None else offset
    pose[:3]=head.xpos+.001*z*head.xmat.reshape(3,3)[:,2]
    mj.mju_mulQuat(pose[3:],head.xquat,np.array(q((0,0,index*60))))
    mj.mj_kinematics(m,d)
    mj.mj_collision(m,d)
    return obstruction(lab,tool)


def seat(lab,joint,tool=None,*,index=None):
    """Seat without welding, trying the matching screwdriver then the L key.

    An Allen key has six equivalent orientations separated by 60 degrees.
    Pass an explicit index (0 through 5) to plan a particular stroke.
    This is an initial pose for a contact task, not an approach trajectory.
    """
    socket=lab.joints[joint]["socket"]
    tools=[c for c in lab.spec["components"] if c.get("hex")==socket["hex"] and
           (tool is None or c["id"]==tool)]
    if not tools:
        raise ValueError(f"{joint} needs a {socket['hex']} mm hex driver")
    if index is not None and index not in range(6):
        raise ValueError("Hex index must be 0 through 5")
    d,m=lab.data,lab.model
    for candidate in tools:
        name=candidate['id']
        j=d.joint(name+".pose")
        park_id=m.equality(name+".park").id
        pos,vel,active=j.qpos.copy(),j.qvel.copy(),int(d.eq_active[park_id])
        d.eq_active[park_id]=0
        j.qvel[:]=0
        indices=range(6 if candidate.get('reach') else 1) if index is None else [index]
        for i in indices:
            # Check a short axial insertion, not just the engaged position.
            depth=socket["depth"]
            for z in (.35,-.5*depth,-depth):
                blocked=follow(lab,joint,name,i,z)
                if blocked:break
            if not blocked:
                lab.forward()
                return j
        j.qpos[:]=pos;j.qvel[:]=vel;d.eq_active[park_id]=active
        lab.forward()
    raise ValueError(f"{name} driver obstructed by {blocked} at {joint}")
