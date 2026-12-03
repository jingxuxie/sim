// Same predicates for the browser, the headless fixture and native contacts.
// Optical powers are mW, radii mm. Sum the co-located Gaussian peak
// irradiances as a conservative upper bound (mW/µm²).
export const peak = sample=>(sample?.lines||[]).reduce((sum,l)=>
  sum+2*l.power/(Math.PI*Math.max(1e-6,1000*l.radius)**2),0);

export function settingsMerge(settings,edit){
 for(const [site,values] of Object.entries(edit))
  settings[site]={...settings[site],...structuredClone(values)};
}

const between=(v,lo,hi)=>Number.isFinite(v)&&lo<=v&&v<=hi;
function validSetting(site,key,v){
 if(key==='on'||key==='average')return typeof v==='boolean';
 if(key==='power')return between(v,0,10000);
 if(key==='wavelength'){
   const range=site==='x3.red'?[680,1300]:site==='opo.optic'?[950,2400]:[670,1050];
   return between(v,...range);
 }
 if(key==='link')return v===null||v==='port.optic';
 if(key==='slots')return Array.isArray(v)&&v.length===6&&v.every(f=>
   f&&Object.keys(f).every(k=>['min','max','od'].includes(k))&&
   between(f.min??0,0,3000)&&between(f.max??3000,1,3000)&&
   (f.min??0)<(f.max??3000)&&between(f.od??0,0,16));
 return false;
}

// The reference ray is saved before misalignment. Otherwise placing a
// centering target on an already misaligned ray gives a spurious zero.
export function resolve(action,reference,records=[]){
 const {say,focus,monitor,best,...command}=action;
 if(best){
  const samples=records.filter(r=>r.id===best.id&&r.q?.[best.joint]!=null);
  if(!samples.length)throw Error('No readings for '+best.joint);
  const max=samples.reduce((a,b)=>a.plPower>b.plPower?a:b);
  command.q={[best.joint]:max.q[best.joint]};
 }
 if(command.card?.path){
  const {path,steer,...card}=command.card;
  const l=reference.find(seg=>seg.from+'>'+seg.to===path);
  if(!l)throw Error('Missing reference segment '+path);
  command.card={...card,gap:{a:l.a,b:l.b,from:l.from,to:l.to,steer}};
 }
 return command;
}

