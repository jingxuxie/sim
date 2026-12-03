import {BrowserRuntime} from './runtime.js?v=stand1';
import * as stands from './stand-panel.js?v=force1';
export {stands};
const $=id=>document.getElementById(id);
const sensorFilesRE=/^(stands\.json|starts\.json\.gz|models\/|sensors|hardware\/(yam|.*sharpa.*\.json)|overhead|stands\/(duo-head|bridge-head)|.*\.jpg$)/;
const pocketFiles=/^(contact\.json|models\/.*afm\.xml(?:\.gz)?)$/;
const shoulderFiles=/^(models\/stand-yam7-|hardware\/yam7_.*\.json$)/;
export const path=name=>'./robotics/workcells/'+name+(name==='panda-lab.tar.gz'?'?v=tracking1':pocketFiles.test(name)?'?v=afm83':shoulderFiles.test(name)?'?v=d415c':
  sensorFilesRE.test(name)?'?v=d415a':'?v=live2');
const modelKey=t=>t.model||((t.primary?'dual-':'')+t.asset);
function robotAsset(t,side){
  const [arm,hand]=t.robots?.[side]||['panda','panda'];
  if(arm==='yam7'||arm==='rm75')return 'hardware/'+arm+'_'+hand+'_'+side;
  if(arm!=='panda')return 'hardware/'+arm;
  return hand==='panda'?'arm':'hardware/'+hand+(side==='right'?'_right':'');
}
const hardware=t=>({'hardware/ur5e':'UR5e','hardware/yam':'YAM',
  'hardware/wuji':'Panda + Wuji','hardware/sharpa':'Panda + Sharpa'}[robotAsset(t,'left')]||'Panda');
const controlView=t=>t.score.condition==='lift'?'nikon-tweezers':t.asset;
export const stem=t=>t.primary?t.id:controlView(t);
export async function gallery(instruments,open,dual=false,floor=false){
  const intro=document.querySelector('.intro');
  intro.querySelector('h1').textContent=dual?'Dual-arm workcells':'Single-arm workcells';
  intro.querySelector('.eyebrow').textContent=dual?'PANDA · UR5e · YAM · WUJI · SHARPA':'FRANKA PANDA · CONTACT TASKS';
  intro.querySelector('h1 + p').textContent=dual?'Operate two arms. Inspect the bench from overhead or follow either wrist.':
    'Operate a seven-joint arm and parallel gripper on six optical benches.';
  if(dual&&!floor){
    const link=document.createElement('a');
    link.href='?mode=stand';
    link.textContent='Explore LingBot-Touch style stands and the YAM-7 Duo →';
    intro.querySelector('h1 + p').append(document.createElement('br'),link);
  }
  intro.querySelector('.side-note').innerHTML='<a href="https://github.com/jingxuxie/sim/tree/main/robotics/workcells#readme">Agent guide ↗</a><br><a href="'+path('panda-lab.tar.gz')+'">Python benchmark ↓</a><br><a href="'+path(dual?'dual-examples.zip':'examples.zip')+'">Recorded episodes ↓</a>';
  if(floor)intro.querySelector('.side-note a:last-child').remove();
  const data=await fetch(path(floor?'stands.json':dual?'dual.json':'tasks.json'),{signal:AbortSignal.timeout(15000)});
  if(!data.ok)throw Error('Robot tasks unavailable (HTTP '+data.status+')');
  const tasks=await data.json();
  if(floor)return stands.gallery(tasks,[await stands.openBench(path),...instruments],open,path);
  const cells=[],paired=[];
  $('cards').replaceChildren();
  for(const item of instruments){
    const list=tasks.filter(s=>s.asset===item.id).map(t=>({...t,
      demo:!dual||(!t.hardware&&t.companion?.score) ? path(stem(t)+'.mp4') : null}));
    for(const t of list){
      const url=path(stem(t)+'.jpg');
      const cell={...item,robot:t,tasks:list.filter(u=>u.model===t.model),preview:url,render:url,render_views:[],demo:null};
      cells.push(cell);
      const card=document.createElement('a');
      card.className='card';card.dataset.robot=t.id;card.href='?task='+t.id;
      card.innerHTML='<img loading="lazy" width="600" height="480" alt=""><div class="caption"><div class="tag"></div><h2></h2><p></p></div>';
      card.querySelector('img').src=t.hardware?.left?path(robotAsset(t,'left')+'-contact.jpg'):url;
      card.querySelector('.tag').textContent=item.title;
      if(dual)card.querySelector('.tag').textContent+=' · '+hardware(t)+' · '+(t.companion.score?'Both arms':t.primary+' arm');
      card.querySelector('h2').textContent=t.goal;
      card.querySelector('p').textContent='Run live · '+t.seconds+' s';
      card.onclick=e=>{if(!e.ctrlKey&&!e.metaKey){e.preventDefault();open({...cell});}};
      const entry=document.createElement('article'),demo=document.createElement('a');
      entry.className='robot-card';
      demo.href=t.demo;demo.textContent='Watch video ↗';demo.target='_blank';demo.rel='noopener';
      demo.setAttribute('aria-label','Watch video: '+t.title);
      entry.append(card);if(t.demo)entry.append(demo);
      if(dual&&t.companion.score)paired.push(entry);
      else $('cards').append(entry);
    }
  }
  $('cards').prepend(...paired);
  return cells;
}

