import * as T from 'three';
import {LiveMeshes} from './live-meshes.js?v=live2';

// FP16 studio probe in world axes, Blender display lookup, then GGX-filtered
// reflections. All levels come from the same lighting as the diffuse fit.
export async function lighting(){
 const r=await fetch(new URL('./assets/lighting/live.bin?v=ggx1',import.meta.url));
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
uniform vec3 diffuse,emissive;
uniform float metalness,roughness,opacity,coat,glass,cutoff,grain2;
uniform highp sampler2DShadow keyDepth;
uniform highp sampler3D grade;
uniform samplerCube room;
uniform sampler2D mirrorMap;
uniform bool mirroring,mirrorReady;
uniform mat4 mirrorMatrix;
uniform float mirrorY;
uniform vec3 haze;
#if defined(MAT_CONTACT) || defined(MAT_REFLECTION)
uniform sampler2D matHeight;
uniform vec4 matUV;
#endif
#ifdef MAT_REFLECTION
uniform sampler2D matColor;
uniform float matTop;
#endif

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
 #ifdef MAT_REFLECTION
 // A near-vertical blade reflects the marked mat, not the studio floor.
 // Intersect a reflection cone with that plane, widening the footprint
 // with distance and the slope spread of the brushed steel.
 float path=max(0.,world.y-matTop)/max(.01,-direction.y);
 vec2 st=(world.xz+path*direction.xz-matUV.xy)*matUV.zw;
 float blur=clamp(path*sqrt(alpha2)*matUV.w,.007,.36);
 float edge=max(abs(st.x-.5),abs(st.y-.5));
 float cover=(1.-smoothstep(.5-blur,.5+blur,edge))*smoothstep(.01,.26,-direction.y);
 vec3 substrate=textureLod(matColor,st,log2(1200.*blur)).rgb*2.1;
 substrate*=1.-.74*textureLod(matHeight,st,1.8).g;
 reflection=mix(reflection,substrate,cover*(1.-.65*rou)/(1.+3.*blur));
 #endif
 float ambient=.79+.21*n.y;
 vec3 linear=emissive + diffuseColor.rgb*(1.-m)*(1.-glass)*max(.2,sky)*ambient*shade
           +reflection*fresnel*mix(shade,1.,.45);
 #ifdef MAT_CONTACT
 vec2 at=(world.xz-matUV.xy)*matUV.zw;
 // Wider penumbra under the raised, tapered tips than under the heel.
 float occ=.73*textureLod(matHeight,at,1.4).r+.51*textureLod(matHeight,at,3.4).g;
 linear*=1.-min(.84,occ)*smoothstep(.25,.85,n.y);
 #endif
 // Limit indirect glints before downsampling the small reflected image.
 if(mirroring){gl_FragColor=vec4(min(vec3(8.),linear),diffuseColor.a);return;}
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
 if(glass){
  m.opacity=.45;m.blending=T.CustomBlending;
  m.blendSrc=T.SrcAlphaFactor;m.blendDst=T.ConstantColorFactor;
  m.blendColor.copy(source.color).multiplyScalar(.96*glass);
  for(const c of ['r','g','b'])m.blendColor[c]=Math.sqrt(m.blendColor[c]);
  m.blendSrcAlpha=T.ZeroFactor;m.blendDstAlpha=T.OneFactor;
 }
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

// Look up from the mat to measure the underside of the moving leaves.
// Two filtered height bands share one tiny pass, only when the pose changes.
class MatContact {
 constructor(receiver,uniforms){
  this.receiver=receiver;
  const box=new T.Box3().setFromObject(receiver),{x:w,z:h}=box.getSize(new T.Vector3());
  this.target=new T.WebGLRenderTarget(512,Math.ceil(512*h/w),
    {generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
  const c=this.camera=new T.OrthographicCamera(-w/2,w/2,h/2,-h/2,0,.02);
  box.getCenter(c.position);c.position.y=box.max.y-.0001;
  c.up.set(0,0,1);c.lookAt(c.position.x,c.position.y+1,c.position.z);
  this.map=new T.ShaderMaterial({side:T.DoubleSide,
   vertexShader:'void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
   fragmentShader:`void main(){
    float gap=max(0.,20.*gl_FragCoord.z-.1);
    gl_FragColor=vec4(exp(-gap*1.6),exp(-gap*.36),0.,1.);
   }`});
  uniforms.matHeight={value:this.target.texture};
  uniforms.matColor={value:receiver.material.map};
  uniforms.matTop={value:box.max.y};
  uniforms.matUV={value:new T.Vector4(box.min.x,box.min.z,1/w,1/h)};
 }
 update(renderer,scene){
  const bg=scene.background,shown=this.receiver.visible;
  try{
   this.receiver.visible=false;scene.background=new T.Color(0);
   scene.overrideMaterial=this.map;
   renderer.setRenderTarget(this.target);renderer.render(scene,this.camera);
  }finally{scene.background=bg;this.receiver.visible=shown;}
 }
 dispose(){this.target.dispose();this.map.dispose();}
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
  this.uniforms={room:{value:room},grade:{value:grade},keyDepth:{value:this.depth.depthTexture},
    depthProjection:{value:new T.Matrix4().multiplyMatrices(this.key.projectionMatrix,this.key.matrixWorldInverse)},
    haze:{value:studio.scene.background.clone().convertLinearToSRGB()},
    mirroring:{value:false},mirrorReady:{value:false},mirrorY:{value:-.001},mirrorMap:{value:null},mirrorMatrix:{value:new T.Matrix4()}};
  const mat=model.getObjectByName('base__cutting_mat_blue');
  if(mat?.isMesh)this.matContact=new MatContact(mat,this.uniforms);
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
   if(!this.materials.has(m)){
     // Small polished leaves need the bench reflection even on a CPU.
     const fullProbe=this.matContact && m.name==='steel';
     const shader=liveMaterial(m,this.uniforms,scratch&&!fullProbe?average:null);
     if(this.matContact && m===mat.material)shader.defines.MAT_CONTACT=1;
     if(fullProbe&&mat.material.map)shader.defines.MAT_REFLECTION=1;
     this.materials.set(m,shader);
   }
   return this.materials.get(m);
  };
  const add=o=>{
   if(o.isMesh)this.entries.push({o,mat:Array.isArray(o.material)?o.material.map(copy):copy(o.material)});
  };
  model.traverse(add);add(studio.ground);
 }

 shadow(renderer,scene,revision){
  const hidden=[];
  scene.traverseVisible(o=>{
    if(o.userData.physicsOverlay||o.userData.rasterOnly||(o.isMesh&&!o.castShadow)){
      hidden.push(o);o.visible=false;
    }
  });
  const old=scene.overrideMaterial;
  try{
   scene.overrideMaterial=this.depthMaterial;
   renderer.setRenderTarget(this.depth);
   this.meshes.render(this.key,this.depth.height,()=>renderer.render(scene,this.key));
   this.matContact?.update(renderer,scene);
   this.lastShadow=performance.now();this.revision=revision;
  }finally{
   renderer.setRenderTarget(null);scene.overrideMaterial=old;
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
  const contact=this.studio.contact,visible=contact.visible,env=scene.environment;
  for(const e of this.entries){e.original=e.o.material;e.o.material=e.mat;}
  // No screen-space normal/depth prepass. Geometry moves invalidate shadows;
  // orbiting does not. A software device can skip the reflected geometry pass.
  try{
   contact.visible=false;scene.environment=null;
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
   scene.environment=env;contact.visible=visible;
   for(const e of this.entries)e.o.material=e.original;
  }
 }
 dispose(){
  this.matContact?.dispose();
  this.meshes.dispose();
  for(const m of this.materials.values())m.dispose();
  this.depth.dispose();this.depthMaterial.dispose();this.mirror.dispose();
 }
}
