import {apd,builder,ccd,check,disturbance,fmt,log,pl,pol,power,record,sample,set,source} from './optical.mjs?v=7';

export function tasks(seed=0){
 const list=[],add=builder('Polarization',list),at={detector:sample};
 const input='pump_pol.rotate',H='half.rotate',Q='quarter.rotate';
 const circ=v=>pol([0,0,v]),logS=record(sample,'Record the Stokes vector in the sample plane.');
 const a=[15,30,45,60][seed%4],theta=a*Math.PI/90;
 add('mt.linear-angle','Rotate the linear pump to '+a+'°',1,
   'Set the linear polarization at the sample to '+a+'° using the pump half-wave plate. Stokes tolerance: 0.035 per component.',
   [],[pol([Math.cos(theta),Math.sin(theta),0])],
   [set(input,a/2,'The half-wave plate doubles the angle between its axis and the incident polarization.')],at);
 const leak=(lo,hi)=>power('APD elastic power: '+lo+'–'+hi+' µW',apd,lo,hi,'reflectedPower');
 const rotate=(key,a,say)=>set(key+'.rotate',a,say);
 add('mt.crossed','Extinguish reflection without a filter',2,
   'Filters are out. Turn the retarder and analyzer to leave ≥ 85 nW emission and ≤ 2 nW reflected pump on the APD.',
   [set('lp0.flip',90),set(input,a/2)],[pl(85,apd),leak(0,.002)],
   [rotate('retarder',a,'Align a principal axis with the returning light so it stays linear.'),
    rotate('analyzer',90+a,'Cross the analyzer with the returning pump; unpolarized emission still passes.')],
   {preset:3,detector:apd});
 const circularReturn=c=>Math.abs(c.result.segments.find(l=>l.from==='retarder.optic'&&l.reflected)?.stokes[3])>.99;
 add('mt.analyzer-test','Verify circular return light',3,
  'With a quarter-wave retarder, prepare circular reflected light. Record APD elastic power of 4.64–4.81 µW at analyzer angles 0°, 45° and 90°.',
  [set('lp0.flip',90)],
  [0,45,90].map(a=>log(apd,check('Record circular return at '+a+'°',c=>
      circularReturn(c)&&Math.abs(c.q['analyzer.rotate']-a)<1&&leak(4.64,4.81).test(c),leak(4.64,4.81).read))),
  [rotate('retarder',45,'Prepare equal field components in quadrature.'),
    ...[0,45,90].flatMap(a=>[...(a?[rotate('analyzer',a,'Project onto the '+a+'° axis.')]:[]),
                            record(apd,'Compare the transmitted power with the previous angle.')])],
    {preset:3,detector:apd});
 add('af.orthogonal','Compare the two InSight polarizations',2,
   'Record 1040 nm with Q near +1, then 700 nm with Q near −1 at the sample. Leave the tunable path active.',
   [set('fhwp.rotate',45)],[log(sample,pol([1,0,0])),log(sample,pol([-1,0,0])),source('x3.red',700)],
   [set('fhwp.rotate',0,'Transmit the fixed arm through its PBS.'),logS,
    set('tun_pick.flip',0,'Select the orthogonal tunable arm.'),logS],{preset:1,...at});
 add('ab.helicity','Set positive circular polarization',1,
  'Use the quarter-wave plate to get Q, U near zero and V near +1. Read the handedness at the sample, after the folds.',
  [set(Q,disturbance(seed,70,7,18))],[circ(1)],
  [set(Q,45,'Set the fast axis 45° from the linear input and check the sign after reflection.')],at);
 add('ab.switch-helicity','Reverse handedness without moving λ/4',2,
  'Record the circular state, then reverse V using only the half-wave plate. Record the opposite state at the same incident power.',
  [],[log(sample,circ(1)),log(sample,circ(-1)),power('Power 430–445 µW',sample,430,445)],
  [logS,set(H,45,'Rotate the incident linear state by 90° before the fixed quarter-wave plate.'),logS],
  {preset:2,...at,focus:'half'});
 add('ab.ellipse','Prepare an oblique ellipse',2,
  'Tune both retarders for (Q, U, V) = (0.557, −0.663, 0.50), within 0.035 per component.',
  [set(H,disturbance(seed,75,22,39)),set(Q,52)],
  [pol([.557,-.663,.50])],
  [set(H,5,'Set the linear input 10° from horizontal.'),set(Q,25,'Set the phase delay axes and inspect the ellipse.')],at);
 add('ab.linearize','Remove ellipticity at a diagonal angle',2,
  'Convert circular input at the sample to linear light with U near +1. Both plates stay installed.',
  [],[pol([0,1,0])],[set(H,-22.5,'Align the linear input with a principal axis of the quarter-wave plate.')],
  {preset:2,knobs:[H,Q],...at});
 const states=[[[1,0,0],0,0],[[-1,0,0],45,0],[[0,-1,0],22.5,45],[[0,0,1],0,45]];
 add('ab.basis','Calibrate four polarization states',3,
  'Record the sample in +Q, −Q, −U, +V order. Use only the two retarders. Tolerance: 0.035 per Stokes component.',
  [set(Q,23)],states.map(([s])=>log(sample,pol(s))),
  states.flatMap(([,h,q],i)=>[
     ...(i?[set(H,h,'Set the input axis for the next state.')]:[]),
     ...(!i||q!==states[i-1][2]?[set(Q,q,'Orient the retarder relative to the new input.')]:[]),logS]),at);
 add('ab.weak-circular','Collect low-power circular PL',3,
  'Protect the sample (limit 0.007 mW/µm²). Record negative circular input, then record at least 1.4 nW PL in that state.',
  [set('chop2.rotate',18)],[log(sample,circ(-1)),log(ccd,pl(1.4)),circ(-1)],
  [set('atten.rotate',240,'Fit OD 2 before opening the chopper.'),set(Q,-45,'Prepare the negative V state.'),
   set('chop2.rotate',0,'Admit the reduced pump.'),logS,record(ccd,'Record emission with the helicity unchanged.')],
   {limit:.007,...at});
 return list;
}
