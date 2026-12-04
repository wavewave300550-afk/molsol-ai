/**
 * Ch.2 Cinderfang Peaks — a basalt plateau above a river of lava. Hexagonal basalt columns
 * step up at the edges, obsidian spires glint with firelight, the ribcage of a fallen
 * elder dragon arches over the far bank, and a lavafall pours from the cliffs. The sky is
 * thick with ash lit orange from below; embers rise and ash drifts down.
 */
import * as THREE from 'three';
import { ambientParticles, fogSheets } from '../atmos';
import { brazier } from '../arch';
import { chamferBox, crystalGeo, taperTube } from '../geo';
import { ridges, type Kit } from '../kit';
import { flowRibbon } from '../liquid';
import { boulder, scatter } from '../nature';
import { terrainMaterial } from '../materials';
import { buildGridTerrain, H } from '../terrain';
import { inArena, inMapLane, type ThemeOut } from '../theme';
import { clamp01, fbm, mixHex, smooth, type Rand } from '../util';
import type { Batch } from '../util';

const riverZ = (x: number) => -7.9 + 0.7 * Math.sin(x * 0.14 + 1.2) + 0.3 * Math.sin(x * 0.37);

function height(x: number, z: number): number {
  const ax = Math.abs(x);
  const zr = riverZ(x);
  const outside = H.outsideRect(x, z - 0.4, 11.8, 4.2, 4);
  const ridged = 1 - Math.abs(fbm(x * 0.09, z * 0.09, 4, 21));
  const side = smooth(12.5, 26, ax) * (3.2 + ridged * 2.5);
  const back = smooth(zr - 1.2, zr - 3.5, z) * 1.1 + smooth(zr - 5, zr - 18, z) * (6 + ridged * 5);
  const front = smooth(7.5, 18, z) * 1.6;
  const und = fbm(x * 0.13, z * 0.13, 4, 2) * 0.5 * outside;
  let y = side + back + front + und;
  const d = Math.abs(z - zr);
  const carve = 1 - smooth(1.35, 2.5, d);
  y = y * (1 - carve) - 0.9 * carve;
  return y;
}

/** cluster of hexagonal basalt columns stepping up/down */
function basaltCluster(b: Batch, x: number, y: number, z: number, n: number, h0: number, R: Rand): void {
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * 1.3;
    const r = 0.32 + R() * 0.16;
    const h = h0 * (0.45 + R() * 0.75);
    const cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d;
    b.add(new THREE.CylinderGeometry(r * 0.96, r, h, 6, 1), mixHex(0x2e2626, 0x463c38, R()), { pos: [cx, y + h / 2 - 0.2, cz], rot: [(R() - 0.5) * 0.08, R(), (R() - 0.5) * 0.08], ao: 0.5, top: 0x6a5a52, topAmt: 0.6, flat: true });
  }
}

