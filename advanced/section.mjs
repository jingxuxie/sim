// Exact section faces for the solid parts, including hollow and tapered
// cylinders. Project a quad for each intersected part, then test its local
// volume per pixel. This does not rely on winding rules between overlapping
// assemblies and works on moving MuJoCo bodies without rebuilding meshes.
import * as T from 'three';
const vertexShader=`
attribute vec4 dim;
attribute vec2 extent;
uniform vec4 cut;
flat varying vec4 s;
flat varying int kind;
varying vec3 p,rgb;
void main(){
 vec3 axis=abs(cut.xyz),c=instanceMatrix[3].xyz;
 c-=(dot(c,cut.xyz)-cut.w)*cut.xyz;
 vec3 world=c+extent.x*(position.x*axis.yzx+position.y*axis.zxy);
 p=(world-instanceMatrix[3].xyz)*mat3(instanceMatrix);
 s=dim;kind=int(extent.y);rgb=instanceColor;
 gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;
const fragmentShader=`
flat varying vec4 s;
flat varying int kind;
varying vec3 p,rgb;
void main(){
 float sd;
 if(kind<2){
   vec3 d=abs(p)-.5*s.xyz+s.w;
   sd=length(max(d,vec3(0)))+min(max(max(d.x,d.y),d.z),0.)-s.w;
 }else{
   float r=length(p.xy);
   float radial=kind==2?max(r-s.x,s.w-r):r-mix(s.x,s.w,p.z/s.z+.5);
   sd=max(radial,abs(p.z)-.5*s.z);
 }
 if(sd>0.)discard;
 float edge=1.-smoothstep(0.,max(.001,fwidth(sd)),abs(sd));
 float hatch=smoothstep(.72,1.,cos(.74*(gl_FragCoord.x-gl_FragCoord.y)));
 vec3 face=mix(vec3(.21,.31,.36),rgb,.53);
 gl_FragColor=vec4(face*(1.-.26*hatch-.44*edge),1.);
}`;

export class Faces{
 constructor(scene,batches,cut){
  this.cut=cut.value;
  this.parts=batches.filter(b=>b.mode===0).flatMap(b=>b.items.filter(i=>i.solid));
  const g=new T.PlaneGeometry(2,2);
  for(const [k,n] of [['dim',4],['extent',2]])
   g.setAttribute(k,new T.InstancedBufferAttribute(new Float32Array(n*this.parts.length),n));
  const material=new T.ShaderMaterial({vertexShader,fragmentShader,uniforms:{cut},side:T.DoubleSide});
  this.mesh=new T.InstancedMesh(g,material,this.parts.length);
  this.mesh.visible=this.mesh.frustumCulled=false;
  scene.add(this.mesh);
 }
 update(hidden){
  const mesh=this.mesh,c=this.cut;
  mesh.count=0;
  const axis=new T.Vector3(c.x,c.y,c.z);
  if(!axis.lengthSq()){mesh.visible=false;return;}
  const {dim,extent}=mesh.geometry.attributes;
  for(const i of this.parts){
   if(hidden.has(i.body)||Math.abs(i.bound.center.dot(axis)-c.w)>=i.bound.radius)continue;
   const j=mesh.count++;
   mesh.setMatrixAt(j,i.world);mesh.setColorAt(j,i.tint);
   dim.array.set(i.dim,4*j);
   extent.setXY(j,i.bound.radius,i.batch.paint.uniforms.formula.value);
  }
  mesh.visible=!!mesh.count;
  if(mesh.visible)
   dim.needsUpdate=extent.needsUpdate=mesh.instanceColor.needsUpdate=mesh.instanceMatrix.needsUpdate=true;
 }
}
