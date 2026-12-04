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

// Integrate the fill in a cylinder to find the height of a world-horizontal
// surface. Then clip each wall and close the cut with a planar meniscus.
function fillGeometry(radius,lo,hi,normal,volume) {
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

function pouring(root,meta,yUp){
  const up=yUp?V(0,1,0):V(0,0,1);
  const toRoot=([x,y,z])=>yUp?V(x,z,-y):V(x,y,z);
  const paint=new T.MeshPhysicalMaterial({name:'clearwater',color:0xd0e4ee,roughness:.025,ior:1.333,transparent:true,opacity:.12,depthWrite:false});
  const stream=new T.Mesh(new T.BufferGeometry(),paint);
  stream.name='Outflow';stream.visible=false;root.add(stream);
  const fills=meta.liquid.containers.map(spec=>{
    const body=root.getObjectByName(spec.body);
    const water=root.getObjectByName(spec.body+'__water');
    if(water)water.visible=false;
    const mesh=new T.Mesh(new T.BufferGeometry(),paint);
    mesh.name=spec.body+' fill';mesh.visible=false;body.add(mesh);
    return {spec,body,mesh,normal:V(),height:0,origin:V()};
  });
  return liquid=>{
    for(const c of fills){
      const {spec,body,mesh,normal}=c;
      const vol=liquid ? liquid.volumes_mL[spec.body]*1e-6 : spec.initial_volume_m3;
      const mat=new T.Matrix4().copy(root.matrixWorld).invert().multiply(body.matrixWorld);
      c.pose=mat;
      c.origin.setFromMatrixPosition(mat);
      const n=up.clone().transformDirection(mat.clone().invert());
      mesh.visible=vol>1e-10;
      if(!mesh.visible){c.vol=0;c.height=spec.inner_bottom_z_m;}
      if(!mesh.visible||vol===c.vol&&normal.distanceToSquared(n)<1e-9)continue;
      c.vol=vol;normal.copy(n);
      mesh.geometry.dispose();
      [mesh.geometry,c.height]=fillGeometry(spec.inner_radius_m-.00010,spec.inner_bottom_z_m+.0001,spec.rim_z_m,normal,vol);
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
    const path=new T.CatmullRomCurve3([start,edge(.002,.001),edge(.005,-.008*k),
      edge(.006,-.027*k),edge(.006,-h)]);
    // More rings at the bend than along the straight fall. Taper the
    // cross-section as the stream accelerates; area scales with flow rate.
    path.getPointAt=path.getPoint;path.getTangentAt=path.getTangent;
    const radius=Math.sqrt(f.rate/(.42*Math.PI)),width=[1.35,1,.76,.64,.52];
    stream.geometry.dispose();
    const geo=stream.geometry=new T.TubeGeometry(path,32,radius,16,false);
    const pos=geo.attributes.position,v=V();
    for(let i=0;i<=32;i++){
      const center=path.getPoint(i/32),s=Math.min(3,Math.floor(i/8));
      const scale=T.MathUtils.lerp(width[s],width[s+1],i/8-s);
      for(let j=i*17;j<(i+1)*17;j++){
        v.fromBufferAttribute(pos,j).lerp(center,1-scale);
        pos.setXYZ(j,v.x,v.y,v.z);
      }
    }
  };
}

export function bindDetails(root,meta,yUp=false){
  root.updateMatrixWorld(true);
  const updates=[];
  if(meta.visual_cable)updates.push(jacket(root,meta.visual_cable));
  if(meta.liquid)updates.push(pouring(root,meta,yUp));
  for(const tool of meta.dispense?.tools||[])for(const joint of tool.pads)updates.push(dent(root,joint.replace('_travel','')));
  const refresh=liquid=>{for(const update of updates)update(liquid);};
  refresh();
  return refresh;
}
