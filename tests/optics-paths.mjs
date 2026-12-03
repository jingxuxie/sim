// Browser engine, actual machine models and readouts; no rendering required.
// Run with: node tests/optics-paths.mjs
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import load from '../vendor/mujoco/mujoco.js';
import {Mechanics} from '../optics/mechanics.mjs';
import {trace} from '../optics/trace.mjs';
import {cameraImage,spectrumBins} from '../optics/readout.mjs';

const mj=await load();
for(const name of ['montana','atto-free','atto-fiber']){
  const read=ext=>gunzipSync(readFileSync(new URL(`../optics/data/${name}.${ext}.gz`,import.meta.url))).toString();
  const spec=JSON.parse(read('json'));
  const lab=new Mechanics(mj,read('xml'),spec);
  function path(q={},preset=0,settings={}){
    lab.reset(preset);lab.set(q);
    const result=trace(spec,{...lab.observe(),settings:{...spec.presets[preset].settings,...settings}});
    assert(!result.limited);
    return result;
  }
  spec.presets.forEach(({title,detector},i)=>{
    const {signals}=path({},i);
    const signal=signals[detector];
    assert(signal?.power>1e-12,name+' · '+title+' is dark');
    if(detector==='flir.optic')assert(signal.reflectedPower>0);
    if(detector.endsWith('.ccd')||detector==='streak.streak')assert(signal.plPower>0);
  });

  const initial=path(),signal=initial.signals['spec.ccd'];
  const bins=spectrumBins(signal);
  assert(Math.abs(bins.pl.reduce((a,b)=>a+b)/signal.plPower-1)<1e-6);
  const switched=path({'spec.port_out':0});
  assert(switched.signals['spec.cmos']?.plPower>0&&!switched.signals['spec.ccd']);
  const plPixel=run=>run.signals['spec.ccd'].lines.find(l=>l.pl).pixel;
  assert(Math.abs(plPixel(path({'spec.grating':.2}))-plPixel(initial))>.1);
  assert(!(path({'spec.grating':6}).signals['spec.ccd']?.plPower>0));
  assert(path({'cryo.x':.02}).signals['cryo.sample'].emitted<1e-11);

  // Steering screws on a different incoming fold in each apparatus.
  // Independent effects, observed at the sample itself.
  const fold=name==='montana'?'ex1':name==='atto-free'?'up1':'f1';
  const [a,b]=['tip','tilt'].map(j=>path({[fold+'.'+j]:15}).signals['cryo.sample'].uv);
  assert(Math.abs(a[0]*b[1]-a[1]*b[0])>1e-7);

  if(name==='atto-free'){
    const dz=(from,to)=>initial.segments.find(s=>s.from===from&&s.to===to);
    const up=dz('up1.optic','up2.optic'),down=dz('down1.optic','down2.optic');
    assert(up.b[2]-up.a[2]>200&&down.b[2]-down.a[2]<-200);
    assert(!path({'shutter.flip':0}).signals['cryo.sample']);
    assert(path({'vnd.rotate':170}).signals['spec.ccd'].plPower<.01*signal.plPower);
    const edge=path({'vnd.rotate':270}).hits['vnd.optic'];
    assert(edge.length>=2&&edge.every(h=>h.od===4),'Coincident rays must see the same coating edge');
  }
  if(name==='atto-fiber'){
    lab.reset(0);
    assert.throws(()=>lab.set({'cold_i.arc':1}),/fork bolt/);
    const old=lab.d.qpos.slice();
    assert.throws(()=>lab.set({'cold_i.arc':6,'cold_i.clamp':90}),/Mount blocked/);
    assert.deepEqual(lab.d.qpos,old,'An obstructed command must restore the bolt, fork and optic');
    assert(Math.abs(path({'quarter.rotate':45}).signals['cryo.sample'].stokes[3])>.999);
    assert(!path({'chop2.rotate':18}).signals['cryo.sample']);
    assert(!path({'spec.port_in':0}).signals['spec.ccd']);
  }else{
    const stage=name==='montana'?'objective_l.stage':'focus.stage';
    const transmission=mm=>path({'spec.slit':.02,[stage]:mm}).signals['spec.ccd'].plPower;
    assert(transmission(9)<.95*transmission(0));
  }

  // Image detail depends on the actual axial sample position.
  const imagingLED=name==='montana'?'led1.optic':'led.optic';
  const imagePreset=spec.presets.findIndex(p=>p.settings[imagingLED]?.on);
  const focus=name==='montana'?'cryo.y':'cryo.z';
  function detail(mm){
    const run=path({[focus]:mm},imagePreset);
    const {data,width}=cameraImage(run.signals['flir.optic'],run);
    let sum=0;
    for(let i=4;i<data.length;i+=4)
      if((i/4)%width)sum+=(data[i]-data[i-4])**2;
    return sum;
  }
  assert(detail(.04)<.8*detail(0));

  if(name==='montana'){
    // With the combiner in, PL can reach an unpowered LED from the
    // sample. That return must not illuminate the field on the camera.
    const mixed=spec.presets.findIndex(p=>p.settings['led2.optic']?.on);
    const noLaser={'green.optic':{on:false}};
    const laser=path({},mixed,{'led2.optic':{on:false}});
    assert(laser.hits['led2.optic'].some(h=>h.pl));
    function fieldDetail(run){
      const {data,width,height}=cameraImage(run.signals['flir.optic'],run);
      const row=width*(height/2),middle=width/2;
      const field=[];
      for(let x=middle/2;x<middle-20;x++)field.push(data[4*(row+x)]);
      return {contrast:Math.max(...field)-Math.min(...field),center:data[4*(row+middle)]};
    }
    const spot=fieldDetail(laser),lit=fieldDetail(path({},mixed));
    const led=fieldDetail(path({},mixed,noLaser));
    assert(spot.contrast<6 && spot.center>230);
    assert(lit.contrast>20 && lit.center>230);
    assert(led.contrast>20 && led.center<180,'LED alone should resolve the specimen without a laser spot');
    assert(!path({'led2_bs.flip':90},mixed,noLaser).signals['flir.optic']);

    // The upper white lamp traverses the excitation telescope. Its
    // bandwidth does not imply wide-field imaging or broadband PL.
    const lampRoute=spec.presets.findIndex(p=>p.detector==='flir.optic'&&p.q['pump_pick.flip']===90);
    const lamp=path({},lampRoute),lampView=fieldDetail(lamp);
    const incidence=lamp.signals['cryo.sample'];
    assert.equal(incidence.lines.length,1);
    assert.equal(incidence.lines[0].source,'wl.optic');
    assert(incidence.lines[0].broadband&&incidence.lines[0].fwhm>100);
    assert(Math.hypot(...incidence.stokes.slice(1))<.001);
    assert(incidence.radius<.005 && lampView.center>230 && lampView.contrast<6);
    const stopped=path({},lampRoute,{'cryo.objective':{radius:1}}).signals['cryo.sample'];
    assert(stopped.power<incidence.power && stopped.radius>1.5*incidence.radius,
      'Halving the overfilled pupil should dim and broaden the spot');
    const defocused=path({'cryo.y':.010},lampRoute).signals['cryo.sample'];
    assert(defocused.radius>2*incidence.radius && defocused.emitted<incidence.emitted);

    const both=spec.presets.findIndex(p=>p.settings['led2.optic']?.on&&p.q['pump_pick.flip']===90);
    const run=path({},both),combined=fieldDetail(run);
    assert(combined.contrast>20 && combined.center>230);
    const reflected=run.signals['flir.optic'].lines.filter(l=>l.reflected);
    assert(reflected.some(l=>l.source==='wl.optic'&&l.broadband&&!l.imaging.wide));
    assert(reflected.some(l=>l.source==='led2.optic'&&l.broadband&&l.imaging.wide));
    assert(run.segments.every(l=>!l.pl||(!l.broadband&&!l.extended)));

    // Photon noise must depend on the measured return path. Merely
    // powering up an LED with its combiner out cannot add background.
    const contam=(on,flip=0)=>path({'led2_bs.flip':flip,'nd1.rotate':300},0,
        {'led2.optic':{on}}).signals['spec.ccd'].spectrum;
    const clean=contam(false),noisy=contam(true),isolated=contam(true,90);
    assert(noisy.ledPower>80e-6 && noisy.plSNR<4 && clean.plSNR>10);
    assert.equal(noisy.wanted,clean.wanted,'Same pump photons');
    assert(noisy.noise>clean.noise*3);
    assert(!isolated.ledPower && isolated.plSNR>clean.plSNR);

    const narrow=path({'spec.slit':.02}).signals['spec.ccd'];
    assert(narrow.plPower<.65*signal.plPower && narrow.spectrum.resolution<.6*signal.spectrum.resolution);
    assert(Math.abs(path({'spec.slit':1}).signals['spec.ccd'].spectrum.resolution-signal.spectrum.resolution)<.001,
      'An underfilled slit should no longer control resolution');

    // Do not spread a clipped white continuum back out into rejected bands.
    const band=path({'pump_pick.flip':90},0,
        {'cw0.optic':{slots:[{min:681}]},'cw1.optic':{slots:[{max:692}]}}).signals['spec.ccd'];
    const sliced=spectrumBins(band);
    assert(!band.plPower && band.reflectedPower>1e-6);
    assert(Math.abs(sliced.other.reduce((a,b)=>a+b)/band.power-1)<1e-6);
    sliced.other.forEach((p,i)=>{
      const nm=sliced.center+sliced.span*((i+.5)/sliced.other.length-.5);
      if(nm<680.8||nm>692.2)assert.equal(p,0);
    });
    assert(sliced.observed.some((p,i)=>p!==sliced.other[i]));
    assert.deepEqual(sliced.observed,spectrumBins(band).observed);

    // Move a free card into the green laser's first leg, still upstream
    // of the cleanup filter. The solver must follow the measured pose.
    const leg=initial.segments.find(l=>l.from==='green.optic');
    const center=leg.a.map((a,i)=>(a+leg.b[i])/2);
    function release(tool,pose){
      lab.reset(0);
      const {m,d}=lab;
      const j=mj.mj_name2id(m,mj.mjtObj.mjOBJ_JOINT.value,tool+'.pose');
      const eq=mj.mj_name2id(m,mj.mjtObj.mjOBJ_EQUALITY.value,tool+'.park');
      assert(j>=0&&eq>=0&&d.eq_active[eq]);
      d.eq_active[eq]=0;
      d.qpos.set(pose,m.jnt_qposadr[j]);
      mj.mj_forward(m,d);
      assert.equal(d.ncon,0);
    }
    function card(tool,{u=0,v=0,back=false,wavelength=532,fwhm=0}={}){
      const p=[center[0]-u,center[1],center[2]-v].map(x=>x/1000);
      release(tool,[...p,back?0:1,0,0,back?1:0]);
      const run=trace(spec,{...lab.observe(),settings:{'green.optic':{wavelength,fwhm}}});
      const id=tool+'.optic',hit=run.hits[id]?.[0];
      if(hit)assert(!run.signals['cryo.sample']&&!run.signals['spec.ccd']);
      return {hit,spot:run.signals[id],ccd:run.signals['spec.ccd']};
    }
    const target=card('vrc3',{u:20.15,v:-8.75});
    assert(target.spot.power>.99 && Math.abs(target.spot.uv[0]-20.15)<1e-6);
    assert.equal(card('vrc7').hit.reason,'band');
    assert(card('vrc7',{wavelength:700}).spot);
    assert.equal(card('vrc2',{wavelength:720}).hit.reason,'band');
    assert(card('vrc2',{wavelength:800}).spot);
    const wide=card('vrc2',{wavelength:720,fwhm:188}).spot;
    // Boundaries ~1 sigma from center: ~32% of the spectrum is accepted.
    assert(wide.lines.length===2 && wide.power>.30 && wide.power<.33);
    assert.equal(card('vrc2',{back:true}).hit.reason,'back');
    assert.equal(card('vrc2',{v:32}).hit.reason,'frame');
    assert(card('vrc2',{v:66.15}).ccd?.plPower>0,'Light goes through the lanyard slot');
    assert(card('vrc2',{u:26.5,v:-15}).ccd?.plPower>0,'Light clears the rounded corner');

    // A 1.1 mm card falling flat must rest on top of the table.
    release('vrc2',[.65,1.88,.20,Math.SQRT1_2,-Math.SQRT1_2,0,0]);
    lab.step(300);
    assert(Math.abs(lab.observe().sites['vrc2.optic'].p[2]-1.1)<.05);

    // The manual browser clock should agree with passive MuJoCo descent
    // and preserve the actual carried pose when supported or re-tightened.
    const height=()=>lab.value('entry.height'),loose={'entry.screw':540};
    lab.reset(0);lab.set(loose);
    lab.step(100);
    const bare=height();
    assert(bare < -1.3 && bare > -2.3);
    lab.reset(0);lab.set(loose);
    for(let i=0;i<8;i++)lab.advance(.025);
    assert(Math.abs(height()-bare)<.01);
    const held=height(),support=new Set(['entry']);
    assert(lab.falling()&&!lab.falling(support));
    lab.advance(.5,support);
    assert.equal(height(),held);
    lab.set({'entry.screw':0});lab.advance(.5);
    assert.equal(height(),held);assert(!lab.falling());
    lab.set(loose);lab.advance(3);
    assert.equal(height(),-10);assert(!lab.falling());
  }
  console.log(name+': '+spec.presets.length+' detection paths, steering, spectrum and focus OK');
  lab.d.delete();lab.m.delete();
}
