// Room decor: one distinctive set dressing per room type. Group origin = room centre on the floor.
import * as THREE from 'three';
import type { RoomType } from '../../game/types';
import { cachedGeo, cyl, glowMat, horn, lathe, mesh, pivot, rbox, rng, sphere, stdMat, taperTube, torus } from './common';
import {
  C, M, Prop, banner, bipyramidGeo, bone, brazier, candle, crystalCluster, crystalGeo, crystalMat, emiMat, flame, gearGeo,
  glowPoints, glowSprite, motes, rockGeo, runeDecal, skull, tall,
} from './props-common';
import type { PropModel } from './types';

export const ROOM_ACCENT: Record<RoomType, number> = {
  treasury: 0xffc23a, manachamber: 0x3d9bff, crystalmine: 0xc06bff, workshop: 0xff8a2a,
  summoning: 0xff2a6a, training: 0xffa040, evolution: 0x5dff6a, library: 0x7aa2ff,
  guardian: 0xff4a3a, trapcorridor: 0xffae3a, boss: 0xff2a1a, core: 0xc44dff,
};

type R = () => number;

export function createRoomDecor(type: RoomType, level: number, w: number, h: number, seed: number): PropModel {
  const p = new Prop();
  const r = rng(seed * 7919 + 17);
  const lvl = Math.max(1, Math.min(5, level));
  const g = p.group;
  if (type !== 'trapcorridor' && type !== 'boss' && type !== 'core') cornerPosts(p, w, h, ROOM_ACCENT[type], lvl);
  switch (type) {
    case 'treasury': treasury(p, g, lvl, w, h, r); break;
    case 'manachamber': manaChamber(p, g, lvl, w, h, r); break;
    case 'crystalmine': crystalMine(p, g, lvl, w, h, r); break;
    case 'workshop': workshop(p, g, lvl, w, h, r); break;
    case 'summoning': summoning(p, g, lvl, w, h, r); break;
    case 'training': training(p, g, lvl, w, h, r); break;
    case 'evolution': evolution(p, g, lvl, w, h, r); break;
    case 'library': library(p, g, lvl, w, h, r); break;
    case 'guardian': guardian(p, g, lvl, w, h, r); break;
    case 'trapcorridor': trapCorridor(p, g, lvl, w, h, r); break;
    case 'boss': bossRoom(p, g, lvl, w, h, r); break;
    case 'core': break;
  }
  return p.finish();
}

/** small stone posts with an accent gem marking the room's corners */
function cornerPosts(p: Prop, w: number, h: number, accent: number, lvl: number): void {
  const stone = M.stoneLight();
  const gem = emiMat(accent, 1.2 + lvl * 0.25);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - 0.1), z = sz * (h / 2 - 0.1);
    mesh(rbox(0.16, 0.06, 0.16, 0.015), stone, p.group, [x, 0.03, z]);
    mesh(cachedGeo('postShaft', () => new THREE.CylinderGeometry(0.045, 0.06, 0.26, 4)), stone, p.group, [x, 0.19, z], [0, Math.PI / 4, 0]);
    mesh(bipyramidGeo(0.045, 0.12, 4), gem, p.group, [x, 0.38, z]);
  }
}

// ---------- treasury ----------

function coinPile(parent: THREE.Object3D, x: number, z: number, size: number, r: R): void {
  const gold = M.gold();
  const g = pivot(parent, x, 0, z);
  g.scale.setScalar(size);
  g.rotation.y = r() * 6;
  mesh(lathe([[0, 0], [0.4, 0], [0.37, 0.06], [0.28, 0.15], [0.14, 0.23], [0.04, 0.27], [0, 0.275]], 14, 'goldPile2'), stdMat(C.gold, { rough: 0.35, metal: 0.8, emissive: 0x6a4300, emissiveIntensity: 0.45, flat: false }), g).castShadow = true;
  const coin = cachedGeo('coin', () => new THREE.CylinderGeometry(0.045, 0.045, 0.01, 8));
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2, d = 0.08 + r() * 0.36;
    const y = Math.max(0.005, 0.27 * (1 - d / 0.4) * 1.05);
    mesh(coin, gold, g, [Math.cos(a) * d, y + 0.01, Math.sin(a) * d], [r() * 0.9 - 0.45, r() * 3, r() * 0.9 - 0.45]);
  }
  if (r() < 0.6) {
    const gemCol = [0xff3355, 0x33ff99, 0x3399ff, 0xcc55ff][Math.floor(r() * 4)];
    mesh(bipyramidGeo(0.04, 0.08, 5), emiMat(gemCol, 0.9), g, [0.05, 0.29, 0.02], [0.4, 0, 0.3]);
  }
  if (r() < 0.5) {
    // goblet
    mesh(lathe([[0, 0], [0.05, 0], [0.012, 0.02], [0.012, 0.07], [0.04, 0.1], [0.05, 0.15], [0.045, 0.15], [0.01, 0.1]], 8, 'goblet'), gold, g, [-0.12, 0.17, 0.1], [0.15, 0, -0.2]);
  }
}

function chest(parent: THREE.Object3D, x: number, z: number, rotY: number, open: boolean): void {
  const g = pivot(parent, x, 0, z);
  g.rotation.y = rotY;
  const wood = M.wood(), iron = M.iron(), gold = M.gold();
  tall(mesh(rbox(0.5, 0.24, 0.32, 0.02), wood, g, [0, 0.12, 0]));
  for (const bx of [-0.17, 0.17]) mesh(box3(0.04, 0.25, 0.33), iron, g, [bx, 0.125, 0]);
  const lidGeo = cachedGeo('chestLid', () => { const c = new THREE.CylinderGeometry(0.16, 0.16, 0.5, 8, 1, false, 0, Math.PI); c.rotateZ(Math.PI / 2); return c; });
  const lid = pivot(g, 0, 0.24, -0.16);
  mesh(lidGeo, wood, lid, [0, 0, 0.16]);
  for (const bx of [-0.17, 0.17]) mesh(cachedGeo('chestBand', () => { const c = new THREE.CylinderGeometry(0.165, 0.165, 0.04, 8, 1, false, 0, Math.PI); c.rotateZ(Math.PI / 2); return c; }), iron, lid, [bx, 0, 0.16]);
  mesh(rbox(0.06, 0.07, 0.02, 0.01), gold, g, [0, 0.2, 0.165]);
  if (open) {
    lid.rotation.x = -1.9;
    mesh(lathe([[0, 0], [0.24, 0], [0.2, 0.06], [0.1, 0.1], [0, 0.11]], 8, 'chestGold'), gold, g, [0, 0.22, 0], undefined, [1, 1, 0.62]);
    const coin = cachedGeo('coin', () => new THREE.CylinderGeometry(0.045, 0.045, 0.01, 8));
    for (let i = 0; i < 5; i++) mesh(coin, gold, g, [-0.2 + i * 0.1, 0.006, 0.22 + (i % 2) * 0.06], [0, i, 0]);
  }
}

