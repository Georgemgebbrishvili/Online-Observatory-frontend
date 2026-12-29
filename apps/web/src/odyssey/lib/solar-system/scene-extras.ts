import * as THREE from 'three';
import { disposePlanetTexture, makePlanetTextureLoader } from '@/odyssey/lib/solar-system/texture-load';
import { cachedTexture } from '@/odyssey/lib/solar-system/texture-cache';
import { currentQuality } from '@/odyssey/game/quality';
import { makeCraft, type Craft, type CraftKind } from '@/odyssey/lib/solar-system/space-models';
import { getSaturnRingStripTexture } from '@/odyssey/lib/solar-system/saturn-ring-strip';
import { GeoMoon } from 'astronomy-engine';
import {
  helioEqjToThree,
  sampleOrbitPath,
  worldRadiusForBody,
  type ScaleMode,
  type SolarBodyId,
} from '@/odyssey/lib/solar-system/ephemeris';

const SRGB = THREE.SRGBColorSpace;
const MS_DAY = 86_400_000;

/* ───────────────────────── orbit rings ───────────────────────── */

/**
 * True orbit paths — each line is the body's real heliocentric trajectory
 * sampled over one sidereal period, so Mercury's eccentric ellipse and
 * Pluto's inclined Neptune-crossing orbit render exactly as in space
 * (instead of the flat concentric circles a toy orrery would draw).
 */
export function makeOrbitRings(mode: ScaleMode, includePluto: boolean): THREE.Group {
  const group = new THREE.Group();
  group.name = 'orbitRings';

  const ids: Exclude<SolarBodyId, 'sun'>[] = [
    'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune',
  ];
  if (includePluto) ids.push('pluto');

  // Every path in one line-segment buffer: nine draws become one. Pluto's
  // ring is fainter, carried as a darker vertex colour under the shared opacity.
  const paths = ids.map((id) => sampleOrbitPath(id, mode));
  const segs = paths.reduce((n, pts) => n + pts.length, 0);
  const pos = new Float32Array(segs * 6);
  const col = new Float32Array(segs * 6);
  let k = 0;
  paths.forEach((pts, i) => {
    const shade = ids[i] === 'pluto' ? 0.1 / 0.13 : 1;
    for (let j = 0; j < pts.length; j++) {
      const a = pts[j];
      const b = pts[(j + 1) % pts.length];
      pos[k] = a.x; pos[k + 1] = a.y; pos[k + 2] = a.z;
      pos[k + 3] = b.x; pos[k + 4] = b.y; pos[k + 5] = b.z;
      for (let c = 0; c < 6; c++) col[k + c] = shade;
      k += 6;
    }
  });
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0x6b86c8,
    vertexColors: true,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
  });
  group.add(new THREE.LineSegments(geom, mat));
  return group;
}

/** Dim the orbit paths. They orient you from far out, but crossing the frame
 *  at close range they are just lines over the thing you came to look at. */
export function setOrbitRingsFade(group: THREE.Group, k: number) {
  group.visible = k > 0.02;
  if (!group.visible) return;
  for (const child of group.children) {
    const mat = (child as THREE.LineSegments).material as THREE.LineBasicMaterial;
    const base = (child.userData.baseOpacity as number | undefined) ?? mat.opacity;
    child.userData.baseOpacity = base;
    mat.opacity = base * k;
  }
}

