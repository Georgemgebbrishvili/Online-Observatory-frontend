// The Moon under the crew's boots: the open ground of world-land (an 8 km tile
// of mare, craters and massifs, over scanned regolith), plus what changes on
// it. A meteor digs a crater, the sinkhole falls in, boots and wheels darken
// the paths: each is an edit laid over the tile, so the drawn ground, the
// heights and the stones always agree.

import * as THREE from 'three';
import { makeOpenLand, type KeepClear, type LandData, type LandGround } from '@/odyssey/lib/solar-system/world-land';
import type { Collider } from '@/odyssey/lib/solar-system/suit-collision';

/** The base's own country, m from the origin: its missions, gems and meteors stay inside. */
export const TERRAIN_WALK_RADIUS = 165;
/** How far the crew can go, on foot, by rover or on the pack. */
export const MOON_ROAM = 14000;
/** The middle of the base. */
export const PAD_CENTER = new THREE.Vector2(0, -6);
/** The telescope station's footing. */
export const TELESCOPE_PAD = { x: -58, z: -44, r: 5.5 };

function hash(ix: number, iy: number, seed: number): number {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function smooth(t: number): number { return t * t * (3 - 2 * t); }
function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x); const iy = Math.floor(y);
  const fx = smooth(x - ix); const fy = smooth(y - iy);
  const a = hash(ix, iy, seed); const b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed); const d = hash(ix + 1, iy + 1, seed);
  return (a + (b - a) * fx) + ((c - a) + (a - b - c + d) * fx) * fy;
}
export function fbm(x: number, y: number, octaves: number, seed: number, gain = 0.5): number {
  let amp = 1; let sum = 0; let norm = 0; let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += (valueNoise(x * f, y * f, seed + i * 17) * 2 - 1) * amp;
    norm += amp;
    amp *= gain;
    f *= 2.03;
  }
  return sum / norm;
}
interface Crater { x: number; z: number; r: number; depth: number }

/** A bowl with a raised rim: −depth at the centre, +rim at r, fading out by
 *  1.5r. The crest is narrow — the inner wall climbs late and the outer
 *  flank drops fast — so a low sun draws a sharp bright arc on one side and
 *  a hard shadow on the other, the way Apollo's surface photographs read. */
function craterProfile(d: number, c: Crater): number {
  const q = d / c.r;
  if (q >= 1.55) return 0;
  const rim = c.depth * 0.42;
  if (q < 1) {
    const bowl = 1 - q * q;
    const climb = smooth(Math.max(0, (q - 0.62) / 0.38));
    return -c.depth * bowl * bowl + rim * climb * climb;
  }
  const t = Math.min(1, (q - 1) / 0.5);
  const fall = 1 - smooth(t);
  return rim * fall * fall;
}

export interface TerrainHandle {
  mesh: THREE.Group;
  rocks: THREE.Group;
  /** Boulders near the crew. The same array, refilled. */
  colliders: Collider[];
  heightAt: (x: number, z: number) => number;
  /** Surface normal by finite difference — for boot tilt and rock seating. */
  normalAt: (x: number, z: number, out: THREE.Vector3) => THREE.Vector3;
  /** Draw the ground round the camera; `rush` builds all of it now. */
  follow: (eye: THREE.Vector3, crew: THREE.Vector3, rush?: boolean) => void;
  /** Dig a fresh crater and re-light the ground around it. */
  stampCrater: (x: number, z: number, r: number, depth: number) => void;
  /** Open a shaft: the ground within r drops away by depth, darker the deeper it goes. */
  punch: (x: number, z: number, r: number, depth: number) => void;
  /** Darken (k < 0, compacted) or brighten (k > 0, blasted) the regolith
   *  within r of a point, softly. */
  tint: (x: number, z: number, r: number, k: number) => void;
  /** The same along a walked path. */
  tintPath: (pts: [number, number][], width: number, k: number) => void;
  /** Take the rocks off a walked path (rovers and boots have kicked them aside). */
  clearRocks: (pts: [number, number][], width: number) => void;
  dispose: () => void;
}

/** The regolith's colours, and the stone lying on it. */
const GROUND: LandGround = {
  plain: [0.235, 0.228, 0.218], dark: [0.15, 0.146, 0.142], pale: [0.37, 0.36, 0.345], sand: [0.29, 0.282, 0.27],
  slopeRock: [0.30, 0.292, 0.28], rockA: 0x6f6c68, rockB: 0x9a968f,
  water: null, seed: 9011,
};
/** The painted square about the base, m, and its texels. */
const PAINT_M = 400;
const PAINT_N = 1024;

/** How far (x, z) is from a polyline, m. */
function offPath(pts: readonly [number, number][], x: number, z: number): number {
  let best = Infinity;
  for (let s = 0; s < pts.length - 1; s++) {
    const [ax, az] = pts[s]; const [bx, bz] = pts[s + 1];
    const vx = bx - ax; const vz = bz - az;
    const t = THREE.MathUtils.clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
  }
  return best;
}

