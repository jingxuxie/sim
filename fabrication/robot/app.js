import {FlexibleDetails} from '../../flexible-details.js?v=speed7';
import {ContactOverlay} from '../../contact-overlay.js?v=alignment6';
import {BrowserRuntime} from '../../runtime.js?v=stand1';
import {BenchPanel,readable} from '../../nikon-panel.js?v=bench9';
import {instrumentReadouts} from '../../instrument-controls.js?v=bench9';
import {addPads} from '../../mounting-pads.js?v=bench9';
window.viewerBooted=true;
const $=id=>document.getElementById(id), fmt=(x,d=3)=>Number(x).toFixed(d);
let instruments=[],current=null,renderer=null,scene,camera,orbit,model=null,ground=null,THREE,ready=false,selection=0,lastState=null,photograph=false;
let flexibleDetails,contactOverlay,nikonPanel,hose,paintPads,robotCameras,cameraDepth;
const isShoulderView=view=>view==='overhead'||view.startsWith('aim:');
let sceneReflections=null,reflectionSetupError=null,poseRevision=0;
let viewDirty=true,poseNodes={},inspectionLight,composer,occlusion,reflections,studio,renderFrames=0,modelAbort=null;const baseURL=new URL('./',location.href).href;
let gpuFrame=null,completedFrame=0,gpuSyncSupported=true,modelLoading=false,modelReady=false;
let environmentReady=Promise.resolve(),colorGradeReady=Promise.resolve(),photoRenderer=null,photoAbort=null,photoToken=0,photoGeneration=0;
let renderMode='fast',photoAutoPaused=false,photoPaused=false,photoCameraDirty=false,orbitActive=false,lastOrbitTime=0;
let photoSession=null,physicsActions=Promise.resolve();
let liveMode='fast',lastPoseTime=-Infinity,lastControlTime=-Infinity,movingFrame=false,refiningFrame=false,fullFrameRequested=false;
let MotionGlass,motionGlass,liveTarget,outputPass,qualityRequest=0,displayPose=null;
let liveStudio,liveLighting,LiveStudio,studioReady,software=false,checkDetailedFrame;
const photoSampleLimit=512;
function error(message){$('error').hidden=!message;$('error').textContent=message;}
let physicsReady=false,cameraEnabled=false,operationBusy=false;
const handlers=[s=>state(s),message=>{$('physics-status').textContent=message;},message=>error('Simulator stopped: '+message)];
let runtime=new BrowserRuntime(...handlers),robotUI,robotControls,updateArm,robotDetail;
window.lab={
 get runtime(){return runtime;},
 get reflections(){
  if(!sceneReflections)return {enabled:false,ready:false,failed:!!reflectionSetupError,lastError:reflectionSetupError};
  const stats=sceneReflections.stats;
  if(renderMode==='interactive'&&stats.curved.probes.length&&!stats.curved.failed&&sceneReflections.lastCurvedPose!==poseRevision)stats.curved.pending=true;
  return stats;
 },
 get state(){return lastState;},
 get rendering(){return {submitted:renderFrames,completed:completedFrame,pending:!!gpuFrame,motion:movingFrame,refining:refiningFrame,
   software,triangles:renderer?.info.render.triangles,width:renderer?.domElement.width,height:renderer?.domElement.height};},
 get contactShapes(){return contactOverlay?.data;},
 captureRGBD({ideal=false}={}){
  if(!modelReady||modelLoading||!lastState?.poses||!current?.robot||!cameraDepth?.through||!liveStudio)
    throw Error('Select a robot camera and wait for its measured pose.');
  applyPoses(lastState.poses,true);updateFlexiblePose(true);syncProjection();
  viewDirty=true;
  return cameraDepth.capture(liveStudio,camera,poseRevision,lastState.time,ideal);
 },
 setPhotoDenoise(enabled){if(!photoRenderer?.ready)return false;photoRenderer.setDenoise(enabled);viewDirty=true;return true;},
 get photoRendering(){return {mode:renderMode,generation:photoGeneration,ready:!!photoRenderer?.ready,samples:photoRenderer?.samples||0,limit:photoSampleLimit,preparing:!!photoAbort,stats:photoRenderer?.stats};},
 renderCurrentFrame(){
  if(!modelReady||photograph||modelLoading)return Promise.resolve(false);
  fullFrameRequested=viewDirty=true;
  return finishFrame(renderFrames+1,selection);
 }
};
function qualityStatus(message){const el=$('render-quality-status');if(el&&el.textContent!==message)el.textContent=message;}
function qualityAvailability(){const el=$('render-quality');if(el)el.disabled=!current||!physicsReady||!modelReady||modelLoading;}
function currentSelection(token,asset){return token===selection&&current?.id===asset;}
// Serialize UI mutations, including automatic photo pauses and their undo.
// A cancelled preparation may still have a pause reply in flight; its undo
// must follow that reply, before a subsequent user control or photo request.
function queuePhysics(action,token=selection,asset=current?.id){
 const result=physicsActions.catch(()=>{}).then(()=>currentSelection(token,asset)&&physicsReady?action():undefined);
 physicsActions=result.catch(()=>{});return result;
}
function restorePhotoPause(session){
 if(!session)return Promise.resolve();
 return queuePhysics(async()=>{
  if(!session.autoPaused||!lastState?.paused)return;
  session.autoPaused=false;
  const s=await runtime.request('pause');if(currentSelection(session.selection,session.asset))state(s);
 },session.selection,session.asset).catch(e=>{if(currentSelection(session.selection,session.asset))error('Could not resume physics: '+e.message);});
}
function stopPhoto(){
 const session=photoSession;photoSession=null;
 photoToken++;photoGeneration++;photoAbort?.abort();photoAbort=null;
 session?.abort.abort();
 photoRenderer?.dispose();photoRenderer=null;renderMode=liveMode;photoAutoPaused=false;photoPaused=false;
 $('render-quality').value=liveMode;
 qualityStatus(liveMode==='fast'?(software?'Live · software graphics':'Live · full resolution'):'Studio · shadows and scene reflections refine at rest.');viewDirty=true;
 return session;
}
async function setRenderQuality(mode){
 const request=++qualityRequest;
 if(mode!=='fast'&&!studioReady){
   qualityStatus('Loading studio lighting…');
   studioReady=prepareStudio();
 }
 if(mode!=='fast'){
   await studioReady;
   if(request!==qualityRequest||!modelReady)return;
   if(!studio.environment)studio.buildEnvironment();
   studio.dirty=true;
 }
 if(mode==='interactive'||mode==='fast'){
  liveMode=mode;
  checkDetailedFrame=mode==='interactive';
  if(mode==='fast')sceneReflections?.disposeModel();
  await restorePhotoPause(stopPhoto());
  return;
 }
 if(!model||!modelReady||modelLoading||!physicsReady){$('render-quality').value=renderMode;return;}
 if(renderMode==='photo'&&photoSession)return;
 stopPhoto();renderMode='photo';$('render-quality').value='photo';
 const token=++photoToken,asset=current.id,selectionToken=selection,abort=new AbortController();photoAbort=abort;
 const session=photoSession={selection:selectionToken,asset,abort,autoPaused:false};
 const valid=()=>token===photoToken&&currentSelection(selectionToken,asset)&&photoSession===session&&!abort.signal.aborted;
 photograph=false;$('poster').hidden=true;
 if(contactOverlay?.root.visible){contactOverlay.root.visible=false;$('contact-view').setAttribute('aria-pressed','false');$('contact-view').textContent='Contact shapes';}
 qualityStatus('Preparing photo quality… The first frame can take a moment.');
 try{
  await queuePhysics(async()=>{
   if(!valid())return;
   if(!lastState?.paused){
    session.autoPaused=true;photoAutoPaused=true;
    const s=await runtime.request('pause');
    if(currentSelection(selectionToken,asset))state(s);
   }
   if(valid())photoPaused=true;
  },selectionToken,asset);
  if(!valid())return;
  const [{ProgressiveRenderer},,colorGrade]=await Promise.all([import('../../progressive-renderer.js?v=lighting2'),environmentReady,colorGradeReady]);
  if(!valid())return;
  const candidate=new ProgressiveRenderer(renderer,{onStatus:message=>{if(valid())qualityStatus(typeof message==='string'?message:message.message||'Preparing photo quality…');}});
  photoRenderer=candidate;
  updateFlexiblePose(true);syncProjection();
  await candidate.prepare(scene,camera,{environment:studio.pathEnvironment,environmentIntensity:studio.pathEnvironmentIntensity??.42,environmentRotation:studio.pathEnvironmentRotation,colorGrade,signal:abort.signal});
  if(!valid()){candidate.dispose();return;}
  photoAbort=null;photoCameraDirty=true;viewDirty=true;photoGeneration++;
  qualityStatus('Physics paused · refining lighting. Drag to inspect another angle.');
 }catch(e){
  if(!valid())return;
  console.warn('Photo quality unavailable; keeping the interactive renderer.',e);
  const cancelled=stopPhoto();qualityStatus('Photo quality unavailable on this device. Interactive view is ready.');
  await restorePhotoPause(cancelled);
 }
}
function frameReady(){
 const gl=renderer.getContext();
 if(gl.isContextLost()){if(gpuFrame)gl.deleteSync(gpuFrame.sync);gpuFrame=null;viewDirty=true;return false;}
 if(!gpuFrame)return true;
 const status=gl.clientWaitSync(gpuFrame.sync,0,0);
 if(status===gl.TIMEOUT_EXPIRED)return false;
 gl.deleteSync(gpuFrame.sync);completedFrame=gpuFrame.id;gpuFrame=null;
 if(status===gl.WAIT_FAILED){gpuSyncSupported=false;console.warn('GPU synchronization unavailable; using normal rendering.');}
 return true;
}
// Keep the room lights, metal response and display transform. While moving,
// bypass the screen-space passes, which require fresh view-space depth and
// normals, and reuse the last world-space reflection captures.
function renderLivePreview(moving){
 if(liveStudio&&liveMode==='fast'){
   if(current?.robot&&cameraDepth?.through&&renderMode==='fast')
     cameraDepth.display(liveStudio,camera,poseRevision,moving);
   else liveStudio.render(renderer,scene,camera,poseRevision,moving);
   return;
 }
 studio.areaShadows.resolved.value=false;
 if(!composer){renderer.render(scene,camera);return;}
 occlusion.active.value=false;
 const {width:w,height:h}=renderer.domElement;
 liveTarget??=new THREE.WebGLRenderTarget(w,h,{type:THREE.HalfFloatType,samples:4});
 liveTarget.setSize(w,h);
 try{
  renderer.setRenderTarget(liveTarget);
  motionGlass.render(()=>renderer.render(scene,camera));
  outputPass.renderToScreen=true;outputPass.render(renderer,null,liveTarget);
 }finally{renderer.setRenderTarget(null);occlusion.active.value=true;}
}
function renderView(preview=false){
 const refine=renderMode==='photo'&&photoRenderer?.ready&&!orbitActive&&performance.now()-lastOrbitTime>240;
 if(refine){
  if(photoCameraDirty){photoRenderer.updateCamera(camera);photoCameraDirty=false;}
  if(photoRenderer.samples<photoSampleLimit)photoRenderer.renderSample();else photoRenderer.present();
  const samples=Math.floor(photoRenderer.samples);
  qualityStatus(samples>=photoSampleLimit?'Photo quality ready · physics paused. Drag to inspect another angle.':'Physics paused · refining lighting ('+samples+' / '+photoSampleLimit+').');
 }else if(preview){
  if(sceneReflections?.curved.probes.length)sceneReflections.curved.updateProbeTransforms();
  renderLivePreview(movingFrame);
 }else {
  if(sceneReflections){
   if(!sceneReflections.model&&!sceneReflections.failed){
    try{sceneReflections.attach(model,{asset:current.id,sites:lastState?.sites});}
    catch(e){sceneReflections.disableAfterGraphicsError();console.warn('Scene reflections unavailable; keeping room reflections.',e);}
   }
   const changed=sceneReflections.update(camera,{poseVersion:poseRevision,sites:lastState?.sites});
   // Several objective probes may need new captures. When nothing else
   // moved, present the finished set rather than reshading once per barrel.
   if(!viewDirty&&sceneReflections.needsFrame){
    if(changed)fenceFrame(renderFrames);
    return;
   }
   if(reflections)reflections.enabled=!sceneReflections.stats.ready;
  }
  if(composer)composer.render();else renderer.render(scene,camera);
  // The first preview does not compile the full lighting passes. If the
  // driver rejects those passes, stay on the already working live path.
  if(checkDetailedFrame){
   checkDetailedFrame=false;
   const gl=renderer.getContext();
   if(gl.getError()!==gl.NO_ERROR){
    setRenderQuality('fast');
    qualityStatus('Detailed lighting unavailable on this device. Fast view is active.');
    renderLivePreview(false);
   }
  }
 }
 return fenceFrame(++renderFrames);
}
function fenceFrame(id){
 const gl=renderer.getContext();
 if(gpuFrame)gl.deleteSync(gpuFrame.sync);
 const sync=gpuSyncSupported&&gl.fenceSync?gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0):null;
 gpuFrame=sync?{id,sync}:null;
 if(sync)gl.flush();else{gpuSyncSupported=false;completedFrame=id;}
 return id;
}
async function finishFrame(id,token){
 if(token!==selection)return false;
 if(renderer.getContext().isContextLost())throw Error('WebGL context was lost; reopen the instrument to retry');
 const start=performance.now();
 while(completedFrame<id){
  if(token!==selection)return false;
  if(renderer.getContext().isContextLost())throw Error('WebGL context was lost; reopen the instrument to retry');
  frameReady();
  if(completedFrame>=id)break;
  if(performance.now()-start>60000)throw Error('The graphics device took too long to render the model');
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 return token===selection;
}
async function send(op,extra={}){
 if(!current||!physicsReady)return;
 if(op==='task'&&!$('seed').reportValidity())return;
 if(op==='task'&&nikonPanel&&!extra.run)
   extra.practice=!nikonPanel.practiceRow.hidden&&nikonPanel.practice.checked;
 if(current.robot){
   if(op==='reset'){extra.task=current.robot.id;extra.seed=+$('seed').value;}
   if(op==='task'||op==='reset'){
     extra.practice=!current.robot.force_only&&!extra.run&&$('practice-arm').checked;
     if(robotCameras?.spec===current.robot)extra.view=robotCameras.select.value;
   }
 }
 const key=current.id,token=selection,pauseTarget=op==='pause'?!lastState?.paused:null;
 const cancelled=renderMode==='photo'?stopPhoto():null;
 const valid=()=>currentSelection(token,key);
 try{
  if(op==='task'){$('run').disabled=true;$('manual').disabled=true;operationBusy=true;}
  await queuePhysics(async()=>{
   // These operations already set running/paused state in the worker. Avoid
   // an extra toggle, which could undo a user's explicit pause during loading.
   if(cancelled?.autoPaused&&lastState?.paused&&!['pause','command','task','reset','finish'].includes(op)){
    cancelled.autoPaused=false;const resumed=await runtime.request('pause');if(valid())state(resumed);
   }
   if(!valid())return;
   // Pause/Resume is an intent captured when clicked, rather than a delayed
   // blind toggle after an automatic photo-pause reply arrives.
   if(op==='pause'&&lastState?.paused===pauseTarget)return;
   if(op==='command'||op==='task'||op==='reset')lastControlTime=performance.now();
   const s=await runtime.request(op,extra);if(valid()){
    state(s);
    if(current.robot&&(op==='task'||op==='reset')){
     photograph=false;if(modelReady)$('poster').hidden=true;
     $('metrics').parentElement.open=op==='reset'||extra.run||!!current.robot.workflow;
     $('controls').parentElement.open=!extra.run;
    }
    if(current.robot&&op==='task'&&current.robot.score?.condition==='image'){
     $('optical-channel').value='camera';$('enable-camera').click();
    }
    if(op==='task'&&nikonPanel){
     const spec=current.tasks.find(t=>t.id===s.task);
     const imaging=current.specimen_camera&&(spec?.exposures?.length||['full','touch','first','two_bonds','inspect','align'].includes(spec?.chip_task));
     if(imaging){$('optical-channel').value='camera';$('enable-camera').click();}
     nikonPanel.tool.open=!extra.run&&['pick','place','star_pair','nudge'].includes(spec?.chip_task);
     if(spec?.chip_task){
      const manualView={pick:'bench',place:'bench',star_pair:'bench',illuminate:'head',nudge:'chip'};
      if(extra.run){
       nikonPanel.followView='';
       nikonPanel.showCamera=imaging&&nikonPanel.preview.hidden;
      }
      else inspectNikon(current.id==='nikon'?(manualView[spec.chip_task]||'objectives'):'work');
     }
    }
   }
  },token,key);
  if(valid())error('');
 }catch(e){if(valid())error('Control failed: '+e.message);}
 finally{if(valid()){operationBusy=false;$('run').disabled=false;$('manual').disabled=false;}}
}
async function setup3D(){
 const mods=await Promise.all([import('three'),import('../../vendor/three/OrbitControls.js'),import('./studio-renderer.js?v=live2'),import('../../motion-glass.js?v=speed7'),import('./live-studio.js?v=20'),robotMode?import('../../camera-depth.js?v=d415a'):null]);THREE=mods[0];MotionGlass=mods[3].MotionGlass;flexibleDetails=new FlexibleDetails(THREE);
 scene=new THREE.Scene();scene.background=new THREE.Color(0xd2d4d1);camera=new THREE.PerspectiveCamera(32,1,.001,20);
 // Blend the far edge of the studio floor into the backdrop behind the arms.
 if(floorMode)scene.fog=new THREE.Fog(scene.background,6.5,17);
 const options={antialias:true,alpha:false,powerPreference:'high-performance'};
 const canvas=document.createElement('canvas'),context=canvas.getContext('webgl2',options);
 const debug=context?.getExtension('WEBGL_debug_renderer_info');
 software=!!debug&&/swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render/i.test(context.getParameter(debug.UNMASKED_RENDERER_WEBGL));
 // MSAA costs 3–5× on CPU rasterizers. Keep every display pixel, but
 // request multisampling only on a GPU. Reuse its context for Three.
 if(software){context.getExtension('WEBGL_lose_context')?.loseContext();options.antialias=false;}
 else if(context)Object.assign(options,{canvas,context});
 renderer=new THREE.WebGLRenderer(options);renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.AgXToneMapping;renderer.toneMappingExposure=Math.pow(2,-.15);renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.shadowMap.autoUpdate=false;$('canvas').append(renderer.domElement);
 LiveStudio=mods[4].LiveStudio;
 liveLighting=renderer.capabilities.isWebGL2?mods[4].lighting().catch(e=>{console.warn('Using direct lighting.',e);return null;}):Promise.resolve(null);
 stopPhoto();
 studio=new mods[2].LabStudio(renderer,scene,{deferEnvironment:true});ground=studio.ground;
 inspectionLight=new THREE.PointLight(0x80ff5a,.025,.35,2);inspectionLight.position.set(0,.24,-.05);inspectionLight.visible=false;scene.add(inspectionLight);
 orbit=new mods[1].OrbitControls(camera,renderer.domElement);orbit.minDistance=.025;orbit.maxDistance=3;
 if(mods[5])cameraDepth=new mods[5].CameraDepth(THREE,mods[1].OrbitControls,renderer,scene,robotCameras,
   ()=>{viewDirty=true;},()=>{if(renderMode!=='fast')setRenderQuality('fast');taskAddress();});
 orbit.addEventListener('start',()=>{stopFollowing();orbitActive=true;viewDirty=true;});
 orbit.addEventListener('end',()=>{orbitActive=false;lastOrbitTime=performance.now();viewDirty=true;});
 let acceptedOrbitPose=null;
 orbit.addEventListener('change',()=>{
  const pose=[...camera.position.toArray(),...camera.quaternion.toArray(),...orbit.target.toArray(),camera.zoom];
  // OrbitControls re-normalizes its target; some decimal coordinates alternate
  // by one floating-point bit forever. Only meaningful pose changes restart
  // Photo accumulation. Compare with the last accepted pose so slow motion
  // still accumulates past the tolerance instead of being discarded each frame.
  if(acceptedOrbitPose&&pose.every((value,index)=>Math.abs(value-acceptedOrbitPose[index])<=1e-10))return;
  acceptedOrbitPose=pose;viewDirty=true;lastOrbitTime=performance.now();
  if(renderMode==='photo'){photoCameraDirty=true;photoGeneration++;}
 });
 new ResizeObserver(()=>{const w=$('canvas').clientWidth,h=$('canvas').clientHeight;if(w&&h){renderer.setSize(w,h,false);composer?.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();photoRenderer?.resize();photoCameraDirty=true;viewDirty=true;}}).observe($('canvas'));
 // One GPU submission at a time: sample the newest pose after the previous
 // frame completes, rather than building up a queue of obsolete frames.
 function draw(){
  requestAnimationFrame(draw);
  if(!modelLoading&&cameraDepth?.sync(!!(current?.robot&&modelReady&&liveStudio&&!photograph),renderMode==='fast'))
    taskAddress();
  if(document.hidden||$('workspace').hidden||photograph||!modelReady)return;
  if(orbit.enabled)orbit.update();
  if(!frameReady())return;
  const now=performance.now(),force=fullFrameRequested,photo=renderMode==='photo';
  const live=liveStudio&&liveMode==='fast';
  const moving=!force&&(orbitActive||now-lastOrbitTime<(photo?150:60)||
    (!lastState?.paused&&now-lastPoseTime<85));
  if(moving!==movingFrame)viewDirty=true;
  movingFrame=moving;
  if(viewDirty||studio.dirty)updateFlexiblePose(!moving);
  const tracing=photo&&photoRenderer?.ready&&!moving;
  const mode=liveMode==='fast'?'fast':force?'full':moving||photo?'motion':'settling';
  const updated=!tracing&&!live&&studio.update(model,force&&studio.dirty,mode);
  if(live&&studio.dirty){studio.dirty=false;viewDirty=true;}
  const pending=mode==='settling'&&studio.areaShadows.pending;
  if(updated&&!pending)viewDirty=true;
  const preview=moving||pending||liveMode==='fast'||photo;
  const sample=tracing&&(photoCameraDirty||photoRenderer.samples<photoSampleLimit);
  refiningFrame=!!(pending||sample||(!preview&&sceneReflections?.needsFrame));
  if(!viewDirty&&!sample&&(preview||!sceneReflections?.needsFrame)){
   // During a shadow batch the last displayed image can stay on screen.
   if(pending)fenceFrame(renderFrames);
   return;
  }
  fullFrameRequested=false;syncProjection();
  try{renderView(preview);}
  catch(e){
   if(!photo)throw e;
   console.warn('Photo rendering stopped.',e);const cancelled=stopPhoto();
   qualityStatus('Photo quality stopped on this device. Live view is ready.');restorePhotoPause(cancelled);return;
  }
  viewDirty=false;
 }
 draw();ready=true;
}
// Request the expensive lighting passes and full color tables only for
// Studio and Photo. Live uses the prefiltered version of the same room.
async function prepareStudio(){
 // Load the local room HDR independently; a failed environment request cannot block the model.
 environmentReady=(async()=>{const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),12000);try{const {RGBELoader}=await import('../../vendor/three/RGBELoader.js');const response=await fetch('../../assets/lighting/studio_small_09_1k.hdr',{signal:abort.signal});if(!response.ok)throw Error(response.status);const data=new RGBELoader().parse(await response.arrayBuffer());const texture=new THREE.DataTexture(data.data,data.width,data.height,THREE.RGBAFormat,data.type);texture.colorSpace=THREE.LinearSRGBColorSpace;texture.minFilter=THREE.LinearFilter;texture.magFilter=THREE.LinearFilter;texture.flipY=true;texture.needsUpdate=true;studio.setEnvironment(texture);viewDirty=true;}catch(e){console.warn('Room reflections unavailable; using built-in studio lighting.',e);}finally{clearTimeout(timer);}})();
 try{
 if(!renderer.capabilities.isWebGL2||!renderer.extensions.has('EXT_color_buffer_float'))throw Error('Enhanced studio lighting needs floating-point color targets');
 const effects=await Promise.all([import('../../vendor/three/EffectComposer.js'),import('../../vendor/three/RenderPass.js'),import('../../cavity-lighting.js?v=speed7'),import('../../vendor/three/OutputPass.js'),import('../../screen-reflections.js?v=lighting2')]);
 // Canvas antialiasing does not reach postprocessing targets; multisample those too.
 const target=new THREE.WebGLRenderTarget(512,512,{type:THREE.HalfFloatType});target.samples=renderer.capabilities.isWebGL2?4:0;
 composer=new effects[0].EffectComposer(renderer,target);occlusion=new effects[2].CavityLighting(scene,camera);
 composer.addPass(occlusion);composer.addPass(studio.areaShadows.createResolvePass(occlusion,camera));composer.addPass(new effects[1].RenderPass(scene,camera));occlusion.applyMaterial(ground.material);
 reflections=new effects[4].ScreenReflections(scene,camera,occlusion);composer.addPass(reflections);
 const output=outputPass=new effects[3].OutputPass();
 // Keep the previous lightweight look until the shared Blender display tables
 // arrive. The optional download never holds up model loading or live physics.
 output.material.fragmentShader=output.material.fragmentShader.replace('// color space',`vec3 filmLow=pow(clamp(gl_FragColor.rgb,0.0,1.0),vec3(1.28));
 vec3 filmHigh=pow(clamp(1.0-gl_FragColor.rgb,0.0,1.0),vec3(1.28));
 gl_FragColor.rgb=filmLow/max(filmLow+filmHigh,vec3(0.00001));
 // color space`);composer.addPass(output);
 if(renderer.capabilities.isWebGL2)colorGradeReady=import('../../color-grade.js?v=lighting2').then(module=>module.loadColorGrade()).then(grade=>{grade.installOutputPass(output.material);viewDirty=true;return grade;}).catch(e=>{console.warn('Blender display transform unavailable; retaining the interactive look.',e);return null;});
 }catch(e){console.warn('Ambient shadows unavailable; using direct rendering.',e);composer=null;}
 // Scene-capture reflections are optional; ordinary live rendering remains
 // available if the module or graphics capabilities are unavailable.
 if(renderer.capabilities.isWebGL2&&renderer.extensions.has('EXT_color_buffer_float'))try{
  const {SceneReflections}=await import('../../scene-reflections.js?v=reflections3');
  sceneReflections=new SceneReflections(renderer,scene,{studio,ground});
 }catch(e){reflectionSetupError=String(e.message||e);console.warn('Scene reflections unavailable; keeping room reflections.',e);}
 if(model)occlusion?.apply(model);
 const canvas=renderer.getSize(new THREE.Vector2());
 composer?.setSize(canvas.x,canvas.y);
}
let threePromise;
function syncProjection(){
 if(current?.robot&&robotCameras?.active)robotCameras.apply(THREE,lastState||displayPose,camera,orbit,model);
 // Millimetre-scale near planes at metre viewing distances lose depth
 // precision on the bench. Keep the frustum fitted as the user zooms.
 camera.near=Math.max(.0001,camera.position.distanceTo(orbit.target)*.01);camera.updateProjectionMatrix();
 if(reflections)reflections.extent=studio.extent;
 if(occlusion){const u=occlusion.ssaoMaterial.uniforms;u.cameraNear.value=camera.near;u.cameraFar.value=camera.far;u.cameraProjectionMatrix.value.copy(camera.projectionMatrix);u.cameraInverseProjectionMatrix.value.copy(camera.projectionMatrixInverse);occlusion.minDistance=studio.extent*.0004/(camera.far-camera.near);occlusion.maxDistance=studio.extent*.035/(camera.far-camera.near);}
}
function cameraView(detail=false){if(!model)return;const box=new THREE.Box3().setFromObject(model),size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3());let extent=Math.max(size.x,size.y,size.z);const physicalExtent=extent;
 if(current.robot){
  robotDetail=detail===true;
  robotCameras?.reset(current.robot,camera,orbit);
  if(modelReady)taskAddress();
  robotUI.frame(current.robot,detail,THREE,camera,orbit,lastState||displayPose);viewDirty=true;
  if(occlusion)occlusion.kernelRadius=detail ? .006 : .018;
  return;
 }
 if(detail){const targets={nikon:[.03,.145,.06],transfer:[-.02,.17,.02],probe:[0,.175,.03],zeiss:[0,.20,.07],bonder:[.02,.12,.11],afm:[0,.20,.05],tweezers:[.06,.01,0]};center.set(...targets[current.id]);extent*=current.id==='tweezers'?.38:.45;}
 if(!detail&&current.id==='afm'){center.x-=.07;extent*=1.12;}
 camera.near=Math.max(.0001,physicalExtent*.001);camera.far=Math.max(5,physicalExtent*20);camera.updateProjectionMatrix();
 if(occlusion){occlusion.kernelRadius=physicalExtent*.02;occlusion.minDistance=physicalExtent*.0004/(camera.far-camera.near);occlusion.maxDistance=physicalExtent*.035/(camera.far-camera.near);}
 orbit.target.copy(center);const dist=extent*2.65*Math.max(1,1/camera.aspect);camera.position.copy(center).add(new THREE.Vector3(.62,.52,1.12).normalize().multiplyScalar(dist));orbit.update();viewDirty=true;}
