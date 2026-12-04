// Units match the advanced model: world-space millimeters, Z up.
import * as T from 'three';
import {OrbitControls} from '../vendor/three/OrbitControls.js';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';
import {lighting} from '../live-studio.js?v=live2';
import {shape,matrix} from '../optics/geometry.mjs?v=2';
import {vertexShader as template,decals} from '../optics/pbr.mjs?v=6';
import {Faces} from './section.mjs';

const V=(...v)=>new T.Vector3(...v), uni=value=>({value});
const sunDir=V(-.48,-.37,.79).normalize();
const castHeight=`
 float near=1.-smoothstep(15.,180.,world.z);
 float far=smoothstep(350.,1100.,world.z);
 gl_FragColor=vec4(near,1.-near-far,far,1.);
`;
const vertexShader='flat varying vec4 dimensions; flat varying vec3 shaft;varying vec3 radial;\n'+
 template.replace('local=p;',`local=p; dimensions=size;
  shaft=instanceMatrix[2].xyz; radial=mat3(instanceMatrix)*vec3(p.xy,0.);`);
const shared=`
 varying vec3 world,norm,tint,local;
 flat varying vec4 style;
 varying vec2 tex;
 uniform sampler2D atlas;
 uniform int mode;  // 0 solid, 1 label, 2 glass, 3 contacts, 4 floor
 uniform vec4 cut;
`;
const pickShader=shared+`
 uniform bool casting;
 void main(){
   if(dot(cut.xyz,world)<cut.w)discard;
   if(mode==1&&texture(atlas,tex).a<.18) discard;
   if(casting){
     // Three height bands of coverage, filtered at different scales on
     // the floor. This avoids a sharp silhouette of a 2 m tall gantry.
     ${castHeight}
     return;
   }
   gl_FragColor=vec4(mod(style.w,256.)/255.,floor(style.w/256.)/255.,0.,1.);
 }`;
