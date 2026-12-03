// Optical planes are evaluated at their measured MuJoCo poses. Units are mm,
// degrees, mW and nm. This module has no renderer, engine or DOM dependency.
const pi=Math.PI, rad=pi/180, fwhmSigma=Math.sqrt(8*Math.log(2));
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(x,b));
const mod=(x,b)=>((x%b)+b)%b;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const add=(a,b,s=1)=>[a[0]+s*b[0],a[1]+s*b[1],a[2]+s*b[2]];
const mul=(a,s)=>[s*a[0],s*a[1],s*a[2]];
const unit=a=>mul(a,1/Math.sqrt(dot(a,a)));
const perpendicular=(a,d)=>add(a,d,-dot(a,d));
const reflect=(v,n)=>add(v,n,-2*dot(v,n));
const horizontal=d=>unit(cross(d,Math.abs(d[2])>.9999?[0,-1,0]:[0,0,1]));
const photonRate=(power,wavelength)=>power*wavelength*(1e-12/(6.62607015e-34*299792458));

export function irisRadius(degrees){
  return 12.5-32*Math.sin(Math.asin((12.5-.7)/32)*clamp(degrees/60));
}
export function ndOD(degrees){
  // Pose rounding at the two coating edges must not put coincident
  // forward and return rays on opposite sides of the clear quadrant.
  let q=mod(degrees,360);
  if(q>360-1e-5)q=0;
  if(Math.abs(q-270)<1e-5)q=270;
  return q<=270?.04+3.96*q/270:0;
}
export function wheelIndex(degrees){return mod(Math.round(degrees/60),6);}
export function wheelSlots(kind){
  return kind==='nd_wheel'?[{},...[.3,.6,1,2,3].map(od=>({od}))]:
    [{},{min:550},{min:650},{max:700},{min:522,max:542},{min:675,max:725}];
}

// A unit Stokes vector in (H,V): H = direction × lab-up, V = H ×
// direction. S3 = 2 Im(conjugate(E_H) E_V)/I. The lab-up reference turns
// to -Y on a vertical path. Mirroring *both* electric field axes in 3D
// handles vertical periscopes as well as horizontal folds.
const unpolarized=[1,0,0,0];
function basis(s,c,u){
  const C=c*c-u*u,S=2*c*u;
  return [1,C*s[1]+S*s[2],C*s[2]-S*s[1],s[3]];
}
function axes(d,x){
  const h=horizontal(d),v=cross(h,d),ex=perpendicular(x,d);
  if(dot(ex,ex)<1e-20)return [1,0];
  const b=unit(ex);
  return [dot(h,b),dot(v,b)];
}
function turn(ray,newDirection,normal){
  const d=unit(newDirection),h=horizontal(ray.d);
  const [c,u]=axes(d,normal?reflect(h,normal):h);
  const s=ray.stokes;
  ray.stokes=basis(normal?[1,s[1],-s[2],-s[3]]:s,c,-u);
  ray.d=d;
}
function plate(ray,x,kind){
  const [c,u]=axes(ray.d,x);
  const s=basis(ray.stokes,c,u);
  if(kind==='hwp'){s[2]=-s[2];s[3]=-s[3];}
  if(kind==='qwp')[s[2],s[3]]=[-s[3],s[2]];
  if(kind==='polarizer'){
    ray.power*=clamp(.5*(1+s[1]));
    s[1]=1;s[2]=s[3]=0;
  }
  ray.stokes=basis(s,c,-u);
}

// Complex Gaussian parameter q = u + iv (distance from waist, Rayleigh
// range). The chief ray obeys specular reflection and thin-lens refraction.
function waist(ray,radius,waistAt=0){
  ray.u=-waistAt;
  ray.v=pi*radius*radius/(ray.wavelength*1e-6);
}
function width(ray){
  return Math.sqrt(ray.wavelength*1e-6/pi*(ray.v+ray.u**2/ray.v));
}
function focus(ray,offset,f){
  const {u,v}=ray,k=f/((f-u)**2+v*v);
  ray.u=k*((f-u)*u-v*v);
  ray.v=k*v*f;
  turn(ray,add(ray.d,perpendicular(offset,ray.d),-1/f));
}

