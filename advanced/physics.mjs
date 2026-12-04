// MuJoCo runs at 500 Hz. Targets, interlocks and settled-pose scoring
// update at 100 Hz, matching env.py. Only reset writes joint positions.
const entries=Object.entries;
function slew(ctrl,i,to,rate){
 const step=.01*rate;
 ctrl[i]+=Math.max(-step,Math.min(step,to-ctrl[i]));
}
function product([w,x,y,z],[a,b,c,d]){
 return [w*a-x*b-y*c-z*d,w*b+x*a+y*d-z*c,w*c+y*a+z*b-x*d,w*d+z*a+x*c-y*b];
}
export class Simulation {
 constructor(mj,spec,task,workcell=null){
  this.mj=mj;this.spec=spec;this.rig=workcell?.rig;
  const m=this.m=mj.MjModel.from_xml_string(workcell?.xml||spec.xml);
  this.d=new mj.MjData(m);
  const type=name=>mj.mjtObj['mjOBJ_'+name].value;
  const index=(tag,name)=>{
   const id=mj.mj_name2id(m,type(tag),name);
   if(id<0)throw Error('Missing '+tag+': '+name);
   return id;
  };
  const names=(tag,count)=>Array.from({length:count},(_,i)=>mj.mj_id2name(m,type(tag),i));
  this.bodies=names('BODY',m.nbody);
  this.cameras=names('CAMERA',m.ncam);
  this.j={};this.assists=[];this.locks={};this.arms={};this.platforms={};
  for(const j of spec.joints){
   const i=index('JOINT',j.id),a=!j.follow&&(!workcell||j.powered);
   const joint=this.j[j.id]={...j,p:m.jnt_qposadr[i],v:m.jnt_dofadr[i]};
   if(a){
    joint.drive=index('ACTUATOR','assist.'+j.id);
    this.assists.push(joint);
   }
  }
  for(const g of spec.gates)this.locks[g.joint]=index('EQUALITY','gate.'+g.joint);
  for(const [side,s] of entries(this.rig?.arms||{})){
   this.arms[side]={...s,pos:s.joints.map(v=>m.jnt_qposadr[index('JOINT',v)]),
    drives:s.actuators.map(v=>index('ACTUATOR',v))};
   if(s.drive){
    const g=s.drive,root=index('JOINT',side+'_chassis');
    const dofs=names=>names.map(n=>m.jnt_dofadr[index('JOINT',n)]);
    this.platforms[side]={...g,p:m.jnt_qposadr[root],v:m.jnt_dofadr[root],
     axles:dofs(g.joints.slice(0,2)),lift:g.joints.slice(2).map(n=>m.jnt_qposadr[index('JOINT',n)]),
     gravity:dofs([...g.joints.slice(2),...s.joints]),origin:s.base,
     act:g.actuators.map(n=>index('ACTUATOR',n))};
   }
  }
  this.mobile=!!this.platforms.left;
  this.reset(task);
 }
 reset(task=this.task){
  this.task=task;
  const {m,d,mj}=this;
  mj.mj_resetDataKeyframe(m,d,0);
  const q=d.qpos,ctrl=d.ctrl;
  for(const [n,x] of entries(task.start)){
   const j=this.j[n];q[j.p]=x*j.scale;
  }
  for(const j of Object.values(this.j))if(j.follow){
   const src=this.j[j.follow[0]];
   q[j.p]=q[src.p]*j.follow[1]*j.scale/src.scale;
  }
  for(const j of this.assists){
   j.target=q[j.p]/j.scale;
   ctrl[j.drive]=q[j.p];
  }
  for(const a of Object.values(this.arms))a.target=a.home.slice();
  this.stage=0;this.hold=0;this.failed=false;this.contact=false;
  this.arrived=!this.mobile;this.bumped=false;this.reason='';
  for(const a of Object.values(this.platforms)){
   a.target=a.home.slice();a.travel=a.path=a.parking=0;
  }
  if(this.mobile)this.observeBase();
  this.interlocks();
  mj.mj_forward(m,d);
 }
 matches(goal,settled=false){
  const q=this.d.qpos,v=this.d.qvel;
  for(const [name,[x,tol]] of entries(goal)){
   const j=this.j[name];
   if(Math.abs(q[j.p]/j.scale-x)>tol+1e-8)return false;
   if(settled&&Math.abs(v[j.v]/j.scale)>5*tol)return false;
  }
  return true;
 }
 interlocks(){
  const {d,m,mj}=this, active=d.eq_active;
  this.blocked={};
  for(const g of this.spec.gates)if(!g.any.some(v=>this.matches(v)))this.blocked[g.joint]=g.reason;
  for(const [n,i] of entries(this.locks)){
   const lock=n in this.blocked;
   if(lock&&!active[i])m.eq_data[i*mj.mjNEQDATA]=d.qpos[this.j[n].p];
   active[i]=+lock;

  }
 }