const shadeShader=shared+`
 flat varying vec4 dimensions;
 flat varying vec3 shaft;
 varying vec3 radial;
 uniform int formula;
 uniform samplerCube room;
 uniform highp sampler3D grade;
 uniform highp sampler2DShadow keyDepth;
 uniform sampler2D footprint;
 uniform mat4 sun;
 uniform float texel,bias,mm;
 const vec3 sunDir=vec3(-.48,-.37,.79);
 float visible(vec3 n,float spread){
   vec3 st=(sun*vec4(world,1.)).xyz*.5+.5;
   float edge=max(abs(st.x-.5),abs(st.y-.5));
   if(edge>.5) return 1.;
   st.z-=bias/max(.25,abs(dot(sunDir,n)));
   vec2 a=vec2(1.,.46)*spread, b=vec2(-a.y,a.x);
   float key=.2*(texture(keyDepth,st)+texture(keyDepth,st+vec3(a,0.))+
      texture(keyDepth,st-vec3(a,0.))+texture(keyDepth,st+vec3(b,0.))+
      texture(keyDepth,st-vec3(b,0.)));
   return mix(key,1.,smoothstep(.42,.5,edge));
 }
 void main(){
   if(mode<3&&dot(cut.xyz,world)<cut.w)discard;
   vec3 view=normalize(cameraPosition-world),n=normalize(norm);
   float facing=abs(dot(n,view));
   if(mode==3){
     gl_FragColor=vec4(.02,.79,.68,.21+.44*pow(1.-facing,3.));
     return;
   }
   if(mode==4){
     // A seamless studio sweep, with near-ground darkening added by the
     // depth-aware pass. Fade the cast shadow smoothly at the map limits.
     vec2 uv=(sun*vec4(world,1.)).xy*.5+.5;
     float scale=-log2(mm);
     float shade=.32*textureLod(footprint,uv,scale+4.).r+
                 .35*textureLod(footprint,uv,scale+6.6).g+
                 .33*textureLod(footprint,uv,scale+8.45).b;
     shade*=1.-smoothstep(.42,.50,max(abs(uv.x-.5),abs(uv.y-.5)));
     vec3 bg=mix(vec3(.039,.061,.085),vec3(.31,.373,.448),
                 smoothstep(.018,.54,abs(view.z)));
     bg*=.91+.09*clamp(1.-.00017*length(world.xy),0.,1.);
     gl_FragColor=vec4(bg*(1.-1.43*shade),.79);
     return;
   }
   if(dot(n,view)<0.)n=-n;
   float key=visible(n,texel*1.55),m=style.x,r=style.y;
   vec3 albedo=tint;
   if(mode==1){
     vec4 c=texture(atlas,tex);
     if(c.a<.25)discard;
     albedo=c.rgb;m=.1;r=.61;
   }
   // Rolled edge highlight on each turned shoulder, including the bore.
   if(formula>=2){
     float R=length(local.xy),z=local.z;
     float hi=formula==2?dimensions.x:mix(dimensions.x,dimensions.w,z/dimensions.z+.5);
     float lo=formula==2?dimensions.w:0.;
     bool bore=lo>0.&&R<.5*(lo+hi);
     float gap=bore?R-lo:hi-R,end=.5*dimensions.z-abs(z);
     float bevel=min(min(.17*dimensions.z,.18*(hi-lo)),clamp(.017*hi,.095,.38));
     float pixel=length(fwidth(local));
     float gain=(1.-smoothstep(.9,3.,pixel/max(.001,bevel)));
     if(max(gap,end)<bevel&&R>.0001&&gain>0.){
       vec3 nr=(bore?-1.:1.)*normalize(radial);
       vec3 blend=normalize(nr*(bevel-max(0.,gap))+shaft*sign(z)*(bevel-max(0.,end)));
       if(dot(blend,n)<0.)blend=-blend;
       n=normalize(mix(n,blend,gain));
     }
   }
   if(style.z==2.&&n.z>.985){
     vec2 grid=mod(world.xy+12.5,25.)-12.5;
     float dist=length(grid),aa=max(.075,.56*length(fwidth(world.xy)));
     float bore=(1.-smoothstep(2.65-aa,2.65+aa,dist))*(1.-smoothstep(4.,8.,aa));
     float lip=(1.-smoothstep(.10,.33+aa,abs(dist-2.9)))*min(1.,.82/aa);
     n=normalize(n-vec3(grid,0.)*.24*lip);
     albedo=mix(albedo,vec3(.003),bore); m*=1.-bore;r=mix(r,.9,bore);
   }
   if(m>.45){
     // Circumferential lathe marks, or a linear brushed finish.
     vec3 t=local*vec3(.44,8.,8.);
     if(formula>=2)t=vec3(length(local.xy)*8.,local.z*8.,.12*local.x);
     float detail=1.-smoothstep(.5,2.,length(fwidth(t)));
     float noise=detail*(fract(sin(dot(floor(t),vec3(7.72,42.6,93.5)))*1719.63)-.5);
     r=clamp(r+.102*noise,.035,.99);albedo*=1.+.054*noise;
   }
   vec3 d=normalize(mix(reflect(-view,n),n,r*r*r*r));
   float lod=clamp(log2(max(1.,100.*r*r)),0.,7.);
   vec3 reflected=textureLod(room,vec3(d.x,d.z,-d.y),lod).rgb;
   float rim=pow(1.-clamp(facing,0.,1.),5.);
   vec3 f0=mix(vec3(.044),albedo,m);
   vec3 fresnel=mix(f0,max(vec3(1.-r),f0),rim);
   // Two extended light banks to either side of the instrument. The
   // low grazing highlights describe milled metal even on vertical walls.
   float angle=r*r, width=.102+.89*angle;
   vec2 dx=vec2(dot(d.xy,vec2(.784,-.62)),dot(d.xy,vec2(.126,.992)));
   float height=1.-smoothstep(.48,.61+angle,abs(d.z-.14));
   vec2 bank=(1.-smoothstep(vec2(.047),vec2(width),abs(dx)))*
             vec2(step(d.x,0.),step(0.,d.x))*height/(1.+12.*angle);
   reflected=.92*reflected+bank.x*vec3(3.6,3.25,2.85)+bank.y*vec3(2.5,2.95,3.5);
   float sky=1.09-.226*n.x+1.01*n.z+.23*n.x*n.z+.54*n.x*n.y+.39*n.z*n.z;
   vec3 light=max(.27,sky)*mix(vec3(.42,.51,.62),vec3(.91,.89,.86),key*.8+.18);
   vec3 linear=(1.-m)*albedo*light+reflected*fresnel*(.68+.32*key);
   vec3 u=sqrt(clamp(linear/(linear+.49),0.,1.));
   // Blender display lookup is sRGB; write linear color to an sRGB
   // render target so that MSAA and alpha blending use linear light.
   vec3 rgb=texture(grade,u*(31./32.)+(.5/32.)).rgb;
   rgb=mix(rgb/12.92,pow((rgb+.055)/1.055,vec3(2.4)),step(.04045,rgb));
   float gloss=(m*.66+.30*rim)*(1.-smoothstep(.17,.47,r));
   gl_FragColor=vec4(rgb,mode==2?mix(style.z,1.,rim*.6):1.-gloss);
 }`;

