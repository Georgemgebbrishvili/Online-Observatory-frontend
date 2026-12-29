// The inside of a station on a world, as a scene of its own: the plan's
// rooms laid out from the kit with their lamps worked into the vertices, the
// view through the windows (a picture of the real ground outside, taken from
// the doorstep), and a walk through it at this world's gravity.

import * as THREE from 'three';
import { animateScreens, makeInteriorScreens } from '@/odyssey/lib/solar-system/interior-screens';
import type { InteriorKit, Shade } from '@/odyssey/lib/solar-system/interior-kit';
import { CELL, ROOM_H, type Exit, type Plan, type Room } from '@/odyssey/lib/solar-system/interior-plan';
import { spaceOfPlan, walk, type Walker } from '@/odyssey/lib/solar-system/interior-space';
import type { Interactable } from '@/odyssey/lib/solar-system/moon-interactions';
import type { RoomId } from '@/odyssey/lib/solar-system/build-rules';

export const EYE = 1.66;

/** Each room's lamps: their colour and strength. */
const LAMPS: Record<RoomId, readonly [number, number, number, number]> = {
  command: [0.94, 0.98, 1.0, 0.98], habitat: [1.0, 0.88, 0.72, 0.95], greenhouse: [1.0, 0.94, 0.9, 1.0], security: [0.94, 0.98, 1.0, 0.95],
  lab: [0.95, 0.98, 1.0, 1.15], medbay: [0.96, 1.0, 1.0, 1.15], airlock: [1.0, 0.90, 0.76, 0.85], corridor: [0.92, 0.96, 1.0, 0.9],
};
/** What the crew can do in a room, at this piece: the prompt and the line it reads out share a name. */
const JOBS: Record<string, string> = {
  U_BigScreen: 'status', C_Bed: 'harvest', U_Monitors: 'cameras', U_Glovebox: 'sample', U_Med: 'checkup', U_Galley: 'coffee', U_Life: 'air', U_Armory: 'armory',
};

export interface StationInside {
  scene: THREE.Scene;
  walker: Walker;
  /** Where the eyes are. */
  eye: THREE.Vector3;
  interactables: Interactable[];
  /** Stand the crew at an exit, facing in; the yaw they face. */
  arrive: (e: Exit) => number;
  update: (dt: number, x: number, z: number, run: boolean, jump: boolean) => void;
  dispose: () => void;
}

export interface StationInsideOptions {
  kit: InteriorKit;
  plan: Plan;
  renderer: THREE.WebGLRenderer;
  /** What is outside, as a cube of the light it sends in. */
  outside: THREE.CubeTexture;
  gravity: number;
  place: string;
  onStep: () => void;
  onJob: (key: string) => void;
  onLeave: (e: Exit) => void;
  /** Between rooms, so the build does not hold the frame. */
  slice: () => Promise<void>;
}

const roomShade = (r: Room, plan: Plan): Shade => {
  const [cr, cg, cb, k] = LAMPS[r.kind];
  const lamps: number[] = [];
  for (let z = r.minZ + 1; z < r.maxZ; z += CELL) for (let x = r.minX + 1; x < r.maxX; x += CELL) lamps.push(x, z);
  const grow = plan.placed.filter((p) => p.piece === 'U_Grow' && plan.rooms[p.room] === r).map((p) => [p.x + Math.sin(p.yaw) * 0.75, p.z + Math.cos(p.yaw) * 0.75] as const);
  const near = plan.solids.filter((s) => s.minX < r.maxX && s.maxX > r.minX && s.minZ < r.maxZ && s.maxZ > r.minZ);
  return (x, y, z, nx, ny, nz, out) => {
    let e = 0;
    for (let i = 0; i < lamps.length; i += 2) {
      const dx = lamps[i] - x; const dy = ROOM_H - 0.05 - y; const dz = lamps[i + 1] - z;
      const d2 = dx * dx + dy * dy + dz * dz; const d = Math.sqrt(d2) + 1e-4;
      e += Math.max(0, (nx * dx + ny * dy + nz * dz) / d * 0.85 + 0.15) * Math.max(0.12, dy / d) / (d2 + 0.55);
    }
    let l = 0.17 + e * 0.62;
    // The furniture's own shade on the deck round its foot.
    if (ny > 0.9 && y < 0.05) {
      let m = 1;
      for (const s of near) m = Math.min(m, Math.hypot(Math.max(s.minX - x, 0, x - s.maxX), Math.max(s.minZ - z, 0, z - s.maxZ)) / 0.5);
      l *= 0.42 + 0.58 * m;
    }
    l *= k;
    let pink = 0;
    for (const [gx, gz] of grow) pink += 0.34 / (0.6 + (gx - x) ** 2 + (gz - z) ** 2 + (1.4 - y) ** 2 * 0.3);
    out.setRGB(cr * l + pink, cg * l + pink * 0.4, cb * l + pink * 0.9);
  };
};

