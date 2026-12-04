/**
 * Ch.1 Verdant Hollow — a sunlit forest clearing built around a half-buried ancient plaza.
 * A brook cuts across behind the arena; beyond it a low mossy bench carries a ruined arch,
 * a broken colonnade and rune-carved menhirs under the overhanging canopy of broad-leaf
 * trees. Sunbeams slant through the leaves, pollen drifts and petals fall.
 */
import * as THREE from 'three';
import { ambientParticles, fogSheets, lightShafts } from '../atmos';
import { arch, column, stairs, wall, type StoneStyle } from '../arch';
import { chamferBox, crystalGeo, menhirGeo, rockGeo, taperTube } from '../geo';
import { ridges, type Kit } from '../kit';
import { waterSurface } from '../liquid';
import { boulder, broadleafTree, mushroom, pineTree, scatter } from '../nature';
import { terrainMaterial } from '../materials';
import { buildGridTerrain, H } from '../terrain';
import { inArena, inMapLane, type ThemeOut } from '../theme';
import { clamp01, fbm, mixHex, smooth } from '../util';

const streamZ = (x: number) => -7.6 + 0.8 * Math.sin(x * 0.16 + 0.6) + 0.35 * Math.sin(x * 0.41 + 2);

function height(x: number, z: number): number {
  const ax = Math.abs(x);
  const zs = streamZ(x);
  const outside = H.outsideRect(x, z - 0.4, 11.8, 4.2, 5);
  const side = smooth(13, 28, ax) * (2.4 + fbm(z * 0.07, 9.3, 2, 3) * 1.0);
  // a low bench right behind the brook (ruins + tree line), hills rising far behind
  const back = smooth(zs - 1.1, zs - 4.5, z) * 0.75 + smooth(zs - 9, zs - 24, z) * (3.8 + 1.6 * fbm(x * 0.06, 3.1, 3, 7));
  const front = smooth(7.5, 18, z) * 1.4;
  const und = fbm(x * 0.11, z * 0.11, 4, 2) * 0.45 * outside;
  let y = side + back + front + und;
  const d = Math.abs(z - zs);
  const carve = 1 - smooth(0.9, 2.4, d);
  y = y * (1 - carve) - 0.78 * carve;
  return y;
}

interface TreeSpot { x: number; z: number; s: number; far: boolean }

