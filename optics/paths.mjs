import * as T from 'three';
const v=(...x)=>new T.Vector3(...x);
const matches={forward:l=>!l.pl&&!l.reflected,pl:l=>l.pl,back:l=>l.reflected};
const category=l=>l.pl?2:l.reflected?1:3;

export function paths(segments,filter){
 const edges=new Map();
 for(const l of segments){
  if(l.power<1e-16||filter&&!(matches[filter]?matches[filter](l):l.source===filter))continue;
  const a=v(...l.a),b=v(...l.b),distance=a.distanceTo(b);
  if(distance<.02)continue;
  // Combine only coincident paths. Resolve both directions separately.
  const key=p=>p.toArray().map(x=>Math.round(x*20)).join(':');
  const from=key(a),to=key(b),index=[from,to].sort().join('|');
  const edge=edges.get(index)||[null,null],dir=from<=to?0:1;
  edges.set(index,edge);
  const other=edge[dir];
  if(other&&(category(other.l)>category(l)||category(other.l)===category(l)&&other.l.power>=l.power))continue;
  const color=new T.Color(l.pl?'#0289ff':l.reflected?'#00a9be':
    l.source.includes('wl')||l.source.includes('led')?'#ffad16':
    /green|ms[.]/.test(l.source)?'#18c24e':'#f73246');
  const q=new T.Quaternion().setFromUnitVectors(v(0,1,0),b.clone().sub(a).normalize());
  edge[dir]={l,a,b,color,distance,q};
 }
 const e=Array.from(edges.values(),pair=>pair.filter(Boolean).sort((a,b)=>category(b.l)-category(a.l)));
 const line=new T.InstancedMesh(new T.CylinderGeometry(1,1,1,8),new T.MeshBasicMaterial(),e.length);
 const arrow=new T.InstancedMesh(new T.ConeGeometry(1,1,8),new T.MeshBasicMaterial(),2*e.length);
 line.frustumCulled=arrow.frustumCulled=false;
 const mid=v(),scale=v(),m=new T.Matrix4();
 return {line,arrow,draw(camera,px){
   const invFocal=2/(px*camera.projectionMatrix.elements[5]);
   line.count=0;arrow.count=0;
   for(const pair of e){
    const {a,b,color,distance,q,l}=pair[0];
    mid.lerpVectors(a,b,.5);
    const mm=camera.position.distanceTo(mid)*invFocal;
    const radius=Math.max(.92*mm,Math.min(.70,l.w0,l.w1));
    line.setColorAt(line.count,color);
    line.setMatrixAt(line.count++,m.compose(mid,q,scale.set(radius,distance,radius)));
    if(distance/mm<17||distance<22)continue;
    const w=Math.min(distance*.10,Math.max(radius*2,mm*3.2));
    for(const ray of pair){
      arrow.setColorAt(arrow.count,ray.color);
      mid.lerpVectors(ray.a,ray.b,pair.length===1?.52:.65);
      arrow.setMatrixAt(arrow.count++,m.compose(mid,ray.q,scale.set(w,w*3.65,w)));
    }
   }
   for(const mesh of [line,arrow]){
    mesh.instanceMatrix.needsUpdate=true;
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
   }
 }};
}
