// How a person moves over ground, from the physics up — no meshes here.
//
// One state machine for the whole of being on foot: standing, starting,
// moving, stopping, planting a turn, jumping, falling, landing, vaulting,
// and the short scripted moves through a door or onto a seat. The body goes
// where it faces, as a person does: the stick turns it, quickly standing and
// in a wide arc at a sprint, and it slows into a hard turn and plants its
// feet to come about. What gravity decides — the jump, the hang, the grip,
// how hard a landing is — comes out of gait-profile.
//
// The feet follow a captured stride (suit-feet); the body slides along
// walls, steps over small rises and falls off big drops (suit-collision);
// root motion is a track it is carried along (suit-scripted). Flying is its
// own branch: the jetpack (suit-jetpack) says what it pushes and where the
// envelope lets the crew go, and this file carries the body along it, keeps
// it out of what it flies into and sets it down.

import { classifyLanding, gaitProfile, landRecovery, PIVOT_ANGLE, turnRate, type GaitProfile, type Landing } from '@/odyssey/lib/solar-system/gait-profile';
import { makeFeet, type FeetRig, type Foot, type FootMode, type StepEvent } from '@/odyssey/lib/solar-system/suit-feet';
import { slideColliders, slopeAt, stepGround, vaultProbe, SLOPE_LIMIT, SUIT_RADIUS, VAULT_MAX, type Collider, type Vec3 } from '@/odyssey/lib/solar-system/suit-collision';
import { poseAt, vaultTrack, type Track, type TrackPose } from '@/odyssey/lib/solar-system/suit-scripted';
import { confineToDeck, makeJetpack, JET, OPEN_SKY, type FlightBody, type FlightControl, type FlightEnvelope, type Jetpack } from '@/odyssey/lib/solar-system/suit-jetpack';

export {
  JET, OPEN_SKY, confineToDeck, flightEnvelope, flightTuning, jetThrust, makeJetpack,
  type FlightEnvelope, type FlightTuning, type Jetpack, type JetState,
} from '@/odyssey/lib/solar-system/suit-jetpack';
export { gaitProfile, EARTH_G, LUNAR_G, MARS_G, JUMP_MIN_APEX, classifyLanding, landRecovery, turnRate, type GaitProfile, type Landing } from '@/odyssey/lib/solar-system/gait-profile';
export type { Collider, Vec3 } from '@/odyssey/lib/solar-system/suit-collision';
export type { Foot, StepEvent } from '@/odyssey/lib/solar-system/suit-feet';
export type { Track } from '@/odyssey/lib/solar-system/suit-scripted';

export interface WalkInput {
  /** World-space move intent, already camera-relative, |v| ≤ 1; its magnitude picks the gait. */
  moveX: number;
  moveZ: number;
  /** Edge-triggered: a jump was asked for this step. */
  jump: boolean;
  /** Held: run rather than jog; sprint (drains stamina); walk (a slow gait on purpose). */
  run: boolean;
  sprint?: boolean;
  walk?: boolean;
  crouch: boolean;
  /** Using a tool at a work site. */
  work: boolean;
  /** Held: the jetpack — the jump key kept down, or its own key. It burns only while held: in flight, climb. */
  jet?: boolean;
  /** Held, in flight: the pack out, whatever else is held. */
  descend?: boolean;
}

export type Mode =
  | 'idle' | 'start' | 'move' | 'stop' | 'pivot' | 'jump' | 'fall' | 'land' | 'vault' | 'fly'
  | 'enterDoor' | 'exitDoor' | 'enterVehicle' | 'seated' | 'exitVehicle' | 'bail';
export type Gait = 'stand' | 'walk' | 'jog' | 'run' | 'sprint' | 'air' | 'fallen';

