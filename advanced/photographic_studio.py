"""Repeatable photographic studio. All added objects are presentation-only."""
import math
from pathlib import Path
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]


def soften_horizon(scene, scale):
    """Hide the distant edge of the studio on low camera angles.

    Blend the distant ground into the camera sky. Reflection rays continue
    to see the HDR and the actual bench, including under the instrument.
    """
    tree=scene.world.node_tree
    sky=next(n for n in tree.nodes if n.type=='BACKGROUND' and not n.inputs[0].is_linked)
    color=(.090,.092,.094,1.)
    sky.inputs[0].default_value=color
    sky.inputs[1].default_value=1.
    material=bpy.data.objects['Bench surface'].data.materials[0]
    nodes,links=material.node_tree.nodes,material.node_tree.links
    if nodes.get('Horizon'):return
    position=nodes.new('ShaderNodeNewGeometry')
    radius=nodes.new('ShaderNodeVectorMath')
    radius.operation='LENGTH'
    links.new(position.outputs['Position'],radius.inputs[0])
    fade=nodes.new('ShaderNodeMapRange')
    fade.interpolation_type='SMOOTHERSTEP'
    fade.inputs['From Min'].default_value=2.1*scale
    fade.inputs['From Max'].default_value=4.6*scale
    links.new(radius.outputs['Value'],fade.inputs['Value'])
    ray=nodes.new('ShaderNodeLightPath')
    mask=nodes.new('ShaderNodeMath')
    mask.operation='MULTIPLY'
    links.new(fade.outputs['Result'],mask.inputs[0])
    links.new(ray.outputs['Is Camera Ray'],mask.inputs[1])
    bg=nodes.new('ShaderNodeEmission')
    bg.inputs['Color'].default_value=color
    # This material does not emit any light into the scene.
    material.cycles.emission_sampling='NONE'
    blend=nodes.new('ShaderNodeMixShader')
    blend.name='Horizon'
    links.new(mask.outputs[0],blend.inputs[0])
    links.new(nodes['Principled BSDF'].outputs[0],blend.inputs[1])
    links.new(bg.outputs[0],blend.inputs[2])
    links.new(blend.outputs[0],nodes['Material Output'].inputs['Surface'])


def frame_overview(scene, cam, occupancy=.86):
    """Fit visible part bounds, not the studio or hidden cutaways, to a 6:5 card.

    In camera space a point of depth z fits at distance d when
    abs(x - centre_x) <= (d - z) * tan(horizontal half FOV).
    Solve both pairs of frustum planes, including perspective on near parts.
    """
    import numpy as np
    bpy.context.view_layer.update()
    origin = np.array(cam['target'], dtype=float)
    axes = np.array(cam.rotation_euler.to_matrix())
    points = []
    for ob in scene.objects:
        if ob.hide_render or ob.type not in ('MESH','CURVE','FONT') or ob.get('photography_surface'):
            continue
        matrix=ob.matrix_world
        points.extend(tuple(matrix@Vector(c)) for c in ob.bound_box)
    coords=(np.array(points)-origin)@axes
    cam.data.sensor_fit='HORIZONTAL'
    cam.data.sensor_width=36
    cam.data.lens=60
    slopes=occupancy*np.array([.30,.25])
    z=coords[:,2:]
    upper=(coords[:,:2]+slopes*z).max(axis=0)
    lower=(coords[:,:2]-slopes*z).min(axis=0)
    distance=max((upper-lower)/(2*slopes))
    target=origin+axes[:,:2]@((upper+lower)/2)
    cam.location=(target+axes[:,2]*distance).tolist()
    cam['target']=target.tolist()
    cam.data.dof.focus_distance=distance
    return dict(target=target.tolist(),eye=list(cam.location),vfov=math.degrees(2*math.atan(.25)))


