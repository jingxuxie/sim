import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/GLTFLoader.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { MeshoptDecoder } from '../vendor/meshoptimizer/meshopt_decoder.module.js';
import { setupStudio } from './studio.js?v=20';
import { bindDetails } from './details.js?v=20';
import { stationRows, inspectionView } from './station-ui.js?v=20';
import { ContactOverlay } from '../contact-overlay.js';

const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
const fmt = (x, d = 1) => x == null || !Number.isFinite(x) ? '–' : x.toFixed(d);

const V = 20;
const label = value=>value.replace(/_view$/,'').replaceAll('_',' ').replace(/^./, s=>s.toUpperCase());
const opt = (value,textContent)=>h('option',{value,textContent});
// ------------------------------------------------------------------ worker RPC
const worker = new Worker('./worker.js?v=20', { type: 'module' });
let nextId = 0, latest = null, info = null, current = null, busy = 0;
const pending = new Map();
worker.onmessage = ({ data: d }) => {
  if (d.type === 'state') latest = d.state;
  if (d.type === 'status') $('engine').textContent = d.message;
  if (d.type === 'error' && d.reply == null) showError(d.message);
  if (d.reply != null && pending.has(d.reply)) { pending.get(d.reply)(d); pending.delete(d.reply); }
};
const rpc = (op, p = {}) => new Promise((res, rej) => { const id = ++nextId; pending.set(id, d => d.type === 'error' ? rej(Error(d.message)) : res(d)); worker.postMessage({ op, id, ...p }); });
function manual(op,params) {
  if(latest?.run)$('run').hidden=true;
  if(current==='sink_1') {
    const control = params.name || Object.keys(params.action)[0];
    const task = {water_valve:'water', gas_valve:'gas', spout:'swivel', dial1:'swivel'}[control];
    if(task) setLiveTask('sink_1.'+task);
  }
  return rpc(op,params).catch(e=>showError(e.message));
}
const send=action=>manual('command',{action});
function showError(m) { $('runtext').replaceChildren(h('span',{className:'bad',textContent:m})); $('run').hidden=false; }


let renderer,controls,studio,model,cameraView,view,live=true,redraw=true;
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(28,1,.001,60);
camera.up.set(0,0,1);
async function initialize(){
  renderer=new THREE.WebGLRenderer({antialias:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  $('canvas').replaceChildren(renderer.domElement);
  controls=new OrbitControls(camera,renderer.domElement);
  controls.zoomToCursor=true;controls.minDistance=.004;controls.maxDistance=11;
  controls.addEventListener('change',()=>redraw=true);
  new ResizeObserver(resize).observe($('stage'));
  studio=await setupStudio(renderer,scene,camera);
  renderer.setAnimationLoop(frame);
}
function resize(){
  if(!renderer||!view)return;
  const w=$('stage').clientWidth, h=$('stage').clientHeight;
  renderer.setSize(w,h,false);camera.aspect=w/Math.max(1,h);
  if(cameraView==null)
    camera.fov=2*Math.atan(Math.tan(view.vfov*Math.PI/360)*Math.max(1,1.2/camera.aspect))*180/Math.PI;
  camera.updateProjectionMatrix();redraw=true;
}
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
const poseMatrix = (xpos, xquat, i, out = new THREE.Matrix4()) =>
  out.compose(tmpP.set(xpos[3 * i], xpos[3 * i + 1], xpos[3 * i + 2]), tmpQ.set(xquat[4 * i + 1], xquat[4 * i + 2], xquat[4 * i + 3], xquat[4 * i]), one);

async function fetchGLB(key, onProgress) {
  const r = await fetch(`./assets/${key}/model.glb?v=${V}`); if (!r.ok) throw Error('Could not load the 3D model');
  const total = +r.headers.get('content-length') || catalog[key].size_bytes, reader = r.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress(got / total); }
  const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  return new Promise((res, rej) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(buf.buffer, new URL('./',r.url).href, res, rej));
}

function bind(gltf, inf) {
  if (model) { model.overlay?.dispose();scene.remove(model.root);model.root.traverse(o=>o.geometry?.dispose()); }
  const root = new THREE.Group(), conv = new THREE.Group();
  conv.rotation.x = Math.PI / 2; conv.add(gltf.scene); root.add(conv); scene.add(root); root.updateMatrixWorld(true);
  const nodes = [];
  inf.bodies.forEach((name, id) => {
    if (!id) return;
    const node = gltf.scene.getObjectByName(name) || gltf.scene.getObjectByName(name.replace(/[\[\].:\/ ]/g, '_'));
    if (!node) return;
    const rest = poseMatrix(inf.rest.xpos, inf.rest.xquat, id), offset = rest.clone().invert().multiply(node.matrixWorld);
    const t = new THREE.Vector3().setFromMatrixPosition(offset);
    // Mocap display markers are re-parented to the world by the runtime; place their origin at the body.
    if (inf.mocap[id] >= 0 && t.length() > 1e-3) offset.setPosition(0, 0, 0);
    nodes.push({ node, id, offset });
  });
  for (const n of nodes) { root.attach(n.node); n.node.matrixAutoUpdate = false; }
  const fx = inf.meta.fixture ? new THREE.Group() : null;
  if (fx) { fx.add(new THREE.Mesh(new THREE.SphereGeometry(.004, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff8c00, transparent: true, opacity: .8 })), new THREE.AxesHelper(.03)); root.add(fx); }

  if(fx)fx.visible=$('marker').checked;
  $('marker-label').hidden=!fx;
  model={root,nodes,fx,refresh:bindDetails(root,inf.meta)};
  model.inspection=inspectionView($('stage'),inf.meta.microscope);
  if(model.inspection)model.inspection.canvas.onclick=()=>chooseView(cameraView===null?'#0':'access');
  studio.configure(root,catalog[current].floor,inf.meta);
  const preset=catalog[current].views.map(v=>opt(v.name,label(v.name)));
  const sensors=inf.cameras.map((name,i)=>opt('#'+i,label(name)));
  $('view').replaceChildren(h('optgroup',{label:'Orbit views'},...preset),
    h('optgroup',{label:'Instrument cameras'},...sensors));
  chooseView(initialView);
}

