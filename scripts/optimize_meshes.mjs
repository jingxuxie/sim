// Run on the Pages staging directory, never on the source assets:
// node scripts/optimize_meshes.mjs "$RUNNER_TEMP/site"
// Vanilla meshoptimizer@0.25.0, MIT (vendor/meshoptimizer/LICENSE.md).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {MeshoptEncoder} from './vendor/meshopt_encoder.module.js';
import {MeshoptDecoder} from '../vendor/meshoptimizer/meshopt_decoder.module.js';

const EXT = 'EXT_meshopt_compression';
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const aligned = size => Math.ceil(size/4)*4;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Positions are in meters. At these grid spacings the maximum Euclidean
// position error is 0.83 µm, normal error 0.00022 and UV error 0.000022.
// This is a build-time setting for the display meshes only.
const bits = {POSITION:20, NORMAL:12, TEXCOORD_0:15, TEXCOORD_1:15};

function replace(file, bytes) {
  // Atomic replacement also leaves the originals untouched on hardlinked copies.
  assert(realpathSync(dirname(file))===dirname(file) && !file.startsWith(source+'/'));
  writeFileSync(file+'.tmp',bytes,{flag:'wx'});
  renameSync(file+'.tmp',file);
}

function unpack(glb) {
  assert(glb.toString('ascii',0,4)==='glTF' && glb.readUInt32LE(4)===2);
  assert(glb.readUInt32LE(8)===glb.length && glb.readUInt32LE(16)===JSON_CHUNK);
  const end=20+glb.readUInt32LE(12);
  assert(glb.readUInt32LE(end+4)===BIN_CHUNK && end+8+glb.readUInt32LE(end)===glb.length);
  return [JSON.parse(glb.toString('utf8',20,end)),glb.subarray(end+8)];
}

function pack(doc,bin) {
  const json=Buffer.from(JSON.stringify(doc));
  const size=aligned(json.length), glb=Buffer.alloc(28+size+aligned(bin.length));
  glb.write('glTF');
  glb.writeUInt32LE(2,4);
  glb.writeUInt32LE(glb.length,8);
  glb.writeUInt32LE(size,12);
  glb.writeUInt32LE(JSON_CHUNK,16);
  json.copy(glb,20);
  glb.fill(32,20+json.length,20+size);
  glb.writeUInt32LE(aligned(bin.length),20+size);
  glb.writeUInt32LE(BIN_CHUNK,24+size);
  bin.copy(glb,28+size);
  return glb;
}

function data(v,bin) {
  const start=v.byteOffset||0;
  assert(v.buffer===0 && start+v.byteLength<=bin.length);
  return bin.subarray(start,start+v.byteLength);
}

function sharedImages(files) {
  // Don't add another network request for tiny or instrument-specific maps.
  const maps=new Map();
  for (const file of files) {
    const [doc,bin]=unpack(readFileSync(file));
    for (const image of doc.images||[]) {
      if (image.bufferView===undefined) continue;
      const bytes=data(doc.bufferViews[image.bufferView],bin);
      const type={'image/png':'png','image/jpeg':'jpg'}[image.mimeType];
      if (!type || bytes.length<100000) continue;
      const hash=digest(bytes);
      if (!maps.has(hash)) maps.set(hash,{path:'assets/shared/'+hash+'.'+type,
                                         bytes:Buffer.from(bytes),files:new Set()});
      maps.get(hash).files.add(file);
    }
  }
  return new Map([...maps].filter(([,image])=>image.files.size>1));
}

function linkImages(doc,bin,file,urls) {
  const dropped=new Set();
  for (const image of doc.images||[]) {
    if (image.bufferView===undefined) continue;
    const bytes=data(doc.bufferViews[image.bufferView],bin);
    const shared=images.get(digest(bytes));
    if (!shared) continue;
    dropped.add(image.bufferView);
    delete image.bufferView;
    image.uri=relative(dirname(file),join(site,shared.path));
    urls.add(shared.path);
  }
  if (!dropped.size) return;
  const map=new Map();
  doc.bufferViews=doc.bufferViews.filter((v,i)=>{
    if (dropped.has(i)) return false;
    map.set(i,map.size);
    return true;
  });
  for (const item of [...doc.images,...doc.accessors]) {
    assert(!item.sparse);
    if (item.bufferView===undefined) continue;
    assert(map.has(item.bufferView));
    item.bufferView=map.get(item.bufferView);
  }
}

function streams(doc,bin) {
  // Encode complete, tightly packed accessors only. Image payloads and
  // unknown layouts remain byte-for-byte copies in the normal GLB buffer.
  const result=new Map();
  for (const a of doc.accessors) {
    const v=doc.bufferViews[a.bufferView];
    if (!v || a.sparse || a.byteOffset || v.byteStride || v.extensions) continue;
    const index=v.target===34963;
    const stride=index ? ({5123:2,5125:4})[a.componentType] :
                        a.componentType===5126 && ({VEC2:8,VEC3:12,VEC4:16})[a.type];
    if (stride && a.count*stride===v.byteLength && v.byteLength>=256)
      result.set(v,{a,bytes:data(v,bin),uses:0,
                    params:{count:a.count,byteStride:stride,mode:index?'INDICES':'ATTRIBUTES'}});
  }
  return result;
}

