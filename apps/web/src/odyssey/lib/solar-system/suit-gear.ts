// The live hardware on the suit, built in code and hung on the rig's joints:
// the two thruster nozzles under the backplate with their flames, the status
// strip up its spine, the light on the breastbone and the helmet's temple
// lamps. The rest of the suit is the Blender model; these are here because
// they change: the strip and the nozzles' rims brighten with the thrust, the
// spine's status light beats slowly and an amber one blinks while the pack is
// lit, and the lamps follow the headlamp — a handful of uniforms a frame.
//
// Two things stay separate on purpose. The flames are live shader meshes the
// owner scales every frame, so they are kept out of the merge; and the small
// fittings — bolts, straps, LEDs, the antenna — are a mesh of their own per
// joint so they can be hidden with the body's far LOD, where they are a
// pixel each and cost a draw call each.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { keep, mergeStatic, pivot } from '@/odyssey/lib/solar-system/moon-batch';
import { softSpriteTexture } from '@/odyssey/lib/solar-system/soft-sprite';

/** The joints the gear hangs on (a subset of SuitRig, so a test can pass bare bones). */
export interface GearJoints {
  pack: THREE.Object3D;
  chest: THREE.Object3D;
  helmet: THREE.Object3D;
}

export interface SuitGear {
  /** The nozzle mouths, in the pack's frame: where the sparks and the light come from. */
  nozzles: THREE.Object3D[];
  /** The flames' throttle, 0…1, and the clock they flicker on. Every frame. */
  setThrottle: (k: number, t: number) => void;
  /** The lamps and the ring light, bright with the headlamp. */
  setLamps: (on: boolean) => void;
  /** Near: every fitting; far (the body's LOD1): only the big shapes. */
  setDetail: (near: boolean) => void;
  /** The visor's reflections, once the model is in. */
  setEnvMap: (map: THREE.Texture | null, intensity: number) => void;
  /** Triangles drawn at full detail (the flames left out). */
  triangles: number;
  dispose: () => void;
}

/** The suit's one accent: a cold white-blue, over 1 for the bloom. */
export const SUIT_LIGHT = new THREE.Color(0.45, 0.9, 1);
const LAMP_ON = 2.6;
const LAMP_OFF = 0.12;
/** Rig rest pivots (moon-suit-mesh): the gear is laid out in rig space and moved into each joint's frame. */
const PACK = new THREE.Vector3(0, 1.33, -0.16);
const CHEST = new THREE.Vector3(0, 1.11, 0);
const NECK = new THREE.Vector3(0, 1.53, 0.01);
/** Where the nozzle mouths are, rig space. */
const NOZZLE_Y = 1.105;
const NOZZLE_Z = -0.18;
const NOZZLE_X = 0.075;

/** A flame that is out: drawn at no size, so its program stays warm. */
const OFF = 1e-3;

const FLAME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FLAME_FRAG = /* glsl */ `
  uniform float uK; uniform float uT;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    // v is 1 at the nozzle mouth and 0 at the tip; u is mirrored so the
    // cone's seam never shows in the noise.
    float v = vUv.y;
    float u = abs(vUv.x * 2.0 - 1.0);
    float n = noise(vec2(u * 4.0, v * 4.0 + uT * 7.0));
    float n2 = noise(vec2(u * 9.0 + 3.0, v * 9.0 + uT * 13.0));
    float shape = smoothstep(0.0, 0.4, v) * (0.5 + 0.5 * n) * (0.7 + 0.3 * n2);
    vec3 core = vec3(0.8, 0.92, 1.0);
    vec3 mid = vec3(0.4, 0.62, 1.0);
    vec3 tip = vec3(1.0, 0.5, 0.18);
    vec3 col = mix(tip, mix(mid, core, smoothstep(0.55, 1.0, v)), smoothstep(0.0, 0.6, v));
    // Additive, HDR: the blue-white core is well over 1.0 and blooms; the tips fade to nothing.
    gl_FragColor = vec4(col * (2.0 + 2.0 * v) * shape * uK, 1.0);
  }`;

