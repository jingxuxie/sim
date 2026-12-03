import {read} from './loader.mjs?v=5';
import {trace} from './trace.mjs?v=5';
import {drawSpectrum,drawCamera,drawPolarization} from './readout.mjs?v=4';
import {makeControls} from './controls.mjs?v=5';

const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const names={'montana':'Montana Cryostation','atto-free':'attoDRY2100 · Free space','atto-fiber':'attoDRY2100 · Fiber'};
const name=Object.hasOwn(names,params.get('setup'))?params.get('setup'):'montana';
document.querySelector('nav [href="?setup='+name+'"]').setAttribute('aria-current','page');
document.querySelector('[data-frame=board]').hidden=name==='montana';
document.querySelector('[data-frame=imaging]').hidden=name!=='montana';
$('broadband-key').hidden=name!=='montana';
document.title=$('heading').textContent=names[name];
const hardwareView=params.get('view')==='hardware';
if(hardwareView)$('stills').value='hardware';
$('poster').src='data/'+(hardwareView?'hardware':name+'-preview')+'.jpg?v=3';

function warn(e){
 $('status').textContent='Check setup';
 $('tip').hidden=false;$('tip').textContent=e.message||e;
 console.error(e);
}

const graph=import('./view.mjs?v=5');
const number=(v)=>Number(v.toPrecision(4)).toString();
function power(p){
 for(const u of ['mW','µW','nW','pW','fW']){
   if(!p||p>.999||u==='fW')return number(p)+' '+u;
   p*=1000;
 }
}