/** ribcage of a fallen dragon: arched ribs over a sagging spine, skull resting in front */
function dragonRibs(b: Batch, x0: number, y0: number, z0: number, ry: number, R: Rand): void {
  const bone = 0xd6c8ac;
  const c = Math.cos(ry), s = Math.sin(ry);
  const P = (lx: number, ly: number, lz: number): [number, number, number] => [x0 + lx * c + lz * s, y0 + ly, z0 - lx * s + lz * c];
  const spine: Array<[number, number, number]> = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const h = 2.9 * (1 - t * 0.6) * (1 - Math.pow(t, 3) * 0.6);
    const w = 1.9 * (1 - t * 0.55);
    spine.push(P(i * 0.95, h + 0.12, 0));
    if (i === 0 || (i === 5 && R() < 2)) continue;
    for (const side of [-1, 1]) {
      if (i === 3 && side > 0) continue; // a snapped rib
      const pts: Array<[number, number, number]> = [P(i * 0.95, h, 0), P(i * 0.95 + 0.15, h * 0.85, side * w * 0.75), P(i * 0.95 + 0.3, h * 0.4, side * w), P(i * 0.95 + 0.38, -0.15, side * w * 0.88)];
      b.add(taperTube(pts, 0.16, 0.07, 6, 4), bone, { ao: 0.45 });
    }
  }
  b.add(taperTube(spine, 0.2, 0.08, 7, 3), bone, { ao: 0.25 });
  const vert = new THREE.IcosahedronGeometry(0.2, 1);
  for (const p of spine) b.add(vert, shade3(bone), { pos: [p[0], p[1] + 0.1, p[2]], scl: [1.1, 1.3, 0.9], rot: [0, ry + R() * 0.3, 0], ao: 0.1 });
  // tail vertebrae trailing on the ground
  for (let i = 0; i < 6; i++) { const p = P(n * 0.95 + i * 0.55, 0.15 + Math.max(0, 0.5 - i * 0.1), Math.sin(i * 0.8) * 0.5); b.add(vert, bone, { pos: p, scl: [1 - i * 0.1, 0.8, 1 - i * 0.1], rot: [0, R(), 0.2], ao: 0.4 }); }
  // skull resting in front, jaw open, horns sweeping back
  const rot: [number, number, number] = [0, ry + 0.4, -0.12];
  const sk = P(-1.2, 0.62, 0.3);
  b.add(new THREE.IcosahedronGeometry(0.5, 2), bone, { pos: sk, scl: [1.35, 0.85, 1.0], rot, ao: 0.45 });
  // snout: a tapering wedge pointing away from the spine
  const snout = new THREE.CylinderGeometry(0.2, 0.42, 1.3, 7, 2).rotateZ(Math.PI / 2);
  b.add(snout, bone, { pos: P(-2.1, 0.5, 0.62), scl: [1, 0.7, 1], rot, ao: 0.45 });
  b.add(new THREE.CylinderGeometry(0.12, 0.3, 1.25, 6, 1).rotateZ(Math.PI / 2), shade3(bone), { pos: P(-2.0, 0.12, 0.72), scl: [1, 0.5, 1], rot: [0, ry + 0.4, 0.18], ao: 0.5 });
  for (const side of [-1, 1]) {
    b.add(taperTube([[0, 0, 0], [0.45, 0.55, side * 0.25], [1.15, 0.9, side * 0.55], [1.8, 0.75, side * 0.75]], 0.15, 0.02, 6, 3), 0x3a302a, { pos: P(-0.9, 0.85, 0.3 + side * 0.3), rot: [0, ry + 0.4, 0], ao: 0.1 });
  }
  const eye = P(-1.45, 0.72, 0.78);
  b.add(chamferBox(0.2, 0.12, 0.05, 0.02), 0xff6a20, { pos: eye, rot: [0, ry + 0.4, 0], glow: 3 });
}

const shade3 = (h: number) => mixHex(h, 0x8a7a66, 0.25);

