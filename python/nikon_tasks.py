"""Clean-chip tasks. Policy/grade use measured states; only reset writes poses."""
import math
import numpy as np

ND = ('nd4_travel', 'nd8_travel', 'nd16_travel')
ILLUMINATED = dict(light_path_travel=.012, shutter_travel=.003, **dict.fromkeys(ND,.006))
NIKON_TASKS = {
    'nikon.'+key: dict(asset='nikon', title=title, seconds=seconds,
                       chip_task=key, description=description, exposures=mags,
                       baseline='state-informed bench fixture')
    for key,title,seconds,description,mags in [
        ('star_pair','Full task · image the star at 5× and 100×',90,
         'Load the chip, photograph the star at 5× and 100×, then return the chip to the table.',[5,100]),
        ('pick','Grip and lift',28,
         'Spread the tweezers, grip the edges and lift the chip clear of the table.',[]),
        ('place','Load the microscope',48,
         'Lift the chip from the table, release it flat on the stage and withdraw the tips.',[]),
        ('nudge','Recover an out-of-range chip',48,
         'Push the chip by its edge to bring the star within stage travel. Take a 5× image.',[5]),
        ('illuminate','Open the camera path',25,
         'The star is aligned at 100×. Open the shutter, seat the bar and withdraw all three filters. Take an image.',[100]),
        ('find_star','Find and focus at 5×',35,
         'Focus on the pattern, scan the chip for the star and take a 5× image.',[5]),
        ('switch','Change from 5× to 100×',40,
         'Take the 5× image, then switch safely, recenter, refocus and take a 100× image.',[5,100]),
        ('clearance','Leave a raised empty port',25,
         'Lower the sample and index the 5× objective without hitting the stage or chip.',[]),
    ]
}

def stage_pose(x,y,z,slot):
    return dict(stage_x=x,stage_y=y,stage_z=z,x_angle=x*math.tau/.020,
                y_angle=y*math.tau/.016,coarse_angle=z*math.tau/.005,
                fine_angle=0.,turret_angle=slot*math.tau/7)

