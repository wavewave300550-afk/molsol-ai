/**
 * Ch.3 Gloamfen Marsh — a mossy hummock in a lantern-lit fen at dusk. Glowing water
 * surrounds the arena; a plank boardwalk on posts crosses the channel behind it to a
 * far bank of weeping willows and a stilt hut with a lit window. Stone lanterns mark the
 * corners, reeds and cattails crowd the shorelines, lily pads and lotus float on the
 * water, low mist drifts across it and fireflies and spores rise into the violet sky.
 */
import * as THREE from 'three';
import { ambientParticles, fogSheets, lightShafts, type Halos } from '../atmos';
import { lantern, type StoneStyle } from '../arch';
import { chamferBox, crystalGeo, lathe, rockGeo, taperTube, willowStrandGeo } from '../geo';
import { ridges, type Kit } from '../kit';
import { waterSurface } from '../liquid';
import { boulder, mushroom, scatter, willowTree } from '../nature';
import { foliageMaterial, terrainMaterial } from '../materials';
import { buildGridTerrain } from '../terrain';
import { inArena, inMapLane, type ThemeOut } from '../theme';
import { clamp01, fbm, mixHex, smooth, type Batch, type Rand } from '../util';

const WATER = -0.32;

/** islets: [x, z, radius, height] */
const ISLETS: Array<[number, number, number, number]> = [
  [-14.6, -2.2, 2.9, 0.35], [14.8, -2.6, 3.0, 0.4], [-16.5, 3.6, 2.4, 0.25], [16.8, 3.2, 2.5, 0.3],
  [-7.5, -8.6, 1.3, 0.05], [8.8, -8.2, 1.1, 0.0], [-21, -6, 3, 0.4], [22, -5.5, 3.2, 0.5],
];

function height(x: number, z: number): number {
  // marsh bed
  let y = -0.95 + fbm(x * 0.12, z * 0.12, 3, 5) * 0.25;
  // the arena hummock (flat top), slightly irregular rim
  // superellipse with a wobbly rim so the hummock reads as an organic island
  const se = Math.pow(Math.pow(Math.abs(x) / 11.6, 3) + Math.pow(Math.abs(z - 0.3) / 5.2, 3), 1 / 3);
  const wob = fbm(Math.atan2(z, x) * 2.2, se * 0.5, 3, 8) * 0.16 + fbm(x * 0.25, z * 0.25, 2, 9) * 0.06;
  const inside = 1 - smooth(0.86, 1.06, se + wob);
  y = y * (1 - inside) + inside * (fbm(x * 0.3, z * 0.3, 2, 3) * 0.06 * smooth(4.5, 8, Math.abs(x)));
  // far bank with willows, rising gently
  const back = smooth(-11, -13.5, z);
  y = Math.max(y, -0.95 + back * (1.0 + 0.5 * fbm(x * 0.1, 7.7, 2, 2)) + smooth(-20, -40, z) * 2.5);
  // side banks
  const side = smooth(19, 26, Math.abs(x));
  y = Math.max(y, -0.95 + side * (1.1 + 0.6 * fbm(z * 0.1, 3.3, 2, 4)));
  // willow islets
  for (const [ix, iz, r, h] of ISLETS) {
    const d = Math.hypot(x - ix, z - iz) / r;
    if (d < 1.4) y = Math.max(y, -0.95 + (h + 0.95) * (1 - smooth(0.55, 1.15, d + fbm(x * 0.5, z * 0.5, 2, 9) * 0.2)));
  }
  return y;
}