function chooseView(name){
  $('view').value=name;
  cameraView=name.startsWith('#')?Number(name.slice(1)):null;
  controls.enabled=cameraView==null;
  if(controls.enabled){
    view=catalog[current].views.find(v=>v.name===name);
    camera.position.fromArray(view.eye);controls.target.fromArray(view.target);controls.update();
  }
  resize();lastApplied=null;
}
$('view').onchange=e=>chooseView(e.target.value);
$('marker').onchange=e=>{if(model?.fx)model.fx.visible=e.target.checked;redraw=true;};

const contacts=$('contact-view');
function showContacts(on){
  if(model?.overlay)model.overlay.root.visible=on;
  contacts.setAttribute('aria-pressed',on);
  contacts.textContent=on?'Hide contact shapes':'Contact shapes';
  lastApplied=null;redraw=true;
}
contacts.onclick=async()=>{
  const token=busy,show=!live||!model?.overlay?.root.visible;
  contacts.disabled=true;
  try{
    if(!live)await setMode(true);
    if(token!==busy||!info||!live)return;
    if(!model.overlay){
      const data=await rpc('contacts');
      if(token!==busy||!live)return;
      model.overlay=new ContactOverlay(THREE,scene,data);
    }
    showContacts(show);
  }catch(error){if(token===busy)showError(error.message);}
  finally{if(token===busy)contacts.disabled=false;}
};

function applyState(s) {
  let changed=!lastApplied;
  for (const n of model.nodes) {
    const m=poseMatrix(s.xpos,s.xquat,n.id,tmpM).multiply(n.offset);
    // Compare with the last displayed pose, so very slow movement still
    // accumulates while solver noise does not redraw an idle bench.
    if(!lastApplied||m.elements.some((v,i)=>Math.abs(v-n.node.matrix.elements[i])>(i>=12?1e-6:1e-5))){
      n.node.matrix.copy(m);n.node.matrixWorldNeedsUpdate=true;changed=true;
    }
  }
  if(s.liquid && (s.liquid.flow||lastApplied?.liquid?.flow ||
    Object.entries(s.liquid.volumes_mL).some(([k,v])=>lastApplied?.liquid?.volumes_mL[k]!==v)))changed=true;
  if(s.dispense?.parcels?.length || lastApplied?.dispense?.parcels?.length)changed=true;
  if(s.temperatures?.some((t,i)=>Math.round(t)!==Math.round(lastApplied?.temperatures?.[i])))changed=true;
  const now=s.station, before=lastApplied?.station;
  if(now && (now.pump!==before?.pump || now.lamp!==before?.lamp || now.suction!==before?.suction ||
    now.pressure?.toFixed(1)!==before?.pressure?.toFixed(1) ||
    Object.values(now.jets||{}).some(j=>j.thrust>0) || Object.values(before?.jets||{}).some(j=>j.thrust>0)))changed=true;
  if(changed){
    model.root.updateMatrixWorld(true);
    model.refresh(s.liquid,s.dispense,s.temperatures,now);
    model.inspection?.draw(now.scope,cameraView!==null);
  }
  if (model.fx && s.fixture) {
    model.fx.position.set(...s.fixture.position); model.fx.quaternion.set(s.fixture.quat[1], s.fixture.quat[2], s.fixture.quat[3], s.fixture.quat[0]);
    model.fx.children[0].material.color.set(s.fixture.gripped ? 0x22aa44 : 0xff8c00);
  }
  if(model.overlay?.root.visible){
    // Shared ContactOverlay geometry is Y-up. Place it in each compiled
    // body's world frame, including bodies with no corresponding GLB node.
    for(const [i,group] of model.overlay.groups){
      group.position.fromArray(s.xpos,3*i);
      const k=i*4,q=s.xquat;
      group.quaternion.set(q[k+1],q[k+2],q[k+3],q[k]).multiply(model.overlay.inverse);
    }
  }
  if (cameraView != null && s.cameras) {
    const c = s.cameras[cameraView], m = c.mat;
    camera.position.set(...c.pos); camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(m[0], m[3], m[6]), new THREE.Vector3(m[1], m[4], m[7]), new THREE.Vector3(m[2], m[5], m[8])));
    if (camera.fov !== c.fovy) { camera.fov = c.fovy; camera.updateProjectionMatrix(); }
  }
  return changed||model.fx?.visible;
}
let lastApplied,lastPanel=0;
function frame(){
  if(!live||!info||!latest)return;
  const changed=latest!==lastApplied&&applyState(latest);
  if(latest!==lastApplied){
    if(!lastApplied||latest.paused||performance.now()-lastPanel>140){
      lastPanel=performance.now();updatePanel(latest);
    }
    lastApplied=latest;
  }
  const near=controls.enabled?Math.max(.00003,.016*camera.position.distanceTo(controls.target)):.0003;
  if(camera.near!==near){camera.near=near;camera.updateProjectionMatrix();}
  studio.draw(changed,redraw,controls.target);
  redraw=false;
}

