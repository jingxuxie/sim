// Base registration is graded in measured Cartesian coordinates, independent
// of the order or size of movements made at the clamp slot and swivel.
import {builder,disturbance,ccd,sample,meter,apd,fmt,check,pl,pol,power,set,record,log} from './optical.mjs?v=7';

const names={entry:'Entrance iris',ex1:'Steering mirror 1',ex2:'Steering mirror 2',
 ex_iris:'Expander iris',pick_iris:'Fiber alignment iris',c_lens:'750 mm lens',
 tun_i0:'Tunable iris 1',tun_i1:'Tunable iris 2',t_i:'Interferometer entrance',
 s_i:'Streak high iris',sm2:'Spectrometer fold 2',sp_i0:'Spectrometer iris 1',sp_i1:'Spectrometer iris 2',
 b1:'Input iris',b2:'Output iris',cold_i:'Cold axis iris',g1:'DPSS fold 1',r1:'Collection fold',r2:'Spatial filter fold'};
const round=x=>Math.round(x*100)/100;

// Component-local vector from the post center to its table tap, mm.
// To translate the iris toward the incident beam while preserving its
// heading, swivel the fork *and* vary the distance in its 31.5 mm slot.
const taps={entry:[45,-5],tun_i0:[35,7],tun_i1:[35,-12],cold_i:[55,-3]};
function relocate(id,along){
 if(!along)return {slot:0,arc:0};
 const [x,y]=taps[id];
 return {slot:round(Math.hypot(x,y-along)-Math.hypot(x,y)),
         arc:round((Math.atan2(y-along,x)-Math.atan2(y,x))*180/Math.PI)};
}

const drive=(joint,delta,say,tool='long')=>({say,focus:joint,drive:{joint,delta,tool}});
const park=id=>({say:'Return the driver to the tray and check the light path.',focus:id,park:true});
function move(id,along=0){
 const {slot,arc}=relocate(id,along),focus=id+'.clamp';
 const tool=id==='sm2'?'allen5':'long';
 return [
  drive(focus,90,tool==='allen5'?'Use the short leg of the 5 mm key to clear the mirror. Back out the fork bolt.':
        'Loosen the fork bolt on '+names[id]+' by a quarter turn. Leave the post lock tight.',tool),
  {say:along?'Slide and swivel together to move '+Math.abs(along)+' mm along the beam.':
       'Slide and swivel the fork until the post is back on its mark.',focus,q:{[id+'.slot']:slot,[id+'.arc']:arc}},
  drive(focus,-90,'Seat the washer against the fork to lock XY.',tool),park(id)
 ];
}
function lift(id){
 const focus=id+'.screw';
 return [
  {say:'Support '+names[id]+' before releasing the sleeve.',focus,support:{id,on:true}},
  drive(focus,90,'Back out the post lock 0.25 mm. The fork bolt stays tight.'),
  set(id+'.height',0,'Match the optical center to the beam height.'),
  drive(focus,-90,'Tighten the sleeve before letting go.'),
  {say:'Withdraw the support and check that the height holds.',focus,support:{id,on:false}},
  park(id)
 ];
}
function restore(joint,angle){
 return [drive(joint,-angle,'Turn the rear '+joint.split('.')[1]+' adjuster to restore the reflected direction.','fine'),
         park(joint.split('.')[0])];
}
function misalign(q){
 // Open the relevant locks, disturb the coordinates and re-lock at the
 // wrong pose. Reset never starts with a freely falling post.
 const closed={};
 for(const k of Object.keys(q)){
  const [id,j]=k.split('.');
  if(j==='arc'||j==='slot')closed[id+'.clamp']=0;
  if(j==='height')closed[id+'.screw']=0;
 }
 const opened=Object.fromEntries(Object.keys(closed).map(k=>[k,90]));
 return [{q:{...opened,...q}},{q:closed}];
}
function registered(id,along=0,tol=.15){
 const key=id+'.optic';
 const dist=({state,spec})=>{
  const target=spec.start.sites[key];
  return Math.hypot(...state.sites[key].p.map((v,i)=>v-target.p[i]-along*target.n[i]));
 };
 return check(names[id]+' · position error ≤ '+tol+' mm',
   c=>dist(c)<=tol,c=>fmt(dist(c))+' mm');
}
function centered(id,tol=.15){
 const radius=c=>{
  const hits=c.result.hits[id+'.optic']||[];
  const beam=hits.find(h=>h.accepted>0);
  return beam?Math.hypot(...beam.uv):Infinity;
 };
 return check(names[id]+' · beam offset ≤ '+tol+' mm',c=>radius(c)<=tol,
              c=>radius(c)===Infinity?'dark':fmt(radius(c))+' mm');
}
const secured=(...parts)=>check('Tighten both locks (≤10°), withdraw support and park tools',c=>
 !c.state.driver&&!c.state.supported?.length&&parts.every(id=>
   Math.abs(c.q[id+'.clamp'])<=10&&Math.abs(c.q[id+'.screw'])<=10)&&
 ['fine','long','allen2','allen5'].every(id=>{
  const key=id+'.root',a=c.spec.start.poses[key].p,b=c.state.poses[key].p;
  return Math.hypot(...b.map((v,i)=>v-a[i]))<10;
 }));
