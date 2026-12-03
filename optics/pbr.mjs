// World space is the MuJoCo frame in millimetres, with +Z up.
export const vertexShader=`
 attribute vec4 size,props,rect;
 uniform int formula;
 varying vec3 world,norm,tint,local;
 flat varying vec4 style;
 varying vec2 tex;
 void main(){
   vec3 p=position*size.xyz,N=normal;
   if(formula==1)p+=(N-sign(position))*size.w;
   if(formula==2&&dot(position.xy,position.xy)<.45)p.xy=position.xy*size.w*2.;
   if(formula==3){
     if(position.z>0.)p.xy=position.xy*size.w;
     if(abs(normal.z)<.5)N.z=(size.x-size.w)/size.z;
   }
   local=p;
   vec4 w=instanceMatrix*vec4(p,1.);
   world=w.xyz;norm=mat3(instanceMatrix)*N;tint=instanceColor;style=props;
   tex=rect.xy+uv*rect.zw;
   gl_Position=projectionMatrix*viewMatrix*w;
 }`;
export const fragmentShader=`
 varying vec3 world,norm,tint,local;
 flat varying vec4 style;
 varying vec2 tex;
 uniform samplerCube room;
 uniform highp sampler3D grade;
 uniform sampler2D atlas,reflectMap;
 uniform highp sampler2DShadow sun;
 uniform mat4 sunMatrix,reflectMatrix;
 uniform int pass;
 uniform float highlight,shadowScale;
 uniform bool decal,reflected;

 void main(){
   if(pass==1){gl_FragColor=vec4(1.);return;}
   if(pass==2){gl_FragColor=vec4(style.w/255.,0.,0.,1.);return;}
   if(style.w==0.){
     vec3 p=(sunMatrix*vec4(world,1.)).xyz*.5+.5;
     // Broad floor penumbra anchors the table legs and the cryostat cabinet.
     float shade=0.;
     #ifdef CPU
     if(all(greaterThan(p.xy,vec2(0.)))&&all(lessThan(p.xy,vec2(1.))))shade=12.*(1.-texture(sun,p));
     #else
     for(int i=0;i<14;i++){
       float k=float(i),a=k*2.39996;
       vec2 st=p.xy+vec2(cos(a),sin(a))*sqrt(k)*.005;
       if(all(greaterThan(st,vec2(0.)))&&all(lessThan(st,vec2(1.))))
        shade+=1.-texture(sun,vec3(st,p.z-.001));
     }
     #endif
     vec3 bg=vec3(.8196,.8314,.8314);
     gl_FragColor=vec4(bg*(1.-.017*shade),1.);
     return;
   }
   vec3 base=tint,v=normalize(cameraPosition-world),n=normalize(norm);
   if(dot(n,v)<0.)n=-n;
   float m=style.x,r=style.y,alpha=style.z,ao=1.;
   bool card=alpha==1.0625;
   if(card&&r>.75){
     // Fine, matte grain of the sensing strip. Fade it at small scales.
     vec2 p=local.xz*8.;
     float k=fract(sin(dot(floor(p),vec2(9.371,47.583)))*8945.36)-.5;
     base*=1.+.13*k*(1.-smoothstep(.5,2.6,length(fwidth(p))));
   }
   if(alpha==0.)discard; // Unloaded station, a real hole through the wheel.
   if(alpha==-1.){
     // One continuous Inconel coating, rotating with the glass. Match the
     // OD convention in trace.mjs; account once for crossing both surfaces.
     if(!gl_FrontFacing)discard;
     float angle=mod(-degrees(atan(local.y,local.x)),360.);
     float od=angle<=270.?.04+3.96*angle/270.:0.;
     float trans=pow(10.,-od/2.2);
     alpha=1.-.93*trans;
     base=mix(vec3(.033,.031,.038),vec3(.24,.26,.28),trans);
   }
   if(alpha>1.1&&alpha<1.5){
     if(alpha>1.3){
       // The stepped CF125 slot and its jaw see less of the room than
       // the polished upper face. Retain that depth in broad room light.
       float slot=length(vec2(local.x-clamp(local.x,27.55,59.05),local.y));
       float inset=1.-smoothstep(6.95,7.55,slot);
       ao=(1.-.58*inset*(1.-smoothstep(.9,12.2,local.z)))*
          (1.-.42*(1.-smoothstep(13.,19.,length(local.xy))))*
          (.69+.31*smoothstep(1.,7.,local.z));
     }
     // Short, fine polishing striations along the fork. Fade below the
     // pixel footprint rather than producing moiré when zoomed out.
     vec3 grain=local*vec3(.25,14.,14.);
     float amp=1.-smoothstep(.4,2.2,length(fwidth(grain)));
     float stroke=fract(sin(dot(floor(grain),vec3(5.31,83.741,32.193)))*1674.39)-.5;
     r+=.105*amp*stroke;
     base*=1.+.045*amp*stroke;
   }
   if(decal){
     vec4 c=texture(atlas,tex);
     if(c.a<.23)discard;
     base=c.rgb; r=.58;m=.1;
   }
   bool top=style.z>1.5&&n.z>.999&&v.z>0.;
   if(top){
     // 25 mm pitch, M6 bore, bright countersink and recessed sidewall.
     vec2 at=mod(world.xy+12.5,25.)-12.5;
     float d=length(at),a=max(.01,length(fwidth(world.xy))*.4);
     float rim=1.-smoothstep(3.49-a,3.49+a,d);
     float bore=1.-smoothstep(2.88-a,2.88+a,d);
     n=normalize(n-vec3((rim-bore)*at*.23,0.));
     ao=mix(1.,.02+.077*step(3.,length(at-2.*v.xy)),bore);
     float brushed=fract(sin(dot(world.xy,vec2(2.8,195.65)))*13684.17)-.5;
     r+=.022*brushed;
   }

   vec3 sunDir=normalize(vec3(-.35,-.41,.84));
   vec3 st=(sunMatrix*vec4(world,1.)).xyz*.5+.5;
   // A grazing dial face spreads one shadow texel over more receiver
   // depth than the tabletop. Scale the bias with slope and the zoom.
   // A viewing card is often thinner than a shadow texel. Bias past
   // both skins and fade to room lighting where the key light grazes
   // the card or only lights its back.
   float bias=card?.00014+.00060*shadowScale:.00024*shadowScale;
   st.z-=bias/max(.12,abs(dot(n,sunDir)));
   vec2 f=vec2(.00038, .00022);
   #ifdef CPU
   float visible=texture(sun,st);
   #else
   float visible=(texture(sun,st)+texture(sun,st+vec3(f,0.))+texture(sun,st-vec3(f,0.))+
       texture(sun,st+vec3(f.y,-f.x,0.))+texture(sun,st-vec3(f.y,-f.x,0.)))*.20;
   #endif
   visible=mix(visible,1.,smoothstep(.45,.50,max(abs(st.x-.5),abs(st.y-.5))));
   if(card)visible=mix(1.,visible,smoothstep(.14,.28,dot(n,sunDir)));
   float sky=.62+.29*n.z+.76*max(0.,dot(n,sunDir))*visible;
   vec3 d=normalize(mix(reflect(-v,n),n,r*r));
   #ifdef CPU
   // Analytic broad panels when there is no hardware texture sampler.
   vec3 h=max(vec3(0.),vec3(dot(d,sunDir),dot(d,vec3(.61,-.1,.786)),dot(d,vec3(.196,.684,.70))));
   h*=h;h*=h;h*=h;
   vec3 light=vec3(.085+.46*abs(d.z)+dot(mix(h*h*h*h,h,r*r),vec3(6.,2.,4.))*(1.-.72*r));
   #else
   vec3 light=textureLod(room,vec3(d.x,d.z,-d.y),clamp(.5*log2(1e4*r*r*r*r),0.,7.)).rgb;
   #endif
   if(top&&world.z<1.&&reflected){
     vec4 p=reflectMatrix*vec4(world,1.);
     vec2 t=p.xy/p.w*.5+.5;
     if(all(greaterThan(t,vec2(0.)))&&all(lessThan(t,vec2(1.)))){
       vec4 sampleColor=.75*textureLod(reflectMap,t,1.55);
       light=sampleColor.rgb+light*(1.-sampleColor.a);
     }
   }
   vec3 f0=mix(vec3(.042),base,m);
   float facing=max(0.,dot(n,v)),rim=pow(1.-facing,5.);
   vec3 specular=mix(f0,max(vec3(1.-r),f0),rim);
   vec3 radiance=((1.-m)*base*sky + light*specular)*ao*(.52+.48*visible);
   if(alpha==-3.){
     // The emitting aperture of a powered white LED or lamp.
     radiance+=vec3(2.5+4.*facing*facing);
     alpha=1.;
   }
   bool waveplate=alpha==-2.;
   if(waveplate){
     // Clear plate: each face reflects ~3.5% at normal incidence
     // (n = 1.46). Transmit the scene behind it without a diffuse tint.
     alpha=.035+.965*rim;
     radiance=light;
   }
   if(pass==3){if(world.z<.1)discard;gl_FragColor=vec4(radiance,min(alpha,1.));return;}
   if(!waveplate&&abs(style.w-highlight)<.1)radiance+=vec3(.0,.28,.27)*.34*rim;
   vec3 display=sqrt(max(vec3(0.),radiance)/(radiance+.45));
   #ifdef CPU
   vec3 rgb=max(vec3(0.),1.04*display-.072);
   #else
   vec3 rgb=texture(grade,display*(31./32.)+(.5/32.)).rgb;
   #endif
   gl_FragColor=vec4(rgb,waveplate?alpha:min(alpha+rim*.4,1.));
 }`;

// All text uses one atlas and one draw call, including model numbers and index marks.
export function decals(T,spec){
 const labels=new Map(),c=document.createElement('canvas');
 const cols=4,w=416,h=76;
 c.width=w*cols;c.height=h*Math.ceil(spec.shapes.filter(s=>s[0]==='label').length/cols);
 const ctx=c.getContext('2d');ctx.textAlign='center';ctx.textBaseline='middle';
 let i=0;
 spec.shapes.forEach(([k,text,a,b,fg,bg],idx)=>{
  if(k!=='label')return;
  const x=(i%cols)*w,y=Math.floor(i/cols)*h;
  ctx.save();ctx.translate(x,y);
  if(bg){ctx.fillStyle=bg;ctx.fillRect(1,1,w-2,h-2);}
  ctx.scale(w*b/(h*a),1);ctx.fillStyle=fg;ctx.font='bold 59px Arial';
  ctx.fillText(text,h*a/(2*b),.52*h,.96*h*a/b);ctx.restore();
  labels.set(idx,[(x+1)/c.width,1-(y+h-1)/c.height,(w-2)/c.width,(h-2)/c.height]);i++;
 });
 const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
 return {texture,labels};
}
