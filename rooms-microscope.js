// The camera remains fixed over a specimen carried by the geared stage.
import {Vector3} from 'three';
import {Assembly} from './rooms-physics.js';

export class Microscope extends Assembly {
  constructor(mj, spec) {
    super(mj, spec);
    this.initial = spec.qpos;
    this.optics = spec.optics;
    this.axes = spec.optics.axes.map(a => new Vector3(...a));
    this.point = new Vector3(...spec.optics.point);
    this.specimen = this.parts.get(spec.optics.specimen);
    this.knobs = spec.optics.knobs.map(key => this.parts.get(key));
    this.focus = this.knobs.length === 1;
    this.reset();
  }

  reset() {
    const {mj,m,d} = this;
    mj.mj_resetData(m,d);
    d.qpos.set(this.initial);
    for (const [i, knob] of this.knobs.entries()) {
      knob.axis = i;
      d.ctrl[i] = d.qpos[knob.q];
    }
    m.opt.disableactuator = (1<<this.knobs.length)-1;
    mj.mj_forward(m,d);
    this.grip = null;
  }

  pick(name) {
    const part = this.parts.get(name);
    if (!this.knobs.includes(part)) return;
    const angle = this.d.qpos[part.q];
    this.grip = {part, angle, target:angle, start:this.pose(part).position, released:false};
    this.d.ctrl[part.axis] = angle;
    this.m.opt.disableactuator = ((1<<this.knobs.length)-1) ^ (1<<part.axis);
    return this.grip;
  }

  moveWheel(turn) {
    const {part} = this.grip;
    const range = this.m.jnt_range;
    const j = 2*part.joint;
    this.grip.target = Math.min(range[j+1], Math.max(range[j], turn));
  }

  drag(pixels) {
    // A short stroke gives finer adjustment near the target.
    const gain = Math.min(.0016, .00025 + .000016*Math.abs(pixels));
    this.moveWheel(this.grip.angle + gain*pixels);
  }

  nudge(event) {
    const sign = {ArrowUp:1, ArrowDown:-1, ArrowLeft:-1, ArrowRight:1}[event.key];
    if (!sign || event.altKey || event.metaKey || event.ctrlKey) return false;
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const part = this.knobs[!this.focus && vertical ? 1 : 0];
    if (this.grip?.part !== part) this.pick(part.name);
    const step = this.focus ? .001 : .004;
    this.moveWheel(this.grip.target + sign*step*(event.shiftKey ? 10 : 1));
    this.release();
    return true;
  }

  release() {
    if (this.grip) {
      this.grip.released = true;
      this.grip.until = this.d.time + .14;
    }
  }

  advance(ticks) {
    const {m,d,mj} = this;
    const step = m.opt.timestep * .27;
    for (let t = 0; t < ticks; t++) {
      const g = this.grip;
      if (g) {
        const i = g.part.axis;
        const error = g.target - d.ctrl[i];
        d.ctrl[i] += Math.min(step, Math.max(-step, error));
        if (Math.abs(error) > step) g.until = d.time + .14;
        if (g.released && d.time > g.until) {
          m.opt.disableactuator |= 1<<i;
          this.grip = null;
        }
      }
      mj.mj_step(m,d);
    }
    mj.mj_kinematics(m,d);
    const {position, rotation} = this.pose(this.specimen);
    const origin = position.sub(this.point);
    this.transform = (point, vector) => vector.fromArray(point).applyQuaternion(rotation).add(origin);
    const center = this.transform(this.optics.mark, new Vector3());
    const [x,y,z] = this.axes.map(axis => axis.dot(center));
    this.offset = {x,y,z};
    const v = this.specimen.v;
    const exposure = this.focus ? 1/60 : .025;
    this.motion = exposure * Math.hypot(...d.qvel.subarray(v,v+3));
    const {field, xy_tolerance, z_tolerance} = this.optics;
    this.complete = !this.grip && this.motion < field/256 && Math.abs(z) < z_tolerance
      && (this.focus ? Math.max(Math.abs(x),Math.abs(y)) < field/2 : Math.hypot(x,y) < xy_tolerance);
  }

  status() {
    if (this.complete) return this.focus ? 'Micrometer in focus' : 'Contacts centered';
    return this.focus ? 'Drag the focus dial up or down.' : 'Drag the upper X or lower Y dial up or down.';
  }
}

export function cameraView(panel, bench, signal) {
  const {optics, focus, axes} = bench;
  const view = document.createElement('div');
  view.className = 'scope-view';
  view.innerHTML = '<div><canvas width="640" height="640"></canvas></div><output></output>';
  panel.querySelector('.bench-stage').append(view);
  signal.addEventListener('abort', () => view.remove(), {once:true});
  const sensor = view.querySelector('canvas');
  const scale = sensor.width/optics.field;
  const half = .5*sensor.width;
  const ctx = sensor.getContext('2d');
  const v = new Vector3();
  const caption = view.querySelector('output');
  function microns(value) {
    const n = Math.round(value*1e6);
    return n > 0 ? '+'+n : String(n);
  }
  return function update() {
    const {x,y,z} = bench.offset;
    const delta = focus ? microns(z) : 'X '+microns(x)+' · Y '+microns(y);
    caption.textContent = optics.magnification+'× · '+delta+' µm';
    view.classList.toggle('acquired', bench.complete);
    ctx.fillStyle = '#181720';
    ctx.fillRect(0,0,sensor.width,sensor.height);
    for (const [color,points] of optics.layers) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const p of points) {
        bench.transform(p, v);
        ctx.lineTo(half - scale*v.dot(axes[0]), half + scale*v.dot(axes[1]));
      }
      ctx.fill();
    }
    const na = optics.aperture;
    const sigma = Math.hypot(.21*550e-9/na, z*na/(2*Math.sqrt(1-na*na)), bench.motion/Math.sqrt(12));
    const blur = Math.min(.25, sigma / optics.field) * sensor.clientWidth;
    sensor.style.filter = blur < .25 ? '' : 'blur('+blur.toFixed(2)+'px)';
  };
}
