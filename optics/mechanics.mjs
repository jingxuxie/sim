// SI inside MuJoCo, mm and degrees at the user interface.
const releaseDeg=60-1e-6;
export class Mechanics {
 constructor(mj,xml,spec){
  const m=mj.MjModel.from_xml_string(xml);
  this.m=m;this.d=new mj.MjData(m);this.mj=mj;this.spec=spec;
  const id=(type,name)=>{
   const k=mj.mj_name2id(m,mj.mjtObj['mjOBJ_'+type].value,name);
   if(k<0)throw Error('Missing '+name);
   return k;
  };
  this.joints=new Map(spec.joints.map(j=>[j.id,{...j,scale:j.kind==='slide'?.001:Math.PI/180,
     idx:m.jnt_qposadr[id('JOINT',j.id)],eq:j.lock?id('EQUALITY',j.id):-1}]));
  this.sites=spec.sites.map(s=>[s.id,id('SITE',s.id)]);
  this.poses=spec.bodies.map(b=>[b.id,id('BODY',b.id)]);
  this.locks=[...this.joints.values()].filter(j=>j.lock);
  for(const j of this.locks){
   const k=id('JOINT',j.id),b=m.jnt_bodyid[k];
   Object.assign(j,{screw:this.joints.get(j.lock),dof:m.jnt_dofadr[k],
                    carrier:b,payload:m.body_subtreemass[b]});
  }
  this.followers=[...this.joints.values()].filter(j=>j.follow);
  this.reset(0);
 }
 reset(index){
  this.mj.mj_resetDataKeyframe(this.m,this.d,0);
  this.locks.forEach(j=>this.m.eq_data[j.eq*this.mj.mjNEQDATA]=this.d.qpos[j.idx]);
  this.set(this.spec.presets[index].q);
 }
 value(key){
  const j=this.joints.get(key);
  return this.d.qpos[j.idx]/j.scale;
 }
 updateLocks(){
  const {d,m,mj}=this;
  const q=d.qpos,active=d.eq_active,damping=m.dof_damping,comp=m.body_gravcomp;
  for(const j of this.locks){
   const angle=q[j.screw.idx]/j.screw.scale,locked=angle<releaseDeg;
   if(locked&&!active[j.eq])m.eq_data[j.eq*mj.mjNEQDATA]=q[j.idx];
   active[j.eq]=locked?1:0;
   // Match Lab.locks_update: the guide carries the weight of the balanced
   // optics. Its viscous drag falls as the thumbscrew releases preload.
   const release=Math.max(0,angle-60);
   const speed=.001*(.2+15*release/(release+330))*Math.sqrt(j.payload/.1);
   comp[j.carrier]=locked?1:1-j.payload/m.body_mass[j.carrier];
   damping[j.dof]=locked?1:9.81*j.payload/speed;
  }
 }
 falling(supported){
  const {eq_active,qpos}=this.d;
  return this.locks.some(j=>!eq_active[j.eq]&&!supported?.has(j.comp)&&qpos[j.idx]>j.lo*j.scale);
 }
 advance(seconds,supported){
  // Manual operation holds all other mechanisms fixed. Integrate the
  // unloaded slide exactly over the elapsed time, independent of frame rate.
  // Use step() instead when a robot or a contact supplies external forces.
  if(!Number.isFinite(seconds)||seconds<0)throw Error('Invalid time increment');
  const {d,m}=this;
  this.updateLocks();
  const {qvel,qpos,eq_active}=d,drag=m.dof_damping,gravity=m.opt.gravity[2];
  for(const j of this.locks){
   const k=j.dof,floor=j.lo*j.scale;
   if(eq_active[j.eq]||supported?.has(j.comp)||qpos[j.idx]<=floor){
    qvel[k]=0;
    continue;
   }
   const tau=j.payload/drag[k],terminal=gravity*tau;
   const delta=(terminal-qvel[k])*(-Math.expm1(-seconds/tau));
   const pos=qpos[j.idx]+terminal*seconds-delta*tau;
   qpos[j.idx]=Math.max(floor,pos);
   qvel[k]=pos>floor?qvel[k]+delta:0;
  }
  d.time+=seconds;
  this.mj.mj_forward(m,d);
 }
 step(steps=1){
  for(let i=0;i<steps;i++){
   this.updateLocks();
   this.mj.mj_step(this.m,this.d);
  }
  this.updateLocks();this.mj.mj_forward(this.m,this.d);
 }
 set(values){
  const {d,m,mj}=this;
  for(const [key,v] of Object.entries(values)){
   const j=this.joints.get(key);
   if(!j||j.hidden||!Number.isFinite(v)||j.lo!==null&&(v<j.lo||v>j.hi))throw Error('Out of range: '+key);
   if(j.lock&&(values[j.lock]??this.value(j.lock))<releaseDeg)throw Error('Release the post lock first');
  }
  for(const [key,v] of Object.entries(values)){
   const j=this.joints.get(key);
   d.qpos[j.idx]=v*j.scale;
  }
  for(const {idx,scale,follow:[key,k]} of this.followers)d.qpos[idx]=this.value(key)*k*scale;
  d.qvel.fill(0);this.updateLocks();
  mj.mj_forward(m,d);
 }
 // Without a cache this is a full observation. In the browser, reuse
 // stationary body poses instead of cloning the entire bench on every tick.
 observe(sent){
  const {d}=this,p=(v,i)=>[1000*v[i*3],1000*v[i*3+1],1000*v[i*3+2]];
  const q={},sites={},poses={};
  const pos=d.xpos,quat=d.xquat,sp=d.site_xpos,mat=d.site_xmat;
  for(const [name,k] of this.poses){
   const prev=sent?.[name],i=3*k,j=4*k;
   if(prev&&prev.p[0]===1000*pos[i]&&prev.p[1]===1000*pos[i+1]&&prev.p[2]===1000*pos[i+2]&&
      prev.q[0]===quat[j]&&prev.q[1]===quat[j+1]&&prev.q[2]===quat[j+2]&&prev.q[3]===quat[j+3])continue;
   poses[name]={p:p(pos,k),q:Array.from(quat.subarray(j,j+4))};
   if(sent)sent[name]=poses[name];
  }
  for(const [name,k] of this.sites){
   const col=n=>[mat[9*k+n],mat[9*k+n+3],mat[9*k+n+6]];
   sites[name]={p:p(sp,k),x:col(0),n:col(1),z:col(2)};
  }
  const positions=d.qpos;
  for(const j of this.joints.values())q[j.id]=positions[j.idx]/j.scale;
  return {q,poses,sites,time:d.time};
 }
}
