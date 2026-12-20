// Browser port of benchmarks/sim.py for instruments 007-012, with the liquid, beam,
// vacuum, dispense, lid-seal and thread hooks (benchmarks/liquid.py, beam.py, vacuum.py, dispense.py, seal.py, thread.py).
// Physics is MuJoCo 4 WebAssembly at the model's 1 ms step; commands arrive at 50 Hz.
// Fixtures act through actuators, a mocap weld or an adhesion actuator, never by writing qpos.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const norm = v => Math.hypot(...v);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const add = (a, b) => a.map((x, i) => x + b[i]);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const mul = (a, k) => a.map(x => x * k);
const qmul = ([w1, x1, y1, z1], [w2, x2, y2, z2]) => [w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2, w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
  w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2];
const qconj = ([w, x, y, z]) => [w, -x, -y, -z];
const qrot = (q, v) => qmul(qmul(q, [0, ...v]), qconj(q)).slice(1);
const G = [0, 0, -9.81];

export class Lab {
  constructor(mj, xml, meta) {
    this.mj = mj; this.meta = meta; this.key = meta.key;
    this.m = mj.MjModel.from_xml_string(xml); this.d = new mj.MjData(this.m);
    const m = this.m;
    // Native sim.py enables MULTICCD (MuJoCo 3.3.7); in MuJoCo 4 it is the default, so normally clear the disable bit.
    // Exception (meta.multiccd === false, the wafer set): under MuJoCo 4 multi-point CCD makes a thin wafer lying on the
    // cassette teeth pop out of its slot; without it the cassette carry matches the native run.
    if (meta.multiccd === false) m.opt.disableflags |= mj.mjtDisableBit.mjDSBL_MULTICCD.value;
    else m.opt.disableflags &= ~mj.mjtDisableBit.mjDSBL_MULTICCD.value;
    this.dt = m.opt.timestep;
    this.names = {};
    for (const [kind, count] of [['body', m.nbody], ['jnt', m.njnt], ['site', m.nsite], ['eq', m.neq], ['actuator', m.nu], ['cam', m.ncam], ['geom', m.ngeom], ['tendon', m.ntendon || 0]]) {
      const map = this.names[kind] = {}; const list = this.names[kind + 's'] = [];
      if (typeof m[kind] !== 'function') { for (let i = 0; i < count; i++) { const n = mj.mj_id2name(m, mj.mjtObj.mjOBJ_TENDON.value, i); map[n] = i; list.push(n); } continue; }
      for (let i = 0; i < count; i++) { const o = m[kind](i); map[o.name] = i; list.push(o.name); o.delete(); }
    }
    this.drives = meta.drives || {};
    this.gains = m.actuator_gainprm.slice(); this.bias = m.actuator_biasprm.slice();
    this.rates = Object.entries(meta.fixture_control_rates || {}).map(([name, rate]) => ({ name, i: this.drives[name], rate }));
    const fx = meta.fixture;
    this.grip = fx && fx.grip_site ? fx : null;
    if (this.grip) this.gripTargets = (fx.targets || [fx]).map(t => ({ name: t.name || t.body, site: this.names.site[t.grip_site], body: this.names.body[t.body], weld: this.names.eq[t.weld] }));
    this.eqStride = m.eq_data.length / Math.max(1, m.neq);
    this.scratch = null;
    this.liquid = meta.liquid ? new Liquid(this, meta.liquid) : null;
    this.beam = meta.beam ? new Beam(this, meta.beam) : null;
    this.vacuum = meta.vacuum ? new Vacuum(this, meta.vacuum) : null;
    this.dispense = meta.dispense ? new Dispenser(this, meta.dispense) : null;
    this.seal = meta.seal ? new Seal(this, meta.seal) : null;
    this.threads = meta.threads ? (Array.isArray(meta.threads) ? new ThreadSets(this, meta.threads) : new Threads(this, meta.threads)) : null;
    this.force6 = new mj.DoubleBuffer(6);
    // Body poses at qpos0: the configuration in which the Blender visual model was exported.
    mj.mj_forward(m, this.d); this.rest = { xpos: Array.from(this.d.xpos), xquat: Array.from(this.d.xquat) };
    this.reset();
  }
  dispose() { this.force6.delete(); this.scratch?.delete(); this.d.delete(); this.m.delete(); }
  jq(name) { return this.m.jnt_qposadr[this.names.jnt[name]]; }
  q(name) { return this.d.qpos[this.jq(name)]; }
  site(name) { const i = typeof name === 'number' ? name : this.names.site[name]; return Array.from(this.d.site_xpos.slice(3 * i, 3 * i + 3)); }
  xpos(b) { return Array.from(this.d.xpos.slice(3 * b, 3 * b + 3)); }
  xmat(b) { const r = this.d.xmat.slice(9 * b, 9 * b + 9); return [[r[0], r[1], r[2]], [r[3], r[4], r[5]], [r[6], r[7], r[8]]]; }
  setConst() {
    // MuJoCo 4's mj_setConst recomputes weld relative poses from qpos0, which would undo a grip
    // engaged at runtime (MuJoCo 3.3.7 keeps them). Keep the runtime constraint data.
    this.scratch ??= new this.mj.MjData(this.m); const eq = this.m.eq_data.slice();
    this.mj.mj_setConst(this.m, this.scratch); this.m.eq_data.set(eq);
  }