function typed(bytes,ctor) {
  return new ctor(bytes.buffer,bytes.byteOffset,bytes.byteLength/ctor.BYTES_PER_ELEMENT);
}
function indices(bytes,size) {
  return typed(bytes,size===2?Uint16Array:Uint32Array);
}

// The fine engravings and some CAD bevels are thinner than the position
// grid. Keep original positions when rounding would flatten or flip a face.
function keepsFaces(x,y,ix) {
  function normal(v,a,b,c,n) {
    const bx=v[b]-v[a], by=v[b+1]-v[a+1], bz=v[b+2]-v[a+2];
    const cx=v[c]-v[a], cy=v[c+1]-v[a+1], cz=v[c+2]-v[a+2];
    n[0]=by*cz-bz*cy;
    n[1]=bz*cx-bx*cz;
    n[2]=bx*cy-by*cx;
  }
  const n=[0,0,0],m=[0,0,0];
  for (let i=0;i<ix.length;i+=3) {
    const a=ix[i]*3,b=ix[i+1]*3,c=ix[i+2]*3;
    normal(x,a,b,c,n);
    normal(y,a,b,c,m);
    if (n[0]*m[0]+n[1]*m[1]+n[2]*m[2]<=0 &&
        (n[0]||n[1]||n[2]||m[0]||m[1]||m[2])) return false;
  }
  return true;
}

function prepare(doc,layout) {
  if (lossless) return;
  // Narrowed lettering on front panels only *contracts* local position
  // error. Preserve the authored scale and reject amplifying transforms.
  assert(!doc.skins && !doc.animations &&
         !doc.nodes.some(n=>n.matrix||n.scale?.some(s=>s<=0||s>1)));
  const stream=id=>layout.get(doc.bufferViews[doc.accessors[id]?.bufferView]);
  const primitives=doc.meshes.flatMap(m=>m.primitives);
  for (const p of primitives) {
    assert(!p.targets);
    for (const [name,id] of Object.entries({...p.attributes,indices:p.indices})) {
      const attr=stream(id);
      if (!attr) continue;
      if (attr.uses) assert(attr.name===name);
      attr.uses++;
      attr.name=name;
    }
  }
  for (const p of primitives) {
    const index=stream(p.indices), pos=stream(p.attributes.POSITION);
    if ((p.mode??4)!==4 || !index) continue;
    const ix=indices(index.bytes,index.params.byteStride);
    if (pos?.uses===1) pos.indices=ix;
    if (index.uses!==1) continue;
    index.params.mode='TRIANGLES';
    // Improve the vertex cache order only on fully independent opaque meshes.
    const attrs=Object.values(p.attributes).map(stream);
    if (attrs.some(a=>a?.uses!==1) || doc.materials[p.material]?.alphaMode==='BLEND') continue;
    const order=Uint32Array.from(ix);
    const [map,count]=MeshoptEncoder.reorderMesh(order,true,true);
    if (attrs.some(s=>s.a.count!==count)) continue;
    ix.set(order);
    for (const {bytes} of attrs) {
      const words=typed(bytes,Uint32Array), original=words.slice(), stride=words.length/count;
      for (let i=0;i<count;i++)
        for (let j=0;j<stride;j++)
          words[stride*map[i]+j]=original[stride*i+j];
    }
  }
}

function filtered(stream) {
  // A signed 24-bit integer times 2^-precision is decoded straight back to
  // Float32 by meshopt's EXPONENTIAL filter, with no GLTF node transforms.
  const {name,bytes,a,params}=stream;
  const precision=bits[name];
  if (!precision || (name==='POSITION' && !stream.indices)) return bytes;
  const prev=typed(bytes,Float32Array),next=new Float32Array(prev.length);
  const encoded=Buffer.alloc(bytes.length),words=typed(encoded,Uint32Array);
  const scale=2**precision;
  for (let i=0;i<prev.length;i++) {
    const v=Math.round(prev[i]*scale)||0;
    if (Math.abs(v)>=0x800000) return bytes;
    next[i]=v/scale;
    assert(Math.abs(next[i]-prev[i])<=.5/scale);
    words[i]=(-precision<<24)|(v&0xffffff);
  }
  if (name==='POSITION' && !keepsFaces(prev,next,stream.indices)) return bytes;
  prev.set(next);
  for (const key of ['min','max'])
    if (a[key]) a[key]=a[key].map(v=>Math.round(v*scale)/scale);
  params.filter='EXPONENTIAL';
  return encoded;
}

