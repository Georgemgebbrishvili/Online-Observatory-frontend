// Stelar Base: one building on the Moon, and the crew walk into it. A broad
// glazed ring under a ribbed glass dome (assets-src/blender/station.py, the
// Moon's file): up the ramp, through the airlock, onto a deck with command and
// the mission computer, a laboratory, a farm, berths and a lounge round a
// garden, and the ground and the Earth outside every window. Two laboratory
// drums and a far one stand off it on corridors. Around it moon-base-zones
// builds the working outpost, moon-rover-mesh the rover.
//
// Everything sits on the terrain's own height. Every footprint is a
// collider — the building only for vehicles, since the crew goes in.

import * as THREE from 'three';
import type { Collider } from '@/odyssey/lib/solar-system/moon-cosmonaut';
import { PAD_CENTER } from '@/odyssey/lib/solar-system/moon-terrain';
import type { RoverParts } from '@/odyssey/lib/solar-system/moon-rover';
import { mergeStatic, pivot } from '@/odyssey/lib/solar-system/moon-batch';
import type { LightPool } from '@/odyssey/lib/solar-system/moon-lights';
import type { Kit } from '@/odyssey/lib/solar-system/moon-kit';
import { buildRover } from '@/odyssey/lib/solar-system/moon-rover-mesh';
import { buildZones, type ZonesHandle } from '@/odyssey/lib/solar-system/moon-base-zones';
import { acquireModel } from '@/odyssey/game/models';

/** The building, the pad, the plant and the field lab, each a named root node. */
export const MOON_STATION = '/odyssey/explore/models/station-moon.glb';

export interface PointOfInterest {
  id: string;
  x: number;
  z: number;
  /** Approach radius that names it on the HUD. */
  r: number;
}

export interface Airlock {
  habitat: string;
  /** The door, world metres, and the module's facing. */
  x: number; z: number; yaw: number;
  /** 0 shut … 1 open, as drawn. */
  open: number;
  state: 'closed' | 'cycling' | 'open';
  /** 0…1 through an equalisation cycle. */
  cycle: number;
  lamp: THREE.MeshStandardMaterial;
}

/** A habitat the crew can stand in. */
export interface Inside { id: string; x: number; z: number; y: number; pressurised: boolean }

/** The way in through an airlock: a mark on the landing outside, the middle of the chamber, a spot on the deck inside. */
export interface Doorway {
  outside: { x: number; y: number; z: number };
  chamber: { x: number; y: number; z: number };
  inside: { x: number; y: number; z: number };
  /** Facing when walking in. */
  yawIn: number;
}

/** What later missions switch, shown on the base itself rather than written into mission code. */
export interface BaseState {
  /** The base's power: lamps, screens, status lights, the habitats' lights. */
  power: boolean;
  /** The high-gain dish on Earth, or knocked off it. */
  dishAligned: boolean;
  /** The telescope dome's shutters open. */
  domeOpen: boolean;
  /** The rover charger live. */
  charging: boolean;
}

export interface BaseHandle {
  group: THREE.Group;
  /** Every footprint — what the rover and the meteoroids keep out of. */
  colliders: Collider[];
  /** The footprints the crew keeps out of on foot: not the habitats. */
  walkColliders: Collider[];
  /** The floor under a point on the base's own structure, or null on open ground. */
  floorAt: (x: number, z: number) => number | null;
  /** The roof over a point inside a habitat, or null under the sky. */
  ceilingAt: (x: number, z: number) => number | null;
  /** Somewhere the camera may not be: inside a module's shell or the airlock module's walls. */
  blocked: (x: number, y: number, z: number) => boolean;
  doorway: (a: Airlock) => Doorway;
  /** Keep a walker on the ramps, inside the module walls, out of the modules
   *  from outside, and on their own side of a shut airlock door. */
  confine: (p: { x: number; z: number }) => void;
  inside: Inside | null;
  pois: PointOfInterest[];
  spawn: THREE.Vector3;
  airlocks: Airlock[];
  /** Start an equalisation cycle, or shut an open door. */
  cycleAirlock: (a: Airlock) => void;
  rover: THREE.Group;
  roverCollider: Collider;
  roverParts: RoverParts;
  zones: ZonesHandle;
  state: Readonly<BaseState>;
  setState: (s: Partial<BaseState>) => void;
  update: (dt: number, t: number, earthDir: THREE.Vector3, crewX: number, crewZ: number) => void;
  dispose: () => void;
}

