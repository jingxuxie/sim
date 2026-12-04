// Z-up version of the microscope's irradiance fit (live-studio.js).
// Both workbenches use its baked HDR probe and Blender AgX lookup.
export const roomShader=`
 uniform float roomScale;
 vec3 display(vec3 value){
   vec3 t=sqrt(clamp(value/(value+.45),0.,1.));
   vec3 s=texture(grade,t*(31./32.)+.5/32.).rgb;
   return mix(s/12.92,pow((s+.055)/1.055,vec3(2.4)),step(.04045,s));
 }
 vec3 irradiance(vec3 n,float visible){
   float sky=1.143-.226*n.x+1.108*n.z-.263*n.x*n.z+.571*n.x*n.y+
             .417*n.z*n.z-.015*(n.x*n.x-n.y*n.y);
   return vec3(max(.2,sky)*(.79+.21*n.z)*(.60+.40*visible));
 }
 vec3 studioBench(vec2 position,float shade){
   // Pool of light from the window and ceiling. Stay attached to the
   // floor when the user pans, and meet the horizon without a hard seam.
   vec2 p=position/roomScale+vec2(.07,.03);
   float r2=dot(p,p);
   float lit=(1.-smoothstep(4.41,21.16,r2))/(1.+.84*r2);
   return mix(vec3(.063,.065,.067),vec3(.386,.396,.408),lit)
            *max(.22,1.-shade);
 }
`;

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
   // The clipped floor shares a depth value with empty sky. Estimating
   // a normal across that boundary draws a dark stripe at the horizon.
   if(-c.z>.9*limits.y){
     gl_FragColor=vec4(vec3(128./255.),1.);
     return;
   }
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

export {screenVertex,aoShader,finishShader,present,jitter};