export function disposeOrbitRings(group: THREE.Group) {
  group.traverse((o) => {
    if (o instanceof THREE.LineLoop || o instanceof THREE.Line) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
}

/* ───────────────────────── asteroid belt ───────────────────────── */

/** Below this many device pixels a GL point stops being drawn reliably. */
const MIN_POINT_PX = 1.6;

/**
 * PointsMaterial whose sprites never balloon when the camera flies close —
 * gl_PointSize is clamped to `maxPx` (device pixels), and optionally scaled
 * per-particle by an `aSize` attribute. Fixes the "giant bokeh blob" artifact
 * when the orbit camera passes through a particle field.
 *
 * It also holds every sprite at `MIN_POINT_PX` and pays the difference back
 * in opacity. Most of this sky is drawn below one pixel across (at a Retina
 * ratio the faintest stars work out near a tenth of one), and a GL point
 * narrower than a pixel is rasterised all or nothing depending on where its
 * centre happens to fall — so the whole field boils with the smallest camera
 * move, including over a planet's limb. That is the "sparkle". Holding the
 * floor and dimming instead leaves a steady, faint dot.
 */
export function clampedPointsMaterial(
  params: THREE.PointsMaterialParameters,
  maxPx: number,
  perParticleSize: boolean,
): THREE.PointsMaterial {
  const mat = new THREE.PointsMaterial(params);
  // Every star field shares this hook's source text, so without a key of
  // their own they would share one compiled program — and a field
  // without an aSize attribute bound to a program that reads it draws at
  // zero pixels.
  mat.customProgramCacheKey = () => `points-${maxPx}-${perParticleSize ? 'sized' : 'flat'}`;
  mat.onBeforeCompile = (shader) => {
    if (perParticleSize) {
      shader.vertexShader = shader.vertexShader
        .replace('uniform float size;', 'uniform float size;\nattribute float aSize;')
        .replace('gl_PointSize = size;', 'gl_PointSize = size * aSize;');
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vPointFade;')
      // Size attenuation is behind an #ifdef; seed the varying outside it so
      // it is always written.
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvPointFade = 1.0;')
      .replace(
        'if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );',
        `if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );
	gl_PointSize = min( gl_PointSize, ${maxPx.toFixed(1)} );
	vPointFade = clamp( gl_PointSize / ${MIN_POINT_PX.toFixed(1)}, 0.0, 1.0 );
	vPointFade *= vPointFade;
	gl_PointSize = max( gl_PointSize, ${MIN_POINT_PX.toFixed(1)} );`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPointFade;')
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        'vec4 diffuseColor = vec4( diffuse, opacity * vPointFade );',
      );
  };
  return mat;
}

function coolGlowSprite(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(224,242,255,0.95)');
  grad.addColorStop(0.3, 'rgba(150,200,255,0.45)');
  grad.addColorStop(1, 'rgba(120,170,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = SRGB;
  return t;
}

/* ───────────────────────── earth clouds + moon ───────────────────────── */

function cloudsTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 220; i++) {
    const cx = Math.random() * w;
    const cy = Math.pow(Math.random(), 0.7) * h;
    const rx = 30 + Math.random() * 70;
    const ry = 12 + Math.random() * 32;
    const alpha = 0.18 + Math.random() * 0.34;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.5, `rgba(255,255,255,${alpha * 0.4})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = SRGB;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

export interface EarthExtrasHandle {
  cloudMesh: THREE.Mesh;
  atmosphereMesh: THREE.Mesh;
  moonGroup: THREE.Group;
  moonMesh: THREE.Mesh;
  /** `dtSec` drives the real-time weather (lightning); epoch drives orbits. */
  update: (epochMs: number, dtSec: number) => void;
  dispose: () => void;
}

function moonTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#b6b1a8';
  ctx.fillRect(0, 0, w, h);
  // Noise.
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 28;
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
  // Craters.
  for (let i = 0; i < 110; i++) {
    const cx = Math.random() * w;
    const cy = Math.random() * h;
    const r = 3 + Math.random() * 14;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(40,38,34,0.55)');
    g.addColorStop(0.7, 'rgba(80,76,70,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Maria.
  ctx.fillStyle = 'rgba(60,58,55,0.32)';
  for (let i = 0; i < 8; i++) {
    const cx = Math.random() * w;
    const cy = Math.random() * h;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 25 + Math.random() * 45, 14 + Math.random() * 28, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = SRGB;
  return tex;
}

const ATMOSPHERE_VERT = `
  varying vec3 vWorldPos;
  varying vec3 vCenter;
  varying float vScale;
  void main() {
    vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
    vCenter = modelMatrix[3].xyz;
    vScale = length(modelMatrix[0].xyz);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
  }
`;

// The limb as a column of air: each pixel's ray passes the planet at some
// height over the ground, and the air it crosses there falls off
// exponentially with that height, so the glow is brightest at the ground
// and thins out to nothing at the shell (no drawn edge). It is lit by the
// sun where that closest point is, past the terminator by a little (the
// light bends and scatters round), reddened along the way there, and when
// the planet stands between the camera and the sun the forward-scattering
// haze lights the whole ring gold: sunrise seen from orbit. The Sun sits at
// the scene origin.
const ATMOSPHERE_FRAG = `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uR;
  uniform float uTop;
  varying vec3 vWorldPos;
  varying vec3 vCenter;
  varying float vScale;
  void main() {
    float R = uR * vScale;
    float top = uTop * vScale;
    vec3 v = normalize(vWorldPos - cameraPosition);
    vec3 toC = vCenter - cameraPosition;
    float tc = max(dot(toC, v), 0.0);
    vec3 p = cameraPosition + v * tc - vCenter;
    float h = max(length(p) - R, 0.0);
    float H = (top - R) * 0.38;
    float column = exp(-h / H);
    vec3 sunDir = normalize(-vCenter);
    float mu = dot(normalize(p), sunDir);
    float lit = smoothstep(-0.28, 0.25, mu);
    float dusk = smoothstep(0.45, -0.05, mu) * lit;
    vec3 col = mix(uColor, vec3(1.0, 0.42, 0.16) * (0.6 + length(uColor) * 0.4), dusk * 0.8);
    // Forward scattering (Henyey-Greenstein, g 0.7) toward the sun behind the planet.
    float c = dot(v, sunDir);
    float k = 1.0 + 0.49 - 1.4 * c;
    float mie = 0.0408 / (k * sqrt(k)) * smoothstep(-0.2, 0.1, mu + 0.25);
    vec3 glow = col * lit * 1.25 + vec3(1.0, 0.78, 0.5) * mie * 1.6;
    float a = column * (1.0 - smoothstep(0.0, 1.0, h / max(top - R, 1e-5)));
    gl_FragColor = vec4(glow * a * uIntensity, a);
  }
`;

export function makeAtmosphereShell(planetRadius: number, color: number, scale = 1.06, intensity = 1.2, power = 2.2): THREE.Mesh {
  const geom = new THREE.SphereGeometry(planetRadius * scale, 48, 48);
  const c = new THREE.Color(color);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Vector3(c.r, c.g, c.b) },
      // A softer power once read as a thicker air: the same here, a deeper column.
      uIntensity: { value: intensity * (0.5 + 2.2 / Math.max(power, 1) * 0.35) },
      uR: { value: planetRadius },
      uTop: { value: planetRadius * scale },
    },
    vertexShader: ATMOSPHERE_VERT,
    fragmentShader: ATMOSPHERE_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.userData.isAtmosphere = true;
  return mesh;
}

export function disposeAtmosphereShell(mesh: THREE.Mesh) {
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
}

export function makeEarthExtras(earthRadius: number, lite: boolean): EarthExtrasHandle {
  // Cloud layer — procedural fallback swaps to the real NASA-derived
  // satellite cloud composite once it loads.
  const cloudsTex = cachedTexture('earth-clouds', cloudsTexture);
  const cloudGeom = new THREE.SphereGeometry(earthRadius * 1.013, lite ? 48 : 72, lite ? 48 : 72);
  const cloudMat = new THREE.MeshStandardMaterial({
    map: cloudsTex,
    alphaMap: cloudsTex,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    roughness: 1,
    metalness: 0,
  });
  const cloudMesh = new THREE.Mesh(cloudGeom, cloudMat);
  cloudMesh.userData.isClouds = true;

  const mapLoader = makePlanetTextureLoader();
  let realCloudsTex: THREE.Texture | null = null;
  // Set on dispose: a map that arrives after the scene went is freed, not attached to a dead material.
  let disposed = false;
  mapLoader.load('/odyssey/solar-system/planets/earth-clouds.jpg', (tex) => {
    if (disposed) { disposePlanetTexture(tex); return; }
    tex.colorSpace = SRGB;
    tex.wrapS = THREE.RepeatWrapping;
    realCloudsTex = tex;
    cloudMat.map = tex;
    cloudMat.alphaMap = tex; // clouds-on-black composite doubles as alpha
    cloudMat.needsUpdate = true;
  });

  // Thunderstorms — small flash sprites parked inside the cloud layer.
  // Each storm cell flickers 2–3 times, goes dark, then re-arms elsewhere
  // on its own schedule, the way lightning looks from orbit.
  const STORM_N = lite ? 3 : 6;
  const stormTex = coolGlowSprite(); // cool white-blue glow — reads as lightning
  const storms: {
    sprite: THREE.Sprite;
    mat: THREE.SpriteMaterial;
    wait: number;
    burst: number; // >0 while flickering
  }[] = [];
  const placeStorm = (spr: THREE.Sprite) => {
    // Bias toward the tropics where thunderstorms actually cluster.
    const lat = (Math.random() + Math.random() - 1) * 0.62; // ±~35°
    const lon = Math.random() * Math.PI * 2;
    const r = earthRadius * 1.015;
    spr.position.set(
      r * Math.cos(lat) * Math.cos(lon),
      r * Math.sin(lat),
      r * Math.cos(lat) * Math.sin(lon),
    );
  };
  for (let i = 0; i < STORM_N; i++) {
    const mat = new THREE.SpriteMaterial({
      map: stormTex,
      color: new THREE.Color(0.85, 0.9, 1.0),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.setScalar(earthRadius * 0.14);
    placeStorm(sprite);
    cloudMesh.add(sprite); // rides the cloud layer's rotation
    storms.push({ sprite, mat, wait: 1 + Math.random() * 5, burst: 0 });
  }

  // Atmosphere fresnel shell
  const atmosphereMesh = makeAtmosphereShell(earthRadius, 0x6ab7ff, 1.075, 1.5, 2.6);

  // Moon — orbiting parent group; group orbits, moon spins. The procedural
  // fallback texture swaps to the real NASA LRO-derived global map on load,
  // so Mare Tranquillitatis and Tycho's rays sit where they belong.
  const moonGroup = new THREE.Group();
  moonGroup.name = 'moonGroup';
  const moonTex = cachedTexture('moon', moonTexture);
  const moonRadius = earthRadius * 0.273;
  const moonGeom = new THREE.SphereGeometry(moonRadius, lite ? 32 : 48, lite ? 32 : 48);
  const moonMat = new THREE.MeshStandardMaterial({
    map: moonTex,
    roughness: 0.96,
    metalness: 0,
  });
  let realMoonTex: THREE.Texture | null = null;
  mapLoader.load('/odyssey/solar-system/planets/moon.jpg', (tex) => {
    if (disposed) { disposePlanetTexture(tex); return; }
    tex.colorSpace = SRGB;
    realMoonTex = tex;
    moonMat.map = tex;
    moonMat.needsUpdate = true;
  });
  const moonMesh = new THREE.Mesh(moonGeom, moonMat);
  // Distance: in real life ≈ 30 Earth diameters, but compressed for visibility.
  const moonDist = earthRadius * 4.2;
  moonMesh.position.set(moonDist, 0, 0);
  moonGroup.add(moonMesh);

  const moonDir = new THREE.Vector3();
  let lastEpoch = NaN;

  return {
    cloudMesh,
    atmosphereMesh,
    moonGroup,
    moonMesh,
    update(epochMs: number, dtSec: number) {
      if (epochMs !== lastEpoch) {
        lastEpoch = epochMs;
        // Cloud is a child of spinning Earth; set local rotation to a small drift
        // so world-space cloud motion = earth spin + slight delta (visual drift).
        cloudMesh.rotation.y = (epochMs / (86400 * 1000)) * Math.PI * 2 * 0.04;
        // Real geocentric Moon direction from the lunar ephemeris — phase,
        // 5.1° inclination, and node regression all come along for free.
        // Only the distance is compressed for visibility.
        moonDir.copy(helioEqjToThree(GeoMoon(new Date(epochMs)))).normalize();
        moonMesh.position.copy(moonDir).multiplyScalar(moonDist);
        // Tidally locked — keep the same hemisphere pointed at Earth.
        moonMesh.rotation.y = Math.atan2(-moonDir.z, -moonDir.x);
      }

      // Lightning — quick double/triple flickers, then a long dark rearm.
      for (const s of storms) {
        if (s.burst > 0) {
          s.burst -= dtSec;
          // Flicker envelope: a few sharp pulses across ~0.5 s.
          const p = Math.max(0, s.burst) * 14;
          s.mat.opacity = Math.max(0, Math.sin(p) * Math.sin(p * 2.7)) * 0.9;
          if (s.burst <= 0) {
            s.mat.opacity = 0;
            s.wait = 2 + Math.random() * 7;
            placeStorm(s.sprite);
          }
        } else {
          s.wait -= dtSec;
          if (s.wait <= 0) s.burst = 0.5;
        }
      }
    },
    dispose() {
      disposed = true;
      cloudGeom.dispose();
      cloudMat.dispose();
      cloudsTex.dispose();
      disposePlanetTexture(realCloudsTex);
      for (const s of storms) s.mat.dispose();
      stormTex.dispose();
      disposeAtmosphereShell(atmosphereMesh);
      moonGeom.dispose();
      moonMat.dispose();
      moonTex.dispose();
      disposePlanetTexture(realMoonTex);
    },
  };
}

/* ───────────────────────── sun corona + lens flare ───────────────────────── */

export interface SunExtrasHandle {
  group: THREE.Group;
  /** Pass `camera` to drive the directional lens flare (ghosts appear as the
   *  view swings toward the Sun). */
  update: (cameraPos: THREE.Vector3, sunPos: THREE.Vector3, dtSec: number, camera?: THREE.Camera) => void;
  dispose: () => void;
}

function lensFlareSprite(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255,240,200,0.95)');
  grad.addColorStop(0.18, 'rgba(255,200,120,0.55)');
  grad.addColorStop(0.5, 'rgba(255,140,60,0.18)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = SRGB;
  return t;
}

/**
 * Corona: the K-corona as a spacecraft actually records it — a smooth
 * luminous halo, brightest at the limb and falling off fast, with only a
 * faint large-scale streamer structure. Deliberately no hard rays: spikes
 * radiating from a star are a camera artefact, not something you would see.
 */
function coronaRaysTexture(): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);
  const cx = s / 2;
  const cy = s / 2;
  const img = ctx.createImageData(s, s);
  const R = s * 0.5;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = (x - cx) / R;
      const dy = (y - cy) / R;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      // Radial falloff of the corona's surface brightness.
      let b = Math.exp(-Math.pow(Math.max(r - 0.12, 0) * 3.6, 1.35));
      // Very broad, low-contrast streamer lobes — equatorial, as in reality.
      const a = Math.atan2(dy, dx);
      const streamer = 1 + 0.22 * Math.sin(a * 2) + 0.1 * Math.sin(a * 3 + 1.1);
      b *= streamer;
      // Feather the outer edge so the sprite never shows its bounds.
      b *= 1 - Math.pow(r, 6);
      const i = (y * s + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 214;
      img.data[i + 2] = 168;
      img.data[i + 3] = Math.round(Math.max(0, Math.min(1, b)) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = SRGB;
  return tex;
}

/** Glowing prominence loop — a fiery arc that stands on the solar limb. */
function prominenceTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  // Arch: half-ellipse from (0.2w, h) to (0.8w, h) peaking near y = 0.18h.
  const draw = (lw: number, alpha: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(w / 2, h, w * 0.3, h * 0.82, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
  };
  draw(18, 0.25, '#ff5a20');
  draw(10, 0.5, '#ff8a30');
  draw(5, 0.85, '#ffc060');
  draw(2, 1.0, '#fff0c0');
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = SRGB;
  return tex;
}

/** Elongated jet for eruptive flares. */
function flareJetTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, h, 0, 0);
  g.addColorStop(0, 'rgba(255,220,150,0.95)');
  g.addColorStop(0.35, 'rgba(255,150,60,0.55)');
  g.addColorStop(1, 'rgba(255,90,30,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h);
  ctx.quadraticCurveTo(w * 0.18, h * 0.45, w * 0.42, 0);
  ctx.lineTo(w * 0.58, 0);
  ctx.quadraticCurveTo(w * 0.82, h * 0.45, w * 0.5, h);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = SRGB;
  return tex;
}

export function makeSunExtras(sunRadius: number): SunExtrasHandle {
  const group = new THREE.Group();
  group.name = 'sunExtras';

  // ── Multi-layer corona: additive billboards, two of them slowly
  // counter-rotating streamer layers, all breathing on their own phase. ──
  const flareTex = cachedTexture('lens-flare', lensFlareSprite);
  const raysTex = cachedTexture('corona-rays', coronaRaysTexture);
  // Kept tight to the disc. A corona that reaches ten radii out is bigger
  // than the inner planets' orbits at this scale and simply erases whatever
  // you flew over to look at.
  const CORONA_SPECS = [
    { tex: flareTex, scale: 1.7, opacity: 0.55, color: 0xfff3e0, spin: 0 },
    { tex: raysTex, scale: 2.5, opacity: 0.32, color: 0xfff0dc, spin: 0.025 },
    { tex: raysTex, scale: 3.3, opacity: 0.17, color: 0xffe6c8, spin: -0.014 },
    { tex: flareTex, scale: 4.2, opacity: 0.12, color: 0xffd2a0, spin: 0 },
  ];
  const corona = CORONA_SPECS.map((spec, i) => {
    const mat = new THREE.SpriteMaterial({
      map: spec.tex,
      color: spec.color,
      transparent: true,
      opacity: spec.opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.name = 'sunCorona';
    sprite.scale.setScalar(sunRadius * spec.scale);
    group.add(sprite);
    return { sprite, mat, base: sunRadius * spec.scale, spin: spec.spin, phase: i * 1.7 };
  });

  // ── Prominence loops — fiery arcs anchored on the limb, carried around
  // by the Sun's slow rotation, each breathing on its own rhythm. ──
  const promTex = cachedTexture('prominence', prominenceTexture);
  const promGroup = new THREE.Group();
  promGroup.name = 'sunProminences';
  const proms: { pivot: THREE.Group; plane: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number; speed: number }[] = [];
  const promGeom = new THREE.PlaneGeometry(sunRadius * 0.44, sunRadius * 0.2);
  for (let i = 0; i < 4; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: promTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const plane = new THREE.Mesh(promGeom, mat);
    // Stand the arc on the limb: texture "up" points radially outward.
    plane.rotation.z = -Math.PI / 2;
    plane.position.x = sunRadius * 1.07;
    const pivot = new THREE.Group();
    pivot.rotation.y = (i / 4) * Math.PI * 2 + Math.random() * 0.8;
    pivot.rotation.z = (Math.random() - 0.5) * 1.1;
    pivot.add(plane);
    promGroup.add(pivot);
    proms.push({ pivot, plane, mat, phase: Math.random() * Math.PI * 2, speed: 0.5 + Math.random() * 0.5 });
  }

  // ── Eruptive flare — a jet that bursts from a random limb point every
  // several seconds, grows, and fades. ──
  const jetTex = cachedTexture('flare-jet', flareJetTexture);
  const jetMat = new THREE.MeshBasicMaterial({
    map: jetTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const jetGeom = new THREE.PlaneGeometry(sunRadius * 0.16, sunRadius * 0.42);
  const jet = new THREE.Mesh(jetGeom, jetMat);
  jet.rotation.z = -Math.PI / 2;
  jet.position.x = sunRadius * 1.1;
  const jetPivot = new THREE.Group();
  jetPivot.add(jet);
  promGroup.add(jetPivot);
  let flareClock = 3; // first eruption a few seconds in
  let flareT = -1;    // <0 = idle, otherwise seconds since eruption began
  const FLARE_DUR = 3.2;

  // ── Glare: a single soft bloom around the disc that strengthens as the
  // view swings toward the Sun. No ghost rings — coloured discs strung
  // across the frame are a camera defect, and they land on top of whatever
  // planet you came to look at. ──
  const flareMat = new THREE.SpriteMaterial({
    map: flareTex,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flare = new THREE.Sprite(flareMat);
  flare.scale.set(sunRadius * 3, sunRadius * 3, 1);
  flare.name = 'sunFlare';
  group.add(flare);
  group.add(promGroup);

  let pulse = 0;
  const camFwd = new THREE.Vector3();
  const toSun = new THREE.Vector3();

  return {
    group,
    update(cameraPos, sunPos, dtSec, camera) {
      pulse += dtSec * 0.8;
      group.position.copy(sunPos);
      for (const c of corona) {
        c.mat.rotation += c.spin * dtSec;
        c.sprite.scale.setScalar(c.base * (1 + Math.sin(pulse * 1.3 + c.phase) * 0.03));
      }
      // Flare scales with camera distance so it doesn't get monstrous at zoom-in.
      const dist = cameraPos.distanceTo(sunPos);
      const flareScale = THREE.MathUtils.clamp(dist * 0.12, sunRadius * 2.4, sunRadius * 7);
      flare.scale.set(flareScale, flareScale, 1);

      let vis = 0;
      if (camera && dist > 1e-6) {
        camera.getWorldDirection(camFwd);
        toSun.copy(sunPos).sub(cameraPos).divideScalar(dist);
        vis = THREE.MathUtils.smoothstep(camFwd.dot(toSun), 0.72, 0.97);
      }
      flareMat.opacity = 0.16 + 0.22 * vis;

      // Prominences are a close-range detail — from system distance the
      // flat arc planes would read as odd rings, so fade them out beyond
      // ~12 solar radii and let the corona carry the look.
      const promVis = THREE.MathUtils.clamp((sunRadius * 12 - dist) / (sunRadius * 6), 0, 1);
      promGroup.visible = promVis > 0.01;

      // Prominences ride the Sun's slow rotation and breathe individually.
      promGroup.rotation.y += dtSec * 0.02;
      for (const p of proms) {
        p.phase += dtSec * p.speed;
        const s = 1 + Math.sin(p.phase) * 0.18;
        p.plane.scale.set(1, s, 1);
        p.mat.opacity = (0.5 + 0.2 * Math.sin(p.phase * 0.7 + 1.3)) * promVis;
      }

      // Eruptive flare cycle: idle → burst (grow fast, fade out) → idle.
      if (flareT < 0) {
        flareClock -= dtSec;
        if (flareClock <= 0) {
          flareT = 0;
          jetPivot.rotation.y = Math.random() * Math.PI * 2;
          jetPivot.rotation.z = (Math.random() - 0.5) * 1.6;
        }
      } else {
        flareT += dtSec;
        const t = flareT / FLARE_DUR;
        if (t >= 1) {
          flareT = -1;
          flareClock = 6 + Math.random() * 9;
          jetMat.opacity = 0;
        } else {
          // Fast rise, slow decay.
          const env = t < 0.25 ? t / 0.25 : 1 - (t - 0.25) / 0.75;
          jetMat.opacity = env * 0.85 * promVis;
          const grow = 0.5 + Math.min(1, t * 2.2) * 0.9;
          jet.scale.set(1, grow, 1);
        }
      }
    },
    dispose() {
      for (const c of corona) c.mat.dispose();
      flareMat.dispose();
      flareTex.dispose();
      raysTex.dispose();
      promGeom.dispose();
      for (const p of proms) p.mat.dispose();
      promTex.dispose();
      jetGeom.dispose();
      jetMat.dispose();
      jetTex.dispose();
    },
  };
}

/* ───────────────────────── saturn particle rings ───────────────────────── */
/**
 * Particle-based Saturn ring system matching the home-page hero look:
 * 4–18k tiny disks with Cassini + Encke gaps, banded warm palette,
 * Keplerian angular drift entirely on the GPU. Replaces the flat
 * RingGeometry mesh so the rings feel like millions of icy pebbles when
 * the camera orbits close to Saturn.
 */
export interface SaturnRingsHandle {
  group: THREE.Group;
  /** `simSec` — simulation seconds (epoch-relative), so ring motion tracks sim speed. */
  update: (simSec: number) => void;
  dispose: () => void;
}

export function makeSaturnParticleRings(saturnRadius: number, lite: boolean): SaturnRingsHandle {
  // ── Banded ring plane — carries the photoreal look ──────────────
  const meshInner = saturnRadius * 1.11;
  const meshOuter = saturnRadius * 2.33;
  const ringGeom = new THREE.RingGeometry(meshInner, meshOuter, 256, 1);
  // RingGeometry UVs are planar; remap radially so the strip texture reads
  // as concentric bands.
  const posAttr2 = ringGeom.getAttribute('position') as THREE.BufferAttribute;
  const uvAttr = ringGeom.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < posAttr2.count; i++) {
    const len = Math.hypot(posAttr2.getX(i), posAttr2.getY(i));
    uvAttr.setXY(i, (len - meshInner) / (meshOuter - meshInner), 0.5);
  }
  // Lit ring plane: sunlit face bright, unlit face dimmer (light scattered
  // through the ice), and Saturn's globe casts a hard shadow across it.
  // The Sun sits at the scene origin; the planet centre is the mesh origin.
  const ringMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: getSaturnRingStripTexture() },
      uPlanetRadius: { value: saturnRadius },
    },
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNrm;
      varying vec3 vCenter;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNrm = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
        vCenter = modelMatrix[3].xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uPlanetRadius;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNrm;
      varying vec3 vCenter;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.01) discard;
        vec3 toSun = normalize(-vWorldPos);
        float facing = dot(vWorldNrm, toSun);
        // Which face are we looking at, and is it the sunlit one?
        float front = gl_FrontFacing ? 1.0 : -1.0;
        float sunlit = step(0.0, facing * front);
        float lambert = abs(facing);
        float light = mix(0.16 + 0.34 * lambert, 0.28 + 0.9 * lambert, sunlit);
        // Ice forward-scatters: looking through the unlit face toward the
        // Sun, the rings glow translucent instead of going dark.
        vec3 toEye = normalize(cameraPosition - vWorldPos);
        float forward = pow(max(dot(-toEye, toSun), 0.0), 6.0);
        light += (1.0 - sunlit) * forward * 0.9 * (1.0 - tex.a * 0.5);
        // Planet shadow: ray from this ring point toward the Sun vs the globe.
        vec3 d = vWorldPos - vCenter;
        float b = dot(d, toSun);
        float c = dot(d, d) - uPlanetRadius * uPlanetRadius;
        float disc = b * b - c;
        float shadow = 1.0;
        if (disc > 0.0) {
          float tHit = -b + sqrt(disc);
          if (tHit > 0.0) shadow = 0.08 + 0.92 * (1.0 - smoothstep(0.0, uPlanetRadius * 0.06, sqrt(disc)));
        }
        gl_FragColor = vec4(tex.rgb * light * shadow, tex.a);
      }
    `,
  });
  const ringMesh = new THREE.Mesh(ringGeom, ringMat);
  ringMesh.rotation.x = -Math.PI / 2; // lie in the equatorial plane
  ringMesh.renderOrder = 1;

  // ── Sparse ice-particle sparkle on top (close-range depth cue) ──
  const RING_COUNT = lite ? 1500 : 4500;
  // Real ring extents: C ring inner edge 1.24 R♄ → A ring outer edge 2.27 R♄.
  const innerR = saturnRadius * 1.239;
  const outerR = saturnRadius * 2.270;

  const yJitter = new Float32Array(RING_COUNT);
  const colors = new Float32Array(RING_COUNT * 3);
  const sizes = new Float32Array(RING_COUNT);
  const radii = new Float32Array(RING_COUNT);
  const baseAngles = new Float32Array(RING_COUNT);

  const palette = [
    new THREE.Color('#f5dcb6'),
    new THREE.Color('#e7c08c'),
    new THREE.Color('#d49a5e'),
    new THREE.Color('#fff3da'),
    new THREE.Color('#a87444'),
  ];

  let filled = 0;
  while (filled < RING_COUNT) {
    const t = Math.pow(Math.random(), 0.85);
    const r = innerR + t * (outerR - innerR);
    // Cassini division: 1.95–1.99 R♄. Encke gap: 2.214 R♄, 325 km wide.
    const cassini = Math.abs(r - saturnRadius * 1.97);
    if (cassini < saturnRadius * 0.04 && Math.random() < 0.88) continue;
    const encke = Math.abs(r - saturnRadius * 2.214);
    if (encke < saturnRadius * 0.006 && Math.random() < 0.92) continue;
    radii[filled] = r;
    baseAngles[filled] = Math.random() * Math.PI * 2;
    yJitter[filled] = (Math.random() - 0.5) * saturnRadius * 0.012;
    const c = palette[Math.floor(Math.random() * palette.length)];
    const shade = 0.6 + Math.random() * 0.5;
    colors[filled * 3 + 0] = c.r * shade;
    colors[filled * 3 + 1] = c.g * shade;
    colors[filled * 3 + 2] = c.b * shade;
    sizes[filled] = saturnRadius * (0.012 + Math.random() * 0.036);
    filled += 1;
  }

  const positions = new Float32Array(RING_COUNT * 3);
  for (let i = 0; i < RING_COUNT; i++) positions[i * 3 + 1] = yJitter[i];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
  geo.setAttribute('aBaseAngle', new THREE.BufferAttribute(baseAngles, 1));

  // Real ring dynamics: a particle at x Saturn radii orbits with period
  // T = 2π·√(x³·R³/GM) ≈ 4.2 h at the ring's inner edge. uOmegaScale folds the
  // scene-unit conversion in so the shader only needs pow(aRadius, -1.5).
  const RING_PERIOD_AT_1R_SEC = 15_096;
  const omegaScale = ((Math.PI * 2) / RING_PERIOD_AT_1R_SEC) * Math.pow(saturnRadius, 1.5);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: {
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1 },
      uTime: { value: 0 },
      uOmegaScale: { value: omegaScale },
    },
    vertexShader: /* glsl */ `
      attribute float size;
      attribute float aRadius;
      attribute float aBaseAngle;
      varying vec3 vColor;
      uniform float uPixelRatio;
      uniform float uTime;
      uniform float uOmegaScale;
      void main() {
        vColor = color;
        float a = aBaseAngle + uOmegaScale * pow(aRadius, -1.5) * uTime;
        vec3 pos = vec3(cos(a) * aRadius, position.y, sin(a) * aRadius);
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        gl_PointSize = max(1.0, size * uPixelRatio * (260.0 / max(0.0001, -mv.z)));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        float alpha = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vColor, alpha * 0.4);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'saturnParticleRings';
  points.renderOrder = 2;

  const group = new THREE.Group();
  group.name = 'saturnParticleRingsGroup';
  group.add(ringMesh);
  group.add(points);

  return {
    group,
    update(simSec: number) {
      mat.uniforms.uTime.value = simSec;
    },
    dispose() {
      ringGeom.dispose();
      ringMat.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}

/* ───────────────────────── uranus rings ───────────────────────── */
/**
 * Uranus's narrow, dark ring system — a faint inner band plus the dominant
 * ε ring at its real 2.0 R♅ radius. Added as children of the planet mesh so
 * they pick up the real 82° tilt (rings nearly face-on to the orbit plane).
 */
export function makeUranusRings(planetRadius: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'uranusRings';
  const defs = [
    { inner: 1.64, outer: 1.95, color: 0x8fa3ad, opacity: 0.06 },
    { inner: 1.99, outer: 2.04, color: 0xaebfc9, opacity: 0.24 },
  ];
  for (const d of defs) {
    const geom = new THREE.RingGeometry(planetRadius * d.inner, planetRadius * d.outer, 96);
    const mat = new THREE.MeshBasicMaterial({
      color: d.color,
      transparent: true,
      opacity: d.opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.rotation.x = Math.PI / 2;
    group.add(mesh);
  }
  return group;
}

/* ───────────────────────── auroras ───────────────────────── */
/**
 * Auroral ovals — glowing curtain cones ringing each magnetic pole, added as
 * children of the planet mesh so they inherit the real axial tilt and spin.
 * Earth's oval is offset ~11° from the spin axis (magnetic pole ≠ geographic
 * pole); the gas giants' ovals hug the poles tighter. Curtain rays drift
 * slowly and the whole oval breathes, like time-lapse footage from orbit.
 */
export interface AuroraHandle {
  group: THREE.Group;
  update: (dtSec: number) => void;
  dispose: () => void;
}

function auroraCurtainTexture(base: THREE.Color, top: THREE.Color): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let x = 0; x < w; x++) {
    // Smooth pseudo-random ray brightness along the oval.
    const ray =
      0.45 +
      0.3 * Math.sin(x * 0.23) * Math.sin(x * 0.071 + 2.1) +
      0.25 * Math.sin(x * 0.53 + 0.7);
    for (let y = 0; y < h; y++) {
      const v = y / h; // 0 = top of curtain, 1 = base
      const heightFade = Math.pow(v, 1.6);           // bright at the base
      const r = base.r * v + top.r * (1 - v);
      const g = base.g * v + top.g * (1 - v);
      const b = base.b * v + top.b * (1 - v);
      const a = Math.max(0, ray) * heightFade;
      const i = (y * w + x) * 4;
      img.data[i] = r * 255;
      img.data[i + 1] = g * 255;
      img.data[i + 2] = b * 255;
      img.data[i + 3] = a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = SRGB;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

const AURORA_VERT = `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorldPos = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

// Curtains that fold and ripple: rays along the oval, bunched by slow waves
// that travel round it, a sharp lower edge fading up into the top colour.
// Strongest on the night side, where they are seen against the dark; the
// Sun sits at the scene origin.
const AURORA_FRAG = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uBase;
  uniform vec3 uTop;
  uniform vec3 uPlanet;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  float h1(float n) { return fract(sin(n) * 43758.5453); }
  float n1(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
  void main() {
    float x = vUv.x * 6.2831853;
    float fold = vUv.x * 90.0 + 4.0 * sin(x * 2.0 + uTime * 0.13) + 2.2 * sin(x * 5.0 - uTime * 0.21);
    float rays = n1(fold + uTime * 0.5) * 0.65 + n1(fold * 3.1 - uTime * 0.9) * 0.35;
    rays = 0.25 + rays * rays * 2.0;
    float sheet = 0.35 + 0.65 * smoothstep(0.2, 0.9, n1(vUv.x * 14.0 + uTime * 0.05 + 0.6 * sin(uTime * 0.11)));
    float v = vUv.y;
    float base = smoothstep(0.0, 0.1, v) * exp(-v * 1.8);
    vec3 col = mix(uBase, uTop, smoothstep(0.2, 0.85, v));
    vec3 up = normalize(vWorldPos - uPlanet);
    float day = dot(up, normalize(-uPlanet));
    float dark = 0.2 + 0.8 * smoothstep(0.3, -0.15, day);
    float a = rays * sheet * base * dark * uOpacity;
    gl_FragColor = vec4(col * a * 7.0, a);
  }
`;

export function makeAurora(
  planetRadius: number,
  opts: {
    color: number;
    topColor?: number;
    latitudeDeg?: number;
    magneticTiltDeg?: number;
    intensity?: number;
  },
): AuroraHandle {
  const group = new THREE.Group();
  group.name = 'aurora';
  const lat = THREE.MathUtils.degToRad(opts.latitudeDeg ?? 70);
  const intensity = opts.intensity ?? 0.55;
  const top = opts.topColor ?? opts.color;
  // From `balanced` up the curtains move in the shader; `performance` keeps the scrolled texture.
  const animated = !currentQuality().lite;
  const tex = animated ? null : cachedTexture(`aurora:${opts.color}:${top}`, () => auroraCurtainTexture(new THREE.Color(opts.color), new THREE.Color(top)));
  const planetPos = new THREE.Vector3();
  const uniforms = animated ? {
    uTime: { value: Math.random() * 100 },
    uOpacity: { value: intensity },
    uBase: { value: new THREE.Color(opts.color) },
    uTop: { value: new THREE.Color(top) },
    uPlanet: { value: planetPos },
  } : null;

  const ringR = planetRadius * Math.cos(lat);
  const baseY = planetRadius * Math.sin(lat);
  const height = planetRadius * 0.16;
  const mats: THREE.Material[] = [];
  const basic: THREE.MeshBasicMaterial[] = [];
  const shared = uniforms ? new THREE.ShaderMaterial({
    uniforms, vertexShader: AURORA_VERT, fragmentShader: AURORA_FRAG,
    transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
  }) : null;
  if (shared) mats.push(shared);
  for (const side of [1, -1]) {
    const geom = new THREE.CylinderGeometry(ringR * 0.88, ringR, height, 48, 1, true);
    let mat: THREE.Material;
    if (shared) mat = shared;
    else {
      const m = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: intensity,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      basic.push(m);
      mats.push(m);
      mat = m;
    }
    const curtain = new THREE.Mesh(geom, mat);
    // The moving curtains stand clear of the ground: their bright lower edge
    // is the part worth seeing, and at 0.4 it sat under the surface.
    curtain.position.y = side * (baseY + height * (shared ? 0.66 : 0.4));
    if (side < 0) curtain.rotation.x = Math.PI;
    group.add(curtain);
  }

  // Magnetic axis offset from the spin axis.
  group.rotation.z = THREE.MathUtils.degToRad(opts.magneticTiltDeg ?? 0);

  let t = Math.random() * 10;
  return {
    group,
    update(dtSec: number) {
      t += dtSec;
      const breathe = 0.75 + 0.25 * Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1.2);
      if (uniforms) {
        uniforms.uTime.value += dtSec;
        uniforms.uOpacity.value = intensity * breathe;
        group.getWorldPosition(planetPos);
        return;
      }
      if (tex) tex.offset.x = t * 0.012; // rays drift along the oval
      for (const m of basic) m.opacity = intensity * breathe;
    },
    dispose() {
      for (const m of mats) m.dispose();
      group.children.forEach((ch) => {
        if (ch instanceof THREE.Mesh) ch.geometry.dispose();
      });
      tex?.dispose();
    },
  };
}

/* ───────────────────────── earth satellites ───────────────────────── */
/**
 * The real hardware around Earth — the ISS, Hubble, smallsats, a navigation
 * bird in MEO, a geostationary relay, and JWST holding station at the
 * Sun–Earth L2 point on the planet's shadow side. Deliberately tiny (the
 * station spans ~1/6 of the Moon's diameter here) and hugging the planet on
 * faint orbit rings, so they read as spacecraft, never as extra moons. The
 * named ones carry small mono labels. The station is modelled properly —
 * truss, arrays, radiators, module stack, forward docking port — because a
 * ship in Explore Mode can come alongside and berth on it. Epoch-driven like
 * everything else.
 */
export interface EarthSatellitesHandle {
  group: THREE.Group;
  /** The station node (local to `group`) and its collision radius. */
  station: THREE.Group;
  stationRadius: number;
  /** `earthPos` — Earth's heliocentric scene position (fixes JWST on the
   *  anti-sunward Sun–Earth line; the Sun sits at the scene origin). */
  update: (epochMs: number, earthPos: THREE.Vector3) => void;
  /** In Explore Mode the flight deck draws its own target brackets, so the
   *  sprite labels come off rather than doubling up on them, and the
   *  orbit rings with them. */
  setLabels: (visible: boolean) => void;
  dispose: () => void;
}

interface SatSpec {
  kind: 'station' | 'telescope' | 'smallsat' | 'nav' | 'geo' | 'jwst';
  label?: string;
  distMul: number;   // orbit radius ÷ Earth radius (compressed like the Moon)
  periodMin: number; // real orbital period in minutes
  incl: number;      // rad — 51.6° for the station, polar for one smallsat
  node: number;      // rad
  phase: number;     // rad
}

const SAT_SPECS: SatSpec[] = [
  { kind: 'station',   label: 'ISS',    distMul: 1.14, periodMin: 92,   incl: 0.90, node: 0.3, phase: 0.0 },
  { kind: 'telescope', label: 'HUBBLE', distMul: 1.2,  periodMin: 95,   incl: 0.50, node: 2.1, phase: 2.2 },
  { kind: 'smallsat',  distMul: 1.26, periodMin: 100,  incl: 1.70, node: 0.9, phase: 4.1 },
  { kind: 'nav',       distMul: 2.05, periodMin: 718,  incl: 0.96, node: 1.5, phase: 1.0 },
  { kind: 'smallsat',  distMul: 1.17, periodMin: 96,   incl: 0.60, node: 4.2, phase: 5.3 },
  { kind: 'smallsat',  distMul: 1.32, periodMin: 104,  incl: 0.20, node: 5.1, phase: 0.7 },
  { kind: 'geo',       distMul: 3.1,  periodMin: 1436, incl: 0.02, node: 0.0, phase: 3.0 },
  // JWST — no geocentric orbit; it rides the Sun–Earth line at L2, tracing
  // a slow halo loop around the point. periodMin here is the halo period.
  { kind: 'jwst', label: 'JWST', distMul: 5.8, periodMin: 6 * 30 * 24 * 60, incl: 0, node: 0, phase: 0 },
];

function satLabelSprite(text: string, earthRadius: number): {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  tex: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '500 30px "JetBrains Mono", "SF Mono", Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(196,210,236,0.9)';
  ctx.fillText(text, 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = SRGB;
  // depthTest stays ON so a label ducks behind Earth with its satellite
  // instead of floating over the planet's disk.
  const mat = new THREE.SpriteMaterial({
    map: tex, transparent: true, opacity: 0.9, depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(earthRadius * 1.1, earthRadius * 0.275, 1);
  sprite.center.set(0.5, -0.6); // float just above the spacecraft
  return { sprite, mat, tex };
}

export function makeEarthSatellites(earthRadius: number, lite: boolean): EarthSatellitesHandle {
  const group = new THREE.Group();
  group.name = 'earthSatellites';

  // Spans in Earth radii: far above scale, so they read as spacecraft.
  const MODELS: Record<SatSpec['kind'], [CraftKind, number]> = {
    station: ['iss', 0.17], telescope: ['hubble', 0.05], smallsat: ['satellite', 0.05],
    nav: ['satellite', 0.065], geo: ['satellite', 0.085], jwst: ['jwst', 0.08],
  };
  const crafts: Craft[] = [];

  const specs = lite
    ? SAT_SPECS.filter((s) => s.label || s.kind === 'geo')
    : SAT_SPECS;
  const recs: { node: THREE.Group; spec: SatSpec }[] = [];
  const labelTextures: THREE.CanvasTexture[] = [];
  const labelMats: THREE.SpriteMaterial[] = [];
  const ringMat = new THREE.LineBasicMaterial({
    color: 0x8fa8d8, transparent: true, opacity: 0.07, depthWrite: false,
  });
  // Every orbit ring in one line-segment buffer.
  const ringPts: number[] = [];

  for (const spec of specs) {
    const node = new THREE.Group();
    const craft = makeCraft(MODELS[spec.kind][0], earthRadius * MODELS[spec.kind][1]);
    crafts.push(craft);
    node.add(craft.group);
    // The mirror looks away from the Sun.
    if (spec.kind === 'jwst') craft.group.rotation.x = -Math.PI / 2;
    group.add(node);
    recs.push({ node, spec });

    if (spec.label) {
      const { sprite, mat, tex } = satLabelSprite(spec.label, earthRadius);
      labelTextures.push(tex);
      labelMats.push(mat);
      node.add(sprite);
    }

    // JWST holds the L2 point — no geocentric orbit ring to draw.
    if (spec.kind === 'jwst') continue;

    // Faint orbit ring — instantly says "spacecraft", not "moon".
    const SEG = 72;
    const r = earthRadius * spec.distMul;
    const sinI = Math.sin(spec.incl);
    const cosI = Math.cos(spec.incl);
    const sinN = Math.sin(spec.node);
    const cosN = Math.cos(spec.node);
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y2 = -z * sinI;
      const z2 = z * cosI;
      const px = x * cosN - z2 * sinN;
      const pz = x * sinN + z2 * cosN;
      // Each point but the first closes the previous segment and opens the next.
      if (i > 0) ringPts.push(px, y2, pz);
      if (i < SEG) ringPts.push(px, y2, pz);
    }
  }
  const ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ringPts), 3));
  const rings = new THREE.LineSegments(ringGeo, ringMat);
  group.add(rings);

  const antiSun = new THREE.Vector3();
  const haloA = new THREE.Vector3();
  const haloB = new THREE.Vector3();

  const stationRec = recs.find((r) => r.spec.kind === 'station') ?? recs[0];

  return {
    group,
    station: stationRec.node,
    stationRadius: earthRadius * 0.05,
    setLabels(visible: boolean) {
      for (const m of labelMats) m.visible = visible;
      rings.visible = visible;
    },
    update(epochMs: number, earthPos: THREE.Vector3) {
      for (const { node, spec } of recs) {
        if (spec.kind === 'jwst') {
          // L2 sits on the Sun–Earth line beyond Earth (Sun at the origin),
          // and the observatory traces a slow halo loop around the point.
          antiSun.copy(earthPos).normalize();
          const haloAng = (epochMs / (spec.periodMin * 60_000)) * Math.PI * 2;
          // Perpendicular frame for the halo circle.
          haloA.set(-antiSun.z, 0, antiSun.x).normalize();
          haloB.crossVectors(antiSun, haloA);
          node.position.copy(antiSun).multiplyScalar(earthRadius * spec.distMul)
            .addScaledVector(haloA, Math.cos(haloAng) * earthRadius * 0.5)
            .addScaledVector(haloB, Math.sin(haloAng) * earthRadius * 0.5);
          // Sunshield squarely between the mirror and the Sun.
          node.lookAt(node.position.x + antiSun.x, node.position.y + antiSun.y, node.position.z + antiSun.z);
          continue;
        }
        const a = spec.phase + (epochMs / (spec.periodMin * 60_000)) * Math.PI * 2;
        const r = earthRadius * spec.distMul;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        const y2 = -z * Math.sin(spec.incl);
        const z2 = z * Math.cos(spec.incl);
        node.position.set(
          x * Math.cos(spec.node) - z2 * Math.sin(spec.node),
          y2,
          x * Math.sin(spec.node) + z2 * Math.cos(spec.node),
        );
        // Keep the same face (and panel span) oriented along the orbit.
        node.rotation.y = -a;
      }
    },
    dispose() {
      for (const c of crafts) c.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      labelMats.forEach((m) => m.dispose());
      labelTextures.forEach((t) => t.dispose());
    },
  };
}

/* ───────────────────────── meteors over earth ───────────────────────── */
/**
 * Sporadic meteors burning up in Earth's upper atmosphere — the view a crew
 * on orbit actually gets: a white-hot head streaking along a great circle
 * just above the limb, leaving a short incandescent train that cools from
 * white through orange, then a final flare as the rock ablates away.
 * Real-time and decorative, like the rocket and the lightning.
 */
export interface MeteorsHandle {
  group: THREE.Group;
  update: (dtSec: number) => void;
  dispose: () => void;
}

export function makeMeteors(earthRadius: number): MeteorsHandle {
  const group = new THREE.Group();
  group.name = 'earthMeteors';

  const R = earthRadius * 1.05; // burn-up altitude, just above the clouds
  const tex = coolGlowSprite();

  interface Meteor {
    head: THREE.Sprite;
    headMat: THREE.SpriteMaterial;
    trail: THREE.Points;
    trailGeo: THREE.BufferGeometry;
    trailMat: THREE.PointsMaterial;
    trailAges: Float32Array;
    trailHead: number;
    n: THREE.Vector3;      // entry point normal
    tdir: THREE.Vector3;   // flight direction (tangent)
    age: number;           // <0 = idle
    dur: number;
    wait: number;
    emitAcc: number;
  }

  const TRAIL_N = 10;
  const meteors: Meteor[] = [];
  for (let i = 0; i < 2; i++) {
    const headMat = new THREE.SpriteMaterial({
      map: tex, color: new THREE.Color(1.0, 0.98, 0.92),
      transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const head = new THREE.Sprite(headMat);
    head.scale.setScalar(earthRadius * 0.05);
    group.add(head);

    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
    trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
    const trailMat = new THREE.PointsMaterial({
      map: tex, size: earthRadius * 0.04, vertexColors: true, transparent: true,
      opacity: 0.9, depthWrite: false, sizeAttenuation: true, blending: THREE.AdditiveBlending,
    });
    const trail = new THREE.Points(trailGeo, trailMat);
    group.add(trail);

    meteors.push({
      head, headMat, trail, trailGeo, trailMat,
      trailAges: new Float32Array(TRAIL_N).fill(Infinity),
      trailHead: 0,
      n: new THREE.Vector3(),
      tdir: new THREE.Vector3(),
      age: -1,
      dur: 0.8,
      wait: 2 + i * 5 + Math.random() * 4,
      emitAcc: 0,
    });
  }

  const pos = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  const headPos = (m: Meteor, out: THREE.Vector3) => {
    // Great-circle streak: ~0.9 rad of arc across the visible limb.
    const a = (m.age / m.dur) * 0.9;
    return out.copy(m.n).multiplyScalar(Math.cos(a)).addScaledVector(m.tdir, Math.sin(a)).multiplyScalar(R);
  };

  return {
    group,
    update(dtSec: number) {
      for (const m of meteors) {
        // Trail cools white → orange → gone in ~0.45 s.
        const tp = m.trailGeo.getAttribute('position') as THREE.BufferAttribute;
        const tc = m.trailGeo.getAttribute('color') as THREE.BufferAttribute;
        let live = false;
        for (let i = 0; i < TRAIL_N; i++) {
          m.trailAges[i] += dtSec;
          if (m.trailAges[i] > 0.45 + dtSec) continue;
          live = true;
          const fade = Math.max(0, 1 - m.trailAges[i] / 0.45);
          const cool = Math.min(1, m.trailAges[i] * 4);
          tc.setXYZ(i, fade, fade * (0.95 - cool * 0.4), fade * (0.85 - cool * 0.6));
        }
        if (live) tc.needsUpdate = true;

        if (m.age < 0) {
          m.wait -= dtSec;
          if (m.wait <= 0) {
            m.age = 0;
            m.dur = 0.6 + Math.random() * 0.5;
            m.n.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
            tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
            m.tdir.crossVectors(m.n, tmp).normalize();
            m.trailAges.fill(Infinity);
          }
          continue;
        }

        m.age += dtSec;
        if (m.age >= m.dur) {
          m.age = -1;
          m.wait = 3 + Math.random() * 6;
          m.headMat.opacity = 0;
          continue;
        }

        headPos(m, pos);
        m.head.position.copy(pos);
        const k = m.age / m.dur;
        // Ramp in fast, flare briefly at the end as the meteoroid breaks up.
        const flare = k > 0.82 ? 1.6 - (k - 0.82) * 4 : 1;
        m.headMat.opacity = Math.min(1, k * 8) * (1 - k) * 1.4 * flare;
        m.head.scale.setScalar(earthRadius * (0.04 + 0.03 * flare));

        m.emitAcc += dtSec;
        while (m.emitAcc > 0.03) {
          m.emitAcc -= 0.03;
          tp.setXYZ(m.trailHead, pos.x, pos.y, pos.z);
          m.trailAges[m.trailHead] = 0;
          m.trailHead = (m.trailHead + 1) % TRAIL_N;
        }
        tp.needsUpdate = true;
      }
    },
    dispose() {
      for (const m of meteors) {
        m.headMat.dispose();
        m.trailGeo.dispose();
        m.trailMat.dispose();
      }
      tex.dispose();
    },
  };
}

/* ───────────────────────── planetary moons ───────────────────────── */
/**
 * Named moons for the outer/terrestrial giants — Earth keeps its dedicated
 * Moon in `makeEarthExtras`; this covers everyone else. Each moon orbits in a
 * per-planet sub-group that the canvas keeps pinned to its planet's position,
 * so the moons follow the planet around the Sun without inheriting its spin.
 * Distances/radii are visually compressed (true ratios would put most moons
 * inside the planet sprite or off-screen) but the relative ordering, colour,
 * and Triton's retrograde motion are real.
 */
interface MoonSpec {
  planet: SolarBodyId;
  name: string;
  radiusMul: number;    // moon radius ÷ planet radius
  distMul: number;      // orbit radius ÷ planet radius
  inclination: number;  // rad
  phase: number;        // rad
  /** True sidereal orbital period in days (negative = retrograde). */
  periodDays: number;
  color: number;
  roughness: number;
}

const MOON_SPECS: MoonSpec[] = [
  // Mars — Phobos laps Mars 3×/day, faster than Mars rotates.
  { planet: 'mars', name: 'Phobos', radiusMul: 0.09, distMul: 1.9, inclination: 0.02, phase: 0.0, periodDays: 0.3189, color: 0x8a7d6e, roughness: 0.95 },
  { planet: 'mars', name: 'Deimos', radiusMul: 0.06, distMul: 2.7, inclination: 0.03, phase: 1.4, periodDays: 1.2624, color: 0x9b8d7c, roughness: 0.95 },
  // Jupiter — Galilean moons in their real 1:2:4 Laplace resonance.
  { planet: 'jupiter', name: 'Io',       radiusMul: 0.026, distMul: 1.7, inclination: 0.02, phase: 0.3, periodDays: 1.7691, color: 0xe6d24a, roughness: 0.80 },
  { planet: 'jupiter', name: 'Europa',   radiusMul: 0.022, distMul: 2.1, inclination: 0.02, phase: 2.0, periodDays: 3.5512, color: 0xd9cebb, roughness: 0.55 },
  { planet: 'jupiter', name: 'Ganymede', radiusMul: 0.037, distMul: 2.8, inclination: 0.03, phase: 3.6, periodDays: 7.1546, color: 0xa69884, roughness: 0.80 },
  { planet: 'jupiter', name: 'Callisto', radiusMul: 0.034, distMul: 3.7, inclination: 0.04, phase: 5.0, periodDays: 16.689, color: 0x726658, roughness: 0.90 },
  // Saturn — moons orbit clear of the rings (outer ring ≈ 2.27× radius)
  { planet: 'saturn', name: 'Titan', radiusMul: 0.040, distMul: 3.4, inclination: 0.05, phase: 0.8, periodDays: 15.945, color: 0xd1933a, roughness: 0.70 },
  { planet: 'saturn', name: 'Rhea',  radiusMul: 0.015, distMul: 2.8, inclination: 0.04, phase: 2.6, periodDays: 4.5182, color: 0xc7c0b2, roughness: 0.85 },
  // Uranus
  { planet: 'uranus', name: 'Titania', radiusMul: 0.030, distMul: 2.4, inclination: 0.06, phase: 1.0, periodDays: 8.7062, color: 0x9fb1b5, roughness: 0.85 },
  { planet: 'uranus', name: 'Oberon',  radiusMul: 0.028, distMul: 3.1, inclination: 0.06, phase: 3.3, periodDays: 13.463, color: 0x8b969a, roughness: 0.85 },
  // Neptune — Triton orbits retrograde
  { planet: 'neptune', name: 'Triton', radiusMul: 0.035, distMul: 2.6, inclination: 0.35, phase: 0.5, periodDays: -5.877, color: 0xd7c5c0, roughness: 0.70 },
  // Pluto — Charon is huge relative to its primary
  { planet: 'pluto', name: 'Charon', radiusMul: 0.50, distMul: 2.9, inclination: 0.20, phase: 1.2, periodDays: 6.3873, color: 0xb3a698, roughness: 0.90 },
];

export interface PlanetMoonsHandle {
  group: THREE.Group;
  /** Every moon with its planet, mesh (local to the planet's sub-group) and radius. */
  moons: { name: string; planet: SolarBodyId; mesh: THREE.Mesh; radius: number }[];
  /** Pins each planet's moon sub-group to its planet, then places every moon
   *  at its epoch-accurate orbital phase (real sidereal periods). */
  update: (epochMs: number, planetPos: (id: SolarBodyId) => THREE.Vector3 | null | undefined) => void;
  dispose: () => void;
}

export function makePlanetMoons(lite: boolean): PlanetMoonsHandle {
  const group = new THREE.Group();
  group.name = 'planetMoons';
  const segs = lite ? 16 : 24;

  const subgroups = new Map<SolarBodyId, THREE.Group>();
  const recs: { mesh: THREE.Mesh; spec: MoonSpec }[] = [];
  const geoms: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  for (const spec of MOON_SPECS) {
    let sub = subgroups.get(spec.planet);
    if (!sub) {
      sub = new THREE.Group();
      sub.visible = false;
      subgroups.set(spec.planet, sub);
      group.add(sub);
    }
    const pr = worldRadiusForBody(spec.planet);
    const geom = new THREE.SphereGeometry(pr * spec.radiusMul, segs, segs);
    const mat = new THREE.MeshStandardMaterial({
      color: spec.color,
      roughness: spec.roughness,
      metalness: 0.02,
    });
    geoms.push(geom);
    mats.push(mat);
    const mesh = new THREE.Mesh(geom, mat);
    sub.add(mesh);
    recs.push({ mesh, spec });
  }

  return {
    group,
    moons: recs.map((r) => ({
      name: r.spec.name,
      planet: r.spec.planet,
      mesh: r.mesh,
      radius: worldRadiusForBody(r.spec.planet) * r.spec.radiusMul,
    })),
    update(epochMs, planetPos) {
      subgroups.forEach((sub, id) => {
        const p = planetPos(id);
        if (p) {
          sub.visible = true;
          sub.position.copy(p);
        } else {
          sub.visible = false;
        }
      });
      for (const rec of recs) {
        const theta = rec.spec.phase + (epochMs / (Math.abs(rec.spec.periodDays) * MS_DAY)) * Math.PI * 2 * Math.sign(rec.spec.periodDays);
        const pr = worldRadiusForBody(rec.spec.planet);
        const r = pr * rec.spec.distMul;
        const x = Math.cos(theta) * r;
        const z = Math.sin(theta) * r;
        const sinI = Math.sin(rec.spec.inclination);
        const cosI = Math.cos(rec.spec.inclination);
        // Tilt the in-plane point about the X axis by the orbital inclination.
        rec.mesh.position.set(x, -z * sinI, z * cosI);
        rec.mesh.rotation.y = -theta; // tidally locked — same face toward the planet
      }
    },
    dispose() {
      geoms.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

