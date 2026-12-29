// The one site on each world: STELAR's surface station, modelled in Blender
// (assets-src/blender/station.py). On the rocky worlds it stands on swept
// ground north of the landing pad; over the giants it is a round deck held up
// by three hot-hydrogen envelopes. The file is a handful of meshes, one a
// material, with the sky's occlusion in the vertex colours.

import * as THREE from 'three';
import { acquireModel } from '@/odyssey/game/models';
import type { PointOfInterest } from '@/odyssey/lib/solar-system/moon-base';
import type { Interactable } from '@/odyssey/lib/solar-system/moon-interactions';
import type { LightPool } from '@/odyssey/lib/solar-system/moon-lights';
import type { Collider } from '@/odyssey/lib/solar-system/suit-collision';
import type { LanderTelemetry } from '@/odyssey/lib/solar-system/moon-lander';
import { WORLDS, type WorldDeck, type WorldId, type WorldProfile } from '@/odyssey/lib/solar-system/world-profiles';

const isGiant = (world: WorldId): boolean => !!WORLDS[world].deck;

/** The descent aims this far south of the profile's `pad`. */
const PAD_LEAD = 26;
/** Where the ship sets down: the middle of the pad. */
export function landingPad(profile: WorldProfile): { x: number; z: number } {
  return { x: profile.pad.x, z: profile.pad.z + PAD_LEAD };
}

/** Below this height over the deck, a ship wide of the pad is flown back over it, m. */
export const DECK_GUIDE_ALT = 80;
/**
 * Over a giant there is nothing to land on but the deck. Low over it, a
 * ship that is wide of the pad by more than a third of the deck's radius is
 * handed to the descent computer (the lander's own assist), which flies it
 * back over the pad and sets it down there. `y` is the ship's height over
 * the deck.
 */
export function holdOverDeck(t: LanderTelemetry, x: number, y: number, z: number, pad: { x: number; z: number }, deck: WorldDeck) {
  if (t.landed || t.assist) return;
  if (y < DECK_GUIDE_ALT && Math.hypot(x - pad.x, z - pad.z) > deck.radius * 0.3) t.assist = true;
}

export const hasStation = (world: WorldId): boolean => isGiant(world) || world === 'mercury' || world === 'venus' || world === 'mars';
export const stationModel = (world: WorldId): string => `/odyssey/explore/models/station-${isGiant(world) ? 'sky' : 'ground'}.glb`;

/** Footprints from the pad's middle, x east, z south, m: walls, and how tall. */
type Print = readonly [x: number, z: number, r: number, top: number];
const drum = (x: number, z: number, yawDeg: number, length: number, r: number): Print[] => {
  const a = (yawDeg * Math.PI) / 180;
  return [-1, -0.33, 0.33, 1].map((k) => [x + Math.cos(a) * k * (length / 2 - r * 0.8), z - Math.sin(a) * k * (length / 2 - r * 0.8), r, r * 2 + 1] as const);
};
/** The hall's twelve legs, splayed out past its walls: from its middle, the first half way between two bearings. */
const legs = (z: number, out: number, r: number, top: number): Print[] =>
  Array.from({ length: 12 }, (_, k) => { const a = ((k + 0.5) * Math.PI) / 6; return [Math.sin(a) * out, z + Math.cos(a) * out, r, top] as const; });
const GROUND: readonly Print[] = [
  ...legs(-44, 15.2, 0.8, 2.6),
  [0, -44, 14.2, 7.5], [-2, -29.6, 1.8, 4.2], [2, -29.6, 1.8, 4.2],
  ...drum(-27, -41, 80, 11, 3.2), ...drum(27, -41, 100, 11, 3.2), ...drum(0, -68, 0, 13, 3.5),
  ...[-22, -19, -16.5].flatMap((x) => [[x, -42.4, 1.5, 5], [-x, -42.4, 1.5, 5]] as Print[]),
  [0, -59, 1.6, 5], [0, -62.5, 1.6, 5],
  [-20, -62, 1.9, 31], [22, -63, 1.8, 10],
  [38, -52, 0.4, 4], [45, -52, 0.4, 4], [52, -52, 0.4, 4],
];
const SKY: readonly Print[] = [
  ...legs(-25.5, 10.8, 0.6, 2.2),
  [0, -25.5, 10.3, 5.5], [-1.4, -15, 1.3, 3], [1.4, -15, 1.3, 3],
  [-24, -21, 1.9, 22], ...drum(23.5, -17, 125, 9, 2.6),
];

