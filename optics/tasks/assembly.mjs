import {set,check,builder,pl,log,record,ccd,fmt,disturbance} from './optical.mjs?v=7';
import {irisRadius} from '../trace.mjs?v=7';

const [H,F,W,B,P,I]=['kit_holder','kit_fork','kit_washer','kit_bolt','kit_post','kit_iris'];
const stack=[H,F,W,B,P,I];
const name=['pedestal holder','clamping fork','washer','M6 bolt','steel post','iris'];
const installation=['Set the pedestal 35 mm west of the tap.','Slide the fork over the lip of the pedestal.',
  'Drop the washer onto the shoulder in the slot.','Guide the shank through the washer to the tap.',
  'Lower the post into the sleeve.','Mate the ID25 to the stud.'];
const slide='drawer.pull',bolt=B+'.screw',lock=H+'.screw',height=H+'.height',lever=I+'.lever';
const open=set(slide,180,'Extend the drawer fully to clear the overhang.');
const close=set(slide,0,'Slide the parts drawer shut.');
const block=set('stop.flip',0,'Block excitation before working on the beamline.');
const testBeam={...set('stop.flip',90,'Open the excitation path and check the CCD.'),focus:I};
const park={say:'Park the driver to clear the assembly.',park:true};
const drive=(joint,delta,say)=>({say,focus:joint,drive:{tool:'long',joint,delta}});
const tighten=drive(bolt,-2160,'Run the M6 × 12 bolt down six turns with the 5 mm screwdriver.');
const loosen=drive(lock,90,'Back out the holder screw a quarter turn.');
const fasten=drive(lock,-90,'Lock the raised post before removing support.');
const support=on=>({say:on?'Support the post.':'Check that the post holds its height.',focus:H,support:{id:H,on}});
const move=(op,part,say,focus=part,tap)=>({say,focus,assembly:{part,op,...(tap?{tap}:{})}});
const fit=(part,tap=300)=>[
 move('pick',part,'Lift the '+name[stack.indexOf(part)]+' out of its compartment.','drawer'),
 move('place',part,installation[stack.indexOf(part)],part,part===H?tap:null)];
const take=part=>[move('remove',part,'Withdraw the '+name[stack.indexOf(part)]+'.'),
 move('return',part,'Place it back in its drawer compartment.','drawer')];
const dial=d=>set(lever,60*Math.asin((12.5-d/2)/32)/Math.asin(11.8/32),'Set the iris opening to '+d+' mm.');
const raise=set(height,0,'Bring the axis of the iris to the 130 mm beam height.');
const fix=[support(true),raise,fasten,park,support(false)];
const frame=[...fit(F),...fit(W),...fit(B),tighten,park];
const shaft=[loosen,park,...fit(P)];
const finish=[...shaft,...fit(I),...fix,dial(5)];
const strip=[...take(I),support(true),loosen,park,set(height,-10,'Lower the supported post to its stop.'),
 support(false),...take(P),drive(bolt,2160,'Unscrew the fork bolt until its tip clears the tap.'),
 park,...take(B),...take(W),...take(F)];

const loc=c=>c.state.assembly;
const installed=c=>loc(c).mounted;
const dist=(p,target)=>Math.hypot(...p.map((x,i)=>x-target[i]));
function atMate(c,id){
 if(!installed(c).includes(id))return false;
 const p=c.state.poses[id+'.root'];
 const z=({[W]:5.41,[P]:31.95+c.q[height],[I]:130+c.q[height]})[id]||0;
 const yaw=id===I?Math.PI/8:0;
 return dist(p.p,[id===W||id===B?825:790,loc(c).tap,z+.025])<.5&&
   Math.abs(p.q[0]*Math.cos(yaw)+p.q[3]*Math.sin(yaw))>Math.cos(Math.PI/180);
}
function free(c){return installed(c).length+loc(c).parked.length<6;}
const all=n=>check(name.slice(0,n).join(', ')+' fitted',
 c=>installed(c).length===n&&stack.slice(0,n).every(k=>atMate(c,k)),
 c=>installed(c).length+' of '+n);
const allSix={...all(6),label:'Six parts installed'};
const stored=n=>check(n+' parts stored',c=>loc(c).parked.length===n&&loc(c).parked.every(id=>{
 const key=id+'.root',[x,y,z]=c.spec.start.poses[key].p;
 return dist(c.state.poses[key].p,[x,y-c.q[slide],z])<.5;
}),c=>loc(c).parked.length+' of '+n);
const center=check('Foot on the pump rail',c=>loc(c).tap===300&&
  Math.hypot(...c.state.poses[H+'.root'].p.map((a,i)=>a-[790,300,0][i]))<.5,
  c=>loc(c).tap?'Tap (825, '+loc(c).tap+') mm':'not installed');
const handFree=check('Grasp released · driver parked',c=>!free(c)&&
 !c.state.driver&&!c.state.supported?.includes(H)&&['long','allen5','fine','allen2'].every(id=>
   dist(c.state.poses[id+'.root'].p,c.spec.start.poses[id+'.root'].p)<10));
const fast=(id,label)=>check(label,c=>installed(c).includes(id.split('.')[0])&&Math.abs(c.q[id])<5,
 c=>fmt(c.q[id]/360)+' turns out');
const bolted=fast(bolt,'Fork bolt tight'),locked=fast(lock,'Holder screw tight');
const closed=check('Drawer closed',c=>c.q[slide]<1,c=>fmt(c.q[slide])+' mm');
const hit=c=>c.result.hits[I+'.optic']?.find(h=>h.source==='green.optic'&&!h.reflected&&!h.pl);
const offset=c=>Math.hypot(...(hit(c)?.uv??[Infinity,0]));
const aligned=check('Pump within 0.25 mm of the iris center',c=>offset(c)<.25,
 c=>hit(c)?fmt(offset(c))+' mm':'no pump');