// 1D normal probabilities for finite slit widths and spectral passbands.
function erf(x){
  const a=Math.abs(x),t=1/(1+.3275911*a);
  return Math.sign(x)*(1-t*(.254829592+t*(-.284496736+t*(1.421413741+
    t*(-1.453152027+t*1.061405429))))*Math.exp(-a*a));
}
const mass=(a,b)=>.5*(erf(b/Math.SQRT2)-erf(a/Math.SQRT2));
const density=x=>Math.exp(-.5*x*x)/Math.sqrt(2*pi);

// Exact centered transmission; integrate the off-center Gaussian over
// a disk, substituting y=R sin(t) to smooth the ends of each chord.
function aperture(radius,w,d){
  if(radius<=0||d>radius+3.5*w)return 0;
  if(d<1e-5*w)return -Math.expm1(-2*(radius/w)**2);
  if(d+3.5*w<radius)return 1;
  const r=2*radius/w,x=2*d/w,step=Math.asin(Math.min(1,7/r))/20;
  let area=0;
  for(let j=0;j<20;j++){
    const t=(j+.5)*step,dx=r*Math.cos(t);
    area+=density(r*Math.sin(t))*mass(-dx-x,dx-x)*dx;
  }
  return clamp(area*2*step);
}
function filter(ray,{min=0,max=Infinity,od=0}){
  ray.power*=10**(-Math.max(0,od));
  if(!ray.band&&!(ray.fwhm>1e-8)){
    if(ray.wavelength<min||ray.wavelength>max)ray.power=0;
    return;
  }
  // Keep the original Gaussian under all top hats. Two disjoint filters
  // in series must extinguish even a very broad source.
  const band=ray.band??{mu:ray.wavelength,sd:ray.fwhm/fwhmSigma,min:0,max:Infinity,T:1};
  const {mu,sd}=band;
  min=Math.max(min,band.min);max=Math.min(max,band.max);
  const a=clamp((min-mu)/sd,-9,9),b=clamp((max-mu)/sd,-9,9);
  const T=mass(a,b);
  if(T<=1e-12){ray.power=0;return;}
  ray.power*=T/band.T;
  ray.band={mu,sd,min,max,T};
  const shift=(density(a)-density(b))/T;
  ray.wavelength=clamp(mu+sd*shift,min,max);
  ray.fwhm=sd*fwhmSigma*Math.sqrt(clamp(1+(a*density(a)-b*density(b))/T-shift*shift));
}

// Squared mode overlap of a tilted, off-center Gaussian with the receiving
// fiber collimator mode. Includes curvature mismatch (a defocused launch).
function fiberCoupling(ray,site,offset,w){
  if(site.opo)return 1; // Pump input, not an FC connector.
  const k=2*pi/(ray.wavelength*1e-6);
  const A=1/(w*w),B=1/(site.beam??1)**2,C=.5*k*ray.u/(ray.u**2+ray.v**2);
  const sum=A+B,den=sum*sum+C*C;
  const tilt=perpendicular(ray.d,site.n);
  const effective=add(mul(tilt,k),offset,-2*C*B/sum);
  return 4*A*B/den*Math.exp(-2*A*B/sum*dot(offset,offset)
                      -.5*sum/den*dot(effective,effective));
}

// First-order grating equation at fixed included angle 2η. The drawn facet
// is a ray-bisector at the reference wavelength; δ is the equivalent ruling
// offset. Positive dial rotation scans towards longer wavelengths.
function ruling(degrees,{wavelength=720,lines=600},cosHalfAngle){
  const g=1e6/lines,c=clamp(cosHalfAngle,1e-6,1);
  const delta=Math.asin(clamp(wavelength/(2*g*c)))+degrees*rad;
  return {center:2*g*c*Math.sin(delta),scale:g*Math.cos(delta+Math.acos(c))};
}
export function gratingCenter(degrees,site={},cosHalfAngle=site.cosHalfAngle??.96){
  return ruling(degrees,site,cosHalfAngle).center;
}

