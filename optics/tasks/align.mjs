import {apd,builder,ccd,check,disturbance,fmt,log,pl,record,sample,set} from './optical.mjs?v=7';

function center(site,tol=0.1){
 const offset=c=>c.result.hits[site+'.optic']?.find(h=>h.accepted>0&&!h.reflected&&!h.pl)?.uv;
 return check(site+' centered to '+tol+' mm',c=>offset(c)&&Math.hypot(...offset(c))<=tol,
       c=>offset(c)?fmt(Math.hypot(...offset(c)))+' mm':'missed');
}

export function cardCentered(tool,path,f=.5,tol=.04){
 const id=tool+'.optic';
 return log(id,check('Record '+tool.toUpperCase()+' centered at '+f*100+'%',c=>{
   const gap=c.reference.find(l=>l.from+'>'+l.to===path);
   if(!gap||!c.signal(id).power||Math.hypot(...c.signal(id).uv)>tol)return false;
   // Check the physical pad, not the commanded fraction. Moving the
   // target off the desired beam axis must not count as steering.
   const p=c.state.sites[id].p,dir=gap.b.map((v,i)=>v-gap.a[i]);
   const len=Math.hypot(...dir),dp=p.map((v,i)=>v-gap.a[i]);
   const along=dp.reduce((n,v,i)=>n+v*dir[i],0)/len**2;
   return Math.abs(along-f)<=.03&&Math.hypot(...dp.map((v,i)=>v-along*dir[i]))<=tol;
 },c=>c.signal(id).power?'offset '+fmt(Math.hypot(...c.signal(id).uv))+' mm':'no spot'));
}
export const place=(tool,path,steer,fraction=.5)=>({say:'Position the card at '+100*fraction+
 '% of the aligned path. Read the offset from its center.',focus:tool,card:{tool,path,steer,fraction}});
export const takeBack=tool=>({say:'Return the card so light can reach the sample.',focus:tool,card:{tool,park:true}});

