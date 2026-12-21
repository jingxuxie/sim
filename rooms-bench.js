// MuJoCo controls the foreground. The background color, depth, and light
// probe come from one calibrated render of the full room with the parts hidden.
import * as THREE from 'three';
import {GLTFLoader} from './vendor/three/GLTFLoader.js';
import {RGBELoader} from './vendor/three/RGBELoader.js';
import loadMuJoCo from './vendor/mujoco/mujoco.js';
import {Bench} from './rooms-physics.js';
import {Microscope, cameraView} from './rooms-microscope.js';

let pending;
function engine() {
  if (!pending) pending = loadMuJoCo().catch(error => {
    pending = null;
    throw error;
  });
  return pending;
}

async function read(url, signal) {
  const response = await fetch(url + '.gz', {signal});
  if (!response.ok) throw new Error('Could not load the bench (' + response.status + ').');
  const bytes = await response.arrayBuffer();
  // Some servers announce the gzip encoding and the browser decodes it.
  if (new DataView(bytes).getUint16(0) !== 0x1f8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

function lightProbe(bytes) {
  const hdr = new RGBELoader().parse(bytes);
  const map = new THREE.DataTexture(hdr.data, hdr.width, hdr.height, THREE.RGBAFormat, hdr.type);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.colorSpace = THREE.LinearSRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.flipY = map.needsUpdate = true;
  return map;
}

function referencePrefix(spec) {
  if (spec.travel) return 'tray-';
  if (spec.cabinet || spec.access) return 'closed-';
}

async function lighting(media, spec, signal) {
  const base = media.assets + '/';
  const prefix = referencePrefix(spec);
  async function photograph(file) {
    const image = new Image();
    const cancel = () => image.removeAttribute('src');
    signal.addEventListener('abort', cancel, {once:true});
    image.crossOrigin = 'anonymous';
    image.src = base + file;
    try {
      await image.decode();
      return image;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }
  const [color, reference, bytes] = await Promise.all([
    photograph('color.webp'), prefix && photograph(prefix+'color.webp'), read(base+'probe.hdr', signal)
  ]);
  signal.throwIfAborted();
  const level = media.ceiling ?? (media.lighting ? 50 : 100);
  return {color, reference, probe:lightProbe(bytes), level};
}

// Compiled projection shaders keep references to these texture objects.
// Change their pixels in place, including the closed door or tray projection.
function setImage(texture, image) {
  if (texture.image && (texture.image.width !== image.width || texture.image.height !== image.height)) {
    texture.dispose();
  }
  texture.image = image;
  texture.needsUpdate = true;
}

function backdrop(camera, color, depth, shadow, sideDial) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      photograph: {value:color}, distanceMap: {value:depth}, shadow: {value:shadow},
      orientation: {value:camera.matrixWorld}, projection: {value:camera.projectionMatrix},
      sideDial:{value:sideDial}
    },
    vertexShader: `
      varying vec2 point;
      void main() {
        point = position.xy;
        gl_Position = vec4(point, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D photograph, distanceMap;
      uniform vec4 shadow;
      uniform bool sideDial;
      uniform mat4 projection, orientation;
      varying vec2 point;
      void main() {
        vec2 uv = 0.5 * point + 0.5;
        float z = texture2D(distanceMap, uv).x;
        vec3 ray = vec3(point.x / projection[0][0], point.y / projection[1][1], -1.0);
        vec4 local = vec4(z * ray, 1.0);
        vec4 projected = projection * local;
        // Preserve submillimeter wafer clearance on the dish and chuck.
        gl_FragDepth = projected.z / projected.w * 0.5 + 0.5;
        vec3 rgb = texture2D(photograph, uv).rgb;
        vec3 delta = shadow.xyz - (orientation * local).xyz;
        if (sideDial) {
          // Contact on the upright flange and bounced light below the dial.
          delta.z -= .007;
          rgb *= mix(.53,1.,smoothstep(.56,2.14,length(delta)/shadow.w));
        } else if (shadow.w > 0.0 && delta.z > -0.001) {
          float rise = max(0., delta.z);
          float soft = 0.003 + 0.50 * rise;
          float shade = smoothstep(-soft, soft, shadow.w - length(delta.xy));
          rgb *= 1. - shade * 0.57 / (1. + 27. * rise);
        }
        gl_FragColor = vec4(rgb, 1.0);
      }`
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2,2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

// One periodic 106 mm patch, shared by the rigid parts. Store three fields
// together so very fine scores and grip grain filter down without flickering.
const tileSize = 512;
let marks;
function handlingTile(size) {
  const data = new Uint8Array(size * size * 4);
  let seed = 1729;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i=0; i<data.length; i+=4) {
    data[i] = 128;
    data[i+2] = 255*random();
    data[i+3] = 255;
  }
  // Uneven polish at three scales. Interpolate across the tile boundaries.
  for (const [n, range] of [[8,119],[32,69],[128,53]]) {
    const grid = Float32Array.from({length:n*n}, () => range*(random()-.5));
    const step = size/n;
    const blend = x => x*x*(3-2*x);
    for (let y=0; y<size; y++) {
      const row = Math.floor(y/step), t = blend(y/step-row);
      for (let j=0; j<n; j++) {
        const a = row*n+j, b = row*n+(j+1)%n;
        const low = grid[a]*(1-t) + grid[(a+n)%grid.length]*t;
        const high = grid[b]*(1-t) + grid[(b+n)%grid.length]*t;
        for (let k=0; k<step; k++) {
          data[4*(y*size+j*step+k)] += low + (high-low)*blend(k/step);
        }
      }
    }
  }
  for (let cluster=0; cluster<52; cluster++) {
    const x = random()*size, y = random()*size, angle = 2*Math.PI*random();
    for (let i=0; i<5; i++) {
      const direction = angle + .17*(random()-.5);
      const dx = Math.cos(direction), dy = Math.sin(direction);
      const side = 17*(random()-.5), length = 5+random()*(i ? 34 : 103);
      for (let d=0; d<length; d++) {
        const u = Math.floor(size+x+dx*d-dy*side)%size;
        const v = Math.floor(size+y+dy*d+dx*side)%size;
        data[4*(v*size+u)+1] = (40+209*random())*Math.sin(Math.PI*d/length);
      }
    }
  }
  return data;
}

function handlingTexture() {
  marks ??= handlingTile(tileSize);
  const map = new THREE.DataTexture(marks, tileSize, tileSize);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Match Blender's low-light camera response before AgX. The room probe is
// linear. Projected photographs are already exposed and get mixed in later.
function cameraResponse(shader, lowLight) {
  shader.uniforms.lowLight = lowLight;
  shader.fragmentShader = 'uniform bool lowLight;\n' + shader.fragmentShader.replace(
    '#include <tonemapping_fragment>', `
      if (lowLight) gl_FragColor.rgb = pow(max(gl_FragColor.rgb, vec3(0.)), vec3(.62));
      #include <tonemapping_fragment>
    `);
}

function finish(material, tile, spec, disc, lowLight) {
  const name = material.name.replace('Room · ', '');
  const protectedFinish = material.map || /wafer|silicon|glass|resist|ink|label|paper/.test(name);
  material.onBeforeCompile = shader => {
    cameraResponse(shader, lowLight);
    shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', `
        #include <dithering_fragment>
        // Keep shading in bright steel and paper after the AgX shoulder.
        vec3 rgb = gl_FragColor.rgb;
        gl_FragColor.rgb = mix(rgb, smoothstep(vec3(.035), vec3(.985), rgb), .76);
      `);
    if (spec.soft) {
      // Sample the grain in the bind frame. Mip levels average the very
      // fine texture as a fold turns edge-on or the phone view shrinks.
      shader.uniforms.grainMap = {value:tile};
      shader.uniforms.nitrile = {value:spec.name==='afm'};
      shader.vertexShader = 'varying vec3 partPoint; attribute vec3 bindPoint;\n' +
        shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n partPoint = bindPoint;');
      shader.fragmentShader = `
        varying vec3 partPoint;
        uniform sampler2D grainMap;
        uniform bool nitrile;
      ` + shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', `
          #include <roughnessmap_fragment>
          vec2 stock = nitrile ? partPoint.xy + .43*partPoint.z :
                                 vec2(.37*partPoint.x, partPoint.z + .63*partPoint.y);
          vec3 grain = texture2D(grainMap,stock/.148).rgb - .5;
          float density = .61*grain.r + .83*grain.b;
          if (nitrile) {
            float pads = max(smoothstep(.044,.058,partPoint.x),smoothstep(.118,.142,-partPoint.y));
            roughnessFactor += .16*grain.r - .056 + pads*(.095+.25*grain.b);
            diffuseColor.rgb *= 1. + .22*density;
          } else {
            diffuseColor.rgb *= 1. + .28*density;
          }
        `)
        .replace('#include <lights_fragment_maps>', `
          #include <lights_fragment_maps>
          #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV) && defined(RE_IndirectDiffuse)
            // Thin fibre patches admit more light from the far side.
            if (!nitrile) {
              float through = clamp(.34 - .47*density, .13, .55);
              iblIrradiance = mix(iblIrradiance, getIBLIrradiance(-geometryNormal), through);
            }
          #endif
        `);
      return;
    }

    // A probe above the microscope sees more light than the steel and
    // rubber beneath its stage. Compensate for that occlusion by finish.
    const occlusion = name === 'focus_grip' ? .413 : .59;
    Object.assign(shader.uniforms, {
      handlingMap:{value:tile}, wear:{value:protectedFinish ? 0 : spec.turret ? .06 : .94},
      ambientWeight:{value:spec.optics && spec.name==='sample' ? occlusion : 1},
      turned:{value:!!disc && name==='chrome'}, magnet:{value:!!disc && name==='anodized'},
      discBase:{value:disc || new THREE.Vector3()}
    });
    const varyings = 'varying vec3 partPoint, partNormal, tangentToRing;\n';
    const binding = spec.lead ? 'attribute vec3 bindPoint;\n' : '';
    shader.vertexShader = binding + varyings + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      partPoint = ${spec.lead ? 'bindPoint' : 'position'};
      partNormal = normal;
      tangentToRing = normalMatrix * vec3(-position.y,position.x,0.);
    `);
    shader.fragmentShader = varyings + `
      uniform sampler2D handlingMap;
      uniform float wear, ambientWeight;
      uniform bool turned, magnet;
      uniform vec3 discBase;
    ` + shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      vec3 weights = pow(abs(partNormal),vec3(4.));
      weights /= max(dot(weights,vec3(1.)),.001);
      vec3 p = partPoint / .106 + roughness*vec3(2.61,1.73,4.93);
      vec2 offset = vec2(.527,.716);
      vec3 film = weights.x*texture2D(handlingMap,p.yz + p.x*offset).rgb +
                  weights.y*texture2D(handlingMap,p.xz + p.y*offset).rgb +
                  weights.z*texture2D(handlingMap,p.xy + p.z*offset).rgb;
      float score = wear*film.g;
      float polish = wear*(film.r-.5 + .204*(film.b-.5));
      roughnessFactor = clamp(roughnessFactor + .37*polish + .38*score + .027*wear, .064, 1.);
      diffuseColor.rgb *= 1. + .51*polish;
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.161,.136,.101),.43*score);
    `).replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      // Derivatives in metres preserve the depth of scratches on parts
      // without unwraps or tangent frames, including the ridges on dials.
      vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
      vec3 sx = cross(dy,normal), sy = cross(normal,dx);
      float det = dot(dx,sx);
      float height = .000027*(polish - .53*score);
      vec3 slope = dFdx(height)*sx + dFdy(height)*sy;
      normal = normalize(normal - sign(det)*slope/max(abs(det),1.e-12));
    `).replace('#include <lights_fragment_maps>', `
      if (turned && partNormal.z > .8) {
        // Anisotropic reflection along the facing tool's circular grooves.
        vec3 tangent = normalize(tangentToRing);
        vec3 bent = normalize(geometryViewDir - tangent*dot(tangent,geometryViewDir));
        geometryNormal = normalize(mix(geometryNormal,bent,.51));
      }
      #include <lights_fragment_maps>
    `).replace('#include <aomap_fragment>', `
      #include <aomap_fragment>
      float visible = ambientWeight;
      if (turned) {
        visible *= mix(.24,.67,smoothstep(.0237,.0325,length(partPoint.xy)));
      }
      if (magnet) {
        float rise = abs(discBase.z-partPoint.z);
        float blur = .0017 + .6*rise;
        float contact = smoothstep(-blur,blur,.0075-distance(discBase.xy,partPoint.xy));
        visible *= 1.-.81*contact/(1.+480.*rise);
      }
      reflectedLight.indirectDiffuse *= visible;
      reflectedLight.indirectSpecular *= visible;
    `);
  };
}

