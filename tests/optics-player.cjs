// LAB_TEST_URL=http://localhost:8000/ node tests/optics-player.cjs [--all | id ...]
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');

async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 const root=(process.env.LAB_TEST_URL||'http://localhost:8000/')+'optics/';
 const {tasks}=await import('../optics/tasks/catalog.mjs');
 const seed=11,args=process.argv.slice(2);
 const pick=args.length?args:['mt.kit-build','mt.commission','af.spatial-bench','ab.peak','ab.ellipse'];
 const list=tasks(seed).filter(t=>pick.includes(t.id)||pick.includes('--all'));
 assert(list.length>0);
 let count=0;
 try{
  for(const setup of new Set(list.map(t=>t.setup))){
   const subset=list.filter(t=>t.setup===setup),errors=[];
   const page=await browser.newPage({viewport:{width:1300,height:800}});
   page.on('pageerror',e=>errors.push(e.message));
   page.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
   const wait=fn=>page.waitForFunction(fn,null,{timeout:90000});
   await page.goto(root+'?setup='+setup+'&task='+subset[0].id+'&seed='+seed);
   await wait(()=>window.spectroscopy?.benchmark?.report);
   await page.selectOption('#speed','8');
   for(const task of subset){
    if(task!==subset[0])
      await page.evaluate(id=>spectroscopy.benchmark.restart('',id,11),task.id);
    await wait(()=>spectroscopy.benchmark.report!==null);
    assert.equal(await page.evaluate(()=>spectroscopy.benchmark.report.status),'active');
    await page.click('#play-demo');
    await wait(()=>spectroscopy.benchmark.report.status!=='active'||document.querySelector('#play-demo').textContent!=='Pause');
    const [r,cue,n]=await page.evaluate(()=>[spectroscopy.benchmark.report,document.querySelector('#cue').textContent,spectroscopy.benchmark.step]);
    if(r.status==='success'){
      count++;
      console.log(task.id,n+'/'+task.demo.length);
    }else{
      console.error('FAIL',task.id,n,cue,r.checks.filter(c=>!c.pass),errors.slice(-2));
    }
   }
   if(setup==='montana'){
    // Recover weak PL manually. Specimen yield and source power stay
    // fixed, even though the imaging light switch is operable.
    await page.evaluate(()=>spectroscopy.benchmark.restart('','mt.led-background',11));
    await wait(()=>spectroscopy.benchmark.report?.status==='active');
    await page.selectOption('#parts','led2');
    assert(await page.locator('[data-setting="led2.optic-power"]').isDisabled());
    await page.getByLabel('White light power switch').click();
    await wait(()=>spectroscopy.benchmark.report.status==='success');
    // Saved data must still represent the capture after changing monitors.
    await page.evaluate(()=>spectroscopy.benchmark.restart('','mt.image-spectrum',11));
    await wait(()=>spectroscopy.benchmark.report?.status==='active');
    await page.click('#play-demo');
    await wait(()=>spectroscopy.benchmark.report?.status==='success');
    await page.locator('#log-title').click();
    for(const label of ['Save image','Save spectrum']){
      const file=page.waitForEvent('download');
      await page.getByRole('button',{name:label}).click();
      const data=require('node:fs').readFileSync(await (await file).path());
      if(label==='Save image') assert.equal(data.slice(1,4).toString(),'PNG');
      else {
        const rows=data.toString().split('\n');
        assert.equal(rows.length,385);
        assert(rows.slice(1).some(r=>Number(r.split(',')[1])>0));
      }
    }
    // Manual action, wrong order: high-power exposure must fail and stay
    // failed even if the agent attenuates on its next command.
    await page.evaluate(()=>spectroscopy.benchmark.restart('','mt.fragile',11));
    await wait(()=>spectroscopy.benchmark.report?.status==='active');
    await page.evaluate(()=>spectroscopy.emit({q:{'meter_pick.flip':90}}));
    await wait(()=>spectroscopy.benchmark.report?.status==='failed');
    assert.match(await page.textContent('#cue'),/damaged/i);
    await page.click('#restart-task');
    await wait(()=>spectroscopy.benchmark.report?.status==='active');
    assert.equal(await page.evaluate(()=>spectroscopy.benchmark.assisted),false);
   }
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser.close();}
 console.log(count+'/'+list.length+' browser demos passed');
 assert.equal(count,list.length);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
