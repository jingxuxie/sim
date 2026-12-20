// Physics worker: MuJoCo WebAssembly runs here, off the page's rendering thread.
import loadMuJoCo from '../vendor/mujoco/mujoco.js';
import { Lab } from './lab.js?v=20';

let mj, lab = null, paused = false, run = null, lastTick = 0, lastPost = 0, simSpent = 0, speed = 1;
const post = (type, data = {}, transfer = []) => postMessage({ type, ...data }, transfer);
const fetchText = async url => { const r = await fetch(url); if (!r.ok) throw Error(`Could not load ${url}: HTTP ${r.status}`); return r.text(); };

function drift(state) {
  // Largest body-position difference from the native run at the same simulated time.
  const ref = run.native_poses; if (!ref?.length) return null;
  while (run.ref < ref.length - 1 && ref[run.ref + 1][0] <= state.time + 1e-6) run.ref++;
  const [t, xs] = ref[run.ref]; if (Math.abs(t - state.time) > .011) return null;
  let worst = 0; for (let i = 0; i < xs.length; i++) worst = Math.max(worst, Math.abs(xs[i] - state.xpos[i + 3]));
  return worst;
}
function publish(extra = {}) {
  const s = lab.state();
  if (run) {
    const dr = drift(s); if (dr != null) { run.drift = dr; run.maxDrift = Math.max(run.maxDrift, dr); }
    s.run = { task: run.task, step: run.k, steps: run.actions.length, drift_m: run.drift, max_drift_m: run.maxDrift, done: run.k >= run.actions.length, native: run.native };
  }
  s.paused = paused; s.speed = speed; Object.assign(s, extra);
  post('state', { state: s, reply: extra.reply }, [s.xpos.buffer, s.xquat.buffer]); lastPost = performance.now(); simSpent = 0;
}
function tick() {
  try {
    if (lab && !paused) {
      const now = performance.now(), due = Math.min(6, Math.floor((now - lastTick) / 20)), start = now;
      let done = 0;
      for (let i = 0; i < due; i++) {
        if (run) {
          if (run.k >= run.actions.length) { paused = true; break; }
          lab.command(run.actions[run.k]); lab.step(.02); run.k++;
          if (run.k >= run.actions.length) { paused = true; done++; break; }
        } else lab.step(.02);
        done++;
        if (performance.now() - start > 28) break;
      }
      if (due) { lastTick = due > done ? performance.now() : lastTick + due * 20; }
      simSpent += done * 20;
      const elapsed = performance.now() - lastPost;
      // A finished run won't enter this branch again. Never throttle its
      // final state, even if the last display update was only one tick ago.
      if (paused || elapsed > 33) {
        if (elapsed > 0) speed = .8 * speed + .2 * simSpent / elapsed;
        publish();
      }
    } else lastTick = performance.now();
  } catch (e) { paused = true; post('error', { message: e.message }); }
  setTimeout(tick, lab && !paused ? 8 : 50);
}
tick();

let queue = Promise.resolve();
self.onmessage = ({ data: { op, id, ...p } }) => { queue = queue.then(() => handle(op, id, p)); };
async function handle(op, id, p) {
  try {
    switch (op) {
      case 'load': {
        post('status', { message: 'Starting MuJoCo WebAssembly…' });
        const base = new URL(`./assets/${p.key}/`, import.meta.url);
        const [xml, meta] = await Promise.all([fetchText(new URL('physics.xml?v=20', base)), fetchText(new URL('meta.json?v=20', base)).then(JSON.parse),
          mj || loadMuJoCo().then(module=>{mj=module;})]);
        lab?.dispose(); lab = new Lab(mj, xml, meta); run = null; paused = !!p.paused; lastTick = performance.now();
        publish();
        post('loaded', { reply: id, key: p.key, info: { bodies: lab.names.bodys, mocap: Array.from(lab.m.body_mocapid), drives: lab.drives, ranges: driveRanges(), cameras: lab.names.cams, rest: lab.rest, meta: lab.meta } });
        break;
      }
      case 'contacts': post('contacts',{reply:id,shapes:contactShapes()}); break;
      case 'press':
        run=null;
        lab.station.press(p.name);
        paused=false;
        publish({reply:id});
        break;
      case 'command': if (run) { run = null; } lab.command(p.action); paused = false; publish({ reply: id }); break;
      case 'pause':
        paused = p.value ?? !paused;
        if(!paused && run && run.k >= run.actions.length)run=null;
        lastTick = performance.now(); publish({ reply: id }); break;
      case 'reset': run = null; lab.reset(); paused = !!p.paused; lastTick = performance.now(); publish({ reply: id }); break;
      case 'baseline': {
        const path = `./assets/${lab.key}/tasks/${p.task}.json` + (lab.meta.gzip?'.gz':'');
        const response=await fetch(new URL(path+'?v=20',import.meta.url));
        if (!response.ok) throw Error('Could not load the task: HTTP '+response.status);
        const rec=await (lab.meta.gzip ? new Response(response.body.pipeThrough(new DecompressionStream('gzip'))) : response).json();
        lab.applyInit(rec.init); run = { task: p.task, actions: rec.actions, k: 0, native: rec.native, native_poses: rec.native_poses, ref: 0, drift: 0, maxDrift: 0 };
        paused = !!p.paused; lastTick = performance.now(); publish({ reply: id }); break;
      }
      case 'stepFast': {
        // Deterministic stepping for automated checks: run n ticks without the wall clock.
        const t0 = performance.now(); let n = p.ticks ?? 50;
        while (n-- > 0) { if (run) { if (run.k >= run.actions.length) break; lab.command(run.actions[run.k]); lab.step(.02); run.k++; const s = { time: lab.d.time, xpos: lab.d.xpos }; const dr = drift(s); if (dr != null) { run.drift = dr; run.maxDrift = Math.max(run.maxDrift, dr); } } else lab.step(.02); }
        paused = true; publish({ reply: id, wall_ms: performance.now() - t0 }); break;
      }
    }
  } catch (e) { post('error', { reply: id, message: e.message }); }
}
// These ten workbenches all use primitive contacts. Use the compiled
// orientations, including zaxis, euler and fromto, and include pads
// whose contacts are defined by an explicit pair instead of a bitmask.
function contactShapes(){
  const m=lab.m,types=['plane','hfield','sphere','capsule','ellipsoid','cylinder','box'];
  const paired=new Set([...m.pair_geom1,...m.pair_geom2]),shapes=[];
  for(let i=0;i<m.ngeom;i++){
    if(!(m.geom_contype[i]||m.geom_conaffinity[i]||paired.has(i)))continue;
    shapes.push({name:lab.names.geoms[i],body:m.geom_bodyid[i],type:types[m.geom_type[i]],
      size:m.geom_size.slice(3*i,3*i+3),pos:m.geom_pos.slice(3*i,3*i+3),
      quat:m.geom_quat.slice(4*i,4*i+4)});
  }
  return shapes;
}
function driveRanges() {
  const m = lab.m, out = {};
  for (const [name, i] of Object.entries(lab.drives)) {
    const j = lab.names.jnt[name];
    out[name] = m.actuator_ctrllimited[i] ? [m.actuator_ctrlrange[2 * i], m.actuator_ctrlrange[2 * i + 1]] : m.jnt_limited[j] ? [m.jnt_range[2 * j], m.jnt_range[2 * j + 1]] : [-3.14, 3.14];
    out[name].push(m.jnt_type[j]);
  }
  return out;
}
