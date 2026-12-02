// Pinhole views matching workcells/sensors.py. Use the measured model
// camera when present, otherwise a virtual mount on the Panda gripper.
export class RobotCameras {
  constructor(onChange){
    const select=this.select=document.createElement('select');
    select.id='robot-camera';
    select.setAttribute('aria-label','Robot camera');
    select.title='Choose a live camera or return to free orbit';
    select.hidden=true;
    select.onchange=()=>onChange(select.value);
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
      select.replaceChildren(...[['Free orbit',''],['Overhead','overhead'],...mast,...wrists]
        .map(([name,id])=>new Option(name,id)));
    }
    select.hidden=false;
    select.value='';
    if(this.savedFov!=null){
      camera.fov=this.savedFov;this.savedFov=null;
      camera.up.set(0,1,0);
      camera.updateProjectionMatrix();
      orbit.enabled=true;
    }
  }

  get active(){return !!this.select.value;}

  apply(THREE,state,camera,orbit){
    const view=this.select.value;
    if(!view||!state)return;
    this.savedFov??=camera.fov;
    orbit.enabled=false;
    // Convert MuJoCo Z-up into the viewer's Y-up coordinates.
    const world=([x,y,z])=>new THREE.Vector3(x,z,-y);
    if(view==='overhead'){
      const footprint=this.spec.furniture?.overhead||{size:[.90,.71],center:[0,-.22,-.001]};
      const span=1.08*Math.max(footprint.size[1],footprint.size[0]/camera.aspect);
      camera.fov=2*Math.atan(span/2.1)*180/Math.PI;
      orbit.target.copy(world(footprint.center));
      camera.position.copy(orbit.target);camera.position.y+=2.1;
      camera.up.set(0,0,-1);
    }else{
      const side=view==='wrist'?'robot':view.split('_')[0];
      const mount=view==='head'?this.spec.furniture.head:state.arms[side].wristCamera;
      if(mount){
        camera.fov=mount.fov;
        camera.position.copy(world(mount.pos));
        camera.up.copy(world(mount.up));
        orbit.target.copy(camera.position).add(world(mount.forward));
      }else{
        const p=world(state.sites[side+'_tcp']);
        const [w,x,y,z]=state.poses[side+'_hand'].q;
        const rotation=new THREE.Quaternion(x,z,-y,w);
        const local=v=>world(v).applyQuaternion(rotation);
        const sign=['afm','bonder'].includes(this.spec.asset)?-1:1;
        const aim=['probe','nikon'].includes(this.spec.asset) ? .034 : .012;
        const below=this.spec.asset==='nikon'&&side==='left';
        camera.fov=65;
        camera.position.copy(p).add(local(below?[-.082,-.020,.004]:[.071*sign,0,-.048]));
        camera.up.copy(local([0,0,-1]));
        orbit.target.copy(p).add(local(below?[0,.025,.050]:[0,0,aim]));
      }
    }
    camera.lookAt(orbit.target);
    camera.updateMatrixWorld();
  }
}
