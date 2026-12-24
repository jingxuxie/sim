"""Render the first loaded SW1 pose using the authored room and the packaged policy."""

import argparse
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path


def snapshot(pack):
    import mujoco as mj
    import numpy as np

    import simenv
    from simenv.plugins import catalog_for, load_callable

    record = catalog_for([pack])['policies']['fpga.button_led.reference']
    with simenv.make('fpga.button_led', plugins=[pack]) as env:
        state, _ = env.reset(seed=10)
        act = load_callable(record)(
            record=record,
            observation_space=env.observation_space,
            action_space=env.action_space,
            rng=np.random.default_rng(10),
        )
        base = env.unwrapped
        for _ in range(base.horizon):
            state, _, terminated, truncated, info = env.step(act(state))
            if terminated or truncated:
                raise RuntimeError('The controller stopped before both LEDs were illuminated')
            if info['leds'] == (1, 1) and info['peak_force_N'] > 4.0:
                break
        model, data = base.model, base.data
        mj.mj_forward(model, data)
        parts = []
        for index in np.flatnonzero(model.geom_bodyid == base.head):
            geom = model.geom(index)
            parts.append(
                {
                    'name': geom.name,
                    'position': data.geom_xpos[index].tolist(),
                    'rotation': data.geom_xmat[index].reshape(3, 3).tolist(),
                    'sphere': geom.type[0] == mj.mjtGeom.mjGEOM_SPHERE,
                    'size': geom.size.tolist(),
                    'color': geom.rgba.tolist(),
                }
            )
        return {
            'parts': parts,
            'key_m': data.body('dut/SW1_cap').xpos.tolist(),
            'time_s': info['time_s'],
            'force_N': float(state[9]),
            'leds': info['leds'],
        }


def studio(source, output):
    import bpy
    from mathutils import Matrix, Vector

    pose = json.loads(source.read_text())
    scene = bpy.context.scene
    cap = bpy.data.objects['dut/SW1_cap']
    cap.matrix_world.translation = Vector(pose['key_m'])
    for part in pose['parts']:
        radius, half_length, _ = part['size']
        if part['sphere']:
            bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=radius)
        else:
            bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=radius, depth=half_length * 2)
        obj = bpy.context.object
        obj.name = part['name']
        obj.matrix_world = Matrix.Translation(Vector(part['position'])) @ Matrix(part['rotation']).to_4x4()
        for face in obj.data.polygons:
            face.use_smooth = True
        if not part['sphere']:
            edge = obj.modifiers.new('Turned edge', 'BEVEL')
            edge.width = min(radius * 0.07, half_length * 0.15)
            edge.segments = 5
            edge.harden_normals = True
            obj.modifiers.new('Machined normals', 'WEIGHTED_NORMAL')
        mat = bpy.data.materials.new(part['name'])
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get('Principled BSDF')
        metal = part['name'].split('/')[-1] in ('shaft', 'ferrule', 'holder')
        shader.inputs['Metallic'].default_value = 0.92 if metal else 0.1
        shader.inputs['Roughness'].default_value = 0.28 if metal else 0.43
        shader.inputs['Base Color'].default_value = tuple(x**2.2 for x in part['color'])
        obj.data.materials.append(mat)
    for name, lit, color in zip(
        ('D4', 'D8'), pose['leds'], ((0.03, 1, 0.12, 1), (1, 0.015, 0.003, 1)), strict=True
    ):
        lens = bpy.data.objects[f'dut/{name}__lens']
        mat = lens.active_material.copy()
        lens.active_material = mat
        shader = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        shader.inputs['Emission Color'].default_value = color
        shader.inputs['Emission Strength'].default_value = 12 * lit
    camera = scene.camera
    camera.location = (-0.033, -0.176, 0.894)
    camera.rotation_euler = (
        (Vector((-0.003, -0.09, 0.808)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    )
    camera.data.angle = math.radians(31)
    scene.render.resolution_x, scene.render.resolution_y = 1920, 1280
    scene.render.filepath = str(output)
    bpy.ops.render.render(write_still=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack', type=Path)
    parser.add_argument('room', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--blender', default='blender')
    parser.add_argument('--threads', type=int, default=8)
    args = parser.parse_args()
    pose = snapshot(args.pack)
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / 'snapshot.json'
        path.write_text(json.dumps(pose))
        subprocess.run(
            [
                args.blender,
                '-b',
                '--factory-startup',
                str(args.room.resolve()),
                '-t',
                str(args.threads),
                '--python-exit-code',
                '1',
                '-P',
                str(Path(__file__).resolve()),
                '--',
                str(path),
                str(args.output.resolve()),
            ],
            check=True,
        )
    args.output.with_suffix('.json').write_text(json.dumps(pose, indent=2) + '\n')


if __name__ == '__main__':
    if '--' in sys.argv:
        studio(*map(Path, sys.argv[sys.argv.index('--') + 1 :]))
    else:
        main()