// A card is a thin solid, with a raised front coating and a through slot.
// Intersect its bounding box first. Most rays miss, or hit a flat face.
function cardIntersection(s,ray,limit){
  const offset=add(ray.p,s.p,-1),axis=[s.x,s.n,s.z];
  const p=axis.map(a=>dot(offset,a)),d=axis.map(a=>dot(ray.d,a));
  const [w,h]=s.rectangle,hw=w/2,lo=-h/2,hi=lo+s.length,r=s.corner;
  const min=[-hw,0,lo],max=[hw,s.depth,hi];
  let start=1e-5,end=limit;
  for(let i=0;i<3;i++){
    if(Math.abs(d[i])<1e-12){
      if(p[i]<min[i]||p[i]>max[i])return;
    }else{
      const a=(min[i]-p[i])/d[i],b=(max[i]-p[i])/d[i];
      start=Math.max(start,Math.min(a,b));end=Math.min(end,Math.max(a,b));
      if(end<start)return;
    }
  }
  const [sw,sh,sz]=s.slot,sr=sh/2,sx=sw/2-sr,eps=1e-7;
  function surface(t){
    const [x,y,z]=add(p,d,t);
    if(y<s.coating-eps&&z>h/2+eps)return;
    if(Math.hypot(Math.max(Math.abs(x)-hw+r,0),Math.max(lo+r-z,z-hi+r,0))>r+eps)return;
    if(Math.hypot(Math.max(Math.abs(x)-sx,0),z-sz)<sr-eps)return;
    const side=d[1]>0&&Math.abs(y)<eps?'pad':
               d[1]<0&&y>s.depth-eps?'back':'frame';
    return {s,t,cos:d[1],uv:[x,z],side};
  }
  const hit=surface(start);
  if(hit)return hit;
  // Oblique rays can enter through a slot wall, a rounded corner, or
  // the step between the thinner PVC backing and the coated strip.
  const candidates=[(s.coating-p[1])/d[1],(h/2-p[2])/d[2],
    (sz+sr-p[2])/d[2],(sz-sr-p[2])/d[2]];
  const a=d[0]**2+d[2]**2;
  function boundary(x,z,radius){
    x-=p[0];z-=p[2];
    const b=x*d[0]+z*d[2],det=a*radius**2-(x*d[2]-z*d[0])**2;
    if(det>=0&&a>0)candidates.push((b-Math.sqrt(det))/a,(b+Math.sqrt(det))/a);
  }
  for(const sign of [-1,1]){
    boundary(sign*sx,sz,sr);
    for(const z of [lo+r,hi-r])boundary(sign*(hw-r),z,r);
  }
  for(const t of candidates.filter(t=>t>start&&t<=end).sort((a,b)=>a-b)){
    const found=surface(t);
    if(found)return found;
  }
}

function nearest(sites,ray){
  let result=null,dist=Infinity;
  const {d,p}=ray;
  for(const s of sites){
    if(ray.from===s.id)continue;
    if(s.kind==='card'){
      const hit=cardIntersection(s,ray,dist);
      if(hit){result=hit;dist=hit.t;}
      continue;
    }
    const cos=dot(s.n,d);
    if(Math.abs(cos)<1e-7)continue;
    const ax=s.p[0]-p[0],ay=s.p[1]-p[1],az=s.p[2]-p[2];
    const t=(ax*s.n[0]+ay*s.n[1]+az*s.n[2])/cos;
    if(t<1e-5||t>=dist)continue;
    const x=t*d[0]-ax,y=t*d[1]-ay,z=t*d[2]-az;
    const u=x*s.x[0]+y*s.x[1]+z*s.x[2]+s.hub;
    const v=x*s.z[0]+y*s.z[1]+z*s.z[2];
    if(s.rectangle){
      if(2*Math.abs(u)>s.rectangle[0]||2*Math.abs(v)>s.rectangle[1])continue;
    }else if(u*u+v*v>=(s.outer*s.outer))continue;
    result={s,t,cos,uv:[u-s.hub,v],offset:[x,y,z]};dist=t;
  }
  return result;
}

