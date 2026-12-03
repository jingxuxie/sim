"""Native MuJoCo access and portable build for the spectroscopy workbenches."""
import argparse
import gzip
import json
import os
from pathlib import Path
import subprocess
import numpy as np
import mujoco as mj
from bench import scale

HERE = Path(__file__).resolve().parent
NAMES = ("montana", "atto-free", "atto-fiber")
RELEASE_DEG = 60 - 1e-6  # tolerate radian conversion at the boundary


def dump(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False)


def blockers(spec):
    kinds={c['id']:c['kind'] for c in spec['components']}
    for b in spec['bodies']:
        if kinds[b['comp']]=='driver':
            # Coaxial shaft and grip proxies; circumscribe the hex bit.
            # Their frame follows the free tool in both MuJoCo runtimes.
            for part,(index,(_,_,z),_) in enumerate(b['hit']):
                s=spec['shapes'][index]
                if s[0]=='mesh':
                    xyz=np.array(s[1])
                    if part:
                        # L keys: the bend and crossbar are authored in body
                        # coordinates. A cylinder here would fill the open L.
                        yield dict(comp=b['comp'],body=b['id'],
                                   min=xyz.min(axis=0).tolist(),max=xyz.max(axis=0).tolist())
                        continue
                    r=np.linalg.norm(xyz[:,:2],axis=1).max()
                    lo,hi=z+xyz[:,2].min(),z+xyz[:,2].max()
                else:
                    r,h=s[1:3]
                    lo,hi=z-h/2,z+h/2
                yield dict(comp=b['comp'],body=b['id'],min=[-r,-r,lo],max=[r,r,hi],radius=r)
            continue
        if kinds[b['comp']] not in ('table','board','hood','laser','insight','opo','spec','atto','montana','gemini'):
            continue
        for index,pos,q in b['hit']:
            s=spec['shapes'][index]
            if s[0]!='box' or abs(q[0])<.99999:continue
            size=np.array(s[1:4])*.5
            if max(size)<65: continue
            yield dict(comp=b['comp'],body=b['id'],min=(pos-size).tolist(),max=(pos+size).tolist())


def build(name,outdir):
    from layouts import montana,atto
    t=montana() if name=='montana' else atto(name=='atto-fiber')
    xml=t.xml()
    spec=t.spec()
    spec['blockers']=list(blockers(spec))
    lab=Lab(spec,xml)
    spec['start']=lab.observe()
    for ext,data in [('xml',xml),('json',dump(spec))]:
        (outdir/f"{name}.{ext}.gz").write_bytes(gzip.compress(data.encode(),mtime=0))
    print(f"{name}: {len(t.components)} assemblies, {len(t.sites)} optical surfaces, "
          f"{lab.model.njnt} joints, {lab.model.ngeom} contact shapes, {lab.data.ncon} contacts")


