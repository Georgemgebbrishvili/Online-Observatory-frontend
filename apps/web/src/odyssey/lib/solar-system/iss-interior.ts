// Aboard the International Space Station: the modules of iss-plan laid out
// from the Blender racks, their lamps in the vertices, the Earth turning
// under the windows at the station's real rate, and a crew member with no
// weight in it. Nothing here falls: a push carries on until a wall or the
// thin drag of the cabin air stops it, and what is let go of stays there.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeSurfaceHost, type SurfaceHost } from '@/odyssey/lib/solar-system/surface-host';
import { loadInteriorKit, type InteriorKit, type Shade } from '@/odyssey/lib/solar-system/interior-kit';
import { animateScreens, makeInteriorScreens } from '@/odyssey/lib/solar-system/interior-screens';
import { planIss, RACK, type IssModule, type IssSection } from '@/odyssey/lib/solar-system/iss-plan';
import { drift, funnel, type Drifter } from '@/odyssey/lib/solar-system/interior-space';
import { makeSuitAudio } from '@/odyssey/lib/solar-system/moon-audio';
import type { FootInputs } from '@/odyssey/game/surface-controls';
import { getSettings } from '@/odyssey/game/settings';
import { makeSlicer } from '@/odyssey/game/slice';

const BODY = 0.28;
/** Pulling oneself along the rails, m/s², and the pace that settles to. */
const PUSH = 1.7; const DRAG = 0.55; const TOP = 1.7; const TOP_FAST = 3;
const EARTH_R = 1000; const ALTITUDE = 66; const ORBIT_S = 92 * 60;
const LOOK = 0.0022;

export interface IssInput extends FootInputs { roll: number }

export interface IssTelemetry {
  ready: boolean;
  module: IssModule;
  /** What is in reach, a key under solarSystem.station.act; '' for nothing. */
  act: string;
  readout: string;
  readoutHold: number;
  /** The crew member's own speed, m/s. */
  speed: number;
}

export interface IssHandle {
  input: IssInput;
  telemetry: IssTelemetry;
  startAudio: () => void;
  setPaused: (on: boolean) => void;
  /** Development: stand somewhere, looking some way. */
  goTo: (x: number, y: number, z: number, look: readonly [number, number, number], up?: readonly [number, number, number]) => void;
  perf: SurfaceHost['perf']['sample'];
  dispose: () => void;
}

const TINT: Partial<Record<IssModule, readonly [number, number, number]>> = { zarya: [1, 0.95, 0.84], zvezda: [1, 0.94, 0.82], cupola: [0.72, 0.86, 1] };

const shadeOf = (s: IssSection): Shade => {
  const lamps = s.pieces.filter((p) => p.piece === 'R_Light').map((p) => p.at.clone().addScaledVector(p.normal, 0.12));
  const [r, g, b] = TINT[s.id] ?? [1, 0.985, 0.95];
  const veg = s.pieces.find((p) => p.piece === 'R_Veg');
  const bay = s.id === 'tranquility' || s.id === 'cupola';
  return (x, y, z, nx, ny, nz, out) => {
    let e = 0;
    for (const l of lamps) {
      const dx = l.x - x; const dy = l.y - y; const dz = l.z - z;
      const d2 = dx * dx + dy * dy + dz * dz; const d = Math.sqrt(d2) + 1e-4;
      e += Math.max(0, ((nx * dx + ny * dy + nz * dz) / d) * 0.8 + 0.2) / (d2 + 0.5);
    }
    // White walls all round: the light that has bounced is most of it.
    let l = 0.36 + e * 0.38;
    if (s.id === 'cupola') l = 0.3 + 0.35 * Math.max(0, -ny);
    out.setRGB(r * l, g * l, b * l);
    // Earthlight, up through the seven windows.
    if (bay) { const k = Math.max(0, 0.25 - ny * 0.6) * Math.exp(-Math.max(0, y + 1.4) * 0.8) * 0.8; out.r += k * 0.5; out.g += k * 0.75; out.b += k; }
    if (veg) { const k = 0.3 / (0.4 + (veg.at.x - x) ** 2 + (veg.at.y - y) ** 2 + (veg.at.z - z) ** 2); out.r += k; out.g += k * 0.35; out.b += k * 0.85; }
  };
};

