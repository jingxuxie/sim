// Bench fixture controls and photographs. Actions always go to the worker;
// sliders, image credit and downloads read back the measured state.
const $=id=>document.getElementById(id);
const tau=2*Math.PI;
function setText(node,text){if(node.textContent!==text)node.textContent=text;}
function element(parent,tag,props){
 const e=document.createElement(tag);Object.assign(e,props);parent.append(e);return e;
}
const reasons={
 shutter_closed:'Shutter closed', camera_port_dark:'Camera port dark', eyepiece_port_dark:'Eyepiece port dark',
 splitter_in_transit:'Bar between stops · field clipped',filters_dim:'Filters dim the image',
 empty_objective_port:'Empty port',objective_in_transit:'Objective between stops',
 image_available:'Star in view',star_out_of_view:'Star outside field',
 star_off_center:'Center the star',out_of_focus:'Refocus',motion_blur:'Motion blur',
 wait_until_still:'Let the image settle',release_chip_on_stage:'Release the chip and clear the tips',
 chip_off_stage:'Chip off stage',wrong_objective:'Select the required objective',
 chip_face_touched:'Clean face touched',objective_collision:'Objective collision'
};
export const readable=key=>reasons[key]||String(key||'').replaceAll('_',' ');

import {instrumentControls} from './instrument-controls.js?v=bench9';
export class BenchPanel {
 constructor(item,{send,runtime,getThree,inspect}){
  this.item=item;this.runtime=runtime;this.sync=[];this.rev=0;this.imagesKey='';
  const act=action=>send('command',{action});
  const container=$('controls');
  function section(title,open){
   const d=element(container,'details',{className:'nikon-group',open});
   element(d,'summary',{textContent:title});return d;
  }
  if(item.id==='nikon')this.nikonControls(section,act,item);
  else instrumentControls(this,section,act,element);
  this.toolControls(section,act,getThree);
  this.results(inspect,send);
 }
 nikonControls(section,act,item){
  const path=section('Illumination & camera',true);
  const shutter=element(path,'button',{id:'shutter-control',textContent:'Open shutter'});
  shutter.onclick=()=>act({shutter_travel:this.state?.q.shutter_travel>.0015?0:.003});
  const filters=element(path,'div',{className:'filters'});
  for(const n of [4,8,16]){
   const key='nd'+n+'_travel';
   const b=element(filters,'button',{id:'nd'+n+'-control',title:'In: transmission 10⁻'+n+'. Out: unfiltered.'});
   b.onclick=()=>act({[key]:this.state?.q[key]>.003?0:.006});
   this.sync.push(s=>{
    const pushed=s.q[key]<.003;
    setText(b,'ND'+n+(pushed?' · in':' · out'));
    b.setAttribute('aria-pressed',String(pushed));
   });
  }
  const label=element(path,'label',{htmlFor:'light-path-select',textContent:'Camera / eyepiece'});
  const preset=element(path,'select',{id:label.htmlFor});
  for(const [i,v] of item.light_path.camera_fractions.entries()){
   element(preset,'option',{value:item.light_path.positions_m[i],textContent:Math.round(100*v)+'% camera · '+Math.round(100*(1-v))+'% eye'});
  }
  element(preset,'option',{value:'',textContent:'Between stops · clipped field',disabled:true});
  preset.onchange=()=>act({light_path_travel:+preset.value});
  this.range(path,'Selector travel','light_path_travel','mm',0,12,.01,
    s=>s.q.light_path_travel*1000,x=>act({light_path_travel:x*.001}),true);
  const release=element(path,'button',{id:'release-splitter',textContent:'Release bar'});
  release.onclick=()=>act({release_splitter:true});
  element(path,'p',{className:'small',textContent:'Drag to hold between stops. Release the bar to let it settle.'});
  const small=element(path,'details',{});
  element(small,'summary',{textContent:'Hold or release individual stops'});
  for(const k of ['shutter','nd4','nd8','nd16']){
    const name=k+'_travel';
    this.range(small,k.toUpperCase(),name,'mm',0,k==='shutter'?3:6,.01,
      s=>s.q[name]*1000,x=>act({[name]:x*.001}),true);
    element(small,'button',{textContent:'Release '+k.toUpperCase(),onclick:()=>act({release:name})});
  }
  this.sync.push(s=>{
   setText(shutter,s.q.shutter_travel>.0015?'Close shutter':'Open shutter');
   shutter.setAttribute('aria-pressed',String(s.q.shutter_travel>.0015));
   const index=item.light_path.positions_m.find(x=>Math.abs(x-s.q.light_path_travel)<=.00020);
   if(document.activeElement!==preset)preset.value=index??'';
  });

  const stage=section('Stage & turret',true);
  element(stage,'label',{htmlFor:'objective-select',textContent:'Objective turret'});
  const lenses=element(stage,'select',{id:'objective-select'});
  for(const [i,lens] of ['20×','100×','Empty','Empty','Empty','5×','10×'].entries())
   element(lenses,'option',{value:i,textContent:(i+1)+' · '+lens});
  lenses.onchange=()=>act({turret:Number(lenses.value)});
  element(stage,'button',{textContent:'Release turret',onclick:()=>act({release:'turret_angle'})});
  const xyz=element(stage,'p',{className:'small measured'});
  this.sync.push(s=>setText(xyz,['x','y','z'].map(a=>a.toUpperCase()+' '+(1000*s.q['stage_'+a]).toFixed(a==='z'?4:3)).join(' · ')+' mm'));
  element(stage,'p',{className:'small',textContent:'Lower the stage before turning toward a longer lens. Each turn moves X by 20 mm, Y by 16 mm, coarse focus by 5 mm and fine focus by 100 µm.'});
  for(const [name,key,j,lo,hi] of [
   ['X wheel','x_angle','kx',-1.95,1.95],['Y wheel','y_angle','ky',-1.6875,1.6875],
   ['Coarse focus','coarse_angle','coarse',-2.1,4.1],['Fine focus','fine_angle','fine',-2,2]
  ])this.range(stage,name,key,'turn',lo,hi,.0001,s=>s.q[key]/tau,x=>act({[j]:x*tau}));

 }
 toolControls(section,act,getThree){
  const tool=section('Tweezer fixture',false);
  this.tool=tool;
  element(tool,'p',{className:'small',textContent:'Open wider than the 10 mm chip, then relax the tips against its edges. Keep the marked face clear.'});
  const tipOffset=element(tool,'p',{className:'small measured'});
  this.sync.push(s=>{
   if(!tool.open)return;
   const {jaw_left_tip:a,jaw_right_tip:b,device_chip_center:c}=s.sites;
   const offset=c.map((p,i)=>'XYZ'[i]+' '+(1000*(p-(a[i]+b[i])/2)).toFixed(2)).join(' · ');
   const [w,x,y,z]=s.poses.chip.q;
   const yaw=Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))*360/tau;
   setText(tipOffset,'Tip midpoint to chip center: '+offset+' mm. Chip yaw '+yaw.toFixed(1)+'°.');
  });
  const grip=x=>act({jaw_left_angle:x,jaw_right_angle:x});
  const quick=element(tool,'div',{className:'filters'});
  element(quick,'button',{textContent:'Spread tips',onclick:()=>grip(.039)});
  element(quick,'button',{textContent:'Relax tips',onclick:()=>grip(0)});
  this.range(tool,'Tip opening','gap','mm',2,14.3,.01,s=>{
   const {jaw_left_tip:a,jaw_right_tip:b}=s.sites;
   return 1000*Math.hypot(...a.map((x,i)=>x-b[i]))-.28;
  },x=>grip((x-7.0327)/161.66));
  this.range(tool,'Travel speed','tool_speed','mm/s',.1,100,.1,
   s=>s.tool_speed*1000,x=>act({tool_speed:x*.001}));
  for(const [i,a] of ['X','Y','Z'].entries()){
   this.range(tool,'Handle '+a,'handle_'+i,'mm',[-650,-600,-1][i],[650,600,650][i],.01,s=>s.poses.tool.p[i]*1000,x=>{
    const pos=[...this.state.poses.tool.p];pos[i]=x*.001;act({tool_position:pos});
   });
  }
  for(const [i,a] of ['x','y','z'].entries())
   this.range(tool,['Tilt X','Tilt Y','Yaw'][i],'rotate_'+i,'°',-180,180,.05,
    (s,angles)=>angles?360*angles[a]/tau:0,x=>{
     const T=getThree(),q=this.state.poses.tool.q;
     const angles=new T.Euler().setFromQuaternion(new T.Quaternion(q[1],q[2],q[3],q[0]),'ZYX');
     angles[a]=x*tau/360;const r=new T.Quaternion().setFromEuler(angles);
     act({tool_quaternion:[r.w,r.x,r.y,r.z]});
    });

 }
 results(inspect,send){
  this.inspect=element($('detail').parentElement,'select',{id:'inspect-nikon',ariaLabel:'Inspect mechanism'});
  const views=this.item.id==='nikon'?[['head','Camera bar'],['filters','ND filters'],['objectives','Objectives']]:[['work','Work area']];
  for(const [value,textContent] of [['','Inspect…'],['bench','Table & tools'],['chip','Chip edges'],...views])
   element(this.inspect,'option',{value,textContent});
  this.inspect.onchange=()=>{inspect(this.inspect.value);this.inspect.value='';};
  this.notes=element($('task').parentElement,'p',{className:'small'});$('task').after(this.notes);
  this.practiceRow=element($('task').parentElement,'label',{className:'practice-row'});
  this.practice=element(this.practiceRow,'input',{type:'checkbox',id:'untimed'});
  this.practiceRow.append('Untimed manual practice');
  $('seed').parentElement.after(this.practiceRow);
  this.pin=element($('specimen-panel'),'button',{textContent:'Pin live image',hidden:true});
  this.preview=element($('canvas').parentElement,'button',{className:'preview-nikon',title:'Unpin live image',hidden:true});
  this.pin.onclick=this.preview.onclick=()=>{
   this.preview.hidden=!this.preview.hidden;
   setText(this.pin,this.preview.hidden?'Pin live image':'Unpin live image');
  };
  this.previewImage=element(this.preview,'img',{alt:'Pinned microscope image'});
  this.previewText=element(this.preview,'span',{});
  this.panel=element($('specimen-panel'),'section',{className:'exposure-panel',hidden:true});
  this.capture=element(this.panel,'button',{className:'primary',id:'capture-image',textContent:'Take camera image',onclick:()=>send('capture')});
  this.hint=element(this.panel,'p',{className:'small',role:'status'});
  this.images=element(this.panel,'div',{className:'exposures'});
 }
 range(parent,name,key,unit,min,max,step,read,commit,continuous=false){
  const row=element(parent,'div',{className:'control nikon-range'});
  const label=element(row,'label',{htmlFor:'range-'+key,textContent:name+' ('+unit+')'});
  const target=element(row,'input',{type:'number',min,max,step,ariaLabel:name+' value'});
  const slider=element(row,'input',{type:'range',id:label.htmlFor,min,max,step});
  slider.dataset.read=key;
  let sent=0;
  slider.oninput=()=>{
   target.value=slider.value;
   if(continuous&&performance.now()-sent>60){sent=performance.now();commit(+slider.value);}
  };
  slider.onchange=()=>commit(+slider.value);
  target.onchange=()=>{
   if(Number.isFinite(target.valueAsNumber))commit(Math.max(min,Math.min(max,target.valueAsNumber)));
  };
  this.sync.push((s,angles)=>{
   const value=read(s,angles);
   if(!Number.isFinite(value)||document.activeElement===slider&&slider.matches(':active'))return;
   if(document.activeElement!==target&&(!target.value||Math.abs(+target.value-value)>=step/2))
    target.value=value.toFixed(step>=.1?1:step>=.01?2:4);
   if(Math.abs(slider.valueAsNumber-value)>=step/2)slider.value=value;
  });
 }
 selected(task){
  this.practiceRow.hidden=!task?.chip_task;
  const caution=['probe','bonder'].includes(this.item.id)?' Touch the top only with the instrument tip on its target pad.':
     task?.chip_task==='cycle'||task?.chip_task==='access'?'':' Keep the top face clear.';
  setText(this.notes,task?.description?task.description+caution+' Time limit: '+task.seconds+' s.':'Calibration exercise · uses a reference specimen.');
 }
 setPreview(frame){
  this.pin.hidden=false;this.previewImage.src=frame.image;
  setText(this.previewText,(frame.magnification?frame.magnification+'× · ':'')+
    (frame.channel==='eyepiece'?'Eyepiece':'Camera')+' · Unpin');
 }
 update(s,angles){
  this.state=s;
  if(!s.events?.some(e=>e.event==='resistance_measured'))this.measured=null;
  else if(s.extra?.resistance_ohm!=null)this.measured=s.extra.resistance_ohm;
  for(const sync of this.sync)sync(s,angles);
  const t=this.item.tasks.find(t=>t.id===s.task),m=s.metrics||{};
  this.panel.hidden=!t?.exposures?.length;
  this.capture.disabled=!!s.done||!t?.exposures?.length;
  const message=m.ready_to_capture?'Ready to photograph':readable(m.capture_reasons?.[0]);
  setText(this.hint,s.success?'Images saved · select one to download':s.failure?readable(s.failure):
    m.last_exposure&&!m.last_exposure.accepted&&s.time-m.last_exposure.time_s<2?'Not saved: '+readable(m.last_exposure.reasons[0]):message);
  const key=m.exposures?.length?s.task+':'+m.exposures+':'+m.last_exposure?.time_s:'';
  if(key===this.imagesKey)return;
  this.imagesKey=key;const revision=++this.rev;
  if(!key){this.images.replaceChildren();return;}
  this.runtime.request('exposures').then(frames=>{
   if(revision!==this.rev)return;
   this.images.replaceChildren();
   for(const frame of frames){
    const a=element(this.images,'a',{href:frame.image,download:'star-'+frame.mag+'x.png'});
    element(a,'img',{src:frame.image,alt:'Accepted '+frame.mag+'× image'});
    a.append(frame.mag+'× · PNG');
   }
  }).catch(e=>{if(revision===this.rev)setText(this.hint,'Images unavailable: '+e.message);});
 }
 dispose(){
  this.rev++;this.inspect.remove();this.notes.remove();this.practiceRow.remove();this.panel.remove();this.pin.remove();this.preview.remove();
 }
}
export {BenchPanel as NikonPanel};
