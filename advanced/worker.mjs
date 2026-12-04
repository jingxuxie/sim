import load from '../vendor/mujoco/mujoco.js';
import {Simulation} from './physics.mjs?v=2';
import {prepare,advance} from './grasp.mjs';
import {advancePolicy} from './example-policy.mjs';
const engine=load({});
let sim,grasp,policy;
self.onmessage=async ({data})=>{
 const {session,spec,task,workcell,guide,ticks,targets,arms,drive}=data;
 try{
  const mj=await engine;
  if(spec){
   sim?.dispose();sim=null;
   sim=new Simulation(mj,spec,task,workcell);
   grasp=data.example?prepare(sim,data.example,data.open):null;
   policy=data.demo;
  }
  if(data.restart)grasp=prepare(sim,grasp.example,data.open);
  if(guide)sim.guide();
  if(targets||arms||drive)sim.command(targets,arms,drive);
  if(ticks){
   if(policy)advancePolicy(sim,ticks);
   else if(grasp)advance(sim,grasp,Math.min(ticks,grasp.example.path.length-grasp.i));
   else sim.step(ticks);
  }
  const response={session,state:sim.state()};
  if(grasp)response.state.grasp={i:grasp.i,motion:response.state.q[grasp.example.joint]-grasp.origin};
  if(spec&&workcell)response.contacts=sim.robotContacts();
  postMessage(response);
 }catch(e){
  postMessage({session,error:e.message||String(e)});
 }
};
