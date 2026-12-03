// Guided, reversible operation of the real joints in the viewer. Native
// contact tasks use Lab.step and apply forces to the free driver instead.
export class Manual {
 constructor(lab){
  this.lab=lab;
  this.bodies=new Map(lab.poses);
  this.tools=new Map();
  const {m,mj}=lab;
  for(const c of lab.spec.components.filter(c=>c.kind==='driver')){
   const k=mj.mj_name2id(m,mj.mjtObj.mjOBJ_JOINT.value,c.id+'.pose');
   this.tools.set(c.id,{hex:c.hex,body:this.bodies.get(c.id+'.root'),idx:m.jnt_qposadr[k],
      park:mj.mj_name2id(m,mj.mjtObj.mjOBJ_EQUALITY.value,c.id+'.park')});
  }
  this.driver=null;
  this.supported=new Set();
  this.turns=new Map();
 }
 forward(){const {mj,m,d}=this.lab;mj.mj_forward(m,d);}
 park(){
  if(!this.driver)return;
  const {m,d}=this.lab,{idx,park}=this.tools.get(this.driver.tool);
  d.eq_active[park]=1;
  d.qpos.set(m.qpos0.subarray(idx,idx+7),idx);
  this.turns.delete(this.driver.joint);
  this.driver=null;
  this.forward();
 }
 follow(){
  if(!this.driver)return;
  const {joint,tool}=this.driver,{lab}=this,{m,d}=lab;
  const {idx,body,park}=this.tools.get(tool);
  const socket=lab.joints.get(joint).socket,k=this.bodies.get(socket.body);
  d.eq_active[park]=0;
  for(let i=0;i<3;i++)
   d.qpos[idx+i]=d.xpos[3*k+i]-.001*socket.depth*d.xmat[9*k+3*i+2];
  d.qpos.set(d.xquat.subarray(4*k,4*k+4),idx+3);
  this.forward();
  const cs=d.contact;
  try{
   for(let i=0;i<cs.size();i++){
    const c=cs.get(i);
    try{
     const a=m.geom_bodyid[c.geom1],b=m.geom_bodyid[c.geom2];
     if(c.dist>=-1e-6||a!==body&&b!==body)continue;
     const id=lab.poses.find(([,k])=>k===(a===body?b:a))[0].split('.')[0];
     return lab.spec.components.find(c=>c.id===id).title;
    }finally{c.delete();}
   }
  }finally{cs.delete();}
 }
 seat(request){
  const {tool,joint}=request;
  const socket=this.lab.joints.get(joint)?.socket;
  if(!this.tools.has(tool)||!socket)throw Error('Unknown driver or socket');
  if(this.tools.get(tool).hex!==socket.hex)return 'This socket takes a '+socket.hex+' mm hex driver.';
  if(this.driver?.joint===joint&&this.driver.tool===tool)return;
  const old=this.driver;
  this.park();
  this.driver={tool,joint};
  const obstacle=this.follow();
  if(!obstacle)return;
  this.park();
  if(old){this.driver=old;this.follow();}
  return 'No clearance at '+obstacle+'. '+(tool==='long'?'Try the compact driver.':'Adjust the mount and try again.');
 }
 animate(key,to,speed){
  const from=this.lab.value(key);
  if(Math.abs(to-from)<1e-6){this.turns.delete(key);return;}
  this.turns.set(key,{from,to,elapsed:0,duration:Math.max(.20,Math.abs(to-from)/speed)});
 }
 advance(dt){
  const lab=this.lab;
  if(lab.falling(this.supported))lab.advance(dt,this.supported);
  else lab.d.time+=dt;
  const q={};
  for(const [key,t] of this.turns){
   t.elapsed+=dt;
   const u=Math.min(1,t.elapsed/t.duration);
   q[key]=t.from+(t.to-t.from)*u*u*(3-2*u);
   if(u===1){q[key]=t.to;this.turns.delete(key);}
  }
  if(Object.keys(q).length)lab.set(q);
 }
 apply({reset,seat,drive,park,flip,support,steps,q,dt}){
  const lab=this.lab;
  if(reset!==undefined){
   this.driver=null;this.supported.clear();this.turns.clear();
   lab.reset(reset);return;
  }
  if(park){this.park();return;}
  if(seat||drive){
   if(drive&&!Number.isFinite(drive.delta))throw Error('Specify a turn angle in degrees.');
   const fail=this.seat(seat||drive);
   if(fail||!drive)return fail;
   const {joint,delta}=drive,j=lab.joints.get(joint);
   const prev=this.turns.get(joint)?.to??lab.value(joint);
   this.animate(joint,Math.max(j.lo,Math.min(j.hi,prev+delta)),420);
  }
  if(flip){
   const prev=this.turns.get(flip)?.to??lab.value(flip);
   this.animate(flip,prev<45?90:0,250);
  }
  if(support){
   if(support.on)this.supported.add(support.id);
   else this.supported.delete(support.id);
  }
  if(!dt&&!q&&!steps)return;
  if(steps){
   // Release any manual grasp before integrating contact dynamics.
   this.driver=null;this.supported.clear();this.turns.clear();
   lab.step(steps);return;
  }
  if(dt)this.advance(dt);
  if(q){
   for(const key of Object.keys(q))this.turns.delete(key);
   lab.set(q);
  }
  const obstacle=this.follow();
  if(obstacle){
   this.park();
   return 'Driver returned to stand to clear '+obstacle+'.';
  }
 }
 observe(sent){
  const {lab}=this;
  return {...lab.observe(sent),driver:this.driver,supported:[...this.supported],
          moving:this.turns.size>0||lab.falling(this.supported)};
 }
}