export interface LocoState {
  mode: Mode;
  gait: Gait;
  grounded: boolean;
  airborne: boolean;
  speed: number;
  /** 0 standing … 1 flat-out sprint. */
  speedFrac: number;
  altitude: number;
  /** Set for one step on a landing that compresses the legs hard. */
  landed: boolean;
  /** The last touchdown's vertical speed, m/s, and what it did (for one step). */
  impact: number;
  landing: Landing | '';
  /** Seconds since the last landing. */
  landT: number;
  crouched: boolean;
  sprinting: boolean;
  /** 0…1 left in the legs for a sprint. */
  stamina: number;
  stumble: number;
  fallen: boolean;
  getUp: number;
  grade: number;
  sliding: boolean;
  lean: number;
  leanSide: number;
  /** Stride length, m, and strides a second. */
  stride: number;
  cadence: number;
  /** 0…1 into the captured stride, eased; and 0 walking … 1 running. */
  gaitK: number;
  runK: number;
  /** The facing's own turn rate, rad/s. */
  yawRate: number;
  effort: number;
  turning: boolean;
  jumping: boolean;
  /** The body has just stepped up (+) or down (−) this much and the hips are catching up, m. */
  stepUp: number;
  /** 0…1 through a scripted track. */
  scriptK: number;
  /** The jetpack: 0…1 in the tank (always full), lit this step, and its eased throttle for the flame and the roar. */
  jetFuel: number;
  jetting: boolean;
  jetK: number;
  /** Lit this step and not the last. */
  jetIgnited: boolean;
  /** In flight on the pack. */
  flying: boolean;
  /** In flight: the body's pitch into the travel (+ forward) and its bank into a turn (+ rolls the head toward local −x), rad. */
  flyPitch: number;
  flyBank: number;
  /** In flight: horizontal speed as a fraction of the boost, 0…1. */
  flySpeed: number;
}

export interface Locomotion {
  profile: GaitProfile;
  /** The pack on the back: its tank and thrust (suit-jetpack). */
  jet: Jetpack;
  position: Vec3;
  velocity: Vec3;
  yaw: number;
  feet: [Foot, Foot];
  /** The stride under way: its phase and its mix (suit-feet). */
  strides: FeetRig;
  state: LocoState;
  onStep: ((e: StepEvent) => void) | null;
  /** A roof over the body, or null in the open. */
  ceilingAt: ((x: number, z: number) => number | null) | null;
  /** Where the pack may take the crew (suit-jetpack's flightEnvelope). */
  envelope: FlightEnvelope;
  setProfile: (p: GaitProfile) => void;
  settleFeet: () => void;
  /** Carry the body along a track, then be in `then`. */
  script: (track: Track, then: Mode) => void;
  /** Drop out of a script or the seat into physics with this velocity. */
  release: (vx: number, vy: number, vz: number, mode?: Mode) => void;
  /** authority: 0 scripted (no control) … 1 full. */
  update: (dt: number, input: WalkInput, heightAt: (x: number, z: number) => number, colliders: Collider[], walkRadius: number, authority?: number) => void;
}

const COYOTE = 0.12;
const JUMP_BUFFER = 0.2;
/** How quickly the body tries to close the gap to the wanted velocity, s. */
const TAU = 0.09;
const HEAD = 1.9;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const smooth = (t: number) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };

export function makeLocomotion(position: Vec3, velocity: Vec3, initial: GaitProfile): Locomotion {
  let P = initial;
  const feet = makeFeet(position, velocity);
  const state: LocoState = {
    mode: 'idle', gait: 'stand', grounded: true, airborne: false, speed: 0, speedFrac: 0, altitude: 0, landed: false, impact: 0, landing: '', landT: 9,
    crouched: false, sprinting: false, stamina: 1, stumble: 0, fallen: false, getUp: 0, grade: 0, sliding: false, lean: 0, leanSide: 0,
    stride: 0, cadence: 0, gaitK: 0, runK: 0, yawRate: 0, effort: 0, turning: false, jumping: false, stepUp: 0, scriptK: 0,
    jetFuel: 1, jetting: false, jetK: 0, jetIgnited: false, flying: false, flyPitch: 0, flyBank: 0, flySpeed: 0,
  };
  const jet = makeJetpack(initial.g);
  /** The pack's readouts onto the state, after each step of it. */
  const syncJet = () => {
    state.jetFuel = jet.state.fuel; state.jetting = jet.state.jetting; state.jetK = jet.state.throttle; state.jetIgnited = jet.state.ignited;
    state.flying = jet.state.flying;
  };
  const flightIn: FlightControl = { moveX: 0, moveZ: 0, climb: false, descend: false, boost: false };
  const push = { x: 0, y: 0, z: 0 };
  const flyBody: FlightBody = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  let coyote = 0;
  let jumpBuffer = 0;
  let fallenT = 0;
  let turnT = 0; let turnFrom = 0; let turnTo = 0;
  let pivotT = 0; let pivotYaw = 0;
  let track: Track | null = null; let trackT = 0; let then: Mode = 'idle';
  const pose: TrackPose = { x: 0, y: 0, z: 0, yaw: 0, k: 0, leg: 0, legK: 0 };
  let yawVel = 0;
  let lastSpeed = 0;
  let winded = false;
  let lastLanding: Landing = 'soft';
  /** How long this landing takes to soak up, s. */
  let recoverFor = 0.25;

  feet.onStep = (e) => loco.onStep?.(e);

  const fall = () => {
    state.fallen = true; state.gait = 'fallen'; state.getUp = 0; fallenT = 0;
    velocity.x *= 0.5; velocity.z *= 0.5;
    feet.liftAll();
  };

  const loco: Locomotion = {
    profile: P, jet, position, velocity, yaw: 0, feet: feet.feet, strides: feet, state, onStep: null, ceilingAt: null, envelope: OPEN_SKY,
    setProfile(p) { P = p; loco.profile = p; jet.setGravity(p.g); },
    settleFeet() {
      feet.settle(loco.yaw);
      turnT = 0;
      if (state.mode !== 'seated' && !track) state.mode = 'idle';
    },
    script(t, next) { jet.land(); track = t; trackT = 0; then = next; state.mode = t.kind; state.jumping = false; feet.liftAll(); },
    release(vx, vy, vz, mode = 'fall') {
      track = null;
      velocity.x = vx; velocity.y = vy; velocity.z = vz;
      state.mode = mode;
      feet.liftAll();
    },
    update(dt, input, heightAt, colliders, walkRadius, authority = 1) {
      const g = P.g;
      state.landed = false;
      state.impact = 0;
      state.landing = '';
      state.landT += dt;
      state.stumble = Math.max(0, state.stumble - dt);
      state.stepUp *= Math.exp(-dt * 12);
      if (state.getUp > 0) {
        state.getUp = Math.max(0, state.getUp - dt);
        if (state.getUp === 0) { state.fallen = false; state.mode = 'idle'; loco.settleFeet(); }
      }

      // ── Carried along a track, or sitting: no physics, and the pack is out. ──
      if (track || state.mode === 'seated') { if (jet.state.flying) jet.land(); jet.hold(dt, false, true); syncJet(); }
      if (track) {
        trackT += dt;
        poseAt(track, trackT, pose);
        velocity.x = (pose.x - position.x) / dt; velocity.y = (pose.y - position.y) / dt; velocity.z = (pose.z - position.z) / dt;
        position.x = pose.x; position.y = pose.y; position.z = pose.z;
        loco.yaw = pose.yaw;
        state.scriptK = pose.k;
        state.speed = Math.hypot(velocity.x, velocity.z);
        state.airborne = false; state.grounded = true; state.altitude = 0;
        feet.update(dt, { mode: 'carried', P, yaw: loco.yaw, speed: 0, altitude: 0, turnTo: null, heightAt });
        if (trackT >= track.duration) {
          track = null;
          state.mode = then;
          if (then === 'seated') velocity.x = velocity.y = velocity.z = 0;
          else { velocity.y = 0; feet.settle(loco.yaw); }
        }
        return;
      }
      if (state.mode === 'seated') {
        velocity.x = velocity.y = velocity.z = 0;
        state.speed = 0; state.speedFrac = 0; state.grounded = true; state.airborne = false;
        feet.update(dt, { mode: 'carried', P, yaw: loco.yaw, speed: 0, altitude: 0, turnTo: null, heightAt });
        return;
      }

      // Still coming out of a landing: a roll, or legs soaking up a soft one
      // and giving control back as they straighten.
      const landing = state.mode === 'land' && state.landT < landFor();
      const rolling = landing && lastLanding === 'roll';
      const soaking = landing && lastLanding === 'soft';
      const auth = authority * (state.fallen ? 0 : state.stumble > 0 ? 0.25 : rolling ? 0.4 : soaking ? 0.35 + 0.65 * state.landT / recoverFor : 1);
      const wantX = input.moveX * auth; const wantZ = input.moveZ * auth;
      const want = Math.min(1, Math.hypot(wantX, wantZ));
      const dirX = want > 1e-6 ? wantX / want : 0; const dirZ = want > 1e-6 ? wantZ / want : 0;
      const ground = heightAt(position.x, position.z);
      const wasGrounded = position.y <= ground + 1e-3 && velocity.y <= 0;
      coyote = wasGrounded ? COYOTE : Math.max(0, coyote - dt);
      if (input.jump && authority > 0) {
        jumpBuffer = JUMP_BUFFER;
      } else {
        jumpBuffer = Math.max(0, jumpBuffer - dt);
      }
      if (state.fallen) {
        fallenT += dt;
        if (state.getUp === 0 && fallenT > 0.8 && authority > 0 && (Math.hypot(input.moveX, input.moveZ) > 0.3 || input.jump)) state.getUp = P.getUp;
      }

      // ── The jetpack. Held a fifth of a second, it lights — in the air, or
      // with the boots down, when it lifts the crew off — and from then on
      // the body is in flight until the boots are down: the pack burns while
      // the key is held and the crew falls when it is let go. ──
      if (!jet.state.flying) {
        const held = !!input.jet && authority > 0.5 && !state.fallen && state.stumble <= 0 && !(input.crouch && wasGrounded);
        if (jet.hold(dt, held, wasGrounded)) {
          if (position.y - ground < 0.05) { velocity.y = Math.max(velocity.y, JET.liftOff); position.y = Math.max(position.y, ground) + 0.01; }
          state.jumping = false;
          state.mode = 'fly';
          coyote = 0; jumpBuffer = 0;
          feet.liftAll();
        }
      }
      if (jet.state.flying) {
        flyStep(dt, input, heightAt, colliders, authority, wantX, wantZ);
        return;
      }
      state.flyPitch *= Math.exp(-dt * 6); state.flyBank *= Math.exp(-dt * 6); state.flySpeed = 0;

      // ── The ground: its slope, and the grade a stride ahead. ──
      const { sx, sz, steep } = slopeAt(heightAt, position.x, position.z);
      if (want > 0.05 && wasGrounded) state.grade += ((heightAt(position.x + dirX * 0.9, position.z + dirZ * 0.9) - ground) / 0.9 - state.grade) * (1 - Math.exp(-dt * 6));
      else state.grade += (0 - state.grade) * (1 - Math.exp(-dt * 4));
      const crouched = input.crouch && wasGrounded && state.stumble <= 0 && !state.fallen;
      state.crouched = crouched;

      // ── The gait the stick asks for. ──
      // Winded legs want a third of their wind back before they will sprint again.
      if (state.stamina <= 0.02) winded = true; else if (state.stamina >= 0.35) winded = false;
      const sprinting = !!input.sprint && want > 0.3 && !winded && !crouched;
      state.stamina = clamp(state.stamina + (sprinting ? -dt / P.stamina : dt / P.recover), 0, 1);
      state.sprinting = sprinting;
      const hill = clamp(1 - state.grade * 0.9, 0.35, 1.15);
      const gaitTop = crouched ? P.crouch : sprinting ? P.sprint : input.walk || want < 0.35 ? P.walk : input.run || want > 0.8 ? P.run : P.jog;
      const top = gaitTop * hill;
      const mag = want < 0.35 ? want / 0.35 : 1;
      const speed0 = Math.hypot(velocity.x, velocity.z);

      // ── Traction. ──
      let effort = 0;
      let leanWant = 0; let leanSide = 0;
      let launched = false;
      let turned = false;
      if (wasGrounded && !state.fallen) {
        state.sliding = steep > SLOPE_LIMIT;
        const control = state.sliding ? 0.3 : 1;
        // At a walk a foot goes down where it is needed: quick off the mark.
        // Letting go of the stick is a stop, planted step by step at any speed.
        const slow = speed0 < P.walk * 1.2;
        const accel = slow ? Math.max(P.accel, P.catchStep) : P.accel;
        const brake = slow || want < 0.05 ? Math.max(P.brake, P.catchStep) : P.brake;
        const v0x = velocity.x; const v0z = velocity.z;
        if (state.mode === 'pivot') {
          // A plant: the body stops hard and comes round to face the new way.
          pivotT += dt;
          const dur = P.turnStep * 1.5;
          const keep = Math.max(0, 1 - (P.brake * 2 * dt) / Math.max(1e-3, speed0));
          velocity.x *= keep; velocity.z *= keep;
          loco.yaw = wrap(pivotYaw - wrap(pivotYaw - loco.yaw) * (1 - smooth(pivotT / dur)));
          yawVel = 0;
          if (pivotT >= dur) state.mode = 'start';
          turned = true;
        } else {
          const off = want > 0.05 ? wrap(Math.atan2(dirX, dirZ) - loco.yaw) : 0;
          if (speed0 > 0.6 * P.jog && want > 0.3 && Math.abs(off) > PIVOT_ANGLE) {
            state.mode = 'pivot'; pivotT = 0; pivotYaw = Math.atan2(dirX, dirZ);
          }
          // The body turns, and takes its way with it: a person does not slide round a corner.
          let hold = 1;
          if (speed0 > 0.4 && turnT <= 0) {
            const cap = turnRate(P, speed0) * control;
            yawVel += (clamp(off * 7, -cap, cap) - yawVel) * (1 - Math.exp(-dt * 13));
            const dy = yawVel * dt;
            loco.yaw = wrap(loco.yaw + dy);
            const c = Math.cos(dy); const sn = Math.sin(dy);
            const vx = velocity.x;
            velocity.x = vx * c + velocity.z * sn; velocity.z = velocity.z * c - vx * sn;
            turned = true;
            hold = 1 - 0.55 * Math.min(1, Math.abs(off) / 1.7);
          } else {
            yawVel = 0;
            // Standing, it faces the way first and then goes.
            hold = Math.max(0, Math.cos(Math.min(Math.PI / 2, Math.abs(off) * 1.4)));
          }
          const fx = Math.sin(loco.yaw); const fz = Math.cos(loco.yaw);
          const along = velocity.x * fx + velocity.z * fz;
          const across = velocity.x * fz - velocity.z * fx;
          const goal = want > 0.05 ? top * mag * hold : 0;
          const a = clamp((goal - along) / TAU, -brake * control, (want < 0.05 && along >= 0 ? 0 : accel) * control);
          const latCap = (P.grip * g + P.lateral) * control;
          const l = clamp(-across / TAU, -latCap, latCap);
          velocity.x += (fx * a + fz * l) * dt;
          velocity.z += (fz * a - fx * l) * dt;
          if (state.mode !== 'pivot' && !landing) {
            const rising = speed0 > lastSpeed;
            state.mode = want < 0.05 ? (speed0 > 0.15 ? 'stop' : 'idle') : speed0 < 0.4 * top && rising ? 'start' : 'move';
          }
        }
        // Gravity along a slope the boots cannot hold.
        if (state.sliding) { velocity.x -= g * sx * dt; velocity.z -= g * sz * dt; }
        const cx = (velocity.x - v0x) / dt; const cz = (velocity.z - v0z) / dt;
        const fx = Math.sin(loco.yaw); const fz = Math.cos(loco.yaw);
        // A push leans the body into it, as hard as it would on Earth: light worlds only slow it.
        leanWant = Math.atan2(cx * fx + cz * fz, 14);
        leanSide = Math.atan2(cx * fz - cz * fx, 14);
        effort = Math.min(1, Math.hypot(cx, cz) / accel * 0.4 + speed0 / P.sprint * 0.6);
      } else if (!state.fallen) {
        if (want > 0.05) {
          const dvx = dirX * top * mag - velocity.x; const dvz = dirZ * top * mag - velocity.z;
          const dv = Math.hypot(dvx, dvz);
          if (dv > 1e-6) { const step = Math.min(dv, P.air * dt); velocity.x += dvx / dv * step; velocity.z += dvz / dv * step; }
        }
        state.sliding = false;
        if (!state.jumping && state.mode !== 'fall' && position.y - ground > 0.35) { state.mode = 'fall'; feet.liftAll(); }
      } else {
        const sp = Math.hypot(velocity.x, velocity.z);
        const k = sp > 1e-6 ? Math.max(0, sp - P.grip * g * dt * 2) / sp : 0;
        velocity.x *= k; velocity.z *= k;
      }
      state.lean += (leanWant - state.lean) * (1 - Math.exp(-dt * 7));
      state.leanSide += (leanSide - state.leanSide) * (1 - Math.exp(-dt * 7));
      lastSpeed = speed0;

      // ── Take-off: a vault over what is in the way, or a jump. ──
      if ((wasGrounded || coyote > 0) && jumpBuffer > 0 && !crouched && state.stumble <= 0 && !state.fallen && authority > 0.5 && !state.jumping && state.mode !== 'pivot') {
        const over = want > 0.2 ? vaultProbe(position, dirX, dirZ, colliders, heightAt, P.suited ? VAULT_MAX.suited : VAULT_MAX.soft) : null;
        jumpBuffer = 0; coyote = 0;
        if (over) {
          loco.script(vaultTrack({ x: position.x, y: position.y, z: position.z, yaw: loco.yaw }, over.top, over.toX, over.toY, over.toZ, speed0, g < 5), 'move');
          effort = 1;
          finish(effort, ground, heightAt);
          return;
        }
        velocity.y = P.hop + Math.min(P.runHopMax, P.runHop * speed0);
        state.jumping = true;
        state.mode = 'jump';
        launched = true;
        effort = 1;
        feet.liftAll();
      }

      syncJet();

      // ── Integrate, and meet the world. ──
      const prevX = position.x; const prevZ = position.z;
      velocity.y -= g * dt;
      position.x += velocity.x * dt; position.z += velocity.z * dt; position.y += velocity.y * dt;
      // The walk fence. Someone set down outside it (off a flight) may walk
      // back in, but no further out.
      const rr = Math.hypot(position.x, position.z);
      if (rr > walkRadius) {
        const lim = Math.max(walkRadius, Math.hypot(prevX, prevZ));
        if (rr > lim) { position.x *= lim / rr; position.z *= lim / rr; velocity.x *= 0.2; velocity.z *= 0.2; }
      }
      const touched = slideColliders(position, velocity, colliders);
      const roof = loco.ceilingAt?.(position.x, position.z) ?? null;
      if (roof !== null && position.y + HEAD > roof) { position.y = roof - HEAD; if (velocity.y > 0) velocity.y = 0; }
      const g2 = heightAt(position.x, position.z);
      if (wasGrounded && !launched && !state.jumping) {
        const before = position.y;
        const contact = stepGround(position, velocity, prevX, prevZ, g2);
        if (contact === 'stepUp' || contact === 'stepDown') state.stepUp += position.y - before;
        else if (contact === 'ledge') { state.mode = 'fall'; feet.liftAll(); }
        else if (contact === 'blocked') position.y = heightAt(position.x, position.z);
        if ((contact === 'blocked' || touched) && want > 0.5 && gaitTop > P.walk && !crouched && state.stumble <= 0) {
          // Sprinting into a crate is a vault, not a wall.
          const over = vaultProbe(position, dirX, dirZ, colliders, heightAt, P.suited ? VAULT_MAX.suited : VAULT_MAX.soft);
          if (over) { loco.script(vaultTrack({ x: position.x, y: position.y, z: position.z, yaw: loco.yaw }, over.top, over.toX, over.toY, over.toZ, speed0, g < 5), 'move'); finish(1, g2, heightAt); return; }
        }
        if (contact !== 'ledge') velocity.y = 0;
      } else if (position.y <= g2 + 1e-3) {
        // ── Touching down. ──
        const impact = -velocity.y;
        if (!wasGrounded) {
          state.impact = impact;
          // Bailing out of a moving vehicle is never a soft landing.
          const bailed = state.mode === 'bail';
          const k0 = classifyLanding(P, impact);
          const kind: Landing = bailed && speed0 > P.run ? (k0 === 'fall' ? 'fall' : 'hard') : bailed && k0 === 'soft' ? 'roll' : k0;
          {
            state.landing = kind; lastLanding = kind; state.landT = 0;
            if (kind === 'soft') state.mode = state.jumping || state.mode === 'fall' ? 'land' : speed0 > 0.15 ? 'move' : 'idle';
            else if (kind === 'roll') {
              state.landed = true; state.mode = 'land';
              const fx = Math.sin(loco.yaw); const fz = Math.cos(loco.yaw);
              const keep = Math.min(speed0, P.jog) * 0.9;
              velocity.x = fx * keep; velocity.z = fz * keep;
            } else if (kind === 'hard') { state.landed = true; state.mode = 'land'; state.stumble = P.stumble; velocity.x *= 0.4; velocity.z *= 0.4; }
            else { state.landed = true; fall(); }
          }
          feet.land(Math.min(1, 0.5 + impact / (P.hardLand * 1.5)));
          if (kind === 'soft') recoverFor = landRecovery(P, impact);
        }
        position.y = g2; velocity.y = 0;
        state.jumping = false;
      }

      finish(effort, g2, heightAt);

      // ── Facing. ──
      state.turning = false;
      const speed = state.speed; const airborne = state.airborne;
      if (authority > 0 && !state.fallen && state.mode !== 'pivot' && !turned) {
        if (speed > 0.5) {
          turnT = 0;
          const d = wrap(Math.atan2(velocity.x, velocity.z) - loco.yaw);
          const cap = turnRate(P, speed) * 0.3 * dt;
          loco.yaw = wrap(loco.yaw + clamp(d * (1 - Math.exp(-dt * 14)), -cap, cap));
        } else if (turnT > 0) {
          turnT = Math.max(0, turnT - dt);
          loco.yaw = wrap(turnFrom + wrap(turnTo - turnFrom) * smooth(1 - turnT / P.turnStep));
          state.turning = true;
        } else if (want > 0.05 && !airborne) {
          const d = wrap(Math.atan2(wantX, wantZ) - loco.yaw);
          if (Math.abs(d) > 0.12) {
            turnFrom = loco.yaw; turnTo = wrap(loco.yaw + d); turnT = P.turnStep;
            state.turning = true;
            feet.beginTurn(d);
          }
        }
      }
      state.yawRate = turned ? yawVel : 0;
      const footMode: FootMode = state.fallen ? 'down' : airborne ? 'air' : speed > 0.3 && turnT <= 0 ? 'gait' : 'stand';
      feet.update(dt, { mode: footMode, P, yaw: loco.yaw, speed, altitude: state.altitude, turnTo: turnT > 0 ? turnTo : null, heightAt });
      const moving = footMode === 'gait';
      state.gaitK += ((moving ? 1 : 0) - state.gaitK) * (1 - Math.exp(-dt * (moving ? 9 : 7)));
      state.runK = feet.mix.run;
      state.stride = moving ? feet.mix.stride : 0;
      state.cadence = moving ? speed / feet.mix.stride : 0;
    },
  };
  /**
   * One step of flight, the pack lit or out: its push and gravity, the
   * envelope, walls low down, a roof only from below, and the ground — set
   * down on where it may be landed on, skimmed where it may not.
   */
  function flyStep(dt: number, input: WalkInput, heightAt: (x: number, z: number) => number, colliders: Collider[], authority: number, wantX: number, wantZ: number) {
    const g = P.g;
    const env = loco.envelope;
    const ground = heightAt(position.x, position.z);
    flightIn.moveX = wantX; flightIn.moveZ = wantZ;
    flightIn.climb = !!input.jet && authority > 0.5;
    flightIn.descend = !!input.descend && authority > 0.5;
    flightIn.boost = !!input.sprint || input.run;
    const body = flyBody;
    body.x = position.x; body.y = position.y; body.z = position.z; body.vx = velocity.x; body.vy = velocity.y; body.vz = velocity.z;
    jet.fly(dt, flightIn, body, ground, env, push);
    velocity.x += push.x * dt; velocity.z += push.z * dt; velocity.y += (push.y - g) * dt;
    const prevY = position.y;
    position.x += velocity.x * dt; position.z += velocity.z * dt; position.y += velocity.y * dt;
    confineToDeck(position, velocity, env, SUIT_RADIUS);
    const alt = position.y - heightAt(position.x, position.z);
    slideColliders(position, velocity, colliders, SUIT_RADIUS, Math.max(1e-3, alt), JET.wallTop);
    // A roof stops a climb only from beneath it: flying over a dome is not flying into it.
    const roof = loco.ceilingAt?.(position.x, position.z) ?? null;
    if (roof !== null && prevY + HEAD <= roof + 0.05 && position.y + HEAD > roof) { position.y = roof - HEAD; if (velocity.y > 0) velocity.y = 0; }
    const g2 = heightAt(position.x, position.z);
    let landed = false;
    if (position.y <= g2) {
      const r = Math.hypot(position.x, position.z);
      const impact = Math.max(0, -velocity.y);
      position.y = g2;
      if (velocity.y < 0) velocity.y = 0;
      if (!jet.state.jetting && r <= env.landRadius) {
        // ── Down, the pack out. The suit takes a fall off the pack on its
        // legs: a hard one shows, but never knocks the crew over. ──
        landed = true;
        jet.land();
        const kind: Landing = impact <= P.rollLand ? 'soft' : 'hard';
        state.impact = impact; state.landing = kind; lastLanding = kind; state.landT = 0;
        recoverFor = landRecovery(P, impact);
        if (kind === 'hard') { state.landed = true; velocity.x *= 0.5; velocity.z *= 0.5; }
        state.mode = 'land';
        state.jumping = false;
        feet.land(Math.min(1, 0.35 + impact * 0.25));
        // The legs take over from the pack at no more than a run.
        const sp = Math.hypot(velocity.x, velocity.z);
        if (sp > P.run) { velocity.x *= P.run / sp; velocity.z *= P.run / sp; }
      }
    }
    syncJet();
    if (!landed) state.mode = 'fly';
    // ── Facing: toward the stick, or the way the body is going; slower to come round on a heavy world. ──
    const hs = Math.hypot(velocity.x, velocity.z);
    const T = jet.tuning;
    if (authority > 0) {
      const wl = Math.hypot(wantX, wantZ);
      if (wl > 0.1 || hs > 2) {
        const want = wl > 0.1 ? Math.atan2(wantX, wantZ) : Math.atan2(velocity.x, velocity.z);
        const d = wrap(want - loco.yaw);
        const cap = (1.6 + T.accel * 0.08) * dt;
        loco.yaw = wrap(loco.yaw + clamp(d * (1 - Math.exp(-dt * 5)), -cap, cap));
      }
    }
    // ── Lean into the travel and bank into the turn, as a flyer does. ──
    const fx = Math.sin(loco.yaw); const fz = Math.cos(loco.yaw);
    const vf = velocity.x * fx + velocity.z * fz;
    const aF = push.x * fx + push.z * fz;
    const aL = push.x * fz - push.z * fx;
    // With the pack out the body comes upright to fall feet first and take the landing.
    const lean = jet.state.jetting ? 1 : 0.2;
    const pitch = clamp(0.06 + (0.8 * (vf / T.boost) + Math.atan2(aF, g + T.lift) * 0.7) * lean, -0.35, 1.05);
    const bank = clamp(-Math.atan2(aL, g + T.lift) * 1.5 * lean, -0.6, 0.6);
    const k = 1 - Math.exp(-dt * 4);
    state.flyPitch += (pitch - state.flyPitch) * k;
    state.flyBank += (bank - state.flyBank) * k;
    state.flySpeed = clamp(hs / T.boost, 0, 1);
    state.lean += (0 - state.lean) * k; state.leanSide += (0 - state.leanSide) * k;
    state.crouched = false; state.sprinting = false; state.sliding = false; state.turning = false;
    state.stamina = clamp(state.stamina + dt / P.recover, 0, 1);
    finish(landed ? 0.5 : 0.35 + 0.4 * jet.state.thrust, g2, heightAt);
    // Skimming the ground is still flying: the boots are down only once the pack has set them down.
    state.grounded = landed; state.airborne = !landed;
    feet.update(dt, { mode: landed ? 'stand' : 'air', P, yaw: loco.yaw, speed: state.speed, altitude: state.altitude, turnTo: null, heightAt });
    state.gaitK *= Math.exp(-dt * 7); state.yawRate = 0; yawVel = 0;
    lastSpeed = hs;
  }
  /** How long the last landing keeps the body in it, s. */
  function landFor() { return lastLanding === 'roll' ? 0.7 : lastLanding === 'soft' ? recoverFor : 0.25; }
  /** The readouts every path ends on. */
  function finish(effort: number, groundY: number, heightAt: (x: number, z: number) => number) {
    const speed = Math.hypot(velocity.x, velocity.z);
    const airborne = position.y > groundY + 0.02;
    state.airborne = airborne; state.grounded = !airborne;
    state.speed = speed;
    state.speedFrac = clamp(speed / P.sprint, 0, 1);
    state.altitude = position.y - heightAt(position.x, position.z);
    state.effort = effort;
    if (state.mode === 'land' && state.landT > landFor()) state.mode = speed > 0.15 ? 'move' : 'idle';
    state.gait = state.fallen ? 'fallen' : (airborne || jet.state.flying) ? 'air'
      : speed < 0.1 ? 'stand' : state.sprinting && speed > P.run ? 'sprint' : speed > (P.jog + P.run) / 2 ? 'run' : speed > (P.walk + P.jog) / 2 ? 'jog' : 'walk';
  }

  return loco;
}
