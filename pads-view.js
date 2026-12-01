// Visual process state from the pressure / wire checks. Units are meters.
// The cut wire is fixed in the local frame of the free die, not the table.
const states=new WeakMap();

export function paintPads(asset,model,poses,extra={},T) {
  if(!model||!poses?.chip||!['probe','bonder'].includes(asset))return false;
  let st=states.get(model);
  if(!st){st={};states.set(model,st);}
  if(asset==='probe'){
    if(!st.screen){
      const canvas=document.createElement('canvas');
      canvas.width=760;canvas.height=454;
      st.context=canvas.getContext('2d');
      const texture=new T.CanvasTexture(canvas);
      texture.colorSpace=T.SRGBColorSpace;
      const panel=new T.Mesh(new T.PlaneGeometry(.101,.0603),new T.MeshBasicMaterial({map:texture}));
      panel.name='2450 readout';panel.position.set(.353,.055,.1584);model.add(panel);
      st.screen=texture;
    }
    const value=extra.resistance_ohm??null;
    if(st.value===value)return false;
    st.value=value;
    const c=st.context;
    const box=(color,x,y,w,h)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
    const text=(msg,color,size,x,y)=>{c.fillStyle=color;c.font=size+'px "Liberation Sans",Arial,sans-serif';c.fillText(msg,x,y);};
    box('#111920',0,0,760,454);
    box('#274259',0,0,760,56);
    text('MEASURE      RESISTANCE', '#f2f6fa',27,22,38);
    text('OUTPUT ON', '#7ff69e',26,585,38);
    text(value===null?'OVRFLW':(value/1000).toFixed(4)+' kΩ','#faeda2',108,31,192);
    text('2-WIRE      '+(value===null?'OPEN':'AUTO RANGE'),'#c5dbec',25,24,242);
    box('#253f52',0,276,760,45);
    text('SOURCE      CURRENT','#f2f6fa',25,24,307);
    text('100.00 µA','#b7e4ff',57,28,405);
    text('LIMIT    1.0 V','#d1e3f3',26,575,398);
    st.screen.needsUpdate=true;
    return true;
  }
  const anchors=extra.wire_anchors_m;
  if(!anchors?.length||extra.wire_broken){
    const changed=!!st.group?.visible;
    if(st.group)st.group.visible=false;
    return changed;
  }
  if(!st.group){
    const die=model.getObjectByName('chip');
    if(!die)return false;
    const material=new T.MeshStandardMaterial({color:0xf5b74b,metalness:.80,roughness:.27,emissive:0x180c02});
    st.group=new T.Group();st.group.name='A-B bond loop';die.add(st.group);
    st.arc=new T.Mesh(new T.BufferGeometry(),material);st.group.add(st.arc);
    st.feet=[0,1].map(()=>{
      const foot=new T.Mesh(new T.SphereGeometry(1,16,8),material);
      foot.scale.set(.000040,.000013,.000046);st.group.add(foot);return foot;
    });
  }
  const glb=([x,y,z])=>new T.Vector3(x,z,-y);
  const a=glb(anchors[0]),cut=anchors.length===2;
  let b;
  if(cut)b=glb(anchors[1]);
  else {
    const [w,x,y,z]=poses.chip.q,c=poses.chip.p,t=poses.tool_z.p;
    const rel=new T.Vector3(t[0]-c[0],t[1]-c[1],t[2]-.01829-c[2]);
    rel.applyQuaternion(new T.Quaternion(x,y,z,w).invert());
    b=glb(rel.toArray());b.y=Math.max(a.y,b.y);
  }
  const h=Math.max(extra.wire_height_m||0,b.y-a.y);
  const key=[...a.toArray(),...b.toArray(),h].map(n=>Math.round(n*1e7)).join(':')+cut;
  if(st.group.visible&&st.key===key)return false;
  st.group.visible=true;st.key=key;
  st.feet[0].position.copy(a);st.feet[1].position.copy(b);st.feet[1].visible=cut;
  st.arc.visible=a.distanceTo(b)>1e-5;
  if(st.arc.visible){
    // A quadratic arch through both anchors with its peak at the
    // measured lift. The elevated endpoint follows the moving wedge.
    const c=a.clone().lerp(b,.42);
    c.y=a.y+h+Math.sqrt(Math.max(0,h*(h-(b.y-a.y))));
    const path=new T.QuadraticBezierCurve3(a,c,b);
    st.arc.geometry.dispose();
    st.arc.geometry=new T.TubeGeometry(path,32,.000013,10,false);
  }
  return true;
}
