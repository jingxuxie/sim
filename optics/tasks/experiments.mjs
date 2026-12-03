import {apd,builder,cam,ccd,check,disturbance,edit,fmt,log,meter,pl,pol,power,record,sample,set,source} from './optical.mjs?v=7';
import {cardCentered,place,takeBack} from './align.mjs?v=7';

const illuminated=(c,field)=>c.signal(cam).lines?.some(l=>l.reflected&&l.imaging?.wide===field&&l.power>1e-7);
const image=(field,spot,label)=>check(label,c=>!!illuminated(c,true)===field&&!!illuminated(c,false)===spot&&
     c.signal(cam).lines?.some(l=>Math.abs(l.imaging?.focus)<.001));
const toggle=(site,on,say)=>edit(site+'.optic',{on},say);
const flip=(name,angle,say,monitor)=>set(name+'.flip',angle,say,monitor);
const photo=record(cam,'Record the focused camera image.');

export function tasks(seed=0){
 const list=[],add=builder('Experiments',list),im={detector:cam,group:'Imaging'};
 const wide=image(true,false,'Field only · focus < 1 µm'),overlay=image(true,true,'Field + spot · focus < 1 µm');
 const err=(k,l,h)=>disturbance(seed,k,l,h);
 add('mt.field','Reveal the sample under the broadband spot',1,
   'Keep the upper broadband source focused. Illuminate the flake with the lower-left LED 2 so both are visible on Camera.',
   [],[overlay],
   [flip('led2_bs',0,'Insert the LED 2 combiner on the excitation side.'),
    toggle('led2',true,'Turn on the wide-field source. The upper source still forms a spot.')],{preset:1,...im});
 add('mt.remove-spot','Record a field reference and laser overlay',2,
   'Focus Camera and record the field alone. Then add the DPSS spot and record the overlay. Focus error < 1 µm.',
   [set('cryo.y',err(1,28,54)/1000)],[log(cam,wide),log(cam,overlay)],
   [toggle('green',false,'Keep only the illumination LED for the reference.'),
     set('cryo.y',0,'Y is the focus axis on this bench.'),photo,toggle('green',true,'Add the green excitation spot.'),photo],
     {preset:7,...im});
 add('af.focus','Focus an isolated LED image',2,
   'Use the shared shutter to suppress the tunable spot. Record a sharp wide-field image on Camera, within 1 µm of focus.',
   [set('cryo.z',err(8,45,75)/1000)],[log(cam,wide)],
   [flip('shutter',0,'Block laser light from the transfer tube.'),set('cryo.z',0,'Adjust Z for the sharpest flake edges.'),photo],
    {preset:4,...im});
 add('ab.find-emitter','Find the emitting domain after imaging',3,
   'Record a focused field without a laser spot. Switch from imaging to fiber collection. Center the sample laterally and record ≥ 148 nW PL.',
   [set('cryo.x',err(4,6,16)/1000),set('cryo.y',err(8,6,16)/1000)],
   [log(cam,wide),log(ccd,pl(148))],
   [toggle('green',false,'Take a field reference without excitation.'),photo,
    toggle('led',false,'Turn off the white imaging light.'),flip('img_pick',90,'Send the return to the collection fiber.',ccd),
    toggle('green',true,'Illuminate the displaced emitter.'),set('cryo.x',0,'Search across the flake in X.'),
    set('cryo.y',0,'Find the emission maximum in Y.'),record(ccd,'Record the located domain.')],{preset:3,...im});
 const auxiliary='fiber.optic',corr='g2.optic';
 add('mt.auxiliary','Route the unfiltered return to the auxiliary fiber',1,
   'Send at least 90 nW PL and 2 µW reflection into the auxiliary fiber; the CCD should go dark.',
   [],[pl(90,auxiliary),power('Fiber elastic ≥ 2 µW',auxiliary,2,Infinity,'reflectedPower'),
       power('CCD dark',ccd,0,0)],
   [flip('fiber_pick',90,'Bypass the filter rail and direct the light to the auxiliary fiber.',auxiliary)],{detector:auxiliary});
 add('mt.count-branches','Commission three collection branches',3,
   'With the same pump, record the correlation fiber (≥ 46 nW PL), photon counter (≥ 86 nW) and CCD (≥ 86 nW) in order.',
   [],[log(corr,pl(46,corr)),log(apd,pl(86,apd)),log(ccd,pl(86))],
   [flip('g2_pick',0,'Send the analyzed return into the correlation fiber.',corr),record(corr,'Record coupled PL.'),
    flip('apd_pick',0,'Set the next branch to photon counting.'),flip('g2_pick',90,'Clear the upstream pickoff.',apd),
    record(apd,'Record the photon counter.'),flip('apd_pick',90,'Open the path to the slit.',ccd),record(ccd,'Check the spectrum.')]);
 add('af.time-branches','Switch between streak and interferometer arms',2,
   'Record emission on the streak sensor (≥ 140 nW), then the APD (≥ 32 nW). Restore the CCD path.',
   [],[log('streak.streak',pl(140,'streak.streak')),log(apd,pl(32,apd)),pl(140)],
   [flip('ultra',0,'Select the streak launch.','streak.streak'),record('streak.streak','Take the streak-arm spectrum.'),
    flip('ultra',90,'Clear the downstream switch.'),flip('time',0,'Select the GEMINI arm.',apd),
    record(apd,'Record the interferometer output.'),flip('time',90,'Return the light to the CCD.',ccd)]);
 add('af.fringe','Measure one PL interference fringe',2,
   'Record APD emission at the bright zero-delay fringe, the first dark minimum and the next positive bright fringe (32 nW / ≤ 0.1 nW / 32 nW).',
   [],[...[0,.04,.08].map((x,i)=>log(apd,check(['Record central peak','Record first minimum','Record next peak'][i],
    c=>Math.abs(c.q['gemini.delay']-x)<.01&&pl(i===1?0:32,apd,i===1?.1:Infinity).test(c),pl(0,apd).read)))],
   [record(apd,'Save the zero-delay reading.'),set('gemini.delay',.04003,'Delay by half a 720 nm cycle.'),
    record(apd,'Measure the dark fringe.'),set('gemini.delay',.08006,'Complete a full cycle.'),
    record(apd,'Confirm the return of constructive interference.')],{preset:3,detector:apd,focus:'gemini'});
 const profile=[-4,0,4];
 add('ab.map','Measure a three-point emission profile',2,
  'Record PL at sample X = −4, 0 and +4 µm, within 0.15 µm, then return to the bright center. Keep other settings fixed.',
  [set('cryo.x',err(9,7,10)/1000)],
  [...profile.map(x=>log(ccd,check('Record X = '+x+' µm',c=>Math.abs(c.q['cryo.x']*1000-x)<.15&&
      pl(x?15:149,ccd,x?30:Infinity).test(c),pl(0).read))),pl(149)],
  [...profile.flatMap(x=>[set('cryo.x',x/1000,'Translate to X = '+x+' µm.'),record(ccd,'Save emission for this position.')]),
   set('cryo.x',0,'Compare the two edges and return to the peak.')]);
 add('af.isolate','Isolate the fixed InSight output',2,
  'Turn off the tunable output at the source. Deliver the fixed 1040 nm output alone and record at least 130 µW at the sample.',
  [],[log(sample,check('Record isolated 1040 nm',c=>!c.result.segments.some(l=>l.source==='x3.red')&&
      source('x3.green',1040).test(c)&&power('',sample,130).test(c)))],
  [edit('x3.red',{on:false},'Switch off only the tunable aperture.'),
    flip('tun_pick',90,'Allow the fixed output onto the main rail.'),record(sample,'Check wavelength and power at the sample.')],
    {detector:sample});
 const patch=which=>({focus:'port',say:'Connect the selected launcher to the raised board.',settings:{
    'green_fc.optic':{link:which==='green'?'port.optic':null},'ms_fc.optic':{link:which==='ms'?'port.optic':null}}});
 add('ab.dark-patch','Swap launchers in the dark',3,
  'Both launchers must be dark when repatching. Switch the board to the 700 nm SolsTiS and record ≥ 190 nW PL with the green launcher dark.',
  [],[source('ms.optic',700),log(ccd,check('Record SolsTiS alone',c=>!c.signal('green_fc.optic').power&&pl(190).test(c),pl(190).read))],
  [toggle('green',false,'Extinguish the DPSS.'),toggle('ms',false,'Extinguish the second fiber input.'),
    patch('ms'),toggle('ms',true,'Start only the connected source.'),record(ccd,'Verify emission from SolsTiS excitation.')],
    {failure:c=>Object.values(c.action.settings||{}).some(v=>'link' in v)&&
       (c.signal('green_fc.optic').power||c.signal('ms_fc.optic').power)?'Live fiber repatch. Extinguish both launchers first.':null});
 const path='ex3.optic>ex4.optic';
 add('mt.commission','Commission a low-power polarization experiment',3,
   'Center VRC2 halfway from Steering mirror 3 to 4 (≤ 0.04 mm). Record the spot, then 10 ± 1 µW on the meter. Record diagonal pump (+U) at the sample and ≥ 0.85 nW PL. Leave the beam diverted. Limit: 0.012 mW/µm².',
   [flip('meter_pick',0),set('ex3.tip',err(2,23,50))],
   [cardCentered('vrc2',path),log(meter,power('Record 9–11 µW',meter,9,11)),log(sample,pol([0,1,0])),
    log(ccd,check('Record PL with +U',c=>pol([0,1,0]).test(c)&&pl(.85).test(c),pl(.85).read)),
    check('Diverted to meter',c=>!c.signal(sample).power&&c.signal(meter).power>0)],
   [place('vrc2',path,'ex3'),set('ex3.tip',0,'Center the spot with the upper steering screw.'),
    record('vrc2.optic','Record the alignment check.'),takeBack('vrc2'),set('nd1.rotate',240,'Protect the sample with OD 2.'),
    record(meter,'Verify power upstream.'),set('pump_pol.rotate',22.5,'Prepare diagonal excitation.'),
    flip('meter_pick',90,'Admit the reduced beam.',sample),record(sample,'Record the polarization.'),
    record(ccd,'Measure PL in that polarization.'),flip('meter_pick',0,'Divert the beam after the run.',meter)],
   {detector:meter,limit:.012});
 return list;
}
