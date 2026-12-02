import {paths} from './paths.mjs';
import * as T from 'three';
import {OrbitControls} from '../vendor/three/OrbitControls.js';
import {lighting} from '../live-studio.js?v=live2';
import {vertexShader,fragmentShader,decals} from './pbr.mjs';
import {shape,matrix} from './geometry.mjs';
import {wheelSlots} from './trace.mjs';

const matData=fetch('./materials.json').then(r=>r.json());
const hdr=lighting();
const V=(...p)=>new T.Vector3(...p);
const uni=value=>({value});
const tableBase=s=>V(s.components[0].w*.5,s.components[0].d*.5,0);

function material(mat,k,slots,all){
 if(mat.startsWith('filter')){
   const {od,min,max}=(slots||wheelSlots(k))[+mat.slice(6)];
   return [min&&max?'#417878':max?'#584c90':min?'#953d32':od?'#292c3c':'#8eacb1',
           .57,.065,od?1-.9*10**(-od):min||max?.67:.09];
 }
 if(mat.startsWith('nd'))return ['#20242c',.67,.09,1-10**(-.04-3.96*((Number(mat.slice(2))+.5)/9)**2)];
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
     varying vec4 style;void main(){gl_FragColor=vec4(style.w/255.,0.,0.,1.);}`});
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
    sun:uni(texture),sunMatrix:uni(new T.Matrix4()),reflectMap:uni(null),
    pass:uni(0),reflectMatrix:uni(new T.Matrix4()),reflected:uni(false), highlight:uni(-1)};
  this.pickTarget=new T.WebGLRenderTarget(1,1);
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
  for(const b of s.bodies){
   if(b.id.endsWith('.cover')||covers.has(b.parent))covers.add(b.id);
   for(const [index,pos,rot,mat] of [...b.draw,...b.hit]){
    const c=this.centers.get(b.comp),hit=!mat;
    const [rgb,m,r,a=1]=hit?['#cf691e',.19,.36]:material(mat,c.kind,null,palette);
    const mode=a<1?'glass':mat==='label'?'label':'solid';
    const fine=batch(index,mode,false,hit),far=batch(index,mode,true,hit);
    const k=s.shapes[index][0],round=k==='cyl'||k==='ring';
    const tiny=round?batch(index,mode,2,hit):far;
    const g=fine.batch.geometry,special=['mesh','cable'].includes(k);
    if(special&&!g.boundingSphere)g.computeBoundingSphere();
    const [x,y,z,w]=fine.dim,radius=round?Math.max(x,w):0;
    const bounds=special?g.boundingSphere:new T.Sphere(V(),round?Math.hypot(radius,z/2):Math.hypot(x,y,z)/2);
    const extent=round?radius:bounds.radius;
    const grooves=k==='mesh'&&/\.(thumb|tipScrew|tiltScrew)$/.test(b.id);
    this.objects.push({local:matrix(pos,rot),world:new T.Matrix4(),bound:bounds.clone(),bounds,
       mat,cover:covers.has(b.id),b,c,hit,index,fine,far,tiny,grooves,extent,color:new T.Color(rgb),
       props:[m,r,mat?.endsWith('holes')?2:a,c.number],rect:atlas.labels.get(index)});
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

  const mid=tableBase(s);
  const R=s.id==='montana'?2320:3100;
  this.sun=new T.OrthographicCamera(-R,R,R,-R,10,9000);
  this.sun.position.copy(mid).addScaledVector(V(-.35,-.41,.84),4200);
  this.sun.lookAt(mid);this.sun.updateMatrixWorld();
  this.u.sunMatrix.value.multiplyMatrices(this.sun.projectionMatrix,this.sun.matrixWorldInverse);
  const dom=renderer.domElement;
  let down;
  dom.onpointerdown=e=>down=[e.clientX,e.clientY];
  dom.onclick=e=>{
    if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)return;
    const index=this.pick(e);
    if(index)onSelect(s.components[index-1].id,e.detail===2);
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
 frame(id){
  const c=this.centers.get(id),mtn=this.spec.id==='montana';
  let target=tableBase(this.spec),dir=V(.20,-.86,.92),span;
  const aspect=this.camera.aspect;
  if(id==='sample'){
    target=V(...this.state.sites['cryo.sample'].p);
    dir=mtn?V(-.31,-1,.42):V(.18,-1,.19);span=88;
  }else if(c&&!['hood','table','services'].includes(c.kind)){
    span=185;
    target=V(...c.pos);
    const yaw=c.yaw*Math.PI/180;
    const encode=(p)=>V(...p).applyAxisAngle(V(0,0,1),yaw);
    dir=encode(c.kind.includes('mirror')?[.68,-1,.52]:[.60,1,.5]);
    if(['atto','montana','board','spec','insight','laser','opo'].includes(c.kind)){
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
    span*=Math.max(1,1/aspect);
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
  this.u.highlight.value=this.centers.get(id)?.number||-1;
  this.redraw();
 }

 update(state,result){
  this.state=state;this.result=result;
  const world=new Map();
  for(const b of this.spec.bodies){
   const d=b.driver,p=state.poses[b.id],m=matrix(p.p,p.q);
   if(d){
    const angle=state.q[d.joint]*d.ratio;
    m.multiply(d.kind==='slide'?new T.Matrix4().makeTranslation(...d.axis.map(a=>a*angle)):
        new T.Matrix4().makeRotationAxis(V(...d.axis),angle*Math.PI/180));
   }
   world.set(b.id,m);
  }
  for(const o of this.objects){
   o.world.multiplyMatrices(world.get(o.b.id),o.local);
   o.bound.copy(o.bounds).applyMatrix4(o.world);
   if(o.mat?.startsWith('filter')){
     const [rgb,,,alpha]=material(o.mat,o.c.kind,state.settings[o.c.id+'.optic']?.slots,this.palette);
     o.color.set(rgb);o.props[2]=alpha;
   }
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
  this.beams();
  this.redraw(true);
 }

 beams(){
  // Thin solid cores for close-ups plus a continuous hairline at table scale.
  this.rays.children.forEach(o=>{o.geometry.dispose();o.material.dispose();o.dispose?.();});
  this.rays.clear();
  this.guides=paths(this.result.segments,this.beamSource);
  this.rays.add(this.guides.line,this.guides.arrow);
 }
 pack(shadow=false){
  const {camera,flags}=this;
  camera.updateMatrixWorld();
  const focal=this.renderer.domElement.height*camera.projectionMatrix.elements[5]*.5;
  const visible=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  for(const b of this.batches.values())b.obj.count=0;
  for(const o of this.objects){
    if(o.hit!==flags.contacts || (o.cover&&flags.cut) || (o.c.id==='hood'&&!flags.panels))continue;
    if(!shadow&&!visible.intersectsSphere(o.bound))continue;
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
  for(const b of this.batches.values()){
    b.obj.material=pass===1||pass===2?b.flat:b.color;
    b.obj.visible=b.obj.count>0&&(pass===0||b.mode!=='label');
  }
  this.renderer.render(this.scene,camera);
 }
 pick(event){
  const {renderer,camera}=this;
  const {left,top,width:w,height:h}=renderer.domElement.getBoundingClientRect();
  camera.setViewOffset(w,h,event.clientX-left,event.clientY-top,1,1);
  this.render(camera,this.pickTarget,2);
  const color=new Uint8Array(4);
  renderer.readRenderTargetPixels(this.pickTarget,0,0,1,1,color);
  camera.clearViewOffset();
  renderer.setRenderTarget(null);return color[0];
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
