// What the ship leaves behind it and what shows on it when it is hurt.
//
// - Shield: an egg of light around the hull that is invisible until hit,
//   then flares with a ripple running out from where the shot landed.
// - Damage: below half hull the ship smokes; below a quarter it trails
//   embers too. The smoke stays where it was let go, so it streams behind.
//
// Each is one draw. Every material is in the scene from the start (hidden
// until needed), so the warm-up compiles it and nothing builds a shader
// mid-fight.

import * as THREE from 'three';
import { softSpriteTexture } from '@/odyssey/lib/solar-system/soft-sprite';

const SMOKE_N = 72;
const SMOKE_LIFE = 1.6;
const EMBER_LIFE = 0.55;
const SHIELD_FLASH = 0.55;

export interface ShipFxFrame {
  /** The hull: smoke comes off it, the shield wraps it. */
  hull: THREE.Object3D;
  camera: THREE.Camera;
  /** 0..1 of full hull. */
  hullFrac: number;
  /** False while crashed, jumping, out on EVA or in the cockpit view of a hidden ship. */
  visible: boolean;
}

export interface ShipFx {
  /** World-space: the smoke. */
  group: THREE.Group;
  /** Rides on the ship: the shield egg. */
  shield: THREE.Mesh;
  /** Fit the shield and the smoke to the hull (again when its model loads). */
  fit: (hull: THREE.Object3D) => void;
  /** A hit on the shield; `from` is a world point the shot came from, or null. */
  shieldHit: (from: THREE.Vector3 | null, strength: number) => void;
  update: (dt: number, f: ShipFxFrame) => void;
  /** Drop every puff, e.g. after a respawn or a jump. */
  clear: () => void;
  dispose: () => void;
}

