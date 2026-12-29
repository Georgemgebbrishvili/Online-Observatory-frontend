// Putting the body on top of the motion. The boots are wherever the
// locomotion planted them and the legs are solved onto them (two bones,
// knee and hip limited by the suit), so a planted boot cannot slide; the
// hips ride as high as the planted legs allow, drop on a landing and ease
// over a step. Walking and running, the hips, the trunk and the arms play
// the captured stride (gait-cycle) in time with those boots, and the body
// leans into its push and into a turn on top; the arms reach for a vault;
// the pack lags the bounce; the chest breathes with the effort. Sitting,
// rolling, vaulting and going down are poses blended in over all of that.
// In flight the body pitches into the travel and banks into the turn, the
// legs trail and the arms balance, sweeping back as it speeds up; standing,
// it breathes and sways, and the head turns a little after the camera.

import * as THREE from 'three';
import { LEG_M } from '@/odyssey/lib/solar-system/gait-cycle';
import { HELMET_C, HIP_H, HIP_X, SHIN, THIGH, type SuitRig } from '@/odyssey/lib/solar-system/moon-suit-mesh';
import { SOLE } from '@/odyssey/lib/solar-system/suit-feet';
import type { Locomotion } from '@/odyssey/lib/solar-system/suit-locomotion';

/** Blend weights, 0…1, eased by the owner so nothing snaps. */
export interface PoseBlend {
  crouch: number;
  work: number;
  climb: number;
  brake: number;
  look: number;
  fall: number;
  run: number;
  sprint: number;
  vault: number;
  seat: number;
  roll: number;
  tuck: number;
  /** Landing compression, a spring the owner integrates. */
  squat: number;
  /** Riding the jetpack: a lean into the thrust, legs trailing, arms out. */
  jet: number;
  /** In flight, clear of the ground: the flyer's pose. Its pitch into the travel and bank into the turn, rad; and its speed, 0…1. */
  fly: number;
  flyPitch: number;
  flyBank: number;
  flySpeed: number;
  /** Standing idle: breathing and a slow sway. */
  idle: number;
  /** The head after the chase camera's look: its weight, and the look relative to the body (yaw; pitch + up), rad. */
  gaze: number;
  gazeYaw: number;
  gazePitch: number;
  /** Seconds in the air this flight. */
  airT: number;
  clock: number;
  /** Helmet view: head follows the look; otherwise it idles. */
  lookYaw: number | null;
  lookPitch: number;
  breath: number;
  /** Visor up, 0…1. */
  visor: number;
}

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const hipAt = new THREE.Vector3();

/**
 * Two bones onto a point, in the hip's parent (pelvis) frame. Three's Euler
 * order is XYZ, so a leg point p is rotated Rx(α)·Rz(θ)·p: θ swings the leg
 * out, α swings it fore and aft, and the knee folds back by β.
 */
export function solveLeg(tx: number, ty: number, tz: number, kneeMax: number): { alpha: number; theta: number; beta: number } {
  const T = THIGH; const S = SHIN;
  const d = clamp(Math.hypot(tx, ty, tz), 0.25, T + S - 1e-3);
  const theta = clamp(Math.atan2(tx, -ty), -0.35, 0.35);
  const py = -Math.hypot(tx, ty) * (ty > 0 ? -1 : 1);
  const phi = Math.atan2(-tz, -py);
  const alpha = phi - Math.acos(clamp((T * T + d * d - S * S) / (2 * T * d), -1, 1));
  const cosGamma = clamp((T * T + S * S - d * d) / (2 * T * S), -1, 1);
  const beta = clamp(Math.PI - Math.acos(cosGamma), 0.02, kneeMax);
  return { alpha: clamp(alpha, -1.9, 0.9), theta, beta };
}

export interface SuitPoser {
  /** Legs onto the boots, hips as high as they allow — in the frame of the drawn (interpolated) suit. */
  legs: (b: PoseBlend) => void;
  /** Torso, arms, pack and head from the motion; call once per simulation step. */
  body: (dt: number, b: PoseBlend) => void;
  eyeLocal: THREE.Vector3;
}

