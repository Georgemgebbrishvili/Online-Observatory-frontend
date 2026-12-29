// What the crew's legs can do under a given gravity. How they move over the
// ground is a person's walk, jog and run on every world — the suit's boots
// hold, and the captured stride (gait-cycle) sets the feet — so the speeds
// are nearly the same everywhere; what gravity changes is everything off the
// ground and against it: how high a jump goes and how long it hangs, how
// hard a landing is, how quickly the boots can push off, brake and turn.
//
// The legs push about 2.4 g of the body's own weight through a fixed depth,
// so a jump's take-off speed is √(2·(F/m − g)·d): the Moon hangs, Mars hops,
// Proxima b barely leaves the ground. Landing is the same push run
// backwards, which sets the soft / roll / hard thresholds.
//
// On a light world the legs feel a gravity eased a third of the way
// (geometrically) toward Earth's. Felt, the Moon is ≈ 3 m/s² and Mars ≈ 5: a
// jump that still hangs over a second, but a game's. `g` is the gravity the
// crew moves under; `worldG` is the world's own, for the HUD and for
// everything that is not the crew.

export const EARTH_G = 9.81;
export const LUNAR_G = 1.62;
export const MARS_G = 3.72;
const BODY_KG = 80;
const EVA_KG = 77;
const SOFT_KG = 15;
/** Legs push this many Earth body-weights, through this much knee travel. */
const PUSH_G = 2.4;
const PUSH_DEPTH = { suited: 0.25, soft: 0.35 };
const LAND_SOFT = { suited: 0.3, soft: 0.45 };
const LAND_ROLL = { suited: 0.6, soft: 0.9 };
/** Lugged boots on regolith, and what planting a foot adds to plain friction. */
const BOOT_MU = 0.8;
const PLANT = 2.5;
/** The one design floor: a jump is never less than this high. */
export const JUMP_MIN_APEX = 0.15;
/** The body's paces, m/s; only a heavier world than Earth slows them. */
const WALK_V = 1.6;
const JOG_V = 2.9;
const RUN_V = 3.9;
const SPRINT_V = 6.4;
export const PIVOT_ANGLE = (135 * Math.PI) / 180;
/** What a running start adds to a jump's take-off, at most, m/s. */
const RUN_HOP_MAX = 0.4;

export interface GaitProfile {
  /** The gravity the crew moves and falls under (felt; see the header). */
  g: number;
  /** The world's true gravity. */
  worldG: number;
  suited: boolean;
  /** Weight relative to an Earth-bound body, suit included. */
  weight: number;
  walk: number;
  jog: number;
  run: number;
  sprint: number;
  crouch: number;
  /** Ground acceleration and braking the boots can give, m/s². */
  accel: number;
  brake: number;
  /** At a walk a foot can be put down wherever it is needed: starting and stopping there are this quick, m/s². */
  catchStep: number;
  /** Friction coefficient of the boots, and what the legs can add to it sideways, m/s². */
  grip: number;
  lateral: number;
  /** Steering from arm swing and lean in the air, m/s². */
  air: number;
  /** Take-off speed of a standing jump, and what a running one adds per m/s of ground speed (capped). */
  hop: number;
  runHop: number;
  runHopMax: number;
  /** Touchdown speeds, m/s: up to soft is absorbed, up to roll is a roll, up to hard a stumble, past it a fall. */
  softLand: number;
  rollLand: number;
  hardLand: number;
  /** Facing turn rate standing, rad/s; its fall-off with speed is grip-limited in turnRate(). */
  turnStill: number;
  /** A standing turn step's length, s. */
  turnStep: number;
  kneeMax: number;
  /** Seconds a sprint lasts, and seconds to recover it; a stumble's length; getting up. */
  stamina: number;
  recover: number;
  stumble: number;
  getUp: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** The gravity the legs feel: a light world eased a third of the way (geometrically) toward Earth's. */
export function feltGravity(g: number): number {
  return g >= EARTH_G ? g : Math.pow(g, 0.65) * Math.pow(EARTH_G, 0.35);
}

export function gaitProfile(worldG: number, suited = true): GaitProfile {
  const g = feltGravity(worldG);
  const kg = BODY_KG + (suited ? EVA_KG : SOFT_KG);
  const weight = (g / EARTH_G) * (kg / BODY_KG);
  const s = Math.min(1, Math.pow(g / EARTH_G, -0.35));
  const push = PUSH_G * EARTH_G * (BODY_KG / kg);
  const up = Math.max(0, push - g);
  const hop = Math.max(Math.sqrt(2 * up * (suited ? PUSH_DEPTH.suited : PUSH_DEPTH.soft)), Math.sqrt(2 * g * JUMP_MIN_APEX));
  const absorb = Math.max(push - g, 0.2 * push);
  // Your own jump, running flat out, always lands soft: the legs that threw you catch you.
  const softLand = Math.max(Math.sqrt(2 * absorb * (suited ? LAND_SOFT.suited : LAND_SOFT.soft)), Math.sqrt(2 * g * 1.5 * JUMP_MIN_APEX), hop + RUN_HOP_MAX + 0.05);
  const rollLand = Math.max(Math.sqrt(2 * absorb * (suited ? LAND_ROLL.suited : LAND_ROLL.soft)), 1.5 * softLand);
  const sw = Math.sqrt(weight);
  const brake = BOOT_MU * g + PLANT;
  return {
    g, worldG, suited, weight,
    walk: WALK_V * s,
    jog: JOG_V * s,
    run: RUN_V * s,
    sprint: SPRINT_V * s,
    crouch: 1.2 * s,
    accel: Math.min(0.6 * push, 1.6 * BOOT_MU * g + PLANT),
    brake,
    catchStep: Math.min(0.75 * push, 2.4 * brake),
    grip: BOOT_MU,
    lateral: 7,
    air: Math.min(2.5, 0.9 * Math.sqrt(EARTH_G / g)),
    hop,
    runHop: 0.12,
    runHopMax: RUN_HOP_MAX,
    softLand, rollLand, hardLand: 2 * rollLand,
    turnStill: 9,
    turnStep: clamp(0.16 + 0.06 * sw, 0.16, 0.3),
    kneeMax: 2.3,
    stamina: 6 / sw,
    recover: 4 * sw,
    stumble: 0.6 * sw,
    getUp: sw,
  };
}

/** How fast the body may come round at ground speed v, rad/s: on its heel standing, a wide arc at a sprint. */
export function turnRate(p: GaitProfile, v: number): number {
  return Math.min(p.turnStill / (1 + v * 0.45), (p.grip * p.g + p.lateral) / Math.max(v, 0.1));
}

export type Landing = 'soft' | 'roll' | 'hard' | 'fall';

/** How long the legs take to soak up a soft touchdown at `impact` m/s, s:
 *  a step off a kerb is gone at once, a drop at the edge of soft takes most
 *  of half a second, and control comes back over it. */
export function landRecovery(p: GaitProfile, impact: number): number {
  return 0.08 + 0.3 * clamp(impact / p.softLand, 0, 1);
}

/** What a touchdown at `impact` m/s does to the crew on this world. */
export function classifyLanding(p: GaitProfile, impact: number): Landing {
  if (impact <= p.softLand) return 'soft';
  if (impact <= p.rollLand) return 'roll';
  if (impact <= p.hardLand) return 'hard';
  return 'fall';
}