/** Georgia's five-cross flag, drawn — it is the founder's, and Astroman's. */
function georgianFlag(): THREE.CanvasTexture {
  const w = 300; const h = 200;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f4f4f2';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#d0202a';
  ctx.fillRect(w / 2 - 20, 0, 40, h);
  ctx.fillRect(0, h / 2 - 20, w, 40);
  const bolnisi = (cx: number, cy: number, s: number) => {
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(k * Math.PI / 2);
      ctx.moveTo(-s * 0.18, -s * 0.18);
      ctx.lineTo(-s * 0.3, -s);
      ctx.lineTo(s * 0.3, -s);
      ctx.lineTo(s * 0.18, -s * 0.18);
      ctx.restore();
    }
    ctx.fill();
  };
  for (const [qx, qy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) bolnisi(w * qx, h * qy, 26);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const CYCLE_SECONDS = 0.7;
const LAMP = { closed: 0xff3b2e, cycling: 0xffb347, open: 0x4dff88 } as const;

/** Where the building stands: its middle. It faces the pad, +Z. */
const HALL = { x: PAD_CENTER.x, z: PAD_CENTER.y - 20 };
/** The mission computer: its bearing from the middle (rad, from the door) and radius (m). */
const TERMINAL = { a: 0.95, r: 8 };
/** How far the door stands in front of the middle, m. */
export const DOOR_Z = 15.12;
/** How far each of the door's leaves slides aside. */
const DOOR_SLIDE = 1.0;

// The building's levels and radii, m, as station.py `hall` builds it.
const FLOOR = 1.95;
const LANDING = 1.74;
/** The deck a walker has, and the wall round it. */
const DECK_R = 13.1;
const WALL_IN = 13.2;
const WALL_OUT = 14.5;
const SKIRT_R = 15.1;
const EAVE = 5.45;
const DOME_R = 8;
const DOME_FOOT = 8.1;
const DOME_RISE = 5.4;
const DOOR_HALF = 1.05;
/** The airlock block: from the ring's inside to its outer face. */
const LOCK_IN = 12.2;
const LOCK_OUT = 15.75;
const RAMP_TOP = 15.9;
const RAMP_END = 20.3;
const APRON = 3.4;
const rampY = (z: number) => LANDING - (z - 15.1) * 0.3;
/** The ceiling over a spot r from the middle, and the outside of the roof above that. */
const ceilingOver = (r: number) => (r > DOME_R ? EAVE + (WALL_IN - r) * 0.15 : DOME_FOOT + DOME_RISE * Math.sqrt(1 - (r / DOME_R) ** 2) - 0.2);
const roofOver = (r: number) => (r > DOME_R ? 5.7 + (WALL_OUT - r) * 0.4 : ceilingOver(r) + 0.5);

/** What stands on the deck, by bearing from the door and radius: the garden, and the fittings along the wall. */
const FITTINGS: readonly [a: number, r: number, size: number][] = [
  [0, 0, 3.0], [TERMINAL.a, TERMINAL.r, 0.35],
  ...[0.62, 0.81, 1.0, 1.19, 1.38].map((a) => [a, 12.6, 0.9] as [number, number, number]),
  ...[0.62, 1.0, 1.38].map((a) => [a, 11.25, 0.35] as [number, number, number]),
  ...[1.75, 1.95, 2.15, 2.35].map((a) => [a, 12.7, 1.0] as [number, number, number]),
  ...[-0.44, -0.22, 0, 0.22, 0.44].map((a) => [Math.PI + a, 12.4, 1.0] as [number, number, number]),
  ...[-1.72, -1.955, -2.19, -2.425].map((a) => [a, 12.4, 1.15] as [number, number, number]),
  ...[-0.62, -0.82, -1.02, -1.22].map((a) => [a, 10.3, 0.75] as [number, number, number]),
];

export function makeMoonBase(
  heightAt: (x: number, z: number) => number,
  lite: boolean,
  kit: Kit,
  sunDir: THREE.Vector3,
  lights?: LightPool,
): BaseHandle {
  const group = new THREE.Group();
  group.name = 'moon-base';
  // The base's lamps and screens are its own: its power can fail without the rover's.
  const baseKit: Kit = { ...kit, mat: { ...kit.mat } };
  const lampMats = ['amber', 'cool', 'green', 'screen', 'work'] as const;
  for (const k of lampMats) baseKit.mat[k] = kit.mat[k].clone();
  const m = baseKit.mat;
  const colliders: Collider[] = [];
  const pois: PointOfInterest[] = [];
  const owned: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  let release: (() => void) | null = null;
  let disposed = false;
  const base = heightAt(HALL.x, HALL.z);

  // ── The working outpost, and the rover parked in its bay. ──
  const zones = buildZones(baseKit, group, heightAt, colliders, pois, sunDir);
  zones.anchors.scienceTerminal = {
    x: HALL.x + Math.sin(TERMINAL.a) * (TERMINAL.r - 0.9), z: HALL.z + Math.cos(TERMINAL.a) * (TERMINAL.r - 0.9), y: base + FLOOR, yaw: TERMINAL.a + Math.PI,
  };

  // ── The building: its lamp over the door here, the rest from the file. ──
  const hall = new THREE.Group();
  hall.position.set(HALL.x, base, HALL.z);
  group.add(hall);
  const lamp = new THREE.MeshStandardMaterial({ color: 0x100404, emissive: new THREE.Color(LAMP.closed), emissiveIntensity: 1.8, roughness: 0.4 });
  owned.push(lamp);
  kit.mesh(hall, new THREE.BoxGeometry(0.9, 0.07, 0.05), lamp, 0, 4.12, LOCK_OUT - 0.02).castShadow = false;
  const airlock: Airlock = { habitat: 'habitatB', x: HALL.x, z: HALL.z + DOOR_Z, yaw: 0, open: 0, state: 'closed', cycle: 0, lamp };
  const airlocks = [airlock];
  const leaves: { node: THREE.Object3D; side: number }[] = [];

  // For vehicles and rocks from the sky the whole of it is a wall; the crew go in.
  const walls: Collider[] = [{ x: HALL.x, z: HALL.z, r: SKIRT_R, top: 14 }, { x: HALL.x, z: HALL.z + 17.5, r: 3, top: 6 }];
  colliders.push(...walls);
  const outside: Collider[] = [];
  const drum = (x: number, z: number, yaw: number, length: number, r: number) => {
    for (const k of [-1, -0.33, 0.33, 1]) {
      const d = k * (length / 2 - r * 0.8);
      outside.push({ x: HALL.x + x + Math.cos(yaw) * d, z: HALL.z + z - Math.sin(yaw) * d, r: r + 0.2, top: r * 2 + 1 });
    }
  };
  drum(-27, 3, 80 * THREE.MathUtils.DEG2RAD, 11, 3);
  drum(27, 3, 100 * THREE.MathUtils.DEG2RAD, 11, 3);
  drum(0, -24.4, 0, 13, 3.3);
  for (const x of [-22.5, -19.5, -16.6, 16.6, 19.5, 22.5]) outside.push({ x: HALL.x + x, z: HALL.z + 1.8, r: 1.6, top: 5 });
  for (const z of [-16.6, -20]) outside.push({ x: HALL.x, z: HALL.z + z, r: 1.6, top: 5 });
  outside.push({ x: HALL.x - 17, z: HALL.z - 21, r: 1.9, top: 31 });
  // The hall's twelve legs, splayed out past its skirt.
  for (let k = 0; k < 12; k++) {
    const a = ((k + 0.5) * Math.PI) / 6;
    outside.push({ x: HALL.x + Math.sin(a) * 14.75, z: HALL.z + Math.cos(a) * 14.75, r: 0.7, top: 2.6 });
  }
  colliders.push(...outside);
  pois.push({ id: 'habitatB', x: HALL.x, z: HALL.z + 4, r: 22 });

  const builtRover = buildRover(kit, lite);
  const rover = builtRover.group;
  const bay = zones.anchors.serviceBay;
  rover.position.set(bay.x, heightAt(bay.x, bay.z), bay.z);
  rover.rotation.y = bay.yaw;
  group.add(rover);
  const roverCollider: Collider = { x: bay.x, z: bay.z, r: 1.9 };
  colliders.push(roverCollider);
  pois.push({ id: 'rover', x: bay.x, z: bay.z, r: 5.5 });
  const roverParts = builtRover.parts;

  // ── The flag, by the foot of the ramp. ──
  {
    const x = HALL.x - 5; const z = HALL.z + 22;
    const g = new THREE.Group();
    g.position.set(x, heightAt(x, z), z);
    group.add(g);
    kit.cyl(g, 0.02, 0.025, 2.6, m.alu, 0, 1.3, 0, 8);
    kit.cylX(g, 0.015, 1.25, m.alu, 0.62, 2.55, 0, 6);
    const tex = georgianFlag();
    textures.push(tex);
    const fm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide });
    owned.push(fm);
    const flag = kit.mesh(g, new THREE.PlaneGeometry(1.2, 0.8, 12, 4), fm, 0.62, 2.14, 0);
    const fp = flag.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fp.count; i++) fp.setZ(i, Math.sin(fp.getX(i) * 7) * 0.03 * (fp.getX(i) + 0.6));
    flag.geometry.computeVertexNormals();
    pois.push({ id: 'flag', x, z, r: 2.5 });
  }

  // Fold the outpost into a few draw calls per material. The rover's
  // articulated parts, the array heads and the dish keep moving.
  rover.traverse((o) => { if ((o as THREE.Group).isGroup) pivot(o); });
  const merged = mergeStatic(group, { cell: 48, minCaster: 0.3 });

  // ── Power: everything that runs off the base scales by one level that
  // eases (with a stutter on the way back), so a brown-out reads at 50 m. ──
  const state: BaseState = { power: true, dishAligned: true, domeOpen: false, charging: true };
  const powered = [m.amber, m.cool, m.green, m.screen, m.work].map((mt) => ({ mt, full: mt.emissiveIntensity }));
  let beacon: THREE.MeshStandardMaterial | null = null;
  let powerK = 1; let shownK = 1;
  const DISH_OFF = { yaw: 0.6, pitch: -0.25 };

  acquireModel(MOON_STATION, true).then((model) => {
    if (disposed) { model.release(); return; }
    release = model.release;
    // The file is shared: what the power dims is this base's own copy.
    const own = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    const put = (name: string, parent: THREE.Object3D) => {
      const src = model.scene.getObjectByName(name);
      if (!src) return null;
      const o = src.clone(true);
      o.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        const lit = mat.emissiveIntensity > 0 && mat.emissive.getHex() !== 0;
        const solid = !mat.transparent && !lit;
        mesh.castShadow = solid; mesh.receiveShadow = solid;
        if (mat.map) mat.map.anisotropy = 8;
        if (!lit) return;
        let copy = own.get(mat);
        if (!copy) {
          own.set(mat, (copy = mat.clone()));
          owned.push(copy);
          if (mat.name === 'Beacon') beacon = copy;
          else powered.push({ mt: copy, full: copy.emissiveIntensity });
          shownK = -1;
        }
        mesh.material = copy;
      });
      parent.add(o);
      return o;
    };
    put('Hall', hall);
    for (const [name, side] of [['Door_L', -1], ['Door_R', 1]] as const) {
      const node = put(name, hall);
      if (node) leaves.push({ node, side });
    }
    for (const spot of zones.sites) put(spot.name, spot.parent);
  }, () => undefined);

  const spawn = new THREE.Vector3(HALL.x, heightAt(HALL.x, HALL.z + 24), HALL.z + 24);
  const roverPoi = pois.find((p) => p.id === 'rover')!;
  const walkColliders = [
    ...colliders.filter((c) => !walls.includes(c)),
    ...FITTINGS.map(([a, r, size]) => ({ x: HALL.x + Math.sin(a) * r, z: HALL.z + Math.cos(a) * r, r: Math.max(0.05, size - 0.2), top: 5 })),
  ];

  // ── Standing in it. ──
  const structure = (x: number, z: number): number | null => {
    if (Math.hypot(x, z) < DECK_R) return base + FLOOR;
    if (Math.abs(x) < DOOR_HALF && z > 0) {
      if (z < DOOR_Z) return base + FLOOR;
      if (z < RAMP_TOP) return base + LANDING;
      if (z <= RAMP_END) return base + rampY(z);
    }
    return null;
  };
  const floorAt = (x: number, z: number) => structure(x - HALL.x, z - HALL.z);
  const ceilingAt = (wx: number, wz: number): number | null => {
    const x = wx - HALL.x; const z = wz - HALL.z;
    const r = Math.hypot(x, z);
    if (r < DECK_R) return base + ceilingOver(r);
    return Math.abs(x) < DOOR_HALF && z > 0 && z < LOCK_OUT ? base + 4.05 : null;
  };
  const blocked = (wx: number, wy: number, wz: number): boolean => {
    const x = wx - HALL.x; const y = wy - base; const z = wz - HALL.z;
    const r = Math.hypot(x, z);
    if (airlock.open < 0.85 && Math.abs(x) < DOOR_HALF && Math.abs(z - DOOR_Z) < 0.3 && y < 4.1) return true;
    // The airlock: solid but for its passage.
    if (z > LOCK_IN && z < LOCK_OUT && Math.abs(x) < 3.05 && y < 5.4) {
      return !(Math.abs(x) < DOOR_HALF - 0.05 && y > FLOOR + 0.05 && y < 4.0) && (r > WALL_IN || Math.abs(x) > DOOR_HALF - 0.05 || y < FLOOR + 0.05);
    }
    if (r > WALL_OUT) return false;
    // The deck and what is under it, the ring's wall, the roof.
    if (y < FLOOR + 0.05) return true;
    if (r > WALL_IN - 0.15) return y < roofOver(r);
    return y > ceilingOver(r) - 0.1 && y < roofOver(r);
  };
  const spotIn = (x: number, y: number, z: number) => ({ x: HALL.x + x, y: base + y, z: HALL.z + z });
  const way: Doorway = { outside: spotIn(0, rampY(16.6), 16.6), chamber: spotIn(0, FLOOR, 13.8), inside: spotIn(0, FLOOR, 10.4), yawIn: Math.PI };
  /** Going indoors takes walking at the door and cycling the lock: the apron
   *  in front of the ramp gathers an approach onto the centreline, and a shut
   *  door holds the walker on the side they are on. */
  const RAIL = DOOR_HALF - 0.14;
  const confine = (p: { x: number; z: number }) => {
    let x = p.x - HALL.x; let z = p.z - HALL.z;
    const r = Math.hypot(x, z);
    if (r > RAMP_END + APRON + 2) return;
    const inDoorway = Math.abs(x) < DOOR_HALF && z > 10;
    if (structure(x, z) !== null) {
      if (r < DECK_R) {
        if (!inDoorway && r > DECK_R - 0.55) { const k = (DECK_R - 0.55) / r; x *= k; z *= k; }
      } else if (Math.abs(x) > RAIL) {
        x = Math.sign(x) * RAIL;
      }
      if (airlock.open < 0.85 && Math.abs(x) < DOOR_HALF && Math.abs(z - DOOR_Z) < 0.38) z = z < DOOR_Z ? DOOR_Z - 0.38 : DOOR_Z + 0.38;
    } else if (r < SKIRT_R || (z > 11.5 && z < LOCK_OUT + 0.5 && Math.abs(x) < 3.75)) {
      // Against the ring, or the airlock block standing out of it.
      if (r < SKIRT_R) { const k = SKIRT_R / r; x *= k; z *= k; }
      if (z > 11.5 && z < LOCK_OUT + 0.5 && Math.abs(x) < 3.75) {
        if (LOCK_OUT + 0.5 - z < 3.75 - Math.abs(x)) z = LOCK_OUT + 0.5; else x = Math.sign(x || 1) * 3.75;
      }
    } else if (Math.abs(x) < 1.7 && z > LOCK_OUT && z < RAMP_END - 0.4) {
      x = Math.sign(x || 1) * (Math.abs(x) < 1.35 ? DOOR_HALF - 0.1 : 1.7);
    } else if (z >= RAMP_END - 0.4 && z < RAMP_END + APRON && Math.abs(x) < 2.8) {
      const pull = 1 - (z - (RAMP_END - 0.4)) / (APRON + 0.4);
      x *= 1 - 0.55 * pull * pull;
    }
    p.x = HALL.x + x; p.z = HALL.z + z;
  };

  const setLamp = (a: Airlock) => a.lamp.emissive.setHex(LAMP[a.state]);
  let glow = 0;

  const handle: BaseHandle = {
    state,
    setState(next) {
      Object.assign(state, next);
      zones.dishFault.yaw = state.dishAligned ? 0 : DISH_OFF.yaw;
      zones.dishFault.pitch = state.dishAligned ? 0 : DISH_OFF.pitch;
      zones.setDome(state.domeOpen);
      zones.setCharging(state.charging && state.power);
    },
    group, colliders, walkColliders, pois, spawn, airlocks, rover, roverCollider, roverParts, zones, floorAt, ceilingAt, blocked, doorway: () => way, confine, inside: null,
    cycleAirlock(a) {
      if (a.state === 'closed') { a.state = 'cycling'; a.cycle = 0; }
      else if (a.state === 'open') a.state = 'closed';
      setLamp(a);
    },
    update(dt, t, earthDir, crewX, crewZ) {
      const want = state.power ? 1 : 0;
      powerK += (want - powerK) * (1 - Math.exp(-dt * (state.power ? 2.2 : 6)));
      const k = state.power && powerK < 0.9 && Math.sin(t * 31) > 0.2 ? powerK * 0.35 : powerK;
      if (Math.abs(k - shownK) > 1e-3) {
        shownK = k;
        for (const p of powered) p.mt.emissiveIntensity = p.full * k;
        zones.power.k = k;
      }
      const x = crewX - HALL.x; const z = crewZ - HALL.z;
      const here = Math.hypot(x, z) < DECK_R || (Math.abs(x) < DOOR_HALF && z > 0 && z < DOOR_Z);
      handle.inside = here ? { id: airlock.habitat, x: HALL.x, z: HALL.z, y: base + FLOOR, pressurised: true } : null;
      glow += ((here ? 1 : 0) - glow) * (1 - Math.exp(-dt * 3));
      if (lights && shownK > 0.02 && Math.hypot(x, z - 20) < 90) {
        // Indoors the light is the ring's, on whichever side the crew are; outside, what spills from the door and the windows.
        if (glow > 0.01) {
          const a = Math.atan2(x, z);
          for (const da of [-0.7, 0.7]) lights.request(HALL.x + Math.sin(a + da) * 8.6, base + 5.3, HALL.z + Math.cos(a + da) * 8.6, 0xfff1dc, glow * (lite ? 30 : 50) * shownK, 24);
        }
        if (glow < 0.99) for (const [lx, ly, lz] of [[0, 4, 17.2], [-11, 3.4, 11], [11, 3.4, 11]]) lights.request(HALL.x + lx, base + ly, HALL.z + lz, 0xffe2bd, (1 - glow) * 22 * shownK, 22);
      }
      if (beacon) beacon.emissiveIntensity = (t % 2 < 0.25 ? 9 : 0.6) * shownK;
      for (const a of airlocks) {
        if (a.state === 'cycling') {
          a.cycle = Math.min(1, a.cycle + dt / CYCLE_SECONDS);
          a.lamp.emissiveIntensity = Math.sin(t * 14) > 0 ? 2.2 : 0.4;
          if (a.cycle >= 1) { a.state = 'open'; a.lamp.emissiveIntensity = 1.8; setLamp(a); }
        } else if (a.state === 'open' && Math.hypot(crewX - a.x, crewZ - a.z) > 8.5) {
          a.state = 'closed';
          setLamp(a);
        }
        a.open += ((a.state === 'open' ? 1 : 0) - a.open) * (1 - Math.exp(-dt * 4.5));
      }
      for (const l of leaves) l.node.position.x = l.side * airlock.open * DOOR_SLIDE;
      zones.update(dt, t, earthDir);
      roverPoi.x = roverCollider.x;
      roverPoi.z = roverCollider.z;
    },
    dispose() {
      disposed = true;
      release?.();
      for (const g of merged.geometries) g.dispose();
      for (const o of owned) o.dispose();
      for (const k of lampMats) m[k].dispose();
      for (const tx of textures) tx.dispose();
      zones.dispose();
      builtRover.dispose();
    },
  };
  return handle;
}
