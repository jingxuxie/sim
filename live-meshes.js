import {BufferAttribute,BufferGeometry,StaticDrawUsage,Vector3} from 'three';

function eligible(o){
 const g=o.geometry,m=o.material;
 if(!o.isMesh||o.isSkinnedMesh||o.isInstancedMesh||!m||Array.isArray(m)||
    m.transparent||m.transmission||m.alphaTest||m.vertexColors||o.userData.physicsOverlay||
    o.userData.flex_path_m||o.name==='vacuum_line'||g.type!=='BufferGeometry'||
    g.groups.length||Object.keys(g.morphAttributes).length||
    g.drawRange.start||g.drawRange.count!==Infinity)return false;
 const p=g.attributes.position,n=g.attributes.normal,i=g.index;
 return !!(i&&i.count>=768&&i.count%3===0&&
   [p,n].every(a=>a?.isBufferAttribute&&a.itemSize===3&&a.array instanceof Float32Array)&&
   [p,n,i].every(a=>a.usage===StaticDrawUsage&&!a.version));
}

function variant(original,indices){
 const geometry=new BufferGeometry();
 geometry.attributes=original.attributes;
 geometry.boundingSphere=original.boundingSphere;
 geometry.boundingBox=original.boundingBox;
 return geometry.setIndex(new BufferAttribute(indices,1));
}

// Fast view only. Index buffers are generated from the *loaded* rigid meshes
// after the first draw. No proxy GLB download, new vertex data or pose copies.
export class LiveMeshes {
 constructor(model){
  this.model=model;
  this.entries=[];
  this.queue=[];
  this.center=new Vector3();
  this.swapped=[];
  this.worker=null;
  this.started=false;
 }

 start(){
  const groups=new Map();
  this.model.traverse(o=>{
   if(!eligible(o))return;
   const g=o.geometry;
   if(!groups.has(g))groups.set(g,{g,objects:[],levels:[]});
   groups.get(g).objects.push(o);
  });
  this.queue=[...groups.values()].sort((a,b)=>a.g.index.count-b.g.index.count);
  if(!this.queue.length||typeof Worker==='undefined'){this.stop();return;}
  try{
   this.worker=new Worker(new URL('./live-mesh-worker.js?v=live2',import.meta.url),{type:'module'});
   this.worker.onerror=()=>this.stop();
   this.next();
  }catch{this.stop();}
 }

 next(){
  if(!this.queue.length){this.stop();return;}
  // Only one small batch in flight. Transfer snapshots: GLTF accessors can
  // point into a large shared array that Three and the path tracer still need.
  const batch=[],data=[],buffers=[];
  let bytes=0;
  do{
   const item=this.queue.pop(),{g}=item;
   const {position,normal}=g.attributes,index=g.index;
   batch.push(item);
   const copy={};
   for(const [key,attr] of Object.entries({position,normal,index})){
    copy[key]=attr.array.slice();
    buffers.push(copy[key].buffer);
    bytes+=copy[key].byteLength;
   }
   Object.assign(item,{position,normal,index});
   data.push(copy);
  }while(this.queue.length&&bytes<512*1024&&batch.length<64);
  this.worker.onmessage=({data})=>{
   if(!this.worker)return;
   if(!data){this.stop();return;}
   for(let i=0;i<batch.length;i++){
    const item=batch[i];
    if(!data[i].length)continue;
    if(!item.g.boundingSphere)item.g.computeBoundingSphere();
    const shell=!item.g.attributes.uv&&item.g.boundingSphere.radius>.065;
    for(const {indices,error,tolerance} of data[i]){
     // Quadrics measure appearance, not maximum surface distance. Inflate
     // the estimate based on bidirectional surface tests on the raw and
     // packed assets. Large, curved arm shells need extra headroom.
     const margin=tolerance<=.00005?6.25:tolerance<=.00012||shell?4.5:3.35;
     item.levels.push({geometry:variant(item.g,indices),error:Math.max(error,tolerance*.2)*margin});
    }
    this.entries.push(item);
   }
   this.next();
  };
  this.worker.postMessage(data,buffers);
 }

 render(camera,height,draw){
  if(!this.started){
   this.started=true;
   this.timer=setTimeout(()=>this.start(),0);
  }
  if(!this.entries.length||!(height>0))return draw();
  camera.updateWorldMatrix(true,false);
  const projection=camera.projectionMatrix.elements;
  const focal=.5*height*Math.abs(projection[5]);
  const perspective=camera.isPerspectiveCamera;
  // Off-axis perspective magnifies depth error, especially on wide screens.
  const angle=perspective?Math.hypot(1,(1+Math.abs(projection[8]))/projection[0],
                                        (1+Math.abs(projection[9]))/projection[5]):1;
  const budget=.45/(focal*angle),center=this.center;
  try{
   for(const {g,objects,levels,index,position,normal} of this.entries){
    if(g.index!==index||g.attributes.position!==position||g.attributes.normal!==normal||
       index.version||position.version||normal.version)continue;
    for(const o of objects){
     if(!o.visible||o.geometry!==g)continue;
     const scale=o.matrixWorld.getMaxScaleOnAxis();
     let depth=1;
     if(perspective){
      center.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld)
        .applyMatrix4(camera.matrixWorldInverse);
      depth=-center.z-g.boundingSphere.radius*scale;
      // Keep the original parts in reach of a gripper / wrist inspection.
      if(depth<.65)continue;
     }
     for(let i=levels.length-1;i>=0;i--){
      if(levels[i].error*scale>depth*budget)continue;
      this.swapped.push(o,g);
      o.geometry=levels[i].geometry;
      break;
     }
    }
   }
   return draw();
  }finally{
   while(this.swapped.length){
    const g=this.swapped.pop();
    this.swapped.pop().geometry=g;
   }
  }
 }

 stop(){
  this.worker?.terminate();
  this.worker=null;
  this.queue.length=0;
 }

 dispose(){
  this.started=true;
  clearTimeout(this.timer);
  this.stop();
  for(const {levels} of this.entries)for(const {geometry} of levels){
   // Three's dispose event releases every attached GPU attribute. This VAO
   // owns its index only; the original VAO still owns all vertex buffers.
   geometry.attributes={};
   geometry.dispose();
  }
  this.entries.length=0;
  this.model=null;
 }
}