// Slab test against opaque housing, table and shield volumes. Local
// boxes follow their body, including joint motion. Pose quaternion WXYZ.
function frames(blockers,poses){
  const matrix={};
  return blockers.map(box=>{
    if(!box.body)return box;
    const pose=poses[box.body];
    if(!pose)throw Error("Missing opaque body pose: "+box.body);
    if(!matrix[box.body]){
      const [w,x,y,z]=pose.q;
      matrix[box.body]=[
        [1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w)],
        [2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w)],
        [2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)]];
    }
    return {...box,axes:matrix[box.body],origin:pose.p};
  });
}
function obstruction(boxes,{p,d},length){
  let blocked=null;
  for(const {min,max,comp,axes,origin,radius} of boxes){
    let enter=1e-4,exit=length-1e-5;
    for(let i=0;i<3&&enter<=exit;i++){
      const v=axes?dot(d,axes[i]):d[i];
      const x=axes?dot(p,axes[i])-dot(origin,axes[i]):p[i];
      if(Math.abs(v)<1e-10){
        if(x<min[i]||x>max[i])exit=-1;
      }else{
        const a=(min[i]-x)/v,b=(max[i]-x)/v;
        enter=Math.max(enter,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));
      }
    }
    if(radius && enter<=exit){
      // A driver turns about local Z. Clip the slab interval to its round
      // cross section; a rotating square box would make the beam flicker.
      const x=dot(p,axes[0])-dot(origin,axes[0]), u=dot(d,axes[0]);
      const y=dot(p,axes[1])-dot(origin,axes[1]), v=dot(d,axes[1]);
      const a=u*u+v*v,b=x*u+y*v,c=x*x+y*y-radius*radius;
      if(a<1e-20){if(c>0)continue;}
      else {
        const det=b*b-a*c;
        if(det<0)continue;
        const t=Math.sqrt(det);
        enter=Math.max(enter,(-b-t)/a);exit=Math.min(exit,(-b+t)/a);
      }
    }
    if(enter<=exit){length=enter;blocked={comp,length};}
  }
  return blocked;
}

// Irradiance removed by a stop is lost. The surviving beam retains its
// Gaussian q; no hard-edge diffraction/fringes are synthesized here.
function transmit(ray,s,hit,cos,joint){
  let [x,z]=hit.uv,r=s.radius,inside=0;
  const kind=s.kind;
  if(kind==='iris')r=irisRadius(joint('lever'));
  if(kind==='nd'){
    hit.od=ndOD(joint('rotate')-Math.atan2(z,x+s.hub)/rad);
    ray.power*=10**-hit.od;
    x+=s.hub;r=s.diskRadius??23.1;inside=4.75;
  }
  if(kind==='nd_wheel'||kind==='spec_wheel'){
    const angle=joint('rotate');
    // FW1A stations increase clockwise on the front face. Positive turns
    // raise the station number at the beam by rotating the wheel back.
    hit.slot=wheelIndex(angle+Math.atan2(z,x+s.hub)/rad);
    const phi=(60*hit.slot-angle)*rad;
    x-=s.hub*(Math.cos(phi)-1);z-=s.hub*Math.sin(phi);
    const installed=s.slots?.[hit.slot]??wheelSlots(kind)[hit.slot];
    hit.od=installed.od??0;
    filter(ray,installed);
  }
  if(kind==='flip_filter')filter(ray,s);
  if(kind==='chopper'){
    x+=s.hub;r=49.5;inside=17.1;
    if(s.average){
      // Ten 18° windows sweep each point of the annulus for half of
      // each revolution. Radial clipping below still applies.
      ray.power*=.5;
    }else{
      const rho=Math.hypot(x,z);
      const a=(mod(Math.atan2(z,x)/rad-joint('rotate')+18,36)-18)*rad;
      // Edge crossing of a finite beam, rather than binary slot switching.
      ray.power*=mass(-2*rho*Math.sin(9*rad+a)/hit.w1,2*rho*Math.sin(9*rad-a)/hit.w1);
    }
  }
  if(kind==='slit'){
    const half=.5*joint('slit',s.width??.10);
    ray.power*=mass(2*(-half-x)/hit.w1,2*(half-x)/hit.w1);
  }
  // Approximate a stop projected onto an oblique beam by an equal-area
  // disk. Preserve its edge in the physical plane.
  const area=Math.sqrt(Math.abs(cos)),d=Math.hypot(x,z)*area;
  const open=aperture(r*area,hit.w1,d),hub=inside?aperture(inside*area,hit.w1,d):0;
  ray.power*=clamp(open-hub)*(s.efficiency??1);
}

