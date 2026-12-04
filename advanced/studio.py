"""Editable Blender models and photographic stills of the MuJoCo start pose.

blender -b -P advanced/studio.py -- ldsl --out /tmp/preview --views 0 1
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
    a.add_argument('--samples',type=int,default=16)
    a.add_argument('--views',nargs='*',type=int,default=[0,1])
    a.add_argument('--width',type=int,default=1440)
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
    bpy.data.objects['Studio floor'].location.z=-.006
    scene.view_settings.exposure=-.51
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
    data.materials.append(bpy.data.objects['Studio floor'].data.materials[0])
    sweep=r.add(studio,'Seamless background',data)
    sweep.visible_glossy=sweep.visible_shadow=sweep.visible_diffuse=False
    for name,xyz in [('Window strip',(-1.85,-2.5,2.55)),('Key',(1.38,-1.22,3.27)),
                     ('Rear highlight',(.75,2.93,2.46)),('Reflector',(3.2,.3,1.65))]:
        light=bpy.data.objects[name]
        light.location=xyz
        light.rotation_euler=(Vector((0,0,1))-light.location).to_track_quat('-Z','Y').to_euler()
    cameras=[]
    for v in spec['views']:
        o=r.add(studio,v['name'],bpy.data.cameras.new(v['name']))
        o.data.clip_start=.00005
        o.data.sensor_fit='VERTICAL'
        o.data.sensor_height=36
        o.data.lens=18/math.tan(math.radians(21))
        o.location=r.meters(v['eye'])
        o.rotation_euler=(r.meters(v['target'])-o.location).to_track_quat('-Z','Y').to_euler()
        cameras.append(o)
    scene.camera=cameras[0]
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
    hidden=set()
    for idx in cfg.views:
        scene.camera=cameras[idx]
        new=set(spec['views'][idx]['hide'])
        for name in hidden^new:
            for obj in bpy.data.objects[name].children:
                if obj.type!='EMPTY':obj.hide_render=name in new
        hidden=new
        scene.render.filepath=str(cfg.out/f'{cfg.key}-{idx}.jpg')
        bpy.ops.render.render(write_still=True)

if __name__=='__main__':main()
