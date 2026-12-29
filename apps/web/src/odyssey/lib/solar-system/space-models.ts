// The craft met in open space: Blender models (assets-src/blender/space_fleet.py)
// handed out by kind. A craft is a group that is empty until its file is in,
// so callers build their scene at once and never wait. The files come down
// one at a time: decoding is main-thread work, and a dozen at once is a stall.

import * as THREE from 'three';
import { acquireModel, type ModelHandle } from '@/odyssey/game/models';

export type CraftKind =
  | 'rocket' | 'transport' | 'iss' | 'satellite' | 'hubble' | 'jwst' | 'voyager' | 'comet'
  | 'saucer' | 'raider' | 'mothership' | 'gunship' | 'hauler' | 'drone'
  /** The pilots' own ships, flown by somebody else. */
  | 'cruiser' | 'fighter';

export interface Craft {
  /** Nose +Z, up +Y; `length` is its longest side. */
  group: THREE.Group;
  /** A named moving part (`Booster`, `Ring`), once the model is in. */
  part: (name: string) => THREE.Object3D | null;
  dispose: () => void;
}

/** Windows and drives are baked as an emissive map: this is what lets them bloom. */
const LAMP_GAIN = 2.6;
const ENV_GAIN = 1;

export const craftUrl = (kind: CraftKind) => `/odyssey/explore/models/${kind === 'cruiser' || kind === 'fighter' ? 'ship' : 'fleet'}-${kind}.glb`;

let env: THREE.Texture | null = null;
const dressed = new Set<THREE.MeshStandardMaterial>();
let queue: Promise<unknown> = Promise.resolve();

/** What the hulls reflect; null when the scene that baked it goes. */
export function setCraftEnvironment(texture: THREE.Texture | null) {
  if (env === texture) return;
  env = texture;
  for (const m of dressed) { m.envMap = env; m.needsUpdate = true; }
}

export function makeCraft(kind: CraftKind, length: number, onReady?: (craft: Craft) => void): Craft {
  const group = new THREE.Group();
  group.name = `craft-${kind}`;
  let model: THREE.Object3D | null = null;
  let handle: ModelHandle | null = null;
  const materials: THREE.MeshStandardMaterial[] = [];
  let gone = false;
  const craft: Craft = {
    group,
    part: (name) => model?.getObjectByName(name) ?? null,
    dispose() {
      gone = true;
      if (model) group.remove(model);
      for (const m of materials) dressed.delete(m);
      handle?.release();
      handle = null;
      model = null;
    },
  };
  queue = queue.then(async () => {
    if (gone) return;
    const h = await acquireModel(craftUrl(kind), true);
    if (gone) { h.release(); return; }
    handle = h;
    model = h.scene.clone(true);
    // The ships carry distant stand-ins and their landing gear.
    const spare: THREE.Object3D[] = [];
    model.traverse((o) => { if (/_LOD\d$|^Gear$/.test(o.name)) spare.push(o); });
    for (const o of spare) o.removeFromParent();
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const k = length / Math.max(size.x, size.y, size.z);
    model.scale.multiplyScalar(k);
    model.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-k);
    model.traverse((o) => {
      const m = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).material as THREE.MeshStandardMaterial : null;
      if (!m || materials.includes(m)) return;
      materials.push(m);
      dressed.add(m);
      if (m.name.endsWith('Lamp')) m.emissiveIntensity = LAMP_GAIN;
      m.envMap = env;
      m.envMapIntensity = ENV_GAIN;
    });
    group.add(model);
    onReady?.(craft);
  }).catch(() => undefined); // no file, no craft: the rest of the sky goes on
  return craft;
}