export function cinder(k: Kit): ThemeOut {
  const R = k.R;
  k.height = height;
  k.setGlossMaterial({ rough: 0.22, metal: 0.15, envIntensity: 1.6, breakup: 0.15 });

  // ---------------------------------------------------------------- terrain
  const basalt = new THREE.Color(0x5a5250), ash = new THREE.Color(0x9a8e88), scorch = new THREE.Color(0x5e3a2a), tile = new THREE.Color(0x857e7a);
  const tmp = new THREE.Color();
  const geo = buildGridTerrain({
    sx: 95, z0: -95, z1: 40, nx: 136, nz: 104, focus: 0.64, height,
    paint: (x, z, y, ny, c) => {
      const n1 = fbm(x * 0.08, z * 0.08, 3, 41) * 0.5 + 0.5;
      const n2 = fbm(x * 0.25, z * 0.25, 2, 42) * 0.5 + 0.5;
      c.copy(basalt).lerp(ash, smooth(0.45, 0.9, n1) * 0.7);
      c.lerp(tmp.setHex(0x241c1a), smooth(0.88, 0.55, ny) * 0.75);
      const d = Math.abs(z - riverZ(x));
      const heat = 1 - smooth(1.4, 4.2, d);
      c.lerp(scorch, heat * 0.8);
      // the battle plateau: worn hexagonal basalt flags
      const pr = Math.hypot(x / 7.8, z / 4.6);
      const pave = clamp01((1 - smooth(0.75, 1.1, pr)) * (0.65 + 0.35 * n2));
      c.lerp(tile, pave * 0.75);
      c.multiplyScalar(1 - 0.2 * smooth(22, 60, Math.hypot(x, z)));
      const flat = smooth(0.7, 0.92, ny);
      const crack = clamp01((heat * 0.9 + smooth(0.66, 0.82, n2) * 0.35 * (1 - pave * 0.9)) * flat);
      return [pave, crack];
    },
  });
  const terrain = new THREE.Mesh(geo, terrainMaterial(k.u, {
    pattern: 3, tile: 9, grout: 0.06, groutDark: 0.45, tintA: 0xf4f0f0, tintB: 0xe8e8f4, detail: 1.3,
    cracks: { color: 0xff5a18, intensity: 3.0, scale: 0.06, width: 0.028 }, rough: 0.85,
  }));
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  k.add(terrain);

  // ---------------------------------------------------------------- lava river + lavafall
  const path: Array<[number, number, number]> = [];
  for (let x = -70; x <= 70; x += 4) path.push([x, -0.42, riverZ(x)]);
  k.add(flowRibbon({ path, width: 3.6, mode: 'lava', hot: 0xff4a0c, hot2: 0xffb838, crust: 0x1a0d0a, edge: 0xff3a08, intensity: 2.2, speed: 0.05, segments: 160 }, k.u));
  // a tributary of lava spilling down the far slope into the river
  const trib: Array<[number, number, number]> = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const x = 7.5 + Math.sin(t * 3.0) * 1.4 - t * 1.2, z = -22 + t * (22 + riverZ(6.5) - 0.6);
    trib.push([x, height(x, z) + 0.06, z]);
  }
  k.add(flowRibbon({ path: trib, width: (t) => 0.8 + t * 0.9, mode: 'lava', hot: 0xff5010, hot2: 0xffb030, crust: 0x1c0e0a, edge: 0xff3a08, intensity: 2.4, speed: 0.09, segments: 60 }, k.u));

  // ---------------------------------------------------------------- set dressing
  // basalt column clusters framing the plateau
  for (const [x, z, n, h] of [[-12.6, -3.2, 9, 2.4], [-14.2, 1.8, 7, 3.2], [13.0, -3.8, 9, 2.6], [14.6, 2.0, 6, 3.4], [-9.2, 4.6, 4, 0.9], [9.8, 5.0, 4, 0.8], [-3.2, -11.6, 7, 3.2], [11.5, -11.0, 8, 4.0]] as const) {
    basaltCluster(z > -6 ? k.near : k.far, x, height(x, z), z, n, h, R);
  }
  // obsidian spires (polished, reflect the fire)
  const obs = (x: number, z: number, s: number) => {
    const y = height(x, z);
    for (let i = 0; i < 4; i++) {
      const a = R() * 6.28, d = i === 0 ? 0 : 0.3 + R() * 0.4;
      k.gloss.add(crystalGeo(0.22 * s, (1.2 + R() * 1.6) * s * (i === 0 ? 1.4 : 0.8), 5, 0.3, 0.7), mixHex(0x2c2434, 0x3e3044, R()), { pos: [x + Math.cos(a) * d, y - 0.1, z + Math.sin(a) * d], rot: [(R() - 0.5) * 0.5, R() * 3, (R() - 0.5) * 0.5], flat: true, ao: -0.2 });
    }
  };
  for (const [x, z, s] of [[-10.4, -5.2, 1.2], [8.6, -4.9, 1.0], [-6.0, -12.2, 1.6], [2.6, -12.8, 1.3], [15.6, -7.0, 1.5], [-16.5, -6.5, 1.4]] as const) obs(x, z, s);
  dragonRibs(k.far, -11.6, height(-10.5, -12.2) - 0.15, -12.2, 0.12, R);
  for (const [x, z] of scatter(26, R, -26, 26, -18, 10, (x, z) => !inArena(x, z, 3, 0.8) && !inMapLane(x, z) && Math.abs(z - riverZ(x)) > 2.8)) {
    boulder(z > -6 ? k.near : k.far, x, height(x, z), z, 0.3 + R() * 0.6, mixHex(0x2e2624, 0x4a3e38, R()), R, 0x6a5a50);
  }
  // charred dead trees
  for (const [x, z] of [[-15, -2.5], [16.5, -1.5], [-8.5, -13.5], [6.5, -14.5]] as const) {
    const y = height(x, z);
    k.far.add(taperTube([[0, -0.2, 0], [0.2, 1.4, 0.1], [-0.2, 2.6, 0], [0.3, 3.4, -0.1]], 0.2, 0.04, 6, 3), 0x231a18, { pos: [x, y, z], ao: 0.2 });
    k.far.add(taperTube([[0, 0, 0], [0.6, 0.5, 0], [1.1, 0.4, 0.2]], 0.07, 0.02, 5, 2), 0x231a18, { pos: [x + 0.1, y + 2.0, z] });
    k.far.add(taperTube([[0, 0, 0], [-0.5, 0.6, 0.1], [-0.9, 0.9, -0.1]], 0.06, 0.02, 5, 2), 0x231a18, { pos: [x - 0.1, y + 2.5, z] });
  }
  // kobold fire braziers at the plateau corners
  for (const [x, z] of [[-10.6, -3.6], [10.8, -3.4]] as const) brazier(k.near, k.halos, x, height(x, z), z, 0.9, 0x2a2224, 0xff8a30);
  // ember-glow along the far bank
  for (let x = -20; x <= 20; x += 2.2) k.halos.add(x + R(), -0.1, riverZ(x) + (R() - 0.5) * 1.5, 0xff5a18, 3.0 + R() * 2, 0.28);

  // ---------------------------------------------------------------- distant volcano
  k.add(ridges([
    { radius: 72, height: 14, base: 0, color: 0x2a1614, foot: 0x5a2a22, jag: 0.75, freq: 3, seed: 5 },
    { radius: 96, height: 24, base: -2, color: 0x3a1e1c, foot: 0x6a3226, jag: 0.6, freq: 2, seed: 9 },
  ]));
  const vb = k.far;
  vb.add(new THREE.CylinderGeometry(5, 26, 26, 24, 4, true), 0x2a1614, { pos: [14, 12, -88], ao: 0.6, glow: 0 });
  vb.add(new THREE.CylinderGeometry(4.6, 5.2, 1.2, 24, 1, false), 0xff6a20, { pos: [14, 25.2, -88], glow: 3.5, ao: 0 });
  k.halos.add(14, 27, -86, 0xff6a20, 26, 0.6);
  const smoke = k.instanced(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshStandardMaterial({ color: 0x2a1c1c, roughness: 1, fog: true }), false);
  for (let i = 0; i < 16; i++) smoke.add(14 + (R() - 0.3) * 6 + i * 1.6, 30 + i * 2.6, -88 + (R() - 0.5) * 4, 3 + i * 0.5 + R() * 2, R() * 6, mixHex(0x5a3a34, 0x2a1c1c, i / 16));

  // ---------------------------------------------------------------- atmosphere
  k.add(fogSheets([
    { x: 0, z: -8, w: 70, d: 5, y: 0.35, soft: 0.6, opacity: 0.6 },
    { x: 0, z: -30, w: 90, d: 30, y: 4.5, soft: 2 },
  ], 0x8a3a26, k.u, height, 0.45));
  k.add(ambientParticles({ kind: 'embers', count: 220, box: [-18, 18, -0.4, 7, -12, 5], color: 0xffd060, color2: 0xff3a08, size: 0.08, speed: 1.1, intensity: 3, wiggle: 0.5, drift: [0.8, 0.6] }, k.u));
  k.add(ambientParticles({ kind: 'ash', count: 130, box: [-16, 16, 0, 8, -12, 6], color: 0x4a4040, color2: 0x8a7a74, size: 0.07, speed: 0.4, wiggle: 0.8, drift: [1.6, 0.4] }, k.u));

  return {
    sky: {
      zenith: 0x1c0a10, horizon: 0xa8402a, ground: 0x5a2218, curve: 0.38,
      sunDir: [0.35, 0.18, -0.92], sunColor: 0xff8a50, sunSize: 0.004, sunGlow: 1.4, sunDisc: 2.4,
      clouds: { cover: 0.42, lit: 0xd0704a, shade: 0x3a1a1c, scale: 0.22, speed: 0.006, alpha: 0.95 },
      bank: { height: 0.16, lit: 0xb0503a, shade: 0x3a1818, alpha: 0.9 },
    },
    fog: { color: 0x3e2a30, near: 22, far: 80, menuNear: 26, menuFar: 88 },
    hemi: { sky: 0x9a90a8, ground: 0x4a2414, intensity: 0.8 },
    sun: { color: 0xffe2c8, intensity: 3.6, pos: [-6, 12, 9] },
    ibl: { top: 0x3a3448, horizon: 0x8a5a50, bottom: 0x5a3020, sunDir: [-0.4, 0.6, 0.6], sun: 0xffd0a0, sunStrength: 5, intensity: 1.0, blobs: [{ dir: [0, -0.3, -1], color: 0xff5a10, strength: 3, size: 3 }] },
    envIntensity: 0.6,
    grade: { exposure: 1.06, filmic: 0.55, contrast: 1.1, saturation: 1.02, lift: [0.012, 0.006, 0.004], gain: [1.03, 1.0, 0.96], bloom: 0.45, bloomThreshold: 1.05, bloomRadius: 0.6, vignette: 0.32 },
    lights: [{ color: 0xff7a34, intensity: 5, distance: 12, pos: [0, 1.0, -7.4], decay: 1.6 }],
  };
}
