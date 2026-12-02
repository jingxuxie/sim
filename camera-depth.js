// A registered RGB-D frame. Positive optical Z, integer pixel centres, rows
// top to bottom. All modalities and exports use the same posed visual meshes.
const W=960,H=540;
const vertex=`
void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

// Interpolating inverse Z avoids loss of precision near the far plane. Store
// float32 bits in RGBA8 so readback needs no floating-point WebGL extension.
const depthShader=`
uniform float focal;
uniform bool limited;
void main(){
 float z=1./gl_FragCoord.w;
 // A clipped, subpixel triangle can produce an undefined fragment depth
 // on a software rasterizer. Let the surface behind it win instead.
 if(!(z>=.001&&z<=20.&&gl_FragCoord.z>=0.&&gl_FragCoord.z<=1.))discard;
 vec2 slope=(gl_FragCoord.xy-vec2(480.,270.))/focal;
 // D415: intersect the two 65° x 40° IR frusta in the common RGB frame.
 // Write zero, don't discard: an out-of-range finger still occludes objects.
 if(limited&&(z<.45||z>10.||abs(slope.y)>tan(radians(20.))||
    slope.x>tan(radians(32.5))+.015/z||slope.x< -tan(radians(32.5))+.070/z))z=0.;
 uvec4 bytes=(uvec4(floatBitsToUint(z))>>uvec4(0,8,16,24))&uvec4(255);
 gl_FragColor=vec4(bytes)/255.;
}`;

const unpack=`
uniform highp sampler2D depths,colors;
float readZ(ivec2 pixel){
 uvec4 b=uvec4(round(texelFetch(depths,pixel,0)*255.));
 return uintBitsToFloat(b.x|(b.y<<8u)|(b.z<<16u)|(b.w<<24u));
}`;
const screenShader=unpack+`
varying vec2 sampleUV;
uniform bool heatmap,limited;
void main(){
 if(!heatmap){gl_FragColor=vec4(texture2D(colors,sampleUV).rgb,1.);return;}
 float z=readZ(clamp(ivec2(sampleUV*vec2(960.,540.)),ivec2(0),ivec2(959,539)));
 // Log scale leaves detail at hand distances while covering the whole room.
 float t=clamp(limited?log(1.+max(z-.45,0.)/.075)/log(1.+9.55/.075):log(1.+z/.035)/log(1.+20./.035),0.,1.);
 vec3 mid=vec3(.13,.68,.62);
 vec3 c=t<.5?mix(vec3(1.,.94,.32),mid,2.*t):mix(mid,vec3(.24,.14,.54),2.*t-1.);
 gl_FragColor=vec4(z>0.?c:vec3(0.),1.);
}`;
const cloudShader=unpack+`
uniform float focal,screenHeight;
varying vec3 colorRGB;
void main(){
 ivec2 ij=ivec2(gl_VertexID%960,gl_VertexID/960);
 float z=readZ(ij);
 if(z<=0.){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;}
 // GL texture rows go up; the Three.js view looks toward -Z.
 vec3 p=z*vec3((vec2(ij)-vec2(479.5,269.5))/focal,-1.);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
 gl_PointSize=clamp(.64*screenHeight*projectionMatrix[1][1]*z/(focal*gl_Position.w),1.,5.);
 colorRGB=texelFetch(colors,ij,0).rgb;
}`;

function calibration(camera){
 const f=H*.5*camera.projectionMatrix.elements[5],a=camera.matrixWorld.elements;
 // Camera right, down, forward -> MuJoCo (+Z up).
 return {K:[[f,0,(W-1)/2],[0,f,(H-1)/2],[0,0,1]],
   T_world_camera:[[a[0],-a[4],-a[8],a[12]],[-a[2],a[6],a[10],-a[14]],
                   [a[1],-a[5],-a[9],a[13]],[0,0,0,1]]};
}

function ply({depth_m,rgb,K,T_world_camera:T,time_s,view,ideal}){
 const data=new DataView(new ArrayBuffer(15*W*H));
 let offset=0;
 for(let i=0;i<depth_m.length;i++){
   const z=depth_m[i];
   if(!(z>0))continue;
   const x=z*((i%W)-K[0][2])/K[0][0],y=z*(Math.floor(i/W)-K[1][2])/K[1][1];
   for(let axis=0;axis<3;axis++){
     const row=T[axis];
     data.setFloat32(offset+axis*4,row[0]*x+row[1]*y+row[2]*z+row[3],true);
     data.setUint8(offset+12+axis,rgb[i*3+axis]);
   }
   offset+=15;
 }
 const header=['ply','format binary_little_endian 1.0','comment MuJoCo world XYZ, metres, Z up',
   'comment '+view+' t='+time_s+' depth='+(ideal?'ideal':'D415'),
   'comment K '+K.flat().join(' '),'comment T_world_camera '+T.flat().join(' '),
   'element vertex '+offset/15,'property float x','property float y','property float z',
   'property uchar red','property uchar green','property uchar blue','end_header',''];
 return new Blob([header.join('\n'),new Uint8Array(data.buffer,0,offset)]);
}

function npy(depth){
 const header="{ 'descr': '<f4', 'fortran_order': False, 'shape': ("+H+", "+W+"), }";
 const padded=header.padEnd(117)+'\n'; // 10 byte prefix; align payload to 64 bytes.
 return new Blob([new Uint8Array([0x93,78,85,77,80,89,1,0,padded.length,0]),padded,depth]);
}

function png(rgb){
 const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
 const ctx=canvas.getContext('2d'),image=ctx.createImageData(W,H);
 for(let i=0,j=0;i<rgb.length;){
   image.data[j++]=rgb[i++];image.data[j++]=rgb[i++];image.data[j++]=rgb[i++];image.data[j++]=255;
 }
 ctx.putImageData(image,0,0);
 return new Promise(resolve=>canvas.toBlob(resolve));
}

function selector(id,label,items){
 const el=document.createElement('select');el.id=id;el.setAttribute('aria-label',label);
 for(const [value,name] of Object.entries(items))el.add(new Option(name,value));
 return el;
}

export class CameraDepth {
 constructor(T,OrbitControls,renderer,scene,sensors,dirty,activate){
  Object.assign(this,{T,OrbitControls,renderer,scene,sensors,dirty});
  this.mode=selector('camera-output','Sensor output',{rgb:'RGB',depth:'2D depth',cloud:'3D cloud'});
  this.range=selector('depth-range','Depth range',{d415:'D415 range',ideal:'Ideal depth'});
  this.range.title='D415: 0.45–10 m within both IR fields of view. Ideal: first visible surface, including closer objects.';
  this.save=document.createElement('button');this.save.id='save-sensor';
  this.hint=document.querySelector('.gesture');
  this.hud=document.createElement('output');this.hud.id='sensor-hint';
  this.hint.after(this.hud);
  sensors.select.after(this.mode,this.range,this.save);
  this.mode.onchange=this.range.onchange=()=>{activate();this.sync(true);dirty();};
  this.save.onclick=()=>this.download().catch(e=>this.hud.textContent=e.message);
  const canvas=renderer.domElement;
  canvas.addEventListener('pointermove',e=>this.inspect(e));
  canvas.addEventListener('pointerleave',()=>{this.hud.textContent=this.caption||'';});
  this.sync(false);
 }
 get through(){return this.sensors.active&&!this.sensors.inspecting;}
 get ideal(){return this.range.value==='ideal';}
 restore(output,range){
  this.mode.value=['cloud','depth'].includes(output)?output:'rgb';
  this.range.value=range==='ideal'?'ideal':'d415';
  this.sync(true);
 }

 sync(active,live=true){
  const view=active&&this.through?this.sensors.select.value:'';
  if(!view||!live)this.mode.value='rgb';
  const mode=this.mode.value,mark=view+'-'+mode+'-'+this.ideal;
  if(this.mark===mark)return;
  this.mark=mark;
  this.hud.parentElement.classList.toggle('sensor-feed',!!view);
  this.mode.hidden=this.save.hidden=this.hud.hidden=!view;
  this.hint.hidden=!!view;this.range.hidden=!view||mode==='rgb';
  const contacts=document.getElementById('contact-view');
  if(contacts)contacts.hidden=!!view;
  this.save.textContent={rgb:'Save PNG',depth:'Save NPY',cloud:'Save PLY'}[mode];
  this.save.title={rgb:'Live camera image',depth:'Axial depth in metres · 0 = no return',
    cloud:'XYZ in MuJoCo world metres + RGB'}[mode];
  const range=this.ideal?'Ideal geometry':'D415 · 0.45–10 m · use Ideal for closer objects';
  this.caption=mode==='rgb'?'D415 · RGB':mode==='depth'?
    range+' · yellow near, violet far, black no return · hover for metres':
    range+' · drag to orbit, scroll to zoom';
  this.hud.textContent=this.caption;
  if(this.controls)this.controls.enabled=!!view&&mode==='cloud';
  this.last=null;this.fitCloud=true;
  return true;
 }
 async download(){
  const frame=window.lab.captureRGBD({ideal:this.ideal});
  const type=this.mode.value,ext={cloud:'ply',depth:'npy',rgb:'png'}[type];
  const blob=type==='cloud'?ply(frame):type==='depth'?npy(frame.depth_m):await png(frame.rgb);
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download=frame.view+'-'+frame.time_s.toFixed(3)+'-'+(this.ideal?'ideal':'d415')+'.'+ext;
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 }

 init(){
  if(this.color)return;
  const T=this.T;
  this.camera=new T.PerspectiveCamera(42.5,W/H,.001,20);
  this.color=new T.WebGLRenderTarget(W,H,{samples:this.renderer.getContext().getContextAttributes().antialias?4:0});
  this.depth=new T.WebGLRenderTarget(W,H,{minFilter:T.NearestFilter,magFilter:T.NearestFilter});
  const u=this.u={colors:{value:this.color.texture},depths:{value:this.depth.texture},limited:{value:true},
    focal:{value:H*.5*this.camera.projectionMatrix.elements[5]},heatmap:{value:false},
    scaleXY:{value:new T.Vector2()},screenHeight:{value:H}};
  this.zMat=new T.ShaderMaterial({uniforms:u,side:T.DoubleSide,vertexShader:vertex,fragmentShader:depthShader});
  this.screen=new T.Scene();this.screen.background=new T.Color(0x1a2325);
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({uniforms:u,
    vertexShader:'varying vec2 sampleUV;uniform vec2 scaleXY;void main(){sampleUV=uv;gl_Position=vec4(position.xy*scaleXY,0.,1.);}',
    fragmentShader:screenShader}));
  quad.frustumCulled=false;this.screen.add(quad);
 }
 // There is no readback during normal RGB/depth display. When exploring
 // the cloud, only re-render the sensors if the simulated pose changes.
 sample(live,source,rev,moving,ideal,color,depth){
  this.init();
  const {renderer:r,scene:s,camera:c,T}=this;
  c.position.copy(source.position);c.quaternion.copy(source.quaternion);c.up.copy(source.up);
  c.updateMatrixWorld();
  const hidden=[],oldMaterial=s.overrideMaterial,target=r.getRenderTarget(),bg=s.background;
  const clear=r.getClearColor(new T.Color()),alpha=r.getClearAlpha();
  s.traverseVisible(o=>{
   if(o.userData.physicsOverlay||o.userData.rasterOnly){hidden.push(o);o.visible=false;}
  });
  try{
   if(color)live.render(r,s,c,rev,moving,this.color);
   if(depth){
     this.u.limited.value=!ideal;
     r.setClearColor(0,0);r.setRenderTarget(this.depth);
     s.overrideMaterial=this.zMat;s.background=null;
     r.render(s,c);
   }
  }finally{
   s.overrideMaterial=oldMaterial;s.background=bg;
   r.setClearColor(clear,alpha);r.setRenderTarget(target);
   for(const o of hidden)o.visible=true;
  }
 }
 capture(live,source,rev,time_s,ideal){
  this.last=null;
  this.sample(live,source,rev,false,ideal,true,true);
  const rgb=new Uint8Array(W*H*3),depth_m=new Float32Array(W*H);
  const bytes=new Uint8Array(W*H*4);
  this.renderer.readRenderTargetPixels(this.color,0,0,W,H,bytes);
  for(let y=0,j=0;y<H;y++){
    let p=4*W*(H-1-y);
    for(let x=0;x<W;x++,p+=4){rgb[j++]=bytes[p];rgb[j++]=bytes[p+1];rgb[j++]=bytes[p+2];}
  }
  this.renderer.readRenderTargetPixels(this.depth,0,0,W,H,bytes);
  const values=new Float32Array(bytes.buffer);
  for(let y=0;y<H;y++)depth_m.set(values.subarray(W*(H-1-y),W*(H-y)),W*y);
  return {view:this.sensors.select.value,time_s,ideal,width:W,height:H,rgb,depth_m,...calibration(this.camera)};
 }
 inspect(event){
  if(this.hud.hidden||this.mode.value!=='depth'||!this.depth)return;
  const now=performance.now();
  if(now-this.lastCheck<60)return;
  this.lastCheck=now;
  const rect=event.target.getBoundingClientRect(),scale=Math.min(rect.width/W,rect.height/H);
  const x=Math.floor((event.clientX-rect.left-rect.width/2)/scale+W/2);
  const y=Math.floor((event.clientY-rect.top-rect.height/2)/scale+H/2);
  if(x<0||y<0||x>=W||y>=H){this.hud.textContent=this.caption;return;}
  const rgba=new Uint8Array(4);
  this.renderer.readRenderTargetPixels(this.depth,x,H-1-y,1,1,rgba);
  const z=new Float32Array(rgba.buffer)[0];
  this.hud.textContent='('+x+', '+y+') · '+(z>0?'Depth '+z.toFixed(4)+' m':
     'No return'+(this.ideal?'':' · try Ideal depth for closer surfaces'));
 }
 initCloud(){
  if(this.controls)return;
  const T=this.T;
  this.cloud=new T.Scene();this.cloud.background=this.screen.background;
  const geometry=new T.BufferGeometry();
  geometry.setDrawRange(0,W*H);
  const points=new T.Points(geometry,new T.ShaderMaterial({uniforms:this.u,vertexShader:cloudShader,
    fragmentShader:'varying vec3 colorRGB;void main(){gl_FragColor=vec4(colorRGB,1.);}'}));
  points.frustumCulled=false;this.cloud.add(points);
  this.eye=new T.PerspectiveCamera(42.5,W/H,.001,50);
  this.controls=new this.OrbitControls(this.eye,this.renderer.domElement);
  this.controls.minDistance=.005;this.controls.maxDistance=30;
  this.controls.addEventListener('change',this.dirty);
 }
 frameCloud(){
  // Pivot around the central visible surface, or around a typical return
  // when the middle of the sensor is too close for stereo.
  const values=new Float32Array(W*H);
  this.renderer.readRenderTargetPixels(this.depth,0,0,W,H,new Uint8Array(values.buffer));
  let distance=values[W*(H/2)+W/2];
  if(!distance){
    const list=[];
    for(let i=0;i<values.length;i+=137)if(values[i]>0)list.push(values[i]);
    list.sort((a,b)=>a-b);distance=list[Math.floor(list.length/2)]||values.find(z=>z>0);
  }
  this.eye.position.set(0,0,0);
  this.controls.target.set(0,0,-(distance||1));this.controls.update();
  this.hud.textContent=distance?this.caption:'No depth returns'+(this.ideal?'':' · try Ideal depth');
  this.fitCloud=!distance;
 }
 display(live,source,rev,moving){
  const {renderer:r}=this,mode=this.mode.value;
  const aspect=r.domElement.width/r.domElement.height;
  if(mode!=='cloud'||this.last!==rev){
    this.sample(live,source,rev,moving,this.ideal,mode!=='depth',mode!=='rgb');
    this.last=rev;
    if(mode==='cloud'){
      this.initCloud();
      if(this.fitCloud)this.frameCloud();
    }
  }
  if(mode==='cloud'){
    this.eye.aspect=aspect;
    this.eye.fov=360/Math.PI*Math.atan(H/(2*this.u.focal.value)*Math.max(1,W/H/aspect));
    this.eye.updateProjectionMatrix();
    this.u.screenHeight.value=r.domElement.height;
    r.render(this.cloud,this.eye);
  }else{
    this.u.heatmap.value=mode==='depth';
    this.u.scaleXY.value.set(Math.min(1,W/H/aspect),Math.min(1,aspect*H/W));
    r.render(this.screen,this.camera);
  }
 }
}
