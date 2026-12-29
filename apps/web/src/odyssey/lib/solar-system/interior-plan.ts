// The inside of a station, worked out from what stands outside. Every
// pressurised module is a room that fills its footprint; the footprints lie
// on a 2 m grid, so a wall is a row of 2 m cells. Where two rooms share a
// wall, one cell of it is a doorway; every other cell is a panel, a window
// or a panel with something standing against it. The furniture is chosen by
// what the module is and put where it blocks no door, the same way every
// time. No three.js here: interior-kit turns a plan into meshes.
//
// x east, z south, as outside, so what a window looks out on is what is there.

import { isRoom, moduleSpec, rectOf, rectsOverlap, type PlacedLike, type Rect, type RoomId } from '@/odyssey/lib/solar-system/build-rules';

export const CELL = 2;
export const ROOM_H = 2.7;
/** Half the width of a doorway's opening. */
export const DOOR_HALF = 0.65;

export interface Room extends Rect { kind: RoomId }

/** A piece of the kit: where it stands, and the way it faces (0 is +z). */
export interface Placed { piece: string; x: number; y: number; z: number; yaw: number; room: number }

/** The way out: where the crew stand inside it, the way they face coming in, and where they step out to. */
export interface Exit { x: number; z: number; yaw: number; outX: number; outZ: number; room: number }

export interface Doorway { x: number; z: number; /** It is walked through along this axis. */ along: 'x' | 'z' }

export interface Plan {
  rooms: Room[];
  placed: Placed[];
  /** Furniture, as footprints nobody walks through. */
  solids: Rect[];
  doors: Doorway[];
  exits: Exit[];
}

/** How far a wall unit stands out from the wall, m. */
const DEPTH: Record<string, number> = {
  U_Console: 0.85, U_BigScreen: 0.45, U_Server: 0.75, U_Monitors: 0.78, U_Armory: 0.78, U_Cell: 1.3, U_Lockers: 0.52, U_Grow: 0.72,
  U_Bench: 0.76, U_Glovebox: 0.76, U_Samples: 0.6, U_Bunk: 1.0, U_Galley: 0.7, U_Med: 0.97, U_Suits: 0.72, U_Life: 0.62,
};
/** The way left round what stands in the middle, m. */
const AISLE = 0.9;
/** What stands in the middle of a room, half its extent. */
const CENTRE: Record<string, readonly [number, number]> = { C_Holo: [0.8, 0.8], C_Bed: [0.72, 1.37], C_Table: [1.1, 1.1], C_Island: [0.46, 1.0], C_Turret: [0.86, 0.45] };

/** The best goes first: it gets the middle of the best wall. */
const FIT: Record<RoomId, readonly string[]> = {
  command: ['U_BigScreen', 'U_Console', 'U_Console', 'U_Server', 'U_Life', 'U_Lockers'],
  habitat: ['U_Bunk', 'U_Galley', 'U_Lockers', 'U_Bunk'],
  greenhouse: ['U_Grow', 'U_Grow', 'U_Grow', 'U_Grow', 'U_Life', 'U_Grow'],
  security: ['U_Monitors', 'U_Cell', 'U_Armory', 'U_Lockers', 'U_Cell'],
  lab: ['U_Glovebox', 'U_Bench', 'U_Samples', 'U_Bench'],
  medbay: ['U_Med', 'U_Med', 'U_Samples', 'U_Lockers'],
  airlock: ['U_Suits', 'U_Life', 'U_Suits'],
  corridor: [],
};

interface WallCell {
  key: string;
  /** Middle of the cell on the wall line, and the way in from it. */
  x: number; z: number; nx: number; nz: number;
  side: number; index: number; count: number;
  use: '' | 'door' | 'exit' | 'unit';
  shared: boolean;
}

const yawOf = (nx: number, nz: number) => Math.atan2(nx, nz);

/** A room's wall cells, one side after another, going round so that consecutive sides meet at a corner. */
function wallCells(r: Rect): WallCell[] {
  const out: WallCell[] = [];
  const w = Math.round((r.maxX - r.minX) / CELL); const d = Math.round((r.maxZ - r.minZ) / CELL);
  const add = (side: number, count: number, at: (i: number) => [number, number], nx: number, nz: number) => {
    for (let index = 0; index < count; index++) {
      const [x, z] = at(index);
      out.push({ key: `${nx ? 'x' : 'z'}:${Math.round(x)}:${Math.round(z)}`, x, z, nx, nz, side, index, count, use: '', shared: false });
    }
  };
  add(0, w, (i) => [r.minX + 1 + i * CELL, r.minZ], 0, 1);
  add(1, d, (i) => [r.maxX, r.minZ + 1 + i * CELL], -1, 0);
  add(2, w, (i) => [r.maxX - 1 - i * CELL, r.maxZ], 0, -1);
  add(3, d, (i) => [r.minX, r.maxZ - 1 - i * CELL], 1, 0);
  return out;
}

