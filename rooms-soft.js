// The contact pieces and the weighted skin come from the whole-room MJCF.
import * as THREE from 'three';
import {Assembly} from './rooms-physics.js';

const up = new THREE.Vector3(0, 0, 1);

// A picked triangle selects the most influential link. Only that link
// receives a pinch force. The rest of the mesh bends under its own weight.
function vertexOwners(m) {
  const owners = new Int32Array(m.nskinvert), weights = new Float32Array(m.nskinvert);
  const ids = m.skin_bonevertid, w = m.skin_bonevertweight;
  for (let b = 0; b < m.nskinbone; b++) {
    const start = m.skin_bonevertadr[b], count = m.skin_bonevertnum[b];
    const body = m.skin_bonebodyid[b];
    for (let j = start; j < start + count; j++) {
      if (weights[ids[j]] < w[j]) {
        weights[ids[j]] = w[j];
        owners[ids[j]] = body;
      }
    }
  }
  return owners;
}

// The collision pieces carry the load. Compress finer, interpolated wrinkles
// that extend past those pieces into the desk, lid or walls of the carton.
// Blend the two directions at a corner so a fold can slide around the lip.
function pressFolds(vertices, support) {
  const [x, y, z] = support.top;
  const [c, s] = support.axis;
  const [w, d] = support.half;
  const slot = support.slot;
  const cushion = .00038;
  const skin = (slot ? .00056 : .00025) + cushion;
  for (let j=0; j<vertices.length; j+=3) {
    let dz = vertices[j+2]-z;
    if (dz >= skin || dz < -support.depth) continue;
    const dx = vertices[j]-x, dy = vertices[j+1]-y;
    const u = dx*c+dy*s, v = dy*c-dx*s;
    const du = Math.abs(u)-w, dv = Math.abs(v)-d;
    if (support.recess) {
      // Drape over the raised rim and settle against the lid between ribs.
      dz += support.recess*THREE.MathUtils.smoothstep(-Math.max(du,dv),.004,.008);
    }
    // A crease crossing into the carton can be closest to the lid,
    // the outside wall, or the inside of the slit. A point belongs to
    // the open slit only if it clears both inner walls.
    const insideU = slot ? slot[0]-Math.abs(u) : -Infinity;
    const insideV = slot ? slot[1]-Math.abs(v) : -Infinity;
    const slit = Math.min(insideU,insideV);
    const face = Math.max(du,dv,dz,slit);
    if (face >= skin || face < -.008) continue;
    // Approach the surface smoothly. A hard clamp makes overlapping
    // wrinkles coplanar and produces speckles when their depths tie.
    const gap = skin-face;
    const offset = gap*gap/(gap+cushion);
    const blend = .0017+offset;
    let a = Math.max(0, 1-(face-du)/blend);
    let b = Math.max(0, 1-(face-dv)/blend);
    if (slot) {
      // Squeeze toward the open slit as the sheet passes the torn edge.
      // At the end of the slit both horizontal directions can contribute.
      const squeeze = 1-(face-slit)/blend;
      a -= Math.max(0, squeeze-(insideU-slit)/blend);
      b -= Math.max(0, squeeze-(insideV-slit)/blend);
    }
    a *= Math.sign(u);
    b *= Math.sign(v);
    vertices[j] += offset*(a*c-b*s);
    vertices[j+1] += offset*(a*s+b*c);
    vertices[j+2] += offset*Math.max(0, 1-(face-dz)/blend);
  }
}

