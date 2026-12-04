// The static gallery works without JS. Load graphics, WASM and just the
// selected instrument on demand. Instrument photos need no graphics engine.
const $=id=>document.getElementById(id),url=new URL(location.href),opts=url.searchParams;
// Redirect previously shared links, including encoded task IDs.
const oldKeys=new Map(Object.entries({ldsl:'dilution',fse:'loader',rutgers:'modular',
   dynacool:'transport',omicron:'ltstm',oxcart:'atom'}));
for(const field of ['scene','task']){
 const parts=(opts.get(field)||'').split('.');
 if(oldKeys.has(parts[0])){
  parts[0]=oldKeys.get(parts[0]);opts.set(field,parts.join('.'));
 }
}
const cards=[...document.querySelectorAll('[data-key]')];
const card=cards.find(a=>a.dataset.key===(opts.get('scene')||opts.get('task')?.split('.')[0]));
const el=(tag,txt='',cls='')=>Object.assign(document.createElement(tag),{textContent:txt,className:cls});
async function read(key){
 const resp=await fetch('./data/'+key+'.json.gz?v=2');
 if(!resp.ok)throw Error('Could not load '+key+' ('+resp.status+')');
 const buf=await resp.arrayBuffer();
 if(new Uint8Array(buf)[0]===31)
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
 return JSON.parse(new TextDecoder().decode(buf));
}
const fmt=x=>String(+x.toFixed(4));
const display=(j,x)=>fmt(x)+(j.kind==='slide'?' mm':'°');
// World-space close-ups keep both the part and the moving fingers in frame.
const grips={
 dilution:['Slide the sample carrier inward',[0,-91,913],[87,-158,1044]],
 loader:['Roll the cart toward the dock',[168,-452,829],[212,-646,860]],
 squid:['Lift the scanner puck',[0,0,475],[166,129,452]],
 transport:['Turn the insertion tool',[0,0,1385],[157,-103,1415]],
 atom:['Roll the load-lock handle',[795,-440,1055],[1002,-515,1090]],
 modular:['Press the STM head into the dock',[-324,-641,1043],[-384,-811,1100]],
 ltstm:['Lift the isolation valve',[170,-196,1251],[123,-398,1254]]
};
// Follow the working part through the sequence, including concealed seats.
const shots={
 dilution:{carrier:3,shield:2,retainer:2,wiring:4,loom_screw:4},
 modular:{dock:2,tip_x:4,tip_z:4,sample:3,lift:6,settle:6},
 transport:{nut:1,latch:1,jaw:1,plug:3,stow:3,raise:3,index:4,seat:4,lever:3},
 squid:{coarse_x:3,coarse_z:3,fine_z:3,front_bank:1,right_bank:1,puck:2},
 ltstm:{valve:1,feed:2,return:2,index:2,shield:3,reach:3,grip:3,seat:3,clear:3,tip_x:5,tip_z:5},
 atom:{roll:4,gate_ll:3,push:3,release:5,leave:3,index:5,reach:5,gate_mc:3,deliver:3,return:6},
 loader:{cart:1,left:2,right:2,gate:3,insert:3}
};
function fail(error){
 $('status').hidden=false;
 $('status').textContent='Live view stopped: '+(error.message||error)+'. Reload to retry.';
 console.error(error);
}

