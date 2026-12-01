import * as THREE from 'three';
import {FullScreenQuad} from './vendor/three/Pass.js';

// Browser software rasterizers can take seconds per frame for the studio
// shader. During Fast-mode motion only, replace it with three broad highlights
// and a diffuse sky. Keep the model, color maps, transparency and pose.
function approximate(source,average){
 const opacity=source.opacity*(1-.78*(source.transmission||0));
 const transparent=source.transparent||opacity<1;
 const m=new THREE.MeshBasicMaterial({
  color:source.color,map:source.map,vertexColors:source.vertexColors,
  transparent,opacity,depthWrite:!transparent&&source.depthWrite,
  side:source.side,alphaTest:source.alphaTest,forceSinglePass:true,toneMapped:false
 });
 const metal=(source.metalness??0)*average(source.metalnessMap,2);
 const rough=(source.roughness??1)*average(source.roughnessMap,1);
 // The amber AFM window filters the view behind it. Convert its tint to
 // the approximate square-root display space of the motion target.
 if(source.transmission>.9&&!source.map&&!source.thickness){
  m.color.multiplyScalar(1-source.transmission);
  m.opacity=.52;m.blending=THREE.CustomBlending;
  m.blendSrc=THREE.SrcAlphaFactor;m.blendDst=THREE.ConstantColorFactor;
  m.blendColor.copy(source.color).multiplyScalar(.96*source.transmission);
  for(const c of ['r','g','b'])m.blendColor[c]=Math.sqrt(m.blendColor[c]);
  m.blendSrcAlpha=THREE.ZeroFactor;m.blendDstAlpha=THREE.OneFactor;
 }
 m.onBeforeCompile=shader=>{
  shader.uniforms.metal={value:metal};
  shader.uniforms.rough={value:rough};
  const vary='varying vec3 motionNormal,motionPosition;\n';
  shader.vertexShader=vary+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nmotionNormal=normalMatrix*normal;motionPosition=(modelMatrix*vec4(position,1.)).xyz;');
  shader.fragmentShader=vary+'uniform float metal,rough;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
   vec3 n=normalize(motionNormal)*(gl_FrontFacing?1.:-1.);
   n=n*mat3(viewMatrix);
   vec3 v=normalize(cameraPosition-motionPosition),refl=reflect(-v,n);
   float falloff=1./(1.+dot(motionPosition.xz,motionPosition.xz)*.8);
   float diffuse=.29+falloff*(.22*n.y+1.2*max(0.,dot(n,vec3(-.52,.735,.43)))+.38*max(0.,n.x));
   vec3 spec=clamp(vec3(dot(refl,vec3(-.70,.54,.466)),
     dot(refl,vec3(.17,.575,-.80)),dot(refl,vec3(.953,.29,.09))),0.,1.);
   spec*=spec;spec*=spec;spec*=spec;
   spec=mix(spec*spec*spec,spec,rough);
   float env=.075+.23*(1.-abs(refl.y))+.45*max(0.,refl.y-.6)
    +dot(spec,vec3(4.,3.,1.5))*(1.-.7*rough)*falloff;
   float rim=clamp(1.-dot(n,v),0.,1.);
   rim*=rim;rim*=rim;
   vec3 base=diffuseColor.rgb;
   vec3 f=mix(vec3(.035),base,metal);
   vec3 color=base*diffuse*(1.-metal)+env*mix(f,vec3(1.),rim*(1.-rough));
   outgoingLight=max(vec3(0.),1.06*sqrt(color/(.60+color))-.06);
   #include <opaque_fragment>`);
 };
 return m;
}

export class SoftwareMotion {
 constructor(model,ground){
  this.entries=[];this.materials=new Map();
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
  const ctx=canvas.getContext('2d',{willReadFrequently:true}),maps=new Map();
  const average=(map,index)=>{
   if(!map||!ctx)return 1;
   if(!maps.has(map.image)){
    ctx.drawImage(map.image,0,0,1,1);maps.set(map.image,ctx.getImageData(0,0,1,1).data);
   }
   return maps.get(map.image)[index]/255;
  };
  const copy=m=>{
   if(!this.materials.has(m))this.materials.set(m,approximate(m,average));
   return this.materials.get(m);
  };
  const add=o=>{
   if(!o.isMesh)return;
   const material=Array.isArray(o.material)?o.material.map(copy):copy(o.material);
   this.entries.push({o,material});
  };
  model.traverse(add);add(ground);
  this.target=new THREE.WebGLRenderTarget(1,1);
  this.quad=new FullScreenQuad(new THREE.ShaderMaterial({
   depthTest:false,depthWrite:false,toneMapped:false,
   uniforms:{image:{value:this.target.texture}},
   vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
   fragmentShader:'varying vec2 vUv;uniform sampler2D image;void main(){gl_FragColor=texture2D(image,vUv);}'
  }));
 }
 render(renderer,scene,camera){
  const {width,height}=renderer.domElement,scale=Math.min(1,Math.sqrt(210000/(width*height)));
  this.target.setSize(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));
  for(const e of this.entries){e.original=e.o.material;e.o.material=e.material;}
  try{
   renderer.setRenderTarget(this.target);
   renderer.render(scene,camera);
   renderer.setRenderTarget(null);
   this.quad.render(renderer);
  }finally{
   renderer.setRenderTarget(null);
   for(const e of this.entries)e.o.material=e.original;
  }
 }
 dispose(){
  for(const m of this.materials.values())m.dispose();
  this.entries=[];this.materials.clear();
  this.target.dispose();this.quad.material.dispose();this.quad.dispose();
 }
}
