// Initial pose and arm motor targets from contact_check.py. Instrument
// positions are never replayed; MuJoCo computes the response to contact.
export function prepare(sim,example,open=false){
 const {task,side,joint,lead}=example;
 const arm=sim.arms[side], j=sim.j[joint];
 if(sim.task.id!==task||!arm||!j||j.drive!==undefined||j.follow)
  throw Error('Select the robot workcell for '+task);
 sim.reset();
 if(lead){
  sim.command(lead);
  sim.step(120);
 }
 if(sim.failed||sim.blocked[joint])throw Error('Cannot prepare '+joint);
 const q=example.q.slice();
 if(open)q[7]=example.clear;
 sim.command({},{[side]:q});
 const {d}=sim;
 arm.pos.forEach((p,k)=>{
  d.qpos[p]=d.ctrl[arm.drives[k]]=k<7?q[k]:q[7]*.5;
 });
 sim.mj.mj_forward(sim.m,d);
 return {example,open,i:0,origin:d.qpos[j.p]/j.scale};
}

export function advance(sim,grasp,ticks){
 const {side,path,clear}=grasp.example;
 for(let t=0;t<ticks;t++){
  if(grasp.i===path.length){
   sim.step(ticks-t); // Keep holding the final motor targets.
   return;
  }
  const q=path[grasp.i].slice();
  if(grasp.open)q[7]=clear;
  sim.command({},{[side]:q});
  sim.step(1,t===ticks-1);
  grasp.i++;
 }
}