const catalog=await (await fetch('./views.json?v='+V)).json();
const query=new URLSearchParams(location.search);
for(const [k,c] of Object.entries(catalog))$('instrument').append(opt(k,c.title));
$('instrument').onchange=e=>select(e.target.value,live?null:'overview');
$('gallery').hidden=true;$('lab').hidden=false;
let starting,wasRunning=false,loadingKey=null,initialView='overview';
// Match close-ups to the hardware being operated. The live buttons
// change only the camera; Inspect pose in 3D is the explicit task reset.
const closeUps={
  mla:'loading_bay',etcher_2:'access',sink_1:'baths',sink_2:'funnels',multi_hotplate:'all_controls',
  'mla.stop':'controls','mla.vacuum':'chuck','etcher_2.pump':'pressure_panel','multi_hotplate.pickup':'pickup',
  'sink_1.water':'nozzles','sink_1.gas':'nozzles','sink_2.water':'nozzles','sink_2.gas':'nozzles',
  'sink_1.swivel':'rinse','sink_2.swivel':'rinse','multi_hotplate.adjust':'dial','multi_hotplate.pair':'lower_row',
  spin:'coater',lid:'chamber',door:'latch_lever',wafer:'cassette',beaker:'beakers',
  squeeze:'droppers',mirror:'mount',lockin:'jacks',sma:'jacks_view',fridge:'sample_view',
  'spin.chuck_mount':'shaft_view','wafer.cassette_load':'station',
  'squeeze.wash_aim':'wash_bottle','fridge.sma_connect':'ports_view'
};
function detailView(){
  const task=!live?catalog[current].images[$('image').value]?.task:info&&latest?.run?.task;
  return closeUps[task]||closeUps[current];
}
function goLive(name){
  initialView=name;
  if(info)chooseView(name);
  if(!live||!info)setMode(true);
}
$('overview').onclick=()=>goLive('overview');
$('detail').onclick=()=>goLive(detailView());
$('still').onclick=()=>{
  if(!live&&$('image').value==='overview')return setMode(true);
  $('image').value='overview';setMode(false);
};
$('detail-still').onclick=()=>{
  const images=catalog[current].images,preset=detailView();
  $('image').value=images[preset]?preset:Object.keys(images).find(k=>images[k].view===preset);
  setMode(false);
};
// Sink 1's bath cover and rinse equipment use different robot positions.
const basinViews = {nozzles:'sink_1.water', rinse:'sink_1.swivel', hood_plate:'sink_1.swivel'};
let liveTask;
function updateRobotLink() {
  const station = catalog[current];
  const image = live ? null : station.images[$('image').value];
  const picturedTask = image?.task || (current==='sink_1' && basinViews[image?.view]);
  const task = live ? liveTask : picturedTask || station.tasks[0].id;
  $('robot').href = './robot/?task=stand.yam7-sharpa.'+task;
}
function setLiveTask(task = catalog[current].tasks[0].id) {
  liveTask = task;
  if(live) updateRobotLink();
}
async function startBaseline(task, paused = false) {
  setLiveTask(task);
  const result = await rpc('baseline', {task, paused});
  return result.state;
}
function address(){
  updateRobotLink();
  const q=new URLSearchParams({scene:current});
  if(!live)q.set('still',$('image').value);
  history.replaceState(null,'','?'+q);
}
function photo(n){
  const images=catalog[current].images;
  if(!images[n])n='overview';
  $('image').value=n;
  const im=images[n];
  $('poster').src=$('full').href='./assets/'+current+'/stills/'+n+'.jpg?v='+V;
  $('poster').alt=catalog[current].title+' · '+label(n);
  $('hint').textContent=im.task?im.task+' · '+fmt(im.time_s,2)+' s':'Rest pose';
  $('clock').textContent=($('image').selectedIndex+1)+' / '+$('image').length;
  for(const button of $('photos').children)button.setAttribute('aria-current',button.value===n);
  address();
}
$('image').onchange=e=>photo(e.target.value);
function stepPhoto(dir){
  const el=$('image');
  photo(el.options[(el.selectedIndex+dir+el.length)%el.length].value);
}
$('prev').onclick=()=>stepPhoto(-1);$('next').onclick=()=>stepPhoto(1);
$('expand').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.querySelector('.viewport').requestFullscreen();
$('live').onclick=()=>setMode(true);
$('stills').onclick=()=>setMode(false);
function select(key,still){
  if(!Object.hasOwn(catalog,key))key=Object.keys(catalog)[0];
  if(info&&!latest.paused)rpc('pause',{value:true});
  model?.inspection?.canvas.remove();
  busy++;current=key;info=null;lastApplied=null;loadingKey=null;wasRunning=false;$('run').hidden=true;
  showContacts(false);contacts.disabled=false;initialView='overview';
  $('inspect').disabled=$('controls').inert=false;
  const c=catalog[key];
  $('panel').scrollTop=0;$('instrument').value=key;
  $('title').textContent=c.title;$('identity').textContent=c.summary;
  const spec=$('spec');
  spec.hidden=!c.dimensions;
  spec.open=false;
  if(c.dimensions){
    const d=c.dimensions;
    const size = values => values.map(mm => Math.round(mm * 10) / 10).join(' × ') + ' mm';
    let body=d.cabinet_mm ? 'Cabinet '+size(d.cabinet_mm) :
      'Medium plate '+size(d.medium_mm)+' · Large plate '+size(d.large_mm);
    if(d.deck_mm)body+=' · Deck height '+d.deck_mm+' mm';
    if(d.top_of_monitor_mm)body+=' · Height to top of monitor '+d.top_of_monitor_mm+' mm';
    if(d.shelf_width_mm)body+=' · Rack width '+d.shelf_width_mm+' mm · Estimated support table 1200 × 800 × 900 mm';
    const sources = [...c.sources,
      {evidence:'I2RT YAM-7 specifications',url:'https://i2rt.com/products/yam-7'},
      {evidence:'I2RT arm models',url:'https://github.com/i2rt-robotics/i2rt/tree/efd1e43186abfc5a9659d8d50823dbc900198447/i2rt/robot_models/arm'},
      {evidence:'Sharpa Wave hand models',url:'https://github.com/sharpa-robotics/sharpa-urdf-usd-xml/tree/6eea427eb24189519f32b9f21674cd534d3f973c/wave_01'}
    ];
    spec.replaceChildren(h('summary',{textContent:'Dimensions & sources'}),
      h('p',{textContent:'Width × depth × height · '+body}),
      h('p',{textContent:c.estimates}),
      h('p',{textContent:'I2RT lists an 802.7 mm workspace range for the YAM-7. The model uses the I2RT arm and Sharpa Wave joint spacing at full scale. The stand, swivel and hand adapters are estimates.'}),
      ...sources.map(ref=>h('p',{},h('a',{textContent:ref.evidence,href:ref.url,target:'_blank',rel:'noopener'}))));
  }
  liveTask = c.tasks[0].id;
  $('image').replaceChildren(...Object.keys(c.images).map(n=>opt(n,label(n))));
  $('image').value=still&&Object.hasOwn(c.images,still)?still:'overview';
  $('photos').replaceChildren(...Object.keys(c.images).map(n=>
    h('button',{value:n,onclick:()=>photo(n)},
      h('img',{loading:'lazy',alt:'',src:'./assets/'+key+'/thumbs/'+n+'.jpg?v='+V}),
      h('span',{textContent:label(n)}))));
  setMode(still==null);
}

