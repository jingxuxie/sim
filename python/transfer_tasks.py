"""Double-plane marker alignment and safe transfer-station handling."""
import math
import numpy as np
from bench_handling import Transport,status,quaternion
from transfer_optics import CHIP_ANGLE,describe,capture

RETIRED=['transfer.touch']
TASKS={'transfer.'+k:dict(asset='transfer',chip_task=k,seconds=seconds,
                          title=title,description=goal,exposures=[],
                          baseline='state-informed bench fixture')
       for k,seconds,title,goal in [
    ('full',100,'Full task · register two arrows','Align the arrow on the chip to the arrow on the glass slide under 20×.'),
    ('clearance',32,'Clear the loading path','Open a safe loading gap under the glass slide.'),
    ('load',40,'Load and seal the chip','Use the tweezers to load the chip over the vacuum port and secure it.'),
    ('align',50,'Align and lock at 20×','Align the loaded chip with the glass arrow. Check both focal planes.'),
    ('inspect',24,'Inspect both focal planes','Verify registration of the two arrows by focusing on each under 20×.'),
    ('unload',42,'Recover the chip','Vent the chuck, return the chip to the table and shut down the source.')
]}
PI2=math.pi/2
FINE_RATIO=.000635/(math.tau*.0413)
LIT=dict(illumination_power_angle=.35,illumination_angle=3.8,light_path_travel=.012)


