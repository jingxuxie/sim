import {paths} from './paths.mjs?v=6';
import {CardSpots} from './spots.mjs?v=6';
import * as T from 'three';
import {OrbitControls} from '../vendor/three/OrbitControls.js';
import {lighting} from '../live-studio.js?v=live2';
import {vertexShader,fragmentShader,decals} from './pbr.mjs?v=6';
import {shape,matrix} from './geometry.mjs?v=2';
import {wheelSlots} from './trace.mjs?v=7';

const matData=fetch('./materials.json?v=2').then(r=>r.json());
const hdr=lighting();
const V=(...p)=>new T.Vector3(...p);
const uni=value=>({value});
const tableBase=s=>V(s.components[0].w*.5,s.components[0].d*.5,0);

// Power switches belong to source housings and output ports. Leave the
// mounting hardware and cables selectable without interrupting a beam.
function powerTargets(outputs,b,c,pos,shape,mat){
 if(!outputs.length||shape==='cable')return;
 if(c.variant==='wl'||c.variant==='led'){
   if(b.id===outputs[0].body&&pos[2]>=-10)return outputs;
   return;
 }
 if(c.kind==='insight'){
   const port=outputs.find(s=>b.id===c.id+'.out_'+s.name||
     (b.id===s.body&&mat==='blueglass'&&pos[0]===s.pos[0]));
   if(port)return [port];
 }
 return outputs;
}

// Short-range ambient shadow beneath the CF125 jaws and pedestal.
// One instanced draw: 1 mm gaps are smaller than a bench shadow-map texel.
function forkShadows(s){
 const anchors=s.bodies.filter(b=>b.id.endsWith('.fork'));
 const material=new T.ShaderMaterial({
  transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
  vertexShader:`
    varying vec2 xy;
    void main(){
      xy=position.xy;
      gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
    }`,
  fragmentShader:`
    varying vec2 xy;
    void main(){
      float post=length(xy)-15.88;
      float width=11.2+6.9*(1.-smoothstep(0.,39.,xy.x))+.6*smoothstep(48.,58.,xy.x);
      float fork=max(-3.8-xy.x,length(vec2(max(0.,xy.x-58.2),xy.y))-width);
      float d=max(0.,min(fork,post));
      gl_FragColor=vec4(.024,.026,.03,.37*exp(-d*.67)+.18*exp(-d*.14));
    }`
 });
 const mesh=new T.InstancedMesh(new T.PlaneGeometry(138,92).translate(26,0,.006),material,anchors.length);
 mesh.forks=new Map(anchors.map((b,i)=>[b.id,i]));
 anchors.forEach((b,i)=>{
   const {p,q}=s.start.poses[b.id];
   mesh.setMatrixAt(i,matrix(p,q));
 });
 mesh.renderOrder=-1;
 return mesh;
}

function material(mat,k,slots,all){
 if(mat.startsWith('filter')){
   const {od,min,max}=(slots||wheelSlots(k))[+mat.slice(6)];
   return [min&&max?'#266961':max?'#514688':min?'#712d25':'#302f33',
           .42,.065,Math.min(.999,(min||max?.54:0)+(od?1-.96*10**(-od/4.4):0))];
 }
 // Reserved optical finishes computed in local, rotating coordinates.
 if(mat==='ndgradient')return [...all[mat],-1];
 if(mat==='waveglass')return [...all[mat].slice(0,3),-2];
 if(mat==='brushed')return [...all[mat],1.25];
 return all[mat]||[mat==='label'?'#ffffff':mat,.30,.37];
}

