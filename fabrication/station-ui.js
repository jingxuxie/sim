// Shared by the bench and the robot views. All measurements come from the solver.
export function stationRows(station) {
  const rows=[];
  if ('suction' in station) {
    const vacuum=station.suction ? (station.sealed ? 'Holding' : 'On · port open') : 'Off';
    rows.push(['Bay light', station.lamp?'On':'Off'],['Emergency stop',station.stop?'Latched':'Released'],
              ['Chuck vacuum',vacuum],['Gauge pressure',station.pressure.toFixed(1)+' kPa']);
  }
  if (station.scope) {
    rows.push(['Chamber',station.pump?'Pumping':station.pressure>101?'Vented':'Venting'],
              ['Absolute pressure',station.pressure.toFixed(1)+' kPa'],
              ['Axis offset',(1000*Math.hypot(station.scope.x,station.scope.y)).toFixed(3)+' mm'],
              ['Defocus',(1e6*station.scope.z).toFixed(1)+' µm']);
  }
  for (const [key,jet] of Object.entries(station.jets||{})) {
    const water=key==='water';
    rows.push([water?'DI water':'Nitrogen',jet.flow.toFixed(1)+(water?' mL/s':' L/min')+
               ' · '+jet.thrust.toFixed(2)+' N recoil']);
  }
  if (station.jets)rows.push(['Water dispensed',station.total_ml.toFixed(1)+' mL']);
  for(const [key,load] of Object.entries(station.switch_N)) {
    if(load>.05)rows.push([key.replace('_btn','').replace('_valve','')+' spring',load.toFixed(1)+' N']);
  }
  return rows;
}

// The focus atlas comes from MicroscopeCamera.capture_state(). Move and
// rotate the field with the measured objective and free wafer poses.
export function inspectionView(host,optics) {
  host.querySelector('.inspection')?.remove();
  if(!optics)return null;
  const canvas=document.createElement('canvas');
  const n=512;
  canvas.width=canvas.height=n;
  canvas.className='inspection';
  canvas.hidden=true;
  canvas.setAttribute('aria-label','XETCH microscope image');
  host.append(canvas);
  const ctx=canvas.getContext('2d'), atlas=new Image();
  let last, full=false;

  function draw(scope=last,expanded=full) {
    last=scope;
    full=expanded;
    const centered=scope?.open && Math.hypot(scope.x,scope.y)<=.05;
    canvas.hidden=!scope || (!full && !centered);
    if(canvas.hidden)return;
    canvas.classList.toggle('expanded',full);
    ctx.fillStyle='#101b24';
    ctx.fillRect(0,0,n,n);
    if(!centered || !atlas.naturalWidth) {
      ctx.textAlign='center';
      ctx.fillStyle='#ffffff';
      ctx.font='20px sans-serif';
      const status=!centered ? 'Open lid and align the microscope' :
                   atlas.complete ? 'Image unavailable' : 'Loading sample…';
      ctx.fillText(status,n/2,n/2);
      return;
    }
    const depths=optics.depths_um;
    const z=Math.min(Math.abs(scope.z)*1e6,depths.at(-1));
    const upper=depths.findIndex(d=>d>=z);
    const lower=Math.max(0,upper-1);
    const blend=upper ? (z-depths[lower])/(depths[upper]-depths[lower]) : 0;
    const c=Math.cos(scope.angle),s=Math.sin(scope.angle),scale=n/optics.field_m;
    ctx.fillStyle='rgb('+optics.background.join(',')+')';
    ctx.fillRect(0,0,n,n);
    ctx.save();
    ctx.translate(n/2+(c*scope.x+s*scope.y)*scale,n/2+(s*scope.x-c*scope.y)*scale);
    ctx.rotate(scope.angle-scope.sample_angle);
    const layer=i=>ctx.drawImage(atlas,(i%4)*n,Math.floor(i/4)*n,n,n,-n/2,-n/2,n,n);
    layer(lower);
    ctx.globalAlpha=blend;
    layer(upper);
    ctx.restore();
    ctx.fillStyle='rgba(14,21,29,.82)';
    ctx.fillRect(0,n-53,n,53);
    ctx.fillStyle='#fff';
    ctx.textAlign='left';
    ctx.font='21px sans-serif';
    ctx.fillText('5×  ·  Test pattern',15,n-20);
    ctx.fillText('500 µm',n-117,n-23);
    ctx.fillRect(n-117,n-15,.0005*scale,4);
  }
  atlas.onload=atlas.onerror=()=>draw();
  atlas.src=new URL('./assets/etcher_2/focus.png?v=20',import.meta.url).href;
  return {canvas,draw};
}
