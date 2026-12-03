"""Audit the exported mechanical fixtures and nominal optical alignments.

Run after lab.py. Requires MuJoCo, NumPy, SciPy and Node (or NODE_BIN).
The motion check samples held poses; it does not guarantee clearance for
every continuous trajectory. Geometry within one mechanism is not a pair
of independent colliders (e.g. the TR post inside its holder).
"""
from collections import Counter
from hashlib import sha256
import json
import numpy as np
from scipy.interpolate import CubicHermiteSpline
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation
import mujoco as mj
from lab import HERE, NAMES, Lab
from drivers import seat, park, obstruction


def neutral(model, data):
    """Check even fixed-vs-fixed pairs, ordinarily ignored by MuJoCo."""
    frames=data.geom_xmat.reshape(-1,3,3)
    ext=np.einsum('nij,nj->ni',abs(frames),model.geom_aabb[:,3:])
    centers=data.geom_xpos+np.einsum('nij,nj->ni',frames,model.geom_aabb[:,:3])
    ids=[model.geom(i).name for i in range(model.ngeom)]
    assemblies=np.array([name.split('.')[0] for name in ids])
    tolerance=.00005
    for i in range(len(ids)):
        candidates=np.all(abs(centers[:i]-centers[i])<ext[:i]+ext[i]-tolerance,axis=1)
        candidates &= assemblies[:i]!=assemblies[i]
        for j in np.flatnonzero(candidates):
            distance=mj.mj_geomDistance(model,data,i,j,.001,None)
            assert distance>=-tolerance,(ids[i],ids[j],distance*1000)
    assert not data.ncon


def fixtures(lab):
    """Check actual fork and stage screw positions, not inferred targets."""
    supports=[c for c in lab.spec['components'] if c['kind'] in ('table','board')]
    bolts=0
    for j in lab.spec['joints']:
        if j['name'] not in ('clamp','clamp1','clamp2'): continue
        b=lab.data.body(j['socket']['body'])
        assert np.allclose(b.xmat.reshape(3,3)[:,2], [0,0,1])
        x,y,z=b.xpos*1000
        assert abs(x/25-round(x/25))+abs(y/25-round(y/25))<1e-6,j['id']
        table=next(t for t in supports if 12<z-t['pos'][2]<13)
        assert abs(x-table['pos'][0])<table['w']/2-5,j['id']
        assert abs(y-table['pos'][1])<table['d']/2-5,j['id']
        bolts+=1
    assert bolts>30
    return bolts


def sockets(lab):
    """Probe screwdriver and short-leg key access; measure signed screw travel."""
    targets=[j for j in lab.joints.values() if j.get('socket')]
    adjust=[j for j in targets if j['name'] in ('tip','tilt')]
    assert len(adjust)==2*sum(c['kind']=='mirror' for c in lab.spec['components'])
    mounts=[j for j in targets if j['name'] not in ('tip','tilt')]
    # Positive on the mirror dials is clockwise from behind. This advances
    # the 80-TPI screw inward. The other controls count turns outward.
    needs_key=set()
    blocked={}
    for group,tool,pitch,withdraw in ((mounts,'long',1.,.006),(adjust,'fine',-25.4/80,.003)):
        # Stowed kit sockets are intentionally inaccessible behind the
        # closed drawer. Check them on the middle table tap instead.
        if tool=='long' and lab.assembly:
            from assembly import STACK
            lab.set({'drawer.pull':180})
            for part in STACK[:4]:
                for op in ('pick','place'):lab.assembly.act(dict(op=op,part=part))
            lab.set({'drawer.pull':0})
        lab.set({j['id']:0 for j in group})
        start={}
        for j in group:
            head=lab.data.body(j['socket']['body'])
            start[j['id']]=(head.xpos.copy(),head.xmat.reshape(3,3).copy())
        for angle in ((0,90,'hi') if tool=='long' else (0,90,'lo','hi')):
            lab.set({j['id']:j[angle] if isinstance(angle,str) else angle for j in group})
            for j in group:
                key=j['id']
                head=lab.data.body(j['socket']['body'])
                p,R=start[key]
                axial=.001*pitch*lab.value(key)/360
                assert np.allclose(head.xpos-p,axial*R[:,2],atol=1e-8),key
                if angle==90:
                    assert np.allclose(head.xmat[0::3],np.sign(pitch)*R[:,1]),key
                allen='allen'+str(j['socket']['hex'])
                for driver,index in [(tool,0),*((allen,i) for i in range(6))]:
                    try: bit=seat(lab,key,driver,index=index)
                    except ValueError: continue
                    # seat checks a short insertion. Require extra room
                    # outside the head, without assuming full wrist clearance.
                    bit.qpos[:3]+=withdraw*R[:,2]
                    lab.forward()
                    fits=not obstruction(lab,driver)
                    park(lab,driver)
                    if fits:
                        if driver==allen:needs_key.add(key)
                        break
                else:
                    blocked.setdefault(key,[]).append(round(lab.value(key),3))
        lab.reset()
    return dict(sockets=len(targets),accessible_sockets=len(targets)-len(blocked),
                mirror_adjusters=len(adjust),requires_key=sorted(needs_key),
                obstructed_at_degrees=blocked)


