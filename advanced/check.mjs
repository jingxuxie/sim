// Run in Node using the same WASM as the web worker.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import load from '../vendor/mujoco/mujoco.js';
import {Simulation} from './physics.mjs';
import {prepare,advance} from './grasp.mjs';
const mj=await load({});
function read(id){return JSON.parse(gunzipSync(readFileSync(new URL('./data/'+id+'.json.gz',import.meta.url))));}
const all=['ldsl','rutgers','dynacool','squid','omicron','openstm','oxcart','fse'];
for(const key of process.argv.length>2?process.argv.slice(2):all){
 const spec=read(key),robot=read(key+'.robot'),grasp=read(key+'.grasp');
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
 }
}
