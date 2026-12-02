// node tests/afm-force.mjs [yam7-sharpa|yam7-wuji] from the site root.
// Test poses exercise the real browser solver and Pyodide grader. No policy.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {loadPyodide} from '../vendor/pyodide/pyodide.mjs';
import loadMuJoCo from '../vendor/mujoco/mujoco.js';
import {ArmPhysics} from '../robot-physics.js';
import {workflows} from '../stand-panel.js';
import {loadChallenges} from '../robot-challenges.js';

// The vendored Pyodide loader expects CommonJS globals on Node.
globalThis.require=createRequire(import.meta.url);
globalThis.__dirname=process.cwd()+'/vendor/pyodide/';
const mj=await loadMuJoCo(),py=await loadPyodide({indexURL:globalThis.__dirname});
const read=url=>readFileSync(url.split('?')[0],'utf8');
const profile=process.argv[2]||'yam7-sharpa';
const item=JSON.parse(read('catalog.json')).instruments.find(x=>x.id==='afm');
const setup=JSON.parse(read('robotics/workcells/stands.json'))[profile];
const specs=workflows(setup,profile,item);
const spec=name=>specs.find(t=>t.workflow==='afm.'+name);
const xml=read('robotics/workcells/models/'+spec('place').model+'.xml');
const sim=new ArmPhysics(mj,'afm',xml,JSON.parse(read('assets/afm/metadata.json')));
sim.challenge=await loadChallenges(sim,py,read,()=>{});
const {m,d}=sim;

function impact(joint,depth=.002){
  const q=sim.joints[joint].qposadr[0],b=sim.bodies.left_wrist_camera.id;
  for(let j=0;j<3;j++){
    const k=9*b+3*j;
    d.qpos[q+j]=d.xpos[3*b+j]+.034*d.xmat[k]+depth*d.xmat[k+2];
  }
  d.qpos.set(d.xquat.subarray(4*b,4*b+4),q+3);
  mj.mj_forward(m,d);
  sim.tick(false);
}

sim.start({...spec('place'),force_only:false,seconds:540});
impact('chip_free');
assert.equal(sim.failure,'unexpected_contact');

sim.start(spec('place'));
const opened=d.qpos.slice();
d.time=2000;
impact('chip_free');
const peak=sim.tactile.observe('left').peak_N;
assert(peak>0&&peak<35&&sim.stats.peak_penetration_m>.001);
sim.tactile.beginMove();
sim.tick(false);
assert(!sim.done&&sim.stats.steps===40&&sim.stats.arms.left.peak_force_N>=peak);
sim.start(spec('place'));
impact('chip_free',.0002);
assert(!sim.done&&sim.instrument.metrics.incidents.chip_face_touched);

sim.start(spec('place'));
impact('tool_free');
assert(sim.done&&d.time===sim.opt.timestep);
assert.equal(sim.failure,'excess_force');
assert.equal(sim.instrument.failure,'excess_force');
assert(sim.stats.peak_force_N>35);
assert.equal(sim.stats.peak_force_N,sim.tactile.observe('left').peak_N);

sim.start(spec('place'));
assert.equal(sim.stats.peak_force_N,0);
d.qpos.set([.65,-.4,-.01],sim.joints.chip_free.qposadr[0]);
sim.tick(false);
assert(!sim.done&&sim.instrument.metrics.incidents.chip_fell_off_bench);

for(const name of ['cycle','full']){
  sim.start(spec(name));
  const closed=d.qpos.slice();
  for(const [pose,ticks] of [[opened,1],[closed,15]]){
    d.qpos.set(pose);d.qvel.fill(0);sim.lockPrev={};
    mj.mj_forward(m,d);
    for(let k=0;k<ticks;k++)sim.tick(false);
  }
  assert(!sim.failure&&!sim.robots.some(r=>r.engaged));
  assert(sim.instrument.events.some(e=>e.event==='drawer_out'));
  assert.equal(sim.success,name==='cycle');
}
console.log(profile,'Cypher force, timing and goal checks passed');
