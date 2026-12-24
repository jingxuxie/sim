"""Straight Micro-B feed for two calibrated fixture heights, in millimetres."""

import itertools
import json
import math

from assetkit import X, Z


def overmolds(asset, drawing, left, right, height):
    # Host feedthrough and its stainless bezel. The receptacle sits in the worktop.
    asset.box('Feedthrough', (left - 10, 0, 6), (20, 24, 12), 'graphite', 0.8, True)
    asset.box('Bezel', (left - 0.18, 0, 6), (0.36, 17, 9.5), 'brushed', 0.15)
    asset.site('host', (left, 0, 6))
    for sign in (-1, 1):
        asset.cyl('Fastener', (left - 10, 9 * sign, 11.91), Z, 1.65, 0.18, 'steel')
        asset.box('Slot', (left - 10, 9 * sign, 11.99), (2.2, 0.38, 0.02), 'darkmetal', 0.01)
    for name, face, direction, z, length in [
        ('a', left, 1, 6, 8),
        ('micro', right, -1, height, drawing['micro_relief']),
    ]:
        size = drawing[name + '_body']
        x = face + direction * size[0] / 2
        asset.box('PVC grip', (x, 0, z), size, 'black', 0.72, True)
        asset.box(
            'Inset', (x, 0, z + size[2] / 2), (size[0] * 0.72, size[1] * 0.65, 0.14), 'graphite', 0.065
        )
        asset.text(
            'Mark',
            'StarTech.com' if name == 'a' else 'USB  B',
            (x, 0, z + size[2] / 2 + 0.09),
            1.95,
            'black',
            'top',
            'b',
        )
        start = face + direction * size[0]
        asset.cyl('Boot', (start + direction * length / 2, 0, z), X, 2.36, length, 'rubber', collision=True)
        for i in range(5):
            width = (1 - i / 10) * (size[1] - 0.6)
            asset.box(
                'Strain relief',
                (start + direction * (i + 0.5) * length / 5, 0, z),
                (length * 0.147, width, 6.6 - i * 0.36),
                'black',
                0.29,
            )
        # Folded metal shell, open at the end for the receptacle tongue.
        depth, width, thickness = drawing[name + '_shell']
        mid = face - direction * depth / 2
        for sign in (-1, 1):
            asset.box(
                'Shield', (mid, 0, z + sign * (thickness - 0.15) / 2), (depth, width, 0.15), 'steel', 0.04
            )
            asset.box('Fold', (mid, sign * (width - 0.15) / 2, z), (depth, 0.15, thickness), 'steel', 0.04)
    asset.site('micro_b', (right, 0, height))


def model(asset, mm):
    drawing = json.loads((asset.root / 'drawing.json').read_text())
    right = drawing['span'] / 2
    left = -right
    height = mm['mating_height']
    overmolds(asset, drawing, left, right, height)
    radius = drawing['jacket_od'] / 2
    start = left + drawing['a_body'][0] + 7.5
    end = right - drawing['micro_body'][0] - drawing['micro_relief'] + 0.5
    path = []
    for index in range(121):
        t = index / 120
        x = start + t * (end - start)
        y = 8 * math.sin(math.pi * t) ** 2
        z = radius + (6 - radius) * (1 - t) ** 12 * (1 + 12 * t) + (height - radius) * t**12 * (13 - 12 * t)
        path.append((x, y, z))
    extension = sum(math.dist(a, b) for a, b in itertools.pairwise(path)) - (end - start)
    if extension > drawing['tolerance']:
        raise ValueError('The installed route exceeds the cable length tolerance')
    asset.tube('PVC jacket', path, radius, 'rubber', smooth=False)
    for a, b in zip(path[::5], path[5::5]):
        length = math.dist(a, b)
        axis = [(q - p) / length for p, q in zip(a, b)]
        center = [(p + q) / 2 for p, q in zip(a, b)]
        asset.collision('Jacket', 'capsule', center, (radius, length / 2), axis)
