// Counterbalanced sash and independently hinged glassware cabinet doors.
import * as THREE from 'three';
import {Assembly} from './rooms-physics.js';

// Reproject the closed view onto opaque handles, rails and notices. Glass
// transmits the stationary contents of the shelf at the current screen ray.
// As a door swings, the room probe supplies angle-dependent reflections.
function accessFinish(mesh, reference, motion, sash) {
  const finish = mesh.material.onBeforeCompile;
  const surface = mesh.material = mesh.material.clone();
  if (sash && mesh.name.startsWith('Inscription')) {
    // Small letters need their vector outlines at every zoom level.
    surface.onBeforeCompile = finish;
    return;
  }
  const glass = surface.transparent;
  const closedPose = mesh.matrixWorld.clone();
  if (glass) {
    surface.color.setHex(0xffffff);
    surface.side = THREE.FrontSide;
    surface.depthWrite = false;
    surface.roughness = .12;
    surface.metalness = 1;
  }
  surface.customProgramCacheKey = () => glass ? 'access-pane' : 'access-hardware';
  surface.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      closedColor: {value: reference.color}, closedDepth: {value: reference.depth},
      closedPose: {value: closedPose}, motion, sash: {value: sash}
    });
    shader.vertexShader = 'uniform mat4 closedPose; varying vec4 referencePoint;\n'
      + shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        referencePoint = ${glass ? 'gl_Position' :
          'projectionMatrix * viewMatrix * closedPose * vec4(transformed, 1.)'};
      `);
    const hardware = `
      float seen = 1. - smoothstep(.0015, .005, gap);
      float turned = sash ? 0. : smoothstep(.01, .9, motion);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, measured, seen * mix(.99, .62, turned));`;
    const pane = `
      float fixedView = sash ? 1. : 1.-smoothstep(.0, .095, motion);
      float keep = fixedView * (1.-smoothstep(.001, .004, gap));
      if (sash) {
        // The inspection sticker is printed 0.17 mm in front of the glass,
        // too close for the depth mask to separate it. Interpolate the side
        // wall behind it so that only the sticker on the rising mesh remains.
        vec2 at = partPoint.xz + vec2(0.,motion);
        vec2 extent = abs(at - vec2(-.461,.339)) - vec2(.017,.0315);
        float sticker = 1.-smoothstep(.003,.012,max(extent.x,extent.y));
        vec2 perMetre = dFdy(uv) / max(dFdy(partPoint.z), .00001);
        vec3 below = texture2D(closedColor, uv + perMetre*(.292-at.y)).rgb;
        vec3 above = texture2D(closedColor, uv + perMetre*(.387-at.y)).rgb;
        vec3 wall = mix(below, above, smoothstep(.292,.387,at.y));
        measured = mix(measured,wall,sticker);
        // The black lettering also lies directly on the pane. Read between
        // the lines of the notices, along the diagonal edge of the worktop.
        vec2 notice = abs(at - vec2(-.427,.125)) - vec2(.049,.069);
        float ink = 1.-smoothstep(0.,.005,max(notice.x,notice.y));
        if (ink > 0.) {
          float pitch = .00832;
          float first = at.y < .081 ? .05993 : .09090;
          float offset = fract((at.y-first)/pitch + .5);
          vec2 line = pitch*vec2(smoothstep(-.472,-.457,at.x)*perMetre.y,perMetre.y);
          below = textureLod(closedColor,uv - line*offset,0.).rgb;
          above = textureLod(closedColor,uv + line*(1.-offset),0.).rgb;
          measured = mix(measured, mix(below,above,offset), ink);
        }
      }
      float grazing = pow(1.-abs(dot(normal,normalize(vViewPosition))), 4.5);
      float haze = mix(.24, .96, grazing);
      // The baked colour includes transmitted light. When the view no longer
      // matches it, alpha blend just the reflection, leaving the shelf visible.
      vec3 reflected = gl_FragColor.rgb * mix(.64, .99, grazing);
      float alpha = mix(haze, 1., keep);
      gl_FragColor = vec4(mix(reflected, measured, keep/alpha), alpha);`;
    shader.fragmentShader = `
      uniform sampler2D closedColor, closedDepth;
      uniform float motion;
      uniform bool sash;
      varying vec4 referencePoint;
    ` + shader.fragmentShader.replace('#include <dithering_fragment>', `
      #include <dithering_fragment>
      vec2 uv = .5 + .5 * referencePoint.xy / referencePoint.w;
      float gap = abs(referencePoint.w - texture2D(closedDepth, uv).r);
      vec3 measured = texture2D(closedColor, uv).rgb;
      ${glass ? pane : hardware}
    `);
    finish(shader);
  };
}

export class Access extends Assembly {
  constructor(mj, spec) {
    super(mj, spec);
    this.settings = spec.access;
    this.sash = this.settings.kind === 'sash';
    this.handles = this.settings.handles.map((name, index) => {
      const part = this.parts.get(name);
      part.index = index;
      part.motion = {value: 0};
      return part;
    });
    this.help = this.sash
      ? 'Drag the sash up or down. Tap or press Space to toggle it. Up and Down adjust the gap.'
      : 'Drag a door or tap to toggle it. Space operates both doors. Left and Right toggle each side.';
    // Sash displacement per viewport width at the handle's depth.
    this.span = 36 * new THREE.Vector3(...spec.eye).distanceTo(new THREE.Vector3(...spec.center)) / spec.lens;
    this.reset();
  }

  reset() {
    this.mj.mj_resetData(this.m, this.d);
    this.m.opt.disableactuator = (1 << this.handles.length) - 1;
    for (const part of this.handles) part.drive = null;
    this.grip = null;
    this.mj.mj_forward(this.m, this.d);
  }

  finish(reference, background) {
    for (const part of this.handles) {
      this.pose(part, part.node.position, part.node.quaternion);
      part.node.updateWorldMatrix(true, true);
      part.node.traverse(mesh => {
        if (mesh.material) accessFinish(mesh, reference, part.motion, this.sash);
      });
    }
    const backdrop = background.material.uniforms.photograph;
    const open = backdrop.value;
    return () => {
      for (const part of this.handles) part.motion.value = this.d.qpos[part.q];
      const shut = this.handles.every(p => p.motion.value < .0003);
      backdrop.value = shut ? reference.color : open;
      // The closed photograph includes the seam shadows and glass haze.
      // These nodes still participate in ray picking while hidden.
      for (const part of this.handles) part.node.visible = !shut;
    };
  }

  pick(name) {
    const part = this.parts.get(name);
    if (!part) return;
    const q = this.d.qpos[part.q];
    const target = part.drive?.target ?? q;
    this.m.opt.disableactuator &= ~(1 << part.index);
    this.d.ctrl[part.index] = q;
    this.grip = part.drive = {part, origin: q, target, until: Infinity};
    return this.grip;
  }

  drag(dy, dx, width) {
    const g = this.grip;
    if (!g) return;
    const {stop} = this.settings;
    const outward = g.part.index === 0 ? -dx : dx;
    // At full swing an upper door's free edge crosses 41% of the image.
    const travel = this.sash ? dy * this.span : outward * stop / .41;
    g.target = THREE.MathUtils.clamp(g.origin + travel / width, 0, stop);
  }

  release(tapped) {
    const g = this.grip;
    if (!g) return;
    const {stop, goal, step} = this.settings;
    if (tapped) g.target = g.target >= goal ? 0 : stop;
    g.until = this.d.time + Math.abs(g.target - this.d.qpos[g.part.q])/step + .65;
  }

  nudge(event) {
    if (event.altKey || event.metaKey || event.ctrlKey) return false;
    const {stop, goal} = this.settings;
    if (event.code === 'Space') {
      if (event.repeat) return true;
      const open = this.handles.every(p => (p.drive?.target ?? this.d.qpos[p.q]) >= goal);
      for (const part of this.handles) {
        this.pick(part.name).target = open ? 0 : stop;
        this.release(false);
      }
    } else if (this.sash && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      const g = this.pick(this.handles[0].name);
      const step = event.shiftKey ? .05 : .01;
      // Start from the displayed millimetre so track friction does not
      // progressively shorten a sequence of separate keystrokes.
      const start = Math.round(1000*g.target)/1000;
      g.target = THREE.MathUtils.clamp(start + (event.key === 'ArrowUp' ? step : -step), 0, stop);
      this.release(false);
    } else if (!this.sash && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      if (event.repeat) return true;
      this.pick(this.handles[event.key === 'ArrowLeft' ? 0 : 1].name);
      this.release(true);
    } else return false;
    return true;
  }

  advance(ticks) {
    const {m, d, mj, settings} = this;
    const step = settings.step * m.opt.timestep;
    const press = this.sash ? .001 : .003;
    for (let k = 0; k < ticks; k++) {
      for (const part of this.handles) {
        const drive = part.drive;
        if (!drive) continue;
        // Keep a small preload against each stop until the handle comes to
        // rest. Between stops, hinge or track friction holds it after release.
        let target = drive.target;
        if (target === 0) target -= press;
        if (target === settings.stop) target += press;
        const i = part.index;
        d.ctrl[i] += THREE.MathUtils.clamp(target-d.ctrl[i], -step, step);
        const seated = Math.abs(d.qpos[part.q] - drive.target) < press * .25
          && Math.abs(d.qvel[part.v]) < press;
        if (d.time >= drive.until || (Number.isFinite(drive.until) && seated)) {
          m.opt.disableactuator |= 1 << i;
          part.drive = null;
          if (drive === this.grip) this.grip = this.handles.find(p => p.drive)?.drive ?? null;
        }
      }
      mj.mj_step(m, d);
    }
    mj.mj_kinematics(m, d);
  }

  status() {
    const q = this.handles.map(p => Math.max(0, this.d.qpos[p.q]));
    if (this.sash) return `Sash gap ${Math.round(1000*(this.settings.gap + q[0]))} mm`;
    const [left, right] = q.map(angle => Math.round(180*angle/Math.PI));
    return `Left ${left}° · Right ${right}°`;
  }
}