async function start(){
 const key=card.dataset.key,robotMode=()=>$('mode').value!=='fixture';
 const demo=()=>$('mode').value==='demo';
 const mobileMode=()=>$('mode').value==='mobile'||demo();
 const contactTest=()=>$('mode').value==='grasp',jawsClear=()=>$('jaws').value==='open';
 const playback=()=>contactTest()||demo();
 $('gallery').hidden=true;$('workspace').hidden=false;
 // Always leave a visible poster and still selector while compiling.
 $('poster').src=card.querySelector('img').src;
 $('name').textContent=card.querySelector('h2').textContent;
 document.title=$('name').textContent+' · Quantum Lab';
 for(const c of cards)$('instrument').add(new Option(c.querySelector('h2').textContent,c.dataset.key));
 $('instrument').value=key;
 $('instrument').onchange=()=>{
  const next=new URLSearchParams({scene:$('instrument').value});
  if(robotMode())next.set('mode',demo()?'mobile':$('mode').value);
  location.search=next.toString();
 };
 const worker=new Worker('./worker.mjs?v=2',{type:'module'});
 worker.onerror=fail;
 const [s,{View}]=await Promise.all([read(key),import('./view.mjs?v=3a')]);
 const taskIndex=Object.fromEntries(s.tasks.map(t=>[t.id,t]));
 if(card.dataset.overview)Object.assign(s.views[0],JSON.parse(card.dataset.overview));
 const joints=Object.fromEntries(s.joints.map(j=>[j.id,j]));
 for(const t of s.tasks)$('task').add(new Option(t.title,t.id));
 if(taskIndex[opts.get('task')])$('task').value=opts.get('task');
 if(taskIndex['modular.dock'])$('mode').add(new Option('Mobile demo · dock STM head','demo'));
 if([...$('mode').options].some(o=>o.value===opts.get('mode')))$('mode').value=opts.get('mode');
 if(opts.get('jaws')==='open')$('jaws').value='open';
 $('camera').add(new Option('Follow task steps','follow'));
 const sectionShots=el('optgroup'),posed=el('optgroup'),live=el('optgroup');
 sectionShots.label='Cross-sections';posed.label='Assembly previews';live.label='Live views';
 for(const c of s.views){
  const group=c.section?sectionShots:s.layers?.some(l=>l.static&&l.name===c.layer)?posed:live;
  group.append(new Option(c.name,c.name));
 }
 $('camera').append(live,sectionShots,posed);
 for(const note of s.notes)$('notes').append(el('p',note));
 for(const i of card.dataset.stills.split(','))$('photo').add(new Option(s.views[+i].name,i));
 function still(){
  $('render').src=$('full-image').href='./data/'+key+'-'+$('photo').value+'.jpg?v=3';
  $('render').alt=s.views[+$('photo').value].name;
 }
 $('photo').onchange=still;
 let state,rig,arms,robots={},fields={},task,ticking=false,playing=false,session=0,actions={},idle=0;
 let lastStage=-1,lastTick=0,ready=false,frameRequest,example;
 function openPhoto(i){
  if(i!=null)$('photo').value=i;
  still();$('photos').showModal();
 }
 $('still').onclick=()=>{
  const match=[...$('photo').options].find(o=>o.text===$('camera').value);
  openPhoto(match?.value);
 };
 $('render-still').onclick=()=>openPhoto(0);
 $('detail-still').onclick=()=>{
  const options=[...$('photo').options].filter(o=>o.value!=='0');
  // Some steps have a live close-up but no corresponding still.
  const fallback={modular:4,loader:3,atom:2,dilution:2,transport:3,ltstm:3,squid:3};
  const match=options.find(o=>o.text===workShot())||options.find(o=>+o.value===fallback[key]);
  openPhoto((match||options[0]).value);
 };
 $('live-shot').disabled=true;
 $('live-shot').onclick=()=>{
  $('photos').close();
  if(ready){cam.value=s.views[+$('photo').value].name;cam.dispatchEvent(new Event('change'));}
 };
 $('close').onclick=()=>$('photos').close();
 const view=new View($('viewport'),pick);
 const sceneReady=view.setScene(s);
 const assembly=$('assembly'),plane=$('plane'),depth=$('depth'),at=$('at');
 const cam=$('camera');
 const hold=$('hold');
 hold.onclick=()=>hold.setAttribute('aria-pressed',String(hold.getAttribute('aria-pressed')==='false'));
 const custom='Free inspection';
 cam.add(new Option(custom,custom));cam.lastElementChild.hidden=true;
 for(const l of s.layers||[])assembly.add(new Option(l.name,l.name));
 const isPreview=()=>view.layer?.static;
 function showSlice(pair){
  plane.value=pair?.[0]||'';
  $('slice').hidden=!plane.value;
  if(!pair)return;
  const axis=pair[0].slice(-1);
  let a=pair[1]-5,b=pair[1]+5;
  for(const {id,items} of view.groups.values())if(id&&!view.hidden.has(id))
   for(const {bound} of items){
    a=Math.min(a,bound.center[axis]-bound.radius);
    b=Math.max(b,bound.center[axis]+bound.radius);
   }
  depth.min=at.min=Math.floor(a);depth.max=at.max=Math.ceil(b);
  depth.value=at.value=fmt(pair[1]);
 }
 function caption(){
  const l=view.layer;
  $('inspection').hidden=l===view.layers[0]&&!plane.value;
  $('inspect-title').textContent=l.static?'Inspection · task paused':'Cutaway · live physics';
  $('inspect-note').textContent=[l.note,l.static?'':'Collision surfaces stay in place.'].filter(Boolean).join(' ');
  $('workspace').classList.toggle('preview',!!l.static);
  $('time').hidden=!!l.static;
  $('contacts').disabled=!ready||!!l.static;
 }
 view.onLayer=(l,pair)=>{
  assembly.value=l.name;
  showSlice(pair);caption();
  if(l.static){
   setPlaying(false);cancelAnimationFrame(frameRequest);ticking=false;
   arms?.brake();
  }else if(ready&&!busy)wake();
  if(arms?.state)arms.scene.visible=!l.static;
 };
 assembly.onchange=()=>{
  const name=assembly.value;
  const preferred=s.views.find(v=>v.layer===name&&!v.section);
  if(hold.getAttribute('aria-pressed')==='true'&&view.controls.enabled){
   cam.value=custom;view.setLayer(name,[],plane.value?[plane.value,+at.value]:null);
  }else if(preferred||!view.controls.enabled){
   cam.value=preferred?.name||s.views[0].name;
   view.select(cam.value);
   if(!preferred)view.setLayer(name);
  }else{
   cam.value=custom;view.setLayer(name);
  }
  address();
 };
 plane.onchange=()=>{
  const axis=plane.value;
  const pair=axis?[axis,view.controls.target[axis.slice(-1)]]:null;
  showSlice(pair);view.section(pair);caption();address();
 };
 for(const inp of [depth,at]){
  inp.oninput=()=>{
   if(!Number.isFinite(inp.valueAsNumber))return;
   const x=Math.max(+at.min,Math.min(+at.max,inp.valueAsNumber));
   if(inp===at)depth.value=x;else at.value=fmt(x);
   view.section([plane.value,x]);
  };
  inp.onchange=()=>{at.value=fmt(+depth.value);address();};
 }
 $('resume').onclick=()=>{
  cam.value=contactTest()||(demo()&&state.arrived)?'Fingertips':robotMode()?'Robot workspace':'follow';
  cam.dispatchEvent(new Event('change'));
 };
 function address(){
  $('back').href=mobileMode()?'./?mode=mobile':'./';
  $('back').textContent=mobileMode()?'Mobile arms':'Advanced instruments';
  opts.set('scene',key);opts.set('task',task.id);
  if(robotMode())opts.set('mode',$('mode').value);else opts.delete('mode');
  if(contactTest()&&jawsClear())opts.set('jaws','open');else opts.delete('jaws');
  opts.set('view',cam.value);
  if(cam.value!=='follow'&&assembly.selectedIndex>0)opts.set('layer',assembly.value);else opts.delete('layer');
  if(plane.value){opts.set('plane',plane.value);opts.set('at',at.value);}
  else{
   opts.delete('at');
   // Omission uses the preset's plane; preserve an explicit Off override.
   if(s.views.some(v=>v.name===cam.value&&v.section))opts.set('plane','off');
   else opts.delete('plane');
  }
  history.replaceState(null,'',url);
 }
 $('contacts').onchange=()=>{
  view.contacts($('contacts').checked);
  arms?.contacts($('contacts').checked);
 };
 let lastShot='',autoFocus=false;
 function workShot(){
  if(!task)return;
  const k=Math.min(state?.stage||0,task.steps.length-1);
  const lead=Object.keys(task.steps[k].target)[0].split('.').pop();
  let idx=shots[key][lead];
  if(key==='atom'&&lead==='grip')idx=state?.q['lab.deliver']>1?6:5;
  return s.views[idx]?.name||task.view;
 }
 function focus(force=false){
  if($('camera').value!=='follow')return;
  const name=workShot();
  if(force||name!==lastShot)view.select(name);
  lastShot=name;
 }
 $('camera').onchange=()=>{
  autoFocus=false;
  if($('camera').value==='follow')focus(true);
  else view.select($('camera').value);
  plane.disabled=assembly.disabled=['left_wrist_cam','right_wrist_cam','overhead'].includes(cam.value);
  // Robot view selection also restores covers. Capture the address afterward.
  queueMicrotask(address);
 };
 function quickView(name){
  cam.value=name;
  cam.dispatchEvent(new Event('change'));
 }
 $('overview').onclick=()=>quickView(s.views[0].name);
 $('detail').onclick=()=>quickView(playback()?workShot():'follow');
 $('whole-table').onclick=()=>quickView('Robot workspace');
 $('hand').onclick=()=>quickView('Fingertips');
 function enableViews(on){
  for(const id of ['overview','detail','whole-table','hand','camera','live-shot'])$(id).disabled=!on;
  $('whole-table').hidden=$('hand').hidden=!robotMode();
  $('contacts').disabled=!on||!!isPreview();
 }
 view.controls.addEventListener('start',()=>{autoFocus=false;});
 function pick(id){
  let body=s.bodies.find(b=>b.id===id);
  const focus=task.steps[state?.stage]?.target||{};
  while(body){
   const matched=s.joints.filter(j=>j.body===body.id&&fields[j.id]);
   const row=fields[(matched.find(j=>j.id in focus)||matched[0])?.id];
   if(row){
    row.box.scrollIntoView({block:'center',behavior:'smooth'});
    row.box.classList.add('highlight');
    setTimeout(()=>row.box.classList.remove('highlight'),1800);
    return;
   }
   body=s.bodies.find(b=>b.id===body.parent);
  }
 }

 function controls(){
  fields={};
  const panel=$('fields');
  panel.replaceChildren(el('b',robotMode()?'Instrument readings':'Instrument controls','tag'));
  // Task controls come first. The rest remain available for exploration.
  const active=new Set(task.steps.flatMap(k=>Object.keys(k.target)));
  const ordered=s.joints.filter(j=>!j.hidden).sort((a,b)=>+active.has(b.id)-+active.has(a.id));
  for(const j of ordered){
   const box=el('div','','field'),line=el('div','','row'),value=el('output');
   const input=el('input'),exact=el('input','','precise'),hint=el('span','','hint');
   const desc=el('b',j.title);
   line.append(desc,value);
   const set=el('div','','row');
   box.append(line,set,hint);panel.append(box);
   const enabled=!playback()&&(!robotMode()||j.powered);
   if(enabled){
    input.type='range';exact.type='number';
    for(const inp of [input,exact]){
     inp.min=j.lo;inp.max=j.hi;inp.step='any';
     inp.setAttribute('aria-label',j.title+(inp===exact?' target':''));
     inp.title='Target in '+(j.kind==='slide'?'mm':'degrees');
     set.append(inp);
     inp.addEventListener(inp===exact?'change':'input',()=>{
      const n=Math.min(j.hi,Math.max(j.lo,inp.valueAsNumber));
      if(!Number.isFinite(n))return;
      input.value=exact.value=fmt(n);
      setPlaying(false);
      actions.targets??={};actions.targets[j.id]=n;wake();
     });
    }
   }
   fields[j.id]={box,value,input,exact,hint,desc,enabled};
  }
 }
 function stage(){
  const {stage:k,done,failed}=state;
  const step=task.steps[k];
  const total=task.steps.length+Number(mobileMode()),completed=k+Number(mobileMode()&&state.arrived);
  $('progress').value=completed/total;
  $('phase').textContent=failed?'Run stopped':done?'Task complete':'Step '+(completed+1)+' / '+total;
  $('instruction').textContent=failed?(state.reason||'Reset to start again'):!state.arrived?
    (demo()?'Drive the right base into position':'Drive either base into its ring and stop'):
    step?.label||(demo()?'STM head docked':robotMode()?'Sequence completed':'Fixture sequence completed');
  const goals=Object.entries(step?.target||{}).map(([n,[x,tol]])=>joints[n].title+': '+display(joints[n],x)+' ± '+fmt(tol));
  $('markers').textContent=goals.join(' · ');
  $('next').disabled=done||failed;$('play').disabled=done||failed;
  [...$('steps').children].forEach((item,i)=>item.classList.toggle('active',i===completed));
  if(done||failed)setPlaying(false);
 }
 function update(){
  view.update(state);
  if(!isPreview())arms?.update(state);
  const index=state.arrived?state.stage:-2,changed=lastStage!==index;
  if(state.grasp){
   const {motion,i}=state.grasp,finished=i===example.path.length;
   lastStage=state.stage;
   $('progress').value=i/example.path.length;
   $('phase').textContent=state.failed?'Run stopped':finished?'Motion complete':'Contact test';
   $('instruction').textContent=grips[key][0];
   $('markers').textContent='Travel: '+display(joints[example.joint],+Math.abs(motion).toFixed(2))+
                            ' · '+(state.contact?'Contact detected':'No contact');
   $('play').disabled=state.failed;
   if(finished||state.failed)setPlaying(false);
  }else if(changed||state.failed){
   if(demo()&&lastStage===-2&&state.arrived&&autoFocus&&cam.value==='Robot workspace'){
    cam.value='Fingertips';cam.dispatchEvent(new Event('change'));
   }
   lastStage=index;stage();focus();
   if(playing&&!robotMode())actions.guide=true;
  }
  if(demo()&&(!state.arrived||state.done))$('markers').textContent=
    'Right base · '+state.drive.right.travel.toFixed(2)+' m traveled'+(state.contact?' · Instrument contact':'');
  else if(!state.arrived)$('markers').textContent=Object.entries(state.drive).map(([k,a])=>
     (k==='left'?'Left · teal ':'Right · blue ')+Math.max(0,a.distance-rig.arms[k].drive.bay[2]).toFixed(2)+' m').join('  /  ');
  $('time').textContent=state.time.toFixed(1)+' s';
  for(const [n,f] of Object.entries(fields)){
   const locked=state.blocked[n];
   const goal=state.grasp?null:task.steps[state.stage]?.target[n],j=joints[n];
   const active=state.grasp?n===example.joint:!!goal;
   if(changed)f.box.style.order=active?1:2;
   f.desc.classList.toggle('active',active);
   f.value.textContent=display(j,state.q[n]);
   f.hint.textContent=locked?locked:(goal?'Target: '+display(j,goal[0]):'');
   if(f.enabled){
    for(const inp of [f.input,f.exact]){
     inp.disabled=!!locked;
     if(document.activeElement!==inp)inp.value=fmt(state.targets[n]);
    }
   }
  }
 }
 function setPlaying(value){
  playing=value;
  $('play').textContent=playback()?(playing?'Pause':demo()?'Run robot':'Play motion'):(playing?'Stop replay':'Play task');
 }
 function followIfOverview(){
  if(autoFocus){$('camera').value='follow';$('camera').onchange();}
 }

 let since=0,busy=false;
 function send(data){
  busy=true;worker.postMessage({session,...data});
 }
 function wake(){
  idle=0;
  if(!ticking&&!busy&&ready&&!isPreview()){
   lastTick=performance.now();
   ticking=true;frameRequest=requestAnimationFrame(frame);
  }
 }
 function frame(now){
  const ticks=Math.max(1,Math.min(12,Math.round((now-lastTick)/10)));
  lastTick=Math.min(now+5,Math.max(lastTick+ticks*10,now-9));
  send({...actions,ticks:playback()&&!playing?0:ticks});
  actions={};ticking=false;
 }
 function advice(){
  if(demo())return 'The right robot parks, presses the head into its seat and sets the tip motors. This controller uses known geometry and reads simulation state. Choose wheels & lifts to try it yourself.';
  if(contactTest())return 'Compare the same arm motion with the fingers engaged or held clear. This test starts beside the part and is separate from task scoring.';
  if(mobileMode())return 'Hold an arrow to drive; release to brake. Stop the center of either base in its ring to start scoring instrument steps. Use Drive · floor plan for a top view.';
  return robotMode()?'Manual parts move by contact. Powered controls remain available.':
   'Move a control or play the fixture sequence. Replay is not a robot demonstration.';
 }
 worker.onmessage=({data})=>{
  if(data.session!==session)return;
  busy=false;
  if(data.error){setPlaying(false);fail(data.error);return;}
  const prev=state;
  state=data.state;
  if(data.contacts)arms?.contacts($('contacts').checked,data.contacts);
  if(!prev||prev.stage!==state.stage)since=state.time;
  if(playing&&!robotMode()&&state.time-since>18){
   setPlaying(false);
   $('advice').textContent='The next move is blocked. Reset to replay the full sequence.';
  }
  const moving=prev&&Object.keys(state.q).some(k=>Math.abs(prev.q[k]-state.q[k])>1e-5);
  const hasArmMotion=prev&&Object.keys(state.arms).some(k=>state.arms[k].some((x,i)=>Math.abs(x-prev.arms[k][i])>1e-6));
  const baseMoving=Object.values(state.drive).some(a=>a.speed>.001||Math.abs(a.turn)>.001||
           a.target[0]||a.target[1]||Math.abs(a.target[2]-a.height)>.001);
  idle=moving||hasArmMotion||baseMoving||!prev?0:idle+state.time-prev.time;
  update();
  if(!ready){
   if(session===1){
    const shot=opts.get('view'),assemblyName=opts.get('layer'),cut=opts.get('plane');
    if(shot&&s.views.some(v=>v.name===shot)){cam.value=shot;view.select(shot);}
    if(shot==='follow'&&!playback()){cam.value=shot;focus(true);}
    else if(assemblyName&&assemblyName!==assembly.value&&view.layers.some(l=>l.name===assemblyName)){
     cam.value=custom;view.setLayer(assemblyName);
    }
    if(cut==='off'){showSlice(null);view.section(null);caption();}
    else if(cut&&[...plane.options].some(o=>o.value===cut)&&Number.isFinite(+opts.get('at'))){
     const pair=[cut,Number(opts.get('at'))];showSlice(pair);view.section(pair);caption();
    }
   }
   plane.disabled=assembly.disabled=!view.controls.enabled;
   ready=true;
   enableViews(true);
   $('status').hidden=$('poster').hidden=true;
   $('task').disabled=$('mode').disabled=$('reset').disabled=false;
   lastTick=performance.now();address();
  }
  if(!ticking&&!state.failed&&!isPreview()&&(playing||Object.keys(actions).length||(!playback()&&idle<.45))){
   ticking=true;frameRequest=requestAnimationFrame(frame);
  }
 };
 $('next').onclick=()=>{
  if(ready&&!robotMode()){followIfOverview();setPlaying(false);actions.guide=true;wake();}
 };
 $('play').onclick=()=>{
  if(!ready)return;
  setPlaying(!playing);
  if(!playing)return;
  if(contactTest()){
   if(state.grasp.i===example.path.length)actions={restart:true,open:jawsClear()};
  }else if(!robotMode()){followIfOverview();actions.guide=true;since=state.time;}
  wake();
 };
 $('jaws').onchange=()=>{
  if(!ready)return;
  setPlaying(false);actions={restart:true,open:jawsClear()};address();wake();
 };

 async function switchTo(camera){
  session++;cancelAnimationFrame(frameRequest);setPlaying(false);
  $('task').disabled=$('mode').disabled=$('reset').disabled=true;
  $('status').hidden=false;
  $('status').textContent=robotMode()?'Preparing robot workcell…':'Loading instrument…';
  ready=ticking=false;actions={};lastStage=-1;state=undefined;
  enableViews(false);
  arms?.dispose();arms=null;
  const test=contactTest();
  if(test)example??=await read(key+'.grasp');
  if(demo())$('task').value='modular.dock';
  task=taskIndex[test?example.task:$('task').value];
  $('goal').textContent=test?'The '+example.side+' arm follows a short motion. The instrument part moves only if the fingertips apply force.':task.goal;
  $('tasks').hidden=$('next').hidden=$('camera').options[0].hidden=playback();
  $('sequence').hidden=test;
  $('jaws').hidden=!test;
  $('steps').replaceChildren(...task.steps.map(r=>el('li',r.label)));
  if(mobileMode())$('steps').prepend(el('li','Drive into a work zone and stop.'));
  $('advice').textContent=advice();
  $('guide').hidden=robotMode()&&!playback();$('robot').hidden=!robotMode()||playback();
  controls();
  await sceneReady;
  plane.disabled=assembly.disabled=false;
  view.select(s.views[0].name);
  $('camera').value=camera&&s.views.some(c=>c.name===camera)?camera:'follow';
  autoFocus=camera===s.views[0].name||demo();
  lastShot='';
  if(!robotMode())view.select($('camera').value);
  let workcell;
  if(robotMode()){
   const layout=mobileMode()?'mobile':'robot';
   robots[layout]??=read(key+'.'+layout);
   const [cells,{Arms}]=await Promise.all([robots[layout],import('./arms.mjs?v=3')]);
   workcell=cells[task.id];rig=workcell.rig;
   arms=new Arms(view,$('robot'),cmd=>{
    actions.arms={...actions.arms,...cmd};wake();
   },cmd=>{
    actions.drive={...actions.drive,...cmd};wake();
   });
   const [,target,eye]=grips[key];
   await arms.load(rig,demo()&&!camera?'Robot workspace':camera,playback()?{target,eye}:null);
  }
  // The worker does not need the large tessellations or the finish palette.
  send({spec:{xml:s.xml,joints:s.joints,gates:s.gates},task,workcell,
        example:test?example:null,open:jawsClear(),demo:demo()});
 }
 $('task').onchange=$('mode').onchange=()=>switchTo().catch(fail);
 $('reset').onclick=()=>switchTo(demo()?'Robot workspace':cam.value).catch(fail);
 await switchTo(opts.get('view')||(opts.has('task')||demo()?null:s.views[0].name));
}
if(card)start().catch(fail);
else if(opts.get('mode')==='mobile'){
 document.title='Mobile arms · Quantum Lab';
 $('gallery').querySelector('h1').textContent='Operate two mobile arms';
 $('intro').textContent='Choose an instrument to start with two wheeled robots. Drive and park either base, then use the lifts, grippers and wrist cameras to operate the instrument.';
 for(const link of cards)link.href+='&mode=mobile';
}
