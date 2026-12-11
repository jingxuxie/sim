"""Check that the static bundle is complete and deployable under a subpath."""
import gzip
import hashlib
import json
import math
import re
import struct
import tarfile
import zipfile
from functools import lru_cache
from pathlib import Path
import xml.etree.ElementTree as ET
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]


def bundled_file(folder, name):
    """Resolve a manifest/import reference without allowing host paths."""
    parsed = urlsplit(name)
    path = Path(parsed.path)
    assert not parsed.scheme and not parsed.netloc, name
    assert not path.is_absolute() and '..' not in path.parts and '\\' not in name, name
    target = (folder/path).resolve()
    assert target.is_relative_to(ROOT.resolve()) and target.is_file(), name
    return target


catalog = json.loads((ROOT / 'catalog.json').read_text())
embedded = re.search(r'id="instrument-catalog">(.*?)</script>',
                     (ROOT / 'index.html').read_text(), flags=re.S)
assert embedded and json.loads(embedded.group(1)) == catalog, 'Gallery catalog is stale'
assert len(catalog['instruments']) == 7
task_ids = [t['id'] for i in catalog['instruments'] for t in i['tasks']]
assert len(task_ids) == len(set(task_ids)) == 45
demos = json.loads((ROOT/'validation/bench9/demos.json').read_text())
assert len(demos['films']) == 38
for item in catalog['instruments']:
    for view in item['render_views']:
        bundled_file(ROOT, view['url'])
    if item['id']!='tweezers':
        example=demos['examples'][item['id']]
        for name,h in [('glb','model_sha256'),('physics','xml_sha256')]:
            assert hashlib.sha256(bundled_file(ROOT,item[name]).read_bytes()).hexdigest()==example[h]
        archive=ROOT/'robotics'/(item['id']+'-examples.zip')
        assert hashlib.sha256(archive.read_bytes()).hexdigest()==example['sha256']
        meta=json.loads(bundled_file(ROOT,item['metadata']).read_text())
        for m in meta.get('python_modules',[]):
            bundled_file(ROOT,'python/'+m+'.py')
        report=json.loads((ROOT/'validation/bench9/wasm'/(item['id']+'.json')).read_text())
        assert report['passed'], item['id']
        for name,digest in report['sha256'].items():
            assert hashlib.sha256(bundled_file(ROOT,name).read_bytes()).hexdigest()==digest, name
    for task in item['tasks']:
        if 'chip_task' in task:
            video = bundled_file(ROOT, task['demo'])
            with video.open('rb') as stream:
                assert stream.read(8)[4:] == b'ftyp', video
            assert hashlib.sha256(video.read_bytes()).hexdigest() == demos['films'][task['id']]['video_sha256']
    for key in ('glb', 'preview', 'render', 'detail_render', 'physics', 'metadata', 'collision'):
        assert item[key].startswith('./'), (item['id'], key)
        assert (ROOT/urlsplit(item[key]).path).is_file(), (item['id'], key)
    xml = ET.parse(ROOT/urlsplit(item['physics']).path).getroot()
    assert xml.find('compiler').get('inertiafromgeom') == 'false'
    assert float(xml.find('option').get('timestep')) == .001
    meshes = {m.get('name'): m for m in xml.iter('mesh')}
    assert set(meshes) == {g.get('mesh') for g in xml.iter('geom') if g.get('mesh')}
    for name, mesh in meshes.items():
        vertices = [float(v) for v in mesh.get('vertex', '').split()]
        assert not mesh.get('file') and len(vertices) >= 12 and len(vertices) % 3 == 0, name
        assert all(math.isfinite(v) for v in vertices), name
    contact = json.loads((ROOT/urlsplit(item['collision']).path).read_text())
    assert contact['physics_sha256'] == hashlib.sha256((ROOT/urlsplit(item['physics']).path).read_bytes()).hexdigest()
    assert contact['shapes'] and contact['bodies'], item['id']
    data = (ROOT/urlsplit(item['glb']).path).read_bytes()
    assert data[:4] == b'glTF'
    gltf = json.loads(data[20:20 + struct.unpack_from('<I', data, 12)[0]])
    finished = {i for i, material in enumerate(gltf['materials'])
                if material.get('extras', {}).get('realism3_version')}
    assert finished, (item['id'], 'portable surface finishes missing')
    for mesh in gltf['meshes']:
        for primitive in mesh['primitives']:
            if primitive.get('material') not in finished:
                continue
            material = gltf['materials'][primitive['material']]
            pbr = material['pbrMetallicRoughness']
            # Check the actual exported maps and the UV set used by each draw.
            for texture in (pbr['baseColorTexture'], pbr['metallicRoughnessTexture'], material['normalTexture']):
                uv = texture.get('extensions', {}).get('KHR_texture_transform', {}).get('texCoord', texture.get('texCoord', 0))
                assert 'TEXCOORD_' + str(uv) in primitive['attributes'], (item['id'], material['name'], uv)
                image = gltf['images'][gltf['textures'][texture['index']]['source']]
                assert 'bufferView' in image and 'uri' not in image, (item['id'], 'external texture')
            assert not material['extras'].get('realism3_map_metadata', '').startswith('/'), item['id']
