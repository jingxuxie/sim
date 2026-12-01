"""Two-terminal resistance task with a real pair of spring-loaded contacts."""
import math
from pads_tasks import PadTask,tasks
from pads_optics import describe,capture

TASKS=tasks('probe',[
 ('full',80,'Full task · measure A–B','Measure the resistance between A and B, then return the chip to the bench.'),
 ('load',35,'Load the chuck','Raise both probes and load the chip, patterned face up.'),
 ('align',20,'Center and align','Center the pad pair and align both probes just above A and B.'),
 ('touch',20,'Read the resistance','Land the left probe on A and the right probe on B. Read the resistance.'),
 ('unload',35,'Recover the sample','Clear both needles and return the chip to the bench.'),
])
SIDES=('left','right')


class ChipTask(PadTask):
    finished='resistance_measured'

    def initial(self,rng):
        loaded=self.kind not in ('full','load')
        off=rng.uniform(-.003,.003,2) if loaded else rng.uniform(-.0004,.0004,2)
        p=self.poses(rng,-.27,[off[0],-.028+off[1],.17025])
        if loaded:p.update(chuck_x_travel=off[0],chuck_y_travel=off[1])
        p.update(optic_focus_travel=rng.uniform(-.001,.001),light_path_travel=.012)
        for side in SIDES:
            p[side+'_z_travel']=.0005 if loaded else rng.uniform(-.00115,-.0006)
        return p

    def grade(self,result,contacts,capture_requested):
        landed=self.grade_handling(result,contacts)
        t=self.t;s=self.s;opt=describe(s)
        error=max(math.dist(s.site(n+'_pad')[:2],s.site(n+'_tip')[:2]) for n in SIDES)
        height=[s.site(n+'_tip')[2]-s.site(n+'_pad')[2] for n in SIDES]
        ready=landed and opt['center_error_m']<.00016 and abs(opt['defocus_m'])<40e-6 and opt['throughput']>.4
        if ready:t.event('pair_centered')
        hover=bool(ready and error<65e-6 and min(height)>45e-6 and max(height)<.00055)
        if hover:t.event('tips_aligned')
        for n in SIDES:
            if s.extra[n+'_force_N']>=.0003:t.event(n+'_probe_landed')
        read=ready and s.extra['resistance_ohm'] is not None
        if read and self.finished not in t.visited:
            t.event(self.finished)
            if t._record_images:t.record_chip_frame(capture(s),'resistance measurement')
        result.update(error_m=error,defocus_m=opt['defocus_m'],optical_status=opt['optical_status'],**s.extra)
        if self.kind=='align':result['success']=hover
        if self.kind=='touch':result['success']=bool(read)
        return result

    def clear(self):
        yield from self.move('Raise probes',1.8,left_z_travel=.0049,right_z_travel=.0049)
        yield from self.move('Clear chip path',1.8,left_x_travel=-.005,right_x_travel=.005,
                             left_y_travel=.0045,right_y_travel=.0045)

    def demo(self):
        s=self.s;k=self.kind
        via=[[.0,-.112,.1755]]
        if k in ('full','load'):
            yield from self.clear()
            yield from self.transport(self.center,via,.0045)
        if k in ('full','align','touch'):
            c=(s.site('left_pad')+s.site('right_pad'))/2
            yield from self.move('Center pair',2.,chuck_x_travel=s.q('chuck_x_travel')-c[0],
                                 chuck_y_travel=s.q('chuck_y_travel')-.028-c[1])
            yield from self.move('Focus on pads',.9,optic_focus_travel=c[2]-.17075)
            align={}
            for n in SIDES:
                pad=s.site(n+'_pad')
                for ax,v in zip('xy',pad-s.site(n+'_tip')):
                    j=n+'_'+ax+'_travel';align[j]=s.q(j)+v
            yield from self.move('Align probes',2.,**align)
            yield from self.move('Approach pads',1.6,left_z_travel=-.00040,right_z_travel=-.00040)
            if k!='align':
                for n in SIDES:yield from self.move('Land '+n,1.,**{n+'_z_travel':-.000820})
                yield from self.move('Read meter',.6)
        if k in ('full','unload'):
            yield from self.clear()
            yield from self.transport(self.home,via,.0045)