 command(targets={},arms={},drive={}){
  for(const [n,x] of entries(targets)){
   const j=this.j[n];
   if(j?.drive===undefined||!Number.isFinite(x)||x<j.lo||x>j.hi)throw Error("Invalid command: "+n);
   j.target=x;
  }
  for(const [side,target] of entries(arms)){
   const a=this.arms[side];
   if(!a||target.length!==a.limits.length||!target.every((x,i)=>Number.isFinite(x)&&
       x>=a.limits[i][0]-1e-8&&x<=a.limits[i][1]+1e-8))throw Error('Invalid arm target');
   a.target=target.slice();
  }
  for(const [side,cmd] of entries(drive)){
   const a=this.platforms[side];
   if(!a||cmd.length!==3||!cmd.every((x,i)=>Number.isFinite(x)&&
      x>=a.limits[i][0]&&x<=a.limits[i][1]))throw Error('Invalid drive target');
   a.target=cmd.slice();
  }
 }
 drive(){
  const {ctrl,qfrc_applied:force,qfrc_bias:bias}=this.d;
  for(const a of Object.values(this.platforms)){
   const [v,w,z]=a.target,n=a.lift.length;
   const h=(z-a.limits[2][0])/n;
   a.act.forEach((k,i)=>slew(ctrl,k,i<2?(v+(i?1:-1)*a.track*w)/a.radius:h,
                              i<2?a.wheelAccel:a.travelRate/n));
   for(const k of a.gravity)force[k]=bias[k];
  }
 }
 observeBase(){
  const q=this.d.qpos,v=this.d.qvel;
  for(const a of Object.values(this.platforms)){
   const [x,y,,w,i,j,k]=q.subarray(a.p,a.p+7),[bx,by,r]=a.bay;
   const yaw=Math.atan2(2*(w*k+i*j),1-2*(j*j+k*k));
   const speed=Math.hypot(v[a.v],v[a.v+1]),turn=v[a.v+5];
   a.travel=Math.max(a.travel,Math.hypot(x-a.origin[0],y-a.origin[1]));
   a.path+=.01*speed;
   a.distance=Math.hypot(x-bx,y-by);
   a.height=a.lift.reduce((h,l)=>h+q[l],a.limits[2][0]);
   a.pose=[x,y,yaw];a.speed=speed;a.turn=turn;
   const docked=a.distance<=r&&a.travel>=.3&&speed<.025&&Math.abs(turn)<.06;
   a.parking=docked?a.parking+1:0;
   if(a.parking>=15)this.arrived=true;
   if(1-2*(i*i+j*j)<.96){this.reason='Platform tipped';this.failed=true;}
  }
 }
 get done(){return this.stage===this.task.steps.length&&!this.failed;}
 guide(){
  if(this.rig||this.done)throw Error('Use the fixture to replay a task');
  const goals=this.task.steps[this.stage].target;
  this.command(Object.fromEntries(entries(goals).filter(([n])=>this.j[n].drive!==undefined)
     .map(([n,[x]])=>[n,x])));
 }
 step(ticks,forward=true){
  const {d,m,mj}=this;
  for(let tick=0;tick<ticks;tick++){
   const ctrl=d.ctrl,q=d.qpos;
   for(const j of this.assists){
    if(this.blocked[j.id])ctrl[j.drive]=q[j.p];
    else slew(ctrl,j.drive,j.target*j.scale,j.speed*j.scale);
   }
   for(const a of Object.values(this.arms)){
    a.drives.forEach((idx,i)=>{
     const k=Math.min(i,7),ratio=i<7?1:.5;
     slew(ctrl,idx,a.target[k]*ratio,a.speed[k]*ratio);
    });
   }
   const before=d.time;
   if(this.mobile)this.drive();
   for(let i=0;i<5;i++)mj.mj_step(m,d);
   if(this.mobile)this.observeBase();
   this.interlocks();
   if(d.time<before+.009||!d.qpos.every(Number.isFinite))this.failed=true;
   if(this.rig&&d.ncon&&(this.mobile||!this.contact)){
    const cs=d.contact;
    for(let i=0;i<d.ncon;i++){
     const c=cs.get(i);
     const bits=[m.geom_contype[c.geom1],m.geom_contype[c.geom2]];
     if(this.mobile&&[4,8].includes(Math.min(...bits))&&c.dist<0){
      this.bumped=true;
      if(c.dist<-.0005){this.reason='Platform collision';this.failed=true;}
     }
     if(Math.min(...bits)===1&&Math.max(...bits)>=16&&c.dist<=0&&
        m.geom_bodyid[c.geom1]&&m.geom_bodyid[c.geom2])this.contact=true;
     c.delete();
    }
    cs.delete();
   }
   if(this.arrived&&!this.done&&!this.failed){
    this.hold=this.matches(this.task.steps[this.stage].target,true)?this.hold+1:0;
    if(this.hold===12){this.stage++;this.hold=0;}
   }
  }
  if(forward)mj.mj_forward(m,d);
 }