runtime_files = ('index.html', 'app.js', 'nikon-panel.js', 'runtime.js', 'worker.js', 'physics.js',
                 'robot-panel.js','robot-physics.js','robot-worker.js','robot-ik.js','robot-controls.js','robot-controls.css','robot-cameras.js','camera-depth.js',
                 'robot-challenges.js','stand-panel.js','python/robot_challenge.py',
                 'instrument-controls.js','pads-view.js','transfer-hose.js','mounting-pads.js',
                 'transfer-mechanics.js','probe-mechanics.js','bonder-mechanics.js','pads-mechanics.js','zeiss-mechanics.js',
                 'flexible-details.js', 'contact-overlay.js', 'studio-renderer.js', 'motion-glass.js',
                 'live-studio.js', 'live-meshes.js', 'live-mesh-worker.js',
                 'progressive-renderer.js', 'area-shadows.js', 'cavity-lighting.js',
                 'screen-reflections.js', 'color-grade.js', 'scene-reflections.js',
                 'planar-reflections.js', 'objective-reflections.js', 'env-axis.js')
for name in runtime_files:
    text = (ROOT/name).read_text()
    assert '/api/' not in text, name
    assert '/sdf/' not in text, name
    assert '/cvmfs/' not in text, name
    assert '="/' not in text, name
    if name.endswith('.js'):
        imports = re.findall(r'\bfrom\s*[\'\"]([^\'\"]+)[\'\"]', text)
        # Concatenated dynamic imports use the instrument modules listed
        # explicitly above. Only resolve complete quoted paths here.
        imports += re.findall(r'\bimport\s*(?:\(\s*)?[\'\"]([^\'\"]+)[\'\"](?!\s*\+)', text)
        for specifier in imports:
            if specifier == 'three':
                assert './vendor/three/three.module.min.js' in (ROOT/'index.html').read_text()
            else:
                assert specifier.startswith('./'), (name, specifier)
                bundled_file((ROOT/name).parent, specifier)

grade_dir = ROOT/'assets/color-grade'
grade = json.loads((grade_dir/'manifest.json').read_text())
assert grade['version'] == 1 and grade['blender'] == '4.2.8' and grade['ocio'] == '2.3.2'
assert grade['input'] == 'scene-linear Rec.709' and grade['output'] == 'display-encoded sRGB'
assert grade['display'] == 'sRGB' and grade['view'] == 'AgX'
assert grade['look'] == 'AgX - Medium High Contrast' and grade['exposureEV'] == -.15
assert re.fullmatch(r'[a-f0-9]{64}', grade['configSHA256'])
assert grade['source'].startswith('https://github.com/blender/blender/')
assert len(grade['textures']) == 2
for record in [grade['shader'], *grade['textures']]:
    data = bundled_file(grade_dir, record['file']).read_bytes()
    assert len(data) == record['bytes'], record['file']
    assert hashlib.sha256(data).hexdigest() == record['sha256'], record['file']
