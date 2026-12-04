// MuJoCo mechanics in SI units. Controllers match the native instrument runtime.
// Only reset/initialization writes qpos; controls use torque, actuators or a weld.
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const tau=2*Math.PI, wrap=x=>((x+Math.PI)%tau+tau)%tau-Math.PI;
const nikonNames={x:'stage_x',y:'stage_y',z:'stage_z',kx:'x_angle',ky:'y_angle',coarse:'coarse_angle',fine:'fine_angle',turret:'turret_angle'};
const slides=['shutter_travel','light_path_travel','nd4_travel','nd8_travel','nd16_travel'];
const jaws=['jaw_left_angle','jaw_right_angle'];

// Mirrors benchmarks.sim.EdgePinch. Plane fixtures have no physical edge.
// Only individual precision-tip contacts on the exposed chip strip qualify.
class EdgePinch {
  constructor(s){
    const bench=s.geoms.bench,b=3*bench.id;
    this.bench=bench.id;this.half=bench.size;
    this.center=Array.from(s.d.geom_xpos.slice(b,b+3));
    this.top=this.center[2]+bench.size[2];
    this.tool=9*s.bodies.tool.id;
    this.tips=new Map();
    for(const [side,sign] of [['left',-1],['right',1]])for(const end of ['face','arc'])
      this.tips.set(s.geoms['tip_'+side+'_'+end].id,sign);
    this.edge=this.grasp=0;
    this.pushFrom=this.supportAt=this.gripAt=-1;
    this.state=s.extra.edge_pinch={ready:false,vertical:false,overhang_m:0};
  }
  contacts(s,contacts){
    const d=s.d,{id,size}=s.geoms.chip_geom,index=3*id,off=9*id;
    const pos=d.geom_xpos,R=d.geom_xmat,z=pos[index+2];
    if(z<this.top-.001&&!s.sample_fault)
      s.sample_fault=s.nikonFault={reason:'chip_fell_off_bench',time:d.time,a:'chip_geom',b:'bench'};
    const dx=pos[index]-this.center[0],dy=pos[index+1]-this.center[1];
    const rx=this.half[0]-Math.abs(dx),ry=this.half[1]-Math.abs(dy);
    const near=Math.min(rx,ry)<.010&&Math.abs(z-size[2]-this.top)<.0003&&R[off+8]>.995;
    if(d.time-this.gripAt>.005)this.grasp=0;
    this.state.ready=this.state.vertical=false;this.state.overhang_m=0;
    if(!near&&!this.grasp){this.edge=0;return;}
    const axis=rx>ry?1:0,side=(axis?dy:dx)>=0?1:-1,edge=(1+axis)*side,room=axis?ry:rx;
    if(!near||edge!==this.edge){
      this.edge=near?edge:0;
      this.pushFrom=this.supportAt=-1;
    }
    const overhang=size.reduce((sum,v,i)=>sum+Math.abs(R[off+axis*3+i])*v,0)-room;
    if(near)this.state.overhang_m=Math.max(0,overhang);
    const project=(x,y,z,k)=>x*R[off+k]+y*R[off+3+k]+z*R[off+6+k];
    const rot=d.xmat,t=this.tool,alignment=project(rot[t],rot[t+3],rot[t+6],2);
    const upper=[],lower=new Set();
    let pushing=false;
    for(let i=0;i<contacts.size();i++){
      const c=contacts.get(i);
      try{
        if(c.dist>0||(id!==c.geom1&&id!==c.geom2))continue;
        const other=id===c.geom1?c.geom2:c.geom1;
        if(other!==this.bench&&!this.tips.has(other))continue;
        s.mj.mj_contactForce(s.m,d,i,s.force);
        const loaded=s.force.GetView()[0]>1e-6;
        if(other===this.bench){if(loaded)this.supportAt=d.time;continue;}
        const n=c.frame,sign=id===c.geom1?1:-1,nz=sign*project(n[0],n[1],n[2],2);
        if(loaded&&Math.abs(nz)<.25&&n[axis]*sign*side<-.5)pushing=true;
        if(Math.abs(alignment)<=.90||Math.abs(nz)<=.5)continue;
        const p=c.pos;
        if(!this.grasp&&(p[axis]-this.center[axis])*side<this.half[axis])continue;
        const local=k=>project(p[0]-pos[index],p[1]-pos[index+1],p[2]-z,k);
        const j=Math.abs(local(1))>Math.abs(local(0))?1:0;
        if(Math.abs(local(j))<size[j]-.0015)continue;
        const strip=(j+1)*(local(j)>0?1:-1),jaw=this.tips.get(other);
        // Encode the local edge and upper jaw as a single nonzero key.
        if(jaw*alignment>0&&local(2)>size[2]-.00012)upper.push({i,key:4*strip+jaw,loaded});
        if(loaded&&jaw*alignment<0&&local(2)<-size[2]+.00012)lower.add(4*strip-jaw);
      }finally{c.delete();}
    }
    const supported=near&&d.time-this.supportAt<.025;
    if(supported&&pushing)this.pushFrom=Math.max(this.pushFrom,room);
    this.state.ready=supported&&overhang>=.0005&&overhang<=.004&&room>=.0005&&this.pushFrom-room>=.00025;
    if(!this.state.ready&&!this.grasp)return;
    for(const {key,loaded} of upper)if(loaded&&lower.has(key)&&(!this.grasp||this.grasp===key)){
      this.grasp=key;this.gripAt=d.time;this.state.vertical=true;break;
    }
    return new Set(upper.filter(c=>!this.grasp||c.key===this.grasp).map(c=>c.i));
  }
}

