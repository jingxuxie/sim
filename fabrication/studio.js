import * as T from 'three';
import {lighting} from '../live-studio.js';
import {roomShader,screenVertex,aoShader,finishShader,present,jitter} from '../studio-screen.js?v=room3a';

const u=value=>({value}),sunDir=new T.Vector3(-.48,-.37,.79).normalize();
const vertexShader=`
varying vec3 world,wn;
varying vec2 st;
void main(){
  world=(modelMatrix*vec4(position,1.)).xyz;
  wn=(normalMatrix*normal)*mat3(viewMatrix);
  st=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const fragmentShader=`
varying vec3 world,wn;
varying vec2 st;
uniform samplerCube room;
uniform highp sampler3D grade;
uniform sampler2D albedo,metalRough,bump,shadow;
uniform highp sampler2DShadow depthTex;
uniform mat4 lightSpace;
uniform float bias,mm,grain,glaze;
uniform vec2 rangeZ;
uniform float aperture,sequence;
uniform vec4 vessels[2],bay;
uniform vec4 plane;
uniform mat4 reflectionSpace;
uniform sampler2D reflectedView;
uniform vec2 pixels;
uniform bool capturing,hasPlane;
uniform float water;
uniform vec3 base,emission;
uniform vec2 surface;
uniform bool hasMap,hasMR,hasBump,sweep;
${roomShader}
// A softbox casts a tight shadow at contact and a wide penumbra far
// from the blocking surface. Recover mean blocker height from the mip
// pyramid; correct the receiver depth at each sample for sloped panels.
float visible(vec3 uv){
  vec3 dx=dFdx(uv),dy=dFdy(uv);
  float det=dx.x*dy.y-dx.y*dy.x;
  vec2 dz=abs(det)<1.e-14?vec2(0.):vec2(dx.z*dy.y-dy.z*dx.y,dy.z*dx.x-dx.z*dy.x)/det;
  vec4 cover=textureLod(shadow,uv.xy,5.6);
  float height=cover.a/max(.005,dot(cover.rgb,vec3(1.)));
  float separation=height-(.5+(world.z-rangeZ.x)*rangeZ.y);
  float radius=clamp(.52*separation,.00092,.048);
  float angle=6.283185*fract(.618*sequence+52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
  vec2 d=radius*vec2(cos(angle),sin(angle));
  float key=0.;
  for(int i=0;i<12;i++){
    vec2 s=d*sqrt((float(i)+.5)/12.);
    key+=texture(depthTex,uv+vec3(s,dot(dz,s)));
    d=mat2(-.73737,.67549,-.67549,-.73737)*d;
  }
  return key/12.;
}
void main(){
  float above=dot(vec4(world,1.),plane);
  if(capturing && above<.000015)discard;
  vec3 n=normalize(wn)*(gl_FrontFacing?1.:-1.);
  vec3 v=normalize(cameraPosition-world);
  vec3 uv=(lightSpace*vec4(world,1.)).xyz*.5+.5;
  float weight=1.-smoothstep(.434,.5,max(abs(uv.x-.5),abs(uv.y-.5)));
  if(sweep){
    float u=-log2(mm);
    float shade=weight*(.46*textureLod(shadow,uv.xy,u+3.6).r+
      .34*textureLod(shadow,uv.xy,u+5.95).g+.29*textureLod(shadow,uv.xy,u+8.).b);
    gl_FragColor=vec4(studioBench(world.xy,shade),.93);
    return;
  }
  uv.z-=bias/max(.24,abs(dot(vec3(-.48,-.37,.79),n)));
  float key=mix(1.,visible(uv),weight);
  vec3 tint=base;
  if(hasMap)tint*=texture(albedo,st).rgb;
  vec2 mr=surface;
  if(hasMR)mr*=texture(metalRough,st).bg;
  if(hasBump){
    vec3 q=texture(bump,st).xyz*2.-1.;
    vec3 p=cross(dFdy(world),n),r=cross(n,dFdx(world));
    vec3 U=p*dFdx(st.x)+r*dFdy(st.x),W=p*dFdx(st.y)+r*dFdy(st.y);
    float unit=inversesqrt(max(1.e-24,max(dot(U,U),dot(W,W))));
    n=normalize(n+.6*(U*q.x+W*q.y)*unit);
  }
  float m=mr.x,r=clamp(mr.y,.026,1.);
  float width=r*r,spread=width*mix(width,1.,grain*.46);
  float rim=pow(1.-clamp(abs(dot(n,v)),0.,1.),5.);
  vec3 f0=mix(vec3(.04),tint,m),f=mix(f0,max(vec3(1.-r),f0),rim);
  vec3 d=normalize(mix(reflect(-v,n),n,spread));
  float lod=clamp(.5*log2(1.e4*spread),0.,7.);
  vec3 reflected=textureLod(room,vec3(d.x,d.z,-d.y),lod).rgb;
  vec3 light=irradiance(n,key);
  vec3 spec=f*reflected*(.78+.22*key);
  if(bay.w!=0. && abs(world.x)<.509 && world.y>-.593 && world.z>.808 && world.z<1.44){
    vec3 delta=bay.xyz-world;
    float inside=1.-smoothstep(.65,.85,length(delta));
    light*=1.-.72*inside;
    spec*=1.-.58*inside;
    if(bay.w>0.){
      float glow=inside*(.28+max(0.,dot(n,normalize(delta))))/(.28+dot(delta,delta));
      light+=glow*vec3(.76,.72,.56);
      spec+=glow*.22*f;
    }
  }
  if(glaze>0.){
    // Energy-conserving alpha for several nested surfaces (the inner and
    // outer glass wall, fluid and etched legends). Keep the rim reflective.
    float opacity=clamp(1.-glaze+.91*rim+.20*dot(spec,vec3(.3333)),.07,.95);
    vec3 value=.66*(1.-glaze)*tint*light+spec;
    if(water>0.){
      // The refracting surface sees the bench without the front wall and
      // legends. Approximate the displacement of a ray inside the water,
      // including the reversal close to a grazing edge.
      float nv=max(0.,dot(n,v));
      vec3 ray=refract(-v,n,1./1.333);
      vec2 offset=(viewMatrix*vec4(ray+v,0.)).xy;
      vec2 coord=gl_FragCoord.xy/pixels+min(water/length(cameraPosition-world),.85)*offset*vec2(pixels.y/pixels.x,1.);
      vec3 background=textureLod(reflectedView,clamp(coord,vec2(.001),vec2(.999)),0.).rgb;
      float edge=1.-smoothstep(.03,.54,nv);
      float fresnel=mix(.0204,1.,rim); // normal-incidence air/water IOR
      vec3 transmitted=background*(.94-.76*edge);
      // In a narrow jet or suspended drop the ray exits on a second
      // curved boundary, often looking completely outside the camera view.
      if(water<=.11){
        vec3 exitNormal=normalize(n-2.*dot(ray,n)*ray);
        vec3 through=refract(ray,-exitNormal,1.333);
        if(dot(through,through)>.5){
          vec3 lens=textureLod(room,vec3(through.x,through.z,-through.y),.8).rgb;
          transmitted=mix(transmitted,display(lens)*(1.-.88*edge),water<.07?.28:.61);
        }
      }
      gl_FragColor=vec4(transmitted+display(fresnel*reflected),.94);
    }else gl_FragColor=vec4(display(value/max(opacity,.06)),opacity);
  }else{
    vec3 value=emission+(1.-m)*tint*light+spec;
    float local=(.09+m*.40+.24*rim)*(1.-smoothstep(.13,.53,r));
    if(aperture>=0. && abs(world.x)<.195 && abs(world.z-1.01)<.167 && world.y>0. && world.y<.40){
      float spill=mix(.024,.64,aperture)/(1.+55.*world.y*world.y);
      value*=mix(1.,spill,smoothstep(0.,.018,world.y));
      local*=.4+.6*aperture;
    }
    // Contact rings below transparent vessels don't appear in opaque depth.
    for(int i=0;i<2;i++)if(vessels[i].w>0. && wn.z>.85){
      vec3 p=(world-vessels[i].xyz)/vessels[i].w;
      float r=length(p.xy);
      float dark=.25*(1.-smoothstep(.68,1.42,r))+.22*exp(-15.*abs(r-.94));
      value*=1.-dark*exp(-8.*abs(p.z));
    }
    vec3 rgb=display(value);
    if(hasPlane && abs(above)<.000026 && dot(n,plane.xyz)>.975 && m>.65){
      vec4 p=reflectionSpace*vec4(world,1.);
      vec2 uv=p.xy/p.w*.5+.5;
      vec4 hit=textureLod(reflectedView,uv,clamp(24.*r-.4,0.,5.));
      float blend=m*(1.-smoothstep(.04,.40,r));
      rgb=mix(rgb,rgb*(1.-hit.a)+hit.rgb*sqrt(f),blend);
      local*=1.-blend;
    }
    gl_FragColor=vec4(rgb,capturing?1.:1.-min(.88,local));
  }
}`;

export async function setupStudio(renderer,scene,camera){
  const env=await lighting(),n=2048;
  scene.background=new T.Color(.063,.065,.067);
  const shadow=new T.WebGLRenderTarget(n,n,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
  const depth=shadow.depthTexture=new T.DepthTexture(n,n,T.UnsignedIntType);
  depth.compareFunction=T.LessEqualCompare;depth.minFilter=depth.magFilter=T.LinearFilter;
  const lights={bay:u(new T.Vector4(0,0,0,0)),room:u(env.room),grade:u(env.grade),lightSpace:u(new T.Matrix4()),depthTex:u(depth),shadow:u(shadow.texture),
    roomScale:u(1),mm:u(1),bias:u(0),rangeZ:u(new T.Vector2()),aperture:u(-1),sequence:u(0),
    vessels:u([new T.Vector4(),new T.Vector4()]),plane:u(new T.Vector4()),
    reflectionSpace:u(new T.Matrix4()),reflectedView:u(null),capturing:u(false),hasPlane:u(false),pixels:u(new T.Vector2())};
  function finish(m,ground=false){
    // Broad columns, narrow jets and bead-like drops have different lensing.
    const water=({water:.115,clearwater:.19,jetwater:.064,dropwater:.11})[m.name]||0;
    const glass=water?1:({amber:.44,glass:.988,acrylic:.967})[m.name] || (m.transmission>.5?m.transmission:0);
    const uniforms={...lights,base:u(m.color),surface:u(new T.Vector2(m.metalness||0,m.roughness??.48)),
      emission:u(m.emissive?.clone().multiplyScalar(m.emissiveIntensity)||new T.Color(0)),
      grain:u((m.anisotropy||0)**2),glaze:u(glass),sweep:u(ground),water:u(water),
      hasMap:u(!!m.map),hasBump:u(!!m.normalMap),hasMR:u(!!m.roughnessMap),
      albedo:u(m.map),bump:u(m.normalMap),metalRough:u(m.roughnessMap)};
    return new T.ShaderMaterial({name:m.name,vertexShader,fragmentShader,uniforms,
      side:glass?T.FrontSide:T.DoubleSide,transparent:!!glass,depthWrite:!glass});
  }
  const floor=new T.Mesh(new T.PlaneGeometry(110,110),finish(new T.MeshStandardMaterial(),true));scene.add(floor);
  const sun=new T.OrthographicCamera(-1,1,1,-1,.01,21);
  sun.up.set(0,0,1);
  const caster=new T.ShaderMaterial({vertexShader,side:T.DoubleSide,
    uniforms:{baseZ:u(0),rangeZ:lights.rangeZ},fragmentShader:`varying vec3 world;uniform float baseZ;uniform vec2 rangeZ;
    void main(){float z=world.z-baseZ;
      float near=1.-smoothstep(.012,.145,z),far=smoothstep(.33,1.12,z);
      gl_FragColor=vec4(near,1.-near-far,far,clamp(.5+(world.z-rangeZ.x)*rangeZ.y,0.,1.));}`});
  const frame=new T.WebGLRenderTarget(1,1,{samples:Math.min(4,renderer.capabilities.maxSamples)});
  frame.texture.colorSpace=T.SRGBColorSpace;
  frame.depthTexture=new T.DepthTexture(1,1,T.UnsignedIntType);
  const ao=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  const refined=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  refined.texture.colorSpace=T.SRGBColorSpace;
  const post={depth:u(frame.depthTexture),colors:u(frame.texture),aoMap:u(ao.texture),refined:u(refined.texture),
    size:u(new T.Vector2()),aoSize:u(new T.Vector2()),limits:u(new T.Vector2()),focal:u(0),sequence:u(0)};
  const effect=fragmentShader=>new T.ShaderMaterial({vertexShader:screenVertex,fragmentShader,uniforms:post,depthTest:false,depthWrite:false});
  const occlude=effect(aoShader),one=effect(finishShader),mix=effect(finishShader),show=effect(present);
  mix.transparent=true;
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),one);quad.frustumCulled=false;
  let sample=-1,focus=new T.Vector3(),exclude=[],dirty=true,lastShadow=0;
  const materials=new Map();
  let door,vessels,reflector;
  const reflected=new T.WebGLRenderTarget(512,512,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
  reflected.texture.colorSpace=T.SRGBColorSpace;
  const virtual=camera.clone(), V=(...xyz)=>new T.Vector3(...xyz);
  // These two flat, polished surfaces reveal geometry outside the main
  // camera frustum. Capture only when visible at working distances, once
  // per change of pose rather than once per antialiasing sample.
  function capture(){
    lights.hasPlane.value=false;
    if(vessels.length){
      const hidden=[...vessels.map(([body])=>body),...exclude].filter(o=>o!==floor&&o.visible);
      for(const o of hidden)o.visible=false;
      lights.pixels.value.set(frame.width,frame.height);
      lights.reflectedView.value=null;
      renderer.setRenderTarget(reflected);renderer.render(scene,camera);
      lights.reflectedView.value=reflected.texture;
      for(const o of hidden)o.visible=true;
      return;
    }
    if(!reflector)return;
    const {normal:n,origin:o,range}=reflector();
    if(camera.position.distanceTo(o)>range)return;
    const height=camera.position.clone().sub(o).dot(n);
    if(height<=0)return;
    virtual.copy(camera,false);
    virtual.position.addScaledVector(n,-2*height);
    virtual.up.set(0,1,0).applyQuaternion(camera.quaternion).reflect(n);
    virtual.lookAt(camera.getWorldDirection(V()).reflect(n).add(virtual.position));
    virtual.updateMatrixWorld(true);
    lights.plane.value.set(n.x,n.y,n.z,-n.dot(o));
    lights.reflectionSpace.value.multiplyMatrices(virtual.projectionMatrix,virtual.matrixWorldInverse);
    lights.reflectedView.value=null;lights.capturing.value=true;
    const background=scene.background;
    scene.background=null;floor.visible=false;
    renderer.setClearColor(0,0);renderer.setRenderTarget(reflected);renderer.render(scene,virtual);
    scene.background=background;
    lights.reflectedView.value=reflected.texture;lights.capturing.value=false;lights.hasPlane.value=true;
  }
  function configure(root,z,meta){
    lights.bay=root.userData.bayLight||u(new T.Vector4(0,0,0,0));
    lights.roomScale.value=({door:2.25,fridge:3.7,beaker:1.36,mla:3.3,etcher_2:2.65,
      sink_1:3.55,sink_2:3.55,multi_hotplate:1.55})[meta.key]||1;
    door=meta.key==='door'?root.getObjectByName('door'):null;
    vessels=(meta.liquid?.containers||[]).map(v=>[root.getObjectByName(v.body),v.inner_radius_m+.001]);
    for(const t of meta.dispense?.targets||[])if(t.kind==='container')
      vessels.push([root.getObjectByName(t.name),t.radius_m+.001]);
    reflector=null;
    if(meta.key==='spin'){
      const origin=root.getObjectByName(meta.spin.spindle).getWorldPosition(V()),normal=V(0,0,1);
      origin.z-=.006; // seat stands 6 mm proud of the bowl floor
      const lid=root.getObjectByName(meta.spin.lid);
      reflector=()=>({origin,normal,range:lid.getWorldPosition(V()).distanceTo(origin)<.053?0:1.15});
    }
    if(meta.key==='mirror'){
      const plate=root.getObjectByName(meta.beam.mirror_body);
      const center=plate.worldToLocal(V(...meta.beam.nominal_path_m[1]));
      reflector=()=>({origin:plate.localToWorld(center.clone()),
        normal:V(0,0,-1).transformDirection(plate.matrixWorld),range:.6});
    }
    lights.aperture.value=-1;
    for(const v of lights.vessels.value)v.w=0;
    for(const [original,derived] of materials){
      for(const m of [original,derived])m.dispose();
      for(const tex of [original.map,original.normalMap,original.roughnessMap])tex?.dispose();
    }
    materials.clear();
    floor.position.z=caster.uniforms.baseZ.value=z;
    exclude=[floor];
    root.traverse(o=>{
      if(!o.isMesh)return;
      const src=o.material;
      if(!src.isMeshStandardMaterial){exclude.push(o);return;}
      if(!materials.has(src))materials.set(src,finish(src));
      o.material=materials.get(src);
      if(o.material.transparent){
        o.renderOrder=src.name.endsWith('water')?1:2;exclude.push(o);
      }
    });
    dirty=true;sample=-1;lastShadow=0;
  }
  function draw(changed,moving,aim){
    const w=renderer.domElement.width,h=renderer.domElement.height;
    if(frame.width!==w||frame.height!==h){
      frame.setSize(w,h);refined.setSize(w,h);ao.setSize(Math.ceil(w/2),Math.ceil(h/2));
      post.size.value.set(w,h);post.aoSize.value.set(ao.width,ao.height);
      moving=true;
    }
    const range=camera.position.distanceTo(aim),radius=T.MathUtils.clamp(.64*range,.012,5);
    dirty ||= changed;
    if(dirty&&performance.now()-lastShadow>80||!lastShadow||
       focus.distanceTo(aim)>.2*radius||sun.right>1.45*radius||sun.right<.69*radius){
      focus.copy(aim);sun.position.copy(aim).addScaledVector(sunDir,10);
      sun.left=sun.bottom=-radius;sun.right=sun.top=radius;
      sun.lookAt(aim);sun.updateProjectionMatrix();sun.updateMatrixWorld();
      lights.lightSpace.value.multiplyMatrices(sun.projectionMatrix,sun.matrixWorldInverse);
      lights.mm.value=2000*radius/n;
      lights.bias.value=(.000008+radius*4.4/n)/(sun.far-sun.near);
      lights.rangeZ.value.set(aim.z,.40/radius);
      const background=scene.background,hidden=exclude.filter(o=>o.visible);
      for(const o of hidden)o.visible=false;
      scene.background=null;scene.overrideMaterial=caster;
      renderer.setClearColor(0,0);renderer.setRenderTarget(shadow);renderer.render(scene,sun);
      scene.overrideMaterial=null;scene.background=background;
      for(const o of hidden)o.visible=true;
      dirty=false;lastShadow=performance.now();changed=true;
    }
    if(changed||moving)sample=0;
    else if(sample>=jitter.length)return;
    else sample++;
    if(door)lights.aperture.value=T.MathUtils.clamp(1.3*(1-door.matrixWorld.elements[0]),0,1);
    for(const [i,[body,r]] of vessels.entries()){
      const e=body.matrixWorld.elements;
      lights.vessels.value[i].set(e[12],e[13],e[14],r);
    }
    post.sequence.value=lights.sequence.value=sample;
    if(!sample)capture();
    const proj=camera.projectionMatrix.elements;
    if(sample){const [x,y]=jitter[sample-1];proj[8]=x/(4.5*w);proj[9]=y/(4.5*h);}
    post.limits.value.set(camera.near,camera.far);
    post.focal.value=h*.5*proj[5];
    floor.visible=camera.position.z>floor.position.z;
    renderer.setRenderTarget(frame);renderer.render(scene,camera);
    proj[8]=proj[9]=0;
    function run(pass,out){
      quad.material=pass;renderer.setRenderTarget(out);renderer.render(quad,camera);
    }
    run(occlude,ao);
    if(sample){
      renderer.autoClear=sample===1;run(mix,refined);renderer.autoClear=true;
    }
    run(sample?show:one,null);
  }
  return {configure,draw};
}