  reset() {
    const { mj, m, d } = this;
    mj.mj_resetData(m, d); this.guard = []; this.gripped = false; this.gripTarget = null;
    this.peak = {};
    this.station=this.meta.switches ? new StationPhysics(this) : null;
    this.temperatures = this.meta.plates?.map(()=>24);
    m.actuator_gainprm.set(this.gains); m.actuator_biasprm.set(this.bias);
    this.targets = Object.fromEntries(Object.keys(this.drives).map(k => [k, 0]));
    this.mocapTarget = [0, 0, .012]; this.quatTarget = [1, 0, 0, 0];
    for (const [name, value] of Object.entries(this.meta.initial_joint_positions || {})) {
      d.qpos[this.jq(name)] = value;
      if (name in this.drives) { this.targets[name] = value; d.ctrl[this.drives[name]] = value; }
    }
    this.liquid?.reset(); this.vacuum?.reset(); this.dispense?.reset(); this.seal?.reset(); this.threads?.reset();
    mj.mj_forward(m, d);
    if (this.beam?.show()) mj.mj_forward(m, d);
    if (this.grip) { for (const t of this.gripTargets) d.eq_active[t.weld] = 0; this.homeFixture(); }
  }
  homeFixture(site) {
    this.mocapTarget = add(this.site(site || this.grip.grip_site), this.grip.home_offset_m);
    this.d.mocap_pos.set(this.mocapTarget, 0); this.quatTarget = [1, 0, 0, 0]; this.d.mocap_quat.set(this.quatTarget, 0);
    this.mj.mj_forward(this.m, this.d);
  }
  // State right after a native task reset (exported by tools/export_web_lab.py).
  applyInit(s) {
    const { m, d } = this;
    this.reset();
    for (const f of ['qpos', 'qvel', 'act', 'ctrl', 'mocap_pos', 'mocap_quat', 'eq_active']) if (s[f]?.length) d[f].set(s[f]);
    d.time = s.time || 0;
    this.targets = { ...this.targets, ...s.targets }; this.mocapTarget = [...s.mocap_target]; this.quatTarget = [...s.mocap_quat_target];
    if (s.liquid && this.liquid) { for (const c of this.liquid.containers) { c.volume = s.liquid[c.name] ?? c.volume; c.track = []; c.accel = [0, 0, 0]; } this.liquid.applyMass(); }
    this.gripped = false; this.gripTarget = null;
    if (this.grip) for (const t of this.gripTargets) if (d.eq_active[t.weld]) { this.gripped = true; this.gripTarget = t.name; }
    this.mj.mj_forward(m, d);
    if (this.beam?.show()) this.mj.mj_forward(m, d);
  }

  command(action) {
    const { m, d } = this;
    for (const [name, raw] of Object.entries(action || {})) {
      if (name === 'tool_position') {
        if (!this.grip) throw Error('No tool fixture');
        const [lo, hi] = this.grip.workspace_m; this.mocapTarget = raw.map((x, i) => clamp(+x, lo[i], hi[i])); continue;
      }
      if (name === 'tool_quaternion') {
        if (!this.grip) throw Error('No tool fixture');
        let v = raw.map(Number); const n = norm(v); if (!n) throw Error('tool_quaternion must be nonzero');
        v = mul(v, 1 / n); if (dot(v, Array.from(d.mocap_quat.slice(0, 4))) < 0) v = mul(v, -1);
        this.quatTarget = v; continue;
      }
      if (name === 'grip') { const why = this._grip(!!raw); if (why) this.guard.push({ time: d.time, control: name, reason: why }); continue; }
      if (!(name in this.drives)) throw Error('No fixture actuator for ' + name);
      let value = +raw; if (!Number.isFinite(value)) throw Error('Actions must be finite');
      const i = this.drives[name];
      if (m.actuator_ctrllimited[i]) value = clamp(value, m.actuator_ctrlrange[2 * i], m.actuator_ctrlrange[2 * i + 1]);
      this.station?.pulses.delete(name);
      this.targets[name] = value;
    }
  }
  _grip(close) {
    const { m, d } = this;
    if (!close) { for (const t of this.gripTargets) d.eq_active[t.weld] = 0; this.gripped = false; this.gripTarget = null; return null; }
    if (this.gripped) return null;
    const hand = Array.from(d.mocap_pos.slice(0, 3));
    let best = null;
    for (const t of this.gripTargets) { const gap = norm(sub(hand, this.site(t.site))); if (!best || gap < best[0]) best = [gap, t]; }
    if (best[0] > this.grip.capture_radius_m) return this.grip.refusal || 'Move the fixture to a grip site before gripping';
    const t = best[1], b = t.body, q1 = Array.from(d.mocap_quat.slice(0, 4)), inv = qconj(q1);
    const rel = qrot(inv, sub(this.xpos(b), hand)), relq = qmul(inv, Array.from(d.xquat.slice(4 * b, 4 * b + 4)));
    const o = t.weld * this.eqStride, e = m.eq_data;
    e[o] = e[o + 1] = e[o + 2] = 0; e.set(rel, o + 3); e.set(relq, o + 6); e[o + 10] = 1;
    d.eq_active[t.weld] = 1; this.gripped = true; this.gripTarget = t.name;
    this.station?.gripLine(this.names.bodys[b],hand,inv);
    return null;
  }
  beforeStep() {
    const { m, d, dt } = this;
    const prev = this.rates.map(r => d.ctrl[r.i]);
    for (const [name, i] of Object.entries(this.drives)) d.ctrl[i] = this.targets[name];
    this.rates.forEach((r, k) => { const delta = r.rate * dt; d.ctrl[r.i] = clamp(d.ctrl[r.i], prev[k] - delta, prev[k] + delta); });
    this.station?.update();
    if (this.temperatures) heatPlates(this,this.temperatures);
    if (this.grip) {
      const pos = Array.from(d.mocap_pos.slice(0, 3)), delta = sub(this.mocapTarget, pos), step = this.grip.linear_speed_m_s * dt;
      d.mocap_pos.set(add(pos, mul(delta, Math.min(1, step / Math.max(norm(delta), 1e-12)))), 0);
      const cur = Array.from(d.mocap_quat.slice(0, 4)); let tgt = [...this.quatTarget], c = dot(cur, tgt);
      if (c < 0) { tgt = mul(tgt, -1); c = -c; }
      const half = Math.acos(clamp(c, -1, 1)), f = Math.min(1, this.grip.angular_speed_rad_s * dt / Math.max(2 * half, 1e-12));
      let q = half < 1e-6 ? add(mul(cur, 1 - f), mul(tgt, f)) : add(mul(cur, Math.sin((1 - f) * half)), mul(tgt, Math.sin(f * half))).map(x => x / Math.sin(half));
      d.mocap_quat.set(mul(q, 1 / norm(q)), 0);
      if(this.gripped && this.station?.lineGrip)this.station.limitHand();
    }
    this.liquid?.update(dt); this.vacuum?.update(); this.seal?.update(); this.threads?.update();
  }
  step(seconds = .02) {
    const n = Math.max(1, Math.round(seconds / this.dt));
    for (let k = 0; k < n; k++) {
      this.beforeStep(); this.mj.mj_step(this.m, this.d); this.dispense?.update(); this.beam?.show();
      // Largest effort of each drive since the last reset, taken every physics step so that short peaks are not missed.
      for (const [name, i] of Object.entries(this.drives)) { const f = Math.abs(this.d.actuator_force[i]); if (f > (this.peak[name] || 0)) this.peak[name] = f; }
    }
  }
  bodyContactForce(a, b) {
    const { m, d } = this; const cs = d.contact; let total = 0;
    try {
      for (let i = 0; i < cs.size(); i++) {
        const c = cs.get(i);
        try {
          const b1 = m.geom_bodyid[c.geom1], b2 = m.geom_bodyid[c.geom2];
          if ((b1 === a && (b < 0 || b2 === b)) || (b2 === a && (b < 0 || b1 === b))) { this.mj.mj_contactForce(m, d, i, this.force6); total += this.force6.GetView()[0]; }
        } finally { c.delete(); }
      }
    } finally { cs.delete(); }
    return total;
  }
  state() {
    const { m, d } = this;
    const out = { time: d.time, ncon: d.ncon, xpos: Float64Array.from(d.xpos), xquat: Float64Array.from(d.xquat), guard: this.guard.slice(-3) };
    out.q = Object.fromEntries(this.names.jnts.filter((_, i) => m.jnt_type[i] >= 2).map(n => [n, this.q(n)]));
    if(this.station)out.station=this.station.state();
    out.targets = { ...this.targets };
    if (this.temperatures) out.temperatures=this.temperatures.slice();
    out.drive_force = Object.fromEntries(Object.entries(this.drives).map(([k, i]) => [k, d.actuator_force[i]]));   // N or N m applied by each drive
    out.drive_peak = { ...this.peak };
    if (this.grip) out.fixture = { gripped: this.gripped, holding: this.gripTarget, sites: this.gripTargets.map(t => ({ name: t.name, pos: this.site(t.site) })), position: Array.from(d.mocap_pos.slice(0, 3)), target: [...this.mocapTarget], quat: Array.from(d.mocap_quat.slice(0, 4)) };
    if (this.liquid) out.liquid = this.liquid.state();
    if (this.beam) out.beam = this.beam.trace();
    if (this.vacuum) out.vacuum = this.vacuum.state();
    if (this.dispense) out.dispense = this.dispense.state();
    if (this.seal) out.seal = this.seal.state();
    if (this.threads) out.threads = this.threads.state();
    if (m.ncam) out.cameras = this.names.cams.map((name, i) => ({ name, pos: Array.from(d.cam_xpos.slice(3 * i, 3 * i + 3)), mat: Array.from(d.cam_xmat.slice(9 * i, 9 * i + 9)), fovy: m.cam_fovy[i] }));
    return out;
  }
}