export class Simulation {
  constructor(mj,asset,xml,meta={},Mechanism=null) {
    this.mj=mj;this.asset=asset;this.meta=meta;
    this.m=mj.MjModel.from_xml_string(xml);this.d=new mj.MjData(this.m);
    this.opt=this.m.opt; // borrowed; do not delete separately from the model
    // MULTICCD is on by default in MuJoCo 4; clear its disable bit explicitly.
    this.opt.disableflags&=~mj.mjtDisableBit.mjDSBL_MULTICCD.value;
    this.sample=asset==='nikon'||!!meta.sample_support;
    if(asset==='tweezers'||this.sample){this.opt.impratio=10;this.opt.noslip_iterations=5;}
    this.force=new mj.DoubleBuffer(6);
    this.joints={};this.bodies={};this.sites={};this.geoms={};this.actuators={};this.equalities={};this.drives={};
    const m=this.m;
    for(const [kind,count,map] of [['jnt',m.njnt,this.joints],['body',m.nbody,this.bodies],['site',m.nsite,this.sites],['geom',m.ngeom,this.geoms],['actuator',m.nu,this.actuators],['eq',m.neq,this.equalities]]){
      for(let i=0;i<count;i++){
        const a=m[kind](i),name=a.name;map[name]={id:i,name};a.delete();
        if(kind==='jnt')Object.assign(map[name],{qposadr:[m.jnt_qposadr[i]],dofadr:[m.jnt_dofadr[i]],type:m.jnt_type[i]});
        if(kind==='geom')Object.assign(map[name],{pos:Array.from(m.geom_pos.slice(3*i,3*i+3)),size:Array.from(m.geom_size.slice(3*i,3*i+3))});
      }
    }
    const byId=Object.values(this.joints);
    this.geomNames=Object.keys(this.geoms);
    for(let i=0;i<m.nu;i++)this.drives[byId[m.actuator_trnid[2*i]].name]=i;
    this.fixtureControlRates=Object.entries(meta.fixture_control_rates||{}).map(([name,rate])=>{
      if(!(name in this.drives)||!Number.isFinite(rate)||rate<=0)throw Error('Invalid fixture control rate for '+name);
      return {name,actuator:this.drives[name],rate};
    });
    this.fixtureTracking=this.trackingSpecs();
    this.gains=m.actuator_gainprm.slice();this.bias=m.actuator_biasprm.slice();
    this.detents=(meta.detents||[]).map(({joint,pitch,peak,origin=0})=>({
      joint,q:this.joints[joint].qposadr[0],v:this.joints[joint].dofadr[0],omega:tau/pitch,peak,origin
    }));
    // Match native bearing drag when removing the explicit hand fixture.
    this.detentDrag=new Map();
    if(asset==='transfer'||asset==='probe')for(const {joint,v,peak} of this.detents){
      const held=m.dof_frictionloss[v];
      this.detentDrag.set(this.drives[joint],{v,held,free:Math.min(held,.01*peak)});
    }
    this.forbidden=meta.forbidden_contacts||['objective_'];
    this.allowed=new Set(meta.allowed_chip_contacts);
    this.extra={};this.mechanism=Mechanism?new Mechanism(this):null;
    this.reset();
  }
  trackingSpecs(){
    // Explicit fixture motors compensate the load reflected through the screw
    // train. Robot compositions remove these motors; no external wrench or
    // joint-position write is introduced by this controller.
    if(!this.meta.contact_mechanics)return [];
    const graph=new Map(),add=(a,b,ratio)=>{if(!graph.has(a))graph.set(a,[]);graph.get(a).push([b,ratio]);};
    for(const c of this.meta.couplings||[])if(c.ratio){add(c.input,c.output,c.ratio);add(c.output,c.input,1/c.ratio);}
    const specs=[];
    for(const [name,actuator] of Object.entries(this.drives)){
      const coarseRing=this.asset==='transfer'&&name==='sample_theta_angle';
      if(!coarseRing&&(!graph.has(name)||this.joints[name].type!==this.mj.mjtJoint.mjJNT_SLIDE.value))continue;
      const weights=new Map([[name,1]]),queue=[name];
      while(queue.length){const node=queue.pop();for(const [neighbor,scale] of graph.get(node)||[])if(!weights.has(neighbor)){weights.set(neighbor,weights.get(node)*scale);queue.push(neighbor);}}
      const terms=[...weights].map(([node,weight])=>({dof:this.joints[node].dofadr[0],weight}));
      specs.push({name,actuator,terms,friction:terms.reduce((sum,x)=>sum+this.m.dof_frictionloss[x.dof]*Math.abs(x.weight),0),gain:this.asset==='zeiss'&&name==='focus_travel'?15:1,smoothingWidth:coarseRing?1e-4:2e-7});
    }
    return specs;
  }
  trackFixtures(){
    const m=this.m,d=this.d,stride=m.actuator_gainprm.length/m.nu;
    for(const spec of this.fixtureTracking){
      const q=this.q(spec.name),error=this.targets[spec.name]-q,i=spec.actuator;
      const load=spec.terms.reduce((sum,x)=>sum+x.weight*(d.qfrc_bias[x.dof]-d.qfrc_gravcomp[x.dof]),0);
      const friction=spec.friction*Math.tanh(error/spec.smoothingWidth),kp=m.actuator_gainprm[i*stride];
      let control=q+spec.gain*error+(load+friction)/kp;
      if(m.actuator_ctrllimited[i])control=clamp(control,m.actuator_ctrlrange[2*i],m.actuator_ctrlrange[2*i+1]);
      d.ctrl[i]=control; // MuJoCo still enforces the authored actuator force range.
    }
  }
  dispose(){this.force.delete();this.d.delete();this.m.delete();}
  q(name){return this.d.qpos[this.joints[name].qposadr[0]];}
  reset(){
    this.mj.mj_resetData(this.m,this.d);this.guardEvents=[];this.lockPrev={};this.audit=null;
    this.targets=Object.fromEntries(Object.keys(this.drives).map(k=>[k,0]));
    this.m.actuator_gainprm.set(this.gains);this.m.actuator_biasprm.set(this.bias);
    for(const {v,held} of this.detentDrag.values())this.m.dof_frictionloss[v]=held;
    this.released=new Set();
    this.mocapTarget=[0,0,.012];this.quatTarget=[1,0,0,0];this.fixtureTargets={};this.turretTarget=null;
    this.prev=[0,0];this.zcmd=0;
    if(this.joints.light_path_travel&&this.asset!=='nikon'){this.d.qpos[this.joints.light_path_travel.qposadr[0]]=.012;this.targets.light_path_travel=.012;this.d.ctrl[this.drives.light_path_travel]=.012;}
    for(const [name,value] of Object.entries(this.meta.initial_joint_positions||{})){
      this.d.qpos[this.joints[name].qposadr[0]]=value;
      if(name in this.drives){this.targets[name]=value;this.d.ctrl[this.drives[name]]=value;}
    }
    if(this.asset==='tweezers')this.holdTweezers(false);
    if(this.asset==='nikon'){
      for(const name of slides.slice(2))this.d.qpos[this.joints[name].qposadr[0]]=this.targets[name]=this.d.ctrl[this.drives[name]]=.006;
    }
    if(this.sample)this.syncSampleReset();
    this.mj.mj_forward(this.m,this.d);return this.snapshot();
  }
  holdTweezers(hold){
    const d=this.d,eq=this.equalities.tool_fixture_weld.id,q=this.joints.tool_free.qposadr[0];
    if(hold&&d.eq_active[eq])return;
    this.mocapTarget=Array.from(d.qpos.slice(q,q+3));this.quatTarget=Array.from(d.qpos.slice(q+3,q+7));
    d.mocap_pos.set(this.mocapTarget);d.mocap_quat.set(this.quatTarget);
    d.eq_active[eq]=Number(hold);
    if(!hold)for(const name of jaws){
      this.release(name);this.targets[name]=d.ctrl[this.drives[name]]=0;
    }
  }
  command(action){
    const accepted={};
    for(const [name,raw] of Object.entries(action)){
      if(this.asset==='tweezers'&&name==='grip'){
        if(typeof raw!=='boolean')throw Error('grip must be a boolean');
        this.holdTweezers(raw);accepted.grip=raw;continue;
      }
      if(name==='release'){this.release(raw);accepted[name]=raw;continue;}
      if(this.mechanism&&name.startsWith('aux_')){accepted[name]=raw;continue;}
      if(name==='tool_position'||name==='tool_quaternion'){
        const length=name==='tool_position'?3:4;
        if(!this.joints.tool_free||!Array.isArray(raw)||raw.length!==length||!raw.every(Number.isFinite))throw Error('Invalid tool fixture command');
        if(name==='tool_quaternion'&&!Math.hypot(...raw))throw Error('Tool quaternion must be nonzero');
        if(this.asset==='tweezers')this.holdTweezers(true);
        if(name==='tool_position'){
          const limits=this.sample?[[-.8,.8],[-.8,.8],[-.001,.65]]:[[-.14,.14],[-.14,.14],[.005,.08]];
          this.mocapTarget=raw.map((x,i)=>clamp(x,...limits[i]));
        }
        else {const norm=Math.hypot(...raw);this.quatTarget=raw.map(x=>x/norm);}
        accepted[name]=name==='tool_position'?this.mocapTarget:this.quatTarget;continue;
      }
      let value=Number(raw);if(!Number.isFinite(value))throw Error('Commands must be finite');
      if(this.sample&&name==='tool_speed'){this.toolSpeed=accepted[name]=clamp(value,.0001,.1);continue;}
      if(this.asset==='nikon'){
        if(['kx','ky','coarse','fine'].includes(name)){this.fixtureTargets[name]=value;accepted[name]=value;continue;}
        if(name==='turret'){
          if(!Number.isInteger(value)||value<0||value>6)throw Error('Choose objective socket 0–6');
          const angle=this.q('turret_angle');this.turretTarget=angle+wrap(value*tau/7-angle);accepted[name]=value;continue;
        }
        if(name==='release_splitter'){delete this.targets.light_path_travel;accepted[name]=true;continue;}
        if(!slides.includes(name)&&!jaws.includes(name))throw Error('Unknown Nikon control: '+name);
      }
      if(!(name in this.drives))throw Error('Unknown fixture actuator: '+name);
      let reason;
      if(this.asset==='transfer'&&this.meta.rotation_mechanism){
        const locked=this.q('rotation_lock_angle')>=this.meta.rotation_mechanism.lock_threshold_rad;
        if(name==='sample_theta_angle'&&locked)reason='Release the rotation clamp before coarse rotation';
        if(name==='rotation_fine_knob_angle'&&!locked)reason='Lock the coarse rotation before fine adjustment';
        const envelope=this.meta.service_envelope;
        if(envelope&&name===envelope.coarse_joint&&(value<envelope.coarse_range_rad[0]||value>envelope.coarse_range_rad[1]))reason=envelope.reason;
      }
      if(this.asset==='afm'){
        if(name==='scanner_latch_angle'&&value>.10&&(this.q('door_angle')>-1.1||this.q('approach_z')>-.00125))reason='Open the door and lower the sample platform first';
        if(name==='engage_angle'&&value>-2.5&&(this.q('scanner_latch_angle')>.10||this.q('drawer_travel')>.005))reason='Dock and lock the scanner before raising the platform';
        if(name==='door_angle'&&value<-.04&&this.q('door_latch_angle')<.5&&this.q('door_angle')>-.04)reason='Release enclosure latch first';
        if(name==='drawer_travel'&&value>.004&&(this.q('scanner_latch_angle')<.65||this.q('door_angle')>-1.1))reason='Open door and release scanner latch first';
        if(name==='door_angle'&&value>-1.1&&this.q('drawer_travel')>.005)reason='Return scanner drawer before closing door';
        if(name==='scanner_latch_angle'&&value<.65&&this.q('drawer_travel')>.005)reason='Return scanner drawer before engaging latch';
        const service=this.meta.cantilever_service;
        if(service){
          // Include queued targets and the complete action to reject
          // simultaneous return/lift commands regardless of property order.
          const drawerTarget=Number(action.drawer_travel??this.targets.drawer_travel);
          const holderTarget=Number(action.cantilever_lift??this.targets.cantilever_lift);
          if(name==='cantilever_lift'&&value>service.max_docked_lift_rad&&(this.q('drawer_travel')<service.drawer_min_m||drawerTarget<service.drawer_min_m))reason='Withdraw scanner drawer before lifting cantilever holder';
          if(name==='drawer_travel'&&value<service.drawer_min_m&&(this.q('cantilever_lift')>service.max_docked_lift_rad||holderTarget>service.max_docked_lift_rad))reason='Lower cantilever holder before returning scanner drawer';
        }
      }
      if(reason){this.guardEvents.push({time:this.d.time,control:name,reason});this.guardEvents=this.guardEvents.slice(-5);continue;}
      const i=this.drives[name];if(this.m.actuator_ctrllimited[i])value=clamp(value,this.m.actuator_ctrlrange[2*i],this.m.actuator_ctrlrange[2*i+1]);
      if(this.released.delete(name))this.setDrive(i,true);
      this.targets[name]=value;accepted[name]=value;
    }
    if(Object.keys(accepted).length)this.mechanism?.command(accepted);
    return accepted;
  }
  setDrive(i,on){
    const drag=this.detentDrag.get(i);
    if(drag)this.m.dof_frictionloss[drag.v]=on?drag.held:drag.free;
    for(const [buffer,initial] of [[this.m.actuator_gainprm,this.gains],[this.m.actuator_biasprm,this.bias]]){
      const n=buffer.length/this.m.nu;
      if(on)buffer.set(initial.subarray(i*n,(i+1)*n),i*n);
      else buffer.fill(0,i*n,(i+1)*n);
    }
  }
  release(name){
    if(this.asset==='nikon'&&slides.includes(name))delete this.targets[name];
    else if(this.asset==='nikon'&&name==='turret_angle')this.turretTarget=null;
    else if(this.detents.some(d=>d.joint===name)||this.meta.springs?.includes(name)){
      this.released.add(name);this.setDrive(this.drives[name],false);
    }
  }
  lock(name,active){
    const i=this.equalities[name].id;
    // MuJoCo 4 stores 12 values per equality (native 3.x used 11).
    // Use the runtime constant so a clamp holds the measured position.
    if(active&&!this.lockPrev[name])this.m.eq_data[i*this.mj.mjNEQDATA]=this.d.qpos[this.m.jnt_qposadr[this.m.eq_obj1id[i]]];
    this.d.eq_active[i]=active?1:0;this.lockPrev[name]=active;
  }
  beforeStep(){
    const d=this.d,dt=this.opt.timestep;
    const previousControls=this.fixtureControlRates.map(spec=>d.ctrl[spec.actuator]);
    if(this.asset==='transfer'&&this.meta.rotation_mechanism){
      const locked=this.q('rotation_lock_angle')>=this.meta.rotation_mechanism.lock_threshold_rad;
      this.lock('rotation_coarse_lock',locked);this.lock('rotation_fine_lock',!locked);
    }
    if(this.asset==='afm'){
      const door=this.q('door_angle'),out=this.q('drawer_travel')>.005;
      this.lock('scanner_lock',door>-1.1||this.q('approach_z')>-.00125||out);
      this.lock('approach_lock',this.q('scanner_latch_angle')>.10||out);
      this.lock('door_lock',(this.q('door_latch_angle')<.5&&door>-.04)||(out&&door>-1.15));
      this.lock('drawer_lock',this.q('scanner_latch_angle')<.65||door>-1.1);
    }
    if(this.asset==='nikon'){
      for(const [key,target] of Object.entries(this.fixtureTargets)){
        const j=this.joints[nikonNames[key]],v=j.dofadr[0],vel=d.qvel[v];
        const pitch=key==='kx'?.020/tau:key==='ky'?.016/tau:0;
        const e=target-(pitch?this.q(nikonNames[key[1]])/pitch:d.qpos[j.qposadr[0]]);
        const friction=(.002+.35*pitch)*Math.tanh(e/.0008);
        d.qfrc_applied[v]=clamp(.0055*(clamp(e*13,-14,14)-vel)+friction,-.062,.062);
        if(Math.abs(e)<.00035&&Math.abs(vel)<.01){d.qfrc_applied[v]=0;delete this.fixtureTargets[key];}
      }
      const c=this.q('coarse_angle'),f=this.q('fine_angle');
      this.zcmd=clamp(this.zcmd+((c-this.prev[0])*.005+(f-this.prev[1])*.0001)/tau,-.010,.020);this.prev=[c,f];
      d.ctrl[this.actuators.focus_drive.id]=this.zcmd;
      const t=this.q('turret_angle'),w=d.qvel[this.joints.turret_angle.dofadr[0]];
      let torque=-.037*Math.sin(7*t)-.004*w;
      if(this.turretTarget!==null){const e=this.turretTarget-t;torque+=clamp(.42*e-.019*w,-.1,.1);if(Math.abs(e)<.0015&&Math.abs(w)<.04)this.turretTarget=null;}
      d.ctrl[this.actuators.turret_index_motor.id]=torque;
      for(const name of slides){
        const x=this.q(name),a=this.drives[name],pitch=name==='shutter_travel'?.003:.006;
        const kp=this.m.actuator_gainprm[a*(this.m.actuator_gainprm.length/this.m.nu)];
        d.ctrl[a]=(this.targets[name]??x)-.65*Math.sin(tau*x/pitch)/kp;
      }
      for(const name of jaws){
        const i=this.drives[name];
        d.ctrl[i]+=clamp(this.targets[name]-d.ctrl[i],-.12*dt,.12*dt);
      }
    } else for(const [name,i] of Object.entries(this.drives)){
      if(this.sample&&jaws.includes(name))d.ctrl[i]+=clamp(this.targets[name]-d.ctrl[i],-.12*dt,.12*dt);
      else if(this.asset==='afm'||this.asset==='tweezers'){
        const rate=this.asset==='tweezers'?.04:name==='drawer_travel'?.05:name==='door_angle'?.8:2;
        d.ctrl[i]+=clamp(this.targets[name]-d.ctrl[i],-rate*dt,rate*dt);
      }else d.ctrl[i]=this.targets[name];
    }
    this.trackFixtures();
    // Slew only the fixture actuator target. Measured joints remain dynamic,
    // with the authored force limits and contacts determining their motion.
    this.fixtureControlRates.forEach((spec,index)=>{
      const delta=spec.rate*dt,previous=previousControls[index];
      d.ctrl[spec.actuator]=clamp(d.ctrl[spec.actuator],previous-delta,previous+delta);
    });
    if(this.asset==='tweezers'||this.sample){
      const speed=this.sample?this.toolSpeed:.025,angular=this.sample?1:.8;
      const pos=d.mocap_pos,delta=this.mocapTarget.map((x,i)=>x-pos[i]),fraction=Math.min(1,speed*dt/Math.max(Math.hypot(...delta),1e-12));
      for(let i=0;i<3;i++)pos[i]+=delta[i]*fraction;
      const current=d.mocap_quat;let target=this.quatTarget,dot=target.reduce((s,x,i)=>s+x*current[i],0);
      if(dot<0){target=target.map(x=>-x);dot=-dot;}
      const half=Math.acos(clamp(dot,-1,1)),u=Math.min(1,angular*dt/Math.max(2*half,1e-12));
      const q=target.map((x,i)=>half<1e-6?(1-u)*current[i]+u*x:(Math.sin((1-u)*half)*current[i]+Math.sin(u*half)*x)/Math.sin(half));
      const norm=Math.hypot(...q);current.set(q.map(x=>x/norm));
    }
    for(const spec of this.detents)spec.force=-spec.peak*Math.sin(spec.omega*(d.qpos[spec.q]-spec.origin));
    this.mechanism?.before_step();
  }
  step(action={},seconds=.02){
    this.command(action);
    for(let i=0,n=Math.max(1,Math.round(seconds/this.opt.timestep));i<n;i++){
      this.beforeStep();
      for(const spec of this.detents)this.d.qfrc_applied[spec.v]+=spec.force;
      this.mj.mj_step(this.m,this.d);
      for(const spec of this.detents)this.d.qfrc_applied[spec.v]-=spec.force;
      if(this.sample&&!this.sample_fault){
        this.mechanism?.after_step();
        this.checkNikonContacts();
        if(this.sample_fault)break;
      }
      if(this.audit){
        this.audit.steps++;
        for(const c of this.contacts()){
          const geoms=[c.a,c.b];
          this.audit.peak_contact_N=Math.max(this.audit.peak_contact_N,c.normal_N);
          if(geoms.some(g=>/^(blade_|tip_|tool_heel)/.test(g))&&
             geoms.some(g=>g.startsWith('base__')&&(g!=='base__Handling_tile'||c.penetration_m>2e-5))){
            this.audit.unintended_contacts++;
            if(this.audit.examples.length<5)this.audit.examples.push({time:this.d.time,...c});
          }
        }
      }
    }
    return this.snapshot();
  }
  objective(){
    if(this.asset!=='nikon')return null;
    const angle=this.q('turret_angle'),nearest=Math.round(angle/(tau/7)),err=angle-nearest*tau/7,indexed=Math.abs(err)<Math.PI/240,slot=((nearest%7)+7)%7;
    return {station:indexed?slot+1:null,magnification:indexed?[20,100,null,null,null,5,10][slot]:null,indexed,index_error_deg:err*180/Math.PI};
  }
  syncSampleReset(){
    this.nikonFault=this.sample_fault=null;
    this.extra={};
    this.toolSpeed=.1;
    const d=this.d,q=this.joints.tool_free.qposadr[0];
    this.mocapTarget=Array.from(d.qpos.slice(q,q+3));this.quatTarget=Array.from(d.qpos.slice(q+3,q+7));
    d.mocap_pos.set(this.mocapTarget);d.mocap_quat.set(this.quatTarget);
    d.eq_active[this.equalities.tool_fixture_weld.id]=1;
    if(this.asset==='nikon'){
      this.prev=[this.q('coarse_angle'),this.q('fine_angle')];this.zcmd=this.q('stage_z');
    }
    this.mj.mj_forward(this.m,d);
    this.edgePinch=this.m.geom_type[this.geoms.bench.id]===this.mj.mjtGeom.mjGEOM_BOX.value?new EdgePinch(this):null;
    for(const name of this.meta.springs||[])this.release(name);
    this.mechanism?.reset();
  }
  checkNikonContacts(){
    // Test the clean face in chip coordinates, even when the chip is tilted.
    const d=this.d,contacts=d.contact,{id,size:gsize}=this.geoms.chip_geom;
    const permitted=this.edgePinch?.contacts(this,contacts);
    try{for(let i=0;i<contacts.size();i++){
      const c=contacts.get(i);
      try{
        if(c.dist>0)continue;
        const a=this.geomNames[c.geom1],b=this.geomNames[c.geom2];
        let reason;
        if(this.forbidden.some(prefix=>a.startsWith(prefix)||b.startsWith(prefix)))
          reason=(a+b).includes('stamp_tilt__Glass_stamp_slide')&&!(a+b).includes('Objective')?'slide_collision':'objective_collision';
        else if(!permitted?.has(i)&&(c.geom1===id||c.geom2===id)&&!this.allowed.has(a)&&!this.allowed.has(b)){
          const R=d.geom_xmat,pos=d.geom_xpos,point=c.pos;
          const project=(x,y,z,k)=>x*R[9*id+k]+y*R[9*id+k+3]+z*R[9*id+k+6];
          const local=k=>project(point[0]-pos[3*id],point[1]-pos[3*id+1],point[2]-pos[3*id+2],k);
          const z=local(2);
          if(z<gsize[2]-.00012)continue;
          const n=c.frame,normal=project(n[0],n[1],n[2],2)*(c.geom1===id?1:-1);
          const inside=Math.abs(local(0))<gsize[0]-4e-5&&Math.abs(local(1))<gsize[1]-4e-5;
          if((normal>.25&&z>gsize[2]-.00012)||(inside&&z>gsize[2]-5e-5))reason='chip_face_touched';
        }
        if(reason){this.sample_fault=this.nikonFault={reason,time:d.time,a,b};break;}
      }finally{c.delete();}
    }}finally{contacts.delete();}
  }
  contacts(){
    const out=[],contacts=this.d.contact,names=Object.keys(this.geoms);
    try {for(let i=0;i<contacts.size();i++){
      const c=contacts.get(i);
      try {this.mj.mj_contactForce(this.m,this.d,i,this.force);out.push({a:names[c.geom1],b:names[c.geom2],normal_N:this.force.GetView()[0],penetration_m:Math.max(0,-c.dist)});}finally{c.delete();}
    }}finally{contacts.delete();}
    return out;
  }
  warnings(){
    const out=[],warnings=this.d.warning; // borrowed vector owned by MjData
    for(let i=0;i<warnings.size();i++){const w=warnings.get(i);out.push(w.number);w.delete();}return out;
  }
  snapshot(){
    const d=this.d;
    return {asset:this.asset,time:d.time,q:Object.fromEntries(Object.values(this.joints).filter(j=>j.type>=2).map(j=>[j.name,d.qpos[j.qposadr[0]]])),
      sites:Object.fromEntries(Object.values(this.sites).map(s=>[s.name,Array.from(d.site_xpos.slice(s.id*3,s.id*3+3))])),
      poses:Object.fromEntries(Object.values(this.bodies).filter(b=>b.id).map(b=>[b.name,{p:Array.from(d.xpos.slice(b.id*3,b.id*3+3)),q:Array.from(d.xquat.slice(b.id*4,b.id*4+4))}])),
      objective:this.objective(),contacts:this.contacts(),warnings:this.warnings(),guard_events:this.guardEvents,
      ...(this.asset==='nikon'?{nikon_fault:this.nikonFault,tool_speed:this.toolSpeed}:{}),
      ...(this.sample?{sample_fault:this.sample_fault,extra:this.extra,tool_speed:this.toolSpeed}:{}),
      targets:{...this.targets},mocap_target:[...this.mocapTarget],mocap_quat_target:[...this.quatTarget],
      arrays:{qpos:Array.from(d.qpos),qvel:Array.from(d.qvel),ctrl:Array.from(d.ctrl),xpos:Array.from(d.xpos),xmat:Array.from(d.xmat),site_xmat:Array.from(d.site_xmat)}};
  }
  metadata(){return {asset:this.asset,meta:this.meta,joints:this.joints,bodies:this.bodies,sites:this.sites,geoms:this.geoms,drives:this.drives};}
  applyReset(patch){
    // Used only by task.reset to set seeded initial conditions, never by a policy.
    this.d.qpos.set(patch.qpos);this.targets={...patch.targets};
    if(patch.ctrl)this.d.ctrl.set(patch.ctrl);
    if(this.sample)this.syncSampleReset();
    this.mj.mj_forward(this.m,this.d);return this.snapshot();
  }
}
