// Build measured controls from the actual joint range and detent metadata.
const tau=2*Math.PI;
const groups={
 zeiss:['Stage & turret','Slide & illumination'],
 transfer:['Microscope','Sample & rotation','Glass slide','Illumination & vacuum'],
 probe:['Optics & chuck','Left probe','Right probe'],
 bonder:['Workholder & optics','Bonding handle'],afm:['Enclosure & scanner']
};
export function instrumentControls(panel,section,act,add){
 const {item,sync}=panel,sections=[];
 for(const c of item.controls){
  const j=item.links[c.link].joint,k=j.name,linear=j.type==='slide';
  const idx=item.id==='zeiss'?(/light_path|clip|filter|neutral|lamp/.test(k)?1:0):
   item.id==='transfer'?(/stamp/.test(k)?2:/sample|rotation/.test(k)?1:/illumination|vacuum/.test(k)?3:0):
   item.id==='probe'?(/^left/.test(k)?1:/^right/.test(k)?2:0):item.id==='bonder'&&/^handle/.test(k)?1:0;
  const box=sections[idx]??=section(groups[item.id][idx],idx===0);
  const lamp=item.id==='zeiss'&&k==='lamp_angle';
  const sc=lamp?2:c.display_scale??(linear?1000:360/tau);
  const unit=lamp?'V':c.display_unit??(linear?'mm':'°');
  const limits=c.operating_limits||j.range||[-tau,tau];
  const drive=x=>act({[k]:x});
  const detent=item.detents?.some(d=>d.joint===k);
  const presets=k==='light_path_travel'?item.light_path.camera_fractions.map((v,i)=>[i*.006,Math.round(v*100)+'% camera']):
   k==='turret_angle'?[[0,'5×'],[-tau/4,'10×'],[-tau/2,'20×'],[tau/4,'100×']]:
   k==='objective_angle'?[[0,'10×'],[-tau/4,'20×'],[-tau/2,'50×'],[tau/4,'Empty']]:
   k==='filter_travel'?['Clear','Red','Green','Blue'].map((label,i)=>[.031*i,label]):
   k==='neutral_travel'?[[0,'Clear'],[.008,'ND in']]:
   c.ui==='toggle'?[[limits[0],c.off_label||'Off'],[limits[1],c.on_label||'On']]:null;
  panel.range(box,c.name,k,unit,limits[0]*sc,limits[1]*sc,linear||unit==='turn'?.0001:.01,
    s=>s.q[k]*sc,x=>drive(x/sc),detent);
  if(presets){
   const sel=add(box,'select',{ariaLabel:c.name+' position',id:k==='light_path_travel'?'light-path-select':'stops-'+k});
   add(sel,'option',{value:'',textContent:'Between stops',disabled:true});
   for(const [v,txt] of presets)add(sel,'option',{value:v,textContent:txt});
   sel.onchange=()=>drive(+sel.value);
   sync.push(s=>{
    if(document.activeElement===sel)return;
    const a=s.q[k],p=presets.find(([x])=>linear?Math.abs(a-x)<.00020:Math.cos(a-x)>Math.cos(.015));
    sel.value=p?.[0]??'';
   });
  }
  if(detent||item.springs?.includes(k))
   add(box,'button',{textContent:k==='clip_angle'?'Let clip close':'Release '+c.name.split(' · ')[0].toLowerCase(),
     title:'Remove fixture force and let the mechanism settle.',onclick:()=>act({release:k})});
 }
 if(item.id==='zeiss'){
  const box=section('Glass slide fixture',false);
  add(box,'p',{className:'small',textContent:'Hold the clip open to seat the glass. Then release the slide and let the clip close.'});
  add(box,'button',{textContent:'Hold and level',onclick:()=>act({aux_slide:panel.state.sites.slide_center})});
  add(box,'button',{textContent:'Release glass',onclick:()=>act({aux_slide:null})});
  const seat=add(box,'p',{className:'small measured'});
  sync.push(s=>{
    if(box.open)seat.textContent=(s.extra.slide_held?'Holding glass':'Glass free')+' · seat XYZ '+s.sites.slide_seat.map(n=>(n*1000).toFixed(2)).join(', ')+' mm';
  });
  for(const [i,a] of [...'XYZ'].entries())panel.range(box,'Slide '+a,'slide_'+a,'mm',i===2?-1:-320,320,.01,
     s=>s.sites.slide_center[i]*1000,x=>{
      const pos=Array.from(panel.state.extra.slide_target||panel.state.sites.slide_center);pos[i]=x*.001;act({aux_slide:pos});
     });
 }
}
export function instrumentReadouts(s){
 const q=s.q,e=s.extra||{},m=s.metrics||{};
 const mm=n=>(n*1e3).toFixed(3)+' mm';
 const force=n=>(n||0).toFixed(3)+' N';
 if(s.asset==='afm')return [['Platform travel',mm(q.approach_z)],['Drawer travel',mm(q.drawer_travel)]];
 if(s.asset==='transfer')return [['Rotation',((q.sample_theta_angle+q.sample_fine_angle)*360/tau).toFixed(3)+'°'],
   ['Vacuum',e.vacuum_sealed?'Sealed':q.vacuum_angle>1?'Valve open':'Vented'],
   ...(Number.isFinite(m.angular_error_deg)?[['Marker angle',m.angular_error_deg.toFixed(3)+'°']]:[])];
 if(s.asset==='zeiss')return [['Lamp',(q.meter_angle*5).toFixed(2)+' V'],['Clip',q.clip_angle>.45?'Open':'Closed']];
 if(s.asset==='probe')return [['Resistance',e.resistance_ohm==null?'Open':e.resistance_ohm+' Ω'],
   ['Left force',force(e.left_force_N)],['Right force',force(e.right_force_N)]];
 if(s.asset==='bonder')return [['Bond count',String(e.bond_count||0)],['Handle force',force(e.handle_force_N)],
   ['Wire',e.wire_broken?'Broken':(1000*(e.wire_speed_mps||0)).toFixed(2)+' mm/s']];
 return [];
}