// Matches benchmarks/station_mechanics.py. Read the actual spring travel,
// including travel caused by a robot contact when the bench drives are off.
export class StationPhysics {
  constructor(sim) {
    this.s=sim;
    this.down=new Set();
    this.pulses=new Map();
    this.lamp=true;
    this.stop=this.suction=this.pump=false;
    this.pressure=sim.key==='etcher_2'?101.3:0;
    this.sealed=-1;
    this.jets={};
    this.loads=new Map();
    this.total_ml=0;
    this.nextSample=-1;
    for (const [name,id] of Object.entries(sim.names.eq)) {
      if(name.startsWith('lock_'))sim.m.eq_data[id*sim.eqStride]=0;
    }
  }

  press(name) {
    const reset=name==='release_stop';
    const spec=this.s.meta.switches[name];
    this.s.targets[name]=reset ? .8 : spec.stroke;
    this.pulses.set(name,this.s.d.time+(reset ? .40 : spec.valve ? .55 : .18));
  }

  lock(name,active,at=0) {
    const s=this.s, id=s.names.eq['lock_'+name];
    s.d.eq_active[id]=Number(active);
    s.m.eq_data[id*s.eqStride]=at;
    if(active && name in s.drives)s.d.ctrl[s.drives[name]]=at;
  }

  ray(point,direction,skip) {
    const {m,d,mj}=this.s;
    const hit=new mj.IntBuffer(1), normal=new mj.DoubleBuffer(3);
    try {
      const distance=mj.mj_ray(m,d,point,direction,[0,0,0,1,0,0],1,skip,hit,normal);
      return [distance,distance<0?-1:m.geom_bodyid[hit.GetView()[0]]];
    } finally {hit.delete();normal.delete();}
  }

  load(body,force,point) {
    if(body<=0)return;
    const [x,y,z]=sub(point,this.s.d.xipos.subarray(body*3,body*3+3)), [fx,fy,fz]=force;
    const wrench=[fx,fy,fz,y*fz-z*fy,z*fx-x*fz,x*fy-y*fx];
    const prev=this.loads.get(body);
    this.loads.set(body,prev?add(prev,wrench):wrench);
  }
  applyLoads(sign) {
    const applied=this.s.d.xfrc_applied;
    for(const [body,wrench] of this.loads) {
      for(let i=0;i<6;i++)applied[body*6+i]+=sign*wrench[i];
    }
  }

  suctionBody(port) {
    const {m,names}=this.s;
    let body=-1;
    for(const [x,y] of [[0,0],[-.0015,0],[.0015,0],[0,.0015],[0,-.0015]]) {
      const [gap,b]=this.ray(add(port,[x,y,-.0002]),[0,0,1],names.body.stage_y);
      if(gap<.00005 || gap>.00032 || (body>=0 && body!==b))return -1;
      if(!m.body_jntnum[b] || m.jnt_type[m.body_jntadr[b]]!==0)return -1;
      body=b;
    }
    return body;
  }

  aligner(pressed,sample) {
    const s=this.s, axes=['stage_x','stage_y'];
    if(pressed.stop_btn) {
      this.stop=true;
      this.hold={stage_x:s.q('stage_x'),stage_y:s.q('stage_y'),sash:s.q('sash')};
    }
    if(this.stop && s.q('release_stop')>.52 && !pressed.stop_btn) {
      this.stop=false;
      Object.assign(s.targets,this.hold,{stop_btn:0});
    }
    this.lock('stop_btn',this.stop,.0045);
    if(pressed.light_btn)this.lamp=!this.lamp;
    if(this.stop) {
      for(const [name,value] of Object.entries(this.hold)) {
        this.lock(name,true,value);
        s.targets[name]=value;
      }
    } else {
      if(pressed.window_btn) {
        const close=s.targets.sash<.321;
        s.targets.sash=close ? .642 : 0;
        for(const name of axes)s.targets[name]=close ? .15 : 0;
      }
      if(pressed.vacuum_btn)this.suction=!this.suction;
      const parked=axes.every(name=>Math.abs(s.q(name))<.0001);
      this.lock('sash',!parked,.642);
      const moving=s.q('sash')>=.6415 && (!parked || s.targets.sash>=.6415);
      for(const name of axes)this.lock(name,!moving);
    }
    if(sample) {
      const port=s.site('chuck_center');
      this.sealed=this.suction?this.suctionBody(port):-1;
      if(this.sealed>=0)this.load(this.sealed,[0,0,this.pressure*1000*Math.PI*.0015**2],port);
    }
    this.pressure+=((this.sealed>=0?-60:0)-this.pressure)*s.dt/.12;
    if(this.sealed<0 && this.pressure>-.05)this.pressure=0;
  }

