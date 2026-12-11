// Instrument physics of the 007-012 assets inside the robot workcell: quasi-static liquid, laser spot,
// button-operated vacuum wand, squeeze dispensers, the lid seal and the SMA thread catch. The hook classes are the ones of the
// fixture page (../lab.js); this adapter gives them the names and helpers they expect from that page's Lab.
import { Liquid, Beam, Vacuum, Seal, Dispenser, Threads, ThreadSets, heatPlates, interlockStage } from '../lab.js?v=19';

export class Mechanism {
  constructor(sim) {
    const { mj, m, d, meta } = sim;
    this.sim = sim;
    const names = {};
    for (const [kind, count] of [['body', m.nbody], ['jnt', m.njnt], ['site', m.nsite], ['eq', m.neq], ['actuator', m.nu], ['geom', m.ngeom], ['tendon', m.ntendon || 0]]) {
      const map = names[kind] = {};
      if (typeof m[kind] !== 'function') { for (let i = 0; i < count; i++) map[mj.mj_id2name(m, mj.mjtObj.mjOBJ_TENDON.value, i)] = i; continue; }
      for (let i = 0; i < count; i++) { const o = m[kind](i); map[o.name] = i; o.delete(); }
    }
    const force6 = sim.force;
    if(sim.asset==='mla'){
      const id=mj.mj_name2id(m,mj.mjtObj.mjOBJ_SENSOR.value,'window_press');
      this.switchIndex=m.sensor_adr[id];
    }
    let scratch = null;
    const a = this.adapter = {
      mj, m, d, meta, names, dt: m.opt.timestep, gains: sim.gains, eqStride: m.eq_data.length / Math.max(1, m.neq),
      jq: name => m.jnt_qposadr[names.jnt[name]],
      q: name => d.qpos[m.jnt_qposadr[names.jnt[name]]],
      site: name => { const i = typeof name === 'number' ? name : names.site[name]; return Array.from(d.site_xpos.slice(3 * i, 3 * i + 3)); },
      xpos: b => Array.from(d.xpos.slice(3 * b, 3 * b + 3)),
      xmat: b => { const r = d.xmat.slice(9 * b, 9 * b + 9); return [[r[0], r[1], r[2]], [r[3], r[4], r[5]], [r[6], r[7], r[8]]]; },
      setConst: () => {
        // MuJoCo 4's mj_setConst recomputes weld data from qpos0; keep the runtime constraint data (see ../lab.js).
        scratch ??= new mj.MjData(m); const eq = m.eq_data.slice();
        mj.mj_setConst(m, scratch); m.eq_data.set(eq);
      },
      bodyContactForce: (x, y) => {
        const cs = d.contact; let total = 0;
        try {
          for (let i = 0; i < cs.size(); i++) {
            const c = cs.get(i);
            try {
              const b1 = m.geom_bodyid[c.geom1], b2 = m.geom_bodyid[c.geom2];
              if ((b1 === x && (y < 0 || b2 === y)) || (b2 === x && (y < 0 || b1 === y))) { mj.mj_contactForce(m, d, i, force6); total += force6.GetView()[0]; }
            } finally { c.delete(); }
          }
        } finally { cs.delete(); }
        return total;
      }
    };
    this.liquid = meta.liquid ? new Liquid(a, meta.liquid) : null;
    this.beam = meta.beam ? new Beam(a, meta.beam) : null;
    this.vacuum = meta.vacuum ? new Vacuum(a, meta.vacuum) : null;
    this.dispense = meta.dispense ? new Dispenser(a, meta.dispense) : null;
    this.seal = meta.seal ? new Seal(a, meta.seal) : null;
    this.threads = meta.threads ? (Array.isArray(meta.threads) ? new ThreadSets(a, meta.threads) : new Threads(a, meta.threads)) : null;
  }
  reset() {
    const { mj, m, d } = this.sim;
    this.temperatures=this.sim.meta.plates?.map(()=>24);
    this.windowPressed=false;
    this.liquid?.reset(); this.vacuum?.reset(); this.dispense?.reset(); this.seal?.reset(); this.threads?.reset();
    mj.mj_forward(m, d);
    if (this.beam?.show()) mj.mj_forward(m, d);
  }
  command() {}
  before_step() {
    const s=this.sim;
    if (this.temperatures) heatPlates(this.adapter,this.temperatures);
    if (this.switchIndex!=null) {
      const force=s.d.sensordata[this.switchIndex];
      if (force>=1 && !this.windowPressed) {
        const close=s.targets.sash<.3;
        Object.assign(s.targets,{sash:close ? .642 : 0,stage_x:close ? .15 : 0,stage_y:close ? .15 : 0});
        this.windowPressed=true;
      } else if (force<.2) this.windowPressed=false;
      interlockStage(s,this.adapter.names.eq);
    }
    this.liquid?.update(this.adapter.dt);
    this.vacuum?.update();
    this.seal?.update();
    this.threads?.update();
  }
  after_step() { this.dispense?.update(); this.beam?.show(); }
  state() {
    const out = {};
    if(this.temperatures)out.temperatures=this.temperatures.slice();
    if(this.switchIndex!=null)out.windowPress=this.sim.d.sensordata[this.switchIndex];
    if (this.liquid) out.liquid = this.liquid.state();
    if (this.beam) out.beam = this.beam.trace();
    if (this.vacuum) out.vacuum = this.vacuum.state();
    if (this.dispense) out.dispense = this.dispense.state();
    if (this.seal) out.seal = this.seal.state();
    if (this.threads) out.threads = this.threads.state();
    return out;
  }
}

