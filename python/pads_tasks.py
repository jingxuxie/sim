"""Common reversible sample handling and finite controls for pad tasks."""
import math
from bench_handling import Transport, status, quaternion


def tasks(asset, rows):
    return {asset+'.'+k:dict(asset=asset,chip_task=k,seconds=sec,title=title,
            description=desc,exposures=[],baseline='state-informed bench fixture')
            for k,sec,title,desc in rows}


class PadTask:
    def __init__(self,task):
        self.t=task
        self.s=task.sim
        self.kind=task.spec['chip_task']
        self.phase='Manual control'
        self.exposures={}
        self.plan=None

    def poses(self,rng,bench_y,landing):
        self.home=[rng.uniform(.015,.040),bench_y+rng.uniform(-.008,.008),-.0005]
        self.center=landing
        yaw=rng.uniform(-.10,.10)
        loaded=self.kind not in ('full','load')
        return dict(chip_free=[*(self.center if loaded else self.home),*quaternion(yaw)],
                    tool_free=[rng.uniform(.090,.120),bench_y-.061,.0035,
                               *quaternion(rng.uniform(-.14,.14))])

    def grade_handling(self,result,contacts):
        h=status(self.t,contacts)
        t=self.t
        if h['edge_grip'] and not h['on_table'] and h['chip_z_m']>.01:
            t.event('chip_lifted')
            if self.kind=='unload' or self.finished in t.visited:t.event('chip_removed')
        landed=h['flat'] and h['supported'] and h['tool_clear']
        if landed and 'chip_lifted' in t.visited:t.event('chip_placed')
        # Plane/box contacts can report zero reaction for single steps
        # within a few microns of rest. Require a measured landing, then
        # count settled samples inside the solver tolerance.
        table=(h['on_table'] or ('chip_returned' in t.visited and abs(h['chip_z_m']+.0005)<8e-6))
        back=(h['flat'] and table and h['tool_clear'] and 'chip_removed' in t.visited)
        if back:t.event('chip_returned')
        result.update(**h,phase=self.phase)
        if self.kind=='full':result['success']=bool(back and self.finished in t.visited and 'chip_placed' in t.visited)
        if self.kind=='load':result['success']=bool(landed and 'chip_placed' in t.visited)
        if self.kind=='unload':result['success']=bool(back)
        return landed

    def move(self,phase,wait,**action):
        self.phase=phase
        yield action
        for _ in range(max(0,math.ceil(wait/.02)-1)):yield {}

    def transport(self,to,via,lift):
        tool=Transport(to,via=via,lift=lift)
        while not tool.done:
            action=tool.control(self.s)
            self.phase='Tweezers · '+tool.phase
            yield action

    def baseline(self):
        if self.plan is None:self.plan=self.demo()
        return next(self.plan,{})
