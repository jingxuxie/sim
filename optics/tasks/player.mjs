import {Episode,resolve} from './episode.mjs?v=7';
import {levels,tasks} from './catalog.mjs?v=7';
import {drawCamera,spectrumBins} from '../readout.mjs?v=7';

const $=id=>document.getElementById(id);
const text=(el,v)=>{if(el.textContent!==v)el.textContent=v;};
const short=n=>Number((n||0).toPrecision(4)).toString();
const color=s=>s==='success'?'pass':s==='failed'?'fail':'';

function save(blob,filename){
 const a=document.createElement('a');
 a.download=filename;a.href=URL.createObjectURL(blob);a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

// Reconstruct a captured frame or spectrum from the recorded rays,
// so later steering, filtering and refocusing cannot change the file.
function exportReading(li,entry,name){
 if(!entry.spectrum&&entry.id!=='flir.optic')return;
 const button=document.createElement('button');
 if(entry.spectrum){
   button.textContent='Save spectrum';
   button.onclick=()=>{
     const {center,span,other,pl,observed}=spectrumBins(entry);
     const rows=['wavelength_nm,pl_mW,other_mW,observed_mW'];
     for(let i=0;i<pl.length;i++)
       rows.push([center+span*((i+.5)/pl.length-.5),pl[i],other[i],observed[i]].join(','));
     save(new Blob([rows.join('\n')],{type:'text/csv'}),name+'.csv');
   };
 }else{
   button.textContent='Save image';
   button.onclick=()=>{
     const canvas=document.createElement('canvas');
     drawCamera(canvas,entry);
     canvas.toBlob(blob=>save(blob,name+'.png'));
   };
 }
 li.append(button);
}

// Controls, optical measurements and scoring stay live throughout playback.
// Wait for the last worker response, including the end of a driven turn,
// before recording a reading or sending the next action.
export function player(spec,api,id,seed,autoplay){
 let exercise,attempt,report,ready=false,playing=false,stepping=false,assisted=false,
     manual=false,cursor=0,timeout=0,caption='',checkRows=[],lastRecord;
 $('freeplay').hidden=true;
 const strip=$('challenge'),menu=$('challenge-menu');
 strip.hidden=menu.hidden=false;
 strip.innerHTML=`
  <div class="cue"><div><button id="rubric" title="Show goal and checkpoints"></button>
    <span id="run-mode"></span><b id="cue-part"></b><output id="cue-value"></output></div>
    <p id="cue" aria-live="polite"></p></div>
  <div class="playbar"><button id="play-demo">Play demo</button>
    <button id="next-step" title="Advance one demo action">Step</button>
    <select id="speed" aria-label="Demo speed"><option value="1">1×</option><option value="3">3×</option><option value="8">8×</option></select>
    <button id="restart-task" title="Restart this seed manually">Restart</button>
    <span id="risk" hidden></span>
    <button id="record" title="Record the selected monitor">Record</button>
  </div>`;
 menu.innerHTML=`
   <div class="task-meta"><a id="task-link" href="tasks/">← Tasks</a><span id="level"></span><a href="?setup=${spec.id}">Free play</a></div>
   <h2 id="task-title"></h2>
   <details id="brief" open><summary>Goal &amp; checkpoints</summary><p id="goal"></p><ol id="checks"></ol>
    <p id="how-to-record" hidden>Select a monitor below, then press <b>Record</b> to save its reading.
    Save checkpoints in the listed order.</p>
    <label for="adjustments">Task adjustments</label>
    <select id="adjustments"></select>
    <p class="seed-line"><label for="seed">Seed</label><input id="seed" type="number" value="${seed}" min="0" max="999999">
     <button id="new-start">Apply</button><button id="export-run">Save result</button></p>
   </details>
   <details id="readings" hidden><summary id="log-title"></summary><ol id="log"></ol></details>`;

 const buttons=()=>{
   const ended=report&&report.status!=='active';
   $('play-demo').textContent=playing?'Pause':ended?'Replay demo':cursor&&!manual?'Resume':'Play demo';
   $('play-demo').disabled=!ready;
   $('next-step').disabled=!ready||playing||stepping;
   $('record').disabled=!ready||playing||stepping||ended||!api.idle();
   $('record').title='Record '+api.caption($('detector').value);
   const n=report?.checks.filter(c=>c.pass).length||0;
   text($('rubric'),(ended?(report.status==='success'?'Complete':'Failed'):'Goal')+' · '+n+' / '+exercise.checks.length);
   strip.dataset.status=color(report?.status);
   text($('run-mode'),assisted?(manual?'Assisted':('Demo · '+cursor+' / '+exercise.demo.length)):'Manual');
   if(!assisted||manual||!cursor){
     text($('cue-part'),'');text($('cue-value'),'');
   }
   text($('cue'),report?.failure||caption||exercise.title);
 };
 function navigate(demo=false){
   const q=new URLSearchParams({setup:spec.id,task:exercise.id,seed:String(seed)});
   if(demo)q.set('demo','1');
   history.replaceState(null,'','?'+q);
 }
 function stop(){
   playing=false;clearTimeout(timeout);timeout=0;
 }
 function restart(mode='',chosen=exercise.id,next=seed){
   const t=tasks(next).find(t=>t.id===chosen&&t.setup===spec.id);
   if(!t)throw Error('Unknown task on this table. Choose one from Tasks & demos.');
   stop();exercise=t;seed=next;cursor=0;ready=false;lastRecord=null;
   playing=mode==='play';stepping=mode==='step';assisted=playing||stepping;manual=false;
   report=null;caption='Preparing the starting state…';
   attempt=new Episode(spec,t);
   $('heading').classList.add('in-task');
   text($('task-title'),t.title);text($('goal'),t.goal);
   text($('level'),t.group+' · Level '+t.level);
   $('level').title=levels[t.level];
   $('how-to-record').hidden=!t.demo.some(a=>a.capture);
   $('task-link').href='tasks/?setup='+spec.id+'&seed='+seed;
   $('seed').value=seed;$('log').replaceChildren();$('readings').hidden=true;
   $('brief').open=!playing;$('risk').hidden=!t.limit;
   checkRows=t.checks.map(c=>{
     const li=document.createElement('li');
     li.append(document.createElement('i'),c.label,document.createElement('small'));
     return li;
   });
   $('checks').replaceChildren(...checkRows);
   const ids=[...new Set([t.focus,...(t.knobs||[]),...Object.keys(attempt.allow),
        ...t.demo.map(s=>s.card?.tool||s.assembly?.part)].filter(Boolean).map(s=>s.split('.')[0]))];
   $('adjustments').replaceChildren(new Option('Inspect a component…',''),
       ...ids.map(key=>new Option(api.name(key),key)));
   navigate(playing);
   buttons();api.start({preset:t.preset??0,start:t.start});
 }
 function begin(reference){
   attempt.reference=reference;
   ready=true;caption='';
   api.frame(exercise.focus,exercise.detector);
   document.querySelector('aside').scrollTop=0;
 }
 function step(){
   if(!ready||!api.idle()||(!stepping&&!playing)||document.hidden)return;
   if(cursor===exercise.demo.length){stop();stepping=false;buttons();return;}
   stepping=false;assisted=true;
   const action=exercise.demo[cursor++];
   caption=action.say;
   api.frame(action.focus,action.capture||action.monitor);
   const cmd=resolve(action,attempt.reference,attempt.records);
   const adjusting=Object.keys(cmd.q||{})[0]||cmd.drive?.joint||cmd.assembly?.part;
   text($('cue-part'),api.name(adjusting||action.focus||''));
   const adjustments=Object.entries(cmd.q||{}).map(([id,n])=>{
     const j=spec.joints.find(j=>j.id===id);
     return j.name+' '+short(n)+(j.kind==='slide'?' mm':'°');
   });
   if(cmd.drive)adjustments.push((cmd.drive.delta>0?'+':'')+short(cmd.drive.delta)+'°');
   text($('cue-value'),adjustments.join(' · '));
   api.send(cmd,true);
   buttons();
 }
 function schedule(){
   if(!ready||!api.idle()||document.hidden||timeout||!(playing||stepping))return;
   const delay=stepping?0:cursor?Math.min(3000,Math.max(1650,caption.length*33)):800;
   timeout=setTimeout(()=>{timeout=0;step();},delay/+$('speed').value);
 }
 document.addEventListener('visibilitychange',schedule);
 function assess(state,result,action){
   if(!ready)return;
   report=attempt.assess(state,result,action);
   if(report.status!=='active'){stop();stepping=false;}
   if(exercise.limit)text($('risk'),'Peak '+short(report.peak)+' / '+exercise.limit+' mW/µm²');
   for(const [i,c] of report.checks.entries()){
     const li=checkRows[i];li.classList.toggle('pass',c.pass);
     text(li.firstChild,c.pass?'✓':'○');
     text(li.lastChild,c.latch&&c.pass?'saved':c.read);
   }
   const entry=report.records.at(-1);
   if(entry&&entry!==lastRecord){
     lastRecord=entry;
     const li=document.createElement('li');
     li.textContent=api.caption(entry.id)+' · '+api.power(entry.power)+
         (entry.plPower?' · '+api.power(entry.plPower)+' PL':'')+
         (entry.spectrum?.plSNR?' · SNR '+short(entry.spectrum.plSNR):'');
     $('log').append(li);$('readings').hidden=false;
     text($('log-title'),'Recorded readings ('+report.records.length+')');
     if(!assisted||manual)caption='Recorded '+li.textContent;
     else text($('cue-value'),api.power(entry.power)+(entry.plPower?' · '+api.power(entry.plPower)+' PL':''));
     exportReading(li,entry,exercise.id+'-'+seed+'-reading-'+report.records.length);
   }
   buttons();schedule();
 }
 function error(message){
   stop();stepping=false;caption=message;
   buttons();
 }
 function accept(a,auto=false){
   if(!ready)return false;
   try{attempt.validate(a);}catch(e){error(e.message);return false;}
   if(!auto){
     stop();stepping=false;manual=true;caption='';
     buttons();
   }
   return true;
 }
 $('restart-task').onclick=()=>restart();
 $('new-start').onclick=()=>{
   if($('seed').reportValidity())restart('',exercise.id,Number($('seed').value));
 };
 $('adjustments').onchange=e=>{
   api.frame(e.target.value);
   $('controls').scrollIntoView({block:'nearest'});
   e.target.value='';
 };
 $('rubric').onclick=()=>{
    $('brief').open=true;$('challenge-menu').scrollIntoView({block:'start'});
 };
 function play(one=false){
   if(!ready)return;
   if(!one&&playing){stop();buttons();return;}
   if(manual||report?.status!=='active'||cursor===exercise.demo.length){
      restart(one?'step':'play');return;
   }
   playing=!one;stepping=one;assisted=true;
   if(!cursor){
     $('brief').open=false;document.querySelector('aside').scrollTop=0;
   }
   navigate(playing);buttons();schedule();
 }
 $('play-demo').onclick=()=>play();
 $('next-step').onclick=()=>play(true);
 $('record').onclick=()=>api.send({capture:$('detector').value});
 $('export-run').onclick=()=>{
   if(!report)return;
   const json=JSON.stringify({version:1,seed,assisted,...report},null,2);
   save(new Blob([json],{type:'application/json'}),exercise.id+'-'+seed+'.json');
 };
 restart(autoplay?'play':'',id,seed);
 return {restart,begin,assess,error,accept,get allow(){return attempt.allow;},
    get step(){return cursor;},get task(){return exercise;},
    get report(){return report;},get assisted(){return assisted;},
    get speed(){return assisted&&!manual?+$('speed').value:1;}};
}
