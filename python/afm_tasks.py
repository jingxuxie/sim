"""Cypher scanner service. A driven handle moves the free die by edge friction."""
import math
import numpy as np
from bench_handling import Transport,status
from nikon_handling import quaternion

TASKS={'afm.'+key:dict(asset='afm',chip_task=key,title=title,seconds=limit,
                       description=text,exposures=[],baseline='state-informed bench fixture')
       for key,title,limit,text in [
    ('full','Full task · load and recover a chip',95,
     'Load the chip, secure the enclosure, then retrieve the chip and leave the scanner closed.'),
    ('access','Open the scanner',22,'Open the enclosure, lower the sample platform and withdraw the scanner.'),
    ('place','Place the chip on the puck',27,'Place the chip face up on the exposed magnetic puck.'),
    ('load','Load and close',55,'Load the chip and leave the scanner docked, door closed and handle stowed.'),
    ('unload','Retrieve the chip',55,'Return the chip to the table and secure the enclosure.'),
    ('cycle','Cycle the enclosure',34,'Open and inspect the scanner, then secure both releases.')]}

class ChipTask:
    def __init__(self,t):
        self.task=t;self.kind=t.spec['chip_task'];self.phase='Manual control'
        self.plan=None;self.exposures={};self.loaded_since=None

    def initial(self,rng):
        self.home=[rng.uniform(.045,.063),rng.uniform(-.283,-.271),-.00050]
        initial=dict(chip_free=[*self.home,*quaternion(rng.uniform(-.1,.1))],
                     tool_free=[rng.uniform(.12,.146),-.30,.0035,*quaternion(rng.uniform(-.18,.18))])
        if self.kind=='unload':initial['chip_free'][:3]=[.008,-.04,.201]
        if self.kind=='place':
            initial.update(door_latch_angle=math.pi/2,door_angle=-1.82,
                           engage_angle=-3.,scanner_latch_angle=1.35,drawer_travel=.104)
        return initial

    def grade(self,r,contacts,capture):
        t=self.task;s=t.sim;k=self.kind;v=t.visited
        st=status(s,contacts);d=s.q('drawer_travel')
        chip=s.site('device_chip_center');puck=s.site('sample_puck_center')
        centered=math.dist(chip[:2],puck[:2])<.00065
        clear=st['flat'] and st['tool_clear']
        loaded=bool(clear and centered and st['supported'])
        if s.q('door_latch_angle')>.5:t.event('handle_lifted')
        if 'handle_lifted' in v and s.q('door_angle')<-1.1:t.event('door_open')
        if 'door_open' in v and s.q('approach_z')<-.00125:t.event('platform_lowered')
        if 'platform_lowered' in v and s.q('scanner_latch_angle')>.65:t.event('scanner_released')
        out=d>.092 and 'scanner_released' in v
        if out:t.event('drawer_out')
        if out and st['edge_grip'] and chip[2]>.012:t.event('chip_lifted')
        if out and loaded and 'chip_lifted' in v:t.event('chip_on_puck')
        sealed=(d<.0005 and s.q('scanner_latch_angle')<.05 and s.q('door_angle')>-.015
                and s.q('door_latch_angle')<.05 and s.q('cantilever_lift')<.025)
        if sealed and loaded and ('chip_on_puck' in v or k=='unload'):
            if self.loaded_since is None:self.loaded_since=s.d.time
            if s.d.time-self.loaded_since>.20:t.event('loaded_and_closed')
        else:self.loaded_since=None
        if out and 'loaded_and_closed' in v and st['edge_grip'] and not st['supported']:
            t.event('retrieved')
        if 'retrieved' in v and clear and st['on_table']:t.event('chip_returned')
        success={'access':out,'place':loaded and 'chip_on_puck' in v,
            'load':loaded and sealed and 'loaded_and_closed' in v,
            'cycle':sealed and 'drawer_out' in v}.get(k,
              sealed and 'chip_returned' in v and clear and abs(chip[2]+.0005)<.00002)
        r.update(success=bool(success),phase=self.phase,loaded=loaded,closed=bool(sealed),
                 drawer_m=d,approach_m=s.q('approach_z'),**st)
        return r

    def drive(self,phase,joint,value,tol=.019):
        self.phase=phase;s=self.task.sim
        yield {joint:value}
        while abs(s.q(joint)-value)>tol:yield {}
        for _ in range(8):yield {}

    def open(self):
        yield from self.drive('Lift the handle','door_latch_angle',math.pi/2)
        yield from self.drive('Swing the door','door_angle',-1.82)
        yield from self.drive('Lower the puck','engage_angle',-3.)
        yield from self.drive('Release scanner','scanner_latch_angle',1.35)
        yield from self.drive('Withdraw drawer','drawer_travel',.104,.0004)

    def close(self):
        yield from self.drive('Dock the drawer','drawer_travel',0.,.0004)
        yield from self.drive('Lock the scanner','scanner_latch_angle',0.)
        yield from self.drive('Raise the puck','engage_angle',0.)
        yield from self.drive('Close the door','door_angle',0.,.009)
        yield from self.drive('Stow the handle','door_latch_angle',0.)

    def transport(self,back):
        s=self.task.sim
        yield from self.drive('Lift the holder','cantilever_lift',.53)
        dest=s.site('sample_puck_center')+[0,0,.001] if not back else self.home
        move=Transport(dest,via=[[.008,-.245,.204]],lift=.0045)
        while not move.done:
            command=move.control(s)
            self.phase=('Unload' if back else 'Load')+' · '+move.phase
            yield command
        yield from self.drive('Seat the holder','cantilever_lift',0.)

    def workflow(self):
        k=self.kind
        if k!='unload':
            if k!='place':yield from self.open()
            if k=='access':return
            if k!='cycle':yield from self.transport(False)
            if k=='place':return
            yield from self.close()
        if k in ('full','unload'):
            self.phase='Loaded and latched'
            while 'loaded_and_closed' not in self.task.visited:yield {}
            for _ in range(26):yield {}
            yield from self.open()
            yield from self.transport(True)
            yield from self.close()

    def baseline(self):
        if self.plan is None:self.plan=self.workflow()
        return next(self.plan,{})
