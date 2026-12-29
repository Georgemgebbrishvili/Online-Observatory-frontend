// The open ground of the rocky worlds: Mercury, Venus, Mars, Proxima b and
// the Moon.
//
// The relief is a seamless 8.2 km tile baked offline (assets-src/blender/
// landscape.py) — eroded, cratered, with the Sun's shadows and the sky's
// occlusion worked out over all of it — and it repeats, so there is no fence
// and no edge. `LAP` metres in any direction the crew are back where they
// began, as on a planet: `wrapLap` folds a position, and nothing near the
// site can be seen from the fold.
//
// Two fields make a height: the tile (8 m apart, read through a cubic) and a
// 256 m tile of fine relief on top. They are sampled once onto a lattice of
// `lattice` metres; the nearest ground is drawn on that same lattice, so the
// boots stand on exactly what is seen. Further off the ground is a quadtree
// of square chunks, each four times as coarse in area as the last, with
// skirts over the seams. Chunks are built a few milliseconds a frame and a
// parent stays up until all its children are ready.
//
// The colour is the world's own palette (world-profiles) over photoscanned
// ground (ground.py): one scan for the flats, one for rock faces.
//
// The Moon's ground changes while the crew are on it (moon-terrain): a
// `LandEdit` moves the heights near the site and its `paint` shades them, and
// `changed` redraws what they touched.

import * as THREE from 'three';
import { acquireModel, type ModelHandle } from '@/odyssey/game/models';
import { withHaze } from '@/odyssey/lib/solar-system/world-earth-haze';
import type { Collider } from '@/odyssey/lib/solar-system/suit-collision';
import type { WorldTerrain } from '@/odyssey/lib/solar-system/world-terrain';
import type { WorldId, WorldProfile } from '@/odyssey/lib/solar-system/world-profiles';

export type OpenWorld = 'mercury' | 'venus' | 'mars' | 'proximaB';
export const OPEN_WORLDS: readonly OpenWorld[] = ['mercury', 'venus', 'mars', 'proximaB'];
/** Whose ground there is a tile of. */
export type LandId = OpenWorld | 'moon';
export const isOpenWorld = (id: WorldId): id is OpenWorld => (OPEN_WORLDS as readonly string[]).includes(id);

/** Once round the world, m: four tiles. */
export const LAP = 32768;
/** A coordinate folded into the lap about the site. */
export const wrapLap = (v: number) => v - Math.round(v / LAP) * LAP;

const LAND_DIR = '/odyssey/explore/land';

interface LandLook {
  flat: string;
  rock: string;
  /** Metres one repeat of each scan covers. */
  flatM: number;
  rockM: number;
  /** The slope (1 − normal.y) rock begins to show at, and how far to all rock. */
  rockFrom: number;
  /** How strongly beds of rock show as bands on the faces, and their thickness, m. */
  bands: number;
  bandM: number;
  /** Brightness of the scattered stone against the profile's rock colour. */
  stone: number;
  /** Stones per small cell, boulders per middle cell, chance of a tor per large cell. */
  pebbles: number;
  boulders: number;
  tors: number;
}
export const LAND_LOOK: Record<LandId, LandLook> = {
  moon: { flat: 'regolith', rock: 'breccia', flatM: 2.6, rockM: 9, rockFrom: 0.24, bands: 0, bandM: 1, stone: 1.7, pebbles: 26, boulders: 9, tors: 0.05 },
  mars: { flat: 'sand', rock: 'strata', flatM: 3.4, rockM: 11, rockFrom: 0.10, bands: 0.6, bandM: 46, stone: 1.7, pebbles: 46, boulders: 26, tors: 0.6 },
  mercury: { flat: 'regolith', rock: 'breccia', flatM: 3, rockM: 9, rockFrom: 0.2, bands: 0, bandM: 1, stone: 1.7, pebbles: 34, boulders: 20, tors: 0.16 },
  venus: { flat: 'basalt', rock: 'slabs', flatM: 3.2, rockM: 5, rockFrom: 0.012, bands: 0, bandM: 1, stone: 1.7, pebbles: 34, boulders: 20, tors: 0.4 },
  proximaB: { flat: 'laterite', rock: 'crag', flatM: 3.4, rockM: 10, rockFrom: 0.12, bands: 0.18, bandM: 34, stone: 1.7, pebbles: 40, boulders: 24, tors: 0.5 },
};

export interface LandRelief {
  n: number;
  cell: number;
  heights: Float32Array;
  dn: number;
  dcell: number;
  fine: Float32Array;
}

/** The baked file (landscape.py `build`): a header, then two planes of 16-bit differences along each row. */
export function parseLand(buf: ArrayBuffer): LandRelief {
  const dv = new DataView(buf);
  if (dv.getUint32(0, false) !== 0x4c4e4431) throw new Error('land: bad magic');
  const n = dv.getUint32(4, true); const dn = dv.getUint32(20, true);
  const plane = (at: number, size: number, lo: number, span: number) => {
    const m = size * size;
    const bytes = new Uint8Array(buf, at, m * 2);
    const out = new Float32Array(m);
    for (let j = 0, k = 0; j < size; j++) {
      let v = 0;
      for (let i = 0; i < size; i++, k++) {
        v = (v + ((bytes[k] << 8) | bytes[m + k])) & 0xffff;
        out[k] = lo + (v / 65535) * span;
      }
    }
    return out;
  };
  return {
    n, cell: dv.getFloat32(8, true), heights: plane(36, n, dv.getFloat32(12, true), dv.getFloat32(16, true)),
    dn, dcell: dv.getFloat32(24, true), fine: plane(36 + n * n * 2, dn, dv.getFloat32(28, true), dv.getFloat32(32, true)),
  };
}