// Contact shadows adapt continuously from a meter-scale floor to a
// sub-millimeter STM probe. Only the occlusion signal is subsampled;
// scene color/depth remain at native device pixels, including in motion.
const screenVertex='void main(){gl_Position=vec4(position.xy,0.,1.);}';
const screenShared=`
 uniform sampler2D depth,colors,aoMap;
 uniform vec2 size,aoSize,limits;
 uniform float sequence;
 float distanceAt(vec2 at){
   float z=texture(depth,at).r;
   return limits.x/(1.-z*(1.-limits.x/limits.y));
 }`;
const aoShader=screenShared+`
 uniform float focal;
 vec3 surface(vec2 p){
   float z=distanceAt((floor(p)+.5)/size);
   return vec3((floor(p)+.5-.5*size)*z/focal,-z);
 }
 vec3 axis(vec2 p,vec2 step,vec3 c){
   vec3 l=c-surface(p-step), r=surface(p+step)-c;
   if(any(lessThan(p-step,vec2(0))))return r;
   if(any(greaterThan(p+step,size)))return l;
   return abs(l.z)<abs(r.z)?l:r;
 }
 vec2 pixel(vec3 c){return .5+c.xy*(focal/size)/(-c.z);}
 // Integrate reflections of the local mechanism at half resolution.
 // Missing rays keep the prefiltered room reflection; reject silhouettes
 // as surfaces if refinement cannot locate an actual depth intersection.
 vec3 bounce(vec3 c,vec3 n,float scale,vec4 self){
   float strength=1.-self.a;
   if(strength<.04)return vec3(0.);
   vec3 ray=reflect(normalize(c),n);
   c+=n*scale*1.2;
   float lo=0.,end=scale*1.8;
   for(int i=0;i<20;i++){
    vec3 hit=c+end*ray;
    if(-hit.z<limits.x)break;
    vec2 uv=pixel(hit);
    float edge=max(abs(uv.x-.5),abs(uv.y-.5));
    if(edge>=.498)break;
    if(-hit.z>distanceAt(uv)){
     for(int j=0;j<5;j++){
      float mid=.5*(lo+end);
      hit=c+mid*ray;
      uv=pixel(hit);
      if(-hit.z>distanceAt(uv))end=mid;else lo=mid;
     }
     float gap=abs(-hit.z-distanceAt(uv));
     float w=strength*(1.-smoothstep(.39,.49,edge))*
             (1.-smoothstep(scale,scale*5.+end*.028,gap))*
             (1.-smoothstep(.32,1.,end/(-c.z)));
     vec3 other=texture(colors,uv).rgb;
     vec3 tint=clamp(sqrt(self.rgb/max(.06,max(self.r,max(self.g,self.b)))),.22,1.);
     return w*(tint*other-self.rgb);
    }
    lo=end;end=1.31*end+scale;
   }
   return vec3(0.);
 }
 void main(){
   vec2 p=floor(gl_FragCoord.xy*size/aoSize)+.5;
   vec3 c=surface(p);
   vec3 n=normalize(cross(axis(p,vec2(1,0),c),axis(p,vec2(0,1),c)));
   float radius=.084*size.y,scale=-c.z/focal;
   float angle=6.28318*fract(.618*sequence+52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
   float shadow=0.;
   for(int i=0;i<20;i++){
     float k=(float(i)+.55)*.05;
     angle+=2.39996;
     vec2 at=p+(1.+radius*k*k)*vec2(cos(angle),sin(angle));
     if(any(lessThan(at,vec2(0)))||any(greaterThan(at,size))) continue;
     vec3 v=(surface(at)-c)/scale;
     float d=length(v);
     shadow+=max(dot(n,v)-.17-.053*d,0.)/max(.6,d)*
             (1.-smoothstep(.55*radius,1.8*radius,d));
   }
   float visibility=clamp(exp(-.32*shadow),.24,1.);
   vec3 delta=bounce(c,n,scale,texture(colors,p/size));
   gl_FragColor=vec4(vec3(128./255.)+.55*delta,visibility);
 }`;
