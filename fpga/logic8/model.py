"""Saleae Logic 8 Black. Two recessed ports, individual pin and ground sites."""

import json
import math

from assetkit import Y, Z


def shell(asset, radius, bottom, top, inset, material):
    rim = []
    for corner in range(4):
        direction = math.pi * (corner + 0.5) / 2
        x, y = [math.copysign(26.5 - radius, fn(direction)) for fn in (math.cos, math.sin)]
        for index in range(25):
            angle = math.pi / 2 * (corner + index / 24)
            rim.append((x + (radius - inset) * math.cos(angle), y + (radius - inset) * math.sin(angle)))
    n = len(rim)
    vertices = [(x, y, z) for z in (bottom, top) for x, y in rim]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    faces.extend((i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n))
    obj = asset.mesh('Anodized shell', vertices, faces, material)
    asset.bevel(obj, min(0.28, (top - bottom) / 4))


def model(asset, mm):
    spec = json.loads((asset.root / 'drawing.json').read_text())
    assert [mm[k] for k in ('width', 'depth', 'height')] == spec['case']
    mass = spec['mass_g'] * 0.001
    side, _, height = [v * 0.001 for v in spec['case']]
    radial = mass * (side**2 + height**2) / 12
    asset.spec['base'].update(
        mass=mass, com_m=[0, 0, height / 2], inertia=[radial, radial, mass * side**2 / 6]
    )
    radius = spec['radius_estimate']
    shell(asset, radius, 0, 0.68, 0.65, 'rubber')
    shell(asset, radius, 0.68, 1.15, 0.2, 'graphite')
    shell(asset, radius, 1.15, 2.92, 0, 'black')
    shell(asset, radius, 9.08, 11.94, 0, 'black')
    # The open middle layer leaves both header bays and the rear USB receptacle hollow.
    asset.box('Core', (0, 0, 6), (52.98, 38, 6.16), 'black', 0.06, True)
    for sign in (-1, 1):
        for rear in (-1, 1):
            asset.cyl('Corner', (19 * sign, 19 * rear, 6), Z, radius, 6.16, 'black', collision=True)
        asset.box('Front cheek', (15.95 * sign, -22.7, 6), (6.10, 7.56, 6.16), 'black', 0.07, True)
        asset.box('Rear cheek', (11.65 * sign, 22.7, 6), (14.7, 7.56, 6.16), 'black', 0.07, True)
    asset.box('Port divider', (0, -22.7, 6), (2.2, 7.56, 6.16), 'black', 0.09, True)
    for z, h in ((1.46, 2.92), (10.54, 2.92)):
        asset.collision('Cover', 'box', (0, 0, z), (19, 26.5, h / 2))
        asset.collision('Cover sides', 'box', (0, 0, z), (26.5, 19, h / 2))
    for port, offset in enumerate(spec['port_centres_x_estimate']):
        asset.box('Insulator', (offset, -20, 6), (11.8, 2.5, 6.15), 'rubber', 0.18, True)
        for column in range(4):
            x = offset + (column - 1.5) * spec['pitch']
            for row, z in enumerate(spec['pin_rows_z_estimate']):
                label = ('CH' if row == 0 else 'GND') + str(port * 4 + column)
                asset.cyl(label, (x, -23.5, z), Y, spec['pin_diameter'] / 2, 4.8, 'gold', collision=True)
                asset.site(label, (x, -26.5, z))
    for z in (4.07, 7.93):
        asset.box('USB surround', (0, 22.7, z), (8.6, 7.56, 2.30), 'black', 0.1, True)
    for z in (5.29, 6.71):
        asset.box('USB shell', (0, 23.3, z), (7.75, 6, 0.14), 'steel', 0.06)
    asset.box('USB tongue', (0, 23.35, 5.8), (4.8, 5.1, 0.45), 'graphite', 0.1)
    for i in range(-2, 3):
        asset.box('USB pin', (0.65 * i, 23.75, 6.06), (0.32, 4, 0.08), 'gold', 0.025)
    asset.site('usb', (0, 26.5, 6))
    asset.text('Wordmark', 'saleae', (0, 0, 11.974), 9, 'foil', 'top', 'i')
    asset.washer('Indicator seat', (19, -19, 11.95), Z, 0.9, 0.67, 0.08, 'darkmetal')
    asset.cyl('Light pipe', (19, -19, 11.97), Z, 0.65, 0.06, 'led')
    asset.site('status', (19, -19, 12))
