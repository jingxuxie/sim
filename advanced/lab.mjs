// The static gallery works without JS. Load graphics, WASM and just the
// selected instrument on demand. Instrument photos need no graphics engine.
const $=id=>document.getElementById(id),url=new URL(location.href),opts=url.searchParams;
const cards=[...document.querySelectorAll('[data-key]')];
const card=cards.find(a=>a.dataset.key===(opts.get('scene')||opts.get('task')?.split('.')[0]));
const el=(tag,txt='',cls='')=>Object.assign(document.createElement(tag),{textContent:txt,className:cls});
async function read(key){
 const resp=await fetch('./data/'+key+'.json.gz');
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
 ldsl:['Slide the QCage.24 inward',[0,-91,913],[87,-158,1044]],
 fse:['Roll the cart toward the dock',[168,-452,829],[212,-646,860]],
 squid:['Lift the scanner puck',[0,0,475],[166,129,452]],
 dynacool:['Turn the insertion tool',[0,0,1385],[157,-103,1415]],
 oxcart:['Roll the load-lock handle',[795,-440,1055],[1002,-515,1090]],
 openstm:['Lift the dust cover',[98,-14,1164],[27,-183,1182]],
 rutgers:['Press the STM head into the dock',[-324,-641,1070],[-360,-790,1075]],
 omicron:['Lift the isolation valve',[170,-196,1251],[123,-398,1254]]
};
// Follow the working part through the sequence, including concealed seats.
const shots={
 ldsl:{carrier:3,shield:2,retainer:2,wiring:4,loom_screw:4},
 rutgers:{dock:2,tip_x:4,tip_z:4,sample:3,lift:6,settle:6},
 dynacool:{nut:1,latch:1,jaw:1,plug:3,stow:3,raise:3,index:4,seat:4,lever:3},
 squid:{coarse_x:3,coarse_z:3,fine_z:3,front_bank:1,right_bank:1,puck:2},
 omicron:{valve:1,feed:2,return:2,index:2,shield:3,reach:3,grip:3,seat:3,clear:3,tip_x:5,tip_z:5},
 openstm:{lift_sample:2,transfer:2,lift_cover:2,park_cover:2,approach:3},
 oxcart:{roll:4,gate_ll:3,push:3,release:5,leave:3,index:5,reach:5,gate_mc:3,deliver:3,return:6},
 fse:{cart:1,left:2,right:2,gate:3,insert:3}
};
function fail(error){
 $('status').hidden=false;
 $('status').textContent='Live view stopped: '+(error.message||error)+'. Reload to retry.';
 console.error(error);
}

