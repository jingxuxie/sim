import loadMuJoCo from '../vendor/mujoco/mujoco.js';
import {Mechanics} from './mechanics.mjs';
import {read} from './loader.mjs';
let lab;
onmessage=async ({data})=>{
 try{
  if(data.spec){
   const [mj,xml]=await Promise.all([loadMuJoCo({}),read(data.spec.id,'xml')]);
   lab=new Mechanics(mj,xml,data.spec);
  }else if(data.reset!==undefined)lab.reset(data.reset);
  else if(data.steps)lab.step(data.steps);
  else lab.set(data.q);
  postMessage({state:lab.observe()});
 }catch(e){postMessage({error:e.message||String(e)});}
};
