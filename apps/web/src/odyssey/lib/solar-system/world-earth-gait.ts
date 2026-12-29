// How the pilot moves through Tbilisi: like a third-person game rather than
// a pressure suit. It is the same locomotion as every other world — a full
// g, no pressure in the suit — quicker off the mark and round a corner, and
// with a jump that clears a kerb with room.

import { EARTH_G, gaitProfile, type GaitProfile } from '@/odyssey/lib/solar-system/suit-locomotion';

export function earthGait(): GaitProfile {
  const base = gaitProfile(EARTH_G, false);
  return {
    ...base,
    accel: 14,
    brake: 12,
    hop: 3.0,
    turnStill: 12,
    turnStep: 0.16,
    air: 2.4,
    getUp: 0.7,
  };
}

/** The camera for it: low over the shoulder, quick to swing behind, a wider lens at a sprint. */
export const EARTH_CHASE = { height: 1.55, distance: 3.8, shoulder: 0.42, follow: 4.5, lead: 0.2, leadMax: 1.2, fovKick: 9, horizontal: 16, vertical: 9 };
