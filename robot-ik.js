// One Cartesian jog changes a servo target, never the live joint positions.
const weight = .24; // metres per radian in the least-squares objective
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));

// Right multiplication rotates about a *tool* axis. MuJoCo stores the
// local-to-world rotation in row-major order.
function rotate(r, axis, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  for (let i = 0; i < 9; i += 3) {
    const j = i + (axis + 1) % 3, k = i + (axis + 2) % 3;
    const a = r[j], b = r[k];
    r[j] = a*c + b*s;
    r[k] = b*c - a*s;
  }
}

// The angular Jacobian uses world axes. Half the sum of cross products
// of corresponding columns gives sin(theta) times the world error axis.
function error(pos, rot, goalPos, goalRot) {
  const e = new Float64Array(6);
  let trace = 0;
  for (let i = 0; i < 3; i++) {
    e[i] = goalPos[i] - pos[i];
    for (let j = 0; j < 3; j++) {
      const a = 3*((i+1)%3)+j, b = 3*((i+2)%3)+j;
      e[i+3] += (rot[a]*goalRot[b] - rot[b]*goalRot[a])*.5;
      trace += rot[3*i+j]*goalRot[3*i+j];
    }
  }
  const s = Math.hypot(e[3], e[4], e[5]);
  const scale = weight*(s < 1e-10 ? 1 : Math.atan2(s, (trace-1)/2)/s);
  for (let i = 3; i < 6; i++) e[i] *= scale;
  return e;
}

// Solve (JᵀJ + damping² I) dq = Jᵀ error. Damping gives a positive
// definite matrix even near a singularity.
function step(columns, e) {
  const n = columns.length;
  const dot = (a,b) => a.reduce((sum, v, i) => sum + v*b[i], 0);
  const a = columns.map((col,i) => [
    ...columns.map((other,j) => dot(col,other) + (i===j ? 1e-5 : 0)),
    dot(col,e)
  ]);
  for (let i = 0; i < n; i++) {
    for (let j = i+1; j < n; j++) {
      const factor = a[j][i]/a[i][i];
      for (let k = i+1; k <= n; k++) a[j][k] -= factor*a[i][k];
    }
  }
  const dq = new Float64Array(n);
  for (let i = n-1; i >= 0; i--) {
    let b = a[i][n];
    for (let j = i+1; j < n; j++) b -= a[i][j]*dq[j];
    dq[i] = b/a[i][i];
  }
  return dq;
}

// axis 0–2: world X/Y/Z in metres. Axis 3–5: tool X/Y/Z in radians.
// Start from the pending target so successive clicks accumulate even while
// the arm is catching up. Preserve the jaw or hand pose in the action.
export function jog(sim, axis, amount, side=sim.primary) {
  if (!Number.isInteger(axis) || axis < 0 || axis > 5 || !Number.isFinite(amount))
    throw Error('Choose a gripper axis and a finite step.');
  if (Math.abs(amount) > (axis < 3 ? .10 : Math.PI/4))
    throw Error('Use a smaller step (at most 100 mm or 45°).');
  const {mj, m} = sim;
  const robot = sim.forSide(side), arm = robot.arm;
  const n = robot.dof, q = robot.target.slice(0,robot.n);
  if (!amount) return q;
  const site = sim.sites[robot.tcpName].id, nv = m.nv;
  const data = new mj.MjData(m);
  let translation, rotation;
  try {
    translation = new mj.DoubleBuffer(3*nv);
    rotation = new mj.DoubleBuffer(3*nv);
    data.qpos.set(sim.d.qpos);
    const forward = () => {
      for (let i = 0; i < n; i++) data.qpos[arm[i].q] = q[i];
      mj.mj_kinematics(m, data);
    };
    forward();
    const pos = data.site_xpos.subarray(3*site,3*site+3);
    const rot = data.site_xmat.subarray(9*site,9*site+9);
    const goalPos = pos.slice(), goalRot = rot.slice();
    if (axis < 3) goalPos[axis] += amount;
    else rotate(goalRot, axis-3, amount);

    const joints = arm.slice(0,n);
    for (let iter = 0; iter < 30; iter++) {
      const e = error(pos,rot,goalPos,goalRot);
      if (Math.hypot(...e) < 1e-8) return q;
      mj.mj_comPos(m,data);
      mj.mj_jacSite(m,data,translation,rotation,site);
      const p = translation.GetView(), r = rotation.GetView();
      const columns = joints.map(({v}) => [
        p[v],p[nv+v],p[2*nv+v],weight*r[v],weight*r[nv+v],weight*r[2*nv+v]
      ]);
      let dq = step(columns,e);
      // At a hard stop, route an outward motion through the other joints.
      for (let retry = 0; retry < n; retry++) {
        const blocked = joints.findIndex(({lo,hi},i) =>
          (q[i] <= lo && dq[i] < 0) || (q[i] >= hi && dq[i] > 0));
        if (blocked < 0) break;
        columns[blocked].fill(0);
        dq = step(columns,e);
      }
      const scale = .10/Math.max(.10,...dq.map(Math.abs));
      joints.forEach(({lo,hi},i) => {q[i] = clamp(q[i]+scale*dq[i],lo,hi);});
      forward();
    }
    throw Error('The arm cannot reach that pose from here. Try a smaller step or move away from the joint limit.');
  } finally {
    rotation?.delete();
    translation?.delete();
    data.delete();
  }
}
