"""A reversible edge grasp. Only the optional tweezer *handle* is driven."""
import math
import numpy as np
from nikon_handling import Handling,quaternion


def grip_type(t, edges, tips):
    """Require either a spread lateral grasp or a verified tabletop pinch."""
    s=t.sim
    span=math.dist(*tips)
    edge=s.extra.get('edge_pinch',{})
    if span>.0105:t.event('tips_opened')
    if edge.get('ready'):t.event('bench_overhang')
    if not all(any(n.startswith('tip_'+side) for n in edges) for side in ('left','right')):
        return None
    if edge.get('vertical'):
        t.event('bench_overhang')
        t.event('vertical_grip')
        kind='vertical'
    else:
        normal=s.d.xmat[s.m.body('chip').id].reshape(3,3)[:,2]
        if 'tips_opened' not in t.visited or span<.0095 or abs((tips[0]-tips[1])@normal)>.35*span:
            return None
        kind='lateral'
    t.event('edge_grip')
    return kind


def status(t,contacts):
    s=t.sim
    center=s.site('device_chip_center')
    edges=[c['b'] if c['a']=='chip_geom' else c['a'] for c in contacts
           if 'chip_geom' in (c['a'],c['b']) and c['normal_N']>1e-6]
    tips=[s.site('jaw_'+side+'_tip') for side in ('left','right')]
    kind=grip_type(t,edges,tips)
    clear=min(math.dist(v,center) for v in tips)>.012 and not any(n.startswith('tip_') for n in edges)
    flat=s.d.xmat[s.m.body('chip').id].reshape(3,3)[2,2]>.995
    return dict(edge_grip=kind is not None,grip_type=kind,tool_clear=bool(clear),flat=bool(flat),
                supported=s.meta.get('sample_support','stage_surface') in edges,
                on_table='bench' in edges,chip_z_m=float(center[2]))


class Transport(Handling):
    """Locations are die centers in meters. via runs in the direction of
    travel. lift is the clearance above the higher surface on the loaded leg.
    yaw selects the nearest pair of edges to the requested approach direction.
    """
    def __init__(self,destination,via=(),lift=.010,yaw=0.,pitch=-.125):
        super().__init__('bench')
        self.destination=np.array(destination)
        self.via=[np.array(x) for x in via]
        self.lift=lift
        self.yaw=yaw
        self.pitch=pitch

    def _plan(self,s):
        pose=s.poses()['tool']
        home=np.array(pose['p'])
        chip=s.site('device_chip_center')
        rot=s.d.xmat[s.m.body('chip').id].reshape(3,3)
        angle=math.atan2(rot[1,0],rot[0,0])
        yaw=self.yaw+math.remainder(angle-self.yaw,math.pi/2)
        aim=quaternion(yaw,self.pitch)
        forward=np.array([-math.sin(yaw),math.cos(yaw),0.])
        up=np.array([0.,0.,1.])
        offset=-.057*forward + (.00027-.0593*math.sin(self.pitch))*up
        start=chip+offset
        target=self.destination+offset
        opened=.039
        raised=max(start[2],target[2])+self.lift
        def at(p,z):return np.array([p[0],p[1],z])
        yield 'lift_tweezers',at(home,max(start[2]+.025,home[2]+.025)),pose['q'],0.,.05
        yield 'spread_tips',at(home,max(start[2]+.025,home[2]+.025)),aim,opened,.05
        if start[2]>target[2]:
            for p in reversed(self.via):
                yield 'approach_stage',p+offset,aim,opened,.06
        yield 'open_and_align',start+up*self.lift,aim,opened,.16
        yield 'approach_edges',start,aim,opened,.10
        yield 'grasp_edges',start,aim,0.,.42
        yield 'lift_chip',at(start,raised),aim,0.,.07
        for p in self.via:
            yield 'carry_chip',p+offset,aim,0.,.06
        yield 'carry_chip',at(target,raised),aim,0.,.10
        yield 'lower_chip',target+up*.00008,aim,0.,.10
        yield 'release_chip',target+up*.00008,aim,opened,.42
        yield 'clear_chip',target+up*self.lift,aim,opened,.08
        if start[2]<target[2]:
            for p in reversed(self.via):
                yield 'withdraw',p+offset,aim,opened,.06
        yield 'retract_tweezers',at(home,max(target[2]+.025,home[2]+.025)),aim,0.,.06
        yield 'level_tweezers',at(home,max(target[2]+.025,home[2]+.025)),pose['q'],0.,.12
        yield 'park_tweezers',home,pose['q'],0.,.10
