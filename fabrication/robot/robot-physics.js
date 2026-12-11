// Contact-driven robot trials at 50 Hz. The arms and the passive lab
// mechanisms share one MuJoCo model and are audited every physics step.
import {Simulation,clamp} from './physics.js?v=stand1';
import {ForceMonitor} from '../../robot-tactile.js?v=force1';
import {aimCamera} from './task-camera.js?v=23';
const dt=.02;
// Simulation settings: seconds per reference filter. Match workcells/runtime.py.
const armRamp={panda:.025,ur5e:.025,rm75:.065,yam:.120,yam7:.160};
const handRamp={panda:.012,yam:.012,sharpa:.025,wuji:.060};

function home(spec,seed,jitter,armJoints) {
  let state=seed>>>0;
  return spec.home.map((v,i)=>{
    if(!seed||i>=armJoints)return v;
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return v+jitter*(state/2147483648-1);
  });
}
const stats=()=>({steps:0,peak_force_N:0,peak_penetration_m:0,bilateral_steps:0,contact_steps:0,unexpected:{}});

const panda={
  arm_joints:Array.from({length:7},(_,i)=>'joint'+(i+1)),
  hand_joints:['finger_joint1','finger_joint2'],parallel:true,
  pads:['left','right'].map(side=>Array.from({length:5},(_,i)=>side+'_pad_'+(i+1)))
};

