"""V1.0e board assembly, millimetres. PCB geometry adapted under CC BY-SA 4.0."""

import json
import math

from assetkit import PALETTE, Z
from realism_materials import ALIASES

BOTTOM = 1.0
TOP = BOTTOM + 1.6


def pigment(asset, key, rgb, family, roughness, metallic=0):
    PALETTE[key] = (rgb, roughness, metallic)
    ALIASES[key] = family
    asset.material(key, *PALETTE[key])


def box(asset, name, center, size, material, radius, angle=0, touch=False):
    obj = asset.box(name, center, size, material, radius)
    obj.rotation_euler.z = math.radians(angle)
    if touch:
        asset.collision(name, 'box', center, [d / 2 for d in size], euler=f'0 0 {math.radians(angle)}')
    return obj


def substrate(asset, drawing):
    panel = drawing['substrate']
    points = panel['vertices']
    count = len(points)
    vertices = [(x, y, z) for z in (BOTTOM, TOP) for x, y in points]
    faces = [(c, b, a) for a, b, c in panel['triangles']]
    faces.extend((a + count, b + count, c + count) for a, b, c in panel['triangles'])
    for loop in panel['walls']:
        faces.extend((a, b, b + count, a + count) for a, b in zip(loop, loop[1:] + loop[:1]))
    asset.mesh('Routed laminate', vertices, faces, 'soldermask')
    # Independent broad contact surfaces on each side of the break lines.
    for label, x, y, w, h in [
        ('Main', -11.5, 0, 50, 37),
        ('Keys', 26, 0, 21, 20.6),
        ('North', 26, 15.4, 21, 6.2),
        ('South', 26, -15.4, 21, 6.2),
    ]:
        asset.collision(label, 'box', (x, y, 1.8), (w / 2, h / 2, 0.8))
    for x, y, diameter in drawing['holes']:
        if diameter == 3.2:
            asset.washer('Jig collar', (x, y, 0.5), Z, 2.35, 1.6, 1, 'rubber')
            asset.collision('Collar', 'cylinder', (x, y, 0.5), (2.35, 0.5), Z)
        elif diameter == 0.3:
            asset.turn(
                'Via plating',
                (x, y, TOP),
                Z,
                [(-0.02, 0.15), (0.008, 0.15), (0.008, 0.25), (-0.02, 0.25)],
                'track',
                segments=16,
                caps=False,
            )


def artwork(asset, drawing):
    for layer, x0, y0, x1, y1, width in drawing['traces']:
        front = layer.startswith('F')
        ink = layer.endswith('SilkS')
        dz = 0.033 if ink else 0.008
        length = math.hypot(x1 - x0, y1 - y0)
        if length < 0.001:
            continue
        box(
            asset,
            layer,
            ((x0 + x1) / 2, (y0 + y1) / 2, TOP + dz if front else BOTTOM - dz),
            (length, width, 0.018),
            'paper' if ink else 'track',
            0,
            math.degrees(math.atan2(y1 - y0, x1 - x0)),
        )
    for label, x, y, rotation, size, back in drawing['text']:
        text = label.replace('~{', '').replace('}', '')
        obj = asset.text(
            'Silkscreen',
            text,
            (x, y, BOTTOM - 0.055 if back else TOP + 0.055),
            size * 1.52,
            'paper',
            'top',
            'b',
        )
        obj.rotation_euler.z = math.radians(rotation)
        if back:
            obj.rotation_euler.y = math.pi
    for ref, pin, x, y, w, h, rotation, drill, back, net in drawing['pads']:
        if drill:
            for z in (TOP + 0.024, BOTTOM - 0.024):
                asset.turn(
                    'Plated through hole',
                    (x, y, z),
                    Z,
                    [
                        (-0.03, drill / 2),
                        (0.03, drill / 2),
                        (0.03, min(w, h) / 2),
                        (-0.03, min(w, h) / 2),
                        (-0.03, drill / 2),
                    ],
                    'gold',
                    segments=24,
                    caps=False,
                )
            if ref.startswith('J'):
                asset.site(f'{ref}_{pin}', (x, y, TOP + 8.5 if ref == 'J23' else TOP + 0.05), net=net)
            if ref == 'J23':
                asset.box('Header insulator', (x, y, TOP + 1.27), (2.535, 2.535, 2.54), 'black', 0.21)
                asset.box('Square post', (x, y, TOP + 3.15), (0.635, 0.635, 10.7), 'gold', 0.07, True)
            continue
        finish = 'gold' if ref.startswith(('J', 'P')) or ref == 'D11' else 'alloy'
        box(
            asset,
            'Land',
            (x, y, BOTTOM - 0.044 if back else TOP + 0.044),
            (w, h, 0.086),
            finish,
            0.025,
            rotation,
        )
    asset.collision('PMOD2 strip', 'box', (10.19, 0, TOP + 1.27), (2.54, 7.62, 1.27))


