// SI inside MuJoCo, mm and degrees at the user interface.
import {Assembly} from './assembly.mjs?v=7';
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
  this.slides=this.locks.filter(j=>j.name==='height');
  this.owners=new Map(this.poses.map(([name,i])=>[i,name.split('.')[0]]));
  for(const j of this.locks){
   const k=id('JOINT',j.id),b=m.jnt_bodyid[k];
   Object.assign(j,{screw:this.joints.get(j.lock),dof:m.jnt_dofadr[k],
                    carrier:b,payload:m.body_subtreemass[b]});
  }
  this.followers=[...this.joints.values()].filter(j=>j.follow);
  if(this.joints.has('drawer.pull'))this.assembly=new Assembly(this,id);
  this.reset(0);
 }
 reset(index){
  this.mj.mj_resetDataKeyframe(this.m,this.d,0);
  this.assembly?.reset();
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
   if(j.name!=='height')continue;
   // Match Lab.locks_update: the guide carries the weight of the balanced
   // optics. Its viscous drag falls as the thumbscrew releases preload.
   const release=Math.max(0,angle-60);
   j.load=j.payload+(j.kit?this.assembly.payload():0);
   const speed=.001*(.2+15*release/(release+330))*Math.sqrt(j.load/.1);
   comp[j.carrier]=locked?1:1-j.payload/m.body_mass[j.carrier];
   damping[j.dof]=locked?1:9.81*j.load/speed;
  }
 }
 falling(supported){
  const {eq_active,qpos}=this.d;
  return this.slides.some(j=>!eq_active[j.eq]&&!supported?.has(j.comp)&&qpos[j.idx]>j.lo*j.scale);
 }
 advance(seconds,supported){
  // Manual operation holds all other mechanisms fixed. Integrate the
  // unloaded slide exactly over the elapsed time, independent of frame rate.
  // Use step() instead when a robot or a contact supplies external forces.
  if(!Number.isFinite(seconds)||seconds<0)throw Error('Invalid time increment');
  const {d,m}=this;
  this.updateLocks();
  const {qvel,qpos,eq_active}=d,drag=m.dof_damping,gravity=m.opt.gravity[2];
  for(const j of this.slides){
   const k=j.dof,floor=j.lo*j.scale;
   if(eq_active[j.eq]||supported?.has(j.comp)||qpos[j.idx]<=floor){
    qvel[k]=0;
    continue;
   }
   const tau=j.load/drag[k],terminal=gravity*tau;
   const delta=(terminal-qvel[k])*(-Math.expm1(-seconds/tau));
   const pos=qpos[j.idx]+terminal*seconds-delta*tau;
   qpos[j.idx]=Math.max(floor,pos);
   qvel[k]=pos>floor?qvel[k]+delta:0;
  }
  if(this.assembly?.mounted('kit_post'))this.assembly.sync({'kit_holder.height':true});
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
  const travel=new Map();
  for(const [key,v] of Object.entries(values)){
   const j=this.joints.get(key);
   if(!j||j.hidden||!Number.isFinite(v)||j.lo!==null&&(v<j.lo||v>j.hi))throw Error('Out of range: '+key);
   if(j.kit&&j.comp!=='drawer'&&!this.assembly.mounted(j.comp))throw Error('Mount that part first.');
   if(j.lock&&(values[j.lock]??this.value(j.lock))<releaseDeg)
     throw Error(j.name==='height'?'Release the post lock first':'Loosen the fork bolt first');
   if(j.lock&&(j.name==='slot'||j.name==='arc')){
     const delta=Math.abs(v-this.value(key));
     if(delta>1e-9)travel.set(j.comp,(travel.get(j.comp)||0)+delta*1.1);
   }
  }
  const start=travel.size?d.qpos.slice():null;
  for(const [key,v] of Object.entries(values)){
   const j=this.joints.get(key);
   d.qpos[j.idx]=v*j.scale;
  }
  for(const {idx,scale,follow:[key,k]} of this.followers)d.qpos[idx]=this.value(key)*k*scale;
  if(start)this.checkBasePath(start,travel);
  this.assembly?.sync(values);
  d.qvel.fill(0);this.updateLocks();
  mj.mj_forward(m,d);
 }
 // Sweep a guided XY move in steps of ~1 mm or less. A forbidden move
 // restores the pre-command pose, including the bolt and its lead.
 checkBasePath(start,travel){
  const {d,m,mj}=this,goal=d.qpos.slice(),n=Math.ceil(Math.max(...travel.values()));
  for(let i=1;i<=n;i++){
   const qpos=d.qpos;
   if(i===n)qpos.set(goal);
   else for(let k=0;k<goal.length;k++)qpos[k]=start[k]+(goal[k]-start[k])*i/n;
   mj.mj_kinematics(m,d);mj.mj_collision(m,d);
   const cs=d.contact;
   let blocked;
   try{
    for(let k=0;k<cs.size();k++){
     const c=cs.get(k),a=this.owners.get(m.geom_bodyid[c.geom1]),b=this.owners.get(m.geom_bodyid[c.geom2]);
     if(c.dist< -1e-6&&(travel.has(a)||travel.has(b)))blocked=travel.has(a)?b:a;
     c.delete();
     if(blocked)break;
    }
   }finally{cs.delete();}
   if(blocked){
    d.qpos.set(start);mj.mj_forward(m,d);
    throw Error('Mount blocked by '+this.spec.components.find(c=>c.id===blocked).title);
   }
  }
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
  return {q,poses,sites,time:d.time,assembly:this.assembly?.observe()};
 }
}