// ------------------------------------------------------------------ bespoke props
/** Stone lantern (tōrō): plinth, shaft, lit fire box and a flared cap. */
function stoneLantern(b: Batch, halos: Halos, x: number, y: number, z: number, s: number, st: StoneStyle, glow: number, R: Rand): void {
  const ry = R() * 0.6;
  b.add(chamferBox(0.75 * s, 0.22 * s, 0.75 * s, 0.05), st.dark ?? st.color, { pos: [x, y + 0.08 * s, z], rot: [0, ry, 0], top: st.moss, topAmt: 0.6, ao: 0.3 });
  b.add(lathe([[0.2, 0], [0.16, 0.1], [0.14, 0.8], [0.2, 0.9]], 6), st.color, { pos: [x, y + 0.18 * s, z], scl: s, rot: [0, ry, 0], ao: 0.45 });
  b.add(chamferBox(0.62 * s, 0.12 * s, 0.62 * s, 0.03), st.color, { pos: [x, y + 1.12 * s, z], rot: [0, ry, 0], top: st.moss, topAmt: 0.5 });
  // fire box: four posts around a glowing core
  b.add(chamferBox(0.34 * s, 0.34 * s, 0.34 * s, 0.03), glow, { pos: [x, y + 1.36 * s, z], rot: [0, ry, 0], glow: 2.4, ao: 0 });
  for (let i = 0; i < 4; i++) {
    const a = ry + Math.PI / 4 + (i * Math.PI) / 2;
    b.add(chamferBox(0.08 * s, 0.42 * s, 0.08 * s, 0.015), st.color, { pos: [x + Math.cos(a) * 0.25 * s, y + 1.38 * s, z - Math.sin(a) * 0.25 * s], rot: [0, ry, 0], ao: 0 });
  }
  // flared roof with an upturned rim and a finial
  b.add(lathe([[0.62, 0], [0.56, 0.07], [0.3, 0.22], [0.1, 0.34], [0.0001, 0.36]], 4), st.color, { pos: [x, y + 1.58 * s, z], scl: s, rot: [0, ry + Math.PI / 4, 0], top: st.moss, topAmt: 0.75, ao: 0.1 });
  b.add(lathe([[0.0001, 0], [0.08, 0.04], [0.06, 0.14], [0.0001, 0.22]], 6), st.color, { pos: [x, y + 1.92 * s, z], scl: s, ao: 0 });
  halos.add(x, y + 1.36 * s, z, glow, 1.6 * s, 0.8);
}

/** Wooden boardwalk along a polyline: jittered planks on stringers and posts. */
function boardwalk(b: Batch, pts: Array<[number, number, number]>, w: number, wood: number, R: Rand): void {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const len = curve.getLength();
  const n = Math.floor(len / 0.34);
  const P = new THREE.Vector3(), T = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T);
    const ry = Math.atan2(T.x, T.z);
    if (R() < 0.06) continue; // missing plank
    const sag = R() < 0.12 ? -0.06 : 0;
    b.add(chamferBox(w * (0.9 + R() * 0.2), 0.07, 0.28, 0.02), mixHex(wood, 0x2a2018, R() * 0.4), { pos: [P.x + (R() - 0.5) * 0.08, P.y + sag, P.z], rot: [(R() - 0.5) * 0.06, ry + (R() - 0.5) * 0.08, (R() - 0.5) * 0.05], ao: 0.1, jitter: 0.25, top: 0x5a7040, topAmt: R() < 0.3 ? 0.4 : 0 });
    if (i % 5 === 0) {
      for (const side of [-1, 1]) {
        const ox = Math.cos(ry) * side * w * 0.5, oz = -Math.sin(ry) * side * w * 0.5;
        const top = P.y + (i % 10 === 0 ? 0.55 : 0.08);
        b.add(new THREE.CylinderGeometry(0.07, 0.085, top - (P.y - 1.3), 6), shade3(wood), { pos: [P.x + ox, (top + P.y - 1.3) / 2, P.z + oz], rot: [(R() - 0.5) * 0.08, R(), (R() - 0.5) * 0.08], ao: 0.6 });
      }
    }
  }
}
const shade3 = (h: number) => mixHex(h, 0x1a1410, 0.3);

