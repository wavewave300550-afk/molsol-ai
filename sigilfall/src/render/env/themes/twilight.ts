/**
 * Ch.4 Twilight Sanctum — a white-marble cathedral courtyard under two setting suns.
 * Polished running-bond marble with a gilded inlay ring frames the arena; behind it a
 * reflecting canal with lotus, broad steps flanked by praying-angel statues, and the
 * cathedral façade: buttresses, string courses, stained-glass lancets, a deep layered
 * portal glowing from within, a great rose window and twin spired bell towers. Gothic
 * arcades with royal banners close the sides; blossom trees shed petals through slanting
 * beams of gold light. Also used as the hero showcase backdrop.
 */
import * as THREE from 'three';
import { ambientParticles, fogSheets, lightShafts } from '../atmos';
import { arch, banner, GlassPanes, type StoneStyle } from '../arch';
import { chamferBox, lathe } from '../geo';
import { ridges, type Kit } from '../kit';
import { waterSurface } from '../liquid';
import { broadleafTree, pineTree } from '../nature';
import { terrainMaterial } from '../materials';
import { buildGridTerrain } from '../terrain';
import { type ThemeOut } from '../theme';
import { clamp01, fbm, mixHex, smooth, type Batch, type Rand } from '../util';

const FACADE_Z = -15.2;
const CANAL = { x0: -8.5, x1: 8.5, z0: -8.4, z1: -5.6 };

function height(x: number, z: number): number {
  // a level courtyard; the canal is sunk into it; the land falls away beyond the walls
  let y = 0;
  const inCanal = x > CANAL.x0 && x < CANAL.x1 && z > CANAL.z0 && z < CANAL.z1;
  if (inCanal) y = -0.55;
  const out = smooth(17, 26, Math.abs(x)) + smooth(-17, -24, z) * 0;
  y -= out * 2.5;
  y += smooth(12, 30, z) * 0.6 * fbm(x * 0.1, z * 0.1, 2, 4);
  return y;
}

/** Praying angel: plinth, robed figure, folded wings, halo ring. */
function angel(b: Batch, x: number, y: number, z: number, ry: number, s: number, marble: number, gold: number): void {
  b.add(chamferBox(1.1 * s, 0.9 * s, 1.1 * s, 0.06), mixHex(marble, 0x9a948a, 0.25), { pos: [x, y + 0.45 * s, z], ao: 0.3 });
  b.add(chamferBox(1.25 * s, 0.14 * s, 1.25 * s, 0.04), marble, { pos: [x, y + 0.93 * s, z] });
  const by = y + 1.0 * s;
  b.add(lathe([[0.42, 0], [0.4, 0.3], [0.3, 0.9], [0.22, 1.3], [0.18, 1.45], [0.0001, 1.5]], 12), marble, { pos: [x, by, z], scl: s, ao: 0.35 });
  b.add(new THREE.SphereGeometry(0.17 * s, 12, 8), marble, { pos: [x, by + 1.66 * s, z + 0.03 * s], ao: 0 });
  // hood / hair fall
  b.add(new THREE.SphereGeometry(0.19 * s, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.6), mixHex(marble, 0xd8cfc0, 0.5), { pos: [x, by + 1.68 * s, z - 0.02 * s], rot: [-0.3, ry, 0], ao: 0 });
  // praying hands
  b.add(chamferBox(0.1 * s, 0.22 * s, 0.12 * s, 0.03), marble, { pos: [x + Math.sin(ry) * 0.26 * s, by + 1.18 * s, z + Math.cos(ry) * 0.26 * s], rot: [-0.25, ry, 0] });
  for (const side of [-1, 1]) {
    const wx = x + Math.cos(ry) * side * 0.32 * s - Math.sin(ry) * 0.18 * s, wz = z - Math.sin(ry) * side * 0.32 * s - Math.cos(ry) * 0.18 * s;
    b.add(new THREE.IcosahedronGeometry(0.5 * s, 2), marble, { pos: [wx, by + 1.15 * s, wz], scl: [0.22, 1.5, 0.75], rot: [0.12, ry + side * 0.55, side * -0.12], ao: 0.4 });
  }
  b.add(new THREE.TorusGeometry(0.26 * s, 0.025 * s, 6, 24), gold, { pos: [x - Math.sin(ry) * 0.12 * s, by + 1.9 * s, z - Math.cos(ry) * 0.12 * s], rot: [0, ry, 0], glow: 1.6, ao: 0 });
}

