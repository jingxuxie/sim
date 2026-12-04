"""Dual Panda with under-wrist D415s and a ceiling camera.

Bases are [x, y, z, yaw] in metres and radians. Each arm command is
[q1, ..., q7, full opening] in radians and metres. The fixture's group-1
assist drives are absent, including in the browser robot MJCF.
"""
import copy
import json
import math
import struct
import xml.etree.ElementTree as ET
from functools import lru_cache
from pathlib import Path

import numpy as np

WORKCELLS = Path(__file__).resolve().parents[1]/'robotics'/'workcells'
SIDES = ('left', 'right')
HOME = [0., -.78, 0., -2.35, 0., 1.57, math.pi/4, .064]
SPEED = [1., 1., 1., 1., 1.4, 1.4, 1.4, .10]


def _fmt(v):
    return ' '.join(f'{x:.10g}' for x in v)


@lru_cache(None)
def _source():
    return ET.parse(WORKCELLS/'models/dual-probe.xml').getroot()


def _positions(task):
    """Independent stands allow targeting a low carousel and a high shaft."""
    key, phase = task['id'].split('.', 1)
    x, y, z = np.array(task['robot'])*.001
    p = math.pi/2
    cam = [x, y-.14, z+1.13]
    bx, by = x, y-.52
    if key in ('dilution','loader','squid'):
        # Between the front feet. Oblique overhead avoids the opaque cold plates.
        bx, by = 0., min(by, -.59)
        cam = [0., -.87, min(1.86,z+.89)]
    if key == 'transport':
        by = -.59
        cam = [-.24,-.36,2.64]
    if key == 'ltstm':
        by = min(by, -.86)
        cam = [x,-.62,2.18]
    if key == 'modular':
        by = min(by,-1.12)
    half=.365 if key=='loader' else .31
    pair = [[bx-half,by,z-.25,p],[bx+half,by,z-.25,p]]
    if key=='modular' and phase=='deliver':
        pair[1][0]+=.14  # leave the protruding warm-chamber stick clear
    if key=='atom':
        cam = [x,y-.12,2.19]
        # Elliptical work area: the two feedthroughs are orthogonal.
        pair = {
            'buffer': [[.47,-.98,.83,p],[1.03,-.88,.83,p]],
            'dock': [[-.31,-.85,.29,p],[.46,-1.45,.79,2.0]],
            'stage': [[-.38,-1.50,.84,p],[.4,-1.50,.84,p]],
            'exchange': [[-.38,-.99,.57,p],[.61,-1.05,.82,p]]
        }[phase]
    if key=='transport' and phase=='exchange':
        pair=[[-.54,-.55,1.04,p],[.09,-.62,1.81,p]]
    pitch=math.atan2(y-cam[1],cam[2]-z)
    return dict(zip(SIDES,pair)),cam,[math.cos(pitch/2),math.sin(pitch/2),0.,0.]


def _stand(root, height, side, visual):
    # World-fixed link0 and three plates share the same yaw. Standard slim
    # Panda adapter: the upper 232 x 194 x 20 mm pad is already in arm.glb.
    sizes = [('foot',-.045,0.,.018,.310,.255),
             ('column',-.045,.018,height-.020,.180,.150),
             ('riser',-.040,height-.020,height,.232,.194)]
    for name, x, bottom, top, w, d in sizes:
        pos=(x,0,(top+bottom)*.5-height)
        dims=(w/2,d/2,(top-bottom)*.5)
        common=dict(type='box',pos=_fmt(pos),size=_fmt(dims),mass='0',
                    rgba='.12 .145 .16 1' if name!='column' else '.38 .41 .43 1')
        ET.SubElement(root,'geom',name=side+'_stand_'+name,contype='2',conaffinity='1',group='3',**common)
        if visual and name!='riser':
            ET.SubElement(root,'geom',contype='0',conaffinity='0',group='2',**common)
    if visual:
        for i in (-1,1):
            for j in (-1,1):
                ET.SubElement(root,'geom',type='cylinder',size='.008 .004',
                    pos=_fmt((-.045+i*.128,j*.096,.022-height)),mass='0',
                    contype='0',conaffinity='0',group='2',rgba='.8 .8 .82 1')


