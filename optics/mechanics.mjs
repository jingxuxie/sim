// SI inside MuJoCo, mm and degrees at the user interface.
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
  this.followers=[...this.joints.values()].filter(j=>j.follow);
  this.reset(0);
 }
 reset(index){
  this.mj.mj_resetDataKeyframe(this.m,this.d,0);
  this.locks.forEach(j=>this.m.eq_data[j.eq*this.mj.mjNEQDATA]=0);
  this.set(this.spec.presets[index].q);
 }
 value(key){
  const j=this.joints.get(key);
  return this.d.qpos[j.idx]/j.scale;
 }
 updateLocks(){
  const {d,m,mj}=this;
  for(const j of this.locks){
   const active=this.value(j.lock)<59.999999;
   if(active&&!d.eq_active[j.eq])m.eq_data[j.eq*mj.mjNEQDATA]=d.qpos[j.idx];
   d.eq_active[j.eq]=active?1:0;
  }
 }
 step(steps=1){
  for(let i=0;i<steps;i++){
   this.updateLocks();
   this.mj.mj_step(this.m,this.d);
  }
  this.mj.mj_forward(this.m,this.d);
 }
 set(values){
  const {d,m,mj}=this;
  for(const [key,v] of Object.entries(values)){
   const j=this.joints.get(key);
   if(!j||j.hidden||!Number.isFinite(v)||j.lo!==null&&(v<j.lo||v>j.hi))throw Error('Out of range: '+key);
   if(j.lock&&(values[j.lock]??this.value(j.lock))<59.999999)throw Error('Release the post lock first');
  }
  for(const [key,v] of Object.entries(values)){
   const j=this.joints.get(key);
   d.qpos[j.idx]=v*j.scale;
  }
  for(const {idx,scale,follow:[key,k]} of this.followers)d.qpos[idx]=this.value(key)*k*scale;
  d.qvel.fill(0);this.updateLocks();
  mj.mj_forward(m,d);
 }
 observe(){
  const {d}=this,p=(v,i)=>[1000*v[i*3],1000*v[i*3+1],1000*v[i*3+2]];
  const q={},sites={},poses={};
  const pos=d.xpos,quat=d.xquat,sp=d.site_xpos,mat=d.site_xmat;
  for(const [name,k] of this.poses)poses[name]={p:p(pos,k),q:Array.from(quat.subarray(4*k,4*k+4))};
  for(const [name,k] of this.sites){
   const col=n=>[mat[9*k+n],mat[9*k+n+3],mat[9*k+n+6]];
   sites[name]={p:p(sp,k),x:col(0),n:col(1),z:col(2)};
  }
  for(const id of this.joints.keys())q[id]=this.value(id);
  return {q,poses,sites,time:d.time};
 }
}