/** Stepped buttress with a pinnacle. */
function buttress(b: Batch, x: number, y: number, z: number, h: number, st: StoneStyle, R: Rand): void {
  const tiers = 3;
  for (let i = 0; i < tiers; i++) {
    const d = 1.6 - i * 0.42, hh = h / tiers;
    b.add(chamferBox(0.9 - i * 0.08, hh, d, 0.05), mixHex(st.color, st.dark!, R() * 0.25), { pos: [x, y + hh * (i + 0.5), z + d / 2], ao: 0.25 });
    // weathering slope cap
    b.add(chamferBox(0.96 - i * 0.08, 0.14, d + 0.06, 0.04), st.dark!, { pos: [x, y + hh * (i + 1), z + d / 2], rot: [0.25, 0, 0], ao: 0.1 });
  }
  b.add(new THREE.ConeGeometry(0.32, 1.6, 4), st.color, { pos: [x, y + h + 0.8, z + 0.3], rot: [0, Math.PI / 4, 0], ao: 0.2 });
}

/** Bell tower with lancets, belfry openings, corner pinnacles and an octagonal spire. */
function tower(b: Batch, glass: GlassPanes, x: number, y: number, z: number, st: StoneStyle, roof: number, R: Rand): void {
  const w = 4.2, h = 17;
  b.add(chamferBox(w + 0.5, 1.0, w + 0.5, 0.08), st.dark!, { pos: [x, y + 0.5, z], ao: 0.3 });
  for (let i = 0; i < 4; i++) {
    const hh = h / 4;
    b.add(chamferBox(w - i * 0.15, hh, w - i * 0.15, 0.06), mixHex(st.color, st.dark!, R() * 0.2), { pos: [x, y + 1 + hh * (i + 0.5), z], ao: 0.15 });
    b.add(chamferBox(w - i * 0.15 + 0.24, 0.18, w - i * 0.15 + 0.24, 0.04), st.dark!, { pos: [x, y + 1 + hh * (i + 1), z] });
  }
  glass.lancet(x, y + 4.0, z + w / 2 + 0.02, 1.0, 3.2);
  glass.lancet(x - 0.7, y + 10.2, z + w / 2 - 0.2, 0.55, 2.4, 0, 'warm');
  glass.lancet(x + 0.7, y + 10.2, z + w / 2 - 0.2, 0.55, 2.4, 0, 'warm');
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    b.add(lathe([[0.3, 0], [0.3, 0.4], [0.2, 0.5], [0.0001, 2.4]], 8), st.color, { pos: [x + cx * (w / 2 - 0.15), y + 1 + h, z + cz * (w / 2 - 0.15)], ao: 0.15 });
  }
  b.add(lathe([[w * 0.48, 0], [w * 0.46, 0.4], [w * 0.36, 2.0], [0.08, 9.5], [0.0001, 9.8]], 8), roof, { pos: [x, y + 1 + h, z], rot: [0, Math.PI / 8, 0], ao: 0.3 });
  b.add(lathe([[0.0001, 0], [0.12, 0.2], [0.05, 0.5], [0.0001, 0.9]], 6), 0xf0c860, { pos: [x, y + 1 + h + 9.7, z], glow: 1.2 });
}