  etcher(pressed) {
    const s=this.s, lid=s.q('viewport');
    if(pressed.pump_btn && (this.pump || lid<.005))this.pump=!this.pump;
    this.pressure+=((this.pump ? .8 : 101.3)-this.pressure)*s.dt/.7;
    const retracted=s.q('hood')>.388, inspection=s.q('boom')>.002;
    this.lock('hood',inspection || lid>.012,.39);
    this.lock('viewport',inspection || !retracted || this.pump || this.pressure<101,inspection?1.66:0);
    this.lock('boom',!retracted || lid<1.65);
  }

  gripLine(body,hand,inverse) {
    const s=this.s, spec=s.meta.sprays?.find(line=>line.key===body);
    this.lineGrip=null;
    if(!spec)return;
    const guide=s.site(body+'_guide');
    const length=spec.hose_m-norm(sub(guide,s.site(body+'_anchor')));
    const offset=qrot(inverse,sub(s.site(body+'_hose'),hand));
    this.lineGrip={guide,length,offset};
  }

  limitHand() {
    // Keep the kinematic grip within hose reach, even as the hand rotates.
    const d=this.s.d, {guide,length,offset}=this.lineGrip;
    const pos=Array.from(d.mocap_pos.subarray(0,3));
    const delta=sub(add(pos,qrot(d.mocap_quat,offset)),guide);
    const reach=norm(delta);
    if(reach>length)d.mocap_pos.set(sub(pos,mul(delta,1-length/reach)),0);
  }

  spray(spec) {
    const s=this.s, k=spec.key, water=k==='water', nozzle=s.names.body[k];
    const start=s.site(k+'_exit'), axis=sub(start,s.site(k+'_neck'));
    const direction=mul(axis,1/norm(axis));
    const fraction=clamp((s.q(k+'_valve')-.002)/.0033,0,1);
    const area=.68*Math.PI*(spec.orifice_mm*.0005)**2*fraction;
    const speed=water?Math.sqrt(2*spec.pressure_kPa):Math.sqrt(1.4*296.8*293*2/2.4);
    const rate=water?area*speed*1000:area*(101.3+spec.pressure_kPa)*1000*(2/2.4)**2.5/(296.8*293)*speed;
    const thrust=rate*speed, points=[];
    if(thrust>0) {
      this.load(nozzle,mul(direction,-thrust),start);
      let p=start;
      points.push(p);
      for(let n=1;n<=12;n++) {
        const length=n*.10, end=add(start,mul(direction,length));
        if(water)end[2]-=4.905*(length/speed)**2;
        const segment=sub(end,p), step=norm(segment), tangent=mul(segment,1/step);
        const [distance,body]=this.ray(p,tangent,nozzle);
        if(distance>=0 && distance<=step) {
          const hit=add(p,mul(tangent,distance));
          const momentum=water?thrust:thrust/(1+((length-step+distance)/.12)**2);
          this.load(body,mul(tangent,momentum),hit);
          points.push(hit);
          break;
        }
        points.push(end);
        p=end;
      }
    }
    this.jets[k]={points,thrust,flow:water?rate*1000:rate*60000/1.165,
                  hose:s.site(k+'_hose'),anchor:s.site(k+'_anchor')};
  }

  update() {
    const s=this.s, t=s.d.time, pressed={};
    for(const [name,deadline] of this.pulses) {
      if(t>=deadline) {
        s.targets[name]=0;
        this.pulses.delete(name);
      }
    }
    const sample=t>=this.nextSample || t<this.nextSample-.011;
    if(sample) {
      this.nextSample=t+.0099;
      this.applyLoads(-1);
      this.loads.clear();
    }
    for(const [name,spec] of Object.entries(s.meta.switches)) {
      const q=s.q(name);
      if(q>=spec.threshold && !this.down.has(name)) {
        this.down.add(name);
        pressed[name]=true;
      } else if(q<.0006)this.down.delete(name);
    }
    if(s.key==='mla')this.aligner(pressed,sample);
    if(s.key==='etcher_2')this.etcher(pressed);
    if(sample) {
      for(const spray of s.meta.sprays||[])this.spray(spray);
      this.applyLoads(1);
    }
    if(this.jets.water)this.total_ml+=this.jets.water.flow*s.dt;
  }

  state() {
    const s=this.s, out={switch_N:{}};
    for(const [k,v] of Object.entries(s.meta.switches))out.switch_N[k]=Math.max(0,s.q(k))*v.stiffness;
    if(s.key==='mla')Object.assign(out,{lamp:this.lamp,stop:this.stop,suction:this.suction,
                                         sealed:this.sealed>=0,pressure:this.pressure});
    if(s.key==='etcher_2') {
      const [x,y,z]=sub(s.site('optical_axis'),s.site('surface'));
      const offset=9*s.names.site.surface, r=s.d.site_xmat;
      out.pump=this.pump;
      out.pressure=this.pressure;
      out.scope={x,y,z:z-s.meta.microscope.working_m,angle:s.q('boom')-s.meta.microscope.angle,
                 sample_angle:Math.atan2(r[offset+3],r[offset]),open:s.q('viewport')>1.63};
    }
    if(s.meta.sprays){
      out.jets=this.jets;
      out.total_ml=this.total_ml;
      out.atLimit=s.meta.sprays.some(line=>s.d.ten_length[s.names.tendon[line.key+'_line']]>=line.hose_m-.002);
    }
    return out;
  }
}

// Same bounded heater and ambient losses as benchmarks/sim.py.
export function heatPlates(sim, temperatures) {
  sim.meta.plates.forEach((plate,i)=>{
    const target=24+80*clamp(sim.q(plate.joint),0,4.7);
    const loss=(temperatures[i]-24)*plate.loss_W_K;
    const power=clamp(loss+75*(target-temperatures[i]),0,plate.watts);
    temperatures[i]+=sim.dt*(power-loss)/plate.capacity_J_K;
  });
}