export function makeSuitPoser(rig: SuitRig, loco: Locomotion): SuitPoser {
  const { group, body, pelvis, chest, pack, neck, visor, sides, shoulders, elbows, hands, hips, knees, ankles, toes } = rig;
  const ls = loco.state;
  const { strides } = loco;
  const arm = [0, 0]; const armVel = [0, 0];
  const bend = [0, 0];
  let packRot = 0; let packVel = 0; let lastBodyVy = 0; let lastBodyY = 0;
  let stumbleRoll = 1;
  const eyeLocal = new THREE.Vector3(0, HELMET_C, 0.08);

  const legs = (b: PoseBlend) => {
    const P = loco.profile;
    const cy = Math.cos(group.rotation.y); const sy = Math.sin(group.rotation.y);
    const local = (i: number, out: THREE.Vector3) => {
      const f = loco.feet[i];
      const dx = f.x - group.position.x; const dz = f.z - group.position.z;
      return out.set(dx * cy - dz * sy, f.y - group.position.y, dx * sy + dz * cy);
    };
    const reach = (THIGH + SHIN + SOLE) * 0.985;
    body.position.x = strides.mix.at('px', strides.phase) * LEG_M * ls.gaitK;
    // The captured hips, as long as the boots on the ground can be reached from there.
    let top = lerp(0, strides.mix.at('py', strides.phase) * LEG_M - LEG_M, ls.gaitK);
    for (let i = 0; i < 2; i++) {
      if (!loco.feet[i].planted && !ls.fallen) continue;
      local(i, v);
      const hd = Math.hypot(v.x - body.position.x - sides[i] * HIP_X, v.z);
      if (hd > reach * 0.9) continue;
      top = Math.min(top, v.y + Math.sqrt(reach * reach - hd * hd) - HIP_H);
    }
    // A step just taken: the hips are still catching up with the boots.
    const want = top - ls.stepUp * 0.7 - b.squat * 0.16 - b.crouch * 0.42 - b.work * 0.1 - b.fall * 0.5 - b.roll * 0.45 - b.vault * 0.22 - b.seat * 0.55;
    // A hover is never quite still: the pack breathes the body up and down.
    body.position.y = want + b.fly * (1 - b.flySpeed) * Math.sin(b.clock * 1.7) * 0.035;
    q.setFromEuler(e.set(pelvis.rotation.x, pelvis.rotation.y, pelvis.rotation.z)).invert();
    const kneeMax = P.kneeMax + b.crouch * 0.7 + b.fall * 0.8 + b.work * 0.3 + b.roll * 1.0 + b.seat * 0.9 + b.vault * 0.6;
    for (let i = 0; i < 2; i++) {
      local(i, v);
      v.y += SOLE;
      hipAt.set(sides[i] * HIP_X, 0, 0).applyEuler(e.set(pelvis.rotation.x, pelvis.rotation.y, pelvis.rotation.z));
      v.x -= body.position.x + hipAt.x; v.y -= body.position.y + HIP_H + hipAt.y; v.z -= hipAt.z;
      v.applyQuaternion(q);
      const sol = solveLeg(v.x, v.y, v.z, kneeMax);
      // Sitting and vaulting are poses, not places for the boots.
      // Under the jet the boots hang behind the thrust line, knees a little bent, one lower than the other.
      let hx = lerp(lerp(lerp(sol.alpha, -1.35, b.seat), -1.0 + (i === 0 ? -0.2 : 0.2), b.vault * Math.sin(ls.scriptK * Math.PI)), 0.32 + i * 0.12, b.jet);
      let kx = lerp(lerp(lerp(sol.beta, 1.5, b.seat), 1.6, b.vault * Math.sin(ls.scriptK * Math.PI)), 0.75 - i * 0.15, b.jet);
      // Flying, the legs hang loose and drift in a hover, and straighten out behind at speed.
      const drift = Math.sin(b.clock * 1.3 + i * 2.1) * 0.05 * (1 - b.flySpeed);
      hx = lerp(hx, lerp(0.1 + i * 0.22 + drift, 0.1 + i * 0.07, b.flySpeed), b.fly);
      kx = lerp(kx, lerp(0.75 - i * 0.25 - drift, 0.22 + i * 0.1, b.flySpeed), b.fly);
      hips[i].rotation.x = hx;
      hips[i].rotation.z = sol.theta * (1 - b.seat);
      knees[i].rotation.x = kx;
      const f = loco.feet[i];
      // Flat to the ground or rolled as the stride has it; hanging, the toes drop.
      const pitch = b.airT > 0 ? 0.3 * Math.min(1, b.airT * 3) : f.pitch - Math.atan(ls.grade) * 0.8;
      ankles[i].rotation.x = clamp(-(pelvis.rotation.x + hx + kx) + pitch, -0.9, 0.9) * (1 - b.seat);
      // Up on the ball of the foot, the toes stay flat and the boot bends.
      const want = f.planted ? clamp(f.pitch, 0, 0.75) : 0;
      bend[i] += (want - bend[i]) * (f.planted ? 1 : 0.18);
      toes[i].rotation.x = -bend[i];
    }
  };

  const body_ = (dt: number, b: PoseBlend) => {
    const airborne = ls.airborne;
    const { mix } = strides;
    const gk = ls.gaitK;
    /** The left side's phase (+X, index 1), which the hips and the trunk are captured against. */
    const p0 = strides.phase;
    const trunk = mix.at('lean', p0) * gk;
    if (ls.impact > 0.6 && ls.stumble > 0) stumbleRoll = Math.sign(loco.velocity.x * Math.cos(loco.yaw) - loco.velocity.z * Math.sin(loco.yaw) || 1);
    // ── Torso: into the push, into the turn, and over on a roll. ──
    const lean = clamp(ls.lean, -0.5, 0.9);
    // A runner carries the body a little ahead of the feet, a sprinter more so;
    // a walker stands tall; the jet tips the whole body into its thrust.
    pelvis.rotation.x = lean * 0.55 + b.squat * 0.25 + b.crouch * 0.22 + b.fall * 1.05 + b.roll * 1.3 + b.vault * 0.5 + trunk * 0.4 + b.sprint * 0.06 - b.seat * 0.15
      + b.jet * 0.24 * (1 - b.fly) + b.fly * (0.08 + b.flyPitch) + b.idle * Math.sin(b.breath) * 0.008 + (ls.stumble > 0 ? -0.2 : 0);
    // Flat out, the chest lifts against the lean so the helmet looks where it is going.
    chest.rotation.x = lean * 0.35 + b.work * 0.2 + b.climb * 0.15 + b.roll * 0.5 + trunk * 0.6 + b.sprint * 0.06 + b.seat * 0.1 + b.jet * 0.1 - b.fly * b.flySpeed * 0.14
      + Math.sin(b.breath) * 0.006 * (1 + ls.effort);
    pelvis.rotation.y = mix.at('pyaw', p0) * gk;
    const gazeYaw = clamp(b.gazeYaw, -1.6, 1.6);
    chest.rotation.y = (mix.at('cyaw', p0) - mix.at('pyaw', p0)) * gk + b.look * Math.sin(b.clock * 0.3) * 0.08 + b.gaze * gazeYaw * 0.1;
    const flailRoll = ls.stumble > 0 ? Math.sin(ls.stumble * 22) * 0.16 * ls.stumble * stumbleRoll : 0;
    // The body banks into a turn with the sideways push.
    // Idle, the weight shifts slowly from boot to boot; in flight the body banks into the turn.
    pelvis.rotation.z = -clamp(ls.leanSide * 0.6, -0.32, 0.32) + mix.at('proll', p0) * 0.7 * gk + flailRoll + b.look * Math.sin(b.clock * 0.21) * 0.03
      + b.idle * Math.sin(b.clock * 0.55) * 0.014 + b.fly * b.flyBank;
    chest.rotation.z = (mix.at('croll', p0) - mix.at('proll', p0) * 0.7) * gk;
    chest.scale.y = 1 + Math.sin(b.breath) * (0.005 + ls.effort * 0.012);

    // ── Arms: the captured swing while moving, on springs; loose at the sides standing. ──
    const flail = airborne ? Math.sin(b.airT * 2.6) * 0.07 : 0;
    const catchArm = Math.max(ls.stumble > 0 ? ls.stumble : 0, b.fall);
    for (let i = 0; i < 2; i++) {
      const s = sides[i];
      const p = p0 + (i === 0 ? 0.5 : 0);
      // A sprinter pumps harder than a jogger.
      const swing = -mix.at('sf', p) * (1 + b.sprint * 0.35);
      let target = lerp(lerp(0.02, swing, gk), -0.95, b.work) * (1 - b.tuck) - b.brake * 0.12 + b.tuck * -0.45 + flail - catchArm * 0.9;
      // Reaching for the crate's top, then the controller of the rover; out for balance on the jet.
      target = lerp(target, -1.5, b.vault);
      target = lerp(target, -0.9, b.seat);
      target = lerp(target, -0.6, b.roll);
      target = lerp(target, -0.4 + Math.sin(b.clock * 2.2 + i * 1.7) * 0.06, b.jet);
      // Flying: out a little forward for balance in a hover, swept back along the body at speed.
      target = lerp(target, lerp(-0.32 + Math.sin(b.clock * 1.9 + i * 1.7) * 0.07, 0.6, b.flySpeed), b.fly);
      armVel[i] += ((target - arm[i]) * lerp(110, 1400, gk) - armVel[i] * lerp(15, 68, gk)) * dt;
      arm[i] += armVel[i] * dt;
      shoulders[i].rotation.x = arm[i];
      const out = lerp(0.1, clamp(mix.at('sa', p), 0, 0.3) + 0.08, gk) + b.tuck * 0.45 + catchArm * 0.7 + b.work * 0.08 + b.roll * 0.3 - b.seat * 0.1 + b.jet * 0.5 * (1 - b.fly)
        + b.fly * lerp(0.62, 0.24, b.flySpeed) + b.idle * Math.sin(b.breath) * 0.02;
      // Banking, the arm on the high side lifts and the low one tucks in.
      shoulders[i].rotation.z = s * out - b.fly * b.flyBank * 0.35;
      // The forearm crosses a little in front of the body as it comes through.
      shoulders[i].rotation.y = -s * clamp(mix.at('ei', p), -0.1, 0.4) * gk;
      elbows[i].rotation.x = -(lerp(0.2, mix.at('ef', p) * (1 - 0.14 * b.run), gk) + b.tuck * 0.2 + b.work * 0.75 - b.fall * 0.15 + b.seat * 0.9 + b.roll * 0.5 - b.vault * 0.1
        + b.jet * 0.3 * (1 - b.fly) + b.fly * lerp(0.45, 0.12, b.flySpeed));
      hands[i].rotation.x = -b.work * 0.3 + (b.work > 0.5 ? Math.sin(b.clock * 7 + i) * 0.08 * b.work : 0);
    }
    // ── The pack hangs off the shoulders and lags the bounce. ──
    const bodyWorldY = loco.position.y + body.position.y;
    const bodyVy = (bodyWorldY - lastBodyY) / dt;
    const bodyAy = clamp((bodyVy - lastBodyVy) / dt, -40, 40);
    lastBodyY = bodyWorldY; lastBodyVy = bodyVy;
    packVel += (-bodyAy * 0.004 - packRot * 85 - packVel * 11) * dt;
    packRot += packVel * dt;
    pack.rotation.x = packRot;
    // ── The head stays level; idle, the crew looks about; the visor hinges up indoors. ──
    if (b.lookYaw !== null) {
      neck.rotation.y = clamp(b.lookYaw, -1.1, 1.1);
      neck.rotation.x = clamp(-b.lookPitch, -0.7, 0.7);
      neck.rotation.z = 0;
    } else {
      // A little after the camera's look, as someone glances where the player is looking.
      // Moving, it stays on the way ahead over the turning shoulders, and looks into a bend.
      neck.rotation.y = b.look * Math.sin(b.clock * 0.42) * 0.6 - (pelvis.rotation.y + chest.rotation.y) * gk + clamp(ls.yawRate * 0.14, -0.4, 0.4) * gk + b.gaze * clamp(gazeYaw * 0.4, -0.6, 0.6);
      // A flyer holds the head up out of the lean, to see ahead.
      neck.rotation.x = -(pelvis.rotation.x + chest.rotation.x) * lerp(lerp(0.55, 0.85, gk), 0.85, b.fly) + (airborne ? -0.1 : 0.04) + b.work * 0.35
        - b.gaze * clamp(b.gazePitch, -0.5, 0.5) * 0.35;
      neck.rotation.z = -(pelvis.rotation.z + chest.rotation.z) * 0.7;
    }
    visor.rotation.x = -1.35 * b.visor;
  };

  return { legs, body: body_, eyeLocal };
}