async function setMode(isLive){
  live=isLive;const key=current,c=catalog[key];
  $('loading').hidden=true;
  $('controls').hidden=$('view').hidden=$('canvas').hidden=!live||!info;
  $('album').hidden=$('collection').hidden=live;
  $('live').setAttribute('aria-pressed',live);$('stills').setAttribute('aria-pressed',!live);
  $('poster').hidden=live&&!!info;
  if(!live){
    if(model?.inspection)model.inspection.draw(null,false);
    showContacts(false);
    if(info&&!latest.paused){wasRunning=true;rpc('pause',{value:true});}
    photo($('image').value);return;
  }
  address();
  $('hint').textContent=(Object.keys(info?.meta.switches||{}).length?'Click a switch · ':'')+'Drag to orbit · scroll to zoom · right-drag to pan';
  if(info){
    lastApplied=null;redraw=true;resize();
    if(wasRunning){wasRunning=false;rpc('pause',{value:false});}
    return;
  }
  $('clock').textContent='';
  $('poster').src='./assets/'+key+'/preview.jpg?v='+V;
  $('poster').alt=c.title;$('loading').hidden=false;
  if(loadingKey===key)return;
  $('inspect').disabled=contacts.disabled=true;
  loadingKey=key;
  const token=busy, bar=$('loading').querySelector('i'), status=$('loading').querySelector('span');
  status.textContent='Opening live instrument…';bar.style.width='0';
  try{
    starting??=initialize().catch(e=>{starting=null;throw e;});
    const [loaded,gltf]=await Promise.all([rpc('load',{key,paused:true}),
      fetchGLB(key,f=>{if(token===busy)bar.style.width=Math.min(100,100*f)+'%';}),starting]);
    if(token!==busy)return;
    bind(gltf,loaded.info);info=loaded.info;
    buildTasks(c);buildManual();
    $('engine').textContent='MuJoCo 4.0.1 · running in your browser';
    if(live)setMode(true);
  }catch(e){
    if(token===busy){
      info=null;loadingKey=null;status.textContent=e.message+' · Try Rendered stills or retry Live 3D.';
    }
  }finally{if(busy===token)$('inspect').disabled=contacts.disabled=false;}
}