shader = (grade_dir/grade['shader']['file']).read_text()
assert 'labBlenderAgX' in shader
for record in grade['textures']:
    assert record['dtype'] == 'float32-le' and record['channels'] == 3
    assert record['interpolation'] == 'nearest'
    assert isinstance(record['edge'], int) and record['edge'] > 1
    assert record['bytes'] == record['edge']**3 * record['channels'] * 4
    assert record['sampler'] in shader, record['sampler']
    assert all(math.isfinite(value[0]) for value in struct.iter_unpack('<f',
               (grade_dir/record['file']).read_bytes())), record['file']
for notice in ('NOTICE.txt', 'OpenColorIO-LICENSE.txt', 'Blender-OpenColorIO-LICENSE.txt'):
    assert bundled_file(grade_dir, notice).stat().st_size > 300
assert 'Redistribution and use in source and binary forms' in (grade_dir/'OpenColorIO-LICENSE.txt').read_text()
assert 'color-grade' in (ROOT/'THIRD_PARTY.md').read_text()
photo_vendor = ROOT/'vendor/pathtracer'
photo_manifest = json.loads((photo_vendor/'manifest.json').read_text())
assert photo_manifest['packages'] == {'three-gpu-pathtracer': '0.0.23', 'three-mesh-bvh': '0.7.4'}
for item in photo_manifest['files']:
    assert '..' not in Path(item['file']).parts and not Path(item['file']).is_absolute()
    assert hashlib.sha256((photo_vendor/item['file']).read_bytes()).hexdigest() == item['sha256'], item['file']
for license_name in ('three-gpu-pathtracer-LICENSE.txt', 'three-mesh-bvh-LICENSE.txt'):
    assert 'MIT' in (photo_vendor/license_name).read_text()
assert (ROOT/'vendor/three/RectAreaLightUniformsLib.js').is_file()
lock = json.loads((ROOT/'vendor/pyodide/pyodide-lock.json').read_text())
for name in ('numpy', 'scipy', 'pillow', 'libopenblas'):
    pkg = lock['packages'][name]
    data = (ROOT/'vendor/pyodide'/pkg['file_name']).read_bytes()
    assert hashlib.sha256(data).hexdigest() == pkg['sha256'], name
robot = ROOT/'robotics'
portable = json.loads((ROOT/'validation/bench9/portable.json').read_text())
assert portable['passed'] and hashlib.sha256((robot/'instruments.tar.gz').read_bytes()).hexdigest()==portable['sha256']
with tarfile.open(robot/'instruments.tar.gz') as archive:
    for item in catalog['instruments']:
        if item['id']=='tweezers':continue
        xml='instruments/'+item['folder']+'/'+item['model']+'.xml'
        assert archive.extractfile(xml).read()==bundled_file(ROOT,item['physics']).read_bytes()
        py=item['id']+'_tasks.py'
        assert archive.extractfile('instruments/benchmarks/'+py).read()==(ROOT/'python'/py).read_bytes()
portable = json.loads((ROOT/'validation/nikon8/portable.json').read_text())
assert portable['passed'] and hashlib.sha256((robot/'nikon-bench.tar.gz').read_bytes()).hexdigest() == portable['sha256']
with tarfile.open(robot/'nikon-bench.tar.gz') as archive:
    assert archive.extractfile('nikon-bench/000/e1000.xml').read() == (ROOT/'assets/nikon/physics.xml').read_bytes()
    for module in ('nikon_handling','nikon_optics','nikon_tasks'):
        assert archive.extractfile('nikon-bench/benchmarks/'+module+'.py').read() == (ROOT/'python'/(module+'.py')).read_bytes()
