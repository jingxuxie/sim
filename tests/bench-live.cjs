// Run against scripts/serve.py. No state writes: taskTick and all controls
// use the same MuJoCo, Python policy, scoring and worker as the public lab.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const asset=process.argv[2];
const root=path.resolve(__dirname,'..');
const url=process.env.LAB_TEST_URL||'http://localhost:8000/';
const out=process.env.LAB_TEST_OUTPUT||path.join(root,'test-results');
const workers=Number(process.env.LAB_TEST_WORKERS||1);
const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json')));
const instrument=catalog.instruments.find(x=>x.id===asset);
if(!instrument)throw Error('Pass the instrument ID');
const specs=process.env.LAB_TASK_SPECS
 ? Object.entries(JSON.parse(fs.readFileSync(process.env.LAB_TASK_SPECS)))
     .filter(([,t])=>t.asset===asset).map(([id,t])=>({id,...t}))
 : instrument.tasks;
const meta=JSON.parse(fs.readFileSync(path.join(root,'assets/'+asset+'/metadata.json')));
const files=['runtime.js','worker.js','physics.js','assets/'+asset+'/metadata.json',
 'assets/'+asset+'/physics.xml','vendor/mujoco/mujoco.wasm',
 ...['sim','session','tasks','optics','imaging','survey','nikon_tasks','nikon_optics','nikon_handling',
     'bench_handling',asset+'_tasks',...(meta.python_modules||[])].map(n=>'python/'+n+'.py')];
if(fs.existsSync(path.join(root,asset+'-mechanics.js')))files.push(asset+'-mechanics.js');
if(['probe','bonder'].includes(asset))files.push('pads-mechanics.js');
function fingerprint(){
 return Object.fromEntries(files.map(n=>[n,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,n))).digest('hex')]));
}

async function setup(item){
 const {BrowserRuntime}=await import('./runtime.js');
 const rt=new BrowserRuntime(()=>{},()=>{},s=>{throw Error(s)});
 window.req=rt.request.bind(rt);
 window.start=(id,seed=0)=>req('task',{task:id,seed,run:false,paused:true});
 window.stats=async uri=>{
   const im=new Image();im.src=uri;await im.decode();
   const {width,height}=im,N=width*height;
   const ctx=new OffscreenCanvas(width,height).getContext('2d');
   ctx.drawImage(im,0,0);
   const d=ctx.getImageData(0,0,width,height).data;
   let sum=0,sq=0,r=0,g=0,b=0;
   for(let i=0;i<4*N;i+=4){
    const v=(d[i]+d[i+1]+d[i+2])/3;sum+=v;sq+=v*v;r+=d[i];g+=d[i+1];b+=d[i+2];
   }
   return {width,height,mean:sum/N,sd:Math.sqrt(Math.max(0,sq/N-(sum/N)**2)),rgb:[r/N,g/N,b/N]};
 };
 window.advance=async(action,ticks=40)=>{
  if(action)await req('command',{action});
  let s;
  for(let i=0;i<ticks;i++){
   s=await req('taskTick',{auto:false});
   if(s.warnings.some(Boolean))throw Error('Solver warning: '+s.warnings);
   if(s.done)break;
  }
  return s;
 };
 return (await rt.open(item)).engine;
}

async function episode({spec,seed,auto}){
 let s=await start(spec.id,seed),interval=auto?spec.seconds:2;
 let prev='',peak=0;
 const images=[];
 for(let tick=0;!s.done&&tick<interval*50+(auto?2:0);tick++){
   s=await req('taskTick',{auto});
   const phase=s.metrics?.phase||'';
   if(phase!==prev&&auto&&spec.chip_task&&spec.asset!=='afm'&&
      /[Pp]ress|[Vv]erify|[Mm]easure|[Ii]nspect|[Ll]and right/.test(phase)){
    const im=await req('specimen');
    peak=Math.max(peak,(await stats(im.image)).sd);
   }
   prev=phase;
 }
 for(const im of await req('exposures')){
  if(!im.image.startsWith('data:image/png;'))throw Error('Capture is not PNG');
  const pixels=await stats(im.image);
  if(pixels.width!==512||pixels.height!==512||pixels.sd<2)throw Error('Capture has wrong size or low contrast');
  images.push(im.mag);
 }
 const required=auto?(spec.exposures||[]):[],events=(s.events||[]).map(e=>e.event);
 const missing=auto?({
  'nikon.star_pair':['edge_grip','found_star_after_scan','chip_returned'],
  'zeiss.star_pair':['chip_on_glass','slide_clamped','found_star_after_scan','lamp_turned_off','chip_returned'],
  'afm.full':['handle_lifted','platform_lowered','drawer_out','loaded_and_closed','chip_returned'],
  'transfer.full':['chip_placed','vacuum_sealed','registered','chip_returned'],
  'probe.full':['chip_placed','pair_centered','resistance_measured','chip_returned'],
  'bonder.full':['chip_placed','anchor_A','loop_lifted','loop_complete','chip_returned']
 }[spec.id]||[]).filter(e=>!events.includes(e)):[];
 const passed=!s.failure&&!s.sample_fault&&!s.warnings.some(Boolean)&&!missing.length&&
   JSON.stringify(images)===JSON.stringify(required)&&
   (auto?(s.done&&s.success):(!s.success&&!s.done&&s.time>1.99));
 return {task:spec.id,seed,passed,time_s:+s.time.toFixed(3),
    ...(images.length?{images}:{}),...(peak?{peak_image_contrast:+peak.toFixed(2)}:{}),
    ...(auto&&['full','star_pair'].includes(spec.chip_task)?{events}:{}),
    ...(!passed?{failure:s.failure,metrics:s.metrics,fault:s.sample_fault,missing,events,q:s.q}: {})};
}