/** The cell round the corner, for a cell at the end of its wall. */
function corners(cells: WallCell[], c: WallCell): WallCell[] {
  const out: WallCell[] = [];
  const at = (side: number, last: boolean) => cells.find((o) => o.side === (side + 4) % 4 && o.index === (last ? o.count - 1 : 0))!;
  if (c.index === 0) out.push(at(c.side - 1, true));
  if (c.index === c.count - 1) out.push(at(c.side + 1, false));
  return out;
}

const touch = (a: Rect, b: Rect): boolean => {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  return (Math.abs(ox) < 0.01 && oz > CELL - 0.01) || (Math.abs(oz) < 0.01 && ox > CELL - 0.01);
};

/** The rooms joined to piece `start`, itself first; empty when it has no inside. */
export function clusterOf(pieces: readonly PlacedLike[], start: PlacedLike): Room[] {
  if (!isRoom(start.module)) return [];
  const rooms: Room[] = pieces.filter((p) => isRoom(p.module) && p !== start)
    .map((p) => ({ kind: p.module as RoomId, ...rectOf(moduleSpec(p.module)!, p.x, p.z, p.yaw) }));
  const out: Room[] = [{ kind: start.module, ...rectOf(moduleSpec(start.module)!, start.x, start.z, start.yaw) }];
  for (let k = 0; k < out.length; k++) {
    for (let i = rooms.length - 1; i >= 0; i--) if (touch(out[k], rooms[i])) out.push(...rooms.splice(i, 1));
  }
  return out;
}

