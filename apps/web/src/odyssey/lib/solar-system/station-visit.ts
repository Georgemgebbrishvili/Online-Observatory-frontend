// Going inside a station and coming out again, the same on the Moon and on
// every world: the door's prompt on whatever can be entered, the fade, the
// rooms built behind it, and the walk indoors drawn in place of the ground
// outside (which costs nothing while nobody can see it).

import * as THREE from 'three';
import type { SurfaceHost } from '@/odyssey/lib/solar-system/surface-host';
import type { CameraRig } from '@/odyssey/lib/solar-system/moon-camera';
import type { BuildHandle } from '@/odyssey/lib/solar-system/build-mode';
import { isRoom, moduleSpec, rectDistance, rectOf } from '@/odyssey/lib/solar-system/build-rules';
import { loadInteriorKit, type InteriorKit } from '@/odyssey/lib/solar-system/interior-kit';
import { clusterOf, planInterior, type Exit, type Room } from '@/odyssey/lib/solar-system/interior-plan';
import { makeInteractions, type Interactable, type InteractionPrompt } from '@/odyssey/lib/solar-system/moon-interactions';
import { makeStationInside, type StationInside } from '@/odyssey/lib/solar-system/station-inside';
import { compileFor } from '@/odyssey/lib/solar-system/gpu-warm';
import type { LookScene } from '@/odyssey/lib/solar-system/post-look';
import { SKY_LAYER } from '@/odyssey/lib/solar-system/surface-orbit';
import { makeSlicer } from '@/odyssey/game/slice';

export interface VisitInput {
  moveX: number; moveY: number; jump: boolean; run: boolean; sprint: boolean; orbitDX: number; orbitDY: number; zoom: number;
  interact: boolean; use: boolean; viewToggle: boolean; viewCycle: boolean;
}

export interface StationVisitOptions {
  host: SurfaceHost;
  cam: CameraRig;
  build: BuildHandle | null;
  gravity: number;
  place: string;
  /** The world's own look, to go back to outside. */
  look: LookScene;
  groundAt: (x: number, z: number) => number;
  /** The world's own station: where its door is, and its rooms. */
  station?: { door: { x: number; z: number }; rooms: () => Room[] } | null;
  /** The crew are on foot and free to go in. */
  free: () => boolean;
  crew: () => THREE.Vector3;
  /** Left out of the view through the windows: the crew, their ghost of a module. */
  hide: () => (THREE.Object3D | null | undefined)[];
  onStep: () => void;
  onJob: (key: string) => void;
  onEnter: (own: boolean) => void;
  /** Out on the ground again, facing away from the door. */
  onLeave: (x: number, z: number, yaw: number) => void;
}

export interface StationVisit {
  /** Indoors, or on the way in or out: the visit has the frame. */
  readonly active: boolean;
  readonly inside: boolean;
  prompt: InteractionPrompt;
  interactables: Interactable[];
  /** A whole frame's work while `active`, up to but not including the draw. */
  frame: (dt: number, input: VisitInput) => void;
  /** Once a frame while not `active`: the light comes back after the way out. */
  idle: (dt: number) => void;
  /** Development: straight in, by the station's door or the first module built. */
  enter: () => boolean;
  walkTo: (x: number, z: number) => void;
  look: (dx: number, dz: number) => void;
  dispose: () => void;
}

const FADE = 0.35;
/** How near a wall the door is offered, m. */
const REACH = 1.9;