def setup_studio(scene, cameras, samples=96, *, scale=1., aim=(0,-.02,.24),
                 floor_z=-.001, hdr=None):
    scene.render.film_transparent = False
    scene.cycles.samples = max(samples, 192)
    scene.cycles.adaptive_threshold = .006
    scene.cycles.use_denoising = True
    scene.cycles.denoising_prefilter = 'ACCURATE'
    scene.cycles.max_bounces = 16
    scene.cycles.transmission_bounces = 10
    scene.cycles.transparent_max_bounces = 12
    scene.cycles.sample_clamp_indirect = 8
    scene.cycles.use_light_tree = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = -.15
    studio = (bpy.data.collections.get('STUDIO - presentation only')
              or bpy.data.collections.get('STUDIO | presentation only'))
    if studio is None:
        studio = bpy.data.collections.new('STUDIO | presentation only')
        scene.collection.children.link(studio)
    for ob in list(studio.objects):
        if ob.type == 'LIGHT' or ob.get('photography_surface') or ob.name.startswith('Bench surface'):
            bpy.data.objects.remove(ob, do_unlink=True)
    lighting = [
        ('Window key', (-.62, -.48, 1.18), 25, .12, .82, (1, .965, .925)),
        ('Ceiling bounce', (.68, -.12, 1.12), 8, .88, 1.10, (.91, .95, 1)),
        ('Rear strip reflection', (.18, .62, .88), 11, .12, .85, (1, 1, 1)),
    ]
    # Preserve the angular size, reflection direction and irradiance of
    # the microscope rig when photographing a floor-standing instrument.
    target=Vector(aim)
    for name, pos, power, sx, sy, color in lighting:
        light = bpy.data.lights.new(name, 'AREA')
        light.energy = power*scale**2
        light.shape, light.size, light.size_y, light.color = 'RECTANGLE', sx*scale, sy*scale, color
        ob = bpy.data.objects.new(name, light)
        studio.objects.link(ob)
        offset = Vector(pos)-Vector((0,-.02,.24))
        ob.location = target+scale*offset
        ob.rotation_euler = (-offset).to_track_quat('-Z', 'Y').to_euler()
    if scene.world is None:
        scene.world = bpy.data.worlds.new('Photographic room')
    world = scene.world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    nodes.clear()
    output = nodes.new('ShaderNodeOutputWorld')
    background = nodes.new('ShaderNodeBackground')
    background.inputs[1].default_value = .42
    path = hdr or ROOT / 'references/lighting/studio_small_09_4k.hdr'
    if path.exists():
        env = nodes.new('ShaderNodeTexEnvironment')
        env.image = bpy.data.images.load(str(path), check_existing=True)
        env.image.pack()
        tex = nodes.new('ShaderNodeTexCoord')
        mapping = nodes.new('ShaderNodeMapping')
        mapping.inputs['Rotation'].default_value[2] = math.radians(120)
        links.new(tex.outputs['Generated'], mapping.inputs[0])
        links.new(mapping.outputs[0], env.inputs[0])
        links.new(env.outputs[0], background.inputs[0])
    lp = nodes.new('ShaderNodeLightPath')
    plain = nodes.new('ShaderNodeBackground')
    plain.inputs[0].default_value = (.20, .215, .23, 1)
    plain.inputs[1].default_value = .8
    mix = nodes.new('ShaderNodeMixShader')
    links.new(lp.outputs['Is Camera Ray'], mix.inputs[0])
    links.new(background.outputs[0], mix.inputs[1])
    links.new(plain.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], output.inputs['Surface'])
    floor = bpy.data.materials.get('Photographic bench') or bpy.data.materials.new('Photographic bench')
    floor.use_nodes = True
    nodes, links = floor.node_tree.nodes, floor.node_tree.links
    nodes.clear()
    p = nodes.new('ShaderNodeBsdfPrincipled')
    output = nodes.new('ShaderNodeOutputMaterial')
    links.new(p.outputs[0], output.inputs['Surface'])
    p.inputs['Base Color'].default_value = (.205, .215, .22, 1)
    p.inputs['Roughness'].default_value = .49
    grain = nodes.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value = 3600
    coords = nodes.new('ShaderNodeTexCoord')
    links.new(coords.outputs['Object'], grain.inputs['Vector'])
    bump = nodes.new('ShaderNodeBump')
    bump.inputs['Distance'].default_value = .000006
    bump.inputs['Strength'].default_value = .18
    links.new(grain.outputs['Fac'], bump.inputs['Height'])
    links.new(bump.outputs[0], p.inputs['Normal'])
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, floor_z-.005))
    ob = bpy.context.object
    ob.name, ob.scale = 'Bench surface', (200, 200, .01)
    ob['photography_surface'] = True
    ob.data.materials.append(floor)
    for coll in list(ob.users_collection):
        coll.objects.unlink(ob)
    studio.objects.link(ob)
    for name, cam in cameras:
        if cam.data.type == 'ORTHO':
            direction = cam.rotation_euler.to_quaternion() @ Vector((0, 0, -1))
            distance = (cam.location - Vector((0, 0, .22))).length
            target = Vector(cam.get('target', cam.location + direction * distance))
            scale = cam.data.ortho_scale
            cam.data.type, cam.data.lens = 'PERSP', 60
            distance = scale * cam.data.lens / cam.data.sensor_width * max(1, scene.render.resolution_x / scene.render.resolution_y) * 1.06
            cam.location = target - direction * distance
            cam.data.dof.focus_distance = distance
        cam.data.dof.use_dof = True
        cam.data.dof.aperture_fstop = 11
    scene['visual_revision'] = 'realism3'
    return studio