// Incoherent signals combine by summing dimensional Stokes vectors before
// normalization. Keep lines separate so camera, meter and spectral views
// can distinguish the incident light, elastic reflection and luminescence.
function signal(signals,id,ray,{uv,w1}){
  if(!(ray.power>0))return;
  const {power,wavelength,pl,reflected,source,stokes}=ray;
  const s=signals[id]??={power:0,plPower:0,reflectedPower:0,wavelength:0,
    uv:[0,0],radius:0,stokes:[1,0,0,0],rate:0,lines:[]};
  const share=power/(s.power+power),other=1-share;
  s.power+=power;s.rate+=photonRate(power,wavelength);
  if(pl)s.plPower+=power;
  if(reflected)s.reflectedPower+=power;
  s.wavelength=other*s.wavelength+share*wavelength;
  for(let j=1;j<4;j++)s.stokes[j]=other*s.stokes[j]+share*stokes[j];
  const d2=(s.uv[0]-uv[0])**2+(s.uv[1]-uv[1])**2;
  s.radius=Math.sqrt(other*s.radius**2+share*w1*w1+2*other*share*d2);
  for(let j=0;j<2;j++)s.uv[j]=other*s.uv[j]+share*uv[j];
  s.lines.push({source,power,wavelength,fwhm:ray.fwhm,pl,reflected,stokes,uv,radius:w1,
    ...(ray.broadband&&{broadband:true}),
    ...(ray.imaging&&{imaging:ray.imaging}),
    ...(ray.spectrum||{})});
}

// In-band incident mW on an initially charged phosphor. Count the two
// VRC2 bands separately so a spectrum spanning the gap is not discarded
// or counted twice. No transmitted ray, even on an insensitive card.
function cardSignal(ray,{s,side,cos},hit,signals){
  hit.cos=cos;
  if(side!=='pad'){hit.reason=side;return;}
  // Approximate the illuminated portion at a straight pad edge with
  // the marginal Gaussian profiles projected onto the tilted card.
  for(let i=0;i<2;i++){
    const sd=hit.w1/2*Math.hypot(1,dot(ray.d,i===0?s.x:s.z)/cos);
    const half=s.rectangle[i]/2,u=hit.uv[i];
    ray.power*=mass((-half-u)/sd,(half-u)/sd);
  }
  for(const [min,max] of s.bands){
    const line={...ray};
    filter(line,{min,max});
    hit.accepted+=line.power;
    signal(signals,s.id,line,hit);
  }
  if(!hit.accepted)hit.reason='band';
}

// Central ray follows the reference order through the spectrometer.
// Evaluate first-order dispersion in its conjugate plane at the sensor.
function spectrum(ray,s,hit){
  const {center,slope}=ray.grating;
  if(!(slope>0))return;
  const centerNm=center-hit.uv[0]/slope,half=s.radius/slope;
  filter(ray,{min:centerNm-half,max:centerNm+half});
  if(!ray.power){
    // Dispersion puts this light off the active area. Preserve the reason
    // on the traced hit without recording a signal on the sensor.
    hit.outsideWindow=[centerNm-half,centerNm+half];
    return;
  }
  // Optical resolution is limited by the focused spot and finite slit.
  const lineWidth=Math.hypot(ray.fwhm,hit.w1*fwhmSigma/(2*slope));
  const pixel=(ray.wavelength-centerNm)/half;
  ray.spectrum={center:centerNm,span:half*2,pixel,fwhmPixel:lineWidth/half};
  return [s.radius*pixel,hit.uv[1]];
}

function emit(s,ray=null){
  if(!ray)ray={source:s.id,power:Math.max(0,s.power??1),
    wavelength:s.wavelength??532,fwhm:s.fwhm??0,
    broadband:s.variant==='wl'||s.variant==='led',extended:s.variant==='led',
    reflected:false,pl:false,hops:0};
  if(s.opo){
    ray.convertedAt=s.id;
    ray.wavelength=s.wavelength??720;ray.fwhm=s.fwhm??1;
    ray.band=null;ray.broadband=ray.extended=false;
    ray.power*=s.conversion??.12;
  }
  if(!ray.stokes||s.opo){
    const a=2*rad*(s.polarization??0);
    ray.stokes=s.polarization===null?unpolarized:[1,Math.cos(a),Math.sin(a),0];
  }
  ray.p=s.p;ray.from=s.id;ray.d=s.n;
  waist(ray,s.beam??.7,s.waistAt??0);
  return ray;
}