class ChipTask:
    def __init__(self, task):
        self.task=task
        self.kind=task.spec['chip_task']
        self.exposures={}
        self.last_exposure=None
        self.stable_since=None
        self.phase='Manual control'
        self.phase_start=0.
        self.handler=None
        self.survey_xy=None
        self.fields_seen=0
        self.survey_index=-1

    def initial(self,rng):
        from nikon_optics import LENSES,RUNOUT
        k=self.kind
        filters=dict(zip(ND, .006*rng.integers(0,2,3)))
        if k in ('pick','place','star_pair','nudge'):
            from nikon_handling import Handling,reset_pose
            mode='nudge' if k=='nudge' else 'bench'
            self.handler=Handling(mode)
            pose=reset_pose(rng,mode)
            self.return_position=pose['chip_free'][:3]
            if k=='nudge':
                return {**ILLUMINATED,**stage_pose(0.,0.,-.009,5),**pose}
            # Empty slot 4 is clear even at the upper travel limit. Other
            # empty sockets can have a low parked barrel over the plate.
            slot=int(rng.choice([0,1,4,5,6]))
            x,y=rng.uniform([-.037,-.025],[.037,.025])
            z=(rng.uniform(.0199,.020) if slot==4 else
               rng.uniform(-.0095,{0:.0008,1:-.0045,5:.011,6:.004}[slot]))
            return {**stage_pose(x,y,z,slot),**pose,**filters,
                    'shutter_travel':0.,'light_path_travel':0.}

        yaw=rng.uniform(-math.pi,math.pi)
        x,y=rng.uniform(-.004,.004,2)
        z=0.;slot=5
        lighting=ILLUMINATED
        if k=='clearance':
            slot=4;z=rng.uniform(.0199,.020)
            cx,cy=x,y-.062
        elif k=='find_star':
            x=rng.choice([-1.,1.])*rng.uniform(.007,.020)
            y=rng.uniform(-.014,.014)
            z=rng.uniform(-.00065,.00065)
            cx,cy=x+rng.uniform(-.003,.003),y-.062+rng.uniform(-.003,.003)
        else:
            mag=100 if k=='illuminate' else 5
            lens=LENSES[mag];slot=lens.slot
            z=lens.plane-.158-x*RUNOUT[0]-y*RUNOUT[1]
            u,v=self.task.sim.meta['star_local_m'][:2]
            cx=lens.dx-u*math.cos(yaw)+v*math.sin(yaw)
            cy=-.062+lens.dy-u*math.sin(yaw)-v*math.cos(yaw)
            if k=='illuminate':
                filters[ND[int(rng.integers(3))]]=0.
                lighting=dict(shutter_travel=0.,light_path_travel=0.,**filters)
        chip=[cx,cy,.1575+z,math.cos(yaw/2),0.,0.,math.sin(yaw/2)]
        return {**lighting,**stage_pose(x,y,z,slot),'chip_free':chip}

    def grade(self,result,contacts,capture_requested):
        from nikon_optics import describe,capture
        t=self.task;s=t.sim;k=self.kind;now=float(s.d.time)
        if s.nikon_fault:
            result.update(failure=s.nikon_fault['reason'],contact=s.nikon_fault)
            t.event(result['failure']);return result
        center=s.site('device_chip_center')
        if center[2]<-.002:
            result.update(failure='chip_fell_off_bench');return result
        edges=[c['b'] if c['a']=='chip_geom' else c['a'] for c in contacts
               if 'chip_geom' in (c['a'],c['b']) and c['normal_N']>1e-6]
        both=all(any(e.startswith('tip_'+side) for e in edges) for side in ('left','right'))
        tips=[s.site('jaw_'+side+'_tip') for side in ('left','right')]
        if math.dist(*tips)>.0105:t.event('tips_opened')
        if both and 'tips_opened' in t.visited:t.event('edge_grip')
        lifted=both and 'edge_grip' in t.visited and center[2]>.012
        if lifted:t.event('chip_lifted')
        supported='stage_surface' in edges
        clear=min(math.dist(tip,center) for tip in tips)>.012 and not any(e.startswith('tip_') for e in edges)
        flat=s.d.xmat[s.m.body('chip').id].reshape(3,3)[2,2]>.995
        loaded=supported and clear and flat
        if loaded and 'chip_lifted' in t.visited:t.event('chip_placed')
        if k=='nudge' and supported and any(e.startswith('tip_') for e in edges):t.event('edge_push')
        if k=='clearance' and s.q('stage_z')<.016:t.event('stage_lowered')

        view=describe(s)
        mag=view['magnification']
        # Observable focus-before-search condition. It does not prescribe
        # any particular XY path or require an agent to use the baseline.
        if k in ('star_pair','find_star') and loaded and mag==5 and self.survey_xy is None:
            if (view['optical_status']=='star_out_of_view' and abs(view['defocus_m'])<=30e-6
                    and math.dist(view['axis_xy_m'],center[:2])<.0048):
                self.survey_xy=[s.q('stage_x'),s.q('stage_y')]
                t.event('focused_on_pattern')
        if self.survey_xy and mag==5 and view['star_visible']:
            if math.dist(self.survey_xy,[s.q('stage_x'),s.q('stage_y')])>.0005:
                t.event('found_star_after_scan')
        if k=='nudge' and loaded and 'edge_push' in t.visited and (
            abs(view['target_y_m'])<=.027 and abs(view['target_x_m'])<=.039):t.event('star_in_reach')
        goal=t.spec['exposures']
        reasons=view['reasons'].copy()
        if not loaded:reasons.append('release_chip_on_stage')
        if k=='star_pair' and 'chip_placed' not in t.visited:reasons.append('place_with_tweezers')
        if k in ('star_pair','find_star') and 'found_star_after_scan' not in t.visited:
            reasons.append('focus_on_pads_then_scan')
        if k=='nudge' and 'star_in_reach' not in t.visited:reasons.append('push_chip_by_edge')
        if k in ('switch','star_pair') and mag==100 and 5 not in self.exposures:reasons.append('capture_5x_first')
        if mag not in goal:reasons.append('wrong_objective')
        if reasons:self.stable_since=None
        elif self.stable_since is None:self.stable_since=now
        if not reasons and now-self.stable_since<.1:reasons.append('wait_until_still')
        if capture_requested:
            self.last_exposure=dict(time_s=now,magnification=mag,accepted=not reasons,reasons=reasons)
            if not reasons:
                frame=capture(s,size=512)
                self.exposures[mag]=frame
                t.event('captured_%dx'%mag)
                t.record_chip_frame(frame,'accepted exposure')
        if k=='pick':success=lifted
        elif k=='place':success=loaded and 'chip_placed' in t.visited
        elif k=='clearance':success='stage_lowered' in t.visited and mag==5 and loaded
        elif k=='star_pair':
            if 100 in self.exposures and both and not supported:t.event('removed_chip')
            # A 0.23 g die occasionally has a zero normal impulse between
            # solver steps. Require verified contact and a seated underside.
            if 'removed_chip' in t.visited and 'bench' in edges:t.event('bench_contact')
            success=('bench_contact' in t.visited and abs(center[2]+.0005)<.00002 and clear and flat
                     and s.poses()['tool']['p'][2]<.006
                     and abs(center[0])<.65 and abs(center[1])<.60 and not view['shutter_open'])
            if success:t.event('chip_returned')
        else:success=all(m in self.exposures for m in goal)
        result.update(success=bool(success),phase=self.phase,chip_z_m=float(center[2]),
                      edge_grip=both,stage_support=supported,tool_clear=clear,
                      exposures=list(self.exposures),last_exposure=self.last_exposure,
                      ready_to_capture=not reasons,capture_reasons=reasons,
                      optical_status=view['optical_status'],survey_fields=self.fields_seen)
        if supported and mag:result.update(error_m=view['star_error_m'],defocus_m=view['defocus_m'])
        return result

    def change(self,phase):
        self.phase=phase
        self.phase_start=self.task.sim.d.time

    def baseline(self):
        from nikon_optics import describe,capture,RUNOUT
        from survey import FIELDS,find_star
        from bench_handling import Transport
        t=self.task;s=t.sim;k=self.kind
        elapsed=s.d.time-self.phase_start
        if self.phase=='Manual control':
            self.change({'pick':'Handle chip','nudge':'Handle chip','clearance':'Lower stage',
                         'star_pair':'Lower stage','place':'Lower stage','illuminate':'Open shutter',
                         'switch':'Expose star','find_star':'Locate star'}[k])
        if self.phase=='Lower stage':
            if s.q('stage_z')>-.00885:return {'coarse':-.009*math.tau/.005}
            self.change('Index 5×')
            return dict(turret=5,kx=0.,ky=0.)
        if self.phase=='Index 5×':
            if k=='clearance' or elapsed<1.8:return {}
            self.change('Handle chip')
        if self.handler and (self.phase=='Handle chip' or self.phase.startswith('Tweezers ·')):
            action=self.handler.control(s)
            self.phase='Tweezers · '+self.handler.phase
            if not self.handler.done:return action
            if k in ('pick','place'):return {}
            self.change('Open shutter' if k=='star_pair' else 'Locate star')
            elapsed=0.
        if self.phase=='Open shutter':
            if elapsed<.45:return dict(shutter_travel=.003)
            self.change('Withdraw ND filters');elapsed=0.
        if self.phase=='Withdraw ND filters':
            if elapsed<1.0:return {n:.006 for i,n in enumerate(ND) if elapsed>=.30*i}
            self.change('Pull camera selector');elapsed=0.
        if self.phase=='Pull camera selector':
            if elapsed<1.74:return dict(light_path_travel=.012*min(1.,elapsed/1.56))
            self.change('Expose star' if k=='illuminate' else 'Locate star')

        if self.phase=='Lower before rotating':
            if s.q('stage_z')>-.0078:return {'coarse':-.008*math.tau/.005,'fine':0.}
            self.change('Index 100×')
            return dict(turret=1)
        if self.phase=='Index 100×':
            if elapsed<1.65 or s.controller.objective()['magnification']!=100:return {}
            self.change('Locate star')
        def xy(x,y):return {'kx':x*math.tau/.020,'ky':y*math.tau/.016}
        def move_field(i):
            v=describe(s)
            center=s.site('device_chip_center')
            self.survey_index=i
            self.change('Survey field %d'%(i+1))
            return xy(s.q('stage_x')+v['axis_xy_m'][0]-center[0]-FIELDS[i][0],
                      s.q('stage_y')+v['axis_xy_m'][1]-center[1]-FIELDS[i][1])
        if self.phase=='Locate star':
            v=describe(s)
            if v['magnification']==5 and k in ('find_star','nudge','star_pair'):
                action=move_field(0)
                self.change('Bring pads into view')
                return action
            # Switch from the measured 5x center using the objective calibration.
            # The fine error can be corrected against the high-power image.
            self.change('Center at %d×'%v['magnification'])
            self.center_target=xy(s.q('stage_x')+85e-6,s.q('stage_y')+28e-6) if (
                v['magnification']==100 and 5 in self.exposures) else xy(s.q('stage_x'),s.q('stage_y'))
            return dict(self.center_target,coarse=v['target_z_m']*math.tau/.005,fine=0.)
        if self.phase=='Bring pads into view':
            if elapsed<1.65:return {}
            self.change('Focus on pads')
            return dict(coarse=-sum(s.q('stage_'+a)*r for a,r in zip('xy',RUNOUT))*math.tau/.005,fine=0.)
        if self.phase=='Focus on pads' or self.phase.startswith('Survey field'):
            if elapsed<(1.8 if self.survey_index==0 else 1.0):return {}
            frame=capture(s)
            t.record_chip_frame(frame,'survey')
            self.fields_seen+=1
            found=find_star(frame)
            if found:
                self.center_target=xy(s.q('stage_x')+found[0],s.q('stage_y')+found[1])
                self.change('Center at 5×')
                return self.center_target
            return move_field((self.survey_index+1)%len(FIELDS))
        if self.phase.startswith('Center at'):
            if elapsed<1.8:return {}
            self.change('Refocus');self.fine=s.q('fine_angle')
        if self.phase=='Refocus':
            v=describe(s)
            if not t.result.get('ready_to_capture'):
                # Integrate measured focus error to overcome screw stiction.
                self.fine-=max(-.16,min(.16,.08*v['defocus_m']*math.tau/.0001))
                if v['magnification']==100 and elapsed>.7 and v['star_error_m']>10e-6:
                    self.center_target=xy(v['target_x_m'],v['target_y_m'])
                return dict(self.center_target,fine=self.fine)
            self.change('Expose star')
        if self.phase=='Expose star':
            mag=s.controller.objective()['magnification']
            if mag in self.exposures:
                if mag==5 and 100 in t.spec['exposures']:self.change('Lower before rotating')
                if mag==100 and k=='star_pair':
                    self.change('Close shutter and lower stage')
                    return dict(coarse=-.009*math.tau/.005,fine=0.,shutter_travel=0.)
                return {}
            if t.result.get('ready_to_capture'):return {'capture':True}
            if s.d.time-self.phase_start>1.0:self.change('Locate star')
        if self.phase=='Close shutter and lower stage':
            if s.q('stage_z')>-.0088:return {}
            self.change('Clear the loading area')
            return dict(turret=4,kx=0.,ky=0.)
        if self.phase=='Clear the loading area':
            if elapsed<2.:return {}
            self.returner=Transport(self.return_position,lift=.007)
            self.change('Unload · approach')
        if self.phase.startswith('Unload ·'):
            action=self.returner.control(s)
            self.phase='Unload · '+self.returner.phase
            return action
        return {}
