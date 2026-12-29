// The comet: a black two-lobed nucleus you can fly up to (Blender,
// space_fleet.py), its coma, a straight blue ion tail blown dead away from
// the Sun and a broad cream dust tail curving back along the orbit. Both
// tails lengthen and brighten toward perihelion, as real ones do.

import * as THREE from 'three';
import { sceneRadiusFromAu, type ScaleMode } from '@/odyssey/lib/solar-system/ephemeris';
import { makeCraft } from '@/odyssey/lib/solar-system/space-models';
import { makeRibbon } from '@/odyssey/lib/solar-system/space-ribbon';
import { softSpriteTexture } from '@/odyssey/lib/solar-system/soft-sprite';

export interface CometHandle {
  group: THREE.Group;
  /** The solid nucleus, for the flight deck. */
  radius: number;
  update: (epochMs: number, sunPos: THREE.Vector3) => void;
  dispose: () => void;
}

/** Orbit (AU, rad): short-period, steep, at perihelion in the first days of 2027. */
const A = 2.4;
const E = 0.74;
const INC = 0.5;
const NODE = 0.9;
const PERIHELION_MS = Date.UTC(2027, 0, 9);
const PERIOD_MS = Math.pow(A, 1.5) * 365.256 * 86_400_000;
const Q = A * (1 - E);

const NUCLEUS = 0.011;

function place(epochMs: number, mode: ScaleMode, out: THREE.Vector3): number {
  const M = (((epochMs - PERIHELION_MS) % PERIOD_MS) / PERIOD_MS) * Math.PI * 2;
  let ecc = M;
  for (let i = 0; i < 8; i++) ecc -= (ecc - E * Math.sin(ecc) - M) / (1 - E * Math.cos(ecc));
  const theta = 2 * Math.atan2(Math.sqrt(1 + E) * Math.sin(ecc / 2), Math.sqrt(1 - E) * Math.cos(ecc / 2));
  const au = (A * (1 - E * E)) / (1 + E * Math.cos(theta));
  const r = sceneRadiusFromAu(au, mode);
  const x = Math.cos(theta) * r;
  const z = Math.sin(theta) * r;
  out.set(x * Math.cos(NODE) - z * Math.cos(INC) * Math.sin(NODE), -z * Math.sin(INC), x * Math.sin(NODE) + z * Math.cos(INC) * Math.cos(NODE));
  return au;
}

export function makeComet(mode: ScaleMode): CometHandle {
  const group = new THREE.Group();
  group.name = 'comet';
  const nucleus = makeCraft('comet', NUCLEUS * 2);
  group.add(nucleus.group);
  const tex = softSpriteTexture();
  const glow = (color: THREE.ColorRepresentation, size: number, opacity: number) => {
    const mat = new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(mat);
    s.scale.setScalar(size);
    group.add(s);
    const c = { s, mat, size, opacity };
    // From inside, a coma is thinner than any fog: it goes as you come in.
    s.onBeforeRender = (_r, _s, camera) => {
      const d = camera.position.distanceTo(group.position);
      mat.opacity = c.opacity * THREE.MathUtils.smoothstep(d, size * 0.4, size * 2.6);
    };
    return c;
  };
  // Carbon green outside, sunlit dust within.
  const comae = [glow(0x4fae8a, 0.17, 0), glow(0xcfe6dc, 0.075, 0)];
  const COMA = [0.2, 0.42];
  const ion = makeRibbon(0x9fd0ff, 0x2f62d8, 1);
  const dust = makeRibbon(0xfff0d2, 0xb08a5c, 0.45);
  group.add(ion.mesh, dust.mesh);

  const span = sceneRadiusFromAu(A, mode);
  const ahead = new THREE.Vector3();
  const away = new THREE.Vector3();
  const back = new THREE.Vector3();
  const lag = new THREE.Vector3();
  return {
    group,
    radius: NUCLEUS * 0.8,
    update(epochMs, sunPos) {
      const au = place(epochMs, mode, group.position);
      place(epochMs + 3_600_000, mode, ahead);
      away.copy(group.position).sub(sunPos).normalize();
      back.copy(group.position).sub(ahead).normalize();
      const k = THREE.MathUtils.clamp(Q / au, 0.12, 1);
      ion.aim(away);
      ion.shape(span * 0.75 * k, 0.012, 0.07);
      ion.gain(0.75 * k);
      ion.tick(performance.now() / 4000);
      dust.aim(lag.copy(away).addScaledVector(back, 0.25).normalize(), back.multiplyScalar(0.5));
      dust.shape(span * 0.5 * k, 0.02, 0.2);
      dust.gain(0.6 * k);
      comae.forEach((c, i) => {
        c.s.scale.setScalar(c.size * (0.5 + 0.7 * k));
        c.opacity = COMA[i] * (0.35 + 0.65 * k);
      });
      nucleus.group.rotation.set(0.4, (epochMs / 44_640_000) * Math.PI * 2, 0.2);
    },
    dispose() {
      nucleus.dispose();
      for (const c of comae) c.mat.dispose();
      ion.dispose();
      dust.dispose();
    },
  };
}