export function makeStationVisit(o: StationVisitOptions): StationVisit {
  const { host, cam } = o;
  const { renderer, scene, camera, post, sun } = host;
  const interactions = makeInteractions();
  let kit: Promise<InteriorKit> | null = null;
  const needKit = () => {
    kit ??= loadInteriorKit('rooms');
    kit.catch(() => { kit = null; });
    return kit;
  };
  let phase: 'out' | 'entering' | 'building' | 'in' | 'leaving' = 'out';
  let fade = 0;
  let room: StationInside | null = null;
  let cube: THREE.WebGLCubeRenderTarget | null = null;
  let rooms: Room[] = [];
  let own = false;
  let gone = false;
  let asked = false;
  let exit: Exit | null = null;
  let jumpWas = false;
  const saved = { near: camera.near, sun: 0, yaw: 0 };

  /** The ground as the windows see it, from inside the walls. */
  const photograph = (list: Room[]) => {
    const x = list.reduce((s, r) => s + (r.minX + r.maxX) / 2, 0) / list.length; const z = list.reduce((s, r) => s + (r.minZ + r.maxZ) / 2, 0) / list.length;
    cube ??= new THREE.WebGLCubeRenderTarget(host.lite ? 512 : 1024, { type: THREE.HalfFloatType });
    const eye = new THREE.CubeCamera(0.5, camera.far, cube);
    eye.layers.enable(SKY_LAYER);
    eye.position.set(x, o.groundAt(x, z) + 2, z);
    const hidden = o.hide().filter((h): h is THREE.Object3D => !!h?.visible);
    for (const h of hidden) h.visible = false;
    eye.update(renderer, scene);
    for (const h of hidden) h.visible = true;
  };

  const buildInside = async () => {
    phase = 'building';
    try {
      const k = await needKit();
      if (gone) return;
      photograph(rooms);
      const plan = planInterior(rooms);
      const made = await makeStationInside({
        kit: k, plan, renderer, outside: cube!.texture, gravity: o.gravity, place: o.place,
        onStep: o.onStep, onJob: o.onJob, onLeave: (e) => { if (phase === 'in') { exit = e; phase = 'leaving'; } }, slice: makeSlicer(12),
      });
      if (gone) { made.dispose(); return; }
      await Promise.race([compileFor(renderer, post.drawTarget(), () => renderer.compileAsync(made.scene, camera)), new Promise((r) => setTimeout(r, 6000))]);
      if (gone) { made.dispose(); return; }
      room = made;
      for (const i of made.interactables) interactions.add(i);
      const from = o.crew();
      const near = plan.exits.reduce((a, b) => (Math.hypot(b.outX - from.x, b.outZ - from.z) < Math.hypot(a.outX - from.x, a.outZ - from.z) ? b : a));
      cam.yaw = made.arrive(near);
      cam.lookPitch = 0;
      saved.near = camera.near;
      saved.sun = sun.intensity;
      sun.intensity = 0;
      camera.near = 0.04;
      camera.updateProjectionMatrix();
      post.setHelmet(0);
      post.setScene(made.scene);
      post.setLookScene('station');
      phase = 'in';
      o.onEnter(own);
    } catch (e) {
      console.error('[station] could not open the door', e);
      phase = 'out';
    }
  };

  const goIn = (list: Room[], mine: boolean) => {
    if (phase !== 'out' || asked || list.length === 0) return;
    asked = true;
    // The view goes dark once the rooms are here to go to, not while they download.
    needKit().then(() => {
      asked = false;
      if (gone || !o.free()) return;
      rooms = list; own = mine;
      phase = 'entering';
    }, () => { asked = false; });
  };

  const outside = () => {
    if (!room) return;
    for (const i of room.interactables) interactions.remove(i.id);
    room.dispose();
    room = null;
    post.setScene(scene);
    post.setLookScene(o.look);
    sun.intensity = saved.sun;
    camera.near = saved.near;
    camera.updateProjectionMatrix();
    phase = 'out';
    const e = exit!;
    // A few steps clear of the door, so the camera behind has room, unless something stands there.
    const nx = -Math.sin(e.yaw); const nz = -Math.cos(e.yaw);
    const clear = (d: number) => !(o.build?.pieces() ?? []).some((p) => rectDistance(rectOf(moduleSpec(p.module)!, p.x, p.z, p.yaw), e.outX + nx * d, e.outZ + nz * d) < 1);
    const d = [3, 2, 1].find((k) => clear(k) && clear(k / 2)) ?? 0;
    o.onLeave(e.outX + nx * d, e.outZ + nz * d, e.yaw + Math.PI);
  };

  const nearest = () => {
    const c = o.crew();
    let best: ReturnType<BuildHandle['pieces']>[number] | null = null; let bestD = REACH;
    for (const p of o.build?.pieces() ?? []) {
      if (!isRoom(p.module)) continue;
      const d = rectDistance(rectOf(moduleSpec(p.module)!, p.x, p.z, p.yaw), c.x, c.z);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  };
  const clusterFrom = (p: NonNullable<ReturnType<typeof nearest>>) => clusterOf(o.build!.pieces().filter((q) => q.scope === p.scope), p);

  const door = o.station?.door;
  const interactables: Interactable[] = [
    ...(door ? [{
      id: 'enterStation', priority: 3, where: () => (o.free() ? { x: door.x, z: door.z, r: 4 } : null),
      kind: () => 'tap' as const, label: () => { void needKit(); return 'station.enter'; }, use: () => goIn(o.station!.rooms(), true),
    }] : []),
    {
      id: 'enterModule', priority: 3,
      where: () => { if (!o.build || o.build.telemetry.active || !o.free()) return null; const p = nearest(); const c = o.crew(); return p ? { x: c.x, z: c.z, r: 1 } : null; },
      kind: () => 'tap', label: () => { void needKit(); return 'station.enter'; }, use: () => { const p = nearest(); if (p) goIn(clusterFrom(p), false); },
    },
  ];

  return {
    get active() { return phase !== 'out'; },
    get inside() { return room !== null; },
    prompt: interactions.prompt,
    interactables,
    frame(dt, input) {
      const shut = phase !== 'in';
      fade = Math.min(1, Math.max(0, fade + (shut ? dt : -dt) / FADE));
      post.setBlack(fade);
      if (phase === 'entering' && fade >= 1) void buildInside();
      if (phase === 'leaving' && fade >= 1) { outside(); input.interact = false; return; }
      cam.update(dt);
      cam.orbit(input.orbitDX, input.orbitDY, true);
      input.orbitDX = input.orbitDY = input.zoom = 0;
      input.viewToggle = input.viewCycle = false;
      if (!room) { input.interact = false; return; }
      const s = Math.sin(cam.yaw); const c = Math.cos(cam.yaw);
      const live = phase === 'in' ? 1 : 0;
      room.update(dt, (input.moveX * c - input.moveY * s) * live, (-input.moveX * s - input.moveY * c) * live, input.run || input.sprint, input.jump && !jumpWas && live > 0);
      jumpWas = input.jump;
      interactions.update(dt, { x: room.walker.position.x, z: room.walker.position.z, yaw: cam.yaw + Math.PI, driving: false, press: input.interact && live > 0, held: input.use || input.interact });
      input.interact = false;
      cam.firstPerson(dt, room.eye, 0);
    },
    idle(dt) {
      if (fade <= 0) return;
      fade = Math.max(0, fade - dt / FADE);
      post.setBlack(fade);
    },
    enter() {
      if (o.station) { goIn(o.station.rooms(), true); return true; }
      const p = o.build?.pieces().find((q) => isRoom(q.module));
      if (!p) return false;
      goIn(clusterFrom(p), false);
      return true;
    },
    walkTo(x, z) { room?.walker.position.set(x, 0, z); },
    look(dx, dz) { cam.yaw = Math.atan2(-dx, -dz); },
    dispose() {
      gone = true;
      room?.dispose();
      room = null;
      cube?.dispose();
      void kit?.then((k) => k.dispose(), () => {});
    },
  };
}