async function controls(asset){
 const checks=[];
 const test=(name,passed,data={})=>checks.push({name,passed:Boolean(passed),...data});
 const view=async(channel='camera')=>stats((await req('specimen',{channel})).image);
 async function until(task,event){
   let s=await start(task);
   while(!s.done&&!s.events.some(e=>e.event===event))s=await req('taskTick',{auto:true});
   if(s.done)throw Error(task+' ended without '+event+'; failure='+s.failure);
   return s;
 }
 const reject=async (reason,verified=true,name=reason)=>{
   const s=await req('capture'),last=s.metrics.last_exposure;
   test(name,verified&&!last.accepted&&last.reasons.includes(reason)&&!(await req('exposures')).length,
        last.reasons.includes(reason)?{}:{actual:last.reasons});
 };
 if(asset==='transfer'||asset==='probe'){
   await start(asset+'.full');
   for(const name of asset==='probe'?['light_path_travel']:
     ['light_path_travel','vacuum_angle','illumination_power_angle']){
     const pitch=({light_path_travel:.006,vacuum_angle:Math.PI/2,illumination_power_angle:.35})[name];
     const offset=await advance({[name]:.14*pitch},38);
     const returned=await advance({release:name},75);
     const held=await advance({[name]:pitch},80);
     test('released_'+name,offset.q[name]>.015*pitch&&Math.abs(returned.q[name])<.01*pitch
        &&Math.abs(held.q[name]-pitch)<.035*pitch,
        {offset:offset.q[name],released:returned.q[name],held:held.q[name]});
   }
 }
 if(['nikon','zeiss'].includes(asset)){
  await start(asset+'.switch');
  const hit=await advance(asset==='nikon'?{turret:1}:{turret_angle:Math.PI/2},90);
  test('unsafe_switch',!hit.success&&hit.failure==='objective_collision',{fault:hit.sample_fault});
  await start(asset+'.illuminate');
  if(asset==='nikon'){
   const ready={shutter_travel:.003,light_path_travel:.012,nd4_travel:.006,nd8_travel:.006,nd16_travel:.006};
   await reject('shutter_closed',(await view()).mean===0);
   await advance({...ready,light_path_travel:0});
   await reject('camera_port_dark',(await view()).mean===0&&(await view('eyepiece')).sd>4);
   await advance({light_path_travel:.009});await reject('splitter_in_transit');
   for(const density of [4,8,16]){
    await advance({...ready,['nd'+density+'_travel']:0});
    const v=await view();
    await reject('filters_dim',v.mean>0&&v.mean<12,'nd'+density);
   }
  }else{
   const ready={lamp_angle:3,light_path_travel:.012,neutral_travel:0,filter_travel:0};
   await reject('lamp_off',(await view()).mean===0);
   let s=await advance({...ready,lamp_angle:2},90);
   await reject('adjust_lamp_to_6v',Math.abs(s.extra.lamp_volts-4)<.025);
   for(let i=0;i<3;i++){
    await advance({...ready,filter_travel:(i+1)*.031});
    const {rgb}=await view();
    await reject('clear_4fl_filter',rgb[i]>3*Math.max(rgb[(i+1)%3],rgb[(i+2)%3]),'rgb'[i]+'_filter');
   }
   await advance({...ready,neutral_travel:.008},90);
   const nd=await view();await reject('filters_dim',nd.mean>0&&nd.mean<12);
   s=await advance({...ready,clip_angle:.8});await reject('secure_slide_in_holder',!s.metrics.slide_clamped);
   s=await advance({release:'clip_angle'});
   test('clip_returns_to_slide',s.q.clip_angle<.04&&s.metrics.slide_clamped);
  }
 }else if(asset==='afm'){
  await start('afm.access');
  let s=await advance({door_angle:-1.8});
  test('locked_door',Math.abs(s.q.door_angle)<.01&&s.guard_events.length>0&&!s.success);
  s=await advance({drawer_travel:.1});
  test('locked_scanner',Math.abs(s.q.drawer_travel)<.0003&&s.guard_events.length>1&&!s.success);
 }else if(asset==='transfer'){
  await start('transfer.full');
  test('dark_source',(await view()).mean===0);
  let s=await advance({rotation_fine_knob_angle:1});
  test('fine_requires_clamp',s.guard_events.some(e=>e.control==='rotation_fine_knob_angle'));
  s=await advance({stamp_z_travel:.009},150);
  test('unsafe_glass_lift',s.failure==='objective_collision',{fault:s.sample_fault});
  await start('transfer.inspect');
  s=await advance({vacuum_angle:0},90);
  test('vent_breaks_alignment',!s.extra.vacuum_sealed&&!s.metrics.aligned&&!s.success);
 }else if(asset==='probe'){
   const start=await until('probe.touch','left_probe_landed');
   test('single_contact_no_reading',start.extra.left_force_N>0&&start.extra.resistance_ohm===null);
   const s=await advance({left_z_travel:start.q.left_z_travel-.003},80);
   const walk=(s.sites.left_tip[0]-start.sites.left_tip[0])*1e6;
   test('overtravel_scrubs_off_pad',s.failure==='probe_outside_pad'&&walk>15,
        {walk_um:+walk.toFixed(2),fault:s.sample_fault});
 }else if(asset==='bonder'){
   for(const [event,control,distance,reason] of [
     ['anchor_A','handle_z_travel',-.003,'bond_overload'],
     ['anchor_A','handle_x_travel',.0015,'bond_skid'],
     ['loop_lifted','handle_x_travel',.025,'wire_broken']
   ]){
     const s=await until('bonder.two_bonds',event);
     const stop=await advance({[control]:s.q[control]+distance},80);
     test(reason,stop.failure===reason&&!stop.success,
         {fault:stop.sample_fault,force_N:stop.extra.handle_force_N,speed_m_s:stop.extra.wire_speed_mps});
   }
 }
 return checks;
}

