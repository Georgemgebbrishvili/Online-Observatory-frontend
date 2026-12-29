// The keys of Jupiter: brass keys with sour faces and big lips, that want a
// kiss. They circle, one winds up (the lips pucker, it shakes), and lunges
// at where the crew are going. A sidestep beats a lunge; the wrist zapper
// breaks one, but it overheats, and a hit only stuns until the key is spent.
// Three waves, the last with the Master Key. Kissed out, the crew wake at
// the ship and the wave comes again. Win, and they are gone for the visit.
//
// The rules only: no scene, so they can be tested. `jupiter-keys` draws them.

export const HEARTS = 5;
export const WAVES = [
  { keys: 4, hp: 2, at: 1, boss: false },
  { keys: 6, hp: 3, at: 2, boss: false },
  { keys: 2, hp: 3, at: 2, boss: true },
] as const;
export const BOSS_HP = 10;
export const KISS_RANGE = 1;
export const SHOT_COST = 0.16;
export const SHOT_GAP = 0.26;
const FIRST_AFTER = 9;
const NEXT_AFTER = 6;
const WIND = 0.95;
const LUNGE = 0.85;
const LUNGE_SPEED = 12;
const CHASE_SPEED = 7.5;
const RECHARGE = 0.22;
/** Run dry, the zapper is locked out until it has cooled to here. */
const COOLED = 0.6;
const GRACE = 2.4;
const RANGE = 30;

export type KeyState = 'circle' | 'wind' | 'lunge' | 'dizzy' | 'gone';

export interface KeyFoe {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  hp: number;
  hpMax: number;
  boss: boolean;
  state: KeyState;
  /** Seconds in this state. */
  t: number;
  /** Seconds before it may wind up again. */
  rest: number;
  phase: number;
}

export interface KeysTelemetry {
  state: 'quiet' | 'fight' | 'clear';
  /** 1…3. */
  wave: number;
  left: number;
  hearts: number;
  /** The zapper, 0…1, and whether it is locked out. */
  charge: number;
  hot: boolean;
  /** The Master Key's strength, 0…1, or −1 without one. */
  boss: number;
  /** Counts up with every kiss, so the glass can flash. */
  kisses: number;
}

export type KeyEvent =
  | { kind: 'wave'; wave: number }
  | { kind: 'wind' | 'hit' | 'break'; key: KeyFoe }
  | { kind: 'kiss'; key: KeyFoe; dx: number; dz: number }
  | { kind: 'kissedOut' | 'waveDone' | 'won' };

export interface Target { x: number; y: number; z: number; vx: number; vz: number; /** Out of reach: indoors, or in the skiff. */ safe: boolean }
export interface Aim { x: number; y: number; z: number; dx: number; dy: number; dz: number; /** Extra degrees of help, for a thumb or a stick. */ help: number }

export interface KeyBrain {
  keys: KeyFoe[];
  telemetry: KeysTelemetry;
  update: (dt: number, who: Target) => KeyEvent[];
  /** The key a shot along the view would hit. */
  pick: (aim: Aim) => KeyFoe | null;
  /** Fire along the view. The key hit, null for a miss, or false when the zapper would not fire. */
  shoot: (aim: Aim) => { key: KeyFoe | null; events: KeyEvent[] } | false;
  /** A moment's peace: coming out of a door, back from a pause in the fight. */
  grace: () => void;
}

