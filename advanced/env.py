"""Measured-state tasks; shared stage and interlock contract with physics.mjs."""
import gzip
import json
from pathlib import Path
import mujoco as mj
import numpy as np

HERE=Path(__file__).resolve().parent
DWELL=.12
TICKS=5    # 2 ms MuJoCo timestep; controls, interlocks and scoring at 100 Hz

def read(key):
    return json.loads(gzip.decompress((HERE/'data'/(key+'.json.gz')).read_bytes()))

def with_visuals(spec,xml):
    import kit, native
    native.FINISH.update(spec['materials'])
    # Inspection-only shells must never appear in robot observations.
    if spec.get('layers'):
        hide=set(spec['layers'][0]['hide'])
        spec=dict(spec,bodies=[b for b in spec['bodies'] if b['id'] not in hide])
    # Near-overhead light avoids shadow-map speckles across the aisle
    # in the downward-looking wrist cameras.
    return native.visual_xml(spec,xml,key_direction=".15 .10 -1")

class Env:
    """Fixture mode allows bounded assist drives. Robot mode removes manual drives."""
    def __init__(self, task, *, robot=False, mobile=False, bases=None, visual=False, spec=None):
        self.spec=spec or read(task.split('.')[0])
        self.task=next(t for t in self.spec['tasks'] if t['id']==task)
        self.mobile=mobile
        self.robot=robot=robot or mobile
        xml=self.spec['xml']
        if robot:
            from robots import attach
            xml,self.rig=attach(xml,self.task,bases,visual=visual,mobile=mobile)
        if visual: xml=with_visuals(self.spec,xml)
        self.xml=xml
        m=self.m=mj.MjModel.from_xml_string(xml)
        self.d=mj.MjData(m)
        self.joints={j['id']:j for j in self.spec['joints']}
        self.units=np.array([j['scale'] for j in self.joints.values()])
        self._pos=[int(m.joint(n).qposadr[0]) for n in self.joints]
        self._vel=[int(m.joint(n).dofadr[0]) for n in self.joints]
        self._acts={n:m.actuator('assist.'+n).id for n,j in self.joints.items()
                    if not j['follow'] and (not robot or j['powered'])}
        self._eq={g['joint']:m.equality('gate.'+g['joint']).id for g in self.spec['gates']}
        self.reset()

    def sample(self):
        self.q=dict(zip(self.joints,self.d.qpos[self._pos]/self.units))
        self.v=dict(zip(self.joints,self.d.qvel[self._vel]/self.units))

    def reset(self):
        m,d=self.m,self.d
        mj.mj_resetDataKeyframe(m,d,0)
        for n,val in self.task['start'].items(): d.joint(n).qpos[0]=val*self.joints[n]['scale']
        for n,j in self.joints.items():
            if j['follow']:
                src,k=j['follow']
                d.joint(n).qpos[0]=k*d.joint(src).qpos[0]*j['scale']/self.joints[src]['scale']
        self.sample()
        self.targets={n:self.q[n] for n in self._acts}
        for n,i in self._acts.items(): d.ctrl[i]=d.joint(n).qpos[0]
        self.stage=0;self.dwell=0;self.failed=False;self.done=False
        self.contact=False;self.peak_overlap=0.
        self.base_hit=False;self.arrived=True;self.failure_reason=''
        if self.robot:
            self.arm_targets={k:list(s['home']) for k,s in self.rig['arms'].items()}
        self.interlocks()
        mj.mj_forward(m,d)
        if self.mobile:
            import mobile
            mobile.init(self);mobile.sample(self)
        return self.observation()

    def inside(self,goal):
        return all(abs(self.q[n]-x)<=tol+1e-8 for n,(x,tol) in goal.items())

    def interlocks(self):
        d=self.d
        self.blocked={r['joint']:r['reason'] for r in self.spec['gates']
                      if not any(self.inside(g) for g in r['any'])}
        for n,eq in self._eq.items():
            if n in self.blocked and not d.eq_active[eq]:
                self.m.eq_data[eq,0]=d.joint(n).qpos[0]
            d.eq_active[eq]=n in self.blocked

    @property
    def step_goal(self):
        return self.task['steps'][min(self.stage,len(self.task['steps'])-1)]['target']

    def step(self, targets=None, *, arms=None, drive=None, ticks=1):
        m,d=self.m,self.d
        if self.mobile:
            import mobile
            mobile.command(self,drive or {})
        elif drive:raise ValueError("Select mobile bases to drive")
        for name,val in (targets or {}).items():
            if name not in self._acts:raise ValueError("Not controllable: "+name)
            j=self.joints[name]
            if not j['lo']<=val<=j['hi']:raise ValueError("Out of range: "+name)
        self.targets.update(targets or {})
        if arms:
            from robots import command
            command(self,arms)
        for _ in range(ticks):
            for n,i in self._acts.items():
                j=self.joints[n]
                if n in self.blocked:
                    d.ctrl[i]=self.q[n]*j['scale']
                else:
                    dist=j['speed']*.01*j['scale']
                    d.ctrl[i]+=max(-dist,min(dist,self.targets[n]*j['scale']-d.ctrl[i]))
            if self.robot:
                from robots import advance
                advance(self)
            if self.mobile: mobile.advance(self)
            mj.mj_step(m,d,nstep=TICKS)
            if self.mobile:mobile.sample(self)
            self.sample()
            self.interlocks()
            for c in d.contact:
                self.peak_overlap=max(self.peak_overlap,-float(c.dist)*1000)
                if self.robot:
                    bits=[int(m.geom_contype[k]) for k in c.geom]
                    self.contact |= max(bits)>=16 and min(bits)==1 and c.dist<=0 and all(m.geom_bodyid[k]!=0 for k in c.geom)
                    if self.mobile and min(bits) in (4,8) and c.dist<0:
                        self.base_hit=True
                        if c.dist<-.0005:self.failed=True;self.failure_reason='Platform collision'
            if not np.isfinite(d.qpos).all() or d.warning.number.any():
                self.failed=True;self.failure_reason='Numerical failure'
            if self.arrived and not (self.done or self.failed):
                settled=(self.inside(self.step_goal) and
                         all(abs(self.v[n])<=tol*5 for n,(_,tol) in self.step_goal.items()))
                self.dwell=self.dwell+.01 if settled else 0.
                if self.dwell>=DWELL-1e-8:
                    self.dwell=0.
                    self.stage+=1
                    self.done=self.stage==len(self.task['steps'])
        mj.mj_forward(m,d)
        return self.observation()

    def observation(self):
        o=dict(task=self.task['id'],mode='robot' if self.robot else 'fixture',
               time=float(self.d.time),stage=self.stage,success=bool(self.done and not self.failed),
               failure=bool(self.failed),progress=self.stage/len(self.task['steps']),
               q=dict(self.q),v=dict(self.v),blocked=dict(self.blocked),
               max_penetration_mm=self.peak_overlap)
        if self.robot:
            from robots import observe
            o.update(arms=observe(self),robot_contact=bool(self.contact))
        if self.mobile:
            import mobile
            o.update(mode='mobile',drive=mobile.observe(self),arrived=self.arrived,
                     base_contact=self.base_hit,reason=self.failure_reason,
                     progress=(int(self.arrived)+self.stage)/(len(self.task['steps'])+1))
        return o

    def replay(self):
        if self.robot:raise ValueError("A fixture replay is not a robot policy")
        self.reset()
        for i,step in enumerate(self.task['steps']):
            cmd={n:x for n,(x,_) in step['target'].items() if n in self._acts}
            self.step(cmd)
            deadline=self.d.time+max([12.,*[4+abs(x-self.q[n])/self.joints[n]['speed'] for n,x in cmd.items()]])
            while self.d.time<deadline and self.stage==i and not self.failed:
                self.step(ticks=5)
            if self.stage==i or self.failed:
                raise RuntimeError(f"{self.task['id']}: could not finish {step} : {self.observation()}")
        return self.observation()
