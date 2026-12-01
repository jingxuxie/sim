"""Slide-based Axioskop tasks. Only initial() sets poses; grade uses contacts."""
import math
import numpy as np

from bench_handling import Transport, status
from nikon_handling import quaternion, reset_pose
from zeiss_optics import ANGLES, LENSES, RUNOUT, capture, describe

RETIRED = ['zeiss.center','zeiss.focus','zeiss.image_focus']
TASKS = {
    'zeiss.'+key: dict(asset='zeiss', title=title, seconds=duration, chip_task=key,
                      description=text, exposures=mags, baseline='state-informed bench fixture')
    for key,title,duration,text,mags in (
        ('star_pair','Full task · image the star at 5× and 100×',120,
         'Take a 5× and a 100× image of the star on the chip.',[5,100]),
        ('prepare_slide','Transfer the chip to glass',32,
         'Use the tweezers to place the chip face up on the glass slide.',[]),
        ('seat_slide','Load the slide holder',35,
         'Put the loaded slide on the stage and secure it with the spring clip.',[]),
        ('illuminate','Set the reflected light',26,
         'Set the lamp to 6 V and take a clear, natural-color image of the star at 5×.',[5]),
        ('find_star','Find the star on the slide',45,
         'Find, focus and image the star at 5×.',[5]),
        ('switch','Switch safely to 100×',35,
         'Take a 5× image of the star, then a 100× image.',[5,100]),
        ('unload','Return the chip and glass to the table',42,
         'Unload the microscope and return the chip and slide separately to the table.',[])
    )
}
SLIDE = 'slide__Slide'
PARK = -.0088
LIT = dict(light_path_travel=.012,lamp_angle=3.,filter_travel=0.,neutral_travel=0.)


def pose(x,y,z,mag):
    return dict(stage_x_travel=x,stage_y_travel=y,focus_travel=z,turret_angle=ANGLES[mag])


def slide_status(sim, contacts):
    touch = [c['b'] if c['a']==SLIDE else c['a'] for c in contacts
             if SLIDE in (c['a'],c['b']) and c['normal_N']>1e-6]
    center = sim.site('slide_center')
    seat = sim.site('slide_seat')
    rotation = sim.d.site('slide_center').xmat.reshape(3,3)
    aligned = math.dist(center[:2], seat[:2]) < .00045 and abs(rotation[0,0])>.99994
    seated = aligned and abs(center[2]-seat[2]) < .00003
    clamped = any(n.startswith('clip__Curved_retaining_arm') for n in touch)
    deck = any(n.startswith('stage_x__Mechanical_stage') for n in touch)
    held = sim.extra.get('slide_held',False)
    # When the clip and left stop pinch the slide, static friction can carry
    # part of its weight; require a real contact on both sides of the load.
    captured = clamped and (deck or any(n.startswith('stage_x__Fixed_specimen') for n in touch))
    return dict(slide_on_table=bool('bench' in touch and not held),
                slide_seated=bool(seated), slide_clamped=bool(seated and captured and not held),
                clip_open=sim.q('clip_angle')>.45,slide_held=held)


