"""Shared optical workbench geometry. Author in mm/degrees, compile in SI."""
import math
from functools import lru_cache
import xml.etree.ElementTree as ET
import numpy as np
from scipy.spatial.transform import Rotation

O = (0, 0, 0)


def fmt(v):
    return " ".join(f"{a:.11g}" for a in v)


def scale(k):
    return .001 if k == "slide" else math.pi / 180


@lru_cache(None)
def quaternion(euler):
    x,y,z,w = Rotation.from_euler("xyz", euler, degrees=True).as_quat()
    return tuple(round(float(a), 10) for a in (w,x,y,z))


def q(rot):
    return quaternion(tuple(rot))


def v(pos):
    return [round(float(x), 6) for x in pos]


def loc(pos, quat):
    return dict(pos=fmt(np.asarray(pos)*.001), quat=fmt(quat))


class Body:
    def __init__(self, bench, c, name, pos, rot, parent=None):
        self.bench, self.c = bench, c
        self.id = self.key(name)
        if self.id in bench.byid:
            raise ValueError("duplicate body: "+self.id)
        bench.byid[self.id] = self
        self.parent = parent
        self.draw, self.hit = [], []
        self.rec = dict(id=self.id, comp=c["id"], parent=parent.id if parent else None,
                        pos=v(pos), rot=q(rot), draw=self.draw, hit=self.hit)
        bench.bodies.append(self)
        self.sites = []
        self.joints = []

    def key(self, name):
        return self.c["id"]+"."+name

    def child(self, name, pos=O, rot=O):
        return Body(self.bench, self.c, name, pos, rot, self)

    def driver(self, name, axis, ratio, kind='hinge'):
        self.rec['driver'] = dict(joint=self.key(name),axis=v(axis),ratio=ratio,kind=kind)
        return self

    def joint(self, name, axis, lo, hi, *,kind="hinge",start=0,title="",mass=.05,hidden=False,follow=None,lock=None,step=None):
        j = dict(id=self.key(name),comp=self.c["id"],name=name,kind=kind,body=self.id,
                 axis=v(axis),lo=lo,hi=hi,start=start,title=title or name,mass=mass,
                 hidden=bool(hidden or follow),step=step,follow=[self.key(follow[0]),follow[1]] if follow else None,
                 lock=self.key(lock) if lock else None)
        self.bench.joints.append(j)
        self.joints.append(j)
        return self

    def site(self,name="optic",pos=O,rot=O,**kwargs):
        s=dict(comp=self.c["id"],id=self.key(name),name=name,kind=self.c["kind"],body=self.id,pos=v(pos),rot=q(rot))
        s.update(kwargs)
        self.sites.append(s)
        self.bench.sites.append(s)
        return self

    def part(self,shape,pos,rot,mat,hit=False):
        index=self.bench.shape(shape)
        self.draw.append([index,v(pos),q(rot),mat])
        if hit:
            self.hit.append([index,v(pos),q(rot)])
        return self

    def contact(self,shape,pos,size,rot=O):
        if shape=="cylinder":shape="cyl"
        self.hit.append([self.bench.shape([shape,*v(size)]),v(pos),q(rot)])
        return self

    def box(self,pos,size,mat,rot=O,hit=False,bevel=0):
        return self.part(["box",*v(size),float(bevel)],pos,rot,mat,hit)

    def cyl(self,pos,r,length,mat,rot=O,hit=False,n=32,r2=None):
        return self.part(["cyl",*v((r,length,r if r2 is None else r2)),int(n)],pos,rot,mat,hit)

    def ring(self,pos,ro,ri,length,mat,rot=O,hit=False,n=40):
        self.part(["ring",*v((ro,ri,length)),n],pos,rot,mat)
        if hit:
            # Small convex sectors preserve the bore in MuJoCo.
            orient=Rotation.from_euler('xyz',rot,degrees=True)
            count=12 if ro<40 else 20
            a=math.pi/count
            for i in range(count):
                R=orient*Rotation.from_rotvec([0,0,i*2*a])
                p=np.asarray(pos)+R.apply([.5*(ri+ro*math.cos(a)),0,0])
                x,y,z,w=R.as_quat()
                size=(max(.5, ro*math.cos(a)-ri),2*ro*math.sin(a),length)
                self.hit.append([self.bench.shape(['box',*v(size)]),v(p),[w,x,y,z]])
        return self

    def mesh(self,vertices,faces,mat,hit=False):
        return self.part(["mesh",[v(p) for p in vertices],np.asarray(faces,dtype=int).tolist()],O,O,mat,hit)

    def label(self,text,pos,width,height,rot=O,color='#eeece3',bg=None):
        return self.part(["label",str(text),width,height,color,bg],pos,rot,"label")

    def cable(self,points,radius,mat='rubber',n=10):
        return self.part(["cable",[v(p) for p in points],radius,n],O,O,mat)


