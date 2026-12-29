// Meshes for the alien things that are light more than hull — the lantern,
// the mine, the beacon; the ships are Blender models (space-models.ts). Each is
// built once — parts sharing a material are merged into one geometry, so a
// craft is a handful of draw calls — and further copies are clones that
// share the geometry and materials. Forward is +Z; `s` is the saucer unit.
//
// Every material here is a plain MeshStandardMaterial, MeshBasicMaterial or
// glow SpriteMaterial, the same kinds the rest of the flight scene uses, so
// a new craft coming into view never compiles a new shader mid-fight.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Merge parts into one geometry and free the parts. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Some primitives are indexed and some are not: make them agree.
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const out = mergeGeometries(flat, false)!;
  for (const p of parts) p.dispose();
  for (const p of flat) p.dispose();
  return out;
}

function halo(tex: THREE.Texture, color: THREE.ColorRepresentation, opacity: number, size: number): THREE.Sprite {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  sp.scale.setScalar(size);
  return sp;
}

/** Lantern — the greeter. A pale glass bell over a ring of lights that cycle
 *  through colours, trailing soft fronds. The light ring's material is
 *  returned so the encounter can play it. */
export function buildLantern(s: number, tex: THREE.Texture): { group: THREE.Group; lights: THREE.MeshBasicMaterial; glow: THREE.SpriteMaterial } {
  const g = new THREE.Group();
  const bell = new THREE.Mesh(
    new THREE.SphereGeometry(s * 0.34, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0xd9eefc, roughness: 0.25, metalness: 0.3, emissive: 0x6a7cff, emissiveIntensity: 0.55 }),
  );
  bell.rotation.x = -Math.PI / 2; // dome faces forward
  g.add(bell);
  const fronds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const f = new THREE.CylinderGeometry(s * 0.012, s * 0.004, s * 0.6, 4);
    f.rotateX(Math.PI / 2);
    f.translate(Math.cos(a) * s * 0.2, Math.sin(a) * s * 0.2, -s * 0.34);
    fronds.push(f);
  }
  const ring = new THREE.TorusGeometry(s * 0.3, s * 0.02, 6, 28);
  fronds.push(ring);
  g.add(new THREE.Mesh(merge(fronds), new THREE.MeshStandardMaterial({ color: 0x8fa3d6, roughness: 0.4, metalness: 0.6 })));
  const lightParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    lightParts.push(new THREE.SphereGeometry(s * 0.035, 6, 5).translate(Math.cos(a) * s * 0.33, Math.sin(a) * s * 0.33, 0));
  }
  const lights = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.1, 2.2) });
  g.add(new THREE.Mesh(merge(lightParts), lights));
  const glowSprite = halo(tex, 0xa8b8ff, 0.55, s * 1.8);
  g.add(glowSprite);
  return { group: g, lights, glow: glowSprite.material };
}

/** Mine — a spiked ball. The blinking light's material is per mine, so the
 *  caller adds it to each copy. */
export function buildMine(s: number): THREE.Group {
  const g = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [new THREE.IcosahedronGeometry(s * 0.14, 0)];
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const pos = ico.getAttribute('position') as THREE.BufferAttribute;
  const seen = new Set<string>();
  const v = new THREE.Vector3();
  const upY = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const key = `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const spike = new THREE.ConeGeometry(s * 0.025, s * 0.12, 4);
    spike.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(upY, v));
    spike.translate(v.x * s * 0.17, v.y * s * 0.17, v.z * s * 0.17);
    parts.push(spike);
  }
  ico.dispose();
  g.add(new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ color: 0x4a4f44, roughness: 0.6, metalness: 0.7 })));
  return g;
}

/** Beacon — an alien buoy: a tall spire threaded through three rings, a
 *  light at its tip. Returns the rings (to turn) and the tip's glow. */
export function buildBeacon(s: number, tex: THREE.Texture): { group: THREE.Group; rings: THREE.Object3D[]; tip: THREE.SpriteMaterial } {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xa6b4b0, roughness: 0.3, metalness: 0.9, emissive: 0x1a4a40, emissiveIntensity: 0.6 });
  const spire = [
    new THREE.CylinderGeometry(s * 0.02, s * 0.06, s * 1.4, 6),
    new THREE.OctahedronGeometry(s * 0.1, 0).translate(0, -s * 0.72, 0),
  ];
  g.add(new THREE.Mesh(merge(spire), metal));
  const rings: THREE.Object3D[] = [];
  const ringGeo = new THREE.TorusGeometry(s * 0.3, s * 0.015, 5, 28);
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.9, 1.5) });
  for (let i = 0; i < 3; i++) {
    const r = new THREE.Mesh(ringGeo, ringMat);
    r.position.y = (i - 1) * s * 0.32;
    r.scale.setScalar(1 - Math.abs(i - 1) * 0.25);
    rings.push(r);
    g.add(r);
  }
  const tip = halo(tex, 0x7dffd0, 0.9, s * 0.9);
  tip.position.y = s * 0.75;
  g.add(tip);
  return { group: g, rings, tip: tip.material };
}