function sides(t){
  return t.primary?['left','right'].map(k=>[k,k===t.primary?t:t.companion]):[['robot',t]];
}
const named=(name,side)=>side+'_'+name.replace(/^robot_/,'');
let sensorFiles;
let starts;
export async function startingPose(t){
  // Optional, display-only nominal pose. Controls, scoring and seeded resets
  // always use the worker's state, never this cached set of transforms.
  try{
    starts??=fetch(path('starts.json.gz')).then(async res=>{
      const bytes=await res.arrayBuffer();
      if(new Uint8Array(bytes)[0]!==31)return JSON.parse(new TextDecoder().decode(bytes));
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).json();
    });
    return (await starts)[t.furniture?t.model:t.id];
  }catch{starts=null;return null;}
}
async function wrists(spec){
  if(!sensorFiles){
    const res=await fetch(path('sensors.json'),{signal:AbortSignal.timeout(15000)});
    if(!res.ok)throw Error('Could not load wrist camera mounts');
    sensorFiles=await res.json();
  }
  return Object.entries(sensorFiles[modelKey(spec)]);
}
async function assetMap(spec,read,also=[]){
  const names=new Set([...also,...sides(spec).map(([side])=>robotAsset(spec,side))]);
  // The Duo's oblique overhead module is part of its shared chest.
  if(!spec.furniture?.overhead?.pos)names.add('overhead');
  return Object.fromEntries(await Promise.all(Array.from(names,async name=>[name,await read(name)])));
}
export async function robotMeshes(loader,spec){
  const furniture=spec.furniture?.items||[{file:'table',body:'worktable'}];
  const read=n=>loader.loadAsync(path(n+'.glb'));
  const [meshes,modules]=await Promise.all([
    assetMap(spec,read,furniture.map(item=>item.file)),
    wrists(spec).then(async cameras=>{
      const files=[...new Set(cameras.map(([,file])=>file))];
      const models=await Promise.all(files.map(read));
      return cameras.map(([side,file])=>[side,models[files.indexOf(file)].scene]);
    })
  ]);
  return {furniture,meshes,modules};
}

export function addRobot(gltf,spec,{furniture,meshes,modules}){
  for(const [side,t] of sides(spec)){
    const clone=meshes[robotAsset(spec,side)].scene.clone();
    clone.traverse(n=>{n.name=named(n.name,side)});
    const riser=clone.getObjectByName(side+'_riser');
    if(!spec.furniture){
      const scale=(t.base[2]+.001)/.020;
      riser.position.y*=scale;riser.scale.y*=scale;
    }
    gltf.scene.add(clone);
  }
  for(const [side,model] of modules){
    const housing=model.clone();
    housing.name=side+'_wrist_camera'; // updated from the measured MuJoCo body
    gltf.scene.add(housing);
  }
  if(meshes.overhead){
    meshes.overhead.scene.name='overhead_mount';
    gltf.scene.add(meshes.overhead.scene);
  }
  for(const item of furniture){
    const object=meshes[item.file].scene.clone();
    object.name=item.body;
    if(item.scale&&item.scale!==1)for(const child of object.children){
      child.position.y*=item.scale;child.scale.y*=item.scale;
    }
    gltf.scene.add(object);
  }
}