function sampleRadius(ray,hit,objective){
  // Imaging LEDs illuminate an extended distribution of source points.
  if(ray.extended)return Math.hypot(hit.w1,.180);
  if(!ray.broadband||!objective?.f)return hit.w1;
  // The collimated white beam can overfill the objective. Approximate
  // the central lobe by a Gaussian with the same on-axis curvature.
  // For a centered pupil of radius a and field exp(-r²/w²), the
  // amplitude-weighted mean r² is w² [1 - k/expm1(k)], k = a²/w².
  const k=(objective.radius/hit.w0)**2;
  const pupil=k<1e-4?k*(.5-k/12):1-k/Math.expm1(k);
  const z=Math.hypot(...add(hit.b,hit.a,-1));
  // Separate the geometric (defocus) and diffraction terms of w(z)².
  // Average the diffraction variance over the transmitted spectrum.
  const d=z*1e-6/(pi*hit.w0),mean2=(d*ray.wavelength)**2;
  const geometric=Math.max(0,hit.w1**2-mean2);
  return Math.sqrt(pupil*geometric+(mean2+(d*ray.fwhm/fwhmSigma)**2)/pupil);
}

function sample(ray,s,hit,signals,queue,objective){
  if(ray.reflected||ray.pl)return; // No cavity recirculation.
  const waistAtSample=sampleRadius(ray,hit,objective);
  if(ray.broadband)hit.fieldRadius=waistAtSample;
  if(objective?.f){
    const offset=add(objective.p,s.p,-1);
    ray.imaging={focus:dot(offset,s.n)-objective.f,
      center:[dot(offset,s.x),dot(offset,s.z)],uv:hit.uv,waist:waistAtSample,
      na:objective.radius/objective.f,wide:!!ray.extended};
  }
  signal(signals,s.id,ray,{uv:hit.uv,w1:waistAtSample});
  // Synthetic uniform substrate and a Gaussian emissive domain on the
  // moving sample. Integrate the excitation intensity against that domain.
  const patch2=(s.patch??.004)**2,total2=waistAtSample**2+patch2;
  const distance2=hit.uv[0]**2+hit.uv[1]**2;
  const overlap=patch2/total2*Math.exp(-2*distance2/total2);
  const emission=s.emission??720;
  // Only the higher-energy portion of the pump band can excite PL.
  const pump={...ray};filter(pump,{max:emission-1e-6});
  const plPower=pump.power*clamp(s.yield??.001)*overlap*pump.wavelength/emission;
  hit.overlap=overlap;
  const incident=signals[s.id];
  incident.emission=emission;
  incident.excitablePower=(incident.excitablePower||0)+pump.power;
  incident.emitted=(incident.emitted||0)+plPower;
  if(plPower>0){
    const weight=patch2/total2,spot=add(s.p,add(ray.p,s.p,-1),weight);
    const pl={...ray,p:spot,d:s.n,pl:true,broadband:false,extended:false,stokes:unpolarized,
      wavelength:emission,fwhm:s.fwhm??3,band:null,power:plPower};
    if(ray.imaging)pl.imaging={...ray.imaging,wide:false,
      uv:hit.uv.map(x=>x*weight),waist:waistAtSample*Math.sqrt(weight)};
    waist(pl,s.returnBeam??.001);
    queue.push(pl);
  }
  ray.power*=clamp(s.reflectance??.04);
  ray.reflected=true;
  turn(ray,reflect(ray.d,s.n),s.n);
  queue.push(ray);
}

