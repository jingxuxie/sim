// Numerical outputs are independent of the DOM. The canvas helpers use
// the same measured signals as the native benchmark.
import {spectrumBins,peakBins} from './spectrum.mjs?v=7';
export {spectrumBins};
const pi=Math.PI;
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const bg='#152629',text='#dcebe6',muted='#9fb5b3',grid='#355052',mint='#6fe1bd',amber='#ffc677';
const signed=v=>(Math.abs(v)<.005?0:v).toFixed(2);
function surface(canvas,width,height,dpr=Math.min(globalThis.devicePixelRatio||1,2)){
  const w=Math.round(width*dpr),h=Math.round(height*dpr);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  const ctx=canvas.getContext('2d');
  ctx.setTransform(w/width,0,0,h/height,0,0);
  ctx.fillStyle=bg;ctx.fillRect(0,0,width,height);
  return ctx;
}
function label(ctx,value,x,y,color=text,align='left',size=13){
  ctx.font=size+'px system-ui, sans-serif';ctx.fillStyle=color;
  ctx.textAlign=align;ctx.fillText(value,x,y);
}
function line(ctx,x,y,a,b,color=grid,width=1){
  ctx.strokeStyle=color;ctx.lineWidth=width;
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke();
}
function dark(ctx,w,h){label(ctx,'No light at this port',w/2,h/2+5,muted,'center');}

export function drawPolarization(canvas,stokes){
  const w=320,h=114,ctx=surface(canvas,w,h);
  if(!stokes)return dark(ctx,w,h);
  const [,Q,U,V]=stokes;
  const dop=clamp(Math.hypot(Q,U,V));
  const angle=.5*Math.atan2(U,Q);
  const chi=dop>.00001?.5*Math.asin(clamp(V/dop,-1,1)):0;
  const circular=Math.abs(chi)>pi*.244,linear=Math.abs(chi)<.01;
  const title=dop<.005?'Unpolarized':circular?'Circular':linear?'Linear':'Elliptical';
  const X=61,Y=60,r=35;
  line(ctx,X-r-8,Y,X+r+8,Y);line(ctx,X,Y-r-6,X,Y+r+6);
  label(ctx,'V',X,14,muted,'center',11);label(ctx,'H',X+r+12,Y+4,muted,'left',11);
  if(dop>=.005){
    ctx.save();ctx.translate(X,Y);ctx.rotate(-angle);
    const b=r*Math.abs(Math.tan(chi));
    ctx.strokeStyle=mint;ctx.lineWidth=2;
    ctx.beginPath();ctx.ellipse(0,0,r,Math.max(b,.01),0,0,2*pi);ctx.stroke();
    // Rotation for Re(E exp(-iωt)), viewed in H,V. No handedness names
    // are needed to disambiguate camera and source viewpoints.
    if(b>5){
      const dir=chi>0?-1:1;
      line(ctx,-4*dir,-b-4,4*dir,-b,mint,2);
      line(ctx,-4*dir,-b+4,4*dir,-b,mint,2);
    }
    ctx.restore();
  }
  const orient=dop>=.005&&!circular?'  '+(angle*180/pi).toFixed(1)+'°':'';
  label(ctx,title+orient,135,29,text,'left',16);
  label(ctx,Math.round(dop*100)+'% polarized',135,52,muted);
  [Q,U,V].forEach((value,j)=>{
    const x=135+j*58;
    label(ctx,['S₁','S₂','S₃'][j],x,75,muted);
    label(ctx,signed(value),x,96,mint);
  });
}

function peakPlot(ctx,w,h,signal){
  const {from,to,pumped,net}=peakBins(signal);
  const min=Math.min(...net,0),max=Math.max(...net,...pumped,1);
  const x=f=>50+(w-62)*f,y=e=>34+(h-62)*(max-e)/(max-min);
  label(ctx,'e⁻ / bin',12,19,muted);
  label(ctx,'Net readout',w-113,19,text,'right');
  label(ctx,'Pumped PL',w-14,19,mint,'right');
  for(const e of [min,0,max*.5,max]){
    if((e<0||e===max*.5)&&Math.abs(y(e)-y(0))<18)continue;
    line(ctx,x(0),y(e),x(1),y(e),e===0?muted:grid);
    const value=Math.abs(e)<1e4?Math.round(e):e.toExponential(1);
    label(ctx,String(value),x(0)-5,y(e)+4,muted,'right',11);
  }
  for(const f of [0,.5,1]){
    const align=f===0?'left':f===1?'right':'center';
    label(ctx,(from+f*(to-from)).toFixed(to-from<1?2:1)+(f===1?' nm':''),x(f),h-8,muted,align,12);
  }
  for(const [data,color] of [[net,text],[pumped,mint]]){
    ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=data===pumped?1.8:1.4;
    for(let i=0;i<data.length;i++)ctx.lineTo(x((i+.5)/data.length),y(data[i]));
    ctx.stroke();
  }
}

