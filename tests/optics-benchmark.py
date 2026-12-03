"""Native contact scoring. Run with Python + Node, from any directory."""
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'optics'))
from benchmark import Benchmark
from drivers import seat


def mirror(env):
    """Initial bit placement is assisted. All torque then goes to the
    free tool: neither the target screw nor the mirror is actuated.
    """
    env.reset('mt.first-mirror',seed=11)
    lab=env.lab
    screw='ex1.tip'
    with np.testing.assert_raises_regex(ValueError,'contact mode'):
        env.act({'q':{screw:0}})
    before=env.signals['spec.ccd']['plPower']
    seat(lab,screw,'fine')
    m,d=lab.model,lab.data
    k=m.body('fine.root').id
    axis=d.body(k).xmat.reshape(3,3)[:,2].copy()
    d.xfrc_applied[k,:3]=-m.body_mass[k]*m.opt.gravity-.04*axis
    d.xfrc_applied[k,3:]=.002*np.sign(lab.value(screw))*axis
    assert env.step(100)['status']=='success'
    after=env.signals['spec.ccd']['plPower']
    assert before<1e-6 and after>=87e-6
    assert abs(lab.value(screw))<3
    print(f"Free driver: {before*1e6:.2f} → {after*1e6:.2f} nW CCD emission.")


def damage(env):
    env.reset('ab.first-pulse')
    m,d=env.lab.model,env.lab.data
    # Spin the chopper without the required attenuation. The requested
    # integration spans several sectors; stop on the first overexposure.
    d.qfrc_applied[m.jnt_dofadr[m.joint('chop2.rotate').id]]=-.01
    outcome=env.step(70)
    assert outcome['status']=='failed' and 'Sample damaged' in outcome['failure']
    assert d.time<.14 and outcome['peak']>env.task['limit']
    with np.testing.assert_raises(ValueError):
        env.step()
    print(f"Sample protection triggered after {d.time*1000:.0f} ms.")


if __name__=='__main__':
    with Benchmark(contact=True) as env:
        mirror(env)
        damage(env)
