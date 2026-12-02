// Exercise the actual gallery, worker and WebGL controls on a local or hosted site.
// Set LAB_TEST_URL, optionally SHOTS, REPORT and TEST_ONLY (comma-separated IDs).
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'), fs=require('node:fs');
const url=process.env.LAB_TEST_URL||'http://localhost:8000/';
async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--no-sandbox','--ignore-gpu-blocklist','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1240,height:820}}), errors=[], results=[];
  const wait=(fn,arg)=>page.waitForFunction(fn,arg,{timeout:120000});
  function error(e){errors.push(String(e));console.warn(e);}
  page.on('pageerror',error);
  page.on('console',m=>{if(m.type()==='error')error(m.text()+' '+m.location().url);});
  if(process.env.SHOTS)fs.mkdirSync(process.env.SHOTS,{recursive:true});
  async function shoot(name){
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+name+'.jpg',quality:85});
  }
  async function frame(name){
    assert(await page.evaluate(()=>lab.renderCurrentFrame()));
    await shoot(name);
  }
  async function manual(id,dex){
    await page.fill('#seed','11');
    await page.click('#manual');
    await wait(()=>lab.state.seed===11&&lab.state.practice&&lab.state.paused);
    for(const side of ['left','right']){
      const other=side==='right'?'left':'right';
      await page.selectOption('#arm-side',side);
      const before=await page.evaluate(()=>lab.state);
      const z=before.sites[side+'_tcp'][2];
      await page.selectOption('#arm-move','2');
      await page.click('[data-axis="2"][data-sign="1"]');
      await wait(({side,z})=>lab.state.sites[side+'_tcp'][2]>z+.001,{side,z});
      if(dex&&side==='left'){
        const wuji=id.endsWith('.wuji');
        assert.equal(await page.locator('.arm-fingers input').count(),wuji?20:22);
        assert.deepEqual(await page.evaluate(()=>lab.state.arms.left.armTarget.slice(7)),
                         before.arms.left.armTarget.slice(7));
        await page.click('.arm-fingers summary');
        const field=wuji?'#arm-j12':'#arm-j13';
        const rest=+await page.inputValue(field);
        assert(rest>1);
        await page.click('[data-shape="point"]');
        await wait(field=>Math.abs(+document.querySelector(field).value)<.01,field);
        await page.click('[data-shape="rest"]');
        await wait(({field,rest})=>Math.abs(+document.querySelector(field).value-rest)<.01,{field,rest});
        await page.fill(field,'8');await page.press(field,'Enter');
        await wait(field=>Math.abs(Number(document.querySelector(field).previousElementSibling.textContent)-8)<1,field);
        await shoot(id+'.digits');
      }else{
        await page.fill('#arm-width','40');
        await page.press('#arm-width','Enter');
        await wait(side=>lab.state.arms[side].armTarget.at(-1)===.020&&
          Math.abs(Number(document.querySelector('#arm-width-actual').textContent)-40)<.5,side);
      }
      const after=await page.evaluate(()=>lab.state);
      assert.deepEqual(after.arms[other].armTarget,before.arms[other].armTarget);
      if(after.arms[side].wristCamera)assert(after.arms[side].wristCamera.pos[2]>before.arms[side].wristCamera.pos[2]+.001);
    }
    await page.click('#pause');await wait(()=>lab.state.paused);
    await shoot(id+'.manual');
    await page.fill('#seed','0');await page.click('#reset');await wait(()=>lab.state.seed===0&&lab.state.time===0);
  }
  try{
    await page.goto(url);
    await page.click('#dual-mode');
    await wait(()=>document.querySelector('[data-robot="dual.probe.both"]'));
    const ids=await page.$$eval('[data-robot]',nodes=>nodes.map(n=>n.dataset.robot));
    for(const id of ['dual.nikon.illuminate','dex.nikon.wuji','dex.nikon.sharpa','dual.probe.yam','dual.probe.ur5e'])
      assert(ids.includes(id));
    await shoot('dual-gallery');
    const chosen=process.env.TEST_ONLY?process.env.TEST_ONLY.split(','):ids;
    for(const id of chosen){
      console.log('Opening',id);
      await page.click('[data-robot="'+id+'"]');
      await wait(id=>document.querySelector('#model-status').textContent==='3D view ready'&&lab.state?.task===id,id);
      assert.equal(await page.inputValue('#arm-side'),await page.evaluate(()=>lab.state.primary));
      const dof=/\.(ur5e|yam)$/.test(id)?6:7;
      assert.equal(await page.locator('.arm-angles input').count(),dof);
      await frame(id);
      const probeBoth=['dual.probe.both','dual.probe.ur5e','dual.probe.yam'].includes(id);
      const dex=id.startsWith('dex.');
      const views=probeBoth||dex||id==='dual.nikon.illuminate'?['overhead','left_wrist','right_wrist']:[];
      for(const view of views){
        await page.selectOption('#robot-camera',view);
        await frame(id+'.'+view);
      }
      await page.click('#overview');
      assert.equal(await page.inputValue('#robot-camera'),'');
      if(probeBoth||dex)await manual(id,dex);
      await page.click('#contact-view');
      await wait(()=>document.querySelector('#contact-view').getAttribute('aria-pressed')==='true');
      const names=await page.evaluate(()=>lab.contactShapes.shapes.map(g=>g.name));
      assert(names.includes('bench')&&names.includes('left_riser')&&names.includes('right_riser'));
      for(const side of ['left','right']){
        if(side==='left'&&dex)assert(names.includes('left_pad_index'));
        else for(const pad of ['left','right'])assert(names.some(n=>n.startsWith(side+'_'+pad+'_pad')));
      }
      if(id.startsWith('dual.transfer.')){
        assert(names.includes('vacuum_wall_00')&&names.includes('surface_Eyepiece_tube'));
        assert(names.includes('surface_Mirrorless_camera_body'));
        assert.match(await page.locator('#metrics').innerText(),/mN/);
        await frame(id+'.contacts');
      }
      await page.click('#contact-view');
      await page.click('#detail');await page.click('#run');
      await wait(()=>lab.state.done);
      if(dex||/\.(camera|illuminate)$/.test(id))await wait(()=>document.querySelector('#specimen-image').naturalWidth===256);
      const result=await page.evaluate(()=>({task:lab.state.task,time:lab.state.time,
        success:lab.state.success,failure:lab.state.failure,error:document.querySelector('#error').textContent}));
      console.log(result);results.push({...result,dof,views,manual:probeBoth||dex,collisionShapes:names.length});
      assert(result.success&&!result.failure&&!result.error);
      await frame(id+'.held');
      await page.click('#back');
    }
    assert.deepEqual(errors,[]);
  }catch(e){
    error(e);
    console.error(await page.evaluate(()=>['task-status','model-status','error'].map(k=>document.getElementById(k)?.textContent)));
    await shoot('failure');throw e;
  }finally{
    if(process.env.REPORT)fs.writeFileSync(process.env.REPORT,JSON.stringify({results,errors},null,2));
    await browser.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
