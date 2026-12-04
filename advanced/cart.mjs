// Draw the physical mast stages and tires in their MuJoCo body frames.
// Merge fixtures of the same rigid body; rotating hubs follow the axle joints.
import * as T from 'three';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';

function rounded(w,d,h){
 const r=Math.min(11,.38*Math.min(w,d,h));
 const g=new T.BoxGeometry(2,2,2,5,5,5);
 const a=g.attributes.position,n=g.attributes.normal,v=new T.Vector3(),norm=new T.Vector3();
 for(let i=0;i<a.count;i++){
  v.fromBufferAttribute(a,i);
  norm.copy(v).sub(v.clone().clampScalar(-.21,.21)).normalize();
  a.setXYZ(i,Math.sign(v.x)*(w-r)+norm.x*r,Math.sign(v.y)*(d-r)+norm.y*r,Math.sign(v.z)*(h-r)+norm.z*r);
  n.setXYZ(i,norm.x,norm.y,norm.z);
 }
 return g;
}
export function platform(config,side){
 const groups=new Map();
 for(const [name,type,size,pos,q,tint] of config.parts){
  const s=size.map(x=>x*1000);
  const geo=type==='box'?rounded(...s):
      type==='cylinder'?new T.CylinderGeometry(s[0],s[0],s[1]*2,48).rotateX(Math.PI/2):
      type==='ellipsoid'?new T.SphereGeometry(1,44,36).scale(...s):new T.SphereGeometry(s[0]);
  geo.applyQuaternion(new T.Quaternion(q[1],q[2],q[3],q[0])).translate(...pos.map(v=>v*1000));
  const data=new Float32Array(geo.attributes.position.count*3),color=new T.Color(tint);
  for(let i=0;i<data.length;i+=3)color.toArray(data,i);
  geo.setAttribute('color',new T.BufferAttribute(data,3));
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push(geo);
 }
 const parts=[];
 for(const [name,list] of groups){
  const mesh=new T.Mesh(mergeGeometries(list),new T.MeshStandardMaterial({vertexColors:true,metalness:.48,roughness:.33}));
  list.forEach(g=>g.dispose());
  mesh.name=name;mesh.userData.nativeAxes=true;parts.push(mesh);
 }
 const [x,y,r]=config.bay.map(x=>1000*x);
 const mark=new T.Mesh(new T.RingGeometry(r-15,r,64),new T.MeshBasicMaterial({
   color:side==='left'?0x29d6c0:0x78aaff,transparent:true,opacity:.84,depthWrite:false}));
 mark.position.set(x,y,3);mark.userData.bay=true;
 return {parts,mark};
}

export function drivePanel(el,side,s,send){
 const panel=document.createElement('section');
 panel.className='drive-panel';
 panel.innerHTML=`<div class="row"><b>Base · hold to drive</b><button>Brake</button></div>
 <div class="steer"><button title="Turn left">↶</button><button title="Forward">↑</button>
 <button title="Reverse">↓</button><button title="Turn right">↷</button></div>
 <label class="row">Arm height <span></span></label><input type="range" step=".001">
 <p></p>`;
 el.append(panel);
 const height=panel.querySelector('input'),label=panel.querySelector('span'),pose=panel.querySelector('p');
 height.ariaLabel=side+' base height in metres';
 [height.min,height.max]=s.limits[2];height.value=s.home[2];
 const active=new Set(),buttons=panel.querySelectorAll('.steer button');
 function issue(){
  buttons.forEach((b,i)=>b.classList.toggle('on',active.has(i)));
  send({[side]:[.25*(active.has(1)-active.has(2)),.55*(active.has(0)-active.has(3)),+height.value]});
 }
 buttons.forEach((b,i)=>{
  b.ariaLabel=side+' · '+b.title;
  const begin=()=>{active.add(i);issue();};
  const end=()=>{if(active.delete(i))issue();};
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);begin();};
  b.onlostpointercapture=end;
  b.onkeydown=e=>{if(e.key===' '||e.key==='Enter')begin();};
  b.onkeyup=b.onblur=end;
 });
 const stop=()=>{active.clear();issue();};
 panel.querySelector('button').onclick=stop;
 height.oninput=issue;
 return {stop,show(a){
  const [x,y,yaw]=a.pose;
  label.textContent=a.height.toFixed(3)+' m';
  pose.textContent='X '+x.toFixed(2)+' · Y '+y.toFixed(2)+' m · '+Math.round(yaw*180/Math.PI)+'° · '+a.speed.toFixed(2)+' m/s';
 }};
}