const diameter=d=>check('Aperture '+d+' ± 0.1 mm',
 c=>Math.abs(2*irisRadius(c.q[lever])-d)<.10,c=>fmt(2*irisRadius(c.q[lever]))+' mm');
const complete=[allSix,center,bolted,locked,handFree,closed,aligned,diameter(5),pl(85)];
const installedOn=tap=>[block,open,...fit(H,tap),...frame,...finish,close,testBeam];

export function tasks(seed=0){
 const list=[],add=builder('Assembly',list);
 const blanked=c=>{
   // A hand-held component in the live branch fails the installation
   // protocols. Inspect the incoming beam even if the iris blocks it.
   const live=c.result.segments.some(s=>s.from==='m1.optic'&&!s.pl&&!s.reflected&&s.power>1e-9);
   if(live&&(free(c)||loc(c).moving||c.action.assembly))
     return 'Block the excitation rail before handling loose parts.';
 };
 const task=(key,title,level,goal,start,checks,demo,extra={})=>
  add('mt.kit-'+key,title,level,goal,start,checks,demo,
      {tools:true,knobs:[slide,lever,height,bolt,lock,'stop.flip'],failure:blanked,...extra});
 const foot=[block,open,...fit(H)],fixture=[...foot,...frame];
 task('foot','Locate the iris pedestal',1,
  'The excitation is blocked. Open the drawer, select the PH3E holder and place it on the pump rail at (790, 300) mm. The tap is 35 mm east. Leave the other parts in the drawer.',
  [block],[all(1),stored(5),center,handFree],[open,...fit(H)]);
 task('fork','Fit a clamping fork and washer',1,
  'Seat the CF125 around the pedestal flange, then place the washer above the tap. Leave the bolt, post and iris in the drawer.',
  foot,[all(3),stored(3),center,handFree],[...fit(F),...fit(W)]);
 task('bolt','Anchor a pedestal',2,
  'Install the M6 × 12 cap screw through the washer. Tighten with the 5 mm driver, park the driver and close the drawer.',
  [...foot,...fit(F),...fit(W)],[all(4),center,bolted,handFree,closed],[...fit(B),tighten,park,close]);
 task('post','Fit and set a steel post',2,
  'Release the holder screw. Fit the TR3, set its top to 108.15 ± 0.25 mm and lock it. Withdraw support and park the driver.',
  fixture,[all(5),bolted,locked,handFree,check('Post top 108.15 ± 0.25 mm',
   c=>Math.abs(c.state.poses[P+'.root'].p[2]+76.2-108.15)<.25,
   c=>fmt(c.state.poses[P+'.root'].p[2]+76.2)+' mm')],[...shaft,...fix]);
 task('head','Finish an alignment iris',2,
  'Mount the ID25, center it within 0.25 mm, and open it to 5 ± 0.1 mm. Lock the sleeve, park tools and close the drawer. Unblock the pump and verify ≥85 nW emission.',
  [...fixture,...shaft],complete,[...fit(I),...fix,dial(5),close,testBeam]);
 task('build','Build a working iris from six parts',3,
  'Block excitation before handling parts. Build the iris at the center tap, seat both screws, release support and close the drawer. Restore light: offset <0.25 mm, aperture 5 ± 0.1 mm, emission ≥85 nW.',
  [],complete,installedOn(300));
 const off=disturbance(seed,111,1,1)*25;
 task('remount','Diagnose and relocate a misplaced iris',3,
  'The pump misses the bore by almost 18 mm. Block it before handling parts, dismantle the mount and shift to the tap on the pump rail. Restore the secured 5 mm iris, closed drawer and ≥85 nW CCD emission.',
  installedOn(300+off),complete,
  [block,open,...strip,move('remove',H,'Lift the pedestal without stowing it.'),
   move('place',H,'Use the middle tap, at y = 300 mm.',H,300),
   ...frame,...fit(P),...fit(I),...fix,close,testBeam]);
 task('stow','Strip the rail and inventory the kit',3,
  'Block excitation before taking the optic apart. Back the fork bolt out completely. Return all six parts and the driver, shut the drawer, then restore ≥85 nW emission.',
  installedOn(300),[stored(6),handFree,closed,pl(85)],
  [block,open,...strip,...take(H),close,{...testBeam,focus:'drawer'}]);
 const z=disturbance(seed,119,3,8);
 task('height','Recover an iris after vertical slip',2,
  'Restore the iris without changing the opening. Support the post, release the lock, adjust the height and lock it again. Verify pump offset <0.25 mm and ≥85 nW emission without support.',
  [...installedOn(300),support(true),loosen,set(height,z),fasten,park,support(false)],
  complete,[support(true),loosen,raise,fasten,park,support(false)],
  {knobs:[lock,height]});
 task('transmission','Measure clipping at two iris openings',2,
  'Record CCD emission with the centered aperture at 5 mm, then at 1.4 mm. Reopen to 5 mm and verify ≥85 nW. Allow 0.1 mm diameter error.',
  installedOn(300),
  [log(ccd,check('Record wide · ≥85 nW',c=>diameter(5).test(c)&&pl(85).test(c))),
   log(ccd,check('Record narrow · 30–40 nW',c=>diameter(1.4).test(c)&&pl(30,ccd,40).test(c))),
   allSix,aligned,diameter(5),pl(85)],
  [record(ccd,'Record the unobstructed signal.'),dial(1.4),
   record(ccd,'Record the emission after clipping the pump.'),dial(5)],{knobs:[lever],focus:I});
 return list;
}
