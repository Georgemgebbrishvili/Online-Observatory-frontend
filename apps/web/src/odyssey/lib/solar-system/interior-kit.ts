// The Blender kits (assets-src/blender/station_interior.py) as parts to lay
// out: a piece is a few chunks of geometry, one a skin. The kits' twenty
// paints come down to seven skins, their colours moved into the vertices, so
// a furnished room is at most seven draws. Light is worked into the vertices
// too when a room is laid out (`shade`), which leaves nothing to compute per
// pixel but one hemisphere and the room's own reflections.

import * as THREE from 'three';
import { acquireModel, type ModelHandle } from '@/odyssey/game/models';

export type KitName = 'rooms' | 'iss' | 'modules';
export const kitUrl = (kit: KitName): string => `/odyssey/explore/models/interior-${kit}.glb`;

type Skin = 'panel' | 'cloth' | 'plain' | 'metal' | 'glow' | 'screen' | 'glass';
const SKIN: Record<string, Skin> = {
  Shell: 'panel', Tan: 'panel', Green: 'panel', Dark: 'panel', Deck: 'panel', Cloth: 'cloth', Fabric: 'cloth', Steel: 'metal', Gold: 'metal',
  Glass: 'glass', Light: 'glow', Grow: 'glow', Glow: 'glow', Led: 'glow', Window: 'glow', Screen: 'screen',
};

interface Chunk { skin: Skin; pos: Float32Array; nrm: Float32Array; uv: Float32Array; col: Float32Array; index: ArrayLike<number> }

/** The light at a point of a surface: multiplies its colour. */
export type Shade = (x: number, y: number, z: number, nx: number, ny: number, nz: number, out: THREE.Color) => void;

export interface InteriorKit {
  has: (piece: string) => boolean;
  /** Pieces laid out, joined into one mesh a skin. */
  lay: (items: readonly { piece: string; matrix: THREE.Matrix4 }[], shade?: Shade) => THREE.Group;
  /** What the displays show (interior-screens). */
  setScreens: (t: THREE.Texture | null) => void;
  materials: Record<Skin, THREE.Material>;
  dispose: () => void;
}

const floats = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number): Float32Array => {
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
  return out;
};

export async function loadInteriorKit(name: KitName): Promise<InteriorKit> {
  const model: ModelHandle = await acquireModel(kitUrl(name), true);
  const pieces = new Map<string, Chunk[]>();
  const maps: Partial<Record<'panel' | 'cloth', THREE.MeshStandardMaterial>> = {};
  model.scene.updateMatrixWorld(true);
  model.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    const skin = SKIN[src.name] ?? 'plain';
    if ((skin === 'panel' || skin === 'cloth') && src.map) maps[skin] ??= src;
    const g = mesh.geometry;
    const at = g.attributes;
    const pos = floats(at.position, 3); const nrm = floats(at.normal, 3);
    const n = pos.length / 3;
    const v = new THREE.Vector3(); const nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const lit = skin === 'glow';
    const c = lit ? src.emissive.clone().multiplyScalar(src.emissiveIntensity) : src.color;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      v.fromArray(pos, i * 3).applyMatrix4(mesh.matrixWorld).toArray(pos, i * 3);
      v.fromArray(nrm, i * 3).applyMatrix3(nm).normalize().toArray(nrm, i * 3);
      const ao = lit || !at.color ? [1, 1, 1] : [at.color.getX(i), at.color.getY(i), at.color.getZ(i)];
      col[i * 3] = c.r * ao[0]; col[i * 3 + 1] = c.g * ao[1]; col[i * 3 + 2] = c.b * ao[2];
    }
    const chunk: Chunk = { skin, pos, nrm, uv: at.uv ? floats(at.uv, 2) : new Float32Array(n * 2), col, index: g.index ? g.index.array : Array.from({ length: n }, (_, i) => i) };
    const key = o.parent!.name;
    pieces.set(key, [...(pieces.get(key) ?? []), chunk]);
  });

  const textured = (skin: 'panel' | 'cloth', extra: THREE.MeshStandardMaterialParameters) => {
    const src = maps[skin];
    for (const t of [src?.map, src?.normalMap, src?.roughnessMap]) if (t) t.anisotropy = 4;
    return new THREE.MeshStandardMaterial({ map: src?.map ?? null, normalMap: src?.normalMap ?? null, roughnessMap: src?.roughnessMap ?? null, vertexColors: true, metalness: 0, ...extra });
  };
  const materials: Record<Skin, THREE.Material> = {
    panel: textured('panel', {}),
    cloth: textured('cloth', {}),
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.75 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
    screen: new THREE.MeshBasicMaterial({ color: 0x0c2a2a, fog: false }),
    glass: new THREE.MeshStandardMaterial({ color: 0x10181c, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.07, depthWrite: false }),
  };
  const built: THREE.BufferGeometry[] = [];

  return {
    materials,
    has: (p) => pieces.has(p),
    lay(items, shade) {
      const group = new THREE.Group();
      const by = new Map<Skin, { c: Chunk; m: THREE.Matrix4 }[]>();
      for (const it of items) for (const c of pieces.get(it.piece) ?? []) by.set(c.skin, [...(by.get(c.skin) ?? []), { c, m: it.matrix }]);
      const v = new THREE.Vector3(); const nm = new THREE.Matrix3(); const k = new THREE.Color();
      for (const [skin, list] of by) {
        const n = list.reduce((s, l) => s + l.c.pos.length / 3, 0);
        const pos = new Float32Array(n * 3); const nrm = new Float32Array(n * 3); const uv = new Float32Array(n * 2); const col = new Float32Array(n * 3);
        const index = new Uint32Array(list.reduce((s, l) => s + l.c.index.length, 0));
        let base = 0; let w = 0;
        for (const { c, m } of list) {
          nm.getNormalMatrix(m);
          const count = c.pos.length / 3;
          for (let i = 0; i < count; i++) {
            const o = (base + i) * 3;
            v.fromArray(c.pos, i * 3).applyMatrix4(m).toArray(pos, o);
            v.fromArray(c.nrm, i * 3).applyMatrix3(nm).normalize().toArray(nrm, o);
            if (shade && skin !== 'glow' && skin !== 'screen') shade(pos[o], pos[o + 1], pos[o + 2], nrm[o], nrm[o + 1], nrm[o + 2], k); else k.setRGB(1, 1, 1);
            col[o] = c.col[i * 3] * k.r; col[o + 1] = c.col[i * 3 + 1] * k.g; col[o + 2] = c.col[i * 3 + 2] * k.b;
          }
          uv.set(c.uv, base * 2);
          for (let i = 0; i < c.index.length; i++) index[w++] = c.index[i] + base;
          base += count;
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.setIndex(new THREE.BufferAttribute(index, 1));
        built.push(g);
        const mesh = new THREE.Mesh(g, materials[skin]);
        mesh.name = skin;
        mesh.matrixAutoUpdate = false;
        if (skin === 'glass') mesh.renderOrder = 3;
        group.add(mesh);
      }
      return group;
    },
    setScreens(t) {
      const m = materials.screen as THREE.MeshBasicMaterial;
      m.map = t;
      m.color.set(t ? 0xffffff : 0x0c2a2a);
      m.needsUpdate = true;
    },
    dispose() {
      for (const g of built) g.dispose();
      for (const m of Object.values(materials)) m.dispose();
      model.release();
    },
  };
}
