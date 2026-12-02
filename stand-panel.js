// Floor setups use the ordinary instrument tasks, with motor controls only.
import {instrumentReadouts} from './instrument-controls.js?v=bench9';
const $=id=>document.getElementById(id);
const labels={
  yam7:'YAM-7 Duo · Linear grippers',
  'yam7-wuji':'YAM-7 Duo · Wuji hands',
  'yam7-sharpa':'YAM-7 Duo · Sharpa Wave hands',
  panda:'Franka Panda · Parallel grippers'
};
const mount=t=>t.profile==='panda'?'Two independent floor posts':'Shared chest on a floor stand';
const defaults={nikon:'pick',transfer:'load',probe:'touch',zeiss:'prepare_slide',afm:'access',bonder:'align'};

export function workflows(config,profile,item){
  const model=config.models[item.id];
  return item.tasks.map(t=>({...model,hardware:config.hardware,robots:config.robots,point:config.point,
    id:'stand.'+profile+'.'+t.id,workflow:t.id,title:t.title,asset:item.id,
    seconds:20*t.seconds,chip_task:t.chip_task,exposures:t.exposures,requires_finish:t.requires_finish,
    description:t.id==='nikon.pick'?'Use the tweezers to lift the chip more than 12 mm from the bench.':
      t.description||t.title}));
}

export function gallery(configs,instruments,open,path){
  const intro=document.querySelector('.intro'),cards=$('cards'),cells=[];
  intro.querySelector('.eyebrow').textContent='TWO ARMS · FLOOR MOUNTS';
  intro.querySelector('h1').textContent='Floor stands';
  intro.querySelector('h1 + p').textContent='Choose a pair of arms. Start with the Nikon, then switch instruments or tasks in the control panel.';
  cards.classList.add('floor-cards');
  cards.replaceChildren();
  for(const [profile,config] of Object.entries(configs)){
    const preview=path('stands/'+profile+'.jpg');
    for(const item of instruments.filter(i=>i.id in config.models)){
      const tasks=workflows(config,profile,item);
      for(const robot of tasks)cells.push({...item,tasks,robot,demo:null,render_views:[],
        preview:item.id==='nikon'?preview:item.preview,render:preview});
    }
    const first=cells.find(c=>c.robot.profile===profile&&c.robot.workflow==='nikon.pick');
    const card=document.createElement('a');
    card.className='card';card.dataset.robot=first.robot.id;card.href='?task='+first.robot.id;
    card.innerHTML='<img width="600" height="480" alt=""><div class="caption"><div class="tag"></div><h2></h2><p></p></div>';
    card.querySelector('img').src=preview;
    card.querySelector('.tag').textContent=mount(first.robot);
    card.querySelector('h2').textContent=labels[profile];
    const h=config.hardware.left;
    card.querySelector('p').textContent=h.arm_joints.length+' joints per arm · '+
      (h.parallel?(profile==='panda'?'80':'95')+' mm jaw opening':h.hand_joints.length+' joints per hand');
    card.onclick=e=>{if(!e.ctrlKey&&!e.metaKey){e.preventDefault();open({...first});}};
    cards.append(card);
  }
  return cells;
}

export function prepare(cells,change,inspect,send){
  const options=document.createElement('div');
  options.className='stand-options';
  options.innerHTML='<label for="stand-profile">Arms and hands</label><select id="stand-profile"></select>'+
    '<label for="stand-instrument">Instrument</label><select id="stand-instrument"></select>';
  document.querySelector('[for=task]').before(options);
  const byId=new Map(cells.map(c=>[c.id,c]));
  for(const c of byId.values())$('stand-instrument').add(new Option(c.title,c.id));
  for(const p of new Set(cells.map(c=>c.robot.profile)))$('stand-profile').add(new Option(labels[p],p));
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
    '<p>Alternatively, push with a tweezer tip until 0.5–4 mm of chip overhangs the bench. Keep its center supported. When Chip overhang reads “ready,” turn the tweezers sideways and pinch the exposed rim from above and below. Only the tips may touch the top within 1.5 mm of that edge. Dropping the chip or touching the center fails the trial.</p>';
  $('robot-description').after(help);
  $('events').parentElement.hidden=false;
  $('events').parentElement.previousElementSibling.querySelector('p').textContent=
    'The floor supports are anchored outside a 1.20 × 0.80 m table. Stand dimensions and hand adapters are estimates. Only the robot motors receive commands. Use finger pads on controls and on the tool handle. Contact outlines and camera views follow the live simulation.';
}

export function identify(t){
  $('stand-profile').value=t.profile;
  $('stand-instrument').value=t.asset;
  $('arm-side').value=t.primary;
  document.querySelector('aside > .eyebrow').textContent=mount(t);
  $('robot-expose').hidden=!t.exposures?.length;
}

export function frame(spec,detail,THREE,camera,orbit,state){
  const world=([x,y,z])=>new THREE.Vector3(x,z,-y);
  const {bench}=spec.furniture,edge=bench.center[1]-bench.size[1];
  const side=$('arm-side').value,sgn=side==='left'?-1:1;
  const chip=state.sites.device_chip_center;
  // Aim across the front edge so the stand is visible beside the desk.
  const panda=spec.profile==='panda',full=panda?[.19,-1,.72]:[.93,-.24,.80];
  const [at,from,distance]=detail==='table'?[[0,edge+.17,-.22],full,panda?4.45:4.20]:
    detail==='chip'?[chip,[.74,-.53,.72],Math.min(.51,Math.max(.115,Math.abs(chip[1]-edge)*3.25))]:
    detail?[state.sites[side+'_tcp'],[sgn,.51,.33],.63]:
    [[0,edge+.09,.24],[1,-.42,.78],2.52];
  orbit.maxDistance=9;
  orbit.target.copy(world(at));
  camera.position.copy(orbit.target).addScaledVector(world(from).normalize(),distance*Math.max(1,1/camera.aspect));
  orbit.update();
}

export function readouts(s,spec,status){
  const {sites,extra}=s,side=$('arm-side').value,m=s.arms[side].metrics;
  const mm=x=>(1000*x).toFixed(2)+' mm';
  const edge=extra.edge_pinch||{}, metrics=s.instrument?.metrics;
  const gap=Math.hypot(...sites.jaw_left_tip.map((x,i)=>x-sites.jaw_right_tip[i]));
  const rows=[
    ['Tip spacing',mm(gap)],
    ['Chip overhang',mm(edge.overhang_m||0)+(edge.ready?' · ready':'')],
    ['Chip grip',metrics?.grip_type||'None'],
    ['Peak '+side+' load',m.peak_force_N.toFixed(2)+' N'],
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
