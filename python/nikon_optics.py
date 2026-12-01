"""Nikon star-chip benchmark, in SI units.

The chip, objective and controls come from measured MuJoCo coordinates. The
non-parfocal heights, decenter, runout and fixed exposure are estimates, not
a calibration. describe() is privileged scoring/planning data. capture()
returns the same measurements plus an intensity image from the actual pose.
"""
import math
from functools import lru_cache
from typing import NamedTuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


class Lens(NamedTuple):
    slot: int
    na: float
    plane: float
    dx: float
    dy: float
    focus_tol: float
    center_tol: float
    exposure: float


# Positions relative to the 5x rail zero. Images are inverted: a positive
# optical-axis shift moves the marker to the right on the camera sensor.
LENSES = {
    5: Lens(5, .12, .158, 0., 0., 30e-6, 150e-6, 1.),
    10: Lens(6, .25, .15775, -90e-6, 15e-6, 9e-6, 95e-6, .96),
    20: Lens(0, .40, .15825, 58e-6, -20e-6, 4e-6, 55e-6, .89),
    # Indexed front glass is at 154.24 mm; nominal working distance 1 mm.
    100: Lens(1, .80, .15324, 85e-6, 28e-6, 1e-6, 14e-6, .72),
}
AXIS = (0., -.062)
CHIP_WIDTH = .010
SENSOR_WIDTH = .013
RUNOUT = (.002, -.001)
EXPOSURE_S = .005
MIRROR_STOPS = (0., .006, .012)
CAMERA_FRACTIONS = (0., .8, 1.)
DETENT_TOL = .00020
ND_DENSITIES = (4, 8, 16)

# Circular footprints in units of square sensor width. Each circle covers
# all four corners at its detent. Its neighbor is separated by an opaque rim.
MIRROR_PITCH = 1.61
MIRROR_RADIUS = math.hypot(.5, .5 + MIRROR_PITCH * DETENT_TOL / .006)
MIRROR_FLAT = math.sqrt(MIRROR_RADIUS**2 - .5**2)


def _mirror_centers(travel):
    return tuple((stop - travel) * MIRROR_PITCH / .006 for stop in MIRROR_STOPS)


def _coverage(center):
    """Exact area of the circle inside the unit square; no image allocation."""
    shift = abs(center)
    if shift <= MIRROR_FLAT - .5:
        return 1.
    if shift >= MIRROR_RADIUS + .5:
        return 0.
    left = shift - .5
    right = min(MIRROR_RADIUS, shift + .5)

    def integral(x):
        return (x * math.sqrt(max(0., MIRROR_RADIUS**2 - x*x))
                + MIRROR_RADIUS**2 * math.asin(x / MIRROR_RADIUS))

    return max(0., MIRROR_FLAT - left) + integral(right) - integral(max(MIRROR_FLAT, left))


def _nd_transmission(travel, density):
    # A sliding filter partially uncovers the circular illumination pupil
    # near the outer end stop. Fractional coverage blends *intensities*.
    t = min(1., max(-1., (travel - .0048) / .001))
    clear = (math.acos(-t) + t * math.sqrt(max(0., 1.-t*t))) / math.pi
    return clear + (1. - clear) * 10.**(-density)


def optical_path_state(sim, channel='camera'):
    """Route illumination to both ports, including blocked field and filters."""
    if channel not in ('camera', 'eyepiece'):
        raise ValueError('Channel must be camera or eyepiece')
    obj = sim.controller.objective()
    mag = obj['magnification'] if obj['indexed'] else None
    travel = sim.q('light_path_travel')
    detent = min(range(3), key=lambda i: abs(travel - MIRROR_STOPS[i]))
    seated = abs(travel - MIRROR_STOPS[detent]) <= DETENT_TOL
    area = [_coverage(c) for c in _mirror_centers(travel)]
    camera = sum(a*f for a, f in zip(area, CAMERA_FRACTIONS))
    eye = sum(a*(1.-f) for a, f in zip(area, CAMERA_FRACTIONS))
    shutter = sim.q('shutter_travel') >= .0015
    filters = [_nd_transmission(sim.q('nd%d_travel' % d), d) for d in ND_DENSITIES]
    nd = math.prod(filters)
    source = nd if shutter else 0.
    transmitted = source if mag else 0.
    light = transmitted * (camera if channel == 'camera' else eye)
    if not shutter:
        status = 'shutter_closed'
    elif not obj['indexed']:
        status = 'objective_in_transit'
    elif not mag:
        status = 'empty_objective_port'
    elif not light:
        status = channel + '_port_dark'
    elif not seated:
        status = 'splitter_in_transit'
    elif nd < .25 or (mag == 100 and nd < 1.):
        status = 'filters_dim'
    else:
        status = 'image_available'
    return dict(channel=channel, magnification=mag, optical_status=status,
                objective_indexed=bool(obj['indexed']), objective_present=bool(mag),
                splitter_indexed=seated, splitter_position_m=travel,
                splitter_detent=detent if seated else None, splitter_tolerance_m=DETENT_TOL,
                indexed=bool(seated and mag), shutter_open=shutter, illuminator_on=True,
                mirror_coverage=area, nd_transmission=nd, nd_clear=nd == 1.,
                nd_transmissions=filters, illumination_fraction=source,
                camera_fraction=camera, eyepiece_fraction=eye,
                camera_throughput=camera*transmitted, eyepiece_throughput=eye*transmitted,
                blocked_fraction=max(0., 1. - (camera+eye)*transmitted),
                light_fraction=light, throughput=light)


