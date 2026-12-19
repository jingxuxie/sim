// MuJoCo's two keyhole hooks hold the Herzan shut until their slots clear the studs.
import {Assembly} from './rooms-physics.js';

export class Cabinet extends Assembly {
  constructor(mj, spec) {
    super(mj, spec);
    const {handles, lift, swing} = spec.cabinet;
    this.handles = handles.map(key => this.parts.get(key));
    this.catches = this.handles.slice(0, 2);
    this.doors = this.handles.slice(2);
    for (const [i, part] of this.handles.entries()) {
      part.axis = i;
      part.bolt = i < 2;
      part.stop = part.bolt ? .031 : .72;
      part.goal = part.bolt ? lift : swing;
    }
    this.reset();
  }

  reset() {
    const {mj, m, d} = this;
    mj.mj_resetData(m, d);
    m.opt.disableactuator = (1 << this.handles.length) - 1;
    for (const part of this.handles) part.drive = null;
    mj.mj_forward(m, d);
    this.grip = null;
    this.complete = false;
  }

  finish(reference, background) {
    // Project the closed cabinet's paint, reflections and contact shadows
    // onto each moving part. Surfaces hidden in that view use the light probe.
    for (const part of this.parts.values()) {
      this.pose(part, part.node.position, part.node.quaternion);
      part.node.updateWorldMatrix(true, true);
      part.node.traverse(mesh => {
        if (!mesh.material) return;
        const baseFinish = mesh.material.onBeforeCompile;
        const closed = mesh.matrixWorld.clone();
        mesh.material = mesh.material.clone();
        mesh.material.onBeforeCompile = shader => {
          Object.assign(shader.uniforms, {
            closedColor:{value:reference.color},
            closedDepth:{value:reference.depth},
            closedPose:{value:closed},
            paint:{value:mesh.material.name.endsWith('herzan')}
          });
          shader.vertexShader = 'uniform mat4 closedPose; varying vec4 source; varying float turn;\n'
            + shader.vertexShader.replace('#include <project_vertex>', `
              #include <project_vertex>
              source = projectionMatrix * viewMatrix * closedPose * vec4(transformed, 1.);
              turn = 1. - dot(normalize(modelMatrix[0].xyz), normalize(closedPose[0].xyz));
            `);
          shader.fragmentShader = `
            uniform sampler2D closedColor, closedDepth;
            uniform bool paint;
            varying vec4 source;
            varying float turn;
          ` + shader.fragmentShader.replace('#include <dithering_fragment>', `
            #include <dithering_fragment>
            vec2 uv = .5 * source.xy / source.w + .5;
            float gap = abs(source.w - texture2D(closedDepth, uv).r);
            float seen = 1. - smoothstep(.0015, .005, gap);
            vec3 finish = texture2D(closedColor, uv).rgb;
            // Behind each pull, borrow the paint and soft shadow from
            // either side only where the same door plane continues.
            if (paint && gap > .01) {
              vec2 side = vec2(.019, 0.);
              float a = texture2D(closedDepth, uv - side).r;
              float b = texture2D(closedDepth, uv + side).r;
              if (abs(a - source.w) < .003 && abs(b - source.w) < .003) {
                finish = .46 * (texture2D(closedColor, uv - side).rgb + texture2D(closedColor, uv + side).rgb);
                seen = 1.;
              }
            }
            float swung = smoothstep(.0001, .24, turn);
            float keep = seen * mix(.99, .54, swung);
            if (gl_FragColor.a < .5) keep *= 1. - swung;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, finish, keep);
            gl_FragColor.a = mix(gl_FragColor.a, 1., keep);
          `);
          baseFinish(shader);
        };
      });
    }
    // Keep light from leaking through the seam while both doors are shut.
    const backdrop = background.material.uniforms.photograph;
    const lit = backdrop.value;
    return () => {
      backdrop.value = this.doors.some(p => this.d.qpos[p.q] > .004) ? lit : reference.color;
    };
  }

  control(name, ray) {
    // A finger can land on a stud or on the door beside its small sliding tab.
    if (name === 'herzan_left' || name === 'herzan_right') {
      for (const part of this.catches) {
        if (ray.distanceToPoint(this.pose(part).position) < .065) return part.name;
      }
    }
    return name;
  }