 state(){
  const m=this.m,d=this.d;
  const get=(arr,idx,n,scale=1)=>Array.from(arr.subarray(n*idx,n*(idx+1)),x=>x*scale);
  const q={},targets={},poses={},arms={},cameras={};
  for(const [n,j] of entries(this.j)){
   q[n]=d.qpos[j.p]/j.scale;
   if(j.drive!==undefined)targets[n]=j.target;
  }
  this.bodies.forEach((n,i)=>poses[n]={p:get(d.xpos,i,3,1000),q:get(d.xquat,i,4)});
  this.cameras.forEach((n,i)=>cameras[n]={p:get(d.cam_xpos,i,3,1000),
   q:product(get(d.xquat,m.cam_bodyid[i],4),get(m.cam_quat,i,4))});
  for(const [side,a] of entries(this.arms)){
   const vals=a.pos.map(i=>d.qpos[i]);
   vals[7]+=vals.pop();
   arms[side]=vals;
  }
  const drive={};
  for(const [side,a] of entries(this.platforms)){
   const {height,speed,turn,pose,travel,path,distance,target}=a;
   drive[side]={height,speed,turn,pose,travel,path,distance,target};
  }
  return {q,targets,poses,arms,cameras,drive,arrived:this.arrived,reason:this.reason,
          bumped:this.bumped,blocked:this.blocked,time:d.time,stage:this.stage,
          done:this.done,failed:this.failed,contact:this.contact};
 }
 robotContacts(){
  // Export once on workcell creation. The compiler recenters and orients
  // mesh assets; use those vertices together with compiled geom poses.
  const {m,mj}=this,shapes=[];
  const types=['plane','hfield','sphere','capsule','ellipsoid','cylinder','box','mesh'];
  const row=(a,i,n,unit=1)=>Array.from(a.subarray(i*n,i*n+n),v=>unit*v);
  for(let i=0;i<m.ngeom;i++){
   const body=this.bodies[m.geom_bodyid[i]];
   // Bits 0–3 are the workcell; instrument component masks start at bit 4.
   if(body==='world'||m.geom_contype[i]>=16||!(m.geom_contype[i]||m.geom_conaffinity[i]))continue;
   const type=types[m.geom_type[i]];
   const name=mj.mj_id2name(m,mj.mjtObj.mjOBJ_GEOM.value,i);
   const item={name,body,type,pos:row(m.geom_pos,i,3,1000),quat:row(m.geom_quat,i,4),
               size:row(m.geom_size,i,3,1000)};
   if(type==='mesh'){
    const id=m.geom_dataid[i],v=m.mesh_vert,f=m.mesh_face;
    const va=m.mesh_vertadr[id],fa=m.mesh_faceadr[id];
    item.vertices=Array.from({length:m.mesh_vertnum[id]},(_,j)=>row(v,va+j,3,1000));
    item.faces=Array.from({length:m.mesh_facenum[id]},(_,j)=>row(f,fa+j,3));
   }
   shapes.push(item);
  }
  return {shapes};
 }
 dispose(){this.d.delete();this.m.delete();}
}