export function verdant(k: Kit): ThemeOut {
  const R = k.R;
  k.height = height;
  const stone: StoneStyle = { color: 0xc2b9a0, dark: 0x8e8674, moss: 0x55862f, mossAmt: 0.8 };

  // ---------------------------------------------------------------- tree layout first (terrain paints canopy shade)
  const trees: TreeSpot[] = [];
  for (let x = -30; x <= 30; x += 3.0 + R() * 1.4) {
    let z = -11.2 - R() * 2.6;
    if (x > -7 && x < -1.6) z = -15.5 - R() * 1.5; // keep the arch framed by open sky-light
    if (x > 4.4 && x < 11) z = -14.6 - R() * 1.2; // colonnade stands in front
    trees.push({ x, z, s: 1.2 + R() * 0.45, far: false });
  }
  for (const [x, z, s] of [[-13.2, -4.8, 1.55], [-16.8, -1.2, 1.35], [-15.2, 3.4, 1.4], [13.8, -5.2, 1.6], [16.6, -1.6, 1.3], [15.4, 3.0, 1.45], [-20, -8, 1.5], [21, -8.6, 1.5]] as const) {
    trees.push({ x, z, s, far: false });
  }
  for (const [x, z] of scatter(18, R, -60, 60, -46, -19, (x, z) => !(Math.abs(x + 4.2) < 3 && z > -22))) trees.push({ x, z, s: 1.5 + R() * 0.6, far: true });

  // ---------------------------------------------------------------- terrain
  const grassLo = new THREE.Color(0x3c6e2c), grassMid = new THREE.Color(0x5c8c36), grassHi = new THREE.Color(0x92ae48), dry = new THREE.Color(0xb0a656);
  const mud = new THREE.Color(0x5e5034), soil = new THREE.Color(0x6e563a), plaza = new THREE.Color(0xaaa189);
  const tmp = new THREE.Color();
  const geo = buildGridTerrain({
    sx: 95, z0: -95, z1: 40, nx: 136, nz: 104, focus: 0.64, height,
    paint: (x, z, y, ny, c) => {
      const n1 = fbm(x * 0.07, z * 0.07, 3, 11) * 0.5 + 0.5;
      const n2 = fbm(x * 0.23, z * 0.23, 2, 12) * 0.5 + 0.5;
      c.copy(grassLo).lerp(grassMid, smooth(0.15, 0.55, n1)).lerp(grassHi, smooth(0.55, 0.9, n1));
      c.lerp(dry, smooth(0.62, 0.88, n2) * 0.4);
      c.lerp(tmp.setHex(0xa8c058), clamp01(y / 5) * 0.25);
      const d = Math.abs(z - streamZ(x));
      c.lerp(mud, (1 - smooth(0.95, 2.7, d)) * 0.85);
      c.lerp(soil, smooth(0.86, 0.6, ny) * 0.8);
      // the old plaza under the arena, half reclaimed by grass
      const pr = Math.hypot(x / 7.4, z / 4.4);
      const pn = fbm(x * 0.33, z * 0.33, 3, 31) * 0.5 + 0.5;
      const pave = clamp01((1 - smooth(0.7, 1.05, pr)) * smooth(0.3, 0.52, pn + (1 - pr) * 0.32));
      c.lerp(plaza, pave * 0.9);
      // worn path from the plaza to the brook steps
      const pd = H.distToPath(x, z, [[1.5, -2.6], [1.9, -5.0], [1.4, -6.0]]);
      c.lerp(tmp.setHex(0x9a8058), (1 - smooth(0.35, 0.95, pd + (n2 - 0.5) * 0.4)) * 0.7 * (1 - pave));
      // canopy shade pools under the trees
      let sh = 0;
      for (const t of trees) {
        const dd = ((x - t.x) ** 2 + (z - t.z - 0.6) ** 2) / (t.s * t.s * 4.4);
        if (dd < 4) sh += Math.exp(-dd);
      }
      c.multiplyScalar(1 - 0.42 * Math.min(1, sh));
      c.multiplyScalar(1 - 0.16 * smooth(22, 60, Math.hypot(x, z)));
      return [pave, 0];
    },
  });
  const terrain = new THREE.Mesh(geo, terrainMaterial(k.u, {
    pattern: 3, tile: 7.5, grout: 0.07, groutDark: 0.72, groutTint: 0x4f7c30, groutTintAmt: 0.55,
    tintA: 0xf0ffe6, tintB: 0xfff2d6, detail: 1.25,
  }));
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  k.add(terrain);

  // ---------------------------------------------------------------- brook
  k.add(waterSurface({
    x0: -60, x1: 60, z0: -11.5, z1: -4.2, level: -0.3, res: 0.6,
    deep: 0x124a62, shallow: 0x3a948e, sky: 0x9ccce8, foam: 0xeefff4, foamAmt: 0.45,
    sunDir: [-0.4, 0.7, 0.5], sunColor: 0xfff2d0, spec: 2.2, depthScale: 0.6, refl: 0.55,
  }, height, k.u));

  // ---------------------------------------------------------------- ruins on the far bench
  const ay = height(-4.2, -12.0);
  arch(k.near, -4.2, ay - 0.15, -12.0, { span: 2.9, pierH: 2.3, pierW: 0.78, depth: 0.85, thick: 0.62, style: stone, stones: 11, R, ry: 0.06 });
  for (const [x, z, intact] of [[-7.5, -11.2, 0.48], [-0.8, -11.5, 1], [5.4, -12.4, 1], [7.7, -12.1, 0.72], [10.1, -12.5, 0.36]] as const) {
    column(k.near, x, height(x, z) - 0.1, z, { r: 0.33, h: 3.3, style: stone, intact, R });
  }
  k.near.add(chamferBox(3.1, 0.42, 0.85, 0.07), stone.color, { pos: [6.55, height(6.5, -12.3) + 3.48, -12.3], rot: [0, 0.03, -0.05], top: stone.moss, topAmt: 0.85, ao: 0.1 });
  for (const [x, z, r] of [[8.8, -10.4, 0.3], [3.2, -11.6, 0.26]] as const) {
    k.near.add(new THREE.CylinderGeometry(r, r, 1.2, 14), stone.color, { pos: [x, height(x, z) + r * 0.8, z], rot: [Math.PI / 2, 0.9, 0], top: stone.moss, topAmt: 0.8 });
  }
  wall(k.near, -11.2, height(-11.2, -6.6) - 0.1, -6.6, { len: 4.2, h: 1.5, thick: 0.62, style: stone, ruin: 0.65, ry: 0.35, R });
  arch(k.far, -17, height(-17, -10) - 0.1, -10, { span: 2.2, pierH: 1.8, pierW: 0.6, depth: 0.7, thick: 0.5, style: stone, stones: 9, missing: 4, R, ry: 0.5 });
  stairs(k.near, 1.5, height(1.5, -9.7) - 0.3, -9.7, 4, 1.7, 0.3, 0.48, stone, 0, R);
  // rune menhirs flanking the steps
  for (const [x, z, ry] of [[-0.3, -10.2, 0.25], [3.4, -10.5, -0.3]] as const) {
    const y = height(x, z);
    k.near.add(menhirGeo(0.7, 2.1, 0.42, x), 0xa0988a, { pos: [x, y - 0.12, z], rot: [0, ry, 0.03], top: stone.moss, topAmt: 0.7, ao: 0.45 });
    for (let i = 0; i < 3; i++) k.near.add(chamferBox(0.2, 0.06, 0.04, 0.01), 0x8affc8, { pos: [x + Math.sin(ry) * 0.21, y + 0.55 + i * 0.36, z + Math.cos(ry) * 0.21], rot: [0, ry, (i - 1) * 0.35], glow: 2.8, ao: 0 });
    k.halos.add(x + Math.sin(ry) * 0.4, y + 0.95, z + Math.cos(ry) * 0.4, 0x6affc0, 1.5, 0.32);
  }
  // stepping stones + a fallen mossy log over the brook
  for (let i = 0; i < 5; i++) {
    const z = -5.6 - i * 0.85, x = -2.6 + Math.sin(i * 1.3) * 0.35;
    k.near.add(rockGeo(0.38, 40 + i, 1, 0.45, 0.2), 0x948f84, { pos: [x, -0.45, z], scl: [1.2, 0.8, 1], top: stone.moss, topAmt: 0.5 });
  }
  k.near.add(taperTube([[0, 0, 0], [0.4, 0.1, -2.2], [0.6, 0.05, -4.6]], 0.32, 0.26, 9, 3), 0x5e4230, { pos: [7.3, -0.05, -5.1], ao: 0.2, top: 0x5a8a36, topAmt: 0.7 });

  // ---------------------------------------------------------------- vegetation
  const leaves = k.useLeaves({ sway: 0.05, bottom: 0.42, top: 0.22, rim: 0xfff0b0, rimStrength: 0.5, soft: 0.5, dapple: 0.4 });
  // moss and ivy clumps spilling over the ruins
  const moss = (x: number, y: number, z: number, s: number) => leaves.add(x, y, z, [s * 1.3, s * 0.55, s], R() * 6, mixHex(0x3e7a2c, 0x5a9636, R()));
  moss(-4.2, ay + 2.3 + 1.45 + 0.55, -12.0, 0.42);
  moss(-5.3, ay + 2.3 + 1.2, -12.0, 0.3);
  moss(5.6, height(5.6, -12.3) + 3.75, -12.3, 0.36);
  moss(7.3, height(7.3, -12.3) + 3.7, -12.3, 0.3);
  moss(-10.4, height(-10.4, -6.4) + 1.2, -6.4, 0.34);
  moss(-12.4, height(-12.4, -7.0) + 0.8, -7.0, 0.3);
  moss(-0.8, height(-0.8, -11.5) + 3.45, -11.5, 0.3);
  const pal = { trunk: 0x5e4230, leaves: [0x3a7c2e, 0x4e9436, 0x44882f, 0x2e6a2c, 0x5ea23c], sun: 0xb0d058 };
  for (const t of trees) {
    const b = t.far ? k.far : k.far;
    if (t.far && R() < 0.5) pineTree(k.far, t.x, height(t.x, t.z) - 0.1, t.z, t.s, mixHex(0x2c623a, 0x467e38, R()), 0x523a28, R);
    else broadleafTree(b, leaves, t.x, height(t.x, t.z) - 0.1, t.z, t.s, pal, R, t.far ? 1 : 1.08);
  }
  for (const [x, z] of scatter(10, R, -45, 45, -16, 14, (x, z) => Math.abs(x) > 22)) {
    pineTree(k.far, x, height(x, z) - 0.1, z, 1.3 + R() * 0.7, mixHex(0x2c623a, 0x467e38, R()), 0x523a28, R);
  }
  const ok = (x: number, z: number) => !inArena(x, z, 4, 1) && !inMapLane(x, z) && Math.abs(z - streamZ(x)) > 2.6;
  for (const [x, z] of scatter(16, R, -24, 24, -16, 9, ok)) boulder(k.near, x, height(x, z), z, 0.35 + R() * 0.5, mixHex(0x8a8678, 0xa29c8a, R()), R, 0x55862f);
  for (const [x, z] of [[-9.4, -4.6], [9.8, -4.3], [-11.6, 2.6], [11.4, 3.2], [-6.9, -4.7]] as const) boulder(k.near, x, height(x, z), z, 0.28 + R() * 0.2, 0x9e9888, R, 0x55862f);
  for (const t of trees.filter((t) => !t.far).slice(0, 18)) {
    if (R() < 0.45) continue;
    const a = R() * 6.28;
    const x = t.x + Math.cos(a) * 0.9, z = t.z + Math.sin(a) * 0.9 + 0.6;
    for (let i = 0; i < 3; i++) mushroom(k.far, x + (R() - 0.5) * 0.6, height(x, z), z + (R() - 0.5) * 0.5, 0.8 + R() * 0.9, R() < 0.5 ? 0xd04a36 : 0xe4bc78, 0xeee2cc);
  }
  for (const [x, z] of scatter(50, R, -30, 30, -11, -4, (x, z) => { const d = Math.abs(z - streamZ(x)); return d > 0.9 && d < 2.0 && !(x > 0.6 && x < 2.6) && !(x > -3.4 && x < -1.8); })) {
    k.far.add(crystalGeo(0.025, 0.9 + R() * 0.6, 3, 0.6, 0.6), mixHex(0x5e7e34, 0x8e9c44, R()), { pos: [x, height(x, z) - 0.05, z], rot: [(R() - 0.5) * 0.3, R() * 3, (R() - 0.5) * 0.3], wind: 1.2, ao: 0.5 });
  }

  // grass: short and sparse on the stage, lush toward the edges
  k.meadow(1700, [-24, 24, -16, 11], (x, z) => {
    if (Math.abs(z - streamZ(x)) < 1.05) return 0;
    const pr = Math.hypot(x / 7.4, z / 4.4);
    return 0.1 + 0.9 * smooth(0.6, 1.2, pr);
  }, [0x4c8a2e, 0x68a03a, 0x80ac44, 0x3e7a2a], [0.3, 0.58]);
  const fl = k.useFlowers();
  const fcols = [0xfff4f0, 0xffe066, 0xff9ac0, 0x9ac8ff, 0xffb070];
  for (const [x, z] of scatter(240, R, -22, 22, -14, 9, (x, z) => Math.abs(z - streamZ(x)) > 1.3 && Math.hypot(x / 7, z / 4.2) > 1.0 && fbm(x * 0.2, z * 0.2, 2, 77) > -0.05)) {
    fl.add(x, height(x, z) - 0.02, z, 0.17 + R() * 0.13, R() * 6, fcols[Math.floor(fbm(x * 0.3, z * 0.3, 1, 5) * 2.5 + 2.5 + R()) % fcols.length]);
  }

  // ---------------------------------------------------------------- atmosphere
  k.add(lightShafts([
    { top: [-12, 11, -12], bottom: [-6.8, -0.5, -8.2], wTop: 2.0, wBottom: 4.0, color: 0xfff0b8, intensity: 0.3 },
    { top: [-6.5, 11, -14], bottom: [-1.6, 0.5, -10.5], wTop: 1.3, wBottom: 2.6, color: 0xfff4c8, intensity: 0.24 },
    { top: [2, 11, -16], bottom: [6.4, 1, -12], wTop: 1.6, wBottom: 3.2, color: 0xffeeb0, intensity: 0.22 },
    { top: [-20, 11, -6], bottom: [-14.5, -0.2, -2.5], wTop: 1.5, wBottom: 2.8, color: 0xfff0c0, intensity: 0.2 },
    { top: [9, 12, -9], bottom: [13.5, 0.5, -5.5], wTop: 1.3, wBottom: 2.5, color: 0xfff0c0, intensity: 0.18 },
  ], k.u));
  k.add(fogSheets([
    { x: -14, z: -7.6, w: 22, d: 4.5, y: -0.05, soft: 0.3, opacity: 0.55 },
    { x: 14, z: -7.4, w: 22, d: 4.5, y: -0.05, soft: 0.3, opacity: 0.55 },
    { x: 0, z: -34, w: 90, d: 26, y: 2.8, soft: 1.5 },
  ], 0xe8f4ff, k.u, height, 0.5));
  k.add(ambientParticles({ kind: 'motes', count: 140, box: [-16, 16, 0, 5, -14, 6], color: 0xfff2a0, color2: 0xd8ff9a, size: 0.07, speed: 0.6, intensity: 1.6, wiggle: 0.6, drift: [1.2, 0.4] }, k.u));
  k.add(ambientParticles({ kind: 'petals', count: 60, box: [-16, 16, 0, 7, -14, 5], color: 0xffd8e6, color2: 0xfff6f0, size: 0.12, speed: 0.55, wiggle: 0.9, drift: [2.2, 0.8] }, k.u));
  k.add(ambientParticles({ kind: 'fireflies', count: 24, box: [-14, 14, -0.1, 1.2, -10, -5], color: 0xeaff8a, color2: 0xa8ff9a, size: 0.09, speed: 0.6, intensity: 2.2 }, k.u));

  k.add(ridges([
    { radius: 70, height: 9, base: 1, color: 0x6c9660, foot: 0xb4cfd2, jag: 0.15, freq: 3, trees: 70, seed: 3 },
    { radius: 92, height: 15, base: 0, color: 0x8eb0a8, foot: 0xc0d8e2, jag: 0.35, freq: 2.2, trees: 40, seed: 7 },
    { radius: 118, height: 30, base: -2, color: 0xa8c2d4, foot: 0xcadeea, jag: 0.65, freq: 1.6, seed: 11 },
  ]));

  return {
    sky: {
      zenith: 0x3a80da, horizon: 0xc0e0f6, ground: 0xc8dccc, curve: 0.5,
      sunDir: [-0.45, 0.42, -0.78], sunColor: 0xfff0c8, sunSize: 0.0022, sunGlow: 1.0, sunDisc: 5,
      clouds: { cover: 0.52, lit: 0xffffff, shade: 0xb4c4dc, scale: 0.28, speed: 0.004, alpha: 0.9 },
      bank: { height: 0.13, lit: 0xfffaf0, shade: 0xa4b8d4, alpha: 0.95 },
    },
    fog: { color: 0xc2dae4, near: 26, far: 88, menuNear: 30, menuFar: 95 },
    hemi: { sky: 0xc4dcff, ground: 0x4a5a30, intensity: 0.6 },
    sun: { color: 0xfff0d2, intensity: 3.1, pos: [-7, 13, 9] },
    ibl: { top: 0x5a9ae8, horizon: 0xd0e6f4, bottom: 0x5a7a3e, sunDir: [-0.45, 0.6, 0.5], sun: 0xfff2d8, sunStrength: 6, intensity: 0.9 },
    envIntensity: 0.5,
    grade: { exposure: 0.98, filmic: 0.5, contrast: 1.1, saturation: 1.02, lift: [0.008, 0.014, 0.03], gain: [1.04, 1.01, 0.95], bloom: 0.45, bloomThreshold: 1.0, bloomRadius: 0.7, vignette: 0.28 },
  };
}