const finishShader=screenShared+`
 void main(){
   vec2 uv=gl_FragCoord.xy/size;
   float z=distanceAt(uv);
   vec4 src=texture(colors,uv);
   vec3 color=src.rgb;
   if(z<limits.y*.994){
     // Bilateral reconstruction: avoid dark outlines spilling from
     // background geometry onto the silhouette of a thin probe.
     vec2 origin=(floor(uv*aoSize)+.5)/aoSize;
     vec4 a=.08*vec4(0.,0.,0.,1.);
     float w=.08;
     for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
       vec2 st=origin+vec2(x,y)/aoSize;
       float dz=abs(distanceAt(st)-z)/max(z,.001);
       float k=(1.-smoothstep(.004,.016,dz))/(1.+length((uv-st)*aoSize));
       a+=(texture(aoMap,st)-vec4(vec3(128./255.),0.))*k;w+=k;
     }
     a/=w;
     color=max(color*.32,color+a.rgb*min(1.6,10.*(1.-src.a)))*a.w;
   }
   gl_FragColor=vec4(color,1./max(1.,sequence));
   #include <colorspace_fragment>
 }`;
const present=`
 uniform sampler2D refined;
 uniform vec2 size;
 void main(){
   gl_FragColor=vec4(texture(refined,gl_FragCoord.xy/size).rgb,1.);
   #include <colorspace_fragment>
 }`;
const jitter=[[1,-3],[-1,3],[-3,-1],[3,1],[-2,-4],[2,4],[4,-2],[-4,2]];

class Batch {
  constructor(geometry,formula,mode,view){
    this.geo=geometry;this.mode=mode;this.items=[];
    const uniforms={...view.uniforms,formula:uni(formula),mode:uni(mode)};
    const setup={vertexShader,uniforms,side:T.DoubleSide};
    this.paint=new T.ShaderMaterial({...setup,fragmentShader:shadeShader,
      transparent:mode===2||mode===3, depthWrite:mode!==2&&mode!==3,
      depthTest:mode!==3, side:mode===3?T.FrontSide:T.DoubleSide,forceSinglePass:true});
    this.flat=new T.ShaderMaterial({...setup,fragmentShader:pickShader});
  }
  init(parent){
    const n=this.items.length, g=this.geo;
    for(const k of ['size','props','rect'])g.setAttribute(k,new T.InstancedBufferAttribute(new Float32Array(n*4),4));
    this.obj=new T.InstancedMesh(g,this.paint,n);
    this.obj.frustumCulled=false;
    this.obj.renderOrder=this.mode===3?5:0;
    parent.add(this.obj);
  }
  arrange(hidden,contacts,frustum){
    const mesh=this.obj;mesh.count=0;
    let layout=false,motion=false;
    for(const item of this.items){
      const off=this.mode===3?!contacts:hidden.has(item.body);
      if(off||!frustum.intersectsSphere(item.bound)){item.id=-1;continue;}
      const i=mesh.count++;
      if(i!==item.id){
        item.id=i; item.dirty=true; layout=true;
        mesh.setColorAt(i,item.tint);
        this.geo.attributes.size.array.set(item.dim,4*i);
        this.geo.attributes.props.array.set(item.style,4*i);
        if(item.label)this.geo.attributes.rect.array.set(item.label,4*i);
      }
      if(item.dirty){
        mesh.setMatrixAt(i,item.world);motion=true;item.dirty=false;
      }
    }
    mesh.visible=Boolean(mesh.count);
    if(motion)mesh.instanceMatrix.needsUpdate=true;
    if(!layout)return;
    for(const k of ['size','props','rect'])this.geo.attributes[k].needsUpdate=true;
    mesh.instanceColor.needsUpdate=true;
  }
  dispose(){
    this.obj.removeFromParent();this.obj.dispose();
    this.geo.dispose();this.paint.dispose();this.flat.dispose();
  }
}

