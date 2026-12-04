// Floor setups share the instrument graders, with a separate open chip bench.
import {instrumentReadouts} from './instrument-controls.js?v=bench9';
const $=id=>document.getElementById(id);
const labels={
  'bridge-rm75':'RealMan RM75-B · Sharpa Wave',
  'bridge-sharpa':'Franka Panda · Sharpa Wave',
  'bridge-wuji':'Franka Panda · Wuji hands',
  'bridge-ur5e':'UR5e · Panda grippers',
  'bridge-panda':'Franka Panda · Parallel grippers',
  'bridge-yam':'YAM · Linear grippers',
  yam7:'YAM-7 Duo · Linear grippers',
  'yam7-wuji':'YAM-7 Duo · Wuji hands',
  'yam7-sharpa':'YAM-7 Duo · Sharpa Wave hands',
  panda:'Franka Panda · Parallel grippers'
};
const mount=t=>t.furniture.head?'Tilted shoulder mounts · Camera mast':
  t.profile==='panda'?'Two independent floor posts':'Shared chest on a floor stand';
const defaults={bench:'pick',nikon:'pick',transfer:'load',probe:'touch',zeiss:'prepare_slide',afm:'access',bonder:'align'};
const crossbar=p=>p.startsWith('bridge-');
const group=p=>crossbar(p)?'Shared crossbar':p==='panda'?'Separate posts':'YAM-7 Duo';

