"""Routed Saleae flying leads, in millimetres relative to a board fixture."""

import itertools
import json
import math


def route(terminal, lane, length):
    # Interpolate the strain reliefs with tangents along the mating axes. Tune the
    # lateral bow using actual arc length rather than stretching short leads.
    x, y, z = terminal
    u = (lane % 4 - 1.5) * 2.54
    v = 7.27 if lane < 4 else 4.73
    side = 1 if lane in (2, 3, 6, 7) else -1

    def points(bow):
        result = []
        for j in range(101):
            t = j / 100
            f = t * t * (3 - 2 * t)
            bend = math.sin(math.pi * t) ** 2
            px = x * (1 - f) + u * f + side * bow * bend
            py = y + (76 - y) * t * t * (2 - t)
            pz = z * (1 - f) + v * f + (125, 100, 150, 130, 75, 130, 96, 56)[lane] * t * (1 - t) ** 4
            pz += (6, 12, 14, 7, -4, 1, 2, -2)[lane] * bend
            result.append((px, py, pz))
        return result

    lo, hi = 0, 135
    for _ in range(36):
        mid = (lo + hi) / 2
        line = points(mid)
        arc = sum(math.dist(a, b) for a, b in itertools.pairwise(line))
        if arc < length:
            lo = mid
        else:
            hi = mid
    if abs(arc - length) > 0.001:
        raise ValueError('Connector separation exceeds available lead length')
    return line


def wires(drawing):
    dx, dy, _ = drawing['origin_relative_to_dut']
    for lane, (name, pin, x, y, color) in enumerate(drawing['terminals']):
        base = 5.35 if pin else 1.1
        socket = (x - dx, y - dy, base)
        path = route((x - dx, y - dy, base + 13.5), lane, drawing['lead_length'])
        yield name, pin, color, socket, path


def model(asset, mm):
    from assetkit import PALETTE, Y, Z
    from realism_materials import ALIASES

    drawing = json.loads((asset.root / 'drawing.json').read_text())
    for key, rgb in [('signal_red', 'b51f20'), ('signal_orange', 'ec681c'), ('umber', '663921')]:
        PALETTE[key] = (rgb, 0.49, 0.02)
        ALIASES[key] = 'rubber'
        asset.material(key, *PALETTE[key])
    front = drawing['terminal_plane_y']
    asset.box('Polarized housing', (0, front - 6.25, 6), (10.45, 12.5, 5.28), 'black', 0.26, True)
    asset.box('Grip', (0, front - 9.65, 6), (10.7, 1.15, 5.6), 'graphite', 0.13)
    asset.text('Orientation', '▲', (-3.81, front - 3.2, 8.69), 1.9, 'paper', 'top', 'b')
    asset.box('Ground parking block', (-11.75, -65.5, 0.55), (7.7, 4.1, 1.1), 'graphite', 0.32, True)
    for name, pin, color, (x, y, base), path in wires(drawing):
        sx, _, sz = path[-1]
        asset.site('port_' + name, (sx, front, sz))
        asset.washer('Crimp', (sx, front + 0.01, sz), Y, 0.82, 0.44, 0.08, 'gold')
        asset.cyl('Strain relief', (sx, front - 12.7, sz), Y, 0.92, 1.3, 'rubber')
        asset.box('Socket', (x, y, base + 5.25), (2.35, 2.35, 10.5), 'black', 0.21)
        asset.box('Latch', (x, y - 1.176, base + 6.2), (0.98, 0.035, 1.75), 'brushed', 0.015)
        asset.cyl(
            'Sleeve',
            (x, y, base + 11.7),
            Z,
            1.02,
            4.1,
            'paper' if pin and name.startswith('CH') else 'rubber',
        )
        if name.startswith('CH'):
            asset.text('Sleeve number', name[-1], (x, y - 1.03, base + 11.7), 1.7, 'ink', 'front', 'b')
        asset.site('tip_' + name, (x, y, 11.1 if pin else base), header=pin)
        asset.tube(name, path, 0.72, color, smooth=False)
        # Exposed span, sampled by capsules. The clamped ends share the envelopes
        # of the board pins and instrument. Only free spans can be bumped.
        for a, b in zip(path[::4], path[4::4]):
            if min(a[1], b[1]) < -68:
                continue
            length = math.dist(a, b)
            axis = [(q - p) / length for p, q in zip(a, b)]
            center = [(p + q) / 2 for p, q in zip(a, b)]
            asset.collision(name, 'capsule', center, (0.72, length / 2), axis)
