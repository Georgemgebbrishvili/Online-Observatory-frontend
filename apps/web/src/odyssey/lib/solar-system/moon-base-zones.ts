// The working outpost around the base: each zone is a job the crew
// actually does. Power to the east (vertical tracking arrays, batteries, the
// conditioning cabinet), life support to the west (regolith in, oxygen and
// water out), comms to the north-east, the field lab west of the pad (the
// mission computer is indoors), the rover bay south-east, the telescope out
// on its own ground.
//
// Positions are world metres; the pad centre is PAD_CENTER (0, -6), the
// building's middle is at z = -26 and the ships land at z = 20.

import * as THREE from 'three';
import type { Collider } from '@/odyssey/lib/solar-system/moon-cosmonaut';
import type { Kit } from '@/odyssey/lib/solar-system/moon-kit';
import type { PointOfInterest } from '@/odyssey/lib/solar-system/moon-base';
import { acquireModel } from '@/odyssey/game/models';
import { TELESCOPE_PAD } from '@/odyssey/lib/solar-system/moon-terrain';
import { currentQuality } from '@/odyssey/game/quality';

/** The modular base kit: every piece a named root node (assets-src/blender/base_kit.py). */
const KIT_MODEL = '/odyssey/explore/models/base-kit.glb';
/** The telescope station: well away from the landing zone's dust. */
export const TELESCOPE_SITE = { x: TELESCOPE_PAD.x, z: TELESCOPE_PAD.z, yaw: 0.9 };

export interface Anchor { x: number; z: number; y: number; yaw: number }
export type AnchorId =
  | 'scienceTerminal' | 'sampleStore' | 'workbench'
  | 'powerCabinet' | 'faultyArray'
  | 'isruPanel' | 'commsControl'
  | 'charger' | 'serviceBay' | 'telescope';

/** A patch of regolith to darken (compacted, k < 0) or brighten (blasted, k > 0). */
export interface GroundMark { x: number; z: number; r: number; k: number }

export interface ZonesHandle {
  anchors: Record<AnchorId, Anchor>;
  /** Where the pieces of the base's own file go (moon-base). */
  sites: { name: 'Pad' | 'Isru' | 'Lab'; parent: THREE.Object3D }[];
  /** Where the crew walks every day, and where the rover has been. */
  paths: [number, number][][];
  tracks: [number, number][][];
  groundMarks: GroundMark[];
  /** The three tracking array heads; the middle one is the one that faults. */
  arrays: THREE.Object3D[];
  /** How far the faulty array is off the sun, rad. The power job zeroes it. */
  arrayFault: { yaw: number };
  /** How far the dish is off Earth, rad. The comms job zeroes it. */
  dishFault: { yaw: number; pitch: number };
  /** Status lamps a job can turn: 'ok' green, 'warn' amber, 'fault' red. */
  setStatus: (which: 'power' | 'comms' | 'isru' | 'charger', state: 'ok' | 'warn' | 'fault') => void;
  /** The base's power, 0 dark … 1 on: status lamps and the comms light scale by it. Set by moon-base. */
  power: { k: number };
  /** The telescope dome's shutters, opened or shut (they swing there). */
  setDome: (open: boolean) => void;
  /** The rover charger live: its ring pulses. */
  setCharging: (on: boolean) => void;
  update: (dt: number, t: number, earthDir: THREE.Vector3) => void;
  dispose: () => void;
}

const STATUS = { ok: 0x4dff88, warn: 0xffb347, fault: 0xff3b2e } as const;