/** Stilt hut with a thatched roof and a warm window. */
function stiltHut(b: Batch, halos: Halos, x: number, y: number, z: number, ry: number, R: Rand): void {
  const wood = 0x5a4232, thatch = 0x8a7448;
  const c = Math.cos(ry), s = Math.sin(ry);
  const P = (lx: number, ly: number, lz: number): [number, number, number] => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  for (const [lx, lz] of [[-1.1, -0.9], [1.1, -0.9], [-1.1, 0.9], [1.1, 0.9], [0, 1.4]] as const) {
    b.add(new THREE.CylinderGeometry(0.08, 0.1, 2.0, 6), shade3(wood), { pos: P(lx, 0.1, lz), rot: [0, R(), (R() - 0.5) * 0.1], ao: 0.6 });
  }
  b.add(chamferBox(2.8, 0.12, 3.2, 0.03), wood, { pos: P(0, 1.1, 0.2), rot: [0, ry, 0] });
  // plank walls
  for (let i = 0; i < 7; i++) {
    const ly = 1.3 + i * 0.22;
    b.add(chamferBox(2.3, 0.2, 2.0, 0.03), mixHex(wood, 0x3a2a20, R() * 0.5), { pos: P(0, ly, -0.1), rot: [0, ry, (R() - 0.5) * 0.02], ao: 0.15 });
  }
  b.add(chamferBox(0.42, 0.34, 0.05, 0.02), 0xffb860, { pos: P(0.45, 1.95, 0.92), rot: [0, ry, 0], glow: 2.6, ao: 0 });
  b.add(chamferBox(0.5, 0.06, 0.08, 0.02), wood, { pos: P(0.45, 1.75, 0.95), rot: [0, ry, 0] });
  b.add(chamferBox(0.5, 0.75, 0.05, 0.02), 0x2a1c16, { pos: P(-0.5, 1.68, 0.92), rot: [0, ry, 0] });
  // thatched roof: a squashed four-sided cone, sagging
  b.add(new THREE.ConeGeometry(2.25, 1.6, 4, 2), thatch, { pos: P(0, 3.55, -0.1), rot: [0, ry + Math.PI / 4, 0], scl: [1, 1, 0.9], ao: 0.4, top: 0x5a6a3a, topAmt: 0.3 });
  b.add(new THREE.ConeGeometry(1.9, 1.3, 4, 1), shade3(thatch), { pos: P(0, 3.25, -0.1), rot: [0, ry + Math.PI / 4, 0], scl: [1, 1, 0.9], ao: 0.2 });
  // porch with a hanging lantern
  b.add(chamferBox(1.6, 0.08, 0.9, 0.02), wood, { pos: P(0, 1.14, 1.5), rot: [0, ry, 0.03] });
  const lp = P(0.85, 2.15, 1.25);
  b.add(chamferBox(0.16, 0.2, 0.16, 0.03), 0xffa040, { pos: lp, glow: 2.8 });
  halos.add(lp[0], lp[1], lp[2], 0xffa040, 1.6, 0.9);
  halos.add(...P(0.45, 1.95, 1.0), 0xffb060, 1.2, 0.5);
}

/** Clump of reeds and cattails (wind-swayed). */
function reeds(b: Batch, x: number, y: number, z: number, n: number, R: Rand): void {
  for (let i = 0; i < n; i++) {
    const a = R() * 6.28, d = R() * 0.45;
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    const h = 0.8 + R() * 0.9;
    const tilt: [number, number, number] = [(R() - 0.5) * 0.35, R() * 3, (R() - 0.5) * 0.35];
    b.add(crystalGeo(0.022, h, 3, 0.5, 0.5), mixHex(0x4a6a32, 0x8a8a44, R()), { pos: [px, y - 0.1, pz], rot: tilt, wind: 1.3, ao: 0.6, jitter: 0.2 });
    if (R() < 0.35) {
      // cattail head on its own stalk
      b.add(new THREE.CylinderGeometry(0.008, 0.012, h * 1.05, 3), 0x5a6a38, { pos: [px + 0.05, y - 0.1 + h * 0.52, pz], wind: 0.9, ao: 0.2, aoFrom: y - 0.1, aoTo: y + h });
      b.add(new THREE.CapsuleGeometry(0.035, 0.18, 2, 6), 0x5a3a24, { pos: [px + 0.05, y - 0.1 + h * 1.05, pz], wind: 1.0, ao: 0, aoFrom: y - 0.1, aoTo: y + h * 1.1 });
    }
  }
}

