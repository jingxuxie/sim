// Spectrometer, filter and experiment protocols. Read power from the
// spectrally accepted sensor lines (or the slit for pump-rejection tests).
import {ccd,sample,cam,apd,check,log,pl,source,record,set,edit,builder,disturbance,fmt} from './optical.mjs?v=7';
import {wheelSlots,wheelIndex} from '../trace.mjs?v=7';
const cmos='spec.cmos',streak='streak.streak',aux='streak.cmos';
const dark='dark';
const near=(a,b,d=1)=>Math.abs(a-b)<=d;
const stat=(c,id=ccd)=>c.signal(id).spectrum||{};
const reflected=(c,id=ccd)=>(c.signal(id).reflectedPower??0)*1e6;
const emitted=(c,id=ccd)=>(c.signal(id).plPower??0)*1e6;

// Both 328 mm spectrometers have the same grating and included angle.
// Nominal center is a demo input; tests use the dispersed detector window.
const grating=nm=>{
 const k=2e6/600*208/Math.hypot(208,88);
 return (Math.asin(nm/k)-Math.asin(720/k))*180/Math.PI;
};
const scan=(nm,say,key='spec')=>set(key+'.grating',grating(nm),say);
const center=(nm,id=ccd)=>check('Center '+nm+' ± 1 nm',c=>near(stat(c,id).center,nm),
 c=>stat(c,id).center?fmt(stat(c,id).center)+' nm':dark);
const res=(nm,id=ccd)=>check('Resolution ≤ '+nm+' nm',c=>stat(c,id).resolution<=nm,
 c=>stat(c,id).resolution?fmt(stat(c,id).resolution)+' nm':dark);
const elastic=(nw,id=ccd)=>check('Reflection ≥ '+nw+' nW',c=>reflected(c,id)>=nw,
 c=>fmt(reflected(c,id))+' nW');
const clean=(snr)=>check('PL SNR ≥ '+snr+' · LED background < 0.1 nW',
 c=>stat(c).plSNR>=snr&&stat(c).ledPower<1e-7,
 c=>c.signal(ccd).power?'SNR '+fmt(stat(c).plSNR)+' · LED '+fmt(stat(c).ledPower*1e6)+' nW':dark);
const take=(id,label,...checks)=>log(id,check('Record '+label,
 c=>checks.every(t=>t.test(c)),c=>checks.find(t=>!t.test(c))?.read?.(c)||''));

// Match the illuminated slot, not just the wheel angle.
function filterAt(c,comp,kind='spec_wheel'){
 const id=comp+'.optic',hit=c.result.hits[id]?.find(h=>h.slot!==undefined);
 return hit?(c.settings[id]?.slots?.[hit.slot]??wheelSlots(kind)[hit.slot]):{};
}
const lp=f=>f.min>0&&(f.max??3000)>=3000;
const sp=f=>!f.min&&f.max<3000;
const band=f=>f.min>0&&f.max<3000;
const filterCheck=(comp,label,test)=>check(label,c=>test(filterAt(c,comp)),
 c=>'Slot '+(wheelIndex(c.q[comp+'.rotate'])+1));
const leak=(type)=>{
 const nw=c=>(c.result.hits['spec.slit']||[]).reduce((a,h)=>a+(h[type]?h.accepted:0),0)*1e6;
 return check((type==='pl'?'Emission':'Reflection')+' through slit < 0.01 nW',
   c=>nw(c)<.01,c=>fmt(nw(c))+' nW');
};
const fit=(wheel,f,say)=>{
 const slots=wheelSlots(wheel==='atten'?'nd_wheel':'spec_wheel');
 slots[0]=f;
 return edit(wheel+'.optic',{slots},say);
};
const patch=(which,say)=>({focus:'port',say,settings:{
 'green_fc.optic':{link:which==='green'?'port.optic':null},
 'ms_fc.optic':{link:which==='ms'?'port.optic':null}
}});