def _add_arm(root, side, base, visual, bay=None):
    source=_source()
    def clone(where,what):
        item=copy.deepcopy(what)
        root.find(where).append(item)
        return item
    cls=side+'_panda'
    defaults=clone('default',source.find(f"default/default[@class='{cls}']"))
    body=clone('worldbody',source.find(f"worldbody/body[@name='{side}_link0']"))
    body.set('pos',_fmt(base[:3]))
    body.set('quat',_fmt((math.cos(base[3]/2),0,0,math.sin(base[3]/2))))
    q0,c0,drive=[],[],None
    if bay:
        from mobile import cart
        q0,c0,drive=cart(root,side,body,base,bay,visual)
    else:
        for link in body.iter('body'):
            link.set('gravcomp','1')
        _stand(body,base[2],side,visual)
    meshes={g.get('mesh') for g in body.iter('geom')}
    for asset in source.find('asset'):
        if asset.get('name') in meshes:
            clone('asset',asset)
    joints=[f'{side}_joint{n}' for n in range(1,8)]+[f'{side}_finger_joint{n}' for n in (1,2)]
    limits=[]
    names=[]
    for joint in joints:
        a=clone('actuator',source.find(f"actuator/*[@joint='{joint}']"))
        names.append(a.get('name'))
        bounds=a.get('ctrlrange',defaults.find('general').get('ctrlrange'))
        limits.append(list(map(float,bounds.split())))
    clone('equality',source.find(f"equality/joint[@name='{side}_finger_coupling']"))
    clone('contact',source.find(f"contact/exclude[@body1='{side}_link0']"))
    config=dict(base=base,home=HOME.copy(),speed=SPEED.copy(),
                limits=limits[:7]+[[0.,.08]],joints=joints,actuators=names,
                camera=side+'_wrist_cam',site=side+'_tcp')
    if drive:config['drive']=drive
    return config,q0+_split_hand(HOME),c0+_split_hand(HOME)


def _split_hand(values):
    return [*values[:7],values[7]*.5,values[7]*.5]


