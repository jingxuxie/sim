// Analytic checks of the bench optics in mm, deg, nm and mW.
// Run with: node tests/optics-trace.mjs
import assert from 'node:assert/strict';
import {trace} from '../optics/trace.mjs';

const Y=[0,1,0],X=[1,0,0],Z=[0,0,1],s=Math.SQRT1_2;
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>a.map(v=>v/Math.hypot(...a));
const minus=a=>a.map(v=>-v);
const rad=Math.PI/180;
function close(x,y,tol=1e-7){
  assert.ok(Math.abs(x-y)<tol,`${x} ≠ ${y} ± ${tol}`);
}
function bench(){
  const state={q:{},sites:{},settings:{}},spec={sites:[],components:[]};
  function pose(id,p,n=Y,x=norm(cross(n,Z))){
    state.sites[id]={p:Array.isArray(p)?p:[0,p,0],n,x,z:cross(x,n)};
  }
  function put(id,kind,p,n=Y,params={}){
    pose(id,p,n);spec.sites.push({id,comp:id,kind,...params});
  }
  const run=()=>trace(spec,state);
  return {put,pose,state,spec,run,signal:(id='D')=>run().signals[id]};
}

// A mirror screw must steer the ray by twice the change in facet angle.
{
  const {put,pose,signal}=bench();
  put('L','source',0);put('M','mirror',100,[s,-s,0]);
  put('D','detector',[300,100,0],minus(X));
  close(signal().uv[0],0);
  const n=a=>[Math.sin(a*rad),-Math.cos(a*rad),0];
  pose('M',100,n(45.2));
  close(signal().uv[0],300*Math.tan(.4*rad));
  pose('M',100,n(50));assert(!signal());
}

// A vertical lift transports the polarization basis in three dimensions.
{
  const {put,signal}=bench();
  put('L','source',0,Y,{polarization:30});
  put('M1','mirror',100,[0,-s,s]);
  put('M2','mirror',[0,100,340],[0,s,-s]);
  put('D','detector',[0,300,340],minus(Y));
  close(signal().stokes[1],.5);close(signal().stokes[2],Math.sqrt(.75));
}

// A 22.5° HWP makes +45° linear; a 45° QWP makes circular. Analyze
// both output ports of an ideal polarizing beam splitter.
{
  const {put,pose,state,signal}=bench();
  put('L','source',0);put('A','hwp',50);
  put('D','detector',200,minus(Y));
  const angle=a=>pose('A',50,Y,[Math.cos(a*rad),0,Math.sin(a*rad)]);
  angle(22.5);
  close(signal().stokes[1],0);close(signal().stokes[2],1);
  state.settings.A={plate:'qwp'};angle(45);
  close(signal().stokes[3],-1);
  angle(-22.5);close(signal().stokes[3],s);
  angle(45);put('B','bs',100,[s,-s,0],{pbs:true});
  put('R','detector',[80,100,0],minus(X));
  close(signal().power,.5);close(signal('R').power,.5);
  angle(0);close(signal().power,1);assert(!signal('R'));
}

// Differentially test focus and spatial filtering rather than checking
// nominal component labels. Moving a lens changes the pinhole transmission.
{
  const {put,pose,signal}=bench();
  put('L','source',0,Y,{wavelength:632.8,beam:1});
  put('F','stage_lens',75,Y,{f:75});put('P','pinhole',150,Y,{radius:.015});
  put('D','detector',310,minus(Y));
  const waist=75*.0006328/Math.PI;
  close(signal().power,1-Math.exp(-2*(.015/waist)**2));
  pose('F',68);assert(signal().power<.06);
  pose('F',[.04,75,0]);assert(signal().power<.001);
}

// A returned sample signal contains elastic reflection and collected
// luminescence. Defocus or a lateral scan changes the localized emission.
{
  const {put,pose,state,signal}=bench();
  put('L','source',0);put('B','bs',100,[s,-s,0]);
  put('O','lens',200,Y,{f:4,radius:2});
  put('S','sample',204,minus(Y));
  put('D','detector',[-120,100,0],X);
  const main=signal();
  close(main.reflectedPower,.01,1e-6);
  assert(main.plPower>1e-4);
  close(main.lines.find(l=>l.pl).wavelength,720);
  pose('S',[.01,204,0],minus(Y));
  assert(signal().plPower<main.plPower*.001);close(signal().reflectedPower,main.reflectedPower);
  pose('S',204.060,minus(Y));assert(signal().plPower<main.plPower*.2);
  pose('S',204,minus(Y));state.settings.L={wavelength:850};
  assert(!signal().plPower&&signal().reflectedPower>0);
}