// Project the moving skin into a small height map. The shallow folds
// cast sharp shadows; mip levels average progressively wider patches
// of the overhead light as the glove or sheet lifts off the surface.
function foldLighting(sheet, background) {
  const size = 128, span = sheet.glove ? .32 : .128;
  const pixels = new Uint8Array(4*size*size);
  const map = sheet.shadowMap = new THREE.DataTexture(pixels, size, size);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  const bounds = new THREE.Vector4(0, 0, 0, span);
  const uniforms = {folds:{value:map}, region:{value:bounds}};
  const occlusion = `
    uniform sampler2D folds;
    uniform vec4 region;
    float blocked(vec3 world, float level, float reach, bool self) {
      vec3 p = world - region.xyz;
      vec4 fold = textureLod(folds, p.xy / region.w, level);
      if (fold.a < .01) return 0.;
      vec2 layers = region.w * fold.rg / fold.a - p.z;
      float rise = self ? layers.y : layers.x;
      float above = smoothstep(-.001, .002, layers.y + (self ? -.002 : .0008));
      return fold.a * above * exp(-max(0., rise) / reach);
    }
  `;
  const bg = background.material;
  Object.assign(bg.uniforms, uniforms);
  bg.fragmentShader = occlusion + bg.fragmentShader.replace('gl_FragColor = vec4(rgb, 1.0);', `
    vec3 p = (orientation * local).xyz;
    float mask = .54*blocked(p, .3, .004, false) + .21*blocked(p, 1.2, .009, false)
               + .15*blocked(p, 2.6, .028, false) + .10*blocked(p, 4., .083, false);
    // The blue nitrile tints the light beneath it. A white ply passes
    // much more light through to the carton.
    vec3 absorb = ${sheet.glove ? 'vec3(.77,.69,.60)' : 'vec3(.36)'};
    gl_FragColor = vec4(rgb * (1.-mask*absorb), 1.);
  `);
  const material = sheet.surface.material, finish = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    finish(shader);
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.depthBehind = bg.uniforms.distanceMap;
    const varying = 'varying vec3 posed; varying vec4 projected;\n';
    shader.vertexShader = varying + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n posed = position; projected = gl_Position;');
    shader.fragmentShader = 'uniform sampler2D depthBehind;\n' + varying + occlusion +
      shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec3 facing = inverseTransformDirection(normal,viewMatrix);
        float upward = smoothstep(-.22,.87,facing.z);
        float shadow = .43*blocked(posed, .5, .017, true) + .33*blocked(posed, 1.8, .051, true);
        // The desk obscures light at the bottom edge of a fold.
        vec2 uv = .5 + .5*projected.xy/projected.w;
        float gap = texture2D(depthBehind,uv).r - projected.w;
        float edge = (1.-upward) * (1.-smoothstep(0.,.011,gap));
        // Directional exposure in stops, fitted to the same three poses
        // in Cycles. Light bounced off the pale desk fades with height.
        if (${sheet.glove}) {
          float raised = smoothstep(.002,.219,posed.z - ${sheet.settings.surfaceZ.toFixed(6)});
          float probe = dot(facing,vec3(.59,-.20,.61));
          float light = .56*upward + max(probe,-.06) - .34*raised - .86*shadow - .65*edge;
          outgoingLight.r += (.32-.10*shadow)*outgoingLight.g;
          outgoingLight *= vec3(.71,.83,1.18)*exp2(light);
        } else {
          float light = dot(facing,vec3(-.05,.08,.82)) - .30*shadow - .81*edge;
          outgoingLight *= vec3(.81,.86,.88)*exp2(light);
        }
        #include <opaque_fragment>
      `);
  };
  return geometry => {
    const pitch = span/size, p = geometry.boundingSphere.center;
    bounds.x = Math.floor(p.x/pitch)*pitch - span/2;
    bounds.y = Math.floor(p.y/pitch)*pitch - span/2;
    bounds.z = p.z - span/2;
    pixels.fill(0);
    const v = geometry.attributes.position.array;
    for (let j=0; j<v.length; j+=3) {
      const x = Math.floor((v[j]-bounds.x)/pitch), y = Math.floor((v[j+1]-bounds.y)/pitch);
      const z = Math.round(255*(v[j+2]-bounds.z)/span);
      const i = 4*(y*size+x);
      pixels[i] = pixels[i+3] ? Math.min(z,pixels[i]) : z;
      pixels[i+1] = Math.max(z,pixels[i+1]);
      pixels[i+3] = 255;
    }
    map.needsUpdate = true;
  };
}

export class Sheet extends Assembly {
  constructor(mj, spec) {
    super(mj, spec);
    this.settings = spec.soft;
    this.center = new THREE.Vector3(...spec.center);
    const view = this.center.clone().sub(new THREE.Vector3(...spec.eye));
    this.width = view.length()*36/spec.lens;
    this.right = view.normalize().cross(up);
    this.vertical = this.width/this.right.length();
    this.right.normalize();
    this.mass = Array.from(this.parts.values()).reduce((sum, p) => sum+p.mass, 0);
    this.owners = vertexOwners(this.m);
    this.scene = new mj.MjvScene(this.m, 1);
    this.glove = spec.name === 'afm';
    this.help = this.glove ? 'Lift and drop the glove with Space.' : 'Lift and drop the lens tissue with Space.';
    this.reset();
  }

  reset() {
    this.mj.mj_resetDataKeyframe(this.m, this.d, 0);
    this.mj.mj_forward(this.m, this.d);
    this.grip = null;
    this.clear = false;
    this.hang = 0;
    this.update();
  }

  mesh() {
    const m = this.m, geo = new THREE.BufferGeometry();
    geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(m.skin_face), 1));
    geo.setAttribute('bindPoint', new THREE.Float32BufferAttribute(m.skin_vert,3));
    for (const key of ['position','normal']) {
      geo.setAttribute(key, new THREE.BufferAttribute(new Float32Array(3*m.nskinvert),3)
        .setUsage(THREE.DynamicDrawUsage));
    }
    const rgba = m.mat_rgba;
    const material = new THREE.MeshStandardMaterial({
      color:new THREE.Color().setRGB(rgba[0],rgba[1],rgba[2],THREE.SRGBColorSpace),
      roughness:m.mat_roughness[0], side:THREE.DoubleSide
    });
    this.surface = new THREE.Mesh(geo,material);
    return this.surface;
  }

  finish(reference, background) {
    const castShadow = foldLighting(this, background);
    const supports = this.settings.supports || [];
    return () => {
      const geo = this.surface.geometry;
      const {position, normal} = geo.attributes;
      position.array.set(this.scene.skinvert);
      normal.array.set(this.scene.skinnormal);
      for (const support of supports) pressFolds(position.array, support);
      position.needsUpdate = normal.needsUpdate = true;
      geo.computeBoundingSphere();
      castShadow(geo);
    };
  }

  control(name, ray, hit) {
    const owner = this.owners[hit.face.a];
    for (const part of this.parts.values()) if (owner === part.id) return part.name;
  }

  pick(name) {
    const part = this.parts.get(name);
    const start = new THREE.Vector3().fromArray(this.d.xipos, 3*part.id);
    const inertia = this.m.body_inertia.subarray(3*part.id,3*part.id+3);
    const drag = 105*Math.min(...inertia);
    this.clear = false;
    this.hang = 0;
    this.grip = {part, start, drag, target:start.clone(), aim:start.clone(), previous:start.clone()};
    return this.grip;
  }

  drag(dy, dx, size) {
    const {start, target} = this.grip;
    const offset = start.clone().sub(this.center).dot(this.right);
    const limit = this.width*.31;
    const shift = THREE.MathUtils.clamp(dx*this.width/size, -limit-offset, limit-offset);
    target.copy(start).addScaledVector(this.right, shift);
    const high = this.settings.surfaceZ+this.settings.lift;
    target.z = THREE.MathUtils.clamp(start.z + dy*this.vertical/size, start.z, high);
  }

  release(tapped) {
    if (tapped) {
      this.grip.target.z = this.settings.surfaceZ+this.settings.lift;
      // Carry the lifted cuff above the clear part of the preparation desk.
      if (this.glove) this.grip.target.lerp(
        this.center.clone().setZ(this.grip.target.z), .72);
    } else {
      this.grip = null;
      this.d.xfrc_applied.fill(0);
    }
  }

  nudge(event) {
    if (event.code !== 'Space' || event.repeat) return false;
    if (this.grip) {
      this.release(false);
    } else {
      let point = this.parts.get(this.settings.root);
      if (!this.glove) {
        const pos = this.d.xipos;
        for (const part of this.parts.values()) {
          if (pos[3*part.id+2] > pos[3*point.id+2]) point = part;
        }
      }
      this.pick(point.name);
      this.release(true);
    }
    return true;
  }

  advance(ticks) {
    const {m,d,mj,grip,mass} = this, dt = m.opt.timestep;
    const k = 1200*mass;
    const point = new THREE.Vector3(), delta = new THREE.Vector3();
    for (let j=0; j<ticks; j++) {
      if (grip) {
        const {part, aim, target, previous} = grip;
        mj.mj_kinematics(m,d);
        point.fromArray(d.xipos,3*part.id);
        aim.add(delta.subVectors(target,aim).clampLength(0,.36*dt));
        // Dampen the COM velocity. Limit the impulse even at a fingertip.
        const damping = Math.min(62*mass, .78*part.mass/dt);
        delta.subVectors(previous,point).multiplyScalar(damping/dt);
        previous.copy(point);
        delta.addScaledVector(point.sub(aim),-k);
        delta.clampLength(0,30*mass).toArray(d.xfrc_applied,6*part.id);
        // Friction at the pinch slows the free spin without setting an angle.
        delta.fromArray(d.cvel,6*part.id).multiplyScalar(-grip.drag);
        delta.clampLength(0,.32*part.mass).toArray(d.xfrc_applied,6*part.id+3);
      }
      mj.mj_step(m,d);
    }
    mj.mj_kinematics(m,d);
    this.update();
  }

  update() {
    this.mj.mjv_updateSkin(this.m,this.d,this.scene);
    const skin = this.scene.skinvert, base = this.settings.surfaceZ;
    this.low = Infinity;
    for (let j=2; j<skin.length; j+=3) this.low = Math.min(this.low, skin[j]-base);
    if (this.grip && this.low > .012) {
      this.clear = true;
      this.hang = this.d.xipos[3*this.grip.part.id+2]-base-this.low;
    }
  }

  status() {
    if (this.grip) {
      if (this.clear) return 'Lifted clear · tap again or press Space to drop.';
      return this.glove ? 'Lift the whole glove off the desk.' : 'Pull the tissue out of the slot.';
    }
    if (this.clear && this.low < .010) {
      if (this.glove) return 'Glove dropped · '+Math.round(this.hang*100)+' cm hung below the grip.';
      return 'Tissue removed · tap it to lift again.';
    }
    return this.glove ? 'Drag up or tap the glove to lift.' : 'Drag up or tap the tissue to pull it out.';
  }

  dispose() {
    this.shadowMap?.dispose();
    this.scene.delete();
    super.dispose();
  }
}
