// Where the boots go. Moving, they follow the captured stride (gait-cycle):
// a boot comes down heel first, stays where it landed while the body passes
// over it and rolls up onto its toes, and swings through to the next
// touchdown. The phase runs on the ground covered, so a boot that is down
// holds the ground at any speed and through any turn. Standing, the boots
// shuffle under the body a step at a time; in the air they tuck; down, they
// trail; carried by a script they follow the body.

import { LEG_M, makeGaitMix, type GaitMix } from '@/odyssey/lib/solar-system/gait-cycle';
import type { GaitProfile } from '@/odyssey/lib/solar-system/gait-profile';
import type { Vec3 } from '@/odyssey/lib/solar-system/suit-collision';

export interface Foot {
  side: number;
  /** The point under the ankle where a flat sole would be. */
  x: number; y: number; z: number;
  /** The boot's own pitch, rad: + on its toes, − on its heel. */
  pitch: number;
  planted: boolean;
  fromX: number; fromY: number; fromZ: number;
  toX: number; toZ: number;
}

export interface StepEvent { x: number; y: number; z: number; yaw: number; side: number; hard: number }

export type FootMode = 'stand' | 'gait' | 'air' | 'down' | 'carried';

export interface FeetContext {
  mode: FootMode;
  P: GaitProfile;
  yaw: number;
  speed: number;
  altitude: number;
  /** A standing turn under way: where it is turning to. */
  turnTo: number | null;
  heightAt: (x: number, z: number) => number;
}

export interface FeetRig {
  feet: [Foot, Foot];
  mix: GaitMix;
  /** 0…1 through the left boot's stride (the right is half a stride away). */
  phase: number;
  onStep: ((e: StepEvent) => void) | null;
  settle: (yaw: number) => void;
  /** The body left the ground: both boots come up. */
  liftAll: () => void;
  /** A standing turn begins: the inside boot moves first. */
  beginTurn: (dir: number) => void;
  /** Coming down: plant what is reaching, and report how hard. */
  land: (hard: number) => void;
  update: (dt: number, ctx: FeetContext) => void;
}

const HIP_W = 0.1;
/** Ankle to the sole, and from under the ankle to the ball of the foot and to the heel, m. */
export const SOLE = 0.1;
const BALL = 0.13;
const HEEL = 0.07;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };

/** How far a pitched boot holds its ankle above flat: it stands on its ball or its heel. */
const rollLift = (pitch: number) => {
  const p = Math.abs(pitch);
  return Math.max(0, SOLE * Math.cos(p) + (pitch > 0 ? BALL : HEEL) * Math.sin(p) - SOLE);
};

/** How far it carries the ankle forward: over the ball as the heel comes up, back over the heel as the toes do. */
const rollOver = (pitch: number) => {
  const c = 1 - Math.cos(pitch); const s = Math.sin(pitch);
  return pitch > 0 ? BALL * c + SOLE * s : -HEEL * c + SOLE * s;
};

