// The International Space Station's pressurised modules, where they really
// join: Harmony at the front (where a visiting ship docks) with Columbus to
// starboard and Kibo to port, Destiny, Unity with Quest and Tranquility off
// its sides and the Cupola under Tranquility, then Zarya and Zvezda aft.
// Forward is −z, down (towards Earth) −y, starboard +x; metres. Every module
// is a square bore of racks, 1.05 m to a rack and 2.1 m across, on all four
// sides — nothing up here is a floor.

import * as THREE from 'three';
import type { Box, Space } from '@/odyssey/lib/solar-system/interior-space';

export type IssModule = 'harmony' | 'destiny' | 'unity' | 'zarya' | 'zvezda' | 'columbus' | 'kibo' | 'quest' | 'tranquility' | 'cupola';
export interface IssPiece { piece: string; matrix: THREE.Matrix4; at: THREE.Vector3; normal: THREE.Vector3 }
export interface IssSection { id: IssModule; box: Box; pieces: IssPiece[] }
export interface IssPlan { sections: IssSection[]; space: Space; /** Where a visitor floats in, and which way that faces. */ dock: THREE.Vector3; cupola: THREE.Vector3 }

export const RACK = 1.05;
const H = RACK;
/** Two hatches back to back between a pair of modules. */
const GAP = 0.7;
const HATCH_R = 0.62;
/** Racks that reach out into the bore, and how far: a body goes round them. */
const REACH: Record<string, number> = { R_Tread: 0.7, R_Suit: 0.7, R_Laptop: 0.45, R_Veg: 0.42 };

const RACKS: Record<string, string> = {
  s: 'R_Stow', b: 'R_Bags', e: 'R_Exp', l: 'R_Laptop', L: 'R_Light', d: 'R_Deck', z: 'R_Sleep', r: 'R_Rus', c: 'R_RusCtl', t: 'R_Tread', g: 'R_Galley', v: 'R_Veg', u: 'R_Suit', w: 'R_Window',
};
interface Spec { id: IssModule; axis: 'x' | 'z'; from: number; cross: number; /** A letter to a rack, `-` where a hatch is. neg/pos: the walls at the lower and higher side. */ deck: string; over: string; neg: string; pos: string; /** Hatches at the two ends: open, shut. */ ends: ['Hatch' | 'HatchShut', 'Hatch' | 'HatchShut'] }

const Z_DESTINY = 4 * RACK + GAP; const Z_UNITY = Z_DESTINY + 6 * RACK + GAP; const Z_ZARYA = Z_UNITY + 4 * RACK + GAP; const Z_ZVEZDA = Z_ZARYA + 8 * RACK + GAP;
const SIDE = H + GAP;
const HARMONY_MID = 2 * RACK; const UNITY_MID = Z_UNITY + 2 * RACK;
const SPECS: Spec[] = [
  { id: 'harmony', axis: 'z', from: 0, cross: 0, deck: 'dssd', over: 'LbbL', neg: 'z--z', pos: 'z--z', ends: ['HatchShut', 'Hatch'] },
  { id: 'destiny', axis: 'z', from: Z_DESTINY, cross: 0, deck: 'ddwdsd', over: 'LsLsLs', neg: 'elesbe', pos: 'esebes', ends: ['Hatch', 'Hatch'] },
  { id: 'unity', axis: 'z', from: Z_UNITY, cross: 0, deck: 'dbsd', over: 'LssL', neg: 'g--b', pos: 's--g', ends: ['Hatch', 'Hatch'] },
  { id: 'zarya', axis: 'z', from: Z_ZARYA, cross: 0, deck: 'drrdrrdr', over: 'LrLrLrLr', neg: 'rbrrbrrb', pos: 'brrbrrbr', ends: ['Hatch', 'Hatch'] },
  { id: 'zvezda', axis: 'z', from: Z_ZVEZDA, cross: 0, deck: 'drwrrwrd', over: 'LrLrLrLr', neg: 'rcrzrrbr', pos: 'rrgrzrcr', ends: ['Hatch', 'HatchShut'] },
  { id: 'columbus', axis: 'x', from: SIDE, cross: HARMONY_MID, deck: 'dsdsd', over: 'LsLsL', neg: 'esves', pos: 'selse', ends: ['Hatch', 'HatchShut'] },
  { id: 'kibo', axis: 'x', from: -SIDE - 8 * RACK, cross: HARMONY_MID, deck: 'dsdsdsds', over: 'LsLsLsLs', neg: 'wseseles', pos: 'wesebese', ends: ['HatchShut', 'Hatch'] },
  { id: 'quest', axis: 'x', from: SIDE, cross: UNITY_MID, deck: 'dbdb', over: 'LbLb', neg: 'bsus', pos: 'subs', ends: ['Hatch', 'HatchShut'] },
  { id: 'tranquility', axis: 'x', from: -SIDE - 4 * RACK, cross: UNITY_MID, deck: 's--d', over: 'LssL', neg: 'tses', pos: 'sbse', ends: ['HatchShut', 'Hatch'] },
];