manifest = json.loads((robot/'manifest.json').read_text())
for name, record in manifest['files'].items():
    assert not Path(name).is_absolute() and '..' not in Path(name).parts, name
    data = (robot/name).read_bytes()
    assert len(data) == record['bytes'] and hashlib.sha256(data).hexdigest() == record['sha256'], name
with tarfile.open(robot/'portable.tar.gz') as archive:
    for name in ('physics.xml', 'metadata.json'):
        data = archive.extractfile('transfer-gripper-benchmark/assets/transfer/'+name).read()
        assert data == (ROOT/'assets/transfer'/name).read_bytes(), 'Stale robot instrument: '+name
assert json.loads((robot/'validation/summary.json').read_text())['passed']
assert json.loads((robot/'validation/portable_verification.json').read_text())['all_metrics_identical']
cells=robot/'workcells'
sensors=json.loads((cells/'sensors.json').read_text())
wrists={}

def xyz(node,attr,default=''):
    return tuple(map(float,node.get(attr,default).split()))

def check_pocket(model):
    # The robot overlay replaces the fixture's boxes by name. A missing part
    # here silently restores a square corner in the inspector or in physics.
    pocket=('door__Door_pocket_','door__Door_shaft_bore_')
    shapes=json.loads((cells/'contact.json').read_text())['overrides']['afm']
    overlay={s['name']:s.get('mesh_name') for s in shapes if s['name'].startswith(pocket)}
    door=model.find(".//body[@name='door']")
    walls={g.get('name'):g.get('mesh') for g in door.findall('geom') if g.get('name','').startswith(pocket)}
    assert 'door__Door_pocket_front_wall' in walls and all(walls.values()) and walls==overlay
    # All robot assemblies must carry the tapered toe to the same depth
    # as the live blade. A stale collider would block the pickup gap.
    latch=door.find("body[@name='door_latch']")
    toe=latch.find("geom[@name='door_latch__Door_folding_handle_lower_grip']")
    mesh=model.find(f".//mesh[@name='{toe.get('mesh')}']")
    end=xyz(latch,'pos')[2]+xyz(toe,'pos','0 0 0')[2]+min(xyz(mesh,'vertex')[2::3])
    assert abs(end-.093)<.0001
    for name,mesh in walls.items():
        pos=xyz(door.find(f"geom[@name='{name}']"),'pos')
        verts=xyz(model.find(f".//mesh[@name='{mesh}']"),'vertex')
        for i in range(0,len(verts),3):
            x,y=pos[0]+verts[i],pos[1]+verts[i+1]
            # Distance outside the core rectangle may not exceed the
            # casting's 9 mm fillet. The old boxes protruded by up to 3.7 mm.
            assert math.hypot(max(0,x-.313),max(0,abs(y+.005)-.004))<=.009001,name

