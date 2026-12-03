// Native Python drives its own MuJoCo model. This process shares only the
// task catalog, validation, optical solver and scoring with the web viewer.
import {createInterface} from 'node:readline';
import {tasks} from './catalog.mjs';
import {Episode,resolve} from './episode.mjs';
import {trace} from '../trace.mjs';

let episode;
function run({op,id,seed,spec,state,action}){
 if(op==='list')return tasks(seed).map(({id,setup,title,group})=>({id,setup,title,group}));
 if(op==='task'){
  const t=tasks(seed).find(t=>t.id===id);
  if(!t)throw Error('Unknown optical task: '+id);
  return t;
 }
 if(op==='reset'){
  const task=tasks(seed).find(t=>t.id===id);
  if(task.setup!==spec.id)throw Error('Task requires '+task.setup);
  episode=new Episode(spec,task);
  episode.reference=trace(spec,state).segments;
  return task.start.map(a=>resolve(a,episode.reference));
 }
 if(op==='action'){
  const a=resolve(action,episode.reference,episode.records);
  episode.validate(a);
  return a;
 }
 if(op==='controls'){
  const {spec,task,allow,reference}=episode;
  const joints=spec.joints.filter(j=>!j.hidden&&(!task.knobs||task.knobs.includes(j.id)))
   .map(({id,title,kind,lo,hi,lock,socket})=>[id,{title,kind,lo,hi,lock,socket}]);
  return {joints:Object.fromEntries(joints),settings:allow,tools:!!task.tools,
   parts:Object.fromEntries(spec.components.map(c=>[c.id,c.title])),
   paths:[...new Set(reference.filter(s=>s.to).map(s=>s.from+'>'+s.to))]};
 }
 if(op==='score'){
  const result=trace(episode.spec,state);
  return {report:episode.assess(state,result,action),signals:result.signals};
 }
 throw Error('Unknown benchmark request');
}

for await(const line of createInterface({input:process.stdin})){
 try{console.log(JSON.stringify(run(JSON.parse(line))));}
 catch(e){console.log(JSON.stringify({error:e.message}));}
}