function verify(bytes,decoded,params) {
  if (params.mode!=='TRIANGLES') return assert(bytes.equals(decoded),'Invalid decoded stream');
  // Triangle encoding may cyclically rotate a face; winding must not change.
  const a=indices(bytes,params.byteStride), b=indices(decoded,params.byteStride);
  for (let i=0;i<a.length;i+=3) {
    let j=0;
    while (j<3 && !(a[i]===b[i+j] && a[i+1]===b[i+(j+1)%3] && a[i+2]===b[i+(j+2)%3])) j++;
    assert(j<3,'Invalid decoded triangle');
  }
}

function optimize(glb,file,urls) {
  const [doc,original]=unpack(glb);
  assert(!doc.extensionsUsed?.includes(EXT),'Start with a clean staging copy');
  const bin=Buffer.from(original);
  assert(doc.buffers.length===1 && !doc.buffers[0].uri);
  linkImages(doc,bin,file,urls);
  const layout=streams(doc,bin);
  prepare(doc,layout);
  const chunks=[],offsets=new Map();
  let length=0, decodedLength=0;
  function append(bytes) {
    const hash=digest(bytes);
    if (!offsets.has(hash)) {
      offsets.set(hash,length);
      chunks.push(bytes,Buffer.alloc(aligned(bytes.length)-bytes.length));
      length+=aligned(bytes.length);
    }
    return offsets.get(hash);
  }
  for (const v of doc.bufferViews) {
    const bytes=data(v,bin);
    const stream=layout.get(v);
    if (stream) {
      const params=stream.params;
      const {count,byteStride,mode}=params;
      const encoded=MeshoptEncoder.encodeGltfBuffer(filtered(stream),count,byteStride,mode);
      if (encoded.length+160<bytes.length) {
        const check=Buffer.alloc(bytes.length);
        MeshoptDecoder.decodeGltfBuffer(check,count,byteStride,encoded,mode,params.filter);
        verify(bytes,check,params);
        v.extensions={[EXT]:{buffer:0,byteOffset:append(encoded),byteLength:encoded.length,...params}};
        v.buffer=1;
        v.byteOffset=decodedLength;
        decodedLength+=aligned(v.byteLength);
        continue;
      }
    }
    v.byteOffset=append(bytes);
  }
  if (!decodedLength) return glb;
  doc.buffers[0].byteLength=length;
  // A virtual buffer describes the memory layout after decompression.
  doc.buffers.push({byteLength:decodedLength,extensions:{[EXT]:{fallback:true}}});
  (doc.extensionsUsed??=[]).push(EXT);
  (doc.extensionsRequired??=[]).push(EXT);
  return pack(doc,Buffer.concat(chunks,length));
}

const lossless=process.argv[3]==='--lossless';
const instrumentsOnly=process.argv[3]==='--instruments';
assert(process.argv.length===(lossless||instrumentsOnly?4:3),'Usage: node scripts/optimize_meshes.mjs <staged site> [--lossless | --instruments]');
const site=realpathSync(process.argv[2]);
const source=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
assert(site!==source && !site.startsWith(source+'/'),'Run on a staging copy only');
const cells=join(site,'robotics/workcells');
const assets=readdirSync(join(site,'assets'),{recursive:true})
  .filter(name=>/^[^/]+\/model\.glb$/.test(name)).map(name=>join(site,'assets',name));
const robots=instrumentsOnly?[]:readdirSync(cells,{recursive:true})
  .filter(name=>name.endsWith('.glb')).map(name=>join(cells,name));
assert(assets.length && (instrumentsOnly||robots.length),'No staged instrument/robot models');
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const files=[...assets,...robots].sort();
const images=sharedImages(files), manifest={}, used=new Set();
let raw=0,packed=0,before=0,after=0;
for (const file of files) {
  assert(file===realpathSync(file) && !file.startsWith(source+'/'),'Run on a staging copy only');
  const original=readFileSync(file);
  const urls=new Set();
  const encoded=original.length<100000?original:optimize(original,file,urls);
  const a=gzipSync(original).length,b=gzipSync(encoded).length;
  raw+=original.length;
  before+=a;
  if (encoded.length<original.length && b<a) {
    replace(file,encoded);
    if (urls.size) {
      const id=assets.includes(file)?basename(dirname(file)):relative(cells,file).slice(0,-4);
      manifest[id]=[...urls];
      for (const path of urls) used.add(path);
    }
    packed+=encoded.length;
    after+=b;
    console.log(relative(site,file),a,'→',b,'gzip bytes');
  } else {
    packed+=original.length;
    after+=a;
    console.log(relative(site,file),a,'gzip bytes; kept original');
  }
}
mkdirSync(join(site,'assets/shared'),{recursive:true});
for (const image of images.values()) {
  if (!used.has(image.path)) continue;
  replace(join(site,image.path),image.bytes);
  packed+=image.bytes.length;
  after+=gzipSync(image.bytes).length;
}
replace(join(site,'assets/shared.json'),JSON.stringify(manifest));
console.log('Mesh bytes including',used.size,'shared images:',raw,'→',packed,'; gzip:',before,'→',after);