export function drawSpectrum(canvas,signal,zoom=false){
  const w=320,h=168,ctx=surface(canvas,w,h);
  if(zoom&&signal?.spectrum?.plSNR)return peakPlot(ctx,w,h,signal);
  const bins=spectrumBins(signal);
  if(!bins)return dark(ctx,w,h);
  const {center,span,pl,other,observed}=bins;
  const x=f=>42+(w-54)*f,y=db=>30-(h-58)*clamp(db,-60,0)/60;
  label(ctx,'Relative dB',12,19,muted);
  label(ctx,'Readout',w-124,19,text,'right');
  label(ctx,'Source',w-59,19,amber,'right');label(ctx,'PL',w-14,19,mint,'right');
  for(const d of [0,-20,-40,-60]){
    line(ctx,x(0),y(d),x(1),y(d));
    label(ctx,String(d),x(0)-5,y(d)+4,muted,'right',11);
  }
  for(const f of [0,.5,1]){
    const align=f===0?'left':f===1?'right':'center';
    label(ctx,(center+(f-.5)*span).toFixed(1)+(f===1?' nm':''),x(f),h-8,muted,align,12);
  }
  const peak=Math.max(...observed,...pl,...other);
  for(const [data,color] of [[observed,'#dee4e7b0'],[other,amber],[pl,mint]]){
    ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=data===observed?1:1.6;
    let last=false;
    for(let j=0;j<data.length;j++){
      const db=10*Math.log10(Math.max(0,data[j])/peak),show=db>-60;
      ctx[last||show?'lineTo':'moveTo'](x((j+.5)/data.length),y(db));last=show;
    }
    ctx.stroke();
  }
}

// Cryostat specimen: a *synthetic* exfoliated flake. Make a reflectance
// pyramid once. Gaussian levels approximate a variable diffraction/defocus
// PSF without any image file or per-frame FFT. Specimen coordinates in µm.
const field=144,extent=224,N=512,substrate=.34;
let pyramid;
function specimen(){
  const values=new Float32Array(N*N).fill(substrate);
  const loc=x=>(x/extent+.5)*N;
  let seed=5611;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  function dab(x,y,r,v){
    const X=loc(x),Y=loc(y),R=N*r/extent;
    for(let j=Math.max(0,Math.floor(Y-R));j<Math.min(N,Y+R);j++){
      for(let i=Math.max(0,Math.floor(X-R));i<Math.min(N,X+R);i++){
        const d=((i-X)**2+(j-Y)**2)/(R*R);
        if(d<1)values[j*N+i]+=v*(1-d);
      }
    }
  }
  function stroke(points,v,r=.48){
    for(let k=1;k<points.length;k++){
      const [x,y]=points[k-1],dx=points[k][0]-x,dy=points[k][1]-y;
      const steps=Math.ceil(2*Math.hypot(dx,dy)/r);
      for(let i=0;i<steps;i++)dab(x+i*dx/steps,y+i*dy/steps,r,v/3);
    }
  }
  function layer(shape,v){
    const p=[...shape,shape[0]];
    for(let j=0;j<N;j++){
      const y=(j/N-.5)*extent,cuts=[];
      for(let k=1;k<p.length;k++){
        const a=p[k-1],b=p[k];
        if((a[1]>y)!==(b[1]>y))cuts.push(a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]));
      }
      cuts.sort((a,b)=>a-b);
      for(let k=1;k<cuts.length;k+=2){
        for(let i=Math.ceil(loc(cuts[k-1]));i<loc(cuts[k]);i++)
          values[j*N+i]+=v;
      }
    }
    stroke(p,-.075);
  }
  // Terraces of differing reflectance, creases and trapped bubbles.
  layer([[-40,18],[-21,32],[-10,30],[20,25],[36,10],[30,2],[37,-8],
    [34,-10],[36,-13],[-2,-29],[-14,-25],[-17,-26],[-28,-17]],.15);
  layer([[-34,22],[-14,27],[9,10],[26,-11],[24,-15],[-1,-17],[-20,-6]],-.24);
  layer([[-22,-3],[-20,-6],[-1,-17],[24,-15],[25,-13],[3,-12]],.10);
  layer([[4,9],[19,13],[22,14],[18,22],[10,27],[7,26]],.13);
  layer([[33,-19],[53,-35],[49,-38],[40,-35]],-.105);
  for(const path of [
    [[-33,17],[-17,13],[-15,11],[-2,8],[9,2],[22,-4],[28,-3]],
    [[7,3],[10,-4],[15,-8],[22,-10]],[[-10,10],[-13,1],[-14,-5]],
    [[-20,-13],[-7,-20],[2,-19]]]){
    stroke(path,.11,.65);stroke(path.map(([x,y])=>[x,y+.5]),-.12);
  }
  for(let i=0;i<210;i++){
    const size=i<150?extent*.95:29;
    const x=(rand()-.5)*size,y=(rand()-.5)*size,r=.5+1.2*rand()**3;
    dab(x,y,r*1.25,-.16);dab(x-.15,y+.2,r*.79,.31*rand());
  }
  for(let i=0;i<values.length;i++)values[i]+=.017*(rand()-.5);
  const levels=[values],tap=[1,3,3,1];
  for(let n=N;n>2;n/=2){
    const src=levels[levels.length-1],dst=new Float32Array(n*n/4);
    for(let j=0;j<n;j+=2)for(let i=0;i<n;i+=2){
      let sum=0;
      for(let dy=0;dy<4;dy++)for(let dx=0;dx<4;dx++)
        sum+=tap[dx]*tap[dy]*src[n*clamp(j+dy-1,0,n-1)+clamp(i+dx-1,0,n-1)];
      dst[(j*n+2*i)/4]=sum/64;
    }
    levels.push(dst);
  }
  return levels;
}
function level(l,u,v){
  const n=N>>l,tex=pyramid[l],x=clamp(u*n-.5,0,n-1.000001),y=clamp(v*n-.5,0,n-1.000001);
  const j=Math.floor(y),i=Math.floor(x),k=j*n+i,f=x-i,h=y-j;
  return (1-h)*(tex[k]+f*(tex[k+1]-tex[k]))+h*(tex[k+n]+f*(tex[k+n+1]-tex[k+n]));
}