function montana(seed,spec,filters,protocol){
 const red=790+Math.abs(disturbance(seed,11,0,38));
 spec('mt.red-line','Find a red-shifted emission line',1,
   'This sample emits at '+red+' nm. Center the CCD there within 1 nm and recover at least 74 nW of emission.',
   [edit(sample,{emission:red})],[center(red),pl(74)],
   [scan(red,'Move the wavelength window to '+red+' nm. The grating, not the pump, selects what the sensor sees.')]);

 spec('mt.slit-resolution','Resolve a narrow peak without losing it',2,
   'The sample has a 0.06 nm intrinsic line. Find a slit width giving ≥65 nW of PL and instrumental FWHM ≤0.086 nm.',
   [edit(sample,{fwhm:.06}),set('spec.slit',.10)],[pl(65),res(.086)],
   [set('spec.slit',.01,'A 10 µm slit sharpens the line but admits too little light.'),
    set('spec.slit',.03,'Open to 30 µm. The gain in signal still leaves the instrument below the width limit.')]);

 filters('mt.reject-pump','Reject the pump before it enters the slit',1,
   'Analysis wheel 1 must pass the 720 nm line through a long-pass filter. Keep reflected pump light below 0.01 nW at the slit and retain ≥80 nW PL on the CCD.',
   [set('lp0.flip',90),set('cw0.rotate',240)],
   [filterCheck('cw0','Long pass on analysis wheel 1',lp),leak('reflected'),pl(80)],
   [set('cw0.rotate',120,'Slot 3 passes wavelengths above 650 nm. Check rejection at the slit, before the grating disperses the light.')]);

 filters('mt.isolate-reflection','Keep the green reflection, reject emission',2,
   'Use a short pass on analysis wheel 1 to exclude PL at the slit. Center the CCD on 532 ± 1 nm and detect ≥8 µW reflected.',
   [],[filterCheck('cw0','Short pass on analysis wheel 1',sp),leak('pl'),center(532),elastic(8000)],
   [set('cw0.rotate',180,'Slot 4 cuts off light above 700 nm.'),
    set('lp0.flip',90,'Withdraw the 550 nm long pass; it would block the green line.'),
    scan(532,'Move the CCD window from emission to the elastic line.')]);

 filters('mt.white-pump-band','Excite with a slice of the white beam',2,
   'Illuminate with the upper broadband source through a pump bandpass. At the sample aim for 532 ± 1 nm and FWHM ≤15 nm, with ≥7 nW of CCD emission.',
   [],[filterCheck('pump_spec','Bandpass on pump wheel',band),source('wl.optic'),
    check('532 ± 1 nm · width ≤ 15 nm',c=>c.signal(sample).lines?.some(l=>
     l.source==='wl.optic'&&near(l.wavelength,532)&&l.fwhm<=15),
     c=>fmt(c.signal(sample).lines?.[0]?.fwhm)+' nm wide'),pl(7)],
   [set('pump_spec.rotate',240,'Select the 522–542 nm band before admitting broadband light.'),
    set('pump_pick.flip',90,'Pull the DPSS selector out. The white beam now passes through the pump wheel.')]);

 const mid=590+Math.abs(disturbance(seed,12,0,38));
 filters('mt.stack-edges','Build a passband from two wheel filters',3,
   'Fit a long pass at '+(mid-5)+' nm and a short pass at '+(mid+5)+' nm on the two analysis wheels (±1 nm). Record the broadband reflection centered at '+mid+' ± 1 nm with ≥55 nW.',
   [set('pump_pick.flip',90)],
   [take(ccd,'the selected band on CCD',
     check('Both edges present',c=>{
       const pair=['cw0','cw1'].map(k=>filterAt(c,k));
       return pair.some(f=>lp(f)&&near(f.min,mid-5))&&pair.some(f=>sp(f)&&near(f.max,mid+5));
     },c=>'Check both filter edges'),
     center(mid),elastic(55),check('Filtered width',c=>stat(c).width>=5&&stat(c).width<=9))],
   [fit('cw0',{min:mid-5},'Fit a custom filter on analysis wheel 1: From '+(mid-5)+' nm, To 3000 nm, OD 0.'),
    fit('cw1',{max:mid+5},'On wheel 2 use From 0 nm, To '+(mid+5)+' nm. Only the overlap passes both filters.'),
    scan(mid,'Center the grating on the transmitted band.'),
    record(ccd,'Record the filtered broadband reflection.')],
   {knobs:['cw0.rotate','cw1.rotate','spec.grating']});

 spec('mt.led-background','Clean up weak 532 nm spectroscopy',1,
   'Keep the pump attenuation fixed. Raise the CCD emission SNR above 10 and reduce the LED background below 0.1 nW.',
   [set('nd1.rotate',300),set('led2_bs.flip',0),edit('led2.optic',{on:true})],
   [clean(10)],
   [edit('led2.optic',{on:false},'Switch LED 2 off. Fewer photons reach the CCD, but the weak emission is easier to distinguish.')],
   {knobs:['led2_bs.flip']});

 spec('mt.slit-focus','Refocus the collection lens on a 20 µm slit',1,
   'Slide the 250 mm slit lens to recover ≥49 nW PL on the CCD. Leave the 20 µm slit fixed.',
   [set('spec.slit',.02),set('objective_l.stage',disturbance(seed,13,6,10))],[pl(49)],
   [set('objective_l.stage',0,'Place the focal plane back on the slit. A centered spot can still be too large for the opening.')]);

 const ir=1050+Math.abs(disturbance(seed,14,0,150));
 spec('mt.opo-window','Follow the OPO into the infrared',2,
   'Select the OPO. Center the CCD on its '+ir+' nm reflection within 1 nm and detect ≥400 nW. The 720 nm sample does not emit under this pump.',
   [edit('opo.optic',{wavelength:ir})],[source('tisa.optic',ir),center(ir),elastic(400)],
   [set('opo_pick.flip',0,'Send the pumped OPO output down the excitation rail.'),
    set('pump_pick.flip',90,'Remove the 532 nm selector. The infrared reflection is outside the current CCD window.'),
    scan(ir,'Tune the grating to '+ir+' nm. Look for reflection, not PL.')]);

 protocol('mt.elastic-pl','Collect separate pump and emission spectra',3,
   'Use bandpasses on analysis wheel 1. Record the 532 nm reflection (≥8 µW), then the 720 nm PL (≥80 nW). Center each within 1 nm and reject the other channel at the slit.',
   [],[take(ccd,'532 nm on CCD',filterCheck('cw0','Bandpass',band),leak('pl'),center(532),elastic(8000)),
       take(ccd,'720 nm on CCD',filterCheck('cw0','Bandpass',band),leak('reflected'),center(720),pl(80))],
   [set('cw0.rotate',240,'Pass only 522–542 nm on analysis wheel 1.'),
    set('lp0.flip',90,'Clear the fixed pump rejection filter.'),
    scan(532,'Scan to the green line.'),record(ccd,'Record the elastic reference.'),
    set('cw0.rotate',300,'Change to the 675–725 nm band. The green line is now cut off before the slit.'),
    scan(720,'Center on the sample emission.'),record(ccd,'Record the PL spectrum.')]);

 protocol('mt.image-spectrum','Locate the spot, then measure weak PL',3,
   'Record the sample and DPSS spot together on Camera. Then record a CCD spectrum with PL SNR ≥18 and LED background <0.1 nW at the same pump attenuation.',
   [set('nd1.rotate',300),edit('led2.optic',{on:false})],
   [take(cam,'LED field and green spot',check('Mixed image',c=>{
      const lines=c.signal(cam).lines||[];
      return lines.some(l=>l.reflected&&l.imaging?.wide)&&lines.some(l=>l.reflected&&l.source==='green.optic');
    })),take(ccd,'a clean, weak CCD line',clean(18))],
   [edit('led2.optic',{on:true},'Illuminate the flake with LED 2. The DPSS adds the small central spot.'),
    record(cam,'Record the illuminated sample before changing paths.'),
    edit('led2.optic',{on:false},'Extinguish the imaging light before spectroscopy.'),
    set('collect_pick.flip',0,'Send the return to the spectrometer.',ccd),
    set('led2_bs.flip',90,'Remove the illumination combiner to recover the other half of the pump.'),
    record(ccd,'Record the clean emission spectrum.')],{preset:7,detector:cam});

 protocol('mt.compare-ports','Cross-check PL on three detectors',2,
   'Record ≥80 nW PL in sequence on the APD, spectrometer CMOS, then CCD. Keep the same excitation.',
   [],[take(apd,'APD emission',pl(80,apd)),take(cmos,'CMOS emission',pl(80,cmos)),take(ccd,'CCD emission',pl(80))],
   [set('apd_pick.flip',0,'Send the focused PL to the avalanche photodiode.',apd),
    record(apd,'Record the undispersed photon flux.'),
    set('apd_pick.flip',90,'Return light to the spectrometer slit.'),
    set('spec.port_out',0,'Select the lateral CMOS output.',cmos),record(cmos,'Record the first dispersed spectrum.'),
    set('spec.port_out',90,'Clear the output mirror for the straight CCD path.',ccd),
    record(ccd,'Record the same line with the CCD.')]);
}

