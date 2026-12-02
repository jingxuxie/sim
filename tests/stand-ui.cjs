// Drive the public interface, including live motors, wrist views and rig changes.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--no-sandbox','--ignore-gpu-blocklist','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:850}});
    const errors=[];
    page.on('pageerror',e=>{console.warn(e);errors.push(e.message);});
    page.on('console',m=>{if(m.type()==='error')console.warn(m.text());});
    const wait=(fn,arg)=>page.waitForFunction(fn,arg,{timeout:140000});
    async function ready(task){
      console.log('Opening',task);
      await wait(t=>window.lab?.state?.task===t&&document.getElementById('model-status').textContent==='3D view ready',task);
      assert.equal(await page.inputValue('#task'),task);
      assert.equal(new URL(page.url()).searchParams.get('task'),task);
    }
    async function shoot(name){
      if(!process.env.SHOTS)return;
      fs.mkdirSync(process.env.SHOTS,{recursive:true});
      if(name!=='gallery')assert(await page.evaluate(()=>lab.renderCurrentFrame()));
      await page.screenshot({path:process.env.SHOTS+'/'+name+'.jpg',quality:89});
    }
    await page.goto(process.env.LAB_TEST_URL||'http://localhost:8000/');
    await page.click('#stand-mode');
    await wait(()=>document.querySelectorAll('[data-robot]').length===10);
    await wait(()=>[...document.querySelectorAll('[data-robot] img')].every(i=>i.naturalWidth));
    await shoot('gallery');
    const setups=['bridge-rm75','bridge-sharpa','bridge-wuji','bridge-panda','bridge-ur5e',
      'bridge-yam','yam7','yam7-wuji','yam7-sharpa','panda'];
    for(const [i,profile] of setups.entries()){
      const bridge=profile.startsWith('bridge-'),wuji=profile.endsWith('wuji');
      const dex=wuji||profile.endsWith('sharpa')||profile==='bridge-rm75';
      const task='stand.'+profile+(bridge?'.bench.pick':'.nikon.pick');
      if(profile==='yam7')await page.click('#back');
      if(i===0||profile==='yam7')await page.click('[data-robot="'+task+'"]');
      else await page.selectOption('#stand-profile',profile);
      await ready(task);
      await shoot(profile);
      assert.equal(await page.locator('#robot-camera option[value="head"]').count(),bridge?1:0);
      assert(!(await page.isVisible('#run')));
      for(const side of ['left','right']){
        await page.selectOption('#arm-side',side);
        const z=await page.evaluate(s=>lab.state.sites[s+'_tcp'][2],side);
        await page.selectOption('#arm-move','2');
        await page.click('[data-axis="2"][data-sign="1"]');
        await wait(([s,z])=>lab.state.sites[s+'_tcp'][2]>z+.001,[side,z]);
        if(dex){
          assert.equal(await page.locator('.arm-fingers input').count(),wuji?20:22);
          await page.click('[data-shape="point"]');
          await wait(([s,j])=>lab.state.arms[s].armTarget[j]===0,[side,wuji?11:12]);
        }else{
          await page.fill('#arm-width','40');await page.press('#arm-width','Enter');
          await wait(()=>Math.abs(Number(document.getElementById('arm-width-actual').textContent)-40)<1);
        }
        await page.selectOption('#robot-camera',side+'_wrist');
        if(side==='right')await shoot(profile+'-wrist');
      }
      assert(!(await page.evaluate(()=>lab.state.done)));
      await page.click('#pause');
      await page.selectOption('#robot-camera','overhead');
      if(bridge){
        await page.selectOption('#robot-camera','head');
        await shoot(profile+'-head');
      }
      await page.click('#inspect-chip');
      if(i===0)await shoot('chip');
      await page.click('#whole-table');
      await page.click('#contact-view');
      await wait(()=>lab.contactShapes?.shapes.some(g=>g.name==='bench_leg0'));
      if(bridge)assert(await page.evaluate(()=>lab.contactShapes.shapes.some(g=>g.body==='bridge_head')));
      if(i===0)await shoot('contacts');
      await page.click('#contact-view');
    }
    await page.selectOption('#stand-instrument','transfer');
    await ready('stand.panda.transfer.load');
    await page.selectOption('#task','stand.panda.transfer.inspect');
    await ready('stand.panda.transfer.inspect');
    const optical=await page.evaluate(()=>lab.runtime.request('specimen',{channel:'camera'}));
    assert(optical.image.startsWith('data:image/'));
    await page.selectOption('#stand-profile','bridge-rm75');
    await ready('stand.bridge-rm75.transfer.inspect');
    await page.selectOption('#stand-instrument','bench');
    await ready('stand.bridge-rm75.bench.pick');
    assert.deepEqual(errors,[]);
    console.log('Ten floor setups, both arms, views, contacts and instrument changes passed.');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
