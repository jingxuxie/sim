// Dual Panda in the same millimetre, Z-up frame as the instruments.
// Share link geometry between arms and across workcells; fixture-only
// sessions never download robot meshes or the glTF parser.
import * as T from 'three';
import {ContactOverlay} from '../contact-overlay.js';
import {platform,drivePanel} from './cart.mjs';
import {mergeGeometries} from '../vendor/three/BufferGeometryUtils.js';

let library;
function models(){
  if(!library){
    library=Promise.all([import('../vendor/three/GLTFLoader.js'),
                         import('../vendor/meshoptimizer/meshopt_decoder.module.js')])
    .then(([{GLTFLoader},{MeshoptDecoder}])=>{
      const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const paths=['arm.glb','sensors/d415-fc43418346e2.glb','overhead.glb'];
      return Promise.all(paths.map(f=>loader.loadAsync(new URL('../robotics/workcells/'+f,import.meta.url).href)));
    }).catch(err=>{library=undefined;throw err;});
  }
  return library;
}

const V=(...p)=>new T.Vector3(...p);
const basis=new T.Quaternion().setFromAxisAngle(V(1,0,0),Math.PI/2);
const workspace='Robot workspace';
const floorPlan='Drive · floor plan';
const fingertips='Fingertips';

function stand(height){
  const parts=[];
  function place(g,x,y,z,tint){
    g.translate(x-45,y,z);
    const color=new T.Color(tint),n=g.attributes.position.count;
    const values=new Float32Array(3*n);
    for(let i=0;i<n;++i)color.toArray(values,3*i);
    g.setAttribute('color',new T.BufferAttribute(values,3));
    parts.push(g);
  }
  const plate='#40454a',metal='#a1a7ad',channel='#47515c';
  const box=(size,pos,color)=>place(new T.BoxGeometry(...size),...pos,color);
  box([310,255,18],[0,0,9],plate);
  const h=height-38, middle=18+h/2;
  box([180,150,h],[0,0,middle],metal);
  for(const s of [-1,1]){
    for(const i of [-1,0,1]){
      box([.4,6,h],[90*s,i*48,middle],channel);
      box([6,.4,h],[i*60,75*s,middle],channel);
    }
    for(const t of [-1,1]){
      for(const [r,z,d,n,tint] of [[12,19,2,20,metal],[8,23,6,6,'#ccd0d3']]){
        place(new T.CylinderGeometry(r,r,d,n).rotateX(Math.PI/2),128*s,96*t,z,tint);
      }
    }
  }
  const geometry=mergeGeometries(parts);
  parts.forEach(g=>g.dispose());
  return new T.Mesh(geometry,new T.MeshStandardMaterial({
    vertexColors:true,metalness:.72,roughness:.33
  }));
}

function tag(parent,kind,className='',label=''){
  const el=document.createElement(kind);
  el.className=className;el.textContent=label;parent.append(el);
  return el;
}

function inFrame(object,pose){
  object.position.fromArray(pose.p);
  const [w,x,y,z]=pose.q;
  object.quaternion.set(x,y,z,w);
}

export class Arms{
  constructor(view,controls,command,drive){
    this.view=view;this.container=controls;this.command=command;
    this.scene=new T.Group();
    this.scene.visible=false;
    this.links=[];this.columns=[];this.panels={};
    this.drive=drive;
    this.brake=()=>Object.values(this.panels).forEach(p=>p.drive?.stop());
    this.select=document.querySelector('#camera');
    this.tip=document.querySelector('#tip');
    this.normalTip=this.tip?.textContent;
    this.onSelect=()=>this.selectCamera();
  }