// Use the task's real commands and stop its controller at the still time.
// A rigid pose alone wouldn't restore the latch, vacuum, thread or grip state.
$('inspect').onclick=async()=>{
  const token=busy, im=catalog[current].images[$('image').value];
  wasRunning=false;
  await setMode(true);
  const active=()=>busy===token&&live&&info;
  if(!active())return;
  chooseView(im.view);
  $('controls').inert=true;$('inspect').disabled=true;
  try{
    if(!im.task){
      await rpc('reset',{paused:true});
      if(active()) {
        $('run').hidden=true;
        setLiveTask(current==='sink_1' ? basinViews[im.view] : undefined);
      }
      return;
    }
    $('loading').hidden=false;
    const status=$('loading').querySelector('span'),bar=$('loading').querySelector('i');
    status.textContent='Advancing to '+fmt(im.time_s,2)+' s';bar.style.width='0';
    let s = await startBaseline(im.task, true);
    const end=Math.min(Math.round((im.time_s-s.time)/.02),s.run.steps);
    while(active()&&s.run.step<end){
      s=(await rpc('stepFast',{ticks:Math.min(30,end-s.run.step)})).state;
      if(active())bar.style.width=(100*s.run.step/end)+'%';
    }
  }catch(e){if(active())showError(e.message);}
  finally{
    if(token===busy){
      $('controls').inert=$('inspect').disabled=false;
      $('loading').hidden=true;buildManual();
    }
  }
};

function buildTasks(c) {
  $('tasks').replaceChildren(...c.tasks.map(t => h('div', { className: 'task' },
    h('div', {}, h('b', { textContent: t.title }), ...(t.description ? [h('p', { textContent: t.description })] : []), h('small', { textContent: `${t.id} · native baseline ${t.native.success ? 'succeeds' : 'fails'} in ${t.native.duration_s} s` })),
    h('button', { className: 'primary', textContent: 'Run baseline', onclick: () => {
      $('run').hidden = false;
      $('runtext').textContent = 'Starting…';
      if(info.meta.switches) chooseView(closeUps[t.id] || closeUps[current]);
      startBaseline(t.id).catch(e => showError(e.message));
    } }))));
}

// ------------------------------------------------------------------ manual controls
const sliders = []; let fxPose = null;
function angles([w,x,y,z]){
  const e=new THREE.Euler().setFromQuaternion(new THREE.Quaternion(x,y,z,w),'ZYX');
  return [e.x,e.y,e.z].map(THREE.MathUtils.radToDeg);
}
function slider(label, min, max, step, value, toText, oninput) {
  const out = h('output'), input = h('input', { type: 'range', min, max, step, value });
  const show = () => { out.textContent = toText(+input.value); }; show();
  input.oninput = () => { show(); oninput(+input.value); };
  const el = h('div', { className: 'ctl' }, h('label', {}, h('span', { textContent: label }), out), input);
  return { el, input, show };
}
const press=name=>manual('press',{name});