def _axis(sim, lens, measured):
    if measured:
        # Intersect the measured bore with the focal plane. Even small
        # indexing errors move the sampled field at high magnification.
        seat = sim.site('seat_%d' % lens.slot)
        tip = sim.site('tip_%d' % lens.slot)
        t = (lens.plane - tip[2]) / (tip[2] - seat[2])
        x, y = (tip[i] + (tip[i] - seat[i])*t for i in range(2))
    else:
        x, y = AXIS
    return float(x + lens.dx), float(y + lens.dy)


def _motion(sim):
    # Bound 5 ms image motion with free body linear speed plus marker and
    # nosepiece tangential speeds. Conservative for cancelling motions.
    v = sim.d.qvel
    i = sim.m.joint('chip_free').dofadr[0]
    omega = math.hypot(*v[i+3:i+6])
    turret = abs(float(v[sim.m.joint('turret_angle').dofadr[0]]))
    return EXPOSURE_S * (math.hypot(*v[i:i+3]) + .0016 * omega + .060 * turret)


def describe(sim, channel='camera', mag=None):
    """Grade the current exposure without allocating pixels.

    With a different requested mag, target_x/y/z_m predict knob goals for
    its ideal seat. Such a prediction cannot pass the exposure checks.
    target_z_m is best focus *at current XY*; remeasure after a stage move.
    """
    state = optical_path_state(sim, channel)
    current = state['magnification']
    chosen = (current or 5) if mag is None else mag
    lens = LENSES[chosen]
    field = SENSOR_WIDTH / chosen
    sx, sy, sz = (sim.q('stage_' + a) for a in 'xyz')
    star = sim.site('star_marker')
    chip = sim.d.site('chip_surface')
    up = float(np.ravel(chip.xmat)[8])
    axis_x, axis_y = _axis(sim, lens, chosen == current)
    dx, dy = float(axis_x - star[0]), float(axis_y - star[1])
    # Position-dependent Z runout affects the optics, not rigid contacts.
    dz = float(star[2] + sx*RUNOUT[0] + sy*RUNOUT[1] - lens.plane)
    surface = abs(float(chip.xpos[2]) - (.158 + sz)) < 40e-6
    visible = bool(surface and up > .995 and current == chosen and
                   max(abs(dx), abs(dy)) < field/2)
    error = math.hypot(dx, dy)
    blur = _motion(sim)
    reasons = []
    if channel != 'camera':
        reasons.append('camera_required')
    if state['optical_status'] != 'image_available':
        reasons.append(state['optical_status'])
    if chosen != current and current is not None:
        reasons.append('wrong_objective')
    if not surface:
        reasons.append('chip_off_stage')
    elif up <= .995:
        reasons.append('chip_not_face_up')
    elif not visible:
        reasons.append('star_out_of_view')
    elif error > lens.center_tol:
        reasons.append('star_off_center')
    if abs(dz) > lens.focus_tol:
        reasons.append('out_of_focus')
    if blur > field/256:
        reasons.append('motion_blur')
    if state['optical_status'] == 'image_available':
        if not surface:
            state['optical_status'] = 'chip_off_stage'
        elif up <= .995:
            state['optical_status'] = 'chip_not_face_up'
        elif not visible:
            state['optical_status'] = 'star_out_of_view'
    state.update(time_s=float(sim.d.time), field_width_m=field if (mag or current) else 0.,
                 axis_xy_m=[axis_x, axis_y], star_offset_m=[dx, dy],
                 star_visible=visible, star_error_m=error, defocus_m=dz,
                 target_x_m=sx + dx, target_y_m=sy + dy, target_z_m=sz - dz,
                 focus_tolerance_m=lens.focus_tol, center_tolerance_m=lens.center_tol,
                 motion_blur_m=blur, accepted=not reasons, reasons=reasons)
    return state