// Monochrome 7.2 mm sensor through a nominal 50× relay. Sum irradiance
// from independent fields before applying the camera's display curve.
// The gain and specimen are illustrative, not a calibrated sensor response.
export function cameraImage(signal,traceResult,width=320,height=240){
  const data=new Uint8ClampedArray(width*height*4),pitch=field/width;
  let total=0,blur=0,center;
  const fields=[],spots=[];
  // A Gaussian separates in X and Y. Evaluate its exponential once per
  // column/row rather than per pixel while the optics are moving.
  const profile=(n,offset,v)=>Float32Array.from({length:n},(_,i)=>
    Math.exp(-.5*(pitch*(i+.5-n/2)-offset)**2/v));
  for(const l of signal?.lines||[]){
    const m=l.imaging;
    const na=m?.na??.5;
    const psf2=(.21*l.wavelength*.001/na)**2+
      (500*na*(m?.focus??0))**2+pitch*pitch/12;
    const w=m?m.waist:l.radius/50,v=psf2+(500*w)**2;
    const [x,y]=m?m.uv.map((u,k)=>1000*(u-m.center[k])):l.uv.map(u=>20*u);
    const beam={x:profile(width,x,v),y:profile(height,-y,v),peak:1.1e6*l.power/v};
    if(m?.wide&&l.reflected){
      fields.push(beam);
      total+=l.power;blur+=l.power*psf2;center=m.center;
      pyramid??=specimen();
    }else spots.push(beam);
  }
  // Wide fields share one objective; approximate their common blur with
  // the intensity-weighted variance. Beam offsets still add separately.
  const lod=total?clamp(.5*Math.log2((blur/total*(N/extent)**2+.25)/(.25+1/6)),0,pyramid.length-1):0;
  const low=Math.floor(lod),high=Math.ceil(lod),mix=lod-low;
  let seed=27;
  for(let j=0,k=0;j<height;j++)for(let i=0;i<width;i++,k+=4){
    const x=pitch*(i+.5-width/2),y=pitch*(height/2-j-.5);
    let L=0;
    if(total){
      const u=(x+center[0]*1000)/extent+.5,v=(y+center[1]*1000)/extent+.5;
      const R=u>=0&&u<=1&&v>=0&&v<=1?(1-mix)*level(low,u,v)+mix*level(high,u,v):substrate;
      for(const beam of fields)L+=beam.peak*beam.x[i]*beam.y[j];
      L*=Math.max(R,0)/substrate;
    }
    for(const spot of spots)L+=spot.peak*spot.x[i]*spot.y[j];
    L*=Math.max(.2,1-.7*(x*x+y*y)/(field*field));
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const value=255*Math.sqrt(L/(1+L))+(seed/4294967296-.5)*5;
    data[k]=data[k+1]=data[k+2]=value;data[k+3]=255;
  }
  return {data,width,height,field};
}
export function drawCamera(canvas,signal,traceResult){
  const w=320,h=240,ctx=surface(canvas,w,h,1.25);
  if(!(signal?.power>0))return dark(ctx,w,h);
  const frame=cameraImage(signal,traceResult,canvas.width,canvas.height);
  ctx.putImageData(new ImageData(frame.data,frame.width,frame.height),0,0);
  ctx.fillStyle='#132326bf';ctx.fillRect(8,h-29,109,23);ctx.fillRect(w-98,h-29,90,23);
  line(ctx,15,h-17,15+20*w/field,h-17,text,2);
  label(ctx,'20 µm',66,h-13);
  label(ctx,'Simulated',w-53,h-13,text,'center');
}