export function buildSuitGear(joints: GearJoints, noPack = false): SuitGear {
  const owned: { dispose: () => void }[] = [];
  const own = <T extends { dispose: () => void }>(o: T): T => { owned.push(o); return o; };
  const std = (o: THREE.MeshStandardMaterialParameters) => own(new THREE.MeshStandardMaterial(o));
  // ── Materials: an off-white hard shell, dark pads, brushed fittings, and the things that glow. ──
  const metal = std({ color: 0xa8abb0, roughness: 0.32, metalness: 0.9 });
  const screen = std({ color: 0x06201f, emissive: SUIT_LIGHT, emissiveIntensity: 3, roughness: 0.3, metalness: 0 });
  const strip = std({ color: 0x06201f, emissive: SUIT_LIGHT, emissiveIntensity: 2, roughness: 0.4 });
  const ledGreen = std({ color: 0x0c2a12, emissive: new THREE.Color(0.3, 1, 0.4), emissiveIntensity: 2.5 });
  const ledAmber = std({ color: 0x2a1a06, emissive: new THREE.Color(1, 0.6, 0.15), emissiveIntensity: 2.5 });
  const lamp = std({ color: 0xfff3e0, emissive: 0xfff1dc, emissiveIntensity: LAMP_OFF, roughness: 0.2 });
  const rim = std({ color: 0x555a60, emissive: 0xff8a3c, emissiveIntensity: 0, roughness: 0.4, metalness: 0.8 });
  const flameMat = own(new THREE.ShaderMaterial({
    uniforms: { uK: { value: 0 }, uT: { value: 0 } },
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  }));
  // No 2D canvas (a test, a locked-down browser): the sprites go without a map rather than the suit without its gear.
  let spriteMap: THREE.Texture | null = null;
  try { spriteMap = softSpriteTexture(); } catch { spriteMap = null; }
  const coreMat = own(new THREE.SpriteMaterial({ map: spriteMap, color: new THREE.Color(2.5, 2.8, 3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  const glowMat = own(new THREE.SpriteMaterial({ map: spriteMap, color: new THREE.Color(0.5, 0.75, 1.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));

  const geoms: THREE.BufferGeometry[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => { geoms.push(g); return g; };
  const rbox = (w: number, h: number, d: number, r = 0.01, seg = 2) => geo(new RoundedBoxGeometry(w, h, d, seg, r));
  const cyl = (rt: number, rb: number, h: number, seg = 14, open = false) => geo(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open));
  /** A part at a rig-space point, moved into `pivot`'s frame. */
  const part = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Vector3, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x - at.x, y - at.y, z - at.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const assemblies: THREE.Group[] = [];
  const fittings: THREE.Group[] = [];
  /** One joint's gear: a group the merge folds, and a pivot inside it for what the far LOD drops. */
  const assembly = (parent: THREE.Object3D, name: string) => {
    const g = new THREE.Group();
    g.name = name;
    const small = pivot(new THREE.Group());
    small.name = `${name}-fittings`;
    g.add(small);
    parent.add(g);
    assemblies.push(g);
    fittings.push(small);
    return { g, small };
  };

  const nozzles: THREE.Object3D[] = [];
  const flames: THREE.Object3D[] = [];
  const cores: THREE.Sprite[] = [];
  const glows: THREE.Sprite[] = [];

  // ── Under the backplate: two bells with rims that glow with the burn; up its spine, the status strip. ──
  if (!noPack) {
    const { g, small } = assembly(joints.pack, 'jet-module');
    part(g, rbox(0.008, 0.15, 0.006, 0.002, 1), strip, PACK, 0, 1.375, -0.229);
    part(small, rbox(0.008, 0.008, 0.006, 0.002, 1), ledGreen, PACK, 0, 1.278, -0.229);
    part(small, rbox(0.008, 0.008, 0.006, 0.002, 1), ledAmber, PACK, 0, 1.262, -0.229);
    for (const s of [-1, 1]) {
      part(g, cyl(0.026, 0.037, 0.05, 18, true), metal, PACK, s * NOZZLE_X, NOZZLE_Y + 0.025, NOZZLE_Z);
      const torus = geo(new THREE.TorusGeometry(0.036, 0.0045, 6, 22));
      torus.rotateX(Math.PI / 2);
      part(g, torus, rim, PACK, s * NOZZLE_X, NOZZLE_Y, NOZZLE_Z);
      const mouth = keep(new THREE.Object3D());
      mouth.name = 'nozzle';
      mouth.position.set(s * NOZZLE_X - PACK.x, NOZZLE_Y - PACK.y, NOZZLE_Z - PACK.z);
      g.add(mouth);
      nozzles.push(mouth);
      // The flame hangs from the mouth and is scaled about it: a cone open at the mouth, tip down.
      const flame = keep(new THREE.Object3D());
      // Off, the flame and its sprites are scaled to nothing rather than
      // hidden, so the host's compile pass builds their programs with the
      // scene's and the first ignition does not stall on the shader compiler.
      const cone = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.034, 0.004, 0.8, 12, 4, true)), flameMat);
      cone.position.y = -0.4;
      cone.frustumCulled = false;
      flame.add(cone);
      flame.scale.setScalar(OFF);
      mouth.add(flame);
      flames.push(flame);
      const core = new THREE.Sprite(coreMat);
      core.scale.setScalar(OFF);
      mouth.add(core);
      cores.push(core);
      const glow = new THREE.Sprite(glowMat);
      glow.scale.setScalar(OFF);
      glow.position.y = -0.12;
      mouth.add(glow);
      glows.push(glow);
    }
  }

  // ── The breastbone's light. ──
  {
    const { g } = assembly(joints.chest, 'chest-gear');
    part(g, rbox(0.044, 0.004, 0.003, 0.001, 1), screen, CHEST, 0, 1.352, 0.1375);
  }

  // ── The helmet's lamps: a slim bar at each temple, facing ahead. ──
  {
    const { g } = assembly(joints.helmet, 'helmet-lamps');
    for (const s of [-1, 1]) part(g, rbox(0.006, 0.006, 0.026, 0.002, 1), lamp, NECK, s * 0.1255, 1.684, 0.007);
  }

  // ── Merge each joint's parts into one mesh a material; count what is left. ──
  for (const g of assemblies) mergeStatic(g);
  for (const g of geoms) g.dispose();
  let triangles = 0;
  for (const g of assemblies) {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.material === flameMat) return;
      owned.push(m.geometry);
      triangles += (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3;
    });
  }

  return {
    nozzles,
    triangles,
    setThrottle(k, t) {
      const on = k > 0.02;
      flameMat.uniforms.uK.value = k;
      flameMat.uniforms.uT.value = t;
      rim.emissiveIntensity = k * 4;
      // The status lights: a slow double beat on the green, the amber blinking while the pack burns.
      const beat = t % 2.4;
      ledGreen.emissiveIntensity = 1.2 + (beat < 0.12 || (beat > 0.3 && beat < 0.42) ? 2.2 : 0);
      ledAmber.emissiveIntensity = on ? (t % 0.8 < 0.4 ? 3.2 : 0.6) : 1.4;
      strip.emissiveIntensity = 1.6 + 3 * k;
      for (let i = 0; i < flames.length; i++) {
        const flicker = 0.85 + 0.15 * Math.sin(t * 37 + i * 2.1) + 0.06 * Math.sin(t * 91 + i);
        if (on) flames[i].scale.set(0.8 + 0.2 * k, k * flicker, 0.8 + 0.2 * k); else flames[i].scale.setScalar(OFF);
        cores[i].scale.setScalar(on ? 0.07 + 0.07 * k * flicker : OFF);
        glows[i].scale.setScalar(on ? 0.22 + 0.28 * k : OFF);
      }
      glowMat.opacity = 0.6 * k;
      coreMat.opacity = Math.min(1, k * 1.5);
    },
    setLamps(on) {
      lamp.emissiveIntensity = on ? LAMP_ON : LAMP_OFF;
    },
    setDetail(near) {
      for (const f of fittings) f.visible = near;
    },
    setEnvMap(map, intensity) {
      for (const m of [metal]) { m.envMap = map; m.envMapIntensity = intensity; m.needsUpdate = true; }
    },
    dispose() {
      for (const g of assemblies) g.removeFromParent();
      for (const o of owned) o.dispose();
    },
  };
}