class ChipTask:
    def __init__(self,task):
        self.t=task
        self.s=task.sim
        self.kind=task.spec['chip_task']
        self.phase='Manual control'
        self.exposures={}
        self.seen=set()
        self.plane=None
        self.plan=None

    def initial(self,rng):
        k=self.kind
        self.home=[float(rng.uniform(-.200,-.155)),float(rng.uniform(-.330,-.310)),-.0005]
        self.destination=[float(rng.uniform(-.106,-.104)),float(rng.uniform(-.021,-.019)),.1625]
        tool=[float(rng.uniform(-.060,-.014)),float(rng.uniform(-.365,-.345)),.0035,
              *quaternion(rng.uniform(-.28,.28))]
        yaw=rng.uniform(-.13,.13)
        p=dict(tool_free=tool,chip_free=[*self.home,*quaternion(yaw)],
               stamp_x_travel=rng.uniform(-.002,.002),stamp_y_travel=rng.uniform(-.002,.002),
               stamp_z_travel=rng.uniform(-.0091,-.0089),scope_focus_travel=-.0187,
               objective_angle=0.,illumination_angle=0.,illumination_power_angle=0.,
               rotation_lock_angle=0.,vacuum_angle=0.)
        if k=='load':p.update(scope_focus_travel=.0096,stamp_z_travel=.0115)
        if k in ('align','inspect','unload'):
            p.update(chip_free=[*self.destination,*quaternion(yaw)],vacuum_angle=PI2,
                     scope_focus_travel=.0094,stamp_z_travel=.006,objective_angle=-PI2)
        if k in ('inspect','unload'):
            p.update(**LIT,rotation_lock_angle=PI2,stamp_z_travel=rng.uniform(-.00825,-.0079))
        if k=='inspect':
            yaw=-CHIP_ANGLE
            c,s=math.cos(yaw),math.sin(yaw)
            p.update(chip_free=[-.105-.0024*c-.001*s,-.020-.0024*s+.001*c,
                                .1625,*quaternion(yaw)],stamp_x_travel=0.,stamp_y_travel=0.)
        return p

    def grade(self,result,contacts,capture_requested):
        t,s,k=self.t,self.s,self.kind
        h=status(s,contacts)
        v=describe(s)
        sealed=s.extra.get('vacuum_sealed',False)
        clamped=s.q('rotation_lock_angle')>=.75
        glass=s.site('stamp_contact')[2]
        loading_gap=glass-s.site('transfer_target')[2]
        if loading_gap>.015:t.event('path_open')
        if h['edge_grip'] and not h['on_table'] and h['chip_z_m']>.01:
            t.event('chip_lifted')
            if (k=='unload' or 'registered' in t.visited) and not sealed:t.event('chip_removed')
        loaded=h['supported'] and h['flat'] and h['tool_clear']
        if loaded and sealed:t.event('vacuum_sealed')
        if loaded and 'chip_lifted' in t.visited:t.event('chip_placed')
        aligned=(loaded and sealed and clamped and v['magnification']==20 and
                 v['throughput']>=.50 and v['illumination_fraction']>=.55 and
                 .00006<v['gap_m']<.002 and v['glass_center_error_m']<80e-6 and
                 v['error_m']<10e-6 and abs(v['angle_error_rad'])<math.radians(.25) and
                 abs(s.q('stamp_tilt_angle'))<.004)
        # Both planes must be verified during the SAME uninterrupted
        # registration. A brief crossing of focus is not an inspection.
        if not aligned:self.seen.clear()
        plane=v['focus_plane'] if aligned else None
        if self.plane!=plane:
            self.plane=plane;self.since=s.d.time
        if plane and plane not in self.seen and s.d.time-self.since>=.14:
            self.seen.add(plane);t.event(plane+'_inspected')
            if t._record_images:t.record_chip_frame(capture(s),'verified '+plane)
            if len(self.seen)==2:t.event('registered')
        if h['on_table'] and h['tool_clear'] and h['flat'] and 'chip_removed' in t.visited:t.event('chip_returned')
        shutdown=('chip_returned' in t.visited and h['on_table'] and h['flat'] and h['tool_clear']
                  and s.q('vacuum_angle')<.1 and not v['illuminator_on'])
        success={'full':shutdown and 'registered' in t.visited and 'chip_placed' in t.visited,
                 'clearance':loading_gap>.015,
                 'load':loaded and sealed and 'chip_placed' in t.visited,
                 'align':aligned and len(self.seen)==2,'inspect':aligned and len(self.seen)==2,
                 'unload':shutdown}[k]
        result.update(success=bool(success),phase=self.phase,**h,
                      vacuum_sealed=sealed,clamped=bool(clamped),aligned=bool(aligned),
                      loading_gap_m=float(loading_gap),planes_checked=sorted(self.seen),
                      focus_plane=plane,optical_status=v['optical_status'])
        if h['supported']:
            result.update(error_m=v['error_m'],angular_error_deg=math.degrees(v['angle_error_rad']),
                          glass_gap_m=v['gap_m'],defocus_m=v['defocus_m'])
        return result

    def _wait(self,phase,seconds,**action):
        self.phase=phase
        end=self.s.d.time+seconds
        yield action
        while self.s.d.time<end:yield {}

    def _clear(self):
        s=self.s
        yield from self._wait('Raise microscope',.1,scope_focus_travel=.0096)
        while s.q('scope_focus_travel')<.00945:yield {}
        yield from self._wait('Lift glass slide',.1,stamp_z_travel=.0115)
        while s.site('stamp_contact')[2]<.181:yield {}

    def _transport(self,to,returning=False):
        tool=Transport(to,via=[[-.111,-.112,.1705]],lift=.007)
        previous=None
        while not tool.done:
            action=tool.control(self.s)
            self.phase='Tweezers · '+tool.phase
            if returning and tool.phase in ('lift_chip','carry_chip','lower_chip'):
                # A hard start at the waypoint can twist the die in the
                # spring jaws. Ramp the handle speed, allowing extra braking
                # distance for the 20 ms policy interval. No chip drive.
                goal=action['tool_position']
                if goal!=previous:
                    previous=goal
                    start=self.s.d.time
                distance=math.dist(goal,self.s.poses()['tool']['p'])
                accel=.5  # m/s²
                ramp=.005+accel*(self.s.d.time-start)
                brake=.85*math.sqrt(2*accel*distance)
                action['tool_speed']=max(.001,min(.1,ramp,brake))
            yield action

    def _align(self):
        s=self.s
        yield from self._wait('Index 20×',1.45,objective_angle=-PI2)
        yield from self._wait('Start illuminator',.5,illumination_power_angle=.35)
        yield from self._wait('Raise illumination',.65,**LIT)
        v=describe(s)
        x,y=v['axis_xy_m']
        yield from self._wait('Center glass arrow',1.8,stamp_x_travel=x+.105,stamp_y_travel=y+.02)
        # Approach from above in two stages with clearance for the actual
        # chip. Move the head between the etched and coated surfaces.
        yield from self._wait('Approach chip',2.,stamp_z_travel=-.005)
        yield from self._wait('Set optical gap',1.6,stamp_z_travel=-.00814)
        v=describe(s)
        yield from self._wait('Locate glass arrow',.95,scope_focus_travel=s.q('scope_focus_travel')+v['glass_defocus_m'])
        v=describe(s)
        yield from self._wait('Locate chip arrow',1.4,
            scope_focus_travel=s.q('scope_focus_travel')+v['chip_defocus_m'],
            **self._xy(v))
        # Leave ~1 degree for the fine micrometer. The off-axis marker
        # visibly moves when the stage is rotated and must be recentered.
        v=describe(s)
        angle=s.q('sample_theta_angle')-v['angle_error_rad']+.018
        yield from self._wait('Turn stage by hand',.84,sample_theta_angle=angle)
        yield from self._wait('Tighten left clamp',.58,rotation_lock_angle=PI2)
        v=describe(s)
        yield from self._wait('Turn fine micrometer',1.5,
            rotation_fine_knob_angle=s.q('rotation_fine_knob_angle')-v['angle_error_rad']/FINE_RATIO)
        yield from self._wait('Recover shifted arrow',1.55,**self._xy(describe(s)))

    def _xy(self,v):
        return {'sample_'+key+'_travel':self.s.q('sample_'+key+'_travel')+g-c
                for key,g,c in zip('xy',v['glass_xy_m'],v['chip_xy_m'])}

    def _inspect(self):
        s=self.s
        while 'registered' not in self.t.visited:
            plane='glass' if 'glass' not in self.seen else 'chip'
            v=describe(s)
            actions={'scope_focus_travel':s.q('scope_focus_travel')+v[plane+'_defocus_m']}
            if v['error_m']>6e-6 or v['glass_center_error_m']>70e-6:
                # Coarse correction with the loaded stage, then trim
                # residual microns with the independent glass micrometers.
                trim=math.dist(v['chip_xy_m'],v['axis_xy_m'])<58e-6
                for key,g,c in zip('xy',v['glass_xy_m'],v['chip_xy_m']):
                    name=('stamp_' if trim else 'sample_')+key+'_travel'
                    actions[name]=s.targets[name]+(.9*(c-g) if trim else .8*(g-c))
            if abs(v['angle_error_rad'])>.003:
                actions['rotation_fine_knob_angle']=s.q('rotation_fine_knob_angle')-v['angle_error_rad']/FINE_RATIO
            yield from self._wait('Verify '+plane+' arrow',.78,**actions)

    def _demo(self):
        k=self.kind
        if k in ('full','clearance'):yield from self._clear()
        if k in ('full','load'):
            yield from self._transport(self.destination)
            yield from self._wait('Open vacuum valve',.75,vacuum_angle=PI2)
        if k in ('full','align'):yield from self._align()
        if k in ('full','align','inspect'):yield from self._inspect()
        if k in ('full','unload'):
            yield from self._wait('Switch source off',.4,illumination_power_angle=0.)
            yield from self._clear()
            if k=='full':
                yield from self._wait('Release rotation clamp',.5,rotation_lock_angle=0.)
                yield from self._wait('Return stage',.85,sample_theta_angle=0.,
                                      sample_x_travel=0.,sample_y_travel=0.)
                yield from self._wait('Lock for pickup',.5,rotation_lock_angle=PI2)
            yield from self._wait('Vent chuck',.6,vacuum_angle=0.)
            yield from self._transport(self.home,returning=True)

    def baseline(self):
        if self.plan is None:self.plan=self._demo()
        return next(self.plan,{})
