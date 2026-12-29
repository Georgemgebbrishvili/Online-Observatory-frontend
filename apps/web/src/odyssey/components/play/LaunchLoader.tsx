'use client';

import { useEffect, useState } from 'react';
import { CosmicSky } from '@/odyssey/components/solar-system/CosmicLoader';
import { Horizon } from './Horizon';

const TIP_MS = 3800;

/** The way up from the title: its horizon falls away under the climb while
 *  the flight is built, and the glass clears onto the ship. All of it moves
 *  by transform and opacity, so it keeps moving while the page is busy. */
export function LaunchLoader({ done, label, progress, tips }: { done: boolean; label: string; progress: number; tips: string[] }) {
  const [tip, setTip] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTip((i) => (i + 1) % tips.length), TIP_MS);
    return () => window.clearInterval(id);
  }, [tips.length]);
  return (
    <div className={done ? 'game-shell__loader game-launch is-done' : 'game-shell__loader game-launch'} role="status" aria-live="polite">
      <CosmicSky />
      <div className="game-launch__climb" aria-hidden><Horizon carryOn /></div>
      <div className="game-launch__copy">
        <p className="cosmic-loader__label">{label}</p>
        <span className="cosmic-loader__bar" data-determinate="" aria-hidden><i style={{ transform: `scaleX(${progress})` }} /></span>
        <p key={tip} className="cosmic-loader__tip">{tips[tip]}</p>
      </div>
    </div>
  );
}
