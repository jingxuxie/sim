"""Editable Blender models and photographic stills of the MuJoCo start pose.

blender -b -P advanced/studio.py -- dilution --out /tmp/preview --views 0 1
"""
import argparse, sys, json, gzip, math
from pathlib import Path
import bpy
from mathutils import Vector

here = Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'optics'))
import render as r

def main():
    a=argparse.ArgumentParser()
    a.add_argument('key')
    a.add_argument('--out',type=Path,required=True)
    a.add_argument('--samples',type=int,default=36)
    a.add_argument('--views',nargs='*',type=int,default=[0,1])
    a.add_argument('--width',type=int,default=1680)
    a.add_argument('--blend',action='store_true')
    cfg=a.parse_args(sys.argv[sys.argv.index('--')+1:])
    cfg.out.mkdir(exist_ok=True,parents=True)
    spec=json.loads(gzip.decompress((here/'data'/(cfg.key+'.json.gz')).read_bytes()))
    r.FINISH.update(spec['materials'])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system='METRIC'
    r.model(spec)
    studio=r.studio(scene)
    ground=bpy.data.objects['Studio floor']
    ground.location.z=-.006
    floor=bpy.data.materials.new('Satin slate')
    floor.use_nodes=True
    bs=floor.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value=r.color('#627080')
    bs.inputs['Metallic'].default_value=.16
    bs.inputs['Roughness'].default_value=.32
    ground.data.materials[0]=floor
    scene.view_settings.exposure=-.58
    scene.world.node_tree.nodes['Background'].inputs[1].default_value=.29
    # An infinite studio sweep hides the environment map from the camera,
    # while the map still illuminates machined surfaces and connector pins.
    data=bpy.data.meshes.new('Cyc')
    profile=[(5100+2200*math.sin(i*math.pi/80),2200*(1-math.cos(i*math.pi/80))) for i in range(41)]
    profile.append((7300,14000))
    coords=[(rad*math.cos(i*math.pi/96),rad*math.sin(i*math.pi/96),h)
            for rad,h in profile for i in range(192)]
    faces=[]
    for j in range(len(profile)-1):
        for i in range(192):
            bot=j*192+i
            nxt=j*192+(i+1)%192
            faces.append((bot,bot+192,nxt+192,nxt))
    data.from_pydata([r.meters(x) for x in coords],[],faces)
    data.shade_smooth()
    data.materials.append(floor)
    sweep=r.add(studio,'Seamless background',data)
    sweep.visible_glossy=sweep.visible_shadow=sweep.visible_diffuse=False
    # Long vertical cards trace the radius of polished columns and chamber
    # walls. Separate the soft overhead source from the narrow rim lights.
    for name,xyz,sx,sy,power in [
            ('Window strip',(-1.75,-2.15,1.72),.82,3.34,270),
            ('Key',(.33,-.65,3.9),2.8,1.45,230),
            ('Rear highlight',(-.91,2.05,2.63),3.25,.35,300),
            ('Reflector',(2.6,-.33,1.68),.58,3.22,188)]:
        light=bpy.data.objects[name]
        light.data.size=sx;light.data.size_y=sy;light.data.energy=power
        light.location=xyz
        light.rotation_euler=(Vector((0,0,1))-light.location).to_track_quat('-Z','Y').to_euler()
    cameras=[]
    for v in spec['views']:
        o=r.add(studio,v['name'],bpy.data.cameras.new(v['name']))
        o.data.clip_start=.00002
        o.data.sensor_fit='VERTICAL'
        o.data.sensor_height=36
        o.data.lens=18/math.tan(math.radians(21))
        o.location=r.meters(v['eye'])
        o.rotation_euler=(r.meters(v['target'])-o.location).to_track_quat('-Z','Y').to_euler()
        cameras.append(o)
    layers=spec.get('layers') or [dict(name='Task',hide=[])]
    visibility={v['name']:set(v['hide']) for v in layers}
    states={v['name']:v.get('state',spec['start']) for v in layers}
    hidden=set()
    state=spec['start']
    def select(idx):
        nonlocal hidden,state
        view=spec['views'][idx]
        layer=view.get('layer') or layers[0]['name']
        new=set(view['hide']) | visibility[layer]
        if state is not states[layer]:
            state=states[layer]
            world={k:r.transform(v['p'],v['q']) for k,v in state['poses'].items()}
            for b in spec['bodies']:
                name,parent=b['id'],b['parent']
                pose=world[parent].inverted() @ world[name] if parent else world[name]
                if d:=b.get('driver'):
                    x=state['q'][d['joint']]*d['ratio']
                    pose @= (r.Matrix.Rotation(math.radians(x),4,d['axis']) if d['kind']=='hinge'
                             else r.Matrix.Translation(r.meters(d['axis'])*x))
                bpy.data.objects[name].matrix_basis=pose
        scene.camera=cameras[idx]
        for name in hidden^new:
            for obj in bpy.data.objects[name].children:
                if obj.type!='EMPTY':
                    obj.hide_render=obj.hide_viewport=name in new
        hidden=new
    select(0)
    r.configure(scene,cfg.samples)
    scene.render.resolution_x=cfg.width
    scene.render.resolution_y=cfg.width*5//7
    if cfg.blend:
        for area in bpy.context.screen.areas:
            if area.type=='VIEW_3D':
                area.spaces.active.region_3d.view_perspective='CAMERA'
                area.spaces.active.overlay.show_overlays=False
                area.spaces.active.shading.color_type='MATERIAL'
        bpy.context.preferences.filepaths.save_version=0
        bpy.ops.wm.save_as_mainfile(filepath=str(cfg.out/(cfg.key+'.blend')),compress=True)
    for idx in cfg.views:
        select(idx)
        scene.render.filepath=str(cfg.out/f'{cfg.key}-{idx}.jpg')
        bpy.ops.render.render(write_still=True)

if __name__=='__main__':main()