class Batch{
 constructor(view,{make,formula,key},mode){
  this.capacity=0;this.geometry=make();this.mode=mode;
  const uniforms={...view.u,formula:uni(formula),decal:uni(mode==='label')};
  const closed=mode==='solid'&&(formula||key==='box');
  const base={vertexShader,uniforms,side:closed?T.FrontSide:T.DoubleSide,defines:view.soft?{CPU:1}:{}};
  this.color=new T.ShaderMaterial({...base,fragmentShader,
     transparent:mode==='glass',depthWrite:mode!=='glass',forceSinglePass:true});
  this.flat=new T.ShaderMaterial({...base,fragmentShader:`
     flat varying vec4 style;varying vec2 tex;
     void main(){if(style.z==0.)discard;gl_FragColor=vec4(style.w/255.,tex,1.);}`});
 }
 init(scene){
  const g=this.geometry;
  this.obj=new T.InstancedMesh(g,this.color,this.capacity);
  this.obj.instanceColor=new T.InstancedBufferAttribute(new Float32Array(3*this.capacity),3);
  for(const a of ['size','props','rect'])g.setAttribute(a,new T.InstancedBufferAttribute(new Float32Array(this.capacity*4),4));
  this.obj.count=0;
  this.obj.frustumCulled=false;
  scene.add(this.obj);
 }
 add(o,dim){
  const mesh=this.obj,i=mesh.count++,a=this.geometry.attributes;
  mesh.setMatrixAt(i,o.world);mesh.setColorAt(i,o.color);
  a.size.array.set(dim,4*i);a.props.array.set(o.props,4*i);
  if(o.rect)a.rect.array.set(o.rect,4*i);
 }
 update(){
  if(!this.obj.count)return;
  const {size,props,rect}=this.geometry.attributes;
  for(const a of [this.obj.instanceMatrix,this.obj.instanceColor,size,props,rect])a.needsUpdate=true;
 }
}

export async function makeView(el,s,onSelect){
 const [palette,lab]=await Promise.all([matData,hdr]);
 return new View(el,s,onSelect,palette,lab);
}

