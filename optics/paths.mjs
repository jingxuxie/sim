import * as T from 'three';
const v=(...x)=>new T.Vector3(...x);
const matches={forward:l=>!l.pl&&!l.reflected,pl:l=>l.pl,back:l=>l.reflected};
const category=l=>l.pl?2:l.reflected?1:3;

// Keep geometry and programs when retracing; only the instances change.
const cylinder=new T.CylinderGeometry(1,1,1,8),cone=new T.ConeGeometry(1,1,8);
const plane=new T.PlaneGeometry(2,1);
// Give a focused white ray a crisp grey rim, even on a white LED path.
// Project each cross-section onto the screen; the rim tapers with the cone.
const solid=new T.ShaderMaterial({
  vertexShader:`
   varying vec3 tint;
   varying vec2 rim;
   void main(){
    mat4 frame=modelViewMatrix*instanceMatrix;
    gl_Position=projectionMatrix*frame*vec4(position,1.);
    tint=instanceColor;
    rim=vec2(0.,1.);
    if(all(greaterThan(tint,vec3(.99)))){
     vec3 across=cross(frame[3].xyz,frame[1].xyz);
     vec2 side=vec2(dot(across,frame[0].xyz),dot(across,frame[2].xyz));
     side*=inversesqrt(max(1e-12,dot(side,side)));
     rim.x=dot(position.xz,side);
     rim.y=abs(normal.y)>.99?1.:length(position.xz);
    }
   }`,
  fragmentShader:`
   varying vec3 tint;
   varying vec2 rim;
   void main(){
    gl_FragColor=vec4(tint,1.);
    #include <colorspace_fragment>
    float edge=smoothstep(.45,.83,abs(rim.x)/max(.0001,rim.y));
    gl_FragColor.rgb*=1.-.69*edge;
   }`
});
// Camera-facing ribbons put a soft white beam behind coincident
// laser cores and return arrows. Feather the edge in grey so it stays legible
// over bright steel. Draw the direction chevron in the same pass.
const illumination=new T.ShaderMaterial({
  side:T.DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false,
  vertexShader:`
   varying vec2 at;
   varying float aspect;
   void main(){
    mat4 frame=modelViewMatrix*instanceMatrix;
    vec3 mid=frame[3].xyz,axis=frame[1].xyz;
    vec3 across=cross(mid,axis);
    float radius=length(frame[0].xyz);
    across*=radius*inversesqrt(max(1e-12,dot(across,across)));
    gl_Position=projectionMatrix*vec4(mid+position.x*across+position.y*axis,1.);
    at=position.xy;
    aspect=length(axis)/radius;
   }`,
  fragmentShader:`
   varying vec2 at;
   varying float aspect;
   void main(){
    float r=abs(at.x);
    float edge=1.-smoothstep(.58,1.,r);
    float glow=.96*exp(-3.9*r*r);
    float arrow=abs((at.y-.20)*aspect+1.35*r);
    float wing=smoothstep(6.,9.,aspect)*(1.-smoothstep(.74,1.,r));
    float light=max(glow*edge,wing*(1.-smoothstep(.14,.42,arrow)));
    float shadow=(1.-light)*edge*.28;
    float alpha=light+shadow;
    gl_FragColor=vec4((light+vec3(.20,.24,.26)*shadow)/max(alpha,.001),alpha);
   }`
});

// Stop a virtual guide just before a viewing card. Account for foreshortening:
// otherwise the solid cylinder hides the phosphor spot or looks like a spot
// itself, even when the beam is outside the card's response bands.
function visibleLength({a,b,distance,l},cards,eye,mm,radius){
 if(!cards?.has(l.to))return distance;
 const toward=eye.clone().sub(b).normalize(),beam=a.clone().sub(b).normalize();
 const gap=radius+1.6*Math.max(.16,l.w1,mm);
 return distance-gap/Math.max(.0001,toward.cross(beam).length());
}