function stationControls(meta) {
  const buttons=$('switches');
  buttons.replaceChildren();
  buttons.hidden=!Object.keys(meta.switches||{}).length;
  if(buttons.hidden)return;
  const row=h('div',{className:'row'});
  buttons.append(row,h('output',{id:'station-status','ariaLive':'off'}));
  for(const [name,spec] of Object.entries(meta.switches)) {
    const force=spec.threshold*spec.stiffness;
    const button=h('button',{id:name,textContent:spec.label,title:'Spring threshold · '+force.toFixed(1)+' N',
      onclick:()=>press(name)});
    if(spec.valve) {
      button.textContent='Hold '+spec.label.replace(' trigger','');
      button.onpointerdown=e=>{
        button.setPointerCapture(e.pointerId);
        send({[name]:spec.stroke});
      };
      button.onlostpointercapture=()=>send({[name]:0});
      button.onclick=e=>{if(!e.detail)press(name);};
    }
    row.append(button);
  }
  if(meta.switches.stop_btn)row.append(h('button',{id:'release_stop',textContent:'Twist to reset',onclick:()=>press('release_stop')}));
  if(meta.microscope) {
    row.append(h('button',{id:'scope-align',textContent:'Align microscope',onclick:()=>send({boom:meta.microscope.angle})}),
               h('button',{textContent:'Park arm',onclick:()=>send({boom:0})}),
               h('button',{textContent:'Camera view',onclick:()=>chooseView('#0')}));
  }
}

function updateSwitches(s) {
  const st=s.station;
  if(!st || $('switches').hidden)return;
  const mark=(id,on)=>$(id).setAttribute('aria-pressed',String(on));
  const status=$('station-status');
  if(current==='mla') {
    mark('light_btn',st.lamp);
    mark('vacuum_btn',st.suction);
    mark('stop_btn',st.stop);
    $('release_stop').hidden=!st.stop;
    $('window_btn').disabled=$('vacuum_btn').disabled=st.stop;
    status.textContent=(st.stop?'Stopped · ':'')+
      (st.sealed?'Sample held':st.suction?'Vacuum on · port open':'Vacuum off')+
      ' · '+fmt(st.pressure)+' kPa gauge';
  } else if(st.scope) {
    mark('pump_btn',st.pump);
    $('pump_btn').disabled=s.q.viewport>=.005 && !st.pump;
    $('scope-align').disabled=s.q.hood<.388 || s.q.viewport<1.65;
    status.textContent=(st.pump?'Pumping':st.pressure<101?'Venting':'Vented')+' · '+fmt(st.pressure)+' kPa absolute · '+
      (st.pump?'Vent to unlock lid':st.pressure<101?'Waiting for vent':s.q.hood<.388?'Retract hood to lift lid':s.q.viewport<1.65?'Lift lid to swing arm':
        'Focus error '+fmt(st.scope.z*1e6,0)+' µm');
  } else if(st.jets) {
    for(const key of ['water','gas'])mark(key+'_valve',st.jets[key]?.thrust>0);
    status.textContent=(st.atLimit?'Hose fully extended · ':'')+'DI '+fmt(st.jets.water?.flow??0)+' mL/s · N₂ '+fmt(st.jets.gas?.flow??0)+' L/min';
  }
}

// A short click on the visible cap runs the same force-limited fixture
// stroke as the control panel. Orbit gestures stay with OrbitControls.
let pointerStart;
$('canvas').addEventListener('pointerdown',e=>{pointerStart=[e.clientX,e.clientY];});
$('canvas').addEventListener('pointerup',e=>{
  if(!pointerStart || !live || !info?.meta.switches || e.button!==0 ||
     Math.hypot(e.clientX-pointerStart[0],e.clientY-pointerStart[1])>4)return;
  const rect=renderer.domElement.getBoundingClientRect();
  const ray=new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height),camera);
  const hit=ray.intersectObjects(model.nodes.map(n=>n.node),true)[0];
  for(let node=hit?.object;node;node=node.parent) {
    const name=node.name;
    if(name==='release_stop'){press(latest.station.stop?'release_stop':'stop_btn');return;}
    if(info.meta.switches[name]){press(name);return;}
  }
});

