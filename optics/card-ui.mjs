// A placement is a snapshot of a free-space path. Never attach a card
// to a retraced ray: the spot must move when a mirror is adjusted.
const $=id=>document.getElementById(id);
const key=gap=>gap.from+'>'+gap.to;
const bands=card=>card.bands.map(p=>p.join('–')).join(' and ')+' nm';
const channel=l=>l.pl?'pl':l.reflected?'back':'forward';

function matches(c,l){
  const spread=l.broadband?l.fwhm/2:0;
  return c.bands.some(([a,b])=>l.wavelength+spread>=a&&l.wavelength-spread<=b);
}
function gapOptions(card,spec,sites,segments){
  const mirrors=new Set(spec.joints.filter(j=>j.name==='tip'&&j.socket).map(j=>j.comp));
  const common={montana:'m1','atto-free':'rail','atto-fiber':'f2'}[spec.id],gaps=[];
  for(const l of segments){
    const from=sites[l.from],to=sites[l.to];
    if(!to||!from||from.comp===to.comp||to.kind==='card'||l.power<1e-16)continue;
    const length=Math.hypot(...l.a.map((v,i)=>l.b[i]-v));
    if(length<35)continue;
    // Prefer an open rail with a matching wavelength. Keep other locations
    // available, including the return path, with their own face direction.
    let steer;
    for(let r=l;r;r=segments[r.parent]){
      const comp=sites[r.from].comp;
      if(mirrors.has(comp)){steer=comp;break;}
      if(sites[r.from].kind==='fiber_out')break;
    }
    const score=100*matches(card,l)+20*(channel(l)==='forward')+10*(from.comp===common)
      +4*!!steer+Math.min(length,400)/200;
    gaps.push({gap:{from:l.from,to:l.to,a:l.a,b:l.b,steer},l,score});
  }
  return gaps.sort((a,b)=>b.score-a.score);
}

// Find the nearest projected guide, then recover the world-space fraction
// using the perspective depths of its endpoints.
function gapAt(view,options,event){
  const {camera}=view,r=view.renderer.domElement.getBoundingClientRect();
  const px=event.clientX-r.x,py=event.clientY-r.y;
  function project(p){
    const pos=camera.position.clone().fromArray(p).applyMatrix4(camera.matrixWorldInverse);
    const z=-pos.z;
    pos.applyMatrix4(camera.projectionMatrix);
    return [r.width*(1+pos.x)*.5,r.height*(1-pos.y)*.5,z];
  }
  let near=10,best;
  // A card in a shared path cuts off excitation. Prefer the incident
  // direction over its own return unless a return filter is selected.
  options.sort((a,b)=>Number(channel(b.l)==='forward')-Number(channel(a.l)==='forward'));
  for(const {gap,l} of options){
    const filter=view.beamSource;
    if(filter&&filter!==l.source&&filter!==channel(l))continue;
    const [x,y,z]=project(gap.a),[u,v,w]=project(gap.b);
    if(z<=camera.near||w<=camera.near)continue;
    const dx=u-x,dy=v-y,f=((px-x)*dx+(py-y)*dy)/(dx*dx+dy*dy);
    if(!(f>0&&f<1))continue;
    const dist=Math.hypot(x+f*dx-px,y+f*dy-py);
    if(dist<near){
      near=dist-.25;
      best={gap,fraction:f*z/((1-f)*w+f*z)};
    }
  }
  return best;
}

export function stopPicking(view){
  if(view)view.onPath=null;
  $('view').classList.remove('placing');
  $('pick-hint').hidden=true;
}