@lru_cache(maxsize=4)
def _sensor(size):
    p = (np.arange(size, dtype=np.float32) + .5) / size - .5
    return p[None, :], p[:, None]


def _port_mask(state, size, camera_fractions=CAMERA_FRACTIONS):
    x, y = _sensor(size)
    mask = np.zeros((size, size), dtype=np.float32)
    for cx, fraction in zip(_mirror_centers(state['splitter_position_m']), camera_fractions):
        weight = fraction if state['channel'] == 'camera' else 1.-fraction
        if weight and abs(cx) < MIRROR_RADIUS+.5:
            # Linear coverage over approximately one pixel at the rim.
            edge = (MIRROR_RADIUS**2 - (x - cx)**2 - y*y) * size / (2*MIRROR_RADIUS)
            mask += weight * np.clip(edge + .5, 0, 1)
    return mask


def _star(outer, inner):
    return [(r * math.sin(i*math.pi/5), r * math.cos(i*math.pi/5))
            for i, r in enumerate((outer, inner)*5)]


def _rect(x, y):
    return ((-x, -y), (x, -y), (x, y), (-x, y))


# Chip-frame outlines in micrometers; these match the 3D model's pad array.
_CIRCLE = [(200*math.cos(t), 200*math.sin(t)) for t in np.arange(96)*math.tau/96]
_SQUARE = _rect(200, 200)
_STAR = (_star(220, 102), _star(.84*220, .84*102), _star(46, 21))
# Linear reflected light from silicon, patterned metal, and the opaque
# matte-black stage, respectively. No light comes through the support.
_SI, _AU, _STAGE = (35, 26, 61), (218, 168, 71), (1, 1, 1)


def _wafer(chip, state, size, sigma):
    """Rasterize actual chip placement, yaw and foreshortening. Linear RGB."""
    field = state['field_width_m']
    # Cover the out-of-view area that blurs *into* the field. Coarsen the
    # integration grid for large defocus instead of allocating a giant PSF.
    pitch = max(field / min(3*size, 1536), sigma/9)
    n = 2*math.ceil((.5*field + 3.5*sigma)/pitch)
    width = field/pitch
    image = Image.new('RGB', (n, n), _STAGE)
    draw = ImageDraw.Draw(image)
    rot = np.reshape(chip.xmat, (3, 3))
    a, b = -1e-6*rot[0, :2]/pitch
    c, d = 1e-6*rot[1, :2]/pitch
    u = n/2 + (state['axis_xy_m'][0] - chip.xpos[0])/pitch
    v = n/2 - (state['axis_xy_m'][1] - chip.xpos[1])/pitch

    def polygon(cx, cy, shape, color):
        draw.polygon([(cx+a*x+b*y, cy+c*x+d*y) for x, y in shape], fill=color)

    polygon(u, v, _rect(5e5*CHIP_WIDTH, 5e5*CHIP_WIDTH), _SI)
    if rot[2, 2] > 0:
        margin = 300e-6/pitch
        for row in range(7):
            for col in range(7):
                x, y = col*1200-3600, row*1200-4000
                cx, cy = u+a*x+b*y, v+c*x+d*y
                if not (-margin < cx < n+margin and -margin < cy < n+margin):
                    continue
                if (col, row) != (4, 4):
                    polygon(cx, cy, _CIRCLE if (col+row)%2 else _SQUARE, _AU)
                    continue
                for outline, color in zip(_STAR, (_AU, _SI, _AU)):
                    polygon(cx, cy, outline, color)
                # Pairs of miniature line gratings for repeatable focus cues.
                # They are below the bench view's surface resolution.
                if pitch < 1e-6:
                    for i in range(4):
                        for x, y, shape in ((32+i*3, 39, _rect(.66, 6)),
                                            (-39, 32+i*3, _rect(6, .66))):
                            polygon(cx+a*x+b*y, cy+c*x+d*y, shape, _AU)
    image = image.filter(ImageFilter.GaussianBlur(sigma/pitch))
    lo, hi = (n-width)/2, (n+width)/2
    image = image.resize((size, size), Image.Resampling.LANCZOS, (lo, lo, hi, hi))
    return np.asarray(image, dtype=np.float32)/255.


@lru_cache(maxsize=1)
def _texture():
    return np.random.default_rng(2964).standard_normal((256, 256), dtype=np.float32)