@lru_cache(None)
def _shells(filename):
    """Local meshes in the three packed workcell GLBs, shared between arms.

    The Blender exports already express shell vertices in the corresponding
    link frame. Discard the baked pose of each parent and undo glTF's Y-up.
    """
    with (WORKCELLS/filename).open('rb') as f:
        f.seek(12)
        def chunk():
            size,kind=struct.unpack('<II',f.read(8))
            return f.read(size)
        gltf=json.loads(chunk())
        payload=chunk()
    def array(i):
        a=gltf['accessors'][i]
        v=gltf['bufferViews'][a['bufferView']]
        width={'VEC3':3,'SCALAR':1}[a['type']]
        dtype={5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']]
        ptr=v.get('byteOffset',0)+a.get('byteOffset',0)
        x=np.frombuffer(payload,dtype=dtype,count=a['count']*width,offset=ptr)
        if width==3:
            x=x.reshape(-1,3)[:,[0,2,1]].copy()
            x[:,1]*=-1
        return _fmt(x.ravel())
    out=[]
    for node in gltf['nodes']:
        if 'mesh' not in node:continue
        name=node['name'].removesuffix('_shell').removeprefix('robot_')
        name={'riser':'link0','sensor':'wrist_camera','overhead':'overhead_mount'}.get(name,name)
        for p in gltf['meshes'][node['mesh']]['primitives']:
            attrs=p['attributes']
            mat=gltf['materials'][p['material']]['pbrMetallicRoughness']
            out.append((name,mat,array(attrs['POSITION']),array(attrs['NORMAL']),array(p['indices'])))
    return out


def _visuals(root):
    asset=root.find('asset')
    bodies={n.get('name'):n for n in root.iter('body')}
    for key,file in [('p','arm.glb'),('w','sensors/d415-fc43418346e2.glb'),('o','overhead.glb')]:
        for i,(name,mat,vertices,normals,faces) in enumerate(_shells(file)):
            tag=f'arm_display_{key}{i}'
            ET.SubElement(asset,'mesh',name=tag,inertia='shell',vertex=vertices,normal=normals,face=faces)
            ET.SubElement(asset,'material',name=tag,rgba=_fmt(mat.get('baseColorFactor',[1]*4)),
                          roughness=str(mat.get('roughnessFactor',1)),metallic=str(mat.get('metallicFactor',1)))
            for prefix in (('',) if key=='o' else ('left_','right_')):
                ET.SubElement(bodies[prefix+name],'geom',type='mesh',mass='0',mesh=tag,material=tag,
                              group='2',contype='0',conaffinity='0')


def attach(xml,task,bases=None,visual=False,mobile=False):
    base,eye,quat=_positions(task)
    bays={}
    if mobile:
        # Approach from the aisle, behind the original service positions.
        for side,(x,y,z,yaw) in base.items():
            by=y-.16
            if task['id'].split('.')[0] in ('dilution','squid','loader'):
                by=min(by,-1.04)  # keep the mast and hand clear of the gantry posts
            bays[side]=[x,by,.21]
            base[side]=[x+(-.11 if side=='left' else .11),by-.77,.78,math.pi/2]
    for side,pose in (bases or {}).items():
        if side not in SIDES or np.shape(pose)!=(4,) or not np.isfinite(pose).all() or pose[2]<.05:
            raise ValueError('Expected left/right base [x, y, z >= 0.05, yaw] in m and rad')
        base[side]=list(map(float,pose))
    root=ET.fromstring(xml)
    # Keep the Panda's elliptic finger contacts. Higher relative tangential
    # impedance reduces creep when turning a passive small-diameter handle.
    option=root.find('option')
    option.set('cone','elliptic')
    option.set('impratio','8')
    for tag in ('contact','default'):
        if root.find(tag) is None:ET.SubElement(root,tag)
    key=root.find('keyframe/key')
    actuators=root.find('actuator')
    ctrl=[]
    for node,val in zip(list(actuators),key.get('ctrl','').split(),strict=True):
        if node.get('group')=='1':
            actuators.remove(node)
        else:
            ctrl.append(val)
    arms,pos={},[key.get('qpos')]
    for side in SIDES:
        arms[side],q,v=_add_arm(root,side,base[side],visual,bays.get(side))
        pos.append(_fmt(q))
        ctrl.append(_fmt(v))
    camera=copy.deepcopy(_source().find("worldbody/body[@name='overhead_mount']"))
    camera.set('pos',_fmt(eye))
    camera.set('quat',_fmt(quat))
    root.find('worldbody').append(camera)
    if visual:_visuals(root)
    key.set('qpos',' '.join(pos))
    key.set('ctrl',' '.join(ctrl))
    return ET.tostring(root,encoding='unicode'),dict(arms=arms,overhead=eye,overhead_quat=quat)


def command(env,arms):
    updates={}
    for side,q in arms.items():
        if side not in SIDES:raise ValueError('Unknown arm: '+str(side))
        q=np.asarray(q,dtype=float)
        lo,hi=np.asarray(env.rig['arms'][side]['limits']).T
        if q.shape!=(8,) or not np.isfinite(q).all() or np.any(q<lo) or np.any(q>hi):
            raise ValueError(side+': expected seven in-range angles (rad) and full opening (0–0.08 m)')
        updates[side]=q.tolist()
    env.arm_targets.update(updates)


def _indices(env):
    if not hasattr(env,'_robot_index'):
        m=env.m
        env._robot_index={
            side:(np.array([m.actuator(n).id for n in arm['actuators']]),
                  np.array([m.joint(n).qposadr[0] for n in arm['joints']]),
                  np.array([m.joint(n).dofadr[0] for n in arm['joints']]),
                  m.site(arm['site']).id,
                  np.array(_split_hand(arm['speed']))*.01)
            for side,arm in env.rig['arms'].items()}
    return env._robot_index


def advance(env):
    for side,(act,_,_,_,rate) in _indices(env).items():
        delta=np.array(_split_hand(env.arm_targets[side]))-env.d.ctrl[act]
        env.d.ctrl[act]+=np.clip(delta,-rate,rate)


def observe(env):
    d=env.d
    def combine(x):
        return [*x[:7].tolist(),float(x[7]+x[8])]
    return {k:dict(q=combine(d.qpos[q]),v=combine(d.qvel[v]),
                   ctrl=combine(d.ctrl[a]),tcp=d.site_xpos[i].tolist(),
                   rotation=d.site_xmat[i].reshape(3,3).tolist())
            for k,(a,q,v,i,_) in _indices(env).items()}


def export(key):
    from build import DATA,writegz
    from env import read
    spec=read(key)
    for mode in ('robot','mobile'):
        out={}
        for t in spec['tasks']:
            xml,rig=attach(spec['xml'],t,mobile=mode=='mobile')
            out[t['id']]=dict(xml=xml,rig=rig)
        writegz(DATA/(key+'.'+mode+'.json.gz'),out)


if __name__=='__main__':
    import sys
    from kit import SCENES
    for key in sys.argv[1:] or SCENES:export(key)
