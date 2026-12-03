// Isolate robot-only controls from the fixture demos. Large optical libraries
// are optional except for the two camera tasks, which grade optical state.
import loadMuJoCo from './vendor/mujoco/mujoco.js';
import {loadPyodide} from './vendor/pyodide/pyodide.mjs';
import {ArmPhysics} from './robot-physics.js?v=tracking1';
let sim,specs,py,auto=false,paused=true,last=0,waiting=false;
const status=message=>postMessage({type:'status',message});
async function read(url){
  const response=await fetch(url,{signal:AbortSignal.timeout(60000)});
  if(!response.ok)throw Error('Could not load '+url+' ('+response.status+')');
  // A static server may already have decoded gzip via Content-Encoding.
  if(url.split('?')[0].endsWith('.gz')){
    const bytes=await response.arrayBuffer();
    if(new Uint8Array(bytes)[0]!==0x1f)return new TextDecoder().decode(bytes);
    const xml=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(xml).text();
  }
  return response.text();
}

// Read-only bridge. The optical modules have no way to command the fixtures.
let opticalState,opticalReady=false;
globalThis.physics_bridge=op=>{
  if(op==='metadata')return JSON.stringify(sim.metadata());
  if(op==='snapshot')return JSON.stringify(opticalState||sim.latest);
  throw Error('Read-only optics');
};
async function loadOptics(){
  if(opticalReady)return;
  status('Loading microscope optics…');
  const prefix=['probe','bonder'].includes(sim.asset)?'pads':sim.asset;
  const more={zeiss:['nikon_optics'],transfer:['optics','imaging'],pads:['pads_layout']};
  const names=['sim',prefix+'_optics',...(more[prefix]||[])];
  const packages=['numpy','pillow'];if(prefix==='transfer')packages.push('scipy');
  await Promise.all([py.loadPackage(packages),...names.map(async n=>{
    py.FS.writeFile(n+'.py',await read('./python/'+n+'.py?v=stand1'));
  })]);
  py.globals.set('asset',sim.asset);py.globals.set('prefix',prefix);
  py.runPython(`
import io, json, base64, importlib
from PIL import Image
from sim import Simulation, call
sensor = Simulation(asset)
optical = importlib.import_module(prefix+'_optics')
def frame(channel, grade=False):
    sensor.refresh(call('snapshot'))
    if grade:
        return json.dumps(optical.describe(sensor))
    data = optical.capture(sensor, channel, 256)
    buf = io.BytesIO()
    Image.fromarray(data.pop('rgb')).save(buf, format='PNG')
    data['image']='data:image/png;base64,'+base64.b64encode(buf.getvalue()).decode()
    return json.dumps(data, default=lambda x:x.tolist())
`);
  sim.opticalGrade=s=>{
    opticalState=s;
    try{return JSON.parse(py.runPython("frame('camera', True)"));}
    finally{opticalState=null;}
  };
  opticalReady=true;status('Live MuJoCo · instrument fixtures off');
}
function view(){
  const {arrays,targets,mocap_target,mocap_quat_target,...visible}=sim.latest;
  const arms=Object.fromEntries(sim.robots.map(r=>[r.side,{
    metrics:r.metrics,armTarget:r.target.slice(0,r.n),armLimits:r.arm.slice(0,r.n).map(x=>[x.lo,x.hi]),
    ...(sim.tactile?{tactile:sim.tactile.observe(r.side)}:{}),
    wristCamera:r.wristCamera(sim)
  }]));
  return {...visible,task:sim.spec.id,seed:sim.seed,running:auto,paused,practice:sim.practice,
    success:sim.success,done:sim.done,failure:sim.failure,primary:sim.primary,arms,...arms[sim.primary],
    instrument:sim.instrument,station:sim.station,
    unexpected:Object.keys(sim.stats.unexpected)[0],engine:'MuJoCo 4.0.1 · WebAssembly'};
}
function publish(live=false){
  if(sim.done){auto=false;paused=true;}
  const state=view();
  postMessage({type:'state',live,state});
  if(live)waiting=true;
  return state;
}
let nextPost=0;
setInterval(()=>{
  if(!sim||paused)return;
  try{
    const now=performance.now();
    last=Math.max(last,now-60);
    if(now-last<20)return;
    sim.tick(auto);last+=20;
    if(sim.done||(!waiting&&now>=nextPost)){
      publish(!sim.done);nextPost=now+1000/30;
    }
  }catch(e){paused=true;auto=false;postMessage({type:'fatal',message:e.message});}
},10);

