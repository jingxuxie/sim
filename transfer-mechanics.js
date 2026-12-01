// Same seal geometry, force and finite hand-drive duration as native MuJoCo.
export class Mechanism {
  constructor(sim){
    this.s=sim;
    sim.m.actuator_group[sim.drives.sample_theta_angle]=4;
    this.valve=sim.joints.vacuum_angle.qposadr[0];
    this.valveSpeed=sim.joints.vacuum_angle.dofadr[0];
    const i=sim.drives.vacuum_angle,m=sim.m;
    this.valveDrive={i,kp:m.actuator_gainprm[i*m.actuator_gainprm.length/m.nu],
      kv:-m.actuator_biasprm[i*m.actuator_biasprm.length/m.nu+2],
      max:m.actuator_forcerange[2*i+1]*(1-1e-6)};
    this.clamp=sim.joints.rotation_lock_angle.qposadr[0];
    this.chip=sim.bodies.chip.id;
    this.port=sim.sites.transfer_target.id;
    this.down=sim.joints.chip_free.dofadr[0]+2;
  }
  reset(){
    this.s.opt.disableactuator|=16;
    this.until=0;this.force=0;
    this.s.extra.vacuum_sealed=false;this.s.extra.suction_N=0;
  }
  command(action){
    if('sample_theta_angle' in action){
      this.s.opt.disableactuator&=~16;this.until=this.s.d.time+1;
    }else if(action.release==='sample_theta_angle')this.until=this.s.d.time;
  }
  before_step(){
    const s=this.s,d=s.d;
    // MuJoCo 4 drops the drive's implicit damping when torque saturates.
    // Pre-limit the valve target to the same torque so the light lever
    // retains damping (as in native 3.x), even for abrupt partial turns.
    if(!s.released.has('vacuum_angle')){
      const {i,kp,kv,max}=this.valveDrive;
      const center=d.qpos[this.valve]+kv*d.qvel[this.valveSpeed]/kp;
      d.ctrl[i]=Math.max(center-max/kp,Math.min(center+max/kp,d.ctrl[i]));
    }
    if(!(s.opt.disableactuator&16)&&(d.time>=this.until||d.qpos[this.clamp]>=.75))
      s.opt.disableactuator|=16;
    if(s.sample_fault)return;
    let sealed=false;
    if(d.qpos[this.valve]>1.3){
      const a=this.port*3,b=this.chip*3,k=this.chip*9,r=d.xmat,p=d.site_xpos,c=d.xpos;
      if(r[k+8]>.99999&&Math.abs(c[b+2]-p[a+2]-.0005)<.000018){
        const x=p[a]-c[b],y=p[a+1]-c[b+1];
        sealed=Math.abs(x*r[k]+y*r[k+3])<.00415&&Math.abs(x*r[k+1]+y*r[k+4])<.00415;
      }
    }
    // Pressure adds normal load; the die still slides or lifts under force.
    this.force=sealed?this.force+(.074-this.force)*s.opt.timestep/.08:0;
    d.qfrc_applied[this.down]-=this.force;
    s.extra.vacuum_sealed=this.force>.06;s.extra.suction_N=this.force;
  }
  after_step(){this.s.d.qfrc_applied[this.down]+=this.force;}
}
