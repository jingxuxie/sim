// Rotate the Optiphot's tilted spindle using a torque-limited MuJoCo grip.
import {DirectionalLight} from 'three';
import {Assembly} from './rooms-physics.js';

const speed = 4.8;

export class Turret extends Assembly {
  constructor(mj, spec) {
    super(mj, spec);
    this.initial = spec.qpos;
    this.wheel = this.parts.get(spec.moving[0]);
    this.lenses = spec.turret.magnifications;
    this.pitch = 2*Math.PI / this.lenses.length;
    this.tolerance = spec.turret.tolerance;
    this.help = 'Optiphot turret. Drag sideways and release to align an objective. ' +
      'Tap, Space or Right selects the next objective. Left selects the previous one.';
    this.reset();
  }

  reset() {
    this.mj.mj_resetData(this.m,this.d);
    this.d.qpos.set(this.initial);
    this.m.opt.disableactuator = 1;
    this.grip = null;
    this.mj.mj_forward(this.m,this.d);
  }

  get magnification() {
    // Match the optical sensor's index, including the sign of the spindle.
    const turn = -this.d.qpos[this.wheel.q] / this.pitch;
    const index = Math.round(turn);
    if (Math.abs(turn-index) >= this.tolerance) return null;
    const count = this.lenses.length;
    return this.lenses[(index % count + count) % count];
  }

  pick(name) {
    if (name !== this.wheel.name) return;
    const angle = this.d.qpos[this.wheel.q];
    const previous = this.grip?.target ?? angle;
    if (!this.grip) this.d.ctrl[0] = angle;
    this.m.opt.disableactuator = 0;
    this.grip = {part:this.wheel, angle, previous, target:angle, released:false};
    return this.grip;
  }

  drag(dy, dx, width) {
    // At the front of the rim, positive rotation travels to the right.
    this.grip.target = this.grip.angle + this.pitch * dx / (.32*width);
  }

  release(tapped, direction = 1) {
    const g = this.grip;
    if (!g) return;
    const step = tapped ? Math.round(g.previous/this.pitch) - direction
                        : Math.round(g.target/this.pitch);
    g.target = this.pitch * step;
    g.released = true;
    g.until = this.d.time + Math.abs(g.target-this.d.ctrl[0])/speed + .9;
  }

  nudge(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return false;
    if (event.code !== 'Space' && !['ArrowLeft','ArrowRight'].includes(event.key)) return false;
    if (!event.repeat) {
      this.pick(this.wheel.name);
      this.release(true, event.key === 'ArrowLeft' ? -1 : 1);
    }
    return true;
  }

  advance(ticks) {
    const {m,d,mj,wheel} = this;
    const step = m.opt.timestep * speed;
    for (let t=0; t<ticks; t++) {
      const g = this.grip;
      if (g) {
        d.ctrl[0] += Math.max(-step, Math.min(step, g.target - d.ctrl[0]));
        const seated = Math.abs(d.qpos[wheel.q]-g.target)<.001 && Math.abs(d.qvel[wheel.v])<.012;
        if (g.released && (seated || d.time>=g.until)) {
          m.opt.disableactuator = 1;
          this.grip = null;
        }
      }
      mj.mj_step(m,d);
    }
    mj.mj_kinematics(m,d);
  }

  finish(reference, background) {
    const p = this.pose(this.wheel).position;
    background.material.uniforms.shadow.value.set(p.x,p.y,p.z-.023,.067);
    // The head shades the probe. Recover the oblique strip of light on
    // the polished metal and the tinted reflection of coated crown glass.
    const light = new DirectionalLight(0xffebc9,1.55);
    light.position.set(-.60,.32,.39);
    background.parent.add(light);
    const pupils = new Map();
    this.wheel.node.traverse(node => {
      const material = node.material;
      if (!material) return;
      if (material.name.endsWith('_front_lens')) {
        material.color.setHex(0x526fa5);
        material.opacity = .48;
        material.roughness = .13;
        material.metalness = .85;
      }
      const pupil = material.name.match(/ · objective_(\d+)$/);
      if (pupil) {
        material.color.setHex(0x373844);
        material.emissive.setHex(0xffd699);
        pupils.set(Number(pupil[1]),material);
      }
    });
    return () => {
      const selected = this.magnification;
      for (const [mag,material] of pupils) material.emissiveIntensity = mag === selected ? 3 : 0;
    };
  }

  status() {
    const mag = this.magnification;
    if (mag === null) return 'Between objectives';
    return mag+'× aligned · Drag sideways, tap or press Space';
  }
}
