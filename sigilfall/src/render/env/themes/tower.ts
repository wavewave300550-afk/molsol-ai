/**
 * Tower of Trials — a round stone arena on the summit of a tower above a sea of clouds.
 * Radial flagstone rings, a crenellated parapet with broken gaps around the back, tall
 * pillars hung with banners, braziers, a gate arch leading on up the tower, and corbelled
 * walls dropping into billowing cloud. Other spires pierce the cloud sea far away under a
 * bright high-altitude sky; wisps of cloud drift past the rim.
 */
import * as THREE from 'three';
import { ambientParticles, cloudPuffs, fogSheets } from '../atmos';
import { arch, banner, brazier, column, type StoneStyle } from '../arch';
import { blobGeo, chamferBox, lathe, rockGeo } from '../geo';
import { type Kit } from '../kit';
import { cloudMaterial, terrainMaterial } from '../materials';
import { buildIsland } from '../terrain';
import { type ThemeOut } from '../theme';
import { clamp01, fbm, mixHex, smooth, type Batch, type Rand } from '../util';

const RAD = 11.6;
const CLOUD_Y = -7;

function height(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r > RAD + 0.2) return -60;
  return -0.02 * smooth(RAD - 1, RAD, r);
}

/** crenellated parapet segment along the rim between angles a0..a1 */
function parapet(b: Batch, a0: number, a1: number, st: StoneStyle, R: Rand): void {
  const r = RAD - 0.35;
  const n = Math.round(((a1 - a0) * r) / 0.62);
  for (let i = 0; i < n; i++) {
    const a = a0 + ((i + 0.5) / n) * (a1 - a0);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const ry = -a + Math.PI / 2;
    const c = mixHex(st.color, st.dark!, R() * 0.45);
    b.add(chamferBox(0.6, 0.9, 0.55, 0.05), c, { pos: [x, 0.45, z], rot: [0, ry, 0], ao: 0.3, jitter: 0.12 });
    if (i % 2 === 0) b.add(chamferBox(0.58, 0.55, 0.5, 0.05), mixHex(st.color, st.dark!, R() * 0.45), { pos: [x, 1.18, z], rot: [0, ry + (R() - 0.5) * 0.05, 0], ao: 0.2 });
    else b.add(chamferBox(0.6, 0.1, 0.62, 0.03), st.dark!, { pos: [x, 0.95, z], rot: [0, ry, 0] });
  }
}