function free(seed,spec,protocol){
 spec('af.edge-reject','Reject elastic light at the detector edge',1,
   'Use only the grating scan. Keep ≥139 nW of 720 nm emission on the CCD but less than 0.1 nW of 700 nm reflection.',
   [scan(706+disturbance(seed,16,3,10))],
   [pl(139),check('Reflection < 0.1 nW',c=>reflected(c)<.1,c=>fmt(reflected(c))+' nW')],
   [scan(763,'Put the short-wavelength edge between 700 and 720 nm. The pump still enters the slit but misses the CCD.')]);

 const pump=680+Math.abs(disturbance(seed,17,0,12)),line=pump+96;
 spec('af.dual-line','Fit two distant lines in one exposure',2,
   'Record the '+pump+' nm reflection (≥4.45 µW) and the '+line+' nm emission (≥128 nW) together on the CCD.',
   [edit(sample,{emission:line}),edit('x3.red',{wavelength:pump}),scan(line)],
   [take(ccd,'both lines on CCD',elastic(4450),pl(128))],
   [scan((pump+line)/2,'Center between the two wavelengths. Leave room for the width of the emission line.'),
    record(ccd,'Record both lines in one spectrum.')]);

 const cut=696+Math.abs(disturbance(seed,18,0,10));
 spec('af.excite-blue','Excite a shorter-wavelength emitter',1,
   'This sample emits at '+cut+' nm. Tune the InSight for ≥140 nW PL and separate the pump and emission peaks by ≥8 nm.',
   [edit(sample,{emission:cut}),edit('x3.red',{wavelength:cut+3}),set('clean.flip',0)],
   [check('Peaks ≥ 8 nm apart',c=>Math.abs(c.signal(sample).wavelength-cut)>=8,
     c=>c.signal(sample).power?fmt(Math.abs(c.signal(sample).wavelength-cut))+' nm':dark),pl(140)],
   [edit('x3.red',{wavelength:cut-10},'Pump 10 nm below the emission wavelength. The shorter wavelength gives each photon more energy.')]);

 protocol('af.led-reference','Separate background from an attenuated signal',3,
   'Keep the imaging pickoff in. Record only the white LED background (≥80 nW on CCD), then laser emission without the LED (SNR ≥10, LED <0.1 nW).',
   [set('img_pick.flip',0),set('vnd.rotate',201),edit('led.optic',{on:true})],
   [take(ccd,'LED alone',check('No laser at sample',c=>
      c.signal(sample).lines?.every(l=>l.source==='led.optic')&&stat(c).ledPower>=80e-6)),
    take(ccd,'pumped PL without LED',clean(10))],
   [edit('x3.red',{on:false},'Blank the tunable beam without moving the return optics.'),
    record(ccd,'Record the broad LED background. It also weakly excites the sample.'),
    edit('led.optic',{on:false},'Remove the imaging light and its photon noise.'),
    edit('x3.red',{on:true},'Unblank the attenuated pump.'),
    record(ccd,'Record PL with the same imaging pickoff still in place.')],
   {allowSettings:{'x3.green':['on']}});

 spec('af.streak-focus','Balance streak-arm focus and slit width',2,
   'The streak spectrometer needs ≥80 nW PL and resolution ≤0.088 nm. Use the 150 mm lens and the entrance slit.',
   [set('s_l.stage',disturbance(seed,19,8,10)),set('streak.slit',.015)],
   [pl(80,streak),res(.088,streak)],
   [set('s_l.stage',0,'Refocus the image on the slit instead of opening it wide to collect more light.'),
    set('streak.slit',.03,'Widen the aperture to 30 µm and check both flux and instrumental width.')],
   {preset:2,detector:streak});

 const cycles=17.5,wedge=cycles*700/(30*299.792458);
 spec('af.elastic-null','Null the pump with the GEMINI delay',2,
   'Use the delay wedge. On the APD keep ≥30 nW of 720 nm PL while reducing 700 nm reflection below 0.2 nW.',
   [set('gemini.delay',0)],
   [pl(30,apd),check('Reflection < 0.2 nW',c=>reflected(c,apd)<.2,c=>fmt(reflected(c,apd))+' nW')],
   [set('gemini.delay',700/(60*299.792458),'At half a pump period, both nearby wavelengths nearly cancel.'),
    set('gemini.delay',wedge,'At 17½ pump periods the PL is close to 17 whole cycles. The two channels interfere differently.')],
   {preset:3,detector:apd});

 spec('af.fixed-streak','Send the fixed 1040 nm return to the streak arm',3,
   'Switch from the tunable pump to the fixed output and recover ≥900 nW reflected at the streak detector. Center its grating on 1040 ± 1 nm.',
   [set('clean.flip',0)],[source('x3.green',1040),elastic(900,streak),center(1040,streak)],
   [set('tun_pick.flip',90,'Withdraw the tunable selector to pass the fixed 1040 nm output.'),
    set('clean.flip',90,'Remove the 650–710 nm filter. It was blocking the infrared beam on the raised board.'),
    set('ultra.flip',0,'Send the collection rail to the streak arm.'),
    scan(1040,'Scan the streak spectrometer, which has its own grating.','streak')],
   {detector:streak});

 const red=748+Math.abs(disturbance(seed,21,0,22));
 protocol('af.cross-calibrate','Match both spectrometer windows',3,
   'Record ≥123 nW of '+red+' nm emission on the streak arm’s CMOS, then on the main CCD. Center both instruments within 1 nm of the emission.',
   [edit(sample,{emission:red})],
   [take(aux,'streak CMOS',center(red,aux),pl(123,aux)),take(ccd,'main CCD',center(red),pl(123))],
   [set('ultra.flip',0,'Route the return to the streak spectrometer.',streak),
    set('streak.port_out',0,'Use its auxiliary CMOS port.',aux),
    scan(red,'Center the auxiliary spectrum on the sample line.','streak'),
    record(aux,'Record the streak-arm CMOS reading.'),
    set('ultra.flip',90,'Restore the main collection rail.',ccd),
    scan(red,'Adjust the main spectrometer independently.'),
    record(ccd,'Record the CCD reading at the same wavelength.')]);
}

