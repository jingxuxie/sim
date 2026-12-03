import {read} from './loader.mjs?v=7';
import {trace} from './trace.mjs?v=7';
import {drawSpectrum,drawCamera,drawPolarization} from './readout.mjs?v=7';
import {makeControls,toggleDrawer} from './controls.mjs?v=8';
import {cardControls,cardStatus,drawPad,stopPicking} from './card-ui.mjs?v=6';

const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const names={'montana':'Montana Cryostation','atto-free':'attoDRY2100 · Free space','atto-fiber':'attoDRY2100 · Fiber'};
const taskId=params.get('task');
const name=Object.hasOwn(names,params.get('setup'))?params.get('setup'):
  taskId?.startsWith('ab.')?'atto-fiber':taskId?.startsWith('af.')?'atto-free':'montana';
document.querySelector('.bench-tasks').href='tasks/?setup='+name;
document.querySelector('nav [href="?setup='+name+'"]').setAttribute('aria-current','page');
document.querySelector('[data-frame=board]').hidden=name==='montana';
document.querySelector('[data-frame=imaging]').hidden=name!=='montana';
$('broadband-key').hidden=name!=='montana';
document.title=$('heading').textContent=names[name];
const hardwareView=params.get('view')==='hardware';
if(hardwareView)$('stills').value='hardware';
$('poster').src='data/'+(hardwareView?'hardware':name+'-preview')+'.jpg?v=7';

function warn(e){
 $('status').textContent='Check setup';
 $('tip').hidden=false;$('tip').textContent=e.message||e;
 console.error(e);
}

const graph=import('./view.mjs?v=8');
const number=(v)=>Number(v.toPrecision(4)).toString();
function power(p){
 for(const u of ['mW','µW','nW','pW','fW']){
   if(!p||p>.999||u==='fW')return number(p)+' '+u;
   p*=1000;
 }
}