export function planInterior(rooms: readonly Room[]): Plan {
  const plan: Plan = { rooms: [...rooms], placed: [], solids: [], doors: [], exits: [] };
  const cells = rooms.map(wallCells);

  // ── Doorways: the middle cell of every stretch of wall two rooms share. ──
  for (let a = 0; a < rooms.length; a++) for (let b = a + 1; b < rooms.length; b++) {
    const theirs = new Map(cells[b].map((c) => [c.key, c]));
    const both = cells[a].filter((c) => theirs.has(c.key));
    if (both.length === 0) continue;
    for (const c of both) { c.shared = true; theirs.get(c.key)!.shared = true; }
    const d = both[Math.floor((both.length - 1) / 2)];
    d.use = 'door';
    theirs.get(d.key)!.use = 'door';
    plan.doors.push({ x: d.x, z: d.z, along: d.nx ? 'x' : 'z' });
  }

  // ── The way out: every airlock's own hatch, or one in the first room that has a wall to the open. ──
  const locks = rooms.map((_, i) => i).filter((i) => rooms[i].kind === 'airlock');
  const exitIn = (i: number): boolean => {
    let best: { cells: WallCell[]; score: number } | null = null;
    for (let side = 0; side < 4; side++) {
      const wall = cells[i].filter((c) => c.side === side);
      if (wall.some((c) => c.shared)) continue;
      const mid = wall.length % 2 ? [wall[(wall.length - 1) / 2]] : wall.slice(wall.length / 2 - 1, wall.length / 2 + 1);
      // The south side for choice: it is the side the crew arrive from.
      const score = side === 2 ? 1 : 0;
      if (!best || score > best.score) best = { cells: mid, score };
    }
    if (!best) {
      const c = cells[i].find((o) => !o.shared);
      if (!c) return false;
      best = { cells: [c], score: 0 };
    }
    for (const c of best.cells) c.use = 'exit';
    const [f] = best.cells;
    const x = best.cells.reduce((s, c) => s + c.x, 0) / best.cells.length; const z = best.cells.reduce((s, c) => s + c.z, 0) / best.cells.length;
    plan.placed.push({ piece: 'U_Exit', x, y: 0, z, yaw: yawOf(f.nx, f.nz), room: i });
    plan.exits.push({ x: x + f.nx * 1.1, z: z + f.nz * 1.1, yaw: yawOf(f.nx, f.nz), outX: x - f.nx * 1.8, outZ: z - f.nz * 1.8, room: i });
    return true;
  };
  for (const i of locks) exitIn(i);
  if (plan.exits.length === 0) rooms.some((_, i) => exitIn(i));

  rooms.forEach((r, room) => {
    const w = r.maxX - r.minX; const d = r.maxZ - r.minZ;
    const cx = (r.minX + r.maxX) / 2; const cz = (r.minZ + r.maxZ) / 2;
    const mine = cells[room];

    // ── What stands against the walls. ──
    const fits = (c: WallCell) => c.use === '' && Math.min(w, d) > CELL && corners(mine, c).every((o) => o.use === '' || (o.use === 'exit' && o.count > 1));
    const stood: Rect[] = [];
    FIT[r.kind].forEach((piece, n) => {
      let best: WallCell | null = null; let bestScore = -Infinity;
      for (const c of mine) {
        if (!fits(c)) continue;
        const off = Math.abs(c.index - (c.count - 1) / 2);
        const facesExit = plan.exits.some((e) => e.room === room && Math.sin(e.yaw) * c.nx + Math.cos(e.yaw) * c.nz < -0.5);
        const beside = mine.some((o) => o.side === c.side && Math.abs(o.index - c.index) === 1 && o.use === 'unit');
        const score = n === 0 ? c.count * 2 - off * 2 + (facesExit ? 3 : 0) : (c.shared ? 1.5 : 0) + (beside ? 1 : 0) - off * 0.1 - c.side * 0.01;
        if (score > bestScore) { bestScore = score; best = c; }
      }
      if (!best) return;
      best.use = 'unit';
      const { x, z, nx, nz } = best;
      plan.placed.push({ piece, x, y: 0, z, yaw: yawOf(nx, nz), room });
      const h = DEPTH[piece] / 2;
      const mx = x + nx * h; const mz = z + nz * h;
      const hx = nx ? h : 0.98; const hz = nz ? h : 0.98;
      stood.push({ minX: mx - hx, maxX: mx + hx, minZ: mz - hz, maxZ: mz + hz });
    });
    plan.solids.push(...stood);

    // ── What stands in the middle, turned whichever way leaves a way round it. ──
    const long = w >= d;
    const spots: [piece: string, x: number, z: number][] = r.kind === 'command' ? [['C_Holo', cx, cz]]
      : r.kind === 'greenhouse' ? [-1, 1].map((s) => ['C_Bed', cx + (long ? s * 1.35 : 0), cz + (long ? 0 : s * 1.35)])
      : r.kind === 'lab' ? [['C_Island', cx, cz]]
      : r.kind === 'security' ? [['C_Turret', cx, cz]]
      : r.kind === 'habitat' && Math.min(w, d) >= 6 ? [['C_Table', cx, cz]] : [];
    for (const [piece, x, z] of spots) {
      for (const turn of long ? [false, true] : [true, false]) {
        const [hx, hz] = CENTRE[piece];
        const [ex, ez] = turn ? [hz, hx] : [hx, hz];
        const round: Rect = { minX: x - ex - AISLE, maxX: x + ex + AISLE, minZ: z - ez - AISLE, maxZ: z + ez + AISLE };
        if (stood.some((o) => rectsOverlap(o, round))) continue;
        plan.placed.push({ piece, x, y: 0, z, yaw: turn ? Math.PI / 2 : 0, room });
        plan.solids.push({ minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez });
        break;
      }
    }

    // ── The shell. ──
    for (let z = r.minZ + 1; z < r.maxZ; z += CELL) for (let x = r.minX + 1; x < r.maxX; x += CELL) {
      plan.placed.push({ piece: 'Floor', x, y: 0, z, yaw: 0, room }, { piece: 'Ceiling', x, y: 0, z, yaw: long ? 0 : Math.PI / 2, room });
    }
    for (const c of mine) {
      const open = !c.shared && c.use === '';
      const piece = c.use === 'door' ? 'Door'
        : open && (r.kind === 'greenhouse' || c.count < 3 || c.index % 2 === (r.kind === 'security' ? 2 : 0)) ? 'Window'
        : open || (c.shared && c.use === '') ? 'WallB' : 'Wall';
      plan.placed.push({ piece, x: c.x, y: 0, z: c.z, yaw: yawOf(c.nx, c.nz), room });
    }
    for (const x of [r.minX, r.maxX]) for (const z of [r.minZ, r.maxZ]) {
      plan.placed.push({ piece: 'Post', x: x + (x === r.minX ? 0.05 : -0.05), y: 0, z: z + (z === r.minZ ? 0.05 : -0.05), yaw: 0, room });
    }
  });
  return plan;
}

/** STELAR's own station on each world: every room it has, round the command centre, north of its door at (x, z). */
export function stationRooms(x: number, z: number): Room[] {
  const at = (kind: RoomId, minX: number, maxX: number, minZ: number, maxZ: number): Room => ({ kind, minX: x + minX, maxX: x + maxX, minZ: z + minZ, maxZ: z + maxZ });
  return [
    at('airlock', -2, 2, -4, 0),
    at('command', -4, 4, -10, -4),
    at('greenhouse', -12, -4, -10, -4),
    at('security', 4, 10, -10, -4),
    at('corridor', -2, 0, -14, -10),
    at('habitat', -4, 4, -20, -14),
    at('lab', -10, -4, -20, -14),
    at('medbay', 4, 10, -18, -14),
  ];
}
