// The skiff: a one-seat hover craft parked near the arrival spot on every
// world (assets-src/blender/skiff.py), for looking round it slowly. The
// stick is forward, back and the turn; one key climbs and one sinks; let go
// of everything and it stops and hangs where it is. It keeps its height over
// the ground rather than over the datum, so it rides up hills by itself, and
// it looks a second ahead to do it. It cannot be flown into anything: rock
// and walls push it off, and roofs too high to clear are walls. Asked to
// land, it sets itself down where it is and lets the pilot out.
//
// It lifts on fans, so gravity and air change nothing the pilot must learn.

import * as THREE from 'three';
import { acquireModel } from '@/odyssey/game/models';
import type { Interactable } from '@/odyssey/lib/solar-system/moon-interactions';
import type { DustBurst, DustHandle } from '@/odyssey/lib/solar-system/moon-fx';
import type { LightPool } from '@/odyssey/lib/solar-system/moon-lights';
import { softSpriteTexture } from '@/odyssey/lib/solar-system/soft-sprite';
import { slideColliders, type Collider } from '@/odyssey/lib/solar-system/suit-collision';

export const SKIFF_MODEL = '/odyssey/explore/models/skiff.glb';

export const SKIFF = {
  cruise: 15,
  boost: 32,
  reverse: 6,
  climb: 9,
  /** Lifted off and left alone, it hangs this high; it may be sunk to `low` and no lower but to land. */
  ride: 2.2,
  low: 0.9,
  ceiling: 120,
  radius: 1.8,
} as const;

export interface SkiffInput {
  /** −1 back … 1 ahead. */
  forward: number;
  /** −1 left … 1 right. */
  turn: number;
  up: boolean;
  down: boolean;
  boost: boolean;
}

export interface SkiffWorld {
  /** The ground it follows. */
  floorAt: (x: number, z: number) => number;
  /** The top of anything built there, or NaN: it flies over that or not at all, and does not climb it. */
  roofAt?: (x: number, z: number) => number;
  colliders: () => readonly Collider[];
  /** Its fence, m from the middle of the site. */
  radius: number;
  /** Where it may set down. */
  canLand: (x: number, z: number) => boolean;
}

export interface Skiff {
  group: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  yaw: number;
  /** Over the ground, m, and across it, m/s. */
  height: number;
  speed: number;
  /** The pilot is in it. */
  aboard: boolean;
  /** On its way down to let the pilot out. */
  landing: boolean;
  /** A knock this step, 0…1. */
  bump: number;
  /** 0…1: the fans' effort, for the sound. */
  power: number;
  /** Parked, the crew walk round it; aboard, it is nobody's obstacle. */
  collider: Collider;
  /** Where the pilot stands to get in and steps out to. */
  door: (out: THREE.Vector3) => THREE.Vector3;
  board: () => void;
  /** Set down here and let the pilot out: `onExit` when it has. Touching the stick calls it off. */
  land: () => void;
  onExit: (() => void) | null;
  update: (dt: number, input: SkiffInput, world: SkiffWorld) => void;
  present: (alpha: number, dt: number, dust: DustHandle | null, lights: LightPool | null) => void;
  /** Set it down empty here (its first parking, and back to the base). */
  park: (x: number, z: number, yaw: number, floorAt: (x: number, z: number) => number) => void;
  /** Move it bodily (a world that repeats). */
  shift: (dx: number, dz: number) => void;
  ready: Promise<void>;
  dispose: () => void;
}

const clamp = THREE.MathUtils.clamp;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Where to leave it: near the crew, off to one side of what they are looking at, on flat clear ground. */
export function parkNear(skiff: Skiff, from: { x: number; z: number }, yaw: number, world: SkiffWorld) {
  skiff.collider.x = AWAY;
  const clear = (x: number, z: number) => {
    if (!world.canLand(x, z)) return false;
    for (const c of world.colliders()) if (Math.hypot(c.x - x, c.z - z) < c.r + SKIFF.radius + 1) return false;
    const y = world.floorAt(x, z);
    return [[2, 0], [-2, 0], [0, 2], [0, -2]].every(([dx, dz]) => Math.abs(world.floorAt(x + dx, z + dz) - y) < 0.6);
  };
  for (let d = 9; d < 42; d += 3) {
    for (const a of [0.45, -0.45, 0.8, -0.8, 1.3, -1.3, 2, -2, 0, Math.PI]) {
      const x = from.x + Math.sin(yaw + a) * d; const z = from.z + Math.cos(yaw + a) * d;
      if (clear(x, z)) { skiff.park(x, z, yaw - Math.sign(a) * 0.9, world.floorAt); return; }
    }
  }
  skiff.park(from.x + Math.sin(yaw + 0.45) * 9, from.z + Math.cos(yaw + 0.45) * 9, yaw, world.floorAt);
}

