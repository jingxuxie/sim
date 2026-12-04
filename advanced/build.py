"""Compile visual scenes, lightweight MuJoCo models and task definitions."""
import argparse, gzip, json, importlib
import xml.etree.ElementTree as ET
import mujoco as mj
import numpy as np
from kit import HERE, SCENES, Scene, fmt

DATA=HERE/'data'

def writegz(file,x):
    blob=json.dumps(x,separators=(',',':'),allow_nan=False).encode()
    file.write_bytes(gzip.compress(blob,compresslevel=7,mtime=0))

def poses(m,d,spec):
    return {b['id']:dict(p=(d.body(b['id']).xpos*1000).tolist(),
                         q=d.body(b['id']).xquat.tolist()) for b in spec['bodies']}

def physics(b,spec):
    root=ET.fromstring(b.xml())
    eq=root.find('equality')
    jmap={j['id']:j for j in spec['joints']}
    gates={g['joint'] for g in spec['gates']}
    # Diagonal inertia of a uniform box about the body origin, bounded below
    # to regularize the very light guided stages and screw heads. Override
    # with body.rec['inertia'] (kg m²) for better known inertias.
    for body in b.bodies:
        if not body.joints:continue
        node=root.find(".//body[@name='%s']"%body.id)
        inertial=node.find('inertial')
        extent=np.full(3,.005)
        for i,pos,quat in body.hit:
            k,*s=b.shapes[i]
            if k=='box':r=np.array(s[:3])*.5
            elif k=='cyl':r=np.array([s[0],s[0],s[1]/2])
            else:continue
            rot=np.empty(9)
            mj.mju_quat2Mat(rot,np.asarray(quat,float))
            extent=np.maximum(extent,.001*(np.abs(pos)+np.abs(rot.reshape(3,3))@r))
        diag=np.maximum(4e-9,float(inertial.get('mass'))*(extent@extent-extent**2)/3)
        inertial.set('diaginertia',fmt(body.rec.get('inertia',diag)))
        for joint in node.findall('joint'):
            n=joint.get('name')
            joint.set('damping','0');joint.set('frictionloss','0')
            joint.set('solreflimit','.004 1')
            if n in gates:
                ET.SubElement(eq,'joint',name='gate.'+n,joint1=n,active='false',
                    solref='.004 1',solimp='.9999 .9999 .001')
    sub=ET.SubElement
    sub(root.find('worldbody'),'geom',name='floor',type='plane',size='5 5 .02',
         rgba='.23 .25 .27 1',contype='1',conaffinity='1')
    actuators=sub(root,'actuator')
    m=mj.MjModel.from_xml_string(ET.tostring(root,encoding='unicode'));d=mj.MjData(m)
    mj.mj_resetDataKeyframe(m,d,0)
    # Maximum reflected inertia at task check points sizes a bounded manual
    # position assist. Group 1 is omitted entirely for contact-only agents.
    eff=np.zeros(m.nv); M=np.empty((m.nv,m.nv))
    for t in [None,*spec['tasks']]:
        d.qpos[:]=m.key_qpos[0]
        stages=[{}] if not t else [t['start'],*[{k:v[0] for k,v in step['target'].items()} for step in t['steps']]]
        for state in stages:
            for n,v in state.items():d.joint(n).qpos[0]=v*jmap[n]['scale']
            mj.mj_fwdPosition(m,d)
            mj.mj_fullM(m,M,d.qM)
            eff=np.maximum(eff,M.diagonal())
    mj.mj_resetDataKeyframe(m,d,0);mj.mj_forward(m,d)
    spec['start']=dict(poses=poses(m,d,spec),q={n:d.joint(n).qpos[0]/j['scale'] for n,j in jmap.items()})
    for layer in spec['layers']:
        if not layer['pose']:continue
        assert layer['static']
        q=spec['start']['q'] | layer['pose']
        for n,j in jmap.items():
            if j['follow']:
                parent,ratio=j['follow']
                q[n]=ratio*q[parent]
            d.joint(n).qpos[0]=q[n]*j['scale']
        mj.mj_forward(m,d)
        layer['state']=dict(poses=poses(m,d,spec),q=q)
    ctrl=[]
    for n,j in jmap.items():
        elem=root.find(".//body/joint[@name='%s']"%n)
        linear=j['kind']=='slide'
        mass=max(eff[m.joint(n).dofadr[0]],.005 if linear else 5e-8)
        if j['follow']:continue
        omega=62
        kp=omega**2 * mass
        travel=(j['hi']-j['lo'])*j['scale']
        elem.set('armature',str(.10*mass))
        elem.set('damping',str(mass*2))
        elem.set('frictionloss',str(min(.60 if linear else .01,kp*travel*.00004)))
        force=max(.25 if linear else .0006,min(700 if linear else 55,kp*travel*.15))
        sub(actuators,'position',name='assist.'+n,joint=n,group='0' if j['powered'] else '1',
            kp=str(kp),kv=str(mass*omega*2.15),forcerange=fmt([-force,force]),
            ctrlrange=elem.get('range'))
        ctrl.append(spec['start']['q'][n]*j['scale'])
    root.find('keyframe/key').set('ctrl',fmt(ctrl))
    return ET.tostring(root,encoding='unicode')

def build(key):
    b=Scene(key)
    getattr(importlib.import_module(SCENES[key][0]), key)(b)
    spec=b.spec()
    ids={x.id for x in b.bodies}
    layers={l['name'] for l in b.layers}
    assert not b.layers or not b.layers[0]['static']
    for v in b.views+b.layers:
        assert set(v['hide'])<=ids, (key,v['name'],set(v['hide'])-ids)
        assert not v.get('layer') or v['layer'] in layers, v
        assert not v.get('section') or v['section'][0] in ('x','y','z','-x','-y','-z')
    names={j['id']:j for j in b.joints}
    assert len(set(t['id'] for t in b.tasks))==len(b.tasks)>=2
    for gate in b.gates:
        assert gate['joint'] in names and all(set(cond)<=names.keys() for cond in gate['any'])
    for t in b.tasks:
        assert t['view'] in {v['name'] for v in b.views}
        for step in t['steps']:
            for n,(x,tol) in step['target'].items():
                assert names[n]['lo']-1e-7<=x<=names[n]['hi']+1e-7 and tol>0,(t,n)
    spec['xml']=physics(b,spec)
    m=mj.MjModel.from_xml_string(spec['xml'])
    DATA.mkdir(exist_ok=True)
    writegz(DATA/(key+'.json.gz'),spec)
    print(key,len(spec['tasks']),'tasks',m.nv,'DOFs',m.ngeom,'contact shapes',
          sum(len(x.draw) for x in b.bodies),'visual parts',flush=True)

if __name__=='__main__':
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument('keys',nargs='*')
    for key in a.parse_args().keys or SCENES:
        build(key)
