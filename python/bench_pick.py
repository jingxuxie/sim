"""The same chip and passive 2A tweezers on a bench without a microscope."""
import numpy as np
import mujoco as mj
from bench_handling import status
from nikon_handling import reset_pose

META = dict(sample_support='bench', chip_size_m=[.010,.010,.001])
SPEC = dict(id='bench.pick', asset='bench', title='Grip and lift', seconds=28, chip_task='pick',
            description='Use the tweezers to lift the chip more than 12 mm and hold for 0.30 seconds.')


def remove_microscope(root):
    """Remove the stand, its mechanisms and constraints before adding the arms."""
    world = root.find('worldbody')
    world.remove(world.find("body[@name='stand']"))
    retained = {n.get('name') for n in world.iter()}
    refs = ('joint','joint1','joint2','body1','body2','geom1','geom2','objname','site')
    for tag in ('actuator','equality','contact','sensor'):
        group = root.find(tag)
        for node in list(group):
            if any(node.get(k) not in retained for k in refs if k in node.attrib):
                group.remove(node)
    meshes = {n.get('mesh') for n in root.iter('geom')}
    assets = root.find('asset')
    for mesh in assets.findall('mesh'):
        if mesh.get('name') not in meshes:
            assets.remove(mesh)


class Pickup:
    spec = SPEC

    def __init__(self, sim):
        self.sim = sim

    def reset(self, seed=0):
        s = self.sim
        s.reset(seed)
        initial = reset_pose(np.random.default_rng(seed), 'bench')
        self.start_z = initial['chip_free'][2]
        for name, pose in initial.items():
            i = s.m.joint(name).qposadr[0]
            s.d.qpos[i:i+7] = pose
        mj.mj_forward(s.m, s.d)
        self.events, self.visited, self.result = [], set(), {}
        self.hold, self.success, self.failure = 0, False, None

    def event(self, name):
        if name not in self.visited:
            self.events.append(dict(event=name, time=round(float(self.sim.d.time),4)))
            self.visited.add(name)

    def step(self, action):
        if action:
            raise ValueError('The open bench accepts robot joint commands only.')
        s = self.sim
        s.step({})
        self.result = status(self, s.contact_info())
        self.failure = s.sample_fault['reason'] if s.sample_fault else None
        rise = self.result['chip_z_m'] - self.start_z
        lifted = self.result['edge_grip'] and rise > .012
        if lifted: self.event('chip_lifted')
        self.hold = self.hold+1 if lifted and not self.failure else 0
        self.result.update(rise_m=rise, hold_s=self.hold*.02)
        self.success = self.hold >= 15
