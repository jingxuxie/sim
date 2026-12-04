// Run in Node using the same WASM as the web worker.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import load from '../vendor/mujoco/mujoco.js';
import {Simulation} from './physics.mjs';
import {prepare,advance} from './grasp.mjs';
import {advancePolicy} from './example-policy.mjs';
const mj=await load({});
function read(id){return JSON.parse(gunzipSync(readFileSync(new URL('./data/'+id+'.json.gz',import.meta.url))));}
const all=['dilution','modular','transport','squid','ltstm','atom','loader'];
for(const key of process.argv.length>2?process.argv.slice(2):all){
 const spec=read(key),robot=read(key+'.robot'),mobile=read(key+'.mobile'),grasp=read(key+'.grasp');
 assert(grasp.task in robot);
 for(const t of spec.tasks){
  const sim=new Simulation(mj,spec,t);
  sim.step(100);
  assert(!sim.failed&&!sim.done,'Idle '+t.id);
  sim.reset(t);
  for(let k=0;k<t.steps.length;k++){
   sim.guide();
   for(let i=0;!sim.failed&&sim.stage===k&&i<350;i++)sim.step(5);
   assert(sim.stage>k&&!sim.failed,t.id+': '+t.steps[k].label+' '+JSON.stringify(sim.state().q));
  }
  assert(sim.done);
  console.log(t.id,t.steps.length,'stages',sim.d.time.toFixed(2),'s');
  sim.dispose();
  const cell=new Simulation(mj,spec,t,robot[t.id]);
  cell.step(50);
  const s=cell.state();
  assert(!s.contact&&!s.done&&!s.failed,'Robot idle '+t.id);
  for(const j of spec.joints.filter(j=>!j.powered&&!j.follow))
   assert.throws(()=>cell.command({[j.id]:j.lo}));
  assert.equal(s.arms.left.length,8);
  assert.equal(Object.keys(s.cameras).length,3);
  if(t.id===grasp.task){
   const contacts=cell.robotContacts().shapes;
   assert(contacts.some(g=>g.body==='overhead_mount'));
   for(const hand of ['left','right']){
    assert(contacts.some(g=>g.name===hand+'_left_pad_1'));
    assert(contacts.some(g=>g.body===hand+'_wrist_camera'));
   }
   for(const open of [false,true]){
    const run=prepare(cell,grasp,open);
    while(run.i<grasp.path.length&&!cell.failed)
     advance(cell,run,Math.min(5,grasp.path.length-run.i));
    const motion=cell.state().q[grasp.joint]-run.origin;
    assert(!cell.failed&&cell.contact===!open);
    assert(open?Math.abs(motion)<.01:motion/grasp.minimum>=1,t.id+' travel: '+motion);
    console.log(grasp.joint,open?'clear':'grip',motion.toFixed(3));
   }
  }
  cell.dispose();
  const roving=new Simulation(mj,spec,t,mobile[t.id]);
  roving.step(30);
  assert(!roving.arrived&&!roving.stage&&!roving.failed,t.id+' idle base');
  if(t.id==='squid.position'){
   // A motor-only instrument stage cannot pass without an approach.
   roving.command({'lab.coarse_x':1.2,'lab.coarse_y':-.8},{},{right:[0,.42,1.12]});
   roving.step(330);
   assert(roving.matches(t.steps[0].target,true)&&!roving.stage&&!roving.arrived);
   assert(roving.state().drive.right.pose[2]>2.6&&roving.state().drive.right.height>1.11);
   roving.reset();
  }
  roving.command({}, {}, {left:[.25,0,.78],right:[.25,0,.78]});
  roving.step(290);
  assert(!roving.arrived,'Must stop to park');
  roving.command({}, {}, {left:[0,0,.78],right:[0,0,.78]});
  roving.step(100);
  assert(roving.arrived&&!roving.failed&&!roving.contact&&!roving.bumped,t.id+' approach');
  console.log(t.id,'mobile approach',roving.state().drive.right.travel.toFixed(3),'m');
  if(t.id==='modular.dock'){
   roving.reset();
   advancePolicy(roving,2000);
   assert(roving.done&&roving.arrived&&roving.contact&&!roving.bumped,'Mobile dock');
   const end=roving.state();
   roving.reset();
   for(let i=0;i<450&&!roving.done&&!roving.failed;i++)advancePolicy(roving,[2,1,12][i%3]);
   assert.equal(roving.d.time,end.time,'Docking time depends on frame rate');
   assert.deepEqual(roving.state().q,end.q,'Docking pose depends on frame rate');
   console.log(t.id,'mobile completed',roving.d.time.toFixed(2),'s');
  }
  roving.dispose();
 }
}
