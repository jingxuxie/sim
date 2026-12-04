"""Paired, contact-only checks for passive controls. Run: python advanced/contact_check.py

Each starts from a prepared Panda pose on the default stands. Only the arm
is repositioned at reset. The same seven motor commands are replayed with
the jaws held clear; the control should then stay still. These are partial
manipulations, not approach policies or end-to-end task demonstrations.
"""
import argparse
from dataclasses import dataclass
import math

import mujoco as mj
import numpy as np

from env import Env


@dataclass(frozen=True)
class Case:
    task: str
    joint: str
    body: str
    start: tuple            # arm angles, radians
    jaws: tuple             # initial, grasp and no-contact widths, mm
    minimum: float          # signed minimum displacement, mm or degrees
    end: tuple = ()         # second pose for a partial straight joint-space stroke
    fraction: float = 1.
    dz: float = 0.          # vertical TCP motion, mm
    roll: float = 0.        # TCP roll around world X, degrees
    side: str = 'right'

    @property
    def lead(self):
        # Retract the powered piezo before lifting the passive dust cover.
        return {'lab.approach': 0} if self.task == 'openstm.retract' else None


CASES = (
    Case('ldsl.seat', 'carrier', 'carrier',
         (-1.013830961,-1.440957534,1.762156267,-2.553360493,.528451707,3.612245920,1.868830782),
         (74,56,74), -15,
         end=(-1.135744498,-1.434622091,1.760263927,-2.460940804,.494462085,3.640314433,1.871344745),
         fraction=.63),
    Case('fse.load', 'cart', 'cart_panels',
         (.366227605,-.661294067,.469671072,-3.002394902,.40306897,2.354036327,1.240358171),
         (27,4,27), -15,
         end=(.241003706,-.477256203,.444080877,-2.884030543,.304763499,2.423864206,1.193578379),
         fraction=.4),
    Case('squid.install', 'puck', 'puck',
         (-.61334846,1.559764814,1.121544939,-2.144517498,2.89729999,1.565759969,-.405606449),
         (63,42,63), -40,
         end=(-.711183657,1.656659217,1.24647612,-2.207404848,2.86848568,1.602956161,-.579521894)),
    Case('dynacool.index', 'index', 'inserter',
         (.32316443,.41059222,.18783987,-1.64964853,-.08419911,2.05232696,2.89097588),
         (38,21,38), 85),
    Case('oxcart.buffer', 'roll', 'll_bayonet',
         (.246958711,-.003566569,.243566012,-2.361750851,.001217934,2.358288689,-.295737367),
         (46,32,48), 85, roll=92.8),
    Case('openstm.retract', 'lift_cover', 'hood',
         (.375872641,.356032769,.134948362,-1.690491652,-.052680859,2.042988713,1.311827817),
         (68,51,73), 35, dz=38.15),
    Case('rutgers.dock', 'dock', 'head',
         (.365915485,.293703099,.157279726,-1.730084231,-.050356471,2.019867664,1.323837918),
         (9,9,40), -25, dz=-34),  # press on the head with both pads
    Case('omicron.load', 'valve', 'blade',
         (.025247453,.348634857,.009419132,-1.531747804,-.003378247,1.880367519,.820527254),
         (32,15,35), 50, dz=56.25, side='left'),
)


def path(case, env, arm):
    """Motor positions only. Evaluate differential IK on separate scratch data."""
    q = np.array(case.start)
    if case.end:
        yield from np.linspace(q, q + case.fraction * (np.array(case.end) - q), 151)
        return
    if case.task == 'dynacool.index':
        # Slow the wrist near the keyway. Record feedback commands for replay.
        for _ in range(650):
            q[6] -= np.clip(.03 * math.radians(90.6 - env.q['lab.index']), 0, .005)
            yield q.copy()
            if env.stage:
                break
        return

    m = env.m
    scratch = mj.MjData(m)
    scratch.qpos[:] = env.d.qpos
    site = m.site(arm['site']).id
    joints = [m.joint(n) for n in arm['joints'][:7]]
    pos = [j.qposadr[0] for j in joints]
    dof = [j.dofadr[0] for j in joints]
    jac = np.empty((6, m.nv))
    n = 640 if case.roll else 384
    twist = np.array([0, 0, .001*case.dz, math.radians(case.roll), 0, 0]) / n

    def delta(angles):
        scratch.qpos[pos] = angles
        mj.mj_kinematics(m, scratch)
        mj.mj_comPos(m, scratch)
        mj.mj_jacSite(m, scratch, jac[:3], jac[3:], site)
        return np.linalg.lstsq(jac[:, dof], twist, rcond=None)[0]

    for _ in range(n):
        q = q + delta(q + .5*delta(q))
        yield q
    for _ in range(85):
        yield q