function buildManual() {
  sliders.length = 0; const box = $('manual'); box.replaceChildren();
  const meta = info.meta, ranges = info.ranges, controls = meta.controls || [];
  const names = Object.keys(info.drives), done = new Set();
  stationControls(meta);
  const drivesBox = h('div');
  for (const name of names) {
    if(done.has(name) || name==='release_stop' || (meta.switches?.[name] && !meta.switches[name].valve))continue;
    const pair = name.includes('_left_') ? name.replace('_left_', '_right_') : null, group = pair && names.includes(pair) ? [name, pair] : [name];
    group.forEach(n => done.add(n));
    const ctl = controls.find(c => name.startsWith(c.link)), [lo, hi, jtype] = ranges[name];
    let label = ctl ? ctl.name : name.replace(/_/g, ' '); if (group.length > 1) label = label.replace(/ left$/i, '') + ' (both pads)';
    const hinge = jtype === 3, unit = ctl?.display_unit === 'rev' ? 'rev' : hinge ? '°' : 'mm', scale = unit === 'rev' ? 1 / (2 * Math.PI) : hinge ? 180 / Math.PI : 1000;
    const plate=meta.plates?.some(p=>p.joint===name);
    const readout=plate ? v=>v===0?'Off':fmt(24+80*v,0)+' °C' :
      v=>fmt(v * scale, unit === 'mm' ? 2 : unit === 'rev' ? 3 : 1) + ' ' + unit;
    const s = slider(label, lo, hi, plate ? 1/80 : name==='focus' ? .000001 : name==='boom' ? .00001 : (hi-lo)/400, latest?.targets?.[name] ?? 0, readout,
      v => send(Object.fromEntries(group.map(n => [n, v]))));
    s.name = name;
    sliders.push(s);
    (meta.microscope && ['hood','viewport','boom','focus'].includes(name)?$('switches'):drivesBox).append(s.el);
  }
  if (drivesBox.children.length) box.append(h('div', { className: 'group' }, h('h3', { textContent: 'Bench actuators' }), drivesBox));
  if (meta.fixture) {
    const fx = meta.fixture, [lo, hi] = fx.workspace_m, g = h('div', { className: 'group' }, h('h3', { textContent: 'Hand fixture' }));
    const sites = latest?.fixture?.sites || [];
    g.append(h('div', { className: 'row' }, ...sites.map(st => h('button', { textContent: 'Go to ' + st.name.replace(/_/g, ' '), onclick: () => {
      if(current==='sink_1') {
        const body = meta.fixture.targets.find(t => t.name===st.name).body;
        setLiveTask(meta.sprays.some(s => s.key===body) ? 'sink_1.'+body : 'sink_1.uncover');
      }
      $('marker').checked=true;
      model.fx.visible=true;
      redraw=true;
      fxPose.pos = latest.fixture.sites.find(x => x.name===st.name).pos;
      sendPose();
    } })),
      h('button', { id: 'gripbtn', textContent: 'Grip', onclick: () => send({ grip: !latest?.fixture?.gripped }) })));
    fxPose = { pos: latest.fixture.target.slice(), rpy: angles(latest.fixture.quat) };
    const axes = ['X', 'Y', 'Z'];
    fxPose.sliders = axes.map((a, i) => slider(a, lo[i], hi[i], .0005, fxPose.pos[i], v => fmt(v * 1000, 1) + ' mm', v => { fxPose.pos[i] = v; sendPose(); }));
    fxPose.rot = ['Roll (x)', 'Pitch (y)', 'Yaw (z)'].map((a, i) => slider(a, -180, 180, 1, fxPose.rpy[i], v => fmt(v, 0) + '°', v => { fxPose.rpy[i] = v; sendPose(true); }));
    g.append(...fxPose.sliders.map(s => s.el), ...fxPose.rot.map(s => s.el), h('p', { className: 'note', textContent: 'Go to a grip site, press Grip, then move or tilt. The fixture moves at its rated speed; the gripped object follows through a weld, so contacts still act.' }));
    box.append(g);
  }
  if (!names.length && !meta.fixture) box.append(h('p', { className: 'note', textContent: 'No bench actuators on this instrument.' }));
}
function sendPose(withRot) {
  for (const [i, s] of fxPose.sliders.entries()) { s.input.value = fxPose.pos[i]; s.show(); }
  const action = { tool_position: fxPose.pos.slice() };
  if (withRot || fxPose.rpy.some(x => x)) {
    const [r, p, y] = fxPose.rpy.map(x => x * Math.PI / 180), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r, p, y, 'ZYX'));
    action.tool_quaternion = [q.w, q.x, q.y, q.z];
  }
  send(action);
}
$('reset').onclick = async () => {
  const token = busy;
  setLiveTask();
  await rpc('reset');
  if(token!==busy) return;
  buildManual();
  $('run').hidden = true;
};
$('pause').onclick = () => rpc('pause');

