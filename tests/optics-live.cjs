// Run against a served lab: LAB_TEST_URL=http://localhost:8000/ node tests/optics-live.cjs
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');

async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const root=process.env.LAB_TEST_URL||'http://localhost:8000/';
  const page=await browser.newPage({viewport:{width:1240,height:820}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  const btn=name=>page.getByRole('button',{name,exact:true});
  const choose=(name,value)=>page.getByLabel(name,{exact:true}).selectOption(value);
  const wait=(fn,arg)=>page.waitForFunction(fn,arg,{timeout:20000});
  const at=(key,n)=>wait(([key,n])=>Math.abs(spectroscopy.state.q[key]-n)<1e-6,[key,n]);
  const value=key=>page.evaluate(key=>spectroscopy.state.q[key],key);
  const dim=()=>page.locator('#view canvas').evaluate(c=>[c.width,c.height]);
  async function open(query){
    await page.goto(root+'optics/?'+query);
    await page.waitForFunction(()=>window.spectroscopy?.view?.frames&&
             !document.querySelector('#controls').disabled,null,{timeout:90000});
  }
  async function point(key){
    await wait(()=>!spectroscopy.view.pending);
    return page.evaluate(id=>{
      const {view:v,state}=spectroscopy;
      const pose=state.sites[id]||state.poses[id];
      const pt=v.camera.position.clone().fromArray(pose.p).project(v.camera);
      const r=v.renderer.domElement.getBoundingClientRect();
      return [r.x+r.width*(1+pt.x)/2,r.y+r.height*(1-pt.y)/2];
    },key);
  }
  await open('setup=montana&part=pump_pick');
  const resolution=await dim();
  const green=()=>page.evaluate(()=>!!spectroscopy.result.hits['cryo.sample']?.some(h=>h.source.startsWith('green')&&h.accepted>0));
  assert(await green());
  const optic=()=>point('pump_pick.optic');
  const [x,y]=await optic();
  await page.keyboard.down('Shift');await page.mouse.click(x,y);await page.keyboard.up('Shift');
  await page.mouse.dblclick(x,y);
  await page.waitForTimeout(400);
  assert.equal(await value('pump_pick.flip'),0,'Selection and inspection must not switch the beam');
  await page.mouse.click(...await optic());
  await at('pump_pick.flip',90);assert(!await green());
  await page.mouse.click(...await optic());
  await at('pump_pick.flip',0);assert(await green());

  // Reproduce an OPO reflection entering the slit with the grating
  // still set for the DPSS emission experiment. Retune, then restore PL.
  await page.evaluate(()=>spectroscopy.emit({q:{'pump_pick.flip':90,'opo_pick.flip':0}}));
  await page.locator('#spectral-gap').waitFor();
  assert.match(await page.textContent('#excitation'),/OPO 1150 nm/);
  assert.match(await page.textContent('#rejected'),/Reflection at 1150 nm/);
  assert.match(await page.textContent('#band'),/665.7–774.3 nm/);
  await btn('Adjust grating').click();
  const center=page.getByLabel('Center wavelength (nm)',{exact:true});
  await center.fill('1150');await center.press('Enter');
  await wait(()=>spectroscopy.result.signals['spec.ccd']?.reflectedPower>0);
  assert.equal(await page.evaluate(()=>spectroscopy.result.signals['spec.ccd'].plPower),0);
  await btn('Reset').click();
  await wait(()=>spectroscopy.result.signals['spec.ccd']?.plPower>0);
  assert(await page.locator('#spectral-gap').isHidden());
  console.log('OPO: spectrometer receives an out-of-band reflection; grating scan recovers it');

  await page.evaluate(()=>spectroscopy.view.frame('ex1'));
  await page.mouse.click(...await point('ex1.tipScrew'));
  assert.equal(await page.getByLabel('Driver',{exact:true}).inputValue(),'fine');
  const pl=()=>page.evaluate(()=>spectroscopy.result.signals['spec.ccd'].plPower);
  const aligned=await pl();
  await btn('Advance').click();await at('ex1.tip',5);
  await at('ex1.tip_lead',5*.3175/360);
  assert(await pl()<aligned*.8);
  await btn('Back out').click();await at('ex1.tip',0);
  assert(Math.abs(await pl()/aligned-1)<.001);
  await choose('Socket','ex1.tilt');
  await btn('Back out').click();await at('ex1.tilt',-5);
  assert.deepEqual(await page.evaluate(()=>spectroscopy.state.driver),{joint:'ex1.tilt',tool:'fine'});
  await btn('Reset').click();await at('ex1.tilt',0);
  console.log('KM100: picked rear socket, turned both adjusters with the precision driver, recovered alignment');

  await page.evaluate(()=>spectroscopy.view.frame('entry.screw'));
  await page.mouse.click(...await point('entry.thumb'));
  assert.equal(await page.getByLabel('Socket',{exact:true}).inputValue(),'entry.screw');
  await btn('Loosen').click();
  await at('entry.screw',90);await at('entry.screw_lead',.25);
  await wait(()=>spectroscopy.state.q['entry.height']<-.3);
  await btn('Support post').click();
  await wait(()=>!spectroscopy.state.moving);
  await page.locator('[type=number][data-joint="entry.height"]').fill('2.5');
  await page.keyboard.press('Enter');await at('entry.height',2.5);
  await btn('Tighten').click();await at('entry.screw',0);
  await btn('Support post').click();
  await wait(()=>!spectroscopy.state.supported.length);
  await at('entry.height',2.5);

  await choose('Socket','entry.clamp');await choose('Driver','long');
  await choose('Turn by','360');await btn('Loosen').click();await at('entry.clamp',360);
  await at('entry.clamp_lead',1);await at('entry.height',2.5);
  assert.deepEqual(await page.evaluate(()=>spectroscopy.state.driver),{joint:'entry.clamp',tool:'long'});
  await btn('Park').click();await wait(()=>!spectroscopy.state.driver);
  await btn('Reset').click();await at('entry.clamp',0);await at('entry.height',0);
  assert.deepEqual(await dim(),resolution);
  console.log('Montana: pointer flips, detector path, screw seating, descent, catch and reset OK');

  await open('setup=montana&socket=opo_turn.clamp');
  await choose('Driver','long');await btn('Loosen').click();
  await page.locator('#notice').waitFor();
  assert.match(await page.textContent('#notice'),/compact/);
  assert.equal(await value('opo_turn.clamp'),0);
  await choose('Driver','short');await btn('Loosen').click();await at('opo_turn.clamp',90);

  for(const [name,part] of [['atto-free','ultra'],['atto-fiber','img_pick']]){
    await open('setup='+name+'&part='+part);
    await page.mouse.click(...await point(part+'.optic'));
    await at(part+'.flip',0);
    const signal=await page.evaluate(()=>spectroscopy.result.signals['spec.ccd']?.plPower??0);
    assert.equal(signal,0);
    await btn('Reset').click();await at(part+'.flip',90);
    assert(await page.evaluate(()=>spectroscopy.result.signals['spec.ccd'].plPower>0));
    console.log(name+': click redirects light from CCD; reset restores it');
  }
  await choose('View or still render','hardware');
  await page.locator('#poster').evaluate(img=>img.decode());
  await page.getByRole('link',{name:/ND dial/}).click();
  await wait(()=>window.spectroscopy?.view?.frames&&document.querySelector('#parts').value==='vnd');
  const dial=page.locator('[type=number][data-joint="vnd.rotate"]');
  await dial.fill('270');await dial.press('Enter');await at('vnd.rotate',270);
  assert(await page.evaluate(()=>spectroscopy.result.hits['vnd.optic'][0].od===4));
  console.log('Optics close-up opens the working OD 0.04–4.0 attenuator');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