export interface LandData {
  relief: LandRelief;
  a: THREE.Texture; b: THREE.Texture;
  flatC: THREE.Texture; flatN: THREE.Texture; rockC: THREE.Texture; rockN: THREE.Texture;
  rocks: ModelHandle; tors: ModelHandle;
}

async function fetchRelief(world: LandId): Promise<LandRelief> {
  const res = await fetch(`${LAND_DIR}/${world}.bin.gz`);
  if (!res.ok || !res.body) throw new Error(`land: ${world} ${res.status}`);
  const bytes = await res.arrayBuffer();
  // A server that labels the file as gzip has the browser unpack it already.
  const packed = new Uint8Array(bytes, 0, 2);
  if (packed[0] !== 0x1f || packed[1] !== 0x8b) return parseLand(bytes);
  return parseLand(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

/** Everything one world's ground is made of. */
export async function loadLand(world: LandId, lite: boolean, anisotropy: number): Promise<LandData> {
  const L = LAND_LOOK[world];
  const loader = new THREE.TextureLoader();
  const scans = lite ? `${LAND_DIR}/lite` : LAND_DIR;
  const tex = async (url: string) => {
    const t = await loader.loadAsync(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.flipY = false;
    t.anisotropy = anisotropy;
    return t;
  };
  const [relief, a, b, flatC, flatN, rockC, rockN, rocks, tors] = await Promise.all([
    fetchRelief(world), tex(`${LAND_DIR}/${world}-a.webp`), tex(`${LAND_DIR}/${world}-b.webp`),
    tex(`${scans}/g-${L.flat}-c.webp`), tex(`${scans}/g-${L.flat}-n.webp`), tex(`${scans}/g-${L.rock}-c.webp`), tex(`${scans}/g-${L.rock}-n.webp`),
    acquireModel('/odyssey/explore/models/rocks.glb', true), acquireModel('/odyssey/explore/models/outcrops.glb', true),
  ]);
  return { relief, a, b, flatC, flatN, rockC, rockN, rocks, tors };
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash(ix: number, iy: number, seed: number): number {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** What the ground is coloured and filled with. */
export type LandGround = Pick<WorldProfile['ground'], 'plain' | 'dark' | 'pale' | 'sand' | 'slopeRock' | 'rockA' | 'rockB' | 'water' | 'seed'>;

/** Ground that is dug and trodden. */
export interface LandEdit {
  /** Metres to add to the height here. */
  dig: (x: number, z: number) => number;
  /** Shade over the ground, 0.5 as it is, across a square of `size` metres about the site. */
  paint: THREE.Texture;
  size: number;
  /** Is a stone of this radius not to lie here? */
  bare: (x: number, z: number, r: number) => boolean;
}

/** The ground as numbers: pure, for the tests. */
export function landField(relief: LandRelief, water: LandGround['water'], lattice: number, dig?: LandEdit['dig']) {
  const { n, cell, heights, dn, dcell, fine } = relief;
  const mask = n - 1; const dmask = dn - 1; const half = n / 2;
  /** Catmull–Rom through the tile: smooth underfoot, through every baked height. */
  const tile = (x: number, z: number): number => {
    const u = x / cell + half; const v = z / cell + half;
    const i = Math.floor(u); const j = Math.floor(v);
    const f = u - i; const g = v - j;
    const a0 = f * (-0.5 + f * (1 - 0.5 * f)); const a1 = 1 + f * f * (-2.5 + 1.5 * f); const a2 = f * (0.5 + f * (2 - 1.5 * f)); const a3 = f * f * (-0.5 + 0.5 * f);
    const b0 = g * (-0.5 + g * (1 - 0.5 * g)); const b1 = 1 + g * g * (-2.5 + 1.5 * g); const b2 = g * (0.5 + g * (2 - 1.5 * g)); const b3 = g * g * (-0.5 + 0.5 * g);
    const i0 = (i - 1) & mask; const i1 = i & mask; const i2 = (i + 1) & mask; const i3 = (i + 2) & mask;
    const row = (jj: number) => { const r = (jj & mask) * n; return heights[r + i0] * a0 + heights[r + i1] * a1 + heights[r + i2] * a2 + heights[r + i3] * a3; };
    return row(j - 1) * b0 + row(j) * b1 + row(j + 1) * b2 + row(j + 2) * b3;
  };
  const grain = (x: number, z: number): number => {
    const u = x / dcell; const v = z / dcell;
    const i = Math.floor(u); const j = Math.floor(v);
    const f = u - i; const g = v - j;
    const i0 = i & dmask; const i1 = (i + 1) & dmask; const r0 = (j & dmask) * dn; const r1 = ((j + 1) & dmask) * dn;
    return (fine[r0 + i0] * (1 - f) + fine[r0 + i1] * f) * (1 - g) + (fine[r1 + i0] * (1 - f) + fine[r1 + i1] * f) * g;
  };
  const raw = (x: number, z: number): number => {
    // The pad and the site stand on swept ground.
    const d = Math.hypot(wrapLap(x), wrapLap(z));
    let h = tile(x, z) + (d < 95 ? grain(x, z) * smooth(24, 95, d) : grain(x, z));
    if (water) {
      const q = Math.hypot(wrapLap(x) - water.x, wrapLap(z) - water.z) / water.r;
      if (q < 1.6) {
        const shore = 1 - smooth(0.85, 1.6, q);
        h = h * (1 - shore) + (water.level + 0.35 - (q < 1 ? (1 - q * q) * 2.6 : 0)) * shore;
      }
    }
    return dig ? h + dig(x, z) : h;
  };
  const heightAt = (x: number, z: number): number => {
    const u = x / lattice; const v = z / lattice;
    const i = Math.floor(u); const j = Math.floor(v);
    const f = u - i; const g = v - j;
    // The two triangles of the drawn quad.
    const h10 = raw((i + 1) * lattice, j * lattice); const h01 = raw(i * lattice, (j + 1) * lattice);
    if (f + g <= 1) { const h00 = raw(i * lattice, j * lattice); return h00 + (h10 - h00) * f + (h01 - h00) * g; }
    const h11 = raw((i + 1) * lattice, (j + 1) * lattice);
    return h11 + (h01 - h11) * (1 - f) + (h10 - h11) * (1 - g);
  };
  return { raw, tile, heightAt };
}

const SEG = 32;
const TOP_LEVEL = 7;
/** A chunk splits when the eye is nearer than this many of its own widths. */
const SPLIT = 1.25;

interface Chunk {
  level: number; i: number; j: number;
  size: number;
  mesh: THREE.Mesh | null;
  lo: number; hi: number;
  used: number;
}

/** One index buffer for every chunk: the grid, then a skirt round it. */
function chunkIndex(): THREE.BufferAttribute {
  const W = SEG + 1;
  const idx: number[] = [];
  for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) {
    const a = j * W + i; const b = a + 1; const c = a + W; const d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const skirt = W * W;
  const edge = (at: (k: number) => number, side: number, flip: boolean) => {
    for (let k = 0; k < SEG; k++) {
      const a = at(k); const b = at(k + 1); const c = skirt + side * W + k; const d = c + 1;
      if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  };
  edge((k) => k, 0, true);
  edge((k) => SEG * W + k, 1, false);
  edge((k) => k * W, 2, false);
  edge((k) => k * W + SEG, 3, true);
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}

const LAND_VERT = /* glsl */`
  varying vec3 vLandN;
`;
const LAND_HEAD = /* glsl */`
  varying vec3 vLandN;
  uniform sampler2D tLandA, tLandB, tFlatC, tFlatN, tRockC, tRockN;
  uniform vec3 uPlain, uDark, uPale, uSand, uSlope;
  uniform vec4 uScan;   // 1 / metres per repeat: flat, rock; where rock starts; band strength
  uniform float uBand;
  #ifdef LAND_PAINT
    uniform sampler2D tPaint; uniform float uPaint;
  #endif
  float landSun; float landAO; float landRough;
`;
/** Runs where three would read the colour map: works out the ground's colour, normal, light and polish in one go. */
const LAND_COLOR = /* glsl */`
  vec3 landN;
  {
    vec2 mUv = vEarthPos.xz * ${(1 / 8192).toFixed(12)} + ${(0.5 + 0.5 / 1024).toFixed(9)};
    vec4 mA = texture2D( tLandA, mUv );
    vec4 mB = texture2D( tLandB, mUv );
    float away = length( vEarthPos - cameraPosition );
    vec3 macro = vec3( mA.r * 2.0 - 1.0, 0.0, mA.g * 2.0 - 1.0 );
    macro.y = sqrt( max( 0.02, 1.0 - dot( macro.xz, macro.xz ) ) );
    landN = normalize( mix( normalize( vLandN ), macro, smoothstep( 90.0, 420.0, away ) ) );
    landSun = smoothstep( 0.04, 0.96, mA.b );

    // The flat scan twice, the second turned and larger, so no repeat lines up.
    vec2 fUv = vEarthPos.xz * uScan.x;
    vec2 gUv = mat2( 0.8, 0.6, -0.6, 0.8 ) * vEarthPos.xz * uScan.x * 0.137;
    vec3 fc = texture2D( tFlatC, fUv ).rgb;
    vec3 gc = texture2D( tFlatC, gUv ).rgb;
    float farK = smoothstep( 8.0, 70.0, away );
    vec3 flatC = mix( fc, gc, 0.3 + 0.45 * farK );
    // Far off only the scan's own tone is left: its repeat would draw a grid on a mountainside.
    flatC = mix( flatC, textureLod( tFlatC, fUv, 20.0 ).rgb, 0.92 * smoothstep( 160.0, 900.0, away ) );

    // Rock: projected along whichever of the two level axes faces it.
    vec2 bw = pow( abs( landN.xz ) + 0.001, vec2( 3.0 ) );
    bw /= bw.x + bw.y;
    vec2 xUv = vec2( vEarthPos.z, -vEarthPos.y ) * uScan.y;
    vec2 zUv = vec2( vEarthPos.x, -vEarthPos.y ) * uScan.y;
    vec3 rc = texture2D( tRockC, xUv ) .rgb * bw.x + texture2D( tRockC, zUv ).rgb * bw.y;
    vec3 rFar = texture2D( tRockC, xUv * 0.17 ).rgb * bw.x + texture2D( tRockC, zUv * 0.17 ).rgb * bw.y;
    #ifdef LAND_SLABS
      // Venus: the rock is the floor itself, plates of it lying flat.
      rc = mix( texture2D( tRockC, vEarthPos.xz * uScan.y ).rgb, rc, smoothstep( 0.1, 0.3, 1.0 - landN.y ) );
    #endif
    rc = mix( rc, rFar, 0.25 + 0.5 * smoothstep( 30.0, 260.0, away ) );

    float slope = 1.0 - landN.y;
    float rockK = smoothstep( uScan.z, uScan.z + 0.14, slope + ( rc.g - flatC.g ) * 0.10 * ( 1.0 - smoothstep( 90.0, 360.0, away ) ) - mB.g * 0.05 );
    #ifdef LAND_SLABS
      rockK = max( rockK, smoothstep( 0.42, 0.62, 1.0 - mB.g + ( rc.g - 0.5 ) * 0.5 ) );
    #endif

    vec3 soil = mix( uPlain, uDark, smoothstep( 0.50, 0.24, mB.b ) );
    soil = mix( soil, uPale, smoothstep( 0.58, 0.92, mB.b ) * 0.8 );
    soil = mix( soil, uSand, smoothstep( 0.4, 0.85, mB.g ) * 0.55 );
    // Pebbles sit proud of the soil and are stone, not dust.
    soil = mix( soil, uSlope * 1.2, smoothstep( 0.62, 0.9, flatC.g ) * 0.4 );
    vec3 face = uSlope * ( 0.92 + 0.5 * ( mB.b - 0.5 ) );
    float bed = vEarthPos.y / uBand + ( mB.b - 0.5 ) * 1.3;
    // Beds of uneven thickness and hardness: noise up the cliff, not a sine.
    float b0 = floor( bed * 5.0 );
    float bf = fract( bed * 5.0 );
    float h0 = fract( sin( b0 * 12.9898 ) * 43758.5 );
    float h1 = fract( sin( ( b0 + 1.0 ) * 12.9898 ) * 43758.5 );
    float beds = mix( h0, h1, smoothstep( 0.5, 1.0, bf ) );
    beds = mix( beds, 0.5 + 0.5 * sin( bed * 2.1 ), 0.35 );
    face = mix( face, mix( uDark, uPale, beds ) * 0.85, uScan.w * ( 0.55 + 0.45 * smoothstep( 0.2, 0.5, slope ) ) );
    vec3 c3 = mix( flatC, rc, rockK );
    diffuseColor.rgb = mix( soil, face, rockK ) * ( 0.28 + 1.44 * c3.r );
    #ifdef LAND_PAINT
      diffuseColor.rgb *= texture2D( tPaint, clamp( vEarthPos.xz * uPaint + 0.5, 0.0, 1.0 ) ).r * 2.0;
    #endif
    landAO = mB.r * mix( 1.0, 0.45 + 0.55 * c3.g, 0.8 );
    landRough = 0.72 + 0.28 * c3.b;

    // The scans' own relief, bent onto the ground's normal.
    float bump = 1.0 - smoothstep( 40.0, 320.0, away );
    vec2 fn = mix( texture2D( tFlatN, fUv ).xy, vec2( 0.5 ), farK * 0.6 ) * 2.0 - 1.0;
    vec2 gn = texture2D( tFlatN, gUv ).xy * 2.0 - 1.0;
    gn = vec2( 0.8 * gn.x - 0.6 * gn.y, 0.6 * gn.x + 0.8 * gn.y );
    vec3 flatN = vec3( fn.x + gn.x * 0.7, 0.0, -( fn.y + gn.y * 0.7 ) ) * ( 1.0 - rockK );
    vec2 xn = texture2D( tRockN, xUv ).xy * 2.0 - 1.0;
    vec2 zn = texture2D( tRockN, zUv ).xy * 2.0 - 1.0;
    vec2 xf = texture2D( tRockN, xUv * 0.17 ).xy * 2.0 - 1.0;
    vec2 zf = texture2D( tRockN, zUv * 0.17 ).xy * 2.0 - 1.0;
    vec3 rockN = vec3( 0.0, xn.y, xn.x ) * bw.x + vec3( zn.x, zn.y, 0.0 ) * bw.y;
    vec3 rockF = vec3( 0.0, xf.y, xf.x ) * bw.x + vec3( zf.x, zf.y, 0.0 ) * bw.y;
    #ifdef LAND_SLABS
      vec2 sn = texture2D( tRockN, vEarthPos.xz * uScan.y ).xy * 2.0 - 1.0;
      rockN = mix( vec3( sn.x, 0.0, -sn.y ), rockN, smoothstep( 0.1, 0.3, slope ) );
    #endif
    landN = normalize( landN + flatN * bump + ( rockN * bump * 1.1 + rockF * 0.9 ) * rockK );
  }
`;

/** The baked Sun, for anything standing on this ground: a boulder in a mountain's shadow is dark too. */
function bakedSun(shader: THREE.WebGLProgramParametersWithUniforms, tex: THREE.Texture) {
  shader.uniforms.tLandA = { value: tex };
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform sampler2D tLandA;')
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse *= smoothstep( 0.04, 0.96, texture2D( tLandA, vEarthPos.xz * ${(1 / 8192).toFixed(12)} + ${(0.5 + 0.5 / 1024).toFixed(9)} ).b );`);
}

export interface KeepClear { x: number; z: number; r: number }

export interface OpenLand extends Pick<WorldTerrain, 'rocks' | 'heightAt' | 'normalAt' | 'floorAt' | 'dispose'> {
  mesh: THREE.Group;
  /** Boulders and tors near the crew, for the walk and the camera. The same array, refilled. */
  colliders: Collider[];
  /** Follow the crew. `rush` builds everything in reach now (the first frame, a teleport). */
  follow: (eye: THREE.Vector3, crew: THREE.Vector3, rush?: boolean) => void;
  /** The edit moved the ground within r of here: draw it, and seat the stones on it. */
  changed: (x: number, z: number, r: number) => void;
  /** Keep these circles of ground free of stones, in place of the last ones given. */
  sweep: (circles: KeepClear[]) => void;
}

export function makeOpenLand(world: LandId, G: LandGround, data: LandData, lite: boolean, density: number, clear: KeepClear[], edit?: LandEdit): OpenLand {
  const L = LAND_LOOK[world];
  const lattice = lite ? 2 : 1;
  const reach = lite ? 9000 : 13000;
  const { raw, tile, heightAt } = landField(data.relief, G.water, lattice, edit?.dig);
  const water = G.water;

  // ── The material. ──
  const v3 = (c: readonly number[]) => new THREE.Vector3(c[0], c[1], c[2]);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  if (world === 'venus') mat.defines = { ...mat.defines, LAND_SLABS: '' };
  if (edit) mat.defines = { ...mat.defines, LAND_PAINT: '' };
  withHaze(mat, `open-land|${world}`, false, (shader) => {
    Object.assign(shader.uniforms, {
      tLandA: { value: data.a }, tLandB: { value: data.b }, tFlatC: { value: data.flatC }, tFlatN: { value: data.flatN }, tRockC: { value: data.rockC }, tRockN: { value: data.rockN },
      uPlain: { value: v3(G.plain) }, uDark: { value: v3(G.dark) }, uPale: { value: v3(G.pale) }, uSand: { value: v3(G.sand) }, uSlope: { value: v3(G.slopeRock) },
      uScan: { value: new THREE.Vector4(1 / L.flatM, 1 / L.rockM, L.rockFrom, L.bands) }, uBand: { value: L.bandM }, ...(edit && { tPaint: { value: edit.paint }, uPaint: { value: 1 / edit.size } }),
    });
    shader.vertexShader = LAND_VERT + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLandN = normal;');
    shader.fragmentShader = LAND_HEAD + shader.fragmentShader
      .replace('#include <map_fragment>', LAND_COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = landRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize( ( viewMatrix * vec4( landN, 0.0 ) ).xyz );')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= landSun; reflectedLight.directSpecular *= landSun * 0.5;
        reflectedLight.indirectDiffuse *= landAO; reflectedLight.indirectSpecular *= landAO * 0.4;`);
  });

  // ── The chunks. ──
  const group = new THREE.Group();
  group.name = 'open-land';
  const index = chunkIndex();
  const W = SEG + 1;
  const chunks = new Map<string, Chunk>();
  const size0 = SEG * lattice;
  const sizeOf = (level: number) => size0 * 2 ** level;
  const topLevel = lite ? TOP_LEVEL - 1 : TOP_LEVEL;
  const grid = new Float32Array((W + 2) * (W + 2));

  const build = (c: Chunk) => {
    const step = c.size / SEG;
    const x0 = c.i * c.size; const z0 = c.j * c.size;
    // Fine relief under four samples a wave would only shimmer.
    const h = step <= 4 ? raw : tile;
    for (let j = -1; j <= W; j++) for (let i = -1; i <= W; i++) grid[(j + 1) * (W + 2) + i + 1] = h(x0 + i * step, z0 + j * step);
    const count = W * W + W * 4;
    const pos = new Float32Array(count * 3); const nrm = new Float32Array(count * 3);
    let lo = Infinity; let hi = -Infinity;
    const put = (k: number, i: number, j: number, drop: number) => {
      const at = (j + 1) * (W + 2) + i + 1;
      const y = grid[at];
      const dx = grid[at + 1] - grid[at - 1]; const dz = grid[at + W + 2] - grid[at - W - 2];
      const l = Math.hypot(dx, 2 * step, dz);
      pos[k * 3] = i * step; pos[k * 3 + 1] = y - drop; pos[k * 3 + 2] = j * step;
      nrm[k * 3] = -dx / l; nrm[k * 3 + 1] = (2 * step) / l; nrm[k * 3 + 2] = -dz / l;
      if (y > hi) hi = y;
      if (y - drop < lo) lo = y - drop;
    };
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) put(j * W + i, i, j, 0);
    const drop = step * 1.5;
    for (let k = 0; k < W; k++) {
      put(W * W + k, k, 0, drop); put(W * W + W + k, k, SEG, drop);
      put(W * W + 2 * W + k, 0, k, drop); put(W * W + 3 * W + k, SEG, k, drop);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setIndex(index);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, lo, 0), new THREE.Vector3(c.size, hi, c.size));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    c.lo = lo; c.hi = hi;
    if (c.mesh) { c.mesh.geometry.setIndex(null); c.mesh.geometry.dispose(); c.mesh.geometry = g; return; }
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(x0, 0, z0);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.visible = false;
    group.add(mesh);
    c.mesh = mesh;
  };

  let pass = 0;
  const queue: { c: Chunk; d: number }[] = [];
  const chunk = (level: number, i: number, j: number): Chunk => {
    const key = `${level}/${i}/${j}`;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = { level, i, j, size: sizeOf(level), mesh: null, lo: -200, hi: 800, used: pass }));
    c.used = pass;
    return c;
  };
  const distTo = (c: Chunk, e: THREE.Vector3) => {
    const x0 = c.i * c.size; const z0 = c.j * c.size;
    const dx = Math.max(x0 - e.x, 0, e.x - x0 - c.size); const dz = Math.max(z0 - e.z, 0, e.z - z0 - c.size);
    return Math.hypot(dx, Math.max(0, c.lo - e.y, e.y - c.hi), dz);
  };
  const need = (c: Chunk, d: number) => { if (!c.mesh) queue.push({ c, d: d / c.size }); };
  /** Draw this chunk or its children; false when neither can be drawn yet. */
  const visit = (c: Chunk, eye: THREE.Vector3): boolean => {
    const d = distTo(c, eye);
    if (c.level > 0 && d < c.size * SPLIT) {
      const kids = [0, 1, 2, 3].map((k) => chunk(c.level - 1, c.i * 2 + (k & 1), c.j * 2 + (k >> 1)));
      if (kids.every((k) => k.mesh)) { for (const k of kids) visit(k, eye); return true; }
      for (const k of kids) need(k, distTo(k, eye));
    }
    if (c.mesh) { c.mesh.visible = true; return true; }
    need(c, d);
    return false;
  };
  const select = (eye: THREE.Vector3) => {
    pass += 1;
    queue.length = 0;
    for (const c of chunks.values()) if (c.mesh) c.mesh.visible = false;
    const S = sizeOf(topLevel);
    for (let j = Math.floor((eye.z - reach) / S); j * S < eye.z + reach; j++) for (let i = Math.floor((eye.x - reach) / S); i * S < eye.x + reach; i++) visit(chunk(topLevel, i, j), eye);
  };
  const forget = () => {
    if (chunks.size < 520) return;
    for (const [key, c] of chunks) {
      if (pass - c.used < 40) continue;
      if (c.mesh) { group.remove(c.mesh); c.mesh.geometry.setIndex(null); c.mesh.geometry.dispose(); }
      chunks.delete(key);
    }
  };

  // ── Stone, in three sizes, each on its own grid of cells round the crew. ──
  const rocks = new THREE.Group();
  rocks.name = 'world-rocks';
  const stoneMats: THREE.Material[] = [];
  const stoneGeoms: THREE.BufferGeometry[] = [];
  const cutOf = (root: THREE.Object3D, name: string): THREE.BufferGeometry => {
    let found: THREE.Mesh | null = null;
    root.updateMatrixWorld(true);
    root.traverse((o) => { if (!found && (o as THREE.Mesh).isMesh && (o.name === name || o.parent?.name === name)) found = o as THREE.Mesh; });
    if (!found) throw new Error(`land: no ${name}`);
    const m = found as THREE.Mesh;
    // The files are quantised: unpack to floats before baking the node's scale in.
    const g = new THREE.BufferGeometry();
    for (const key of ['position', 'normal', 'uv'] as const) {
      const a = m.geometry.attributes[key];
      const out = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
      g.setAttribute(key, new THREE.BufferAttribute(out, a.itemSize));
    }
    g.setIndex(m.geometry.index ? m.geometry.index.clone() : null);
    g.applyMatrix4(m.matrixWorld);
    stoneGeoms.push(g);
    return g;
  };
  const stoneMat = (h: ModelHandle, key: string, detailM: number) => {
    let src: THREE.MeshStandardMaterial | null = null;
    h.scene.traverse((o) => { if (!src && (o as THREE.Mesh).isMesh) src = (o as THREE.Mesh).material as THREE.MeshStandardMaterial; });
    const m = (src as unknown as THREE.MeshStandardMaterial).clone();
    m.metalnessMap = null;
    m.metalness = 0;
    withHaze(m, `open-stone|${key}`, false, (shader) => {
      bakedSun(shader, data.a);
      // Up close the scan's texels run out: the face's own scan carries on below them.
      shader.uniforms.tRockC = { value: data.rockC };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tRockC;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          {
            float nearK = 1.0 - smoothstep( 6.0, 45.0, length( vEarthPos - cameraPosition ) );
            float g1 = texture2D( tRockC, ( vEarthPos.xy + vEarthPos.zz * 0.7 ) * ${detailM.toFixed(3)} ).r;
            diffuseColor.rgb *= mix( 1.0, 0.7 + 0.6 * g1, nearK );
          }`);
    });
    stoneMats.push(m);
    return m;
  };
  const rockMat = stoneMat(data.rocks, 'rock', 0.35);
  const torMat = stoneMat(data.tors, 'tor', 0.2);
  const rockNear = Array.from({ length: 8 }, (_, k) => cutOf(data.rocks.scene, `Rock_${k}`));
  const rockFar = Array.from({ length: 8 }, (_, k) => cutOf(data.rocks.scene, `Rock_${k}_LOD1`));
  const torNear = Array.from({ length: 3 }, (_, k) => cutOf(data.tors.scene, `Outcrop_${k}`));
  const torFar = Array.from({ length: 3 }, (_, k) => cutOf(data.tors.scene, `Outcrop_${k}_LOD1`));
  const pool = (geoms: THREE.BufferGeometry[], m: THREE.Material, max: number, shadow: boolean) => geoms.map((g) => {
    const im = new THREE.InstancedMesh(g, m, max);
    im.count = 0;
    // No shadows on them: a pebble is finer than the shadow map and comes out speckled. The baked Sun still shades them.
    im.castShadow = shadow; im.receiveShadow = false;
    im.frustumCulled = false;
    im.setColorAt(0, new THREE.Color(1, 1, 1));
    rocks.add(im);
    return im;
  });
  const near = pool(rockNear, rockMat, 60, true);
  const far = pool(rockFar, rockMat, lite ? 320 : 900, false);
  const torsN = pool(torNear, torMat, 12, true);
  const torsF = pool(torFar, torMat, 90, false);

  interface Stone { cut: number; x: number; y: number; z: number; s: number; m: THREE.Matrix4; c: THREE.Color }
  const tones = [new THREE.Color(...G.slopeRock), new THREE.Color(G.rockA), new THREE.Color(G.rockB)];
  const up = new THREE.Vector3(0, 1, 0); const nrm = new THREE.Vector3(); const q = new THREE.Quaternion(); const spin = new THREE.Quaternion();
  const normalAt = (x: number, z: number, out: THREE.Vector3) => {
    const e = lattice * 0.6;
    return out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
  };
  const open = (x: number, z: number, r: number) => {
    const lx = wrapLap(x); const lz = wrapLap(z);
    for (const k of clear) if (Math.hypot(lx - k.x, lz - k.z) < k.r + r) return false;
    for (const k of swept) if (Math.hypot(lx - k.x, lz - k.z) < k.r + Math.max(0, r)) return false;
    if (edit?.bare(x, z, Math.max(0.2, r))) return false;
    return !(water && Math.hypot(lx - water.x, lz - water.z) < water.r * 1.05 + r);
  };
  /** A grid of cells, each filled the same way every time; the cells of a lap away are the same cells. */
  const field = (cell: number, radius: number, salt: number, fill: (rnd: (k: number) => number, x0: number, z0: number, out: Stone[]) => void) => {
    const cells = new Map<string, Stone[]>();
    let ci = NaN; let cj = NaN;
    const laps = Math.round(LAP / cell);
    const all: Stone[] = [];
    return {
      all,
      /** Forget the cells a circle touches: they are filled again at the next move. */
      drop(x: number, z: number, r: number) {
        for (const key of cells.keys()) {
          const [i, j] = key.split(',').map(Number);
          if (Math.hypot(Math.max(i * cell - x, 0, x - (i + 1) * cell), Math.max(j * cell - z, 0, z - (j + 1) * cell)) < r) cells.delete(key);
        }
        ci = NaN;
      },
      move(x: number, z: number): boolean {
        const i0 = Math.floor(x / cell); const j0 = Math.floor(z / cell);
        if (i0 === ci && j0 === cj) return false;
        ci = i0; cj = j0;
        const R = Math.ceil(radius / cell);
        const keep = new Set<string>();
        all.length = 0;
        for (let j = j0 - R; j <= j0 + R; j++) for (let i = i0 - R; i <= i0 + R; i++) {
          if (Math.hypot(i - i0, j - j0) > R + 0.5) continue;
          const key = `${i},${j}`;
          keep.add(key);
          let list = cells.get(key);
          if (!list) {
            list = [];
            const hi = ((i % laps) + laps) % laps; const hj = ((j % laps) + laps) % laps;
            fill((k) => hash(hi * 131 + k, hj * 57 + k * 7, G.seed + salt), i * cell, j * cell, list);
            cells.set(key, list);
          }
          for (const s of list) all.push(s);
        }
        for (const key of cells.keys()) if (!keep.has(key)) cells.delete(key);
        return true;
      },
    };
  };
  const stone = (cut: number, x: number, z: number, sx: number, sy: number, sz: number, yaw: number, sink: number, lean: number, tone: number, shade: number): Stone => {
    normalAt(x, z, nrm).lerp(up, 1 - lean).normalize();
    q.setFromUnitVectors(up, nrm).multiply(spin.setFromAxisAngle(up, yaw));
    const y = heightAt(x, z) - sink;
    const c = new THREE.Color().copy(tones[tone < 0.6 ? 0 : tone < 0.8 ? 1 : 2]).multiplyScalar(L.stone * shade);
    return { cut, x, y, z, s: Math.max(sx, sz), m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)), c };
  };
  const spread = Math.min(1.4, density);
  const pebbles = field(20, lite ? 50 : 90, 11, (rnd, x0, z0, out) => {
    // Stones lie in strews, not evenly.
    const n = Math.round(L.pebbles * spread * (0.3 + 1.5 * rnd(1) * rnd(2)));
    for (let k = 0; k < n; k++) {
      const x = x0 + rnd(10 + k * 7) * 20; const z = z0 + rnd(11 + k * 7) * 20;
      if (!open(x, z, -20)) continue;
      const s = 0.12 + Math.pow(rnd(12 + k * 7), 6) * 0.8;
      out.push(stone(Math.floor(rnd(13 + k * 7) * 8), x, z, s, s * (0.7 + 0.5 * rnd(14 + k * 7)), s, rnd(15 + k * 7) * 6.28, s * 0.18, 1, rnd(16 + k * 7), 0.75 + 0.5 * rnd(14 + k * 7)));
    }
  });
  const boulders = field(110, lite ? 330 : 660, 23, (rnd, x0, z0, out) => {
    const n = Math.round(L.boulders * spread * (0.25 + 1.6 * rnd(1) * rnd(2)));
    for (let k = 0; k < n; k++) {
      const x = x0 + rnd(10 + k * 7) * 110; const z = z0 + rnd(11 + k * 7) * 110;
      const s = 0.8 + Math.pow(rnd(12 + k * 7), 7) * 8;
      if (!open(x, z, s)) continue;
      out.push(stone(Math.floor(rnd(13 + k * 7) * 8), x, z, s, s * (0.75 + 0.5 * rnd(14 + k * 7)), s, rnd(15 + k * 7) * 6.28, s * 0.16, 0.8, rnd(16 + k * 7), 0.8 + 0.4 * rnd(14 + k * 7)));
    }
  });
  const tors = field(512, lite ? 2100 : 3600, 37, (rnd, x0, z0, out) => {
    if (rnd(1) > L.tors * 1.4) return;
    const n = 1 + Math.floor(rnd(2) * 2.6);
    const cx = x0 + rnd(3) * 512; const cz = z0 + rnd(4) * 512;
    for (let k = 0; k < n; k++) {
      const x = cx + (rnd(10 + k * 7) - 0.5) * 110; const z = cz + (rnd(11 + k * 7) - 0.5) * 110;
      const s = 0.7 + Math.pow(rnd(12 + k * 7), 2) * 2.4;
      if (!open(x, z, s * 12) || normalAt(x, z, nrm).y < 0.8) continue;
      out.push(stone(Math.floor(rnd(13 + k * 7) * 3), x, z, s, s * (0.85 + 0.45 * rnd(14 + k * 7)), s, rnd(15 + k * 7) * 6.28, s * 1.2, 0.3, rnd(16 + k * 7) * 0.7, 0.85 + 0.3 * rnd(14 + k * 7)));
    }
  });
  let swept: KeepClear[] = [];
  const sweep = (circles: KeepClear[]) => {
    const was = swept;
    swept = circles;
    for (const c of [...was, ...circles]) for (const f of [pebbles, boulders, tors]) f.drop(c.x, c.z, c.r + 2);
  };
  const colliders: Collider[] = [];
  const last = new THREE.Vector3(1e9, 0, 0);
  const put = (im: THREE.InstancedMesh, s: Stone) => {
    if (im.count >= im.instanceMatrix.count) return;
    im.setMatrixAt(im.count, s.m);
    im.setColorAt(im.count, s.c);
    im.count += 1;
  };
  const strew = (crew: THREE.Vector3, rush: boolean) => {
    const moved = [pebbles.move(crew.x, crew.z), boulders.move(crew.x, crew.z), tors.move(crew.x, crew.z)].some(Boolean);
    // Which cut a stone shows, and what the crew can walk into, turn over every few metres.
    if (!moved && !rush && Math.hypot(crew.x - last.x, crew.z - last.z) < 6) return;
    last.copy(crew);
    colliders.length = 0;
    const pools = [near, far, torsN, torsF];
    for (const p of pools) for (const im of p) im.count = 0;
    const nearR = lite ? 14 : 30;
    for (const list of [pebbles.all, boulders.all]) for (const s of list) {
      const d = Math.hypot(s.x - crew.x, s.z - crew.z);
      // Under a pixel or two it is only cost.
      if (d > 12 + s.s * 230) continue;
      put((d < nearR + s.s * 7 && s.s > 0.3 ? near : far)[s.cut], s);
      if (s.s > 0.9 && d < 60) colliders.push({ x: s.x, z: s.z, r: s.s * 0.42, top: s.s * 0.75 });
    }
    for (const s of tors.all) {
      const d = Math.hypot(s.x - crew.x, s.z - crew.z);
      put((d < 260 ? torsN : torsF)[s.cut], s);
      if (d < 160) colliders.push({ x: s.x, z: s.z, r: s.s * (s.cut === 2 ? 8 : 6.4), top: s.s * (s.cut === 1 ? 17 : 11) });
    }
    for (const p of pools) for (const im of p) {
      im.visible = im.count > 0;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  };

  const seen = new THREE.Vector3(1e9, 0, 0);
  const follow = (eye: THREE.Vector3, crew: THREE.Vector3, rush = false) => {
    if (rush || queue.length > 0 || seen.distanceToSquared(eye) > (lattice * 6) ** 2) {
      seen.copy(eye);
      select(eye);
      if (rush) {
        // Each round builds a level and so finds the next one down.
        for (let k = 0; k <= topLevel + 1 && queue.length > 0; k++) { for (const j of queue.splice(0)) if (!j.c.mesh) build(j.c); select(eye); }
      } else if (queue.length > 0) {
        queue.sort((a, b) => a.d - b.d);
        const until = performance.now() + (lite ? 2.5 : 3.5);
        for (const j of queue) { build(j.c); if (performance.now() > until) break; }
      }
      forget();
    }
    strew(crew, rush);
  };

  const changed = (x: number, z: number, r: number) => {
    for (const c of chunks.values()) {
      if (!c.mesh) continue;
      const e = c.size / SEG * 2;
      // Coarser than this, the ground is the bare tile.
      if (e > 8) continue;
      if (x + r < c.i * c.size - e || x - r > (c.i + 1) * c.size + e || z + r < c.j * c.size - e || z - r > (c.j + 1) * c.size + e) continue;
      build(c);
    }
    for (const f of [pebbles, boulders, tors]) f.drop(x, z, r);
  };

  const origin = new THREE.Vector3();
  follow(origin.set(0, heightAt(0, 20) + 4, 20), origin.clone(), true);

  return {
    mesh: group, rocks, colliders, follow, changed, sweep,
    heightAt, normalAt,
    floorAt: (x, z) => {
      const h = heightAt(x, z);
      return water && Math.hypot(wrapLap(x) - water.x, wrapLap(z) - water.z) < water.r * 1.3 ? Math.max(h, water.level - 0.4) : h;
    },
    dispose() {
      for (const c of chunks.values()) if (c.mesh) c.mesh.geometry.dispose();
      chunks.clear();
      mat.dispose();
      for (const t of [data.a, data.b, data.flatC, data.flatN, data.rockC, data.rockN]) t.dispose();
      for (const p of [near, far, torsN, torsF]) for (const im of p) im.dispose();
      for (const m of stoneMats) m.dispose();
      for (const g of stoneGeoms) g.dispose();
      data.rocks.release(); data.tors.release();
    },
  };
}
