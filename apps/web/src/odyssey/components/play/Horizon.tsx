'use client';

import { useState } from 'react';
import { CosmicSky } from '@/odyssey/components/solar-system/CosmicLoader';

/** How long ago the page first painted, ms: the horizon has been rising since then. */
const sincePaint = () => performance.now() - (performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0);

/** The front of the game's sky: a world far larger than the glass, the Sun
 *  just over its limb. The page paints it before any script, and the title and
 *  the launch each take it over: `carryOn` picks its motion up where the last
 *  one left it, so it never starts again. */
export function Horizon({ carryOn = false }: { carryOn?: boolean }) {
  const [since] = useState(() => (carryOn ? -Math.round(sincePaint()) : 0));
  return (
    <span className="game-menu__horizon" style={{ '--since': `${since}ms` } as React.CSSProperties} aria-hidden>
      <span className="game-menu__sunrise" />
      <span className="game-menu__planet">
        <i className="game-menu__map" />
        <i className="game-menu__lights" />
        <i className="game-menu__clouds" />
        <i className="game-menu__shade" />
      </span>
      <span className="game-menu__air" />
      <span className="game-menu__meteor" />
    </span>
  );
}

/** The title's sky with nothing on it: up while the game's code comes in. */
export function TitleSky({ carryOn }: { carryOn?: boolean }) {
  return <div className="game-menu game-title" aria-hidden><CosmicSky /><Horizon carryOn={carryOn} /></div>;
}