function makeEarth(lite: boolean) {
  const loader = new THREE.TextureLoader();
  const load = (n: string, srgb: boolean) => {
    const t = loader.load(`/odyssey/solar-system/planets/${n}.jpg`);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
    return t;
  };
  const uniforms = {
    uDay: { value: load(lite ? 'earth' : 'earth-4k', true) }, uNight: { value: load('earth-night', true) }, uClouds: { value: load('earth-clouds', false) },
    uSun: { value: new THREE.Vector3(0.45, 0.8, -0.4).normalize() }, uDrift: { value: 0 },
  };
  const noise = `
    float h( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
    float n3( vec3 x ) { vec3 i = floor( x ); vec3 f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
      return mix( mix( mix( h( i ), h( i + vec3( 1, 0, 0 ) ), f.x ), mix( h( i + vec3( 0, 1, 0 ) ), h( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
                  mix( mix( h( i + vec3( 0, 0, 1 ) ), h( i + vec3( 1, 0, 1 ) ), f.x ), mix( h( i + vec3( 0, 1, 1 ) ), h( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
    float fbm( vec3 p ) { float a = 0.5; float s = 0.0; for ( int k = 0; k < ${lite ? 4 : 6}; k ++ ) { s += a * n3( p ); p *= 2.07; a *= 0.5; } return s; }`;
  const globe = new THREE.Mesh(new THREE.SphereGeometry(EARTH_R, 128, 96), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec2 vUv; varying vec3 vObj; varying vec3 vW; varying vec3 vN; void main() { vUv = uv; vObj = normalize( position ); vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; vN = normalize( mat3( modelMatrix ) * position ); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform sampler2D uDay, uNight, uClouds; uniform vec3 uSun; uniform float uDrift; varying vec2 vUv; varying vec3 vObj; varying vec3 vW; varying vec3 vN; ${noise}
      void main() {
        vec3 n = normalize( vN ); vec3 v = normalize( cameraPosition - vW ); float mu = max( 0.0, dot( n, v ) );
        float d = dot( n, uSun ); float day = smoothstep( -0.08, 0.22, d );
        float fine = fbm( vObj * 260.0 );
        // A map pixel is 10 km: its coasts are frayed finer than it holds.
        vec2 fray = vec2( fine, fbm( vObj * 260.0 + 9.0 ) ) - 0.5;
        vec3 land = texture2D( uDay, vUv + fray * vec2( 0.0012, 0.0024 ) ).rgb;
        fine = mix( fine, fbm( vObj * 1500.0 ), 0.45 );
        float sea = smoothstep( 0.02, 0.16, land.b - land.r );
        land *= mix( vec3( 1.0 ), vec3( 0.42, 0.52, 0.66 ), sea );
        land = pow( land, vec3( 1.25 ) ) * ( 0.6 + 0.6 * fine );
        // The map's clouds are soft from up here: broken up into their own cells.
        float c = texture2D( uClouds, vUv + vec2( uDrift, 0.0 ) ).r;
        float cells = fbm( vObj * 95.0 + 3.0 ) * 0.62 + fine * 0.38;
        float cloud = smoothstep( 0.42, 0.86, c * 0.9 + ( cells - 0.5 ) * 1.05 * smoothstep( 0.04, 0.3, c ) );
        vec3 r = reflect( -uSun, n );
        float glint = pow( max( 0.0, dot( r, v ) ), 150.0 ) * sea * ( 1.0 - cloud );
        vec3 col = land * ( 0.05 + 1.25 * max( 0.0, d ) ) + vec3( 1.0, 0.9, 0.72 ) * glint * 0.8;
        col = mix( col, vec3( 0.95, 0.97, 1.0 ) * ( 0.04 + 1.35 * max( 0.0, d ) ) * ( 0.8 + 0.3 * cells ), cloud * 0.94 );
        col += texture2D( uNight, vUv ).rgb * ( 1.0 - day ) * ( 1.0 - cloud * 0.8 ) * 1.4;
        float air = pow( 1.0 - mu, 2.6 );
        col = mix( col, vec3( 0.28, 0.55, 1.0 ) * 1.1 * day, clamp( 0.06 * day + air * 0.8, 0.0, 0.9 ) );
        gl_FragColor = vec4( col, 1.0 );
      }`,
  }));
  const air = new THREE.Mesh(new THREE.SphereGeometry(EARTH_R * 1.014, 128, 64), new THREE.ShaderMaterial({
    uniforms: { uSun: uniforms.uSun }, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vW; varying vec3 vN; void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; vN = normalize( mat3( modelMatrix ) * position ); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uSun; varying vec3 vW; varying vec3 vN; void main() { vec3 v = normalize( vW - cameraPosition ); float k = clamp( dot( normalize( vN ), v ) / 0.165, 0.0, 1.0 ); float day = smoothstep( -0.15, 0.25, dot( normalize( vN ), uSun ) ); gl_FragColor = vec4( mix( vec3( 0.1, 0.32, 1.0 ), vec3( 0.55, 0.8, 1.0 ), k * k ) * pow( k, 2.4 ) * day * 1.3, 1.0 ); }`,
  }));
  const group = new THREE.Group();
  group.add(globe, air);
  // In over Italy, the track running north-east to Georgia.
  const spin = new THREE.Quaternion(); const axis = new THREE.Vector3(1, 0, 0);
  const spot = (lat: number, lon: number) => new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - lat), THREE.MathUtils.degToRad(lon + 90));
  const from = spot(38.5, 13.5);
  const ahead = spot(41.7, 44.8).projectOnPlane(from).normalize();
  globe.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(ahead, from), from, ahead.negate())).invert();
  return {
    group,
    update(dt: number, eye: THREE.Vector3) {
      // It goes with the eye: 35 m of station is nothing to 420 km.
      group.position.set(eye.x, eye.y - EARTH_R - ALTITUDE, eye.z);
      globe.quaternion.premultiply(spin.setFromAxisAngle(axis, (dt * Math.PI * 2) / ORBIT_S));
      uniforms.uDrift.value += dt * 2e-6;
    },
    dispose() {
      for (const m of [globe, air]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
      for (const t of [uniforms.uDay, uniforms.uNight, uniforms.uClouds]) t.value.dispose();
    },
  };
}

