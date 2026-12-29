// The deep sky as a sphere at infinity round the camera: the Milky Way with
// its dust, clouds and far galaxies, rendered once in Blender
// (assets-src/blender/space_sky.py) and drawn additively behind everything.
// The picture's equator is the galactic plane and its middle the galactic
// centre: galacticBasis (real-stars.ts) turns it to its true place.

import * as THREE from 'three';

const VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    // At infinity: turned with the mesh, never moved by it or by the camera.
    vec3 d = normalize((modelMatrix * vec4(position, 0.0)).xyz);
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
    gl_Position.z = gl_Position.w;
  }
`;

const FRAG = /* glsl */`
  uniform sampler2D uMap;
  uniform float uGain;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, acos(clamp(d.y, -1.0, 1.0)) / 3.14159265);
    vec3 c = texture2D(uMap, uv).rgb;
    // Stored as a square root for 8-bit headroom in the dark: back to linear.
    gl_FragColor = vec4(c * c * uGain, 1.0);
  }
`;

export interface SpaceSkyHandle {
  mesh: THREE.Mesh;
  setFade: (k: number) => void;
  dispose: () => void;
}

/** Hidden until its picture arrives; `lite` takes the half-size one. */
export function makeSpaceSky(lite: boolean, gain = 1): SpaceSkyHandle {
  const geom = new THREE.SphereGeometry(1, 48, 24);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: null as THREE.Texture | null }, uGain: { value: gain } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'spaceSky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.visible = false;
  let fade = 1;
  let disposed = false;
  const show = () => { mesh.visible = !!mat.uniforms.uMap.value && fade > 0.01; };
  new THREE.TextureLoader().load(`/odyssey/explore/sky/milky-way${lite ? '-2k' : ''}.webp`, (tex) => {
    if (disposed) { tex.dispose(); return; }
    // No mips, so the wrap at the seam never picks a tiny level.
    tex.flipY = false;
    tex.wrapS = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    mat.uniforms.uMap.value = tex;
    show();
  });
  return {
    mesh,
    setFade(k) {
      fade = k;
      mat.uniforms.uGain.value = gain * k;
      show();
    },
    dispose() {
      disposed = true;
      geom.dispose();
      mat.uniforms.uMap.value?.dispose();
      mat.dispose();
    },
  };
}
