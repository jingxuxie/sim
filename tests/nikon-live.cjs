// Serve this checkout on localhost:8000, then run node tests/nikon-live.cjs.
// Exercises the same per-instrument worker as the UI; no prerecorded states.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const url=process.env.LAB_TEST_URL||'http://localhost:8000/';
const out=process.env.LAB_TEST_OUTPUT||path.join(root,'test-results');
const workers=Number(process.env.LAB_TEST_WORKERS||1);
const goals={star_pair:[5,100],pick:[],place:[],nudge:[5],illuminate:[100],find_star:[5],
  switch:[5,100],clearance:[],center:[],focus:[],objective:[],image_focus:[],image_center:[]};

function fingerprint() {
  const files=['runtime.js','worker.js','physics.js','assets/nikon/metadata.json','assets/nikon/physics.xml',
    'tests/nikon-live.cjs','vendor/mujoco/mujoco.js','vendor/mujoco/mujoco.wasm',
    ...fs.readdirSync(path.join(root,'python')).filter(x=>x.endsWith('.py')).sort().map(x=>'python/'+x)];
  return Object.fromEntries(files.map(file=>[file,
    crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')]));
}

// These three functions run inside Chromium.
async function openInstrument() {
  const {BrowserRuntime}=await import('./runtime.js');
  const catalog=JSON.parse(document.getElementById('instrument-catalog').textContent);
  const item=catalog.instruments.find(x=>x.id==='nikon');
  const rt=new BrowserRuntime(()=>{},()=>{},s=>{throw Error(s);});
  window.request=rt.request.bind(rt);
  window.start=(task,seed=0)=>request('task',{task,seed,run:false,paused:true});
  window.pixels=async uri=>{
    const im=new Image();
    im.src=uri;
    await im.decode();
    const {width,height}=im;
    const ctx=new OffscreenCanvas(width,height).getContext('2d');
    ctx.drawImage(im,0,0);
    const data=ctx.getImageData(0,0,width,height).data;
    let sum=0,squares=0;
    const columns=Array(width).fill(0);
    for(let i=0;i<width*height;i++){
      const gray=(data[4*i]+data[4*i+1]+data[4*i+2])/3;
      sum+=gray;
      squares+=gray*gray;
      columns[i%width]+=gray/height;
    }
    const mean=sum/(width*height);
    return {width,height,mean,sd:Math.sqrt(squares/(width*height)-mean*mean),columns};
  };
  window.exposureFrames=async ()=>{
    const result=[];
    for(const f of await request('exposures')){
      if(!f.image.startsWith('data:image/png;base64,'))throw Error('Expected capture PNG');
      const {width,height,sd}=await pixels(f.image);
      const bytes=Uint8Array.from(atob(f.image.split(',')[1]),c=>c.charCodeAt(0));
      const hash=await crypto.subtle.digest('SHA-256',bytes);
      const png_sha256=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
      result.push({magnification:f.mag,time_s:+f.time.toFixed(3),width,height,
        grayscale_sd:+sd.toFixed(2),png_sha256});
    }
    return result;
  };
  window.validImage=f=>f.width===512&&f.height===512&&f.grayscale_sd>2;
  const state=await rt.open(item);
  return {engine:state.engine,tasks:item.tasks};
}

async function episode({task,seed,auto,seconds,goals}) {
  const initial=await start(task,seed);
  let s=initial;
  for(let i=0;!s.done&&i<seconds*50+2;i++)s=await request('taskTick',{auto});
  const exposures=await exposureFrames();
  const outcome=auto?s.success:(!s.success&&s.time>=seconds);
  const passed=s.done&&outcome&&!s.failure&&!s.nikon_fault&&!s.warnings.some(Boolean)
    &&exposures.every(validImage)
    &&JSON.stringify(exposures.map(e=>e.magnification))===JSON.stringify(auto?goals:[]);
  return {task,seed,initial_station:initial.objective.station,passed,success:s.success,failure:s.failure,
    duration_s:+s.time.toFixed(3),events:s.events,exposures,warnings:s.warnings,
    ...(passed?{}:{metrics:s.metrics,fault:s.nikon_fault})};
}

async function controls() {
  const checks=[];
  const check=(check,passed,data={})=>checks.push({check,passed:Boolean(passed),...data});
  async function advance(action,ticks=25) {
    if(action)await request('command',{action});
    let s;
    for(let i=0;i<ticks;i++){
      s=await request('taskTick',{auto:false});
      if(s.warnings.some(Boolean))throw Error('Solver warning: '+s.warnings);
      if(s.done)break;
    }
    return s;
  }
  for(const [key,mag,turret] of [['switch',5,1],['clearance',null,5]]){
    const initial=await start('nikon.'+key);
    const s=await advance({turret},100);
    check('unsafe_'+key,initial.objective.magnification===mag&&s.done&&!s.success&&
      s.failure==='objective_collision',{contact:s.nikon_fault});
  }
  // Interrupt the demonstrator above the die. Descend without spreading
  // either spring jaw, intentionally touching the positive face.
  await start('nikon.pick');
  for(let i=0;i<120;i++){
    const s=await request('taskTick',{auto:true});
    if(s.metrics.phase?.endsWith('open_and_align'))break;
  }
  const {mocap_target}=await request('snapshot');
  await advance({jaw_left_angle:0,jaw_right_angle:0},150);
  mocap_target[2]-=.012;
  const touched=await advance({tool_position:mocap_target});
  const hit=touched.nikon_fault;
  check('unspread_tips_touch_positive_face',touched.done&&!touched.success&&
    touched.failure==='chip_face_touched'&&[hit.a,hit.b].some(n=>n.startsWith('tip_')),{contact:hit});

  await start('nikon.illuminate');
  const lit={shutter_travel:.003,light_path_travel:.012,nd4_travel:.006,nd8_travel:.006,nd16_travel:.006};
  async function view(channel='camera'){
    const f=await request('specimen',{channel});
    return {...await pixels(f.image),transmission:f.nd_transmission};
  }
  async function reject(name,reason,valid,data={}){
    const s=await request('capture');
    const e=s.metrics.last_exposure;
    check(name,valid&&!e.accepted&&e.reasons.includes(reason)&&!s.done&&!s.warnings.some(Boolean)
      &&!(await exposureFrames()).length,{reasons:e.reasons,...data});
  }
  await reject('closed_shutter','shutter_closed',(await view()).mean===0);
  await advance({...lit,light_path_travel:0});
  await reject('camera_blocked','camera_port_dark',(await view()).mean===0&&(await view('eyepiece')).mean>10);
  await advance({light_path_travel:.009});
  const mixed=await view();
  const strip=[.2,.5,.8].map(x=>+mixed.columns[Math.floor(x*mixed.width)].toFixed(2));
  await reject('mixed_mirrors','splitter_in_transit',strip[0]>10&&strip[1]<1&&strip[2]>10,{column_means:strip});
  for(const density of [4,8,16]){
    await advance({...lit,['nd'+density+'_travel']:0});
    const {mean,transmission}=await view();
    await reject('filter_'+density,'filters_dim',mean>0&&mean<12&&
      Math.abs(transmission*10**density-1)<1e-9,{mean_gray:+mean.toFixed(3),transmission});
  }
  const ready=await advance(lit,50);
  check('no_implicit_capture',ready.metrics.ready_to_capture&&!ready.success&&!(await exposureFrames()).length);
  const submitted=await request('capture');
  const finished=await advance(null);
  const exposures=await exposureFrames();
  check('manual_exposure',submitted.metrics.last_exposure.accepted&&finished.success&&
    exposures.length===1&&exposures[0].magnification===100&&validImage(exposures[0]),{exposures});
  await request('task',{task:'nikon.clearance',seed:11,run:false,paused:true,practice:true});
  const late=await advance(null,1260);
  const collision=await advance({turret:5},50);
  const timed=await start('nikon.clearance',11);
  check('practice_waives_only_timeout',late.practice&&late.time>25&&!late.done&&
    collision.failure==='objective_collision'&&!timed.practice);
  return checks;
}

async function run(){
  if(!Number.isInteger(workers)||workers<1)throw Error('LAB_TEST_WORKERS must be a positive integer');
  fs.mkdirSync(out,{recursive:true});
  const report={revision:'nikon8',started_utc:new Date().toISOString(),inputs_sha256:fingerprint(),
    note:'Chromium instrument worker. Bench fixture, not a robot. No-action runs use the entire time limit.',
    positive:[],negative:[],checks:[],errors:[]};
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--no-sandbox','--no-proxy-server']});
  report.chromium=browser.version();
  try{
    const jobs=[{checks:true}];
    for(const name of Object.keys(goals)){
      const task='nikon.'+name;
      for(const seed of name==='star_pair'?[0,1,2,11,17,37]:[0,1])
        jobs.push({task,seed,auto:true,goals:goals[name]});
      jobs.push({task,seed:0,auto:false});
    }
    async function worker(){
      const p=await browser.newPage();
      p.on('pageerror',e=>report.errors.push(e.message));
      await p.goto(url,{waitUntil:'domcontentloaded'});
      const {engine,tasks}=await p.evaluate(openInstrument);
      report.engine=engine;
      if(tasks.length!==Object.keys(goals).length)throw Error('Unexpected Nikon task count');
      while(jobs.length){
        const job=jobs.shift();
        if(job.checks){
          report.checks=await p.evaluate(controls);
          for(const row of report.checks)console.log(row.check,row.passed?'OK':JSON.stringify(row));
        }else{
          const key=job.auto?'positive':'negative';
          const spec=tasks.find(x=>x.id===job.task);
          if(!spec)throw Error('Task missing: '+job.task);
          const row=await p.evaluate(episode,{...job,seconds:spec.seconds});
          report[key].push(row);
          console.log(key,job.task,job.seed,row.passed?'OK':JSON.stringify(row));
        }
      }
      await p.close();
    }
    const results=await Promise.allSettled(Array.from({length:workers},worker));
    for(const r of results)if(r.status==='rejected')report.errors.push(String(r.reason));
  }finally{await browser.close();}
  report.completed_utc=new Date().toISOString();
  report.inputs_unchanged=JSON.stringify(fingerprint())===JSON.stringify(report.inputs_sha256);
  for(const key of ['positive','negative'])
    report[key].sort((a,b)=>a.task.localeCompare(b.task)||a.seed-b.seed);
  report.passed=report.inputs_unchanged&&!report.errors.length&&
    ['positive','negative','checks'].every(k=>report[k].length&&report[k].every(r=>r.passed));
  fs.writeFileSync(path.join(out,'live.json'),JSON.stringify(report,null,2)+'\n');
  console.log('Nikon browser checks:',report.passed,'Errors:',report.errors);
  if(!report.passed)process.exitCode=1;
}
run().catch(e=>{console.error(e);process.exitCode=1;});