function measured(id,threshold,...requirements){
 return log(id,{...threshold,label:'Record: '+threshold.label,
   test:c=>threshold.test(c)&&requirements.every(rule=>rule.test(c))});
}

export function tasks(seed=0){
 const list=[],add=builder('Mounts',list);
 let key=0;
 const vary=(lo,hi)=>Math.abs(disturbance(seed,++key,lo,hi));
 const tilt=disturbance(seed,20,24,46),tip=disturbance(seed,22,15,33);
 const tools={tools:true};
 const back=vary(6,8),space=vary(5,8),cold=vary(8,10)/10;

 add('mt.lift-iris','Lift a slipped entrance iris',1,
  'The entrance iris has slipped below the 532 nm rail. Support it, raise it and secure the post. Recover 85 nW of CCD emission through the narrow opening.',
  misalign({'entry.lever':57,'entry.height':-vary(5,9)}),
  [registered('entry'),centered('entry'),secured('entry'),pl(85)],lift('entry'),tools);

 const opo=power('OPO ≥ 110 µW at meter',meter,110);
 add('mt.move-iris','Slide the entrance iris toward the source',2,
  'Move the entrance iris '+back+' mm upstream (+Y) without widening it or changing beam height. Keep ≥110 µW of OPO light at the meter.',
  [{q:{'entry.lever':57}}],[registered('entry',back),centered('entry'),secured('entry'),opo],
  move('entry',back),{...tools,preset:2,detector:meter});

 add('mt.fold-pair','Re-register two steering mirrors',2,
  'Restore the first steering mirror to its footprint. Correct its tilt and the second mirror’s tip until the beam threads the expander iris and yields ≥85 nW at the CCD.',
  misalign({'ex1.arc':vary(5,9),'ex1.slot':-vary(3,6),'ex1.tilt':tilt,'ex2.tip':tip,'ex_iris.lever':57}),
  [registered('ex1'),centered('ex2'),centered('ex_iris'),secured('ex1','ex2'),pl(85)],
  [...move('ex1'),...restore('ex1.tilt',tilt),...restore('ex2.tip',tip)],tools);

 add('mt.relay-post','Recover a narrow-slit spectrum',2,
  'Recenter the 750 mm relay lens vertically before narrowing the slit to 40 ± 2 µm. Recover ≥76 nW of CCD emission.',
  misalign({'c_lens.height':-vary(4,8)}),
  [registered('c_lens'),secured('c_lens'),check('Slit 38–42 µm',c=>Math.abs(c.q['spec.slit']-.04)<=.002001,
     c=>fmt(1000*c.q['spec.slit'])+' µm'),pl(76)],
  [...lift('c_lens'),set('spec.slit',.04,'Narrow the slit and check the collected line.')],tools);

 const aux='fiber.optic';
 add('mt.relay-to-fiber','Repair the auxiliary fiber relay',3,
  'Re-seat the 750 mm relay lens and fiber alignment iris. Send ≥65 nW of emission to the auxiliary fiber through the pre-set stop.',
  misalign({'c_lens.slot':vary(3,6),'c_lens.height':-vary(3,7),'pick_iris.slot':-vary(5,8),'pick_iris.lever':54}),
  [registered('c_lens'),registered('pick_iris'),centered('pick_iris'),secured('c_lens','pick_iris'),pl(65,aux)],
  [...move('c_lens'),...lift('c_lens'),...move('pick_iris'),
   set('fiber_pick.flip',90,'Flip the main relay out to feed the auxiliary fiber.',aux)],{...tools,detector:aux});

 const exc=[registered('entry'),registered('ex1'),registered('ex2'),centered('ex_iris'),secured('entry','ex1','ex2')];
 add('mt.recommission','Commission excitation, then collection',3,
  'Restore the entrance iris and mirrors 1–2. With the excitation hardware secured, record ≥970 µW at the meter. Return light to the sample and repair the relay lens for ≥85 nW CCD emission.',
  misalign({'meter_pick.flip':0,'entry.slot':vary(3,6),'entry.lever':57,'ex1.arc':vary(6,8),
            'ex1.tilt':tilt,'ex2.height':-vary(6,9),'ex_iris.lever':57,'c_lens.height':-vary(4,7)}),
  [measured(meter,power('aligned pump ≥ 970 µW',meter,970),...exc),...exc,
   registered('c_lens'),secured('c_lens'),pl(85)],
  [...move('entry'),...move('ex1'),...lift('ex2'),...restore('ex1.tilt',tilt),
   record(meter,'Record the pump with both steering mirrors secured.'),
   set('meter_pick.flip',90,'Clear the meter pickoff and inspect the spectrum.',ccd),
   ...lift('c_lens')],{...tools,detector:meter});

 add('af.gemini-post','Restore the interferometer entrance height',1,
  'Lift the slipped iris before GEMINI. Keep its small aperture centered and recover ≥26 nW of emission at the APD.',
  misalign({'t_i.lever':57,'t_i.height':-vary(5,9)}),
  [centered('t_i'),secured('t_i'),pl(26,apd)],lift('t_i'),{...tools,preset:3,detector:apd});

 add('af.iris-baseline','Extend the tunable alignment baseline',3,
  'Space the two tunable irises '+(106+2*space)+' mm apart: move the first '+space+' mm upstream (−Y) and the second '+space+' mm downstream (+Y). Preserve the midpoint and ≥138 nW CCD emission.',
  [{q:{'tun_i0.lever':57,'tun_i1.lever':57}}],
  [registered('tun_i0',space),registered('tun_i1',-space),centered('tun_i0'),centered('tun_i1'),
   secured('tun_i0','tun_i1'),pl(138)],
  [...move('tun_i0',space),...move('tun_i1',-space)],tools);

 const streak='streak.streak';
 add('af.streak-stop','Reopen the streak path through a slipped iris',2,
  'Select the streak camera. Recenter the high rail iris in XY and height without widening it. Recover ≥100 nW of emission at the streak sensor.',
  misalign({'s_i.slot':-vary(4,7),'s_i.height':-vary(4,7),'s_i.lever':57}),
  [registered('s_i'),centered('s_i'),secured('s_i'),pl(100,streak)],
  [set('ultra.flip',0,'Send the return beam to the streak rail.'),...move('s_i'),...lift('s_i')],
  {...tools,detector:streak});

 add('af.register-slit-fold','Thread the two spectrometer irises',2,
  'Return spectrometer fold 2 to its mark, then steer through both irises. Recover ≥138 nW CCD emission without opening the stops.',
  misalign({'sm2.arc':vary(4,7),'sm2.slot':-vary(3,5),'sm2.tilt':tilt,'sp_i0.lever':48,'sp_i1.lever':48}),
  [registered('sm2'),centered('sp_i0'),centered('sp_i1'),secured('sm2'),pl(138)],
  [...move('sm2'),...restore('sm2.tilt',tilt)],tools);

 add('af.spatial-bench','Recover the spatial filter on the raised board',3,
  'Align the input and output irises with the cage. Re-seat the spatial filter fold and trim its tilt to recover ≥130 nW of CCD emission through the Fourier-plane pinhole.',
  misalign({'r2.arc':-vary(4,6),'r2.tilt':tilt,'b1.slot':-vary(4,6),'b1.lever':50,
            'b2.slot':-vary(4,6),'b2.lever':50}),
  [registered('r2'),centered('b1'),centered('b2'),secured('b1','b2','r2'),pl(130)],
  [...move('r2'),...move('b1'),...move('b2'),...restore('r2.tilt',tilt)],tools);

 add('ab.cold-window','Reposition the iris in the cold-axis gap',2,
  'Move the cold axis iris '+cold+' mm away from the cryostat (−Y), within 40 µm. Clear the injection beamsplitter and preserve ≥135 nW CCD emission.',
  [{q:{'cold_i.lever':57}}],[registered('cold_i',cold,.04),centered('cold_i'),secured('cold_i'),pl(135)],
  move('cold_i',cold),tools);

 const launch='green_fc.optic',dp=power('532 nm launch ≥ 850 µW',launch,850);
 add('ab.register-launch','Re-seat the DPSS launch fold',2,
  'Re-seat DPSS fold 1 at the launch rail, correct its tilt and record ≥850 µW coupled to the 532 nm fiber with the tools parked.',
  misalign({'g1.slot':vary(3,6),'g1.arc':vary(4,6),'g1.tilt':tilt}),
  [registered('g1'),centered('g1'),secured('g1'),measured(launch,dp,secured('g1'),registered('g1'))],
  [...move('g1'),...restore('g1.tilt',tilt),record(launch,'Record the coupled pump power.')],
  {...tools,detector:launch});

 add('ab.receive-fold','Re-seat a collection mirror',2,
  'The collection fold on the raised board has slipped horizontally and vertically. Restore its footprint and tip for ≥147 nW CCD emission through the return fiber.',
  misalign({'r1.arc':vary(4,6),'r1.height':-vary(4,7),'r1.tip':tip}),
  [registered('r1'),centered('r1'),secured('r1'),pl(147)],
  [...move('r1'),...lift('r1'),...restore('r1.tip',tip)],tools);

 const circular=pol([0,0,1]);
 add('ab.circular-recovery','Rebuild a circular-pump fiber measurement',3,
  'Restore the launch fold and cold iris. Record ≥400 µW with positive circular polarization at the sample. Re-seat the collection fold and preserve the pump for ≥135 nW CCD emission.',
  misalign({'g1.arc':vary(4,7),'g1.tilt':tilt,'cold_i.height':-vary(4,7),'cold_i.lever':57,
            'r1.slot':vary(3,6),'r1.arc':vary(4,6),'r1.tip':tip}),
  [measured(sample,power('circular pump ≥ 400 µW',sample,400),circular,secured('g1','cold_i')),
   circular,registered('g1'),centered('cold_i'),registered('r1'),secured('g1','cold_i','r1'),pl(135)],
  [...move('g1'),...restore('g1.tilt',tilt),...lift('cold_i'),
   set('quarter.rotate',45,'Rotate the quarter-wave plate for positive circular polarization.',sample),
   record(sample,'Confirm the circular pump and record its power before repairing the return.'),
   ...move('r1').map(a=>({...a,monitor:ccd})),...restore('r1.tip',tip)],{...tools,detector:sample});
 return list;
}
