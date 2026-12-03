// Guided, reversible operation of the real joints in the viewer. Native
// contact tasks use Lab.step and apply forces to the free driver instead.
export class Manual {
 constructor(lab){
  this.lab=lab;
  this.assembly=lab.assembly;
  this.bodies=new Map(lab.poses);
  this.tools=new Map();
  const {m,mj}=lab;
  for(const c of lab.spec.components.filter(c=>c.kind==='driver'||c.kind==='card')){
   const k=mj.mj_name2id(m,mj.mjtObj.mjOBJ_JOINT.value,c.id+'.pose');
   this.tools.set(c.id,{kind:c.kind,hex:c.hex,reach:c.reach,body:this.bodies.get(c.id+'.root'),
      idx:m.jnt_qposadr[k],vel:m.jnt_dofadr[k],
      park:mj.mj_name2id(m,mj.mjtObj.mjOBJ_EQUALITY.value,c.id+'.park')});
  }
  this.driver=null;
  this.cards={};
  this.supported=new Set();
  this.turns=new Map();
 }
 forward(){const {mj,m,d}=this.lab;mj.mj_forward(m,d);}
 returnTool(tool){
  const {m,d}=this.lab,{idx,park,vel}=this.tools.get(tool);
  d.eq_active[park]=1;
  d.qpos.set(m.qpos0.subarray(idx,idx+7),idx);
  d.qvel.fill(0,vel,vel+6);
  this.forward();
 }
 park(){
  if(!this.driver)return;
  this.returnTool(this.driver.tool);
  this.turns.delete(this.driver.joint);
  this.driver=null;
 }
 placeCard({tool,gap,fraction=.5,uv=[0,0],roll=0,park=false}){
  const t=this.tools.get(tool);
  if(t?.kind!=='card')throw Error('Unknown viewing card');
  if(park){this.returnTool(tool);delete this.cards[tool];return;}
  const {a,b}=gap,axis=b.map((u,i)=>u-a[i]),len=Math.hypot(...axis);
  if(![...a,...b,fraction,...uv,roll,len].every(Number.isFinite)||len<.001||fraction<0||fraction>1)
    throw Error('Invalid card position');
  // Align the front of the pad to a snapshot of the chosen beam. Keep
  // the resulting world pose fixed even as a mirror or beam moves.
  const y=axis.map(u=>u/len);
  const cross=([a,b,c],[u,v,w])=>[b*w-c*v,c*u-a*w,a*v-b*u];
  const right=cross(y,Math.abs(y[2])>.99?[0,-1,0]:[0,0,1]);
  const x=right.map(u=>u/Math.hypot(...right)),z=cross(x,y);
  const c=Math.cos(roll*Math.PI/180),s=Math.sin(roll*Math.PI/180);
  const rot=y.flatMap((v,i)=>[x[i]*c-z[i]*s,v,x[i]*s+z[i]*c]);
  const {d,mj}=this.lab,{idx}=t;
  const old=d.qpos.slice(idx,idx+7),active=d.eq_active[t.park];
  d.eq_active[t.park]=0;
  for(let i=0;i<3;i++)
    d.qpos[idx+i]=.001*(a[i]+fraction*axis[i]-uv[0]*rot[3*i]-uv[1]*rot[3*i+2]);
  mj.mju_mat2Quat(d.qpos.subarray(idx+3,idx+7),rot);
  this.forward();
  const obstacle=this.obstruction(t.body);
  if(obstacle){
    d.qpos.set(old,idx);d.eq_active[t.park]=active;
    this.forward();
    return 'Card blocked by '+obstacle+'. Try another position or rotate the grip.';
  }
  d.qvel.fill(0,t.vel,t.vel+6);
  this.cards[tool]={gap,fraction,uv,roll};
 }
 follow(z){
  if(!this.driver)return;
  const {joint,tool,index=0}=this.driver,{lab}=this,{m,mj,d}=lab;
  const {idx,body,park}=this.tools.get(tool);
  const socket=lab.joints.get(joint).socket,k=this.bodies.get(socket.body);
  d.eq_active[park]=0;
  z??=-socket.depth;
  for(let i=0;i<3;i++)
   d.qpos[idx+i]=d.xpos[3*k+i]+.001*z*d.xmat[9*k+3*i+2];
  const [w,x,y,v]=d.xquat.subarray(4*k,4*k+4),t=index*Math.PI/6,c=Math.cos(t),s=Math.sin(t);
  d.qpos.set([w*c-v*s,x*c+y*s,y*c-x*s,v*c+w*s],idx+3);
  mj.mj_kinematics(m,d);
  mj.mj_collision(m,d);
  return this.obstruction(body);
 }
 obstruction(body){
  const {lab}=this,{m,d}=lab;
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
  const {tool,joint,index}=request;
  const socket=this.lab.joints.get(joint)?.socket;
  if(!this.tools.has(tool)||!socket)throw Error('Unknown driver or socket');
  const j=this.lab.joints.get(joint);
  if(j.kit&&!this.assembly.mounted(j.comp))return 'Mount that part before turning its screw.';
  const {hex,reach}=this.tools.get(tool);
  if(hex!==socket.hex)return 'This socket takes a '+socket.hex+' mm hex driver.';
  if(index!=null&&(!Number.isInteger(index)||index<0||index>5))throw Error('Hex index must be 0 through 5.');
  const old=this.driver;
  if(old?.joint===joint&&old.tool===tool&&(index==null||index===(old.index??0)))return;
  // Reindex by reseating, never by turning the engaged bit within the head.
  if(old?.joint===joint&&old.tool===tool){
   const obstacle=this.follow(-socket.depth*.5)||this.follow(.35);
   if(obstacle){this.follow();return 'Cannot withdraw the key past '+obstacle+'.';}
  }
  this.park();
  let obstacle;
  for(const i of reach&&index==null?[0,1,2,3,4,5]:[index]){
   this.driver=reach?{tool,joint,index:i}:{tool,joint};
   obstacle=this.follow(.35)||this.follow(-socket.depth*.5)||this.follow();
   if(!obstacle){this.forward();return;}
  }
  this.park();
  if(old){this.driver=old;this.follow();}
  const hint=reach?(index==null?'Adjust the mount or try the screwdriver.':'Choose another key angle.'):
                   'Try the '+hex+' mm Allen key.';
  return 'No clearance at '+obstacle+'. '+hint;
 }
 limit(q){
  if(!this.driver)return;
  const {joint,tool}=this.driver,{lab}=this;
  if(!(joint in q))return;
  const {d,m,mj}=lab,j=lab.joints.get(joint),{reach,hex}=this.tools.get(tool);
  const from=lab.value(joint),delta=q[joint]-from;
  // Sweep in substeps so even a slow browser cannot rotate a crossbar
  // through a post. At the free end each step spans at most half a flat.
  const n=Math.ceil(Math.abs(delta)/(reach?90*hex/(Math.PI*reach):90));
  const followers=lab.followers.filter(j=>j.follow[0]===joint);
  for(let i=1;i<=n;i++){
   const a=from+delta*i/n;
   d.qpos[j.idx]=a*j.scale;
   for(const f of followers)d.qpos[f.idx]=a*f.follow[1]*f.scale;
   mj.mj_kinematics(m,d);
   const obstacle=this.follow();
   if(obstacle){
    q[joint]=from+delta*(i-1)/n;
    this.turns.delete(joint);
    return 'Turn stopped at '+obstacle+'. '+(reach?'Reseat the key at another angle.':'Try the Allen key.');
   }
  }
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
   // Smoothstep can round beyond 1 just before a hard stop; an MJCF
   // keyframe can also round a fraction of a degree beyond that stop.
   const f=Math.min(1,u*u*(3-2*u)),j=lab.joints.get(key);
   const v=(1-f)*t.from+f*t.to;
   q[key]=j.lo==null?v:Math.max(j.lo,Math.min(j.hi,v));
   if(u===1){q[key]=t.to;this.turns.delete(key);}
  }
  if(Object.keys(q).length){
   const notice=this.limit(q);
   lab.set(q);
   return notice;
  }
 }
 apply({reset,seat,drive,park,flip,support,steps,q,dt,card,assembly}){
  const lab=this.lab;
  if(reset!==undefined){
   this.driver=null;this.supported.clear();this.turns.clear();
   this.cards={};
   lab.reset(reset);return;
  }
  if(this.assembly?.moving){
   if(!dt)return 'Wait for the part to settle.';
   lab.d.time+=dt;
   return this.assembly.advance(dt);
  }
  if(assembly){
   if(!this.assembly)return 'This table has no iris kit.';
   if(this.driver)return 'Park the driver before moving a part.';
   if(this.turns.size)return 'Wait until the mechanism settles.';
   return this.assembly.act(assembly);
  }
  if(card)return this.placeCard(card);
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
   this.cards={};
   lab.step(steps);return;
  }
  const notice=dt?this.advance(dt):null;
  if(q){
   for(const key of Object.keys(q))this.turns.delete(key);
   // Direct joint edits are unassisted; do not teleport a seated tool.
   if(this.driver&&this.driver.joint in q)this.park();
   lab.set(q);
  }
  const obstacle=this.follow();
  if(obstacle){
   this.park();
   return 'Driver returned to stand to clear '+obstacle+'.';
  }
  for(const tool of Object.keys(this.cards)){
   const obstacle=this.obstruction(this.tools.get(tool).body);
   if(obstacle){
     this.placeCard({tool,park:true});
     return tool.toUpperCase()+' returned to the stand to clear '+obstacle+'.';
   }
  }
  return notice;
 }
 observe(sent){
  const {lab}=this;
  return {...lab.observe(sent),driver:this.driver,cards:this.cards,supported:[...this.supported],
          moving:!!this.assembly?.moving||this.turns.size>0||lab.falling(this.supported)};
 }
}
