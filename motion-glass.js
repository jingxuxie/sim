import * as THREE from 'three';

// In r160 even a single transmissive lens triggers a second full-size draw
// of every opaque object. The lab GLBs use zero-thickness, untextured glass:
// during motion we can tint the existing linear background and add the
// original dielectric highlights, without sampling a separate scene texture.
function isThinGlass(m){
 return m?.isMeshPhysicalMaterial&&m.transmission>0&&m.thickness===0&&
  !m.transmissionMap&&!m.thicknessMap&&!m.map&&m.metalness===0&&!m.transparent;
}

function approximate(source){
 const m=source.clone(),t=source.transmission;
 m.transmission=0;
 m.transparent=true;m.depthWrite=false;m.forceSinglePass=true;
 // Preserve both faces of thin shells, but draw each face only once.
 // Result = specular + (1-t)*diffuse + t*(1-F0)*tint*background.
 // In particular the AFM window filters light instead of painting it amber.
 const f0=((source.ior-1)/(source.ior+1))**2;
 m.color.multiplyScalar(1-t);
 m.blending=THREE.CustomBlending;
 m.blendSrc=THREE.OneFactor;m.blendDst=THREE.ConstantColorFactor;
 m.blendColor.copy(source.color).multiplyScalar(t*(1-f0));
 m.blendSrcAlpha=THREE.ZeroFactor;m.blendDstAlpha=THREE.OneFactor;
 return m;
}

export class MotionGlass {
 constructor(model){
  this.entries=[];this.copies=new Map();
  const replace=source=>{
   if(!isThinGlass(source))return source;
   if(!this.copies.has(source))this.copies.set(source,approximate(source));
   return this.copies.get(source);
  };
  model.traverse(object=>{
   if(!object.isMesh)return;
   const original=object.material,array=Array.isArray(original);
   if(!(array?original.some(isThinGlass):isThinGlass(original)))return;
   const motion=array?original.map(replace):replace(original);
   this.entries.push({object,original,motion});
  });
 }
 // Only wrap the synchronous draw into the linear motion target. Shadows,
 // reflections, still frames and the path tracer see the untouched materials.
 render(draw){
  const swapped=[];
  try{
   for(const entry of this.entries){
    if(entry.object.material!==entry.original)continue;
    entry.object.material=entry.motion;swapped.push(entry);
   }
   return draw();
  }finally{
   for(const entry of swapped)entry.object.material=entry.original;
  }
 }
 dispose(){
  for(const m of this.copies.values())m.dispose();
  this.copies.clear();this.entries.length=0;
 }
}
