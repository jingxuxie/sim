// Pan and tilt around the mast pivot. The same body carries the physical
// housing and the calibrated D415 lens in native MuJoCo and WebAssembly.
function activeTarget(sim, settings) {
  const task = sim.spec.workflow;
  if ((task==='mla.position' || task==='mla.access') && sim.q('sash')>.245) {
    return 'Window switch';
  }
  if (['etcher_2.open','etcher_2.inspect','etcher_2.close'].includes(task)) {
    if (sim.q('hood')<.38) return 'Hood handle';
    if (sim.q('viewport')<1.62 || task==='etcher_2.close') return 'Lid handle';
    return 'Sample';
  }
  return settings.defaults[task] || Object.keys(settings.targets)[0];
}

export function aimCamera(sim, state, view) {
  const settings = sim.spec.furniture?.overhead;
  if (!settings?.targets) return;
  if (view !== undefined) {
    const label = view?.startsWith('aim:') ? view.slice(4) : '';
    sim.shoulderTarget = Object.hasOwn(settings.targets, label) ? label : '';
  }
  const label = sim.shoulderTarget || activeTarget(sim, settings);
  const target = settings.targets[label];
  const {d,m,mj} = sim;
  const head = sim.bodies.shoulder_camera.id;
  const mount = m.body_mocapid[head];
  const lens = sim.overheadId ??= mj.mj_name2id(m, mj.mjtObj.mjOBJ_CAMERA.value, 'overhead');
  const pivot = d.mocap_pos.subarray(3*mount,3*mount+3);
  const geom = target.startsWith('@');
  const id = geom ? sim.geoms[target.slice(1)].id : sim.sites[target].id;
  const positions = geom ? d.geom_xpos : d.site_xpos;
  const point = positions.subarray(id*3,id*3+3);
  const [x,y,z] = point.map((v,i)=>v-pivot[i]);
  const pan = Math.atan2(x, Math.max(.005,y));
  const distance = Math.max(.001, Math.hypot(x,y,z));
  const tilt = Math.atan2(-z,Math.hypot(x,y)) + Math.asin(Math.min(1,m.cam_pos[3*lens+1]/distance));
  const yaw = -pan/2;
  const pitch = (Math.PI/2 - Math.min(Math.PI/2,Math.max(-Math.PI/6,tilt)))/2;
  d.mocap_quat.set([Math.cos(yaw)*Math.cos(pitch),Math.cos(yaw)*Math.sin(pitch),
                    Math.sin(yaw)*Math.sin(pitch),Math.sin(yaw)*Math.cos(pitch)],4*mount);
  mj.mj_kinematics(m,d);
  mj.mj_camlight(m,d);
  if (!state) return;
  state.poses.shoulder_camera.q = Array.from(d.xquat.subarray(4*head,4*head+4));
  const r = d.cam_xmat.subarray(9*lens,9*lens+9);
  state.overhead = {
    label, pos:Array.from(d.cam_xpos.subarray(3*lens,3*lens+3)),
    up:[r[1],r[4],r[7]], forward:[-r[2],-r[5],-r[8]], fov:m.cam_fovy[lens]
  };
}