(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const report={asset,sha256:fingerprint(),positive:[],idle_2s:[],controls:[],errors:[]};
 const jobs=[{controls:true}];
 // Include starts that previously exposed glancing contacts or tight clearances.
 const extra={'zeiss.star_pair':[8,37],'afm.full':[4],'transfer.full':[6],'transfer.unload':[6]};
 for(const spec of specs){
   for(const seed of [0,1,...(extra[spec.id]||[])])jobs.push({spec,seed,auto:true});
   if(spec.chip_task)jobs.push({spec,seed:0,auto:false});
 }
 const expected=jobs.filter(j=>j.auto).length;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--no-proxy-server']});
 report.chromium=browser.version();
 async function work(){
  const p=await browser.newPage();
  p.on('pageerror',e=>report.errors.push(e.message));
  await p.goto(url+'catalog.json',{waitUntil:'domcontentloaded'});
  report.engine=await p.evaluate(setup,instrument);
  while(jobs.length){
   const job=jobs.shift();
   try {
    if(job.controls){
      report.controls=await p.evaluate(controls,asset);
      console.log('Controls',report.controls.length,report.controls.filter(c=>!c.passed));
    }else{
      const row=await p.evaluate(episode,job),key=job.auto?'positive':'idle_2s';
      report[key].push(row);
      console.log(key,row.task,row.seed,row.passed?'OK':JSON.stringify(row));
    }
   }catch(e){report.errors.push((job.spec?.id||'controls')+': '+String(e));console.error(String(e));}
  }
  await p.close();
 }
 const runs=await Promise.allSettled(Array.from({length:workers},work));
 for(const r of runs)if(r.status==='rejected')report.errors.push(String(r.reason));
 await browser.close();
 report.sources_stable=JSON.stringify(fingerprint())===JSON.stringify(report.sha256);
 for(const k of ['positive','idle_2s'])report[k].sort((a,b)=>a.task.localeCompare(b.task)||a.seed-b.seed);
 report.passed=report.sources_stable&&!report.errors.length&&report.positive.length===expected&&
   ['positive','idle_2s','controls'].every(k=>report[k].length&&report[k].every(x=>x.passed));
 fs.writeFileSync(path.join(out,asset+'.json'),JSON.stringify(report,null,2)+'\n');
 console.log(asset,'Passed:',report.passed,'Sources stable:',report.sources_stable,'Errors:',report.errors);
 if(!report.passed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