  pick(name) {
    if (!name) return;
    const part = this.parts.get(name.replace(/_hatch$/, ''));
    if (!this.handles.includes(part)) return;
    // Let go of a blocked handle before changing a catch. A sustained
    // outward pull pins the sliders against their studs.
    if (part.bolt) {
      for (const door of this.doors) {
        if (door.drive?.target > 0 && this.d.qpos[door.q] < .01) this.letGo(door);
      }
    }
    const q = this.d.qpos[part.q];
    const target = part.drive?.target ?? q;
    if (!part.drive) this.d.ctrl[part.axis] = q;
    this.m.opt.disableactuator &= ~(1 << part.axis);
    this.grip = part.drive = {part, start:this.pose(part).position, q, target, released:false};
    return this.grip;
  }

  letGo(part) {
    this.m.opt.disableactuator |= 1 << part.axis;
    part.drive = null;
    if (this.grip?.part === part) this.grip = this.handles.find(p => p.drive)?.drive ?? null;
  }

  drag(dy, dx, width) {
    const g = this.grip;
    if (!g) return;
    // Travel in the calibrated square image, as a fraction of its width.
    const sign = g.part.name === 'herzan_left' ? -1 : 1;
    const travel = g.part.bolt ? dy / .021 : sign * dx / .34;
    const change = g.part.stop * travel / width;
    g.target = Math.max(0., Math.min(g.part.stop, g.q + change));
  }

  release(tapped) {
    const g = this.grip;
    if (!g) return;
    if (tapped) g.target = g.target >= g.part.goal ? 0. : g.part.stop;
    g.released = true;
    g.until = this.d.time + (g.part.bolt ? .6 : 1.9);
  }

  nudge(event) {
    if (event.altKey || event.metaKey || event.ctrlKey) return false;
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft'];
    let part = this.handles[keys.indexOf(event.key)];
    if (event.code === 'Space') {
      part = this.handles.find(p => (p.drive?.target ?? this.d.qpos[p.q]) < p.goal);
      if (!part) return true;
    }
    if (!part) return false;
    if (!event.repeat) {
      this.pick(part.name);
      this.release(true);
    }
    return true;
  }

  advance(ticks) {
    const {m, d, mj} = this;
    const opt = m.opt;
    for (let t = 0; t < ticks; t++) {
      const lifting = this.catches.some(p => p.drive?.target >= p.goal && d.qpos[p.q] < p.goal);
      for (const part of this.handles) {
        const g = part.drive;
        if (!g) continue;
        if (lifting && !part.bolt && g.target > 0 && d.qpos[part.q] < .01) continue;
        const step = opt.timestep * (part.bolt ? .11 : .78);
        const i = part.axis;
        // Press past static hinge friction until both studs line up again.
        const seating = !part.bolt && g.target === 0.;
        const target = seating ? -.012 : g.target;
        d.ctrl[i] += Math.max(-step, Math.min(step, target - d.ctrl[i]));
        const tolerance = part.bolt || seating ? .0004 : .006;
        const atRest = Math.abs(d.qpos[part.q] - g.target) < tolerance
          && Math.abs(d.qvel[part.v]) < tolerance;
        if (g.released && (atRest || d.time > g.until)) this.letGo(part);
      }
      mj.mj_step(m, d);
    }
    mj.mj_kinematics(m, d);
    this.complete = this.handles.every(p => !p.drive && d.qpos[p.q] >= p.goal);
  }

  status() {
    if (this.complete) return 'Both doors open';
    const [upper, lower, right, left] = this.handles.map(p => this.d.qpos[p.q] >= p.goal);
    const blocked = this.doors.some(p => p.drive && this.d.qpos[p.q] < .01 && this.d.ctrl[p.axis] > .06);
    if (blocked && (!upper || !lower)) return 'Still latched. Lift both catches first.';
    if (!upper && !lower) return 'Tap or lift the catches above and below the handles.';
    if (!upper) return 'Raise the upper catch.';
    if (!lower) return 'Raise the lower catch.';
    if (!right && !left) return 'Tap or drag both doors outward.';
    if (!right) return 'Open the right door.';
    if (!left) return 'Open the left door.';
    return this.grip?.released ? 'Doors opening…' : 'Release the handle.';
  }
}