export function cardControls(el,card,{spec,sites,caption,state,reference,result,emit,frame,flag,getView}){
  const tool=card.id,held=state.cards?.[tool];
  const gaps=new Map();
  // The preset supplies targets even after an adjustment loses the beam.
  for(const {gap} of gapOptions(card,spec,sites,reference))
    if(!gaps.has(key(gap)))gaps.set(key(gap),gap);
  for(const {gap} of gapOptions(card,spec,sites,result.segments))
    if(!gaps.has(key(gap)))gaps.set(key(gap),gap);
  if(held)gaps.set(key(held.gap),held.gap);
  el.innerHTML=`
    <div class="control">
      <label for="card-gap">Beam location</label>
      <select id="card-gap"></select>
      <small id="card-bands"></small>
      <details id="placement">
        <summary>Position &amp; orientation</summary>
        <label>Along path (%) <input id="fraction" type="number" min="0" max="100" step="any"></label>
        <label>Shift right (mm) <input id="right" type="number" min="-100" max="100" step="any"></label>
        <label>Shift up (mm) <input id="up" type="number" min="-100" max="100" step="any"></label>
        <label>Rotate grip (°) <input id="roll" type="number" min="-360" max="360" step="any"></label>
      </details>
      <div class="row"><button id="place-card"></button><button id="pick-gap">Pick on path</button></div>
    </div>`;
  const menu=$('card-gap');
  for(const [id,gap] of gaps)menu.add(new Option(caption(gap.from)+' → '+caption(gap.to),id));
  if(held)menu.value=key(held.gap);
  $('fraction').value=held?Number((100*held.fraction).toFixed(3)):50;
  $('right').value=held?-held.uv[0]:0;
  $('up').value=held?-held.uv[1]:0;
  $('roll').value=held?.roll||0;
  $('card-bands').textContent='Sensitive to '+bands(card)+'. The card blocks the beam.';
  $('place-card').textContent=held?'Move card':'Place card';
  $('place-card').disabled=!gaps.size;
  const place=(gap,fraction)=>{
    stopPicking(getView());
    if(![...$('placement').querySelectorAll('input')].every(n=>n.reportValidity()))return;
    emit({card:{tool,gap,fraction,uv:[-$('right').value,-$('up').value],roll:+$('roll').value}});
  };
  $('place-card').onclick=()=>place(gaps.get(menu.value),+$('fraction').value/100);
  $('pick-gap').onclick=()=>{
    const view=getView();
    if(!view)return;
    frame('plan');flag('beam',true);
    $('pick-hint').hidden=false;
    $('pick-hint').firstChild.textContent='Click a path between optics to place '+tool.toUpperCase()+'.';
    $('stop-pick').onclick=()=>stopPicking(view);
    $('view').classList.add('placing');
    $('view').scrollIntoView({block:'nearest'});
    view.onPath=e=>{
      const options=gapOptions(card,spec,sites,view.result.segments);
      const hit=gapAt(view,options,e);
      if(hit)place(hit.gap,hit.fraction);
      else $('pick-hint').firstChild.textContent='Zoom in and click a longer, unobstructed path.';
    };
  };
}

const signed=x=>(Math.abs(x)<.005?'0.00':(x>0?'+':'')+x.toFixed(2));
export function cardStatus(signal,hits){
  if(signal)return 'x '+signed(signal.uv[0])+' · y '+signed(signal.uv[1])+' mm';
  if(hits?.some(h=>h.reason==='band'))return 'Out of band';
  if(hits?.some(h=>h.reason==='frame'))return 'Hit on grip or edge';
  if(hits?.some(h=>h.reason==='back'))return 'Hit on back';
  return 'No beam on card';
}

// Front view of the active strip, in mm. The central cross is a digital
// aiming reticle; the two low circular fiducials are printed on the card.
export function drawPad(canvas,card,hits=[]){
  const [w,h]=card.rectangle,scale=9;
  if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  }
  const g=canvas.getContext('2d');
  g.setTransform(scale,0,0,-scale,canvas.width/2,canvas.height/2);
  g.fillStyle=card.pad;g.fillRect(-w,-h,2*w,2*h);
  function cross(x,y,ink){
    g.strokeStyle=ink;g.lineWidth=.14;
    g.beginPath();g.arc(x,y,3.6,0,Math.PI*2);
    g.moveTo(x-5,y);g.lineTo(x+5,y);
    g.moveTo(x,y-5);g.lineTo(x,y+5);g.stroke();
  }
  for(const x of [w/2-6.5,6.5-w/2])cross(x,6.5-h/2,'#50393370');
  cross(0,0,'#3529239c');
  for(const hit of hits){
    if(!(hit.accepted>0))continue;
    const [x,y]=hit.uv,r=Math.max(.34,hit.w1)*1.7;
    const glow=g.createRadialGradient(x,y,0,x,y,r);
    glow.addColorStop(0,'white');glow.addColorStop(.28,'#fffcec');
    glow.addColorStop(.58,card.glow);glow.addColorStop(1,card.glow+'00');
    g.globalAlpha=Math.min(1,.22*Math.log1p(1e4*hit.accepted*hit.cos/Math.max(.001,hit.w1**2)));
    g.fillStyle=glow;g.fillRect(x-r,y-r,2*r,2*r);g.globalAlpha=1;
  }
}
