import {MeshoptSimplifier as simplify} from './vendor/meshoptimizer/meshopt_simplifier.module.js';

// Blender batches disconnected components (even individual marks on a dial)
// into a single material primitive. If a whole component collapses, *restore*
// its triangles. Weld coincident UV / normal splits for connectivity only,
// never in the indices passed to meshoptimizer or the renderer.
function components(position,indices){
 const count=position.length/3,parent=new Uint32Array(count);
 const bits=new Int32Array(position.buffer,position.byteOffset,position.length);
 const first=new Map();
 for(let i=0;i<count;i++){
  const j=3*i;
  let key=Math.imul(bits[j],0x9e3779b1)^Math.imul(bits[j+1],0x85ebca77)^bits[j+2];
  let other;
  while((other=first.get(key))!==undefined){
   const k=3*other;
   if(position[k]===position[j]&&position[k+1]===position[j+1]&&position[k+2]===position[j+2])break;
   key=(key+1)|0;
  }
  if(other===undefined)first.set(key,i);
  parent[i]=other??i;
 }
 function root(i){
  while(parent[i]!==i)i=parent[i]=parent[parent[i]];
  return i;
 }
 for(let i=0;i<indices.length;i+=3){
  const a=root(indices[i]);
  parent[root(indices[i+1])]=a;parent[root(indices[i+2])]=a;
 }
 for(let i=0;i<count;i++)parent[i]=root(i);
 return parent;
}

function restoreSmallParts(parent,original,reduced){
 const count=new Uint32Array(parent.length);
 for(let i=0;i<reduced.length;i+=3)count[parent[reduced[i]]]++;
 let out=0;
 for(let i=0;i<reduced.length;i+=3){
  if(count[parent[reduced[i]]]<4)continue;
  reduced[out++]=reduced[i];reduced[out++]=reduced[i+1];reduced[out++]=reduced[i+2];
 }
 let extra=0;
 for(let i=0;i<original.length;i+=3)if(count[parent[original[i]]]<4)extra+=3;
 if(!extra)return reduced;
 const result=new original.constructor(out+extra);
 result.set(reduced.subarray(0,out));
 for(let i=0;i<original.length;i+=3){
  if(count[parent[original[i]]]>=4)continue;
  result[out++]=original[i];result[out++]=original[i+1];result[out++]=original[i+2];
 }
 return result;
}

// Index-only LODs. Keep topological boundaries between materials locked and
// weight the exported normals to preserve bevels and moving specular highlights.
export function levels({index,position,normal}){
 const target=Math.floor(index.length/3*.14)*3;
 const wide=index instanceof Uint32Array?index:new Uint32Array(index);
 let parent=null,previous=index.length;
 const result=[];
 for(const tolerance of [.00005,.00012,.00022]){
  const [mesh,error]=simplify.simplifyWithAttributes(wide,position,3,normal,3,[.25,.25,.25],
      null,target,tolerance,['ErrorAbsolute','LockBorder']);
  if(!mesh.length||mesh.length>previous*.86)continue;
  parent??=components(position,index);
  const data=restoreSmallParts(parent,index,mesh);
  if(data.length>previous*.86)continue;
  const indices=data instanceof index.constructor?data:new index.constructor(data);
  result.push({indices,error,tolerance});
  previous=indices.length;
  if(previous<=target*1.15)break;
 }
 return result;
}

export const ready=simplify.ready;
if(typeof self!=='undefined'){
 self.onmessage=async ({data})=>{
  try{
   await ready;
   const batch=data.map(levels);
   self.postMessage(batch,batch.flat().map(({indices})=>indices.buffer));
  }catch{
   // Unsupported WebAssembly / out of memory: carry on with the originals.
   self.postMessage(null);
  }
 };
}
