import * as T from 'three';

// Fluorescence lives on the front of the card, independently of ray guides.
// Extend the Gaussian footprint at oblique incidence. The soft halo and
// logarithmic exposure are for visibility, not calibrated phosphor output.
const material=new T.ShaderMaterial({
  transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-.25,polygonOffsetUnits:-1,
  vertexShader:`
    attribute vec4 beam;
    attribute vec3 slope;
    varying vec2 p,halfSize;
    varying vec3 tangent;
    varying vec4 spot;
    varying vec3 color;
    void main(){
      halfSize=.5*vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
      p=2.*position.xy*halfSize;
      spot=beam;tangent=slope;color=instanceColor;
      gl_Position=projectionMatrix*modelViewMatrix*(instanceMatrix*vec4(position,1.));
    }`,
  fragmentShader:`
    varying vec2 p,halfSize;
    varying vec3 tangent;
    varying vec4 spot;
    varying vec3 color;
    void main(){
      vec2 d=p-spot.xy;
      float along=dot(d,tangent.xy);
      vec2 px=fwidth(p);
      float radius2=max(spot.z*spot.z+.09*.09,.65*dot(px,px));
      float r2=max(0.,dot(d,d)-along*along)/radius2;
      // The phosphor extends to the card's two rounded lower corners.
      float corner=tangent.z;
      if(length(max(vec2(abs(p.x),-p.y)-halfSize+corner,0.))>corner)discard;
      float hot=spot.w*exp(-2.*r2);
      float bloom=.32*min(spot.w,1.6)*exp(-.37*r2);
      vec3 tint=mix(color,vec3(1.),smoothstep(.37,1.25,hot));
      gl_FragColor=vec4(tint,min(1.,hot+bloom));
      #include <colorspace_fragment>
    }`
});
const vec=a=>new T.Vector3(...a);

export class CardSpots extends T.Group{
  constructor(spec){
    super();
    this.cards=spec.components.filter(c=>c.kind==='card');
    this.targets=new Set(this.cards.map(c=>c.id+'.optic'));
  }
  update(state,result){
    const spots=[];
    for(const card of this.cards){
      const id=card.id+'.optic';
      for(const hit of result.hits[id]||[])
        if(hit.accepted>0&&hit.cos>0)spots.push({card,hit,pose:state.sites[id]});
    }
    const count=spots.length;
    let mesh=this.children[0];
    if(!count){if(mesh)mesh.count=0;return;}
    if(!mesh||count>mesh.instanceMatrix.count){
      if(mesh){this.remove(mesh);mesh.dispose();mesh.geometry.dispose();}
      const capacity=Math.max(4,2*count),plane=new T.PlaneGeometry();
      for(const [name,n] of [['beam',4],['slope',3]])
        plane.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(n*capacity),n));
      mesh=new T.InstancedMesh(plane,material,capacity);
      mesh.frustumCulled=false;
      this.add(mesh);
    }
    mesh.count=count;
    const {beam,slope}=mesh.geometry.attributes;
    spots.forEach(({card,hit,pose},i)=>{
      const x=vec(pose.x),z=vec(pose.z),front=vec(pose.n).negate();
      const direction=vec(hit.b).sub(vec(hit.a)).normalize();
      slope.setXYZ(i,direction.dot(x),direction.dot(z),card.corner);
      const peak=2*hit.accepted*hit.cos/(Math.PI*Math.max(.001,hit.w1**2));
      beam.setXYZW(i,...hit.uv,hit.w1,.18*Math.log1p(1e4*peak));
      mesh.setColorAt(i,new T.Color(card.glow));
      mesh.setMatrixAt(i,new T.Matrix4().makeBasis(x,z,front)
        .scale(new T.Vector3(...card.rectangle,1))
        .setPosition(vec(pose.p).addScaledVector(front,.06)));
    });
    for(const a of [beam,slope,mesh.instanceMatrix,mesh.instanceColor])a.needsUpdate=true;
  }
}
