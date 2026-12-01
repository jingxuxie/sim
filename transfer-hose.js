// Pose the visible service loop from its measured MuJoCo rod joints. The
// clipped edge run on the base is stationary and remains part of the GLB.
export class Hose {
  constructor(T,model,meta){
    const data=meta?.workholder_services||meta;
    this.names=data?.body_names||[];
    if(!this.names.length)return;
    const group=model.getObjectByName(data.display_link);
    if(!group)throw Error('Missing vacuum line display mesh');
    group.traverse(o=>{if(o.isMesh)this.mesh=o;});
    this.rest=this.mesh.geometry;
    this.nodes=this.names.map(()=>new T.Vector3());
    this.path=new T.CatmullRomCurve3(this.nodes);
    this.radius=data.radius_m;
    this.T=T;
    this.p=new T.Vector3();this.normal=new T.Vector3();
    this.n=(this.names.length-1)*6;this.rings=12;
  }
  update(poses){
    if(!this.mesh||!this.names.every(name=>poses[name]))return false;
    let moved=false;
    for(let i=0;i<this.names.length;i++){
      const [x,y,z]=poses[this.names[i]].p;
      this.p.set(x,z,-y);
      if(this.nodes[i].distanceToSquared(this.p)>1e-10)moved=true;
    }
    if(!moved)return false;
    for(let i=0;i<this.names.length;i++){
      const [x,y,z]=poses[this.names[i]].p;
      this.nodes[i].set(x,z,-y);
    }
    this.path.updateArcLengths();
    if(!this.geometry){
      this.geometry=this.mesh.geometry=new this.T.TubeGeometry(
        this.path,this.n,this.radius,this.rings,false);
      // The GLB's PBR maps sample TEXCOORD_1, in physical tile units.
      // TubeGeometry generates only a normalized TEXCOORD_0.
      const uv=this.geometry.attributes.uv.clone();
      const tile=this.mesh.material.userData.realism3_tile_m||.024;
      const u=this.path.getLength()/tile,v=2*Math.PI*this.radius/tile;
      for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*u,uv.getY(i)*v);
      this.geometry.setAttribute('uv1',uv);
    }else{
      const {normals,binormals}=this.path.computeFrenetFrames(this.n,false);
      const {position,normal}=this.geometry.attributes;
      let vertex=0;
      for(let i=0;i<=this.n;i++){
        this.path.getPointAt(i/this.n,this.p);
        for(let j=0;j<=this.rings;j++){
          const t=2*Math.PI*j/this.rings;
          const n=this.normal.copy(normals[i]).multiplyScalar(-Math.cos(t))
            .addScaledVector(binormals[i],Math.sin(t));
          normal.setXYZ(vertex,n.x,n.y,n.z);
          position.setXYZ(vertex++,this.p.x+n.x*this.radius,
            this.p.y+n.y*this.radius,this.p.z+n.z*this.radius);
        }
      }
      position.needsUpdate=normal.needsUpdate=true;
    }
    this.geometry.computeBoundingSphere();
    return true;
  }
  dispose(){
    if(this.mesh)this.mesh.geometry=this.rest;
    this.geometry?.dispose();
  }
}