// Reflective drawer fronts travel along a single axis. Project the measured
// enamel and steel finish along the rail, checking visibility in the bake.
// The loose cases cast soft contact shadows at their current poses.
function chestFinish(bench, tray, travel, lowLight) {
  const contents = [], drawers = [];
  for (const part of bench.parts.values()) {
    if (part.drawer) {
      drawers.push(part);
      continue;
    }
    const box = new THREE.Box3();
    part.node.traverse(node => {
      if (!node.geometry) return;
      node.geometry.computeBoundingBox();
      box.union(node.geometry.boundingBox.clone().applyMatrix4(node.matrix));
    });
    contents.push({
      part, center:box.getCenter(new THREE.Vector3()), half:box.getSize(new THREE.Vector3()).multiplyScalar(.5),
      start:new THREE.Vector4(), edge:new THREE.Vector4()
    });
  }
  for (const drawer of drawers) {
    const shift = drawer.shift = new THREE.Vector3();
    drawer.node.traverse(node => {
      if (!node.material) return;
      node.material = node.material.clone();
      node.material.onBeforeCompile = shader => {
        cameraResponse(shader, lowLight);
        Object.assign(shader.uniforms, {
          trayColor:{value:tray.color}, trayDepth:{value:tray.depth}, slide:{value:shift},
          base:{value:contents.map(s => s.start)}, edge:{value:contents.map(s => s.edge)}
        });
        shader.vertexShader = 'uniform vec3 slide; varying vec4 source; varying vec3 point;\n' +
          shader.vertexShader.replace('#include <project_vertex>', `
            #include <project_vertex>
            point = (modelMatrix * vec4(transformed, 1.)).xyz;
            source = projectionMatrix * viewMatrix * vec4(point + slide, 1.);
          `);
        shader.fragmentShader = `
          uniform sampler2D trayColor, trayDepth;
          uniform vec4 base[${contents.length}], edge[${contents.length}];
          varying vec4 source;
          varying vec3 point;
        ` + shader.fragmentShader.replace('#include <dithering_fragment>', `
          #include <dithering_fragment>
          vec2 uv = 0.5 * source.xy / source.w + 0.5;
          float stored = texture2D(trayDepth, uv).r;
          float visible = 1.-smoothstep(.002,.006,abs(source.w - stored));
          vec3 rgb = mix(gl_FragColor.rgb*.71, texture2D(trayColor,uv).rgb, visible);
          for (int i=0; i<${contents.length}; i++) {
            vec3 d = point-base[i].xyz;
            vec2 axis = edge[i].zw;
            vec2 p = vec2(dot(d.xy,axis), dot(d.xy,vec2(-axis.y,axis.x)));
            vec2 gap = abs(p)-edge[i].xy;
            float rise = abs(d.z);
            float soft = .003+.26*base[i].w+.24*rise;
            float contact = 1.-smoothstep(-soft,soft,max(gap.x,gap.y));
            rgb *= 1.-.64*contact/(1.+27.*rise);
          }
          gl_FragColor.rgb = rgb;
        `);
      };
    });
  }
  const p = new THREE.Vector3();
  return () => {
    for (const drawer of drawers) {
      drawer.shift.fromArray(bench.d.xaxis, 3*drawer.joint)
        .multiplyScalar(travel - bench.d.qpos[drawer.q]);
    }
    for (const {part, center, half, start, edge} of contents) {
      const {position, quaternion} = part.node;
      p.copy(center).applyQuaternion(quaternion).add(position);
      start.set(p.x,p.y,p.z-half.z,half.z);
      p.set(1,0,0).applyQuaternion(quaternion);
      edge.set(half.x, half.y, p.x, p.y);
    }
  };
}