class ChipTask:
    def __init__(self, task):
        self.task = task
        self.kind = task.spec['chip_task']
        self.exposures = {}
        self.last_exposure = None
        self.stable_since = None
        self.inserting = False
        self.survey_xy = None
        self.phase = 'Manual control'
        self.plan = None

    def initial(self, rng):
        k = self.kind
        free = reset_pose(rng,'bench')
        # Front foot ends at y = -178 mm. Keep the whole traverse in
        # front of it, allowing 61 mm of reach and 6 mm of clearance.
        free['tool_free'][1] -= .014
        self.return_chip = free['chip_free'][:3]
        self.return_slide = [float(rng.uniform(-.151,-.13)),float(rng.uniform(-.212,-.193)),-.0005]
        free['slide_free'] = [*self.return_slide, *quaternion(rng.uniform(-.10,.10))]
        color = int(rng.integers(4))
        nd = 1 if color==0 else int(rng.integers(2))
        dark = dict(lamp_angle=0.,light_path_travel=0.,filter_travel=.031*color,neutral_travel=.008*nd)
        if k in ('star_pair','prepare_slide','seat_slide'):
            mag = int(rng.choice([5,10,20,100]))
            sx,sy = rng.uniform([-.019,-.015],[.019,.015])
            z = rng.uniform(-.009, -.0045 if mag==100 else .001)
            if k=='seat_slide':
                x,y = self.return_slide[:2]
                free['chip_free'][:3]=[x+rng.uniform(-.003,.003),y,.0005]
            return {**free,**dark,**pose(sx,sy,z,mag),'clip_angle':-.25}

        # Contact near the left/back stops, rather than an equality to the
        # stage. The initial needle and focus are propagated by task.reset.
        yaw = float(rng.uniform(-.23,.23))
        mag = 100 if k=='unload' else 5
        lens = LENSES[mag]
        u,v = self.task.sim.meta['star_local_m'][:2]
        cx,cy = rng.uniform([-.004,-.002],[.004,.002])
        sx = lens.dx - cx - u*math.cos(yaw) + v*math.sin(yaw)
        sy = lens.dy - cy - u*math.sin(yaw) - v*math.cos(yaw)
        z = lens.plane-.185-sx*RUNOUT[0]-sy*RUNOUT[1]
        if k=='find_star':
            sx += rng.choice([-1.,1.])*rng.uniform(.005,.012)
            sy += rng.uniform(-.007,.007)
            z += rng.uniform(-.00044,.00044)
        free['slide_free'] = [sx-.000049,-.070+sy+.000049,.1835+z,*quaternion(0)]
        free['chip_free'] = [sx+cx,-.070+sy+cy,.1845+z,*quaternion(yaw)]
        return {**free, **(dark if k=='illuminate' else LIT), **pose(sx,sy,z,mag)}

    def grade(self,result,contacts,capture_requested):
        t = self.task
        s = t.sim
        k = self.kind
        now = float(s.d.time)
        chip = status(s,contacts)
        slide = slide_status(s,contacts)
        loaded = chip['supported'] and chip['flat'] and chip['tool_clear']
        grip = chip['edge_grip']
        if math.dist(s.site('jaw_left_tip'),s.site('jaw_right_tip')) > .0105:t.event('tips_opened')
        if grip and 'tips_opened' in t.visited:t.event('edge_grip')
        if grip and 'edge_grip' in t.visited and chip['chip_z_m']>.004:t.event('chip_lifted')
        if loaded and slide['slide_on_table'] and 'chip_lifted' in t.visited:t.event('chip_on_glass')
        prepared = k!='star_pair' or 'chip_on_glass' in t.visited
        if slide['clip_open']:t.event('clip_opened')
        if k in ('star_pair','seat_slide') and 'slide_clamped' not in t.visited:
            distance=math.dist(s.site('slide_center'),s.site('slide_seat'))
            if not slide['clip_open'] or not prepared or distance>.018:
                self.inserting=False
            elif loaded and .0005<distance<.014:
                self.inserting=True
            if self.inserting and loaded and slide['slide_seated']:t.event('slide_inserted')
            if loaded and slide['slide_clamped'] and 'slide_inserted' in t.visited:t.event('slide_clamped')

        view = describe(s)
        mag = view['magnification']
        if abs(view['lamp_volts']-6.)<=.4:t.event('meter_at_6v')
        reasons = list(view['reasons'])
        if k in ('star_pair','find_star'):
            xy=(s.q('stage_x_travel'),s.q('stage_y_travel'))
            if (loaded and slide['slide_clamped'] and mag==5 and self.survey_xy is None and
                view['optical_status']=='star_out_of_view' and abs(view['defocus_m'])<=LENSES[5].focus_tol
                and math.dist(view['axis_xy_m'],s.site('chip_surface')[:2])<.0048):
                self.survey_xy=xy
                t.event('focused_on_pattern')
            if (self.survey_xy and mag==5 and view['star_visible'] and
                math.dist(xy,self.survey_xy)>.0005):t.event('found_star_after_scan')
            if 'found_star_after_scan' not in t.visited:reasons.append('focus_on_pads_then_scan')
        if not loaded: reasons.append('release_chip_on_slide')
        if not slide['slide_clamped']: reasons.append('secure_slide_in_holder')
        if k=='star_pair' and 'slide_clamped' not in t.visited: reasons.append('load_slide_using_clip')
        if k in ('star_pair','switch') and mag==100 and 5 not in self.exposures: reasons.append('capture_5x_first')
        if mag not in t.spec['exposures']: reasons.append('wrong_objective')
        if reasons:self.stable_since=None
        elif self.stable_since is None:self.stable_since=now
        if not reasons and now-self.stable_since<.10: reasons.append('wait_until_still')
        if capture_requested:
            self.last_exposure=dict(time_s=now,magnification=mag,accepted=not reasons,reasons=reasons)
            if not reasons:
                frame=capture(s,size=512)
                self.exposures[mag]=frame
                t.event('captured_%dx'%mag)
                t.record_chip_frame(frame,'accepted exposure')
        shots=all(m in self.exposures for m in t.spec['exposures'])
        off=view['lamp_volts']<.08
        if shots and k in ('star_pair','unload'):
            if off:t.event('lamp_turned_off')
            if slide['slide_seated'] and slide['clip_open']: t.event('clip_reopened')
            if loaded and slide['slide_on_table'] and 'clip_reopened' in t.visited:t.event('slide_returned')
            if 'slide_returned' in t.visited and grip and chip['chip_z_m']>.004:t.event('chip_lifted_off_glass')
            if 'chip_lifted_off_glass' in t.visited and chip['on_table'] and chip['flat'] and chip['tool_clear']:t.event('chip_returned')
        if k=='prepare_slide':success=loaded and slide['slide_on_table'] and 'chip_on_glass' in t.visited
        elif k=='seat_slide':success=loaded and slide['slide_clamped'] and 'slide_clamped' in t.visited
        elif k in ('star_pair','unload'):
            tool=s.d.xpos[s.m.body('tool').id]
            success=(shots and off and slide['slide_on_table'] and 'chip_returned' in t.visited
                     and chip['on_table'] and chip['flat'] and chip['tool_clear'] and tool[2]<.006
                     and all(abs(coord)<.60 for pos in (s.site('slide_center'),s.site('chip_surface'),tool)
                             for coord in pos[:2]))
        else:success=shots
        result.update(**chip,**slide,success=bool(success),phase=self.phase,exposures=list(self.exposures),
                      last_exposure=self.last_exposure, ready_to_capture=not reasons,capture_reasons=reasons,
                      optical_status=view['optical_status'],lamp_volts=view['lamp_volts'],
                      filter_name=view['filter_name'],nd_clear=view['nd_clear'])
        if loaded and mag and slide['slide_seated']:result.update(error_m=view['star_error_m'],defocus_m=view['defocus_m'])
        return result

    def wait(self,phase,action,delay):
        self.phase=phase
        end=self.task.sim.d.time+delay
        yield action
        while self.task.sim.d.time<end:yield {}

    def carry(self,xyz,phase):
        self.phase=phase
        yield dict(aux_slide=list(xyz))
        while math.dist(xyz,self.task.sim.site('slide_center'))>.000025:yield {}

    def transfer(self,destination):
        h=Transport(destination)
        while not h.done:
            action=h.control(self.task.sim)
            self.phase='Tweezers · '+h.phase
            yield action

    def park(self):
        s=self.task.sim
        self.phase='Lower the sample before indexing'
        yield {'focus_travel':PARK}
        while abs(s.q('focus_travel')-PARK)>.000070:yield {}
        self.phase='Park 5× over the holder'
        yield dict(turret_angle=0.,stage_x_travel=0.,stage_y_travel=0.)
        while max(abs(s.q('stage_x_travel')),abs(s.q('stage_y_travel')))>.00001 or abs(s.q('turret_angle'))>.001:yield {}

    def load(self):
        s=self.task.sim
        yield from self.park()
        yield from self.wait('Hold the spring clip open',{'clip_angle':.8},.45)
        x,y,z = s.site('slide_seat')
        start = s.site('slide_center')
        yield from self.carry([*start[:2],z+.004],'Lift the loaded slide')
        yield from self.carry([x,y,z+.004],'Align the glass with the holder')
        yield from self.carry([x,y,z+.000008],'Seat the slide on the deck')
        yield from self.wait('Release glass',{'aux_slide':None},.30)
        yield from self.wait('Let the spring clip grip the slide',{'release':'clip_angle'},.85)

    def unload(self):
        s=self.task.sim
        yield from self.wait('Turn the lamp off',{'lamp_angle':0.},1.14)
        yield from self.park()
        yield from self.wait('Hold the spring clip open',{'clip_angle':.8},.45)
        x,y,z=s.site('slide_center')
        yield from self.carry([x,y,z+.004],'Lift the slide from the holder')
        yield from self.carry([*self.return_slide[:2],z+.004],'Withdraw the loaded slide')
        yield {'release':'clip_angle'}
        yield from self.carry(self.return_slide,'Lower the glass onto the table')
        yield from self.wait('Release the slide',{'aux_slide':None},.20)
        yield from self.transfer(self.return_chip)

    def expose(self,mag):
        s=self.task.sim
        found=None
        if mag==5 and self.kind in ('find_star','star_pair'):
            from survey import FIELDS,find_star
            # First focus on ordinary pads. Work across overlapping fields
            # relative to the die outline; detect the star from pixels only.
            for i,(a,b) in enumerate(FIELDS):
                self.phase='Focus on pads' if i==0 else f'Survey field {i+1}'
                sx,sy= s.q('stage_x_travel'),s.q('stage_y_travel')
                x,y,z=s.site('chip_surface')
                target_x=sx-x-a
                target_y=sy-.070-y-b
                focus=s.q('focus_travel')+.185-z-target_x*RUNOUT[0]-target_y*RUNOUT[1]
                yield dict(stage_x_travel=target_x,stage_y_travel=target_y,focus_travel=focus)
                while (abs(s.q('focus_travel')-focus)>6e-6 or
                       abs(s.q('stage_x_travel')-target_x)>12e-6 or
                       abs(s.q('stage_y_travel')-target_y)>12e-6):yield {}
                frame=self.task.record_chip_frame(capture(s),'survey')
                self.task.event(f'survey_field_{i+1}')
                offset=find_star(frame)
                if offset is not None:
                    self.task.event('star_found_in_image')
                    found=[s.q('stage_x_travel')+offset[0],s.q('stage_y_travel')+offset[1]]
                    break
            if found is None:
                self.phase='Star not found'
                while True:yield {}
        self.phase=f'Locate and focus the star at {mag}×'
        while not self.task.result.get('ready_to_capture'):
            view=describe(s)
            x,y=found if found else (view['target_x_m'],view['target_y_m'])
            yield dict(stage_x_travel=x,stage_y_travel=y,focus_travel=view['target_z_m'])
        yield from self.wait(f'Capture {mag}×',{'capture':True},.25)

    def sequence(self):
        t=self.task
        s=t.sim
        k=self.kind
        if k in ('prepare_slide','star_pair'):
            yield from self.transfer(s.site('slide_center')+[0,0,.001])
        if k in ('seat_slide','star_pair'):yield from self.load()
        if k in ('illuminate','star_pair'):
            yield from self.wait('Set the meter to 6 V',{'lamp_angle':3.},1.1)
            yield from self.wait('Route light to the camera',{'light_path_travel':.012},.55)
            yield from self.wait('Index clear and withdraw ND',dict(filter_travel=0.,neutral_travel=0.),1.15)
        if 5 in t.spec['exposures']:yield from self.expose(5)
        if 100 in t.spec['exposures']:
            self.phase='Lower the slide before rotating'
            yield {'focus_travel':-.0065}
            while s.q('focus_travel')>-.0064:yield {}
            yield from self.wait('Index 100×',{'turret_angle':ANGLES[100]},1.5)
            yield from self.expose(100)
        if k in ('star_pair','unload'):yield from self.unload()

    def baseline(self):
        if self.plan is None:self.plan=self.sequence()
        return next(self.plan,{})