export function tower(k: Kit): ThemeOut {
  const R = k.R;
  k.height = height;
  const stone: StoneStyle = { color: 0xb8b0a0, dark: 0x8a8274 };

  // ---------------------------------------------------------------- the summit platform
  const flag = new THREE.Color(0xc2b49a), flag2 = new THREE.Color(0xd4c8b0), worn = new THREE.Color(0xa8987c);
  const geo = buildIsland({
    radius: () => RAD, rings: 34, segs: 128, height, depth: 6, lip: 4.5, seed: 2,
    paint: (x, z, _y, _ny, c) => {
      const n1 = fbm(x * 0.15, z * 0.15, 3, 91) * 0.5 + 0.5;
      c.copy(flag).lerp(flag2, smooth(0.4, 0.8, n1)).lerp(worn, smooth(0.65, 0.9, fbm(x * 0.4, z * 0.4, 2, 92) * 0.5 + 0.5) * 0.5);
      const r = Math.hypot(x, z);
      c.multiplyScalar(1 - 0.12 * smooth(RAD - 1.2, RAD, r));
      return [clamp01(1 - smooth(RAD - 0.6, RAD - 0.2, r)), 0];
    },
    underPaint: (_x, y, _z, t, c) => {
      c.copy(stone.dark !== undefined ? new THREE.Color(stone.color) : flag).lerp(new THREE.Color(0x6a6458), clamp01(t * 1.2));
      c.multiplyScalar(0.85 + 0.15 * Math.sin(y * 3.1));
    },
  });
  const terrain = new THREE.Mesh(geo, terrainMaterial(k.u, {
    pattern: 2, tile: 1.45, grout: 0.03, groutDark: 0.7, tintA: 0xfff8ee, tintB: 0xeef0f4, detail: 1.0, rough: 0.8,
  }));
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  k.add(terrain);
  // coping ring + corbel table under the rim
  k.near.add(lathe([[RAD - 0.02, -0.25], [RAD + 0.14, -0.2], [RAD + 0.14, 0.04], [RAD - 0.5, 0.04]], 128), stone.dark!, { ao: 0.1 });
  const nC = 64;
  for (let i = 0; i < nC; i++) {
    const a = (i / nC) * Math.PI * 2;
    const x = Math.cos(a) * (RAD + 0.05), z = Math.sin(a) * (RAD + 0.05);
    k.far.add(chamferBox(0.32, 0.6, 0.4, 0.04), mixHex(stone.color, stone.dark!, R() * 0.5), { pos: [x, -0.65, z], rot: [0, -a + Math.PI / 2, 0], ao: 0.5 });
  }
  k.far.add(lathe([[RAD - 0.3, -0.35], [RAD + 0.22, -0.35], [RAD + 0.22, -0.95], [RAD - 0.1, -0.95]], 96), stone.color, { ao: 0.2 });
  // banded wall courses below
  for (let i = 0; i < 6; i++) k.far.add(lathe([[RAD - 0.4, -1.4 - i * 0.7], [RAD - 0.05, -1.4 - i * 0.7], [RAD - 0.05, -1.48 - i * 0.7], [RAD - 0.4, -1.48 - i * 0.7]], 96), stone.dark!, { ao: 0 });

  // ---------------------------------------------------------------- parapet, pillars, banners, braziers, gate
  parapet(k.near, Math.PI * 1.05, Math.PI * 1.42, stone, R);
  parapet(k.near, Math.PI * 1.5, Math.PI * 1.62, stone, R);
  parapet(k.near, Math.PI * 1.7, Math.PI * 1.96, stone, R);
  parapet(k.far, -0.05, 0.2, stone, R);
  parapet(k.far, Math.PI * 0.8, Math.PI * 1.0, stone, R);
  // tumbled blocks at the gaps
  for (const a of [Math.PI * 1.46, Math.PI * 1.66, Math.PI * 1.02]) {
    for (let i = 0; i < 3; i++) {
      const rr = RAD - 1 - R() * 1.2, aa = a + (R() - 0.5) * 0.1;
      k.near.add(chamferBox(0.55, 0.45, 0.5, 0.06), mixHex(stone.color, stone.dark!, R()), { pos: [Math.cos(aa) * rr, 0.2, Math.sin(aa) * rr], rot: [R() * 0.4, R() * 3, R() * 0.4], ao: 0.3 });
    }
  }
  const pillars: Array<[number, number]> = [];
  for (const a of [Math.PI * 1.12, Math.PI * 1.3, Math.PI * 1.75, Math.PI * 1.88, Math.PI * 0.9, Math.PI * 0.1]) {
    const x = Math.cos(a) * (RAD - 1.3), z = Math.sin(a) * (RAD - 1.3);
    pillars.push([x, z]);
    column(z < -3 ? k.near : k.far, x, 0, z, { r: 0.42, h: a === Math.PI * 1.3 ? 4.6 : 5.4, style: stone, intact: a === Math.PI * 1.3 ? 0.55 : 1, R, flutes: 16 });
  }
  for (const [i, j] of [[0, 1], [3, 2]] as const) {
    const [x0, z0] = pillars[i], [x1, z1] = pillars[j];
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    const ry = Math.atan2(-(z1 - z0), x1 - x0);
    banner(k.near, mx, 4.7, mz, 1.0, 2.6, 0x8a1e2a, 0xe8c060, 0x4a3a2a, ry);
  }
  for (const [x, z] of [[-6.8, -6.6], [6.8, -6.6], [-10.2, -1.6], [10.2, -1.2]] as const) brazier(k.near, k.halos, x, 0, z, 1.0, 0x3a3434, 0xffa040);
  arch(k.near, 0, 0, -RAD + 0.4, { span: 3.0, pierH: 3.3, pierW: 0.85, depth: 1.0, thick: 0.62, style: stone, stones: 13, R });
  // stairs climbing beyond the gate into the cloud
  for (let i = 0; i < 9; i++) k.far.add(chamferBox(2.6, 0.3, 0.6, 0.04), mixHex(stone.color, stone.dark!, R() * 0.3), { pos: [0, 0.15 + i * 0.3, -RAD - 0.6 - i * 0.55], ao: 0.3 });
  k.far.add(chamferBox(3.2, 6, 3.2, 0.1), stone.dark!, { pos: [0, -0.4, -RAD - 6.4], ao: 0.4 });

  // ---------------------------------------------------------------- sea of clouds and distant spires
  const puffs = k.instanced(blobGeo(2, 11, 0.22), cloudMaterial({ belly: 0xa4b4d8, lift: 0.38 }), false);
  for (const [x, y, z, s] of cloudPuffs(R, 150, 0, CLOUD_Y, -10, 85, 3, 70)) {
    const r = Math.hypot(x, z);
    if (r < RAD + 2.5) continue;
    const sc = (3 + R() * 4) * s * (1 + r / 60);
    puffs.add(x, y - (r < 20 ? 1.5 : 0), z, [sc * 1.5, sc * 0.6, sc * 1.2], R() * 6, mixHex(0xffffff, 0xe8eeff, R()));
  }
  // wisps close to the rim
  for (let i = 0; i < 14; i++) {
    const a = Math.PI * (1.0 + R()) , r = RAD + 3 + R() * 5;
    puffs.add(Math.cos(a) * r, -3.5 + R() * 1.5, Math.sin(a) * r, [3 + R() * 2, 1 + R(), 2 + R()], R() * 6, 0xffffff);
  }
  // towering cumulus piled up behind the summit, inside the battle backdrop band
  for (const [cx, cz, n] of [[-24, -30, 9], [20, -34, 10], [0, -46, 8], [-40, -20, 7], [38, -18, 7]] as const) {
    for (let i = 0; i < n; i++) {
      const sc = 3 + R() * 3.5;
      puffs.add(cx + (R() - 0.5) * 12, CLOUD_Y + 1 + i * 0.9 + R() * 1.5, cz + (R() - 0.5) * 6, [sc * 1.2, sc * 0.8, sc], R() * 6, mixHex(0xffffff, 0xeef2ff, R()));
    }
  }
  for (const [x, z, h, s] of [[-22, -27, 14, 0.9], [24, -32, 17, 1.0], [-34, -48, 22, 1.4], [30, -60, 28, 1.6], [-58, -30, 16, 1.2], [52, -28, 18, 1.1], [8, -82, 26, 1.8]] as const) {
    const y = CLOUD_Y - 6;
    k.far.add(lathe([[3.2 * s, 0], [2.4 * s, h * 0.4], [1.6 * s, h * 0.9], [1.9 * s, h], [0.0001, h + 0.2]], 10), 0x9a9488, { pos: [x, y, z], ao: 0.5, jitter: 0.1 });
    k.far.add(new THREE.ConeGeometry(2.3 * s, 4.5 * s, 8), 0x5a6a8a, { pos: [x, y + h + 2.3 * s, z], ao: 0.3 });
    k.far.add(rockGeo(2.6 * s, Math.floor(x), 1, 0.3, 0.3), 0x8a8478, { pos: [x + 2 * s, y + h * 0.3, z + 1], ao: 0.4 });
  }

  // ---------------------------------------------------------------- atmosphere
  k.add(fogSheets([
    { x: 0, z: -30, w: 200, d: 90, y: CLOUD_Y + 1.5, soft: 2, opacity: 0.85 },
    { x: -16, z: -16, w: 14, d: 8, y: -1.0, soft: 1, opacity: 0.4 },
    { x: 18, z: -12, w: 12, d: 7, y: -1.5, soft: 1, opacity: 0.4 },
  ], 0xeef2ff, k.u, height, 0.5));
  k.add(ambientParticles({ kind: 'motes', count: 90, box: [-16, 16, 0, 7, -14, 6], color: 0xffffff, color2: 0xfff0c0, size: 0.06, speed: 0.9, intensity: 1.3, wiggle: 0.4, drift: [2.6, 0.4] }, k.u));

  return {
    sky: {
      zenith: 0x2458c8, horizon: 0xcfe4fa, ground: 0xa8bcdc, curve: 0.42,
      sunDir: [-0.42, 0.55, -0.72], sunColor: 0xfff2d8, sunSize: 0.0022, sunGlow: 1.1, sunDisc: 5,
      clouds: { cover: 0.58, lit: 0xffffff, shade: 0xb8c8e4, scale: 0.3, speed: 0.006, alpha: 0.85 },
      bank: { height: 0.06, lit: 0xffffff, shade: 0xc0d0e8, alpha: 0.9 },
    },
    fog: { color: 0xc8d8f0, near: 30, far: 120, menuNear: 34, menuFar: 130 },
    hemi: { sky: 0xc4dcff, ground: 0xd8d8e0, intensity: 0.6 },
    sun: { color: 0xfff2dc, intensity: 3.3, pos: [-7, 13, 8] },
    ibl: { top: 0x3a70d8, horizon: 0xd8e8fa, bottom: 0xf0f4ff, sunDir: [-0.45, 0.6, 0.5], sun: 0xfff2d8, sunStrength: 5, intensity: 0.9 },
    envIntensity: 0.55,
    grade: { exposure: 0.95, filmic: 0.5, contrast: 1.1, saturation: 1.05, lift: [0.01, 0.012, 0.03], gain: [1.02, 1.0, 0.98], bloom: 0.45, bloomThreshold: 1.0, bloomRadius: 0.7, vignette: 0.28 },
    shadowExtent: [12.5, 10],
  };
}
