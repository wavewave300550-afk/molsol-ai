/**
 * Ch.5 Astral Rift — a shattered isle adrift in a cosmic void. The arena is a flagged
 * slate platform cracked with starlight, a slowly turning rune circle at its heart and
 * crystal clusters bursting from its rim. Rivers of light pour off its edges into the
 * abyss; beyond, smaller islands float at many depths (one carries a ruined gate),
 * ribbons of energy arc between them, and a ring of boulders drifts overhead. A violet
 * and cyan nebula wraps the whole sphere, above and below, with a ringed planet hanging
 * in it.
 */
import * as THREE from 'three';
import { ambientParticles, fogSheets } from '../atmos';
import { arch, column, type StoneStyle } from '../arch';
import { crystalGeo, menhirGeo, rockGeo } from '../geo';
import { runeCircle } from '../decals';
import { type Kit } from '../kit';
import { flowRibbon } from '../liquid';
import { propMaterial, terrainMaterial } from '../materials';
import { buildIsland } from '../terrain';
import { type ThemeOut } from '../theme';
import { Batch, clamp01, fbm, mixHex, smooth, type Rand } from '../util';

const RX = 12.2, RZ = 6.9;
const rimR = (a: number) => (1 / Math.sqrt((Math.cos(a) / RX) ** 2 + (Math.sin(a) / RZ) ** 2)) * (1 + 0.05 * fbm(Math.cos(a) * 2 + 4, Math.sin(a) * 2, 3, 3));
/** normalised elliptical distance from the island centre (1 = rim) */
const ell = (x: number, z: number) => Math.hypot(x / RX, z / RZ);

function height(x: number, z: number): number {
  const e = ell(x, z);
  if (e > 1.08) return -40;
  // flat arena, a raised broken rim with outcrops toward the back corners
  const rim = smooth(0.72, 0.98, e) * (0.25 + 0.35 * (fbm(x * 0.35, z * 0.35, 2, 5) * 0.5 + 0.5));
  const back = smooth(-3, -6.5, z) * smooth(4, 9, Math.abs(x)) * 0.6;
  return rim + back;
}

function crystalCluster(b: Batch, x: number, y: number, z: number, s: number, col: number, R: Rand, glow = 0.45): void {
  const n = 5 + Math.floor(R() * 3);
  for (let i = 0; i < n; i++) {
    const main = i === 0;
    const a = R() * 6.28, d = main ? 0 : (0.25 + R() * 0.35) * s;
    const h = (main ? 2.4 : 0.8 + R() * 1.3) * s;
    const tilt = main ? 0.1 : 0.35 + R() * 0.4;
    b.add(crystalGeo((main ? 0.34 : 0.14 + R() * 0.1) * s, h, 6, 0.28, 0.9), mixHex(col, 0xffffff, R() * 0.25), {
      pos: [x + Math.cos(a) * d, y - 0.15, z + Math.sin(a) * d], rot: [Math.sin(a) * tilt, R() * 3, -Math.cos(a) * tilt], flat: true, ao: 0.5, glow: glow * (0.6 + R() * 0.8),
    });
  }
}

/** a small floating island merged into `b`, returns its top height function */
function floater(b: Batch, x: number, y: number, z: number, r: number, seed: number, top: number, rock: number): (lx: number, lz: number) => number {
  const hf = (lx: number, lz: number) => 0.15 * fbm(lx * 0.5 + seed, lz * 0.5, 2, seed) * smooth(0.2, 1, Math.hypot(lx, lz) / r) - 0.25 * smooth(0.7, 1, Math.hypot(lx, lz) / r);
  const g = buildIsland({
    radius: (a) => r * (1 + 0.14 * fbm(Math.cos(a) * 2 + seed, Math.sin(a) * 2, 2, seed)),
    rings: 5, segs: 28, height: hf, depth: r * 1.7, lip: 0.35, seed,
    paint: (_x, _z, _y, ny, c) => { c.setHex(top).lerp(new THREE.Color(rock), smooth(0.85, 0.6, ny)); },
    underPaint: (_x, _y, _z, t, c) => { c.setHex(rock).lerp(new THREE.Color(0x2a1e48), t * 0.8); },
  });
  g.translate(x, y, z);
  b.addRaw(g);
  return (lx, lz) => y + hf(lx, lz);
}