function geometry(view,spec){
  const batches=new Map(), floor={id:null,draw:[],hit:[]};
  const get=(key,make,formula,mode)=>{
    key+=','+mode;
    if(!batches.has(key))batches.set(key,new Batch(make(),formula,mode,view));
    return batches.get(key);
  };
  const all=spec.bodies;
  for(let index=0;index<=all.length;index++){
    const body=all[index]||floor;
    const group={body,id:body.id,world:new T.Matrix4(),items:[]};
    view.groups.set(body.id,group);
    function add(batch,dim,local,style,tint,label){
      const f=batch.paint.uniforms.formula.value;
      const [x,y,z,t]=dim;
      if(!batch.geo.boundingSphere)batch.geo.computeBoundingSphere();
      const bounds=f>=2?new T.Sphere(V(),Math.hypot(Math.max(x,t),z*.5)):
        (f||x!==1||y!==1||z!==1)?new T.Sphere(V(),Math.hypot(x,y,z)*.5):
        batch.geo.boundingSphere;
      const item={batch,dim,body:body.id,local,style,tint,label,bounds,bound:bounds.clone(),
                  world:new T.Matrix4()};
      batch.items.push(item);group.items.push(item);
      return item;
    }
    if(body===floor){
      const batch=get('floor',()=>new T.PlaneGeometry(),0,4);
      add(batch,[48000,48000,1,0],new T.Matrix4().makeTranslation(0,0,-.02),
          [0,1,1,0],new T.Color(0xffffff));
      break;
    }
    // Combine unique tube runs per rigid body/finish; the remaining
    // fasteners, cylinders and covers share instanced templates.
    const combined=new Map();
    for(const [idx,p,q,name] of [...body.draw,...body.hit]){
      const k=spec.shapes[idx][0],hit=!name;
      const [color,m,r,alpha=1]=spec.materials[name]||['#eeeeee',0,.5];
      const mode=hit?3:k==='label'?1:alpha<1?2:0;
      const style=[m,r,name==='holes'||name==='blackholes'?2:alpha,index+1];
      const tint=new T.Color(color),local=matrix(p,q);
      const {make,key,formula,dim}=shape(spec,idx,false,hit);
      if(k==='cable'){
        if(!combined.has(name))combined.set(name,{list:[],style,tint,mode});
        combined.get(name).list.push(make().applyMatrix4(local));
      }else{
        const item=add(get(key,make,formula,mode),dim,local,style,tint,view.atlas.labels.get(idx));
        item.solid=k==='box'||k==='cyl'||k==='ring';
      }
    }
    for(const [name,{list,style,tint,mode}] of combined){
      add(get(body.id+':'+name,()=>mergeGeometries(list),0,mode),
          [1,1,1,0],new T.Matrix4(),style,tint);
    }
  }
  for(const batch of batches.values())batch.init(view.model);
  return Array.from(batches.values());
}