function workArea(panel, spec, bench, depth, reference, lights, parts, signal) {
  const world = new THREE.Scene();
  const aspect = spec.width / spec.height;
  const fov = (360/Math.PI)*Math.atan(18/(aspect*spec.lens));
  const camera = new THREE.PerspectiveCamera(fov, aspect, .02, 9);
  camera.position.fromArray(spec.eye);
  camera.up.set(0,0,1);
  camera.lookAt(...spec.center);
  camera.updateMatrixWorld();
  const color = new THREE.Texture();
  const shadow = new THREE.Vector4(0,0,0,0);
  const knob = bench.parts.get('optiphot_focus');
  const stage = bench.parts.get('olympus_x');
  const background = backdrop(camera, color, depth, shadow, Boolean(knob));
  world.add(parts, background);
  const tile = handlingTexture();
  const disc = bench.parts.get('sample_disc');
  const discBase = disc && new THREE.Vector3();
  const lowLight = {value:false};
  parts.traverse(node => {
    if (node.userData.part) bench.parts.get(node.userData.part).node = node;
    if (node.material) finish(node.material, tile, spec, discBase, lowLight);
  });
  const microscope = Boolean(spec.optics);
  let beam;
  if (microscope) {
    // The column shades the probe from lights reflected by the white casing.
    const amber = spec.name==='litho';
    beam = new THREE.DirectionalLight(amber ? 0xffcf95 : 0xfff8ee, amber ? 2.1 : .67);
    beam.position.set(-.49, .13, amber ? .63 : .071);
    world.add(beam);
  }
  function setLighting(bake) {
    lowLight.value = bake.level === 0;
    setImage(color, bake.color);
    if (reference) setImage(reference.color, bake.reference);
    world.environment?.dispose();
    world.environment = bake.probe;
    if (beam && spec.name === 'sample') beam.intensity = .67 * bake.level / 100;
  }
  setLighting(lights);
  const flexible = Boolean(spec.soft || spec.lead);
  const jointControls = microscope || Boolean(spec.cabinet || spec.access || spec.turret) || flexible;
  if (microscope || spec.cabinet || spec.access) {
    // Nested handles share a parent in Blender. The simulator returns
    // world poses, so don't apply the parent's motion twice.
    for (const {node} of bench.parts.values()) parts.attach(node);
  }
  const updateCamera = microscope ? cameraView(panel,bench,signal) : null;
  const isChest = Boolean(spec.travel);
  const updateSurface = isChest ? chestFinish(bench, reference, spec.travel, lowLight) :
                                  bench.finish?.(reference, background);
  const surface = panel.querySelector('.bench-image');
  surface.style.aspectRatio = aspect;
  const target = panel.querySelector('.bench-goal');
  const status = panel.querySelector('[role=status]');
  const reset = panel.querySelector('.bench-reset');
  const pump = panel.querySelector('.bench-pump');
  const renderer = new THREE.WebGLRenderer({antialias:true, powerPreference:'low-power'});
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = spec.name === 'litho' ? 1.9 : 1.6;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  let help = 'MuJoCo work area. Space lifts or places the part.';
  if (microscope) help = 'Microscope. Arrow keys adjust the stage. Hold Shift for larger steps.';
  if (spec.cabinet) help = 'Isolation cabinet. Space operates the next latch or door.';
  if (flexible || spec.access || spec.turret) help = bench.help;
  canvas.setAttribute('aria-label', help);
  surface.prepend(canvas);

  const placement = !isChest && !jointControls;
  const main = isChest ? 'waterloo_drawer1l' : spec.moving[0];
  const radius = spec.name === 'litho' ? .0254 : .044;
  const dialCenter = new THREE.Vector3();
  const caster = new THREE.Raycaster();
  let timer, last, rest, pointer, waiting;
  function frame(now) {
    timer = null;
    const elapsed = last ? Math.min(.08, (now - last) * .001) : 0;
    const ticks = Math.round(elapsed / bench.m.opt.timestep);
    bench.advance(ticks);
    last = now;
    for (const part of bench.parts.values()) {
      if (part.node) bench.pose(part, part.node.position, part.node.quaternion);
    }
    updateSurface?.();
    updateCamera?.();
    if (knob) {
      dialCenter.set(-.055,0,0).applyQuaternion(knob.node.quaternion).add(knob.node.position);
      shadow.set(dialCenter.x, dialCenter.y, dialCenter.z, .02855);
    } else if (stage) {
      const p = stage.node.position;
      shadow.set(p.x,p.y,p.z,.084);
    } else if (placement) {
      const carrier = bench.parts.get(main).node;
      const p = carrier.position;
      if (disc) carrier.worldToLocal(discBase.copy(disc.node.position));
      shadow.set(p.x, p.y, p.z, radius);
    }
    const text = waiting ? 'Tap the destination or press Space to place.' : bench.status();
    if (status.textContent !== text) status.textContent = text;
    target.hidden = !placement || bench.sealed || text.startsWith('Plate placed');
    if (!target.hidden) {
      const goal = (bench.grip?.goal || bench.goal).clone().project(camera);
      target.style.left = (50 + 50*goal.x) + '%';
      target.style.top = (50 - 50*goal.y) + '%';
    }
    renderer.render(world,camera);
    if (bench.grip || pointer) rest = bench.d.time + 1.2;
    if (bench.d.time < rest) timer = requestAnimationFrame(frame);
    else last = null;
  }
  function wake() {
    rest = bench.d.time + 1.5;
    if (!timer) timer = requestAnimationFrame(frame);
  }

  function cast(event) {
    const rect = canvas.getBoundingClientRect();
    const uv = new THREE.Vector2((event.clientX-rect.left)/rect.width, 1-(event.clientY-rect.top)/rect.height);
    caster.setFromCamera(uv.clone().multiplyScalar(2).subScalar(1), camera);
    return uv;
  }
  function select(uv) {
    // The cable can be only three pixels wide on a phone. Accept a nearby
    // visible segment, while respecting parts in front of the cable.
    if (spec.lead) return bench.nearest(uv, camera, canvas, depth.image);
    const hit = caster.intersectObject(parts, true)[0];
    if (!hit) return;
    // Do not allow a ray to reach cases through a shut drawer or the chest.
    const x = Math.floor(uv.x * spec.width), y = Math.floor(uv.y * spec.height);
    if (-hit.point.applyMatrix4(camera.matrixWorldInverse).z > depth.image.data[y * spec.width + x] + .0003) return;
    let node = hit.object;
    while (node && !node.userData.part) node = node.parent;
    const name = node?.userData.part;
    return bench.control ? bench.control(name, caster.ray, hit) : name;
  }
  function hitPlane(z) {
    const ray = caster.ray;
    return ray.at((z - ray.origin.z) / ray.direction.z, new THREE.Vector3());
  }
  function aim(event) {
    const g = bench.grip;
    const mouse = cast(event).multiplyScalar(2).subScalar(1);
    if (g.part.drawer) {
      bench.move(hitPlane(g.start.z-.011).sub(pointer.origin).add(g.start));
      return;
    }
    const goal = g.goal.clone().project(camera);
    const size = canvas.getBoundingClientRect();
    if (!isChest && Math.hypot((goal.x-mouse.x)*size.width, (goal.y-mouse.y)*size.height) < 32) {
      bench.move(g.goal);
    } else {
      // The goal may be well above the starting dish.
      const onChuck = spec.name === 'litho' && hitPlane(g.goal.z).distanceTo(g.goal) < .114;
      bench.move(hitPlane(onChuck ? g.goal.z : g.part.home.z));
    }
  }

  canvas.onpointerdown = event => {
    if (event.button || pointer) return;
    if (flexible && bench.grip) {
      bench.release(false);
      return wake();
    }
    if (waiting) {
      aim(event);
      bench.release(false);
      waiting = false;
      return wake();
    }
    const name = select(cast(event));
    if (!name) return;
    const g = bench.pick(name);
    if (!g) return;
    pointer = {id:event.pointerId, x:event.clientX, y:event.clientY};
    if (g.part?.drawer) pointer.origin = hitPlane(g.start.z-.011);
    canvas.setPointerCapture(pointer.id);
    wake();
  };
  canvas.onpointermove = event => {
    if (!pointer || event.pointerId !== pointer.id) return;
    if (Math.hypot(event.clientX-pointer.x, event.clientY-pointer.y) > 4) pointer.moved = true;
    if (jointControls) return bench.drag(pointer.y-event.clientY, event.clientX-pointer.x, canvas.clientWidth);
    if (pointer.moved) aim(event);
  };
  canvas.onpointerup = event => {
    if (!pointer || event.pointerId !== pointer.id) return;
    waiting = placement && !pointer.moved;
    if (!waiting) bench.release(!pointer.moved);
    pointer = null;
    wake();
  };
  canvas.onlostpointercapture = event => {
    if (event.pointerId !== pointer?.id) return;
    pointer = null;
    bench.release(false);
    wake();
  };
  canvas.onkeydown = event => {
    if (jointControls) {
      if (!pointer && bench.nudge(event)) {
        event.preventDefault();
        event.stopPropagation();
        wake();
      }
      return;
    }
    if (event.code !== 'Space' || pointer || bench.sealed || event.repeat) return;
    event.preventDefault();
    if (waiting) {
      bench.move(bench.grip.goal);
      bench.release(false);
      waiting = false;
    } else if (isChest) {
      bench.retrieveCase();
    } else {
      bench.pick(main);
      waiting = true;
    }
    wake();
  };
  function controls() {
    pump.textContent = bench.pump ? 'Vacuum on' : 'Vacuum off';
    pump.setAttribute('aria-pressed', bench.pump);
    wake();
  }
  pump.hidden = !placement || spec.name !== 'litho';
  pump.onclick = () => {bench.pump = !bench.pump; controls()};
  reset.disabled = false;
  reset.onclick = () => {
    pointer = waiting = null;
    bench.reset();
    controls();
  };

  const size = new ResizeObserver(() => {
    const width = Math.min(surface.clientWidth, surface.clientHeight * aspect);
    const scale = Math.min(devicePixelRatio, 2, spec.width / width);
    renderer.setSize(Math.round(width * scale), Math.round(width * scale / aspect), false);
    wake();
  });
  size.observe(surface);
  signal.addEventListener('abort', () => {
    size.disconnect();
    cancelAnimationFrame(timer);
    pump.onclick = reset.onclick = null;
    target.hidden = true;
    world.traverse(node => {
      node.geometry?.dispose();
      node.material?.map?.dispose();
      node.material?.dispose();
    });
    for (const map of [color, depth, world.environment]) map.dispose();
    tile.dispose();
    reference?.color.dispose();
    reference?.depth.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
    bench.dispose();
  }, {once:true});
  controls();
  return async (media, request) => {
    const bake = await lighting(media, spec, request);
    if (signal.aborted || request.aborted) return;
    setLighting(bake);
    renderer.render(world, camera);
  };
}

