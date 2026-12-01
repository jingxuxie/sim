const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),out=process.env.LAB_TEST_OUTPUT||path.join(root,'test-results'),url=process.env.LAB_TEST_URL||'http://localhost:8000/';
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox','--no-proxy-server']});
 const page=await browser.newPage();page.on('crash',()=>{console.error('Page crashed');process.exit(2);});
 const checks=[];
 try{
  await page.goto(url,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.viewerReady);
  const result=await page.evaluate(async()=>{
   const {BrowserRuntime}=await import('./runtime.js'),catalog=JSON.parse(document.getElementById('instrument-catalog').textContent).instruments;
   const rt=new BrowserRuntime(()=>{},()=>{},e=>console.error(e)),checks=[];
   const check=(name,ok,evidence={})=>{checks.push({check:name,passed:!!ok,...evidence});if(!ok)throw Error(name+' '+JSON.stringify(evidence));};
   const open=async id=>{await rt.open(catalog.find(x=>x.id===id));return rt.request('step',{seconds:.05});};
   const step=(action,seconds=1)=>rt.request('step',{action,seconds});
   await open('afm');
   let s=await step({drawer_travel:.1,door_angle:-1.8},.5);
   check('AFM locked door and scanner commands rejected',s.guard_events.length===2&&Math.abs(s.q.drawer_travel)<.0001&&Math.abs(s.q.door_angle)<.01);
   await step({door_latch_angle:1.1},1.5);await step({door_angle:-1.8},3.5);await step({scanner_latch_angle:1.2},1.5);
   s=await step({drawer_travel:.1},3);
   check('AFM release sequence opens scanner',s.q.drawer_travel>.09&&s.q.door_angle<-1.3);
   s=await step({cantilever_lift:0},.8);const holderRest=s.sites.cantilever_mount[2];
   s=await step({cantilever_lift:.5},2.5);
   check('AFM positive holder lift raises the probe nose clear of the scanner',s.q.cantilever_lift>.45&&s.sites.cantilever_mount[2]-holderRest>.006,{measured_rad:s.q.cantilever_lift,nose_rise_m:s.sites.cantilever_mount[2]-holderRest});
   s=await step({cantilever_lift:0},2);
   check('AFM holder returns to the scanner seat',Math.abs(s.q.cantilever_lift)<.015&&Math.abs(s.sites.cantilever_mount[2]-holderRest)<.0003);
   s=await step({door_angle:0,scanner_latch_angle:0},1);
   check('AFM drawer must return before door closure or scanner relatch',s.q.drawer_travel>.09&&s.q.door_angle<-1.1&&s.q.scanner_latch_angle>.65);
   await step({drawer_travel:0},3);await step({scanner_latch_angle:0},1.5);await step({door_angle:0},3.5);
   s=await step({door_latch_angle:0},1.5);
   check('AFM complete close and relatch sequence',s.q.drawer_travel<.002&&Math.abs(s.q.door_angle)<.025&&s.q.scanner_latch_angle<.15&&s.q.door_latch_angle<.15);
   await open('bonder');
   const bonderMeta=await (await fetch(catalog.find(x=>x.id==='bonder').metadata)).json();
   for(const [axis,limits] of Object.entries({x:[-.035,.035],y:[-.015,.015],z:[-.021,.006]})){
    const declared=bonderMeta.links['handle_'+axis].joint.range,output=bonderMeta.links['tool_'+axis].joint.range;
    check('Bonder '+axis+' declared travel matches the validated reconstructed envelope',declared.every((v,i)=>Math.abs(v-limits[i])<1e-10)&&output.every((v,i)=>Math.abs(v-limits[i]/8)<1e-10),{handle_range_m:declared,tool_range_m:output});
    for(const [side,target] of [[0,-1e9],[1,1e9]]){
     await rt.request('command',{action:{['handle_'+axis+'_travel']:target}});s=await rt.request('snapshot');
     check('Bonder '+axis+' command clamps at '+(side?'upper':'lower')+' reconstructed stop',Math.abs(s.targets['handle_'+axis+'_travel']-limits[side])<1e-10,{target_m:s.targets['handle_'+axis+'_travel'],stop_m:limits[side]});
    }
   }
   await rt.request('reset');
   for(const target of [-.035,.035]){
    s=await step({handle_x_travel:target},2.5);
    check('Bonder measured X travel remains inside its cavity envelope at '+target+' m',Math.abs(s.q.handle_x_travel-target)<.0003&&Math.abs(s.q.tool_x_travel-s.q.handle_x_travel/8)<.00004,{handle_m:s.q.handle_x_travel,tool_m:s.q.tool_x_travel});
   }
   for(const asset of ['nikon','zeiss','transfer','probe']){
    await open(asset);
    if(asset==='nikon'){
     const dark=await rt.request('specimen',{channel:'eyepiece'});
     check('Nikon shutter initially blocks the eyepiece',dark.optical_status==='shutter_closed'&&dark.throughput===0);
     await step({shutter_travel:.003,nd4_travel:.006,nd8_travel:.006,nd16_travel:.006},.6);
    }
    for(const position of [0,.006,.012]){
     await step({light_path_travel:position},.6);
     const cam=await rt.request('specimen',{channel:'camera'}),eye=await rt.request('specimen',{channel:'eyepiece'});
     const fraction=position===0?0:position===.012?1:asset==='nikon'?.8:.5;
     // XML range serialization and source-knob settling introduce tiny
     // floating-point differences even at full illumination.
     check(asset+' optical routing '+position+' m',Math.abs(cam.throughput-fraction)<1e-8&&Math.abs(eye.throughput-(1-fraction))<1e-8&&cam.indexed&&eye.indexed,{camera_throughput:cam.throughput,eyepiece_throughput:eye.throughput});
     for(const [channel,frame] of [['camera',cam],['eyepiece',eye]]){
      const image=new Image();image.src=frame.image;await image.decode();
      const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
      const pixels=ctx.getImageData(0,0,256,256).data;let energy=0;for(let i=0;i<pixels.length;i+=4)energy+=pixels[i]+pixels[i+1]+pixels[i+2];
      check(asset+' '+channel+' actual image pixels at '+position+' m',frame.throughput===0?energy===0:energy>0,{pixel_sum:energy});
     }
    }
    await step({light_path_travel:.003},.5);
    const transit=await rt.request('specimen',{channel:'camera'});
    if(asset==='nikon'){
     check('Nikon selector transit partially blocks the camera',transit.optical_status==='splitter_in_transit'&&
       !transit.indexed&&transit.throughput>0&&transit.throughput<.8&&transit.blocked_fraction>0,
       {throughput:transit.throughput,blocked_fraction:transit.blocked_fraction});
     await step({coarse:-1.6*2*Math.PI},2);
     await step({light_path_travel:.012,turret:2},2);
     const frame=await rt.request('specimen',{channel:'camera'});
     check('Nikon empty objective socket is dark',frame.optical_status==='empty_objective_port'&&frame.throughput===0);
     // Start with the loaded, aligned star and move 0.5 mm below the
     // measured 5× focus. Rail zero need not coincide with best focus.
     await rt.request('task',{task:'nikon.switch',seed:0,run:false,paused:true});
     const atFocus=await step({},.5),focused=await rt.request('specimen',{channel:'camera'});
     await step({coarse:atFocus.q.coarse_angle-.1*2*Math.PI});
     const defocused=await rt.request('specimen',{channel:'camera'});
     check('Measured Nikon focus changes star sharpness',focused.star_visible&&focused.accepted&&
       defocused.reasons.includes('out_of_focus')&&focused.sharpness>defocused.sharpness*2,
       {focused:focused.sharpness,defocused:defocused.sharpness});
    }else check(asset+' selector transit blocks image',transit.optical_status==='splitter_in_transit'&&transit.throughput===0);
   }
   await open('transfer');
   await rt.request('command',{action:{sample_theta_angle:Math.PI}});
   s=await rt.request('snapshot');
   check('Transfer attached-service envelope rejects unsupported coarse rotation',s.targets.sample_theta_angle===0&&s.guard_events.at(-1).reason.includes('Attached'));
   const edge=await rt.request('command',{action:{sample_theta_angle:-Math.PI/2}});
   s=await rt.request('snapshot');
   check('Transfer attached-service envelope accepts its boundary',s.targets.sample_theta_angle===-Math.PI/2);
   await rt.request('reset');
   let accepted=await rt.request('command',{action:{rotation_fine_knob_angle:2*Math.PI}});
   s=await rt.request('snapshot');
   check('Transfer fine micrometer requires the coarse clamp',s.targets.rotation_fine_knob_angle===0&&s.guard_events.at(-1).reason.includes('Lock the coarse'));
   s=await step({sample_theta_angle:.2},1.5);const coarse=s.q.sample_theta_angle;
   check('Transfer released coarse ring rotates',Math.abs(coarse-.2)<.003,{measured_rad:coarse,target_rad:.2,q:s.q,targets:s.targets,guards:s.guard_events});
   await step({rotation_lock_angle:Math.PI/2},1.5);
   accepted=await rt.request('command',{action:{sample_theta_angle:.4}});
   s=await step({rotation_fine_knob_angle:2*Math.PI},2);
   const expected=.000635/.0413;
   check('Transfer locked ring holds while tangent micrometer turns',accepted.guard_events.at(-1).reason.includes('Release the rotation')&&Math.abs(s.q.sample_theta_angle-coarse)<.003&&Math.abs(s.q.sample_fine_angle-expected)<.0004,{coarse_rad:s.q.sample_theta_angle,fine_rad:s.q.sample_fine_angle});
   check('Transfer fine spindle advances 0.635 mm per turn',Math.abs(s.q.rotation_fine_spindle_travel-.000635)<.00002);
   await step({rotation_lock_angle:0},1.5);
   accepted=await rt.request('command',{action:{rotation_fine_knob_angle:0}});
   check('Transfer released clamp disengages fine adjustment',accepted.guard_events.at(-1).reason.includes('Lock the coarse'));
   await rt.request('reset');await step({illumination_angle:0},2.5);
   let frame=await rt.request('specimen',{channel:'camera'});
   check('Transfer dimmer changes measured optical throughput',Math.abs(frame.throughput-.1)<.002,{throughput:frame.throughput});
   await step({illumination_power_angle:0},1.5);frame=await rt.request('specimen',{channel:'camera'});
   check('Transfer source power blacks out microscope',frame.throughput===0&&frame.optical_status==='illuminator_off');
   await step({illumination_power_angle:.35,illumination_angle:1.5*Math.PI},2.5);frame=await rt.request('specimen',{channel:'camera'});
   check('Transfer source restores full illumination',frame.throughput>.998);
   s=await step({stamp_tilt_angle:.035},3);
   check('Transfer tilt drives the visible goniometer screw',Math.abs(s.q.stamp_tilt_angle-.035)<.0015&&Math.abs(s.q.goniometer_knob_angle*.0005/(2*Math.PI*.035)-s.q.stamp_tilt_angle)<.0001);
   await open('probe');frame=await rt.request('specimen',{channel:'camera'});
   check('Probe image uses the photographed 5× / NA 0.14 objective',frame.magnification===5&&frame.na===.14);
   await open('tweezers');await step({jaw_left_angle:-1e9},.01);s=await rt.request('snapshot');
   check('Jaw command clamps to physical actuator range',s.targets.jaw_left_angle>=-.052);
   let rejected=false;try{await rt.request('command',{action:{jaw_left_angle:NaN}});}catch{rejected=true;}
   check('Nonfinite commands rejected',rejected);
   rt.close();return checks;
  });
  checks.push(...result);
 }finally{await browser.close();}
 const report={url,engine:'MuJoCo 4.0.1 WASM',checked_utc:new Date().toISOString(),checks,passed:checks.every(x=>x.passed)};
 fs.writeFileSync(out+'/mechanisms.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
})().catch(e=>{console.error(e);process.exit(1);});
