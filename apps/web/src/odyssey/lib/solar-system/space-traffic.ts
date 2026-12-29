// Who else is out there. Deliberately few, each worth turning the nose for:
// one great alien ship standing off Earth, one transport under way for Mars,
// and now and then a flight of ships crossing ahead of the pilot. Far off,
// where a hull is less than a pixel, each shows as the glint it would be.

import * as THREE from 'three';
import { makeCraft, type Craft, type CraftKind } from '@/odyssey/lib/solar-system/space-models';
import { makeRibbon, type Ribbon } from '@/odyssey/lib/solar-system/space-ribbon';
import { softSpriteTexture } from '@/odyssey/lib/solar-system/soft-sprite';

/** A big ship on a slow round of Earth. */
interface Liner {
  id: 'ark' | 'transport';
  craft: Craft;
  position: THREE.Vector3;
  /** Solid to the pilot out to here. */
  radius: number;
  orbit: number;
  period: number;
  tilt: number;
  phase: number;
}

export interface TrafficHandle {
  group: THREE.Group;
  liners: readonly Liner[];
  /** `ship` null outside flight: nobody to cross ahead of. */
  update: (dt: number, camera: THREE.Camera, earth: THREE.Vector3, ship: { position: THREE.Vector3; quaternion: THREE.Quaternion; velocity: THREE.Vector3 } | null) => void;
  dispose: () => void;
}

/** Flights that cross ahead: who, how many, how big, whose drive colour. */
const FLIGHTS: { kind: CraftKind; count: number; length: number; drive: number }[] = [
  { kind: 'cruiser', count: 2, length: 0.0026, drive: 0x8fc4ff },
  { kind: 'saucer', count: 3, length: 0.0032, drive: 0x66ffd0 },
  { kind: 'fighter', count: 3, length: 0.0019, drive: 0xffb27a },
  { kind: 'hauler', count: 1, length: 0.0085, drive: 0xffc070 },
];
const CROSSING = 13;
const FIRST = 9;
const WAIT: [number, number] = [26, 48];
/** Past this speed the pilot is between worlds and would not see them. */
const TOO_FAST = 0.02;

