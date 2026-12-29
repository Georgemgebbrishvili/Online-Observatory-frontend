// A launch from Earth: the two-stage vehicle (Blender, space_fleet.py) climbs
// through a gravity turn on a plume that spreads as the air thins, drops its
// first stage and goes on to orbit. Bigger than life — a real one would be
// a hundredth of a pixel — and slow enough to fly alongside.

import * as THREE from 'three';
import { makeCraft } from '@/odyssey/lib/solar-system/space-models';
import { makeRibbon } from '@/odyssey/lib/solar-system/space-ribbon';
import { softSpriteTexture } from '@/odyssey/lib/solar-system/soft-sprite';

export interface EarthRocketHandle {
  group: THREE.Group;
  /** The vehicle in flight, in the group's frame; `flying` between launches is false. */
  position: THREE.Vector3;
  flying: () => boolean;
  /** `eye`: the camera from Earth's centre, so a launch goes up where it can be seen. */
  update: (dtSec: number, eye: THREE.Vector3) => void;
  dispose: () => void;
}

const FLIGHT = 34;
const BURN = 0.8;
const STAGING = 0.42;
const TURNAROUND = 16;
const PUFFS = 72;
const PUFF_LIFE = 9;

export function makeEarthRocket(earthRadius: number): EarthRocketHandle {
  const group = new THREE.Group();
  group.name = 'earthRocket';
  const L = earthRadius * 0.28;
  const hide = (part: string) => (c: { part: (n: string) => THREE.Object3D | null }) => { const o = c.part(part); if (o) o.visible = false; };
  const whole = makeCraft('rocket', L);
  const upper = makeCraft('rocket', L, hide('Booster'));
  const spent = makeCraft('rocket', L, hide('Rocket_Body'));
  const tex = softSpriteTexture();
  const flameMat = new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(1.8, 1.25, 0.7), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const flame = new THREE.Sprite(flameMat);
  const plume = makeRibbon(new THREE.Color(2.6, 1.9, 1.1), new THREE.Color(0.75, 0.45, 0.28), 0.3);
  const popMat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const pop = new THREE.Sprite(popMat);
  group.add(whole.group, upper.group, spent.group, flame, plume.mesh, pop);

  const puffPos = new Float32Array(PUFFS * 3);
  const puffCol = new Float32Array(PUFFS * 3);
  const puffAge = new Float32Array(PUFFS).fill(PUFF_LIFE);
  const puffGeo = new THREE.BufferGeometry();
  puffGeo.setAttribute('position', new THREE.BufferAttribute(puffPos, 3));
  puffGeo.setAttribute('color', new THREE.BufferAttribute(puffCol, 3));
  const puffMat = new THREE.PointsMaterial({ map: tex, size: L * 0.24, vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
  const puffs = new THREE.Points(puffGeo, puffMat);
  puffs.frustumCulled = false;
  group.add(puffs);
  let nextPuff = 0;
  let puffDebt = 0;

  let t = -4; // seconds since lift-off; below zero, the count
  const up = new THREE.Vector3();
  const downrange = new THREE.Vector3();
  const position = new THREE.Vector3();
  const next = new THREE.Vector3();
  const nose = new THREE.Vector3(0, 0, 1);
  const heading = new THREE.Vector3();
  const aft = new THREE.Vector3();
  const spentVel = new THREE.Vector3();
  const flying = () => t >= 0;

  const path = (k: number, out: THREE.Vector3) => {
    const phi = 1.75 * k * k;
    return out.copy(up).multiplyScalar(Math.cos(phi)).addScaledVector(downrange, Math.sin(phi))
      .multiplyScalar(earthRadius * (1.0 + 1.35 * Math.pow(k, 1.6)));
  };
  const show = (staged: boolean) => {
    whole.group.visible = flying() && !staged;
    upper.group.visible = flying() && staged;
    spent.group.visible = flying() && staged;
  };
  show(false);

  return {
    group,
    position,
    flying,
    update(dt, eye) {
      for (let i = 0; i < PUFFS; i++) {
        puffAge[i] = Math.min(PUFF_LIFE, puffAge[i] + dt);
        const f = (1 - puffAge[i] / PUFF_LIFE) ** 2 * 0.4;
        puffCol[i * 3] = f; puffCol[i * 3 + 1] = f * 0.94; puffCol[i * 3 + 2] = f * 0.88;
      }
      puffGeo.getAttribute('color').needsUpdate = true;
      const before = t;
      t += dt;
      if (before < 0 && t >= 0) {
        // Up near the limb as the camera sees it, against the dark.
        up.copy(eye).normalize();
        downrange.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.4, Math.random() - 0.5).cross(up).normalize();
        up.addScaledVector(downrange, 0.7).normalize();
        downrange.addScaledVector(up, -downrange.dot(up)).normalize();
        whole.group.scale.setScalar(1);
      }
      if (t >= FLIGHT) t = -TURNAROUND;
      if (!flying()) {
        show(false);
        plume.gain(0);
        flame.visible = false;
        popMat.opacity = 0;
        return;
      }
      const k = t / FLIGHT;
      path(k, position);
      heading.copy(path(k + 0.004, next)).sub(position).normalize();
      aft.copy(heading).negate();
      const staged = k >= STAGING;
      const craft = staged ? upper : whole;
      craft.group.position.copy(position);
      craft.group.quaternion.setFromUnitVectors(nose, heading);
      if (staged && before / FLIGHT < STAGING) {
        spent.group.position.copy(position);
        spent.group.quaternion.copy(craft.group.quaternion);
        spentVel.copy(heading).multiplyScalar(earthRadius * 0.035);
        pop.position.copy(position);
        pop.scale.setScalar(L * 0.9);
        popMat.opacity = 0.8;
      }
      popMat.opacity *= Math.exp(-dt * 2.2);
      if (staged) {
        // The empty stage coasts, turns over and falls away behind.
        spentVel.addScaledVector(up, -earthRadius * 0.004 * dt);
        spent.group.position.addScaledVector(spentVel, dt);
        spent.group.rotateX(dt * 0.35);
      }
      // Gone into orbit: small and smaller, as from a window.
      const far = 1 - THREE.MathUtils.smoothstep(k, 0.9, 1);
      craft.group.scale.setScalar(Math.max(0.001, far));
      spent.group.scale.setScalar(Math.max(0.001, 1 - THREE.MathUtils.smoothstep(k, 0.7, 0.85)));
      show(staged);

      const burning = k < BURN && (k < STAGING || k > STAGING + 0.03);
      const thin = THREE.MathUtils.smoothstep(k, 0.08, 0.5);
      const flick = 0.92 + 0.08 * Math.sin(t * 47) * Math.sin(t * 31);
      const tail = L * (staged ? 0.02 : 0.48);
      flame.visible = burning;
      flame.position.copy(position).addScaledVector(aft, tail);
      flame.scale.setScalar(L * (staged ? 0.16 : 0.26) * flick);
      plume.mesh.position.copy(flame.position);
      plume.aim(aft);
      plume.shape(L * THREE.MathUtils.lerp(0.9, 2.6, thin) * flick, L * 0.045, L * THREE.MathUtils.lerp(0.06, 0.85, thin));
      plume.gain(burning ? THREE.MathUtils.lerp(1.5, staged ? 0.35 : 0.6, thin) : 0);
      plume.tick(t * 5);

      // Smoke only where there is still some air to hang in.
      puffDebt += burning && k < 0.3 ? dt * 9 : 0;
      while (puffDebt > 1) {
        puffDebt -= 1;
        puffPos[nextPuff * 3] = flame.position.x + aft.x * L * 0.4;
        puffPos[nextPuff * 3 + 1] = flame.position.y + aft.y * L * 0.4;
        puffPos[nextPuff * 3 + 2] = flame.position.z + aft.z * L * 0.4;
        puffAge[nextPuff] = 0;
        nextPuff = (nextPuff + 1) % PUFFS;
        puffGeo.getAttribute('position').needsUpdate = true;
      }
    },
    dispose() {
      whole.dispose(); upper.dispose(); spent.dispose();
      plume.dispose();
      flameMat.dispose(); popMat.dispose(); puffMat.dispose(); puffGeo.dispose();
    },
  };
}