let medTex: THREE.CanvasTexture | null = null;
/** Marble-inlay sunburst: concentric gilded rings, a sixteen-point star in lapis and gold. */
function medallionTexture(): THREE.CanvasTexture {
  if (medTex) return medTex;
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const C = S / 2;
  const ring = (r: number, w: number, col: string) => { g.beginPath(); g.arc(C, C, r, 0, Math.PI * 2); g.lineWidth = w; g.strokeStyle = col; g.stroke(); };
  g.fillStyle = '#ece4d8';
  g.fillRect(0, 0, S, S);
  g.beginPath(); g.arc(C, C, 250, 0, Math.PI * 2); g.fillStyle = '#e2d8c8'; g.fill();
  ring(246, 8, '#c8a050');
  ring(226, 26, '#5a6e9e');
  ring(210, 4, '#d8b868');
  // star points: long lapis rays alternating with short gold rays
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, long = i % 2 === 0;
    const r1 = long ? 200 : 150, w = long ? 0.13 : 0.11;
    g.beginPath();
    g.moveTo(C + Math.cos(a) * r1, C + Math.sin(a) * r1);
    g.lineTo(C + Math.cos(a + w) * 62, C + Math.sin(a + w) * 62);
    g.lineTo(C + Math.cos(a - w) * 62, C + Math.sin(a - w) * 62);
    g.closePath();
    g.fillStyle = long ? '#4a5e92' : '#d4ac58';
    g.fill();
    g.strokeStyle = '#b89448'; g.lineWidth = 2; g.stroke();
  }
  g.beginPath(); g.arc(C, C, 64, 0, Math.PI * 2); g.fillStyle = '#efe6d6'; g.fill();
  ring(64, 5, '#c8a050');
  ring(40, 14, '#d8b060');
  g.beginPath(); g.arc(C, C, 22, 0, Math.PI * 2); g.fillStyle = '#5a6e9e'; g.fill();
  // faint marble veining
  g.globalAlpha = 0.12; g.strokeStyle = '#8a8070'; g.lineWidth = 1.5;
  let s = 9; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 18; i++) { g.beginPath(); let x = rnd() * S, y = rnd() * S; g.moveTo(x, y); for (let j = 0; j < 6; j++) { x += (rnd() - 0.3) * 80; y += (rnd() - 0.5) * 60; g.lineTo(x, y); } g.stroke(); }
  g.globalAlpha = 1;
  medTex = new THREE.CanvasTexture(c);
  medTex.colorSpace = THREE.SRGBColorSpace;
  medTex.anisotropy = 4;
  medTex.userData.shared = true;
  return medTex;
}

