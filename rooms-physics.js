// Small MuJoCo work areas extracted by rooms.whole.interaction.
import {Quaternion, Vector3} from 'three';

const caseClearance = .245;
const openDrawerTravel = .28;

function limit(value, bound) {
  return Math.min(bound, Math.max(-bound, value));
}

export class Assembly {
  constructor(mj, spec) {
    this.mj = mj;
    this.name = spec.name;
    const m = this.m = mj.MjModel.from_xml_string(spec.xml);
    this.d = new mj.MjData(m);
    this.parts = new Map();
    for (const name of spec.moving) {
      const id = mj.mj_name2id(m, mj.mjtObj.mjOBJ_BODY.value, 'room/' + name);
      const joint = m.body_jntadr[id];
      const v = m.jnt_dofadr[joint], q = m.jnt_qposadr[joint];
      const drawer = name.startsWith('waterloo_drawer');
      this.parts.set(name, {name, id, joint, q, v, drawer, mass:m.body_mass[id]});
    }
  }

  pose(part, position = new Vector3(), rotation = new Quaternion()) {
    position.fromArray(this.d.xpos, 3*part.id);
    const q = this.d.xquat, i = 4*part.id;
    rotation.set(q[i+1], q[i+2], q[i+3], q[i]);
    return {position, rotation};
  }

  dispose() {
    this.d.delete();
    this.m.delete();
  }
}

export class Bench extends Assembly {
  constructor(mj, spec) {
    super(mj, spec);
    this.goal = new Vector3(...spec.goal);
    this.reset();
  }

  reset() {
    const {mj, m, d} = this;
    mj.mj_resetData(m,d);
    mj.mj_forward(m,d);
    for (const part of this.parts.values()) {
      part.home = this.pose(part).position;
      part.travel = null;
    }
    this.grip = null;
    this.pump = true;
    this.complete = false;
  }

  get sealed() {
    return this.name === 'litho' && Boolean(this.d.eq_active[0]);
  }

  get caseAccessible() {
    const drawer = this.parts.get('waterloo_drawer1l');
    return drawer && this.d.qpos[drawer.q] > caseClearance;
  }

  retrieveCase() {
    if (this.caseAccessible) {
      this.pick('drawer_case1');
      this.release(true);
    } else {
      this.parts.get('waterloo_drawer1l').travel = openDrawerTravel;
    }
  }

  pick(name) {
    if (this.sealed) return;
    let part = this.parts.get(name);
    if (name === 'sample_disc') {
      // Selecting the hub normally means lifting the whole plate. If the
      // loose disc slid off, it can be lifted separately and put back.
      const plate = this.parts.get('sample_plate');
      if (this.pose(part).position.distanceTo(this.pose(plate).position) < .029) part = plate;
    }
    if (!part) return;
    const {position, rotation} = this.pose(part);
    const goal = this.goal.clone();
    if (part.name === 'sample_disc') {
      goal.copy(this.pose(this.parts.get('sample_plate')).position);
      goal.z += .0153;
    }
    this.grip = {part, start:position, rotation, target:position.clone(), goal,
      offset:0, released:false, raising:true, until:Infinity};
    if (part.drawer) this.grip.offset = this.d.qpos[part.q];
    return this.grip;
  }

  move(target) {
    const g = this.grip;
    if (!g) return;
    if (g.part.drawer) {
      const axis = new Vector3().fromArray(this.d.xaxis, 3*g.part.joint);
      const travel = g.offset + axis.dot(target.clone().sub(g.start));
      g.part.travel = Math.min(.32, Math.max(0, travel));
    } else {
      g.target.copy(target);
      // A small placement guide aims the virtual grip over the seat. The
      // disk itself still moves only through the force and contact solver.
      if (this.name !== 'sample' && target.distanceTo(g.goal) < .019) g.target.copy(g.goal);
    }
  }

  release(tapped) {
    const g = this.grip;
    if (!g) return;
    if (g.part.drawer) {
      if (tapped) g.part.travel = g.offset < .14 ? openDrawerTravel : 0.;
      this.grip = null;
    } else {
      g.released = true;
      g.until = this.d.time + 4.;
    }
  }

