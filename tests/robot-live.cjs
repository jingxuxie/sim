// Run the deployed WASM worker, including its normal robot policy and optical grader.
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
    const tasks=await page.evaluate(async()=>{
      const {RobotRuntime,path}=await import('./robot-panel.js');
      window.robot=new RobotRuntime(()=>{},()=>{},m=>{throw Error(m)});
      const tasks=await (await fetch(path('tasks.json'))).json();
      window.openRobot=t=>robot.open({id:t.asset,robot:t,metadata:'./assets/'+t.asset+'/metadata.json',
        tasks:tasks.filter(u=>u.asset===t.asset)});
      return tasks;
    });
    for(const t of tasks){
      if(process.env.TEST_ONLY&&!t.id.includes(process.env.TEST_ONLY))continue;
      await page.evaluate(t=>openRobot(t),t);
      const runs=process.env.SMOKE?[[0,true]]:[[0,true],[11,true],[37,true],[0,false]];
      for(const [seed,contacts] of runs){
        const r=await page.evaluate(async({t,seed,contacts})=>{
          let state=await robot.request('task',{task:t.id,seed,contacts,paused:true});
          const initial=state.metrics;
          for(let i=0;i<20&&!state.done;i++)state=await robot.request('taskTick',{ticks:50});
          const audit=await robot.request('audit');
          let camera=false;
          if(contacts&&seed===0&&t.asset!=='afm'&&t.score.condition!=='lift'){
            const frame=await robot.request('specimen');
            camera=frame.image.startsWith('data:image/png;base64,')&&frame.image.length>800;
            if(!camera)throw Error(t.id+' camera did not return an image');
          }
          const passed=state.done&&!state.failure&&!state.unexpected&&!state.warnings.some(Boolean)&&
            (contacts?state.success&&audit.bilateral_steps>0:!state.success&&!audit.contact_steps&&Math.abs(state.metrics.delta/t.score.delta)<.2);
          return {task:t.id,seed,contacts,camera,time:state.time,passed,initial,final:state.metrics,audit,failure:state.failure};
        },{t,seed,contacts});
        console.log(t.id,seed,contacts,r.passed?r.final.delta:r);
        results.push(r);
      }
    }
    const passed=results.length>0&&results.every(r=>r.passed);
    if(process.env.REPORT)fs.writeFileSync(process.env.REPORT,JSON.stringify({passed,engine:'MuJoCo WASM 4.0.1',trials:results},null,2));
    assert(passed);
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