// Rows for the Measurements panel (same wording as the fixture page).
export function labRows(s) {
  const lab = s.lab || {}, rows = [], fmt = (x, n = 2) => Number(x).toFixed(n);
  lab.temperatures?.forEach((t,i)=>rows.push(['Plate '+(i+1)+' surface',fmt(t,1)+' °C']));
  if(lab.windowPress!=null)rows.push(['Window button',fmt(lab.windowPress)+' N']);
  for(const name of ['stage_x','stage_y','sash','hood'])
    if(name in (s.q||{}))rows.push([name.replace('_',' '),fmt(s.q[name]*1000,1)+' mm']);
  if (lab.liquid) {
    for (const [k, v] of Object.entries(lab.liquid.volumes_mL)) rows.push([k + ' liquid', fmt(v, 1) + ' mL']);
    rows.push(['Spilled', fmt(lab.liquid.spilled_mL, 2) + ' mL']);
  }
  if (lab.beam) {
    const b = lab.beam;
    rows.push(['Beam', b.on_target ? 'on target card' : b.on_mirror ? 'misses card' : 'misses mirror']);
    if (b.spot_uv_m) rows.push(['Spot from centre', fmt(1000 * Math.hypot(...b.spot_uv_m), 2) + ' mm']);
  }
  if (lab.seal) rows.push(['Lid seal', lab.seal.stuck ? 'stuck · ' + fmt(-lab.seal.seal_torque_N_m, 1) + ' of ' + fmt(lab.seal.breakaway_torque_N_m, 1) + ' N·m' : 'let go']);
  if (lab.vacuum) rows.push(['Vacuum', (lab.vacuum.suction_on ? 'ON' : 'off') + ' · button ' + fmt(lab.vacuum.button_force_N) + ' N · cup ' + fmt(lab.vacuum.cup_contact_N) + ' N']);
  if (lab.dispense) {
    for (const [k, t] of Object.entries(lab.dispense.tools)) if (t.force_N > .01 || t.pendant_uL > 0 || t.drops) rows.push([k, fmt(t.force_N, 1) + ' / ' + fmt(t.threshold_N, 1) + ' N']);
    for (const [k, v] of Object.entries(lab.dispense.received_mL)) if (v > 0) rows.push(['into ' + k, v < 1 ? fmt(v * 1000, 1) + ' µL' : fmt(v, 2) + ' mL']);
    rows.push(['Spilled', fmt(lab.dispense.spilled_mL * 1000, 1) + ' µL']);
  }
  const threadRow = (label, t) => rows.push([label, t.engaged ? 'on ' + t.engaged + ' · ' + fmt(t.turns, 2) + ' turns' : t.at_thread_start ? 'at the first thread of ' + t.at_thread_start : 'free']);
  if (lab.threads) {
    if ('engaged' in lab.threads) threadRow('Coupling nut', lab.threads);
    else for (const [k, t] of Object.entries(lab.threads)) threadRow(k === 'screw' ? 'Loose screw' : 'Coupling nut', t);
  }
  for (const [name, label] of [['nut_push', 'BNC nut pushed in'], ['hole_travel', 'Loose screw in its thread']])
    if (name in (s.q || {})) rows.push([label, fmt(s.q[name] * 1000, 2) + ' mm']);
  for (const name of ['door_angle', 'latch_angle', 'lid_angle','viewport','spout','cap_left','cap_right',
                      'metal_clean','short_soak','long_soak'])
    if (name in (s.q || {})) rows.push([name.replace('_', ' '), fmt(s.q[name] * 180 / Math.PI, 1) + '°']);
  return rows;
}