const puffVert = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aHot;
  varying float vAlpha;
  varying float vHot;
  uniform float uScale;
  void main() {
    vAlpha = aAlpha;
    vHot = aHot;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(1e-6, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const puffFrag = /* glsl */ `
  uniform sampler2D uMap;
  varying float vAlpha;
  varying float vHot;
  void main() {
    float m = texture2D(uMap, gl_PointCoord).a;
    vec3 smoke = vec3(0.16, 0.15, 0.15);
    vec3 ember = mix(vec3(1.0, 0.35, 0.06), vec3(1.0, 0.8, 0.4), vHot);
    vec3 c = mix(smoke, ember * 2.0, step(0.01, vHot));
    gl_FragColor = vec4(c, m * vAlpha);
  }
`;

const shieldVert = /* glsl */ `
  varying vec3 vN;
  varying vec3 vView;
  varying vec3 vLocal;
  void main() {
    vLocal = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const shieldFrag = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uHit;
  uniform float uT;
  uniform float uK;
  varying vec3 vN;
  varying vec3 vView;
  varying vec3 vLocal;
  void main() {
    float nv = abs(dot(vN, vView));
    // Bright toward the silhouette but feathered right at it: no hard outline.
    float rim = pow(1.0 - nv, 2.5) * smoothstep(0.0, 0.25, nv);
    float d = acos(clamp(dot(vLocal, uHit), -1.0, 1.0));
    float front = uT * 5.0;
    float ripple = exp(-pow((d - front) * 7.0, 2.0)) * (1.0 - uT);
    float spot = exp(-d * d * 18.0) * (1.0 - uT) * 1.6;
    float hex = 0.6 + 0.4 * sin(vLocal.x * 60.0) * sin(vLocal.y * 60.0) * sin(vLocal.z * 60.0);
    float a = (rim * 0.6 + ripple * hex + spot) * uK * smoothstep(0.0, 0.3, nv);
    gl_FragColor = vec4(uColor * a, a);
  }
`;

export function makeShipFx(H: number, length: number): ShipFx {
  const group = new THREE.Group();
  group.name = 'shipFx';

  // ── Smoke and embers off a hurt hull. ──
  const puffGeom = new THREE.BufferGeometry();
  const puffPos = new Float32Array(SMOKE_N * 3);
  const puffSize = new Float32Array(SMOKE_N);
  const puffAlpha = new Float32Array(SMOKE_N);
  const puffHot = new Float32Array(SMOKE_N);
  const puffVel = new Float32Array(SMOKE_N * 3);
  const puffAge = new Float32Array(SMOKE_N).fill(-1);
  const puffLife = new Float32Array(SMOKE_N);
  puffGeom.setAttribute('position', new THREE.BufferAttribute(puffPos, 3).setUsage(THREE.DynamicDrawUsage));
  puffGeom.setAttribute('aSize', new THREE.BufferAttribute(puffSize, 1).setUsage(THREE.DynamicDrawUsage));
  puffGeom.setAttribute('aAlpha', new THREE.BufferAttribute(puffAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  puffGeom.setAttribute('aHot', new THREE.BufferAttribute(puffHot, 1).setUsage(THREE.DynamicDrawUsage));
  const puffMat = new THREE.ShaderMaterial({
    vertexShader: puffVert,
    fragmentShader: puffFrag,
    uniforms: { uMap: { value: softSpriteTexture() }, uScale: { value: 600 } },
    transparent: true,
    depthWrite: false,
  });
  const puffs = new THREE.Points(puffGeom, puffMat);
  puffs.frustumCulled = false;
  puffs.visible = false;
  puffs.renderOrder = 3;
  group.add(puffs);
  let nextPuff = 0;
  let puffDebt = 0;
  let puffsLive = 0;

  // ── Shield. ──
  const shieldMat = new THREE.ShaderMaterial({
    vertexShader: shieldVert,
    fragmentShader: shieldFrag,
    uniforms: {
      uColor: { value: new THREE.Color(0.45, 0.8, 1.6) },
      uHit: { value: new THREE.Vector3(0, 0, 1) },
      uT: { value: 1 },
      uK: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const shield = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), shieldMat);
  shield.name = 'shieldEgg';
  shield.renderOrder = 4;
  shield.frustumCulled = false;
  shield.visible = false;
  let shieldT = 1;
  let shieldK = 0;

  const hullBox = new THREE.Box3();
  const box = new THREE.Box3();
  const rel = new THREE.Matrix4();
  let fittedTo = -1;
  const hullHalf = new THREE.Vector3(1, 1, 1);
  const hullMid = new THREE.Vector3();

  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const inv = new THREE.Matrix4();
  const q = new THREE.Quaternion();

  const fx: ShipFx = {
    group,
    shield,
    fit(hull) {
      // The hull's own extent, without the exhaust (which reaches far back)
      // or the shield itself.
      hullBox.makeEmpty();
      hull.updateWorldMatrix(true, true);
      inv.copy(hull.matrixWorld).invert();
      hull.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m === shield || !m.geometry) return;
        const mat = m.material as THREE.Material;
        if (Array.isArray(mat) || mat.blending === THREE.AdditiveBlending) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        box.copy(m.geometry.boundingBox!).applyMatrix4(rel.multiplyMatrices(inv, m.matrixWorld));
        hullBox.union(box);
      });
      if (hullBox.isEmpty()) hullBox.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(length * 0.5, length * 0.25, length));
      hullBox.getCenter(hullMid);
      hullBox.getSize(hullHalf).multiplyScalar(0.5);
      const floor = length * 0.22;
      shield.position.copy(hullMid);
      shield.scale.set(Math.max(floor, hullHalf.x * 1.3), Math.max(floor, hullHalf.y * 1.5), Math.max(floor, hullHalf.z * 1.18));
      if (shield.parent !== hull) hull.add(shield);
      fittedTo = hull.children.length;
    },
    shieldHit(from, strength) {
      shieldT = 0;
      shieldK = Math.min(1.5, 0.75 + strength);
      if (from && shield.parent) {
        shield.updateWorldMatrix(true, false);
        tmp.copy(from);
        shield.worldToLocal(tmp);
        if (tmp.lengthSq() > 1e-12) shieldMat.uniforms.uHit.value.copy(tmp.normalize());
      } else {
        shieldMat.uniforms.uHit.value.set(Math.random() - 0.5, Math.random() - 0.5, 1).normalize();
      }
    },
    update(dt, f) {
      // A model hull arrives after the ship is built: fit to it when it does.
      if (f.hull.children.length !== fittedTo) fx.fit(f.hull);
      // ── Smoke from a hurt hull. ──
      const hurt = f.visible ? THREE.MathUtils.clamp((0.5 - f.hullFrac) / 0.5, 0, 1) : 0;
      puffDebt += hurt > 0 ? dt * (10 + 40 * hurt) : 0;
      if (hurt > 0) {
        f.hull.getWorldQuaternion(q);
        while (puffDebt >= 1) {
          puffDebt -= 1;
          const i = nextPuff;
          nextPuff = (nextPuff + 1) % SMOKE_N;
          const ember = f.hullFrac < 0.25 && Math.random() < 0.45;
          tmp.set(
            hullMid.x + (Math.random() - 0.5) * hullHalf.x * 1.2,
            hullMid.y + hullHalf.y * (0.2 + Math.random() * 0.5),
            hullMid.z + (Math.random() - 0.5) * hullHalf.z * 1.2,
          );
          f.hull.localToWorld(tmp);
          puffPos[i * 3] = tmp.x;
          puffPos[i * 3 + 1] = tmp.y;
          puffPos[i * 3 + 2] = tmp.z;
          tmp2.set((Math.random() - 0.5) * 0.6, 0.4 + Math.random() * 0.4, -0.3 - Math.random() * 0.5).applyQuaternion(q).multiplyScalar(H * (ember ? 3 : 1.4));
          puffVel[i * 3] = tmp2.x;
          puffVel[i * 3 + 1] = tmp2.y;
          puffVel[i * 3 + 2] = tmp2.z;
          puffAge[i] = 0;
          puffLife[i] = ember ? EMBER_LIFE * (0.6 + Math.random() * 0.8) : SMOKE_LIFE * (0.7 + Math.random() * 0.6);
          puffHot[i] = ember ? 0.3 + Math.random() * 0.7 : 0;
        }
      } else puffDebt = 0;
      puffsLive = 0;
      for (let i = 0; i < SMOKE_N; i++) {
        if (puffAge[i] < 0) {
          puffAlpha[i] = 0;
          continue;
        }
        puffAge[i] += dt;
        const k = puffAge[i] / puffLife[i];
        if (k >= 1) {
          puffAge[i] = -1;
          puffAlpha[i] = 0;
          continue;
        }
        puffsLive++;
        puffPos[i * 3] += puffVel[i * 3] * dt;
        puffPos[i * 3 + 1] += puffVel[i * 3 + 1] * dt;
        puffPos[i * 3 + 2] += puffVel[i * 3 + 2] * dt;
        const hot = puffHot[i] > 0;
        puffSize[i] = (hot ? 0.25 * (1 - k) : 0.5 + 2.2 * k) * H;
        puffAlpha[i] = hot ? 1 - k : 0.55 * Math.sin(Math.PI * Math.min(1, k * 1.2)) * (1 - k);
      }
      puffs.visible = puffsLive > 0;
      if (puffs.visible) {
        const cam = f.camera as THREE.PerspectiveCamera;
        const h = typeof window !== 'undefined' ? window.innerHeight : 800;
        puffMat.uniforms.uScale.value = cam.isPerspectiveCamera ? h / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) : 600;
        (puffGeom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (puffGeom.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
        (puffGeom.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
        (puffGeom.attributes.aHot as THREE.BufferAttribute).needsUpdate = true;
      }

      // ── Shield flare. ──
      shieldT = Math.min(1, shieldT + dt / SHIELD_FLASH);
      shieldMat.uniforms.uT.value = shieldT;
      shieldMat.uniforms.uK.value = shieldK * (1 - shieldT);
      shield.visible = f.visible && shieldT < 1;
    },
    clear() {
      puffAge.fill(-1);
      puffs.visible = false;
      puffDebt = 0;
      shieldT = 1;
      shield.visible = false;
    },
    dispose() {
      puffGeom.dispose();
      puffMat.dispose();
      shield.geometry.dispose();
      shieldMat.dispose();
      shield.removeFromParent();
    },
  };
  return fx;
}
