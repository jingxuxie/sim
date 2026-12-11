import * as T from 'three';
import {setupFloor} from './fab-light.js';
import {LiveMeshes} from '../../live-meshes.js?v=live2';

// FP16 studio probe in world axes, Blender display lookup, then GGX-filtered
// reflections. All levels come from the same lighting as the diffuse fit.
export async function lighting(){
 const r=await fetch(new URL('../../assets/lighting/live.bin?v=ggx1',import.meta.url));
 if(!r.ok)throw Error('Studio lighting could not load');
 const data=await r.arrayBuffer();
 let offset=0;
 const faces=edge=>Array.from({length:6},()=>{
   const rgba=new Uint16Array(data,offset,edge*edge*4);
   offset+=rgba.byteLength;
   return new T.DataTexture(rgba,edge,edge,T.RGBAFormat,T.HalfFloatType);
 });
 const room=new T.CubeTexture(faces(128));
 const colors=new Uint8Array(data,offset,32**3*4);
 offset+=colors.byteLength;
 const grade=new T.Data3DTexture(colors,32,32,32);
 grade.minFilter=grade.magFilter=T.LinearFilter;grade.needsUpdate=true;
 for(let edge=64;edge>=1;edge/=2)room.mipmaps.push({image:faces(edge)});
 room.type=T.HalfFloatType;room.generateMipmaps=false;
 room.minFilter=T.LinearMipmapLinearFilter;room.needsUpdate=true;
 return {room,grade};
}

const vertexShader=`
#include <color_pars_vertex>
#include <uv_pars_vertex>
varying vec3 world,worldNormal,shadowUV;
uniform mat4 depthProjection;
void main(){
 #include <uv_vertex>
 #include <color_vertex>
 world=(modelMatrix*vec4(position,1.)).xyz;
 worldNormal=(normalMatrix*normal)*mat3(viewMatrix);
 shadowUV=(depthProjection*vec4(world,1.)).xyz*.5+.5;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

const fragmentShader=`
#include <common>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <normalmap_pars_fragment>
varying vec3 world,worldNormal,shadowUV;
uniform vec3 diffuse,emissive; uniform vec4 bay;
uniform float metalness,roughness,opacity,coat,glass,cutoff,grain2;
uniform highp sampler2DShadow keyDepth;
uniform highp sampler3D grade;
uniform samplerCube room;
uniform sampler2D mirrorMap;
uniform bool mirroring,mirrorReady;
uniform mat4 mirrorMatrix;
uniform float mirrorY;
uniform vec3 haze;

