// The barred-spiral galaxy model: the star volumes are sampled from it, and the
// disks under them (public/explore/sky/*-disk.webp) were painted from it once
// (assets-src/galaxy/paint.ts).

/**
 * A galaxy's structure, in the terms astronomers describe one: how tightly the
 * arms wind, how many there are, how long the bar is, where the star-forming
 * ring sits. Both the painted disk texture and the 3D star volume are built
 * from the same model so the glow and the resolved stars trace the same arms —
 * drawn from two unrelated formulas, as they were, they cancelled into mush.
 */
export interface SpiralModel {
  /** Log-spiral pitch angle. The Milky Way winds at ~14°, Andromeda's Sb disk
   *  at ~8.5° — that difference, plus M31's much higher inclination, is most
   *  of why the two read as different galaxies and not the same one twice. */
  pitchDeg: number;
  arms: number;
  /** Relative surface brightness per arm. The Milky Way has two major arms
   *  (Perseus, Scutum–Centaurus) and two minor ones between them. */
  armWeight: number[];
  /** Central bar half-length as a fraction of the disk radius, and its angle. */
  barFraction: number;
  barAngleDeg: number;
  /** Bulge radius as a fraction of the disk radius. */
  bulge: number;
  /** Fraction of stars belonging to the bulge rather than the disk. */
  bulgeShare: number;
  /** Star-forming annulus radius (Andromeda's 10 kpc "ring of fire"). */
  ringAt?: number;
  hiiChance: number;
}

/** Milky Way: SBbc, four arms off a bar inclined ~27° to the Sun–centre line. */
export const MILKY_WAY_MODEL: SpiralModel = {
  pitchDeg: 14,
  arms: 4,
  // Perseus and Scutum–Centaurus carry most of the light; Sagittarius–Carina
  // and Norma are the minor pair between them.
  armWeight: [1, 0.35, 1, 0.35],
  barFraction: 0.2,
  barAngleDeg: 27,
  bulge: 0.13,
  bulgeShare: 0.16,
  hiiChance: 0.05,
};

/** Andromeda: Sb, tightly wound, big bulge, and the 10 kpc star-forming ring
 *  that dominates every infrared image of it. */
export const ANDROMEDA_MODEL: SpiralModel = {
  pitchDeg: 8.5,
  arms: 2,
  armWeight: [1, 0.9],
  barFraction: 0.05,
  barAngleDeg: 0,
  bulge: 0.19,
  bulgeShare: 0.24,
  ringAt: 0.64,
  hiiChance: 0.06,
};

/** Ridge longitude of arm `i` at radius `r`: the log spiral θ = θ₀ + ln(r/r₀)·cot(p). */
export function armLongitude(m: SpiralModel, arm: number, r: number, R: number): number {
  const cot = 1 / Math.tan((m.pitchDeg * Math.PI) / 180);
  return (arm * Math.PI * 2) / m.arms + Math.log(Math.max(r, R * 0.06) / (R * 0.18)) * cot;
}

export function pickArm(m: SpiralModel): number {
  const total = m.armWeight.reduce((a, b) => a + b, 0);
  let roll = Math.random() * total;
  for (let i = 0; i < m.armWeight.length; i++) {
    roll -= m.armWeight[i];
    if (roll <= 0) return i;
  }
  return 0;
}

/** Sum of three uniforms — a cheap gaussian, mean 0, range ±1.5. */
export function gauss(): number {
  return Math.random() + Math.random() + Math.random() - 1.5;
}
