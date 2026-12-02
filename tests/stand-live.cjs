// Exercise the robot worker, seeded instrument resets and shared task graders.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--no-sandbox','--no-proxy-server']});
  try{
    const page=await browser.newPage(),report=[];
    await page.goto(process.env.LAB_TEST_URL||'http://localhost:8000/');
    const keys=await page.evaluate(async()=>{
      const {RobotRuntime,stands,path}=await import('./robot-panel.js?v=bridge1');
      const setups=await (await fetch(path('stands.json'))).json();
      const instruments=JSON.parse(document.getElementById('instrument-catalog').textContent).instruments;
      instruments.push(await stands.openBench(path));
      window.rig=new RobotRuntime(()=>{},()=>{},err=>{throw Error(err);});
      window.openRig=async (name,asset)=>{
        const item=instruments.find(s=>s.id===asset);
        const tasks=stands.workflows(setups[name],name,item);
        await rig.open({...item,robot:tasks[0],tasks});
        return tasks.map(t=>t.id);
      };
      return Object.entries(setups).flatMap(([name,s])=>Object.keys(s.models).map(a=>[name,a]));
    });
    for(const [name,asset] of keys){
      if(process.env.TEST_ONLY&&!process.env.TEST_ONLY.split(',').includes(name))continue;
      if(process.env.TEST_ASSET&&process.env.TEST_ASSET!==asset)continue;
      console.log(name,asset);
      const tasks=await page.evaluate(([n,a])=>openRig(n,a),[name,asset]);
      for(const task of tasks){
        const run=await page.evaluate(async task=>{
          const initial=await rig.request('task',{task,seed:11,run:false});
          const state=await rig.request('taskTick',{ticks:2,auto:false});
          const {sites}=state;
          const spacing=Math.hypot(...sites.jaw_left_tip.map((x,i)=>x-sites.jaw_right_tip[i]));
          return {task,time:state.time,spacing,passed:!initial.done&&!state.done&&!state.success&&
            !!state.instrument&&!state.failure&&spacing>.007&&spacing<.0076&&
            Math.abs(state.time-.04)<1e-6&&!!state.extra.edge_pinch,
            failure:state.failure,unexpected:state.unexpected};
        },task);
        assert(run.passed,JSON.stringify(run));
        report.push(run);
      }
    }
    assert(report.length>0);
    if(process.env.REPORT)fs.writeFileSync(process.env.REPORT,JSON.stringify({
      passed:true,seed:11,scope:'Robot worker reset and 40 ms holding position. No task solutions.',trials:report},null,2)+'\n');
    console.log(report.length,'resets and steps passed');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
