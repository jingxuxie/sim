// Measured outcomes are evaluated on traced light, not the reference commands.
export const setups={mt:'montana',af:'atto-free',ab:'atto-fiber'};
export const ccd='spec.ccd',sample='cryo.sample',cam='flir.optic',meter='meter.optic',apd='apd.optic';
export const set=(key,v,say,monitor)=>({say,monitor,focus:key.split('.')[0],q:{[key]:v}});
export const edit=(site,values,say)=>({say,focus:site.split('.')[0],settings:{[site]:values}});
export const record=(capture,say)=>({capture,say,focus:capture===sample?'sample':capture.split('.')[0]});
export const fmt=v=>!v?'0':Number(v.toPrecision(4)).toString();
export const check=(label,test,read)=>({label,test,read});
export const log=(id,c)=>({...c,latch:true,test:ctx=>ctx.action.capture===id&&c.test(ctx)});
export const range=(x,lo,hi=Infinity)=>x>=lo&&x<=hi;
export function power(label,id,lo,hi=Infinity,field='power',factor=1000,unit='µW'){
 const read=c=>factor*(c.signal(id)[field]||0);
 return check(label,c=>range(read(c),lo,hi),c=>fmt(read(c))+' '+unit);
}
export const pl=(lo,id=ccd,hi=Infinity)=>power('PL '+(hi===Infinity?'≥ '+lo:lo+'–'+hi)+' nW',id,lo,hi,'plPower',1e6,'nW');
export const svec=c=>c.signal(sample).stokes?.slice(1);
export function pol(target,tol=.035){
 return check('Sample (Q, U, V) near ('+target.map(fmt).join(', ')+')',
  c=>svec(c)?.every((x,i)=>Math.abs(x-target[i])<tol),
  c=>svec(c)?.map(v=>v.toFixed(3)).join(', ')??'dark');
}
export const source=(site,wl,id=sample)=>check((wl?wl+' nm':'Selected source')+' at '+(id===meter?'meter':'sample'),
 c=>c.signal(id).lines?.some(l=>l.source===site&&(!wl||Math.abs(l.wavelength-wl)<.51)&&l.power>1e-8),
 c=>c.signal(id).power?fmt(c.signal(id).wavelength)+' nm':'dark');
export function builder(group,tasks){
 return (id,title,level,goal,start,checks,demo,extra={})=>{
   // Restrict isolated calibration exercises to their named controls. Other
   // optics are still inspectable. Equivalent knob settings can score.
   const knobs=[...new Set(demo.flatMap(a=>[...Object.keys(a.q||{}),a.drive?.joint,a.flip].filter(Boolean)))];
   tasks.push({id,title,level,goal,setup:setups[id.split('.')[0]],group,preset:0,
     detector:ccd,focus:demo[0].focus,start,checks,demo,knobs,...extra});
 };
}
export function disturbance(seed,k,lo,hi){
 let v=Math.imul(seed+1,k+97)>>>0;
 v=Math.imul(v^(v>>>16),0x7feb352d);
 v=Math.imul(v^(v>>>15),0x846ca68b);
 return (v<0?-1:1)*(lo+(v>>>0)%(hi-lo+1));
}
