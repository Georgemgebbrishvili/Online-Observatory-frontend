// The captured walk, jog and run, mixed by speed into one body in motion.
// The stride lengthens with speed, so the phase follows the ground covered
// and never a clock: feet and floor agree at any pace. Past the captured run
// a sprint is the same stride opened out.

import { JOG, RUN, WALK, type Channel, type GaitClip } from '@/odyssey/lib/solar-system/gait-clips';

/** The rig's leg, hip to ankle, m (moon-suit-mesh THIGH + SHIN). */
export const LEG_M = 0.88;
/** Where each clip stands alone, m/s. */
const WALK_V = 1.6;
const JOG_V = 3;
const RUN_V = 4.4;
/** Speed, m/s, to stride, leg lengths. */
const STRIDE: readonly (readonly [number, number])[] = [[0, 0.7], [0.5, 1.15], [WALK_V, 2.0], [JOG_V, 2.7], [RUN_V, 3.15], [6.4, 3.75], [9, 4.2]];

const wrap01 = (p: number) => p - Math.floor(p);

/** A looped channel between its samples, smoothly. */
function sample(a: readonly number[], p: number): number {
  const n = a.length;
  const x = wrap01(p) * n;
  const i = Math.floor(x) % n;
  const t = x - Math.floor(x);
  const y0 = a[(i + n - 1) % n]; const y1 = a[i]; const y2 = a[(i + 1) % n]; const y3 = a[(i + 2) % n];
  return y1 + 0.5 * t * (y2 - y0 + t * (2 * y0 - 5 * y1 + 4 * y2 - y3 + t * (3 * (y1 - y2) + y3 - y0)));
}

/** Stride length at a speed, m. */
export function strideAt(speed: number): number {
  for (let i = 1; i < STRIDE.length; i++) {
    const [v1, s1] = STRIDE[i];
    if (speed <= v1 || i === STRIDE.length - 1) {
      const [v0, s0] = STRIDE[i - 1];
      return (s0 + (s1 - s0) * Math.min(1, (speed - v0) / (v1 - v0))) * LEG_M;
    }
  }
  return LEG_M;
}

export interface GaitMix {
  /** The stride, m, and the share of it a foot is down. */
  stride: number;
  duty: number;
  /** How far the feet reach against the clips' own reach. */
  reach: number;
  /** 0 walking … 1 running. */
  run: number;
  set: (speed: number) => void;
  /** A channel at this phase of its own side's stride. */
  at: (ch: Channel, p: number) => number;
}

export function makeGaitMix(): GaitMix {
  const clips: readonly GaitClip[] = [WALK, JOG, RUN];
  const w = [1, 0, 0];
  const mix: GaitMix = {
    stride: LEG_M, duty: WALK.duty, reach: 1, run: 0,
    set(speed) {
      const a = Math.min(1, Math.max(0, (speed - WALK_V) / (JOG_V - WALK_V)));
      const b = Math.min(1, Math.max(0, (speed - JOG_V) / (RUN_V - JOG_V)));
      w[0] = 1 - a; w[1] = a * (1 - b); w[2] = a * b;
      mix.run = a;
      mix.stride = strideAt(speed);
      let s = 0; let d = 0;
      for (let i = 0; i < 3; i++) { s += w[i] * clips[i].stride; d += w[i] * clips[i].duty; }
      mix.duty = d;
      mix.reach = mix.stride / (s * LEG_M);
    },
    at(ch, p) {
      let v = 0;
      for (let i = 0; i < 3; i++) if (w[i] > 0) v += w[i] * sample(clips[i].c[ch], p);
      return v;
    },
  };
  return mix;
}