const box3 = (w: number, h: number, d: number) => cachedGeo(`bx${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));

function treasury(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const hw = w / 2, hh = h / 2;
  const spots: [number, number, number][] = [
    [-hw + 0.5, -hh + 0.5, 1.15], [hw - 0.5, -hh + 0.5, 1.05], [-hw + 0.45, hh - 0.45, 0.9], [hw - 0.45, hh - 0.45, 0.95],
    [-hw + 0.35, 0, 0.7], [hw - 0.35, 0.05, 0.75], [0.55, -hh + 0.35, 0.6],
  ];
  const n = Math.min(spots.length, 2 + lvl);
  for (let i = 0; i < n; i++) coinPile(g, spots[i][0], spots[i][1], spots[i][2] * (0.85 + lvl * 0.06), r);
  chest(g, -0.25, -hh + 0.28, 0, true);
  if (lvl >= 3) chest(g, hw - 0.28, 0.55, -Math.PI / 2, false);
  if (lvl >= 4) {
    // golden idol on a pedestal
    mesh(rbox(0.26, 0.3, 0.26, 0.03), M.stoneLight(), g, [-hw + 0.3, 0.15, 0.55]);
    skull(g, M.gold(), [-hw + 0.3, 0.3, 0.55], 1.6, Math.PI / 2, emiMat(0xff3355, 2));
  }
  if (lvl >= 5) chest(g, 0.45, hh - 0.3, Math.PI, true);
  const seal = runeDecal(g, 'runes', 0xffc23a, 1.7, 0.012, 0.22 + lvl * 0.04);
  p.dyn(seal);
  // twinkles over the gold (one point cloud)
  const ns = 4 + lvl * 2;
  const tw = glowPoints(p, g, 0xfff0b0, ns, 0.22);
  const sparks: { x: number; y: number; z: number; ph: number }[] = [];
  for (let i = 0; i < ns; i++) {
    const sp = spots[i % n];
    sparks.push({ x: sp[0] + (r() - 0.5) * 0.4, y: 0.15 + r() * 0.2, z: sp[1] + (r() - 0.5) * 0.4, ph: r() * 10 });
  }
  p.anim((_dt, t) => {
    seal.rotation.z = t * 0.1;
    sparks.forEach((k, i) => { const v = Math.max(0, Math.sin(t * 2.3 + k.ph)); tw.set(i, k.x, k.y, k.z, v * v * v); });
    tw.flush();
  });
  p.light(0, 0.6, 0, 0xffc860, 0.6 + lvl * 0.12, 3);
}

// ---------- mana chamber ----------

function manaChamber(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const hw = w / 2, hh = h / 2;
  const stone = M.stoneLight();
  mesh(lathe([[0.7, 0], [0.92, 0], [0.95, 0.08], [0.9, 0.14], [0.78, 0.13], [0.74, 0.05]], 18, 'poolRim'), stone, g).receiveShadow = true;
  // rim rune stones
  const runeMat = emiMat(0x4aa8ff, 1.4);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    mesh(bipyramidGeo(0.03, 0.06, 4), runeMat, g, [Math.cos(a) * 0.84, 0.15, Math.sin(a) * 0.84]);
  }
  const water = new THREE.Mesh(cachedGeo('poolWater', () => new THREE.CircleGeometry(0.76, 24)), stdMat(0x0b2c7a, { emissive: 0x1a5cff, emissiveIntensity: 0.9, rough: 0.15, metal: 0.2, flat: false }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.07;
  g.add(water);
  const c1 = p.dyn(runeDecal(g, 'caustic', 0x6fd0ff, 1.5, 0.075, 0.55));
  const c2 = p.dyn(runeDecal(g, 'caustic', 0x3d7bff, 1.4, 0.08, 0.45));
  const c3 = p.dyn(runeDecal(g, 'runes', 0x9fe0ff, 1.25, 0.082, 0.3 + lvl * 0.05));
  motes(p, g, 0x8fd4ff, 8 + lvl * 2, 0.65, 1.4, 0.35, 0.07, 0.08, 31);
  // floating mana crystal above the pool
  const fc = p.dyn(pivot(g, 0, 1.2, 0));
  mesh(bipyramidGeo(0.09, 0.32), emiMat(0x5ab8ff, 1.6), fc);
  glowSprite(fc, 0x3d9bff, 0.7, 0.55);
  const ringMat = glowMat(0x7fd0ff, 0.7, true);
  const ring = mesh(torus(0.2, 0.006, 3, 24), ringMat, fc, [0, 0, 0], [Math.PI / 2, 0, 0]);
  // pylons
  const pylons: [number, number][] = [[-hw + 0.32, -hh + 0.32], [hw - 0.32, -hh + 0.32], [-hw + 0.32, hh - 0.32], [hw - 0.32, hh - 0.32]];
  const np = lvl >= 3 ? 4 : 2;
  const crys = crystalMat(0x3d9bff, 0.6 + lvl * 0.1);
  for (let i = 0; i < np; i++) {
    const [x, z] = pylons[i];
    mesh(rbox(0.24, 0.16, 0.24, 0.03), stone, g, [x, 0.08, z]);
    mesh(cachedGeo('pylonShaft', () => new THREE.CylinderGeometry(0.06, 0.09, 0.22, 6)), M.stone(), g, [x, 0.27, z]);
    tall(mesh(crystalGeo(0.075, 0.48 + lvl * 0.04), crys, g, [x, 0.36, z], [0, r() * 3, 0]));
    if (lvl >= 3) p.light(x, 0.7, z, 0x3d9bff, 0.35, 1.5);
  }
  p.anim((dt, t) => {
    c1.rotation.z = t * 0.12;
    c2.rotation.z = -t * 0.09;
    c3.rotation.z = t * 0.05;
    const s = 1 + Math.sin(t * 2) * 0.04;
    c1.scale.set(1.5 * s, 1.5 * s, 1);
    fc.position.y = 1.18 + Math.sin(t * 1.4) * 0.06;
    fc.rotation.y = t * 0.8;
    ring.rotation.x = Math.PI / 2 + Math.sin(t) * 0.3;
    void dt;
  });
  p.light(0, 0.4, 0, 0x4aa0ff, 0.9 + lvl * 0.15, 3.2);
}

// ---------- crystal mine ----------

function crystalMine(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const hw = w / 2, hh = h / 2;
  const purple = crystalMat(0xa040f0, 0.5 + lvl * 0.08);
  const cyan = crystalMat(0x2ab8e0, 0.45 + lvl * 0.08);
  const spots: [number, number][] = [
    [-hw + 0.3, -hh + 0.3], [hw - 0.35, -hh + 0.28], [-hw + 0.25, 0.1], [hw - 0.25, -0.35],
    [0.1, -hh + 0.22], [-hw + 0.3, hh - 0.6], [hw - 0.3, 0.35], [-0.6, -hh + 0.25],
  ];
  const n = Math.min(spots.length, 3 + lvl);
  const stoneDark = M.stoneDark();
  for (let i = 0; i < n; i++) {
    const [x, z] = spots[i];
    crystalCluster(g, x, z, 3 + Math.floor(r() * 3), i % 2 ? cyan : purple, 0.55 + r() * 0.25 + (i < 2 ? 0.2 : 0), r);
    for (let k = 0; k < 3; k++) mesh(rockGeo(0.07 + r() * 0.06, Math.floor(r() * 50)), stoneDark, g, [x + (r() - 0.5) * 0.4, 0.03, z + (r() - 0.5) * 0.4]);
  }
  // timber support at the back
  const wood = M.woodDark();
  for (const sx of [-1, 1]) tall(mesh(box3(0.09, 1.15, 0.09), wood, g, [sx * 0.85, 0.575, -hh + 0.14]));
  tall(mesh(box3(1.9, 0.1, 0.12), wood, g, [0, 1.17, -hh + 0.14]));
  for (const sx of [-1, 1]) mesh(box3(0.06, 0.38, 0.06), wood, g, [sx * 0.68, 1.0, -hh + 0.14], [0, 0, sx * 0.75]);
  // hanging lantern
  const lan = p.dyn(pivot(g, 0.2, 1.12, -hh + 0.14));
  mesh(cyl(0.004, 0.004, 0.16, 3), M.iron(), lan, [0, -0.08, 0]);
  mesh(rbox(0.09, 0.12, 0.09, 0.015), M.iron(), lan, [0, -0.22, 0]);
  mesh(sphere(0.035, 6, 4), glowMat(0xffc070), lan, [0, -0.22, 0]);
  glowSprite(lan, 0xffa050, 0.5, 0.5, [0, -0.22, 0]);
  // rails along X at the front
  const iron = M.iron();
  for (const rz of [0.42, 0.66]) mesh(box3(w - 0.1, 0.03, 0.035), iron, g, [0, 0.035, rz]);
  for (let x = -hw + 0.2; x < hw - 0.1; x += 0.32) mesh(box3(0.09, 0.025, 0.36), M.wood(), g, [x, 0.0125, 0.54]);
  // mine cart full of crystals
  const cart = pivot(g, 0.75, 0, 0.54);
  tall(mesh(lathe([[0, 0], [0.2, 0], [0.23, 0.2], [0.21, 0.2], [0.18, 0.03], [0, 0.03]], 4, 'cartBody'), iron, cart, [0, 0.06, 0], [0, Math.PI / 4, 0], [1.3, 1, 1]));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh(cachedGeo('cartWheel', () => new THREE.CylinderGeometry(0.055, 0.055, 0.03, 8)), M.ironDark(), cart, [sx * 0.17, 0.055, sz * 0.13], [Math.PI / 2, 0, 0]);
  crystalCluster(cart, 0, 0, 4, purple, 0.35, r, 0.6).position.y = 0.18;
  // pickaxe leaning on a rock
  const pk = pivot(g, -0.55, 0, 0.85);
  pk.rotation.set(0, 0.6, -0.5);
  mesh(cyl(0.015, 0.018, 0.55, 5), M.woodLight(), pk, [0, 0.27, 0]);
  mesh(taperTube([new THREE.Vector3(-0.16, -0.04, 0), new THREE.Vector3(0, 0.03, 0), new THREE.Vector3(0.16, -0.04, 0)], 0.03, 0.006, 5, 8, 'pickHead'), iron, pk, [0, 0.54, 0]);
  mesh(rockGeo(0.12, 7), stoneDark, g, [-0.75, 0.06, 0.95]);
  if (lvl >= 4) crystalCluster(g, 0.2, 0.05, 5, cyan, 0.5, r).scale.setScalar(0.8);
  p.light(spots[0][0], 0.5, spots[0][1], 0xb04dff, 0.7 + lvl * 0.1, 2.5);
  p.light(spots[1][0], 0.5, spots[1][1], 0x3de0ff, 0.6 + lvl * 0.1, 2.5);
}

// ---------- workshop ----------

function workshop(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const hw = w / 2, hh = h / 2;
  const stone = M.stone(), iron = M.iron(), wood = M.wood();
  // forge (back-left)
  const fg = pivot(g, -hw + 0.45, 0, -hh + 0.4);
  tall(mesh(rbox(0.72, 0.5, 0.6, 0.05), stone, fg, [0, 0.25, 0]));
  mesh(rbox(0.76, 0.08, 0.64, 0.03), M.stoneLight(), fg, [0, 0.52, 0]);
  const mouth = mesh(cachedGeo('forgeMouth', () => new THREE.PlaneGeometry(0.36, 0.2)), glowMat(0xff6a1a), fg, [0, 0.26, 0.302]);
  void mouth;
  mesh(cachedGeo('forgeArch', () => new THREE.TorusGeometry(0.2, 0.035, 4, 10, Math.PI)), M.stoneLight(), fg, [0, 0.27, 0.3]);
  const hood = tall(mesh(cachedGeo('forgeHood', () => new THREE.CylinderGeometry(0.12, 0.42, 0.4, 4)), M.ironDark(), fg, [0, 0.76, -0.05], [0, Math.PI / 4, 0]));
  void hood;
  tall(mesh(box3(0.18, 0.5, 0.18), M.ironDark(), fg, [0, 1.15, -0.08]));
  for (let i = 0; i < 6; i++) mesh(rockGeo(0.05, 60 + i), emiMat(0xff5a10, 1.6), fg, [(i - 2.5) * 0.08, 0.56, 0.05 + (i % 2) * 0.08]);
  flame(p, fg, 0, 0.56, 0.05, 1.6, 'fire', 3);
  // anvil on a stump
  const an = pivot(g, 0.3, 0, -hh + 0.6);
  an.rotation.y = 0.3;
  mesh(cyl(0.15, 0.17, 0.24, 8), M.woodDark(), an, [0, 0.12, 0]);
  mesh(box3(0.2, 0.06, 0.14), iron, an, [0, 0.27, 0]);
  mesh(box3(0.1, 0.08, 0.08), iron, an, [0, 0.34, 0]);
  tall(mesh(rbox(0.34, 0.07, 0.15, 0.015), iron, an, [0, 0.41, 0]));
  mesh(cachedGeo('anvilHorn', () => { const c = new THREE.ConeGeometry(0.06, 0.2, 6); c.rotateZ(-Math.PI / 2); return c; }), iron, an, [0.27, 0.41, 0]);
  // hammer
  mesh(cyl(0.012, 0.012, 0.26, 5), M.woodLight(), an, [-0.05, 0.46, 0.04], [0, 0, Math.PI / 2 - 0.2]);
  mesh(rbox(0.05, 0.07, 0.05, 0.01), M.ironDark(), an, [-0.17, 0.47, 0.04]);
  // gears on the right edge
  const gst = pivot(g, hw - 0.18, 0, -0.35);
  tall(mesh(rbox(0.16, 0.85, 0.5, 0.03), stone, gst, [0.02, 0.42, 0]));
  const g1 = p.dyn(pivot(gst, -0.11, 0.55, -0.05));
  g1.rotation.y = Math.PI / 2;
  mesh(gearGeo(0.32, 12, 0.05), M.bronze(), g1);
  mesh(cyl(0.05, 0.05, 0.08, 8), iron, g1, [0, 0, 0], [Math.PI / 2, 0, 0]);
  const g2 = p.dyn(pivot(gst, -0.13, 0.28, 0.3));
  g2.rotation.y = Math.PI / 2;
  mesh(gearGeo(0.2, 8, 0.05), M.bronze(), g2);
  // rack with trap parts (left edge, front)
  const rk = pivot(g, -hw + 0.16, 0, 0.55);
  rk.rotation.y = Math.PI / 2;
  for (const sx of [-0.4, 0.4]) tall(mesh(box3(0.06, 0.95, 0.06), wood, rk, [sx, 0.475, 0]));
  for (const y of [0.3, 0.65]) mesh(box3(0.88, 0.04, 0.22), wood, rk, [0, y, 0.02]);
  const saw = mesh(gearGeo(0.15, 16, 0.015), iron, rk, [-0.15, 0.85, 0.04]);
  void saw;
  for (let i = 0; i < 4; i++) mesh(cachedGeo('rackSpike', () => new THREE.ConeGeometry(0.02, 0.1, 4)), iron, rk, [0.1 + i * 0.07, 0.37, 0.02]);
  mesh(box3(0.3, 0.02, 0.16), M.ironDark(), rk, [0.2, 0.33, 0.02]);
  mesh(torus(0.08, 0.012, 4, 10, Math.PI), iron, rk, [-0.2, 0.36, 0.02], [Math.PI / 2, 0, 0]);
  mesh(torus(0.08, 0.012, 4, 10, Math.PI), iron, rk, [-0.2, 0.36, 0.02], [-Math.PI / 2, 0, 0]);
  mesh(rbox(0.22, 0.12, 0.14, 0.02), M.leather(), rk, [-0.15, 0.73, 0.02]);
  // barrel
  barrel(g, hw - 0.3, hh - 0.32);
  if (lvl >= 3) barrel(g, hw - 0.62, hh - 0.25);
  if (lvl >= 2) {
    // workbench with blueprints
    const wb = pivot(g, 0.25, 0, hh - 0.25);
    tall(mesh(box3(0.7, 0.05, 0.3), wood, wb, [0, 0.42, 0]));
    for (const sx of [-0.3, 0.3]) for (const sz of [-0.11, 0.11]) mesh(box3(0.05, 0.42, 0.05), M.woodDark(), wb, [sx, 0.21, sz]);
    mesh(box3(0.3, 0.005, 0.2), M.parchment(), wb, [-0.1, 0.448, 0], [0, 0.2, 0]);
    mesh(gearGeo(0.07, 8, 0.02), M.bronze(), wb, [0.2, 0.455, 0], [Math.PI / 2, 0, 0]);
  }
  p.anim((_dt, t) => { g1.rotation.x = t * 0.6; g2.rotation.x = -t * 0.6 * (12 / 8) + 0.2; });
  p.light(-hw + 0.45, 0.45, -hh + 0.75, 0xff7a2a, 1.1 + lvl * 0.1, 3, 0.5);
  void r;
}

function barrel(parent: THREE.Object3D, x: number, z: number): void {
  const b = pivot(parent, x, 0, z);
  tall(mesh(lathe([[0, 0], [0.13, 0], [0.16, 0.12], [0.165, 0.2], [0.16, 0.28], [0.13, 0.4], [0, 0.4]], 10, 'barrel'), M.wood(), b));
  for (const y of [0.06, 0.34]) mesh(torus(0.145, 0.012, 3, 12), M.iron(), b, [0, y, 0], [Math.PI / 2, 0, 0]);
}

// ---------- summoning ----------

function summoning(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const hw = w / 2, hh = h / 2;
  // dark inlaid floor disc
  mesh(cachedGeo('sumDisc', () => new THREE.CylinderGeometry(1.32, 1.36, 0.02, 28)), M.obsidian(), g, [0, 0.01, 0]).receiveShadow = true;
  const pent = p.dyn(runeDecal(g, 'pentagram', 0xff2a6a, 2.6, 0.024, 0.95));
  const outer = p.dyn(runeDecal(g, 'runes', 0xff5a8a, 2.95, 0.022, 0.35 + lvl * 0.05));
  // candles at the star points
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const cx = Math.cos(a) * 1.08, cz = Math.sin(a) * 1.08;
    candle(p, g, cx, cz, 0.16, i, 'red');
    candle(p, g, cx * 1.12 + 0.05, cz * 1.12, 0.1, i + 9, 'red');
  }
  // pulsing summoning beam
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xff2a6a, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  p.own(beamMat);
  const beam = p.dyn(mesh(cachedGeo('sumBeam', () => new THREE.CylinderGeometry(0.32, 0.5, 2.4, 16, 1, true)), beamMat, g, [0, 1.2, 0]));
  glowSprite(g, 0xff2a6a, 1.4, 0.35, [0, 0.15, 0]);
  // floating rune ring with tablets
  const ring = p.dyn(pivot(g, 0, 1.28, 0));
  mesh(torus(1.05, 0.01, 3, 48), glowMat(0xff5a8a, 0.8, true), ring, [0, 0, 0], [Math.PI / 2, 0, 0]);
  const tab = emiMat(0xff3a7a, 1.3);
  const nt = 6 + lvl;
  for (let i = 0; i < nt; i++) {
    const a = (i / nt) * Math.PI * 2;
    const t = mesh(rbox(0.1, 0.15, 0.025, 0.01), M.obsidian(), ring, [Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05], [0, -a + Math.PI / 2, 0]);
    mesh(bipyramidGeo(0.02, 0.07, 4), tab, t, [0, 0, 0.018]);
  }
  // horned altars at the back corners from level 3
  if (lvl >= 3) {
    for (const sx of [-1, 1]) {
      const al = pivot(g, sx * (hw - 0.35), 0, -hh + 0.35);
      tall(mesh(rbox(0.3, 0.32, 0.3, 0.03), M.stoneDark(), al, [0, 0.16, 0]));
      for (const hx of [-1, 1]) mesh(horn(0.3, 0.035, 0.6), M.bone(), al, [hx * 0.1, 0.32, 0], [0, hx * 0.6, hx * -0.3]);
      flame(p, al, 0, 0.33, 0, 0.9, 'purple', sx + 4);
    }
  }
  p.anim((_dt, t) => {
    pent.rotation.z = t * 0.15;
    outer.rotation.z = -t * 0.08;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
    (pent.material as THREE.MeshBasicMaterial).opacity = 0.7 + pulse * 0.3;
    beamMat.opacity = 0.06 + pulse * 0.1;
    beam.scale.set(1 + pulse * 0.08, 1, 1 + pulse * 0.08);
    ring.rotation.y = t * 0.35;
    ring.position.y = 1.28 + Math.sin(t * 1.1) * 0.05;
  });
  p.light(0, 0.5, 0, 0xff2a6a, 1.0 + lvl * 0.15, 3);
  void r;
}

// ---------- training ----------

function training(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const hw = w / 2, hh = h / 2;
  mesh(cachedGeo('sandDisc', () => new THREE.CylinderGeometry(1.08, 1.1, 0.012, 24)), stdMat(0x8a7350, { rough: 1 }), g, [0, 0.006, 0]).receiveShadow = true;
  p.dyn(runeDecal(g, 'sparring', 0xffa040, 2.2, 0.016, 0.25));
  // ring of stones
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    mesh(rockGeo(0.06, 80 + i), M.stoneLight(), g, [Math.cos(a) * 1.12, 0.03, Math.sin(a) * 1.12]);
  }
  const dummies: [number, number][] = [[-hw + 0.4, -hh + 0.4], [hw - 0.4, -hh + 0.4], [hw - 0.4, hh - 0.4]];
  const nd = lvl >= 3 ? 3 : 2;
  for (let i = 0; i < nd; i++) dummy(p, g, dummies[i][0], dummies[i][1], i);
  // weapon rack on the left edge
  const rk = pivot(g, -hw + 0.15, 0, 0.35);
  rk.rotation.y = Math.PI / 2;
  const wood = M.woodDark();
  for (const sx of [-0.35, 0.35]) tall(mesh(box3(0.06, 0.8, 0.06), wood, rk, [sx, 0.4, 0]));
  mesh(box3(0.8, 0.05, 0.08), wood, rk, [0, 0.72, 0]);
  mesh(box3(0.8, 0.05, 0.08), wood, rk, [0, 0.12, 0.06]);
  const iron = M.iron();
  for (let i = 0; i < 4; i++) {
    const wx = -0.24 + i * 0.16;
    const wg = pivot(rk, wx, 0.08, 0.05);
    wg.rotation.x = -0.12;
    if (i % 2 === 0) {
      mesh(box3(0.04, 0.55, 0.01), iron, wg, [0, 0.42, 0]);
      mesh(box3(0.14, 0.025, 0.03), M.bronze(), wg, [0, 0.14, 0]);
      mesh(cyl(0.012, 0.012, 0.12, 5), M.leather(), wg, [0, 0.07, 0]);
    } else {
      mesh(cyl(0.012, 0.012, 0.7, 5), M.woodLight(), wg, [0, 0.35, 0]);
      mesh(cachedGeo(i === 1 ? 'axeHead' : 'spearTip', () => i === 1 ? new THREE.CylinderGeometry(0.1, 0.1, 0.012, 3, 1, false, 0, Math.PI) : new THREE.ConeGeometry(0.03, 0.14, 4)), iron, wg, i === 1 ? [0.04, 0.62, 0] : [0, 0.76, 0], i === 1 ? [Math.PI / 2, 0, Math.PI / 2] : undefined);
    }
  }
  // archery target on the right
  const tg = pivot(g, hw - 0.2, 0, 0.3);
  tg.rotation.y = -Math.PI / 2;
  for (const sx of [-0.18, 0.18]) mesh(box3(0.04, 0.75, 0.04), wood, tg, [sx, 0.37, -0.06], [0.2, 0, 0]);
  const rings = [[0.24, 0xd9cfb0], [0.18, 0x9a1a1a], [0.12, 0xd9cfb0], [0.06, 0xd9a52a]] as const;
  rings.forEach(([rad, col], i) => mesh(cachedGeo(`tgt${rad}`, () => new THREE.CylinderGeometry(rad, rad, 0.04, 14)), stdMat(col, { rough: 0.95 }), tg, [0, 0.55, 0.0 + i * 0.006], [Math.PI / 2 - 0.2, 0, 0]));
  for (let i = 0; i < 3; i++) mesh(cyl(0.006, 0.006, 0.25, 3), M.woodLight(), tg, [(r() - 0.5) * 0.2, 0.55 + (r() - 0.5) * 0.2, 0.1], [Math.PI / 2 - 0.3, 0, 0]);
  if (lvl >= 2) brazier(p, g, -hw + 0.35, -hh + 0.35, 0.8, 'fire', 2);
  if (lvl >= 4) brazier(p, g, -hw + 0.35, hh - 0.35, 0.8, 'fire', 5);
  p.light(0, 0.8, -0.9, 0xffb060, 0.6 + lvl * 0.12, 3, 0.3);
}

function dummy(p: Prop, g: THREE.Group, x: number, z: number, seed: number): void {
  const base = pivot(g, x, 0, z);
  mesh(cyl(0.1, 0.12, 0.06, 8), M.woodDark(), base, [0, 0.03, 0]);
  const d = p.dyn(pivot(base, 0, 0.05, 0));
  mesh(cyl(0.03, 0.035, 0.6, 6), M.wood(), d, [0, 0.3, 0]);
  tall(mesh(cachedGeo('dummyBody', () => new THREE.CapsuleGeometry(0.13, 0.18, 3, 8)), M.straw(), d, [0, 0.55, 0]));
  mesh(sphere(0.1, 8, 6), stdMat(0xa88a5a, { rough: 1 }), d, [0, 0.83, 0]);
  mesh(cyl(0.02, 0.02, 0.55, 5), M.wood(), d, [0, 0.62, 0], [0, 0, Math.PI / 2]);
  for (const y of [0.46, 0.64]) mesh(torus(0.135, 0.01, 3, 10), M.leather(), d, [0, y, 0], [Math.PI / 2, 0, 0]);
  mesh(box3(0.14, 0.03, 0.02), stdMat(0x6a1010, { rough: 1 }), d, [0, 0.84, 0.095]);
  p.anim((_dt, t) => { d.rotation.z = Math.sin(t * 2.1 + seed * 2) * 0.05 * Math.max(0, Math.sin(t * 0.7 + seed)); d.rotation.x = Math.sin(t * 1.7 + seed) * 0.03; });
}

// ---------- evolution ----------

function vat(p: Prop, g: THREE.Group, x: number, z: number, scale: number, lvl: number, seed: number): THREE.Group {
  const v = pivot(g, x, 0, z);
  v.scale.setScalar(scale);
  const iron = M.iron();
  mesh(lathe([[0, 0], [0.36, 0], [0.38, 0.06], [0.33, 0.14], [0.31, 0.14], [0, 0.14]], 12, 'vatBase'), iron, v).castShadow = true;
  const liquid = emiMat(0x3dff5a, 0.9 + lvl * 0.15, { transparent: true, opacity: 0.6, rough: 0.2 });
  mesh(cyl(0.27, 0.27, 0.78, 14), liquid, v, [0, 0.54, 0]);
  const glass = stdMat(0xbfffd0, { rough: 0.05, metal: 0.1, transparent: true, opacity: 0.18, flat: false });
  mesh(cyl(0.3, 0.3, 0.86, 16, true), glass, v, [0, 0.57, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    tall(mesh(box3(0.04, 0.9, 0.04), iron, v, [Math.cos(a) * 0.31, 0.58, Math.sin(a) * 0.31]));
  }
  mesh(lathe([[0, 0.12], [0.33, 0.04], [0.34, 0], [0.3, -0.02], [0, -0.02]], 12, 'vatCap'), iron, v, [0, 1.02, 0]).castShadow = true;
  mesh(cyl(0.05, 0.05, 0.18, 6), M.ironDark(), v, [0, 1.2, 0]);
  // the creature inside
  const cr = p.dyn(pivot(v, 0, 0.55, 0));
  mesh(rockGeo(0.13, seed + 3), stdMat(0x1b2a1a, { rough: 0.6, emissive: 0x0c3a10, emissiveIntensity: 0.6 }), cr);
  mesh(sphere(0.02, 5, 4), glowMat(0xd8ff60), cr, [0.05, 0.05, 0.1]);
  mesh(sphere(0.02, 5, 4), glowMat(0xd8ff60), cr, [-0.04, 0.05, 0.11]);
  motes(p, v, 0xb0ff90, 6, 0.22, 0.75, 0.25, 0.05, 0.18, seed);
  glowSprite(v, 0x4dff6a, 1.0, 0.25, [0, 0.55, 0]);
  p.anim((_dt, t) => { cr.rotation.y = t * 0.3 + seed; cr.position.y = 0.55 + Math.sin(t * 0.8 + seed) * 0.04; const s = 1 + Math.sin(t * 1.6 + seed) * 0.06; cr.scale.setScalar(s); });
  return v;
}

function evolution(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const hw = w / 2, hh = h / 2;
  p.dyn(runeDecal(g, 'hex', 0x5dff6a, 2.4, 0.014, 0.1 + lvl * 0.02));
  vat(p, g, 0, -hh + 0.45, 1.05, lvl, 1);
  const sides: [number, number][] = [[-hw + 0.38, -hh + 0.42], [hw - 0.38, -hh + 0.42], [-hw + 0.38, hh - 0.42], [hw - 0.38, hh - 0.42]];
  const ns = lvl >= 3 ? 2 : 1;
  for (let i = 0; i < ns; i++) vat(p, g, sides[i][0], sides[i][1], 0.62, lvl, i + 5);
  // tubes along the floor from the side vats to the main vat
  const tubeMat = stdMat(0x24402a, { rough: 0.5, emissive: 0x0a3010, emissiveIntensity: 0.4 });
  for (let i = 0; i < ns; i++) {
    const [x, z] = sides[i];
    const pts = [new THREE.Vector3(x * 0.85, 0.05, z + 0.12), new THREE.Vector3(x * 0.5, 0.04, z + 0.35), new THREE.Vector3(x * 0.25, 0.06, -hh + 0.6), new THREE.Vector3(x * 0.12, 0.2, -hh + 0.5)];
    mesh(taperTube(pts, 0.035, 0.03, 6, 12, `evoTube${i}${w}${h}`), tubeMat, g);
  }
  // cocoon pod
  if (lvl >= 2) {
    const pod = p.dyn(pivot(g, hw - 0.4, 0, hh - 0.45));
    const podMat = stdMat(0x3a2a40, { rough: 0.6, emissive: 0x2a5a20, emissiveIntensity: 0.5 });
    tall(mesh(lathe([[0, 0], [0.16, 0.05], [0.24, 0.25], [0.22, 0.48], [0.12, 0.62], [0, 0.66]], 10, 'cocoon'), podMat, pod));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      mesh(taperTube([new THREE.Vector3(Math.cos(a) * 0.17, 0.05, Math.sin(a) * 0.17), new THREE.Vector3(Math.cos(a) * 0.25, 0.3, Math.sin(a) * 0.25), new THREE.Vector3(Math.cos(a + 0.4) * 0.15, 0.6, Math.sin(a + 0.4) * 0.15)], 0.012, 0.005, 4, 8, `vein${i}`), glowMat(0x7dff4a), pod);
    }
    glowSprite(pod, 0x7dff4a, 0.8, 0.3, [0, 0.35, 0]);
    p.anim((_dt, t) => { const s = 1 + Math.sin(t * 2.4) * 0.04 + Math.max(0, Math.sin(t * 4.8)) * 0.02; pod.scale.set(s, 1 / Math.sqrt(s), s); });
  }
  if (lvl >= 4) {
    // DNA helix sigil hovering over the floor centre
    const hx = p.dyn(pivot(g, 0, 0.6, 0.3));
    const em = glowMat(0x9dff7a, 0.9, true);
    for (let i = 0; i < 12; i++) {
      const y = i * 0.06;
      const a = i * 0.6;
      mesh(sphere(0.025, 5, 4), em, hx, [Math.cos(a) * 0.12, y, Math.sin(a) * 0.12]);
      mesh(sphere(0.025, 5, 4), em, hx, [-Math.cos(a) * 0.12, y, -Math.sin(a) * 0.12]);
    }
    p.anim((_dt, t) => { hx.rotation.y = t * 0.8; });
  }
  p.light(0, 0.6, -hh + 0.6, 0x5dff6a, 1.0 + lvl * 0.15, 3);
  void r;
}

// ---------- library ----------

const BOOK_COLS = [0x7a1420, 0x1f3a6b, 0x2f5a2a, 0x5a3b7a, 0x8a6a2a, 0x3a2a2a, 0x6a2a50];

function bookshelf(parent: THREE.Object3D, x: number, z: number, rotY: number, r: R): void {
  const s = pivot(parent, x, 0, z);
  s.rotation.y = rotY;
  const wood = M.woodDark();
  tall(mesh(box3(0.92, 1.18, 0.05), wood, s, [0, 0.59, -0.12]));
  for (const sx of [-0.44, 0.44]) tall(mesh(box3(0.05, 1.22, 0.28), wood, s, [sx, 0.61, 0]));
  mesh(rbox(1.0, 0.07, 0.32, 0.02), M.wood(), s, [0, 1.24, 0]);
  const rows = [0.06, 0.36, 0.66, 0.96];
  for (const y of rows) {
    mesh(box3(0.86, 0.035, 0.26), M.wood(), s, [0, y, 0]);
    let bx = -0.4;
    while (bx < 0.36) {
      const bw = 0.04 + r() * 0.035;
      const bh = 0.17 + r() * 0.08;
      if (r() < 0.08) { bx += bw; continue; }
      const col = BOOK_COLS[Math.floor(r() * BOOK_COLS.length)];
      const lean = r() < 0.1 ? 0.25 : 0;
      mesh(box3(+bw.toFixed(3), +bh.toFixed(2), 0.19), stdMat(col, { rough: 0.85 }), s, [bx + bw / 2, y + 0.02 + bh / 2, 0.01], [0, 0, lean]);
      bx += bw + 0.004;
    }
  }
}

function library(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const hw = w / 2, hh = h / 2;
  bookshelf(g, -0.5, -hh + 0.17, 0, r);
  bookshelf(g, 0.5, -hh + 0.17, 0, r);
  if (lvl >= 3) bookshelf(g, -hw + 0.17, 0.35, Math.PI / 2, r);
  if (lvl >= 5) bookshelf(g, hw - 0.17, 0.35, -Math.PI / 2, r);
  // rug
  mesh(box3(1.3, 0.01, 1.7), stdMat(0x4a1020, { rough: 1 }), g, [0, 0.006, 0.2]).receiveShadow = true;
  mesh(box3(1.18, 0.012, 1.58), stdMat(0x6a1a2a, { rough: 1 }), g, [0, 0.008, 0.2]).receiveShadow = true;
  p.dyn(runeDecal(g, 'runes', 0x7aa2ff, 1.0, 0.018, 0.4));
  // lectern with glowing orb
  const lc = pivot(g, hw - 0.45, 0, hh - 0.5);
  lc.rotation.y = -Math.PI / 4 - Math.PI;
  mesh(cyl(0.16, 0.2, 0.05, 6), M.woodDark(), lc, [0, 0.025, 0]);
  tall(mesh(cyl(0.05, 0.07, 0.7, 6), M.wood(), lc, [0, 0.38, 0]));
  mesh(box3(0.36, 0.03, 0.28), M.wood(), lc, [0, 0.74, 0], [0.45, 0, 0]);
  for (const sx of [-1, 1]) mesh(box3(0.16, 0.012, 0.22), M.parchment(), lc, [sx * 0.085, 0.765, 0.01], [0.45, 0, sx * -0.08]);
  const orb = p.dyn(pivot(lc, 0, 1.02, -0.02));
  mesh(ico(0.07, 1), emiMat(0x9fc0ff, 2), orb);
  glowSprite(orb, 0x7aa2ff, 0.6, 0.6);
  const orbRing = mesh(torus(0.12, 0.004, 3, 20), glowMat(0xb0c8ff, 0.8, true), orb);
  // candelabra
  const cb = pivot(g, -hw + 0.35, 0, hh - 0.35);
  mesh(cyl(0.08, 0.1, 0.04, 6), M.bronze(), cb, [0, 0.02, 0]);
  tall(mesh(cyl(0.015, 0.02, 0.62, 5), M.bronze(), cb, [0, 0.33, 0]));
  mesh(box3(0.3, 0.02, 0.02), M.bronze(), cb, [0, 0.6, 0]);
  for (const sx of [-0.14, 0, 0.14]) {
    const cg = pivot(cb, sx, sx === 0 ? 0.64 : 0.6, 0);
    candle(p, cg, 0, 0, 0.1, sx * 10 + 3);
  }
  // scroll pile
  for (let i = 0; i < 4; i++) mesh(cyl(0.03, 0.03, 0.26, 6), M.parchment(), g, [-0.75 + (i % 2) * 0.07, 0.03 + Math.floor(i / 2) * 0.05, 0.75 + i * 0.03], [0, 0.3 * i, Math.PI / 2]);
  // floating books orbiting
  const fb = p.dyn(pivot(g, 0, 0, 0.2));
  const books: { g: THREE.Group; l: THREE.Object3D; rr: THREE.Object3D; ph: number; rad: number; y: number }[] = [];
  const nb = 3 + lvl;
  for (let i = 0; i < nb; i++) {
    const bg = pivot(fb, 0, 0, 0);
    const col = BOOK_COLS[i % BOOK_COLS.length];
    const lpage = pivot(bg, 0, 0, 0);
    const rpage = pivot(bg, 0, 0, 0);
    mesh(box3(0.12, 0.012, 0.16), stdMat(col, { rough: 0.8 }), lpage, [-0.06, -0.004, 0]);
    mesh(box3(0.11, 0.01, 0.15), M.parchment(), lpage, [-0.06, 0.004, 0]);
    mesh(box3(0.12, 0.012, 0.16), stdMat(col, { rough: 0.8 }), rpage, [0.06, -0.004, 0]);
    mesh(box3(0.11, 0.01, 0.15), M.parchment(), rpage, [0.06, 0.004, 0]);
    books.push({ g: bg, l: lpage, rr: rpage, ph: (i / nb) * Math.PI * 2, rad: 0.55 + (i % 3) * 0.18, y: 1.08 + (i % 2) * 0.18 });
  }
  p.anim((_dt, t) => {
    orb.position.y = 1.02 + Math.sin(t * 1.5) * 0.04;
    orbRing.rotation.x = t * 1.1; orbRing.rotation.y = t * 0.7;
    for (const b of books) {
      const a = b.ph + t * 0.35;
      b.g.position.set(Math.cos(a) * b.rad, b.y + Math.sin(t * 1.3 + b.ph) * 0.06, Math.sin(a) * b.rad);
      b.g.rotation.y = -a;
      const f = 0.35 + Math.sin(t * 3 + b.ph) * 0.25;
      b.l.rotation.z = f; b.rr.rotation.z = -f;
    }
  });
  p.light(hw - 0.45, 1.0, hh - 0.5, 0x7aa2ff, 0.8 + lvl * 0.1, 3);
  p.light(-hw + 0.35, 0.7, hh - 0.35, 0xffb060, 0.5, 2, 0.3);
}

const ico = (r: number, d: number) => cachedGeo(`ico${r},${d}`, () => new THREE.IcosahedronGeometry(r, d));

// ---------- guardian ----------

function armorStand(parent: THREE.Object3D, x: number, z: number, rotY: number): void {
  const s = pivot(parent, x, 0, z);
  s.rotation.y = rotY;
  const iron = M.iron(), dark = M.ironDark();
  mesh(rbox(0.3, 0.08, 0.3, 0.02), M.stoneLight(), s, [0, 0.04, 0]);
  tall(mesh(cyl(0.025, 0.025, 0.75, 5), M.woodDark(), s, [0, 0.45, 0]));
  tall(mesh(lathe([[0.0, 0], [0.13, 0.02], [0.17, 0.16], [0.19, 0.3], [0.08, 0.36], [0, 0.36]], 8, 'cuirass'), iron, s, [0, 0.48, 0], undefined, [1, 1, 0.7]));
  for (const sx of [-1, 1]) mesh(sphere(0.09, 7, 5), dark, s, [sx * 0.19, 0.8, 0], undefined, [1, 0.7, 1]);
  mesh(cachedGeo('helm', () => new THREE.SphereGeometry(0.11, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.62)), iron, s, [0, 0.93, 0]);
  mesh(box3(0.12, 0.02, 0.02), glowMat(0xff3a2a), s, [0, 0.93, 0.105]);
  for (const sx of [-1, 1]) mesh(horn(0.18, 0.025, 0.5), M.bone(), s, [sx * 0.09, 0.98, 0], [0, sx * Math.PI / 2, sx * -0.6]);
  // shield
  const sh = pivot(s, 0.24, 0.55, 0.1);
  sh.rotation.set(0, -0.4, 0.1);
  mesh(cyl(0.17, 0.17, 0.03, 8), stdMat(0x5a1018, { rough: 0.8 }), sh, [0, 0, 0], [Math.PI / 2, 0, 0]);
  mesh(torus(0.17, 0.015, 3, 12), iron, sh);
  mesh(sphere(0.04, 6, 4), M.bronze(), sh, [0, 0, 0.02]);
  // spear
  mesh(cyl(0.012, 0.012, 1.2, 5), M.woodLight(), s, [-0.22, 0.6, 0.02], [0, 0, 0.08]);
  mesh(cachedGeo('spearTip', () => new THREE.ConeGeometry(0.03, 0.14, 4)), iron, s, [-0.27, 1.24, 0.02], [0, 0, 0.08]);
}

function guardian(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const hw = w / 2, hh = h / 2;
  banner(p, g, -hw + 0.32, -hh + 0.2, 0, M.red(), 0xffc040, 1.3, 1);
  banner(p, g, hw - 0.32, -hh + 0.2, 0, M.red(), 0xffc040, 1.3, 2);
  brazier(p, g, -hw + 0.3, hh - 0.3, 0.85, 'fire', 1);
  brazier(p, g, hw - 0.3, hh - 0.3, 0.85, 'fire', 2);
  p.dyn(runeDecal(g, 'emblem', 0xff4a3a, 1.3, 0.014, 0.22 + lvl * 0.03));
  if (lvl >= 2) armorStand(g, -hw + 0.22, 0.05, Math.PI / 2);
  if (lvl >= 3) armorStand(g, hw - 0.22, 0.05, -Math.PI / 2);
  if (lvl >= 4) {
    // gargoyle statues on plinths flanking the back
    for (const sx of [-1, 1]) {
      const st = pivot(g, sx * 0.62, 0, -hh + 0.22);
      tall(mesh(rbox(0.26, 0.4, 0.26, 0.03), M.stoneLight(), st, [0, 0.2, 0]));
      tall(mesh(rockGeo(0.12, 11), M.stone(), st, [0, 0.5, 0]));
      mesh(sphere(0.08, 6, 5), M.stone(), st, [0, 0.66, 0.04]);
      for (const hx of [-1, 1]) mesh(horn(0.12, 0.02, 0.6), M.stoneDark(), st, [hx * 0.05, 0.71, 0.02], [0, 0, hx * -0.4]);
      for (const ex of [-1, 1]) mesh(sphere(0.015, 4, 3), glowMat(0xff3a2a), st, [ex * 0.03, 0.67, 0.115]);
      for (const wx of [-1, 1]) mesh(cachedGeo('statueWing', () => { const c = new THREE.ConeGeometry(0.08, 0.3, 3); c.rotateZ(Math.PI / 2); return c; }), M.stone(), st, [wx * 0.17, 0.55, -0.02], [0, 0, wx * 0.6]);
    }
  }
  // weapon pile
  for (let i = 0; i < 3; i++) mesh(box3(0.035, 0.5, 0.01), M.iron(), g, [0.4 + i * 0.05, 0.02, hh - 0.25], [Math.PI / 2, 0, 0.4 * i - 0.3]);
  void r;
  p.light(-hw + 0.3, 0.7, hh - 0.3, 0xff7a2a, 0.7, 2.5, 0.5);
  p.light(hw - 0.3, 0.7, hh - 0.3, 0xff7a2a, 0.7, 2.5, 0.5);
}

// ---------- trap corridor ----------

function trapCorridor(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const inner = pivot(g, 0, 0, 0);
  if (w > h) inner.rotation.y = Math.PI / 2;
  const L = Math.max(w, h);
  const amber = 0xffae3a;
  const strip = emiMat(amber, 1.2 + lvl * 0.2);
  for (const sx of [-0.36, 0.36]) mesh(box3(0.03, 0.012, L - 0.12), strip, inner, [sx, 0.008, 0]);
  // glyph decals between the strips
  const glyphs = p.dyn(pivot(inner, 0, 0, 0));
  for (let i = 0; i < L * 2; i++) {
    const z = -L / 2 + 0.25 + i * 0.5;
    runeDecal(glyphs, 'runes', amber, 0.32, 0.012, 0.25 + lvl * 0.06).position.z = z;
  }
  // wall-side saw blades in slots
  const iron = M.iron();
  const blades: THREE.Group[] = [];
  for (let i = 0; i < L; i++) {
    const z = -L / 2 + 0.5 + i;
    for (const sx of [-1, 1]) {
      mesh(box3(0.06, 0.3, 0.36), M.ironDark(), inner, [sx * 0.49, 0.32, z]);
      const b = p.dyn(pivot(inner, sx * 0.42, 0.32, z));
      b.rotation.y = Math.PI / 2;
      mesh(gearGeo(0.15, 14, 0.012), iron, b);
      blades.push(b);
    }
  }
  // arches at both ends
  const stone = M.stoneLight();
  for (const ez of [-1, 1]) {
    const z = ez * (L / 2 - 0.06);
    for (const sx of [-1, 1]) tall(mesh(rbox(0.12, 1.18, 0.14, 0.02), stone, inner, [sx * 0.46, 0.59, z]));
    tall(mesh(rbox(1.04, 0.14, 0.16, 0.03), stone, inner, [0, 1.22, z]));
    mesh(bipyramidGeo(0.05, 0.14, 4), emiMat(amber, 1.8), inner, [0, 1.22, z + ez * 0.09]);
  }
  if (lvl >= 3) {
    // hanging chains
    for (const sx of [-0.3, 0.3]) {
      for (let k = 0; k < 6; k++) mesh(torus(0.025, 0.006, 3, 6), M.ironDark(), inner, [sx, 1.15 - k * 0.045, 0], [k % 2 ? Math.PI / 2 : 0, 0, 0]);
    }
  }
  p.anim((_dt, t) => {
    for (let i = 0; i < blades.length; i++) blades[i].rotation.x = t * (i % 2 ? 2 : -2);
  });
  void r;
  p.light(0, 0.3, 0, amber, 0.45 + lvl * 0.1, 2);
}

// ---------- boss chamber ----------

function bossRoom(p: Prop, g: THREE.Group, lvl: number, w: number, h: number, r: R): void {
  const hw = w / 2, hh = h / 2;
  const stone = M.stoneDark(), stoneL = M.stone();
  // lava cracks across the floor
  const cracks = p.dyn(runeDecal(g, 'cracks', 0xff4a10, Math.min(w, h) * 0.95, 0.013, 0.8));
  const cracks2 = p.dyn(runeDecal(g, 'cracks', 0xffb040, Math.min(w, h) * 0.6, 0.014, 0.5));
  cracks2.rotation.z = 1.3;
  // carpet from the throne
  mesh(box3(0.7, 0.012, h - 0.8), stdMat(0x5a0c12, { rough: 1 }), g, [0, 0.008, 0.35]).receiveShadow = true;
  for (const sx of [-0.37, 0.37]) mesh(box3(0.05, 0.014, h - 0.8), M.gold(), g, [sx, 0.009, 0.35]);
  // throne on a dais at the back
  const th = pivot(g, 0, 0, -hh + 0.5);
  mesh(rbox(1.5, 0.1, 0.85, 0.03), stoneL, th, [0, 0.05, 0.05]);
  mesh(rbox(1.15, 0.1, 0.62, 0.03), stoneL, th, [0, 0.15, -0.02]);
  tall(mesh(rbox(0.62, 0.28, 0.46, 0.04), stone, th, [0, 0.34, -0.05]));
  mesh(rbox(0.5, 0.06, 0.38, 0.03), stdMat(0x7a0c18, { rough: 0.9 }), th, [0, 0.5, -0.03]);
  tall(mesh(rbox(0.72, 1.3, 0.14, 0.04), stone, th, [0, 0.95, -0.26]));
  for (const sx of [-1, 1]) {
    tall(mesh(rbox(0.12, 0.3, 0.46, 0.03), stone, th, [sx * 0.34, 0.55, -0.05]));
    skull(th, M.bone(), [sx * 0.34, 0.7, 0.15], 1.3, 0, emiMat(0xff2a1a, 2));
    tall(mesh(horn(0.6, 0.07, 0.5), M.bone(), th, [sx * 0.3, 1.55, -0.26], [0, sx * Math.PI / 2, sx * -0.5]));
    mesh(cachedGeo('throneSpire', () => new THREE.ConeGeometry(0.07, 0.4, 4)), stone, th, [sx * 0.22, 1.75, -0.26]);
  }
  mesh(cachedGeo('throneSpireC', () => new THREE.ConeGeometry(0.1, 0.55, 4)), stone, th, [0, 1.85, -0.26]);
  const gem = p.dyn(mesh(bipyramidGeo(0.08, 0.2), emiMat(0xff2a1a, 2.2), th, [0, 1.35, -0.17]));
  glowSprite(th, 0xff3020, 0.9, 0.5, [0, 1.35, -0.12]);
  // banners flanking the throne
  banner(p, g, -1.05, -hh + 0.18, 0, M.black(), 0xff3a2a, 1.4, 3);
  banner(p, g, 1.05, -hh + 0.18, 0, M.black(), 0xff3a2a, 1.4, 4);
  // pillars along the sides
  for (const sx of [-1, 1]) for (const z of [-0.5, 0.9]) {
    const pl = pivot(g, sx * (hw - 0.18), 0, z);
    mesh(rbox(0.32, 0.12, 0.32, 0.03), stoneL, pl, [0, 0.06, 0]);
    tall(mesh(cyl(0.11, 0.13, 1.1, 6), stone, pl, [0, 0.66, 0]));
    mesh(rbox(0.3, 0.1, 0.3, 0.03), stoneL, pl, [0, 1.24, 0]);
    mesh(torus(0.12, 0.02, 3, 8), M.ironDark(), pl, [0, 0.8, 0], [Math.PI / 2, 0, 0]);
  }
  // skull piles in the front corners
  const bonem = M.bone();
  for (const sx of [-1, 1]) {
    const sp = pivot(g, sx * (hw - 0.45), 0, hh - 0.4);
    mesh(lathe([[0, 0], [0.32, 0], [0.24, 0.1], [0.1, 0.16], [0, 0.17]], 7, 'bonePile'), M.boneDark(), sp);
    for (let i = 0; i < 7; i++) {
      const a = r() * Math.PI * 2, d = r() * 0.22;
      skull(sp, bonem, [Math.cos(a) * d, 0.16 * (1 - d / 0.32) + 0.02, Math.sin(a) * d], 0.9 + r() * 0.4, r() * 6);
    }
    for (let i = 0; i < 4; i++) bone(sp, bonem, [(r() - 0.5) * 0.4, 0.04, (r() - 0.5) * 0.4], 0.22, r() * 6);
  }
  // braziers
  const brs: [number, number][] = [[-hw + 0.45, 0.2], [hw - 0.45, 0.2], [-hw + 0.45, -hh + 0.55], [hw - 0.45, -hh + 0.55]];
  const nb = lvl >= 3 ? 4 : 2;
  for (let i = 0; i < nb; i++) brazier(p, g, brs[i][0], brs[i][1], 1.25, lvl >= 4 ? 'red' : 'fire', i + 1);
  embers(p, g, w, h);
  p.anim((_dt, t) => {
    const k = 0.6 + Math.sin(t * 1.7) * 0.2 + Math.sin(t * 4.1) * 0.08;
    (cracks.material as THREE.MeshBasicMaterial).opacity = k;
    (cracks2.material as THREE.MeshBasicMaterial).opacity = k * 0.6;
    gem.rotation.y = t;
  });
  p.light(0, 0.7, 0, 0xff3a1a, 1.1 + lvl * 0.15, 4);
  p.light(0, 1.3, -hh + 0.4, 0xff2a1a, 0.8, 2.5);
}

function embers(p: Prop, g: THREE.Group, w: number, h: number): void {
  motes(p, g, 0xff7a2a, 14, Math.min(w, h) * 0.45, 1.6, 0.25, 0.05, 0.02, 99);
}