void main(){
 vec4 diffuseColor=vec4(diffuse,opacity);
 #include <map_fragment>
 #include <color_fragment>
 #ifdef ALPHA_MASK
 if(diffuseColor.a<cutoff)discard;
 #endif
 #include <roughnessmap_fragment>
 #include <metalnessmap_fragment>
 vec3 n=normalize(worldNormal)*(gl_FrontFacing?1.:-1.);
 #ifdef USE_NORMALMAP_TANGENTSPACE
 vec3 g=texture2D(normalMap,vNormalMapUv).xyz*2.-1.;
 g.xy*=normalScale;
 n=normalize(getTangentFrame(world,n,vNormalMapUv)*g);
 #endif
 float shade=1.;
 if(all(greaterThan(shadowUV,vec3(0.)))&&all(lessThan(shadowUV,vec3(1.)))){
  // Hardware depth comparison and bilinear PCF; increase bias at grazing angles.
  float bias=.00065+.0018*(1.-abs(dot(n,vec3(-.48,.79,.37))));
  vec3 at=shadowUV-vec3(0.,0.,bias);
  float visibility=texture(keyDepth,at);
  #ifndef CPU
  vec2 a=vec2(.0008,.00035),b=vec2(-a.y,a.x);
  visibility=.2*(visibility+texture(keyDepth,at+vec3(a,0.))+texture(keyDepth,at-vec3(a,0.))
                  +texture(keyDepth,at+vec3(b,0.))+texture(keyDepth,at-vec3(b,0.)));
  #endif
  shade=.60+.40*visibility;
 }
 float sky=1.143-.226*n.x+1.108*n.y-.263*n.x*n.y-.571*n.x*n.z+.417*n.y*n.y-.015*(n.x*n.x-n.z*n.z);
 if(bay.w!=0. && abs(world.x-bay.x)<.51 && world.z<bay.z+.15 && abs(world.y-bay.y+.21)<.32){
  float inside=1.-smoothstep(.62,.86,distance(world,bay.xyz));
  sky*=1.+(bay.w>0. ? .48 : -.73)*inside;
 }
 vec3 toEye=cameraPosition-world,v=normalize(toEye);
 float m=metalnessFactor;
 float rou=clamp(roughnessFactor,.035,.96);
 float rim=1.-max(0.,dot(n,v)),rim2=rim*rim;
 vec3 f0=mix(vec3(.036+.038*coat),diffuseColor.rgb,m);
 vec3 fresnel=mix(f0,max(vec3(1.-rou),f0),rim2*rim2*rim);
 vec3 direction=reflect(-v,n);
 #ifdef CPU
 // On software rasterizers, trilinear cube and 3D texture reads are
 // particularly expensive. Keep the highlights of the three studio panels.
 vec3 h=clamp(vec3(dot(direction,vec3(-.48,.79,.37)),
        dot(direction,vec3(.61,.786,.10)),dot(direction,vec3(.196,.70,-.684))),0.,1.);
 h*=h;h*=h;h*=h;
 h=mix(h*h*h*h,h,rou*rou);
 vec3 reflection=vec3(.095+.48*abs(direction.y)+dot(h,vec3(7.,2.,4.))*(1.-.72*rou));
 #else
 // Approximate a brushed finish by the equal-area GGX lobe: alpha^2
 // is the product of the two glTF slope widths. Unlike box mipmaps,
 // these levels include distant softboxes in the tails of the lobe.
 float a=rou*rou, alpha2=a*mix(a,1.,grain2);
 float lod=clamp(.5*log2(1.e4*alpha2),0.,7.);
 vec3 reflection=textureLod(room,mix(direction,n,alpha2),lod).rgb;
 if(mirrorReady&&abs(world.y-mirrorY)<.0003&&n.y>.96){
   vec4 projected=mirrorMatrix*vec4(world,1.);
   vec2 uv=projected.xy/projected.w*.5+.5;
   if(projected.w>0.&&all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))){
    // The local image supplies the centre of the lobe. Rough surfaces
    // still gather some of the room light outside that footprint.
    float alpha=sqrt(alpha2);
    vec4 local=textureLod(mirrorMap,uv,6.5*sqrt(alpha))*(1.-alpha);
    reflection=local.rgb+reflection*(1.-local.a);
   }
 }
 #endif
 float ambient=.79+.21*n.y;
 vec3 linear=emissive + diffuseColor.rgb*(1.-m)*(1.-glass)*max(.2,sky)*ambient*shade
           +reflection*fresnel*mix(shade,1.,.45);
 // Limit indirect glints before downsampling the small reflected image.
 if(mirroring){gl_FragColor=vec4(min(vec3(8.),linear),diffuseColor.a);return;}
 if(glass>0.){
  diffuseColor.a=clamp(1.-glass+.91*rim2*rim2*rim+.20*dot(fresnel*reflection,vec3(.3333)),.08,.92);
  linear/=diffuseColor.a;
 }
 vec3 x=sqrt(max(vec3(0.),linear)/(linear+.45));
 #ifdef CPU
 vec3 rgb=max(vec3(0.),1.04*x-.072);
 #else
 vec3 rgb=texture(grade,x*(31./32.)+(.5/32.)).rgb;
 #endif
 rgb=mix(rgb,haze,smoothstep(6.5,17.,length(toEye)));
 gl_FragColor=vec4(rgb,diffuseColor.a);
}`;

function liveMaterial(source,uniforms,average){
 const glass=source.transmission||0;
 // Reuse Three's normal, vertex color and UV channels and all original maps.
 const m=new T.MeshStandardMaterial({
   color:source.color,map:source.map,vertexColors:source.vertexColors,
   metalness:source.metalness??0,roughness:source.roughness??1,normalMap:source.normalMap||null,
   metalnessMap:source.metalnessMap||null,roughnessMap:source.roughnessMap||null,
   transparent:source.transparent||glass>0,opacity:source.opacity,side:source.side,
   depthWrite:!glass&&source.depthWrite,toneMapped:false,forceSinglePass:true
 });
 if(source.alphaTest>0)m.defines.ALPHA_MASK=1;
 if(average){
   m.defines.CPU=1;
   m.metalness*=average(source.metalnessMap,2);
   m.roughness*=average(source.roughnessMap,1);
   m.roughnessMap=m.metalnessMap=m.normalMap=null;
   if(m.map)m.map.anisotropy=1;
 }
 if(source.normalScale)m.normalScale.copy(source.normalScale);
 if(source.emissive)m.emissive.copy(source.emissive).multiplyScalar(source.emissiveIntensity);
 m.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,uniforms,{coat:{value:source.clearcoat||0},glass:{value:glass},
     cutoff:{value:source.alphaTest||0},grain2:{value:(source.anisotropy||0)**2}});
   shader.vertexShader=vertexShader;shader.fragmentShader=fragmentShader;
 };
 return m;
}

// On a standalone station, spend the existing mirror pass on the actual
// metal work surface. Use the contact box in body coordinates so the
// bonder's reflection plane moves with its adjustable platform.
function workSurface(model,links){
 const decks=['Stainless working deck','Optical breadboard','Ground steel side platen'];
 for(const [name,link] of Object.entries(links||{})){
   const box=link.collisions?.find(g=>g.type==='box'&&decks.includes(g.name));
   const body=box&&model.getObjectByName(name);
   if(body)return {body,top:(box.pos_mm[2]+box.size_mm[2])*.001};
 }
}

// One beauty pass straight to the antialiased canvas, including the display
// transform. Camera motion never changes the shader or the drawing buffer.
export class LiveStudio {
 constructor(model,studio,bounds,{room,grade},software,links){
  this.model=model;this.studio=studio;this.software=software;
  this.canReflect=!software&&studio.renderer.extensions.has('EXT_color_buffer_float');
  if(this.canReflect&&!studio.table)this.deck=workSurface(model,links);
  this.meshes=new LiveMeshes(model);
  this.entries=[];this.materials=new Map();
  this.revision=-1;this.lastShadow=this.lastMirror=-Infinity;
  const n=software?768:1536;
  this.depth=new T.WebGLRenderTarget(n,n);
  this.depth.depthTexture=new T.DepthTexture(n,n,T.UnsignedIntType);
  Object.assign(this.depth.depthTexture,{compareFunction:T.LessEqualCompare,minFilter:T.LinearFilter,magFilter:T.LinearFilter});
  this.depthMaterial=new T.MeshDepthMaterial({side:T.DoubleSide,colorWrite:false});
  const sphere=bounds.getBoundingSphere(new T.Sphere()),r=sphere.radius*1.16;
  this.key=new T.OrthographicCamera(-r,r,r,-r,.01*r,4*r);
  this.key.position.set(-.48,.79,.37).multiplyScalar(2*r).add(sphere.center);
  this.key.lookAt(sphere.center);this.key.updateMatrixWorld();
  this.mirrorCamera=new T.PerspectiveCamera();
  this.mirror=new T.WebGLRenderTarget(384,384,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
  this.uniforms={bay:model.userData.bayLight||{value:new T.Vector4(0,0,0,0)},room:{value:room},grade:{value:grade},keyDepth:{value:this.depth.depthTexture},
    depthProjection:{value:new T.Matrix4().multiplyMatrices(this.key.projectionMatrix,this.key.matrixWorldInverse)},
    haze:{value:studio.scene.background.clone().convertLinearToSRGB()},
    mirroring:{value:false},mirrorReady:{value:false},mirrorY:{value:-.001},mirrorMap:{value:null},mirrorMatrix:{value:new T.Matrix4()}};
  const samples=new Map(),scratch=software&&document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  const average=(map,channel)=>{
   if(!map)return 1;
   if(!samples.has(map.image)){
     scratch.drawImage(map.image,0,0,1,1);
     samples.set(map.image,scratch.getImageData(0,0,1,1).data);
   }
   return samples.get(map.image)[channel]/255;
  };
  const copy=m=>{
   if(!this.materials.has(m))this.materials.set(m,liveMaterial(m,this.uniforms,scratch?average:null));
   return this.materials.get(m);
  };
  const add=o=>{
   if(o.isMesh)this.entries.push({o,mat:Array.isArray(o.material)?o.material.map(copy):copy(o.material)});
  };
  model.traverse(add);setupFloor(this,vertexShader);
 }

 shadow(renderer,scene,revision){
  const hidden=[];
  scene.traverseVisible(o=>{
    if(o.userData.physicsOverlay||o.userData.rasterOnly||(o.isMesh&&!o.castShadow)){
      hidden.push(o);o.visible=false;
    }
  });
  const old=scene.overrideMaterial, background=scene.background;
  scene.background=new T.Color(0);
  try{
   scene.overrideMaterial=this.depthMaterial;
   renderer.setRenderTarget(this.depth);
   this.meshes.render(this.key,this.depth.height,()=>renderer.render(scene,this.key));
   this.lastShadow=performance.now();this.revision=revision;
  }finally{
   renderer.setRenderTarget(null);scene.overrideMaterial=old;scene.background=background;
   for(const o of hidden)o.visible=true;
  }
 }

 // Capture a single plane. Gaps in the reflected scene keep the room light.
 capture(renderer,scene,camera){
  const u=this.uniforms,v=this.mirrorCamera;
  const y=u.mirrorY.value;
  u.mirrorReady.value=false;
  if(camera.position.y<=y)return;
  v.copy(camera,false);v.position.y=2*y-camera.position.y;
  const look=camera.getWorldDirection(new T.Vector3());look.y*=-1;
  v.up.copy(camera.up);v.up.y*=-1;v.lookAt(look.add(v.position));v.updateMatrixWorld();
  // Oblique near plane: clip the receiver and everything under it, even
  // when the deck and other hardware belong to the same merged mesh.
  const plane=new T.Plane(new T.Vector3(0,1,0),-y-.00001).applyMatrix4(v.matrixWorldInverse);
  const clip=new T.Vector4(...plane.normal.toArray(),plane.constant);
  const corner=new T.Vector4(Math.sign(clip.x),Math.sign(clip.y),1,1).applyMatrix4(v.projectionMatrixInverse);
  if(clip.dot(corner)<=0)return;
  clip.multiplyScalar(2/clip.dot(corner));
  const p=v.projectionMatrix.elements;
  p[2]=clip.x;p[6]=clip.y;p[10]=clip.z+1;p[14]=clip.w;
  u.mirrorMatrix.value.multiplyMatrices(v.projectionMatrix,v.matrixWorldInverse);
  const hidden=[],bg=scene.background,clear=renderer.getClearColor(new T.Color()),a=renderer.getClearAlpha();
  scene.traverseVisible(o=>{
    if(o===this.studio.ground||o===this.studio.table||o.userData.physicsOverlay||o.userData.rasterOnly){
      hidden.push(o);o.visible=false;
    }
  });
  u.mirroring.value=true;u.mirrorMap.value=null;u.mirrorReady.value=false;
  try{
   renderer.setClearColor(0,0);scene.background=null;
   renderer.setRenderTarget(this.mirror);
   this.meshes.render(v,this.mirror.height*Math.max(1,1/v.aspect),()=>renderer.render(scene,v));
   this.lastMirror=performance.now();
  }finally{
   renderer.setRenderTarget(null);scene.background=bg;renderer.setClearColor(clear,a);
   for(const o of hidden)o.visible=true;
   u.mirroring.value=false;u.mirrorMap.value=this.mirror.texture;u.mirrorReady.value=true;
  }
 }
 render(renderer,scene,camera,revision,moving,sensorTarget=null){
  const contact=this.studio.contact,visible=contact.visible,env=scene.environment,bg=scene.background;
  for(const e of this.entries){e.original=e.o.material;e.o.material=e.mat;}
  // No screen-space normal/depth prepass. Geometry moves invalidate shadows;
  // orbiting does not. A software device can skip the reflected geometry pass.
  try{
   contact.visible=false;scene.environment=null;scene.background=this.sweep;
   this.model.updateMatrixWorld();
   const now=performance.now();
   if(this.revision!==revision&&(!moving||now-this.lastShadow>80))this.shadow(renderer,scene,revision);
   // Track the receiver even on frames that reuse a recent reflection.
   if(this.deck)this.uniforms.mirrorY.value=this.deck.body.matrixWorld.elements[13]+this.deck.top;
   if(this.canReflect&&(!moving||now-this.lastMirror>85))
      this.capture(renderer,scene,camera);
   renderer.setRenderTarget(sensorTarget);
   // A registered camera pair needs the same full geometry in RGB and depth.
   if(sensorTarget)renderer.render(scene,camera);
   else this.meshes.render(camera,renderer.domElement.height,()=>renderer.render(scene,camera));
  }finally{
   scene.environment=env;scene.background=bg;contact.visible=visible;
   for(const e of this.entries)e.o.material=e.original;
  }
 }
 dispose(){
  this.meshes.dispose();
  for(const m of this.materials.values())m.dispose();
  this.depth.dispose();this.depthMaterial.dispose();this.mirror.dispose();
 }
}