export async function openBench(path){
  const metadata=path('stands/pickup.json');
  const res=await fetch(metadata,{signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('Open bench unavailable (HTTP '+res.status+')');
  const {task}=await res.json();
  return {id:'bench',title:'Open bench',tasks:[task],metadata,
    glb:path('stands/pickup.glb'),collision:path('stands/pickup-contact.json')};
}

export function workflows(config,profile,item){
  const model=config.models[item.id],force_only=item.id==='afm';
  return item.tasks.map(t=>({...model,hardware:config.hardware,robots:config.robots,point:config.point,
    id:'stand.'+profile+'.'+t.id,workflow:t.id,title:t.title,asset:item.id,
    force_only,seconds:force_only?null:20*t.seconds,chip_task:t.chip_task,exposures:t.exposures,requires_finish:t.requires_finish,
    description:t.id==='nikon.pick'?'Use the tweezers to lift the chip more than 12 mm from the bench.':
      (t.description||t.title)+(force_only?' All contacts are allowed. A load over 35 N on any one robot part stops the attempt. Reset to retry.':'')}));
}

export function gallery(configs,instruments,open,path){
  const intro=document.querySelector('.intro'),cards=$('cards'),cells=[];
  intro.querySelector('.eyebrow').textContent='TWO ARMS · FLOOR MOUNTS';
  intro.querySelector('h1').textContent='Floor stands';
  intro.querySelector('h1 + p').textContent='Choose a setup, then use the Workbench menu to switch between a chip and tweezers on an open table and six lab instruments.';
  const fabrication=document.createElement('a');
  fabrication.href='./fabrication/robot/';
  fabrication.textContent='Open the ten fabrication and electronics stations with YAM-7 Duo arms →';
  intro.querySelector('h1 + p').append(document.createElement('br'),fabrication);
  cards.className='floor-gallery';
  cards.replaceChildren();
  const makeGroup=(title,description,cls)=>{
    const heading=document.createElement('h2'), info=document.createElement('p'),row=document.createElement('div');
    heading.textContent=title;info.textContent=description;row.className='cards '+cls;
    cards.append(heading,info,row);return row;
  };
  const shared=makeGroup('LingBot-Touch style · shared crossbar',
    'Two arms tilt outward from a single floor post. A camera above the shoulders looks down between the hands.','crossbar-cards');
  const other=makeGroup('Side mounts and independent posts',
    'The YAM-7 arms share a narrow chest. The Panda arms sit on separate floor posts.','floor-cards');
  for(const profile of Object.keys(labels).filter(p=>p in configs)){
    const config=configs[profile],bridge=crossbar(profile),start=bridge?'bench':'nikon';
    const preview=path('stands/'+profile+'.jpg');
    for(const item of instruments.filter(i=>i.id in config.models)){
      const tasks=workflows(config,profile,item);
      for(const robot of tasks)cells.push({...item,tasks,robot,demo:null,render_views:[],
        preview:item.id===start||item.id==='bench'?preview:item.preview,render:preview});
    }
    const first=cells.find(c=>c.robot.profile===profile&&c.robot.workflow===start+'.pick');
    const card=document.createElement('a');
    card.className='card';card.dataset.robot=first.robot.id;card.href='?task='+first.robot.id;
    card.innerHTML='<img width="600" height="480" alt=""><div class="caption"><div class="tag"></div><h2></h2><p></p></div>';
    card.querySelector('img').src=preview;
    card.querySelector('img').alt='Two '+labels[profile].replace(' · ',' arms with ')+' outside the table';
    card.querySelector('.tag').textContent=bridge?'Open bench':mount(first.robot);
    card.querySelector('h2').textContent=labels[profile];
    const h=config.hardware.left;
    card.querySelector('p').textContent=h.arm_joints.length+' joints per arm · '+
      (h.parallel?(config.robots.left[1]==='yam'?'95':'80')+' mm jaw opening':h.hand_joints.length+' joints per hand');
    card.onclick=e=>{if(!e.ctrlKey&&!e.metaKey){e.preventDefault();open({...first});}};
    (bridge?shared:other).append(card);
  }
  return cells;
}

export function prepare(cells,change,inspect,send){
  const options=document.createElement('div');
  options.className='stand-options';
  options.innerHTML='<label for="stand-profile">Arms and hands</label><select id="stand-profile"></select>'+
    '<label for="stand-instrument">Workbench</label><select id="stand-instrument"></select>';
  document.querySelector('[for=task]').before(options);
  const byId=new Map(cells.map(c=>[c.id,c]));
  for(const c of byId.values())$('stand-instrument').add(new Option(c.title,c.id));
  const groups=new Map();
  for(const p of new Set(cells.map(c=>c.robot.profile))){
    const key=group(p);
    if(!groups.has(key)){
      const section=document.createElement('optgroup');section.label=key;
      $('stand-profile').append(section);groups.set(key,section);
    }
    groups.get(key).append(new Option(labels[p],p));
  }
  options.onchange=()=>{
    const profile=$('stand-profile').value, id=$('stand-instrument').value;
    const previous=cells.find(c=>c.robot.id===$('task').value);
    const name=id===previous?.id?previous.robot.workflow:id+'.'+defaults[id];
    change(cells.find(c=>c.robot.profile===profile&&c.robot.workflow===name));
  };
  const chip=document.createElement('button');
  chip.id='inspect-chip';chip.textContent='Chip & edge';chip.onclick=inspect;
  $('detail').after(chip);
  $('still').hidden=$('full-render').hidden=$('run').hidden=true;
  $('back').textContent='Floor stands';
  $('whole-table').textContent='Full setup';
  $('overview').textContent='Arms & bench';
  $('detail').textContent='Hand close-up';
  const capture=document.createElement('button');
  capture.id='robot-expose';capture.textContent='Submit exposure';
  capture.onclick=()=>send('capture');
  $('confirm-focus').after(capture);
  const help=document.createElement('details');
  help.innerHTML='<summary>How to grip the chip</summary><p>The spring tips rest about 7.3 mm apart. Spread them past 10.5 mm to grip the two sides of the 10 mm chip.</p>'+
    '<p>Alternatively, push with a tweezer tip until 0.5–4 mm of chip overhangs the bench. Keep its center supported. When Chip overhang reads “ready,” turn the tweezers sideways and pinch the exposed rim from above and below. Grip within 1.5 mm of that edge. <span id="drop-rule">Dropping the chip or touching the center fails the trial.</span></p>';
  $('robot-description').after(help);
  $('events').parentElement.hidden=false;
  $('events').parentElement.previousElementSibling.querySelector('p').textContent=
    'The floor supports are anchored outside a 1.20 × 0.80 m table. Stand dimensions and hand adapters are estimates. Only the robot motors receive commands. Contact outlines and camera views follow the live simulation.';
}

export function identify(t){
  $('stand-profile').value=t.profile;
  $('stand-instrument').value=t.asset;
  $('arm-side').value=t.primary;
  $('drop-rule').hidden=!!t.force_only;
  $('practice-arm').parentElement.hidden=!!t.force_only;
  document.querySelector('aside > .eyebrow').textContent=mount(t);
  $('overview').textContent=t.asset==='bench'?'Front view':'Arms & bench';
  $('robot-expose').hidden=!t.exposures?.length;
}

export function frame(spec,detail,THREE,camera,orbit,state){
  const world=([x,y,z])=>new THREE.Vector3(x,z,-y);
  const {bench}=spec.furniture,edge=bench.center[1]-bench.size[1];
  const side=$('arm-side').value,sgn=side==='left'?-1:1;
  const chip=state.sites.device_chip_center;
  // Aim across the front edge so the stand is visible beside the desk.
  const mast=spec.furniture.head,bridge=!!mast,panda=spec.profile==='panda';
  const yam=spec.profile==='bridge-yam',narrow=yam||spec.profile==='bridge-rm75';
  const full=bridge?[.84,-1,.54]:panda?[.19,-1,.72]:[.93,-.24,.80];
  const [at,from,distance]=detail==='table'?[[0,edge+.12,bridge?.01:-.22],full,bridge?5.1:panda?4.45:4.20]:
    detail==='chip'?[chip,[.74,-.53,.72],Math.min(.51,Math.max(.115,Math.abs(chip[1]-edge)*3.25))]:
    detail?[state.sites[side+'_tcp'],[sgn,.51,.33],.63]:
    spec.asset==='bench'?[[0,edge,mast?mast.pos[2]*.43:.30],[0,1,yam ? .44 : .18],narrow?2.6:2.8]:
    bridge?[[0,edge+.1,.3],[.57,-1,.88],3.40]:
    [[0,edge+.09,.24],[1,-.42,.78],2.52];
  orbit.maxDistance=9;
  orbit.target.copy(world(at));
  const aspect=bridge&&!detail?(narrow?1.12:1.28):1;
  camera.position.copy(orbit.target).addScaledVector(world(from).normalize(),distance*Math.max(1,aspect/camera.aspect));
  orbit.update();
}

export function readouts(s,spec,status){
  const {sites,extra}=s,side=$('arm-side').value,m=s.arms[side].metrics;
  const mm=x=>(1000*x).toFixed(2)+' mm';
  const edge=extra.edge_pinch||{}, metrics=s.instrument?.metrics;
  const gap=Math.hypot(...sites.jaw_left_tip.map((x,i)=>x-sites.jaw_right_tip[i]));
  const rows=[
    ...(spec.force_only?contactReadings(s,side):[]),
    ['Tip spacing',mm(gap)],
    ['Chip overhang',mm(edge.overhang_m||0)+(edge.ready?' · ready':'')],
    ['Chip grip',metrics?.grip_type||'None'],
    ...(spec.asset==='bench'?[
      ['Chip lift',mm(Math.max(0,metrics?.rise_m||0))+' / 12 mm'],
      ['Lift held',(metrics?.hold_s||0).toFixed(2)+' / 0.30 s']]:[]),
    ...(!spec.force_only?[['Peak '+side+' load',m.peak_force_N.toFixed(2)+' N']]:[]),
    ...instrumentReadouts({...s,metrics})];
  if(s.station)rows.push(['Requested station',s.station]);
  $('robot-expose').disabled=$('confirm-focus').disabled=s.done;
  if(spec.exposures?.length&&metrics?.capture_reasons)
    rows.push(['Exposure',metrics.ready_to_capture?'Ready':metrics.capture_reasons[0]?.replaceAll('_',' ')||'Not ready']);
  if(metrics?.exposures?.length)rows.push(['Saved images',metrics.exposures.map(x=>x+'×').join(', ')]);
  const badge=$('robot-phase');badge.hidden=!s.done;
  badge.dataset.outcome=s.success?'success':'failure';
  badge.textContent=status;
  return rows;
}

function contactReadings(s,side){
  const force=n=>n.toFixed(2)+' N',rows=[];
  for(const name of ['left','right']){
    const {metrics,tactile}=s.arms[name];
    if(!tactile)continue;
    rows.push([name==='left'?'Left · load / peak':'Right · load / peak',
      force(tactile.normal_N)+' / '+force(metrics.peak_force_N)]);
    if(tactile.peak_N>35)rows.push(['Over 35 N',name+' '+tactile.peak_part.replaceAll('_',' ')]);
  }
  const pads=s.arms[side].tactile?.pads||{};
  for(const [digit,pad] of Object.entries(pads)){
    rows.push([side+' '+digit,force(pad.normal_N)+' · shear '+force(Math.hypot(...pad.shear_N))]);
  }
  return rows;
}
