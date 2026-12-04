"""Editable Blender models and photographic stills of the MuJoCo start pose.

blender -b -P advanced/studio.py -- dilution --out /tmp/preview --views 0 1
"""
import argparse, sys, json, gzip, math
from pathlib import Path
import bpy
from mathutils import Vector

here = Path(__file__).resolve().parent
sys.path.insert(0,str(here))
from photographic_studio import setup_studio,frame_overview,soften_horizon
sys.path.insert(0,str(here.parent/'optics'))
import render as r

def main():
    a=argparse.ArgumentParser()
    a.add_argument('key')
    a.add_argument('--out',type=Path,required=True)
    a.add_argument('--samples',type=int,default=36)
    a.add_argument('--views',nargs='*',type=int,default=[0,1])
    a.add_argument('--width',type=int,default=1680)
    a.add_argument('--overview-width',type=int)
    a.add_argument('--hdr',type=Path)
    a.add_argument('--blend',action='store_true')
    cfg=a.parse_args(sys.argv[sys.argv.index('--')+1:])
    cfg.out.mkdir(exist_ok=True,parents=True)
    spec=json.loads(gzip.decompress((here/'data'/(cfg.key+'.json.gz')).read_bytes()))
    r.FINISH.update(spec['materials'])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system='METRIC'
    r.model(spec)
    scene.render.engine='CYCLES'
    # Match the microscope's window, ceiling bounce, rear strip and grey
    # bench. The room probe is the same panorama used by the live renderer.
    scale=3.4 if cfg.key not in ('atom','transport') else 2.55
    studio=setup_studio(scene,[],scale=scale,aim=r.meters(spec['views'][0]['target']),
                        floor_z=-.0001,hdr=cfg.hdr or here.parent/'assets/lighting/studio_small_09_1k.hdr')
    soften_horizon(scene,scale)
    cameras=[]
    for v in spec['views']:
        o=r.add(studio,v['name'],bpy.data.cameras.new(v['name']))
        o.data.clip_start=.00002
        o.data.sensor_fit='VERTICAL'
        o.data.sensor_height=36
        o.data.lens=18/math.tan(math.radians(21))
        o.location=r.meters(v['eye'])
        o['target']=list(r.meters(v['target']))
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
    overview=frame_overview(scene,cameras[0])
    for field in ('eye','target'):
        overview[field]=[round(x*1000,3) for x in overview[field]]
    if 0 in cfg.views:
        (cfg.out/'overview.json').write_text(json.dumps(overview,indent=2))
    r.configure(scene,cfg.samples)
    scene.cycles.adaptive_threshold=.012
    width=cfg.overview_width or cfg.width
    scene.render.resolution_x=width
    scene.render.resolution_y=width*5//6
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
        scene.render.resolution_x=cfg.width if idx else width
        scene.render.resolution_y=cfg.width*5//7 if idx else width*5//6
        scene.render.filepath=str(cfg.out/f'{cfg.key}-{idx}.jpg')
        bpy.ops.render.render(write_still=True)

if __name__=='__main__':main()