export function paths(segments,filter,cards){
 const edges=new Map(),broad=new Map();
 for(const l of segments){
  if(l.power<1e-16||filter&&!(matches[filter]?matches[filter](l):l.source===filter))continue;
  const a=v(...l.a),b=v(...l.b),distance=a.distanceTo(b);
  if(distance<.02)continue;
  // Keep illumination separate so it cannot disappear behind a stronger
  // laser on the same rail. Resolve the two directions independently.
  const key=p=>p.toArray().map(x=>Math.round(x*20)).join(':');
  const from=key(a),to=key(b),index=[from,to].sort().join('|');
  const beams=l.extended&&matches.forward(l)?broad:edges;
  const edge=beams.get(index)||[null,null],dir=from<=to?0:1;
  beams.set(index,edge);
  const other=edge[dir];
  if(other&&(category(other.l)>category(l)||category(other.l)===category(l)&&other.l.power>=l.power))continue;
  const color=new T.Color(l.pl?'#0289ff':l.reflected?'#00a9be':l.broadband?'#ffffff':
    /green|ms[.]/.test(l.source)?'#18c24e':'#f73246');
  const q=new T.Quaternion().setFromUnitVectors(v(0,1,0),b.clone().sub(a).normalize());
  edge[dir]={l,a,b,color,distance,q};
 }
 const e=Array.from(edges,([key,pair])=>({
   pair:pair.filter(Boolean).sort((a,b)=>category(b.l)-category(a.l)),lit:broad.has(key)
 }));
 const lamps=Array.from(broad.values()).flat().filter(Boolean);
 const line=new T.InstancedMesh(cylinder,solid,e.length);
 const arrow=new T.InstancedMesh(cone,solid,2*e.length);
 const white=new T.InstancedMesh(plane,illumination,lamps.length);
 line.frustumCulled=arrow.frustumCulled=white.frustumCulled=false;
 const mid=v(),scale=v(),m=new T.Matrix4();
 return {line,arrow,white,draw(camera,px){
   const invFocal=2/(px*camera.projectionMatrix.elements[5]);
   line.count=arrow.count=white.count=0;
   for(const lamp of lamps){
     const {a,b,distance,q,l}=lamp;
     mid.lerpVectors(a,b,.5);
     const mm=camera.position.distanceTo(mid)*invFocal;
     const radius=Math.max(7*mm,Math.min(3,3*l.w0,3*l.w1));
     const len=visibleLength(lamp,cards,camera.position,mm,radius);
     if(len<=0)continue;
     if(len<distance)mid.lerpVectors(a,b,.5*len/distance);
     white.setMatrixAt(white.count++,m.compose(mid,q,scale.set(radius,len,radius)));
   }
   for(const {pair,lit} of e){
    const {a,b,color,distance,q,l}=pair[0];
    mid.lerpVectors(a,b,.5);
    const mm=camera.position.distanceTo(mid)*invFocal;
    const pxRadius=l.broadband&&matches.forward(l)?1.7:.92;
    const radius=Math.max(pxRadius*mm,Math.min(.70,l.w0,l.w1));
    const len=visibleLength(pair[0],cards,camera.position,mm,radius);
    if(len<=0)continue;
    // A weak return mustn't paint an active white LED blue. Mark its
    // direction on the white path, keeping a solid core for focused sources.
    if(!lit||matches.forward(l)){
      if(len<distance)mid.lerpVectors(a,b,.5*len/distance);
      line.setColorAt(line.count,color);
      line.setMatrixAt(line.count++,m.compose(mid,q,scale.set(radius,len,radius)));
    }
    if(len/mm<17||len<22)continue;
    const w=Math.min(len*.10,Math.max(radius*2,mm*3.2));
    for(const ray of pair){
      arrow.setColorAt(arrow.count,ray.color);
      const at=lit?(matches.forward(ray.l)?.50:.72):pair.length===1?.52:.65;
      mid.lerpVectors(ray.a,ray.b,at*len/distance);
      arrow.setMatrixAt(arrow.count++,m.compose(mid,ray.q,scale.set(w,w*3.65,w)));
    }
   }
   for(const mesh of [line,arrow,white]){
    mesh.visible=mesh.count>0;
    mesh.instanceMatrix.needsUpdate=true;
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
   }
 }};
}