def button(asset, ref, x, y, rotation, stroke):
    box(asset, ref + ' barrel', (x, y, TOP + 0.81), (4.20, 3.20, 1.62), 'black', 0.18, rotation, True)
    box(asset, ref + ' retainer', (x, y, TOP + 1.675), (4.13, 3.14, 0.15), 'steel', 0.06, rotation, True)
    angle = math.radians(rotation)
    for dx in (-1.6, 1.6):
        for dy in (-1.1, 1.1):
            px = x + dx * math.cos(angle) - dy * math.sin(angle)
            py = y + dx * math.sin(angle) + dy * math.cos(angle)
            asset.cyl('Heat stake', (px, py, TOP + 1.76), Z, 0.23, 0.13, 'black')
    asset.washer('Actuator bezel', (x, y, TOP + 1.78), Z, 1.14, 0.84, 0.12, 'darkmetal')
    mass, radius, height = 0.00012, 0.0008, 0.0009
    radial = mass * (3 * radius**2 + height**2) / 12
    joint = asset.joint(
        ref, 'slide', axis=(0, 0, -1), range=(0, stroke * 0.001), damping=1.8, friction=0, stiffness=20000
    )
    asset.link(
        ref + '_cap',
        p=(x, y, TOP + 2.05),
        joint=joint,
        mass=mass,
        inertia=[radial, radial, mass * radius**2 / 2],
    )
    asset.spec[asset.g].update(com_m=[0, 0, 0], gravity_compensated=True)
    asset.cyl('Plunger', (0, 0, 0), Z, 0.80, 0.90, 'keycap')
    asset.collision(
        'Plunger',
        'cylinder',
        (0, 0, 0),
        (0.80, 0.45),
        Z,
        priority=2,
        solref='.00025 1',
        solimp='.999 .9999 .00001',
    )
    asset.site(ref + '_top', (0, 0, 0.45))
    asset.use('base')


def semiconductor(asset, ref, x, y, theta, pads):
    width, depth, height, lines = {
        'U4': (9, 9, 0.95, ['FTDI', 'FT2232H', 'USB • UART']),
        'U6': (7, 7, 0.90, ['LATTICE', 'iCE40UP5K', 'SG48']),
        'U5': (5.3, 5.3, 1.9, ['winbond', '25Q128JV']),
        'U7': (3.0, 1.67, 1.1, ['12.000']),
    }.get(ref, (2.92, 1.60, 1.10, [ref]))
    angle = math.radians(theta)
    for pin in pads:
        _, _, px, py, w, h, rot, *_ = pin
        if w * h < 2:
            box(asset, 'Lead finish', (px, py, TOP + 0.15), (w * 0.84, h * 0.84, 0.18), 'steel', 0.045, rot)
    box(
        asset,
        ref + ' package',
        (x, y, TOP + 0.1 + height / 2),
        (width, depth, height),
        'ic',
        0.095,
        theta,
        True,
    )
    z = TOP + 0.1 + height
    for index, label in enumerate(lines):
        pos = (len(lines) / 2 - index - 0.5) * depth * 0.163
        obj = asset.text(
            ref + ' laser mark',
            label,
            (x - pos * math.sin(angle), y + pos * math.cos(angle), z + 0.018),
            min(width * 0.16, 1.05),
            'marking',
            'top',
            'b' if index == 0 else 'm',
        )
        obj.rotation_euler.z = angle
    dx, dy = -0.38 * width, 0.38 * depth
    asset.cyl(
        'Pin one',
        (
            x + dx * math.cos(angle) - dy * math.sin(angle),
            y + dx * math.sin(angle) + dy * math.cos(angle),
            z + 0.006,
        ),
        Z,
        min(0.22, depth * 0.07),
        0.023,
        'graphite',
    )


