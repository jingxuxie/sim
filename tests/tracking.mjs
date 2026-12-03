// node tests/tracking.mjs [stand profile] from the site root.
// Measure free motion of both sides at every MuJoCo step, including
// reversals. The IK here is the viewer's manual jog, not an agent tool.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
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
const item=JSON.parse(read('catalog.json')).instruments.find(x=>x.id==='afm');
const setups=JSON.parse(read('robotics/workcells/stands.json'));
async function check(profile){
  const spec=workflows(setups[profile],profile,item).find(x=>x.workflow==='afm.access');
  const path='robotics/workcells/models/'+spec.model+'.xml';
  const xml=spec.compressed?gunzipSync(readFileSync(path+'.gz')).toString():read(path);
  const sim=new ArmPhysics(mj,'afm',xml,JSON.parse(read(item.metadata)));
  sim.challenge=await loadChallenges(sim,py,read,()=>{});
  const measured=sim.checkNikonContacts.bind(sim);
  // Two axes for the models that showed substantial sideways overshoot.
  const moves=['hand','Z'];
  if(['bridge-yam','bridge-rm75'].includes(profile))moves.push('X');
  for(const move of moves){
    sim.start(spec);
    const jaws=move==='hand'&&sim.robots[0].parallel;
    const distance=jaws?5:move==='X'?25:10;
    const tol=jaws?0.006:move==='hand'?0.07:0.12;
    const factor=move==='hand'&&!jaws?180/Math.PI:1000;
    const axes=sim.robots.map(r=>{
      const index=move==='Z'?2:0;
      const finger=jaws?r.dof:r.arm.findIndex(j=>/_(index_MCP_FE|finger2_joint1)$/.test(j.name));
      if(move==='hand')assert(finger>=0);
      const value=()=>factor*(move==='hand'?sim.d.qpos[r.arm[finger].q]:sim.d.site_xpos[r.tcp+index]);
      const home=value();
      const target=sign=>{
        const q=move==='hand'?r.home.slice():jog(sim,index,(sign===1?1:-2)*distance/factor,r.side);
        if(move==='hand')q[finger]+=sign===1?distance/factor:jaws?-distance/factor:0;
        sim.setTarget(q,r.side);
        return move==='hand'?factor*q[finger]:home+sign*distance;
      };
      return {value,target,side:r.side};
    });
    for(const sign of [1,-1]){
      for(const a of axes){a.goal=a.target(sign);a.over=0;}
      sim.checkNikonContacts=()=>{
        measured();
        for(const a of axes)a.over=Math.max(a.over,sign*(a.value()-a.goal));
      };
      sim.step({},2);
      sim.checkNikonContacts=measured;
      assert(!sim.failure&&sim.stats.peak_force_N===0,'Expected contact-free motion');
      for(const a of axes){
        const end=Math.abs(a.value()-a.goal);
        const label=[profile,a.side,move,sign>0?'out':'back'].join(' ');
        console.log(label,'overshoot',a.over.toFixed(5),'error at 2 s',end.toFixed(5));
        assert(a.over<tol&&end<tol,label);
      }
    }
  }
  sim.dispose();
}
await check(process.argv[2]||'yam7-sharpa');