/** 0 inside, 1 at the horizon ring's outer edge (1500 m): how far its
 *  ground has come back down to the datum, where the globe meets it. */
export function ringEdge(r: number): number {
  const k = THREE.MathUtils.clamp((r - 1040) / 440, 0, 1);
  return k * k * (3 - 2 * k);
}

/** `density` scales the stones; `clear` is ground the base stands on. */
export function makeMoonTerrain(data: LandData, lite: boolean, density: number, clear: KeepClear[]): TerrainHandle {
  const craters: Crater[] = [];
  const shafts: Crater[] = [];
  const paths: { pts: [number, number][]; width: number; x0: number; z0: number; x1: number; z1: number }[] = [];

  const shade = new Uint8Array(PAINT_N * PAINT_N).fill(128);
  const paint = new THREE.DataTexture(shade, PAINT_N, PAINT_N, THREE.RedFormat);
  paint.magFilter = THREE.LinearFilter;
  paint.minFilter = THREE.LinearFilter;
  paint.needsUpdate = true;
  /** Scale the shade in a box by 1 + k·falloff(x, z). */
  const brush = (x0: number, z0: number, x1: number, z1: number, falloff: (x: number, z: number) => number) => {
    const cell = PAINT_M / PAINT_N;
    const at = (v: number) => THREE.MathUtils.clamp(Math.round((v + PAINT_M / 2) / cell), 0, PAINT_N - 1);
    for (let j = at(z0); j <= at(z1); j++) for (let i = at(x0); i <= at(x1); i++) {
      const f = falloff((i + 0.5) * cell - PAINT_M / 2, (j + 0.5) * cell - PAINT_M / 2);
      if (f === 0) continue;
      // A little grain in the edge so it reads as worn ground, not paint.
      const k = j * PAINT_N + i;
      shade[k] = THREE.MathUtils.clamp(Math.round(shade[k] * (1 + f * (0.8 + hash(i, j, 404) * 0.4))), 0, 255);
    }
    paint.needsUpdate = true;
  };

  const land = makeOpenLand('moon', GROUND, data, lite, density, clear, {
    dig(x, z) {
      let h = 0;
      for (const c of craters) {
        const d = Math.hypot(x - c.x, z - c.z);
        if (d < c.r * 1.55) h += craterProfile(d, c);
      }
      for (const c of shafts) {
        const d = Math.hypot(x - c.x, z - c.z);
        if (d < c.r) h -= c.depth * smooth(Math.min(1, (c.r - d) / (c.r * 0.35)));
      }
      return h;
    },
    paint, size: PAINT_M,
    // The small stones in a fresh bowl went out with the ejecta.
    bare: (x, z, r) => craters.some((c) => r < c.r * 0.5 && Math.hypot(x - c.x, z - c.z) < c.r * 0.9)
      || shafts.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + r)
      || paths.some((p) => x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1 && offPath(p.pts, x, z) < p.width + r),
  });

  const box = (pts: [number, number][], w: number) => ({
    x0: Math.min(...pts.map((p) => p[0])) - w, z0: Math.min(...pts.map((p) => p[1])) - w,
    x1: Math.max(...pts.map((p) => p[0])) + w, z1: Math.max(...pts.map((p) => p[1])) + w,
  });

  return {
    mesh: land.mesh, rocks: land.rocks, colliders: land.colliders, heightAt: land.heightAt, normalAt: land.normalAt, follow: land.follow,
    stampCrater(x, z, r, depth) {
      craters.push({ x, z, r, depth });
      const R = r * 1.55;
      // Fresh ejecta is brighter than the weathered surface, and thrown out in rays.
      brush(x - R * 2, z - R * 2, x + R * 2, z + R * 2, (px, pz) => {
        const q = Math.hypot(px - x, pz - z) / (R * 2);
        return q >= 1 ? 0 : 0.3 * (1 - q) * (0.6 + 0.4 * Math.sin(Math.atan2(pz - z, px - x) * 9 + x));
      });
      land.changed(x, z, R);
    },
    punch(x, z, r, depth) {
      shafts.push({ x, z, r, depth });
      brush(x - r, z - r, x + r, z + r, (px, pz) => {
        const d = Math.hypot(px - x, pz - z);
        return d >= r ? 0 : -0.8 * smooth(Math.min(1, (r - d) / (r * 0.35)));
      });
      land.changed(x, z, r);
    },
    tint(x, z, r, k) {
      brush(x - r, z - r, x + r, z + r, (px, pz) => k * (1 - smooth(Math.min(1, Math.hypot(px - x, pz - z) / r))));
    },
    tintPath(pts, width, k) {
      const b = box(pts, width);
      brush(b.x0, b.z0, b.x1, b.z1, (x, z) => k * (1 - smooth(Math.min(1, offPath(pts, x, z) / width))));
    },
    clearRocks(pts, width) {
      const b = box(pts, width + 6);
      paths.push({ pts, width, ...b });
      land.changed((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2);
    },
    dispose() { land.dispose(); paint.dispose(); },
  };
}
