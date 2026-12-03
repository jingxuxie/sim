// Shared by the optical solver, the virtual detector and the benchmark.
// Uncalibrated, vertically binned detector columns. Powers in mW, nm.
export const fwhmSigma=Math.sqrt(8*Math.log(2));
const columns=2048,exposure=10e-6,qe=.3,readNoise=3; // s, e-/photon, e- rms/column
export const photonRate=(power,nm)=>power*nm*(1e-12/(6.62607015e-34*299792458));
const electrons=(power,nm)=>photonRate(power,nm)*exposure*qe;

function erf(x){
  const a=Math.abs(x),t=1/(1+.3275911*a);
  return Math.sign(x)*(1-t*(.254829592+t*(-.284496736+t*(1.421413741+
    t*(-1.453152027+t*1.061405429))))*Math.exp(-a*a));
}
export const mass=(a,b)=>.5*(erf(b/Math.SQRT2)-erf(a/Math.SQRT2));
export const density=x=>Math.exp(-.5*x*x)/Math.sqrt(2*Math.PI);

// 1:1 slit image. A narrow slit clips the incident Gaussian; an open
// slit cannot broaden a spot already smaller than the opening.
export function slit(ray,x,sd,half){
  const a=(-half-x)/sd,b=(half-x)/sd,T=mass(a,b);
  ray.power*=T;
  if(T<=0)return;
  const mean=(density(a)-density(b))/T;
  const variance=1+(a*density(a)-b*density(b))/T-mean*mean;
  ray.slitReduction=sd*sd*Math.max(0,Math.min(1,1-variance));
}

export function lineAtSensor(ray,radius,slope,center,half){
  // Residual image blur survives slit clipping. Finite pixels sample
  // the image; approximate their rectangular response by its variance.
  const variance=Math.max(0,(radius/2)**2-(ray.slitReduction??0));
  const resolution=fwhmSigma*Math.sqrt(variance/slope**2+(2*half/columns)**2/12);
  const width=Math.hypot(ray.fwhm,resolution);
  const line={center,span:2*half,pixel:(ray.wavelength-center)/half,
              resolution,fwhmPixel:width/half};
  if(ray.led)line.led=true;
  // Preserve the actual continuum under a succession of top hats.
  // Replacing the tail of a white spectrum by a Gaussian at its mean
  // would put spurious light in bands rejected by the wheel.
  if(ray.band&&ray.fwhm>8*resolution&&ray.band.T<.999999){
    const {mu,sd,min,max}=ray.band;
    line.profile={mu:(mu-center)/half,sd:sd/half,
                  min:(min-center)/half,max:(max-center)/half};
  }
  return line;
}

// Integrate the fraction of a line in normalized detector coordinates
// (-1..1); a narrow feature must not vanish between display bins.
function integral(l){
  const {mu,sd,min,max}=l.profile||{mu:l.pixel,sd:l.fwhmPixel/fwhmSigma,min:-1,max:1};
  const T=mass((min-mu)/sd,(max-mu)/sd);
  return (a,b)=>{
    const lo=Math.max(a,min),hi=Math.min(b,max);
    return hi<=lo?0:mass((lo-mu)/sd,(hi-mu)/sd)/T;
  };
}
const target=l=>l.pl&&!l.led;
const strongest=lines=>lines.reduce((a,b)=>!a||b.power>a.power?b:a,null);

// Integrate one broadened FWHM around the strongest pumped PL line.
// If there is no pumped PL, report the dominant non-LED source instead.
// Background (including LED-induced PL) consumes the photon noise budget.
export function quality(lines){
  const peak=strongest(lines.filter(target))||strongest(lines.filter(l=>!l.led))||strongest(lines);
  const {center,span,resolution,pixel,fwhmPixel,wavelength}=peak;
  const lo=Math.max(-1,pixel-fwhmPixel/2),hi=Math.min(1,pixel+fwhmPixel/2);
  let wanted=0,background=0,ledPower=0;
  for(const l of lines){
    if(l.led)ledPower+=l.power;
    const e=electrons(l.power*integral(l)(lo,hi),wavelength);
    if(!l.led&&(target(peak)?target(l):l===peak))wanted+=e;
    else background+=e;
  }
  const noise=Math.sqrt(wanted+background+readNoise**2*Math.max(1,(hi-lo)*columns/2));
  const snr=wanted/noise;
  return {center,span,peak:wavelength,width:fwhmPixel*span/2,resolution,
          ledPower,wanted,background,noise,snr,plSNR:target(peak)?snr:0};
}

// One repeatable Gaussian approximation to shot + read noise. Do not
// change the underlying powers or add noise to the success criteria.
function shotNoise(nColumns){
  let seed=921;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)+.5)/4294967296;
  return total=>{
    const z=Math.cos(2*Math.PI*rand())*Math.sqrt(-2*Math.log(rand()));
    return z*Math.sqrt(total+readNoise**2*nColumns);
  };
}

export function spectrumBins(signal,n=384){
  const lines=signal?.lines?.filter(l=>Number.isFinite(l.pixel))||[];
  if(!lines.length)return null;
  const {center,span}=signal.spectrum||quality(lines);
  const pl=new Float64Array(n),other=new Float64Array(n),observed=new Float64Array(n);
  for(const l of lines){
    const area=integral(l),bins=l.pl?pl:other;
    for(let i=0;i<n;i++)bins[i]+=l.power*area(2*i/n-1,2*(i+1)/n-1);
  }
  const noise=shotNoise(columns/n);
  for(let i=0;i<n;i++){
    const gain=electrons(1,center+span*((i+.5)/n-.5));
    if(gain<=0)continue;
    const e=gain*(pl[i]+other[i]);
    observed[i]=(e+noise(e))/gain;
  }
  return {center,span,pl,other,observed};
}

// Linear view of a weak line. Subtract the expected background, *not*
// its noise. Bin nearby columns to make the residual easy to inspect.
export function peakBins(signal){
  const {peak,width,center,span}=signal.spectrum;
  const from=Math.max(center-span/2,peak-3*width),to=Math.min(center+span/2,peak+3*width);
  const pixels=columns*(to-from)/span,n=Math.max(1,Math.min(48,Math.round(pixels)));
  const x=i=>2*(from+(to-from)*i/n-center)/span,noise=shotNoise(pixels/n);
  const pumped=new Float64Array(n),net=new Float64Array(n);
  for(const line of signal.lines){
    if(!Number.isFinite(line.pixel))continue;
    const area=integral(line);
    for(let i=0;i<n;i++){
      const e=electrons(line.power*area(x(i),x(i+1)),peak);
      if(target(line))pumped[i]+=e;
      net[i]+=e;
    }
  }
  for(let i=0;i<n;i++)net[i]=pumped[i]+noise(net[i]);
  return {from,to,pumped,net};
}
