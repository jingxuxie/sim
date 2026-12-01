// Check the same browser path used by a visitor, including the GPU, worker,
// measured controls, camera and downloads. Point LAB_TEST_URL at a Pages subpath.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const out=process.env.LAB_TEST_OUTPUT||process.env.LAB_OUT;
const cases={nikon:'illuminate',zeiss:'illuminate',transfer:'inspect',probe:'touch',bonder:'two_bonds',afm:'access'};
async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
   args:['--no-sandbox','--no-proxy-server','--ignore-gpu-blocklist',...(process.env.GPU_UI?
         ['--use-gl=angle','--use-angle=gl-egl']:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])]});
 const errors=[],results=[];
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 const log=msg=>{errors.push(msg);console.log('ERROR',msg)};
 page.on('pageerror',e=>log(e.message));
 page.on('console',m=>{if(m.type()==='error')log(m.text().slice(0,600))});
 try{
  const url=process.env.PUBLIC_URL||process.env.LAB_TEST_URL;
  await page.goto(url);
  await page.waitForFunction(()=>window.viewerReady);
  assert.equal(await page.locator('[data-asset]').count(),7);
  for(const [asset,task] of Object.entries(cases)){
   if(process.env.TEST_ONLY&&asset!==process.env.TEST_ONLY)continue;
   console.log(asset);
   await page.locator('[data-asset='+asset+']').click();
   await page.waitForFunction(()=>window.lab?.state&&document.querySelector('#model-status').textContent==='3D view ready',null,{timeout:120000});
   const id=asset+'.'+task;
   await page.selectOption('#task',id);
   assert((await page.getAttribute('#recorded-demo','href')).includes(task+'.mp4'));
   await page.locator('#seed').fill('0');
   await page.locator('#untimed').check();
   await page.locator('#manual').click();
   await page.waitForFunction(id=>window.lab.state.task===id&&window.lab.state.practice,id,{timeout:120000});
   if(asset==='zeiss'){
    await page.locator('#stops-filter_travel').evaluate(sel=>{sel.closest('details').open=true});
    await page.selectOption('#stops-filter_travel','0.062');
    await page.waitForFunction(()=>Math.abs(window.lab.state.q.filter_travel-.062)<.00025);
   }
   await page.locator('#run').click();
   await page.waitForFunction(()=>window.lab.state?.done&&!window.lab.state.practice,null,{timeout:140000});
   const report=await page.evaluate(()=>({task:lab.state.task,success:lab.state.success,reason:lab.state.failure,
       error:document.querySelector('#error').textContent,metrics:document.querySelector('#metrics').innerText}));
   console.log(report);results.push(report);
   assert(report.success&&!report.error);
   if(asset!=='afm')await page.waitForFunction(()=>document.querySelector('#specimen-image').naturalWidth>0);
   if(['nikon','zeiss'].includes(asset))await page.waitForSelector('a[download^="star-"]');
   await page.screenshot({path:path.join(out,asset+'.jpg')});
   await page.locator('#back').click();
  }
  assert.equal(errors.length,0,JSON.stringify(errors));
 }finally{
  console.log(await page.evaluate(()=>['connection','task-status','model-status','error'].map(id=>document.getElementById(id)?.textContent)));
  fs.writeFileSync(path.join(out,'ui.json'),JSON.stringify({results,errors},null,2));
  await browser.close();
 }
}
main().catch(e=>{console.error(e);process.exitCode=1});