// ---------------------------------------------------------------- liquid.py
class Liquid {
  constructor(sim, spec) {
    this.sim = sim; this.density = spec.density_kg_m3; this.maxFlow = spec.max_flow_m3_s;
    this.margin = spec.stream_margin_m ?? .002; this.interval = spec.update_interval_s ?? .005;
    this.containers = spec.containers.map(c => this.container(c));
    this.reset();
  }
  container(spec, rings = 24, sectors = 64, rimSamples = 360) {
    const R = spec.inner_radius_m, z0 = spec.inner_bottom_z_m, z1 = spec.rim_z_m, c = { spec, name: spec.body, R, z0, z1, H: z1 - z0, tau: Math.sqrt(R / (1.841 * 9.81)) };
    c.body = this.sim.names.body[spec.body]; c.liquidBody = this.sim.names.body[spec.body + '_liquid'];
    const cols = [];
    for (let j = 0; j < sectors; j++) {
      const a = (j + .5) * 2 * Math.PI / sectors;
      for (let i = 0; i < rings; i++) {
        const e0 = Math.sqrt(i / rings) * R, e1 = Math.sqrt((i + 1) / rings) * R, r = Math.sqrt((e0 * e0 + e1 * e1) / 2);
        cols.push([r * Math.cos(a), r * Math.sin(a)]);
      }
    }
    c.columns = cols; c.area = Math.PI * R * R / cols.length;
    const sp = spec.spout || null; c.rim = [];
    for (let k = 0; k < rimSamples; k++) {
      const a = k * 2 * Math.PI / rimSamples, w = sp ? Math.max(Math.cos(a - (sp.azimuth_rad || 0)), 0) ** (sp.width_exponent ?? 60) : 0;
      const r = R + (sp?.extra_radius_m || 0) * w; c.rim.push([r * Math.cos(a), r * Math.sin(a), z1 - (sp?.drop_m || 0) * w]);
    }
    return c;
  }
  retained(c, up) {
    let i = 0, h = Infinity;
    c.rim.forEach((p, k) => { const v = dot(p, up); if (v < h) { h = v; i = k; } });
    const uz = up[2]; let vol = 0;
    for (const [x, y] of c.columns) {
      const s = x * up[0] + y * up[1]; let L;
      if (uz > 1e-9) L = clamp((h - s) / uz - c.z0, 0, c.H); else if (uz < -1e-9) L = clamp(c.z1 - (h - s) / uz, 0, c.H); else L = s <= h ? c.H : 0;
      vol += L;
    }
    return [vol * c.area, c.rim[i]];
  }
  reset() {
    for (const c of this.containers) { c.volume = c.spec.initial_volume_m3 || 0; c.track = []; c.accel = [0, 0, 0]; }
    this.spilled = 0; this.transferred = {}; this.elapsed = 0; this.flow = this.visibleFlow = null; this.applyMass();
  }
  applyMass() {
    const m = this.sim.m;
    for (const c of this.containers) {
      const v = Math.max(c.volume, 0), h = Math.max(v / (Math.PI * c.R * c.R), 1e-6), mass = Math.max(this.density * v, 1e-6);
      const ixx = mass * (3 * c.R * c.R + h * h) / 12, izz = mass * c.R * c.R / 2, b = c.liquidBody;
      m.body_mass[b] = mass; m.body_ipos.set([0, 0, c.z0 + h / 2], 3 * b); m.body_inertia.set([ixx, ixx, izz], 3 * b);
    }
    this.sim.setConst();
  }
  frame(c) { return [this.sim.xpos(c.body), this.sim.xmat(c.body)]; }
  up(R) { return [R[2][0], R[2][1], R[2][2]]; }            // R.T @ [0,0,1]
  world(p, R, v) { return [0, 1, 2].map(r => p[r] + R[r][0] * v[0] + R[r][1] * v[1] + R[r][2] * v[2]); }
  destination(source, point) {
    for (const o of this.containers) {
      if (o === source) continue;
      const [p, R] = this.frame(o); if (R[2][2] < .7) continue;
      const rel = sub(point, this.world(p, R, [0, 0, o.z1])), local = [0, 1, 2].map(k => R[0][k] * rel[0] + R[1][k] * rel[1] + R[2][k] * rel[2]);
      if (local[2] > 0 && Math.hypot(local[0], local[1]) < o.R - this.margin) return o;
    }
    return null;
  }
  // Free-surface normal in the container frame: gravity minus 2 x the smoothed acceleration of the liquid centre
  // (estimate of spilling by fast handling; see benchmarks/liquid.py).
  surface(c, p, R, dt) {
    const h = Math.min(Math.max(c.volume, 0) / (Math.PI * c.R * c.R), c.H), t = c.track;
    t.push(this.world(p, R, [0, 0, c.z0 + h / 2])); if (t.length > 3) t.shift();
    const raw = t.length === 3 ? [0, 1, 2].map(i => (t[2][i] - 2 * t[1][i] + t[0][i]) / (dt * dt)) : [0, 0, 0], k = 1 - Math.exp(-dt / c.tau);
    c.accel = c.accel.map((a, i) => a + (raw[i] - a) * k);
    const g = 9.81, G = 2, w = [G * c.accel[0], G * c.accel[1], Math.max(g + G * c.accel[2], .2 * g)], n = Math.hypot(...w);
    return [0, 1, 2].map(j => (R[0][j] * w[0] + R[1][j] * w[1] + R[2][j] * w[2]) / n);
  }
  update(dt) {
    this.elapsed += dt; if (this.elapsed < this.interval - 1e-12) return;
    dt = this.elapsed; this.elapsed = 0; let changed = false; this.flow = null;
    for (const c of this.containers) {
      const [p, R] = this.frame(c), up = this.surface(c, p, R, dt);
      if (c.volume <= 1e-12) continue;
      const [held, lip] = this.retained(c, up), excess = c.volume - held;
      if (excess <= 1e-12) continue;
      const flow = Math.min(excess, this.maxFlow * dt); c.volume -= flow; changed = true;
      const point = this.world(p, R, lip), target = this.destination(c, point);
      if (!target) this.spilled += flow;
      else { target.volume += flow; const k = c.name + '->' + target.name; this.transferred[k] = (this.transferred[k] || 0) + flow; }
      this.flow = { from: point, to: target ? this.world(...this.frame(target), [0, 0, target.z1]) : null,
        source: c.name, lip, receiver: target?.name, rate: flow / dt };
    }
    if (changed) this.applyMass();
    // The surface solver ejects small batches on 5 ms ticks. Average their
    // rate for the renderer only, in simulation time (also when seeking).
    const old = this.visibleFlow, f = this.flow || old;
    if (f) {
      const decay = Math.exp(-dt / .035);
      const rate = (this.flow?.rate || 0)*(1-decay) + (old?.source===f.source ? old.rate*decay : 0);
      this.visibleFlow = rate>5e-8 ? {...f,rate} : null;
    }
  }
  state() {
    return { volumes_mL: Object.fromEntries(this.containers.map(c => [c.name, c.volume * 1e6])), initial_mL: Object.fromEntries(this.containers.map(c => [c.name, (c.spec.initial_volume_m3 || 0) * 1e6])),
      capacity: Object.fromEntries(this.containers.map(c => [c.name, { R: c.R, z0: c.z0, z1: c.z1 }])), spilled_mL: this.spilled * 1e6, flow: this.visibleFlow };
  }
}