// The settings map is keyed by optical site, q by MuJoCo joint. Pose
// columns x,n,z are local X,Y,Z expressed in the same world frame as p.
// The only links between planes are guided fiber connections and OPO
// conversion. Free-space branches find their next surface by intersection.
export function trace(spec,{sites:poses,poses:bodies={},q={},settings={}}){
  const components=Object.fromEntries(spec.components.map(c=>[c.id,c]));
  const sites=spec.sites.map(a=>{
    if(!poses[a.id])throw Error('Missing optical pose: '+a.id);
    const s={...components[a.comp],...a,...settings[a.id],...poses[a.id]};
    const wheel=s.kind==='nd_wheel'||s.kind==='spec_wheel';
    s.hub=wheel?34.8:s.kind==='chopper'?34:s.kind==='nd'?14:0;
    s.radius??=wheel?12.05:11;
    s.outer??=wheel||s.kind==='chopper'?52:s.kind==='nd'?26:s.radius+4;
    return s;
  });
  const lookup=Object.fromEntries(sites.map(s=>[s.id,s]));
  const boxes=frames(spec.blockers??[],bodies);
  const queue=sites.filter(s=>s.kind==='source'&&s.on!==false).map(s=>emit(s));
  const hits={},signals={},segments=[];
  let limited=false;
  // Bounded trace even when the user turns mirrors into a resonator.
  while(queue.length){
    const ray=queue.pop();
    if(!(ray.power>=1e-18))continue;
    if(++ray.hops>140||segments.length>1600){limited=true;continue;}
    const loc=nearest(sites,ray),a=ray.p,w0=width(ray);
    const blocked=obstruction(boxes,ray,loc?.t??75);
    const length=blocked?.length??loc?.t??75; // Short stub = escaping ray.
    const b=add(a,ray.d,length);
    ray.u+=length;ray.p=b;
    const seg={from:ray.from,to:blocked?null:loc?.s.id??null,a,b,source:ray.source,
      ...(ray.broadband&&{broadband:true,fwhm:ray.fwhm}),
      ...(ray.extended&&{extended:true}),
      ...(ray.convertedAt&&{convertedAt:ray.convertedAt}),
      parent:ray.parent??-1,
      power:ray.power,wavelength:ray.wavelength,stokes:ray.stokes,
      w0,w1:width(ray),pl:ray.pl,reflected:ray.reflected};
    ray.parent=segments.length;
    segments.push(seg);
    if(blocked){seg.blocked=blocked.comp;continue;}
    if(!loc)continue;
    const {s,cos,uv,offset}=loc,kind=s.kind;
    const hit={...seg,uv,accepted:0};
    (hits[s.id]??=[]).push(hit);
    if(kind==='card'){cardSignal(ray,loc,hit,signals);continue;}
    ray.from=s.id;
    const joint=(name,fallback=0)=>q[s.comp+'.'+(s.joint??name)]??fallback;
    const mirror=kind==='mirror'||kind==='flip_mirror'||kind==='grating';
    if(cos>=0&&(mirror||kind==='detector'||kind==='sample'||kind==='fiber_in'))continue;
    if(['dump','source','fiber_out'].includes(kind))continue;
    transmit(ray,s,hit,cos,joint);
    if(!(ray.power>0))continue;
    hit.accepted=ray.power;
    if(kind==='sample'){
      sample(ray,s,hit,signals,queue,lookup[seg.from]);
      continue;
    }
    if(kind==='detector'){
      const duv=ray.grating?spectrum(ray,s,hit):uv;
      hit.accepted=ray.power;
      signal(signals,s.id,ray,{...hit,uv:duv??uv});
      continue;
    }
    if(kind==='fiber_in'){
      const out=lookup[s.link];
      hit.coupling=out?.opo?1:fiberCoupling(ray,s,offset,hit.w1);
      hit.accepted=ray.power*=hit.coupling;
      signal(signals,s.id,ray,hit);
      if(out?.kind==='fiber_out'&&out.on!==false)queue.push(emit(out,ray));
      continue;
    }
    if(kind==='grating'){
      const angle=joint('grating'),t=angle*rad;
      const n=add(mul(s.n,Math.cos(t)),s.x,Math.sin(t));
      const {center,scale}=ruling(angle,s,Math.abs(dot(ray.d,n)));
      if(scale<=0)continue;
      hit.center=center;
      ray.grating={center,slope:(s.f??340)/scale};
      turn(ray,reflect(ray.d,n),n);
    }else if(mirror){
      turn(ray,reflect(ray.d,s.n),s.n);
      if(s.f)focus(ray,offset,s.f);
    }else if(kind==='bs'||kind==='flip_bs'){
      const back={...ray};
      if(s.pbs){
        plate(back,cross(ray.d,s.n),'polarizer');
        plate(ray,s.n,'polarizer');
      }else{
        const R=clamp(s.reflectance??.5);
        back.power*=R;ray.power*=1-R;
      }
      turn(back,reflect(back.d,s.n),s.n);
      queue.push(back);
    }else if(['lens','flip_lens','stage_lens'].includes(kind)){
      if(s.f)focus(ray,offset,s.f);
    }else if(['hwp','qwp','polarizer'].includes(kind)){
      plate(ray,s.x,s.plate??kind);
      hit.accepted=ray.power;
    }else if(kind==='gemini'){
      hit.delayFs=joint('delay')*(s.fsPerMm??30);
      const phase=2*pi*299.792458*hit.delayFs/ray.wavelength;
      const visibility=Math.exp(-.5*(phase*ray.fwhm/(fwhmSigma*ray.wavelength))**2);
      hit.accepted=ray.power*=.5*(1+visibility*Math.cos(phase));
    }
    queue.push(ray);
  }
  return {segments,hits,signals,limited};
}
