// node tasks/run.mjs [--list] [--seed=11] [--trace] [task.id|setup]
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {resolve as join} from 'node:path';
import {pathToFileURL} from 'node:url';
import load from '../../vendor/mujoco/mujoco.js';
import {Manual} from '../manual.mjs?v=7';
import {Mechanics} from '../mechanics.mjs?v=7';
import {Fixture} from './fixture.mjs?v=7';

export async function bench(setup,dir){
 const read=ext=>{
  const f=setup+'.'+ext+'.gz';
  return gunzipSync(readFileSync(dir?join(dir,f):new URL('../data/'+f,import.meta.url))).toString();
 };
 const spec=JSON.parse(read('json'));
 return new Manual(new Mechanics(await load({}),read('xml'),spec));
}

async function run(args){
 const option=(name,fallback)=>args.find(a=>a.startsWith('--'+name+'='))?.split('=')[1]??fallback;
 const module=option('module','catalog');
 const {tasks}=await import('./'+module+'.mjs');
 const pick=args.filter(a=>!a.startsWith('--'));
 const list=tasks(+option('seed',0)).filter(t=>!pick.length||pick.some(k=>[t.setup,t.id,t.group].includes(k)));
 if(!list.length)throw Error('No matching tasks. Use --list.');
 if(args.includes('--list')){
   for(const t of list)console.log(t.id,t.title);
   return;
 }
 const verbose=args.includes('--trace');
 let failures=0;
 for(const setup of new Set(list.map(t=>t.setup))){
   const manual=await bench(setup,option('dir'));
   for(const task of list.filter(t=>t.setup===setup)){
    let i=-1;
    try{
      const f=new Fixture(manual,task);
      if(f.report.status!=='active')throw Error('Initial status: '+f.report.status);
      if(verbose)console.log(task.id,task.goal,JSON.stringify(f.report));
      for(const action of task.demo){
        ++i;
        const r=f.step(action);
        if(verbose)console.log(i+1,action.say,JSON.stringify(r));
        if(r.status==='failed')throw Error(r.failure);
        if(r.status==='success')break;
      }
      if(f.report.status!=='success')throw Error(f.report.checks.filter(c=>!c.pass).map(c=>c.label+' ['+c.read+']').join('; '));
      if(i<task.demo.length-1)console.log(task.id+' early success '+(i+1)+'/'+task.demo.length);
    }catch(e){
      ++failures;
      console.error(task.id,i<0?'start':'step '+(i+1),e.message);
    }
   }
   manual.lab.d.delete();manual.lab.m.delete();
 }
 console.log(list.length-failures+'/'+list.length+' demos passed; seed '+option('seed',0));
 if(failures)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 await run(process.argv.slice(2));