def passive(asset, ref, part, x, y, rotation):
    if 'Array' in part:
        size = (1.02, 2.04, 0.45)
    elif '0402' in part:
        size = (1, 0.5, 0.48)
    else:
        size = (1.6, 0.8, 0.65)
    w, d, h = size
    angle = math.radians(rotation)
    material = 'ceramic_chip' if ref.startswith('C') else 'ic'
    box(asset, ref, (x, y, TOP + 0.07 + h / 2), size, material, 0.052, rotation, True)
    if 'Array' in part:
        return
    for sign in (-1, 1):
        dx = sign * w * 0.405
        center = (x + dx * math.cos(angle), y + dx * math.sin(angle), TOP + 0.07 + h / 2)
        box(asset, 'End cap', center, (0.19 * w, d + 0.025, h + 0.015), 'alloy', 0.038, rotation)


def indicator(asset, ref, x, y, angle):
    box(asset, ref, (x, y, TOP + 0.21), (1.6, 0.8, 0.34), 'ceramic', 0.04, angle, True)
    asset.link(ref, p=(x, y, TOP + 0.49))
    color = {'D1': 'led', 'D3': 'ready_blue'}.get(ref, 'lens')
    box(asset, 'Emitter', (0, 0, 0), (1.05, 0.76, 0.32), color, 0.1, angle)
    asset.site(ref + '_light', (0, 0, 0.16))
    asset.use('base')


def usb(asset, x, y):
    # A folded shell with a hollow mouth, an isolated tongue and five contact fingers.
    for z in (0.13, 2.59):
        asset.box('Receptacle shield', (x, y, TOP + z), (6.2, 7.64, 0.22), 'steel', 0.09, True)
    for side in (-1, 1):
        asset.box('Side fold', (x, y + side * 3.7, TOP + 1.36), (6.2, 0.22, 2.3), 'steel', 0.085, True)
        asset.box(
            'Spring window', (x + 0.3, y + side * 1.5, TOP + 2.705), (1.8, 0.8, 0.03), 'darkmetal', 0.015
        )
    asset.box('Insulator', (x + 2.1, y, TOP + 1.35), (1.4, 7, 2.24), 'black', 0.12, True)
    asset.box('Tongue', (x + 0.28, y, TOP + 1.1), (4.6, 4.75, 0.55), 'graphite', 0.06, True)
    for lane in range(-2, 3):
        asset.box('Gold finger', (x + 0.15, y + lane * 0.65, TOP + 1.41), (3.6, 0.31, 0.10), 'gold', 0.04)
    asset.site('P1_usb', (x - 3.1, y, TOP + 1.36))


def model(asset, mm):
    drawing = json.loads((asset.root / 'drawing.json').read_text())
    assert drawing['thickness'] == TOP - BOTTOM
    pigment(asset, 'soldermask', '122d57', 'satin_paint', 0.31)
    pigment(asset, 'track', '193960', 'satin_paint', 0.29)
    pigment(asset, 'ic', '202128', 'black_coating', 0.48)
    pigment(asset, 'marking', '9c9c96', 'ceramic', 0.49)
    pigment(asset, 'ceramic_chip', 'b5996f', 'ceramic', 0.44)
    pigment(asset, 'keycap', '2367b2', 'rubber', 0.47)
    pigment(asset, 'lens', 'dedac8', 'ceramic', 0.19)
    pigment(asset, 'ready_blue', '218cff', 'satin_paint', 0.26)
    asset.materials['ready_blue'].node_tree.nodes['Principled BSDF'].inputs[
        'Emission Color'
    ].default_value = (0.02, 0.3, 1, 1)
    asset.materials['ready_blue'].node_tree.nodes['Principled BSDF'].inputs[
        'Emission Strength'
    ].default_value = 1.6
    substrate(asset, drawing)
    artwork(asset, drawing)
    for ref, part, value, x, y, rotation, back in drawing['components']:
        if back:
            continue
        if ref.startswith('SW'):
            button(asset, ref, x, y, rotation, mm['stroke'])
        elif ref.startswith(('U', 'Q')):
            semiconductor(asset, ref, x, y, rotation, [p for p in drawing['pads'] if p[0] == ref])
        elif part == 'D_0603':
            indicator(asset, ref, x, y, rotation)
        elif ref.startswith(('R', 'C', 'L')) or ref == 'D2':
            passive(asset, ref, part, x, y, rotation)
        elif ref == 'P1':
            usb(asset, x, y)