function depthMap(z, spec) {
  const axial = Float32Array.from(new Uint16Array(z), v => v / 8000);
  const depth = new THREE.DataTexture(axial, spec.width, spec.height, THREE.RedFormat, THREE.FloatType);
  depth.needsUpdate = true;
  return depth;
}

export async function open(panel, view, signal, media = view) {
  const base = view.assets + '/';
  const settings = read(base+'scene.json', signal).then(data => JSON.parse(new TextDecoder().decode(data)));
  const [mj, spec, model, z, lights, distances] = await Promise.all([
    engine(), settings,
    ['soft','lead'].includes(view.id) ? null : read(base+'moving.glb', signal),
    read(base+'depth.bin', signal),
    settings.then(spec => lighting(media, spec, signal)),
    settings.then(spec => {
      const prefix = referencePrefix(spec);
      return prefix && read(base+prefix+'depth.bin', signal);
    })
  ]);
  const parts = model ? (await new GLTFLoader().parseAsync(model,'')).scene : null;
  const reference = distances && {color:new THREE.Texture(), depth:depthMap(distances, spec)};
  let Workspace = spec.optics ? Microscope : Bench;
  if (spec.turret) Workspace = (await import('./rooms-turret.js')).Turret;
  if (spec.cabinet) Workspace = (await import('./rooms-cabinet.js')).Cabinet;
  if (spec.access) Workspace = (await import('./rooms-access.js')).Access;
  if (spec.soft) Workspace = (await import('./rooms-soft.js')).Sheet;
  if (spec.lead) Workspace = (await import('./rooms-soft.js')).Lead;
  if (signal.aborted) return;
  const bench = new Workspace(mj, spec);
  try {
    return workArea(panel, spec, bench, depthMap(z,spec), reference, lights, parts || bench.mesh(), signal);
  } catch (error) {
    bench.dispose();
    throw error;
  }
}