export function rift(k: Kit): ThemeOut {
  const R = k.R;
  k.height = height;
  k.setGlossMaterial({ rough: 0.15, metal: 0.05, envIntensity: 1.6 });
  const slate: StoneStyle = { color: 0x5a5478, dark: 0x3e3a58 };
  const CY = 0x5ae6ff, MG = 0xd07aff;

  // ---------------------------------------------------------------- main island
  const top = new THREE.Color(0x56546a), topHi = new THREE.Color(0x76748e), rimC = new THREE.Color(0x3e3a52), tile = new THREE.Color(0x6a687e);
  const geo = buildIsland({
    radius: rimR, rings: 30, segs: 120, height, depth: 11, lip: 0.7, seed: 5,
    paint: (x, z, _y, ny, c) => {
      const n1 = fbm(x * 0.12, z * 0.12, 3, 81) * 0.5 + 0.5;
      const e = ell(x, z);
      c.copy(top).lerp(topHi, smooth(0.5, 0.85, n1) * 0.6).lerp(rimC, smooth(0.8, 1.0, e) * 0.7);
      c.lerp(rimC, smooth(0.85, 0.6, ny) * 0.6);
      const pave = clamp01(1 - smooth(0.62, 0.86, e)) * (0.75 + 0.25 * n1);
      c.lerp(tile, pave * 0.7);
      const crack = clamp01(smooth(0.78, 0.98, e) * 0.5 + smooth(0.66, 0.86, n1) * 0.3) * smooth(0.75, 0.95, ny);
      return [pave, crack];
    },
    underPaint: (x, y, z, t, c) => {
      const n = fbm(x * 0.3 + y * 0.2, z * 0.3, 2, 7) * 0.5 + 0.5;
      c.setHex(0x5a5078).lerp(new THREE.Color(0x2a1e48), t * 0.8).multiplyScalar(0.8 + 0.4 * n);
      // glowing mineral seams toward the hanging tips
      if (t > 0.55 && n > 0.62) c.lerp(new THREE.Color(0x6a3ab8), (t - 0.55) * 1.5);
    },
  });
  const terrain = new THREE.Mesh(geo, terrainMaterial(k.u, {
    pattern: 3, tile: 6.5, grout: 0.07, groutDark: 0.5, tintA: 0xf0eaff, tintB: 0xe6f0ff, detail: 1.1, rough: 0.6,
    cracks: { color: 0x4ad8ff, intensity: 2.4, scale: 0.06, width: 0.028 },
  }));
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  k.add(terrain);

  // rune circle under the arena, turning slowly
  const rc = runeCircle({ star: 6, glyphs: 28, rings: [0.55], seed: 5 }, 3.9, 0x7ae8ff, 1.1);
  rc.position.set(0, 0.012, 0.15);
  k.add(rc);
  const rcMat = rc.material as THREE.MeshBasicMaterial;
  const rcBase = rcMat.color.clone();
  k.onUpdate((_dt, t) => {
    rc.rotation.y = t * 0.03;
    rcMat.color.copy(rcBase).multiplyScalar(0.8 + 0.2 * Math.sin(t * 1.3));
  });

  // ---------------------------------------------------------------- rim crystals, obelisks
  const rimSpots: Array<[number, number, number, number]> = [
    [-9.6, -3.6, 1.25, CY], [-6.0, -5.4, 0.9, MG], [7.4, -5.0, 1.1, CY], [10.4, -2.6, 1.35, MG], [-11.0, 1.2, 0.8, MG], [11.3, 1.6, 0.75, CY], [0.8, -6.2, 0.7, CY], [-3.2, -6.0, 0.55, MG],
  ];
  for (const [x, z, s, c] of rimSpots) {
    crystalCluster(k.gloss, x, height(x, z), z, s, c, R);
    k.halos.add(x, height(x, z) + 1.2 * s, z, c, 3.4 * s, 0.35);
  }
  for (const [x, z, ry] of [[-8.2, -4.9, 0.3], [4.4, -6.0, -0.2], [-11.4, -1.4, 0.9]] as const) {
    const y = height(x, z);
    k.near.add(menhirGeo(0.7, 2.5, 0.45, x), slate.color, { pos: [x, y - 0.15, z], rot: [0, ry, 0.04], ao: 0.45 });
    for (let i = 0; i < 4; i++) k.near.add(new THREE.BoxGeometry(0.16, 0.05, 0.03), CY, { pos: [x + Math.sin(ry) * 0.235, y + 0.5 + i * 0.42, z + Math.cos(ry) * 0.235], rot: [0, ry, (i % 2 ? 1 : -1) * 0.5], glow: 3, ao: 0 });
  }
  for (let i = 0; i < 24; i++) {
    const a = R() * Math.PI * 2, e = 0.8 + R() * 0.17;
    const x = Math.cos(a) * RX * e, z = Math.sin(a) * RZ * e;
    if (z > 2.5 && Math.abs(x) < 11) continue;
    k.near.add(rockGeo(0.25 + R() * 0.35, i + 40, 1, 0.35, 0.3), mixHex(0x4a4462, 0x5e587a, R()), { pos: [x, height(x, z) - 0.05, z], rot: [0, R() * 6, 0], ao: 0.4 });
  }

  // ---------------------------------------------------------------- falls of light off the edges
  for (const [x, z, w] of [[-11.7, -1.8, 1.2], [11.9, -0.8, 1.0], [-5.5, -6.4, 0.8]] as const) {
    const y = height(x, z) - 0.15;
    k.add(flowRibbon({ path: [[x, y, z], [x * 1.01, y - 4, z], [x * 1.02, y - 12, z]], width: (t) => w * (1 + t * 0.6), mode: 'fall', orient: 'face', hot: 0x3aa8ff, hot2: 0xc8f4ff, intensity: 1.8, speed: 0.25, segments: 24, additive: true }, k.u));
    k.halos.add(x, y - 0.2, z + 0.2, CY, 3.0, 0.4);
  }

  // ---------------------------------------------------------------- distant floating islands
  const rock = 0x40385a, grassTop = 0x5a5a8a;
  const isl: Array<[number, number, number, number, number]> = [
    [-17, -1.6, -15, 3.6, 1], [15.5, 0.6, -18, 4.4, 2], [-5, 4.5, -27, 3.2, 3], [25, -3.5, -11, 2.6, 4], [-27, 3.5, -24, 5.2, 5], [4.5, -4.5, -19, 2.2, 6], [-36, -2, -6, 3.5, 7], [36, 5, -22, 4.5, 8], [10, 9, -34, 3.5, 9],
  ];
  const tops: Array<{ x: number; z: number; r: number; h: (lx: number, lz: number) => number }> = [];
  for (const [x, y, z, r, seed] of isl) tops.push({ x, z, r, h: floater(k.far, x, y, z, r, seed, grassTop, rock) });
  // crystals and pines on them, a ruined gate on the large right island
  for (const [i, t] of tops.entries()) {
    const n = 2 + (i % 3);
    for (let j = 0; j < n; j++) {
      const a = R() * 6.28, d = R() * t.r * 0.6;
      crystalCluster(k.far, t.x + Math.cos(a) * d, t.h(Math.cos(a) * d, Math.sin(a) * d), t.z + Math.sin(a) * d, 0.5 + R() * 0.5, j % 2 ? MG : CY, R, 0.7);
    }
  }
  const gate = tops[1];
  const gs: StoneStyle = { color: 0x8a84a8, dark: 0x5e587a };
  arch(k.far, gate.x - 0.5, gate.h(-0.5, 0) - 0.1, gate.z, { span: 2.2, pierH: 2.2, pierW: 0.6, depth: 0.7, thick: 0.5, style: gs, stones: 11, missing: 3, R, ry: -0.2 });
  column(k.far, gate.x + 2.4, gate.h(2.4, 1), gate.z + 1, { r: 0.3, h: 2.6, style: gs, intact: 0.6, R });
  column(k.far, gate.x - 2.6, gate.h(-2.6, 1.2), gate.z + 1.2, { r: 0.3, h: 2.6, style: gs, intact: 1, R });

  // ribbons of energy arcing between islands
  k.add(flowRibbon({ path: [[-9.8, 0.6, -3.8], [-12, 3.5, -8], [-15, 2.6, -12], [-16.5, -0.8, -14.5]], width: 0.35, mode: 'energy', hot: 0x5ae6ff, hot2: 0xb08aff, edge: 0x3a6aff, intensity: 2.2, speed: 0.6, segments: 60, additive: true }, k.u));
  k.add(flowRibbon({ path: [[10.4, 0.8, -2.8], [12.5, 4, -7], [14.5, 4.2, -13], [15.2, 1.6, -17]], width: 0.3, mode: 'energy', hot: 0xd07aff, hot2: 0x7ae8ff, edge: 0xa040ff, intensity: 2.2, speed: 0.5, segments: 60, additive: true }, k.u));

  // ---------------------------------------------------------------- drifting boulder ring overhead
  const orbit = new Batch(R);
  for (let i = 0; i < 16; i++) {
    const a = Math.PI * (1.08 + (i / 15) * 0.84) + (R() - 0.5) * 0.1;
    const rr = 17 + R() * 5, y = 3 + R() * 5;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr * 0.9;
    orbit.add(rockGeo(0.5 + R() * 1.0, 100 + i, 1, 0.25, 0.4), mixHex(0x4a4266, 0x6a6290, R()), { pos: [x, y, z], rot: [R() * 3, R() * 3, R() * 3], ao: 0.5, top: 0x7a74a8, topAmt: 0.4 });
    if (R() < 0.4) crystalCluster(orbit, x, y + 0.4, z, 0.35, i % 2 ? CY : MG, R, 0.8);
  }
  const og = orbit.build();
  if (og) {
    const om = new THREE.Mesh(og, propMaterial(k.u, {}));
    om.name = 'orbit';
    k.add(om);
    k.onUpdate((_dt, t) => {
      om.rotation.y = Math.sin(t * 0.04) * 0.12;
      om.position.y = Math.sin(t * 0.3) * 0.25;
    });
  }

  // ---------------------------------------------------------------- atmosphere
  k.add(fogSheets([
    { x: 0, z: -16, w: 90, d: 14, y: -6, soft: 1, opacity: 0.5 },
    { x: 0, z: -40, w: 120, d: 30, y: -3, soft: 1.5, opacity: 0.6 },
  ], 0x4a2a8a, k.u, height, 0.5));
  k.add(ambientParticles({ kind: 'sparkles', count: 180, box: [-18, 18, -2, 8, -16, 6], color: 0xb8f4ff, color2: 0xe0b8ff, size: 0.08, speed: 0.5, intensity: 2.6 }, k.u));
  k.add(ambientParticles({ kind: 'spores', count: 90, box: [-16, 16, -0.2, 6, -10, 5], color: 0x7ae8ff, color2: 0xb88aff, size: 0.06, speed: 0.5, intensity: 1.8, wiggle: 0.5, drift: [0.2, 0.1] }, k.u));

  return {
    sky: {
      zenith: 0x08081e, horizon: 0x24124a, ground: 0x0e0824, curve: 0.6,
      sunDir: [0.3, 0.22, -0.93], sunColor: 0xc8e0ff, sunSize: 0.0012, sunGlow: 0.9, sunDisc: 5,
      moon: { dir: [-0.6, 0.2, -0.77], color: 0xd8b8ff, size: 0.012, glow: 0.5 },
      nebula: { a: 0xa040ff, b: 0x20b8ff, strength: 1.5, tilt: 0.18, center: 0.02, width: 1.6 },
      stars: { count: 1500, size: 1.6, brightness: 1.0, full: true },
    },
    fog: { color: 0x1c1238, near: 26, far: 110, menuNear: 30, menuFar: 120 },
    hemi: { sky: 0xa0a0e0, ground: 0x3a2458, intensity: 0.75 },
    sun: { color: 0xe8e0ff, intensity: 3.0, pos: [-6, 12, 8] },
    ibl: { top: 0x24185a, horizon: 0x5a3aa0, bottom: 0x1a0a3a, sunDir: [-0.4, 0.6, 0.6], sun: 0xe8e0ff, sunStrength: 4, intensity: 1.0, blobs: [{ dir: [-0.7, 0.2, -0.6], color: 0x3ad0ff, strength: 3, size: 2 }, { dir: [0.7, 0.1, -0.6], color: 0xc050ff, strength: 3, size: 2 }] },
    envIntensity: 0.7,
    grade: { exposure: 1.05, filmic: 0.55, contrast: 1.1, saturation: 1.04, lift: [0.02, 0.012, 0.04], gain: [1.0, 0.98, 1.04], bloom: 0.72, bloomThreshold: 0.95, bloomRadius: 0.8, vignette: 0.38 },
    lights: [
      { color: 0x5ad8ff, intensity: 5, distance: 12, pos: [-9.6, 2.2, -3.4], decay: 1.5 },
      { color: 0xc070ff, intensity: 5, distance: 12, pos: [10.2, 2.2, -2.6], decay: 1.5 },
    ],
  };
}