@lru_cache(None)
def wrist_parts(path):
    """Check the display mesh in camera-body coordinates, before world poses."""
    overlay=json.loads(bundled_file(cells,path+'.json').read_text())
    parts={s['name']:s for s in overlay['shapes'] if s['body']=='wrist_camera'}
    data=bundled_file(cells,path+'.glb').read_bytes()
    assert data[:4]==b'glTF',path
    gltf=json.loads(data[20:20+struct.unpack_from('<I',data,12)[0]])
    assert {'d415_body','d415_end0','d415_end1','d415_step','sensor_foot',
            'sensor_bracket0','sensor_back'}<=parts.keys(),path
    shell,=gltf['nodes']
    assert not {'matrix','translation','rotation','scale'}.intersection(shell),path
    primitives=gltf['meshes'][shell['mesh']]['primitives']
    bounds=[gltf['accessors'][p['attributes']['POSITION']] for p in primitives]
    # Convert glTF Y-up to MuJoCo Z-up. Detect wrong scale, mirrored
    # brackets and misplaced lens planes rather than checking filenames only.
    lo=[min(b['min'][i] for b in bounds) for i in range(3)]
    hi=[max(b['max'][i] for b in bounds) for i in range(3)]
    low,high=(lo[0],-hi[2],lo[1]),(hi[0],-lo[2],hi[1])
    for g in parts.values():
        assert all(a-1e-5<=v<=b+1e-5 for a,v,b in zip(low,g['pos'],high)),(path,g['name'])
    finishes={gltf['materials'][p['material']]['name']:b for p,b in zip(primitives,bounds)}
    lens,case=finishes['D415 | glass'],finishes['D415 | silver']
    # The RGB lens is at x=0, 35 mm left of the centre of the 99 mm case.
    assert 0<lens['min'][1]<.001 and all(lens['min'][i]<0<lens['max'][i] for i in (0,2)),path
    assert math.dist(case['min'],(-.0145,.0001,-.0115))<.0002,path
    assert math.dist(case['max'],(.0845,.02015,.0115))<.0002,path
    assert math.dist(parts['sensor_foot']['pos'],parts['sensor_back']['pos'])<.070,path
    return parts,overlay['bodies']['wrist_camera']['mass_kg']

def check_wrists(name,model,pairs,fixed=None):
    if name.endswith('afm'):check_pocket(model)
    overhead,=model.findall(".//camera[@name='overhead']")
    assert float(overhead.get('fovy'))==42.5,name
    if name.startswith('stand-yam7'):
        chest=model.find("worldbody/body[@name='duo_head']")
        assert overhead in list(chest) and xyz(chest,'quat')==(1,0,0,0),name
        assert not model.findall(".//body[@name='overhead_mount']"),name
        assert chest.find("geom[@name='head_d415_body']").get('contype')=='2',name
        pos=[a+b for a,b in zip(xyz(chest,'pos'),xyz(overhead,'pos'))]
        assert math.dist(pos,fixed['pos'])<1e-8 and fixed['fov']==float(overhead.get('fovy')),name
        axes=xyz(overhead,'xyaxes')
        assert axes[:3]==(1,0,0) and math.dist(axes[3:],fixed['up'])<1e-8,name
        assert math.dist((0,axes[5],-axes[4]),fixed['forward'])<1e-8,name
    else:
        assert overhead in list(model.find("worldbody/body[@name='overhead_mount']")),name
        assert model.find(".//geom[@name='overhead_d415_body']").get('contype')=='2',name
        assert xyz(overhead,'quat')==(1,0,0,0) and xyz(overhead,'pos')==(0,0,0),name
    mapping=sensors[name]
    assert set(mapping)==set(pairs),name
    assert not any('d405' in g.get('name','') for g in model.iter('geom')),name
    for side,(arm,hand) in pairs.items():
        tag=(name,side)
        prefix=side+'_'
        if hand=='sharpa':
            for digit in ('index','middle','ring','pinky'):
                for segment in ('PP','MP'):
                    shape=model.find(f".//geom[@name='{prefix}{digit}_{segment}_fit']")
                    assert shape.get('type')=='mesh' and shape.get('mesh'),tag
        body=model.find(f".//body[@name='{prefix}hand']/body[@name='{prefix}wrist_camera']")
        assert body is not None and body.find('joint') is None,tag
        camera,=model.findall(f".//camera[@name='{prefix}wrist_cam']")
        assert camera in list(body) and xyz(camera,'pos','0 0 0')==(0,0,0),tag
        path=mapping[side]
        assert path.startswith('sensors/d415-') and xyz(camera,'quat')==(1,0,0,0),tag
        assert float(camera.get('fovy'))==42.5,tag
        parts,mass=wrist_parts(path)
        assert .072<mass<.10 and math.isclose(float(body.find('inertial').get('mass')),mass),tag
        geoms={g.get('name').removeprefix(prefix):g for g in body.findall('geom')}
        assert geoms.keys()==parts.keys(),tag
        for part,g in geoms.items():
            s=parts[part]
            assert (g.get('type'),int(g.get('contype')),int(g.get('conaffinity')))==(s['type'],1,127),tag
            assert s['contype']==1 and s['conaffinity']==127,tag
            assert math.dist(xyz(g,'pos'),s['pos'])<1e-8,tag
            size=xyz(g,'size')
            assert math.dist(size+(0,)*(3-len(size)),s['size'])<1e-8,tag
            if g.get('xyaxes'):
                w,x,y,z=s['quat']
                axes=(1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y),
                      2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x))
                assert math.dist(xyz(g,'xyaxes'),axes)<1e-8,tag
            else:
                q=xyz(g,'quat','1 0 0 0')
                assert math.dist([x/math.hypot(*q) for x in q],s['quat'])<1e-8,tag
        wrists[tag]=path