/** The steps up to the door and down to its sill: each to `z`, how high. Then, on the ground, the walk to the pad and the pad itself. */
type Tread = readonly [z: number, y: number];
const GROUND_TREADS: readonly Tread[] = [[-30.5, 0.15], [-26.25, 0.3], [-25.75, 0.5], [-24.75, 0.37], [-24.25, 0.24], [-23.25, 0.11]];
const SKY_TREADS: readonly Tread[] = [[-15.5, 0.11], [-13.2, 0.24], [-12.75, 0.5], [-11.75, 0.37], [-10.75, 0.24], [-10.25, 0.11]];
export function stationFloor(sky: boolean, x: number, z: number): number {
  const treads = sky ? SKY_TREADS : GROUND_TREADS;
  const near = sky ? -9.75 : -22.75;
  if (Math.abs(x) < (sky ? 1.75 : 2.3) && z < near) {
    for (let k = treads.length - 1; k >= 0; k--) if (z >= treads[k][0]) return treads[k][1];
  }
  if (sky) return 0;
  const r = Math.hypot(x, z);
  if (r < 13.7) return 0.16 * Math.min(1, (13.7 - r) / 0.4);
  return Math.abs(x) < 1.3 && z < 0 && z > near ? 0.09 : 0;
}

/** What can be read, and where from the pad's middle: the door first, then the lab, the mast, the far lab. The story asks for one on each world. */
type Panel = readonly [key: string, x: number, z: number];
const groundPanels = (lab: string, mast: string, far?: string): Panel[] =>
  [['habitat', 0, -24.5], [lab, -26.5, -32], [mast, -20, -57.5], ...(far ? [[far, 26.5, -32] as const] : [])];
const PANELS: Partial<Record<WorldId, Panel[]>> = {
  mars: groundPanels('greenhouse', 'power', 'isru'),
  mercury: groundPanels('sunshade', 'comms', 'power'),
  venus: groundPanels('cooler', 'comms', 'power'),
};
const SKY_PANELS: Panel[] = [['habitat', 0, -13], ['power', 20, -12.5], ['comms', -21, -18.5], ['envelope', 33, 17]];
export const stationPanels = (world: WorldId): readonly Panel[] => PANELS[world] ?? SKY_PANELS;

export interface Station {
  group: THREE.Group;
  /** What there is to stand on over the ground: the pad, the walk, the steps. */
  floorAt: (x: number, z: number) => number;
  colliders: Collider[];
  pois: PointOfInterest[];
  interactables: Interactable[];
  update: (t: number, crewX: number, crewZ: number, lights: LightPool) => void;
  dispose: () => void;
}

/** How close the crew must be for the station's own lights to be asked for, m. */
const NEAR = 90;

export async function makeStation(world: WorldId, profile: WorldProfile, heightAt: (x: number, z: number) => number, readout: (key: string) => void): Promise<Station> {
  const model = await acquireModel(stationModel(world), true);
  const sky = isGiant(world);
  const pad = landingPad(profile);
  const base = heightAt(pad.x, pad.z);
  const group = new THREE.Group();
  group.name = 'station';
  group.add(model.scene.clone());
  group.position.set(pad.x, base, pad.z);
  let beacon: THREE.MeshStandardMaterial | null = null;
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const solid = !mat.transparent && mat.name !== 'Light' && mat.name !== 'Beacon';
    mesh.castShadow = solid;
    mesh.receiveShadow = solid;
    if (mat.name === 'Beacon') { beacon = mat.clone(); mesh.material = beacon; }
    if (mat.map) mat.map.anisotropy = 8;
  });
  const door = sky ? -14 : -25;
  const house = sky ? -25.5 : -44;
  const lamps: [number, number, number][] = sky
    ? [[0, 3.2, door + 2], [-9, 3, house + 6], [9, 3, house + 6]]
    : [[0, 4, door + 2], [-13, 3.4, house + 10], [13, 3.4, house + 10], [0, 1.4, -14]];
  return {
    group,
    floorAt: (x, z) => base + stationFloor(sky, x - pad.x, z - pad.z),
    colliders: (sky ? SKY : GROUND).map(([x, z, r, top]) => ({ x: pad.x + x, z: pad.z + z, r, top })),
    pois: [{ id: 'landingZone', x: pad.x, z: pad.z, r: 14 }, { id: 'habitat0', x: pad.x, z: pad.z + house, r: sky ? 17 : 24 }],
    interactables: stationPanels(world).map(([key, x, z]) => ({
      id: `panel-${key}`, priority: 0, where: () => ({ x: pad.x + x, z: pad.z + z, r: 4 }), kind: () => 'tap' as const, label: () => `read.${key}`, use: () => readout(key),
    })),
    update(t, crewX, crewZ, lights) {
      if (beacon) beacon.emissiveIntensity = t % 2 < 0.25 ? 9 : 0.6;
      if (Math.hypot(crewX - pad.x, crewZ - pad.z + 20) > NEAR) return;
      for (const [x, y, z] of lamps) lights.request(pad.x + x, base + y, pad.z + z, 0xffd9a8, 22, 24);
    },
    dispose() { beacon?.dispose(); model.release(); },
  };
}