export function twilight(k: Kit): ThemeOut {
  const R = k.R;
  k.height = height;
  const marble: StoneStyle = { color: 0xeee6da, dark: 0xc4baa8 };
  const gold = 0xe8c068;
  k.setPropMaterial({ rough: 0.55 });
  k.setGlossMaterial({ rough: 0.2, metal: 0.05, envIntensity: 1.2 });

  // ---------------------------------------------------------------- marble courtyard
  const white = new THREE.Color(0xe8e0d4), cream = new THREE.Color(0xdccdb8), lawn = new THREE.Color(0x6a9a48);
  const geo = buildGridTerrain({
    sx: 95, z0: -95, z1: 40, nx: 136, nz: 104, focus: 0.64, height,
    paint: (x, z, y, ny, c) => {
      const n1 = fbm(x * 0.12, z * 0.12, 3, 71) * 0.5 + 0.5;
      c.copy(white).lerp(cream, smooth(0.35, 0.8, n1));
      // inlaid ellipse rings around the arena: blue band then a gilded line
      // lawn strips at the far sides and beyond the walls
      const lw = smooth(15.5, 16.5, Math.abs(x)) + smooth(14, 16, z);
      c.lerp(lawn, clamp01(lw) * 0.9);
      c.multiplyScalar(1 - 0.12 * smooth(24, 60, Math.hypot(x, z)));
      const pave = clamp01(1 - lw) * smooth(-0.3, -0.05, y);
      return [pave, 0];
    },
  });
  const terrain = new THREE.Mesh(geo, terrainMaterial(k.u, {
    pattern: 1, tile: 1.55, grout: 0.025, groutDark: 0.82, groutTint: 0xc8a868, groutTintAmt: 0.35,
    tintA: 0xfffaf2, tintB: 0xf2f0f8, detail: 0.7, rough: 0.32, envIntensity: 1.1,
  }));
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  k.add(terrain);

  // inlaid sunburst medallion at the heart of the courtyard (decal disc)
  const med = new THREE.Mesh(new THREE.CircleGeometry(2.3, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: medallionTexture(), roughness: 0.3, envMapIntensity: 1.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  med.position.set(0, 0.004, 0.2);
  med.scale.set(1, 1, 0.92);
  med.receiveShadow = true;
  k.add(med);

  // crisp inlaid ellipse bands around the arena (lapis band + gilded line), polished
  const band = (r0: number, r1: number, col: number) => k.gloss.add(new THREE.RingGeometry(r0, r1, 96, 1).rotateX(-Math.PI / 2), col, { pos: [0, 0.006, 0.2], scl: [6.6, 1, 3.95], ao: 0, jitter: 0 });
  band(1.0, 1.06, 0x5a6e9e);
  band(1.1, 1.115, 0xd4ac58);
  band(0.955, 0.965, 0xd4ac58);

  // ---------------------------------------------------------------- reflecting canal with a marble kerb
  k.add(waterSurface({
    x0: CANAL.x0, x1: CANAL.x1, z0: CANAL.z0, z1: CANAL.z1, level: -0.12, res: 0.5,
    deep: 0x1e4a6a, shallow: 0x3a8a9a, sky: 0xf0dcc0, foam: 0xffffff, foamAmt: 0.0,
    sunDir: [-0.5, 0.35, -0.8], sunColor: 0xffe0a0, spec: 2.6, depthScale: 0.5, refl: 0.75, flow: 0.4,
  }, height, k.u));
  const kerb = (x: number, z: number, w: number, d: number) => k.near.add(chamferBox(w, 0.22, d, 0.05), marble.color, { pos: [x, 0.04, z], ao: 0.15 });
  kerb(0, CANAL.z1 + 0.15, CANAL.x1 - CANAL.x0 + 0.6, 0.3);
  kerb(0, CANAL.z0 - 0.15, CANAL.x1 - CANAL.x0 + 0.6, 0.3);
  kerb(CANAL.x0 - 0.15, (CANAL.z0 + CANAL.z1) / 2, 0.3, CANAL.z1 - CANAL.z0);
  kerb(CANAL.x1 + 0.15, (CANAL.z0 + CANAL.z1) / 2, 0.3, CANAL.z1 - CANAL.z0);
  for (let i = 0; i < 14; i++) {
    const x = CANAL.x0 + 0.8 + R() * (CANAL.x1 - CANAL.x0 - 1.6), z = CANAL.z0 + 0.5 + R() * (CANAL.z1 - CANAL.z0 - 1);
    k.far.add(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 10, 1, false, 0.3, 5.8), 0x4a8a44, { pos: [x, -0.11, z], rot: [0, R() * 6, 0], ao: 0 });
    if (R() < 0.5) k.far.add(lathe([[0.0001, 0], [0.08, 0.03], [0.12, 0.1], [0.07, 0.15]], 7), 0xfff0f6, { pos: [x + 0.05, -0.1, z], glow: 0.35, ao: 0 });
  }
  // a little bridge over the canal on the axis
  for (let i = 0; i < 7; i++) {
    const t = (i / 6) * 2 - 1;
    k.near.add(chamferBox(1.9, 0.16, 0.48, 0.04), marble.color, { pos: [0, 0.12 + (1 - t * t) * 0.32, -7.0 + t * 1.6], rot: [-t * 0.35, 0, 0], ao: 0.1 });
  }

  // ---------------------------------------------------------------- steps, statues, façade
  const yF = 0;
  for (let i = 0; i < 5; i++) k.near.add(chamferBox(11 - i * 0.6, 0.24 * (i + 1), 0.55, 0.04), mixHex(marble.color, marble.dark!, i * 0.05), { pos: [0, yF + 0.12 * (i + 1), -9.6 - i * 0.52], ao: 0.2 });
  const plat = -9.6 - 5 * 0.52;
  k.near.add(chamferBox(30, 1.2, FACADE_Z - plat + 1.2, 0.05), marble.dark!, { pos: [0, 0.6, (plat + FACADE_Z) / 2 - 0.1], ao: 0.2 });
  for (const sx of [-1, 1]) angel(k.near, sx * 6.4, 0, -9.4, 0, 1.15, marble.color, gold);

  const glass = new GlassPanes();
  const fy = 1.2;
  // main wall in three tall courses with string courses between
  k.far.add(chamferBox(26, 4.4, 1.4, 0.06), marble.color, { pos: [0, fy + 2.2, FACADE_Z - 0.7], ao: 0.35 });
  k.far.add(chamferBox(24, 4.2, 1.3, 0.06), mixHex(marble.color, marble.dark!, 0.15), { pos: [0, fy + 6.5, FACADE_Z - 0.75], ao: 0.1 });
  k.far.add(chamferBox(26.4, 0.3, 1.6, 0.05), marble.dark!, { pos: [0, fy + 4.45, FACADE_Z - 0.6] });
  k.far.add(chamferBox(24.4, 0.3, 1.5, 0.05), marble.dark!, { pos: [0, fy + 8.65, FACADE_Z - 0.6] });
  k.far.add(chamferBox(26.6, 0.4, 1.8, 0.05), marble.dark!, { pos: [0, fy + 0.2, FACADE_Z - 0.6] });
  // gable over the nave with the rose window
  const gable = new THREE.CylinderGeometry(0.0001, 6.2, 4.6, 3, 1).rotateY(Math.PI / 6 + Math.PI);
  k.far.add(gable, marble.color, { pos: [0, fy + 11.1, FACADE_Z - 0.9], scl: [1, 1, 0.3], ao: 0.15 });
  k.far.add(lathe([[0.0001, 0], [0.15, 0.1], [0.06, 1.1], [0.0001, 1.3]], 6), gold, { pos: [0, fy + 13.4, FACADE_Z - 0.6], glow: 1.4 });
  k.far.add(new THREE.TorusGeometry(2.0, 0.24, 8, 40), marble.dark!, { pos: [0, fy + 6.6, FACADE_Z + 0.05], ao: 0 });
  k.far.add(new THREE.TorusGeometry(1.72, 0.08, 6, 40), gold, { pos: [0, fy + 6.6, FACADE_Z + 0.08], ao: 0, glow: 0.6 });
  glass.rose(0, fy + 6.6, FACADE_Z + 0.02, 1.75);
  // layered pointed portal (three receding archivolts) glowing from within
  for (let i = 0; i < 3; i++) {
    arch(k.far, 0, fy, FACADE_Z + 0.55 - i * 0.28, { span: 2.4 + i * 0.7, pierH: 2.6 + i * 0.1, pierW: 0.36, depth: 0.32, thick: 0.34, point: 0.22, stones: 13, style: { color: mixHex(marble.color, marble.dark!, i * 0.25), dark: marble.dark }, R });
  }
  glass.lancet(0, fy, FACADE_Z + 0.02, 2.4, 3.9, 0, 'warm');
  // lancets between the buttresses
  for (const x of [-9.6, -6.6, 6.6, 9.6]) {
    glass.lancet(x, fy + 1.0, FACADE_Z + 0.02, 1.15, 3.1);
    arch(k.far, x, fy + 1.0 - 0.18, FACADE_Z + 0.1, { span: 1.15, pierH: 2.45, pierW: 0.18, depth: 0.25, thick: 0.2, point: 0.25, stones: 9, style: { color: marble.dark!, dark: marble.dark }, R });
  }
  for (const x of [-4.0, 4.0]) glass.lancet(x, fy + 5.0, FACADE_Z + 0.02, 0.9, 2.8);
  for (const x of [-11.6, -8.1, -4.6, 4.6, 8.1, 11.6]) buttress(k.far, x, fy, FACADE_Z, 8.6, marble, R);
  // twin bell towers
  for (const sx of [-1, 1]) tower(k.far, glass, sx * 15.4, 0, FACADE_Z - 1.2, marble, 0x4a6a9a, R);

  // ---------------------------------------------------------------- side arcades + banners
  for (const sx of [-1, 1]) {
    const x = sx * 13.6;
    for (const z of [-10.6, -7.1, -3.6, -0.1]) {
      arch(k.near, x, 0, z, { span: 2.4, pierH: 3.1, pierW: 0.62, depth: 0.7, thick: 0.42, point: 0.22, stones: 11, style: marble, ry: Math.PI / 2, R });
    }
    // roof cornice and back wall with lancet glass
    k.far.add(chamferBox(1.2, 0.55, 15.2, 0.05), marble.dark!, { pos: [x, 5.15, -5.35], ao: 0.1 });
    k.far.add(chamferBox(0.5, 5.4, 15.2, 0.05), mixHex(marble.color, marble.dark!, 0.4), { pos: [x + sx * 2.0, 2.7, -5.35], ao: 0.4 });
    k.far.add(chamferBox(4.2, 0.2, 15.4, 0.05), 0x4a6a9a, { pos: [x + sx * 1.0, 5.5, -5.35], rot: [0, 0, sx * -0.25], ao: 0.1 });
    for (const z of [-10.6, -7.1, -3.6, -0.1]) glass.lancet(x + sx * 1.74, 0.9, z, 1.0, 2.6, sx > 0 ? -Math.PI / 2 : Math.PI / 2);
    for (const z of [-8.85, -5.35, -1.85]) {
      banner(k.near, x - sx * 0.4, 4.6, z, 0.8, 2.2, 0x2a3e8a, gold, gold, sx > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
  }

  // ---------------------------------------------------------------- gardens
  const leaves = k.useLeaves({ sway: 0.05, bottom: 0.5, top: 0.3, rim: 0xffe0c0, rimStrength: 0.55, soft: 0.6, dapple: 0.3 });
  const blossom = { trunk: 0x5a4034, leaves: [0xffd8e4, 0xffc4d8, 0xfff0f4, 0xf8b8cc], sun: 0xfff4e0 };
  for (const [x, z, s] of [[-17.5, -3.5, 1.3], [17.5, -4.0, 1.25], [-18.5, 2.5, 1.2], [18.6, 2.2, 1.15], [-12.4, -13.2, 1.1], [12.4, -13.2, 1.1]] as const) {
    k.near.add(lathe([[0.75, 0], [0.8, 0.1], [0.72, 0.5], [0.82, 0.6], [0.0001, 0.6]], 12), marble.dark!, { pos: [x, height(x, z), z], ao: 0.3 });
    broadleafTree(k.far, leaves, x, height(x, z) + 0.5, z, s, blossom, R, 0.95);
  }
  for (const x of [-21, -24, -27, 21, 24, 27]) pineTree(k.far, x, height(x, -9), -9 - Math.abs(x) * 0.05, 1.3, 0x2e5a3a, 0x4a3a2a, R);
  // tall cypresses behind the arcades
  for (const [x, z] of [[-17, -9], [17, -9.5], [-17.5, -14.5], [17.5, -14.5], [-20, -6], [20, -6.5]] as const) {
    const y = height(x, z), h = 5 + R() * 1.5;
    k.far.add(lathe([[0.0001, 0], [0.55, 0.4], [0.75, h * 0.35], [0.5, h * 0.75], [0.0001, h]], 10), mixHex(0x2a5a34, 0x3a6a3a, R()), { pos: [x, y - 0.1, z], ao: 0.45, wind: 0.15, jitter: 0.15 });
  }
  // gilded lamp standards along the canal
  for (const x of [-8.9, 8.9]) {
    k.near.add(lathe([[0.18, 0], [0.12, 0.2], [0.06, 0.3], [0.05, 2.4], [0.09, 2.5]], 10), 0x3a3a48, { pos: [x, 0, -5.0], ao: 0.3 });
    k.near.add(new THREE.SphereGeometry(0.2, 12, 8), 0xfff0c8, { pos: [x, 2.72, -5.0], glow: 2.6, ao: 0 });
    k.near.add(lathe([[0.0001, 0.2], [0.24, 0.12], [0.1, 0.0]], 10), gold, { pos: [x, 2.82, -5.0] });
    k.halos.add(x, 2.72, -5.0, 0xffe8b0, 1.6, 0.8);
  }
  k.add(glass.build(2.4));

  // ---------------------------------------------------------------- atmosphere
  k.add(lightShafts([
    { top: [-16, 14, -18], bottom: [-7.5, 0, -6.5], wTop: 2.4, wBottom: 4.5, color: 0xffe2a8, intensity: 0.22 },
    { top: [-12, 14, -20], bottom: [-2, 0, -8.5], wTop: 1.6, wBottom: 3.2, color: 0xffeac0, intensity: 0.18 },
    { top: [16, 13, -18], bottom: [8.5, 0, -7.0], wTop: 1.6, wBottom: 3.4, color: 0xffd0d8, intensity: 0.16 },
  ], k.u));
  k.add(fogSheets([{ x: 0, z: -34, w: 100, d: 30, y: 3.5, soft: 2 }], 0xf8e4d0, k.u, height, 0.45));
  k.add(ambientParticles({ kind: 'petals', count: 90, box: [-16, 16, 0, 8, -14, 6], color: 0xffd8e6, color2: 0xfff6f8, size: 0.12, speed: 0.5, wiggle: 0.9, drift: [1.8, 0.6] }, k.u));
  k.add(ambientParticles({ kind: 'motes', count: 120, box: [-16, 16, 0, 7, -14, 6], color: 0xfff0b0, color2: 0xffe0f0, size: 0.07, speed: 0.4, intensity: 1.8, wiggle: 0.6, drift: [0.6, 0.2] }, k.u));
  k.add(ridges([
    { radius: 72, height: 10, base: -2, color: 0xc0a8a8, foot: 0xf0d4c4, jag: 0.4, freq: 2.6, trees: 50, seed: 23 },
    { radius: 100, height: 22, base: -3, color: 0xd0b8c0, foot: 0xf4dccc, jag: 0.7, freq: 1.8, seed: 29 },
  ]));

  return {
    sky: {
      zenith: 0x4a62b8, horizon: 0xffd4a8, ground: 0xf0d8c0, curve: 0.5,
      sunDir: [-0.5, 0.3, -0.81], sunColor: 0xffd890, sunSize: 0.0028, sunGlow: 1.4, sunDisc: 4,
      sun2: { dir: [0.55, 0.18, -0.82], color: 0xffb0c8, size: 0.0016, glow: 0.9, disc: 3 },
      clouds: { cover: 0.4, lit: 0xfff0d8, shade: 0xb8a0c0, scale: 0.26, speed: 0.004, alpha: 0.85 },
      bank: { height: 0.12, lit: 0xffe8d0, shade: 0xc0a8c0, alpha: 0.85 },
    },
    fog: { color: 0xe6ccb8, near: 30, far: 95, menuNear: 32, menuFar: 100 },
    hemi: { sky: 0xc8d0ff, ground: 0xa89070, intensity: 0.5 },
    sun: { color: 0xffdcaa, intensity: 3.0, pos: [-7, 12, 8] },
    ibl: { top: 0x6a88d8, horizon: 0xffdcc0, bottom: 0xe8dccc, sunDir: [-0.5, 0.5, 0.6], sun: 0xffe0b0, sunStrength: 5, intensity: 1.0, blobs: [{ dir: [0.7, 0.25, -0.6], color: 0xffa8c8, strength: 3, size: 2 }] },
    envIntensity: 0.5,
    grade: { exposure: 0.9, filmic: 0.55, contrast: 1.12, saturation: 1.08, lift: [0.015, 0.01, 0.025], gain: [1.03, 1.0, 0.97], bloom: 0.55, bloomThreshold: 1.0, bloomRadius: 0.75, vignette: 0.28 },
    lights: [{ color: 0xffb8d0, intensity: 4, distance: 16, pos: [9, 4, -3], decay: 1.2 }],
  };
}