/** Anywhere at all: the prompt of the craft the crew are in reaches them wherever that is. */
const HERE = 1e7;
/** Where its collider goes while it is being flown. */
const AWAY = 1e9;

/** The key gets the crew in beside it, and once in it, sets it down. */
export function skiffInteractables(skiff: Skiff, outside: () => boolean, board: () => void, world: SkiffWorld): Interactable[] {
  const at = { x: 0, z: 0, r: 3.4 };
  const here = { x: 0, z: 0, r: HERE };
  return [
    {
      id: 'boardSkiff', priority: 2, mode: 'foot',
      where: () => { if (skiff.aboard || !outside()) return null; at.x = skiff.position.x; at.z = skiff.position.z; return at; },
      kind: () => 'tap', label: () => 'boardSkiff', use: board,
    },
    {
      id: 'landSkiff', priority: 5, mode: 'rover',
      where: () => (skiff.aboard && !skiff.landing && world.canLand(skiff.position.x, skiff.position.z) ? here : null),
      kind: () => 'tap', label: () => 'landSkiff', use: () => skiff.land(),
    },
  ];
}

export function makeSkiff(): Skiff {
  const group = new THREE.Group();
  group.name = 'skiff';
  group.rotation.order = 'YXZ';
  const position = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const prev = position.clone();
  let prevYaw = 0;
  /** The height the pilot has set, and the ground it is over as the craft follows it. */
  let hover = 0;
  let ground = 0;
  let yawRate = 0;
  let pitch = 0; let roll = 0;
  let t = 0;
  let washDebt = 0;
  let disposed = false;
  let release: (() => void) | null = null;

  // ── The glow under each fan and behind the tail: sprites, always drawn, scaled away when it is cold. ──
  const glowMat = new THREE.SpriteMaterial({ map: softSpriteTexture(), color: new THREE.Color(0.5, 0.9, 1.7), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const tailMat = new THREE.SpriteMaterial({ map: glowMat.map, color: new THREE.Color(0.9, 1.4, 2.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const fans: THREE.Object3D[] = [];
  const jets: THREE.Sprite[] = [];
  const tails: THREE.Sprite[] = [];

  /** The ground's lean under the skids, for sitting on a slope. */
  const slope = (floor: (x: number, z: number) => number) => {
    const s = Math.sin(skiff.yaw); const c = Math.cos(skiff.yaw);
    const { x: px, z: pz } = position;
    const fore = (floor(px + s * 1.3, pz + c * 1.3) - floor(px - s * 1.3, pz - c * 1.3)) / 2.6;
    const port = (floor(px + c * 0.7, pz - s * 0.7) - floor(px - c * 0.7, pz + s * 0.7)) / 1.4;
    return { pitch: clamp(-Math.atan(fore), -0.35, 0.35), roll: clamp(Math.atan(port), -0.35, 0.35) };
  };

  const skiff: Skiff = {
    group, position, velocity, yaw: 0, height: 0, speed: 0, aboard: false, landing: false, bump: 0, power: 0,
    collider: { x: AWAY, z: 0, r: SKIFF.radius, top: 2 },
    onExit: null,
    door(out) {
      // Port side, clear of the fans.
      const s = Math.sin(skiff.yaw); const c = Math.cos(skiff.yaw);
      return out.set(position.x + c * 2.5, position.y, position.z - s * 2.5);
    },
    board() {
      skiff.aboard = true; skiff.landing = false;
      skiff.collider.x = AWAY;
      ground = position.y;
      hover = SKIFF.ride;
    },
    land() { skiff.landing = true; },
    update(dt, input, world) {
      prev.copy(position); prevYaw = skiff.yaw;
      skiff.bump = 0;
      if (!skiff.aboard) {
        const lean = slope(world.floorAt);
        pitch = lean.pitch; roll = lean.roll;
        skiff.power = Math.max(0, skiff.power - dt * 1.2);
        return;
      }
      if (skiff.landing && (Math.abs(input.forward) > 0.4 || input.up)) { skiff.landing = false; hover = Math.max(hover, SKIFF.ride); }
      const forward = skiff.landing ? 0 : input.forward;
      const turn = skiff.landing ? 0 : input.turn;

      // ── The turn, and the way it carries: a little drift, like something with no wheels. ──
      const sp = Math.hypot(velocity.x, velocity.z);
      const rate = -turn * (1.7 - 0.7 * Math.min(1, sp / SKIFF.boost));
      yawRate += (rate - yawRate) * (1 - Math.exp(-dt * 5));
      skiff.yaw = wrap(skiff.yaw + yawRate * dt);
      const s = Math.sin(skiff.yaw); const c = Math.cos(skiff.yaw);
      const top = forward < 0 ? SKIFF.reverse : input.boost ? SKIFF.boost : SKIFF.cruise;
      let along = velocity.x * s + velocity.z * c;
      let across = velocity.x * c - velocity.z * s;
      const want = forward * top;
      along += (want - along) * (1 - Math.exp(-dt * (Math.abs(want) > Math.abs(along) ? 1.1 : skiff.landing ? 3 : 1.6)));
      across *= Math.exp(-dt * 2.6);
      velocity.x = s * along + c * across; velocity.z = c * along - s * across;

      // ── The height: set over the ground, which it reads under the hull and a second ahead. ──
      if (skiff.landing) hover = Math.max(0, hover - dt * Math.max(1.6, Math.min(14, hover * 1.1)));
      else {
        const climb = (input.up ? 1 : 0) - (input.down ? 1 : 0);
        hover = clamp(hover + climb * SKIFF.climb * (1 + hover / 60) * dt, SKIFF.low, SKIFF.ceiling);
      }
      const { floorAt: floor } = world;
      let under = floor(position.x, position.z);
      if (!skiff.landing) for (const [dx, dz] of [[1.5, 1.4], [-1.5, 1.4], [1.5, -1.4], [-1.5, -1.4]]) under = Math.max(under, Math.min(under + 1.5, floor(position.x + c * dx + s * dz, position.z - s * dx + c * dz)));
      let ahead = under;
      for (const k of [0.4, 0.9]) {
        const f = floor(position.x + velocity.x * k, position.z + velocity.z * k);
        // What it is not going to clear is a wall, not a hill to climb.
        if (f - under < 6 + sp * k * 1.2) ahead = Math.max(ahead, f);
      }
      const goal = Math.max(under, under + (ahead - under) * 0.9);
      ground += (goal - ground) * (1 - Math.exp(-dt * ((goal > ground ? 3.5 : 1.6) / (1 + hover / 40))));
      const vy = clamp((ground + hover - position.y) * 3, -14, 18);
      velocity.y += (vy - velocity.y) * (1 - Math.exp(-dt * 6));

      const fromX = position.x; const fromZ = position.z;
      position.addScaledVector(velocity, dt);
      if (slideColliders(position, velocity, world.colliders(), SKIFF.radius, Math.max(0.01, position.y - under), 12)) skiff.bump = Math.min(1, sp / 25);
      const roof = world.roofAt?.(position.x, position.z) ?? NaN;
      const nose = sp > 0.5 ? world.roofAt?.(position.x + (velocity.x / sp) * 1.8, position.z + (velocity.z / sp) * 1.8) ?? NaN : NaN;
      const now = Math.max(floor(position.x, position.z), Number.isNaN(roof) ? -Infinity : roof);
      if (Math.max(now, Number.isNaN(nose) ? -Infinity : nose + 1.2) - position.y > 1.5) {
        // Too tall to ride over: it stops against it.
        position.x = fromX; position.z = fromZ;
        skiff.bump = Math.min(1, sp / 25);
        velocity.x *= -0.2; velocity.z *= -0.2;
      } else {
        const least = now + (skiff.landing ? 0 : Math.min(hover, 0.6));
        if (position.y < least) { position.y = least; velocity.y = Math.max(0, velocity.y); }
      }
      // The fence: it slides along it.
      const r = Math.hypot(position.x, position.z);
      if (r > world.radius) {
        position.x *= world.radius / r; position.z *= world.radius / r;
        const ux = position.x / world.radius; const uz = position.z / world.radius;
        const out = velocity.x * ux + velocity.z * uz;
        if (out > 0) { velocity.x -= ux * out; velocity.z -= uz * out; }
      }
      skiff.height = position.y - now;
      skiff.speed = Math.hypot(velocity.x, velocity.z);
      const effort = 0.35 + 0.4 * Math.min(1, skiff.speed / SKIFF.boost) + (input.up ? 0.25 : 0);
      skiff.power += (effort - skiff.power) * (1 - Math.exp(-dt * 3));

      // Nose down to go, up to stop, over into the turn.
      const lean = skiff.landing && skiff.height < 0.8 ? slope(floor) : { pitch: clamp((want - along) * 0.018 + along * 0.004, -0.2, 0.24), roll: clamp(-yawRate * (0.1 + 0.012 * sp), -0.42, 0.42) };
      pitch += (lean.pitch - pitch) * (1 - Math.exp(-dt * 4));
      roll += (lean.roll - roll) * (1 - Math.exp(-dt * 4));

      if (skiff.landing && hover === 0 && skiff.height < 0.06 && skiff.speed < 0.6) {
        if (!world.canLand(position.x, position.z)) { skiff.landing = false; hover = SKIFF.ride; return; }
        velocity.set(0, 0, 0);
        position.y = now;
        skiff.aboard = false; skiff.landing = false; skiff.speed = 0; skiff.height = 0;
        skiff.collider.x = position.x; skiff.collider.z = position.z;
        skiff.onExit?.();
      }
    },
    present(alpha, dt, dust, lights) {
      t += dt;
      group.position.lerpVectors(prev, position, alpha);
      // It is never quite still in the air.
      const air = skiff.aboard ? Math.min(1, skiff.height) : 0;
      group.position.y += air * Math.sin(t * 1.6) * 0.04;
      group.rotation.set(pitch + air * Math.sin(t * 1.1) * 0.008, prevYaw + wrap(skiff.yaw - prevYaw) * alpha, roll + air * Math.sin(t * 0.9) * 0.01);
      const k = skiff.power;
      for (let i = 0; i < fans.length; i++) {
        // The fans lean the way it is asked to go, each side its own way in a turn.
        const side = i % 2 === 0 ? -1 : 1;
        fans[i].rotation.x = clamp(pitch * 1.6 + side * yawRate * 0.12, -0.5, 0.5);
        jets[i].scale.setScalar(k > 0.03 ? 0.5 + 0.9 * k + Math.sin(t * 40 + i * 2) * 0.03 : 1e-3);
      }
      const push = k * clamp((velocity.x * Math.sin(skiff.yaw) + velocity.z * Math.cos(skiff.yaw)) / SKIFF.cruise, 0, 1.6);
      for (const tail of tails) tail.scale.setScalar(push > 0.03 ? 0.25 + 0.55 * push : 1e-3);
      glowMat.opacity = 0.35 * Math.min(1, k * 1.6);
      if (lights && k > 0.05) lights.request(group.position.x, group.position.y + 0.2, group.position.z, 0x9fd4ff, 10 * k, 9, 1.6);
      // Low over dust, the downwash raises it.
      const wash = skiff.aboard ? k * Math.max(0, 1 - skiff.height / 5) : 0;
      if (dust && wash > 0.05) {
        washDebt += dt * 70 * wash;
        if (washDebt >= 5) {
          const n = Math.floor(washDebt);
          washDebt -= n;
          puff.x = position.x + Math.sin(t * 13) * 1.4; puff.y = position.y - skiff.height; puff.z = position.z + Math.cos(t * 17) * 1.4;
          puff.count = n; puff.speedMax = 2 + 3 * wash;
          dust.burst(puff);
        }
      }
    },
    park(x, z, yaw, floorAt) {
      position.set(x, floorAt(x, z), z);
      velocity.set(0, 0, 0);
      prev.copy(position);
      skiff.yaw = prevYaw = yaw;
      skiff.aboard = skiff.landing = false;
      skiff.speed = skiff.height = skiff.power = 0;
      skiff.collider.x = x; skiff.collider.z = z;
    },
    shift(dx, dz) {
      position.x += dx; position.z += dz; prev.x += dx; prev.z += dz;
      group.position.x += dx; group.position.z += dz;
      skiff.collider.x += dx; skiff.collider.z += dz;
    },
    ready: Promise.resolve(),
    dispose() {
      disposed = true;
      group.removeFromParent();
      glowMat.dispose(); tailMat.dispose();
      release?.();
    },
  };
  const puff: DustBurst = { x: 0, y: 0, z: 0, count: 1, speedMin: 1, speedMax: 3, cone: 1.4, size: 0.13, bias: 0 };

  skiff.ready = acquireModel(SKIFF_MODEL, true).then((model) => {
    if (disposed) { model.release(); return; }
    release = model.release;
    const body = model.scene.clone();
    body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
    });
    group.add(body);
    const lod = new THREE.LOD();
    const near = body.getObjectByName('Skiff_Body');
    const far = body.getObjectByName('Skiff_Body_LOD1'); const farther = body.getObjectByName('Skiff_Body_LOD2');
    if (near && near.parent) {
      near.parent.add(lod);
      lod.addLevel(near, 0);
      if (far) lod.addLevel(far, 28);
      if (farther) lod.addLevel(farther, 90);
    }
    for (let i = 0; i < 4; i++) {
      const fan = body.getObjectByName(`Fan_${i}`);
      if (!fan) continue;
      fans.push(fan);
      const jet = new THREE.Sprite(glowMat);
      jet.position.y = -0.2;
      jet.scale.setScalar(1e-3);
      fan.add(jet);
      jets.push(jet);
    }
    for (let i = 0; i < 2; i++) {
      const at = body.getObjectByName(`Tail_${i}`);
      if (!at) continue;
      const tail = new THREE.Sprite(tailMat);
      at.getWorldPosition(tail.position);
      group.worldToLocal(tail.position);
      tail.scale.setScalar(1e-3);
      group.add(tail);
      tails.push(tail);
    }
  }).catch((err: unknown) => {
    if (process.env.NODE_ENV !== 'test') console.warn('skiff model', err);
  });
  return skiff;
}