// ------------------------------------------------------------------ live readings
function updatePanel(s) {
  const rows = [['Simulated time', fmt(s.time, 2) + ' s'], ['Speed', s.paused ? 'paused' : fmt(100 * s.speed, 0) + '% of real time'], ['Contacts', s.ncon]];
  $('pause').textContent = s.paused ? 'Resume' : 'Pause';
  $('clock').textContent = `t = ${fmt(s.time, 2)} s${s.paused ? ' · paused' : ''}`;
  for (const [name, i] of Object.entries(info.drives)) {
    if(info.meta.switches?.[name] || name==='release_stop')continue;
    const plate=info.meta.plates?.find(p=>p.joint===name);
    if(plate){
      rows.push(['Plate '+plate.number+' surface',fmt(s.temperatures[plate.number-1],1)+' °C']);
      continue;
    }
    const hinge = info.ranges[name][2] === 3, q = s.q[name];
    if (q != null) rows.push([name.replace(/_/g, ' '), hinge ? fmt(q * 180 / Math.PI, 1) + '°' : fmt(q * 1000, 2) + ' mm']);
  }
  updateSwitches(s);
  if(s.station)rows.push(...stationRows(s.station));
  if (s.fixture) rows.push(['Fixture', s.fixture.gripped ? 'holding ' + s.fixture.holding : 'open']);
  if (s.liquid) { for (const [k, v] of Object.entries(s.liquid.volumes_mL)) rows.push([k + ' liquid', fmt(v, 1) + ' mL']); rows.push(['Spilled', fmt(s.liquid.spilled_mL, 2) + ' mL']); }
  if (s.beam) { const b = s.beam; rows.push(['Beam', b.on_target ? 'on target card' : b.on_mirror ? 'misses card' : 'misses mirror']); if (b.spot_uv_m) rows.push(['Spot (u, v)', `${fmt(b.spot_uv_m[0] * 1e3, 2)}, ${fmt(b.spot_uv_m[1] * 1e3, 2)} mm`]); }
  if(current==='mla'){
    const parked=Math.abs(s.q.stage_x)<.0001 && Math.abs(s.q.stage_y)<.0001;
    rows.push(['Interlock',!parked?'Park X and Y to open':s.q.sash<.6415?'Close window to move':'Stage ready']);
  }
  const op = info.meta.opening;
  if (op && s.drive_force && op.main_joint in s.drive_force) {
    // Effort the hand (the bench drive) is applying right now, and the largest so far since the last reset.
    const tq = s.drive_force[op.main_joint], arm = op.handle_arm_m;
    const peak = s.drive_peak?.[op.main_joint] ?? Math.abs(tq);
    const at = x => arm ? ` · ${fmt(x / arm, 0)} N at the handle` : '';
    const word = op.kind === 'hinged_lid' ? 'Lifting' : 'Opening';
    rows.push([word + ' effort now', `${fmt(tq, 1)} N·m${at(tq)}`], ['Largest effort so far', `${fmt(peak, 1)} N·m${at(peak)}`]);
  }
  if (s.seal) rows.push(['Lid seal', s.seal.stuck ? `stuck · resisting with ${fmt(-s.seal.seal_torque_N_m, 1)} of ${fmt(s.seal.breakaway_torque_N_m, 1)} N·m` : 'let go · the lid weight still has to be lifted']);
  if (s.vacuum) rows.push(['Vacuum', (s.vacuum.suction_on ? 'ON' : 'off') + ` · button ${fmt(s.vacuum.button_force_N, 2)} N · cup ${fmt(s.vacuum.cup_contact_N, 2)} N`]);
  if (s.dispense) {
    for (const [k, t] of Object.entries(s.dispense.tools)) if (t.force_N > .01 || t.pendant_uL > 0 || t.drops) rows.push([k, `${fmt(t.force_N, 1)}/${fmt(t.threshold_N, 1)} N${t.pendant_uL > 0 ? ' · drop ' + fmt(t.pendant_uL, 1) + ' µL' : ''}${t.drops ? ' · ' + t.drops + ' drops' : ''}`]);
    for (const [k, v] of Object.entries(s.dispense.received_mL)) if (v > 0) rows.push(['into ' + k, v < 1 ? fmt(v * 1000, 1) + ' µL' : fmt(v, 2) + ' mL']);
    rows.push(['Spilled', fmt(s.dispense.spilled_mL * 1000, 1) + ' µL']);
  }
  if (s.guard?.length) rows.push(['Refused', s.guard[s.guard.length - 1].reason]);
  $('readings').replaceChildren(...rows.flatMap(([k, v]) => [h('dt', { textContent: k }), h('dd', { textContent: v })]));
  if (s.run) {
    const r = s.run; $('run').hidden = false; $('run').querySelector('.progress i').style.width = (100 * r.step / r.steps) + '%';
    const drift = `drift from native ${fmt(r.drift_m * 1e3, 3)} mm (max ${fmt(r.max_drift_m * 1e3, 3)})`;
    $('runtext').innerHTML = r.done
      ? `<b>${r.task}</b> finished at ${fmt(s.time, 2)} s. Native run: <span class="${r.native.success ? 'ok' : 'bad'}">${r.native.success ? 'success' : 'failed: ' + r.native.failure}</span> in ${r.native.duration_s} s. Live ${drift}. Press Resume to keep simulating or Reset.`
      : `Replaying the native controller for <b>${r.task}</b> · ${drift}`;
  }
  if (s.fixture) {
    const b = document.getElementById('gripbtn'); if (b) b.textContent = s.fixture.gripped ? 'Release' : 'Grip';
    if (fxPose && !s.run && document.activeElement?.type !== 'range') fxPose.pos = s.fixture.target.slice();
  }
  if (s.run && fxPose && s.fixture) {
    fxPose.pos=s.fixture.target.slice();
    fxPose.rpy=angles(s.fixture.quat);
    for(const [list,values] of [[fxPose.sliders,fxPose.pos],[fxPose.rot,fxPose.rpy]]){
      for(const [i,sl] of list.entries()){sl.input.value=values[i];sl.show();}
    }
  }
  for (const sl of sliders) if (document.activeElement !== sl.input && s.targets[sl.name] != null) { sl.input.value = s.targets[sl.name]; sl.show(); }
}

select(query.get('scene')||location.hash.slice(1),query.get('still'));
