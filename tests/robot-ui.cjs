const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const url=process.env.LAB_TEST_URL||'http://localhost:8000/';
async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--no-sandbox','--no-proxy-server','--ignore-gpu-blocklist','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const errors=[],results=[];
  const page=await browser.newPage({viewport:{width:1320,height:900}});
  const wait=fn=>page.waitForFunction(fn,null,{timeout:110000});
  function log(e){errors.push(String(e));console.log(e);}
  page.on('pageerror',log);page.on('console',m=>{if(m.type()==='error')log(m.text());});
  const shoot=async name=>{if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+name+'.jpg'});};
  try{
    await page.goto(url);
    await page.click('#robot-mode');
    await wait(()=>document.querySelectorAll('[data-robot]').length===7);
    await shoot('robot-gallery');
    const ids=await page.$$eval('[data-robot]',a=>a.map(el=>el.dataset.robot));
    for(const id of ids){
      if(process.env.TEST_ONLY&&!id.includes(process.env.TEST_ONLY))continue;
      console.log('Opening',id);
      await page.locator('[data-robot="'+id+'"]').click();
      await wait(()=>document.querySelector('#model-status').textContent==='3D view ready'&&window.lab.state);
      assert.equal((await page.evaluate(()=>lab.state.task)),id);
      await shoot(id);
      if(id==='robot.nikon.camera'){
        await page.click('#whole-table');
        await page.evaluate(()=>lab.renderCurrentFrame());
        await shoot('robot-bench');
      }
      await page.click('#detail');
      if(id.endsWith('.tweezers')){
        await page.click('#manual');await wait(()=>lab.state.practice);
        const z=await page.evaluate(()=>lab.state.sites.robot_tcp[2]);
        await page.click('[data-axis="2"][data-sign="1"]');
        await page.waitForFunction(v=>lab.state.sites.robot_tcp[2]>v+.0001,z);
        await page.click('#reset');
      }
      await page.click('#run');
      await wait(()=>lab.state.done);
      const r=await page.evaluate(()=>({task:lab.state.task,success:lab.state.success,error:document.querySelector('#error').textContent}));
      results.push(r);console.log(r);assert(r.success&&!r.error);
      if(id.endsWith('.camera'))await wait(()=>document.querySelector('#specimen-image').naturalWidth===256);
      await shoot(id+'.held');
      await page.click('#contact-view');
      await wait(()=>lab.contactShapes?.shapes.some(g=>g.name==='robot_riser'));
      await page.click('#back');
    }
    assert.deepEqual(errors,[]);
  }finally{
    console.log(await page.evaluate(()=>['task-status','model-status','error'].map(i=>document.getElementById(i)?.textContent)));
    if(process.env.REPORT)fs.writeFileSync(process.env.REPORT,JSON.stringify({results,errors},null,2));
    await browser.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