// ---------------------------------------------------------------- beam.py
class Beam {
  constructor(sim, spec) {
    this.sim = sim; this.spec = spec; const n = norm(spec.direction); this.dir = spec.direction.map(x => x / n);
    this.body = sim.names.body[spec.mirror_body];
    // The beam path is not drawn. The only visible part is the spot: a marker body (mocap) moved onto the target card.
    this.marker = spec.spot_marker ? sim.m.body_mocapid[sim.names.body[spec.spot_marker]] : -1;
    this.park = spec.spot_marker_park_m || [0, 0, -1];
  }
  show() {
    if (this.marker < 0) return false;
    const b = this.trace(), sp = this.spec;
    this.sim.d.mocap_pos.set(b.on_target ? add(b.spot, mul(sp.target_normal, sp.spot_marker_offset_m ?? 1e-4)) : this.park, 3 * this.marker);
    return true;
  }
  trace() {
    const s = this.sim, sp = this.spec, d0 = this.dir, R = s.xmat(this.body), nl = sp.normal_local;
    const n = [0, 1, 2].map(r => R[r][0] * nl[0] + R[r][1] * nl[1] + R[r][2] * nl[2]);
    const source = s.site(sp.source_site), centre = s.site(sp.mirror_site), out = { source, on_mirror: false, on_target: false };
    const cin = dot(d0, n); if (cin >= 0) return out;
    const hit = add(source, mul(d0, dot(sub(centre, source), n) / cin)); out.mirror_hit = hit;
    if (norm(sub(hit, centre)) > sp.clear_aperture_radius_m) return out;
    const r = sub(d0, mul(n, 2 * cin)); out.on_mirror = true; out.reflected = r;
    const target = s.site(sp.target_site), denom = dot(r, sp.target_normal); if (denom >= 0) return out;
    const t = dot(sub(target, hit), sp.target_normal) / denom, spot = add(hit, mul(r, t)), rel = sub(spot, target);
    const uv = [dot(rel, sp.target_u), dot(rel, sp.target_v)], half = sp.target_half_size_m, path = norm(sub(hit, source)) + t;
    Object.assign(out, { spot, spot_uv_m: uv, spot_radius_m: Math.hypot(sp.waist_radius_m, sp.divergence_half_angle_rad * path), on_target: Math.abs(uv[0]) <= half[0] && Math.abs(uv[1]) <= half[1] });
    return out;
  }
}

// ---------------------------------------------------------------- vacuum.py
class Vacuum {
  constructor(sim, spec) {
    const m = sim.m; this.sim = sim; this.spec = spec;
    const j = sim.names.jnt[spec.button_joint]; this.qadr = m.jnt_qposadr[j];
    this.act = sim.names.actuator[spec.actuator];
    const stride = m.actuator_gainprm.length / m.nu; m.actuator_gainprm[this.act * stride] = spec.holding_force_N;
    sim.gains[this.act * stride] = spec.holding_force_N;
    this.cup = sim.names.body[spec.cup_body]; this.k = m.jnt_stiffness[j]; this.preload = -this.k * m.qpos_spring[this.qadr];
    this.reset();
  }
  reset() { this.pressed = false; this.on = (this.spec.mode || 'hold_to_grip') !== 'hold_to_grip'; this.sim.d.ctrl[this.act] = this.on ? 1 : 0; }
  force() { return this.preload + this.k * this.sim.d.qpos[this.qadr]; }
  update() {
    const f = this.force();
    if (!this.pressed && f >= this.spec.engage_force_N) this.pressed = true; else if (this.pressed && f < this.spec.release_force_N) this.pressed = false;
    this.on = (this.spec.mode || 'hold_to_grip') === 'hold_to_grip' ? this.pressed : !this.pressed;
    this.sim.d.ctrl[this.act] = this.on ? 1 : 0;
  }
  state() { return { button_force_N: this.force(), suction_on: this.on, cup_contact_N: this.sim.bodyContactForce(this.cup, -1) }; }
}

// ---------------------------------------------------------------- seal.py
// Breakaway torque of a closed chamber lid: largest with the lid shut, zero past the release angle, until it is shut again.
class Seal {
  constructor(sim, spec) {
    const m = sim.m, j = sim.names.jnt[spec.joint]; this.sim = sim; this.spec = spec;
    this.qadr = m.jnt_qposadr[j]; this.dof = m.jnt_dofadr[j];
    this.reset();
  }
  reset() { this.stuck = true; this.torque = 0; }
  update() {
    const s = this.spec, q = this.sim.d.qpos[this.qadr];
    if (this.stuck && q >= s.release_rad) this.stuck = false; else if (!this.stuck && q <= s.reseal_rad) this.stuck = true;
    this.torque = this.stuck ? -s.breakaway_torque_N_m * Math.max(0, 1 - Math.max(q, 0) / s.release_rad) : 0;
    this.sim.d.qfrc_applied[this.dof] = this.torque;
  }
  state() { return { stuck: this.stuck, seal_torque_N_m: this.torque, breakaway_torque_N_m: this.spec.breakaway_torque_N_m }; }
}