const hologram = (time: { value: number }): THREE.Points => {
  const n = 1500;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n; const a = i * 2.39996; const r = Math.sqrt(1 - y * y);
    const land = Math.sin(a * 1.1 + y * 5) + Math.sin(y * 9 + Math.cos(a) * 3) > 0.1 ? 1 : 0.985;
    pos.set([Math.cos(a) * r * 0.34 * land, y * 0.34 * land, Math.sin(a) * r * 0.34 * land], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'uniform float uTime; varying float vK; void main(){ float a = uTime * 0.25; vec3 p = vec3( position.x * cos( a ) - position.z * sin( a ), position.y, position.x * sin( a ) + position.z * cos( a ) ); vK = length( position ) > 0.3399 ? 1.0 : 0.3; vK *= 0.8 + 0.2 * sin( uTime * 3.0 + position.y * 30.0 ); vec4 mv = modelViewMatrix * vec4( p, 1.0 ); gl_PointSize = 9.0 / -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'varying float vK; void main(){ float d = length( gl_PointCoord - 0.5 ); gl_FragColor = vec4( vec3( 0.25, 1.0, 0.86 ) * 1.6, vK * smoothstep( 0.5, 0.1, d ) ); }',
  });
  return new THREE.Points(g, m);
};

export async function makeStationInside(o: StationInsideOptions): Promise<StationInside> {
  const { kit, plan, renderer } = o;
  const scene = new THREE.Scene();
  scene.background = o.outside;
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb9bcc2, Math.PI));
  const time = { value: 0 };
  const screens = makeInteriorScreens(o.place);
  kit.setScreens(screens.texture);
  animateScreens(kit.materials.screen as THREE.MeshBasicMaterial, time);

  const up = new THREE.Vector3(0, 1, 0); const one = new THREE.Vector3(1, 1, 1); const q = new THREE.Quaternion();
  const groups: THREE.Group[] = [];
  for (let i = 0; i < plan.rooms.length; i++) {
    const g = kit.lay(plan.placed.filter((p) => p.room === i).map((p) => ({
      piece: p.piece, matrix: new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), one),
    })), roomShade(plan.rooms[i], plan));
    groups.push(g);
    scene.add(g);
    await o.slice();
  }
  const holos = plan.placed.filter((p) => p.piece === 'C_Holo').map((p) => {
    const h = hologram(time);
    h.position.set(p.x, 1.42, p.z);
    scene.add(h);
    return h;
  });

  // The panels shine with their own room: one picture of it, from the middle of the biggest.
  const biggest = plan.rooms.reduce((a, b) => ((b.maxX - b.minX) * (b.maxZ - b.minZ) > (a.maxX - a.minX) * (a.maxZ - a.minZ) ? b : a));
  const target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const probe = new THREE.CubeCamera(0.05, 60, target);
  probe.position.set((biggest.minX + biggest.maxX) / 2, 1.9, (biggest.minZ + biggest.maxZ) / 2);
  // The holograms are drawn for a screen's pixels: in a picture this small they would fill it.
  for (const h of holos) h.visible = false;
  probe.update(renderer, scene);
  for (const h of holos) h.visible = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromCubemap(target.texture);
  pmrem.dispose();
  target.dispose();
  scene.environment = env.texture;
  scene.environmentIntensity = 0.32;

  // ── Which rooms can be seen from which: through a door, and the door past it. ──
  const joined = plan.rooms.map(() => new Set<number>());
  for (const d of plan.doors) {
    const both = plan.rooms.map((_, i) => i).filter((i) => { const r = plan.rooms[i]; return d.x >= r.minX - 0.1 && d.x <= r.maxX + 0.1 && d.z >= r.minZ - 0.1 && d.z <= r.maxZ + 0.1; });
    for (const a of both) for (const b of both) if (a !== b) joined[a].add(b);
  }
  const visible = plan.rooms.map((_, i) => { const s = new Set([i]); for (let k = 0; k < 2; k++) for (const a of [...s]) for (const b of joined[a]) s.add(b); return s; });

  const space = spaceOfPlan(plan);
  const walker: Walker = { position: new THREE.Vector3(), velocity: new THREE.Vector3(), stride: 0, grounded: true };
  const eye = new THREE.Vector3();
  let stepAt = 0; let bob = 0;

  const interactables: Interactable[] = plan.exits.map((e, i) => ({
    id: `leave-${i}`, priority: 2, where: () => ({ x: e.x, z: e.z, r: 1.5 }), kind: () => 'tap' as const, label: () => 'station.leave', use: () => o.onLeave(e),
  }));
  plan.placed.forEach((p, i) => {
    const job = JOBS[p.piece];
    if (!job) return;
    const free = p.piece.startsWith('C_');
    const x = p.x + (free ? 0 : Math.sin(p.yaw) * 1.3); const z = p.z + (free ? 0 : Math.cos(p.yaw) * 1.3);
    interactables.push({ id: `job-${i}`, priority: 1, where: () => ({ x, z, r: free ? 1.9 : 1.1 }), kind: () => 'tap', label: () => `station.${job}`, use: () => o.onJob(job) });
  });

  return {
    scene, walker, eye, interactables,
    arrive(e) {
      walker.position.set(e.x, 0, e.z);
      walker.velocity.set(0, 0, 0);
      return e.yaw + Math.PI;
    },
    update(dt, x, z, run, jump) {
      time.value += dt;
      const was = walker.grounded;
      walk(walker, space, dt, x, z, run, jump, o.gravity);
      const speed = Math.hypot(walker.velocity.x, walker.velocity.z);
      if (walker.grounded && (!was || walker.stride - stepAt > (run ? 1.15 : 0.78))) { stepAt = walker.stride; o.onStep(); }
      bob += ((walker.grounded ? Math.min(1, speed / 2.3) : 0) - bob) * (1 - Math.exp(-dt * 8));
      const ph = (walker.stride / (run ? 1.15 : 0.78)) * Math.PI;
      eye.set(walker.position.x, walker.position.y + EYE - Math.abs(Math.sin(ph)) * 0.026 * bob + 0.013 * bob, walker.position.z);
      const here = plan.rooms.findIndex((r) => eye.x >= r.minX && eye.x <= r.maxX && eye.z >= r.minZ && eye.z <= r.maxZ);
      if (here >= 0) groups.forEach((g, i) => { g.visible = visible[here].has(i); });
    },
    dispose() {
      kit.setScreens(null);
      screens.dispose();
      env.dispose();
      for (const g of groups) g.traverse((c) => { if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).geometry.dispose(); });
      for (const h of holos) { h.geometry.dispose(); (h.material as THREE.Material).dispose(); }
    },
  };
}