export function makeKeyBrain(rnd: () => number = Math.random): KeyBrain {
  const keys: KeyFoe[] = [];
  const tel: KeysTelemetry = { state: 'quiet', wave: 0, left: 0, hearts: HEARTS, charge: 1, hot: false, boss: -1, kisses: 0 };
  let wait = FIRST_AFTER;
  let next = 0;
  let safeFor = 0;
  let gap = 0;
  let cool = 0;

  const set = (k: KeyFoe, s: KeyState) => { k.state = s; k.t = 0; };
  const count = () => {
    const live = keys.filter((k) => k.state !== 'gone');
    tel.left = live.length;
    const boss = live.find((k) => k.boss);
    tel.boss = boss ? boss.hp / boss.hpMax : -1;
  };
  const spawn = (who: Target) => {
    const w = WAVES[next];
    keys.length = 0;
    const n = w.keys + (w.boss ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const boss = w.boss && i === 0;
      const a = (i / n) * Math.PI * 2 + rnd() * 0.5;
      const hp = boss ? BOSS_HP : w.hp;
      keys.push({
        x: who.x + Math.cos(a) * 26, y: who.y + 9 + rnd() * 5, z: who.z + Math.sin(a) * 26, vx: 0, vy: 0, vz: 0,
        hp, hpMax: hp, boss, state: 'circle', t: 0, rest: 2.5 + rnd() * 2.5, phase: a,
      });
    }
    tel.wave = next + 1;
    tel.state = 'fight';
    count();
  };

  const pick = (aim: Aim): KeyFoe | null => {
    let best: KeyFoe | null = null; let bestD = RANGE;
    const yaw = Math.atan2(aim.dx, aim.dz); const pitch = Math.asin(Math.max(-1, Math.min(1, aim.dy)));
    for (const k of keys) {
      if (k.state === 'gone') continue;
      const x = k.x - aim.x; const y = k.y - aim.y; const z = k.z - aim.z;
      const d = Math.hypot(x, y, z);
      if (d > bestD || d < 0.01) continue;
      const size = Math.atan((k.boss ? 1.6 : 0.8) / d);
      let side = Math.atan2(x, z) - yaw; side = Math.abs(Math.atan2(Math.sin(side), Math.cos(side))) * Math.cos(pitch);
      const up = Math.abs(Math.asin(y / d) - pitch);
      const help = (aim.help * Math.PI) / 180;
      // Up and down is forgiven far more than left and right: the camera sits above the crew.
      if (side < size + help && up < size + help + 0.28) { best = k; bestD = d; }
    }
    return best;
  };

  return {
    keys, telemetry: tel, pick,
    update(dt, who) {
      const out: KeyEvent[] = [];
      gap = Math.max(0, gap - dt);
      cool = Math.max(0, cool - dt);
      if (cool <= 0) tel.charge = Math.min(1, tel.charge + RECHARGE * dt);
      if (tel.hot && tel.charge >= COOLED) tel.hot = false;
      safeFor = Math.max(0, safeFor - dt);
      if (tel.state === 'clear') return out;
      if (tel.state === 'quiet') {
        if (!who.safe) wait -= dt;
        if (wait <= 0) { spawn(who); out.push({ kind: 'wave', wave: tel.wave }); }
        return out;
      }
      const attackers = keys.filter((k) => k.state === 'wind' || k.state === 'lunge').length;
      let room = WAVES[next].at - attackers;
      for (const k of keys) {
        if (k.state === 'gone') continue;
        k.t += dt;
        k.rest = Math.max(0, k.rest - dt);
        const dx = who.x - k.x; const dy = who.y + 1.1 - k.y; const dz = who.z - k.z;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        if (k.state === 'lunge') {
          // It bends a little toward the crew, never enough to follow a sidestep.
          const pull = dt * (k.boss ? 0.3 : 0.1);
          k.vx += (dx / d) * LUNGE_SPEED * pull; k.vy += (dy / d) * LUNGE_SPEED * pull; k.vz += (dz / d) * LUNGE_SPEED * pull;
          if (!who.safe && safeFor <= 0 && d < KISS_RANGE * (k.boss ? 1.5 : 1)) {
            const flat = Math.hypot(dx, dz) || 1;
            tel.hearts -= 1; tel.kisses += 1; safeFor = GRACE;
            set(k, 'circle'); k.rest = 2.6;
            k.vx = -k.vx * 0.5; k.vz = -k.vz * 0.5; k.vy = 3;
            out.push({ kind: 'kiss', key: k, dx: dx / flat, dz: dz / flat });
            if (tel.hearts <= 0) {
              for (const q of keys) q.state = 'gone';
              tel.state = 'quiet'; tel.hearts = HEARTS; tel.charge = 1; tel.hot = false; wait = NEXT_AFTER + 3;
              count();
              out.push({ kind: 'kissedOut' });
              return out;
            }
          } else if (k.t > LUNGE) { set(k, 'circle'); k.rest = 1.2 + rnd() * 1.6; }
        } else if (k.state === 'dizzy') {
          const drag = Math.exp(-dt * 3); k.vx *= drag; k.vy *= drag; k.vz *= drag;
          if (k.t > (k.boss ? 0.25 : 0.7)) { set(k, 'circle'); k.rest = Math.max(k.rest, 0.5); }
        } else if (k.state === 'wind') {
          const drag = Math.exp(-dt * 6); k.vx *= drag; k.vy *= drag; k.vz *= drag;
          if (who.safe) set(k, 'circle');
          else if (k.t > WIND) {
            // Where the crew will be, not where they are.
            const lead = 0.15 * (d / LUNGE_SPEED);
            const ax = dx + who.vx * lead; const az = dz + who.vz * lead; const len = Math.hypot(ax, dy, az) || 1;
            k.vx = (ax / len) * LUNGE_SPEED; k.vy = (dy / len) * LUNGE_SPEED; k.vz = (az / len) * LUNGE_SPEED;
            set(k, 'lunge');
          }
        } else {
          // Round and round, each on its own ring, closing in from wherever it is.
          k.phase += dt * (k.boss ? 0.45 : 0.75);
          const ring = k.boss ? 9.5 : 7 + (Math.sin(k.phase * 1.7) + 1) * 1.1;
          const gx = who.x + Math.cos(k.phase) * ring - k.x;
          const gy = who.y + (k.boss ? 3 : 2) + Math.sin(k.phase * 2.6) * 0.7 - k.y;
          const gz = who.z + Math.sin(k.phase) * ring - k.z;
          const g = Math.hypot(gx, gy, gz) || 1;
          const sp = Math.min(CHASE_SPEED, g * 2.2);
          const e = 1 - Math.exp(-dt * 3.2);
          k.vx += ((gx / g) * sp - k.vx) * e; k.vy += ((gy / g) * sp - k.vy) * e; k.vz += ((gz / g) * sp - k.vz) * e;
          if (room > 0 && k.rest <= 0 && !who.safe && safeFor <= 0 && d < 13) { set(k, 'wind'); room -= 1; out.push({ kind: 'wind', key: k }); }
        }
        k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt;
        const floor = who.y + 0.7;
        if (k.y < floor && k.y > who.y - 6) { k.y = floor; k.vy = Math.max(0, k.vy); }
      }
      return out;
    },
    shoot(aim) {
      if (gap > 0 || tel.hot) return false;
      gap = SHOT_GAP; cool = 0.55;
      tel.charge = Math.max(0, tel.charge - SHOT_COST);
      if (tel.charge <= 0.001) tel.hot = true;
      const best = pick(aim);
      const events: KeyEvent[] = [];
      if (best) {
        best.hp -= 1;
        const push = best.boss ? 1.5 : 6;
        best.vx = aim.dx * push; best.vy = 1.5; best.vz = aim.dz * push;
        if (best.hp <= 0) {
          best.state = 'gone';
          events.push({ kind: 'break', key: best });
        } else {
          // The Master Key shrugs a hit off unless it was winding up.
          if (!best.boss || best.state === 'wind') set(best, 'dizzy');
          events.push({ kind: 'hit', key: best });
        }
        count();
        if (tel.left === 0) {
          next += 1;
          if (next >= WAVES.length) { tel.state = 'clear'; events.push({ kind: 'won' }); }
          else { tel.state = 'quiet'; wait = NEXT_AFTER; tel.hearts = Math.min(HEARTS, tel.hearts + 1); events.push({ kind: 'waveDone' }); }
        }
      }
      return { key: best, events };
    },
    grace() { safeFor = Math.max(safeFor, 2.5); },
  };
}