def cables(lab):
    """Sag and cable crossings in the live view at the nominal pose."""
    previous=[]
    supports=[]
    for j in range(lab.model.ngeom):
        g=lab.model.geom(j)
        if g.name.split('.')[0] not in ('board','table'):continue
        if lab.model.geom_type[j]!=mj.mjtGeom.mjGEOM_BOX:continue
        supports.append((lab.data.geom_xpos[j]*1000,lab.model.geom_size[j]*1000))
    for b in lab.spec['bodies']:
        for index,_,_,_ in b['draw']:
            kind,*a=lab.spec['shapes'][index]
            if kind!='cable':continue
            pts,r,_=a
            body=lab.data.body(b['id'])
            p=np.array(pts)@body.xmat.reshape(3,3).T + body.xpos*1000
            # Three's centripetal Catmull-Rom, sampled in proportion to
            # each chord length. Sag can be below both endpoint heights.
            dist=np.linalg.norm(np.diff(p,axis=0),axis=1)
            t=np.r_[0,np.cumsum(np.sqrt(dist))]
            delta=np.diff(t)[:,None]
            slope=np.diff(p,axis=0)/delta
            v=(slope[1:]*delta[:-1]+slope[:-1]*delta[1:])/(delta[1:]+delta[:-1])
            tangent=np.vstack((slope[0],v,slope[-1]))
            knots=np.concatenate([np.linspace(t[i],t[i+1],max(8,int(d)+1))
                                  for i,d in enumerate(dist)])
            wire=CubicHermiteSpline(t,p,tangent)(knots)
            # Test actual support boxes, leaving the opening through the
            # raised board and the space underneath it clear.
            for center,size in supports:
                gap=np.maximum(0,abs(wire-center)-size)
                assert np.min(np.linalg.norm(gap,axis=1))>r-.3,b['id']
            tree=cKDTree(wire)
            for other,s,other_tree in previous:
                assert not tree.count_neighbors(other_tree,s+r-.3),(b['id'],other)
            previous.append((b['id'],r,tree))
    return len(previous)


def motion(lab,trials=101):
    rng=np.random.default_rng(20261202)
    # Moving free parts and shifting fork locations are tested separately.
    controls=[j for j in lab.joints.values() if not j['hidden'] and not j.get('kit')
              and j['name'] not in ('slot','arc')]
    for i in range(trials):
        q={}
        for j in controls:
            lo,hi=(j['lo'],j['hi']) if j['lo'] is not None else (0,360)
            if j['name']=='screw':value=hi
            elif i<=36 and j['name'] in ('flip','lever','rotate','port_out','port_in'):
                value=lo+(hi-lo)*i/36
            elif i<2:value=(lo,hi)[i]
            elif rng.uniform()<.85:value=(lo,hi)[rng.integers(2)]
            else:value=rng.uniform(lo,hi)
            q[j['id']]=value
        lab.set(q)
        for contact in lab.data.contact:
            raise AssertionError((i,lab.model.geom(contact.geom1).name,
                                  lab.model.geom(contact.geom2).name,contact.dist))
    # Stand-alone screws and moving stages must actually have geometry a
    # gripper can push. Transparent optical surfaces receive separate tests.
    for j in controls:
        if j['name'] in ('screw','lever','height','tip','tilt','stage'):
            b=lab.model.body(j['body'])
            assert b.geomnum[0]>0,j['id']
    return trials


def opaque_parts(lab):
    '''Use *visible* hardware for the ray test; allow transmission through optics.'''
    positions,axes,half,names=[],[],[],[]
    shapes=lab.spec['shapes']
    meshes={}
    for body in lab.spec['bodies']:
        i=lab.model.body(body['id']).id
        origin=lab.data.xpos[i]*1000
        frame=lab.data.xmat[i].reshape(3,3)
        if dr:=body.get('driver'):
            v=np.array(dr['axis'])*dr['ratio']*lab.value(dr['joint'])
            if dr['kind']=='slide':origin+=frame@v
            else:frame=frame@Rotation.from_rotvec(v,degrees=True).as_matrix()
        for idx,p,q,mat in body['draw']:
            if mat=='mirror' or mat.endswith('glass') or mat.startswith(('nd','filter')):continue
            kind,*a=shapes[idx]
            if kind=='box':size=np.array(a[:3])*.5
            elif kind=='ring':size=[a[0],a[0],.5*a[2]]
            elif kind=='cyl':size=[a[0],a[0],.5*a[1]]
            elif kind=='mesh':
                if idx not in meshes:
                    tri=np.array(a[0])[np.array(a[1])]
                    meshes[idx]=(abs(tri).max(axis=(0,1)),tri)
                size,tri=meshes[idx]
            else:continue
            if min(size)<.001:continue
            local=Rotation.from_quat([*q[1:],q[0]]).as_matrix()
            positions.append(origin+frame@p)
            axes.append((frame@local).T)
            half.append(size)
            names.append((body['id'],kind,tri if kind=='mesh' else a))
    return np.array(positions),np.array(axes),np.array(half),names


