// Score actual MuJoCo outcomes, including invalid attempts and alternate solutions.
import assert from 'node:assert/strict';
import {bench} from '../optics/tasks/run.mjs';
import {tasks} from '../optics/tasks/catalog.mjs';
import {Fixture} from '../optics/tasks/fixture.mjs';

const catalog=tasks(11),find=id=>catalog.find(t=>t.id===id);
assert.equal(catalog.length,100);
assert.equal(new Set(catalog.map(t=>t.id)).size,catalog.length);
for(const t of catalog){
  assert(t.goal&&t.checks.length&&t.demo.every(a=>a.say),t.id);
}
const manual=await bench('montana');
const start=id=>new Fixture(manual,find(id));
let e=start('mt.fragile');
assert.equal(e.step({q:{'meter_pick.flip':90}}).status,'failed');
assert.throws(()=>e.step({q:{'nd1.rotate':240}}),/ended/);
assert(e.report.peak>e.episode.task.limit&&e.report.score===0);

e=start('mt.fragile');
const {demo}=e.episode.task;
for(const a of [demo[0],demo[2],demo[3],demo[4],demo[1]]){
  // A good spectrum taken *before* the meter check can't be banked.
  assert.equal(e.step(a).status,'active');
}
assert(e.report.checks[0].pass&&!e.report.checks[1].pass);
for(const a of demo.slice(2))e.step(a);
assert.equal(e.report.status,'success');
assert(e.report.records.at(-1).spectrum.plSNR>0);

e=start('mt.peak');
assert.throws(()=>e.step({settings:{'cryo.sample':{yield:1}}}),/fixed/);
assert.throws(()=>e.step({q:{'c2.tilt':0}}),/named/);
assert.throws(()=>e.step({reset:0}),/preset/);
assert.throws(()=>e.step({q:null}),/Invalid/);
assert(e.result.signals['spec.ccd'].plPower<87e-6);

// A different but optically equivalent HWP orientation must pass.
e=start('mt.linear-angle');
const angle=e.episode.task.demo[0].q['pump_pol.rotate']+90;
assert.equal(e.step({q:{'pump_pol.rotate':angle}}).status,'success');

e=start('mt.move-iris');
assert.throws(()=>e.step({q:{'entry.clamp':90}}),/driver/);
assert.throws(()=>e.step({q:{'entry.slot':0}}),/fork bolt/i);

e=start('mt.kit-build');
e.step({q:{'drawer.pull':180}});
assert.equal(e.step({assembly:{op:'pick',part:'kit_holder'}}).status,'failed');
e=start('mt.kit-foot');
e.step({q:{'drawer.pull':180}});
e.step({assembly:{op:'pick',part:'kit_washer'}});
assert.throws(()=>e.step({assembly:{op:'place',part:'kit_washer',tap:300}}));
assert.equal(e.state.assembly.mounted.length,0);
e=start('mt.kit-remount');
assert(e.state.assembly.mounted.length===6&&e.state.assembly.tap!==300);
assert(!e.report.checks.every(c=>c.pass));
assert(!(e.result.signals['spec.ccd']?.plPower>85e-6));

e=start('mt.card');
const a=e.episode.task.demo[0];
e.step(a);
const before=e.result.signals['vrc2.optic'].uv;
assert(Math.hypot(...before)>.04);
e.step({...a,card:{...a.card,uv:before.map(v=>-v)}});
assert(Math.hypot(...e.result.signals['vrc2.optic'].uv)<.01);
e.step({capture:'vrc2.optic'});
assert(!e.report.checks[0].pass,'Shifting the card onto a stray beam is not steering');

manual.lab.d.delete();manual.lab.m.delete();
console.log('Damage, acquisition order, independent solutions, locks, assembly and reference card checks passed.');