class Lab:
    """Scripted manual controls; the same passive MuJoCo model accepts robot contact."""
    def __init__(self,spec,xml,*,visual=False):
        if visual:
            from native import visual_xml,VisualMotion
            xml=visual_xml(spec,xml)
        self.spec,self.xml=spec,xml
        self.model=mj.MjModel.from_xml_string(xml)
        self.data=mj.MjData(self.model)
        self.motion=VisualMotion(spec,self.model) if visual else None
        self.joints={j['id']:j for j in spec['joints']}
        self.locks=[j for j in spec['joints'] if j['lock']]
        self.follow=[j for j in spec['joints'] if j['follow']]
        m=self.model
        slides=[m.joint(j['id']).id for j in self.locks]
        self._eq=np.array([m.equality(j['id']).id for j in self.locks],int)
        self._q=m.jnt_qposadr[slides]
        self._dof=m.jnt_dofadr[slides]
        self._screw=m.jnt_qposadr[[m.joint(j['lock']).id for j in self.locks]]
        self._vertical=np.array([j['name']=="height" for j in self.locks],bool)
        self._carrier=m.jnt_bodyid[slides][self._vertical]
        self._mass=m.body_subtreemass[self._carrier]
        self.assembly=None
        if 'drawer.pull' in self.joints:
            from assembly import Assembly
            self.assembly=Assembly(self)
        self.reset()

    @classmethod
    def load(cls,name,*,visual=False):
        def get(ext):return gzip.decompress((HERE/f"data/{name}.{ext}.gz").read_bytes()).decode()
        return cls(json.loads(get("json")),get("xml"),visual=visual)

    def reset(self,preset=0):
        mj.mj_resetDataKeyframe(self.model,self.data,0)
        if self.assembly:self.assembly.reset()
        p=self.spec["presets"][preset]
        self.settings=json.loads(dump(p['settings']))
        self.model.eq_data[self._eq,0]=self.data.qpos[self._q]
        self.set(p['q'])

    def value(self,key):
        return float(self.data.joint(key).qpos[0]/scale(self.joints[key]['kind']))

    def locks_update(self):
        """Clamp XY at the tapped hole; independently lock height at the sleeve."""
        m,d=self.model,self.data
        angle=np.rad2deg(d.qpos[self._screw])
        locked=angle<RELEASE_DEG
        catch=locked & (d.eq_active[self._eq]==0)
        m.eq_data[self._eq[catch],0]=d.qpos[self._q[catch]]
        d.eq_active[self._eq]=locked

        # Child optics are balanced (gravcomp=1). Apply their uncompensated
        # weight at the sliding carrier, leaving the other DOFs balanced.
        locked=locked[self._vertical]
        m.body_gravcomp[self._carrier]=np.where(locked,1,1-self._mass/m.body_mass[self._carrier])
        # Viscous sleeve model, not a velocity command. External loads and
        # contact still enter MuJoCo's force balance. At 90 degrees a 100 g
        # payload slips ~1.45 mm/s; at 720 degrees ~10.2 mm/s.
        release=np.maximum(0,angle[self._vertical]-60)
        mass=self.assembly.payload(self._mass) if self.assembly else self._mass
        speed=.001*(.2+15*release/(release+330))*np.sqrt(mass/.1)
        m.dof_damping[self._dof[self._vertical]]=np.where(locked,1,9.81*mass/speed)

    def step(self,steps=1):
        """Integrate actual dynamics. No control writes or teleports."""
        for _ in range(steps):
            self.locks_update()
            mj.mj_step(self.model,self.data)
        self.forward()

    def forward(self):
        self.locks_update()
        mj.mj_forward(self.model,self.data)
        if self.motion:self.motion.update(self.data)

    def set(self,requests):
        """Quasi-static fixture controls in degrees/mm. Enforces couplings and locks."""
        travel={}
        for name,value in requests.items():
            j=self.joints[name]
            if j.get('kit') and j['comp']!='drawer' and not self.assembly.mounted(j['comp']):
                raise ValueError("Mount that part first")
            if (j['hidden'] or not np.isfinite(value) or
                (j['lo'] is not None and not j['lo']<=value<=j['hi'])):
                raise ValueError("Invalid manual control: "+name)
            if j['lock'] and requests.get(j['lock'],self.value(j['lock']))<RELEASE_DEG:
                raise ValueError("Release "+j["lock"]+" first")
            if j['lock'] and j['name'] in ('arc','slot'):
                dist=abs(value-self.value(name))
                if dist>1e-9:travel[j['comp']]=travel.get(j['comp'],0)+dist*1.1
        start=self.data.qpos.copy() if travel else None
        for name,value in requests.items():
            self.data.joint(name).qpos[0]=value*scale(self.joints[name]['kind'])
        for j in self.follow:
            other,ratio=j['follow']
            self.data.joint(j['id']).qpos[0]=self.value(other)*ratio*scale(j['kind'])
        if travel:self._check_base_path(start,travel)
        if self.assembly:self.assembly.sync(requests)
        self.data.qvel[:]=0
        self.forward()

    def _check_base_path(self,start,travel):
        """Sweep a guided pedestal move before committing it, as in Mechanics.
        At the 59 mm slot limit one degree travels just over a millimeter.
        Contact tasks instead integrate the constrained joints with step().
        """
        m,d=self.model,self.data
        goal=d.qpos.copy()
        n=int(np.ceil(max(travel.values())))
        for i in range(1,n+1):
            d.qpos[:]=goal if i==n else start+(goal-start)*(i/n)
            mj.mj_kinematics(m,d)
            mj.mj_collision(m,d)
            for c in d.contact:
                if c.dist>=-1e-6:continue
                a,b=(m.geom(g).name.split('.')[0] for g in c.geom)
                if a not in travel and b not in travel:continue
                d.qpos[:]=start
                self.forward()
                raise ValueError(f"Mount obstructed: {a} touches {b}")

    def observe(self):
        m,d=self.model,self.data
        poses={m.body(i).name:dict(p=(p*1000).tolist(),q=q.tolist())
               for i,(p,q) in enumerate(zip(d.xpos,d.xquat)) if i}
        sites={m.site(i).name:dict(p=(p*1000).tolist(),x=R[0::3].tolist(),
                                    n=R[1::3].tolist(),z=R[2::3].tolist())
               for i,(p,R) in enumerate(zip(d.site_xpos,d.site_xmat))}
        return dict(poses=poses,sites=sites,q={name:self.value(name) for name in self.joints},
                    settings=self.settings,time=d.time,
                    assembly=self.assembly.observe() if self.assembly else None)

    def trace(self):
        """Same deterministic optics as the browser. Requires Node.js (NODE_BIN)."""
        return json.loads(subprocess.check_output([os.getenv('NODE_BIN','node'),str(HERE/'solve.mjs')],
                         input=dump({"spec":{k:self.spec[k] for k in ("components","sites","joints","blockers")},
                                     "state":self.observe()}).encode()))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path,default=HERE/'data')
    parser.add_argument("setup",choices=NAMES,nargs="?")
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    for name in ([args.setup] if args.setup else NAMES): build(name,args.out)