async function start(){
 const key=card.dataset.key,robotMode=()=>$('mode').value!=='fixture';
 const contactTest=()=>$('mode').value==='grasp',jawsClear=()=>$('jaws').value==='open';
 $('gallery').hidden=true;$('workspace').hidden=false;
 // Always leave a visible poster and still selector while compiling.
 $('poster').src=card.querySelector('img').src;
 $('name').textContent=card.querySelector('h2').textContent;
 document.title=$('name').textContent+' · Quantum Lab';
 const worker=new Worker('./worker.mjs',{type:'module'});
 worker.onerror=fail;
 const [s,{View}]=await Promise.all([read(key),import('./view.mjs')]);
 const taskIndex=Object.fromEntries(s.tasks.map(t=>[t.id,t]));
 const joints=Object.fromEntries(s.joints.map(j=>[j.id,j]));
 for(const t of s.tasks)$('task').add(new Option(t.title,t.id));
 if(taskIndex[opts.get('task')])$('task').value=opts.get('task');
 if(['robot','grasp'].includes(opts.get('mode')))$('mode').value=opts.get('mode');
 if(opts.get('jaws')==='open')$('jaws').value='open';
 $('camera').add(new Option('Follow task steps','follow'));
 for(const cam of s.views)$('camera').add(new Option(cam.name,cam.name));
 for(const note of s.notes)$('notes').append(el('p',note));
 for(const i of card.dataset.stills.split(','))$('photo').add(new Option(s.views[+i].name,i));
 function still(){
  $('render').src='./data/'+key+'-'+$('photo').value+'.jpg';
  $('render').alt=s.views[+$('photo').value].name;
 }
 $('photo').onchange=still;
 $('still').onclick=()=>{still();$('photos').showModal();};
 $('close').onclick=()=>$('photos').close();
 const view=new View($('viewport'),pick);
 let state,rig,arms,robots,fields={},task,ticking=false,playing=false,session=0,actions={},idle=0;
 let lastStage=-1,lastTick=0,ready=false,frameRequest,example;
 const sceneReady=view.setScene(s);
 function address(){
  opts.set('scene',key);opts.set('task',task.id);
  if(robotMode())opts.set('mode',$('mode').value);else opts.delete('mode');
  if(contactTest()&&jawsClear())opts.set('jaws','open');else opts.delete('jaws');
  opts.set('view',$('camera').value);
  history.replaceState(null,'',url);
 }
 $('contacts').onchange=()=>{
  view.contacts($('contacts').checked);
  arms?.contacts($('contacts').checked);
 };
 let lastShot='',autoFocus=false;
 function focus(force=false){
  if($('camera').value!=='follow')return;
  const k=Math.min(state?.stage||0,task.steps.length-1);
  const lead=Object.keys(task.steps[k].target)[0].split('.').pop();
  let idx=shots[key][lead];
  if(key==='oxcart'&&lead==='grip')idx=state?.q['lab.deliver']>1?6:5;
  const name=s.views[idx]?.name||task.view;
  if(force||name!==lastShot)view.select(name);
  lastShot=name;
 }
 $('camera').onchange=()=>{
  autoFocus=false;
  if($('camera').value==='follow')focus(true);
  else view.select($('camera').value);
  address();
 };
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
   const enabled=!contactTest()&&(!robotMode()||j.powered);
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
  $('progress').value=k/task.steps.length;
  $('phase').textContent=failed?'Run stopped':done?'Task complete':'Step '+(k+1)+' / '+task.steps.length;
  $('instruction').textContent=failed?'Reset to start again':step?.label||(robotMode()?'Sequence completed':'Fixture sequence completed');
  const goals=Object.entries(step?.target||{}).map(([n,[x,tol]])=>joints[n].title+': '+display(joints[n],x)+' ± '+fmt(tol));
  $('markers').textContent=goals.join(' · ');
  $('next').disabled=done||failed;$('play').disabled=done||failed;
  [...$('steps').children].forEach((item,i)=>item.classList.toggle('active',i===k));
  if(done||failed)setPlaying(false);
 }
 function update(){
  view.update(state);arms?.update(state);
  const changed=lastStage!==state.stage;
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
   lastStage=state.stage;stage();focus();
   if(playing)actions.guide=true;
  }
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
  $('play').textContent=contactTest()?(playing?'Pause':'Play motion'):(playing?'Stop replay':'Play task');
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
  if(!ticking&&!busy&&ready){
   lastTick=performance.now();
   ticking=true;frameRequest=requestAnimationFrame(frame);
  }
 }
 function frame(now){
  const ticks=Math.max(1,Math.min(12,Math.round((now-lastTick)/10)));
  lastTick=Math.min(now+5,Math.max(lastTick+ticks*10,now-9));
  send({...actions,ticks:contactTest()&&!playing?0:ticks});
  actions={};ticking=false;
 }
 function advice(){
  if(contactTest())return 'Compare the same arm motion with the fingers engaged or held clear. This test starts beside the part and is separate from task scoring.';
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
  if(playing&&!contactTest()&&state.time-since>18){
   setPlaying(false);
   $('advice').textContent='The next move is blocked. Reset to replay the full sequence.';
  }
  const moving=prev&&Object.keys(state.q).some(k=>Math.abs(prev.q[k]-state.q[k])>1e-5);
  const hasArmMotion=prev&&Object.keys(state.arms).some(k=>state.arms[k].some((x,i)=>Math.abs(x-prev.arms[k][i])>1e-6));
  idle=moving||hasArmMotion||!prev?0:idle+state.time-prev.time;
  update();
  if(!ready){
   ready=true;
   $('status').hidden=$('poster').hidden=true;
   $('task').disabled=$('mode').disabled=$('reset').disabled=false;
   lastTick=performance.now();address();
  }
  if(!state.failed&&(playing||Object.keys(actions).length||(!contactTest()&&idle<.45))){
   ticking=true;frameRequest=requestAnimationFrame(frame);
  }
 };
 $('next').onclick=()=>{
  if(ready){followIfOverview();setPlaying(false);actions.guide=true;wake();}
 };
 $('play').onclick=()=>{
  if(!ready)return;
  setPlaying(!playing);
  if(!playing)return;
  if(contactTest()){
   if(state.grasp.i===example.path.length)actions={restart:true,open:jawsClear()};
  }else{followIfOverview();actions.guide=true;since=state.time;}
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
  arms?.dispose();arms=null;
  const test=contactTest();
  if(test)example??=await read(key+'.grasp');
  task=taskIndex[test?example.task:$('task').value];
  $('goal').textContent=test?'The '+example.side+' arm follows a short motion. The instrument part moves only if the fingertips apply force.':task.goal;
  $('tasks').hidden=$('sequence').hidden=$('next').hidden=test;
  $('camera').options[0].hidden=test;
  $('jaws').hidden=!test;
  $('steps').replaceChildren(...task.steps.map(r=>el('li',r.label)));
  $('advice').textContent=advice();
  $('guide').hidden=robotMode()&&!test;$('robot').hidden=!robotMode()||test;
  controls();
  await sceneReady;
  $('camera').value=camera&&s.views.some(c=>c.name===camera)?camera:'follow';
  autoFocus=camera===s.views[0].name;
  lastShot='';
  view.select($('camera').value);
  let workcell;
  if(robotMode()){
   robots??=read(key+'.robot');
   const [cells,{Arms}]=await Promise.all([robots,import('./arms.mjs')]);
   workcell=cells[task.id];rig=workcell.rig;
   arms=new Arms(view,$('robot'),cmd=>{
    actions.arms={...actions.arms,...cmd};wake();
   });
   const [,target,eye]=grips[key];
   await arms.load(rig,camera,test?{target,eye}:null);
  }
  // The worker does not need the large tessellations or the finish palette.
  send({spec:{xml:s.xml,joints:s.joints,gates:s.gates},task,workcell,
        example:test?example:null,open:jawsClear()});
 }
 $('task').onchange=$('mode').onchange=()=>switchTo().catch(fail);
 $('reset').onclick=()=>switchTo($('camera').value).catch(fail);
 await switchTo(opts.get('view')||(opts.has('task')?null:s.views[0].name));
}
if(card)start().catch(fail);