export function gloam(k: Kit): ThemeOut {
  const R = k.R;
  k.height = height;
  const stone: StoneStyle = { color: 0x8e8c84, dark: 0x6a6a64, moss: 0x5a7a3a, mossAmt: 0.8 };

  // ---------------------------------------------------------------- terrain
  const moss = new THREE.Color(0x4e7238), mossHi = new THREE.Color(0x7c9c46), peat = new THREE.Color(0x3c3228), wet = new THREE.Color(0x2e2a24), slab = new THREE.Color(0x8a8a80);
  const tmp = new THREE.Color();
  const geo = buildGridTerrain({
    sx: 95, z0: -95, z1: 40, nx: 136, nz: 104, focus: 0.64, height,
    paint: (x, z, y, ny, c) => {
      const n1 = fbm(x * 0.09, z * 0.09, 3, 51) * 0.5 + 0.5;
      const n2 = fbm(x * 0.3, z * 0.3, 2, 52) * 0.5 + 0.5;
      c.copy(peat).lerp(moss, smooth(0.08, 0.42, n1)).lerp(mossHi, smooth(0.62, 0.9, n1) * 0.7);
      c.lerp(tmp.setHex(0x9a9a4a), smooth(0.72, 0.9, n2) * 0.25); // lichen
      // wet dark shoreline
      c.lerp(wet, 1 - smooth(WATER - 0.05, WATER + 0.3, y));
      c.lerp(tmp.setHex(0x1e2a26), 1 - smooth(WATER - 0.6, WATER - 0.1, y));
      c.lerp(peat, smooth(0.85, 0.6, ny) * 0.6);
      // sunken shrine slabs in the middle of the hummock
      const pr = Math.hypot(x / 6.8, z / 3.9);
      const pn = fbm(x * 0.36, z * 0.36, 3, 61) * 0.5 + 0.5;
      const pave = clamp01((1 - smooth(0.6, 1.0, pr)) * smooth(0.36, 0.56, pn + (1 - pr) * 0.3)) * smooth(-0.1, 0.0, y);
      c.lerp(slab, pave * 0.85);
      c.multiplyScalar(1 - 0.2 * smooth(22, 60, Math.hypot(x, z)));
      return [pave, 0];
    },
  });
  const terrain = new THREE.Mesh(geo, terrainMaterial(k.u, {
    pattern: 3, tile: 7, grout: 0.08, groutDark: 0.6, groutTint: 0x3e5a2c, groutTintAmt: 0.6,
    tintA: 0xe8f4e0, tintB: 0xf4ecf4, detail: 1.3, rough: 0.8,
  }));
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  k.add(terrain);

  // ---------------------------------------------------------------- glowing fen water
  k.add(waterSurface({
    x0: -46, x1: 46, z0: -34, z1: 14, level: WATER, res: 0.85,
    deep: 0x08141e, shallow: 0x1e3a3e, sky: 0x7a6a9e, foam: 0xbfe8e0, foamAmt: 0.18,
    glow: 0x3ae0c0, glowAmt: 0.5,
    sunDir: [0.35, 0.12, -0.93], sunColor: 0xffa878, spec: 2.4, depthScale: 0.7, refl: 0.5, flow: 0.3,
  }, height, k.u));

  // ---------------------------------------------------------------- boardwalk, lanterns, shrine stones
  const bwPts: Array<[number, number, number]> = [[2.4, 0.02, -4.4], [2.9, 0.0, -6.5], [2.2, -0.02, -9.0], [3.4, 0.0, -11.2], [4.4, 0.08, -13.4]];
  boardwalk(k.near, bwPts, 1.25, 0x6a5038, R);
  for (const [x, z] of [[3.3, -6.2], [1.5, -9.4], [4.3, -12.0]] as const) lantern(k.near, k.halos, x, -0.1, z, 1.15, 0x2a2420, 0xffa848);
  // a second, broken jetty running out to the left islet
  boardwalk(k.far, [[-10.2, 0.0, -1.6], [-11.6, -0.05, -2.0], [-12.8, 0.05, -2.3]], 1.0, 0x5a4432, R);
  for (const [x, z] of [[-7.8, -4.4], [7.6, -4.3]] as const) stoneLantern(k.near, k.halos, x, height(x, z), z, 1.0, stone, 0xffb050, R);
  for (const [x, z] of [[-12.6, 1.6], [12.4, 0.9]] as const) stoneLantern(k.near, k.halos, x, height(x, z), z, 0.85, stone, 0xffb050, R);
  // weathered shrine stones half sunk at the arena rim
  for (const [x, z, s] of [[-9.8, -3.0, 0.45], [10.3, -2.6, 0.5], [-6.6, 4.4, 0.3], [6.2, 4.6, 0.32], [10.6, 3.8, 0.4]] as const) {
    k.near.add(rockGeo(s, Math.floor(x * 13), 1, 0.4, 0.25), 0x7a7a70, { pos: [x, height(x, z) - s * 0.2, z], scl: [1.2, 0.8, 1], top: stone.moss, topAmt: 0.8, ao: 0.45 });
  }

  // ---------------------------------------------------------------- willows, hut, snags
  const leaves = k.useLeaves({ sway: 0.06, bottom: 0.38, top: 0.24, rim: 0xffb8a8, rimStrength: 0.55, soft: 0.55, dapple: 0.25 });
  const pal = { trunk: 0x4a3a2e, leaves: [0x46683a, 0x52743e, 0x3e5e3a, 0x5a7a46] };
  const willows: Array<[number, number, number]> = [
    [-14.6, -2.4, 1.3], [15.0, -2.8, 1.35], [-16.8, 3.8, 1.05], [17.0, 3.0, 1.1],
    [-12.5, -14.6, 1.45], [-6.0, -15.6, 1.3], [9.0, -14.8, 1.5], [15.5, -14.2, 1.35], [-19.5, -13.5, 1.4], [22, -12.8, 1.5], [1.2, -17.5, 1.2],
    [-21.5, -6.2, 1.4], [22.4, -5.8, 1.5], [-27, -2, 1.5], [27, 0, 1.5],
  ];
  const strands = k.instanced(willowStrandGeo(14, 5), foliageMaterial(k.u, { sway: 0.09, bottom: 0.55, top: 0.3, rim: 0xffb8a8, rimStrength: 0.6, soft: 0.4, dapple: 0.3 }), false);
  for (const [x, z, s] of willows) willowTree(k.far, leaves, x, height(x, z) - 0.05, z, s, pal, 0x6a8a4a, R, strands);
  stiltHut(k.far, k.halos, -3.6, -0.6, -13.6, 0.25, R);
  // dead snags standing in the water
  for (const [x, z, s] of [[-9.6, -7.2, 1.0], [11.8, -9.6, 1.2], [-17.8, -9.5, 1.3], [6.4, -10.4, 0.7]] as const) {
    const y = height(x, z);
    k.far.add(taperTube([[0, -0.4, 0], [0.15 * s, 1.2 * s, 0.05], [-0.1 * s, 2.3 * s, 0], [0.2 * s, 2.9 * s, -0.1]], 0.16 * s, 0.03, 6, 3), 0x3a3028, { pos: [x, y, z], ao: 0.35 });
    k.far.add(taperTube([[0, 0, 0], [0.5 * s, 0.4 * s, 0], [0.9 * s, 0.35 * s, 0.15]], 0.06 * s, 0.015, 4, 2), 0x3a3028, { pos: [x + 0.1, y + 1.7 * s, z] });
  }
  // arching roots around the islet willows
  for (const [x, z, s] of willows.slice(0, 4)) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + R();
      const y = height(x, z);
      k.far.add(taperTube([[0, 0.7 * s, 0], [Math.cos(a) * 0.6 * s, 0.6 * s, Math.sin(a) * 0.6 * s], [Math.cos(a) * 1.1 * s, -0.4, Math.sin(a) * 1.1 * s]], 0.09 * s, 0.03, 5, 2), 0x4a3a2e, { pos: [x, y, z], ao: 0.4 });
    }
  }

  // ---------------------------------------------------------------- shoreline life
  const shoreOk = (x: number, z: number) => { const y = height(x, z); return y > WATER - 0.35 && y < WATER + 0.12 && !inArena(x, z, 0.5, 0.3) && !(Math.abs(x - 2.8) < 1.4 && z < -4); };
  for (const [x, z] of scatter(46, R, -26, 26, -16, 8, shoreOk)) reeds(k.far, x, height(x, z), z, 4 + Math.floor(R() * 5), R);
  // lily pads and lotus on open water
  const padOk = (x: number, z: number) => height(x, z) < WATER - 0.12 && !(Math.abs(x - 2.8) < 1.3 && z < -4);
  for (const [x, z] of scatter(70, R, -24, 24, -14, 8, padOk)) {
    const r = 0.18 + R() * 0.26;
    const pad = new THREE.CylinderGeometry(r, r, 0.02, 10, 1, false, 0.3, Math.PI * 2 - 0.5);
    k.far.add(pad, mixHex(0x3a6a38, 0x6a8a3e, R()), { pos: [x, WATER + 0.012, z], rot: [0, R() * 6.28, 0], ao: 0, jitter: 0.2 });
    if (R() < 0.18) {
      k.far.add(lathe([[0.0001, 0], [0.09, 0.03], [0.13, 0.1], [0.08, 0.15]], 7), R() < 0.6 ? 0xff9ac8 : 0xfff0f4, { pos: [x + 0.05, WATER + 0.02, z], ao: 0, glow: 0.6 });
    }
  }
  // glowing mushroom clusters on the islets and the arena rim
  for (const [x, z] of [[-13.4, -1.0], [13.6, -1.6], [-15.6, 2.4], [-10.2, 3.6], [10.6, -3.8], [-6.4, -10.0], [8.2, -9.4], [16.2, 4.2]] as const) {
    for (let i = 0; i < 5; i++) {
      const px = x + (R() - 0.5) * 0.9, pz = z + (R() - 0.5) * 0.7;
      mushroom(k.far, px, height(px, pz) - 0.02, pz, 0.7 + R() * 1.1, mixHex(0x40d8e8, 0x8a9aff, R()), 0xd8e4e0, 1.6);
    }
    k.halos.add(x, height(x, z) + 0.35, z, 0x40c8e0, 1.4, 0.35);
  }
  for (const [x, z] of scatter(14, R, -22, 22, -12, 8, (x, z) => height(x, z) > WATER + 0.05 && !inArena(x, z, 1.5, 0.4) && !inMapLane(x, z))) {
    boulder(k.far, x, height(x, z), z, 0.25 + R() * 0.4, mixHex(0x6a6a62, 0x7e7c72, R()), R, 0x5a7a3a);
  }
  // moss clumps on the hummock rim
  for (const [x, z] of scatter(16, R, -11, 11, -5, 5, (x, z) => !inArena(x, z, -1.2, -0.4) && height(x, z) > -0.05)) {
    leaves.add(x, height(x, z) + 0.05, z, [0.45 + R() * 0.3, 0.2, 0.4 + R() * 0.3], R() * 6, mixHex(0x40602e, 0x5a7a3a, R()));
  }

  // glowing bell flowers dotted around the rim
  for (const [x, z] of scatter(46, R, -12, 12, -5, 6, (x, z) => !inArena(x, z, -0.6, -0.2) && height(x, z) > -0.08)) {
    const y = height(x, z), h = 0.25 + R() * 0.25;
    k.far.add(new THREE.CylinderGeometry(0.008, 0.012, h, 3), 0x4a6a30, { pos: [x, y + h / 2, z], wind: 0.6, ao: 0.3 });
    k.far.add(new THREE.SphereGeometry(0.045, 6, 4), R() < 0.6 ? 0x7af0ff : 0xc8a0ff, { pos: [x, y + h, z], glow: 2.2, wind: 0.6, aoFrom: y, aoTo: y + h });
  }

  // marsh grass, thick at the rim, sparse in the middle
  k.meadow(1300, [-24, 24, -16, 9], (x, z) => {
    const y = height(x, z);
    if (y < WATER + 0.02) return 0;
    const pr = Math.hypot(x / 7, z / 4);
    return 0.12 + 0.88 * smooth(0.6, 1.25, pr);
  }, [0x4a7030, 0x5e7e36, 0x748a3c, 0x3e5e2c], [0.3, 0.62]);

  // ---------------------------------------------------------------- atmosphere
  k.add(lightShafts([
    { top: [10, 10, -22], bottom: [6.5, -0.4, -12.5], wTop: 2.2, wBottom: 4.0, color: 0xffb890, intensity: 0.2 },
    { top: [16, 10, -20], bottom: [12.5, -0.4, -11], wTop: 1.4, wBottom: 2.6, color: 0xffc0a0, intensity: 0.16 },
  ], k.u));
  k.add(fogSheets([
    { x: -13, z: -7.5, w: 26, d: 6, y: WATER + 0.12, soft: 0.25, opacity: 0.75 },
    { x: 13, z: -8.0, w: 26, d: 6, y: WATER + 0.12, soft: 0.25, opacity: 0.75 },
    { x: 0, z: -10.5, w: 50, d: 4, y: WATER + 0.55, soft: 0.4, opacity: 0.45 },
    { x: 0, z: 9.5, w: 50, d: 5, y: WATER + 0.18, soft: 0.25, opacity: 0.55 },
    { x: 0, z: -30, w: 90, d: 26, y: 2.2, soft: 1.5 },
  ], 0xb8acd8, k.u, height, 0.55));
  k.add(ambientParticles({ kind: 'fireflies', count: 90, box: [-18, 18, -0.2, 3.2, -14, 7], color: 0xffe880, color2: 0xb8ff8a, size: 0.09, speed: 0.55, intensity: 2.6 }, k.u));
  k.add(ambientParticles({ kind: 'spores', count: 110, box: [-16, 16, -0.3, 6, -13, 6], color: 0x7af0ff, color2: 0xc0a8ff, size: 0.06, speed: 0.35, intensity: 1.8, wiggle: 0.7, drift: [0.4, 0.2] }, k.u));

  k.add(ridges([
    { radius: 66, height: 8, base: 0, color: 0x2e3048, foot: 0x6a6488, jag: 0.12, freq: 3, trees: 80, seed: 13 },
    { radius: 88, height: 13, base: -1, color: 0x403e60, foot: 0x847aa0, jag: 0.25, freq: 2.4, trees: 50, seed: 17 },
    { radius: 112, height: 20, base: -2, color: 0x5a5478, foot: 0x9a8aaa, jag: 0.55, freq: 1.6, seed: 19 },
  ]));

  return {
    sky: {
      zenith: 0x1c2250, horizon: 0xf09878, ground: 0x2c2a44, curve: 0.42,
      sunDir: [0.35, 0.05, -0.94], sunColor: 0xffa070, sunSize: 0.003, sunGlow: 1.6, sunDisc: 3,
      moon: { dir: [-0.5, 0.38, -0.78], color: 0xe8f0ff, size: 0.0016, glow: 0.6 },
      clouds: { cover: 0.46, lit: 0xf6a8a0, shade: 0x4a3e6e, scale: 0.24, speed: 0.004, alpha: 0.9 },
      bank: { height: 0.12, lit: 0xf0a888, shade: 0x3a3462, alpha: 0.9 },
      stars: { count: 260, size: 1.4, brightness: 0.8 },
    },
    fog: { color: 0x6e6490, near: 17, far: 70, menuNear: 22, menuFar: 80 },
    hemi: { sky: 0x8a94d8, ground: 0x2a3a2c, intensity: 0.85 },
    sun: { color: 0xffc8aa, intensity: 3.3, pos: [-7, 9, 8] },
    ibl: { top: 0x283266, horizon: 0xd08a80, bottom: 0x1a3434, sunDir: [0.35, 0.15, -0.92], sun: 0xffa070, sunStrength: 4, intensity: 1.0, blobs: [{ dir: [0, -0.7, 0.3], color: 0x30b8a8, strength: 1.2, size: 2 }] },
    envIntensity: 0.6,
    grade: { exposure: 1.04, filmic: 0.55, contrast: 1.08, saturation: 1.1, lift: [0.018, 0.01, 0.04], gain: [1.04, 0.98, 1.0], bloom: 0.7, bloomThreshold: 0.95, bloomRadius: 0.75, vignette: 0.36 },
    lights: [
      { color: 0xffa048, intensity: 3.5, distance: 9, pos: [-7.8, 1.6, -4.0], decay: 1.8 },
      { color: 0xffa048, intensity: 3.5, distance: 9, pos: [7.6, 1.6, -3.9], decay: 1.8 },
    ],
  };
}