function disposeModel(object){const geometries=new Set(),materials=new Set(),textures=new Set(),images=new Set();object.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)for(const material of [].concat(o.material))materials.add(material);});for(const material of materials){for(const value of Object.values(material))if(value?.isTexture)textures.add(value);material.dispose();}for(const texture of textures){texture.dispose();if(texture.image)images.add(texture.image);}for(const image of images)if(typeof image.close==='function')image.close();for(const geometry of geometries)geometry.dispose();}
let sharedImages;
async function preloadFinishes(id){
 sharedImages??=fetch('./assets/shared.json?v=live2').then(r=>r.json()).catch(()=>({}));
 for(const url of (await sharedImages)[id]||[]){
   // GLTFLoader uses fetch for ImageBitmaps. Start the shared requests with
   // the geometry instead of waiting to discover them at the end of the GLB.
   const link=document.createElement('link');
   link.rel='preload';link.as='fetch';link.href=url;link.crossOrigin='anonymous';
   link.onload=link.onerror=()=>link.remove();document.head.append(link);
 }
}
async function modelBytes(url,token){
 const c=new AbortController();modelAbort=c;
 let timer=setTimeout(()=>c.abort(),20000);
 try{
  // Read the GLB header: staged geometry and original meshes differ in
  // size, and HTTP Content-Length can describe gzipped bytes.
  const uri=new URL(url,baseURL);uri.searchParams.set('web','live2');
  const r=await fetch(uri,{signal:c.signal,priority:'high'});
  if(!r.ok)throw Error('Model download HTTP '+r.status);
  const reader=r.body.getReader();
  let bytes=new Uint8Array(12),total=0,count=0,nextProgress=0;
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   clearTimeout(timer);timer=setTimeout(()=>c.abort(),20000);
   // Stream into the final buffer instead of retaining another full model
   // in chunks. Grow only if the server or catalog omitted the actual size.
   if(!total&&count+value.length>=12){
    bytes.set(value.subarray(0,12-count),count);
    const header=new DataView(bytes.buffer);
    total=header.getUint32(8,true);
    if(header.getUint32(0,true)!==0x46546c67||total<20||total>100*1024*1024)throw Error('Invalid GLB');
    const buffer=new Uint8Array(total);buffer.set(bytes);bytes=buffer;
   }
   if(count+value.length>bytes.length){
    const larger=new Uint8Array(Math.max(count+value.length,bytes.length*2));
    larger.set(bytes);bytes=larger;
   }
   bytes.set(value,count);count+=value.length;
   const now=performance.now();
   if(token===selection&&(now>=nextProgress||count===total)){
    const percent=total&&count<=total?Math.round(100*count/total)+'% · ':'';
    $('model-status').textContent='Loading model '+percent+fmt(count/1048576,1)+' MB';nextProgress=now+100;
   }
  }
  return count===bytes.length?bytes.buffer:bytes.buffer.slice(0,count);
 }finally{clearTimeout(timer);if(modelAbort===c)modelAbort=null;}
}
function updateDemo(){const task=current?.tasks.find(t=>t.id===$('task').value),url=task?.demo||current?.demo;nikonPanel?.selected(task);$('recorded-demo').hidden=!url;if(url)$('recorded-demo').href=url;$('recorded-demo').textContent=task?.demo?'Watch this task’s demo ↗':'Watch instrument demonstration ↗';$('confirm-focus').hidden=!task?.requires_finish;}
async function openInstrument(item){++qualityRequest;displayPose=null;stopPhoto();const token=++selection;physicsActions=Promise.resolve();modelReady=false;modelLoading=true;contactOverlay?.dispose();contactOverlay=null;modelAbort?.abort();current=item;physicsReady=false;cameraEnabled=false;operationBusy=false;$('enable-camera').hidden=false;$('specimen-image').hidden=true;lastState=null;photograph=false;$('gallery').hidden=true;$('workspace').hidden=false;$('title').textContent=item.title;$('poster').src=item.preview;$('full-render').href=item.render;$('poster').hidden=false;$('model-status').textContent='Starting 3D view…';$('task-status').textContent='Ready to explore';error('');buildControls(item);$('specimen-panel').hidden=!item.specimen_camera;$('specimen-image').removeAttribute('src');$('specimen-caption').textContent='Enable the image to load the optical simulator. Synthetic specimen; estimated optics.';
 $('task').replaceChildren(...item.tasks.map(t=>{
  const o=document.createElement('option');o.value=t.id;
  o.textContent=t.chip_task==='star_pair'?'Full task · star at 5× & 100×':t.title;
  return o;
 }));
 if(item.robot){
   $('task').value=item.robot.id;item.seed=+$('seed').value;
   $('robot-description').textContent=item.robot.description;
   robotUI.identify(item.robot);
   $('robot-phase').hidden=true;
   $('robot-image').hidden=true;$('robot-image').removeAttribute('src');
   $('metrics').parentElement.open=true;$('controls').parentElement.open=true;
   document.querySelector('aside').scrollTop=0;
   $('specimen-panel').hidden=!item.specimen_camera||item.robot.score?.condition==='lift';
 }
 updateDemo();
 for(const e of $('workspace').querySelectorAll('aside button,aside input,aside select'))e.disabled=true;
 $('physics-status').textContent='Starting live physics…';
 const assembly=item.robot||item.id==='tweezers'?item:
   {...item,physics:surfaceURL(item.id,'xml')};
 const init=runtime.open(assembly).then(s=>{
  if(token!==selection)return;physicsReady=true;state(s);
  if(modelReady)$('model-status').textContent='3D view ready';
  for(const e of $('workspace').querySelectorAll('aside button,aside input,aside select'))e.disabled=false;qualityAvailability();
 }).catch(e=>{if(token===selection)error('Physics could not start: '+e.message);});
 try{
  movingFrame=refiningFrame=fullFrameRequested=orbitActive=false;lastPoseTime=lastControlTime=-Infinity;
  checkDetailedFrame=true;
  if(model){hose?.dispose();hose=paintPads=null;motionGlass?.dispose();liveStudio?.dispose();liveStudio=null;sceneReflections?.disposeModel();scene.remove(model);disposeModel(model);model=null;poseNodes={};}
  threePromise??=setup3D();
  const loader=Promise.all([import('../../vendor/three/GLTFLoader.js'),import('../../vendor/meshoptimizer/meshopt_decoder.module.js')])
    .then(([{GLTFLoader},{MeshoptDecoder}])=>new GLTFLoader().setMeshoptDecoder(MeshoptDecoder));
  const mesh=Promise.all([modelBytes(item.glb,token),loader]).then(([bytes,l])=>
    l.parseAsync(bytes,new URL('.',new URL(item.glb,baseURL)).href));
  const [gltf,robot,nominal,lighting]=await Promise.all([mesh,
    item.robot&&loader.then(l=>robotUI.robotMeshes(l,item.robot)),
    item.robot&&Promise.race([robotUI.startingPose(item.robot),init.then(()=>null)]),
    threePromise.then(()=>liveLighting)]);
  if(token!==selection)return;
  inspectionLight.visible=item.id==='afm';
  $('model-status').textContent='Preparing detailed geometry…';await new Promise(r=>setTimeout(r,0));
  if(token!==selection)return;
  const overlay=item.id==='transfer'?await import('../../transfer-hose.js?v=bench9'):
    ['probe','bonder'].includes(item.id)?await import('../../pads-view.js?v=bench9'):null;
  if(token!==selection){disposeModel(gltf.scene);return;}
  if(item.robot){
   const {instrumentAppearance}=await import('./appearance.js?v=20');
   gltf.scene.refreshDetails=instrumentAppearance(gltf.scene,item);
   robotUI.addRobot(gltf,item.robot,robot);
   displayPose=nominal;
   if(!lastState&&!nominal)await init;
   if(token!==selection){disposeModel(gltf.scene);return;}
   if(!lastState&&!nominal)throw Error('Robot pose could not load');
  }
  hose=overlay?.Hose?new overlay.Hose(THREE,gltf.scene,item):null;
  paintPads=overlay?.paintPads;
  addPads(THREE,gltf.scene,item.id);
  model=gltf.scene;model.traverse(o=>{if(o.isMesh){o.castShadow=![].concat(o.material).some(m=>(m.transmission||0)>.1||(m.transparent&&m.opacity<.45));o.receiveShadow=true;for(const m of [].concat(o.material)){for(const key of ['map','normalMap','roughnessMap','metalnessMap','aoMap'])if(m[key])m[key].anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());}}});scene.add(model);studio.areaShadows.apply(model);occlusion?.apply(model);flexibleDetails.attach(model);poseNodes={};model.traverse(o=>poseNodes[o.name]=o);
  if(item.robot)applyPoses((lastState||displayPose).poses,true);
  const bounds=new THREE.Box3();
  for(const o of model.children)if(o.name!=='overhead_mount')bounds.expandByObject(o);
  if(item.robot)bounds.min.y=-.001;
  studio.fit(bounds,model.getObjectByName('worktable'),item.robot?.furniture,liveMode==='fast'&&!!lighting);
  cameraView(item.robot?.furniture&&item.id!=='bench'?'table':false);
  if(item.robot){
    const select=robotCameras.select;
    if(item.initialView&&Array.from(select.options).some(o=>o.value===item.initialView))select.value=item.initialView;
    cameraDepth?.restore(item.initialOutput,item.initialRange);
    delete item.initialOutput;delete item.initialRange;
    if(select.value&&occlusion)occlusion.kernelRadius=isShoulderView(select.value) ? .018 : .004;
    delete item.initialView;taskAddress();
  }
  if(lastState){applyPoses(lastState.poses);flexibleDetails.update(lastState.q);}$('poster').hidden=false;
  // Keep the preview visible until the initial GPU frame actually completes.
  if(gpuFrame&&!await finishFrame(gpuFrame.id,token))return;
  motionGlass=new MotionGlass(model);
  updateFlexiblePose(true);
  if(lighting)liveStudio=new LiveStudio(model,studio,bounds,lighting,software,item.links);
  if(!liveStudio||liveMode!=='fast')studio.update(model,true,liveMode==='fast'?'fast':'motion');
  syncProjection();
  refiningFrame=liveMode==='interactive';
  if(!await finishFrame(renderView(true),token))return;
  const gl=renderer.getContext();let graphicsError=gl.getError();
  if(graphicsError!==gl.NO_ERROR&&sceneReflections&&!sceneReflections.failed){
   sceneReflections.disableAfterGraphicsError();if(reflections)reflections.enabled=true;
   for(let i=0;i<16&&gl.getError()!==gl.NO_ERROR;i++){}
   if(!await finishFrame(renderView(true),token))return;
   graphicsError=gl.getError();qualityStatus('Compatible lighting · live controls and camera movement.');
  }
  if(graphicsError!==gl.NO_ERROR){
   if(studio.areaShadows.failed)throw Error('Graphics driver could not render this instrument');
   // Some drivers reject shadow shaders only when a draw is submitted. Retry
   // with compatible illumination before removing the still-image preview.
   for(let i=0;i<16&&gl.getError()!==gl.NO_ERROR;i++){}
   studio.areaShadows.disableAfterGraphicsError();
   if(!await finishFrame(renderView(true),token))return;
   if(gl.getError()!==gl.NO_ERROR)throw Error('Graphics driver could not render this instrument');
   qualityStatus('Compatible lighting · live controls and camera movement.');
  }
  $('poster').hidden=!photograph;$('model-status').textContent=item.robot&&!physicsReady?'Orbit ready · starting physics…':'3D view ready';$('contact-view').disabled=!item.collision;modelReady=true;viewDirty=true;
 }catch(e){if(token!==selection)return;modelAbort?.abort();console.error(e);$('model-status').textContent='3D view unavailable: '+e.message+'. The preview remains available. Try a current browser with WebGL enabled.';error('3D loading stopped. Return to All instruments and reopen it to retry.');}
 finally{if(token===selection){modelLoading=false;qualityAvailability();}}
}
const poseBindings=new WeakMap();
function bindPoses(poses){
 const bodies=new Map(),bounds=new THREE.Box3(),origin=new THREE.Vector3();
 model.updateMatrixWorld(true);
 // Parents must be applied before their children, regardless of snapshot order.
 model.traverse(node=>{
  if(!poses[node.name]||poseNodes[node.name]!==node)return;
  let parent=node.parent;
  while(parent&&!bodies.has(parent))parent=parent.parent;
  bounds.setFromObject(node);origin.setFromMatrixPosition(node.matrixWorld);
  const radius=bounds.isEmpty()?0:Math.hypot(...['x','y','z'].map(k=>Math.max(
   Math.abs(bounds.max[k]-origin[k]),Math.abs(bounds.min[k]-origin[k]))));
  bodies.set(node,{node,parent:bodies.get(parent),radius});
 });
 const bindings={bodies,position:new THREE.Vector3(),rotation:new THREE.Quaternion(),
  scale:new THREE.Vector3(1,1,1),local:new THREE.Matrix4(),inverse:new THREE.Matrix4()};
 poseBindings.set(model,bindings);return bindings;
}
function samePose(a,b){
 return a&&a.p[0]===b.p[0]&&a.p[1]===b.p[1]&&a.p[2]===b.p[2]&&
  a.q[0]===b.q[0]&&a.q[1]===b.q[1]&&a.q[2]===b.q[2]&&a.q[3]===b.q[3];
}
function poseDisplacement(a,b,radius){
 // q and -q encode the same rotation. Twice the shorter quaternion chord
 // times the part radius bounds the distance its surface points have moved.
 const p=a.q,q=b.q,s=p[0]*q[0]+p[1]*q[1]+p[2]*q[2]+p[3]*q[3]<0?-1:1;
 return Math.hypot(a.p[0]-b.p[0],a.p[1]-b.p[1],a.p[2]-b.p[2])+
  2*radius*Math.hypot(p[0]-s*q[0],p[1]-s*q[1],p[2]-s*q[2],p[3]-s*q[3]);
}
function applyPoses(poses,paused=false){
 if(!model||!poses)return;
 const {bodies,position,rotation,scale,local,inverse}=poseBindings.get(model)??bindPoses(poses);
 // Update exact transforms even below the redraw threshold. Compare with the
 // last invalidation, not the last message, so slow motion accumulates. This
 // avoids rerendering shadows/reflections for the AFM puck's contact jitter.
 const now=performance.now(),idle=!paused&&!lastState?.running&&now-lastPoseTime>175&&now-lastControlTime>500;
 // During operation: 1/8 drawing-buffer pixel. When idle, slow settling
 // of a geared knob may take seconds to add up to even half a CSS pixel.
 const metersPerPixel=2*(idle?renderer.getPixelRatio():1)/(camera.projectionMatrix.elements[5]*renderer.domElement.height);
 let moved=false,drift=idle;
 for(const b of bodies.values()){
  const {node,radius}=b,p=poses[node.name];
  b.changed=p&&!samePose(b.applied,p);
  if(!p)continue;
  if(b.changed||b.parent?.changed){
   position.set(p.p[0],p.p[2],-p.p[1]);
   rotation.set(p.q[1],p.q[3],-p.q[2],p.q[0]);
   local.compose(position,rotation,scale);
   if(node.parent){
    node.parent.updateWorldMatrix(true,false);
    local.premultiply(inverse.copy(node.parent.matrixWorld).invert());
   }
   local.decompose(node.position,node.quaternion,node.scale);
   node.updateWorldMatrix(false,false);b.applied=p;
  }
  if((!moved||drift)&&!samePose(b.drawn,p)){
   position.set(p.p[0],p.p[2],-p.p[1]);
   const distance=Math.max(camera.near,camera.position.distanceTo(position)-radius);
   const pixels=b.drawn?poseDisplacement(b.drawn,p,radius)/(distance*metersPerPixel):Infinity;
   if(paused||pixels>(idle ? .5 : .125))moved=true;
   if(pixels>=1)drift=false;
  }
 }
 const {liquid,dispense,temperatures,station}=lastState?.lab||{};
 const fluidMoving=!!(liquid?.flow||dispense?.parcels?.length||station?.jets?.water?.flow||station?.jets?.gas?.flow);
 const degrees=[temperatures?.map(Math.round),station?.lamp,station?.suction,station?.pump,station?.pressure?.toFixed(1)].join();
 if(moved || fluidMoving || model.wasPouring || degrees!==model.degrees){
  model.degrees=degrees;
  model.wasPouring=fluidMoving;
  model.refreshDetails?.(liquid,dispense,temperatures,station);
  for(const b of bodies.values())b.drawn=b.applied;
  poseRevision++;studio.dirty=true;
  // For isolated subpixel drift, refresh in the background and go straight
  // from one detailed frame to the next. Avoid a flash of preview lighting.
  if(!drift){lastPoseTime=now;viewDirty=true;}
 }
}
function stopFollowing(){if(nikonPanel)nikonPanel.followView=null;}
document.querySelector('.view-buttons').addEventListener('pointerdown',stopFollowing);
document.querySelector('.view-buttons').addEventListener('keydown',stopFollowing);
function inspectNikon(name){
 if(!name||!modelReady||!lastState?.sites?.device_chip_center)return;
 photograph=false;$('poster').hidden=true;
 const chip=lastState.sites.device_chip_center;
 const tool=lastState.poses.tool.p;
 const work={zeiss:[0,.183,.070],transfer:[-.105,.164,.020],afm:[.008,.200,.106],probe:[0,.169,.028],bonder:[0,.093,.11]}[current.id];
 const [p,direction,distance]={
  bench:[work?[tool[0]*.55,.015,-tool[1]]:[.03,.005,.216],[.27,1,1],.51],
  work:[work,[.36,.24,1],.42],
  door:[[.165,.21,.156],[.85,.26,1],.34],
  enclosure:[[0,.22,.15],[.45,.41,1],1.36],
  survey:[[.045,.118,.056],[.68,.23,1],.40],
  receipt:[[chip[0],.013,-chip[1]],[.56,.92,1],.15],
  transfer:[work?[work[0],work[1]*.6,(work[2]-tool[1])*.5]:[0,.092,.15],[.43,.34,1],.64],
  chip:[[chip[0],chip[2],-chip[1]],[.54,.38,1],.048],
  grip:[[chip[0],chip[2]+.003,-chip[1]],[.16,.9,1],.069],
  carry:[[.008,.09,.15],[-1,.28,.46],.55],
  load:[[chip[0],.152,.081],[-.44,.37,1],.107],
  shutter:[[-.014,.278,.158],[.45,.2,1],.19],
  head:[[.068,.355,.065],[.64,.28,1],.26],
  filters:[[.073,.266,-.083],[1,.24,.58],.18],
  objectives:[[0,.174,.062],[.55,.14,1],.27]
 }[name];
 orbit.target.set(...p);camera.position.copy(orbit.target).addScaledVector(new THREE.Vector3(...direction).normalize(),distance*Math.max(1,1/camera.aspect));
 orbit.update();viewDirty=true;
}
// Cut between fixed close-ups (never continuously chase a moving chip).
// A drag, zoom or manual view selection hands the camera back to the viewer.
const benchShots={
 lift_tweezers:'bench',open_and_align:'bench',approach_edges:'grip',grasp_edges:'grip',
 lift_chip:'carry',move_over_stage:'carry',lower_chip:'load',release_chip:'load',
 clear_chip:'load',raise_to_stage:'carry',approach_front_edge:'load',lower_to_edge:'load',
 push_edge:'load',clear_edge:'load',retract_tweezers:'carry',park_tweezers:'carry',
 'Open shutter':'shutter','Withdraw ND filters':'filters','Pull camera selector':'head'
};
function followBench(s){
 if(!s.running||!s.metrics?.phase){stopFollowing();return;}
 if(nikonPanel.followView==null||!modelReady||s.paused)return;
 const nikon=s.asset==='nikon';
 if(nikonPanel.showCamera&&(!nikon||s.q.shutter_travel>.0015)&&!nikonPanel.pin.hidden){
  if(nikonPanel.preview.hidden&&camera.aspect>.9)nikonPanel.pin.click();
  nikonPanel.showCamera=false;
 }
 const phase=s.metrics.phase.split(' · ').at(-1);
 const high=s.poses.chip.p[2]>.045;
 const shot=nikon&&!s.metrics.phase.includes('Unload')?
   (benchShots[phase]||(/Survey|pads|Center/.test(phase)?'survey':'objectives')):
   /approach_edges|grasp_edges|release_chip|clear_chip/.test(phase)?(high?'chip':'grip'):
   /lower_chip|carry_chip|lift_chip|open_and_align|withdraw|approach_stage/.test(phase)?'transfer':
   /park|retract|tweezers|spread_tips/.test(phase)?(high?'transfer':'bench'):
   nikon?'objectives':s.asset==='afm'&&/handle/.test(phase)?'door':
   s.asset==='afm'&&/door|latched/.test(phase)?'enclosure':'work';
 if(shot!==nikonPanel.followView){nikonPanel.followView=shot;inspectNikon(shot);}
}
function controlText(input,value){return input.dataset.toggle==='true'?(value>(Number(input.min)+Number(input.max))/2?input.dataset.onLabel:input.dataset.offLabel):fmt(value)+' '+input.dataset.unit;}
function buildRenderViews(item){
 let select=$('render-view');
 if(!select){select=document.createElement('select');select.id='render-view';select.setAttribute('aria-label','Additional rendered views');$('detail-still').after(select);}
 const first=document.createElement('option');first.value='';first.textContent='More rendered views';select.replaceChildren(first);
 for(const view of item.render_views||[]){const option=document.createElement('option');option.value=view.url;option.textContent=view.label;select.append(option);}
 select.hidden=!item.render_views?.length;select.value='';
 select.onchange=()=>{if(!select.value)return;setRenderQuality(liveMode);photograph=true;$('poster').src=select.value;$('poster').alt='Static Blender render: '+select.selectedOptions[0].textContent;$('poster').hidden=false;$('full-render').href=select.value;};
}
function surfaceURL(id,extension){
 return './robotics/workcells/surfaces/'+id+'.'+extension+'?v='+(id==='afm'?'afm83':'stand1');
}
function buildContactView(){
 let button=$('contact-view');
 if(!button){button=document.createElement('button');button.id='contact-view';button.title='Orange wireframes show the collision shapes used by MuJoCo. Detailed visual surfaces may extend beyond them.';$('detail').after(button);}
 button.textContent='Contact shapes';button.setAttribute('aria-pressed','false');button.disabled=true;
 button.onclick=async()=>{
  const token=selection;
  if(renderMode==='photo')await setRenderQuality(liveMode);
  if(token!==selection||!current)return;button.disabled=true;
  try{
   if(!contactOverlay){
    const response=await fetch(current.collision,{signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('HTTP '+response.status);
    const data=await response.json();if(token!==selection)return;
    if(!current.lab){
      const res=await fetch(surfaceURL(current.id,'json'),{signal:AbortSignal.timeout(15000)});
      if(!res.ok)throw Error('Missing instrument housings');
      data.shapes.push(...(await res.json()).shapes);if(token!==selection)return;
    }
    if(current.robot){await robotUI.contacts(data,current.robot);if(token!==selection)return;}
    contactOverlay=new ContactOverlay(THREE,scene,data);contactOverlay.update((lastState||displayPose)?.poses);
   }
   contactOverlay.root.visible=!contactOverlay.root.visible;
   button.setAttribute('aria-pressed',String(contactOverlay.root.visible));
   button.textContent=contactOverlay.root.visible?'Hide contact shapes':'Contact shapes';
   photograph=false;$('poster').hidden=true;viewDirty=true;
  }catch(e){if(token===selection)error('Contact shapes unavailable: '+e.message);}
  finally{if(token===selection)button.disabled=false;}
 };
}
function buildControls(item){
 nikonPanel?.dispose();nikonPanel=null;
 buildRenderViews(item);buildContactView();$('controls').replaceChildren();
 if(item.robot){
   updateArm=robotControls.buildArmControls(send,item.robot);
   return;
 }
 if(item.id!=='tweezers'){
  nikonPanel=new BenchPanel(item,{send,runtime,getThree:()=>THREE,inspect:name=>{stopFollowing();inspectNikon(name);}});
  const files=document.createElement('details');
  const revision=item.id==='afm'?'afm83':'bench9';
  files.innerHTML='<summary>Benchmark downloads</summary><p><a href="./robotics/instruments.tar.gz?v=afm83" download>Native MuJoCo · all six instruments</a></p><p><a href="./robotics/'+item.id+'-examples.zip?v='+revision+'" download>Example trajectories for this instrument</a></p>';
  $('controls').append(files);
  return;
 }
 let list=item.controls.map(c=>({name:c.name,joint:item.links[c.link].joint.name,read:item.links[c.link].joint.name,limits:c.operating_limits||item.links[c.link].joint.range||[-6.283,6.283],scale:c.display_scale??(c.units==='m'?1000:180/Math.PI),unit:c.display_unit??(c.units==='m'?'mm':'°'),toggle:c.ui==='toggle',offLabel:c.off_label,onLabel:c.on_label}));
 list=list.filter(c=>c.joint!=='light_path_travel');
 if(item.light_path){const row=document.createElement('div');row.className='control';const label=document.createElement('label');label.textContent='Camera / eyepiece split';label.htmlFor='light-path-select';const select=document.createElement('select');select.id='light-path-select';for(const [i,fraction] of item.light_path.camera_fractions.entries()){const option=document.createElement('option');option.value=item.light_path.positions_m[i];option.textContent=Math.round(fraction*100)+'% camera · '+Math.round((1-fraction)*100)+'% eye';select.append(option);}select.value=.012;select.title=item.light_path.calibration;select.onchange=()=>send('command',{action:{light_path_travel:+select.value}});row.append(label,select);$('controls').append(row);}
 if(item.id==='tweezers')for(const [i,axis] of ['X','Y','Z'].entries())list.push({name:'Handle '+axis,read:'handle_'+i,axis:i,limits:i===2?[.005,.08]:[-.14,.14],scale:1000,unit:'mm'});
 if(item.id==='tweezers')for(const [i,name] of ['Tool roll','Tool pitch','Tool yaw'].entries())list.push({name,read:'tool_rotation_'+i,rotationAxis:i,limits:i===2?[-Math.PI,Math.PI]:[-Math.PI/4,Math.PI/4],scale:180/Math.PI,unit:'°'});
 for(const c of list){const row=document.createElement('div');row.className='control';const label=document.createElement('label'),text=document.createElement('span'),out=document.createElement('output');text.textContent=c.name;label.append(text,out);const input=document.createElement('input');input.type='range';input.min=c.limits[0]*c.scale;input.max=c.limits[1]*c.scale;input.step=(input.max-input.min)/(c.toggle?1:1500);input.value=0;input.dataset.toggle=String(!!c.toggle);input.dataset.offLabel=c.offLabel||'Off';input.dataset.onLabel=c.onLabel||'On';input.setAttribute('aria-label',c.name);input.dataset.read=c.read;input.dataset.scale=c.scale;input.dataset.unit=c.unit;if(c.axis!==undefined)input.dataset.fixtureAxis=c.axis;if(c.rotationAxis!==undefined)input.dataset.rotationAxis=c.rotationAxis;input.oninput=()=>{out.textContent=controlText(input,+input.value);};input.onchange=()=>{let action;if(c.rotationAxis!==undefined){const q=lastState?.poses?.tool?.q??[1,0,0,0];const e=new THREE.Euler().setFromQuaternion(new THREE.Quaternion(q[1],q[2],q[3],q[0]),'ZYX');e[['x','y','z'][c.rotationAxis]]=+input.value/c.scale;const result=new THREE.Quaternion().setFromEuler(e);action={tool_quaternion:[result.w,result.x,result.y,result.z]};}else if(c.axis!==undefined){const p=[...(lastState?.poses?.tool?.p??[0,0,.012])];p[c.axis]=+input.value/c.scale;action={tool_position:p};}else action={[c.joint]:+input.value/c.scale};send('command',{action});};row.append(label,input);$('controls').append(row);}
}
function updateFlexiblePose(settled=false){
 if(lastState&&model){
  if(hose?.update(lastState.poses))studio.dirty=true;
  if(paintPads?.(current.id,model,lastState.poses,lastState.extra||{},THREE))studio.dirty=true;
 }
 if(!lastState||!model||!flexibleDetails?.parts.length)return;
 // All flexible details follow measured rigid bodies. Deform once per drawn
 // frame, not per physics message. Ignore subpixel focus drift while orbiting;
 // close inspection, settled frames and pauses retain the original precision.
 const pixelSize=2*camera.position.distanceTo(orbit.target)/(camera.projectionMatrix.elements[5]*renderer.domElement.height);
 const tolerance=settled||lastState.paused?1e-7:Math.max(1e-7,Math.min(5e-6,pixelSize/32));
 if(flexibleDetails.update(lastState.q,tolerance))studio.dirty=true;
}
function setText(el,text){if(el.textContent!==text)el.textContent=text;}
function updateReadouts(rows,events){
 const metrics=$('metrics'),list=$('events');
 while(metrics.children.length>rows.length)metrics.lastElementChild.remove();
 for(const [i,[label,value]] of rows.entries()){
  let row=metrics.children[i];
  if(!row){
   row=document.createElement('div');row.className='metric';
   row.append(document.createElement('span'),document.createElement('span'));metrics.append(row);
  }
  setText(row.firstElementChild,label);setText(row.lastElementChild,value);
 }
 while(list.children.length>events.length)list.lastElementChild.remove();
 for(const [i,e] of events.entries()){
  const li=list.children[i]||list.appendChild(document.createElement('li'));
  setText(li,fmt(e.time,2)+' s · '+e.event.replaceAll('_',' '));
 }
}
function state(s){
 if(!current||s.asset!==current.id)return;
 if(renderMode==='photo'&&photoPaused&&!s.paused)stopPhoto();
 lastState=s;applyPoses(s.poses,s.paused);contactOverlay?.update(s.poses);
 if((paintPads||hose)&&modelReady)updateFlexiblePose();
 if(s.paused)updateFlexiblePose(true);
 setText($('connection'),'Live MuJoCo · in your browser');
 if(current.robot){
  if(s.task!==current.robot.id)return;
  const detail=current.robot.force_only&&s.failure?' · Reset to retry':
    s.unexpected?' · '+s.unexpected.replaceAll('_',' '):'';
  const label=s.failure?'Stopped · '+readable(s.failure):s.success?'Task completed':s.done?'Time limit reached':
    s.time===0&&s.paused?'Ready':s.paused?'Paused':s.running?
      (current.robot.companion?.score?s.arms[$('arm-side').value].metrics.phase:s.metrics.phase):'Manual';
  setText($('pause'),s.paused?'Resume':'Pause');$('pause').disabled=s.done;
  setText($('task-status'),(s.practice?'Practice · ':'')+label+detail);
  const time=fmt(s.time,2)+(s.practice||current.robot.force_only?'':' / '+current.robot.seconds)+' s';
  updateReadouts([['Simulation time',time],...robotUI.readouts(s,current.robot,label)],s.instrument?.events||[]);
  updateArm(s);return;
 }
 const tool=s.poses?.tool,q=tool?.q;
 const angles=q&&THREE?new THREE.Euler().setFromQuaternion(new THREE.Quaternion(q[1],q[2],q[3],q[0]),'ZYX'):null;
 nikonPanel?.update(s,angles);
 if(nikonPanel)followBench(s);
 for(const input of $('controls').querySelectorAll('input[data-scale]')){
  const {fixtureAxis,rotationAxis,read,scale}=input.dataset;
  let val=fixtureAxis!==undefined?tool?.p[+fixtureAxis]:s.q[read];
  if(rotationAxis!==undefined&&angles)val=angles[['x','y','z'][+rotationAxis]];
  if(val===undefined)continue;
  const value=val*scale;
  // The slider snaps to steps; avoid repeated writes of a value the browser
  // immediately rounds back. The numeric readout always uses the measured value.
  if(document.activeElement!==input&&Math.abs(input.valueAsNumber-value)>=input.step/2)input.value=value;
  setText(input.previousSibling.lastChild,controlText(input,value));
 }
 const objective=$('objective-select');
 if(s.objective?.indexed&&objective&&document.activeElement!==objective&&objective.value!==String(s.objective.station-1))objective.value=s.objective.station-1;
 const splitter=$('light-path-select');
 if(splitter&&!nikonPanel&&document.activeElement!==splitter){
  const travel=s.q.light_path_travel;
  const nearest=current.light_path.positions_m.reduce((a,b)=>Math.abs(b-travel)<Math.abs(a-travel)?b:a);
  const value=Math.abs(nearest-travel)<.0005?String(nearest):'';
  if(splitter.value!==value)splitter.value=value;
 }
 setText($('pause'),s.paused?'Resume':'Pause');
 const m=s.metrics||{},guard=s.guard_events?.at(-1);
 let status=s.failure?'Stopped · '+s.failure:s.success?'Task completed':s.done?'Time limit reached':s.paused?'Paused':s.running?'Baseline running':s.task?'Manual task control':'Ready to explore';
 if(nikonPanel&&m.phase&&s.running)status='Baseline · '+readable(m.phase);
 if(nikonPanel&&s.sample_fault)status=(s.failure?'Stopped':'Contact')+' · '+readable(s.sample_fault.reason);
 if(s.practice)status='Practice · '+status;
 if(guard&&s.time-guard.time<3&&!s.success)status=guard.reason;
 setText($('task-status'),status);
 const rows=[['Simulation time',fmt(s.time,2)+' s'],...instrumentReadouts(s)];
 if(nikonPanel?.measured!=null&&s.extra?.resistance_ohm==null)rows.push(['Measured A–B',nikonPanel.measured+' Ω']);
 if(m.exposures?.length)rows.push(['Saved images',m.exposures.map(x=>x+'×').join(' · ')]);
 if(m.error_m!==undefined)rows.push(['Position error',fmt(m.error_m*1000)+' mm']);
 if(m.gap_m!==undefined)rows.push([s.asset==='transfer'?'Chip to glass':'Tip clearance',fmt(m.gap_m*1000)+' mm']);
 if(m.defocus_m!==undefined)rows.push(['Defocus',fmt(m.defocus_m*1e6,2)+' µm']);
 rows.push([m.peak_contact_N!==undefined?'Peak contact':'Contact force',fmt(m.peak_contact_N??Math.max(0,...s.contacts.map(c=>c.normal_N)))+' N']);
 updateReadouts(rows,s.events||[]);
}
$('back').onclick=()=>{nikonPanel?.dispose();nikonPanel=null;stopPhoto();sceneReflections?.disposeModel();$('workspace').hidden=true;$('gallery').hidden=false;selection++;physicsActions=Promise.resolve();modelReady=false;modelLoading=false;modelAbort?.abort();current=null;physicsReady=false;cameraEnabled=false;qualityAvailability();runtime.close();$('connection').textContent='Gallery ready · runs in your browser';error('');};$('brand').onclick=ev=>{ev.preventDefault();$('back').click();};$('run').onclick=()=>send('task',{task:$('task').value,seed:+$('seed').value,run:true});$('manual').onclick=()=>send('task',{task:$('task').value,seed:+$('seed').value,run:false});$('pause').onclick=()=>send('pause');$('reset').onclick=()=>send('reset');$('overview').onclick=()=>{photograph=false;$('poster').hidden=true;cameraView(false);};$('detail').onclick=()=>{photograph=false;$('poster').hidden=true;cameraView(true);};$('still').onclick=()=>{if(renderMode==='photo')setRenderQuality(liveMode);const same=$('poster').getAttribute('src')===current.render&&!$('poster').hidden;photograph=!same;$('poster').src=current.render;$('full-render').href=current.render;$('poster').alt='Static Blender render; live state is available in Full instrument';$('poster').hidden=!photograph;};
$('detail-still').onclick=()=>{if(renderMode==='photo')setRenderQuality(liveMode);photograph=true;$('poster').src=current.detail_render;$('poster').alt='Blender detail render';$('poster').hidden=false;$('full-render').href=current.detail_render;};
$('task').onchange=updateDemo;
$('render-quality').onchange=()=>setRenderQuality($('render-quality').value);
$('confirm-focus').onclick=()=>send('finish');
// Bookmarks select an exercise and repeat its seed. Only the operator
// starts the clock, even when the model takes a while to download.
function taskAddress(){
 const url=new URL(location.href);
 const view=current?.robot&&robotCameras?.spec===current.robot&&robotCameras.select.value;
 if(view)url.searchParams.set('view',view);
 else url.searchParams.delete('view');
 const output=view&&cameraDepth?.through&&cameraDepth.mode.value;
 if(output&&output!=='rgb')url.searchParams.set('output',output);
 else url.searchParams.delete('output');
 if(output&&output!=='rgb'&&cameraDepth.ideal)url.searchParams.set('range','ideal');
 else url.searchParams.delete('range');
 if(current){
  url.searchParams.set('task',$('task').value);
  if(+$('seed').value>0&&$('seed').validity.valid)url.searchParams.set('seed',$('seed').value);
  else url.searchParams.delete('seed');
 }else{
  url.searchParams.delete('task');url.searchParams.delete('seed');
  if(robotUI)url.searchParams.set('mode',floorMode?'stand':dualMode?'dual':'robot');
 }
 history.replaceState(null,'',url);
}
for(const id of ['back','cards'])$(id).addEventListener('click',taskAddress);
for(const id of ['task','seed'])$(id).addEventListener('change',taskAddress);
try{const embedded=$('instrument-catalog');const r=embedded?JSON.parse(embedded.textContent):await (await fetch('./catalog.json')).json();instruments=r.instruments;$('connection').textContent=r.host+' · ready';for(const item of instruments){let card=$('cards').querySelector('[data-asset="'+item.id+'"]');if(!card){card=document.createElement('button');card.className='card';card.innerHTML='<img loading="lazy" alt=""><div class="caption"><div class="tag"></div><h2></h2><p></p></div>';card.querySelector('img').src=item.preview;card.querySelector('img').alt=item.title;card.querySelector('h2').textContent=item.title;card.querySelector('.tag').textContent='Interactive instrument';card.querySelector('p').textContent=item.tasks.length+' tasks · explore mechanisms';$('cards').append(card);}card.onclick=event=>{event.preventDefault();openInstrument(item);};}window.viewerReady=true;}catch(e){$('connection').textContent='Interactive controls unavailable';error('The render gallery remains available. Reload to retry interactive controls: '+e.message);}

function specimenCaption(frame,key){
 if(!frame.throughput)return (frame.optical_status||'optical path blocked').replaceAll('_',' ');
 const percent=frame.throughput*100;
 const fraction=percent<1?percent.toExponential(1):Math.round(percent);
 const role=frame.display_role==='live star chip'?readable(frame.optical_status):
   frame.display_role==='latest controller exposure'?'Controller exposure at '+fmt(frame.time_s,2)+' s':
   key==='probe'?'Measured needle motion; estimated optics':'Simulated specimen; estimated optics';
 return frame.magnification+'× · '+fmt(frame.field_width_m*1e6,0)+' µm field · '+fraction+'% light · '+role;
}
async function pollSpecimen(){
 for(;;){
  if(physicsReady&&cameraEnabled&&!operationBusy&&current?.specimen_camera&&!document.hidden&&!$('workspace').hidden){
   const key=current.id,token=selection,channel=$('optical-channel').value;
   try{
    const frame=await runtime.request('specimen',{channel});
    if(token===selection&&channel===$('optical-channel').value&&cameraEnabled){
     $('specimen-image').hidden=false;$('specimen-image').src=frame.image;
     if(current.robot){$('robot-image').hidden=!$('show-robot-image').checked;$('robot-image').src=frame.image;}
     $('specimen-caption').textContent=specimenCaption(frame,key);
     nikonPanel?.setPreview(frame);
    }
   }catch(e){if(token===selection){cameraEnabled=false;$('enable-camera').hidden=false;$('specimen-caption').textContent='Image stopped: '+e.message;}}
  }
  await new Promise(r=>setTimeout(r,(nikonPanel||current?.robot)&&cameraEnabled?350:1000));
 }
}
$('enable-camera').onclick=()=>{cameraEnabled=true;$('enable-camera').hidden=true;$('specimen-caption').textContent='Loading optical simulator…';};
pollSpecimen();
const bookmark=new URL(location.href).searchParams;
const bookmarked=instruments.find(item=>item.tasks.some(t=>t.id===bookmark.get('task')));
const floorMode=true;
const dualMode=floorMode||/^(dual|dex)\./.test(bookmark.get('task'))||(!bookmark.has('task')&&bookmark.get('mode')==='dual');
const robotMode=dualMode||bookmark.get('task')?.startsWith('robot.')||(!bookmarked&&bookmark.get('mode')==='robot');
const modeLink=$(floorMode?'stand-mode':dualMode?'dual-mode':robotMode?'robot-mode':'fixture-mode');
if(modeLink)modeLink.setAttribute('aria-current','page');
if(robotMode){
 try{
  [robotUI,robotControls]=await Promise.all([import('./robot-panel.js?v=23'),import('../../robot-controls.js?v=stand1')]);
  const cells=await robotUI.gallery(instruments,openInstrument,dualMode,floorMode);
  runtime=new robotUI.RobotRuntime(...handlers);
  robotUI.preparePanel(()=>{photograph=false;$('poster').hidden=true;cameraView('table');},dualMode,floorMode);
  if(floorMode)robotUI.stands.prepare(cells,cell=>{
    const initialView=isShoulderView(robotCameras.select.value)?'overhead':'';
    openInstrument({...cell,initialView});taskAddress();
  },()=>cameraView('chip'),send);
  if(dualMode){
    const label=document.createElement('label');
    label.innerHTML='Arm to control or inspect <select id="arm-side"><option value="left">Left arm</option><option value="right">Right arm</option></select>';
    label.className='arm-choice';
    $('robot-description').after(label);
    label.onchange=()=>{
      if(current.robot.hardware?.left)
        updateArm=robotControls.buildArmControls(send,current.robot,$('arm-side').value);
      if(lastState)state(lastState);
      if(modelReady&&robotDetail&&!robotCameras.active)cameraView(true);
    };
  }
  const {RobotCameras}=await import('./robot-cameras.js?v=23');
  robotCameras=new RobotCameras(view=>{
    if(physicsReady&&isShoulderView(view))send('aim',{view});
    if(!modelReady)return;
    photograph=false;$('poster').hidden=true;
    if(!view)cameraView(false);
    else if(occlusion)occlusion.kernelRadius=isShoulderView(view) ? .018 : .004;
    taskAddress();
    photoCameraDirty=true;viewDirty=true;
  });
  $('task').onchange=()=>{
    const selected=cells.find(i=>i.robot.id===$('task').value);if(!selected)return;
    if(current.robot.id===selected.robot.id)return;
    const shoulder=isShoulderView(robotCameras.select.value);
    if(current.robot.model!==selected.robot.model){
      openInstrument(shoulder?{...selected,initialView:'overhead'}:selected);
      return;
    }
    current={...selected};$('robot-phase').hidden=true;cameraEnabled=false;
    $('robot-image').hidden=true;$('robot-image').removeAttribute('src');
    $('enable-camera').hidden=false;$('specimen-image').hidden=true;
    $('specimen-panel').hidden=!current.specimen_camera||current.robot.score?.condition==='lift';
    $('robot-description').textContent=current.robot.description;
    robotUI.identify(current.robot);
    if(floorMode)updateArm=robotControls.buildArmControls(send,current.robot);
    $('poster').src=current.preview;$('full-render').href=current.render;
    updateDemo();send('reset');if(modelReady)cameraView(false);
    if(modelReady&&shoulder){robotCameras.select.value='overhead';taskAddress();}
  };
  const initial=cells.find(item=>item.robot.id===bookmark.get('task'));
  if(initial){
    const seed=Number(bookmark.get('seed'));
    if(Number.isInteger(seed)&&seed>=0&&seed<=4294967295)$('seed').value=seed;
    openInstrument({...initial,initialView:bookmark.get('view'),initialOutput:bookmark.get('output'),
      initialRange:bookmark.get('range')});
  }
 }catch(e){error('Robot gallery could not start: '+e.message);}
}else if(bookmarked){
 const seed=Number(bookmark.get('seed'));
 if(Number.isInteger(seed)&&seed>=0&&seed<=4294967295)$('seed').value=seed;
 openInstrument(bookmarked);
 $('task').value=bookmark.get('task');updateDemo();
}