// ---------------------------------------------------------------- dispense.py
class Dispenser {
  constructor(sim, spec) {
    const m = sim.m; this.sim = sim; this.spec = spec;
    this.interval = Math.max(1, Math.round(spec.update_interval_s / sim.dt)); this.h = this.interval * sim.dt; this.rho = spec.density_kg_m3;
    this.tools = {};
    for (const t of spec.tools) {
      const pads = t.pads.map(p => sim.names.jnt[p]);
      this.tools[t.name] = { spec: t, body: sim.names.body[t.body], qadr: pads.map(j => m.jnt_qposadr[j]), k: pads.map(j => m.jnt_stiffness[j]), tip: sim.names.site[t.tip_site], back: sim.names.site[t.back_site] };
    }
    this.targets = spec.targets.map(t => ({ name: t.name, site: sim.names.site[t.site], radius: t.radius_m, kind: t.kind }));
    this.markers = spec.markers.map(n => m.body_mocapid[sim.names.body[n]]);
    this.floor = sim.meta.deck_height_m; this.park = [0, 0, this.floor - .015];
    this.reset();
  }
  reset() {
    this.count = 0; this.particles = []; this.landings = []; this.spilled = 0;
    this.received = Object.fromEntries(this.targets.map(t => [t.name, 0]));
    this.st = {};
    for (const [name, t] of Object.entries(this.tools)) this.st[name] = { reservoir: t.spec.reservoir_m3, pendant: 0, flowing: false, emitted: 0, drops: 0, speed: 0, tipPrev: null, tipSpeed: 0 };
    for (const i of this.markers) this.sim.d.mocap_pos.set(this.park, 3 * i);
  }
  force(name) { const t = this.tools[name], q = this.sim.d.qpos; return t.k.reduce((s, k, i) => s + k * Math.max(0, q[t.qadr[i]]), 0) / t.k.length; }
  tip(name) { const t = this.tools[name], p = this.sim.site(t.tip), a = sub(p, this.sim.site(t.back)); return [p, mul(a, 1 / norm(a))]; }
  update() {
    if (++this.count % this.interval) return;
    const h = this.h, now = this.sim.d.time, sp = this.spec;
    for (const [name, t] of Object.entries(this.tools)) {
      const s = this.st[name], ts = t.spec, F = this.force(name), F0 = ts.threshold_force_N, [tip, axis] = this.tip(name);
      const vel = s.tipPrev ? mul(sub(tip, s.tipPrev), 1 / h) : [0, 0, 0]; s.tipPrev = tip; s.tipSpeed = norm(vel);
      if (ts.kind === 'stream') {
        const R = this.sim.xmat(t.body), ok = R[2][2] > Math.cos(sp.stream.max_tilt_deg * Math.PI / 180);
        s.flowing = F > F0 && ok && s.reservoir > 0; s.speed = 0;
        if (s.flowing) {
          const v = ts.discharge_coefficient * Math.sqrt(2 * (F - F0) / (ts.pad_area_m2 * this.rho));
          const vol = Math.min(s.reservoir, v * Math.PI * ts.orifice_diameter_m ** 2 / 4 * h);
          s.reservoir -= vol; s.emitted += vol; s.speed = v;
          this.particles.push({ p: tip, v: add(mul(axis, v), vel), vol, tool: name, kind: 'stream', t0: now });
        }
      } else {
        const k = sp.drop, ok = -axis[2] > Math.cos(k.max_tilt_deg * Math.PI / 180);
        const rate = F > F0 && ok && s.reservoir > 0 ? k.rate_m3_s_per_overdrive * (F / F0 - 1) : 0;
        s.flowing = rate > 0;
        if (rate > 0) { const dv = Math.min(s.reservoir, rate * h); s.pendant += dv; s.reservoir -= dv; }
        else if (F < k.hold_fraction * F0 && s.pendant > 0) { const dv = Math.min(s.pendant, k.suck_back_m3_s * h); s.pendant -= dv; s.reservoir += dv; }
        const shed = s.pendant > 0 && (!ok || s.tipSpeed > k.shake_speed_m_s);
        if (s.pendant >= ts.nominal_drop_m3 || shed) {
          const extra = Math.min(s.reservoir, rate * k.neck_break_s); s.reservoir -= extra;
          const vol = s.pendant + extra; s.pendant = 0; s.emitted += vol; s.drops++;
          this.particles.push({ p: tip, v: vel, vol, tool: name, kind: 'drop', t0: now, shed });
        }
      }
    }
    this.fly(h, now); this.show();
  }
  fly(h, now) {
    const alive = [];
    for (const p of this.particles) {
      if (p.t0 === now) { alive.push(p); continue; }
      const p0 = p.p, v0 = p.v, p1 = add(add(p0, mul(v0, h)), mul(G, .5 * h * h)), v1 = add(v0, mul(G, h)); let done = false;
      for (const t of this.targets) {
        const c = this.sim.site(t.site);
        if (p0[2] >= c[2] && c[2] > p1[2]) {
          const f = (p0[2] - c[2]) / (p0[2] - p1[2]), hit = add(p0, mul(sub(p1, p0), f)), off = Math.hypot(hit[0] - c[0], hit[1] - c[1]);
          if (off <= t.radius) { this.received[t.name] += p.vol; done = true; this.landings.push({ tool: p.tool, kind: p.kind, volume_m3: p.vol, position: hit, target: t.name, offset_m: off, time: now }); break; }
        }
      }
      if (!done && p1[2] <= this.floor) {
        const f = (p0[2] - this.floor) / Math.max(p0[2] - p1[2], 1e-12), hit = add(p0, mul(sub(p1, p0), clamp(f, 0, 1)));
        this.spilled += p.vol; done = true; this.landings.push({ tool: p.tool, kind: p.kind, volume_m3: p.vol, position: hit, target: null, time: now });
      }
      if (!done) { p.p = p1; p.v = v1; alive.push(p); }
    }
    this.particles = alive; if (this.landings.length > 400) this.landings = this.landings.slice(-400);
  }
  show() {
    const spots = [];
    for (const [name, s] of Object.entries(this.st)) if (s.pendant > 0) { const [tip] = this.tip(name), r = Math.cbrt(3 * s.pendant / (4 * Math.PI)); spots.push(add(tip, [0, 0, -r])); }
    const free = this.markers.length - spots.length; let flying = this.particles.slice().reverse();
    if (flying.length > free && free > 0) flying = Array.from({ length: free }, (_, i) => flying[Math.floor(i * flying.length / free)]);
    for (const p of flying.slice(0, Math.max(free, 0))) spots.push(p.p);
    this.markers.forEach((mk, i) => this.sim.d.mocap_pos.set(i < spots.length ? spots[i] : this.park, 3 * mk));
  }
  state() {
    // Presentation data separate from the 24 fixed-size MuJoCo marker
    // bodies. Keep the actual suspended volume and velocity of each parcel.
    const tips = {}, mouths = {};
    for (const [n,s] of Object.entries(this.st)) if(s.pendant>0 || s.flowing)tips[n]=this.sim.site(this.tools[n].tip);
    for (const t of this.targets) if(this.received[t.name])mouths[t.name]=this.sim.site(t.site);
    return { tips, mouths, parcels:this.particles.slice(-96),
      tools: Object.fromEntries(Object.entries(this.st).map(([n, s]) => [n, { force_N: this.force(n), threshold_N: this.tools[n].spec.threshold_force_N, flowing: s.flowing, reservoir_mL: s.reservoir * 1e6, pendant_uL: s.pendant * 1e9, drops: s.drops }])),
      received_mL: Object.fromEntries(Object.entries(this.received).map(([k, v]) => [k, v * 1e6])), spilled_mL: this.spilled * 1e6,
      landings: this.landings.slice(-8).map(l => ({ target: l.target, uL: l.volume_m3 * 1e9, offset_mm: l.offset_m == null ? null : l.offset_m * 1e3 })) };
  }
}