async function open(){
 const spec=JSON.parse(await read(name,'json'));
 let state=spec.start,result,reference,view,part,updateControls,beamList=[],pending=[],busy=true;
 let benchmark,inflight,challengeVersion=0;
 const worker=new Worker('./worker.mjs?v=8',{type:'module'});
 worker.postMessage({spec:{...spec,shapes:null,start:null,bodies:spec.bodies.map(({id})=>({id}))}});
 const parts=Object.fromEntries(spec.components.map(c=>[c.id,c]));
 $('drawer-hint').hidden=!parts.drawer;
 const sites=Object.fromEntries(spec.sites.map(s=>[s.id,s]));
 function caption(id){
  const s=sites[id],c=parts[s.comp];
  if(id==='cryo.sample')return 'Sample';
  if(id.startsWith('x3.'))return 'InSight · '+(s.name==='red'?'tunable':'fixed');
  if(s.kind==='detector'&&c.kind==='spec')return (c.id==='streak'?'Streak arm':'Spectrometer')+' · '+s.name.toUpperCase();
  return c.title+(s.name==='optic'?'':' · '+s.name);
 }
 spec.presets.forEach((p,i)=>$('route').add(new Option(p.title,i)));
 for(const s of spec.sites){
   if(['sample','detector','fiber_in','card'].includes(s.kind))$('detector').add(new Option(caption(s.id),s.id));
   if(s.kind==='source')$('stream').add(new Option(caption(s.id),s.id));
 }
 $('detector').value=spec.presets[0].detector;

 function source(h){
  if(h.convertedAt)return 'OPO';
  if(h.source.startsWith('led'))return caption(h.source).split(' · ')[0];
  return h.source==='green.optic'?'DPSS':caption(h.source);
 }
 const enabled=s=>state.settings[s.id]?.on??s.on??true;
 const kind=h=>h.pl?'Emission':h.reflected?'Reflection':'Incident light';

 // Keep a detector's last successful path when it loses signal.
 const history=new Map();
 function walk(){
  const id=$('detector').value,menu=$('channels'),stop=$('stop');
  const misses=!result.signals[id]&&(result.hits[id]||[]).some(h=>h.outsideWindow);
  const hits=(result.hits[id]||[]).filter(h=>misses?h.outsideWindow:h.accepted>0)
    .sort((a,b)=>Number(b.pl)-Number(a.pl)||b.power-a.power);
  const routes=hits.length?hits.map(hit=>{
    const path=[];
    for(let seg=hit;seg;seg=result.segments[seg.parent]){
     if(path.at(-1)!==seg.to)path.push(seg.to);
     path.push(seg.from);
    }
    return {path:path.reverse(),name:kind(hit)+' · '+source(hit)};
   }):history.get(id);
  if(hits.length&&!misses)history.set(id,routes);
  $('walk').hidden=!routes;
  if(!routes||!$('walk').open)return;
  $('history').textContent=misses?'Current route · outside detector window':
     hits.length?'Source → detector':'Last illuminated route · no signal now';
  const channel=menu.selectedOptions[0]?.text;
  menu.replaceChildren(...routes.map(({name},k)=>new Option(name,k)));
  menu.selectedIndex=Math.max(0,routes.findIndex(r=>r.name===channel));
  const route=routes[menu.selectedIndex].path,old=stop.selectedIndex;
  stop.replaceChildren(...route.map((site,i)=>new Option((i+1)+'. '+caption(site),site)));
  stop.selectedIndex=Math.min(route.length-1,Math.max(0,old));
 }
 function follow(inc){
  const menu=$('stop');
  menu.selectedIndex=Math.max(0,Math.min(menu.options.length-1,menu.selectedIndex+inc));
  const site=sites[menu.value];
  if(!view||!site)return;
  if(site.comp==='cryo'||parts[site.comp].kind==='spec')flag('cut',true);
  select(site.comp,true);
  if(site.id==='cryo.sample'||site.id==='cryo.objective')frame('sample');
 }
 $('walk').ontoggle=walk;$('channels').onchange=walk;
 $('stop').onchange=()=>follow(0);$('prev').onclick=()=>follow(-1);$('next').onclick=()=>follow(1);
 $('tune').onclick=()=>{
  select(sites[$('detector').value].comp);
  $('controls').querySelector('[aria-label="Center wavelength (nm)"]').focus();
 };
 function cameraNote(signal,incoming){
  const lines=signal?.lines||[];
  const field=lines.filter(l=>l.reflected&&l.imaging?.wide);
  const spots=new Set(lines.filter(l=>l.reflected&&l.imaging&&!l.imaging.wide)
    .map(l=>l.broadband?'broadband spot':'laser spot'));
  const focused=[...spots].join(' + ');
  const find=$('find-optic');
  function note(text,part){
   $('image-mode').textContent=text;
   find.hidden=!part;
   if(part){
    find.textContent=part==='collect_pick'?'Find mirror':'Find '+parts[part].title.split(' · ')[0];
    find.onclick=()=>select(part,true);
   }
  }
  if(field.length){
    const names=[...new Set(field.map(source))].join(' + ');
    return note('Sample image · '+names+' reflection'+(focused?' + '+focused:''));
  }
  const montana=name==='montana';
  if(!signal&&montana&&state.q['collect_pick.flip']<1)
    return note('Flip “Select detection train” Out to send light to the camera.','collect_pick');
  if(!signal&&!montana&&state.q['img_pick.flip']>89)
    return note('Set Imaging pickoff to In to send light to the camera.','img_pick');
  const prefix=focused?focused[0].toUpperCase()+focused.slice(1)+' only. ':'';
  const card=Object.keys(state.cards||{}).find(tool=>result.hits[tool+'.optic']?.length);
  if(card)return note(prefix+card.toUpperCase()+' is intercepting light. Check the card position.',card);
  if(incoming.some(h=>h.extended))
    return note(prefix+'LED light reaches the sample, but its reflection does not reach the camera.');
  const led=sites[montana?'led2.optic':'led.optic'];
  if(montana&&state.q['led2_bs.flip']>89)
    return note(prefix+'For a sample image, put the LED 2 combiner In and turn on LED 2.','led2_bs');
  if(!enabled(led)){
    const back=result.hits[led.id]?.some(h=>h.pl)?' Blue arrows show light returning to it.':'';
    return note(prefix+source({source:led.id})+' is off.'+back+' Turn it on to see the sample.',led.comp);
  }
  return note(prefix+'No wide-field illumination at the sample. Check the LED power and path.',led.comp);
 }
 let previousMonitor;
 function inspectCard(tool){
  $('detector').value=tool+'.optic';monitor();
  select(tool,true);
 }
 let inspectPeak;
 function monitor(){
  walk();
  const sample=result.signals['cryo.sample'];
  const incoming=(result.hits['cryo.sample']||[]).filter(h=>h.accepted>0&&!h.pl&&!h.reflected);
  const pumps=new Set(incoming.map(h=>source(h)+(h.broadband?'':' '+number(h.wavelength)+' nm')));
  $('excitation').textContent='At sample: '+(sample?[...pumps].join(' + '):'No illumination');
  $('sample-note').hidden=!sample||sample.excitablePower>0;
  if(!$('sample-note').hidden)$('sample-note').textContent=
    'This sample needs a wavelength below '+number(sample.emission)+' nm to emit.';
  const id=$('detector').value,h=result.signals[id],screen=$('screen');
  const atSample=id==='cryo.sample'&&!!h;
  $('sample-pol').hidden=!atSample;
  if(atSample)$('sample-pol').textContent='Normalized Stokes · S₁ = Q · S₂ = U · S₃ = V';
  const camera=id==='flir.optic',spectrum=parts[sites[id].comp].kind==='spec';
  const card=sites[id].kind==='card';
  if(!card)previousMonitor=id;
  $('card-note').hidden=!card;
  $('camera-note').hidden=!camera;
  const stats=h?.spectrum,zoom=!!stats?.plSNR&&(inspectPeak??(stats.plSNR<35));
  $('spectrum-note').hidden=!stats;
  if(stats){
    const snr=stats.wanted?(stats.plSNR?'PL':'Source')+' SNR '+number(stats.snr):'No pumped signal';
    const led=stats.ledPower?' · LED background '+power(stats.ledPower):'';
    $('spectrum-stats').textContent=snr+' · Resolution '+stats.resolution.toFixed(3)+' nm'+led;
    $('zoom-peak').hidden=!stats.plSNR;
    $('zoom-peak').textContent=zoom?'Full spectrum':'Inspect PL';
    $('zoom-peak').onclick=()=>{inspectPeak=!zoom;monitor();};
  }
  const missed=spectrum&&!h?(result.hits[id]||[]).filter(ray=>ray.outsideWindow)
       .sort((a,b)=>b.power-a.power)[0]:null;
  $('spectral-gap').hidden=!missed;
  screen.hidden=!!missed||!camera&&!spectrum&&!card&&!atSample;
  if(atSample)drawPolarization(screen,h.stokes);
  const extra=!h?'':id==='apd.optic'?number(h.rate)+' photons/s':
     id==='cryo.sample'?power(h.emitted||0)+' collected PL':
     (h.plPower?power(h.plPower)+' PL':number(h.wavelength)+' nm');
  $('output').textContent=h?power(h.power)+' · '+extra:missed?'No signal in window':'No signal';
  // Keep the position readout visible above the bench controls when a
  // different component (typically an upstream mirror) is selected.
  for(const {tool,chip} of cardChips){
   chip.hidden=!state.cards?.[tool];
   if(!chip.hidden){
    const id=tool+'.optic';
    chip.textContent=tool.toUpperCase()+' · '+cardStatus(result.signals[id],result.hits[id]);
   }
  }
  if(card){
    const tool=sites[id].comp,c=parts[tool],held=state.cards?.[tool],hits=result.hits[id];
    const adjust=spec.joints.find(j=>j.id===held?.gap.steer+'.tip');
    $('card-adjust').hidden=!adjust;
    $('card-adjust').onclick=()=>picked(adjust.comp,true,adjust);
    $('card-frame').onclick=()=>inspectCard(tool);
    $('card-frame').textContent=held?'Inspect card':'Use card';
    $('card-park').hidden=!held;
    $('card-park').onclick=()=>emit({card:{tool,park:true}});
    $('card-status').textContent=held||hits?.length?cardStatus(h,hits):'In the stand';
    $('output').textContent=h?power(h.power)+' in band · '+number(h.wavelength)+' nm':
      hits?.length?'Beam blocked · no glow':'No signal';
    drawPad(screen,c,hits);
    return;
  }
  if(missed){
   $('rejected').textContent=kind(missed)+' at '+number(missed.wavelength)+' nm';
   $('band').textContent='Outside '+sites[id].name.toUpperCase()+' window: '+
        missed.outsideWindow.map(v=>v.toFixed(1)).join('–')+' nm';
   return;
  }
  if(camera){drawCamera(screen,h,result);cameraNote(h,incoming);}
  if(spectrum)drawSpectrum(screen,h,zoom);
 }
 function probe(){
  const l=beamList[+$('raypick').value];
  if(!l)return;
  const entering=sites[l.to]?.comp===part.id;
  const site=entering?l.to:l.from;
  const hit=entering?result.hits[site].find(h=>h.from===l.from&&h.source===l.source&&h.power===l.power):null;
  const radius=hit?.fieldRadius??(entering?l.w1:l.w0);
  const band=number(l.wavelength)+' nm'+(l.broadband?' center · '+number(l.fwhm)+' nm FWHM':'');
  const size=radius<1?number(radius*1000)+' µm':number(radius)+' mm';
  const values=[band,power(l.power),'r = '+size];
  if(hit)values.push('Offset ('+hit.uv.map(number).join(', ')+') mm',power(hit.accepted)+' accepted');
  $('spot').textContent=values.join(' · ');
  if($('ray').open)drawPolarization($('ellipse'),l.stokes);
 }
 function report(){
  if(!part)return;
  const id=part.id,isLocal=s=>sites[s]?.comp===id;
  // Outgoing rays first so the effect of a waveplate is visible immediately.
  beamList=result.segments.filter(l=>isLocal(l.from)||isLocal(l.to))
     .sort((a,b)=>isLocal(b.from)-isLocal(a.from)||b.power-a.power);
  const selector=$('raypick'),still=selector.selectedOptions[0]?.text;
  selector.replaceChildren(...beamList.map((l,i)=>{
    const tag=l.pl?'Emission':l.reflected?'Reflection':source(l);
    const way=isLocal(l.from)?'Out → '+(l.to?caption(l.to):l.blocked?parts[l.blocked]?.title:'Escapes'):'In ← '+caption(l.from);
    return new Option(way+' · '+tag,i);
  }));
  for(const e of selector.options)if(e.text===still){selector.value=e.value;break;}
  $('ray').hidden=!beamList.length;
  const returnOnly=part.kind==='laser'&&beamList.length&&!beamList.some(l=>isLocal(l.from));
  $('arrival').textContent=!beamList.length?
   (spec.sites.some(s=>s.comp===id)?'No beam at this optic':''):
   (returnOnly?'Incoming light only: ':'Strongest beam: ')+power(Math.max(...beamList.map(l=>l.power)));
  probe();
 }
 $('detector').onchange=monitor;$('raypick').onchange=probe;$('ray').ontoggle=probe;
 const cardChips=spec.components.filter(c=>c.kind==='card').map(c=>{
  const chip=document.createElement('button');
  chip.style.setProperty('--pad',c.pad);chip.hidden=true;
  chip.onclick=()=>inspectCard(c.id);
  chip.title='Inspect or return '+c.id.toUpperCase();
  $('held').append(chip);
  return {chip,tool:c.id};
 });
 function apply(newPreset=false,action){
  result=trace(spec,state);
  if(newPreset||!reference)reference=result.segments;
  monitor();report();view?.update(state,result);
  if(!pending.length)updateControls?.(state);
  benchmark?.assess(state,result,action);
 }
 function show(live=true){
  if(live)$('stills').value='live';
  const still=$('stills').value;
  $('poster').hidden=!!view&&still==='live';
  const hardware=still==='hardware';
  $('models').hidden=!hardware;$('layers').hidden=hardware;
  $('held').hidden=still!=='live';
  $('poster').alt=hardware?'Filter wheel, continuous ND filter and wave plate mount, left to right':
     still==='tools'?'Two screwdrivers, two Allen keys and three laser viewing cards':'Bench preview';
  if(still!=='live'){
    stopPicking(view);
    $('poster').src='data/'+(hardware||still==='tools'?still:name+still)+'.jpg?v=7';
  }
 }
 $('stills').onchange=()=>show(false);
 show(false);
 function flag(key,val){
  show();view.flags[key]=val;
  document.querySelector('[data-flag='+key+']').setAttribute('aria-pressed',val);
  view.redraw(key!=='beam');
 }
 function frame(k){
  show();
  if(k==='tools')select('rack');
  if(k==='sample'){flag('cut',true);select('cryo');}
  view?.frame(k);
 }

 function list(search=''){
  const key=search.toLowerCase().trim(),groups=new Map();
  for(const c of spec.components){
   if(key&&![c.title,c.group,c.kind,c.id].some(s=>s.toLowerCase().includes(key)))continue;
   if(!groups.has(c.group)){
     const node=document.createElement('optgroup');node.label=c.group;
     groups.set(c.group,node);
   }
   groups.get(c.group).append(new Option(c.title,c.id));
  }
  $('parts').replaceChildren(...groups.values());
  if(!groups.size)$('parts').add(new Option('No matches',''));
 }
 function select(id,fly=false,socket){
  if(!Object.hasOwn(parts,id))return;
  stopPicking(view);
  $('notice').hidden=true;
  part=parts[id];
  if(!Array.from($('parts').options).some(e=>e.value===id)){
    $('search').value='';list();
  }
  $('parts').value=id;
  view?.select(id);
  if(fly)frame(socket?.id||id);
  const type=part.variant==='led'?'imaging LED':part.variant==='wl'?'focused source':part.kind.replaceAll('_',' ');
  $('meta').textContent=part.group+' · '+type+' · '+id.replace(/^flir/,'camera');
  $('raypick').replaceChildren();
  if(part.kind==='card'){
    updateControls=null;
    cardControls($('controls'),part,{spec,sites,caption,state,reference,result,
                                      emit,frame,flag,getView:()=>view});
  }else updateControls=makeControls($('controls'),part,spec,state,emit,{socket,frame,select,benchmark});
  if(result)report();
  if(['rack','driver','card_rack','card'].includes(part.kind)&&matchMedia('(min-width:841px)').matches)
   $('controls').scrollIntoView({block:'nearest'});
 }
 document.addEventListener('keydown',e=>{if(e.key==='Escape')stopPicking(view);});
 let switchTimer;
 function picked(id,fly,j,switches){
  if(state.driver?.tool===id){
   j=spec.joints.find(s=>s.id===state.driver.joint);
   id=j.comp;
  }
  select(id,fly,j?.socket?j:null);
  if(switches&&!fly){
    const on=!switches.every(enabled);
    emit({settings:Object.fromEntries(switches.map(s=>[s.id,{on}]))});
    const s=switches[0],label=switches.length>1?'InSight · both outputs':
      s.opo?'OPO output':caption(s.id);
    const noPump=s.opo&&on&&!result.segments.some(l=>l.convertedAt===s.id);
    const zero=on&&switches.every(s=>(state.settings[s.id]?.power??s.power)===0);
    $('switched').textContent=label+' · '+(on?'On':'Off')+
       (noPump?' · No pump light':zero?' · 0 mW':'');
    clearTimeout(switchTimer);
    switchTimer=setTimeout(()=>$('switched').textContent='',2100);
  }
  if(j&&!j.socket&&!fly){
    if(j.id==='drawer.pull')toggleDrawer(state,parts.drawer,emit);
    else emit({flip:j.id});
  }
  if(j?.socket)$('controls').querySelector('.fasteners')?.scrollIntoView({block:'nearest'});
 }
 $('parts').onchange=()=>select($('parts').value);
 $('search').oninput=e=>{
   list(e.target.value);
   if(!$('parts').value)return;
   select($('search').value?$('parts').value:part.id);
 };
 $('focus').onclick=()=>frame(part.id);
 $('stream').onchange=e=>{if(view){view.beamSource=e.target.value;view.beams();view.redraw();}};
 // One command in flight. While released or turning, use wall time instead
 // of frames so a slow display doesn't change the slip rate. Sleep at rest.
 let clock=0,raf=0;
 function tick(now){
   raf=0;
   if(busy||!state.moving||document.hidden)return;
   if(now-clock<1000/40){raf=requestAnimationFrame(tick);return;}
   busy=true;
   inflight={dt:Math.min(.15,(now-clock)/1000)*(benchmark?.speed||1)};
   worker.postMessage(inflight);
   clock=now;
 }
 function dispatch(){
   if(!state.moving||document.hidden)clock=0;
   if(busy)return;
   if(pending.length){busy=true;inflight=pending.shift();worker.postMessage(inflight);}
   else if(state.moving&&!document.hidden){
    clock||=performance.now();
    raf||=requestAnimationFrame(tick);
   }
 }
 document.addEventListener('visibilitychange',dispatch);
 function emit(change,demo=false,tween=demo){
   if(benchmark&&!benchmark.accept(change,demo)){
     updateControls?.(state);
     return;
   }
   show();
   $('switched').textContent='';
   $('notice').hidden=true;
   if(change.capture){
    if(!busy&&!pending.length&&!state.moving)benchmark?.assess(state,result,change);
    return;
   }
   if(change.settings){
    for(const [id,values] of Object.entries(change.settings)){
      state.settings[id]={...state.settings[id],...values};
    }
    apply(false,change);return;
   }
   const key=Object.keys(change.q||{}).join();
   if(key&&key===Object.keys(pending.at(-1)?.q||{}).join())pending.pop();
   pending.push(tween&&change.q?{...change,tween:true}:change);dispatch();
 }

 function reset(index){
   if(benchmark){benchmark.restart();return;}
   const p=spec.presets[index];
   if(!p)return;
   $('route').value=index;$('detector').value=p.detector;
   state.settings=structuredClone(p.settings);
   pending.length=0;
   emit({reset:index});
   select(part.id);
 }
 $('route').onchange=$('reset').onclick=()=>reset(+$('route').value);
 worker.onerror=e=>warn(e.message);
 worker.onmessage=({data})=>{
   busy=false;
   const action=inflight;inflight=null;
   if(data.error){warn(data.error);return;}
   const old=state.driver,d=data.state.driver,monitored=sites[$('detector').value].comp;
   const returned=state.cards?.[monitored]&&!data.state.cards?.[monitored];
   const wasOpen=$('placement')?.open;
   state={...data.state,poses:{...state.poses,...data.state.poses},settings:state.settings};
   const fresh=data.challenge&&action.version===challengeVersion;
   if(fresh){
     state.settings=data.challenge.settings;
     reference=data.challenge.reference;
     history.clear();
   }
   if(returned)$('detector').value=previousMonitor;
   if(data.placed)$('detector').value=data.placed+'.optic';
   if(data.notice){
    benchmark?.error(data.notice);
    $('notice').textContent=data.notice;$('notice').hidden=false;
    $('notice').scrollIntoView({block:'nearest'});
   }
   $('controls').disabled=false;
   $('status').textContent='Live · MuJoCo';
   apply(data.reset!==undefined,data.notice||fresh?undefined:action);
   if(fresh){
     benchmark.begin(reference);
     benchmark.assess(state,result);
   }
   if(data.placed){
     select(data.placed,true);
     $('placement').open=!!wasOpen;
     if(matchMedia('(min-width:841px)').matches)$('feedback').scrollIntoView({block:'nearest'});
   }else if(part.kind==='card'&&(returned||data.reset!==undefined)){
     select(part.id,!!returned);
   }
   if(d&&d.joint.startsWith(part.id+'.')&&(old?.joint!==d.joint||old.tool!==d.tool))frame(d.joint);
   dispatch();
 };
 list();apply();
 const preset=spec.presets[+params.get('route')];
 const ledView=preset?.settings['led2.optic']?.on;
 const broadbandView=name==='montana'&&preset?.detector==='flir.optic'&&preset.q['pump_pick.flip']===90;
 const defaultPart=name==='atto-fiber'?'quarter':name==='atto-free'?'vnd':
   broadbandView?'wl':ledView?'led2':'pump_pick';
 const alias=id=>id?.replace(/^camera(?=[._]|$)/,'flir');
 const socket=spec.joints.find(j=>j.socket&&j.id===alias(params.get('socket')));
 const requested=alias(params.get('part'));
 select(socket?.comp||(Object.hasOwn(parts,requested)?requested:defaultPart),false,socket);
 if(+params.get('route')>0)reset(+params.get('route'));
 window.spectroscopy={spec,get state(){return state;},get result(){return result;},
                      get view(){return view;},get benchmark(){return benchmark;},emit,reset,select};
 view=await (await graph).makeView($('view'),spec,picked);
 document.querySelectorAll('[data-frame]').forEach(b=>b.onclick=()=>frame(b.dataset.frame));
 document.querySelectorAll('[data-flag]').forEach(b=>b.onclick=()=>flag(b.dataset.flag,!view.flags[b.dataset.flag]));
 view.update(state,result);
 view.select(part.id);
 if(!hardwareView&&params.has('view'))frame(params.get('view'));
 else if(socket||params.has('part'))frame(socket?.id||part.id);
 else if(!hardwareView&&(ledView||broadbandView))frame(broadbandView?'plan':'imaging');
 if(socket&&matchMedia('(min-width:841px)').matches)$('controls').querySelector('.fasteners').scrollIntoView({block:'nearest'});
 show(false);
 if(taskId){
  const {player}=await import('./tasks/player.mjs?v=7');
  function taskFrame(key,detector){
    if(detector&&sites[detector]){$('detector').value=detector;monitor();}
    if(!key)return;
    const joint=spec.joints.find(j=>j.id===key&&j.socket);
    if(key==='sample'||key==='cryo')frame('sample');
    else if(joint)select(joint.comp,true,joint);
    else select(key,true);
    if(parts[key]?.kind==='spec')flag('cut',true);
    if(!document.querySelector('#brief')?.open)document.querySelector('aside').scrollTop=0;
  }
  benchmark=player(spec,{
    start(challenge){
      pending=[{challenge,version:++challengeVersion}];dispatch();
    },
    name:key=>key==='sample'?'Sample':parts[key.split('.')[0]]?.title??key,
    frame:taskFrame,send:emit,idle:()=>!busy&&!pending.length&&!state.moving,caption,power
  },taskId,Number(params.get('seed')||0),params.get('demo')==='1');
 }
}
open().catch(warn);
