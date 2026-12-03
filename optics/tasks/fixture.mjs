import {trace} from '../trace.mjs?v=7';
import {Episode,resolve,settingsMerge} from './episode.mjs?v=7';

// Same initialization and fixture actions in the WASM CLI and browser worker.
// No neutral-pose replacement of endpoints: the optical solver sees the
// joint and body poses after every action.
export function settle(manual,a){
 const err=manual.apply(a);
 if(err)throw Error(err);
 for(let i=0;manual.turns.size||manual.assembly?.moving;i++){
   if(i>400)throw Error('Mechanism did not settle');
   const err=manual.apply({dt:.05});
   if(err)throw Error(err);
 }
}
export function prepare(manual,preset,start){
 const spec=manual.lab.spec;
 manual.apply({reset:preset});
 const settings=structuredClone(spec.presets[preset].settings);
 const reference=trace(spec,{...manual.observe(),settings}).segments;
 for(const edit of start){
  const a=resolve(edit,reference);
  if(a.settings)settingsMerge(settings,a.settings);
  else settle(manual,a);
 }
 return {settings,reference};
}

export class Fixture {
 constructor(manual,task){
  this.manual=manual;this.spec=manual.lab.spec;
  if(task.setup!==this.spec.id)throw Error('Wrong optical table for '+task.id);
  this.episode=new Episode(this.spec,task);
  const {settings,reference}=prepare(manual,task.preset??0,task.start);
  this.settings=settings;this.episode.reference=reference;
  this.observe();
 }
 observe(a){
  this.state={...this.manual.observe(),settings:this.settings};
  this.result=trace(this.spec,this.state);
  this.report=this.episode.assess(this.state,this.result,a);
  return this.report;
 }
 step(action){
  const a=resolve(action,this.episode.reference,this.episode.records);
  this.episode.validate(a);
  if(a.settings)settingsMerge(this.settings,a.settings);
  else if(!a.capture)settle(this.manual,a);
  return this.observe(a);
 }
}
