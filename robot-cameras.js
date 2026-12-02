// Wrist views use the same optical centres and axes as workcells/sensors.py.
// A mount view orbits the outside of the camera, following its position.
function group(label,entries){
  const section=document.createElement('optgroup');
  section.label=label;
  section.append(...entries.map(([name,id])=>new Option(name,id)));
  return section;
}

// A wrist can start pressed up against an instrument. Pick a clear view of
// the lens on entry, then let the operator orbit it without further raycasts.
function frameMount(THREE,model,lens,forward,up,hand,camera,orbit){
  const reach=lens.clone().sub(hand);
  const outward=reach.clone().projectOnPlane(forward).normalize();
  if(!outward.lengthSq())outward.copy(up);
  const distance=.29*Math.max(1,1/camera.aspect);
  const candidates=[];
  for(const along of [.61,.34,.08]){
    for(const angle of [.75,-.75,0,1.45,-1.45,2.25,-2.25]){
      const dir=outward.clone().applyAxisAngle(forward,angle)
        .multiplyScalar(Math.sqrt(1-along*along)).addScaledVector(forward,along);
      const score=along+dir.y*.34-.15*Math.abs(Math.abs(angle)-.75);
      candidates.push({dir,score});
    }
  }
  model.updateWorldMatrix(true,true);
  const ray=new THREE.Raycaster();
  const right=forward.clone().cross(up);
  const face=[lens,lens.clone().addScaledVector(right,.025),lens.clone().addScaledVector(right,-.025),
    lens.clone().addScaledVector(up,.009),lens.clone().addScaledVector(up,-.009)];
  candidates.sort((a,b)=>b.score-a.score);
  let best=-1;
  for(const {dir} of candidates){
    const eye=lens.clone().addScaledVector(dir,distance);
    let visible=0;
    for(const p of face){
      ray.set(eye,p.clone().sub(eye).normalize());
      ray.far=eye.distanceTo(p)-.004;
      if(!ray.intersectObject(model,true).length)visible++;
      else if(p===lens)break;
    }
    if(visible>best){camera.position.copy(eye);best=visible;}
    if(best===face.length)break;
  }
  orbit.target.copy(lens).addScaledVector(reach,-.32);
}

export class RobotCameras {
  constructor(onChange){
    const select=this.select=document.createElement('select');
    select.id='robot-camera';
    select.setAttribute('aria-label','Robot camera');
    select.title='Look through a camera or orbit its mount';
    select.hidden=true;
    select.onchange=()=>{this.anchor=null;onChange(select.value);};
    document.getElementById('detail').after(select);
  }

  reset(spec,camera,orbit){
    const select=this.select;
    if(this.spec!==spec){
      this.spec=spec;
      const wrists=spec.primary
        ? [['Left wrist','left_wrist'],['Right wrist','right_wrist']]
        : [['Wrist camera','wrist']];
      const mast=spec.furniture?.head?[['Mast camera','head']]:[];
      const shoulder=!!spec.furniture?.overhead?.pos;
      const mounts=spec.primary
        ? [['Left wrist mount','left_mount'],['Right wrist mount','right_mount']]
        : [['Wrist mount','mount']];
      select.replaceChildren(new Option('Camera · Free orbit',''),
        group('Look through camera',[[shoulder?'Above shoulders':'Overhead','overhead'],...mast,...wrists]),
        group('Inspect mount · drag to orbit',[...mounts,[shoulder?'Shoulder camera mount':'Overhead mount','overhead_mount']]));
    }
    select.hidden=false;
    select.value='';
    this.anchor=null;
    if(this.savedFov!=null){
      camera.fov=this.savedFov;this.savedFov=null;
      camera.up.set(0,1,0);
      camera.updateProjectionMatrix();
      orbit.enabled=true;
    }
  }

  get active(){return !!this.select.value;}
  get inspecting(){return this.select.value.endsWith('mount');}

  apply(THREE,state,camera,orbit,model){
    const view=this.select.value;
    if(!view||!state)return;
    this.savedFov??=camera.fov;
    orbit.enabled=this.inspecting;
    // Convert MuJoCo Z-up into the viewer's Y-up coordinates.
    const world=([x,y,z])=>new THREE.Vector3(x,z,-y);
    const fixed=this.spec.furniture?.overhead;
    const shoulder=fixed?.pos;
    if(view==='overhead_mount'){
      if(!this.anchor){
        this.anchor=world(shoulder||state.poses.overhead_mount.p);
        camera.fov=this.savedFov;camera.up.set(0,1,0);
        orbit.target.copy(this.anchor);orbit.target.y+=shoulder?-.050:.095;
        const offset=shoulder?world([.30,.38,-.09]):new THREE.Vector3(.31,-.26,.36);
        camera.position.copy(orbit.target).addScaledVector(offset,Math.max(1,1/camera.aspect));
        orbit.update();
      }
    }else if(view==='overhead'&&!shoulder){
      const footprint=fixed||{size:[.90,.71],center:[0,-.22,-.001]};
      const span=1.08*Math.max(footprint.size[1],footprint.size[0]/camera.aspect);
      camera.fov=2*Math.atan(span/2.1)*180/Math.PI;
      orbit.target.copy(world(footprint.center));
      camera.position.copy(world(state.poses.overhead_mount.p));
      camera.up.set(0,0,-1);
    }else{
      const side=this.spec.primary?view.split('_')[0]:'robot';
      const mount=view==='overhead'?fixed:view==='head'?this.spec.furniture.head:state.arms[side].wristCamera;
      const lens=world(mount.pos),forward=world(mount.forward),up=world(mount.up);
      if(this.inspecting){
        camera.fov=this.savedFov;
        camera.up.set(0,1,0);
        if(!this.anchor){
          frameMount(THREE,model,lens,forward,up,world(state.poses[side+'_hand'].p),camera,orbit);
          orbit.update();
        }else{
          const delta=lens.clone().sub(this.anchor);
          orbit.target.add(delta);camera.position.add(delta);
        }
        this.anchor=lens;
      }else{
        camera.fov=mount.fov;
        if(view==='overhead'&&camera.aspect<4/3)
          camera.fov=360/Math.PI*Math.atan(Math.tan(mount.fov*Math.PI/360)*4/(3*camera.aspect));
        camera.position.copy(lens);
        camera.up.copy(up);
        orbit.target.copy(lens).addScaledVector(forward,view==='head'?1:.10);
      }
    }
    camera.lookAt(orbit.target);
    camera.updateMatrixWorld();
  }
}