export async function contacts(data,spec){
  const cameras=await wrists(spec);
  const overlays=await assetMap(spec,async key=>{
    const res=await fetch(path((key==='arm'?'contact':key)+'.json'),{signal:AbortSignal.timeout(15000)});
    if(!res.ok)throw Error('Could not load robot contacts');
    return res.json();
  },['arm',...cameras.map(([,file])=>file),
    ...(spec.furniture?['stands/flexure',...spec.furniture.items.map(i=>i.file)]:[])]);
  const robot=overlays.arm;
  const extra=[...robot.shapes.filter(g=>spec.furniture?g.name==='lab_floor':!g.body.startsWith('robot_')),
    ...(robot.overrides[spec.asset]||[]),...(overlays['stands/flexure']?.shapes||[]),...(overlays.overhead?.shapes||[])];
  Object.assign(data.bodies,overlays.overhead?.bodies);
  for(const item of spec.furniture?.items||[]){
    for(const g of overlays[item.file].shapes){
      const pos=[...g.pos],size=[...g.size];
      pos[2]*=item.scale;size[2]*=item.scale;
      extra.push({...g,body:item.body,name:item.prefix+g.name,pos,size});
    }
  }
  for(const [side,t] of sides(spec)){
    const arm=overlays[robotAsset(spec,side)];
    for(const g of arm.shapes.filter(g=>g.body!=='world')){
      const shape={...g,name:named(g.name,side),body:named(g.body,side)};
      if(!spec.furniture&&shape.name===side+'_riser'){
        const h=(t.base[2]+.001)/2;
        // Only the pedestal height varies. Keep the CAD footprint and
        // flange offset from this arm's own contact model.
        shape.size=[g.size[0],g.size[1],h];shape.pos=[g.pos[0],g.pos[1],-h];
      }
      extra.push(shape);
    }
    for(const [key,v] of Object.entries(arm.bodies||{}))data.bodies[named(key,side)]=v;
  }
  for(const [side,file] of cameras){
    const body=side+'_wrist_camera',sensor=overlays[file];
    data.bodies[body]=sensor.bodies.wrist_camera;
    for(const g of sensor.shapes)extra.push({...g,name:side+'_'+g.name,body});
  }
  const replace=new Set(extra.map(g=>g.name));
  data.shapes=data.shapes.filter(g=>!replace.has(g.name)).concat(extra);
}