  async load(rig,initialCamera,closeup){
    const [arm,wrist,overhead]=await models();
    if(this.disposed)return;
    this.rig=rig;
    this.closeup=closeup;
    this.initialCamera=initialCamera;
    const track=(name,node)=>{
      // Discard the glTF rest pose. Geometry within each link is
      // local Y-up in metres; MuJoCo supplies absolute body poses.
      const link=node.clone();
      link.name=name;
      link.scale.setScalar(1000);
      this.scene.add(link);
      this.links.push(link);
    };
    for(const [side,config] of Object.entries(rig.arms)){
      for(const link of arm.scene.children)track(link.name.replace('robot_',side+'_'),link);
      track(side+'_wrist_camera',wrist.scene);
      if(config.drive){
        const {parts,mark}=platform(config.drive,side);
        this.links.push(...parts);
        this.columns.push(...parts,mark);
        this.scene.add(...parts,mark);
        continue;
      }
      const [x,y,height,yaw]=config.base;
      const column=stand(1000*height);
      column.position.set(x*1000,y*1000,0);column.rotation.z=yaw;
      this.columns.push(column);this.scene.add(column);
    }
    track('overhead_mount',overhead.scene);
    this.view.scene.add(this.scene);
    this.view.robot=this.scene;
    this.options=tag(this.select,'optgroup');this.options.label='Robot views';
    if(rig.arms.left.drive){
      this.options.append(new Option(floorPlan,floorPlan));
      window.addEventListener('blur',this.brake);
    }
    this.options.append(new Option(fingertips,fingertips));
    this.options.append(new Option(workspace,workspace),
                        new Option('Left wrist · D415',rig.arms.left.camera),
                        new Option('Right wrist · D415',rig.arms.right.camera),
                        new Option('Overhead · D415','overhead'));
    this.select.addEventListener('change',this.onSelect);
    if(!closeup)this.controls();
    if(this.state)this.update(this.state);
  }

  controls(){
    const ui=this.ui=tag(this.container,'div');
    const line=tag(ui,'div','row');
    const menu=tag(line,'select');
    menu.setAttribute('aria-label','Active arm');
    const home=tag(line,'button','','Home arm');
    home.type='button';
    home.onclick=()=>this.panels[menu.value].home();
    for(const [side,arm] of Object.entries(this.rig.arms)){
      const name=side[0].toUpperCase()+side.slice(1);
      menu.append(new Option(name+' Panda',side));
      const body=tag(ui,'div'),target=arm.home.slice();
      const drive=arm.drive?drivePanel(body,side,arm.drive,this.drive):null;
      const fields=[];
      const send=()=>this.command({[side]:target.slice()});
      for(const i of [7,0,1,2,3,4,5,6]){
        const label=i===7?'Gripper':'Joint '+(i+1);
        const factor=i===7?1000:180/Math.PI,unit=i===7?' mm':'°';
        const [lo,hi]=arm.limits[i];
        const item=tag(body,'div','field');
        const row=tag(item,'div','row');
        tag(row,'b','',label);
        const out=tag(row,'output'),number=tag(row,'input','precise');
        const slider=tag(item,'input');
        number.type='number';slider.type='range';
        for(const input of [slider,number]){
          input.min=(lo*factor).toFixed(2); input.max=(hi*factor).toFixed(2);
          input.step='.01';
          input.setAttribute('aria-label',name+' '+label+' target in '+(i===7?'mm':'degrees'));
        }
        const showTarget=()=>{number.value=slider.value=(target[i]*factor).toFixed(2);};
        const change=el=>{
          if(Number.isFinite(el.valueAsNumber)){
            target[i]=Math.max(lo,Math.min(hi,el.valueAsNumber/factor));
            send();
          }
          showTarget();
        };
        number.onchange=()=>change(number);
        slider.oninput=()=>change(slider);
        showTarget();
        fields[i]={out,showTarget,factor,unit};
      }
      this.panels[side]={body,fields,drive,home:()=>{
        arm.home.forEach((q,i)=>{target[i]=q;fields[i].showTarget();});
        send();
      }};
    }
    menu.onchange=()=>{
      for(const [name,p] of Object.entries(this.panels))p.body.hidden=name!==menu.value;
      this.side=menu.value;
      if(this.state&&this.select.value===fingertips)this.selectCamera();
    };
    menu.onchange();
  }