export class View {
  constructor(container,onPick){
    this.renderer=new T.WebGLRenderer({alpha:false,powerPreference:'high-performance'});
    const r=this.renderer,canvas=r.domElement;
    container.append(canvas);this.container=container;
    Object.assign(canvas.style,{display:'block',width:'100%',height:'100%'});
    this.scene=new T.Scene();this.passScene=new T.Scene();
    this.scene.background=new T.Color(.037,.057,.082);
    this.model=new T.Group();this.scene.add(this.model);
    this.robotCaster=new T.ShaderMaterial({
      vertexShader:`varying vec3 world;
        void main(){world=(modelMatrix*vec4(position,1.)).xyz;
                    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
      fragmentShader:`varying vec3 world;void main(){${castHeight}}`});
    this.camera=new T.PerspectiveCamera(42,1,1,36000);
    this.camera.up.set(0,0,1);this.camera.position.set(0,-2000,800);
    this.controls=new OrbitControls(this.camera,canvas);
    this.controls.zoomToCursor=true;
    this.controls.minDistance=.35;this.controls.maxDistance=14500;
    this.controls.addEventListener('change',()=>this.draw());
    this.scene.add(new T.HemisphereLight(0xfffafa,0xb0bdc8,.76));
    for(const [v,k] of [[sunDir,1.36],[V(.45,.55,.68),.93]]){
      const light=new T.DirectionalLight(0xfffaf5,k);
      light.position.copy(v);this.scene.add(light);
    }
    const n=2048;
    this.shadow=new T.WebGLRenderTarget(n,n,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
    const sunTex=this.shadow.depthTexture=new T.DepthTexture(n,n,T.UnsignedIntType);
    Object.assign(sunTex,{compareFunction:T.LessEqualCompare,minFilter:T.LinearFilter,magFilter:T.LinearFilter});
    this.pickBuffer=new T.WebGLRenderTarget(3,3);
    this.sun=new T.OrthographicCamera(-1,1,1,-1,10,26000);
    this.sun.up.set(0,0,1);this.focus=V();
    this.frame=new T.WebGLRenderTarget(1,1,{samples:Math.min(r.capabilities.maxSamples,4)});
    this.frame.texture.colorSpace=T.SRGBColorSpace;
    this.frame.depthTexture=new T.DepthTexture(1,1,T.UnsignedIntType);
    this.ao=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
    this.refined=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
    this.refined.texture.colorSpace=T.SRGBColorSpace;
    this.uniforms={sun:uni(new T.Matrix4()),bias:uni(0),texel:uni(1/n),keyDepth:uni(sunTex),
      room:uni(null),grade:uni(null),atlas:uni(null),casting:uni(false),footprint:uni(this.shadow.texture),
      cut:uni(new T.Vector4(0,0,0,0)),mm:uni(1)};
    this.post={depth:uni(this.frame.depthTexture),colors:uni(this.frame.texture),
      size:uni(new T.Vector2()),aoSize:uni(new T.Vector2()),limits:uni(new T.Vector2()),
      focal:uni(1),aoMap:uni(this.ao.texture),sequence:uni(0),refined:uni(this.refined.texture)};
    const quad=fragmentShader=>new T.ShaderMaterial({vertexShader:screenVertex,fragmentShader,
      uniforms:this.post,depthTest:false,depthWrite:false});
    this.occlude=quad(aoShader);this.finish=quad(finishShader);
    this.accumulate=quad(finishShader);this.accumulate.transparent=true;
    this.present=quad(present);
    this.quad=new T.Mesh(new T.PlaneGeometry(2,2),this.finish);this.quad.frustumCulled=false;
    this.batches=[];this.groups=new Map();this.hidden=new Set();
    this.softLight=lighting().then(env=>{
      this.uniforms.room.value=env.room;this.uniforms.grade.value=env.grade;
      this.scene.environment=env.room;
    });
    let press=null;
    canvas.addEventListener('pointerdown',e=>{
      press=e.isPrimary&&e.button===0?[e.clientX,e.clientY]:null;
    });
    const moved=e=>press&&Math.hypot(e.clientX-press[0],e.clientY-press[1])>5;
    canvas.addEventListener('pointermove',e=>{if(moved(e))press=null;});
    canvas.addEventListener('pointercancel',()=>{press=null;});
    canvas.addEventListener('pointerup',e=>{
      if(press&&!moved(e)&&onPick&&this.spec){
        const id=this.pick(e);
        if(id)onPick(id);
      }
      press=null;
    });
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(container);
    this.resize();
  }

  async setScene(spec){
    await this.softLight;
    this.batches.forEach(b=>b.dispose());this.groups.clear();
    this.atlas?.texture.dispose();this.atlas=decals(T,spec);
    this.uniforms.atlas.value=this.atlas.texture;
    this.spec=spec;this.batches=geometry(this,spec);
    this.faces=new Faces(this.scene,this.batches,this.uniforms.cut);
    this.layers=spec.layers?.length?spec.layers:[{name:'Task setup',hide:[]}];
    this.state=spec.start;
    this.select(spec.views[0].name);
  }

  resize(){
    const {clientWidth:w,clientHeight:h}=this.container;
    if(!w||!h)return;
    // Fixed DPR and MSAA while orbiting. Bound very large Retina canvases
    // by the framebuffer memory budget rather than changing quality on drag.
    this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,2,Math.sqrt(8.3e6/(w*h))));
    this.renderer.setSize(w,h,false);
    const size=this.renderer.getDrawingBufferSize(this.post.size.value);
    const half=this.post.aoSize.value.copy(size).multiplyScalar(.5).ceil();
    this.frame.setSize(size.x,size.y);this.ao.setSize(half.x,half.y);
    this.refined.setSize(size.x,size.y);
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
    this.draw();
  }

  arrange(camera){
    camera.updateMatrixWorld();
    const clip=new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const frustum=new T.Frustum().setFromProjectionMatrix(clip);
    this.batches.forEach(b=>b.arrange(this.hidden,this.showContacts&&!this.layer?.static,frustum));
  }

  contacts(value){this.showContacts=Boolean(value);this.draw();}

  select(name,v=this.spec.views.find(v=>v.name===name)){
    if(!v)return;
    const c=this.camera,o=this.controls;
    o.enabled=true;o.target.set(...v.target);c.up.set(0,0,1);c.fov=42;
    c.position.set(...v.eye).sub(o.target).multiplyScalar(Math.max(1,.95/c.aspect)).add(o.target);
    c.zoom=1;o.update();c.updateProjectionMatrix();
    this.setLayer(v.layer,v.hide,v.section);
  }

  setLayer(name,hide=[],section=null){
    this.layer=this.layers.find(l=>l.name===name)||this.layers[0];
    this.hidden=new Set([...this.layer.hide,...hide]);
    this.section(section);
    this.update(this.state,true);
    this.onLayer?.(this.layer,section);
  }

  section(plane){
    const cut=this.uniforms.cut.value.set(0,0,0,0);
    if(plane){
      const [axis,value]=plane,sign=axis.startsWith('-')?-1:1;
      cut[axis.slice(-1)]=sign;cut.w=sign*value;
    }
    this.dirty=true;this.draw();
  }

  update(state,force=false){
    if(!this.spec||!state)return;
    this.state=state;
    if(this.layer?.static)state=this.layer.state||this.spec.start;
    const obj=new T.Matrix4();
    for(const {id,body,items,world} of this.groups.values()){
      const pose=state.poses[id];
      if(id&&!pose)continue;
      const base=pose?matrix(pose.p,pose.q):new T.Matrix4();
      if(body.driver){
        const d=body.driver,angle=(state.q[d.joint]||0)*d.ratio;
        if(d.kind==='slide')base.multiply(obj.makeTranslation(...d.axis.map(x=>x*angle)));
        else base.multiply(obj.makeRotationAxis(V(...d.axis),angle*Math.PI/180));
      }
      if(!force&&world.elements.every((x,i)=>Math.abs(base.elements[i]-x)<1.e-7))continue;
      world.copy(base);
      for(const part of items){
        part.world.multiplyMatrices(world,part.local);
        part.bound.copy(part.bounds).applyMatrix4(part.world);
        part.dirty=true;
      }
      this.dirty=true;
    }
    if(this.dirty)this.draw();
  }

  draw(){
    this.pass=0;this.lastMotion=performance.now();
    if(this.raf)return;
    const tick=now=>{
      this.raf=0;
      if(!this.spec||!this.container.clientHeight)return;
      // Don't queue stale views on a busy GPU. A change of pose, section or
      // camera restarts from one sharp unjittered image.
      const gl=this.renderer.getContext();
      if(gl.isContextLost())return;
      if(this.fence){
        if(gl.clientWaitSync(this.fence,0,0)===gl.TIMEOUT_EXPIRED){
          this.raf=requestAnimationFrame(tick);return;
        }
        gl.deleteSync(this.fence);this.fence=null;
      }
      if(!this.pass||now-this.lastMotion>=120){
        this.render(this.pass);
        this.fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
        this.pass++;
      }
      if(this.pass<=jitter.length)this.raf=requestAnimationFrame(tick);
    };
    this.raf=requestAnimationFrame(tick);
  }

  // Shadow and ID buffers use exactly the same vertex transforms as color.
  auxiliary(camera,target,shadow){
    const r=this.renderer;
    this.arrange(camera);
    this.uniforms.casting.value=shadow;
    for(const b of this.batches){
      b.obj.material=b.flat;
      b.obj.visible=b.obj.count>0&&(shadow?b.mode===0:b.mode<3);
    }
    this.passScene.add(this.model);
    const robot=shadow&&this.robot?.visible?this.robot:null;
    const saved=[];
    if(robot){
      this.passScene.add(robot);
      robot.traverseVisible(node=>{
        if(!node.isMesh)return;
        saved.push([node,node.material]);
        if(node.userData.physicsOverlay||node.userData.bay)node.visible=false;
        else node.material=this.robotCaster;
      });
    }
    r.setRenderTarget(target);r.setClearColor(0,1);r.render(this.passScene,camera);
    if(robot){
      this.scene.add(robot);
      for(const [node,material] of saved){node.visible=true;node.material=material;}
    }
    this.scene.add(this.model);
    for(const b of this.batches){
      b.obj.material=b.paint;b.obj.visible=b.obj.count>0;
    }
    r.setRenderTarget(null);
  }

  pick(event){
    const r=this.renderer,rect=r.domElement.getBoundingClientRect(),c=this.camera.clone();
    const {width:w,height:h}=this.frame;
    const x=Math.floor((event.clientX-rect.left)*w/rect.width);
    const y=Math.floor((event.clientY-rect.top)*h/rect.height);
    c.setViewOffset(w,h,x-1,y-1,3,3);
    this.auxiliary(c,this.pickBuffer,false);
    const id=new Uint8Array(4);
    r.readRenderTargetPixels(this.pickBuffer,1,1,1,1,id);
    return this.spec.bodies[id[0]+id[1]*256-1]?.id;
  }

  render(sample){
    const r=this.renderer,c=this.camera,aim=this.controls.target;
    if(this.dirty)this.faces.update(this.hidden);
    const distance=c.position.distanceTo(aim);
    if(this.controls.enabled){
      // Adapt the z buffer at extreme zoom to preserve micrometer gaps.
      c.near=Math.max(.003,.026*distance);c.far=36000;
      c.updateProjectionMatrix();
    }
    const radius=Math.min(4600,Math.max(5,distance*.75));
    const sun=this.sun;
    if(this.dirty||radius>sun.right*1.36||radius<sun.right*.73||this.focus.distanceTo(aim)>radius*.16){
      this.focus.copy(aim);
      sun.left=sun.bottom=-radius;sun.right=sun.top=radius;
      sun.position.copy(aim).addScaledVector(sunDir,12000);sun.lookAt(aim);
      sun.updateProjectionMatrix();sun.updateMatrixWorld();
      this.uniforms.sun.value.multiplyMatrices(sun.projectionMatrix,sun.matrixWorldInverse);
      this.uniforms.mm.value=2*radius/this.shadow.width;
      this.uniforms.bias.value=(.009+radius*4.7/this.shadow.width)/(sun.far-sun.near);
      this.auxiliary(sun,this.shadow,true);this.dirty=false;
    }
    this.arrange(c);
    this.post.sequence.value=sample;
    const proj=c.projectionMatrix.elements,x=proj[8],y=proj[9];
    if(sample){
      const offset=jitter[sample-1];
      proj[8]+=offset[0]/(4.5*this.frame.width);
      proj[9]+=offset[1]/(4.5*this.frame.height);
    }
    this.post.limits.value.set(c.near,c.far);
    this.post.focal.value=this.frame.height*.5*c.projectionMatrix.elements[5];
    r.setRenderTarget(this.frame);r.render(this.scene,c);
    proj[8]=x;proj[9]=y;
    this.quad.material=this.occlude;r.setRenderTarget(this.ao);r.render(this.quad,c);
    if(sample){
      this.quad.material=this.accumulate;
      r.autoClear=sample===1;
      r.setRenderTarget(this.refined);r.render(this.quad,c);r.autoClear=true;
    }
    this.quad.material=sample?this.present:this.finish;
    r.setRenderTarget(null);r.render(this.quad,c);
  }
}
