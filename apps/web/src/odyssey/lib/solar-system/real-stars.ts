// The stars as points at infinity: the catalogue's bright ones where they
// are, so the constellations can be found, a seeded faint field, and a dust
// of them along the Milky Way. Shared by the Moon's sky and open space.

import * as THREE from 'three';
import { BRIGHT_STARS } from '@/odyssey/lib/sky/stars';

const DEG = Math.PI / 180;
const OBLIQUITY = 23.4393 * DEG;

/** An ecliptic direction turned into a scene's frame. */
export type ToScene = (x: number, y: number, z: number, out: THREE.Vector3) => THREE.Vector3;

/** Equatorial (J2000) → ecliptic, a turn about x by the obliquity. */
export function eqToEcl(x: number, y: number, z: number): [number, number, number] {
  const c = Math.cos(OBLIQUITY); const s = Math.sin(OBLIQUITY);
  return [x, y * c + z * s, -y * s + z * c];
}

/** Seeded, so the faint sky is the same every visit. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Equatorial J2000 → galactic; its transpose goes back. */
const EQ_TO_GAL = new THREE.Matrix3().set(
  -0.0548755604, -0.8734370902, -0.4838350155,
  0.4941094279, -0.44482963, 0.7469822445,
  -0.867666149, -0.1980763734, 0.4559837762,
);

/** The rendered deep sky's frame (space-sky.ts: the galactic plane at
 *  y = 0, the centre toward +x) turned into the scene for this date. */
export function galacticBasis(toScene: ToScene, out = new THREE.Matrix4()): THREE.Matrix4 {
  const back = EQ_TO_GAL.clone().transpose();
  // The panorama's y is galactic north and its z galactic −y: a proper
  // rotation (a mirror would turn the sphere inside out for culling).
  const axis = (gx: number, gy: number, gz: number) => {
    const eq = new THREE.Vector3(gx, gy, gz).applyMatrix3(back);
    return toScene(...eqToEcl(eq.x, eq.y, eq.z), new THREE.Vector3()).normalize();
  };
  return out.makeBasis(axis(1, 0, 0), axis(0, 0, 1), axis(0, -1, 0));
}


const StarShader = {
  vertexShader: `attribute float size; attribute vec3 color; uniform float uFade; uniform float uPx; varying vec3 vC;
    void main() {
      vC = color * uFade;
      // A direction, never a place: the camera cannot come any nearer.
      gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * mat3(modelMatrix) * position, 1.0);
      gl_Position.z = gl_Position.w;
      gl_PointSize = size * uPx;
    }`,
  fragmentShader: `varying vec3 vC;
    void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.12, d); gl_FragColor = vec4(vC * a, 1.0); }`,
};

/** Sized and bright by magnitude. `uFade` dims them all, `uPx` is the pixel ratio. */
export function makeRealStars(toScene: ToScene, faint: number, band: number): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const total = BRIGHT_STARS.length + faint + band;
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const size = new Float32Array(total);
  const v = new THREE.Vector3();
  let n = 0;
  const put = (eqx: number, eqy: number, eqz: number, bright: number, px: number, warm: number) => {
    toScene(...eqToEcl(eqx, eqy, eqz), v).normalize();
    pos[n * 3] = v.x; pos[n * 3 + 1] = v.y; pos[n * 3 + 2] = v.z;
    col[n * 3] = bright * (0.88 + warm * 0.14);
    col[n * 3 + 1] = bright * 0.93;
    col[n * 3 + 2] = bright * (1.04 - warm * 0.18);
    size[n] = px;
    n += 1;
  };
  const r = rng(76);
  for (const s of BRIGHT_STARS) {
    const a = s.ra * 15 * DEG; const d = s.dec * DEG;
    // No air: magnitude sets the light, and the brightest are a touch bigger, never a blob.
    const bright = Math.pow(10, -0.4 * (s.mag - 1.2)) * 0.9;
    put(Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d), Math.min(2.2, bright), 2.2 + Math.max(0, 1.5 - s.mag) * 0.5, r());
  }
  for (let i = 0; i < faint; i++) {
    const u = r() * 2 - 1; const a = r() * Math.PI * 2; const q = Math.sqrt(1 - u * u);
    // Magnitudes 2.5…6.5, many more faint than bright.
    const mag = 6.5 - 4 * Math.pow(r(), 2.6);
    // A gentler curve than the true one: a screen cannot show a sixth magnitude star honestly.
    put(q * Math.cos(a), q * Math.sin(a), u, 0.6 * Math.pow(10, -0.25 * (mag - 2.5)), 1.3 + (6.5 - mag) * 0.12, r());
  }
  const gal = new THREE.Vector3();
  const back = EQ_TO_GAL.clone().transpose();
  for (let i = 0; i < band; i++) {
    // Along the galactic plane, thicker and denser toward the centre.
    let l = r() * Math.PI * 2;
    if (r() > 0.5 + 0.5 * Math.cos(l)) l = r() * Math.PI * 2;
    const b = (r() + r() + r() - 1.5) * 0.13 * (1 + 0.8 * Math.max(0, Math.cos(l)));
    gal.set(Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)).applyMatrix3(back);
    put(gal.x, gal.y, gal.z, 0.03 + Math.pow(r(), 2) * 0.12, 1.1, r());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({ ...StarShader, uniforms: { uFade: { value: 1 }, uPx: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.name = 'realStars';
  return p;
}