class Arm {
  constructor(sim,side,hardware=panda){
    const {m,joints,drives}=sim;
    this.side=side;
    this.dof=hardware.arm_joints.length;
    this.parallel=hardware.parallel;
    this.n=this.dof+(this.parallel?1:hardware.hand_joints.length);
    const prefix=n=>side+'_'+n;
    this.pads=hardware.pads.map(group=>group.map(n=>sim.geoms[prefix(n)].id));
    this.arm=hardware.arm_joints.concat(hardware.hand_joints).map((joint,i)=>{
      const name=prefix(joint);
      const j=joints[name],drive=drives[name];
      const limited=m.jnt_limited[j.id];
      return {q:j.qposadr[0],v:j.dofadr[0],drive,name,friction:m.dof_frictionloss[j.dofadr[0]],
        lo:limited?m.jnt_range[2*j.id]:-Infinity,hi:limited?m.jnt_range[2*j.id+1]:Infinity,
        kp:sim.gains[drive*sim.gains.length/m.nu],
        rate:hardware.max_rates?.[i]??(this.parallel&&i>=this.dof ? .06 : 1)};
    });
    const fingers=this.arm.slice(this.dof);
    // Some parallel grippers (YAM) have one servo and a passive follower.
    this.follower=this.parallel&&fingers.find(j=>j.drive==null);
    if(this.follower)fingers.find(j=>j!==this.follower).friction+=this.follower.friction;
    if(this.arm.some(j=>j!==this.follower&&!(j.kp>0)))
      throw Error('Robot drives must be position servos.');
    this.tcpName=side+'_tcp';
    this.tcp=3*sim.sites[this.tcpName].id;
    this.cam=sim.mj.mj_name2id(m,sim.mj.mjtObj.mjOBJ_CAMERA.value,prefix('wrist_cam'));
  }
  wristCamera(sim){
    const i=this.cam;
    if(i<0)return;
    const {cam_xpos,cam_xmat}=sim.d;
    const pos=Array.from(cam_xpos.subarray(3*i,3*i+3)),r=cam_xmat.subarray(9*i,9*i+9);
    return {pos,forward:[-r[2],-r[5],-r[8]],up:[r[1],r[4],r[7]],fov:sim.m.cam_fovy[i]};
  }
  setTarget(q){
    if(!Array.isArray(q)||q.length!==this.n||!q.every(Number.isFinite))
      throw Error('Use '+this.dof+' arm angles (rad) and '+(this.parallel?'one jaw half-opening (m).':
        (this.n-this.dof)+' finger angles (rad).'));
    this.target=this.arm.map(({lo,hi},i)=>clamp(q[Math.min(this.n-1,i)],lo,hi));
  }
  start(sim,spec,seed){
    this.spec=spec;
    const s=spec.score;
    this.control=s?sim.joints[s.joint].qposadr[0]+(s.component||0):null;
    this.allowedPads=new Set((sim.spec.allowed||s?.allowed||[]).map(n=>sim.geoms[n].id));
    this.setTarget(home(spec,seed,sim.spec.jitter,this.dof));
    this.home=this.target.slice(0,this.n);this.setpoint=this.target.slice();this.commandRate=null;
    const [arm,hand]=sim.spec.robots?.[this.side]??['panda','panda'];
    // Preserve the original response of scored reference sequences.
    const playback=sim.spec.frames?.length&&!sim.practice;
    this.ramp=null;
    this.contactTime=-Infinity;
    this.arm.forEach(({q},i)=>{sim.d.qpos[q]=this.target[i];});
    this.engaged=false;this.mask=this.hold=0;
    this.loads=[0,0];this.lastContact=null;this.contactTravel=0;
    this.stats=stats();this.phase=s?'Ready':'Hold position';
  }
  advanceSetpoint(dt){
    const r=this;
    if(r.dof>=7){
      const W=4.0,A=4.0;
      const rate=r.commandRate??=new Float64Array(7),acc=new Float64Array(7);let peak=1e-12,over=1e-12;
      for(let i=0;i<7;i++){acc[i]=W*W*(r.target[i]-r.setpoint[i])-2*W*rate[i];peak=Math.max(peak,Math.abs(acc[i]));}
      const ka=Math.min(1,A/peak);
      for(let i=0;i<7;i++){rate[i]+=acc[i]*ka*dt;over=Math.max(over,Math.abs(rate[i])/r.arm[i].rate);}
      const kv=Math.min(1,1/over);
      for(let i=0;i<7;i++){rate[i]*=kv;r.setpoint[i]+=rate[i]*dt;}
    }
    for(let i=r.dof>=7?7:0;i<r.arm.length;i++){
      const max=r.arm[i].rate*dt;
      r.setpoint[i]+=clamp(r.target[i]-r.setpoint[i],-max,max);
    }
  }
  baseline(t){
    let from=this.home,last=0;
    for(const [end,phase,to] of this.spec.frames||[]){
      this.phase=phase;
      if(t<=end&&end>last){
        const u=Math.max(0,(t-last)/(end-last)),h=u*u*(3-2*u);
        return from.map((q,i)=>q+h*(to[i]-q));
      }
      from=to;last=end;
    }
    return from;
  }
  measure(sim){
    const {d}=sim,{mask,stats}=this,s=this.spec.score;
    stats.steps++;
    stats.peak_force_N=sim.tactile?sim.tactile.peak_N[this.side]:Math.max(stats.peak_force_N,...this.loads);
    const q=s?d.qpos[this.control]:0;
    if(mask){
      this.lastContact=d.site_xpos.slice(this.tcp,this.tcp+3);
      stats.contact_steps++;
      if(mask===3)stats.bilateral_steps++;
      if(mask===3||!s?.bilateral){
        this.engaged=true;
        this.contactTravel+=q-this.previous;
      }
    }
    this.previous=q;
    if(stats.peak_force_N>(s?.max_force??35))sim.failure??='excess_force';
    if(!sim.tactile&&stats.peak_penetration_m>(s?.max_penetration??.001))sim.failure??='excess_penetration';
  }
  grade(sim,state){
    const {sites,extra}=state,s=this.spec.score;
    const delta=s?sim.d.qpos[this.control]-this.origin:0;
    const retreat=this.lastContact&&!this.mask?Math.hypot(...sites[this.tcpName].map((x,i)=>x-this.lastContact[i])):0;
    const m=this.metrics={phase:this.phase,delta,engaged:this.engaged,contact:this.mask,loads:this.loads,
      contact_travel:this.contactTravel,withdraw_m:retreat,condition:false,hold_s:0,
      peak_force_N:this.stats.peak_force_N,peak_penetration_m:this.stats.peak_penetration_m};
    if(!s)return true;
    const near=Math.abs(delta-s.delta)<=s.tolerance;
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
        if(near&&sim.opticalGrade){
          const grade=sim.opticalGrade(state);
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
    return this.engaged&&this.contactTravel/s.delta>=.50&&near&&retreat>=s.withdraw&&m.condition;
  }
}

export class ArmPhysics extends Simulation {
  setup(hardware){
    const {m}=this;
    this.sides=this.bodies.robot_link0?['robot']:['left','right'];
    this.arms=Object.fromEntries(this.sides.map(s=>[s,new Arm(this,s,hardware?.[s]??hardware)]));
    this.robots=Object.values(this.arms);
    this.robotDrives=new Set(this.robots.flatMap(r=>r.arm.map(a=>a.drive)).filter(i=>i!=null));
    // The probe instrument also uses names starting with left_ / right_.
    // Attribute collisions by body ancestry, never by prefix alone.
    const owner=new Array(m.nbody);
    for(const r of this.robots)owner[this.bodies[r.side+'_link0'].id]=r;
    for(let i=1;i<m.nbody;i++)owner[i]??=owner[m.body_parentid[i]];
    this.geomArm=Array.from(m.geom_bodyid,id=>owner[id]);
    this.colliders=Object.values(this.geoms).filter(g=>this.geomArm[g.id]);
    this.collisionMasks=this.colliders.map(({id})=>[m.geom_contype[id],m.geom_conaffinity[id]]);
    this.pad=new Uint8Array(m.ngeom);
    for(const r of this.robots)r.pads.forEach((group,index)=>{
      for(const id of group)this.pad[id]=index+1;
    });
    this.fixtureTracking=[];this.fixtureControlRates=[];
  }
  forSide(side=this.primary){
    if(!this.sides.includes(side))throw Error('Select an arm in this workcell.');
    return this.arms[side];
  }
  get arm(){return this.forSide().arm;}
  get target(){return this.forSide().target;}
  get tcp(){return this.forSide().tcp;}
  setTarget(q,side=this.primary){
    this.forSide(side).setTarget(q);
    this.tactile?.beginMove();
  }
  command(action){
    if(Object.keys(action).length)throw Error('Only the arm joints and grippers are controllable.');
  }
  start(spec,seed=0,contacts=true,practice=false,disableContact=[]){
    const {m,d}=this;
    if(!this.robots)this.setup(spec.hardware);
    if(spec.asset!==this.asset||(this.spec&&this.spec.model!==spec.model))
      throw Error('Select the workcell for this robot task.');
    this.cameraIds=new Map();
    if(spec.wristGap){
      for(const r of this.robots){
        const body=this.bodies[r.side+"_wrist_camera"].id;
        for(const {id} of this.colliders)if(m.geom_bodyid[id]===body)this.cameraIds.set(id,r.side);
      }
      this.beforeMotion=new Float64Array(m.nq);
    }
    this.primary=spec.primary||'robot';
    this.forSide(); // Refuse a task from a different robot layout.
    const disabled=new Set(disableContact.map(side=>this.forSide(side)));
    this.colliders.forEach(({id},i)=>{
      const active=contacts&&!disabled.has(this.geomArm[id]);
      m.geom_contype[id]=active?this.collisionMasks[i][0]:0;
      m.geom_conaffinity[id]=active?this.collisionMasks[i][1]:0;
    });
    super.reset();
    this.spec=spec;this.seed=seed;this.practice=practice;
    this.tactile=spec.force_only?new ForceMonitor(this):null;
    this.incidents={};
    this.instrument=null;
    if(spec.workflow&&this.challenge)this.challenge.reset(spec,seed);
    const pose={...spec.initial},couplings=this.meta.couplings||[];
    for(let n=0;n<=couplings.length;n++)for(const {input:i,output:o,ratio:r} of couplings){
      if(i in pose&&!(o in pose))pose[o]=pose[i]*r;
      if(o in pose&&!(i in pose)&&r)pose[i]=pose[o]/r;
    }
    for(const [name,v] of Object.entries(pose))d.qpos.set([].concat(v),this.joints[name].qposadr[0]);
    for(const robot of this.robots){
      if(robot.side===this.primary)robot.start(this,spec,seed);
      else robot.start(this,spec.companion,seed?seed+91:0);
    }
    if(this.sample){this.syncSampleReset();d.eq_active[this.equalities.tool_fixture_weld.id]=0;}
    for(const [name,i] of Object.entries(this.drives)){
      if(this.robotDrives.has(i))continue;
      if(this.asset==="mla" && ["sash","stage_x","stage_y"].includes(name)){this.targets[name]=d.ctrl[i]=this.q(name);continue;}
      if(this.asset==='nikon'&&!name.startsWith('jaw_')){
        // No target = measured position + detent force only.
        delete this.targets[name];
      }else{
        this.released.add(name);this.setDrive(i,false);
      }
    }
    this.mj.mj_forward(m,d);
    this.failure=null;this.done=this.success=this.wasSealed=false;this.concurrentSteps=0;
    this.stats=stats();
    if(this.robots.length>1)this.stats.arms=Object.fromEntries(this.robots.map(r=>[r.side,r.stats]));
    aimCamera(this, null, 'overhead');
    this.settling=true;
    this.step({},.5);d.time=0;this.settling=false;
    for(const r of this.robots)r.origin=r.previous=r.control===null?0:d.qpos[r.control];
    this.update(this.snapshot());
  }
  aim(view){
    aimCamera(this, this.latest, view);
  }
  beforeStep(){
    super.beforeStep();
    this.beforeMotion?.set(this.d.qpos);
    const {ctrl,qpos,qfrc_bias,qfrc_gravcomp,time}=this.d;
    const affine=this.m.actuator_biasprm,stride=affine.length/this.m.nu;
    for(const r of this.robots){
      r.advanceSetpoint(this.opt.timestep);
      const trim=clamp((time-r.contactTime-.050)/.050,0,1);
      for(let i=0;i<r.arm.length;i++){
        const {q,v,drive,kp,friction}=r.arm[i],ref=r.setpoint[i];
        if(drive==null)continue;
        let bias=qfrc_bias[v]-qfrc_gravcomp[v];
        if(r.follower&&i>=r.dof)bias+=qfrc_bias[r.follower.v]-qfrc_gravcomp[r.follower.v];
        if(!r.ramp){ctrl[drive]=ref+bias/kp;continue;}
        // Reduce stiction only in free motion, never integrating a blocked
        // joint's error. Put torque in the affine term to avoid clipping it
        // at the ends of ctrlrange. The actuator still limits total effort.
        if(trim&&friction)bias+=trim*clamp(19*kp*(ref-qpos[q]),-friction,friction);
        affine[drive*stride]=bias;
        ctrl[drive]=ref;
      }
    }
  }
  checkNikonContacts(){
    super.checkNikonContacts();
    const {d,stats,tactile}=this;
    if(tactile){
      // Keep the vertical pinch detector and record sample incidents, but
      // do not let the legacy sample guard interrupt a force-only trial.
      if(this.sample_fault&&!this.settling)this.incidents[this.sample_fault.reason]??=this.sample_fault;
      this.nikonFault=this.sample_fault=null;
      if(this.settling)return;
      tactile.beginStep();
    }
    stats.steps++;
    for(const r of this.robots){r.mask=0;r.loads.fill(0);}
    const cs=d.contact;
    try{for(let i=0;i<cs.size();i++){
      const c=cs.get(i);
      try{
        let a=c.geom1,b=c.geom2;const depth=-c.dist;
        const wrist=this.cameraIds.get(a)||this.cameraIds.get(b);
        if(wrist&&c.dist<this.spec.wristGap){
          d.qpos.set(this.beforeMotion);d.qvel.fill(0);
          this.failure=wrist+"_wrist_camera_clearance";
          break;
        }
        if(depth<0)continue;
        if(this.geomArm[b])[a,b]=[b,a];
        const r=this.geomArm[a];
        if(!r)continue;
        this.mj.mj_contactForce(this.m,d,i,this.force);
        const wrench=this.force.GetView(),n=Math.max(0,wrench[0]);
        if(n>1e-5){
          r.contactTime=d.time;
          if(this.geomArm[b])this.geomArm[b].contactTime=d.time;
        }
        if(tactile){
          tactile.contact(c,wrench);
          for(const id of [a,b]){
            const arm=this.geomArm[id],pad=this.pad[id];
            if(!arm)continue;
            arm.stats.peak_penetration_m=Math.max(arm.stats.peak_penetration_m,depth);
            if(pad){
              arm.loads[pad-1]+=n;
              if(n>1e-5)arm.mask|=pad;
            }
          }
          continue;
        }
        r.stats.peak_penetration_m=Math.max(r.stats.peak_penetration_m,depth);
        if(n<1e-5&&depth<1e-5)continue;
        const pad=this.pad[a];
        if(this.geomArm[b]||!pad||!r.allowedPads.has(b)||this.settling){
          const pair=this.geomNames[a]+' / '+this.geomNames[b];
          r.stats.unexpected[pair]??=d.time;
          stats.unexpected[pair]??=d.time;
          this.failure??='unexpected_contact';
        }else{
          r.loads[pad-1]+=n;
          if(n>1e-5)r.mask|=pad;
        }
        r.stats.peak_force_N=Math.max(r.stats.peak_force_N,n);
      }finally{c.delete();}
    }}finally{cs.delete();}
    tactile?.endStep();
    for(const r of this.robots){
      r.measure(this);
      stats.peak_force_N=Math.max(stats.peak_force_N,r.stats.peak_force_N);
      stats.peak_penetration_m=Math.max(stats.peak_penetration_m,r.stats.peak_penetration_m);
    }
    if(tactile&&this.failure){
      // Stop the solver loop on this substep. Update poses and cameras
      // from the integrated qpos without replacing the measured forces.
      this.sample_fault={reason:this.failure,time:d.time};
      this.mj.mj_kinematics(this.m,d);
      this.mj.mj_camlight(this.m,d);
    }
    if(this.robots.some(r=>r.mask))stats.contact_steps++;
    if(this.robots.some(r=>r.mask===3))stats.bilateral_steps++;
    if(this.robots.length>1&&this.robots.every(r=>r.mask===3))this.concurrentSteps++;
    if(this.robots.length>1&&this.asset==='transfer'){
      if(this.q('vacuum_angle')<=1.3)this.wasSealed=false;
      else if(this.extra.vacuum_sealed)this.wasSealed=true;
      else if(this.wasSealed)this.failure??='unvented_seal_loss';
    }
  }
  baseline(side=this.primary){
    return this.forSide(side).baseline(this.d.time+dt);
  }
  update(state){
    aimCamera(this,state);
    if(state.sample_fault)this.failure??=state.sample_fault.reason;
    if(state.warnings.some(Boolean)||!state.arrays.qpos.every(Number.isFinite)
      ||(this.tactile&&!state.arrays.qvel.every(Number.isFinite))){
      if(this.tactile)throw Error('Invalid MuJoCo simulation; cannot grade this episode.');
      this.failure='simulation_warning';
    }
    const concurrent=this.concurrentSteps*this.opt.timestep;
    let ok=!this.failure&&concurrent>=(this.spec.concurrent_s||0);
    for(const r of this.robots){
      const reached=r.grade(this,state);
      if(r.spec.score){
        r.hold=reached&&!this.failure?r.hold+1:0;
        r.metrics.hold_s=r.hold*dt;
        r.metrics.success=r.metrics.hold_s>=(r.spec.score.hold_s??.30);
        ok=ok&&r.metrics.success;
      }
      r.metrics.concurrent_s=concurrent;
    }
    this.metrics=this.forSide().metrics;
    if(this.spec.workflow){
      this.failure??=this.instrument?.failure||null;
      ok=!!(this.instrument?.success&&!this.failure&&(this.tactile||this.robots.some(r=>r.engaged)));
    }
    this.success=ok;
    this.done=!!this.failure||this.success||(!this.tactile&&!this.practice&&state.time>=this.spec.seconds-1e-8);
    this.latest=state;
  }
  tick(auto,event){
    if(this.done)return;
    if(auto)for(const r of this.robots)r.setTarget(this.baseline(r.side));
    const state=this.step({},dt);
    if(this.tactile)this.sample_fault=state.sample_fault=null;
    if(this.spec.workflow&&this.challenge)this.instrument=this.challenge.grade(state,event);
    this.update(state);
  }
}
