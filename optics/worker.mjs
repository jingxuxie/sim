import loadMuJoCo from '../vendor/mujoco/mujoco.js';
import {Mechanics} from './mechanics.mjs?v=7';
import {Manual} from './manual.mjs?v=7';
import {read} from './loader.mjs?v=7';
let controls;
const sent={};
onmessage=async ({data})=>{
 try{
  let notice,challenge;
  if(data.spec){
   const [mj,xml]=await Promise.all([loadMuJoCo({}),read(data.spec.id,'xml')]);
   controls=new Manual(new Mechanics(mj,xml,data.spec));
  }else if(data.challenge){
   const {prepare}=await import('./tasks/fixture.mjs?v=7');
   challenge=prepare(controls,data.challenge.preset,data.challenge.start);
  }else if(data.tween&&!controls.assembly?.moving){
   // Animate a manual knob or slide through the normal joint,
   // lock and collision checks. A drive follows the tool instead.
   for(const [id,to] of Object.entries(data.q))
     controls.animate(id,to,Math.abs(to-controls.lab.value(id))/.56);
  }else notice=controls.apply(data);
  const state=controls.observe(sent);
  state.drawerTarget=controls.turns.get('drawer.pull')?.to;
  postMessage({state,notice,challenge,reset:data.reset,
               placed:!notice&&data.card&&!data.card.park?data.card.tool:null});
 }catch(e){
  const error=e.message||String(e);
  postMessage(controls?{state:controls.observe(sent),notice:error}:{error});
 }
};
