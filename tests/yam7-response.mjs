// From the site root: node tests/yam7-response.mjs [yam7-sharpa|yam7-wuji|yam7]
// Check actual encoder and tool-center travel in the live MuJoCo solver.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {loadPyodide} from '../vendor/pyodide/pyodide.mjs';
import loadMuJoCo from '../vendor/mujoco/mujoco.js';
import {ArmPhysics} from '../robot-physics.js';
import {jog} from '../robot-ik.js';
import {workflows} from '../stand-panel.js';
import {loadChallenges} from '../robot-challenges.js';

globalThis.require=createRequire(import.meta.url);
globalThis.__dirname=process.cwd()+'/vendor/pyodide/';
const mj=await loadMuJoCo(),py=await loadPyodide({indexURL:globalThis.__dirname});
const read=url=>readFileSync(url.split('?')[0],'utf8');
const profile=process.argv[2]||'yam7-sharpa';
const item=JSON.parse(read('catalog.json')).instruments.find(x=>x.id==='afm');
const setup=JSON.parse(read('robotics/workcells/stands.json'))[profile];
const spec=workflows(setup,profile,item).find(x=>x.workflow==='afm.access');
const xml=read('robotics/workcells/models/'+spec.model+'.xml');
const sim=new ArmPhysics(mj,'afm',xml,JSON.parse(read(item.metadata)));
sim.challenge=await loadChallenges(sim,py,read,()=>{});
const degrees=180/Math.PI;
function freeMove(){
  assert(!sim.done&&!sim.failure,sim.failure);
  assert.equal(sim.stats.peak_force_N,0,'Move must stay clear of all contacts');
}

for(const [axis,distance] of [['J1',10],['Z',10],['X',25]])for(const sign of [1,-1]){
  sim.start(spec);
  const measurements=sim.robots.map(r=>{
    const index=axis==='Z'?2:0;
    const value=axis==='J1'?()=>sim.d.qpos[r.arm[0].q]*degrees:()=>sim.d.site_xpos[r.tcp+index]*1000;
    const start=value();
    const q=axis==='J1'?r.home.slice():jog(sim,index,sign*distance/1000,r.side);
    if(axis==='J1')q[0]+=sign*distance/degrees;
    if(axis==='Z'&&sign===1&&r.side==='right')console.log('Right +Z target (rad)',JSON.stringify(q.slice(0,7)));
    sim.setTarget(q,r.side);
    return {side:r.side,travel:()=>sign*(value()-start),peak:0};
  });
  for(let n=1;n<=110;n++){
    sim.tick(false);
    freeMove();
    for(const r of measurements){
      const x=r.travel();
      r.peak=Math.max(r.peak,x);
      if(x>=distance*.9)r.rise_ms??=20*n;
      if(Math.abs(x-distance)>distance*.02)r.last_error_ms=20*n;
    }
  }
  for(const r of measurements){
    const label=[profile,r.side,axis,sign*distance].join(' ');
    console.log(label,'peak',r.peak,'90% at',r.rise_ms,'ms, settled by',r.last_error_ms+20,'ms');
    assert(r.peak<distance*1.02&&r.last_error_ms<1400&&r.rise_ms<=1000,label);
  }
}

// Reverse a coordinated move without stopping, then reset mid-motion.
sim.start(spec);
const r=sim.forSide('right'),q=r.home.slice(),h=sim.opt.timestep;
q[0]+=.16;q[1]+=.08;
sim.setTarget(q,r.side);
for(let n=0;n<6;n++)sim.tick(false);
const before=r.setpoint[0];
assert(Math.abs(before-r.home[0]-2*(r.setpoint[1]-r.home[1]))<1e-8);
sim.step({},h);
const current=r.setpoint[0],speed=(current-before)/h;
assert(speed>.05&&speed<1);
q[0]-=.32;q[1]-=.16;
sim.setTarget(q,r.side);
sim.step({},h);
assert(Math.abs((r.setpoint[0]-current)/h-speed)<.02,'Velocity jumped on reversal');
for(let n=0;n<26;n++)sim.tick(false);
assert(r.setpoint[0]<r.home[0]);
freeMove();
sim.start(spec);
for(let n=0;n<10;n++)sim.tick(false);
assert.deepEqual(r.setpoint.slice(0,r.n),r.home);
freeMove();