export function makeSpaceTraffic(): TrafficHandle {
  const group = new THREE.Group();
  group.name = 'spaceTraffic';
  const tex = softSpriteTexture();
  const mats: THREE.SpriteMaterial[] = [];
  const glint = (color: THREE.ColorRepresentation) => {
    const mat = new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    mats.push(mat);
    const s = new THREE.Sprite(mat);
    group.add(s);
    return s;
  };

  const liner = (id: Liner['id'], kind: CraftKind, length: number, radius: number, orbit: number, period: number, tilt: number, phase: number): Liner => {
    const craft = makeCraft(kind, length);
    group.add(craft.group);
    return { id, craft, position: craft.group.position, radius, orbit, period, tilt, phase };
  };
  const ark = liner('ark', 'mothership', 0.075, 0.016, 0.34, 5200, 0.34, 2.5);
  const transport = liner('transport', 'transport', 0.0125, 0.0024, 0.075, 900, -0.42, 0.6);
  const liners = [ark, transport];
  const glints = [glint(0x9cc8ff), glint(0xfff0d8)];
  const burn = makeRibbon(new THREE.Color(1.2, 1.6, 2.4), 0x2c56c8, 0.2);
  group.add(burn.mesh);

  interface Member { craft: Craft; wake: Ribbon; lamp: THREE.Sprite; slot: THREE.Vector3 }
  const flights = FLIGHTS.map((f) => {
    const members: Member[] = [];
    for (let i = 0; i < f.count; i++) {
      const craft = makeCraft(f.kind, f.length);
      const wake = makeRibbon(new THREE.Color(f.drive).multiplyScalar(1.8), f.drive);
      craft.group.visible = false;
      group.add(craft.group, wake.mesh);
      // A loose vee, never a ruled line.
      const side = i === 0 ? 0 : i % 2 ? 1 : -1;
      members.push({ craft, wake, lamp: glint(f.drive), slot: new THREE.Vector3(side * 1.9, side * 0.35, -Math.ceil(i / 2) * 1.7).multiplyScalar(f.length) });
    }
    return { ...f, members };
  });
  let current: (typeof flights)[number] | null = null;
  let last = -1;
  let clock = FIRST;
  let time = 0;
  const lead = new THREE.Vector3();
  const vel = new THREE.Vector3();
  const course = new THREE.Vector3();
  const facing = new THREE.Quaternion();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const aft = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const look = new THREE.Matrix4();
  const zero = new THREE.Vector3();
  const north = new THREE.Vector3(0, 1, 0);

  const face = (q: THREE.Quaternion, dir: THREE.Vector3) => q.setFromRotationMatrix(look.lookAt(dir, zero, north));

  /** A point of light as wide as a few pixels, gone once the hull itself can be seen. */
  const shine = (s: THREE.Sprite, at: THREE.Vector3, size: number, camera: THREE.Camera, gain: number) => {
    const d = camera.position.distanceTo(at);
    const seen = size / Math.max(d, 1e-6);
    (s.material as THREE.SpriteMaterial).opacity = gain * (1 - THREE.MathUtils.smoothstep(seen, 0.02, 0.07));
    s.position.copy(at);
    s.scale.setScalar(d * 0.013);
    s.visible = (s.material as THREE.SpriteMaterial).opacity > 0.01;
  };

  const stand = () => {
    if (!current) return;
    for (const m of current.members) {
      m.craft.group.visible = false;
      m.lamp.visible = false;
      m.wake.gain(0);
    }
    current = null;
    clock = WAIT[0] + Math.random() * (WAIT[1] - WAIT[0]);
  };

  return {
    group,
    liners,
    update(dt, camera, earth, ship) {
      time += dt;
      liners.forEach((l, i) => {
        const a = l.phase + (time / l.period) * Math.PI * 2;
        const c = Math.cos(l.tilt), s = Math.sin(l.tilt);
        l.position.set(Math.cos(a) * l.orbit, Math.sin(a) * l.orbit * s, Math.sin(a) * l.orbit * c).add(earth);
        tangent.set(-Math.sin(a), Math.cos(a) * s, Math.cos(a) * c);
        face(l.craft.group.quaternion, tangent);
        shine(glints[i], l.position, l.radius * 2, camera, 0.75 + 0.2 * Math.sin(time * (i ? 2.4 : 0.8)));
      });
      const ring = transport.craft.part('Ring');
      if (ring) ring.rotation.z = time * 0.35;
      const visible = transport.craft.group.visible;
      burn.mesh.position.copy(transport.position).addScaledVector(tangent, -0.0061);
      burn.aim(aft.copy(tangent).negate());
      burn.shape(0.016, 0.0006, 0.0021);
      burn.gain(visible ? 0.9 : 0);
      burn.tick(time);

      if (!ship || ship.velocity.length() > TOO_FAST) { stand(); return; }
      if (!current) {
        clock -= dt;
        if (clock > 0) return;
        let pick = Math.floor(Math.random() * flights.length);
        if (pick === last) pick = (pick + 1) % flights.length;
        last = pick;
        current = flights[pick];
        clock = CROSSING;
        fwd.set(0, 0, 1).applyQuaternion(ship.quaternion);
        right.set(1, 0, 0).applyQuaternion(ship.quaternion);
        up.set(0, 1, 0).applyQuaternion(ship.quaternion);
        const from = Math.random() < 0.5 ? 1 : -1;
        const range = 0.014 + current.length * 3.5;
        const wide = range * 1.5;
        lead.copy(ship.position).addScaledVector(fwd, range).addScaledVector(right, from * wide).addScaledVector(up, (Math.random() - 0.25) * range * 0.3);
        // Across the nose and a little away, on top of the pilot's own way.
        course.copy(right).multiplyScalar(-from * wide * 2.3 / CROSSING).addScaledVector(fwd, range * 0.9 / CROSSING);
        face(facing, course);
        for (const m of current.members) m.craft.group.quaternion.copy(facing);
      }
      clock -= dt;
      if (clock <= 0) { stand(); return; }
      vel.copy(course).addScaledVector(ship.velocity, 0.85);
      lead.addScaledVector(vel, dt);
      aft.copy(course).normalize().negate();
      const len = current.length;
      for (const m of current.members) {
        const p = m.craft.group.position.copy(m.slot).applyQuaternion(facing).add(lead);
        m.craft.group.visible = true;
        if (current.kind === 'saucer') m.craft.group.rotateY(dt * 1.6);
        const ringed = current.kind === 'hauler' ? m.craft.part('Ring') : null;
        if (ringed) ringed.rotation.z += dt * 0.5;
        shine(m.lamp, p, len, camera, 0.8);
        m.wake.mesh.position.copy(p).addScaledVector(aft, len * 0.45);
        m.wake.aim(aft);
        m.wake.shape(len * (current.kind === 'hauler' ? 1.2 : 3.4), len * 0.05, len * 0.09);
        m.wake.gain(current.kind === 'saucer' ? 0 : 0.9);
      }
    },
    dispose() {
      for (const l of liners) l.craft.dispose();
      burn.dispose();
      for (const f of flights) for (const m of f.members) { m.craft.dispose(); m.wake.dispose(); }
      for (const m of mats) m.dispose();
    },
  };
}