async function open(){
 const spec=JSON.parse(await read(name,'json'));
 let state=spec.start,result,view,part,updateControls,beamList=[],pending=[],busy=true;
 const worker=new Worker('./worker.mjs?v=3',{type:'module'});
 worker.postMessage({spec:{...spec,shapes:null,start:null,bodies:spec.bodies.map(({id})=>({id}))}});
 const parts=Object.fromEntries(spec.components.map(c=>[c.id,c]));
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
   if(['sample','detector','fiber_in'].includes(s.kind))$('detector').add(new Option(caption(s.id),s.id));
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
    return note('Flip “Select detection train” Out to send light to FLIR.','collect_pick');
  if(!signal&&!montana&&state.q['img_pick.flip']>89)
    return note('Set Imaging pickoff to In to send light to FLIR.','img_pick');
  const prefix=focused?focused[0].toUpperCase()+focused.slice(1)+' only. ':'';
  if(incoming.some(h=>h.extended))
    return note(prefix+'LED light reaches the sample, but its reflection does not reach FLIR.');
  const led=sites[montana?'led2.optic':'led.optic'];
  if(montana&&state.q['led2_bs.flip']>89)
    return note(prefix+'For a sample image, put the LED 2 combiner In and turn on LED 2.','led2_bs');
  if(!enabled(led)){
    const back=result.hits[led.id]?.some(h=>h.pl)?' Blue arrows show light returning to it.':'';
    return note(prefix+source({source:led.id})+' is off.'+back+' Turn it on to see the sample.',led.comp);
  }
  return note(prefix+'No wide-field illumination at the sample. Check the LED power and path.',led.comp);
 }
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
  const camera=id==='flir.optic',spectrum=parts[sites[id].comp].kind==='spec';
  $('camera-note').hidden=!camera;
  const missed=spectrum&&!h?(result.hits[id]||[]).filter(ray=>ray.outsideWindow)
       .sort((a,b)=>b.power-a.power)[0]:null;
  $('spectral-gap').hidden=!missed;
  screen.hidden=!!missed||!camera&&!spectrum;
  const extra=!h?'':id==='apd.optic'?number(h.rate)+' photons/s':
     id==='cryo.sample'?power(h.emitted||0)+' collected PL':
     (h.plPower?power(h.plPower)+' PL':number(h.wavelength)+' nm');
  $('output').textContent=h?power(h.power)+' · '+extra:missed?'No signal in window':'No signal';
  if(missed){
   $('rejected').textContent=kind(missed)+' at '+number(missed.wavelength)+' nm';
   $('band').textContent='Outside '+sites[id].name.toUpperCase()+' window: '+
        missed.outsideWindow.map(v=>v.toFixed(1)).join('–')+' nm';
   return;
  }
  if(camera){drawCamera(screen,h,result);cameraNote(h,incoming);}
  if(spectrum)drawSpectrum(screen,h);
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
 function apply(){
  result=trace(spec,state);
  monitor();report();view?.update(state,result);
  if(!pending.length)updateControls?.(state);
 }
 function show(live=true){
  if(live)$('stills').value='live';
  const still=$('stills').value;
  $('poster').hidden=!!view&&still==='live';
  const hardware=still==='hardware';
  $('models').hidden=!hardware;$('layers').hidden=hardware;
  $('poster').alt=hardware?'Filter wheel, continuous ND filter and wave plate mount, left to right':'Bench preview';
  if(still!=='live')$('poster').src='data/'+(hardware?'hardware':name+still)+'.jpg?v=3';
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
  $('notice').hidden=true;
  part=parts[id];
  if(!Array.from($('parts').options).some(e=>e.value===id)){
    $('search').value='';list();
  }
  $('parts').value=id;
  view?.select(id);
  if(fly)frame(socket?.id||id);
  const type=part.variant==='led'?'imaging LED':part.variant==='wl'?'focused source':part.kind.replaceAll('_',' ');
  $('meta').textContent=part.group+' · '+type+' · '+id;
  $('raypick').replaceChildren();
  updateControls=makeControls($('controls'),part,spec,state,emit,{socket,frame,select});
  if(result)report();
 }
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
  if(j&&!j.socket&&!fly)emit({flip:j.id});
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
   worker.postMessage({dt:Math.min(.15,(now-clock)/1000)});
   clock=now;
 }
 function dispatch(){
   if(!state.moving||document.hidden)clock=0;
   if(busy)return;
   if(pending.length){busy=true;worker.postMessage(pending.shift());}
   else if(state.moving&&!document.hidden){
    clock||=performance.now();
    raf||=requestAnimationFrame(tick);
   }
 }
 document.addEventListener('visibilitychange',dispatch);
 function emit(change){
   show();
   $('switched').textContent='';
   $('notice').hidden=true;
   if(change.settings){
    for(const [id,values] of Object.entries(change.settings)){
      state.settings[id]={...state.settings[id],...values};
    }
    apply();return;
   }
   const key=Object.keys(change.q||{}).join();
   if(key&&key===Object.keys(pending.at(-1)?.q||{}).join())pending.pop();
   pending.push(change);dispatch();
 }

 function reset(index){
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
   if(data.error){warn(data.error);return;}
   const old=state.driver,d=data.state.driver;
   state={...data.state,poses:{...state.poses,...data.state.poses},settings:state.settings};
   if(data.notice){
    $('notice').textContent=data.notice;$('notice').hidden=false;
    $('notice').scrollIntoView({block:'nearest'});
   }
   $('controls').disabled=false;
   $('status').textContent='Live · MuJoCo';
   apply();
   if(d&&d.joint.startsWith(part.id+'.')&&(old?.joint!==d.joint||old.tool!==d.tool))frame(d.joint);
   dispatch();
 };
 list();
 const preset=spec.presets[+params.get('route')];
 const ledView=preset?.settings['led2.optic']?.on;
 const broadbandView=name==='montana'&&preset?.detector==='flir.optic'&&preset.q['pump_pick.flip']===90;
 const defaultPart=name==='atto-fiber'?'quarter':name==='atto-free'?'vnd':
   broadbandView?'wl':ledView?'led2':'pump_pick';
 const socket=spec.joints.find(j=>j.socket&&j.id===params.get('socket'));
 select(socket?.comp||(Object.hasOwn(parts,params.get('part'))?params.get('part'):defaultPart),false,socket);
 if(+params.get('route')>0)reset(+params.get('route'));
 apply();
 window.spectroscopy={spec,get state(){return state;},get result(){return result;},
                      get view(){return view;},emit,reset,select};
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
}
open().catch(warn);
