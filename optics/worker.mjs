import loadMuJoCo from '../vendor/mujoco/mujoco.js';
import {Mechanics} from './mechanics.mjs?v=2';
import {Manual} from './manual.mjs?v=6';
import {read} from './loader.mjs?v=6';
let controls;
const sent={};
onmessage=async ({data})=>{
 try{
  let notice;
  if(data.spec){
   const [mj,xml]=await Promise.all([loadMuJoCo({}),read(data.spec.id,'xml')]);
   controls=new Manual(new Mechanics(mj,xml,data.spec));
  }else notice=controls.apply(data);
  postMessage({state:controls.observe(sent),notice,reset:data.reset,
               placed:!notice&&data.card&&!data.card.park?data.card.tool:null});
 }catch(e){
  const error=e.message||String(e);
  postMessage(controls?{state:controls.observe(sent),notice:error}:{error});
 }
};