specs=json.loads((cells/'tasks.json').read_text())
ids={t['id'] for t in specs}
assert len(ids)==len(specs)==7
for name in ('native','browser','visual'):
    report=json.loads((cells/'validation'/(name+'.json')).read_text())
    assert report['passed'] and ids=={r['task'] for r in report.get('trials',report.get('runs'))}
hashes={r['task']:r['spec_sha256'] for r in report['runs']}
for name in ('arm','table','overhead'):
    assert (cells/(name+'.glb')).read_bytes()[:4]==b'glTF'
assert {g['body'] for g in json.loads((cells/'overhead.json').read_text())['shapes']}=={'overhead_mount'}
with tarfile.open(cells/'panda-lab.tar.gz') as tar, zipfile.ZipFile(cells/'examples.zip') as examples:
    assert examples.testzip() is None
    for name in ('wrist','wrist_housing','panda_wrist','dex_wrist','overhead','d415','sensors'):
        assert tar.getmember('panda-lab/robotics/workcells/'+name+'.py').size>0
    for t in specs:
        key=t['id']
        assert key+'/episode.npz' in examples.namelist()
        spec=tar.extractfile('panda-lab/robotics/workcells/specs/'+key+'.json').read()
        assert json.loads(spec)==t and hashlib.sha256(spec).hexdigest()==hashes[key]
        model='models/'+t['asset']+'.xml'
        assert tar.extractfile('panda-lab/robotics/workcells/'+model).read()==(cells/model).read_bytes()
        check_wrists(t['asset'],ET.parse(cells/model),{'robot':('panda','panda')})
        stem='nikon-tweezers' if t['score'].get('condition')=='lift' else t['asset']
        assert (cells/(stem+'.jpg')).is_file() and (cells/(stem+'.mp4')).read_bytes()[4:8]==b'ftyp'

def verified(name):
    data=json.loads((cells/'validation'/(name+'.json')).read_text())
    assert data['passed'], name
    return data

dual=json.loads((cells/'dual.json').read_text())
paired={t['id'] for t in dual}
assert len(paired)==len(dual)==13 and sum('score' in t['companion'] for t in dual)==6
native=verified('dual-native')['trials']+verified('dex')['trials']
browser=verified('dual-browser')['trials']
for results in (native,browser):
    assert paired=={r['task'] for r in results} and all(r['passed'] for r in results)
    for key in paired:
        active=[r for r in results if r['task']==key and r.get('mode','reference')=='reference'
                and r.get('contacts',True) and not r.get('disable_contact')]
        assert {r['seed'] for r in active}=={0,11,37}, key
