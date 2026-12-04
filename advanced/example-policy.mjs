// Browser version of example_policy.py. Call once per 5 control ticks (20 Hz).
const plateX=-.324, plateY=-.641, mast=.78;
const {acos,atan2,cos,hypot,max,min,PI,sin}=Math;

function reach([x,y,yaw],height){
 // Planar elbow-up Panda IK, with vertical fingers and a 9 mm opening.
 const dx=plateX-x-.04*cos(yaw),dy=plateY-y-.04*sin(yaw);
 const heading=atan2(dy,dx);
 const r=hypot(dx,dy)-.088,z=height-mast-.333+.2104;
 const a=hypot(.316,.0825),b=hypot(.384,.0825);
 const bend=acos((r*r+z*z-a*a-b*b)/(2*a*b));
 const shoulder=atan2(r,z)-atan2(b*sin(bend),a+b*cos(bend))-atan2(.0825,.316);
 const elbow=-(bend+atan2(.0825,.316)+atan2(.0825,.384));
 return [heading-yaw,shoulder,0,elbow,0,shoulder-elbow,heading-PI/4,.009];
}

function steer(sim){
 if(!sim.mobile||sim.task.id!=='modular.dock')throw Error('Choose mobile bases and the STM docking task');
 if(sim.failed||sim.done)return;
 const pose=sim.platforms.right.pose;
 if(!sim.arrived){
  const speed=max(0,min(.24,1.7*(-1.245-pose[1])));
  sim.command({}, {}, {right:[speed,0,mast]});
  return;
 }
 const {mj,m,d}=sim;
 const site=mj.mj_name2id(m,mj.mjtObj.mjOBJ_SITE.value,sim.arms.right.site);
 const [x,y,z]=d.site_xpos.subarray(site*3,site*3+3);
 // Hover, press the passive head to its seat, then lift off when locked.
 let height=1.12;
 if(hypot(x-plateX,y-plateY)<.002&&!('lab.dock' in sim.blocked)){
  const dz=min(.0015,max(0,d.qpos[sim.j['lab.dock'].p]));
  height=max(1.06,min(height,z-dz));
 }
 const motors={};
 for(const [name,[target]] of Object.entries(sim.task.steps[sim.stage].target))
  if(name.startsWith('lab.tip_'))motors[name]=target;
 sim.command(motors,{right:reach(pose,height)},{right:[0,0,mast]});
}

// Match the Python evaluator's 50 ms control intervals even when frames
// split a control interval in two. An extra mj_forward mid-interval can
// alter the bias force and the subsequent contact trajectory.
export function advancePolicy(sim,ticks){
 while(ticks>0&&!sim.done&&!sim.failed){
  const left=5-Math.round(sim.d.time*100)%5;
  if(left===5)steer(sim);
  const n=Math.min(left,ticks);
  sim.step(n,n===left);
  if(n<left){
   if(sim.done)sim.step(left-n); // End on the evaluator's reporting boundary.
   else{
    sim.mj.mj_kinematics(sim.m,sim.d);
    sim.mj.mj_camlight(sim.m,sim.d);
   }
  }
  ticks-=n;
 }
}
