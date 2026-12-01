"""West Bond A–B wire loop and reversible loading tasks."""
import math
from pads_tasks import PadTask,tasks
from pads_optics import describe,capture

TASKS=tasks('bonder',[
 ('full',80,'Full task · bond A–B','Bond a wire loop from A to B and return the chip to the bench.'),
 ('load',32,'Load the workholder','Make space below the wedge and place the die face up on the workholder.'),
 ('align',18,'Zoom and align','Zoom in, refocus and position the wedge just above A.'),
 ('first',20,'Make one bond','Bond the wire to A and lift the wedge clear.'),
 ('two_bonds',32,'Form and cut a loop','Bond at A, pay out an arc and bond at B.'),
 ('unload',32,'Recover the chip','Make clearance and remove the die from the heater.'),
])


class ChipTask(PadTask):
    finished='loop_complete'

    def initial(self,rng):
        k=self.kind
        p=self.poses(rng,-.36,[rng.uniform(-.00022,.00022),rng.uniform(-.11021,-.10979),.09225])
        p.update(handle_z_travel=-.010,zoom_angle=rng.uniform(.02,.42),
                 scope_focus_travel=rng.uniform(-.001,.001))
        if k in ('load','full'):
            p.update(platform_travel=.00075)
            self.center[2]-=.010
        return p

    def grade(self,result,contacts,capture_requested):
        landed=self.grade_handling(result,contacts)
        t=self.t;s=self.s;e=s.extra;opt=describe(s)
        n=e['bond_count']
        pad=s.site('bond_pad_'+('1' if not n else '2'))
        tip=s.site('bond_tip')
        err=math.dist(tip[:2],pad[:2]);h=tip[2]-pad[2]
        focus=opt['magnification']>3. and abs(opt['defocus_m'])<.00010
        if landed and focus:t.event('pads_resolved')
        aligned=landed and focus and not n and err<45e-6 and .000040<h<.00045
        if aligned:t.event('wedge_aligned')
        if n>=1:t.event('anchor_A')
        if e['wire_height_m']>=.00015:t.event('loop_lifted')
        if n==2 and self.finished not in t.visited:
            t.event(self.finished)
            if t._record_images:t.record_chip_frame(capture(s),'bonded wire')
        result.update(error_m=err,defocus_m=opt['defocus_m'],optical_status=opt['optical_status'],**e)
        if self.kind=='align':result['success']=bool(aligned)
        if self.kind=='first':result['success']=bool(n==1 and h>=.00015)
        if self.kind=='two_bonds':result['success']=bool(n==2 and h>.00020)
        return result

    def clear(self):
        yield from self.move('Raise wedge',.55,handle_z_travel=.004)
        yield from self.move('Lower platform',2.0,platform_travel=-.010)

    def position(self,phase,pad,height,count=32,settle=.22):
        s=self.s
        target=s.site('bond_pad_'+str(pad))+[0.,0.,height]
        offset=(target-s.site('bond_tip'))*8
        start={p:s.q('handle_'+p+'_travel') for p in 'xyz'}
        for step in range(1,count+1):
            fraction=step/count
            self.phase=phase
            yield {'handle_'+p+'_travel':start[p]+v*fraction for p,v in zip('xyz',offset)}
        yield from self.move(phase,settle)

    def press(self,pad):
        phase='Press '+('A' if pad==1 else 'B')
        yield from self.position(phase,pad,.000015)
        goal=self.s.q('handle_z_travel')
        while self.s.extra['bond_count']<pad:
            # Approach slowly; once seated, the measured reaction rather
            # than a fixed penetration controls the compression.
            force=self.s.extra['handle_force_N']
            goal-=min(5e-6,max(-5e-6,(.136-force)*45e-6))
            yield {'handle_z_travel':goal}

    def demo(self):
        k=self.kind;s=self.s
        via=[[.005,-.205,.08725]]
        if k in ('full','load'):
            yield from self.clear()
            yield from self.transport(self.center,via,.0045)
        if k not in ('load','unload'):
            if k=='full':
                yield from self.move('Set platform height',2.,platform_travel=0.)
            yield from self.move('Magnify pads',.85,zoom_angle=1.06)
            yield from self.move('Refocus',.88,scope_focus_travel=s.q('scope_focus_travel')+describe(s)['defocus_m'])
            yield from self.position('Align over A',1,.00020)
            if k!='align':
                yield from self.press(1)
                yield from self.position('Lift loop',1,.00042)
                if k!='first':
                    yield from self.position('Pay out wire',2,.00042,count=48)
                    yield from self.press(2)
                    yield from self.position('Clear wire',2,.00080)
        if k in ('full','unload'):
            yield from self.clear()
            yield from self.transport(self.home,via,.0045)