export class Episode{
 constructor(spec,task){
  this.spec=spec;this.task=task;
  this.done=new Set();this.records=[];this.actions=0;this.status='active';
  this.allow=structuredClone(task.allowSettings||{});
  for(const {settings} of task.demo){
   for(const [s,values] of Object.entries(settings||{}))
    this.allow[s]=[...new Set([...(this.allow[s]||[]),...Object.keys(values)])];
  }
 }
 validate(a){
  if(this.status!=='active')throw Error('This attempt has ended. Restart the task to try again.');
  if('reset' in a)throw Error('Restart the task or return to free play to load a preset.');
  const keys=Object.keys(a);
  if(keys.length!==1||!['q','settings','capture','support','seat','drive','park','assembly','card','flip','dt'].includes(keys[0]))
    throw Error('Provide one bench action at a time.');
  const key=keys[0],value=a[key];
  if(['q','settings','support','seat','drive','assembly','card'].includes(key)?
       !value||typeof value!=='object'||Array.isArray(value):
       key==='park'?value!==true:key!=='dt'&&(!value||typeof value!=='string'))
    throw Error('Invalid '+key+' action.');
  if(a.q&&!Object.values(a.q).every(Number.isFinite))throw Error('Joint positions must be numbers.');
  if(a.drive&&!Number.isFinite(a.drive.delta))throw Error('Specify a turn angle in degrees.');
  if(a.support&&typeof a.support.on!=='boolean')throw Error('Specify whether to support the post.');
  if('dt' in a&&!between(a.dt,0,10))throw Error('Elapsed time must be 0–10 seconds.');
  if(a.flip&&!a.flip.endsWith('.flip'))throw Error('Only flip mounts accept a flip command.');
  if(this.task.tools&&Object.keys(a.q||{}).some(s=>/\.(clamp|screw)$/.test(s)))
   throw Error('Use a seated driver or Allen key for the clamp and post screws.');
  if(this.task.knobs){
   const changed=[...Object.keys(a.q||{}),a.flip,a.drive?.joint].filter(Boolean);
   if(changed.some(id=>!this.task.knobs.includes(id)))
     throw Error('Only the named adjustments are available for this task.');
  }
  if(a.capture&&(!this.spec.sites.some(s=>s.id===a.capture&&
       ['sample','detector','fiber_in','card'].includes(s.kind))||Object.keys(a).length!==1))
   throw Error('Record one monitor at a time.');
  for(const [id,values] of Object.entries(a.settings||{})){
   for(const [k,v] of Object.entries(values)){
    if(!this.allow[id]?.includes(k))throw Error('The '+k+' setting here is fixed for this task.');
    if(!validSetting(id,k,v))throw Error('Invalid '+k+' setting.');
   }
  }
  if(Object.values(a.settings||{}).some(v=>'link' in v)){
    const plugs=['green_fc.optic','ms_fc.optic'].map(id=>a.settings[id]?.link);
    if(plugs.includes(undefined)||plugs.every(Boolean))
      throw Error('Specify both launchers. Connect at most one to the board.');
  }
 }
 assess(state,result,action={}){
  if(this.status!=='active')return this.report;
  const {spec,task}=this;
  const signal=id=>result.signals[id]||{};
  const ctx={spec,state,result,action,signal,q:state.q,settings:state.settings,
             records:this.records,reference:this.reference,peak:peak(signal('cryo.sample'))};
  const isAction=Object.keys(action).some(k=>k!=='dt');
  if(isAction)this.actions++;
  let failure=task.failure?.(ctx);
  // A locked reference in a one-knob challenge must stay put under native
  // contact too. Allow small compliance of the MuJoCo support constraints.
  if(task.knobs){
   this.initial??={...state.q};
   for(const j of spec.joints)if(!j.hidden&&!task.knobs.includes(j.id)&&
        Math.abs(state.q[j.id]-this.initial[j.id])>(j.kind==='slide'?.02:.20)){
     failure='Fixed adjustment changed: '+j.id;break;
   }
  }
  if(result.limited)failure='Optical trace exceeded the path limit.';
  if(task.limit&&ctx.peak>task.limit)
    failure='Sample damaged: peak irradiance exceeded '+task.limit+' mW/µm².';
  if(action.capture&&!failure){
    const id=action.capture,s=signal(id);
    this.records.push({id,time:state.time,step:this.actions,power:s.power??0,
          plPower:s.plPower??0,reflectedPower:s.reflectedPower??0,
          wavelength:s.wavelength??null,uv:s.uv,lines:s.lines??[],
          stokes:s.stokes,peak:ctx.peak,spectrum:s.spectrum,
          q:task.knobs&&Object.fromEntries(task.knobs.map(k=>[k,state.q[k]]))});
  }
  let waiting=false;
  const checks=task.checks.map(({label,test,read,latch},i)=>{
    const measured=!!test(ctx);
    let pass=measured;
    if(latch){
       if(!waiting&&measured&&!failure)this.done.add(i);
       pass=this.done.has(i);
       if(!pass)waiting=true;
    }
    return {label,pass,read:read?.(ctx)??'',latch:!!latch};
  });
  const passed=checks.filter(c=>c.pass).length;
  if(failure)this.status='failed';
  else if(checks.length&&passed===checks.length&&!state.moving)this.status='success';
  return this.report={id:task.id,status:this.status,failure,checks,
    score:failure?0:passed/checks.length,actions:this.actions,peak:ctx.peak,
    records:[...this.records]};
 }
}