def _grain(chip, state, size, sigma):
    """Layered chip-fixed grain. A soft focus averages out the fine scales."""
    rot = np.reshape(chip.xmat, (3, 3))
    f = state['field_width_m']
    u, v = _sensor(size)
    dx = (state['axis_xy_m'][0] - chip.xpos[0]) - f*u
    dy = (state['axis_xy_m'][1] - chip.xpos[1]) + f*v
    x = dx*rot[0, 0] + dy*rot[1, 0]
    y = dx*rot[0, 1] + dy*rot[1, 1]
    grain = np.zeros_like(x)
    tex = _texture()
    for scale, amplitude in ((.75e-6, .072), (7e-6, .041), (63e-6, .032)):
        effective = amplitude * scale / math.hypot(scale, 2*sigma, f/size)
        if effective < .006:
            continue
        x0, y0 = x/scale, y/scale
        ix, iy = np.floor(x0), np.floor(y0)
        fx, fy = x0-ix, y0-iy
        ix, iy = ix.astype(np.int32) % 256, iy.astype(np.int32) % 256
        nx, ny = (ix+1)%256, (iy+1)%256
        row0 = tex[iy, ix]*(1-fx) + tex[iy, nx]*fx
        row1 = tex[ny, ix]*(1-fx) + tex[ny, nx]*fx
        grain += (row0*(1-fy) + row1*fy) * effective
    return grain


def capture(sim, channel='camera', size=256):
    state = describe(sim, channel)
    return render(sim, state, size, LENSES.get(state['magnification']), .157 + sim.q('stage_z'))


def render(sim, state, size, lens, deck_z, tint=(1., 1., 1.), camera_fractions=CAMERA_FRACTIONS):
    """Sensor image of the physical marker grid under the measured lens.

    Gaussian PSF approximates the diffraction core and matches the second
    moment of a geometric defocus disc. Illumination and collection are
    from above (reflected bright field). No auto gain compensates for ND.
    """
    size = int(size)
    if not 64 <= size <= 1024:
        raise ValueError('Image size must be between 64 and 1024')
    state['sharpness'] = 0.
    if not state['throughput']:
        state['rgb'] = np.zeros((size, size, 3), dtype=np.uint8)
        return state
    na = lens.na
    sigma = math.hypot(.21*550e-9/na, .5*state['defocus_m']*na/math.sqrt(1-na*na),
                       state['motion_blur_m']/math.sqrt(12))
    chip = sim.d.site('chip_surface')
    u, v = _sensor(size)
    port = _port_mask(state, size, camera_fractions)
    illumination = (1. - .24*(u*u + v*v)) * lens.exposure * state['nd_transmission']
    # Skip the chip raster and grain when it is occluded by the stage
    # or too far to contribute even through the tails of the blur kernel.
    radius = CHIP_WIDTH / math.sqrt(2)
    reach = radius + .5*state['field_width_m'] + 4*sigma
    tilt = .5*CHIP_WIDTH*sum(abs(z) for z in np.ravel(chip.xmat)[6:8])
    under = chip.xpos[2] + tilt < deck_z
    outside = any(abs(chip.xpos[i] - state['axis_xy_m'][i]) > reach for i in (0, 1))
    if under or outside:
        linear = np.empty((size, size, 3), dtype=np.float32)
        linear[:] = np.asarray(_STAGE, dtype=np.float32)/255.
        linear *= (illumination*port)[:, :, None]
    else:
        linear = _wafer(chip, state, size, sigma)
        linear *= ((1. + _grain(chip, state, size, sigma))*illumination*port)[:, :, None]
    # Fixed black level and approximate read/shot noise. An attenuated
    # open beam retains this floor; fully blocked mirror pixels are black.
    rng = np.random.default_rng(417 + round(state['time_s']*1000))
    fluctuation = rng.standard_normal(linear.shape, dtype=np.float32)
    linear *= np.asarray(tint, dtype=np.float32)
    linear += .0013 + fluctuation*np.sqrt(1e-7 + linear/22000.)
    linear[port == 0] = 0.
    linear = np.clip(linear, 0., 1.)
    encoded = np.where(linear <= .0031308, 12.92*linear, 1.055*linear**(1/2.4)-.055)
    state['rgb'] = np.uint8(np.rint(encoded*255))
    gray = linear.mean(axis=2)
    state['sharpness'] = float(np.mean((gray[2:] - gray[:-2])**2) +
                               np.mean((gray[:, 2:] - gray[:, :-2])**2))
    return state