const UP = new THREE.Vector3(0, 1, 0);
const place = (piece: string, at: THREE.Vector3, normal: THREE.Vector3, up: THREE.Vector3): IssPiece => ({
  piece, at, normal,
  matrix: new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, normal), up, normal).setPosition(at),
});

export function planIss(): IssPlan {
  const space: Space = { free: [], solid: [], passages: [] };
  const sections: IssSection[] = [];
  const passage = (axis: 0 | 1 | 2, from: number, to: number, c: THREE.Vector3) => {
    const min: [number, number, number] = [c.x - HATCH_R, c.y - HATCH_R, c.z - HATCH_R]; const max: [number, number, number] = [c.x + HATCH_R, c.y + HATCH_R, c.z + HATCH_R];
    min[axis] = from - 0.8; max[axis] = to + 0.8;
    space.passages.push({ axis, min, max });
    space.free.push({ min, max });
  };
  const section = (id: IssModule): IssSection => sections.find((s) => s.id === id)!;
  for (const m of SPECS) {
    const n = m.deck.length; const len = n * RACK; const x = m.axis === 'x';
    /** A point `a` along the module, `c` across it, `y` up. */
    const at = (a: number, c: number, y: number) => (x ? new THREE.Vector3(m.from + a, y, m.cross + c) : new THREE.Vector3(m.cross + c, y, m.from + a));
    const across = x ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    const along = x ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const pieces: IssPiece[] = [];
    const lo = at(0, -H, -H); const hi = at(len, H, H);
    const box: Box = { min: [lo.x, lo.y, lo.z], max: [hi.x, hi.y, hi.z] };
    space.free.push(box);
    const walls = [
      { row: m.deck, c: 0, y: -H, normal: UP.clone(), up: across },
      { row: m.over, c: 0, y: H, normal: UP.clone().negate(), up: across },
      { row: m.neg, c: -H, y: 0, normal: across.clone(), up: UP },
      { row: m.pos, c: H, y: 0, normal: across.clone().negate(), up: UP },
    ];
    for (const w of walls) {
      for (let i = 0; i < n; i++) {
        const piece = RACKS[w.row[i]];
        if (!piece) continue;
        const p = at((i + 0.5) * RACK, w.c, w.y);
        pieces.push(place(piece, p, w.normal, w.up));
        const reach = REACH[piece];
        if (!reach) continue;
        const a = at(i * RACK + 0.1, w.c, w.y || -H); const b = at((i + 1) * RACK - 0.1, w.c, w.y || H).addScaledVector(w.normal, reach);
        space.solid.push({ min: [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)], max: [Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z)] });
      }
    }
    pieces.push(place(m.ends[0], at(0, 0, 0), along.clone(), UP), place(m.ends[1], at(len, 0, 0), along.clone().negate(), UP));
    sections.push({ id: m.id, box, pieces });
  }
  // Fore and aft, module to module.
  for (const z of [Z_DESTINY, Z_UNITY, Z_ZARYA, Z_ZVEZDA]) passage(2, z - GAP, z, new THREE.Vector3(0, 0, 0));
  // The nodes' side hatches.
  for (const [id, z] of [['harmony', HARMONY_MID], ['unity', UNITY_MID]] as const) for (const s of [-1, 1]) {
    section(id).pieces.push(place('Hatch', new THREE.Vector3(s * H, 0, z), new THREE.Vector3(-s, 0, 0), UP));
    passage(0, s < 0 ? -SIDE : H, s < 0 ? -H : SIDE, new THREE.Vector3(0, 0, z));
  }
  // Down through Tranquility's deck to the seven windows.
  const cx = -SIDE - 2 * RACK; const top = -H - 0.34;
  const down = new THREE.Vector3(0, 0, 1);
  section('tranquility').pieces.push(place('Hatch', new THREE.Vector3(cx, -H, UNITY_MID), UP.clone(), down));
  const bay: Box = { min: [cx - 0.78, top - 1.12, UNITY_MID - 0.78], max: [cx + 0.78, top, UNITY_MID + 0.78] };
  space.free.push(bay);
  passage(1, top, -H, new THREE.Vector3(cx, 0, UNITY_MID));
  sections.push({ id: 'cupola', box: bay, pieces: [place('Cupola', new THREE.Vector3(cx, top, UNITY_MID), UP.clone(), down)] });
  return { sections, space, dock: new THREE.Vector3(0, 0, 0.75), cupola: new THREE.Vector3(cx, top - 0.5, UNITY_MID) };
}