export function buildZones(
  kit: Kit,
  group: THREE.Group,
  heightAt: (x: number, z: number) => number,
  colliders: Collider[],
  pois: PointOfInterest[],
  sunDir: THREE.Vector3,
): ZonesHandle {
  const m = kit.mat;
  const owned: THREE.Material[] = [];
  const own = <T extends THREE.Material>(x: T) => { owned.push(x); return x; };
  const statusMat = () => own(new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: new THREE.Color(STATUS.ok), emissiveIntensity: 1.8, roughness: 0.4 }));
  const status = { power: statusMat(), comms: statusMat(), isru: statusMat(), charger: statusMat() };
  const sites: ZonesHandle['sites'] = [];

  const place = (x: number, z: number, yaw = 0): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, heightAt(x, z), z);
    g.rotation.y = yaw;
    group.add(g);
    return g;
  };
  /** A point in a placed group's frame, in world metres. */
  const world = (g: THREE.Object3D, lx: number, lz: number) => {
    const c = Math.cos(g.rotation.y); const s = Math.sin(g.rotation.y);
    const x = g.position.x + lx * c + lz * s; const z = g.position.z - lx * s + lz * c;
    return { x, z };
  };
  const solid = (g: THREE.Object3D, lx: number, lz: number, r: number, h?: number) => { const p = world(g, lx, lz); colliders.push(h === undefined ? { x: p.x, z: p.z, r } : { x: p.x, z: p.z, r, h }); };
  const anchorAt = (g: THREE.Object3D, lx: number, lz: number, yaw = 0): Anchor => {
    const p = world(g, lx, lz);
    return { x: p.x, z: p.z, y: heightAt(p.x, p.z), yaw: g.rotation.y + yaw };
  };
  const poi = (id: string, g: THREE.Object3D, lx: number, lz: number, r: number) => { const p = world(g, lx, lz); pois.push({ id, x: p.x, z: p.z, r }); };
  /** A cable or pipe lying on the ground between world points. */
  const groundRun = (pts: [number, number][], r: number, mat: THREE.Material) => {
    kit.tube(group, pts.map(([x, z]) => [x, heightAt(x, z) + r + 0.02, z]), r, mat, pts.length * 10);
  };
  const noShadow = (o: THREE.Mesh) => { o.castShadow = false; return o; };
  // The base kit's pieces (assets-src/blender/base_kit.py): each placed as a
  // copy of its named node once the file is in; `onPlaced` wires its hinges.
  const kitSpots: { name: string; parent: THREE.Object3D; onPlaced?: (o: THREE.Object3D) => void }[] = [];
  const kitAt = (name: string, parent: THREE.Object3D, lx = 0, lz = 0, yaw = 0, onPlaced?: (o: THREE.Object3D) => void) => {
    const holder = new THREE.Group();
    holder.position.set(lx, 0, lz);
    holder.rotation.y = yaw;
    parent.add(holder);
    kitSpots.push({ name, parent: holder, onPlaced });
    return holder;
  };

  // ── Power: three vertical tracking arrays down a service corridor, the
  // battery units and the conditioning cabinet at its foot. ──
  const sunYaw = Math.atan2(sunDir.x, sunDir.z);
  const power = place(37, -12, 0);
  const arrays: THREE.Object3D[] = [];
  const sunTilt = -Math.asin(THREE.MathUtils.clamp(sunDir.y, -1, 1));
  for (let i = 0; i < 3; i++) {
    const lz = (i - 1) * 8.5;
    kitAt('SolarArray', power, 0, lz, 0, (o) => {
      const panel = o.getObjectByName('SolarArray_Panel');
      if (!panel) return;
      // Yaw turns the tilted panel: the tilt faces it up to the sun's height.
      panel.rotation.order = 'YXZ';
      panel.rotation.x = sunTilt;
      arrays[i] = panel;
    });
    solid(power, 0, lz, 1.2);
  }
  // Batteries and cabinet on the corridor side nearest the habitats.
  for (let i = 0; i < 2; i++) {
    kitAt('BatteryBank', power, -4.2, -5 + i * 3.2, Math.PI / 2);
    solid(power, -4.2, -5 + i * 3.2, 1.45);
  }
  const cabinet = new THREE.Group();
  cabinet.position.set(-4.2, 0, 2.6);
  cabinet.rotation.y = -Math.PI / 2;
  power.add(cabinet);
  kit.rbox(cabinet, 1.3, 1.9, 0.7, 0.05, m.shellDusty, 0, 0.95, 0);
  noShadow(kit.box(cabinet, 0.02, 1.6, 0.02, m.carbon, 0, 1.0, 0.36));
  noShadow(kit.box(cabinet, 0.5, 0.3, 0.02, m.screen, -0.3, 1.45, 0.36));
  noShadow(kit.box(cabinet, 0.12, 0.12, 0.03, status.power, 0.35, 1.5, 0.37));
  noShadow(kit.box(cabinet, 0.7, 0.2, 0.02, kit.label(['PCU-1 · ARRAY STRINGS A B C']), 0, 1.78, 0.36));
  kit.rbox(cabinet, 0.35, 0.3, 0.2, 0.03, m.carbon, 0.7, 0.25, 0.1);
  solid(power, -4.2, 2.6, 0.95);
  poi('solar', power, -4, 0, 10);
  const anchors = {} as Record<AnchorId, Anchor>;
  anchors.powerCabinet = anchorAt(power, -3.1, 2.6, -Math.PI / 2);
  anchors.faultyArray = anchorAt(power, -1.9, 0);

  // ── Life support: the regolith plant. A hopper takes regolith, the plant
  // bakes oxygen out of it, tanks hold what it makes, radiators dump its heat. ──
  const isru = place(-40, -14, 0.55);
  sites.push({ name: 'Isru', parent: isru });
  noShadow(kit.box(isru, 0.12, 0.12, 0.03, status.isru, 0.62, 1.5, 1.74));
  solid(isru, -1, 0, 1.9);
  solid(isru, 1, 0, 1.9);
  solid(isru, -3.3, 0.4, 1.4);
  solid(isru, 2.75, 0, 1.6);
  poi('tanks', isru, 0, 3, 7);
  anchors.isruPanel = anchorAt(isru, 0.3, 2.35, 0);

  // ── Comms: the high-gain dish on its pedestal, the electronics enclosure,
  // two whips and a beacon. ──
  const comms = place(22, -36, -0.4);
  let dishYaw: THREE.Object3D | null = null;
  let dishPitch: THREE.Object3D | null = null;
  kitAt('Dish', comms, 0, 0, 0, (o) => { dishYaw = o.getObjectByName('Dish_Yaw') ?? null; dishPitch = o.getObjectByName('Dish_Pitch') ?? null; });
  kitAt('CommsMast', comms, -3.4, -1.8, 0.3);
  solid(comms, -3.4, -1.8, 1.0);
  const enclosure = new THREE.Group();
  enclosure.position.set(2.1, 0, 1.2);
  comms.add(enclosure);
  kit.rbox(enclosure, 1.5, 1.2, 0.9, 0.06, m.blanket, 0, 0.62, 0);
  noShadow(kit.box(enclosure, 0.5, 0.3, 0.02, m.screen, -0.3, 0.8, 0.46));
  noShadow(kit.box(enclosure, 0.1, 0.1, 0.03, status.comms, 0.3, 0.9, 0.46));
  noShadow(kit.box(enclosure, 0.9, 0.18, 0.02, kit.label(['COMMS · S/Ka BAND']), 0, 1.1, 0.46));
  kit.cyl(enclosure, 0.015, 0.02, 2.4, m.steel, -0.55, 2.4, -0.25, 6);
  kit.cyl(enclosure, 0.015, 0.02, 1.8, m.steel, 0.55, 2.1, -0.25, 6);
  solid(comms, 0, 0, 1.6);
  solid(comms, 2.1, 1.2, 0.9);
  poi('dish', comms, 0, 3.5, 7);
  anchors.commsControl = anchorAt(comms, 2.1, 2.2, 0);
  groundRun([[22.5, -33.5], [14, -30], [5, -26]], 0.05, m.cable);

  // ── The field lab: a bench under its sun roof, the sealed sample store,
  // racks of cases. The mission computer is indoors (moon-base sets its anchor). ──
  const lab = place(-31, 6, -0.9);
  sites.push({ name: 'Lab', parent: lab });
  solid(lab, -0.7, 0, 0.75);
  solid(lab, 0.7, 0, 0.75);
  solid(lab, 3.35, -0.6, 0.9);
  for (const lx of [-0.8, 0.8]) solid(lab, lx, -2.4, 0.75);
  anchors.sampleStore = anchorAt(lab, 2.1, -0.6, 0);
  anchors.workbench = anchorAt(lab, 0, 1.2, 0);
  poi('science', lab, 0, 2.5, 7);
  groundRun([[-29, 5], [-24, -2], [-20, -8]], 0.05, m.cable);

  // ── The seismometer: well out on natural ground, away from the base's
  // own footfalls, under its thermal shroud with its own little panel. ──
  const seis = place(-48, 24, 0.4);
  noShadow(kit.mesh(seis, new THREE.ConeGeometry(0.75, 0.32, kit.seg(20), 1, true), m.blanket, 0, 0.16, 0));
  kit.cyl(seis, 0.2, 0.24, 0.16, m.carbon, 0, 0.08, 0, 14);
  kit.tube(seis, [[0.7, 0.03, 0], [1.3, 0.04, 0.3], [1.9, 0.04, 0.2]], 0.015, m.cable, 12);
  kit.rbox(seis, 0.34, 0.26, 0.26, 0.03, m.shell, 2.0, 0.13, 0.2);
  noShadow(kit.box(seis, 0.05, 0.05, 0.03, m.green, 2.0, 0.22, 0.34));
  const seisPanel = kit.box(seis, 0.8, 0.03, 0.5, m.solar, 2.0, 0.6, -0.5);
  seisPanel.rotation.x = -0.7;
  kit.cyl(seis, 0.02, 0.02, 0.55, m.steel, 2.0, 0.28, -0.4, 6);
  kit.cyl(seis, 0.012, 0.012, 1.2, m.orange, -0.9, 0.6, -0.6, 6);
  pois.push({ id: 'seismometer', x: -48, z: 24, r: 4 });

  // ── The rover bay: a marked stand and the charger. ──
  const bay = place(22, 10, -0.6);
  kitAt('Garage', bay, 0, 0, 0, (o) => {
    const door = o.getObjectByName('Garage_Door');
    if (door) door.position.y += 1.95;
    // The charger's lights are the charging status: they pulse while it charges.
    const charge = o.getObjectByName('Garage_Charge') as THREE.Mesh | undefined;
    if (charge?.isMesh) charge.material = status.charger;
  });
  // The garage walls: back and sides (the front is the open bay).
  for (const lx of [-3, -1, 1, 3]) solid(bay, lx, -3.3, 0.55);
  for (const lz of [-2, 0, 2]) { solid(bay, -4.1, lz, 0.5); solid(bay, 4.1, lz, 0.5); }
  for (const lx of [-1.95, 1.95]) noShadow(kit.box(bay, 0.14, 0.02, 5.8, m.hazard, lx, 0.012, 0));
  noShadow(kit.box(bay, 4.0, 0.02, 0.14, m.hazard, 0, 0.012, -2.9));
  noShadow(kit.box(bay, 1.2, 0.02, 0.5, m.hazard, 0, 0.012, -1.6));
  anchors.charger = anchorAt(bay, -2.2, -1.2, 0);
  anchors.serviceBay = anchorAt(bay, 0, 0, 0);
  pois.push({ id: 'logistics', x: 22, z: 10, r: 7 });

  // ── The landing zone: the lit pad. ──
  const lz = { x: 0, z: 20 };
  sites.push({ name: 'Pad', parent: place(lz.x, lz.z) });
  pois.push({ id: 'landingZone', x: lz.x, z: lz.z, r: 14 });

  // ── The telescope station: a deck, its dome, its mount. The
  // model comes from the base kit; the station's state is kept here. ──
  const scope = place(TELESCOPE_SITE.x, TELESCOPE_SITE.z, TELESCOPE_SITE.yaw);
  solid(scope, 0, 0, 3.2);
  poi('telescope', scope, 0, 4, 8);
  anchors.telescope = anchorAt(scope, 0, 3.4, Math.PI);
  const telescope = {
    open: false,
    /** 0 shut … 1 open, as drawn. */
    k: 0,
    shutters: [] as { node: THREE.Object3D; side: number }[],
    update(dt: number) {
      telescope.k += ((telescope.open ? 1 : 0) - telescope.k) * (1 - Math.exp(-dt * 0.9));
      for (const s of telescope.shutters) s.node.rotation.z = s.side * telescope.k * 1.45;
    },
  };

  // ── Cables from each zone to the building. ──
  groundRun([[33, -8], [31.5, -14], [30.5, -20]], 0.06, m.cable);
  groundRun([[-37, -13], [-33.5, -17], [-30.5, -21]], 0.06, m.cable);

  const groundMarks: GroundMark[] = [
    { x: lz.x, z: lz.z, r: 10, k: -0.07 },
    { x: lz.x, z: lz.z, r: 22, k: 0.05 },
    { x: 22, z: 10, r: 4.5, k: -0.06 },
    { x: -31, z: 6, r: 5, k: -0.05 },
    { x: -40, z: -14, r: 6, k: -0.05 },
    { x: 0, z: -4, r: 6, k: -0.05 },
  ];
  const paths: [number, number][][] = [
    [[-2, -5], [-14, 1], [-29, 4]],
    [[-3, -5], [-18, -5], [-36, -11]],
    [[3, -5], [18, -6], [32.5, -10]],
    [[17, -9], [22.5, -14], [32, -28], [25.5, -33]],
    [[3, -4], [10, 0], [19, 7]],
  ];
  const tracks: [number, number][][] = [
    [[22, 13], [16, 22], [2, 32], [-24, 42], [-60, 52], [-90, 60]],
    [[24, 7], [34, 4], [44, 12], [40, 26], [26, 22]],
    // Out to the telescope: round the south of the building.
    [[20, 6], [8, -1], [-12, 0], [-36, -4], [-50, -24], [-56, -39]],
  ];

  let disposed = false;
  // The kit's pieces, placed once the file is in: each a copy of its named node.
  kitAt('TelescopePlatform', scope, 0, 0, 0, (o) => {
    // The clamshell: the +X half opens with negative roll, the -X half positive.
    for (const [n, side] of [['Telescope_ShutterL', -1], ['Telescope_ShutterR', 1]] as const) {
      const node = o.getObjectByName(n);
      if (node) telescope.shutters.push({ node, side });
    }
  });

  // Floodlight masts over the working areas, beacons at the garage apron.
  for (const [x, z, yaw] of [[31, -3, -1.2], [-25, 11, 2.6]] as const) kitAt('LightMast', place(x, z), 0, 0, yaw);
  for (const lx of [-3, 3]) kitAt('NavBeacon', bay, lx, 4.6);

  let releaseKit: (() => void) | null = null;
  const kitPlaced: THREE.Object3D[] = [];
  // The kit's lamps are the base's own: they follow its power.
  let kitLamp: THREE.MeshStandardMaterial | null = null;
  let kitLampFull = 1;
  acquireModel(KIT_MODEL, true).then(({ scene, release }) => {
    if (disposed) { release(); return; }
    releaseKit = release;
    for (const spot of kitSpots) {
      const src = scene.getObjectByName(spot.name);
      if (!src) continue;
      const o = src.clone(true);
      o.position.set(0, 0, 0);
      o.rotation.set(0, 0, 0);
      o.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true; mesh.receiveShadow = true;
        const mt = mesh.material as THREE.MeshStandardMaterial;
        if (mt.name === 'KitLamp') {
          if (!kitLamp) { kitLamp = mt.clone(); kitLampFull = mt.emissiveIntensity; owned.push(kitLamp); }
          mesh.material = kitLamp;
        }
      });
      // Far off, the lighter body stands in for the full one.
      const body = o.getObjectByName(`${spot.name}_Body`);
      const far = o.getObjectByName(`${spot.name}_LOD1`);
      if (body && far) {
        const lod = new THREE.LOD();
        body.removeFromParent(); far.removeFromParent();
        lod.addLevel(body, 0);
        lod.addLevel(far, currentQuality().lodDistance * 1.75);
        o.add(lod);
      }
      spot.parent.add(o);
      kitPlaced.push(o);
      spot.onPlaced?.(o);
    }
  }, () => undefined);

  const aim = new THREE.Vector3();
  const setStatus: ZonesHandle['setStatus'] = (which, state) => status[which].emissive.setHex(STATUS[state]);

  let charging = true;
  const statusFull = 1.8;

  const handle: ZonesHandle = {
    anchors, sites, paths, tracks, groundMarks, arrays,
    arrayFault: { yaw: 0 },
    dishFault: { yaw: 0, pitch: 0 },
    setStatus,
    power: { k: 1 },
    setDome(open) { telescope.open = open; },
    setCharging(on) { charging = on; },
    update(dt, t, earthDir) {
      const k = handle.power.k;
      status.power.emissiveIntensity = statusFull * k;
      status.comms.emissiveIntensity = statusFull * k;
      status.isru.emissiveIntensity = statusFull * k;
      status.charger.emissiveIntensity = charging ? statusFull * (0.55 + 0.45 * Math.sin(t * 3.1)) * k : 0.15 * k;
      telescope.update(dt);
      arrays.forEach((head, i) => { head.rotation.y = sunYaw + (i === 1 ? handle.arrayFault.yaw : 0); });
      // The dish tracks Earth, less whatever the job has knocked it off by.
      const c = Math.cos(handle.dishFault.yaw); const s = Math.sin(handle.dishFault.yaw);
      aim.set(earthDir.x * c + earthDir.z * s, earthDir.y + handle.dishFault.pitch, -earthDir.x * s + earthDir.z * c).normalize();
      if (dishYaw && dishPitch) {
        // Azimuth in the dish's own frame, then elevation: pitching up is negative about X.
        dishYaw.rotation.y = Math.atan2(aim.x, aim.z) - comms.rotation.y;
        dishPitch.rotation.x = -Math.asin(THREE.MathUtils.clamp(aim.y, -1, 1));
      }
      if (kitLamp) kitLamp.emissiveIntensity = kitLampFull * k;
    },
    dispose() {
      disposed = true;
      for (const o of owned) o.dispose();
      for (const o of kitPlaced) o.removeFromParent();
      releaseKit?.();
    },
  };
  return handle;
}
