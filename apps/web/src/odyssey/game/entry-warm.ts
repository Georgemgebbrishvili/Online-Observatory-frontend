// What the flight opens with, fetched while the title is up: the ship itself
// and the planets' maps, so Free Fly has only the building left to do.

import { NASA_PLANET_TEXTURE_URL } from '@/odyssey/lib/solar-system/planet-texture-urls';
import { prefetchModels } from './models';

const MAPS = [
  '/odyssey/solar-system/planets/earth-night.jpg',
  ...Object.values(NASA_PLANET_TEXTURE_URL),
  '/odyssey/solar-system/planets/earth-clouds.jpg',
  '/odyssey/solar-system/planets/moon.jpg',
];

export async function warmEntry() {
  const link = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (link?.saveData || /2g/.test(link?.effectiveType ?? '')) return;
  prefetchModels([{ url: '/odyssey/explore/models/ship-stellar.glb', keepNodes: true, group: 'ship' }]);
  for (const url of MAPS) await fetch(url, { priority: 'low' } as RequestInit).then((r) => r.blob()).catch(() => undefined);
}