// Binary and continuous stops act on the measured aperture, not on
// a prescribed "good path". An operator can replace any wheel filter.
{
  const {put,pose,state,signal}=bench();
  put('L','source',0);put('I','iris',20);put('C','chopper',35);
  put('W','spec_wheel',50);put('N','nd',62);put('S','dump',80);
  put('D','detector',125,minus(Y));
  assert(!signal());pose('S',[38,80,0]);
  close(signal().power,10**(-.04));
  state.q['N.rotate']=135;close(signal().power,10**(-2.02));
  state.q['N.rotate']=300;
  state.q['I.lever']=60;close(signal().power,1-Math.exp(-2),.0001);
  state.q['I.lever']=0;
  state.q['C.rotate']=18;assert(!signal());
  state.q['C.rotate']=36;state.q['W.rotate']=60;assert(!signal());
  state.settings.W={slots:[{},{min:500,max:550,od:.4}]};
  close(signal().power,10**(-.4));
  state.q['W.rotate']=420;close(signal().power,10**(-.4));
  state.q['W.rotate']=30;assert(!signal());
  // Drop the FW1A post 10 mm. Viewed from the front the beam crosses the
  // left side; a clockwise turn lifts the empty aperture back into the ray.
  pose('W',[0,50,-10]);
  state.q['W.rotate']=-16;close(signal().power,1);
  state.q['W.rotate']=16;assert(!signal());
}

// A long exposure averages slot duty, but cannot average away the solid
// hub, outer rim or partial clipping at the inner radius of a slot.
{
  const {put,pose,state,signal}=bench();
  put('L','source',0);put('C','chopper',30);put('D','detector',100,minus(Y));
  state.settings.C={average:true};
  for(const angle of [0,9,18,75]){
    state.q['C.rotate']=angle;close(signal().power,.5);
  }
  pose('C',[34,30,0]);assert(!signal());
  pose('C',[34-17.1,30,0]);close(signal().power,.25,.005);
  pose('C',[34-50.7,30,0]);assert((signal()?.power||0)<.002);
}

// Mode coupling is sensitive to decenter and tilt. No light propagates
// through an unplugged fiber. Half a carrier delay gives a dark fringe.
{
  const {put,pose,state,signal}=bench();
  put('L','source',0,Y,{beam:1});put('in','fiber_in',110,minus(Y),{link:'out'});
  put('out','fiber_out',[400,0,50],Y);
  put('G','gemini',[400,50,50],Y);
  put('D','detector',[400,100,50],minus(Y));
  assert(signal().power>.99);
  state.q['G.delay']=.5*532/(30*299.792458);assert(!signal());
  state.q['G.delay']=0;
  pose('in',[2,110,0],minus(Y));assert(signal().power<.020);
  pose('in',110,norm([.001,-1,0]));assert((signal()?.power??0)<.0001);
  pose('in',110,minus(Y));state.settings.in={link:null};assert(!signal());
}

// Moving the grating scans a fixed input line along, then off, the
// detector. Source bandwidth is integrated at a spectral filter edge.
{
  const {put,pose,state,signal}=bench();
  put('L','source',0,Y,{wavelength:720,fwhm:2});
  put('G','grating',100,[s,-s,0],{lines:600,f:340,wavelength:720});
  put('D','detector',[100,100,0],minus(X));
  const rotate=a=>{
    state.q['G.grating']=a;
    pose('G',100,[Math.sin((45+a)*rad),-Math.cos((45+a)*rad),0]);
  };
  close(signal().power,1);close(signal().lines[0].pixel,0);
  rotate(.25);assert(signal().lines[0].pixel<-.2);
  rotate(3);assert(!signal());
  rotate(0);put('F','flip_filter',50,Y,{min:720});
  close(signal().power,.5);assert(signal().wavelength>720);
  put('F2','flip_filter',64,Y,{max:719.9});assert(!signal());
}

// A shield follows its measured body pose. A ray must stop at the
// real entry face rather than emerge from the far wall of the box.
{
  const {put,state,spec,run}=bench();
  put('L','source',0);put('D','detector',200,minus(Y));
  spec.blockers=[{comp:'shield',body:'paddle',min:[-1,-40,-10],max:[1,40,10]}];
  state.poses={paddle:{p:[20,100,0],q:[1,0,0,0]}};
  assert(run().signals.D);
  state.poses.paddle.q=[s,0,0,s];
  const {signals,segments}=run();
  assert(!signals.D&&segments[0].blocked==='shield');
  close(segments[0].b[1],99);
}
console.log('Optical propagation, polarization and detector checks passed.');