function fiber(seed,spec,filters,protocol){
 spec('ab.side-input','Reconnect the spectrometer to the collection fiber',1,
   'Select the correct input and output mirrors. Deliver ≥145 nW of fiber-coupled emission to the CCD.',
   [set('spec.port_in',0),set('spec.port_out',0)],[pl(145)],
   [set('spec.port_in',90,'The collection fiber terminates at the side slit. Clear the front input mirror.',cmos),
    set('spec.port_out',90,'Clear the output mirror to send the dispersed light to the CCD.',ccd)]);

 spec('ab.match-fiber','Match the slit to a fiber image',1,
   'Keep the side slit ≤25 µm while transmitting at least 149 nW of PL. Opening much wider than the fiber image buys little signal.',
   [set('spec.slit',.01)],[pl(149),check('Slit ≤ 25 µm',c=>c.q['spec.slit']<=.02501,
    c=>fmt(c.q['spec.slit']*1000)+' µm')],
   [set('spec.slit',.025,'At 25 µm the slit passes more than 99% of the aligned fiber signal.')]);

 protocol('ab.chopper-flux','Measure the chopper duty cycle',2,
   'Record ≥145 nW of CCD emission with the DPSS chopper stationary. Then record the spinning average (74–77 nW), about half the open flux.',
   [set('chop2.rotate',18)],
   [take(ccd,'open flux',pl(145),check('Stationary',c=>!c.settings['chop2.optic']?.average)),
    take(ccd,'cycle average',pl(74,ccd,77),check('Exposure average',c=>c.settings['chop2.optic']?.average))],
   [set('chop2.rotate',0,'Set a chopper opening on axis.'),
    record(ccd,'Record the open-beam emission.'),
    edit('chop2.optic',{average:true},'Average over the spinning wheel. Its open and closed sectors occupy equal angles.'),
    record(ccd,'Compare the cycle average with the first exposure.')]);

 filters('ab.select-launch','Qualify a long pass on the launch wheel',3,
   'Fit a 650 nm long pass. Confirm it blocks the incoming DPSS with a dark CCD record. Patch the 700 nm SolsTiS into the same filter and record ≥185 nW of PL.',
   [],[
     take(ccd,'blocked DPSS',check('Blocked at launch wheel',c=>{
       const f=filterAt(c,'atten','nd_wheel');
       return lp(f)&&near(f.min,650)&&!c.signal(ccd).power&&c.result.hits['atten.optic']?.some(h=>
         h.source==='green.optic'&&h.power>.5&&h.accepted===0);
     })),
     take(ccd,'SolsTiS through long pass',pl(185),source('ms.optic',700),
       check('650 nm long pass',c=>{
         const f=filterAt(c,'atten','nd_wheel');
         return lp(f)&&near(f.min,650);
       }))
   ],
   [fit('atten',{min:650},'Install the ≥650 nm filter in the launch wheel. Light still reaches the wheel, but green is blocked.'),
    record(ccd,'Record the rejection measurement. An unpatched or powered-off source would not test the filter.'),
    patch('ms','Patch SolsTiS to the same board port and leave the filter in place.'),
    record(ccd,'Record the 720 nm emission excited by 700 nm light.')],{knobs:['atten.rotate']});

 const edge=704+Math.abs(disturbance(seed,23,0,35));
 protocol('ab.threshold-pair','Measure both sides of an excitation threshold',2,
   'The sample emits at '+edge+' nm. Record SolsTiS reflection without PL at '+(edge+8)+' nm, then reflection with ≥175 nW PL at '+(edge-8)+' nm. Require ≥7 µW reflection in both records.',
   [edit(sample,{emission:edge})],
   [take(ccd,'above '+edge+' nm',source('ms.optic',edge+8),elastic(7000),check('No PL',c=>emitted(c)<.01)),
    take(ccd,'below '+edge+' nm',source('ms.optic',edge-8),elastic(7000),pl(175))],
   [edit('ms.optic',{wavelength:edge+8},'Start with photons below the transition energy: '+(edge+8)+' nm.'),
    record(ccd,'Record the reflection. It confirms the path is intact despite absent emission.'),
    edit('ms.optic',{wavelength:edge-8},'Shorten the pump wavelength to '+(edge-8)+' nm.'),
    record(ccd,'Record both the reflected pump and the new emission peak.')],{preset:1});

 const levels=[[2,240,1.44,1.56],[1,180,14.5,15.5],[.3,60,74,77]];
 protocol('ab.nd-series','Collect a three-point PL power series',2,
   'Without changing source power, record DPSS-excited CCD spectra in order at launch OD 2, 1 and 0.3 (roughly 1.5, 15 and 75 nW of PL).',
   [set('atten.rotate',300)],
   levels.map(([od,,lo,hi])=>take(ccd,'OD '+od+' · '+lo+'–'+hi+' nW',pl(lo,ccd,hi),
     check('Optical density',c=>filterAt(c,'atten','nd_wheel').od===od))),
   levels.flatMap(([od,angle])=>[
     set('atten.rotate',angle,'Slot '+(angle/60+1)+' transmits '+fmt(100*10**-od)+'% of the beam.'),
     record(ccd,'Record the integrated emission at OD '+od+'.')
   ]));

 protocol('ab.two-source-scan','Compare reflected lines from the two launchers',3,
   'Record ≥7 µW reflected on the CCD from each fiber source: DPSS at 532 nm first, then SolsTiS at 700 nm. Center each within 1 nm. Finish with ≥185 nW emission centered at 720 nm.',
   [],[take(ccd,'DPSS reflection',source('green.optic',532),center(532),elastic(7000)),
      take(ccd,'SolsTiS reflection',source('ms.optic',700),center(700),elastic(7000)),
      take(ccd,'SolsTiS emission',center(720),pl(185))],
   [scan(532,'Find the green reflection outside the usual emission window.'),
    record(ccd,'Record the DPSS line.'),
    patch('ms','Switch launchers at the board fiber connector. The 532 nm window is now dark.'),
    scan(700,'Center on the new pump wavelength.'),record(ccd,'Record the SolsTiS reflection.'),
    scan(720,'Put the sample line in the center. The pump and sample wavelengths are now close enough to see both.'),
    record(ccd,'Record the final emission spectrum.')]);
}

export function tasks(seed=0){
 const list=[],spectra=builder('Spectroscopy',list),filters=builder('Filters',list),protocol=builder('Measurement sequences',list);
 montana(seed,spectra,filters,protocol);
 free(seed,spectra,protocol);
 fiber(seed,spectra,filters,protocol);
 return list;
}