// All numbers below use the MuJoCo axes. Apply the same Z-up→Y-up transform
// as for the pose nodes. Frame the task rather than the table legs.
const views={
  nikon:[[.299,-.212,.309],[-.57,-1,.34],2.35],
  'nikon-tweezers':[[.257,-.252,.315],[-.87,-1,.46],2.50],
  zeiss:[[.341,-.18,.289],[-.45,-1,.31],2.35],
  transfer:[[-.08,-.098,.21],[.71,-1,.49],2.35],
  probe:[[-.054,-.102,.237],[.73,-1,.44],2.35],
  bonder:[[.194,-.232,.24],[-1,-.60,.37],2.45],
  afm:[[.241,-.231,.22],[-.29,-1,.55],2.5],
};
const closeups={
  'nikon-tweezers':[[0,-.299,.055],[.26,-.165,.19]],
  transfer:[[-.219,-.022,.052],[-.48,-.13,.095]],
  bonder:[[.205,-.191,.08],[.46,-.45,.155]]
};
const pairAngles={
  nikon:[.09,-1,.77],'nikon-tweezers':[-.42,-1,.81],zeiss:[-.38,-1,.63],
  afm:[-.21,-1,.57],transfer:[.43,-1,.74],bonder:[-.25,-1,.62],probe:[.74,.58,.72],
};
export function frame(spec,detail,THREE,camera,orbit,state){
  if(spec.furniture)return stands.frame(spec,detail,THREE,camera,orbit,state);
  const key=controlView(spec),vec=([x,y,z])=>new THREE.Vector3(x,z,-y);
  const arm=spec.robots?.left[0];
  const anglePair=arm==='ur5e'?[-.89,.65,.62]:arm==='yam'?[.83,.68,.84]:pairAngles[key];
  const wide=spec.primary?[[0,-.3,.28],anglePair,2.95]:views[key];
  let close=closeups[key]||[spec.camera.target,spec.camera.position];
  const chosen=$('arm-side')?.value;
  if(chosen&&chosen!==spec.primary){
    close=!spec.companion.score?[state.sites[chosen+'_tcp'],[chosen==='left'?-1:1,-.32,.16],.62]:
      key==='probe'?[[.18,-.02,.27],[.48,-.2,.37]]:
      spec.hardware?.left?[[-.038,-.228,.249],[.335,-.29,.262]]:
        [[-.033,-.16,.273],[-.16,-.208,.219]];
  }
  const [target,angle,r]=detail==='table'?[[0,-.22,-.06],wide[1],5.4]:detail?close:wide;
  const c=vec(target),offset=r?vec(angle).normalize().multiplyScalar(r):vec(angle).sub(c);
  orbit.maxDistance=10;
  orbit.target.copy(c);camera.position.copy(c).addScaledVector(offset,Math.max(1,1/camera.aspect));
  orbit.update();
}
export function preparePanel(showTable,dual,floor){
  $('back').textContent='Robot tasks';
  $('overview').textContent='Arm & instrument';$('detail').textContent='Gripper close-up';
  $('detail-still').hidden=true;
  const table=document.createElement('button');table.id='whole-table';
  table.textContent='Full bench';table.onclick=showTable;$('overview').before(table);
  document.querySelector('aside > .eyebrow').textContent='FRANKA PANDA · PARALLEL GRIPPER';
  document.querySelector('aside > h2').textContent='Operate the robot';
  $('confirm-focus').nextElementSibling.id='robot-description';
  $('events').parentElement.hidden=true;
  $('events').parentElement.previousElementSibling.querySelector('p').textContent=
    'The tabletop is 1.80 × 1.42 m. Robot dimensions follow the source models; instrument dimensions are estimates from photos. Orange outlines show MuJoCo contact surfaces. Use the finger pads on the specified control. Other robot contact ends the trial. On the transfer chuck, vent before lifting a sealed chip. The blue vacuum hose responds to touch.';
  $('run').textContent='Run robot';$('manual').textContent='Start manual';
  const quality=document.querySelector('.render-quality'),lighting=document.createElement('details');
  lighting.className='robot-lighting';lighting.innerHTML='<summary>Lighting and speed</summary>';
  quality.before(lighting);lighting.append(quality);
  const telemetry=document.createElement('details');
  telemetry.innerHTML='<summary>Measurements</summary>';telemetry.open=true;
  $('metrics').before(telemetry);telemetry.append($('metrics'));
  const practice=document.createElement('label');practice.className='practice-toggle';
  practice.innerHTML='<input id="practice-arm" type="checkbox" checked> Untimed manual practice';
  document.querySelector('.actions').before(practice);
  const info=document.createElement('div');info.id='robot-phase';info.hidden=true;
  document.querySelector('.viewport').append(info);
  const inset=document.createElement('img');
  inset.id='robot-image';inset.hidden=true;inset.alt='Through the microscope';
  info.after(inset);
  const show=document.createElement('label');show.className='practice-toggle';
  show.innerHTML='<input id="show-robot-image" type="checkbox" checked> Show inset on 3D view';
  show.onchange=()=>{inset.hidden=!$('show-robot-image').checked||!inset.src;};
  $('specimen-image').before(show);
  $('controls').closest('details').querySelector('summary').textContent='Arm and gripper controls';
  const files=document.createElement('p');
  files.innerHTML='<a href="'+path('panda-lab.tar.gz')+'">Python benchmark ↓</a> · '+(floor?
    '<a href="https://github.com/jingxuxie/sim/tree/main/robotics/workcells#readme">Agent guide ↗</a>':
    '<a href="'+path(dual?'dual-examples.zip':'examples.zip')+'">Episodes ↓</a>');
  document.querySelector('aside').append(files);
}
export function identify(spec){
  if(spec.workflow)return stands.identify(spec);
  if(!spec.primary)return;
  const model=hardware(spec);
  const mixed=spec.hardware?.left;
  document.querySelector('aside > .eyebrow').textContent=mixed?
    'DUAL PANDA · '+spec.robots.left[1].toUpperCase()+' LEFT HAND':
    'DUAL '+model+' · '+(model==='YAM'?'LINEAR 4310':'PANDA GRIPPERS');
  $('detail').textContent=mixed?'Hand close-up':'Gripper close-up';
  $('overview').textContent='Arms & instrument';
  $('arm-side').value=spec.primary;
  if(!spec.companion.score)$('robot-description').textContent+=' The reference uses the '+spec.primary+' arm.';
}
export function readouts(s,spec,status){
  if(spec.workflow)return stands.readouts(s,spec,status);
  const scored=spec.companion?.score;
  const chosen=scored?$('arm-side').value:spec.primary;
  const other=chosen==='left'?'right':'left';
  const active=chosen===spec.primary?spec:spec.companion;
  const m=scored?s.arms[chosen].metrics:s.metrics,a=active.score;
  const um=x=>(x*1e6).toFixed(1)+' µm',mm=x=>(x*1e3).toFixed(2)+' mm';
  const units=Math.abs(a.delta)<.001?um:mm;
  const dex=spec.hardware?.[chosen]?.parallel===false;
  const grip=(dex?['None','Thumb','Fingers','Thumb + fingers']:['None','Left pad','Right pad','Both pads'])[m.contact];
  const rows=[['Travel / target',units(m.delta)+' / '+units(a.delta)],
    ['Under load',units(m.contact_travel)],
    ['Target contact',grip],
    [dex?'Thumb / fingers':'Left / right pad',m.loads.map(x=>x.toFixed(2)).join(' / ')+' N'],
    ['Peak / limit',m.peak_force_N.toFixed(2)+' / '+a.max_force+' N']];
  if(m.wedge_error_m!=null)rows.push(['Wedge to A',um(m.wedge_error_m)],['Clearance',um(m.gap_m)]);
  if(m.registration_error_m!=null)rows.push(['Arrow offset',um(m.registration_error_m)],
    ['Vacuum',m.vacuum_sealed?'Sealed':s.q.vacuum_angle>1.3?'No seal':'Vented'],
    ['Downward suction',(1000*s.extra.suction_N).toFixed(1)+' mN']);
  if(scored){
    const b=s.arms[other].metrics,target=(active===spec?spec.companion:spec).score;
    rows[0][0]=chosen+' travel / goal';
    rows.splice(1,0,[other+' travel / goal',units(b.delta)+' / '+units(target.delta)]);
    if(spec.concurrent_s)rows.splice(2,0,['Grasp overlap',m.concurrent_s.toFixed(2)+' s']);
    rows[rows.length-1]=['Peak left / right',s.arms.left.metrics.peak_force_N.toFixed(2)+' / '+s.arms.right.metrics.peak_force_N.toFixed(2)+' N'];
  }
  if(a.condition==='measure')rows.push(['Resistance',m.resistance_ohm?'1 kΩ':'Open circuit']);
  if(spec.score.condition==='image')rows.push(['5× star at camera',s.metrics.condition?'Accepted':'Waiting']);
  if(m.tip_height_m!=null)rows.push(['Lower tip',mm(m.tip_height_m)]);
  if(a.withdraw)rows.push(['Retreat / minimum',mm(m.withdraw_m)+' / '+mm(a.withdraw)]);
  rows.push(['Hold / required',m.hold_s.toFixed(2)+' / '+(a.hold_s||.3)+' s']);
  const badge=$('robot-phase');badge.hidden=!s.time;
  badge.dataset.outcome=s.success?'success':s.failure?'failure':'';
  badge.textContent=status+' · '+(chosen?chosen+' ':'')+units(m.delta)+(m.contact?' · '+grip+' · '+Math.max(...m.loads).toFixed(1)+' N':'');
  return rows;
}
export class RobotRuntime extends BrowserRuntime {
  open(item){
    this.close();
    const worker=this.worker=new Worker(new URL('./robot-worker.js?v=tracking1',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
      if(this.worker!==worker)return;
      if(data.type==='state'){
        if(data.live)worker.postMessage({op:'displayReady'});
        this.onState(data.state);
      }
      if(data.type==='status')this.onStatus(data.message);
      if(data.type==='fatal')this.onError(data.message);
      const p=this.pending.get(data.id);
      if(data.type==='reply'&&p){
        clearTimeout(p.timer);this.pending.delete(data.id);
        if(data.error)p.reject(Error(data.error));else p.resolve(data.result);
      }
    };
    worker.onerror=e=>{this.close(e.message);this.onError(e.message);};
    const name=modelKey(item.robot);
    return this.request('init',{asset:item.id,physics:path('models/'+name+(item.robot.compressed?'.xml.gz':'.xml')),
      metadata:item.metadata,tasks:item.tasks,task:item.robot.id,seed:item.seed||0,
      practice:!item.robot.force_only&&$('practice-arm')?.checked});
  }
}
