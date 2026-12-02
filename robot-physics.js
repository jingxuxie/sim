// Same drives, policy coordinates and 1 kHz contact test as workcells/runtime.py.
// Keep the original instrument interlocks, chip protections and passive forces.
import {Simulation,clamp} from './physics.js?v=bench9';
const dt=.02;

function home(spec,seed) {
  let state=seed>>>0;
  return spec.home.map((v,i)=>{
    if(!seed||i===7)return v;
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return v+spec.jitter*(state/2147483648-1);
  });
}

export class ArmPhysics extends Simulation {
  constructor(...args){
    super(...args);
    const {m,joints}=this;
    this.arm=[1,2,3,4,5,6,7,8,9].map(i=>{
      const name=i<=7?'robot_joint'+i:'robot_finger_joint'+(i-7);
      const j=joints[name],drive=this.drives[name];
      return {q:j.qposadr[0],v:j.dofadr[0],drive,name,
        lo:m.jnt_range[2*j.id],hi:m.jnt_range[2*j.id+1],
        kp:this.gains[drive*this.gains.length/m.nu],rate:i<=7?1:.06};
    });
    this.colliders=Object.values(this.geoms).filter(g=>g.name.startsWith('robot_'));
    this.collisionMasks=this.colliders.map(({id})=>[m.geom_contype[id],m.geom_conaffinity[id]]);
    this.robot=new Set(this.colliders.map(g=>g.id));
    this.pad=this.geomNames.map(n=>n.startsWith('robot_left_pad')?1:n.startsWith('robot_right_pad')?2:0);
    this.fixtureTracking=[];this.fixtureControlRates=[];
    this.tcp=3*this.sites.robot_tcp.id;
  }
  command(action){
    if(Object.keys(action).length)throw Error('Only the seven arm joints and gripper are controllable.');
  }
  setTarget(q){
    if(!Array.isArray(q)||q.length!==8||!q.every(Number.isFinite))
      throw Error('Use seven joint angles (rad) and one jaw half-opening (m).');
    this.target=this.arm.map(({lo,hi},i)=>clamp(q[Math.min(7,i)],lo,hi));
  }
  start(spec,seed=0,contacts=true,practice=false){
    const {m,d}=this;
    this.colliders.forEach(({id},i)=>{
      m.geom_contype[id]=contacts?this.collisionMasks[i][0]:0;
      m.geom_conaffinity[id]=contacts?this.collisionMasks[i][1]:0;
    });
    super.reset();
    this.spec=spec;this.seed=seed;this.practice=practice;
    const s=spec.score,pose={...spec.initial},couplings=this.meta.couplings||[];
    for(let n=0;n<=couplings.length;n++)for(const {input:i,output:o,ratio:r} of couplings){
      if(i in pose&&!(o in pose))pose[o]=pose[i]*r;
      if(o in pose&&!(i in pose)&&r)pose[i]=pose[o]/r;
    }
    for(const [name,v] of Object.entries(pose))d.qpos.set([].concat(v),this.joints[name].qposadr[0]);
    this.control=this.joints[s.joint].qposadr[0]+(s.component||0);
    this.allowedPads=new Set(s.allowed.map(n=>this.geoms[n].id));
    this.setTarget(home(spec,seed));
    this.home=this.target.slice(0,8);this.setpoint=this.target.slice();
    this.arm.forEach(({q},i)=>{d.qpos[q]=this.target[i];});
    this.syncSampleReset();
    d.eq_active[this.equalities.tool_fixture_weld.id]=0;
    for(const [name,i] of Object.entries(this.drives)){
      if(name.startsWith('robot_'))continue;
      if(this.asset==='nikon'&&!name.startsWith('jaw_')){
        // No target = measured position + detent force only.
        delete this.targets[name];
      }else{
        this.released.add(name);this.setDrive(i,false);
      }
    }
    this.mj.mj_forward(m,d);
    this.failure=null;this.done=this.success=this.engaged=false;this.mask=this.hold=0;
    this.loads=[0,0];this.lastContact=null;this.contactTravel=0;
    this.stats={steps:0,peak_force_N:0,peak_penetration_m:0,bilateral_steps:0,contact_steps:0,unexpected:{}};
    this.phase='Ready';this.settling=true;
    this.step({},.5);d.time=0;this.settling=false;
    this.origin=this.previous=d.qpos[this.control];
    this.update(this.snapshot());
  }
  beforeStep(){
    super.beforeStep();
    const {ctrl,qfrc_bias}=this.d;
    for(let i=0;i<9;i++){
      const {v,drive,kp,rate}=this.arm[i],max=rate*this.opt.timestep;
      this.setpoint[i]+=clamp(this.target[i]-this.setpoint[i],-max,max);
      ctrl[drive]=this.setpoint[i]+qfrc_bias[v]/kp;
    }
  }
  checkNikonContacts(){
    super.checkNikonContacts();
    const {d,stats,loads}=this,s=this.spec.score;
    stats.steps++;let mask=0;loads.fill(0);
    const cs=d.contact;
    try{for(let i=0;i<cs.size();i++){
      const c=cs.get(i);
      try{
        let a=c.geom1,b=c.geom2;const depth=-c.dist;
        if(depth<0)continue;
        if(this.robot.has(b))[a,b]=[b,a];
        if(!this.robot.has(a))continue;
        this.mj.mj_contactForce(this.m,d,i,this.force);
        const n=Math.max(0,this.force.GetView()[0]);
        stats.peak_penetration_m=Math.max(stats.peak_penetration_m,depth);
        if(n<1e-5&&depth<1e-5)continue;
        const pad=this.pad[a];
        if(!pad||!this.allowedPads.has(b)||this.settling){
          stats.unexpected[this.geomNames[a]+' / '+this.geomNames[b]]??=d.time;
          this.failure??='unexpected_contact';
        }else{
          loads[pad-1]+=n;
          if(n>1e-5)mask|=pad;
        }
        stats.peak_force_N=Math.max(stats.peak_force_N,n);
      }finally{c.delete();}
    }}finally{cs.delete();}
    stats.peak_force_N=Math.max(stats.peak_force_N,...loads);
    const q=d.qpos[this.control];
    if(mask){
      this.lastContact=d.site_xpos.slice(this.tcp,this.tcp+3);
      stats.contact_steps++;
      if(mask===3)stats.bilateral_steps++;
      if(mask===3||!s.bilateral){
        this.engaged=true;
        this.contactTravel+=q-this.previous;
      }
    }
    this.mask=mask;this.previous=q;
    if(stats.peak_force_N>s.max_force)this.failure??='excess_force';
    if(stats.peak_penetration_m>s.max_penetration)this.failure??='excess_penetration';
  }
  baseline(){
    const t=this.d.time+dt;
    let from=this.home,last=0;
    for(const [end,phase,to] of this.spec.frames){
      this.phase=phase;
      if(t<=end&&end>last){
        const u=Math.max(0,(t-last)/(end-last)),h=u*u*(3-2*u);
        return from.map((q,i)=>q+h*(to[i]-q));
      }
      from=to;last=end;
    }
    return from;
  }
  update(state){
    const {sites,extra,time}=state,s=this.spec.score;
    const delta=this.d.qpos[this.control]-this.origin;
    const retreat=this.lastContact&&!this.mask?Math.hypot(...sites.robot_tcp.map((x,i)=>x-this.lastContact[i])):0;
    const near=Math.abs(delta-s.delta)<=s.tolerance;
    const m=this.metrics={phase:this.phase,delta,engaged:this.engaged,contact:this.mask,loads:this.loads,
      contact_travel:this.contactTravel,withdraw_m:retreat,condition:false,
      peak_force_N:this.stats.peak_force_N,peak_penetration_m:this.stats.peak_penetration_m};
    const xy=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    switch(s.condition){
      case 'measure':
        m.resistance_ohm=extra.resistance_ohm;m.condition=m.resistance_ohm===1000;break;
      case 'align':
        m.wedge_error_m=xy(sites.bond_tip,sites.bond_pad_1);
        m.gap_m=sites.bond_tip[2]-sites.bond_pad_1[2];
        m.condition=m.wedge_error_m<45e-6&&m.gap_m>40e-6&&m.gap_m<450e-6;break;
      case 'register':
        m.registration_error_m=xy(sites.arrow_marker,sites.stamp_contact);
        m.vacuum_sealed=extra.vacuum_sealed;m.condition=m.vacuum_sealed&&m.registration_error_m<10e-6;break;
      case 'image':
        // Use the same optical grader as native. No pixels or exposures needed.
        if(near&&this.opticalGrade){
          const grade=this.opticalGrade(state);
          m.condition=grade.accepted&&grade.magnification===s.optical_mag;
          for(const k of ['star_error_m','defocus_m','camera_fraction','magnification','optical_status'])m[k]=grade[k];
        }
        break;
      case 'lift':
        m.tip_height_m=Math.min(sites.jaw_left_tip[2],sites.jaw_right_tip[2]);
        m.condition=this.mask===3&&m.tip_height_m>.05;break;
      case undefined:m.condition=true;break;
      default:throw Error('Unknown robot score: '+s.condition);
    }
    if(state.sample_fault)this.failure??=state.sample_fault.reason;
    if(state.warnings.some(Boolean)||!state.arrays.qpos.every(Number.isFinite))this.failure='simulation_warning';
    const ok=this.engaged&&this.contactTravel/s.delta>=.50&&near&&retreat>=s.withdraw&&m.condition&&!this.failure;
    this.hold=ok?this.hold+1:0;m.hold_s=this.hold*dt;
    this.success=m.hold_s>=(s.hold_s??.30);
    this.done=!!this.failure||this.success||(!this.practice&&time>=this.spec.seconds-1e-8);
    this.latest=state;
  }
  tick(auto){
    if(this.done)return;
    if(auto)this.setTarget(this.baseline());
    this.update(this.step({},dt));
  }
}