  carry(g) {
    const {m,d} = this, {part} = g;
    const {position,rotation} = this.pose(part);
    const top = Math.max(g.start.z, g.goal.z) + (this.name === 'sample' ? 0 : .057);
    if (position.z >= top-.012) g.raising = false;
    const aim = (g.raising ? g.start : g.target).clone();
    const lower = g.released && !g.raising && Math.hypot(aim.x-position.x, aim.y-position.y) < .002;
    aim.z = lower ? g.target.z+.00055 : top;
    if (d.time >= g.until || (lower && position.z < aim.z+.001)) {
      this.grip = null;
      return;
    }
    const gain = lower ? 9. : 14.;
    const velocity = aim.sub(position).multiplyScalar(gain).clampLength(0, lower ? .17 : .46);
    const accel = velocity.sub(new Vector3().fromArray(d.qvel,part.v)).multiplyScalar(48);
    accel.clampLength(0,4.5);
    accel.z += 9.81;
    // Forces act at the center of mass. A bounded wrist torque holds the
    // original attitude. Nothing acts on the loose disc while carrying its plate.
    accel.multiplyScalar(part.mass).toArray(d.xfrc_applied,6*part.id);
    const delta = rotation.invert().multiply(g.rotation);
    const factor = delta.w < 0 ? -2 : 2;
    const spin = new Vector3(delta.x,delta.y,delta.z).multiplyScalar(factor*3600);
    spin.addScaledVector(new Vector3().fromArray(d.qvel, part.v+3), -120);
    const inertia = m.body_inertia[3*part.id];
    spin.multiplyScalar(inertia).clampLength(0,.28*part.mass).toArray(d.qfrc_applied,part.v+3);
  }

  seal() {
    const {m,d} = this;
    if (!this.pump) d.eq_active[0] = 0;
    if (!this.pump || this.sealed || this.grip) return;
    const part = this.parts.get('litho_wafer');
    const {position, rotation} = this.pose(part);
    const {x, y, z} = position.sub(this.goal);
    const n = new Vector3(0,0,1).applyQuaternion(rotation);
    // Same lower-face clearance at the 18 mm sealing ring as Controls.seated().
    if (Math.hypot(x,y) >= .0018 || Math.abs(n.z) < .99) return;
    const gap = z + .00037*(1-1/Math.abs(n.z)) + (n.x*x+n.y*y)/n.z;
    const rise = .018*Math.hypot(n.x,n.y)/Math.abs(n.z);
    if (Math.abs(gap)+rise > .000030 || gap-rise > .000001) return;
    m.eq_data[3] = x;
    m.eq_data[4] = y;
    m.eq_data.set([rotation.w, rotation.x, rotation.y, rotation.z], 6);
    d.eq_active[0] = 1;
  }

  advance(ticks) {
    const {d,m,mj} = this;
    for (let i=0; i<ticks; i++) {
      d.xfrc_applied.fill(0);
      d.qfrc_applied.fill(0);
      for (const part of this.parts.values()) {
        if (part.travel === null) continue;
        const delta = part.travel-d.qpos[part.q];
        const drive = limit(11*delta,.38)-d.qvel[part.v];
        d.qfrc_applied[part.v] = limit(84*drive, 16);
        if (Math.abs(delta) < .002 && Math.abs(d.qvel[part.v]) < .011) part.travel = null;
      }
      if (this.grip && !this.grip.part.drawer) this.carry(this.grip);
      if (this.name === 'litho') this.seal();
      mj.mj_step(m,d);
    }
    mj.mj_kinematics(m,d);
  }

  status() {
    if (this.name === 'sample') {
      const travel = this.d.qpos[this.parts.get('waterloo_drawer1l').q];
      const cases = [...this.parts.values()].filter(p => p.name.startsWith('drawer_case'));
      if (travel > .18 && cases.some(p => this.pose(p).position.z-p.home.z > .125)) {
        this.complete = true;
      }
      if (this.complete) return 'Case retrieved';
      if (this.caseAccessible) return 'Tap or lift a sample case.';
      if (this.parts.get('waterloo_drawer1l').travel > caseClearance) return 'Opening the drawer…';
      return 'Pull or tap the upper left drawer.';
    }
    if (this.name === 'afm') {
      const plate = this.pose(this.parts.get('sample_plate')).position;
      const disc = this.pose(this.parts.get('sample_disc')).position;
      const error = plate.distanceTo(this.goal);
      if (disc.distanceTo(plate) > .029) return 'Return the loose disc to the plate.';
      if (!this.grip && error < .003 && Math.abs(plate.z-this.goal.z) < .0004) {
        return 'Plate placed · ' + (error*1000).toFixed(2) + ' mm from center';
      }
      return 'Drag the plate to the ring with the disc on top.';
    }
    if (this.sealed) {
      const error = this.pose(this.parts.get('litho_wafer')).position.distanceTo(this.goal);
      return 'Vacuum sealed · ' + (1000*error).toFixed(2) + ' mm from center';
    }
    return this.pump ? 'Drag the wafer from its dish to the chuck.' : 'Vacuum off · Wafer free';
  }

}
