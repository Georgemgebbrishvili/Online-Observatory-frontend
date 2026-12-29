// What a surface has to have on disk before it can be built. The arrival
// flies for eleven seconds, and these come down during them, so the loading
// screen after it is a moment rather than a wait. Each file names the
// checklist line it sits behind, and how the scene itself acquires it —
// the key has to match, or the prefetch and the scene miss each other.

import type { PrefetchItem } from '@/odyssey/game/models';
import type { ShipKind } from '@/odyssey/lib/solar-system/ship-mesh';

/** The player's own ship comes down on every world, so its file rides the
 *  arrival too. The Endurance is a station-sized ring; its crew take the
 *  lander down instead. The urls
 *  are the ones moon-lander.ts acquires, with the node tree kept. */
const SHIP_MODELS: Record<ShipKind, string> = {
  kestrel: '/odyssey/explore/models/ship-stellar.glb',
  xfoil: '/odyssey/explore/models/ship-fighter.glb',
  cruiser: '/odyssey/explore/models/ship-cruiser.glb',
  endurance: '/odyssey/explore/models/lander.glb',
};
export const shipAssetFor = (kind: ShipKind): PrefetchItem | null => {
  const url = SHIP_MODELS[kind];
  return url ? { url, keepNodes: true, group: 'vehicle' } : null;
};

const STONE: PrefetchItem[] = ['rocks', 'outcrops'].map((f) => ({ url: `/odyssey/explore/models/${f}.glb`, keepNodes: true, group: 'habitat' }));
const SKIFF: PrefetchItem = { url: '/odyssey/explore/models/skiff.glb', keepNodes: true, group: 'vehicle' };
const MOON: PrefetchItem[] = [
  ...STONE,
  { url: '/odyssey/explore/models/station-moon.glb', keepNodes: true, group: 'habitat' },
  { url: '/odyssey/explore/models/base-kit.glb', keepNodes: true, group: 'habitat' },
  { url: '/odyssey/explore/models/rover.glb', keepNodes: true, group: 'vehicle' },
  { url: '/odyssey/explore/models/cosmonaut.glb', keepNodes: true, group: 'crew' },
  SKIFF,
];

/** The checklist, in the order the arrival reads it out. */
export const SURFACE_GROUPS = ['habitat', 'vehicle', 'crew'] as const;

const CREW: PrefetchItem = { url: '/odyssey/explore/models/cosmonaut.glb', keepNodes: true, group: 'crew' };
const station = (which: string): PrefetchItem => ({ url: `/odyssey/explore/models/station-${which}.glb`, keepNodes: true, group: 'habitat' });
const ROCKY = [...STONE, station('ground'), CREW, SKIFF];
const GIANT = [station('sky'), CREW, SKIFF];

/** Tbilisi is built out of code and its own data: it has no model files to wait for. */
export const SURFACE_ASSETS: Record<string, PrefetchItem[]> = {
  moon: MOON, mercury: ROCKY, venus: ROCKY, mars: ROCKY, proximaB: [...STONE, CREW, SKIFF],
  jupiter: GIANT, saturn: GIANT, uranus: GIANT, neptune: GIANT,
};

/** What `site` needs, plus the ship the crew are flying down in when the caller names it. */
export const assetsFor = (site: string, kind?: ShipKind): PrefetchItem[] => {
  const base = SURFACE_ASSETS[site] ?? [];
  const ship = kind ? shipAssetFor(kind) : null;
  if (!ship || base.some((a) => a.url === ship.url)) return base;
  return [...base, ship];
};