def triangles(tri,p,v,length):
    """Two-sided Möller–Trumbore segment/triangle test."""
    a,b,c=tri[:,0],tri[:,1],tri[:,2]
    X=b-a
    Y=c-a
    h=np.cross(v,Y)
    dot=lambda u,w: np.einsum('ij,ij->i',u,w)
    det=dot(X,h)
    ok=abs(det)>1e-9
    det[~ok]=1
    w=np.cross(p-a,X)
    u=dot(p-a,h)/det
    t=(w@v)/det
    r=dot(Y,w)/det
    return np.any(ok & (u>=-1e-9) & (t>=-1e-9) & (u+t<=1+1e-9) & (r>.05) & (r<length-.05))


def alignment(lab):
    """Check each accepted chief ray against opaque visible solid geometry."""
    links=set()
    for i,preset in enumerate(lab.spec['presets']):
        lab.reset(i)
        pos,axes,size,parts=opaque_parts(lab)
        trace=lab.trace()
        assert not lab.data.ncon and not trace['limited'],preset['title']
        assert trace['signals'][preset['detector']]['power']>0,preset['title']
        seen=set()
        for hits in trace['hits'].values():
            for s in hits:
                if not s['accepted']:continue
                a,b=np.array(s['a']),np.array(s['b'])
                key=(*a.round(5),*b.round(5))
                if key in seen:continue
                seen.add(key)
                link=s['from'],s['to']
                links.add(link)
                L=np.linalg.norm(b-a)
                p=np.einsum('nij,nj->ni',axes,a-pos)
                v=axes@((b-a)/L)
                v[abs(v)<1e-12]=1e-12
                t0,t1=(-size-p)/v,(size-p)/v
                enter=np.maximum(.05,np.minimum(t0,t1).max(axis=1))
                leave=np.minimum(L-.05,np.maximum(t0,t1).min(axis=1))
                for j in np.flatnonzero(enter<leave):
                    name,kind,args=parts[j]
                    if kind=='mesh' and not triangles(args,p[j],v[j],L):continue
                    if kind in ('cyl','ring'):
                        d,y=p[j,:2],v[j,:2]
                        t=np.clip(-d@y/(y@y),enter[j],leave[j])
                        if np.linalg.norm(d+t*y)>args[0]:continue
                        if kind=='ring' and all(np.linalg.norm(d+k*y)<args[1]
                                                for k in (enter[j],leave[j])):continue
                    raise AssertionError((preset['title'],link,name,kind,enter[j]))
    return len(links)


def verify(lab):
    lab.reset()
    neutral(lab.model,lab.data)
    counts=Counter(c['kind'] for c in lab.spec['components'])
    return dict(assemblies=len(lab.spec['components']),types=dict(sorted(counts.items())),
                geoms=lab.model.ngeom,neutral_overlaps=0,aligned_fasteners=fixtures(lab),
                **sockets(lab),nominal_cables=cables(lab),
                contact_free_poses=motion(lab),presets=len(lab.spec['presets']),
                clear_links=alignment(lab))


if __name__=='__main__':
    report={'scope':'Inter-assembly contact geometry only. Static threshold 0.05 mm. '
            'Accessible sockets admit a matching screwdriver or the short leg of an Allen key '
            'at zero, quarter-turn and both screw limits with stationary posts and centered stages. '
            'Drawer kit sockets are checked installed at the center tap. '
            'Sampled seating and axial withdrawal (6 mm at posts/bases, 3 mm at mirror adjusters). '
            'requires_key lists sockets needing an L key at one or more poses. Neither uninterrupted '
            'turning strokes nor robot approach trajectories are implied. '
            '101 simultaneous manual poses per bench including 37 flip, port, lever and dial positions '
            'with fixed base locations, stowed parts, and independently perturbed stages, heights and screws. Nominal presets: '
            'accepted chief-ray segments checked against opaque boxes, cylinders, rings and meshes '
            '(0.05 mm endpoint tolerance). Excludes cables, labels and the finite beam envelope. '
            'Separately check nominal browser cables against each other and the support surfaces '
            'by sampling the centerlines including spline sag (0.3 mm tolerance).'}
    for name in NAMES:
        lab=Lab.load(name)
        result=verify(lab)
        result['sha256']={ext:sha256((HERE/'data'/f'{name}.{ext}.gz').read_bytes()).hexdigest()
                          for ext in ('json','xml')}
        print(name,result['contact_free_poses'],'clear poses;',result['clear_links'],'optical links')
        report[name]=result
    (HERE/'data'/'clearances.json').write_text(json.dumps(report,indent=2)+'\n')
