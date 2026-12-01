"""Reflected-light optics for the free slide, tilted four-port nosepiece and 4FL.
Distances/throughput are modeling estimates. Lens bore, chip and meter positions
are read back from MuJoCo; predictions and tolerances are grading metadata.
"""
import math
from nikon_optics import (Lens, SENSOR_WIDTH, DETENT_TOL, MIRROR_STOPS, _coverage,
                          _mirror_centers, _motion, _nd_transmission, render)

LENSES = {
    5: Lens(0, .15, .185, 0., 0., 25e-6, 150e-6, 1.),
    10: Lens(1, .25, .1848, -74e-6, 16e-6, 9e-6, 95e-6, .96),
    20: Lens(2, .50, .1852, 62e-6, -18e-6, 3e-6, 55e-6, .9),
    100: Lens(3, .90, .181, 80e-6, 25e-6, .85e-6, 14e-6, .78)
}
ANGLES = {5:0., 10:-math.pi/2, 20:-math.pi, 100:math.pi/2}
RUNOUT = (.0016, -.0008)
SPLIT = (0., .5, 1.)
FILTERS = ((1., 1., 1.), (.78, .002, .001), (.002, .79, .002), (.001, .002, .82))


def optical_path_state(sim, channel='camera'):
    if channel not in ('camera','eyepiece'):
        raise ValueError('Expected camera or eyepiece')
    angle = sim.q('turret_angle')
    mag = next((m for m,q in ANGLES.items() if abs(math.remainder(angle-q,math.tau))<.013), None)
    travel = sim.q('light_path_travel')
    stop = min(range(3), key=lambda i:abs(travel-MIRROR_STOPS[i]))
    seated = abs(travel-MIRROR_STOPS[stop]) < DETENT_TOL
    area = [_coverage(c) for c in _mirror_centers(travel)]
    camera = sum(a*f for a,f in zip(area,SPLIT))
    eye = sum(area)-camera
    port = camera if channel=='camera' else eye
    pos = sim.q('filter_travel')/.031
    idx = max(0,min(3,round(pos)))
    indexed = abs(pos-idx)<.022
    # Partial overlap between the circular 4FL aperture and incident beam.
    pupil = [_coverage(2.25*(pos-i)) for i in range(4)]
    color = [sum(f[c]*a for a,f in zip(pupil,FILTERS)) for c in range(3)]
    nd = _nd_transmission(.006-.75*sim.q('neutral_travel'),3)
    volts = max(0.,min(8.,sim.q('meter_angle')*5))
    lamp = volts > .08
    power = (volts/8.)**2 if lamp else 0.
    transmitted = power*nd*sum(color)/3 if mag else 0.
    if not lamp: status='lamp_off'
    elif not mag: status='objective_in_transit'
    elif not port: status=channel+'_port_dark'
    elif not seated: status='splitter_in_transit'
    elif not indexed: status='filter_in_transit'
    elif idx: status='clear_4fl_filter'
    elif nd<1.: status='filters_dim'
    elif abs(volts-6.)>.40: status='adjust_lamp_to_6v'
    else: status='image_available'
    return dict(channel=channel,magnification=mag,optical_status=status,objective_indexed=bool(mag),
                objective_present=bool(mag), splitter_indexed=seated,splitter_position_m=travel,
                splitter_detent=stop if seated else None,splitter_tolerance_m=DETENT_TOL,
                indexed=bool(seated and mag),shutter_open=True,illuminator_on=lamp,lamp_volts=volts,
                mirror_coverage=area,nd_clear=nd==1.,nd_transmission=nd,nd_transmissions=[nd],
                illumination_fraction=power,filter_rgb=color,
                filter_name=('clear','red','green','blue')[idx] if indexed else 'between stops',
                camera_fraction=camera,eyepiece_fraction=eye,
                camera_throughput=camera*transmitted,eyepiece_throughput=eye*transmitted,
                blocked_fraction=max(0.,1.-sum(area)*transmitted),
                light_fraction=port*transmitted,throughput=port*transmitted)


def describe(sim, channel='camera', mag=None):
    state = optical_path_state(sim,channel)
    current = state['magnification']
    chosen = mag or current or 5
    lens = LENSES[chosen]
    field = SENSOR_WIDTH/chosen
    sx,sy,sz = (sim.q(n) for n in ('stage_x_travel','stage_y_travel','focus_travel'))
    star = sim.site('star_marker')
    x,y = 0.,-.070
    if current==chosen:
        tip,seat = (sim.site('objective_'+s+'_'+str(lens.slot)) for s in ('tip','seat'))
        axis = tip+(tip-seat)*(lens.plane-tip[2])/(tip[2]-seat[2])
        x,y = axis[:2]
    x,y = float(x+lens.dx),float(y+lens.dy)
    dx,dy = float(x-star[0]),float(y-star[1])
    dz = float(star[2]+sx*RUNOUT[0]+sy*RUNOUT[1]-lens.plane)
    error = math.hypot(dx,dy)
    blur = _motion(sim)
    surface = abs(float(sim.site('chip_surface')[2])-.185-sz)<40e-6
    up = float(sim.d.site('chip_surface').xmat.reshape(-1)[8])
    visible = surface and up>.995 and current==chosen and max(abs(dx),abs(dy))<field/2
    reasons = []
    if channel!='camera': reasons.append('camera_required')
    if state['optical_status']!='image_available': reasons.append(state['optical_status'])
    if chosen!=current: reasons.append('wrong_objective')
    if not surface: reasons.append('chip_off_stage')
    elif up<=.995: reasons.append('chip_not_face_up')
    elif not visible: reasons.append('star_out_of_view')
    elif error>lens.center_tol: reasons.append('star_off_center')
    if abs(dz)>lens.focus_tol: reasons.append('out_of_focus')
    if blur>field/256: reasons.append('motion_blur')
    if state['optical_status']=='image_available' and not visible:
        state['optical_status']='chip_off_stage' if not surface else 'star_out_of_view'
    state.update(time_s=float(sim.d.time),field_width_m=field if mag or current else 0.,
                 axis_xy_m=[x,y], star_offset_m=[dx,dy],star_visible=visible,star_error_m=error,
                 defocus_m=dz,target_x_m=sx+dx,target_y_m=sy+dy,target_z_m=sz-dz,
                 focus_tolerance_m=lens.focus_tol, center_tolerance_m=lens.center_tol,
                 motion_blur_m=blur,accepted=not reasons,reasons=reasons)
    return state


def capture(sim,channel='camera',size=256):
    state=describe(sim,channel)
    tint=[c*(state['lamp_volts']/6)**2 for c in state['filter_rgb']]
    return render(sim,state,size,LENSES.get(state['magnification']),
                  .183+sim.q('focus_travel'),tint,SPLIT)