  selectCamera(){
    const choice=this.select.value,v=this.view,c=v.camera;
    if(this.tip)this.tip.textContent=this.normalTip;
    if(choice===fingertips){
      if(this.closeup)v.select(fingertips,this.closeup);
      else if(this.state){
        // Reframe from the current hand after moving either arm or base.
        // Look across the jaw opening, from the operator side of the tool.
        const pose=this.state.poses[this.side+'_hand'];
        const [w,x,y,z]=pose.q,q=new T.Quaternion(x,y,z,w);
        const target=V(0,0,79).applyQuaternion(q).add(V(...pose.p));
        const offset=V(265,88,0).applyQuaternion(q);
        if(offset.y>0)offset.negate();
        offset.add(V(0,0,-51).applyQuaternion(q));
        v.select(fingertips,{target:target.toArray(),eye:target.clone().add(offset).toArray()});
      }
      return;
    }
    if(choice!==workspace&&choice!==floorPlan&&!this.state?.cameras[choice])return;
    // Restore the physical covers if switching from a cutaway.
    v.select(v.spec.views[0].name);
    if(choice===workspace||choice===floorPlan){
      // Include the floor pads and camera stem even for asymmetric
      // stands. Fit each link in perspective rather than boxing in empty
      // far corners of the combined workcell.
      const back=(choice===floorPlan?V(0,-.085,1):V(.53,-.76,.38)).normalize();
      const right=V().crossVectors(c.up,back).normalize();
      const up=V().crossVectors(back,right);
      const half=.93*Math.tan(c.fov*Math.PI/360);
      const points=[];
      this.scene.updateMatrixWorld();
      for(const body of this.scene.children){
        if(!body.visible||body===this.overlay?.root||(choice===floorPlan&&body.name==='overhead_mount'))continue;
        const {min,max}=new T.Box3().setFromObject(body);
        for(const x of [min.x,max.x])for(const y of [min.y,max.y])
          for(const z of [min.z,max.z])points.push(V(x,y,z));
      }
      if(choice===workspace){
        // Include the installed instrument, which can stand much higher
        // than the robot arms. Ignore the floor and hidden inspection parts.
        // The instanced boxes and cylinders are scaled in the shader.
        for(const {id,items} of v.groups.values()){
          if(!id||v.hidden.has(id))continue;
          for(const {bound,world,dim,batch} of items){
            if(batch.mode===3)continue;
            if(bound.radius<25){points.push(bound.center.clone());continue;}
            const f=batch.paint.uniforms.formula.value,[w,h,d,t]=dim;
            let box;
            if(f||w!==1||h!==1||d!==1){
              const e=f>=2?V(Math.max(w,t),Math.max(w,t),d/2):V(w/2,h/2,d/2);
              box=new T.Box3(e.clone().negate(),e);
            }else{
              if(!batch.geo.boundingBox)batch.geo.computeBoundingBox();
              box=batch.geo.boundingBox;
            }
            for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])
              for(const z of [box.min.z,box.max.z])points.push(V(x,y,z).applyMatrix4(world));
          }
        }
      }
      const aim=v.controls.target;
      new T.Box3().setFromPoints(points).getCenter(aim);
      let distance=0;
      for(const point of points){
        point.sub(aim);
        const reach=Math.max(Math.abs(point.dot(up)),Math.abs(point.dot(right))/c.aspect);
        distance=Math.max(distance,point.dot(back)+reach/half);
      }
      c.position.copy(aim).addScaledVector(back,distance);
      v.controls.update();
    }else{
      if(this.tip)this.tip.textContent='Live sensor view · Choose Robot workspace to orbit or zoom.';
      v.controls.enabled=false;
      this.trackCamera();
    }
    v.draw();
  }

  trackCamera(){
    const v=this.view,c=v.camera;
    const id=this.select.value,pose=this.state.cameras[id];
    if(!pose||v.controls.enabled)return;
    // MuJoCo and Three both look down local −Z with +Y up.
    inFrame(c,pose);
    c.up.set(0,1,0).applyQuaternion(c.quaternion);
    const overhead=id==='overhead';
    v.controls.target.set(0,0,overhead?-1050:-80).applyQuaternion(c.quaternion).add(c.position);
    // The D415 has a 42.5° vertical FOV. Preserve the horizontal
    // span on narrow screens so both fingertips remain visible.
    c.fov=2*Math.atan(Math.tan(42.5*Math.PI/360)*Math.max(1,16/(9*c.aspect)))*180/Math.PI;
    c.near=overhead?5:.25;c.far=16000;c.zoom=1;c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  contacts(visible,data){
    if(data)this.shapes=data;
    if(visible&&this.shapes&&!this.overlay){
      this.overlay=new ContactOverlay(T,this.scene,this.shapes);
      const m=this.overlay.material;
      m.wireframe=false;m.opacity=.32;m.color.setHex(0x42e7d2);
    }
    if(this.overlay){
      this.overlay.root.visible=visible;
      if(visible&&this.state)this.moveContacts(this.state);
      this.view.draw();
    }
  }

  moveContacts(state){
    // ContactOverlay uses Y-up local geometry. Convert it back to Z-up
    // as for the visual links, but sizes and positions are already mm.
    for(const [name,group] of this.overlay.groups){
      const pose=state.poses[name];
      group.visible=!!pose;
      if(pose){inFrame(group,pose);group.quaternion.multiply(basis);}
    }
  }

  update(state){
    if(this.disposed)return;
    this.state=state;
    if(!this.rig||!state.arms?.left)return;
    let moved=false;
    for(const link of this.links){
      const pose=state.poses[link.name];
      if(!pose){link.visible=false;continue;}
      link.visible=true;
      const before=link.userData.previousPose;
      if(before&&pose.p.every((v,i)=>Math.abs(v-before.p[i])<.0001)&&
                 pose.q.every((v,i)=>Math.abs(v-before.q[i])<.0000001))continue;
      link.userData.previousPose=pose;
      inFrame(link,pose);
      if(!link.userData.nativeAxes)link.quaternion.multiply(basis);
      moved=true;
    }
    for(const [side,q] of Object.entries(state.arms)){
      if(!this.panels[side])continue;
      this.panels[side].drive?.show(state.drive[side]);
      q.forEach((v,i)=>{
        const {out,factor,unit}=this.panels[side].fields[i];
        const number=Math.round(factor*v*100)/100;
        const text=number.toFixed(2)+unit;
        if(out.textContent!==text)out.textContent=text;
      });
    }
    if(!this.scene.visible){
      this.scene.visible=true;
      this.select.value=this.state.cameras?.[this.initialCamera]||this.initialCamera===workspace||this.initialCamera===fingertips||
         (this.initialCamera===floorPlan&&this.rig.arms.left.drive)
        ?this.initialCamera:this.closeup?fingertips:workspace;
      this.selectCamera();
    }
    if(moved){
      for(const g of this.columns)if(g.userData.bay)g.visible=!state.arrived;
      this.view.dirty=true;
      if(this.overlay?.root.visible)this.moveContacts(state);
      this.trackCamera();this.view.draw();
    }
  }

  dispose(){
    this.disposed=true;
    window.removeEventListener('blur',this.brake);
    this.overlay?.dispose();
    this.select.removeEventListener('change',this.onSelect);
    if(this.tip)this.tip.textContent=this.normalTip;
    if(this.select.selectedOptions[0]?.parentElement===this.options){
      const normal=this.view.spec.views[0].name;
      this.select.value=normal;this.view.select(normal);
    }
    this.options?.remove();
    this.ui?.remove();
    this.scene.removeFromParent();
    this.view.robot=null;this.view.dirty=true;
    this.columns.forEach(column=>{column.geometry.dispose();column.material.dispose();});
    this.view.draw();
  }
}