class View{
 constructor(el,s,onSelect,palette,light){
  this.spec=s;this.el=el;this.palette=palette;
  this.flags={beam:true,panels:false,cut:false,contacts:false};
  const opts={alpha:false,antialias:true,powerPreference:'high-performance'};
  const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2',opts);
  if(!gl)throw Error('3D requires WebGL 2. You can still operate the controls and open the rendered views.');
  const debug=gl.getExtension('WEBGL_debug_renderer_info');
  this.soft=debug&&/swiftshader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
  if(this.soft){gl.getExtension('WEBGL_lose_context')?.loseContext();opts.antialias=false;}
  else Object.assign(opts,{canvas,context:gl});
  const renderer=this.renderer=new T.WebGLRenderer(opts);
  renderer.setPixelRatio(Math.min(1.6,devicePixelRatio));
  this.camera=new T.PerspectiveCamera(32,1,1,22000);
  this.camera.up.set(0,0,1);
  el.append(renderer.domElement);
  const orbit=this.orbit=new OrbitControls(this.camera,renderer.domElement);
  orbit.minDistance=13;orbit.maxDistance=16500;orbit.zoomToCursor=true;
  orbit.addEventListener('change',()=>this.redraw());

  this.scene=new T.Scene();
  this.footprints=forkShadows(s);this.scene.add(this.footprints);
  this.spots=new CardSpots(s);this.scene.add(this.spots);
  this.rays=new T.Scene();
  this.batches=new Map();this.objects=[];
  this.centers=new Map(s.components.map((c,i)=>[c.id,{...c,number:i+1}]));
  const atlas=decals(T,s),N=this.soft?1536:3072;
  this.depth=new T.WebGLRenderTarget(N,N);
  const texture=this.depth.depthTexture=new T.DepthTexture(N,N,T.UnsignedIntType);
  Object.assign(texture,{compareFunction:T.LessEqualCompare,minFilter:T.LinearFilter,magFilter:T.LinearFilter});
  this.canReflect=!this.soft&&renderer.extensions.has('EXT_color_buffer_float');
  if(this.canReflect)this.mirror=new T.WebGLRenderTarget(512,512,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
  this.u={room:uni(light.room),grade:uni(light.grade),atlas:uni(atlas.texture),
    sun:uni(texture),sunMatrix:uni(new T.Matrix4()),shadowScale:uni(1),reflectMap:uni(null),
    pass:uni(0),reflectMatrix:uni(new T.Matrix4()),reflected:uni(false), highlight:uni(-1)};
  // A one-pixel border avoids clipping away a curved housing at the
  // pointer in the plan view. Only the center pixel selects a component.
  this.pickTarget=new T.WebGLRenderTarget(3,3);
  const cache=new Map();
  const batch=(index,mode,coarse,contact)=>{
   const code=[index,mode,coarse,contact].join(':');
   let b=cache.get(code);
   if(!b){
    const geo=shape(s,index,coarse,contact);
    const key=geo.key+mode;
    if(!this.batches.has(key))this.batches.set(key,new Batch(this,geo,mode));
    b={batch:this.batches.get(key),dim:geo.dim};
    cache.set(code,b);
   }
   b.batch.capacity++;
   return b;
  };
  const covers=new Set();
  const actions=new Map();
  for(const j of s.joints){
   if(j.socket||j.id==='drawer.pull'||['flip','port_in','port_out'].includes(j.name))actions.set(j.body,j);
   if(j.name.startsWith('port_'))actions.set(s.bodies.find(b=>b.id===j.body).parent,j);
  }
  this.picks=[];
  this.sockets=new Map(s.joints.filter(j=>j.socket).map(j=>[j.id,j]));
  const emitters=s.sites.filter(o=>o.kind==='source'||o.opo);
  for(const b of s.bodies){
   const outputs=emitters.filter(o=>o.comp===b.comp);
   if(!actions.has(b.id)&&actions.has(b.parent))actions.set(b.id,actions.get(b.parent));
   const flip=b.id.endsWith('.post')&&s.joints.find(j=>j.comp===b.comp&&j.name==='flip');
   if(b.id.endsWith('.cover')||covers.has(b.parent))covers.add(b.id);
   for(const [index,pos,rot,mat] of [...b.draw,...b.hit]){
    const c=this.centers.get(b.comp),hit=!mat;
    const [rgb,m,r,a=1]=hit?['#cf691e',.19,.36]:
      mat===c.pad?[mat,0,.79]:material(mat,c.kind,null,palette);
    const mode=a<1?'glass':mat==='label'?'label':'solid';
    const fine=batch(index,mode,false,hit),far=batch(index,mode,true,hit);
    const k=s.shapes[index][0],round=k==='cyl'||k==='ring';
    const tiny=round?batch(index,mode,2,hit):far;
    const g=fine.batch.geometry,special=['mesh','cable'].includes(k);
    if(special&&!g.boundingSphere)g.computeBoundingSphere();
    const [x,y,z,w]=fine.dim,radius=round?Math.max(x,w):0;
    const bounds=special?g.boundingSphere:new T.Sphere(V(),round?Math.hypot(radius,z/2):Math.hypot(x,y,z)/2);
    const extent=round?radius:bounds.radius;
    const grooves=!hit&&k==='mesh'&&((mat!=='black'&&/\.(tipScrew|tiltScrew)$/.test(b.id))||
         (mat==='black'&&b.id.endsWith('.thumb'))||
         (mat==='steel'&&/\.(thumb|clamp\d?Bolt)$/.test(b.id)));
    // Label UVs are unused on solids. Reuse those bytes for the part
    // actually touched, so clicking a lever doesn't toggle its neighbor.
    const joint=actions.get(b.id)||(flip&&pos[2]>-37?flip:null);
    const switches=joint?null:powerTargets(outputs,b,c,pos,k,mat);
    const pick=this.picks.push({comp:c.id,joint,switches});
    const lamp=mat==='blueglass'&&(c.variant==='wl'||c.variant==='led')&&outputs[0];
    const powerLabel=k==='label'&&s.shapes[index][1]==='ON'&&outputs.length?outputs:null;
    this.objects.push({local:matrix(pos,rot),world:new T.Matrix4(),bound:bounds.clone(),bounds,
       mat,cover:covers.has(b.id),b,c,hit,index,fine,far,tiny,grooves,extent,color:new T.Color(rgb),lamp,powerLabel,
       props:[m,r,c.kind==='card'?1.0625:mat?.endsWith('holes')?2:
         mat==='brushed'&&b.id.endsWith('.fork')&&k==='mesh'?1.375:a,c.number],
       rect:atlas.labels.get(index)||[(pick&255)/255,(pick>>8)/255,0,0]});
   }
  }
  const base=tableBase(s),floor=new Batch(this,{make:()=>new T.PlaneGeometry(),formula:0},'floor');
  floor.capacity=1;
  floor.init(this.scene);
  floor.add({world:new T.Matrix4().makeTranslation(base.x,base.y,-900.03),
             color:new T.Color(0xcfd4d6),props:[0,.75,1,0]},[26000,26000,1,0]);
  floor.update();
  floor.obj.renderOrder=10;
  this.floor=floor;
  for(const b of this.batches.values())b.init(this.scene);

  this.sun=new T.OrthographicCamera(-1,1,1,-1,10,9000);
  this.shadowCenter=V();
  const dom=renderer.domElement;
  let down,last;
  dom.onpointerdown=e=>{down=e.isPrimary&&e.button===0?[e.clientX,e.clientY]:null;};
  dom.onpointermove=e=>{if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)down=null;};
  dom.onpointercancel=()=>{down=null;};
  dom.onclick=e=>{
    if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)return;
    down=null;
    if(this.onPath){clearTimeout(this.tap);last=null;this.onPath(e);return;}
    const hit=this.pick(e);
    if(e.detail===2&&last){
      clearTimeout(this.tap);onSelect(last.comp,true,last.joint);last=null;return;
    }
    if(!hit)return;
    last=hit;
    if(!e.shiftKey&&(hit.switches||hit.joint&&!hit.joint.socket)){
      clearTimeout(this.tap);
      this.tap=setTimeout(()=>onSelect(hit.comp,false,hit.joint,hit.switches),260);
    }else onSelect(hit.comp,false,e.shiftKey?null:hit.joint);
  };
  const resize=()=>{
    const w=el.clientWidth,h=el.clientHeight;
    if(!w||!h)return;
    renderer.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
    this.redraw();
  };
  new ResizeObserver(resize).observe(el);
  resize();
  this.frame('overview');
 }
 // Inspect crowded boards from a clear angle. Score a cone around the
 // target against nearby oriented collision envelopes, only when framing.
 clearAngle(comp,target,dir,span,face,aim=target){
  const range=1.81*span,nearby=[];
  for(const o of this.objects){
   if(!o.hit||o.c.id===comp||o.c.kind==='driver'||o.cover&&this.flags.cut||
      o.c.id==='hood'&&!this.flags.panels)continue;
   const distance=aim.distanceTo(o.bound.center)-o.bound.radius;
   if(distance>range)continue;
   const [k,x,y,z]=this.spec.shapes[o.index];
   const half=k==='box'?V(x,y,z).multiplyScalar(.5):k==='cyl'?V(x,x,y*.5):null;
   if(!half)continue;
   const inv=o.world.clone().invert();
   nearby.push({inv,half,margin:span*.22*(1-Math.max(0,distance)/range),
                p:aim.clone().applyMatrix4(inv)});
  }
  const ray=new T.Ray(),box=new T.Box3(),hit=V(),up=V(0,0,1);
  let best=dir,low=Infinity;
  for(const lift of [0,.36,.82,1.6]){
   for(const a of [0,-.42,.42,-.78,.78,-.93,.93,-1.10,1.10,2.45,-2.45,Math.PI]){
    const test=dir.clone().applyAxisAngle(up,a).addScaledVector(up,lift).normalize();
    const facing=face?test.dot(face):1;
    if(facing<.14)continue;
    let score=lift*.55+Math.abs(a)*.37;
    // Prefer a legible front view but allow oblique views if the
    // alternative puts the camera inside a neighboring laser housing.
    if(facing<.61)score+=4+4*(.61-facing);
    if(score>=low)continue;
    const sight=target.clone().addScaledVector(test,range).sub(aim);
    for(const {inv,half,margin,p} of nearby){
     ray.origin.copy(p);ray.direction.copy(sight).transformDirection(inv);
     box.max.copy(half);box.min.copy(half).negate();
     if(ray.intersectBox(box,hit)&&hit.distanceTo(p)<range)score+=10;
     else if(!box.expandByScalar(margin).containsPoint(p)&&
             ray.intersectBox(box,hit)&&hit.distanceTo(p)<range)score+=.65;
     if(score>=low)break;
    }
    if(score<low){low=score;best=test;}
   }
  }
  return best;
 }
 // Fit both stands, or one parked tool, to the actual canvas. Use the
 // home poses for the stand views even while an item is away on the bench.
 trayView(id){
  const both=id==='tools',cards=id==='cards',rack=id==='rack';
  const poses=both||cards||rack?this.spec.start.poses:this.state.poses;
  const points=[];
  for(const o of this.objects){
   if(!o.hit)continue;
   if(o.c.id!==id&&
      !((both||cards)&&['card_rack','card'].includes(o.c.kind))&&
      !((both||rack)&&['rack','driver'].includes(o.c.kind)))continue;
   const {p,q}=poses[o.b.id],frame=matrix(p,q).multiply(o.local);
   const [k,x,y,z]=this.spec.shapes[o.index];
   let box;
   if(k==='mesh'){
     const g=o.fine.batch.geometry;
     if(!g.boundingBox)g.computeBoundingBox();
     box=g.boundingBox;
   }else box=new T.Box3().setFromCenterAndSize(V(),k==='cyl'?V(2*x,2*x,y):V(x,y,z));
   for(const a of [box.min.x,box.max.x])for(const b of [box.min.y,box.max.y])
    for(const c of [box.min.z,box.max.z])points.push(V(a,b,c).applyMatrix4(frame));
  }
  const target=new T.Box3().setFromPoints(points).getCenter(V());
  const dir=(both?(this.spec.id==='montana'?V(.10,-.84,1):V(.30,-1,.96)):
    cards?V(-.10,-1,.42):V(.05,-.43,1)).normalize();
  return {target,dir,span:this.fitSpan(points,target,dir)};
 }
 fitSpan(points,target,dir){
  const right=V(0,0,1).cross(dir).normalize(),up=dir.clone().cross(right);
  const focal=this.camera.projectionMatrix.elements[5];
  let distance=0;
  for(const p of points){
    p.sub(target);
    const x=Math.abs(p.dot(right))/(.92*this.camera.aspect),y=Math.abs(p.dot(up))/.74;
    distance=Math.max(distance,p.dot(dir)+focal*Math.max(x,y));
  }
  return distance/1.81;
 }
 frame(id){
  const c=this.centers.get(id),mtn=this.spec.id==='montana';
  let target=tableBase(this.spec),dir=V(.20,-.86,.92),span,face;
  const aspect=this.camera.aspect;
  const bolt=this.sockets.get(id);
  if(bolt){
    const p=this.state.poses[bolt.socket.body],root=V(...this.centers.get(bolt.comp).pos);
    target=V(...p.p);
    const axis=V(0,0,1).transformDirection(matrix(p.p,p.q));
    const tool=this.state.driver?.joint===id&&this.centers.get(this.state.driver.tool);
    const length=tool?tool.length-bolt.socket.depth:0,reach=tool?.reach;
    const adjuster=bolt.name==='tip'||bolt.name==='tilt';
    if(Math.abs(axis.z)>.9){
      dir=target.clone().sub(root).setZ(0).normalize().applyAxisAngle(V(0,0,1),.61);
      dir.z=reach?1.32:tool?.53:1.06;
    }else if(adjuster){
      dir=axis.clone().applyAxisAngle(V(0,0,1),tool&&!reach ? .84 : .38);dir.z+=.24;
      face=axis;
    }else{
      dir=axis.clone().applyAxisAngle(V(0,0,1),tool&&!reach ? .95 : .48);dir.z=.41;
    }
    const socket=target.clone();
    target.addScaledVector(axis,length*.46-3);
    // A turning L-key sweeps a full circle around the screw.
    span=(reach?2.58*reach:tool?1.41*length:adjuster?35:bolt.name==='screw'?44:67)*Math.max(1,1/aspect);
    dir=this.clearAngle(bolt.comp,target,dir,span,face,tool?socket:target);
  }else if(c?.kind==='drawer'||c?.kind==='kit_part'){
    if(c.kind==='drawer'||this.state.assembly?.parked.includes(id)){
      target.set(790,-103,-318);dir.set(.16,-1,1.85);span=Math.max(292,342/aspect);
    }else{
      const held=this.state.assembly?.held||this.state.assembly?.moving;
      const tall=this.state.assembly?.mounted.includes('kit_post');
      target.set(805,(this.state.assembly?.tap??300)-(held?35:0),held?118:tall?78:37);
      // Look from behind the pump rail. The LED combiner obscures the
      // bolt from the front, and the holder screw faces the back.
      dir.set(held?-.65:tall?-.27:-.12,1,held?.86:tall?.64:.77);
      span=(held?341:tall?207:147)*Math.max(1,1/aspect);
    }
  }else if(id==='tools'||['rack','card_rack','driver'].includes(c?.kind)){
    if(this.state.driver?.tool===id)return this.frame(this.state.driver.joint);
    ({target,dir,span}=this.trayView(id));
  }else if(c?.kind==='card'){
    const key=id+'.optic',p=this.state.sites[key],x=V(...p.x),z=V(...p.z);
    face=V(...p.n).negate();
    target=V(...p.p).addScaledVector(z,(c.length-c.rectangle[1])*.5);
    const hit=this.result.hits[key]?.find(h=>h.accepted>0);
    const aim=V(...(hit?.b||p.p));
    dir=face.clone().addScaledVector(x,-.18).addScaledVector(V(0,0,1),.18);
    span=Math.max(1.33*c.length,1.3*c.rectangle[0]/aspect);
    dir=this.clearAngle(id,target,dir,span,face,aim);
    const corners=[];
    for(const i of [-.5,.5])for(const j of [-.5,.5])
      corners.push(target.clone().addScaledVector(x,i*c.rectangle[0]).addScaledVector(z,j*c.length));
    span=this.fitSpan(corners,target,dir);
  }else if(id==='imaging'&&mtn){
    // Include both LEDs, the side window and camera along the front edge.
    target.set(1050,303,145);dir.set(0,-.62,1);
    span=Math.max(840,1220/aspect+95);
  }else if(id==='sample'){
    target=V(...this.state.sites['cryo.sample'].p);
    dir=mtn?V(-.31,-1,.42):V(.18,-1,.19);span=88;
  }else if(c&&!['hood','table','services'].includes(c.kind)){
    span=185;
    target=V(...(c.forkDistance?this.state.sites[id+'.optic'].p:c.pos));
    const yaw=c.yaw*Math.PI/180;
    const encode=(p)=>V(...p).applyAxisAngle(V(0,0,1),yaw);
    dir=encode(c.kind.includes('mirror')?[.68,-1,.52]:[.60,1,.5]);
    if(c.variant==='led'||c.variant==='wl'){
     const lamp=c.variant==='wl';
     target.add(encode([0,lamp?-70:-36,this.state.q[id+'.height']||0]));
     face=encode([0,1,0]);dir=encode([.96,1,.43]);span=lamp?195:111;
    }else if(['atto','montana','board','spec','insight','laser','opo'].includes(c.kind)){
     const [offset,r]={
      atto:[[0,-80,-620],1860],montana:[[0,-318,189],1050],board:[[0,0,74],930],
      spec:[[0,-188,0],c.variant==='streak'?920:760],insight:[[0,-435,0],1350],
      laser:[[0,c.variant==='tisa'?-256:-103,0],c.variant==='tisa'?700:356],opo:[[0,-190,0],630]
     }[c.kind];
     target.add(encode(offset));span=r;
     dir=(c.kind==='board'||c.kind==='atto')?V(.16,-.64,1):encode([.48,.64,1]);
    }
    if(c.kind==='pole'){target.z+=c.length/2;span=c.length*1.25;}
    if(c.kind==='detector')span=265;
    if(c.kind==='mirror'&&this.sockets.has(id+'.tip')){
     const at=key=>this.state.poses[this.sockets.get(id+'.'+key).socket.body];
     const a=at('tip'),b=at('tilt');
     face=V(0,0,1).transformDirection(matrix(a.p,a.q));
     target.lerpVectors(V(...a.p),V(...b.p),.5).addScaledVector(face,-11);
     dir=face.clone().applyAxisAngle(V(0,0,1),.35);dir.z+=.31;span=103;
    }
    if(c.kind.startsWith('flip_')||c.kind==='dump'){
     const shift=(c.sign||1)*11.5;
     target.add(encode([c.dual?0:shift,c.dual?-12:0,(this.state.q[id+'.height']||0)-13]));
     dir=encode([.38,1,.41]);span=c.dual?164:80;
    }
    if(['nd','hwp','qwp','polarizer'].includes(c.kind)||c.kind.endsWith('_wheel')){
     const wheel=c.kind.endsWith('_wheel');
     target.add(encode([wheel?-34.8:c.kind==='nd'?-14:0,0,(this.state.q[id+'.height']||0)-(wheel?5:3)]));
     face=encode([0,1,0]);dir=encode([.36,1,.27]);span=wheel?149:96;
    }
    span*=Math.max(1,1/aspect);
    if(span<=365&&this.state)dir=this.clearAngle(c.id,target,dir,span,face);
  }else{
    if(!mtn)target.x+=454;
    if(id==='plan')dir.set(0,-.0001,1);
    else target.z=-202;
    span=Math.max(id==='plan'?this.spec.components[0].d*1.21:3380,(mtn?3600:5250)/aspect);
  }
  this.orbit.target.copy(target);
  this.camera.position.copy(target).addScaledVector(dir.normalize(),span*1.81);
  this.orbit.update();this.redraw();
 }
 select(id){
  const c=this.centers.get(id);
  this.u.highlight.value=!c||['table','board','services','rack','card_rack','hood'].includes(c.kind)?-1:c.number;
  this.redraw();
 }

 shadowArea(){
  const {camera,orbit,sun,shadowCenter:mid}=this;
  const wide=this.spec.id==='montana'?2320:3100;
  const distance=orbit.target.distanceTo(camera.position)*Math.max(1,camera.aspect);
  const R=distance<235?245:distance<770?800:wide;
  if(sun.right===R&&(R===wide||mid.distanceTo(orbit.target)<.25*R))return;
  // Zoom into a screw without magnifying 3 mm shadow pixels. Reuse the
  // map when orbiting, and cull distant hardware from close-up updates.
  mid.copy(R===wide?tableBase(this.spec):orbit.target);
  sun.left=sun.bottom=-R;sun.right=sun.top=R;sun.updateProjectionMatrix();
  sun.position.copy(mid).addScaledVector(V(-.35,-.41,.84),4200);
  sun.lookAt(mid);sun.updateMatrixWorld();
  this.u.sunMatrix.value.multiplyMatrices(sun.projectionMatrix,sun.matrixWorldInverse);
  this.u.shadowScale.value=R/wide;
  this.dirty=true;
 }

 update(state,result){
  const prev=this.state;
  this.state=state;this.result=result;
  // Cut from the open drawer to the lifted part, then frame the mating
  // surfaces when it lands. Do not recenter during normal manipulation.
  if(prev?.assembly?.moving&&!state.assembly?.moving)this.frame(prev.assembly.moving);
  const world=new Map();
  for(const b of this.spec.bodies){
   const d=b.driver,p=state.poses[b.id];
   if(p===prev?.poses[b.id]&&(!d||prev.q[d.joint]===state.q[d.joint]))continue;
   const m=matrix(p.p,p.q);
   if(d){
    const angle=state.q[d.joint]*d.ratio;
    m.multiply(d.kind==='slide'?new T.Matrix4().makeTranslation(...d.axis.map(a=>a*angle)):
        new T.Matrix4().makeRotationAxis(V(...d.axis),angle*Math.PI/180));
   }
   world.set(b.id,m);
   const fork=this.footprints.forks.get(b.id);
   if(fork!=null){
    this.footprints.setMatrixAt(fork,m);
    this.footprints.instanceMatrix.needsUpdate=true;
    this.footprints.boundingSphere=null;
   }
  }
  for(const o of this.objects){
   const anchor=world.get(o.b.id);
   if(anchor){
    o.world.multiplyMatrices(anchor,o.local);
    o.bound.copy(o.bounds).applyMatrix4(o.world);
   }
   if(o.mat?.startsWith('filter')){
     const [rgb,,,alpha]=material(o.mat,o.c.kind,state.settings[o.c.id+'.optic']?.slots,this.palette);
     o.color.set(rgb);o.props[2]=alpha;
   }
   if(o.lamp){
     const light=state.settings[o.lamp.id];
     const lit=(light?.on??o.lamp.on)&&(light?.power??o.lamp.power)>0;
     o.props[2]=lit?-3:this.palette.blueglass[3];
   }
   if(o.powerLabel)o.hidden=!o.powerLabel.some(s=>(state.settings[s.id]?.on??s.on)!==false);
   if((o.b.start||o.b.end)&&this.spec.shapes[o.index][0]==='cable'){
     const a=state.q[o.b.start+'.height']||0,b=state.q[o.b.end+'.height']||0;
     if(o.a===a&&o.bz===b)continue;
     o.a=a;o.bz=b;
     const g=o.fine.batch.geometry,pos=g.attributes.position;
     o.orig??=pos.array.slice();
     const [,nodes]=this.spec.shapes[o.index];
     for(let i=0;i<pos.count;i++){
       const u=g.attributes.uv.getX(i);
       const ease=t=>Math.cos(Math.min(1,t*nodes.length/2)*Math.PI/2)**2;
       pos.setZ(i,o.orig[3*i+2]+a*ease(u)+b*ease(1-u));
     }
     pos.needsUpdate=true;
   }
  }
  this.spots.update(state,result);
  this.beams();
  this.redraw(world.size>0);
 }

 beams(){
  // Replace only the beam instances; materials and geometry stay on the GPU.
  this.rays.children.forEach(o=>o.dispose());
  this.rays.clear();
  this.guides=paths(this.result.segments,this.beamSource,this.spots.targets);
  this.rays.add(this.guides.line,this.guides.arrow,this.guides.white);
 }
 pack(shadow=false){
  const {camera,flags}=this;
  camera.updateMatrixWorld();
  const focal=this.renderer.domElement.height*camera.projectionMatrix.elements[5]*.5;
  const visible=new T.Frustum().setFromProjectionMatrix(shadow?this.u.sunMatrix.value:
    new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  for(const b of this.batches.values())b.obj.count=0;
  for(const o of this.objects){
    if(o.hidden||o.hit!==flags.contacts || (o.cover&&flags.cut) || (o.c.id==='hood'&&!flags.panels))continue;
    if(!visible.intersectsSphere(o.bound))continue;
    if(shadow&&o.fine.batch.mode!=='solid')continue;
    const px=shadow?this.depth.width/(2*this.sun.right):
      focal/Math.max(1,camera.position.distanceTo(o.bound.center)-o.bounds.radius);
    if(px*o.bounds.radius<.91||o.grooves&&.3*px<.38)continue;
    const size=px*o.extent;
    const choice=size<5.8?o.tiny:size<22?o.far:o.fine;
    choice.batch.add(o,choice.dim);
  }
  for(const b of this.batches.values())b.update();
 }
 render(camera,target,pass){
  this.renderer.setRenderTarget(target);
  this.renderer.setClearColor(pass===0?0xd1d4d4:0,pass===3?0:1);
  this.u.pass.value=pass;
  this.floor.obj.visible=pass===0;
  this.footprints.visible=pass===0&&!this.flags.contacts;
  this.spots.visible=(pass===0||pass===3)&&!this.flags.contacts;
  for(const b of this.batches.values()){
    b.obj.material=pass===1||pass===2?b.flat:b.color;
    b.obj.visible=b.obj.count>0&&(pass===0||b.mode!=='label');
  }
  this.renderer.render(this.scene,camera);
 }
 pick(event){
  const {renderer,camera}=this;
  const {left,top,width:w,height:h}=renderer.domElement.getBoundingClientRect();
  camera.setViewOffset(w,h,event.clientX-left-1,event.clientY-top-1,3,3);
  this.render(camera,this.pickTarget,2);
  const color=new Uint8Array(4);
  renderer.readRenderTargetPixels(this.pickTarget,1,1,1,1,color);
  camera.clearViewOffset();
  renderer.setRenderTarget(null);return this.picks[color[1]+256*color[2]-1];
 }

 redraw(shadow=false){
  this.dirty=this.dirty||shadow;
  if(!this.pending)this.pending=requestAnimationFrame(()=>this.draw());
 }
 draw(){
  this.pending=null;
  if(!this.state)return;
  const {camera,renderer,u}=this;
  const gl=renderer.getContext();
  if(this.fence){
    if(gl.clientWaitSync(this.fence,0,0)===gl.TIMEOUT_EXPIRED){this.redraw();return;}
    gl.deleteSync(this.fence);this.fence=null;
  }
  camera.near=Math.max(.08,this.orbit.target.distanceTo(camera.position)*.009);
  camera.updateProjectionMatrix();
  this.shadowArea();
  if(this.dirty){this.pack(true);this.render(this.sun,this.depth,1);this.dirty=false;}
  this.pack();
  if(this.canReflect&&camera.position.z>0){
    const flip=camera.clone();
    flip.up.z=-1;flip.position.z*=-1;
    const dir=camera.getWorldDirection(V());dir.z*=-1;
    flip.lookAt(dir.add(flip.position));flip.updateMatrixWorld();
    u.reflectMatrix.value.multiplyMatrices(flip.projectionMatrix,flip.matrixWorldInverse);
    u.reflected.value=false;u.reflectMap.value=null;
    this.render(flip,this.mirror,3);
    u.reflectMap.value=this.mirror.texture;u.reflected.value=true;
  }
  this.render(camera,null,0);
  if(this.flags.beam){
   this.guides.draw(camera,renderer.domElement.height);
   renderer.autoClear=false;
   renderer.render(this.rays,camera);
   renderer.autoClear=true;
  }
  this.fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  gl.flush();this.frames=(this.frames||0)+1;
 }
}
