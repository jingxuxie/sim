import * as T from 'three';

// Store three distance bands in the otherwise unused color channels of
// the key-light depth pass. Mip levels approximate the widening penumbra
// on the floor without extra geometry passes when orbiting the workcell.
export function setupFloor(live, vertexShader) {
  const {studio,depth,key} = live;
  depth.texture.minFilter = T.LinearMipmapLinearFilter;
  depth.texture.generateMipmaps = true;
  live.sweep = new T.Color(0x202c38);
  live.uniforms.haze.value.copy(live.sweep).convertLinearToSRGB();
  live.depthMaterial.dispose();
  live.depthMaterial = new T.ShaderMaterial({
    side:T.DoubleSide, uniforms:{floorY:{value:studio.ground.position.y}},
    vertexShader:`varying float h;
      uniform float floorY;
      void main(){
        vec4 w=modelMatrix*vec4(position,1.);
        h=w.y-floorY;
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader:`varying float h;
      void main(){
        float a=1.-smoothstep(.022,.12,h),b=smoothstep(.19,.60,h);
        gl_FragColor=vec4(a,1.-a-b,b,1.);
      }`
  });
  const mat = new T.ShaderMaterial({
    uniforms:{depthProjection:live.uniforms.depthProjection,horizon:live.uniforms.haze,
              masks:{value:depth.texture},lod:{value:Math.log2(depth.width/(key.right-key.left))}},
    vertexShader,
    fragmentShader:`varying vec3 shadowUV,world;
      uniform vec3 horizon;
      uniform sampler2D masks;
      uniform float lod;
      void main(){
        vec2 uv=shadowUV.xy;
        float edge=max(abs(uv.x-.5),abs(uv.y-.5));
        float occ=.38*textureLod(masks,uv,lod-6.8).r
                 +.29*textureLod(masks,uv,lod-3.5).g
                 +.23*textureLod(masks,uv,lod-1.6).b;
        occ*=1.-smoothstep(.41,.50,edge);
        float angle=abs(normalize(cameraPosition-world).y);
        vec3 color=mix(horizon,vec3(.57,.64,.70),smoothstep(.03,.76,angle));
        gl_FragColor=vec4(color*(1.-occ),1.);
      }`
  });
  live.materials.set(studio.ground.material, mat);
  live.entries.push({o:studio.ground,mat});
}