/** What has been let go of, and where: loose in the air, turning. */
const LOOSE: readonly [string, number, number, number][] = [
  ['F_Camera', 0.4, 0.3, 7.2], ['F_Pouch', -0.35, -0.2, 13.1], ['F_Pouch', 0.2, 0.45, 13.6], ['F_Apple', 0.1, 0.1, 14.6], ['F_Pen', -0.3, 0.25, 9.4], ['F_Tablet', 0.45, -0.1, 10.1],
  ['F_Bag', 0.3, -0.5, 19.5], ['F_Wrench', -0.4, 0.3, 21.3], ['F_Bag', -0.35, 0.5, 23.7], ['F_Pouch', 0.35, 0.1, 29.1], ['F_Pen', 4, 0.3, 2.2], ['F_Apple', -5, -0.3, 1.8], ['F_Tablet', -7.4, 0.2, 2.5], ['F_Camera', -4.6, 0.1, 14.5],
];

const JOBS: Record<string, string> = { R_Veg: 'plants', R_Tread: 'run', R_Galley: 'coffee', R_RusCtl: 'status' };

export async function makeIssInterior(mount: HTMLElement, o: { signal: AbortSignal; onReady: () => void; onLeave: () => void; onContextLost: () => void }): Promise<IssHandle> {
  const host = makeSurfaceHost(mount, { clearColor: 0x000000, exposure: 1, sun: { color: 0xffffff, intensity: 0 }, near: 0.04, far: 2400, look: 'station', onContextLost: o.onContextLost });
  const { scene, camera, renderer } = host;
  const undo: (() => void)[] = [];
  const release = () => { for (const u of undo.reverse()) u(); };
  try {
    const slice = makeSlicer(10, o.signal);
    const kit: InteriorKit = await loadInteriorKit('iss');
    undo.push(() => kit.dispose());
    await slice();
    const plan = planIss();
    const audio = makeSuitAudio(true);
    undo.push(() => audio.dispose());
    const time = { value: 0 };
    const screens = makeInteriorScreens('ISS');
    undo.push(() => screens.dispose());
    kit.setScreens(screens.texture);
    animateScreens(kit.materials.screen as THREE.MeshBasicMaterial, time);
    const white = new THREE.HemisphereLight(0xffffff, 0xc3c6cc, Math.PI);
    scene.add(white);
    for (const s of plan.sections) {
      scene.add(kit.lay(s.pieces, shadeOf(s)));
      await slice();
    }
    // Behind the seams between racks, so no daylight comes up through them.
    const strips: THREE.BufferGeometry[] = [];
    for (const { id, box: { min, max } } of plan.sections) {
      if (id === 'cupola') continue;
      const strip = (w: number, h: number, d: number, x: number, y: number, z: number) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); strips.push(g); };
      const [w, , d] = [max[0] - min[0], 0, max[2] - min[2]]; const cx = (min[0] + max[0]) / 2; const cz = (min[2] + max[2]) / 2;
      const long = d > w ? 2 : 0;
      for (const y of [min[1] - 0.05, max[1] + 0.05]) for (const s of [-1, 1]) {
        if (long === 2) strip(0.12, 0.12, d, cx + s * (w / 2 + 0.05), y, cz); else strip(w, 0.12, 0.12, cx, y, cz + s * (d / 2 + 0.05));
      }
      for (let i = 0; i <= Math.round(Math.max(w, d) / RACK); i++) {
        if (long === 2) strip(w, 0.02, 0.05, cx, min[1] - 0.03, min[2] + i * RACK); else strip(0.05, 0.02, d, min[0] + i * RACK, min[1] - 0.03, cz);
      }
    }
    const seams = new THREE.Mesh(mergeGeometries(strips), new THREE.MeshBasicMaterial({ color: 0x0b0d10 }));
    for (const g of strips) g.dispose();
    undo.push(() => { seams.geometry.dispose(); (seams.material as THREE.Material).dispose(); });
    scene.add(seams);
    // The rest of the station as the Cupola sees it: hulls, which from inside any other module are not there.
    const hulls = new THREE.Mesh(mergeGeometries(plan.sections.filter((s) => s.id !== 'cupola' && s.id !== 'tranquility').map(({ box: { min, max } }) => {
      const along = max[2] - min[2] > max[0] - min[0];
      const g = new THREE.CylinderGeometry(2.1, 2.1, along ? max[2] - min[2] : max[0] - min[0], 24);
      if (along) g.rotateX(Math.PI / 2); else g.rotateZ(Math.PI / 2);
      return g.translate((min[0] + max[0]) / 2, 0, (min[2] + max[2]) / 2);
    })), new THREE.MeshStandardMaterial({ color: 0xa9adb0, roughness: 0.6, metalness: 0.2 }));
    hulls.visible = false;
    undo.push(() => { hulls.geometry.dispose(); (hulls.material as THREE.Material).dispose(); });
    scene.add(hulls);
    const earth = makeEarth(host.lite);
    undo.push(() => earth.dispose());
    scene.add(earth.group);
    host.sun.castShadow = false;

    const one = new THREE.Matrix4();
    const lit: Shade = (_x, _y, _z, _a, ny, _c, out) => { out.setScalar(0.62 + 0.25 * ny); };
    const kinds = new Map<string, THREE.Group>();
    const loose = LOOSE.map(([piece, x, y, z], i) => {
      if (!kinds.has(piece)) kinds.set(piece, kit.lay([{ piece, matrix: one }], lit));
      const node = kinds.get(piece)!.clone();
      // Laid out for a room that never moves: these do.
      for (const c of node.children) c.matrixAutoUpdate = false;
      const body: Drifter = { position: new THREE.Vector3(x, y, z), velocity: new THREE.Vector3(Math.sin(i * 2.1), Math.sin(i * 3.7), Math.cos(i * 1.3)).multiplyScalar(0.02), radius: piece === 'F_Bag' ? 0.24 : 0.12 };
      const spin = new THREE.Vector3(Math.cos(i * 1.9), Math.sin(i * 2.3), Math.cos(i * 4.1)).multiplyScalar(0.25);
      node.quaternion.setFromEuler(new THREE.Euler(i, i * 2, i * 3));
      scene.add(node);
      return { node, body, spin };
    });

    // The racks shine with the station itself: one picture, from the middle of Destiny.
    const eye = new THREE.Vector3(0, 0, 8);
    earth.update(0, eye);
    const target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
    const probe = new THREE.CubeCamera(0.05, 2400, target);
    probe.position.copy(eye);
    probe.update(renderer, scene);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromCubemap(target.texture);
    pmrem.dispose();
    target.dispose();
    undo.push(() => env.dispose());
    scene.environment = env.texture;
    scene.environmentIntensity = 0.35;
    host.post.setHelmet(0);

    const reach: { at: THREE.Vector3; r: number; act: string }[] = [
      { at: plan.dock.clone(), r: 1.5, act: 'issLeave' },
      { at: plan.cupola.clone(), r: 1, act: 'cupola' },
      ...plan.sections.flatMap((s) => s.pieces.filter((p) => JOBS[p.piece] || (s.id === 'destiny' && p.piece === 'R_Exp')).map((p) => ({ at: p.at.clone().addScaledVector(p.normal, 0.8), r: 0.75, act: JOBS[p.piece] ?? 'experiment' }))),
    ];

    const input: IssInput = {
      moveX: 0, moveY: 0, jump: false, jet: false, descend: false, run: false, sprint: false, walk: false, crouch: false, use: false, throttle: 0,
      orbitDX: 0, orbitDY: 0, zoom: 0, interact: false, viewToggle: false, viewCycle: false, headlamp: false, shoulderSwap: false, roll: 0,
    };
    const telemetry: IssTelemetry = { ready: false, module: 'harmony', act: '', readout: '', readoutHold: 0, speed: 0 };
    const crew: Drifter = { position: plan.dock.clone(), velocity: new THREE.Vector3(0, 0, 0.35), radius: BODY };
    const facing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    const turn = new THREE.Vector3(); const want = new THREE.Vector3();
    const push = new THREE.Vector3(); const aim = new THREE.Vector3(); const none = new THREE.Vector3();
    const q = new THREE.Quaternion(); const v = new THREE.Vector3(); const up = new THREE.Vector3();
    const X = new THREE.Vector3(1, 0, 0); const Y = new THREE.Vector3(0, 1, 0); const Z = new THREE.Vector3(0, 0, 1);
    let sinceRoll = 9;

    const frame = (dt: number) => {
      time.value += dt;
      // The look: free in every direction, with a little of a body's weight behind it.
      const s = LOOK * (getSettings().sensitivity ?? 1);
      want.set(-input.orbitDY * s, -input.orbitDX * s, 0);
      input.orbitDX = input.orbitDY = input.zoom = 0;
      input.viewToggle = input.viewCycle = input.headlamp = input.shoulderSwap = false;
      facing.multiply(q.setFromAxisAngle(Y, want.y)).multiply(q.setFromAxisAngle(X, want.x));
      turn.z += (input.roll * 1.1 - turn.z) * (1 - Math.exp(-dt * 4));
      facing.multiply(q.setFromAxisAngle(Z, turn.z * dt));
      sinceRoll = input.roll ? 0 : sinceRoll + dt;
      // Left alone, the crew come round to the way up the racks are lettered.
      up.copy(Y).applyQuaternion(q.copy(facing).invert());
      const flat = Math.hypot(up.x, up.y);
      if (sinceRoll > 5 && flat > 0.35) facing.multiply(q.setFromAxisAngle(Z, -Math.atan2(up.x, up.y) * (1 - Math.exp(-dt * 0.9)) * Math.min(1, (flat - 0.35) * 3)));
      facing.normalize();

      push.set(input.moveX, (input.jump ? 1 : 0) - (input.descend || input.crouch ? 1 : 0), -input.moveY);
      const asked = push.lengthSq() > 0.01;
      if (push.lengthSq() > 1) push.normalize();
      const fast = input.sprint || input.run;
      push.applyQuaternion(facing).multiplyScalar(PUSH * (fast ? 1.8 : 1));
      if (asked) push.add(funnel(plan.space, crew.position, crew.velocity, aim));
      const before = crew.velocity.length();
      const hit = drift(crew, plan.space, dt, push, asked ? DRAG : DRAG * 0.45, 0.25, fast ? TOP_FAST : TOP);
      if (hit && before > 0.45) audio.step(Math.min(1, before * 0.35));
      telemetry.speed = crew.velocity.length();

      for (const l of loose) {
        // Brushed past, it is knocked on its way.
        v.subVectors(l.body.position, crew.position);
        const d = v.length();
        if (d < 0.42) { l.body.velocity.addScaledVector(v.divideScalar(d || 1), dt * 3).addScaledVector(crew.velocity, dt * 2); l.spin.addScaledVector(v, dt * 2); }
        drift(l.body, plan.space, dt, none, l.body.velocity.lengthSq() > 0.0009 ? 0.25 : 0, 0.6, 1.4);
        const w = l.spin.length();
        if (w > 1e-4) l.node.quaternion.premultiply(q.setFromAxisAngle(v.copy(l.spin).divideScalar(w), w * dt));
        l.node.position.copy(l.body.position);
      }

      const p = crew.position;
      for (const sec of plan.sections) if (p.x > sec.box.min[0] && p.x < sec.box.max[0] && p.y > sec.box.min[1] && p.y < sec.box.max[1] && p.z > sec.box.min[2] && p.z < sec.box.max[2]) telemetry.module = sec.id;
      hulls.visible = telemetry.module === 'cupola';
      let best = 9; telemetry.act = '';
      for (const r of reach) { const d = p.distanceTo(r.at) / r.r; if (d < 1 && d < best) { best = d; telemetry.act = r.act; } }
      if (input.interact && telemetry.act) {
        if (telemetry.act === 'issLeave') o.onLeave();
        else { telemetry.readout = telemetry.act; telemetry.readoutHold = 7; audio.bleep(); }
      }
      input.interact = false;
      telemetry.readoutHold = Math.max(0, telemetry.readoutHold - dt);
      if (telemetry.readoutHold <= 0) telemetry.readout = '';

      // Breathing, and nothing to brace against: the view is never quite still.
      camera.position.copy(p);
      const t = time.value;
      camera.position.y += Math.sin(t * 0.9) * 0.006;
      camera.quaternion.copy(facing).multiply(q.setFromAxisAngle(Z, Math.sin(t * 0.37) * 0.006));
      camera.updateMatrixWorld();
      earth.update(dt, camera.position);
      audio.update(dt, 0, false);
      audio.hum(1);
      host.render(dt);
    };
    camera.position.copy(crew.position);
    camera.quaternion.copy(facing);
    host.start(frame, () => { telemetry.ready = true; o.onReady(); });

    return {
      input, telemetry,
      startAudio: () => audio.start(),
      setPaused: host.setPaused,
      goTo(x, y, z, look, top = [0, 1, 0]) {
        crew.position.set(x, y, z); crew.velocity.set(0, 0, 0); sinceRoll = 0;
        facing.setFromRotationMatrix(new THREE.Matrix4().lookAt(none, v.set(...look), up.set(...top)));
      },
      perf: host.perf.sample,
      dispose: () => host.dispose(release),
    };
  } catch (e) {
    host.dispose(release);
    throw e;
  }
}
