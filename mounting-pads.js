// Fixed GLB supports ending at z=0 sit above the working bench (z=-1 mm).
// Centres and radii in instrument millimetres, inside each flat underside.
// Nikon, Zeiss and the separate probe meter already stand on the bench.
const supports={
 transfer:[[-274,274,-199,199,23], [347,473,60,220,9.4]],
 probe:[[-194,194,-131,157,20.3]],
 bonder:[[-219,219,-10,185,19.3], [-218,120,-244,-38,16]],
 afm:[[-145,145,-137,137,13.3]]
};

// Render all shims as one static mesh. The bench and fixed bases keep their
// original MuJoCo poses; no extra collisions or dynamic joints are implied.
export function addPads(T,model,asset){
 const layout=supports[asset],name='mounting_pads';
 if(!layout||model.getObjectByName(name))return;
 const disks=[];
 for(const [x1,x2,y1,y2,r] of layout)for(const x of [x1,x2])for(const y of [y1,y2]){
  const disk=new T.Shape();
  disk.absarc(x*.001,y*.001,r*.001,0,2*Math.PI,false);
  disks.push(disk);
 }
 const geometry=new T.ExtrudeGeometry(disks,{depth:.001,bevelEnabled:false,curveSegments:24});
 geometry.clearGroups();
 geometry.rotateX(-Math.PI/2).translate(0,-.001,0);
 const material=new T.MeshStandardMaterial({color:0x15191d,roughness:.82});
 const pads=new T.Mesh(geometry,material);
 pads.name=name;pads.castShadow=pads.receiveShadow=true;
 model.add(pads);
}
