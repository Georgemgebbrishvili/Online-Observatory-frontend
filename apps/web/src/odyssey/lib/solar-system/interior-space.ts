// Where a body may be inside a station, and how it moves there: on foot in a
// room, or adrift on the ISS. The free space is a set of boxes that overlap
// at the doorways; the furniture is boxes taken out of it. A body is a ball.

import * as THREE from 'three';
import { DOOR_HALF, ROOM_H, type Plan } from '@/odyssey/lib/solar-system/interior-plan';

export interface Box { min: readonly [number, number, number]; max: readonly [number, number, number] }
/** A way through between two boxes, along `axis`: it draws a body drifting at it to its middle. */
export interface Passage extends Box { axis: 0 | 1 | 2 }
export interface Space { free: Box[]; solid: Box[]; passages: Passage[] }

/** A ball of radius r fits here. */
export function fits(s: Space, x: number, y: number, z: number, r: number): boolean {
  for (const b of s.solid) if (x > b.min[0] - r && x < b.max[0] + r && y > b.min[1] - r && y < b.max[1] + r && z > b.min[2] - r && z < b.max[2] + r) return false;
  for (const b of s.free) if (x >= b.min[0] + r && x <= b.max[0] - r && y >= b.min[1] + r && y <= b.max[1] - r && z >= b.min[2] + r && z <= b.max[2] - r) return true;
  return false;
}

const STEP = 0.08;
/** Move p by d, one axis at a time, sliding along whatever is in the way; the axes that were stopped come back as bits. */
export function slide(s: Space, p: THREE.Vector3, dx: number, dy: number, dz: number, r: number): number {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / STEP));
  let hit = 0;
  for (let k = 0; k < n; k++) {
    if (dx && !(hit & 1)) { if (fits(s, p.x + dx / n, p.y, p.z, r)) p.x += dx / n; else hit |= 1; }
    if (dz && !(hit & 4)) { if (fits(s, p.x, p.y, p.z + dz / n, r)) p.z += dz / n; else hit |= 4; }
    if (dy && !(hit & 2)) { if (fits(s, p.x, p.y + dy / n, p.z, r)) p.y += dy / n; else hit |= 2; }
  }
  return hit;
}

export function spaceOfPlan(plan: Plan): Space {
  const free: Box[] = plan.rooms.map((r) => ({ min: [r.minX, 0, r.minZ], max: [r.maxX, ROOM_H, r.maxZ] }));
  const passages = plan.doors.map((d): Passage => {
    const [hx, hz] = d.along === 'x' ? [0.95, DOOR_HALF] : [DOOR_HALF, 0.95];
    return { axis: d.along === 'x' ? 0 : 2, min: [d.x - hx, 0, d.z - hz], max: [d.x + hx, ROOM_H, d.z + hz] };
  });
  return { free: [...free, ...passages], passages, solid: plan.solids.map((s) => ({ min: [s.minX, 0, s.minZ], max: [s.maxX, ROOM_H, s.maxZ] })) };
}

/** Sideways pull toward the middle of a passage the body is heading into, m/s². */
export function funnel(s: Space, p: THREE.Vector3, v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0);
  for (const b of s.passages) {
    const mid = (b.min[b.axis] + b.max[b.axis]) / 2;
    const along = p.getComponent(b.axis) - mid;
    if (Math.abs(along) > 1.7 || Math.abs(v.getComponent(b.axis)) < 0.15) continue;
    if (Math.abs(along) > 0.2 && Math.sign(along) === Math.sign(v.getComponent(b.axis))) continue;
    let off = 0;
    for (let a = 0; a < 3; a++) if (a !== b.axis) off = Math.max(off, Math.abs(p.getComponent(a) - (b.min[a] + b.max[a]) / 2));
    if (off > 1.05) continue;
    for (let a = 0; a < 3; a++) if (a !== b.axis) out.setComponent(a, ((b.min[a] + b.max[a]) / 2 - p.getComponent(a)) * 5 - v.getComponent(a) * 1.6);
    return out;
  }
  return out;
}

export interface Walker { position: THREE.Vector3; velocity: THREE.Vector3; /** Metres walked, for the footfalls. */ stride: number; grounded: boolean }

const BODY = 0.3;
/** On foot: `x`, `z` the wish in the world, 0…1; `g` this world's pull. */
export function walk(w: Walker, s: Space, dt: number, x: number, z: number, run: boolean, jump: boolean, g: number): void {
  const top = run ? 4.2 : 2.3;
  const k = 1 - Math.exp(-dt * (w.grounded ? 11 : 2.5));
  w.velocity.x += (x * top - w.velocity.x) * k;
  w.velocity.z += (z * top - w.velocity.z) * k;
  if (jump && w.grounded) { w.velocity.y = Math.min(2.6, 1.2 + g * 0.14); w.grounded = false; }
  w.velocity.y -= g * dt;
  // The ball rides at the crew's waist: only x and z meet the walls.
  const p = tmp.set(w.position.x, 1, w.position.z);
  const hit = slide(s, p, w.velocity.x * dt, 0, w.velocity.z * dt, BODY);
  if (hit & 1) w.velocity.x = 0;
  if (hit & 4) w.velocity.z = 0;
  if (w.grounded) w.stride += Math.hypot(p.x - w.position.x, p.z - w.position.z);
  w.position.x = p.x; w.position.z = p.z;
  w.position.y += w.velocity.y * dt;
  const ceiling = ROOM_H - 1.95;
  if (w.position.y > ceiling) { w.position.y = ceiling; w.velocity.y = Math.min(0, w.velocity.y); }
  if (w.position.y <= 0) { w.position.y = 0; w.velocity.y = 0; w.grounded = true; }
}
const tmp = new THREE.Vector3();

export interface Drifter { position: THREE.Vector3; velocity: THREE.Vector3; radius: number }

/** Adrift: `push` is an acceleration, m/s². Nothing slows a body but the air and the walls. */
export function drift(b: Drifter, s: Space, dt: number, push: THREE.Vector3, drag: number, bounce: number, top: number): number {
  b.velocity.addScaledVector(push, dt).multiplyScalar(Math.exp(-dt * drag));
  if (b.velocity.lengthSq() > top * top) b.velocity.setLength(top);
  const hit = slide(s, b.position, b.velocity.x * dt, b.velocity.y * dt, b.velocity.z * dt, b.radius);
  if (hit & 1) b.velocity.x *= -bounce;
  if (hit & 2) b.velocity.y *= -bounce;
  if (hit & 4) b.velocity.z *= -bounce;
  return hit;
}
