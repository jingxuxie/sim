// Guided counterpart of assembly.py. Transfers move real free bodies and
// sample intermediate poses, including the sideways entry of the fork.
export class Assembly {
 constructor(lab,id){
   this.lab=lab;
   this.drawer=lab.spec.components.find(c=>c.id==='drawer');
   const {m}=lab;
   this.stack=this.drawer.stack;
   this.parts=new Map(this.stack.map(k=>[k,{
     idx:m.jnt_qposadr[id('JOINT',k+'.pose')],
     mount:id('EQUALITY',k+'.mount'),park:id('EQUALITY',k+'.park'),
     weight:m.body_subtreemass[id('BODY',k+'.root')],
   }]));
   this.reset();
 }
 reset(){
   this.held=null;this.moving=null;
   this.tap=this.drawer.station[1];
   this.rel('kit_holder')[1]=this.tap*.001;
 }
 rel(k){
   const start=this.parts.get(k).mount*this.lab.mj.mjNEQDATA+3;
   return this.lab.m.eq_data.subarray(start,start+7);
 }
 mounted(k){return !!this.lab.d.eq_active[this.parts.get(k).mount];}
 parked(k){return !!this.lab.d.eq_active[this.parts.get(k).park];}
 payload(){
   return ['kit_post','kit_iris'].reduce((w,k)=>w+(this.mounted(k)?this.parts.get(k).weight:0),0);
 }
 observe(){
   return {mounted:this.stack.filter(k=>this.mounted(k)),parked:this.stack.filter(k=>this.parked(k)),
     held:this.held,tap:this.mounted('kit_holder')?this.tap:null,moving:this.moving?.k??null};
 }
 target(k,storage=false,tap=this.tap){
   const {m,d,mj}=this.lab,{idx,mount}=this.parts.get(k);
   if(storage){
     const p=m.qpos0.slice(idx,idx+7);
     p[1]-=.001*this.lab.value('drawer.pull');
     return p;
   }
   const parent=m.eq_obj1id[mount],p=this.rel(k).slice(),out=p.slice();
   if(k==='kit_holder')p[1]=.001*tap;
   for(let i=0;i<3;i++){
     out[i]=d.xpos[parent*3+i];
     for(let j=0;j<3;j++)out[i]+=d.xmat[parent*9+i*3+j]*p[j];
   }
   mj.mju_mulQuat(out.subarray(3),d.xquat.subarray(4*parent,4*parent+4),p.subarray(3));
   return out;
 }
 sync(q){
   const {m,d,mj}=this.lab;
   if('drawer.pull' in q)
     for(const k of this.stack)if(this.parked(k))d.qpos.set(this.target(k,true),this.parts.get(k).idx);
   if('kit_holder.height' in q){
     for(const k of ['kit_post','kit_iris'])if(this.mounted(k)){
       mj.mj_kinematics(m,d);
       d.qpos.set(this.target(k),this.parts.get(k).idx);
     }
   }
 }
 act({op,part:k,tap=this.tap}){
   if(!this.parts.has(k)||!this.drawer.taps.includes(tap))return 'Choose a part and a drilled tap.';
   if(!['pick','place','remove','return'].includes(op))return 'Unknown part operation.';
   const take=op==='pick'||op==='remove',storage=op==='pick'||op==='return';
   if(this.held!==(take?null:k))return take?'Place or return the held part first.':'Pick up that part first.';
   if(storage&&this.lab.value('drawer.pull')<169.9)return 'Open the drawer fully first.';
   if(take&&!(storage?this.parked(k):this.mounted(k)))return 'Check the location of this part.';
   const i=this.stack.indexOf(k);
   if(op==='place'&&this.stack.slice(0,i).some(j=>!this.mounted(j)))return 'Fit the preceding parts first.';
   if(op==='remove'&&this.stack.slice(i+1).some(j=>this.mounted(j)))return 'Remove the upper parts first.';
   if(k==='kit_bolt'&&this.lab.value('kit_bolt.screw')<2159)return 'Back the bolt out six turns first.';
   if(k==='kit_post'&&!storage){
     if(this.lab.value('kit_bolt.screw')>5)return 'Tighten the fork bolt first.';
     if(this.lab.value('kit_holder.screw')<59.999999)return 'Release the holder screw first.';
   }
   const {d}=this.lab,{idx,mount,park}=this.parts.get(k);
   const original=d.qpos.slice(idx,idx+7);
   const route=[take?original:this.target(k,storage,tap)];
   if(!storage&&k==='kit_fork'){
     const toe=route[0].slice();toe[0]+=.034;route.push(toe);
   }
   const lift=route.at(-1).slice();lift[2]=.176;route.push(lift);
   route.push(take?new Float64Array([.001*(this.drawer.station[0]-28),.225,.176,...this.rel(k).slice(3)]):original);
   if(!take)route.reverse();
   const poses=[];
   for(let i=1;i<route.length;i++){
     const a=route[i-1],b=route[i].slice();
     if(a.slice(3).reduce((u,v,j)=>u+v*b[3+j],0)<0)
       for(let j=3;j<7;j++)b[j]*=-1;
     const step=Math.min(a[1],b[1])>.25?.004:.015;
     const n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])/step));
     for(let j=1;j<=n;j++){
       const p=a.map((v,h)=>v+(b[h]-v)*j/n);
       const norm=Math.hypot(...p.slice(3));
       for(let h=3;h<7;h++)p[h]/=norm;
       poses.push(p);
     }
   }
   const eq=storage?park:mount;
   d.eq_active[eq]=0;
   this.moving={k,idx,poses,eq,op,tap,take,original,elapsed:0,n:0,duration:storage?1:.65};
 }
 obstruction(k){
   const {m,d,owners}=this.lab,cs=d.contact;
   try{
     for(let i=0;i<cs.size();i++){
       const c=cs.get(i);
       try{
         if(c.dist>=-3e-5)continue;
         const a=owners.get(m.geom_bodyid[c.geom1]),b=owners.get(m.geom_bodyid[c.geom2]);
         if(a===k||b===k)return a===k?b:a;
       }finally{c.delete();}
     }
   }finally{cs.delete();}
 }
 advance(dt){
   const g=this.moving;
   if(!g)return;
   const {m,d,mj}=this.lab;
   const u=Math.min(1,(g.elapsed+=dt)/g.duration);
   const stop=Math.floor(g.poses.length*u*u*(3-2*u));
   while(g.n<stop){
     d.qpos.set(g.poses[g.n++],g.idx);
     mj.mj_kinematics(m,d);mj.mj_collision(m,d);
     const obstacle=this.obstruction(g.k);
     if(obstacle){
       d.qpos.set(g.original,g.idx);d.eq_active[g.eq]=+g.take;
       mj.mj_forward(m,d);
       this.moving=null;
       return 'Part blocked by '+this.lab.spec.components.find(c=>c.id===obstacle).title+'.';
     }
   }
   if(u===1){
     if(g.op==='place'&&g.k==='kit_holder'){
       this.tap=g.tap;
       this.rel(g.k)[1]=.001*g.tap;
     }
     d.eq_active[g.eq]=+!g.take;
     this.held=g.take?g.k:null;
     this.moving=null;
   }
   mj.mj_forward(m,d);
 }
}
