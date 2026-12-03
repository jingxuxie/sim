import {builder,ccd,check,edit,fmt,log,meter,pl,power,range,record,sample,set,source} from './optical.mjs?v=7';

export function tasks(seed=0){
 const list=[],add=builder('Power',list);
 const reading=(id,lo,hi)=>log(id,power('Record '+lo+'–'+hi+' µW',id,lo,hi));
 const pick=set('meter_pick.flip',0,'Divert the beam to the calibrated power sensor.',meter);
 const back=set('meter_pick.flip',90,'Withdraw the meter pickoff to expose the sample.',ccd);
 const save=record(meter,'Save the upstream power reading.');
 const spectrum=record(ccd,'Record the weak emission spectrum.');
 const green='green.optic';
 const incident=0.6+0.1*(seed%6),mic=Math.round(1000*incident);
 add('mt.read-power','Measure 532 nm power and restore collection',1,
   'Record the full green beam at the power meter. Restore the beam and verify that emission returns to the CCD.',
   [edit(green,{power:incident})],[reading(meter,mic-1,mic+1),pl(50)],
   [pick,save,back]);
 add('mt.ledger','Calibrate the attenuation ladder',2,
  'With the meter in place, record transmission of 100%, 10% and 1% of the 1 mW input, in that order. Leave the final setting in place.',
  [set('meter_pick.flip',0)],[reading(meter,999,1001),reading(meter,99,101),reading(meter,9,11)],
  [save,set('nd1.rotate',180,'Select OD 1. Transmission is ten to the minus one.'),save,
   set('nd1.rotate',240,'Move to OD 2 and compare the next decade.'),save],
  {detector:meter,focus:'nd1'});
 add('mt.convert-power','Measure pump and converted output',2,
  'Record 1 mW at the OPO pump input and 120 µW at 1150 nm on the meter, then extinguish the pump. Keep the sample dark throughout.',
  [edit('tisa.optic',{on:false})],
  [reading('opo.pump',990,1010),reading(meter,118,122),
   check('Pump and converted output off',c=>!c.signal('opo.pump').power&&!c.signal(meter).power)],
  [edit('tisa.optic',{on:true},'Illuminate the OPO with its Ti:sapphire pump.'),
   record('opo.pump','Measure the input before conversion.'),save,
   edit('tisa.optic',{on:false},'Confirm that the converted beam disappears with its pump.')],
  {preset:2,detector:meter,failure:c=>c.signal(sample).power>1e-8?'The sample was illuminated.':null});
 const wanted=[8,12,16,20][seed%4],dial=270*Math.log10(311.177/wanted)/3.96;
 add('af.analog-nd','Dial in '+wanted+' µW at the sample',2,
   'Use the continuous ND filter. Record '+wanted+' µW ± 0.25 µW at the sample with the 700 nm tunable output.',
   [set('vnd.rotate',240)],[source('x3.red',700),reading(sample,wanted-.25,wanted+.25)],
   [set('vnd.rotate',+dial.toFixed(2),'Use the calibrated OD gradient to set the transmitted power.'),
    record(sample,'Read power in the sample plane, after the splitter.')],{detector:sample});
 add('af.pbs-power','Split power with a half-wave plate',1,
   'Rotate the tunable half-wave plate in front of the polarizing beamsplitter. Send one quarter of the available power to the sample (76–80 µW).',
   [],[power('Sample: 76–80 µW',sample,76,80)],
   [set('thwp.rotate',15,'The plate rotates linear polarization by twice its angle. The PBS projects it onto the rail.')],
   {detector:sample});
 add('ab.delivery','Measure fiber delivery loss',2,
   'Record the 532 nm launcher output, then incident sample power. Keep the wheel empty and the chopper open. Both readings must exceed 400 µW.',
   [set('chop2.rotate',18)],[reading('green_fc.optic',800,1000),reading(sample,425,450)],
   [set('chop2.rotate',0,'Open a gap in the stationary blade.'),record('green_fc.optic','Measure coupled power at the fiber entrance.'),
    record(sample,'Compare delivered power after the injection beamsplitter.')],{detector:'green_fc.optic'});
 const safe=(limit,more={})=>({limit,group:'Sample protection',...more});
 const low=set('nd1.rotate',240,'Select OD 2 while the pickoff still protects the sample.');
 add('mt.fragile','Expose a fragile flake',2,
  'Record 9–11 µW on the meter, then collect a 0.82–0.93 nW PL spectrum. The flake fails above 0.012 mW/µm². Restore the pickoff after acquisition.',
  [set('meter_pick.flip',0)],
  [reading(meter,9,11),log(ccd,pl(.82,ccd,.93)),check('Sample dark again',c=>!c.signal(sample).power)],
  [low,save,back,spectrum,pick],safe(.012,{detector:meter}));
 add('mt.stack-nd','Protect a sample under a 10 mW pump',3,
  'The power meter is in. Stack two ND filters to give 4.9–5.1 µW there. Record the meter, then acquire ≥ 0.42 nW PL. Limit: 0.006 mW/µm².',
  [set('meter_pick.flip',0),edit(green,{power:10})],
  [reading(meter,4.9,5.1),log(ccd,pl(.42))],
  [set('nd1.rotate',300,'OD 3 cuts a 10 mW pump to 10 µW.'),set('nd2.rotate',60,'Add OD 0.3 to halve it again.'),
    save,back,spectrum],safe(.006,{detector:meter,knobs:['nd1.rotate','nd2.rotate','nd3.rotate','meter_pick.flip']}));
 add('af.first-light','Open the shutter on a sensitive sample',2,
  'Obtain 1.3–1.6 nW PL on the CCD and record it. Peak irradiance must never exceed 0.003 mW/µm². Close the shutter afterward.',
  [set('shutter.flip',0)],[log(ccd,pl(1.3,ccd,1.6)),check('Shutter closed',c=>c.q['shutter.flip']<1)],
  [set('vnd.rotate',136.36,'Increase the dial density by two decades before opening the shared shutter.'),
   set('shutter.flip',90,'Admit the attenuated tunable light.'),spectrum,
   set('shutter.flip',0,'Close the shutter after the exposure.')],safe(.003));
 add('ab.first-pulse','Restart a blocked DPSS safely',2,
   'The green chopper stopped on an opaque sector. Restore 14–16 nW PL and record it without exceeding 0.07 mW/µm².',
   [set('chop2.rotate',18)],[log(ccd,pl(14,ccd,16))],
   [set('atten.rotate',180,'Choose OD 1 before exposing the flake.'),
    set('chop2.rotate',0,'Move the stationary blade clear.'),spectrum],safe(.07));
 add('ab.focus-limit','Bring a diffuse spot into focus',3,
   'Focus to within 1 µm and record ≥ 1.4 nW PL. Damage depends on irradiance, not just total power: stay below 0.008 mW/µm².',
   [set('cryo.z',.20)],[check('Focus error ≤ 1 µm',c=>Math.abs(c.q['cryo.z'])<=.001,
     c=>fmt(c.q['cryo.z']*1000)+' µm'),log(ccd,pl(1.4))],
   [set('atten.rotate',240,'A broad spot can hide excess power. Reduce power before moving into focus.'),
    set('cryo.z',0,'Refocus the sample in Z. Check the peak irradiance.'),spectrum],safe(.008));
 add('mt.power-series','Collect a protected power series',3,
  'Record CCD emission at three increasing powers: 0.085–0.09, 0.85–0.9 and 8.5–9.0 nW. End with the beam diverted. Limit: 0.1 mW/µm².',
  [set('meter_pick.flip',0)],[...[.085,.85,8.5].map((x,i)=>log(ccd,pl(x,ccd,[.09,.9,9][i]))),
   power('Sample dark',sample,0,0)],
  [set('nd1.rotate',300,'Start at OD 3 behind the pickoff.'),back,spectrum,
   set('nd1.rotate',240,'Move to the adjacent OD 2 slot.'),spectrum,
   set('nd1.rotate',180,'Move to OD 1. Stop below the damage threshold.'),spectrum,pick],
   safe(.10,{detector:meter}));
 return list;
}
