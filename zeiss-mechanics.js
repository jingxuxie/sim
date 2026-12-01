// Mirrors benchmarks/zeiss_mechanics.py. Only the slide grip is prescribed;
// the sample stays free and the spring clip holds it through friction.
export class Mechanism {
  constructor(sim) {
    this.sim = sim;
    this.motion = sim.m.body_mocapid[sim.bodies.slide_fixture.id];
    this.weld = sim.equalities.slide_fixture_weld.id;
    this.slide = sim.bodies.slide.id;
    this.meter = sim.joints.meter_angle.qposadr[0];
    this.velocity = [0, 0, 0];
    this.delta = [0, 0, 0];
  }
  reset() {
    this.target = null;
    this.velocity.fill(0);
    this.sim.d.eq_active[this.weld] = 0;
    Object.assign(this.sim.extra, {slide_held:false, slide_target:null});
    this.after_step();
  }
  command(action) {
    if (!('aux_slide' in action)) return;
    const p = action.aux_slide, d = this.sim.d;
    if (p === null) return this.reset();
    if (!Array.isArray(p) || p.length !== 3 || p.some(x => !Number.isFinite(x) || Math.abs(x) > .8))
      throw Error('Slide center must be a finite xyz position within 0.8 m');
    if (this.target === null) {
      d.mocap_pos.set(d.xpos.subarray(this.slide*3,this.slide*3+3), this.motion*3);
      d.mocap_quat.set(d.xquat.subarray(this.slide*4,this.slide*4+4), this.motion*4);
      d.eq_active[this.weld] = 1;
    }
    this.target = [...p];
    Object.assign(this.sim.extra, {slide_held:true, slide_target:[...p]});
  }
  before_step() {
    if (this.target === null) return;
    const d=this.sim.d, dt=this.sim.opt.timestep, pos=d.mocap_pos, k=3*this.motion, v=this.velocity, delta=this.delta;
    for (let i=0;i<3;i++) delta[i] = this.target[i] - pos[k+i];
    const rate = Math.min(12, .09 / Math.max(1e-10,Math.hypot(...delta)));
    for (let i=0;i<3;i++) delta[i] = delta[i]*rate-v[i];
    const f = Math.min(1, dt/Math.max(1e-10, Math.hypot(...delta)));
    for (let i=0;i<3;i++) {
      v[i] += delta[i]*f;
      pos[k+i] += dt*v[i];
    }
    const quat = d.mocap_quat, j = this.motion*4;
    if (Math.abs(quat[j])<1-1e-14) {
      const t = Math.min(8*dt, .4*dt/Math.acos(Math.abs(quat[j])));
      for(let i=0;i<4;i++) quat[j+i] *= 1-t;
      quat[j]+=quat[j]<0?-t:t;
      const length=Math.hypot(quat[j],quat[j+1],quat[j+2],quat[j+3]);
      for(let i=0;i<4;i++) quat[j+i] /= length;
    }
  }
  after_step() {
    this.sim.extra.lamp_volts=this.sim.d.qpos[this.meter]*5;
  }
}
