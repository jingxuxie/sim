import * as T from 'three';
import {MeshoptSimplifier as simplify} from '../vendor/meshoptimizer/meshopt_simplifier.module.js';
await simplify.ready;

// A handful of instanced drawing templates. In the shader the box setback
// and ring bore are specified in mm per part, even for very thin components.
function chamfer(){
 const base=new T.BoxGeometry(1,1,1,3,3,3),p=base.attributes.position,n=base.attributes.normal;
 for(let i=0;i<p.count;i++){
  const v=new T.Vector3().fromBufferAttribute(p,i);
  const norm=v.clone().sub(v.clone().clampScalar(-.17,.17)).normalize();
  p.setXYZ(i,...v.toArray().map(a=>.5*Math.sign(a)));n.setXYZ(i,...norm.toArray());
 }
 return base;
}

function ring(n){
 const vertices=[],normals=[],index=[];
 for(const [a,b,norm] of [
  [[1,-.5],[1,.5],1],[[.5,.5],[.5,-.5],-1],
  [[1,.5],[.5,.5],2],[[.5,-.5],[1,-.5],-2]]){
  for(let i=0;i<=n;i++){
   const x=Math.cos(i*Math.PI*2/n),y=Math.sin(i*Math.PI*2/n),k=vertices.length/3;
   for(const [r,z] of [a,b]){
    vertices.push(r*x,r*y,z);
    normals.push(...(Math.abs(norm)>1?[0,0,norm/2]:[norm*x,norm*y,0]));
   }
   if(i<n)index.push(k,k+2,k+1,k+1,k+2,k+3);
  }
 }
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
 g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
 return g.setIndex(index);
}

export function shape(spec,index,coarse=false,contact=false){
 const [k,x,y,z,t]=spec.shapes[index];
 let key=k,dim=[1,1,1,0],make,formula=0;
 if(k==='box'){
  const r=coarse||contact?0:Math.min(t||0,.49*Math.min(x,y,z));
  dim=[x,y,z,r];
  if(r){key='bevel';formula=1;make=chamfer;}
  else make=()=>new T.BoxGeometry();
 }else if(k==='ring'||k==='cyl'){
  const n=(t||24)<=10?t:coarse===2?8:coarse?16:t>50?72:36;
  key+=n;
  if(k==='ring'){formula=2;dim=[x,x,z,y];make=()=>ring(n);}
  else{
   formula=3;dim=[x,x,y,contact?x:z??x];
   make=()=>new T.CylinderGeometry(1,1,1,n).rotateX(Math.PI/2);
  }
 }else if(k==='label'){
  dim=[y,z,1,0];make=()=>new T.PlaneGeometry();
 }else if(k==='mesh'){
  key+=index+(coarse&&!contact?'far':'');
  make=()=>{
   const g=new T.BufferGeometry();
   g.setAttribute('position',new T.Float32BufferAttribute(x.flat(),3));g.setIndex(y.flat());
   g.computeVertexNormals();
   if(coarse&&!contact&&simplify.supported){
    const [index]=simplify.simplify(new Uint32Array(g.index.array),g.attributes.position.array,3,
                             Math.max(18,Math.ceil(y.length*.12)*3),.009);
    if(index.length)g.setIndex(new T.BufferAttribute(index,1));
   }
   return g;
  };
 }else if(k==='cable'){
  key+=index;
  make=()=>new T.TubeGeometry(new T.CatmullRomCurve3(x.map(p=>new T.Vector3(...p))),x.length*8,y,z||10);
 }else throw Error('Unknown geometry: '+k);
 return {key,dim,make,formula};
}

export function matrix(p,q){
 return new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion(q[1],q[2],q[3],q[0])).setPosition(...p);
}