class Bench:
    def __init__(self,id):
        self.id=id
        self.components=[];self.bodies=[];self.joints=[];self.sites=[]
        self.shapes=[];self.byid={};self._index={}
        self.presets=[]

    def shape(self,s):
        key=str(s)
        if key not in self._index:
            self._index[key]=len(self.shapes)
            self.shapes.append(s)
        return self._index[key]

    def add(self,c):
        self.components.append(c)
        return Body(self,c,"root",c["pos"],[0,0,c.get("yaw",0)])

    def spec(self):
        return dict(id=self.id,components=self.components,shapes=self.shapes,joints=self.joints,
                    sites=self.sites,bodies=[b.rec for b in self.bodies],presets=self.presets)


    def xml(self):
        root=ET.Element("mujoco",model=self.id)
        sub=ET.SubElement
        sub(root,"compiler",angle="radian")
        sub(root,"option",timestep=".002",integrator="implicitfast",jacobian="sparse")
        world=sub(root,"worldbody")
        eq=sub(root,"equality")
        assets=sub(root,"asset")
        meshes={}
        ids={c["id"]:i+1 for i,c in enumerate(self.components)}
        joints={j['id']:j for j in self.joints}
        assert len(joints)==len(self.joints) and len(ids)==len(self.components)<255
        assert len({s['id'] for s in self.sites})==len(self.sites)
        poses={}
        for b in self.bodies:
            a=b.rec
            # Bodies on a module form one mechanism; they contact all other
            # modules and external grippers (bit 0); never their own hardware.
            code=ids[b.c["id"]]
            node=b.node=sub(b.parent.node if b.parent else world,'body',name=b.id,**loc(a['pos'],a['rot']))
            if free:=a.get("free"):
                sub(node,'inertial',mass=str(free['mass']),pos=fmt(np.array(free['center'])*.001),
                    diaginertia=fmt(free['inertia']))
                sub(node,'freejoint',name=b.key('pose'))
                sub(eq,'weld',name=b.key('park'),body1=b.id,body2=free.get('rack','rack.root'),
                    solref='.004 1',solimp='.9999 .9999 .001')
                if mate:=free.get('mate'):
                    sub(eq,'weld',name=b.key('mount'),body1=mate['body'],body2=b.id,active='false',
                        relpose=fmt([*np.asarray(mate['pos'])*.001,*mate['rot']]),
                        solref='.004 1',solimp='.9999 .9999 .001',torquescale='.04')
                poses[b.key('pose')]=[*np.asarray(a['pos'])*.001,*a['rot']]
            socket=any(j.get('socket') for j in b.joints)
            if b.joints:
                node.set("gravcomp","1")
                mass=max(j["mass"] for j in b.joints)
                # Fasteners rotate about their centerline. Approximate the
                # polar inertia of the 10–14 mm heads with a 12 mm cylinder.
                inertia=mass*(.006**2/2 if socket else .00027)
                sub(node,'inertial',mass=str(mass),pos='0 0 0',diaginertia=fmt([inertia]*3))
            for j in b.joints:
                linear=j['kind']=='slide'
                unit=scale(j["kind"])
                jname=j["id"]
                attrs=dict(damping='1.0' if linear else '.00012',frictionloss='0.8' if linear else '.0008')
                if j["lo"] is not None:
                    attrs.update(range=fmt([j['lo']*unit,j['hi']*unit]),solreflimit='.006 1')
                if j["lock"] and j["name"]=="height":
                    attrs.update(solreflimit='.004 1',solimplimit='.96 .96 .001',frictionloss='0')
                    # The free TR3 is coupled by a weld. Its reflected
                    # inertia stabilizes sleeve damping across that weld.
                    if j.get('kit'):attrs['armature']='.1'
                if j["lock"] and j["name"]=="arc":
                    # Comparable to pushing the released fork radially
                    # (slider friction ≈0.8 N) 40 mm from its bolt.
                    attrs.update(damping='.002',frictionloss='.032')
                if j['follow'] and joints[j['follow'][0]].get('socket'):
                    # The screw hinge carries the thread friction. Its lead
                    # slide and mirror pivots transmit loads through the links.
                    attrs['frictionloss']='0'
                sub(node,'joint',name=jname,type=j['kind'],axis=fmt(j["axis"]),**attrs)
                jstart=j["start"]
                if j['follow']:
                    other,k=j['follow']
                    jstart=k*joints[other]['start']
                    ratio=k*unit/scale(joints[other]['kind'])
                    first,second=jname,other
                    if joints[other].get('socket'):
                        # Express the residual in screw radians. Referencing
                        # the small travel of the slide or mirror pivot makes
                        # the coupling too soft under a driver load.
                        first,second,ratio=other,jname,1/ratio
                    sub(eq,'joint',name=jname,joint1=first,joint2=second,polycoef=fmt([0,ratio,0,0,0]),
                        solref='.004 1',solimp='.9999 .9999 .001')
                if j['lock']:
                    sub(eq,'joint',name=jname,joint1=jname,polycoef=fmt([unit*jstart,0,0,0,0]),
                        solref='.004 1',solimp='.9999 .9999 .001')
                poses[jname]=[unit*jstart]
            for s in b.sites:
                sub(node,'site',name=s['id'],**loc(s['pos'],s['rot']),size='.0003',rgba='0 0 0 0',group='4')
            for k,(index,pos,quat) in enumerate(b.hit):
                kind,*args=self.shapes[index]
                shape={'cyl':'cylinder'}.get(kind,kind)
                if kind=='cyl': size=[args[0],args[1]*.5]
                elif kind=='box': size=[a*.5 for a in args[:3]]
                elif kind=='sphere':size=args[:1]
                elif kind=='capsule':size=[args[0],args[1]*.5]
                elif kind=='mesh':
                    if index not in meshes:
                        meshes[index]=f'h{index}'
                        sub(assets,'mesh',name=meshes[index],vertex=fmt(np.array(args[0]).ravel()*.001),
                            face=fmt(np.array(args[1]).ravel()))
                else: raise ValueError(kind)
                attrs=dict(mesh=meshes[index]) if kind=='mesh' else dict(size=fmt([x*.001 for x in size]))
                if (socket and kind=='box') or (b.c["kind"]=='driver' and k==0):
                    # 12 µm radial play on the 2 mm bit; 30 µm on the 5 mm.
                    # Softer gripper contacts here let the bit slip.
                    attrs.update(solref='.004 1',solimp='.96 .96 .001')
                if b.c["kind"] in ("card","kit_part"):
                    # Keep penetration well below the 0.8 mm PVC thickness.
                    # The worktop's softer contacts must not override this.
                    attrs.update(priority='1',solref='.004 1',solimp='.99 .99 .0001')
                sub(node,'geom',name=f'{b.id}.{k}',**loc(pos,quat),type=shape,**attrs,group='3',
                    contype=str(code<<4),conaffinity=str(((255-code)<<4)|15),
                    mass='0',friction='0.75 0.002 0.0002')
        # MuJoCo traverses subtrees depth-first; authored order may be different.
        order=[j.get('name') for j in world.iter() if j.tag in ('joint','freejoint')]
        sub(sub(root,'keyframe'),'key',name='aligned',qpos=fmt(v for n in order for v in poses[n]))
        return ET.tostring(root,encoding="unicode")