async function handle(op,p){
  switch(op){
    case 'init':{
      status('Starting the articulated arm…');
      const [xml,meta,core]=await Promise.all([read(p.physics),read(p.metadata).then(JSON.parse),
        loadPyodide({indexURL:new URL('./vendor/pyodide/',import.meta.url).href,stdout:()=>{}})]);
      py=core;
      const mj=await loadMuJoCo(),mechanism=meta.sample_support&&!['afm','bench'].includes(p.asset)
        ?(await import('./'+p.asset+'-mechanics.js?v=bench9')).Mechanism:null;
      sim=new ArmPhysics(mj,p.asset,xml,meta,mechanism);
      specs=p.tasks;
      if(specs[0].workflow){
        const {loadChallenges}=await import('./robot-challenges.js?v=force1');
        sim.challenge=await loadChallenges(sim,py,read,status);
      }
      status('Live MuJoCo · instrument fixtures off');
      return handle('reset',p);
    }
    case 'task':
    case 'reset':{
      paused=true;auto=false;
      const spec=p.task?specs.find(t=>t.id===p.task):sim.spec;
      if(!spec)throw Error('Choose a robot task for this workcell.');
      sim.start(spec,p.seed??sim.seed??0,p.contacts!==false,p.practice===true,p.disable_contact);
      if(op==='task'&&spec.score?.condition==='image')await loadOptics();
      auto=!spec.workflow&&op==='task'&&p.run!==false;
      paused=!auto||!!p.paused;last=performance.now();return publish();
    }
    case 'state':return view();
    case 'snapshot':return sim.latest;
    case 'audit':return sim.stats;
    case 'pause':
      if(paused&&sim.spec.score?.condition==='image')await loadOptics();
      paused=!paused;last=performance.now();return publish();
    case 'command':{
      if(sim.done)throw Error('Reset before starting another trial.');
      if(sim.spec.score?.condition==='image')await loadOptics();
      const arm=sim.forSide(p.side);
      const q=p.jog?(await import('./robot-ik.js?v=stand1')).jog(sim,p.jog[0],p.jog[1],arm.side):p.action;
      sim.setTarget(q,arm.side);arm.phase='Manual';auto=paused=false;last=performance.now();return publish();
    }
    case 'specimen':
      if(sim.challenge)return sim.challenge.specimen(p.channel||'camera');
      await loadOptics();py.globals.set('channel',p.channel||'camera');
      return JSON.parse(py.runPython('frame(channel)'));
    case 'capture':
    case 'finish':
      if(sim.done)throw Error('Reset before starting another trial.');
      if(!(op==='capture'?sim.spec.exposures?.length:sim.spec.requires_finish))
        throw Error('This task does not use that submission.');
      sim.tick(false,op);return publish();
    case 'taskTick':
      paused=true;
      if(sim.spec.score?.condition==='image')await loadOptics();
      for(let i=0;i<Math.min(p.ticks||1,100)&&!sim.done;i++)sim.tick(!sim.challenge&&p.auto!==false);
      return publish();
    default:throw Error('Unsupported robot operation: '+op);
  }
}
let queue=Promise.resolve();
self.onmessage=({data:{id,op,...p}})=>{
  if(op==='displayReady'){waiting=false;return;}
  queue=queue.then(async()=>{
    postMessage({type:'reply',id,result:await handle(op,p)});
  }).catch(e=>{postMessage({type:'reply',id,error:String(e.message||e)});});
};
