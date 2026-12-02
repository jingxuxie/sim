// Run the deployed WASM worker, including its robot policy and optical grader.
// DUAL=1 selects the two-arm models and removes each required arm's contacts in turn.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--no-proxy-server']});
  const results=[];
  try{
    const page=await browser.newPage();
    page.on('pageerror',e=>console.error(e.message));
    await page.goto(process.env.LAB_TEST_URL||'http://localhost:8000/');
    const tasks=await page.evaluate(async file=>{
      const {RobotRuntime,path}=await import('./robot-panel.js');
      window.robot=new RobotRuntime(()=>{},()=>{},m=>{throw Error(m)});
      const tasks=await (await fetch(path(file))).json();
      window.openRobot=t=>robot.open({id:t.asset,robot:t,metadata:'./assets/'+t.asset+'/metadata.json',
        tasks:[t]});
      return tasks;
    },process.env.DUAL?'dual.json':'tasks.json');
    for(const t of tasks){
      if(process.env.TEST_ONLY&&!t.id.includes(process.env.TEST_ONLY))continue;
      await page.evaluate(t=>openRobot(t),t);
      const runs=process.env.SMOKE?[[0,true]]:[[0,true],[11,true],[37,true],[0,false]];
      if(!process.env.SMOKE&&t.companion?.score)runs.push([0,true,['left']],[0,true,['right']]);
      for(const [seed,contacts,disable_contact=[]] of runs){
        const r=await page.evaluate(async({t,seed,contacts,disable_contact})=>{
          let state=await robot.request('task',{task:t.id,seed,contacts,disable_contact,paused:true});
          const initial=state.metrics;
          for(let i=0;i<Math.ceil(t.seconds)&&!state.done;i++)state=await robot.request('taskTick',{ticks:50});
          const audit=await robot.request('audit');
          const normal=contacts&&!disable_contact.length;
          let camera=false;
          if(normal&&seed===0&&t.asset!=='afm'&&t.score.condition!=='lift'){
            const frame=await robot.request('specimen');
            camera=frame.image.startsWith('data:image/png;base64,')&&frame.image.length>800;
            if(!camera)throw Error(t.id+' camera did not return an image');
          }
          const arms=Object.fromEntries(Object.entries(state.arms).map(([side,a])=>[side,a.metrics]));
          const valid=Object.entries(arms).every(([side,m])=>{
            const score=side===state.primary?t.score:t.companion.score;
            const counts=audit.arms?.[side]||audit;
            if(!score)return !counts.contact_steps;
            if(!contacts||disable_contact.includes(side))
              return !counts.contact_steps&&!m.engaged&&Math.abs(m.delta/score.delta)<.2;
            return m.engaged&&counts.contact_steps>0&&(!score.bilateral||counts.bilateral_steps>0)
              &&m.contact_travel/score.delta>=.5&&Math.abs(m.delta-score.delta)<=score.tolerance;
          });
          const passed=state.done&&!state.failure&&!state.unexpected&&!state.warnings.some(Boolean)&&
            state.success===normal&&valid&&(!normal||state.metrics.concurrent_s>=(t.concurrent_s||0));
          return {task:t.id,seed,contacts,camera,time:state.time,passed,initial,final:state.metrics,audit,
            failure:state.failure,...(t.primary?{arms,disable_contact}:{})};
        },{t,seed,contacts,disable_contact});
        console.log(t.id,seed,contacts,disable_contact.join(),r.passed?r.final.delta:r);
        results.push(r);
      }
    }
    const passed=results.length>0&&results.every(r=>r.passed);
    if(process.env.REPORT)fs.writeFileSync(process.env.REPORT,JSON.stringify({passed,engine:'MuJoCo WASM 4.0.1',trials:results},null,2));
    assert(passed);
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