export function makeFeet(position: Vec3, velocity: Vec3): FeetRig {
  const foot = (side: number): Foot => ({ side, x: 0, y: 0, z: 0, pitch: 0, planted: true, fromX: 0, fromY: 0, fromZ: 0, toX: 0, toZ: 0 });
  const feet: [Foot, Foot] = [foot(-1), foot(1)];
  const mix = makeGaitMix();
  /** Where each boot touched down and the heading it did it on (`d` −1: not in the stride yet); and, swinging, how far off the stride it left the ground. */
  const down = [{ x: 0, z: 0, yaw: 0, d: 0 }, { x: 0, z: 0, yaw: 0, d: 0 }];
  const off = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
  let yawNow = 0;

  const lift = (f: Foot) => { if (!f.planted) return; f.planted = false; f.fromX = f.x; f.fromY = f.y; f.fromZ = f.z; };
  const plant = (f: Foot, y: number, hard: number) => {
    if (f.planted) return;
    f.planted = true; f.y = y;
    rig.onStep?.({ x: f.x, y, z: f.z, yaw: yawNow, side: f.side, hard });
  };
  const neutral = (f: Foot, yaw: number, x: number, z: number) => {
    f.toX = x + Math.cos(yaw) * f.side * HIP_W;
    f.toZ = z - Math.sin(yaw) * f.side * HIP_W;
  };
  let wasMode: FootMode = 'stand';

  /** Into the stride from wherever the boots are: the one further back is the one leaving the ground. */
  const beginGait = (yaw: number) => {
    const s = Math.sin(yaw); const c = Math.cos(yaw);
    const ahead = (f: Foot) => (f.x - position.x) * s + (f.z - position.z) * c;
    rig.phase = ahead(feet[1]) <= ahead(feet[0]) ? mix.duty : mix.duty + 0.5;
    for (let i = 0; i < 2; i++) { off[i].x = off[i].y = off[i].z = 0; down[i].d = -1; }
  };

  const rig: FeetRig = {
    feet, mix, phase: 0, onStep: null,
    settle(yaw) {
      yawNow = yaw;
      for (const f of feet) {
        neutral(f, yaw, position.x, position.z);
        f.x = f.toX; f.z = f.toZ; f.y = position.y; f.planted = true; f.pitch = 0;
        f.fromX = f.x; f.fromZ = f.z; f.fromY = f.y;
      }
      wasMode = 'stand';
    },
    liftAll() { for (const f of feet) lift(f); },
    beginTurn(dir) { if (feet[0].planted && feet[1].planted) lift(feet[dir > 0 ? 0 : 1]); },
    land(hard) { for (const f of feet) plant(f, f.y, hard); },
    update(dt, ctx) {
      yawNow = ctx.yaw;
      const { speed, heightAt } = ctx;
      const began = ctx.mode !== wasMode;
      wasMode = ctx.mode;
      if (ctx.mode === 'gait') {
        mix.set(speed);
        if (began) beginGait(ctx.yaw);
        rig.phase += (speed * dt) / mix.stride;
        rig.phase -= Math.floor(rig.phase);
        const sy = Math.sin(ctx.yaw); const cy = Math.cos(ctx.yaw);
        const k = mix.reach * LEG_M;
        for (let i = 0; i < 2; i++) {
          const f = feet[i]; const at = down[i]; const e = off[i];
          let p = rig.phase + (i === 0 ? 0.5 : 0);
          p -= Math.floor(p);
          const fz = mix.at('fz', p) * k;
          const fx = (mix.at('fx', p) * LEG_M + 0.035) * f.side;
          // Small strides barely leave the floor.
          const small = Math.min(1, mix.reach * 1.1);
          const pitch = mix.at('fp', p) * small;
          const bodyX = position.x + cy * fx + sy * fz;
          const bodyZ = position.z - sy * fx + cy * fz;
          const wasDown = f.planted;
          if (p < mix.duty) {
            if (!wasDown || at.d < 0) {
              // Touchdown, wherever the swing has brought it.
              if (at.d < 0) { e.x = f.x - bodyX; e.z = f.z - bodyZ; }
              else { f.x = bodyX; f.z = bodyZ; }
              at.yaw = ctx.yaw; at.d = 0;
              at.x = f.x - sy * rollOver(pitch); at.z = f.z - cy * rollOver(pitch);
              if (!wasDown) plant(f, heightAt(f.x, f.z), Math.min(1, 0.12 + (speed / ctx.P.run) * 0.5));
            }
            // The boot holds the ground; the ankle rolls over it.
            const roll = rollOver(pitch);
            f.x = at.x + Math.sin(at.yaw) * roll;
            f.z = at.z + Math.cos(at.yaw) * roll;
            f.y = heightAt(at.x, at.z) + rollLift(pitch);
            e.x = f.x - bodyX; e.z = f.z - bodyZ; e.y = f.y - (heightAt(f.x, f.z) + rollLift(pitch));
          } else {
            if (at.d < 0) { e.x = f.x - bodyX; e.z = f.z - bodyZ; e.y = 0; }
            at.d = 0;
            f.planted = false;
            const left = 1 - smooth((p - mix.duty) / (0.8 - 0.8 * mix.duty));
            f.x = bodyX + e.x * left; f.z = bodyZ + e.z * left;
            const up = Math.max(mix.at('fy', p) * LEG_M * small * (1 + 0.15 * Math.max(0, mix.reach - 1)), rollLift(pitch));
            f.y = heightAt(f.x, f.z) + up + e.y * left;
          }
          f.pitch = pitch;
        }
        return;
      }
      for (const f of feet) f.pitch *= Math.exp(-dt * 12);
      if (ctx.mode === 'carried') {
        for (const f of feet) {
          f.planted = false;
          neutral(f, ctx.yaw, position.x, position.z);
          const r = 1 - Math.exp(-dt * 12);
          f.x += (f.toX - f.x) * r; f.z += (f.toZ - f.z) * r;
          f.y = position.y;
        }
        return;
      }
      if (ctx.mode === 'down') {
        for (const f of feet) {
          neutral(f, ctx.yaw, position.x - Math.sin(ctx.yaw) * 0.55, position.z - Math.cos(ctx.yaw) * 0.55);
          const r = 1 - Math.exp(-dt * 8);
          f.x += (f.toX - f.x) * r; f.z += (f.toZ - f.z) * r;
          f.y = heightAt(f.x, f.z);
        }
        return;
      }
      if (ctx.mode === 'air') {
        for (const f of feet) {
          lift(f);
          // Off a run one leg leads and the other trails; a standing jump keeps them together.
          const split = f.side * Math.min(0.24, speed * 0.05);
          neutral(f, ctx.yaw, position.x + velocity.x * 0.05 + Math.sin(ctx.yaw) * split, position.z + velocity.z * 0.05 + Math.cos(ctx.yaw) * split);
          const r = 1 - Math.exp(-dt * 10);
          f.x += velocity.x * dt + (f.toX - f.x) * r; f.z += velocity.z * dt + (f.toZ - f.z) * r;
          f.y = position.y + Math.min(0.25, ctx.altitude * 0.4);
        }
        return;
      }
      // ── Standing, or turning on the spot a step at a time. ──
      const turning = ctx.turnTo !== null;
      const dur = turning ? ctx.P.turnStep : 0.3;
      for (let i = 0; i < 2; i++) {
        const b = feet[i];
        neutral(b, turning ? (ctx.turnTo as number) : ctx.yaw, position.x, position.z);
        if (b.planted) {
          b.y += (heightAt(b.x, b.z) - b.y) * (1 - Math.exp(-dt * 14));
          const far = Math.hypot(b.x - b.toX, b.z - b.toZ);
          if (far > (turning ? 0.1 : 0.16) && feet[1 - i].planted) lift(b);
          continue;
        }
        const moved = Math.hypot(b.toX - b.fromX, b.toZ - b.fromZ);
        const step = (moved / dur + 0.4) * dt;
        const dx = b.toX - b.x; const dz = b.toZ - b.z;
        const d = Math.hypot(dx, dz);
        if (d <= step) { b.x = b.toX; b.z = b.toZ; plant(b, heightAt(b.x, b.z), 0.08); }
        else {
          b.x += dx / d * step; b.z += dz / d * step;
          const p = moved > 1e-3 ? clamp(1 - d / moved, 0, 1) : 1;
          b.y = lerp(b.fromY, heightAt(b.x, b.z), p) + Math.sin(Math.PI * p) * 0.05;
        }
      }
    },
  };
  return rig;
}