// The instrument hooks alone, for the robot page (robot/lab-mechanics.js).
// ---------------------------------------------------------------- thread.py
// A loose coupling nut and the threaded jacks it can be started on. Each jack has a follower (hinge + slide tied at the
// thread pitch in the model). The nut is welded to a follower once it has been turned clockwise at the first thread,
// close enough to straight; turned back to the first thread, the weld is opened again. No force is applied here.
class Threads {
  constructor(sim, spec) {
    const m = sim.m; this.sim = sim; this.spec = spec; this.name = spec.name || spec.nut; this.nut = sim.names.body[spec.nut];
    this.followers = spec.followers.map(f => ({ name: f.name, body: sim.names.body[f.body], weld: sim.names.eq[f.weld], qadr: m.jnt_qposadr[sim.names.jnt[f.joint]],
      phase: f.start_phase_rad ?? null, hold: f.hold_tendon != null ? sim.names.tendon[f.hold_tendon] : null }));
    this.gap = spec.weld_gap_m ?? 2e-5; this.hold = spec.body_hold_N_m || null; this.seatAngle = spec.seat_angle_rad ?? 0;
    this.reset();
  }
  reset() {
    this.engaged = null; this.crossed = null; this.turned = 0; this.at = null; this.lastTwist = null; this.tilt = 0;
    for (const f of this.followers) { this.sim.d.eq_active[f.weld] = 0; if (f.hold != null) this.sim.m.tendon_frictionloss[f.hold] = 0; }
  }
  // Nut relative to a follower: [axial, radial] offset of the nut's front (m), tilt (rad), twist about the axis (rad).
  relative(f) {
    const s = this.sim, Rf = s.xmat(f.body), Rn = s.xmat(this.nut), dp = sub(s.xpos(this.nut), s.xpos(f.body));
    const rel = [0, 1, 2].map(j => Rf[0][j] * dp[0] + Rf[1][j] * dp[1] + Rf[2][j] * dp[2]);
    const R = (i, j) => Rf[0][i] * Rn[0][j] + Rf[1][i] * Rn[1][j] + Rf[2][i] * Rn[2][j];
    return [rel[1], Math.hypot(rel[0], rel[2]), Math.acos(clamp(R(1, 1), -1, 1)), Math.atan2(R(0, 2), R(0, 0))];
  }
  update() {
    const s = this.sim, d = s.d, m = s.m, sp = this.spec, TAU = 2 * Math.PI, mod = (a, n) => ((a % n) + n) % n;
    if (this.engaged) {
      const f = this.engaged, q = d.qpos[f.qadr];
      if (q < sp.release_rad) {
        d.eq_active[f.weld] = 0; this.engaged = null; this.at = null; this.turned = 0; this.lastTwist = null;
        if (f.hold != null) m.tendon_frictionloss[f.hold] = 0;
      } else if (f.hold != null && this.hold) m.tendon_frictionloss[f.hold] = q >= this.seatAngle - .02 ? this.hold[1] : this.hold[0];
      return;
    }
    let near = null;
    for (const f of this.followers) {
      const [axial, radial, tilt, twist] = this.relative(f);
      if (Math.abs(axial) <= sp.capture_axial_m && radial <= sp.capture_radial_m && tilt <= sp.cross_tilt_rad) { near = [f, tilt, twist]; break; }
    }
    if (!near) { this.at = null; this.turned = 0; this.lastTwist = null; return; }
    let [f, tilt, twist] = near; this.tilt = tilt;
    if (this.at !== f) { this.at = f; this.turned = 0; this.lastTwist = twist; }
    const step = mod(twist - this.lastTwist + Math.PI, TAU) - Math.PI, before = this.lastTwist; this.lastTwist = twist;
    this.turned = Math.max(0, this.turned + step);
    if (f.phase == null) { if (this.turned < sp.start_turn_rad) return; }
    else {
      // The thread starts meet where the nut's angle passes the follower's start angle, going forward.
      const gap = mod(f.phase - before, TAU);
      if (!(step > 0 && gap <= step && this.turned >= sp.start_turn_rad)) return;
      twist = before + gap;
    }
    if (tilt > sp.max_tilt_rad) { this.crossed = f.name; this.turned = 0; return; }
    const o = f.weld * s.eqStride, e = m.eq_data;
    e[o] = e[o + 1] = e[o + 2] = 0; e[o + 3] = 0; e[o + 4] = -this.gap; e[o + 5] = 0;
    e[o + 6] = Math.cos(twist / 2); e[o + 7] = 0; e[o + 8] = Math.sin(twist / 2); e[o + 9] = 0; e[o + 10] = 1;
    d.eq_active[f.weld] = 1; this.engaged = f; this.turned = 0;
  }
  state() {
    const f = this.engaged;
    return { engaged: f ? f.name : null, at_thread_start: this.at ? this.at.name : null, crossed: this.crossed, turns: f ? this.sim.d.qpos[f.qadr] / (2 * Math.PI) : 0 };
  }
}

// Several independent thread sets in one instrument (a loose screw and a coupling nut).
class ThreadSets {
  constructor(sim, specs) { this.sets = {}; for (const spec of specs) { const t = new Threads(sim, spec); this.sets[t.name] = t; } }
  reset() { for (const t of Object.values(this.sets)) t.reset(); }
  update() { for (const t of Object.values(this.sets)) t.update(); }
  state() { return Object.fromEntries(Object.entries(this.sets).map(([n, t]) => [n, t.state()])); }
}

export { Liquid, Beam, Vacuum, Seal, Dispenser, Threads, ThreadSets };
