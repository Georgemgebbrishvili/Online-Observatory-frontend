// The keys of Jupiter, drawn: brass keys with a sour face on the bow and big
// red lips, flown by jupiter-keys-brain. Two instanced meshes (brass, lips),
// one ring on the key in the zapper's sights, one beam, one burst of filings.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeKeyBrain, type Aim, type KeyEvent, type KeyFoe, type KeysTelemetry, type Target } from '@/odyssey/lib/solar-system/jupiter-keys-brain';
import { makeKeySounds } from '@/odyssey/lib/solar-system/jupiter-keys-audio';
import type { LightPool } from '@/odyssey/lib/solar-system/moon-lights';

const MAX = 7;
const SPARKS = 72;
const BOSS_SCALE = 2;
const REACH = 26;

const painted = (g: THREE.BufferGeometry, color: number) => {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const n = out.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return out;
};
const place = (g: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rz = 0) =>
  g.scale(sx, sy, sz).rotateZ(rz).translate(x, y, z);

function brass(lite: boolean): THREE.BufferGeometry {
  const seg = lite ? 10 : 18;
  const gold = 0xd9a441; const dark = 0x9a6a22;
  const parts = [
    painted(new THREE.CylinderGeometry(0.52, 0.52, 0.16, lite ? 20 : 32).rotateX(Math.PI / 2), gold),
    painted(new THREE.TorusGeometry(0.54, 0.085, lite ? 6 : 10, lite ? 22 : 36), dark),
    painted(new THREE.TorusGeometry(0.11, 0.04, 6, 14).translate(0, 0.7, 0), dark),
    painted(place(new THREE.CylinderGeometry(0.17, 0.13, 0.16, seg), 0, -0.63, 0), dark),
    painted(place(new THREE.CylinderGeometry(0.085, 0.085, 1.15, seg), 0, -1.2, 0), gold),
    painted(place(new THREE.CylinderGeometry(0.12, 0.12, 0.07, seg), 0, -1.72, 0), dark),
    painted(place(new THREE.BoxGeometry(0.34, 0.1, 0.09), 0.2, -1.38, 0), gold),
    painted(place(new THREE.BoxGeometry(0.24, 0.1, 0.09), 0.16, -1.55, 0), gold),
    painted(place(new THREE.BoxGeometry(0.36, 0.11, 0.09), 0.21, -1.7, 0), gold),
    // Cheeks and a nose, beaten out of the bow.
    painted(place(new THREE.SphereGeometry(0.15, seg, 8), -0.29, -0.1, 0.06, 1, 0.85, 0.6), gold),
    painted(place(new THREE.SphereGeometry(0.15, seg, 8), 0.29, -0.1, 0.06, 1, 0.85, 0.6), gold),
    painted(place(new THREE.SphereGeometry(0.085, seg, 8), 0, 0.03, 0.13, 1, 1.2, 1), gold),
  ];
  for (const s of [-1, 1]) {
    parts.push(
      painted(place(new THREE.SphereGeometry(0.12, seg, 10), s * 0.19, 0.17, 0.08, 1, 0.92, 0.75), 0xf4efe2),
      painted(place(new THREE.SphereGeometry(0.05, seg, 8), s * 0.165, 0.145, 0.155, 1, 1, 0.5), 0x17100a),
      // Half-shut, unimpressed.
      painted(place(new THREE.SphereGeometry(0.13, seg, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), s * 0.19, 0.175, 0.085, 1, 1, 0.82, s * -0.22), dark),
      painted(place(new THREE.BoxGeometry(0.27, 0.06, 0.07), s * 0.2, 0.34, 0.13, 1, 1, 1, s * 0.38), 0x3a2410),
    );
  }
  return mergeGeometries(parts)!;
}

function lips(lite: boolean): THREE.BufferGeometry {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const r = lite ? 6 : 9;
  // The upper with its bow, the lower fuller, the corners turned down.
  const upper = new THREE.CatmullRomCurve3([v(-0.24, -0.07, 0), v(-0.13, 0.055, 0.05), v(-0.045, 0.085, 0.075), v(0, 0.06, 0.08), v(0.045, 0.085, 0.075), v(0.13, 0.055, 0.05), v(0.24, -0.07, 0)]);
  const lower = new THREE.CatmullRomCurve3([v(-0.23, -0.075, 0), v(-0.12, -0.075, 0.06), v(0, -0.085, 0.09), v(0.12, -0.075, 0.06), v(0.23, -0.075, 0)]);
  return mergeGeometries([
    painted(new THREE.TubeGeometry(upper, lite ? 12 : 22, 0.058, r), 0xc3152f),
    painted(new THREE.TubeGeometry(lower, lite ? 12 : 22, 0.074, r), 0xd91d39),
    painted(place(new THREE.SphereGeometry(0.1, 10, 8), 0, -0.015, 0.0, 1.6, 0.35, 0.4), 0x2a060b),
  ])!;
}