def run(case, commands, gripping):
    env = Env(case.task, robot=True)
    m, d = env.m, env.d
    joint = 'lab.' + case.joint
    body = m.body('lab.' + case.body).id
    assert not any(m.actuator(i).name == 'assist.' + joint for i in range(m.nu))
    if case.lead:
        env.step(case.lead, ticks=120)
        assert env.stage == 1
    assert joint not in env.blocked, env.blocked
    stage = env.stage
    start = env.q[joint]
    arm = env.rig['arms'][case.side]
    initial, final, clear = np.array(case.jaws)*.001
    if not gripping:
        initial = final = clear
    for j, a, x in zip(arm['joints'], arm['actuators'], [*case.start, initial/2, initial/2]):
        d.joint(j).qpos[0] = d.ctrl[m.actuator(a).id] = x
    mj.mj_forward(m, d)

    floor = m.geom('floor').id
    pads = {m.geom(f'{case.side}_{finger}_pad_{i}').id: finger
            for finger in ('left','right') for i in range(1,6)}
    touching = set()
    def contacts(allow_grip):
        for c in d.contact:
            a, b = map(int, c.geom)
            if c.dist > 0:
                continue
            if floor in (a, b) and case.task == 'fse.load':
                # The cart wheels rest on the floor in both runs.
                other = b if a == floor else a
                assert m.geom(other).name.startswith('lab.cart.')
                continue
            if a in pads:
                a, b = b, a
            assert allow_grip and b in pads and m.geom_bodyid[a] == body, (
                case.task, m.geom(a).name, m.geom(b).name, c.dist)
            touching.add(pads[b])

    contacts(False)
    def step(q, width):
        target = [*q, width]
        if gripping:
            commands.append(target)
        env.step(arms={case.side: target})
        contacts(gripping)
        assert not env.failed and env.peak_overlap < .35, (case.task, env.peak_overlap)
        if not gripping:
            assert abs(env.q[joint]-start) < .01 and not env.contact, (case.task, env.q[joint])

    if gripping:
        for width in np.linspace(initial, final, 80):
            step(case.start, width)
        for q in path(case, env, arm):
            step(q, final)
    else:
        for target in commands:
            step(target[:7], clear)

    moved = float(env.q[joint] - start)
    if gripping:
        assert env.contact and touching == {'left','right'}, (case.task, touching)
        assert moved / case.minimum >= 1, (case.task, moved)
        if not case.end:
            assert env.stage > stage, (case.task, env.stage, moved)
    else:
        assert env.stage == stage
    return moved, env.peak_overlap


def check(export=False):
    results = {}
    for case in CASES:
        commands = []
        moved, peak = run(case, commands, True)
        clear, _ = run(case, commands, False)
        unit = 'deg' if case.joint in ('index','roll') else 'mm'
        results[case.task] = dict(joint=case.joint, unit=unit, moved=moved,
                                  clear=clear, peak_mm=peak)
        if export:
            from build import DATA, writegz
            scene = case.task.split('.')[0]
            trajectory = np.round(commands, 8).tolist()
            writegz(DATA / (scene + '.grasp.json.gz'), dict(
                task=case.task, side=case.side, joint='lab.' + case.joint,
                minimum=case.minimum, q=trajectory[0], clear=case.jaws[2]/1000,
                lead=case.lead, path=trajectory))
    return results


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--export', action='store_true',
                        help='Write the checked 100 Hz arm commands for browser replay')
    for name, r in check(parser.parse_args().export).items():
        print(f"{name:<18} {r['joint']:<11} {r['moved']:+8.3f} {r['unit']:<3}  "
              f"clear {r['clear']:+.3f}  peak overlap {r['peak_mm']:.4f} mm")
