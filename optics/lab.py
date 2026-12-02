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


def dump(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False)


def blockers(spec):
    kinds={c['id']:c['kind'] for c in spec['components']}
    for b in spec['bodies']:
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
        self.reset()

    @classmethod
    def load(cls,name,*,visual=False):
        def get(ext):return gzip.decompress((HERE/f"data/{name}.{ext}.gz").read_bytes()).decode()
        return cls(json.loads(get("json")),get("xml"),visual=visual)

    def reset(self,preset=0):
        mj.mj_resetDataKeyframe(self.model,self.data,0)
        p=self.spec["presets"][preset]
        self.settings=json.loads(dump(p['settings']))
        for j in self.locks:self.model.eq_data[self.model.equality(j['id']).id,0]=0
        self.set(p['q'])

    def value(self,key):
        return float(self.data.joint(key).qpos[0]/scale(self.joints[key]['kind']))

    def locks_update(self):
        for j in self.locks:
            eq=self.model.equality(j['id']).id
            active=self.value(j['lock'])<59.999999
            if active and not self.data.eq_active[eq]:
                self.model.eq_data[eq,0]=self.data.joint(j['id']).qpos[0]
            self.data.eq_active[eq]=active

    def step(self,steps=1):
        """Integrate actual dynamics. No control writes or teleports."""
        for _ in range(steps):
            self.locks_update()
            mj.mj_step(self.model,self.data)
        self.forward()

    def forward(self):
        mj.mj_forward(self.model,self.data)
        if self.motion:self.motion.update(self.data)


    def set(self,requests):
        """Quasi-static fixture controls in degrees/mm. Enforces couplings and locks."""
        for name,value in requests.items():
            j=self.joints[name]
            if (j['hidden'] or not np.isfinite(value) or
                (j['lo'] is not None and not j['lo']<=value<=j['hi'])):
                raise ValueError("Invalid manual control: "+name)
            if j['lock'] and requests.get(j['lock'],self.value(j['lock']))<59.999999:
                raise ValueError("Release "+j["lock"]+" first")
        for name,value in requests.items():
            self.data.joint(name).qpos[0]=value*scale(self.joints[name]['kind'])
        for j in self.follow:
            other,ratio=j['follow']
            self.data.joint(j['id']).qpos[0]=self.value(other)*ratio*scale(j['kind'])
        self.data.qvel[:]=0
        self.locks_update()
        self.forward()

    def observe(self):
        m,d=self.model,self.data
        poses={m.body(i).name:dict(p=(p*1000).tolist(),q=q.tolist())
               for i,(p,q) in enumerate(zip(d.xpos,d.xquat)) if i}
        sites={m.site(i).name:dict(p=(p*1000).tolist(),x=R[0::3].tolist(),
                                    n=R[1::3].tolist(),z=R[2::3].tolist())
               for i,(p,R) in enumerate(zip(d.site_xpos,d.site_xmat))}
        return dict(poses=poses,sites=sites,q={name:self.value(name) for name in self.joints},
                    settings=self.settings,time=d.time)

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