ui=json.loads((cells/'validation/dual-ui.json').read_text())
assert not ui['errors'] and paired=={r['task'] for r in ui['results'] if r['success']}
verified('vacuum')
verified('contact-overlay')
verified('placement')
workflows=verified('challenges')['workflow_steps']
instruments={k for k in task_ids if not k.startswith('tweezers.')}
assert {r['task'] for r in workflows}==instruments
for asset,s in verified('surfaces')['instruments'].items():
    overlay=json.loads((cells/'surfaces'/(asset+'.json')).read_text())
    xml=(cells/'surfaces'/(asset+'.xml')).read_bytes()
    assert hashlib.sha256(xml).hexdigest()==overlay['physics_sha256']
    assert len(overlay['shapes'])==s['shells']
for hw in ('ur5e','yam','wuji','sharpa'):
    files=cells/'hardware'
    assert (files/(hw+'.glb')).read_bytes()[:4]==b'glTF'
    assert json.loads((files/(hw+'.json')).read_text())['shapes']
    assert (files/(hw+'.LICENSE')).is_file()
    if hw in ('wuji','sharpa'):assert (files/(hw+'-contact.jpg')).is_file()
cad={r['task']:r['episode_sha256'] for r in verified('dual-cad')['runs']}
with zipfile.ZipFile(cells/'dual-examples.zip') as z:
    assert z.testzip() is None and {p.split('/')[0] for p in z.namelist()}==paired
    for t in dual:
        key=t['id']
        assert hashlib.sha256(z.read(key+'/episode.npz')).hexdigest()==cad[key],key
        name=t.get('model','dual-'+t['asset'])
        model=ET.parse(cells/'models'/(name+'.xml'))
        check_wrists(name,model,t.get('robots',dict.fromkeys(('left','right'),('panda','panda'))))
        for side in ('left','right'):
            assert model.find(f"worldbody/body[@name='{side}_link0']") is not None,key
        assert (cells/(key+'.jpg')).is_file()
for key in ('dual.probe.both','dual.nikon.illuminate'):
    assert (cells/(key+'.mp4')).read_bytes()[4:8]==b'ftyp'
stands=json.loads((cells/'stands.json').read_text())
bridges={'bridge-'+tag for tag in ('rm75','sharpa','wuji','ur5e','panda','yam')}
assert set(stands)=={'panda','yam7','yam7-wuji','yam7-sharpa'}|bridges
pick=json.loads((cells/'stands/pickup.json').read_text())['task']
assert pick['id']=='bench.pick' and pick['asset']=='bench'
assert (cells/'stands/pickup.glb').read_bytes()[:4]==b'glTF'
assert json.loads((cells/'stands/pickup-contact.json').read_text())['shapes']
with tarfile.open(cells/'panda-lab.tar.gz') as tar:
    assert tar.extractfile('panda-lab/robotics/workcells/bench_pick.py').read()==(ROOT/'python/bench_pick.py').read_bytes()
workflows=instruments|{pick['id']}
expected={f'stand.{name}.{task}' for name in stands for task in workflows}
native=verified('stand-native')
assert {r['task'] for r in native['cases'] if set(r['passed'])=={0,11,37}}==expected
browser=verified('stand-browser')
assert {r['task'] for r in browser['trials'] if r['passed']}==expected
verified('edge-pinch')
verified('yam7-reach')
verified('yam7-controls')
for report in ('bridge-reach','bridge-grid'):
    assert {r['profile'] for r in verified(report)['trials'] if r['passed']}==bridges
