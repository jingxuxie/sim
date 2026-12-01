"""Seeded table setups and the contact-based Nikon demonstration fixture.

Only reset poses the free chip. The privileged demonstrator uses observed
body/site coordinates to move the tool, pressing the edges with spring tips.
Nothing constrains the chip to the jaws, slide or stage.
"""
import math
import numpy as np


def quaternion(yaw, pitch=0):
    a,b = yaw/2, pitch/2
    return [math.cos(a)*math.cos(b), math.cos(a)*math.sin(b),
            math.sin(a)*math.sin(b), math.sin(a)*math.cos(b)]


def reset_pose(rng,kind):
    """Joint coordinates in SI units; nudge uses the parked, lowered stage."""
    tool = [float(rng.uniform(.089,.155)),float(rng.uniform(-.260,-.231)),.0035,
            *quaternion(rng.uniform(-.35,.35))]
    if kind=='bench':
        chip = [float(rng.uniform(-.074,.025)),float(rng.uniform(-.236,-.209)),-.00050,
                *quaternion(rng.uniform(-.26,.26))]
    elif kind=='nudge':
        chip = [float(rng.uniform(-.014,.014)),float(rng.uniform(-.096,-.094)),.1485,
                *quaternion(0)]
    else:
        raise ValueError(kind)
    return {'chip_free':chip,'tool_free':tool}


class Handling:
    def __init__(self,kind):
        if kind not in ('bench','nudge'):
            raise ValueError(kind)
        self.kind=kind
        self.done=False
        self.phase='ready'
        self.waypoints=None

    def _plan(self,s):
        p=s.poses()
        home=np.array(p['tool']['p'])
        home_q=p['tool']['q']
        chip=s.site('device_chip_center')
        support=.157+s.q('stage_z')
        axis=s.d.xmat[s.m.body('chip').id].reshape(3,3)
        yaw=math.atan2(axis[1,0],axis[0,0])
        pitch=-.125
        aim=quaternion(yaw,pitch)
        forward=np.array([-math.sin(yaw),math.cos(yaw),0.])
        up=np.array([0.,0.,1.])
        # Keep the rounded beaks just above the bench, with the wider backs
        # of both blades elevated. Grip at the sides of the uppermost die.
        height=.00077-.0593*math.sin(pitch)
        open_jaws=.039
        yield 'lift_tweezers',home+up*.024,home_q,0.,.04
        if self.kind=='bench':
            pickup=chip-forward*.0570+up*(height-.0005)
            yield 'open_and_align',pickup+up*.012,aim,open_jaws,.16
            yield 'approach_edges',pickup,aim,open_jaws,.10
            yield 'grasp_edges',pickup,aim,0.,.44
            carry=pickup+up*(support+.011)
            yield 'lift_chip',carry,aim,0.,.07
            on_slide=np.array([s.q('stage_x'),-.076+s.q('stage_y'),support+.0005])
            place=on_slide-forward*.0570+up*(height-.0005)
            yield 'move_over_slide',place+up*.010,aim,0.,.10
            # Release less than 0.1 mm above the support. Gravity seats it.
            yield 'lower_chip',place+up*.00008,aim,0.,.10
            yield 'release_chip',place+up*.00008,aim,open_jaws,.44
            yield 'clear_chip',place+up*.010,aim,open_jaws,.06
        else:
            # Both relaxed tips meet the front side. The star starts outside
            # the Y rack's travel: slide the die relative to the carriage.
            push=chip-forward*.067+up*(height-.0005)
            yield 'raise_to_slide',home+up*(push[2]+.010-home[2]),aim,0.,.07
            yield 'approach_front_edge',push+up*.010,aim,0.,.06
            yield 'lower_to_edge',push,aim,0.,.06
            yield 'push_edge',push+.019*forward,aim,0.,.14
            yield 'clear_edge',push,aim,0.,.10
        yield 'retract_tweezers',np.array([home[0],home[1],support+.018]),aim,0.,.05
        yield 'park_tweezers',home,home_q,0.,.10

    def control(self,s):
        if self.done:
            return {}
        now=float(s.d.time)
        if self.waypoints is None:
            self.waypoints=self._plan(s)
            self.action=None
        if self.action is not None:
            tool=s.poses()['tool']
            close=np.linalg.norm(np.array(tool['p'])-self.action['tool_position'])<.00008
            aligned=abs(np.dot(tool['q'],self.action['tool_quaternion']))>.999999
            if not close or not aligned:
                self.arrived=None
            elif self.arrived is None:
                self.arrived=now
            if self.arrived is None or now-self.arrived<self.dwell:
                return self.action
        try:
            self.phase,p,q,jaw,self.dwell=next(self.waypoints)
        except StopIteration:
            self.done=True
            self.phase='parked'
            return {}
        self.arrived=None
        self.action={'tool_position':p.tolist(),'tool_quaternion':list(q),
                     'tool_speed':.010 if self.phase=='push_edge' else .1,
                     'jaw_left_angle':jaw,'jaw_right_angle':jaw}
        return self.action
