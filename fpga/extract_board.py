"""Extract the 1BitSquared V1.0e artwork and exact footprint transforms from KiCad 8.

Only needed to regenerate the checked-in drawing. Requires sexpdata and Shapely 2.1.
The resulting layout is adapted from 1BitSquared's CC BY-SA 4.0 design.
"""

import hashlib
import json
import math
import sys
from pathlib import Path

import sexpdata
from shapely import LineString, Point, constrained_delaunay_triangles, polygonize, union_all
from shapely.geometry.polygon import orient


def rows(node, field):
    return [item for item in node if isinstance(item, list) and str(item[0]) == field]


def field(node, key):
    items = rows(node, key)
    return items[0][1:] if items else []


def xy(x, y):
    # Origin at the center of the unbroken panel. KiCad's sheet Y points down.
    return [round(x - 66.5, 6), round(47.5 - y, 6)]


def pose(node):
    x, y, *rotation = field(node, 'at')
    return *xy(x, y), rotation[0] if rotation else 0


def arc_points(arc):
    x, y = field(arc, 'start')
    a, b = field(arc, 'mid')
    u, v = field(arc, 'end')
    center = (x if abs(x - a) > abs(y - b) else u, y if abs(x - a) < abs(y - b) else v)
    # The outline contains only quarter circles with axis-aligned tangents.
    cx, cy = center
    start, end = math.atan2(y - cy, x - cx), math.atan2(v - cy, u - cx)
    turn = math.remainder(end - start, math.tau)
    radius = math.hypot(x - cx, y - cy)
    assert abs(math.hypot(a - cx, b - cy) - radius) < 1e-5
    return [
        xy(cx + radius * math.cos(start + turn * i / 20), cy + radius * math.sin(start + turn * i / 20))
        for i in range(21)
    ]


def outline(pcb, holes):
    lines = []
    for row in rows(pcb, 'gr_line') + rows(pcb, 'gr_arc'):
        if field(row, 'layer') == ['Edge.Cuts']:
            points = (
                arc_points(row) if field(row, 'mid') else [xy(*field(row, k)) for k in ('start', 'end')]
            )
            lines.append(LineString(points))
    contour = max(polygonize(lines).geoms, key=lambda part: part.area)
    assert contour.bounds == (-36.5, -18.5, 36.5, 18.5) and 2350 < contour.area < 2701
    bores = union_all([Point(x, y).buffer(d / 2, quad_segs=12 if d > 2 else 4) for x, y, d in holes])
    surface = orient(contour.difference(bores))
    vertices, indices, triangles = [], {}, []

    def index(point):
        if point not in indices:
            indices[point] = len(vertices)
            vertices.append([round(v, 6) for v in point])
        return indices[point]

    for triangle in constrained_delaunay_triangles(surface).geoms:
        triangles.append([index(p) for p in orient(triangle).exterior.coords[:-1]])
    walls = [[index(p) for p in ring.coords[:-1]] for ring in [surface.exterior, *surface.interiors]]
    return {'vertices': vertices, 'triangles': triangles, 'walls': walls}


def extract(source):
    pcb = sexpdata.loads(source.read_text())
    components, holes, pads, traces, text = [], [], [], [], []
    for f in rows(pcb, 'footprint'):
        x, y, rotation = pose(f)
        angle = math.radians(rotation)
        sine, cosine = math.sin(angle), math.cos(angle)
        ref, value = [item[2] for item in rows(f, 'property')[:2]]
        part = f[1].split(':')[-1]
        back = field(f, 'layer')[0] == 'B.Cu'
        if not part.startswith(('Drill_', 'MountingHole_')):
            components.append([ref, part, value, x, y, rotation, back])
        for pad in rows(f, 'pad'):
            dx, dy, *rot = field(pad, 'at')
            px = round(x + dx * cosine + dy * sine, 6)
            py = round(y + dx * sine - dy * cosine, 6)
            drill = field(pad, 'drill')
            if drill:
                holes.append([px, py, drill[0]])
            if str(pad[2]) == 'np_thru_hole' or not pad[1]:
                continue
            net = field(pad, 'net')
            pads.append(
                [
                    ref,
                    pad[1],
                    px,
                    py,
                    *field(pad, 'size'),
                    rot[0] if rot else 0,
                    drill[0] if drill else 0,
                    back,
                    net[1] if net else '',
                ]
            )
    for via in rows(pcb, 'via'):
        holes.append([*xy(*field(via, 'at')), field(via, 'drill')[0]])
    for kind in ('segment', 'gr_line'):
        for line in rows(pcb, kind):
            layer = field(line, 'layer')[0]
            if layer not in ('F.Cu', 'B.Cu', 'F.SilkS', 'B.SilkS'):
                continue
            width = field(line, 'width') or field(field(line, 'stroke'), 'width')
            traces.append([layer, *xy(*field(line, 'start')), *xy(*field(line, 'end')), width[0]])
    for label in rows(pcb, 'gr_text'):
        layer = field(label, 'layer')[0]
        if layer in ('F.SilkS', 'B.SilkS'):
            font = field(field(label, 'effects'), 'font')
            text.append([label[1], *pose(label), field(font, 'size')[0], layer == 'B.SilkS'])
    return {
        'units': 'mm',
        'source_sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
        'thickness': field(field(pcb, 'general'), 'thickness')[0],
        'components': components,
        'pads': pads,
        'holes': holes,
        'traces': traces,
        'text': text,
        'substrate': outline(pcb, holes),
    }


if __name__ == '__main__':
    layout = extract(Path(sys.argv[1]))
    target = Path(__file__).parent / 'icebreaker_v10e' / 'drawing.json'
    target.write_text(json.dumps(layout, separators=(',', ':')) + '\n')
    print(
        hashlib.sha256(target.read_bytes()).hexdigest(),
        {k: len(v) for k, v in layout.items() if isinstance(v, list)},
    )
