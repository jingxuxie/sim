import {BrowserRuntime} from './runtime.js?v=bench9';
const $=id=>document.getElementById(id);
export const path=name=>'./robotics/workcells/'+name+'?v=panda1';
export const stem=t=>t.score.condition==='lift'?'nikon-tweezers':t.asset;
export async function gallery(instruments,open){
  const intro=document.querySelector('.intro');
  intro.querySelector('h1').textContent='Robot workcells';
  intro.querySelector('.eyebrow').textContent='FRANKA PANDA · CONTACT TASKS';
  intro.querySelector('h1 + p').textContent='Operate a seven-joint arm and parallel gripper on six optical benches.';
  intro.querySelector('.side-note').innerHTML='<a href="'+path('panda-lab.tar.gz')+'">Python benchmark ↓</a><br><a href="'+path('examples.zip')+'">Recorded episodes ↓</a>';
  const data=await fetch(path('tasks.json'),{signal:AbortSignal.timeout(15000)});
  if(!data.ok)throw Error('Robot tasks unavailable (HTTP '+data.status+')');
  const tasks=await data.json();
  const cells=[];
  $('cards').replaceChildren();
  for(const item of instruments){
    const list=tasks.filter(s=>s.asset===item.id).map(t=>({...t,demo:path(stem(t)+'.mp4')}));
    for(const t of list){
      const url=path(stem(t)+'.jpg');
      const cell={...item,robot:t,tasks:list,preview:url,render:url,render_views:[]};
      cells.push(cell);
      const card=document.createElement('a');
      card.className='card';card.dataset.robot=t.id;card.href='?task='+t.id;
      card.innerHTML='<img loading="lazy" width="600" height="480" alt=""><div class="caption"><div class="tag"></div><h2></h2><p></p></div>';
      card.querySelector('img').src=url;
      card.querySelector('.tag').textContent=item.title;
      card.querySelector('h2').textContent=t.goal;
      card.querySelector('p').textContent='Run live · '+t.seconds+' s';
      card.onclick=e=>{if(!e.ctrlKey&&!e.metaKey){e.preventDefault();open({...cell});}};
      const entry=document.createElement('article'),demo=document.createElement('a');
      entry.className='robot-card';
      demo.href=t.demo;demo.textContent='Watch video ↗';demo.target='_blank';demo.rel='noopener';
      demo.setAttribute('aria-label','Watch video: '+t.title);
      entry.append(card,demo);$('cards').append(entry);
    }
  }
  return cells;
}

export async function addRobot(gltf,loader,spec){
  const [arm,table]=await Promise.all(['arm','table'].map(n=>loader.loadAsync(path(n+'.glb'))));
  const riser=arm.scene.getObjectByName('robot_riser');
  const scale=(spec.base[2]+.001)/.020;
  riser.position.y*=scale;riser.scale.y*=scale;
  table.scene.name='worktable';
  gltf.scene.add(arm.scene,table.scene);
}

export async function contacts(data,spec){
  const res=await fetch(path('contact.json'),{signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('Could not load robot contacts');
  const robot=await res.json();
  const extra=[...robot.shapes,...(robot.overrides[spec.asset]||[])];
  const riser=extra.find(g=>g.name==='robot_riser');
  riser.size[2]=(spec.base[2]+.001)/2;riser.pos[2]=-riser.size[2];
  const replace=new Set(extra.map(g=>g.name));
  data.shapes=data.shapes.filter(g=>!replace.has(g.name)).concat(extra);
  Object.assign(data.bodies,robot.bodies);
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
export function frame(spec,detail,THREE,camera,orbit){
  const key=stem(spec),vec=([x,y,z])=>new THREE.Vector3(x,z,-y);
  const [target,angle,r]=detail==='table'?[[0,-.22,-.06],views[key][1],5.4]:
    detail?(closeups[key]||[spec.camera.target,spec.camera.position]):views[key];
  const c=vec(target),offset=r?vec(angle).normalize().multiplyScalar(r):vec(angle).sub(c);
  orbit.maxDistance=10;
  orbit.target.copy(c);camera.position.copy(c).addScaledVector(offset,Math.max(1,1/camera.aspect));
  orbit.update();
}
export function preparePanel(showTable){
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
    'Only arm motors and fingers receive commands. Orange outlines show collision shapes. Both pads must move the target. Other robot contact ends the trial. The blue transfer hose is physical; other cables are visual.';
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
  files.innerHTML='<a href="'+path('panda-lab.tar.gz')+'">Python benchmark ↓</a> · <a href="'+path('examples.zip')+'">Episodes ↓</a>';
  document.querySelector('aside').append(files);
}
export function readouts(s,spec,status){
  const m=s.metrics,a=spec.score;
  const um=x=>(x*1e6).toFixed(1)+' µm',mm=x=>(x*1e3).toFixed(2)+' mm';
  const units=Math.abs(a.delta)<.001?um:mm;
  const grip=['Open','Left pad','Right pad','Both pads'][m.contact];
  const rows=[['Travel / target',units(m.delta)+' / '+units(a.delta)],
    ['While gripping',units(m.contact_travel)],
    ['Target contact',grip],
    ['Left / right load',m.loads.map(x=>x.toFixed(2)).join(' / ')+' N'],
    ['Peak / limit',m.peak_force_N.toFixed(2)+' / '+a.max_force+' N']];
  if(m.wedge_error_m!=null)rows.push(['Wedge to A',um(m.wedge_error_m)],['Clearance',um(m.gap_m)]);
  if(m.registration_error_m!=null)rows.push(['Arrow offset',um(m.registration_error_m)],['Suction',m.vacuum_sealed?'Sealed':'Off']);
  if(a.condition==='measure')rows.push(['Resistance',m.resistance_ohm?'1 kΩ':'Open circuit']);
  if(a.condition==='image')rows.push(['5× star at camera',m.condition?'Accepted':'Waiting']);
  if(m.tip_height_m!=null)rows.push(['Lower tip',mm(m.tip_height_m)]);
  if(a.withdraw)rows.push(['Retreat / minimum',mm(m.withdraw_m)+' / '+mm(a.withdraw)]);
  rows.push(['Hold / required',m.hold_s.toFixed(2)+' / '+(a.hold_s||.3)+' s']);
  const badge=$('robot-phase');badge.hidden=!s.time;
  badge.dataset.outcome=s.success?'success':s.failure?'failure':'';
  badge.textContent=status+' · '+units(m.delta)+(m.contact?' · '+grip+' · '+Math.max(...m.loads).toFixed(1)+' N':'');
  return rows;
}
export class RobotRuntime extends BrowserRuntime {
  open(item){
    this.close();
    const worker=this.worker=new Worker(new URL('./robot-worker.js?v=panda1',import.meta.url),{type:'module'});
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
    return this.request('init',{asset:item.id,physics:path('models/'+item.id+'.xml'),
      metadata:item.metadata,tasks:item.tasks,task:item.robot.id,seed:item.seed||0,practice:$('practice-arm')?.checked});
  }
}
