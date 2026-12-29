// A streamer of light in vacuum: a comet's tail, an exhaust plume, a drive's
// wake. One strip that always turns its face to the camera about its own
// axis, so it reads as a volume from anywhere but dead astern.

import * as THREE from 'three';

const VERT = /* glsl */`
  uniform vec3 uAxis; uniform vec3 uBend; uniform vec3 uEye;
  uniform float uLen; uniform vec2 uWidth;
  varying float vT; varying float vY;
  void main() {
    float t = position.x;
    vT = t; vY = position.y;
    vec3 p = (uAxis * t + uBend * t * t) * uLen;
    vec3 along = normalize(uAxis + uBend * 2.0 * t);
    vec3 side = cross(along, normalize(uEye - p));
    side /= max(length(side), 0.15);
    p += side * position.y * mix(uWidth.x, uWidth.y, pow(t, 0.7));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const FRAG = /* glsl */`
  uniform vec3 uHot; uniform vec3 uCool; uniform float uGain; uniform float uTime; uniform float uStreaks;
  varying float vT; varying float vY;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    float y2 = vY * vY;
    float body = exp(-y2 * 5.0) * (1.0 - y2);
    float strands = mix(1.0, 0.35 + 1.3 * noise(vec2(vY * 7.0, vT * 1.2 - uTime)) * noise(vec2(vY * 17.0 + 7.0, vT * 2.0 - uTime * 1.7)) * 1.6, uStreaks);
    float fall = pow(1.0 - vT, 2.2) * smoothstep(0.0, 0.02, vT);
    gl_FragColor = vec4(mix(uHot, uCool, smoothstep(0.0, 0.35, vT + y2 * 0.2)) * body * strands * fall * uGain, 1.0);
  }
`;

export interface Ribbon {
  mesh: THREE.Mesh;
  /** Direction it streams, in the parent's (unturned) frame; `bend` curves the far end. */
  aim: (axis: THREE.Vector3, bend?: THREE.Vector3) => void;
  shape: (length: number, widthHead: number, widthTail: number) => void;
  /** Brightness; zero hides it. */
  gain: (k: number) => void;
  tick: (seconds: number) => void;
  dispose: () => void;
}

const SEGMENTS = 36;
/** Enough columns that a widening strip does not kink its own strands. */
const ACROSS = 10;

/** `streaks` 0..1: how far it breaks into filaments. */
export function makeRibbon(hot: THREE.ColorRepresentation, cool: THREE.ColorRepresentation, streaks = 0): Ribbon {
  const pos: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    for (let j = 0; j <= ACROSS; j++) pos.push(i / SEGMENTS, (j / ACROSS) * 2 - 1, 0);
    if (i === SEGMENTS) break;
    const n = ACROSS + 1;
    for (let o = i * n; o < i * n + ACROSS; o++) index.push(o, o + 1, o + n, o + 1, o + n + 1, o + n);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setIndex(index);
  const u = {
    uAxis: { value: new THREE.Vector3(0, 0, -1) }, uBend: { value: new THREE.Vector3() }, uEye: { value: new THREE.Vector3() },
    uLen: { value: 1 }, uWidth: { value: new THREE.Vector2(0.1, 0.2) },
    uHot: { value: new THREE.Color(hot) }, uCool: { value: new THREE.Color(cool) },
    uGain: { value: 0 }, uTime: { value: 0 }, uStreaks: { value: streaks },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: u, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geom, mat);
  // The strip is only laid out on the GPU: its box here means nothing.
  mesh.frustumCulled = false;
  mesh.visible = false;
  const at = new THREE.Vector3();
  mesh.onBeforeRender = (_r, _s, camera) => {
    u.uEye.value.setFromMatrixPosition(camera.matrixWorld).sub(at.setFromMatrixPosition(mesh.matrixWorld));
    mat.uniformsNeedUpdate = true;
  };
  return {
    mesh,
    aim(axis, bend) {
      u.uAxis.value.copy(axis);
      if (bend) u.uBend.value.copy(bend);
    },
    shape(length, head, tail) {
      u.uLen.value = length;
      u.uWidth.value.set(head, tail);
    },
    gain(k) {
      u.uGain.value = k;
      mesh.visible = k > 0.004;
    },
    tick(seconds) { u.uTime.value = seconds % 1000; },
    dispose() { geom.dispose(); mat.dispose(); },
  };
}