export interface JupiterKeys {
  group: THREE.Group;
  telemetry: KeysTelemetry;
  foes: readonly KeyFoe[];
  update: (dt: number, t: number, who: Target, aim: Aim, fire: boolean, lights: LightPool) => void;
  grace: () => void;
  dispose: () => void;
}

export function makeJupiterKeys(opts: { lite: boolean; onEvent: (e: KeyEvent) => void }): JupiterKeys {
  const { lite, onEvent } = opts;
  const brain = makeKeyBrain();
  const sounds = makeKeySounds();
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.45, roughness: 0.34 });
  const lipMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.22, emissive: 0x4a0410, emissiveIntensity: 0.6 });
  const body = new THREE.InstancedMesh(brass(lite), bodyMat, MAX);
  const mouth = new THREE.InstancedMesh(lips(lite), lipMat, MAX);
  const white = new THREE.Color(1, 1, 1);
  for (const m of [body, mouth]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX; i++) m.setColorAt(i, white);
    m.count = 0;
  }
  body.castShadow = !lite;
  group.add(body, mouth);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0x8ff0ff, transparent: true, opacity: 0.8, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 40), ringMat);
  ring.renderOrder = 20;
  ring.visible = false;
  const beamMat = new THREE.MeshBasicMaterial({ color: 0x9ff4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5), beamMat);
  beam.visible = false;
  const sparkPos = new Float32Array(SPARKS * 3).fill(-1e4);
  const sparkVel = new Float32Array(SPARKS * 3);
  const sparkLife = new Float32Array(SPARKS);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({ color: 0xffd27a, size: 0.13, transparent: true, depthWrite: false });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  sparks.visible = false;
  group.add(ring, beam, sparks);

  const flash = new WeakMap<KeyFoe, number>();
  let beamT = 0;
  let nextSpark = 0;
  let sparking = 0;
  let dry = 0;
  let hush = 0;
  const m4 = new THREE.Matrix4(); const face = new THREE.Matrix4(); const q = new THREE.Quaternion(); const tilt = new THREE.Quaternion(); const e = new THREE.Euler();
  const p = new THREE.Vector3(); const sc = new THREE.Vector3(); const col = new THREE.Color();

  const burst = (x: number, y: number, z: number, n: number, speed: number) => {
    for (let i = 0; i < n; i++) {
      const k = nextSpark; nextSpark = (nextSpark + 1) % SPARKS;
      sparkPos[k * 3] = x; sparkPos[k * 3 + 1] = y; sparkPos[k * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2; const up = Math.random() * 2 - 0.6;
      sparkVel[k * 3] = Math.cos(a) * speed * Math.random(); sparkVel[k * 3 + 1] = up * speed * 0.7; sparkVel[k * 3 + 2] = Math.sin(a) * speed * Math.random();
      sparkLife[k] = 0.9;
    }
    sparking = 0.9;
  };
  const report = (ev: KeyEvent) => {
    if (ev.kind === 'kiss') { sounds.play('kiss'); flash.set(ev.key, 0.15); }
    else if (ev.kind === 'wind') sounds.play('wind');
    else if (ev.kind === 'hit') { sounds.play('hit'); flash.set(ev.key, 0.18); burst(ev.key.x, ev.key.y, ev.key.z, 8, 4); }
    else if (ev.kind === 'break') { sounds.play('break'); burst(ev.key.x, ev.key.y, ev.key.z, ev.key.boss ? SPARKS : 26, 7); }
    else if (ev.kind === 'won') sounds.play('won');
    onEvent(ev);
  };

  return {
    group, telemetry: brain.telemetry, foes: brain.keys,
    grace: brain.grace,
    update(dt, t, who, aim, fire, lights) {
      for (const ev of brain.update(dt, who)) report(ev);
      dry = Math.max(0, dry - dt);
      hush -= dt;
      if (hush <= 0 && brain.telemetry.state === 'fight' && !who.safe) {
        // Keys, keys, keys: from the nearest one, without a breath by the time it is here.
        let d = 1e9; let nearest: KeyFoe | null = null;
        for (const k of brain.keys) {
          if (k.state === 'gone' || k.state === 'dizzy') continue;
          const dk = Math.hypot(k.x - who.x, k.z - who.z);
          if (dk < d) { d = dk; nearest = k; }
        }
        if (nearest) {
          const near = nearest.state === 'lunge' ? 1 : Math.max(0, Math.min(0.85, 1 - (d - 4) / 22));
          const flat = Math.hypot(aim.dx, aim.dz) || 1;
          hush = 0.6 * (1 - near) + sounds.chant(near, ((nearest.z - who.z) * aim.dx - (nearest.x - who.x) * aim.dz) / (flat * (d || 1)));
        } else hush = 0.2;
      }
      if (fire) {
        const shot = brain.shoot(aim);
        if (shot) {
          sounds.play('zap');
          p.set(who.x + aim.dx * 0.5, who.y + 1.3, who.z + aim.dz * 0.5);
          beam.position.copy(p);
          if (shot.key) sc.set(shot.key.x, shot.key.y, shot.key.z);
          else sc.set(aim.x + aim.dx * REACH, aim.y + aim.dy * REACH, aim.z + aim.dz * REACH);
          beam.lookAt(sc);
          beam.scale.set(1, 1, p.distanceTo(sc));
          beamT = 0.13;
          for (const ev of shot.events) report(ev);
        } else if (brain.telemetry.hot && dry <= 0) { sounds.play('dry'); dry = 0.5; }
      }
      beamT = Math.max(0, beamT - dt);
      beam.visible = beamT > 0;
      beamMat.opacity = beamT / 0.13;
      if (beamT > 0) lights.request(beam.position.x, beam.position.y, beam.position.z, 0x9ff4ff, 6 * beamMat.opacity, 8);

      let n = 0;
      for (const k of brain.keys) {
        if (k.state === 'gone' || n >= MAX) continue;
        const wind = k.state === 'wind' ? Math.min(1, k.t / 0.5) : k.state === 'lunge' ? 1 : 0;
        const size = k.boss ? BOSS_SCALE : 1;
        const shake = k.state === 'wind' ? Math.sin(t * 70 + k.phase) * 0.035 * size : 0;
        const dx = who.x - k.x; const dz = who.z - k.z;
        // The face always to the crew; lips first in a lunge; reeling when hit.
        e.set(
          k.state === 'lunge' ? 0.55 : k.state === 'wind' ? -0.3 * wind : Math.sin(t * 2.1 + k.phase) * 0.08,
          Math.atan2(dx, dz),
          k.state === 'dizzy' ? Math.sin(k.t * 22) * 0.6 : Math.sin(t * 3 + k.phase * 2) * 0.13, 'YXZ');
        q.setFromEuler(e);
        p.set(k.x + shake, k.y, k.z);
        face.compose(p, q, sc.setScalar(size));
        body.setMatrixAt(n, face);
        // The pucker: narrower, taller, pushed out.
        tilt.identity();
        m4.compose(p.set(0, -0.23, 0.12 + wind * 0.07), tilt, sc.set(1.25 - wind * 0.55, 1.15 + wind * 0.2, 1.1 + wind * 1.1));
        mouth.setMatrixAt(n, m4.premultiply(face));
        const f = Math.max(0, (flash.get(k) ?? 0) - dt);
        flash.set(k, f);
        body.setColorAt(n, col.setScalar(1 + f * 14));
        mouth.setColorAt(n, col.setRGB(1 + wind * 0.9 + f * 10, 1 + f * 10, 1 + f * 10));
        n++;
      }
      body.count = mouth.count = n;
      if (n) for (const m of [body, mouth]) { m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }

      const target = n && !who.safe ? brain.pick(aim) : null;
      ring.visible = !!target;
      if (target) {
        ring.position.set(target.x, target.y - 0.1, target.z);
        ring.scale.setScalar((target.boss ? 2.2 : 1.05) * (1 + Math.sin(t * 6) * 0.03));
        ring.lookAt(aim.x, aim.y, aim.z);
        ringMat.color.setHex(brain.telemetry.hot ? 0xff8a5c : 0x8ff0ff);
      }

      sparking = Math.max(0, sparking - dt);
      sparks.visible = sparking > 0;
      if (sparks.visible) {
        for (let i = 0; i < SPARKS; i++) {
          if (sparkLife[i] <= 0) continue;
          sparkLife[i] -= dt;
          if (sparkLife[i] <= 0) { sparkPos[i * 3 + 1] = -1e4; continue; }
          sparkVel[i * 3 + 1] -= 24 * dt;
          for (let a = 0; a < 3; a++) sparkPos[i * 3 + a] += sparkVel[i * 3 + a] * dt;
        }
        sparkGeo.getAttribute('position').needsUpdate = true;
      }
    },
    dispose() {
      sounds.dispose();
      group.removeFromParent();
      for (const m of [body, mouth]) { m.geometry.dispose(); m.dispose(); }
      for (const g of [ring.geometry, beam.geometry, sparkGeo]) g.dispose();
      for (const m of [bodyMat, lipMat, ringMat, beamMat, sparkMat]) m.dispose();
    },
  };
}
