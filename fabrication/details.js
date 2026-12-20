import * as T from 'three';

// Local GLB axes are (x,z,-y), both with and without a transformed parent.
const V=(...v)=>new T.Vector3(...v);
function jacket(root, spec) {
  const frames=spec.links.map(n=>root.getObjectByName(n));
  let paint;
  frames.forEach((frame,i)=>{
    const segment=root.getObjectByName(spec.links[i]+'__'+spec.material);
    if(segment){segment.visible=false;paint=segment.material;}
  });
  const m=new T.Mesh(new T.BufferGeometry(), paint||new T.MeshStandardMaterial({color:0x202226}));
  m.name='Cable jacket';m.castShadow=m.receiveShadow=true;
  root.add(m);
  let old=[];
  return ()=>{
    const p=[];
    for(const [i,link] of frames.entries()){
      const point=f=>root.worldToLocal(link.localToWorld(V(0,0,f*spec.lengths_mm[i]*.001)));
      if(!i)p.push(point(0));
      p.push(point(.25),point(.75));
      if(i===frames.length-1)p.push(point(1));
    }
    if(old.length && p.every((v,i)=>v.distanceToSquared(old[i])<1e-11))return;
    old=p;
    // Clamped quadratic B-spline. Unlike an interpolating curve it stays
    // within the bends formed by adjacent capsule contacts in MuJoCo.
    const curve=new T.Curve();
    curve.getPoint=(t,out=V())=>{
      const x=t*(p.length-2),i=Math.min(Math.floor(x),p.length-3),u=x-i;
      const l=(1-u)**2*(i?.5:1),r=u*u*(i===p.length-3?1:.5);
      return out.copy(p[i]).multiplyScalar(l).addScaledVector(p[i+1],1-l-r).addScaledVector(p[i+2],r);
    };
    m.geometry.dispose();m.geometry=new T.TubeGeometry(curve,6*frames.length,spec.radius_mm*.001,14);
  };
}

function dent(root,name){
  const pad=root.getObjectByName(name), bottle=root.getObjectByName(name.split('_pad_')[0]);
  const mesh=pad.children.find(o=>o.isMesh);
  const geo=mesh.geometry=mesh.geometry.clone();
  geo.computeBoundingBox();
  const center=geo.boundingBox.getCenter(V()),half=geo.boundingBox.getSize(V()).multiplyScalar(.5);
  const a=geo.attributes.position;
  const start=[],weight=[];
  for(let i=0;i<a.count;i++){
    start.push(a.getZ(i));
    const u=(a.getX(i)-center.x)/half.x,v=(a.getY(i)-center.y)/half.y;
    weight.push(1-(1-u*u)**2*(1-v*v)**2);
  }
  const position=()=>bottle.worldToLocal(pad.getWorldPosition(V())).z;
  const rest=position();
  let last=0;
  return ()=>{
    const move=rest-position();
    if(Math.abs(move-last)<1e-6)return;
    last=move;
    for(let i=0;i<a.count;i++)a.setZ(i,start[i]+weight[i]*move);
    a.needsUpdate=true;geo.computeVertexNormals();geo.computeBoundingSphere();
  };
}

function interfaceMaterial(name,thickness){
  return new T.MeshPhysicalMaterial({name,color:0xffffff,roughness:.012,ior:1.333,transmission:1,thickness});
}

const lathe=profile=>new T.LatheGeometry(profile.map(([z,r])=>new T.Vector2(r,z)),80);
const wetRim=(z,r,h=.00068)=>[[z+h,r],[z+.54*h,r-.00024],
  [z+.18*h,r-.0009],[z,r-.0021],[z,0]];

function surface(parent,name,mat,geometry=new T.BufferGeometry()){
  const mesh=new T.Mesh(geometry,mat);
  mesh.name=name;mesh.visible=false;parent.add(mesh);
  return mesh;
}