export function tasks(seed=0){
 const list=[],add=builder('Alignment',list);
 const err=(i,l=12,h=23)=>disturbance(seed,i,l,h);
 add('mt.first-mirror','Recover emission with one mirror knob',1,
   'Turn the upper adjuster of Steering mirror 1 until 720 nm emission reaches 87 nW on the CCD.',
   [set('ex1.tip',err(1))],[pl(87)],
   [set('ex1.tip',Math.sign(err(1))*3,'Turn the upper screw toward the peak. Watch the CCD emission.'),
    set('ex1.tip',0,'Trim the screw as the spot comes to focus.')]);
 // A fixed upstream offset makes the maximum nonzero. Probe both sides
 // and choose the better *measured* setting, without reading the offset.
 for(const [prefix,title,up,knob,span,lo,offset] of [
    ['mt','Balance the collection dogleg','c2','c3',5,87,10],
    ['af','Walk the return beam onto the slit','sm3','sm4',10,140,10],
    ['ab','Recouple the green fiber launcher','g1','g2',6,140,6]]){
   const key=knob+'.tilt';
   const scanned=c=>[-1,1].every(sign=>c.records.some(r=>r.id===ccd&&r.q[key]*sign>=span*.5));
   add(prefix+'.peak',title,2,
    'A fixed upstream error shifts the peak. Record the CCD on both sides of zero (at least ±'+
     span*.5+'° on the lower adjuster), then record a peak ≥ '+lo+' nW PL.',
    [set(up+'.tilt',err(9,offset-1,offset+1))],
    [check('Record both sides of zero',scanned),
     log(ccd,check('Record peak after the scan',c=>c.records.length>=3&&scanned(c)&&pl(lo).test(c),pl(lo).read)),
     pl(lo)],
    [set(key,-span,'Probe the negative side of the adjustment.'),
     record(ccd,'Save this angle with the measured emission.'),set(key,span,'Probe the other side.'),
     record(ccd,'Compare the two CCD readings.'),{focus:knob,best:{joint:key,id:ccd},
     say:'Return to the angle with higher measured PL.'},record(ccd,'Verify the recovered signal.')]);
 }
 const err2=(comp,i)=>({q:{[comp+'.tip']:err(i),[comp+'.tilt']:err(i+1)}});
 const trim=comp=>[set(comp+'.tilt',0,'Correct the horizontal error with the lower adjuster.'),
                    set(comp+'.tip',0,'Trim the vertical error with the upper adjuster.')];
 add('mt.spatial-stop','Center the stop in the expander',1,
   'Keep the aperture narrow. Move the transverse stop across the waist to within 0.08 mm of the beam and recover 86 nW PL.',
   [set('stop_xy.lever',59),set('stop_xy.stage',err(5)/10)],[center('stop_xy',.08),pl(86)],
   [set('stop_xy.stage',.26,'Translate until the expander starts to transmit.'),
    set('stop_xy.stage',0,'Center the waist on the stop, keeping its aperture fixed.')]);
 add('mt.apd-center','Locate the focus on the APD',1,
   'Move the APD across the focused return until its PL signal exceeds 85 nW.',
   [set('apd.stage',err(4)/10)],[pl(85,apd)],
   [set('apd.stage',0,'Sweep the transverse stage back across the focus.')],{preset:3,detector:apd});
 add('af.two-irises','Sight the tunable return through two irises',3,
  'Narrow both tunable alignment irises (lever ≥ 55°). Center the beam within 0.1 mm at both planes. Reopen both and recover at least 140 nW PL.',
  [err2('tun1',2),err2('tun2',3)],
  [{label:'Center both narrow irises',latch:true,test:c=>[0,1].every(i=>c.q['tun_i'+i+'.lever']>=54.99&&center('tun_i'+i).test(c)),
      read:c=>[0,1].map(i=>center('tun_i'+i).read(c)).join(' / ')},
    check('Open both stops',c=>[0,1].every(i=>c.q['tun_i'+i+'.lever']<2)),pl(140)],
  [set('tun_i0.lever',55,'Narrow the first iris to define the near target.'),
   set('tun_i1.lever',55,'Narrow the second to detect angular error.'),
   ...trim('tun1'),...trim('tun2'),set('tun_i0.lever',0,'Open the first iris.'),
   set('tun_i1.lever',0,'Open the second and check the CCD.')]);
 add('af.periscope','Restore the raised-board input',2,
   'Adjust both mirrors of the excitation lift. Center the ray at the tube inlet and board input iris within 0.06 mm and recover 140 nW PL.',
   [err2('up1',6),err2('up2',8)],[center('ex_tube_i',.06),center('b1',.06),pl(140)],
   [...trim('up1'),...trim('up2')]);
 add('ab.receive','Rescue the return fiber',2,
  'Adjust both collection folds to couple the return into the side slit. Recover 149 nW PL on the CCD.',
  [err2('r1',3),err2('r2',5)],[pl(149)],[...trim('r1'),...trim('r2')]);
 add('af.streak-relay','Repair the streak launch and slit',2,
  'The high rail and final slit fold have drifted. Recover 140 nW emission at the streak sensor.',
  [set('s1.tilt',err(3)),set('s2.tilt',err(4))],[pl(140,'streak.streak')],
  [set('s1.tilt',0,'Restore the high rail into the vertical drop.'),set('s2.tilt',0,'Walk the return across the streak slit.')],
  {preset:2,detector:'streak.streak'});
 for(const [prefix,title,tool,path,label,steer,planes,lo] of [
   ['mt','Center a visible spot on a card','vrc2','ex3.optic>ex4.optic','Steering mirror 3 → 4','ex3',[.5],86],
   ['af','Sight two points on the long rail','vrc7','rail.optic>vnd.optic','Main rail iris → Continuous ND attenuator','tun2',[.25,.75],140],
   ['ab','Check the fiber beam on the board','vrc3','f2.optic>bs.optic','Pump fold → Injection beamsplitter','f2',[.5],148]]){
    const preset=0,first=place(tool,path,steer,planes[0]);
    add(prefix+'.card',title,planes.length>1?3:2,
     'Use '+tool.toUpperCase()+' on '+label+'. Record a spot within 0.04 mm of center at '+
      planes.map(f=>100*f+'%').join(' then ')+'. Return the card and recover '+lo+' nW PL.',
     [err2(steer,6)], [...planes.map(f=>cardCentered(tool,path,f)),pl(lo)],
     [first,...trim(steer),record(tool+'.optic','Log the centered spot on the fixed card.'),
      ...planes.slice(1).flatMap(f=>[place(tool,path,steer,f),record(tool+'.optic','Check the far target for pointing error.')]),
      takeBack(tool)],{preset,group:'Viewing cards'});
 }
 const infrared=seed%2===1,target='f2.optic>bs.optic',blind=infrared?'vrc3':'vrc7',light=infrared?'vrc7':'vrc3';
 add('ab.card-band','Tell a lost beam from an insensitive card',2,
   'At the midpoint between Pump fold and Injection beamsplitter, record the dark card intercepting the beam, then the centered spot on a card with a suitable band. Restore CCD emission.',
   [],[log(blind+'.optic',check('Record an out-of-band interception',c=>
         c.result.hits[blind+'.optic']?.some(h=>h.reason==='band'&&h.from==='f2.optic')&&!c.signal(sample).power)),
       cardCentered(light,target),pl(148)],
   [place(blind,target,'f2'),record(blind+'.optic','The beam stops, but this phosphor is insensitive here.'),
    takeBack(blind),place(light,target,'f2'),record(light+'.optic','Verify the light on the second card.'),takeBack(light)],
   {preset:infrared?1:0,group:'Viewing cards'});
 return list;
}