parts=set()
for profile,setup in stands.items():
    assert (cells/'stands'/(profile+'.jpg')).is_file()
    assert set(setup['models'])=={task.split('.')[0] for task in workflows}
    for side,(arm,hand) in setup['robots'].items():
        if arm in ('yam7','rm75'):parts.add(f'hardware/{arm}_{hand}_{side}')
        elif arm=='panda' and hand!='panda' and side=='right':parts.add(f'hardware/{hand}_right')
    for asset,t in setup['models'].items():
        path='models/'+t['model']+'.xml'
        if t.get('compressed'):
            model=ET.fromstring(gzip.decompress(bundled_file(cells,path+'.gz').read_bytes()))
        else:
            model=ET.parse(bundled_file(cells,path))
        assert model.find(".//*[@file]") is None
        check_wrists(t['model'],model,setup['robots'],t['furniture']['overhead'])
        if asset=='bench':assert model.find(".//body[@name='stand']") is None
        if profile in bridges:
            assert t['furniture']['head']
            assert {'head','left_wrist_cam','right_wrist_cam'}<={c.get('name') for c in model.iter('camera')}
            assert float(model.find(".//camera[@name='head']").get('fovy'))==42.5
            assert model.find(".//geom[@name='head_d415_body']").get('contype')=='2'
        assert set(t['allowed'])<={g.get('name') for g in model.iter('geom')}
        for item in t['furniture']['items']:
            assert model.find(f"worldbody/body[@name='{item['body']}']") is not None
            parts.add(item['file'])
for name in parts:
    assert bundled_file(cells,name+'.glb').read_bytes()[:4]==b'glTF'
    assert json.loads(bundled_file(cells,name+'.json').read_text())['shapes']
assert (cells/'hardware/yam7.LICENSE').is_file()
assert (cells/'hardware/rm75.LICENSE').is_file()
assert json.loads((cells/'stands/flexure.json').read_text())['shapes']
assert {name for name,side in wrists}==sensors.keys()
print(f'{len(wrists)} wrist cameras verified in {len(sensors)} assembled robot models.')

# A selected still can drive the live bench to its capture time. Check
# the recording, camera and mesh dependencies together before publishing.
fab = ROOT/'fabrication'
benches = json.loads((fab/'views.json').read_text())
bench_task_count = sum(len(b['tasks']) for b in benches.values())
assert len(benches) == 15 and bench_task_count == 38
assert {'mla', 'etcher_2', 'sink_1', 'sink_2', 'multi_hotplate'} <= benches.keys()
for key, bench in benches.items():
    folder = fab/'assets'/key
    meta = json.loads((folder/'meta.json').read_text())
    data = (folder/'model.glb').read_bytes()
    assert len(data) == bench['size_bytes'] == meta['size_bytes']
    gltf = json.loads(data[20:20 + struct.unpack_from('<I', data, 12)[0]])
    for image in gltf.get('images', []):
        if 'uri' in image:
            tex = (folder/image['uri']).resolve()
            assert tex.is_relative_to(fab/'assets') and tex.is_file(), tex
    assert meta['tasks'] == bench['tasks'] and meta['gzip']
    if 'microscope' in meta:
        bundled_file(folder,'focus.png')
    ET.parse(folder/'physics.xml')
    bundled_file(fab,'robot/robotics/workcells/models/stand-yam7-sharpa-'+key+'.xml.gz')
    ends = {}
    for task in bench['tasks']:
        tid = task['id']
        rec = json.loads(gzip.decompress(bundled_file(folder,'tasks/'+tid+'.json.gz').read_bytes()))
        assert rec['task'] == tid and rec['native']['success']
        ends[tid] = rec['init']['time'] + len(rec['actions']) * rec['dt']
    cameras = {v['name'] for v in bench['views']}
    assert {'overview',bench['hero']} <= bench['images'].keys()
    for name, pose in bench['images'].items():
        assert pose['view'] in cameras, (key,name)
        if 'task' in pose:
            assert 0 <= pose['time_s'] <= ends[pose['task']] + .001, (key,name)
        for size in ('stills','thumbs'):
            bundled_file(folder,size+'/'+name+'.jpg')
print('Fabrication:', bench_task_count, 'tasks,', sum(len(b['images']) for b in benches.values()), 'rendered views.')

for path in ROOT.rglob('*'):
    if path.is_file() and '.git' not in path.parts:
        assert path.stat().st_size < 100*1024*1024, path
print(f'Complete static bundle: {len(task_ids)} instrument tasks, {len(ids)} single, {len(dual)} dual and {len(stands)} floor setups.')
