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
  const frame=part=>page.evaluate(id=>spectroscopy.view.frame(id),part);
  async function point(key,inset=0,offset){
    await wait(()=>!spectroscopy.view.pending);
    return page.evaluate(([id,inset,offset])=>{
      const {view:v,state}=spectroscopy;
      const pose=state.sites[id]||state.poses[id];
      const pt=v.camera.position.clone().fromArray(pose.p);
      if(inset)pt.addScaledVector(pt.clone().fromArray(pose.n),-inset);
      if(offset)pt.add(pt.clone().fromArray(offset));
      pt.project(v.camera);
      const r=v.renderer.domElement.getBoundingClientRect();
      return [r.x+r.width*(1+pt.x)/2,r.y+r.height*(1-pt.y)/2];
    },[key,inset,offset]);
  }
  const light=(id,on)=>wait(([id,on])=>spectroscopy.result.segments.some(l=>l.from===id)===on,[id,on]);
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
  await frame('opo');
  await page.mouse.click(...await point('opo.optic',190));await light('opo.optic',false);
  assert(await page.evaluate(()=>spectroscopy.result.signals['opo.pump']?.power>0&&!spectroscopy.result.signals['spec.ccd']));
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
  console.log('KM100: picked rear socket, turned both adjusters with the 2 mm screwdriver, recovered alignment');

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

  // Same hardware routing, different illumination. A return path to the
  // unpowered LED is still visible, but only the focused laser lights the sample.
  await page.selectOption('#route','7');await at('collect_pick.flip',90);
  assert.equal(await page.textContent('#detector option:checked'),'Camera');
  await frame('led2');
  const led=()=>point('led2.optic',40);
  const camera=()=>page.locator('#screen').evaluate(c=>{
    // The broad field is visible away from the bright spot and scale bar.
    const ctx=c.getContext('2d'),level=x=>ctx.getImageData(c.width*x,c.height*.5,1,1).data[0];
    return [level(.25),level(.5)];
  });
  assert((await camera())[0]>30,'Wide-field illumination must reveal the sample');
  await page.keyboard.down('Shift');await page.mouse.click(...await led());await page.keyboard.up('Shift');
  await page.mouse.dblclick(...await led());
  const [lx,ly]=await led();
  await page.mouse.move(lx,ly);await page.mouse.down();
  await page.mouse.move(lx+25,ly+10,{steps:4});await page.mouse.up();
  await page.waitForTimeout(400);await light('led2.optic',true);
  assert.deepEqual(await dim(),resolution);
  await page.mouse.click(...await led());await light('led2.optic',false);
  assert.equal(await btn('White light power switch').getAttribute('aria-pressed'),'false');
  assert.match(await page.textContent('#image-mode'),/LED 2 is off/);
  const [background,spot]=await camera();
  assert(background<10&&spot>150,'DPSS alone should show a focused spot');
  await btn('Find LED 2').click();
  await page.mouse.click(...await led());await light('led2.optic',true);
  assert.match(await page.textContent('#image-mode'),/LED 2.*laser spot/);
  assert((await camera())[0]>30);
  await frame('green');
  await page.mouse.click(...await point('green.optic',90));await light('green.optic',false);
  assert(!await green());assert((await camera())[0]>30,'LED 2 alone still illuminates the sample');
  console.log('Montana: LED and laser clicks switch the camera between mixed, spot and wide-field illumination');

  // Click the lower-left LED and upper lamp directly from the shared plan view.
  // Both sources are white, but the upper lamp feeds the focused rail.
  await open('setup=montana&route=8');await at('pump_pick.flip',90);
  assert.match(await page.textContent('#image-mode'),/LED 2.*broadband spot/i);
  const [field,peak]=await camera();
  assert(field>30&&peak>field+30);
  await page.mouse.click(...await led());await light('led2.optic',false);
  assert.match(await page.textContent('#image-mode'),/broadband spot only/i);
  const [dark,whiteSpot]=await camera();
  assert(dark<10&&whiteSpot>150,'Upper lamp alone must not reveal the entire specimen');
  await page.mouse.click(...await led());await light('led2.optic',true);
  // A one-pixel pick frustum used to miss the cylinder here and select its clamp.
  await page.mouse.click(...await point('wl.optic',70));await light('wl.optic',false);
  assert.equal(await btn('Broadband white power switch').getAttribute('aria-pressed'),'false');
  const [image,centerOnly]=await camera();
  assert(image>30&&centerOnly<peak-30,'Switching off the upper lamp must remove the spot, not the image');
  assert.match(await page.textContent('#image-mode'),/LED 2 reflection$/);
  await page.mouse.click(...await led());await light('led2.optic',false);
  assert.equal(await page.textContent('#output'),'No signal');
  await btn('Reset').click();await light('wl.optic',true);
  assert.deepEqual(await camera(),[field,peak]);
  console.log('Montana: upper broadband spot and LED 2 sample image switch independently; reset restores both');

  await open('setup=montana&socket=opo_turn.clamp');
  await choose('Driver','long');await btn('Loosen').click();
  await page.locator('#notice').waitFor();
  assert.match(await page.textContent('#notice'),/5 mm Allen key/);
  assert(!await page.evaluate(()=>spectroscopy.state.driver));
  assert.equal(await value('opo_turn.clamp'),0);
  await choose('Driver','allen5');await btn('Seat').click();
  await wait(()=>spectroscopy.state.driver?.tool==='allen5');
  const initialIndex=await page.evaluate(()=>spectroscopy.state.driver.index);
  await choose('Key angle','3');await page.locator('#notice').waitFor();
  assert.match(await page.textContent('#notice'),/another key angle/i);
  assert.equal(await page.evaluate(()=>spectroscopy.state.driver.index),initialIndex);
  await choose('Key angle','5');await wait(()=>spectroscopy.state.driver.index===5);
  assert.equal(await value('opo_turn.clamp'),0,'Reseating the key must not turn the bolt');
  await btn('Loosen').click();await at('opo_turn.clamp',90);await at('opo_turn.clamp_lead',.25);
  await choose('Turn by','360');await btn('Loosen').click();
  await page.locator('#notice').waitFor();
  assert.match(await page.textContent('#notice'),/Turn stopped/);
  const stopped=await value('opo_turn.clamp');
  assert(stopped>90&&stopped<450,'Stop before the crossbar passes through the mount');
  await btn('Reset').click();await at('opo_turn.clamp',0);
  console.log('OPO fold: long grip blocked; Allen key reindexes and stops on contact');

  // A card intercepts the beam even when its phosphor cannot detect it.
  async function placeCard(id,pick=false){
    await btn('Tools').click();
    await page.getByRole('button',{name:new RegExp(id,'i')}).click();
    if(pick){
      await btn('Pick on path').click();
      const a=await point('ex3.optic'),b=await point('ex4.optic');
      await page.mouse.click((a[0]+b[0])/2,(a[1]+b[1])/2);
    }else{
      await choose('Beam location','ex3.optic>ex4.optic');
      await btn('Place card').click();
    }
    await wait(id=>!!spectroscopy.state.cards[id],id);
    assert.equal(await page.inputValue('#detector'),id+'.optic');
    assert(!await green());
    assert(!await page.evaluate(()=>spectroscopy.result.signals['spec.ccd']));
  }
  async function parkCard(){
    await page.locator('#card-park').click();
    await wait(()=>spectroscopy.result.signals['spec.ccd']?.plPower>0);
    assert.equal(await page.inputValue('#detector'),'spec.ccd');
    assert(Math.abs(await pl()/aligned-1)<.001);
  }
  await placeCard('vrc2',true);
  const spotUV=()=>page.evaluate(()=>spectroscopy.result.signals['vrc2.optic'].uv);
  assert(Math.hypot(...await spotUV())<.001);
  const reticle=()=>page.locator('#screen').evaluate(c=>
     c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data[1]);
  const bright=await reticle();
  const position=await page.evaluate(()=>spectroscopy.state.sites['vrc2.optic'].p);
  const before=await page.textContent('#card-status');
  await page.locator('#card-adjust').click();
  const tip=page.locator('[type=number][data-joint="ex3.tip"]');
  await tip.fill('180');await tip.press('Enter');await at('ex3.tip',180);
  assert(Math.hypot(...await spotUV())>.4,'Steering the mirror must move the spot');
  assert.deepEqual(await page.evaluate(()=>spectroscopy.state.sites['vrc2.optic'].p),position);
  assert.notEqual(await page.textContent('#card-status'),before);
  assert(await reticle()<bright-20,'Card monitor must show the spot moving off the reticle');
  await tip.fill('0');await tip.press('Enter');await at('ex3.tip',0);
  await parkCard();
  await placeCard('vrc7');
  assert.match(await page.textContent('#card-status'),/out of band/i);
  assert(!await page.evaluate(()=>spectroscopy.result.signals['vrc7.optic']));
  await parkCard();
  console.log('Montana: steering moves the spot on a fixed VRC2; VRC7 blocks 532 nm without a spot; parking restores CCD');

  // Open by the pull handle, select a stored post, and close by the front panel.
  await frame('drawer');
  const handle=()=>point('drawer.tray',0,[0,-107.3,32]);
  const postY=()=>page.evaluate(()=>spectroscopy.state.poses['kit_post.root'].p[1]);
  const stored=await postY();
  await page.keyboard.down('Shift');await page.mouse.click(...await handle());await page.keyboard.up('Shift');
  assert.equal(await page.inputValue('#parts'),'drawer');
  await page.mouse.dblclick(...await handle());
  await page.waitForTimeout(400);
  assert.equal(await value('drawer.pull'),0,'Inspection must not extend the drawer');
  await page.mouse.click(...await handle());await at('drawer.pull',180);
  assert(Math.abs(await postY()-stored+180)<.01);
  await page.mouse.click(...await point('kit_post.root',0,[38,0,0]));
  assert.equal(await page.inputValue('#parts'),'kit_post');
  await page.waitForTimeout(400);
  assert.equal(await value('drawer.pull'),180,'Picking a loose part must not close the drawer');
  await page.mouse.click(...await point('drawer.tray',0,[68,-78,47]));await at('drawer.pull',0);
  assert(Math.abs(await postY()-stored)<.01);
  console.log('Montana: drawer handle and front toggle extension; stored post follows and selects independently');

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
  await frame('x3');
  await page.mouse.click(...await point('x3.green'));await light('x3.green',false);
  await light('x3.red',true);
  for(const on of [true,false]){
    await page.mouse.click(...await point('x3.red',420));
    await light('x3.green',on);await light('x3.red',on);
  }
  console.log('InSight: individual aperture and dual-output housing switches OK');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