// Integrate the fill in a cylinder to find the height of a world-horizontal
// surface. Then clip each wall and close the cut with a planar meniscus.
function fillGeometry(radius,lo,hi,normal,volume) {
  if(normal.y>.99999){
    const h=Math.min(hi-lo,volume/(Math.PI*radius**2)),a=Math.min(.00068,h*.35),top=lo+h;
    const R=z=>radius-.0045*Math.max(0,1-Math.sqrt(z/.003))**1.4;
    const skirt=[0,.00034,.00127,.003,.004].filter(z=>z<h).map(z=>[lo+z,R(z)]);
    return [lathe([[lo,0],...skirt,[top,R(h)],...wetRim(top,R(h+a),a)]),top];
  }
  const sides=96,bottom=[],top=[],rim=[],positions=[],normals=[];
  const radial=Math.hypot(normal.x,normal.z);
  const chord=Array.from({length:sides},(_,i)=>{
    const a=2*Math.PI*i/sides, x=radius*Math.cos(a),z=-radius*Math.sin(a);
    bottom.push(V(x,lo,z));top.push(V(x,hi,z));
    const u=(2*i+1)/sides-1;
    return [radius*u*radial,4*radius**2*Math.sqrt(1-u*u)/sides];
  });
  const floor=Math.min(normal.y*lo,normal.y*hi), depth=hi-lo;
  let low=floor-radius,high=floor+depth+radius;
  for(let i=0;i<24;i++){
    const h=(low+high)*.5;
    let v=0;
    for(const [x,da] of chord)v+=da*T.MathUtils.clamp((h-floor-x)/Math.max(1e-8,Math.abs(normal.y)),0,depth);
    if(v>volume)high=h;else low=h;
  }
  function face(list,n){
    for(let i=2;i<list.length;i++)for(const v of [list[0],list[i-1],list[i]]){
      positions.push(v.x,v.y,v.z);
      if(n) normals.push(n.x,n.y,n.z);else normals.push(v.x/radius,0,v.z/radius);
    }
  }
  function clip(list,n){
    const poly=[];
    let prev=list.at(-1),d=normal.dot(prev)-low;
    for(const v of list){
      const e=normal.dot(v)-low;
      if((e>0)!=(d>0)){
        const mid=prev.clone().lerp(v,d/(d-e));poly.push(mid);if(e>0)rim.push(mid);
      }
      if(e<=0)poly.push(v);
      prev=v;d=e;
    }
    face(poly,n);
  }
  for(let i=0;i<sides;i++){
    const j=(i+1)%sides;
    clip([bottom[i],bottom[j],top[j],top[i]]);
  }
  clip(bottom.reverse(),V(0,-1,0));clip(top,V(0,1,0));
  if(rim.length>2){
    const center=rim.reduce((sum,v)=>sum.add(v),V()).multiplyScalar(1/rim.length);
    const x=rim[0].clone().sub(center).normalize(),y=V().crossVectors(normal,x);
    for(const v of rim)v.theta=Math.atan2(v.dot(y)-center.dot(y),v.dot(x)-center.dot(x));
    face(rim.sort((p,q)=>p.theta-q.theta),normal);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  return [geo,low];
}

function vessel(root,spec,paint){
  const body=root.getObjectByName(spec.body),water=root.getObjectByName(spec.body+'__water');
  if(water)water.visible=false;
  const mesh=surface(body,spec.body+' fill',paint);
  return {spec,body,mesh,normal:V(),height:0,origin:V()};
}

function level(root,c,up,vol){
  const {spec,body,mesh,normal}=c;
  c.pose=new T.Matrix4().copy(root.matrixWorld).invert().multiply(body.matrixWorld);
  c.origin.setFromMatrixPosition(c.pose);
  const n=up.clone().transformDirection(c.pose.clone().invert());
  mesh.visible=vol>1e-10;
  if(!mesh.visible){c.vol=0;c.height=spec.inner_bottom_z_m;return;}
  if(vol===c.vol&&normal.distanceToSquared(n)<1e-9)return;
  c.vol=vol;normal.copy(n);
  mesh.geometry.dispose();
  [mesh.geometry,c.height]=fillGeometry(spec.inner_radius_m-.00010,spec.inner_bottom_z_m+.0001,spec.rim_z_m,n,vol);
}

// Concentrate rings at bends, then taper each cross-section as the falling
// water speeds up. Radius is in metres, relative widths are sampled per knot.
function jet(mesh,points,radius,width){
  const path=new T.CatmullRomCurve3(points);
  path.getPointAt=path.getPoint;path.getTangentAt=path.getTangent;
  mesh.geometry.dispose();
  const geo=mesh.geometry=new T.TubeGeometry(path,32,radius,16,false);
  const pos=geo.attributes.position,v=V();
  for(let i=0;i<=32;i++){
    const center=path.getPoint(i/32),u=(width.length-1)*i/32,s=Math.min(width.length-2,Math.floor(u));
    const scale=T.MathUtils.lerp(width[s],width[s+1],u-s);
    for(let j=i*17;j<(i+1)*17;j++){
      v.fromBufferAttribute(pos,j).lerp(center,1-scale);
      pos.setXYZ(j,v.x,v.y,v.z);
    }
  }
}

function pouring(root,meta,yUp){
  const up=yUp?V(0,1,0):V(0,0,1);
  const toRoot=([x,y,z])=>yUp?V(x,z,-y):V(x,y,z);
  const paint=interfaceMaterial('clearwater',.043);
  const stream=surface(root,'Outflow',interfaceMaterial('jetwater',.003));
  const fills=meta.liquid.containers.map(spec=>vessel(root,spec,paint));
  return liquid=>{
    for(const c of fills){
      level(root,c,up,liquid ? liquid.volumes_mL[c.spec.body]*1e-6 : c.spec.initial_volume_m3);
    }
    const f=liquid?.flow;stream.visible=!!f;
    if(!f)return;
    const src=fills.find(c=>c.spec.body===f.source) || fills[0];
    const dst=f.to&&fills.find(c=>c!==src);
    // Work in vessel space for the wet spout, then drop in the scene's
    // gravity direction. This also follows the lip between ejection ticks.
    const local=f.lip ? V(f.lip[0],f.lip[2],-f.lip[1]) :
      toRoot(f.from).applyMatrix4(src.pose.clone().invert());
    const lip=local.clone().applyMatrix4(src.pose);
    const radial=V(local.x,0,local.z).normalize();
    const start=radial.clone().multiplyScalar(src.spec.inner_radius_m-.002);
    const n=src.normal;
    start.y=n.y>.08 ? T.MathUtils.clamp((src.height-n.dot(start))/n.y-.001,
      local.y-.026,local.y-.001) : local.y-.012;
    start.applyMatrix4(src.pose);
    const outward=lip.clone().sub(src.origin).projectOnPlane(up).normalize();
    const z=dst ? dst.origin.dot(up)+dst.height : meta.deck_height_m;
    const h=Math.max(.001,lip.dot(up)-z),k=Math.min(1,h/.04);
    const edge=(x,y)=>lip.clone().addScaledVector(outward,x*k).addScaledVector(up,y);
    jet(stream,[start,edge(.002,.001),edge(.005,-.008*k),edge(.006,-.027*k),edge(.006,-h)],
      Math.sqrt(f.rate/(.42*Math.PI)),[1.35,1,.76,.64,.52]);
  };
}

function wellFill(radius,depth,vol){
  // The plate wells are spherical cuts. Invert the spherical cap volume
  // to get the level of one or several deposited drops in the bowl.
  const R=(radius*radius+depth*depth)/(2*depth);
  let lo=0,hi=depth;
  for(let i=0;i<20;i++){
    const h=(lo+hi)*.5;
    if(Math.PI*h*h*(R-h/3)<vol)lo=h;else hi=h;
  }
  const a=Math.min(lo*.24,.00026,depth-lo),base=-depth+.00004;
  const skirt=Array.from({length:12},(_,j)=>{
    const h=(lo+a)*(j/11)**2;
    return [base+h,Math.sqrt(h*(2*R-h))];
  });
  const r=skirt.at(-1)[1];
  return lathe([...skirt,[base+lo+.32*a,r*.76],[base+lo,r*.38],[base+lo,0]]);
}

function dispensing(root,spec,yUp){
  const up=yUp?V(0,1,0):V(0,0,1);
  const toRoot=([x,y,z])=>yUp?V(x,z,-y):V(x,y,z);
  const gravity=up.clone().multiplyScalar(-9.81);
  const drop=interfaceMaterial('dropwater',.004);
  const small=interfaceMaterial('jetwater',.002);
  const out=surface(root,'Wash jet',small);
  const b=spec.targets.find(t=>t.kind==='container');
  const cup=vessel(root,{body:b.name,inner_radius_m:b.radius_m,
    inner_bottom_z_m:b.inner_bottom_z_m??.0022,rim_z_m:b.rim_z_m??.095},interfaceMaterial('clearwater',.027));
  const wells=spec.targets.filter(t=>t.kind==='well').map(t=>{
    const mesh=surface(root,t.name+' deposit',small);
    mesh.quaternion.setFromUnitVectors(V(0,1,0),up);
    return {spec:t,vol:0,mesh};
  });
  // Normalized pendant shape, as in glassware.py. The narrow flat end
  // touches the orifice; on detachment surface tension rounds the drop.
  const pear=lathe([...Array.from({length:36},(_,i)=>{
    const t=Math.PI-(Math.PI-Math.acos(.85))*i/35,u=Math.cos(t);
    return [1.2*(u-.85),.91*Math.sin(t)*(1-.26*u)];
  }),[0,0]]);
  const sphere=new T.SphereGeometry(1,32,24);
  const marks=spec.markers.map((id,i)=>{
    root.getObjectByName(id).visible=false; // retain MuJoCo marker poses for telemetry
    const m=surface(root,'Drop '+(i+1),drop,sphere);
    m.quaternion.setFromUnitVectors(V(0,1,0),up);
    m.scale.setScalar(.002);
    return m;
  });
  const pipette=root.getObjectByName('dropper__water');
  const tube=surface(root.getObjectByName('dropper'),'Pipette load',small);
  let reservoir=-1;
  return (_,d)=>{
    if(!d)return;
    level(root,cup,up,d.received_mL[b.name]*1e-6);
    for(const w of wells){
      const name=w.spec.name,vol=d.received_mL[name];
      w.mesh.visible=vol>0;
      if(!vol)continue;
      w.mesh.position.copy(toRoot(d.mouths[name]));
      if(vol===w.vol)continue;
      w.vol=vol;
      w.mesh.geometry.dispose();
      w.mesh.geometry=wellFill(w.spec.radius_m,w.spec.depth_m??.004,vol*1e-6);
    }
    if(d.tools.dropper.reservoir_mL!==reservoir){
      reservoir=d.tools.dropper.reservoir_mL;
      pipette.visible=false;
      tube.visible=reservoir>0;
      // Height follows the 0.25 mL graduations on the 5 mm bore.
      const r=.002475,h=-.072+reservoir*1e-6/(Math.PI*.0025**2);
      tube.geometry.dispose();
      tube.geometry=lathe([[-.081,0],[-.081,.00087],[-.078,.00117],[-.072,r],[h,r],...wetRim(h,r,.00055)]);
    }
    for(const m of marks)m.visible=false;
    let slot=0;
    function bead(pos,vol,geometry){
      if(slot===marks.length)return;
      const m=marks[slot++];
      m.visible=true;m.geometry=geometry;
      m.position.copy(toRoot(pos));m.scale.setScalar(Math.cbrt(3*vol/(4*Math.PI)));
    }
    for(const [name,tool] of Object.entries(d.tools))if(tool.pendant_uL>0)
      bead(d.tips[name],tool.pendant_uL*1e-9,pear);
    const spray=[];
    for(let i=d.parcels.length-1;i>=0;i--){
      const p=d.parcels[i];
      if(p.kind==='stream' && (!spray.length || spray.at(-1).t0-p.t0<1.5*spec.update_interval_s))spray.push(p);
      else bead(p.p,p.vol,sphere);
    }
    out.visible=spray.length>=2;
    if(!out.visible){
      if(spray.length)bead(spray[0].p,spray[0].vol,sphere);
      return;
    }
    const pts=spray.map(p=>toRoot(p.p));
    const width=spray.map(p=>Math.sqrt(p.vol/(Math.PI*spec.update_interval_s*Math.max(.01,Math.hypot(...p.v)))));
    // The solver consumes a parcel at the mouth. Continue that same
    // ballistic arc to the surface (or wall) of the receiving glass.
    const p=pts.at(-1),v=toRoot(spray.at(-1).v),mouth=d.mouths[b.name];
    if(mouth && v.dot(up)<0){
      const opening=toRoot(mouth),delta=p.clone().sub(opening);
      if(delta.dot(up)>=0 && delta.dot(up)<-v.dot(up)*spec.update_interval_s+.0002 &&
        delta.projectOnPlane(up).length()<b.radius_m){
        const h=Math.max(0,p.dot(up)-cup.origin.dot(up)-cup.height);
        const fall=(v.dot(up)+Math.sqrt(v.dot(up)**2+19.62*h))/9.81;
        const w=width.at(-1);
        for(let j=1;j<=12;j++){
          const t=fall*j/12,q=p.clone().addScaledVector(v,t).addScaledVector(gravity,.5*t*t);
          if(q.clone().sub(opening).projectOnPlane(up).length()>b.radius_m)break;
          pts.push(q);
          width.push(w*Math.sqrt(v.length()/v.clone().addScaledVector(gravity,t).length()));
        }
      }
    }
    jet(out,pts,.001,width.map(r=>r*1000));
  };
}

function temperatureDisplays(root, plates) {
  const displays=plates.map(plate=>{
    const canvas=document.createElement('canvas');
    canvas.width=384;
    canvas.height=144;
    const ctx=canvas.getContext('2d');
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    const material=new T.MeshBasicMaterial({map});
    const screen=new T.Mesh(new T.PlaneGeometry(.072,.028),material);
    screen.position.set(-.007,.0065,-.008);
    screen.rotation.x=-Math.PI/2;
    root.getObjectByName('panel'+plate.number).add(screen);
    screen.geometry.addEventListener('dispose',()=>{ map.dispose(); material.dispose(); });
    return {ctx,map};
  });
  return (liquid,dispense,temperatures)=>{
    displays.forEach((display,i)=>{
      const value=Math.round(temperatures?.[i]??24);
      if(value===display.value)return;
      const {ctx,map}=display;
      ctx.fillStyle='#142534';
      ctx.fillRect(0,0,384,144);
      ctx.fillStyle='#bbecff';
      ctx.textAlign='center';
      ctx.font='bold 110px monospace';
      ctx.fillText(String(value),145,110);
      ctx.font='bold 50px sans-serif';
      ctx.fillText('°C',326,85);
      map.needsUpdate=true;
      display.value=value;
    });
  };
}

// A canvas plane replaces the printed rest value on the pressure display.
// Local GLB coordinates survive the bench and robot world-frame transforms.
function meter(base,position,width,height,front=false) {
  const canvas=document.createElement('canvas');
  canvas.height=144;
  canvas.width=Math.round(144*width/height);
  const ctx=canvas.getContext('2d'), map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  const material=new T.MeshBasicMaterial({map});
  const screen=new T.Mesh(new T.PlaneGeometry(width,height),material);
  screen.position.set(...position);
  if(!front)screen.rotation.x=-Math.PI/2;
  base.add(screen);
  screen.geometry.addEventListener('dispose',()=>{ map.dispose(); material.dispose(); });
  let last;
  return (value,active)=>{
    const key=value+active;
    if(last===key)return;
    last=key;
    ctx.fillStyle='#132331';
    ctx.fillRect(0,0,canvas.width,144);
    ctx.fillStyle=active?'#79ffaa':'#bbecff';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.font='bold 105px monospace';
    ctx.fillText(value,canvas.width/2,76,canvas.width*.91);
    map.needsUpdate=true;
  };
}

function indicator(root,key,radius) {
  const bulb=new T.Mesh(new T.CylinderGeometry(radius,radius,.0048,32),
                        new T.MeshBasicMaterial({color:0x80ffc0}));
  root.getObjectByName(key).add(bulb);
  return active=>bulb.material.color.set(active?0x76ff9c:0x173834);
}

function instrumentPanel(root,switches) {
  const base=root.getObjectByName('base');
  if(switches.vacuum_btn) {
    const gauge=meter(base,[.341,.89145,.419],.068,.034);
    const vacuum=indicator(root,'vacuum_lamp',.0056);
    const lamp=new T.PointLight(0xffedbb,.48,.89);
    lamp.position.set(0,1.34,.44);
    base.add(lamp);
    const bay=root.userData.bayLight={value:new T.Vector4()};
    return state=>{
      lamp.visible=state?.lamp??true;
      const p=lamp.getWorldPosition(V());
      bay.value.set(p.x,p.y,p.z,lamp.visible?1:-1);
      vacuum(state?.suction);
      gauge((state?.pressure||0).toFixed(1),state?.suction);
    };
  }
  if(switches.pump_btn) {
    const gauge=meter(base,[.280,1.0976,.099],.065,.029);
    const status=meter(base,[.475,1.508,-.1073],.346,.034,true);
    const pump=indicator(root,'pump_lamp',.005),vent=indicator(root,'vent_lamp',.005);
    return state=>{
      const pressure=state?.pressure??101.3;
      pump(state?.pump);
      vent(!state?.pump);
      gauge(pressure.toFixed(1),state?.pump);
      status(state?.pump?'PUMP  ·  '+pressure.toFixed(1)+' kPa':pressure<101?'VENTING':'VENTED  /  READY',!state?.pump);
    };
  }
}

function hoseAndJet(root,spec,yUp) {
  const water=spec.key==='water';
  const hose=surface(root,'Retractable '+spec.key+' line',
                     new T.MeshStandardMaterial({color:water?0x256580:0x172540,roughness:.37}));
  // A translucent plume makes the invisible nitrogen jet and its direction legible.
  const stream=surface(root,spec.key+' jet',new T.MeshBasicMaterial({
    color:water?0x75d6fb:0x94b5ff,opacity:water ? .82 : .22,transparent:true,depthWrite:false
  }));
  const local=([x,y,z])=>root.worldToLocal(yUp?V(x,z,-y):V(x,y,z));
  let old;
  return state=>{
    const line=state?.jets?.[spec.key];
    hose.visible=!!line;
    stream.visible=!!line?.points.length;
    if(!line)return;
    const end=local(line.hose);
    if(!old || end.distanceToSquared(old)>1e-10) {
      old=end;
      const [x,y,z]=line.anchor;
      const deck=z+.20, rise=line.hose[2]-deck;
      const points=[local(line.anchor)];
      if(rise>.012 || Math.hypot(x-line.hose[0],y-line.hose[1])>.036) {
        points.push(local([x,y,deck-.018]),local([x,y,deck+Math.min(.04,Math.max(.006,rise*.28))]));
      }
      points.push(end);
      hose.geometry.dispose();
      hose.geometry=new T.TubeGeometry(new T.CatmullRomCurve3(points),24,.005,12);
    }
    if(stream.visible) {
      const pts=line.points.map(local);
      const length=pts[0].distanceTo(pts.at(-1));
      if(length<1e-6){stream.visible=false;return;}
      jet(stream,pts,water ? .0016 : .001,water?[1,.94]:[1,1+length*75]);
    }
  };
}

export function bindDetails(root,meta,yUp=false){
  root.updateMatrixWorld(true);
  const updates=[];
  const panel=meta.switches && instrumentPanel(root,meta.switches);
  const lines=(meta.sprays||[]).map(spec=>hoseAndJet(root,spec,yUp));
  if(meta.plates)updates.push(temperatureDisplays(root,meta.plates));
  if(meta.visual_cable)updates.push(jacket(root,meta.visual_cable));
  if(meta.liquid)updates.push(pouring(root,meta,yUp));
  if(meta.dispense)updates.push(dispensing(root,meta.dispense,yUp));
  for(const tool of meta.dispense?.tools||[])for(const joint of tool.pads)updates.push(dent(root,joint.replace('_travel','')));
  const refresh=(liquid,dispense,temperatures,station)=>{
    panel?.(station);
    for(const line of lines)line(station);
    for(const update of updates)update(liquid,dispense,temperatures);
  };
  refresh();
  return refresh;
}
