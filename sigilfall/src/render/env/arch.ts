/**
 * Architecture kit: classical columns (moulded base, fluted shaft, capital), ruined
 * voussoir arches, coursed stone walls with broken tops, stairs, lanterns, banners,
 * braziers, gothic clustered piers and stained-glass windows. Builders append to Batches
 * (merged per material) and register glow sprites in Halos.
 */
import * as THREE from 'three';
import { Batch, mixHex, shade, type Rand } from './util';
import { archStones, bannerGeo, chamferBox, crystalGeo, flutedShaft, lathe } from './geo';
import type { Halos } from './atmos';

export interface StoneStyle {
  color: number;
  /** darker accent (bases, mortar side) */
  dark?: number;
  moss?: number;
  mossAmt?: number;
}

const rot = (b: Batch, geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, ry: number, o: Parameters<Batch['add']>[2] = {}) => {
  // rotate a local offset around Y and add
  b.add(geo, color, { ...o, pos: [x, y, z], rot: [o.rot?.[0] ?? 0, ry + (o.rot?.[1] ?? 0), o.rot?.[2] ?? 0] });
};

function rotXZ(x: number, z: number, a: number): [number, number] {
  const c = Math.cos(a), s = Math.sin(a);
  return [x * c + z * s, -x * s + z * c];
}

// ------------------------------------------------------------------ columns
export interface ColumnOpts {
  r: number;
  h: number;
  style: StoneStyle;
  /** 0..1 how much of the shaft remains (1 = intact with capital) */
  intact?: number;
  flutes?: number;
  plinth?: boolean;
  R: Rand;
  tiltZ?: number;
}

export function column(b: Batch, x: number, y: number, z: number, o: ColumnOpts): number {
  const { r, style } = o;
  const intact = o.intact ?? 1;
  const moss = style.moss;
  const mo = { top: moss, topAmt: moss !== undefined ? style.mossAmt ?? 0.7 : 0 };
  let yy = y;
  if (o.plinth !== false) {
    b.add(chamferBox(r * 2.7, r * 0.5, r * 2.7, r * 0.08), style.dark ?? shade(style.color, -0.12), { pos: [x, yy + r * 0.25, z], ao: 0.3, ...mo });
    yy += r * 0.5;
  }
  // attic base mouldings
  b.add(lathe([[r * 1.28, 0], [r * 1.3, r * 0.12], [r * 1.18, r * 0.2], [r * 1.12, r * 0.3], [r * 1.16, r * 0.36], [r * 1.02, r * 0.46], [r * 1.0, r * 0.5]], 20), style.color, { pos: [x, yy, z], ao: 0.25, ...mo });
  yy += r * 0.5;
  const shaftH = (o.h - r * 1.6) * intact;
  b.add(flutedShaft(r, shaftH, o.flutes ?? 12, 0.07, 4), style.color, { pos: [x, yy, z], rot: [0, o.R() * 3, o.tiltZ ?? 0], ao: 0.3, jitter: 0.1, ...mo });
  yy += shaftH;
  if (intact >= 0.999) {
    // echinus + abacus capital
    b.add(lathe([[r * 0.98, 0], [r * 1.06, r * 0.08], [r * 1.0, r * 0.14], [r * 1.25, r * 0.32], [r * 1.38, r * 0.4]], 20), style.color, { pos: [x, yy, z], ao: 0.15, ...mo });
    b.add(chamferBox(r * 2.85, r * 0.3, r * 2.85, r * 0.06), shade(style.color, 0.06), { pos: [x, yy + r * 0.55, z], ao: 0.1, ...mo });
    yy += r * 0.7;
  } else {
    // jagged break: a tilted shard on top
    b.add(crystalGeo(r * 0.95, r * 0.7, 9, 0.9, 0.7), style.color, { pos: [x, yy - r * 0.05, z], rot: [0.25, o.R() * 3, 0.1], ao: 0.1, flat: true, ...mo });
  }
  return yy;
}

// ------------------------------------------------------------------ arches
export interface ArchOpts {
  span: number;
  pierH: number;
  pierW: number;
  depth: number;
  thick: number;
  style: StoneStyle;
  /** rotation around Y */
  ry?: number;
  /** stones missing from the right side (ruin) */
  missing?: number;
  /** gothic point (0 = round) */
  point?: number;
  stones?: number;
  R: Rand;
}

const n2 = (o: ArchOpts) => Math.floor((o.stones ?? 11) / 2);

export function arch(b: Batch, x: number, y: number, z: number, o: ArchOpts): void {
  const ry = o.ry ?? 0;
  const st = o.style;
  const mo = { top: st.moss, topAmt: st.moss !== undefined ? st.mossAmt ?? 0.7 : 0 };
  // piers: moulded plinth, three tall dressed drums, impost moulding
  for (const side of [-1, 1]) {
    if (o.missing && side > 0 && o.missing > n2(o)) continue;
    const px = side * (o.span / 2 + o.pierW / 2);
    const [ox, oz] = rotXZ(px, 0, ry);
    rot(b, chamferBox(o.pierW + 0.2, 0.32, o.depth + 0.2, 0.06), st.dark ?? shade(st.color, -0.12), x + ox, y + 0.16, z + oz, ry, { ao: 0.3, ...mo });
    const segs = 3, sh = (o.pierH - 0.32) / segs;
    for (let i = 0; i < segs; i++) {
      const c = mixHex(st.color, st.dark ?? shade(st.color, -0.15), o.R() * 0.3);
      const jx = (o.R() - 0.5) * 0.03;
      const [sx, sz] = rotXZ(px + jx, 0, ry);
      rot(b, chamferBox(o.pierW, sh - 0.025, o.depth, 0.07), c, x + sx, y + 0.32 + sh * (i + 0.5), z + sz, ry + (o.R() - 0.5) * 0.02, { ao: 0.18, ...mo });
    }
    rot(b, chamferBox(o.pierW + 0.18, 0.12, o.depth + 0.18, 0.04), shade(st.color, 0.04), x + ox, y + o.pierH + 0.02, z + oz, ry, { ao: 0.1, ...mo });
    rot(b, chamferBox(o.pierW + 0.26, 0.1, o.depth + 0.26, 0.03), shade(st.color, 0.08), x + ox, y + o.pierH + 0.13, z + oz, ry, { ao: 0.1, ...mo });
  }
  const n = o.stones ?? 11;
  const stones = archStones(o.span, o.thick, o.depth, n, 0.035, o.point ?? 0);
  const keep = n - (o.missing ?? 0);
  const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y + o.pierH + 0.18, z);
  stones.forEach((g, i) => {
    if (i >= keep) { g.dispose(); return; }
    g.applyMatrix4(m);
    const c = i === Math.floor(n / 2) ? shade(st.color, 0.08) : mixHex(st.color, st.dark ?? shade(st.color, -0.15), o.R() * 0.4);
    b.add(g, c, { ao: 0.12, jitter: 0.1, ...mo });
  });
}

// ------------------------------------------------------------------ walls & steps
export interface WallOpts {
  len: number;
  h: number;
  thick: number;
  style: StoneStyle;
  ry?: number;
  /** ragged top: 0 = level, 1 = very broken */
  ruin?: number;
  block?: number;
  R: Rand;
}

export function wall(b: Batch, x: number, y: number, z: number, o: WallOpts): void {
  const ry = o.ry ?? 0;
  const ch = 0.3;
  const courses = Math.max(1, Math.round(o.h / ch));
  const bl = o.block ?? 0.55;
  const mo = { top: o.style.moss, topAmt: o.style.moss !== undefined ? o.style.mossAmt ?? 0.8 : 0 };
  for (let i = 0; i < courses; i++) {
    let cx = -o.len / 2 + (i % 2 ? bl * 0.5 : 0);
    while (cx < o.len / 2 - 0.05) {
      const w = Math.min(bl * (0.75 + o.R() * 0.5), o.len / 2 - cx);
      if (w < 0.12) break;
      const centre = cx + w / 2;
      // broken top profile
      const edge = Math.abs(centre / (o.len / 2));
      const limit = courses * (1 - (o.ruin ?? 0) * (0.25 + 0.55 * Math.abs(Math.sin(centre * 1.7 + o.len)) + 0.3 * edge));
      if (i < limit) {
        const [ox, oz] = rotXZ(centre, (o.R() - 0.5) * 0.05, ry);
        const c = mixHex(o.style.color, o.style.dark ?? shade(o.style.color, -0.18), o.R() * 0.5);
        rot(b, chamferBox(w - 0.045, ch - 0.04, o.thick * (0.9 + o.R() * 0.12), 0.055), c, x + ox, y + ch * (i + 0.5), z + oz, ry + (o.R() - 0.5) * 0.05, { rot: [(o.R() - 0.5) * 0.04, 0, (o.R() - 0.5) * 0.05], ao: 0.15, ...mo });
      } else if (i < limit + 1 && o.R() < 0.4) {
        // tumbled block at the foot
        const [ox, oz] = rotXZ(centre + (o.R() - 0.5), o.thick * (0.8 + o.R()), ry);
        rot(b, chamferBox(w * 0.8, ch * 0.9, o.thick * 0.8, 0.05), o.style.color, x + ox, y + ch * 0.4, z + oz, ry + o.R(), { rot: [o.R() * 0.3, 0, o.R() * 0.3], ao: 0.2, ...mo });
      }
      cx += w;
    }
  }
}

export function stairs(b: Batch, x: number, y: number, z: number, steps: number, w: number, rise: number, run: number, style: StoneStyle, ry = 0, R?: Rand): void {
  for (let i = 0; i < steps; i++) {
    const [ox, oz] = rotXZ(0, -i * run, ry);
    const c = R ? mixHex(style.color, style.dark ?? shade(style.color, -0.15), R() * 0.3) : style.color;
    rot(b, chamferBox(w, rise * (i + 1), run + 0.02, 0.04), c, x + ox, y + rise * (i + 1) / 2, z + oz, ry, { ao: 0.25, top: style.moss, topAmt: style.moss !== undefined ? 0.4 : 0 });
  }
}

// ------------------------------------------------------------------ lights & dressing
export function lantern(b: Batch, halos: Halos, x: number, y: number, z: number, s: number, metal: number, glow: number, hook = true): void {
  if (hook) {
    b.add(new THREE.CylinderGeometry(0.045 * s, 0.06 * s, 1.9 * s, 6), metal, { pos: [x, y + 0.95 * s, z], ao: 0.3 });
    b.add(chamferBox(0.5 * s, 0.05 * s, 0.07 * s, 0.01), metal, { pos: [x + 0.2 * s, y + 1.85 * s, z] });
  }
  const lx = hook ? x + 0.38 * s : x, ly = hook ? y + 1.55 * s : y + 0.25 * s;
  b.add(lathe([[0.0001, 0.34], [0.2, 0.3], [0.14, 0.24]], 8), metal, { pos: [lx, ly, z], scl: s, ao: 0 });
  b.add(lathe([[0.12, 0], [0.15, 0.05], [0.15, 0.22], [0.12, 0.25]], 8), glow, { pos: [lx, ly, z], scl: s, ao: 0, glow: 2.6 });
  b.add(lathe([[0.0001, -0.04], [0.13, -0.02], [0.12, 0.01]], 8), metal, { pos: [lx, ly, z], scl: s, ao: 0 });
  halos.add(lx, ly + 0.12 * s, z, glow, 1.25 * s, 0.9);
}

export function banner(b: Batch, x: number, y: number, z: number, w: number, h: number, cloth: number, trim: number, pole: number, ry = 0): void {
  b.add(new THREE.CylinderGeometry(0.03, 0.03, w + 0.25, 6), pole, { pos: [x, y, z], rot: [0, ry, Math.PI / 2] });
  const g = bannerGeo(w, h, 6);
  b.add(g, cloth, { pos: [x, y - 0.03, z], rot: [0, ry, 0], ao: -0.25, wind: 0 });
  // hem trim stripe
  b.add(bannerGeo(w * 1.02, 0.08, 1), trim, { pos: [x, y - 0.05, z + 0.004], rot: [0, ry, 0], ao: 0 });
}

export function brazier(b: Batch, halos: Halos, x: number, y: number, z: number, s: number, metal: number, fire: number): void {
  b.add(lathe([[0.12, 0], [0.18, 0.05], [0.08, 0.15], [0.07, 0.7], [0.1, 0.75], [0.32, 0.95], [0.36, 1.05], [0.3, 1.05]], 10), metal, { pos: [x, y, z], scl: s, ao: 0.3 });
  b.add(lathe([[0.0001, 0.98], [0.28, 1.02], [0.18, 1.18], [0.0001, 1.42]], 8), fire, { pos: [x, y, z], scl: s, glow: 3.2, ao: -0.4 });
  halos.add(x, y + 1.2 * s, z, fire, 2.2 * s, 1.0);
}

/** Gothic clustered pier: core shaft + 4 engaged colonnettes, base and capital bands. */
export function gothicPier(b: Batch, x: number, y: number, z: number, h: number, r: number, style: StoneStyle, trim: number): void {
  b.add(chamferBox(r * 3, r * 0.8, r * 3, r * 0.15), style.dark ?? shade(style.color, -0.1), { pos: [x, y + r * 0.4, z], ao: 0.25 });
  b.add(lathe([[r * 1.45, 0], [r * 1.45, r * 0.12], [r * 1.25, r * 0.22], [r * 1.2, r * 0.35]], 16), style.color, { pos: [x, y + r * 0.8, z] });
  const sh = h - r * 2.2;
  b.add(new THREE.CylinderGeometry(r, r * 1.04, sh, 14, 1, true), style.color, { pos: [x, y + r * 1.1 + sh / 2, z], ao: 0.25 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    b.add(new THREE.CylinderGeometry(r * 0.36, r * 0.38, sh, 8, 1, true), shade(style.color, 0.05), { pos: [x + Math.cos(a) * r * 0.98, y + r * 1.1 + sh / 2, z + Math.sin(a) * r * 0.98], ao: 0.25 });
  }
  b.add(lathe([[r * 1.2, 0], [r * 1.5, r * 0.3], [r * 1.55, r * 0.42], [r * 1.3, r * 0.5]], 16), trim, { pos: [x, y + r * 1.1 + sh, z], ao: 0 });
}

// ------------------------------------------------------------------ stained glass
let glassTex: THREE.CanvasTexture | null = null;

/**
 * Stained-glass atlas (256×512): left half = lancet window with leaded jewel panes and a
 * medallion, right half = rose window. Cached and shared.
 */
export function stainedGlassTexture(): THREE.CanvasTexture {
  if (glassTex) return glassTex;
  const W = 512, Hh = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = Hh;
  const g = c.getContext('2d')!;
  const jewels = ['#ff3a5a', '#3a6aff', '#2ad08a', '#ffc23a', '#b04aff', '#ff7a2a', '#3ad0ff', '#ff5ab4'];
  let s = 71;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#120a10';
  g.fillRect(0, 0, W, Hh);
  // ---- lancet (x 0..256)
  const cols = 5, rows = 12;
  const pw = 256 / cols, ph = 512 / rows;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x0 = i * pw, y0 = j * ph;
      const base = jewels[Math.floor(rnd() * jewels.length)];
      g.fillStyle = base;
      g.globalAlpha = 0.75 + rnd() * 0.25;
      // diamond quarry panes
      g.beginPath();
      g.moveTo(x0 + pw / 2, y0 + 3);
      g.lineTo(x0 + pw - 3, y0 + ph / 2);
      g.lineTo(x0 + pw / 2, y0 + ph - 3);
      g.lineTo(x0 + 3, y0 + ph / 2);
      g.closePath();
      g.fill();
      g.fillStyle = jewels[Math.floor(rnd() * jewels.length)];
      g.globalAlpha = 0.55;
      for (const [cx, cy] of [[x0, y0], [x0 + pw, y0], [x0, y0 + ph], [x0 + pw, y0 + ph]]) {
        g.beginPath();
        g.moveTo(cx, cy - ph / 2 + 4);
        g.lineTo(cx + pw / 2 - 4, cy);
        g.lineTo(cx, cy + ph / 2 - 4);
        g.lineTo(cx - pw / 2 + 4, cy);
        g.closePath();
        g.fill();
      }
    }
  }
  g.globalAlpha = 1;
  // medallion with a radiant figure
  const mx = 128, my = 230;
  const grd = g.createRadialGradient(mx, my, 6, mx, my, 70);
  grd.addColorStop(0, '#fff6d0');
  grd.addColorStop(0.35, '#ffd24a');
  grd.addColorStop(0.7, '#ff7a2a');
  grd.addColorStop(1, '#8a1a4a');
  g.fillStyle = grd;
  g.beginPath();
  g.arc(mx, my, 70, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#120a10';
  g.lineWidth = 5;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    g.beginPath();
    g.moveTo(mx + Math.cos(a) * 16, my + Math.sin(a) * 16);
    g.lineTo(mx + Math.cos(a) * 70, my + Math.sin(a) * 70);
    g.stroke();
  }
  g.beginPath();
  g.arc(mx, my, 70, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(mx, my, 16, 0, Math.PI * 2);
  g.stroke();
  // lead grid
  g.lineWidth = 3;
  for (let i = 0; i <= cols; i++) { g.beginPath(); g.moveTo(i * pw, 0); g.lineTo(i * pw, 512); g.stroke(); }
  for (let j = 0; j <= rows; j++) { g.beginPath(); g.moveTo(0, j * ph); g.lineTo(256, j * ph); g.stroke(); }
  // ---- rose window (x 256..512)
  const rx = 384, ry = 128, R0 = 120;
  for (let ring = 3; ring >= 0; ring--) {
    const rr = R0 * (ring + 1) / 4;
    const n = 6 * (ring + 1) + 6;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
      g.fillStyle = jewels[(k + ring * 3) % jewels.length];
      g.globalAlpha = 0.8 + rnd() * 0.2;
      g.beginPath();
      g.moveTo(rx, ry);
      g.arc(rx, ry, rr, a0, a1);
      g.closePath();
      g.fill();
    }
  }
  g.globalAlpha = 1;
  g.strokeStyle = '#120a10';
  g.lineWidth = 4;
  for (let ring = 1; ring <= 4; ring++) { g.beginPath(); g.arc(rx, ry, (R0 * ring) / 4, 0, Math.PI * 2); g.stroke(); }
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    g.beginPath();
    g.moveTo(rx + Math.cos(a) * R0 * 0.25, ry + Math.sin(a) * R0 * 0.25);
    g.lineTo(rx + Math.cos(a) * R0, ry + Math.sin(a) * R0);
    g.stroke();
  }
  const cg = g.createRadialGradient(rx, ry, 0, rx, ry, 26);
  cg.addColorStop(0, '#ffffff');
  cg.addColorStop(1, '#ffd24a');
  g.fillStyle = cg;
  g.beginPath();
  g.arc(rx, ry, 24, 0, Math.PI * 2);
  g.fill();
  // ---- plain warm glow panel (x 256..512, y 256..512) for lit windows
  const wg = g.createLinearGradient(0, 256, 0, 512);
  wg.addColorStop(0, '#ffe7a0');
  wg.addColorStop(1, '#ff9a4a');
  g.fillStyle = wg;
  g.fillRect(258, 258, 252, 252);
  g.strokeStyle = '#2a1408';
  g.lineWidth = 6;
  for (let i = 1; i < 3; i++) { g.beginPath(); g.moveTo(256 + i * 84, 256); g.lineTo(256 + i * 84, 512); g.stroke(); }
  g.beginPath(); g.moveTo(256, 384); g.lineTo(512, 384); g.stroke();
  glassTex = new THREE.CanvasTexture(c);
  glassTex.colorSpace = THREE.SRGBColorSpace;
  glassTex.anisotropy = 4;
  glassTex.userData.shared = true;
  return glassTex;
}

/**
 * Collects textured glowing panes (lancets, roses, lit windows) into one mesh.
 * UV regions index the stained-glass atlas.
 */
export class GlassPanes {
  private pos: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];

  /** equilateral pointed-arch lancet, base centre (x, y, z), facing +z rotated by ry */
  lancet(x: number, y: number, z: number, w: number, h: number, ry = 0, region: 'lancet' | 'warm' = 'lancet'): void {
    const [u0, u1, v0, v1] = region === 'lancet' ? [0, 0.5, 0, 1] : [0.5, 1, 0, 0.5];
    const bodyH = Math.max(0, h - 0.866 * w);
    const outline: Array<[number, number]> = [[-w / 2, 0], [w / 2, 0], [w / 2, bodyH]];
    const N = 5;
    for (let i = 1; i <= N; i++) {
      const t = (i / N) * (Math.PI / 3);
      outline.push([-w / 2 + w * Math.cos(t), bodyH + w * Math.sin(t)]);
    }
    for (let i = N - 1; i >= 0; i--) {
      const t = (i / N) * (Math.PI / 3);
      outline.push([w / 2 - w * Math.cos(t), bodyH + w * Math.sin(t)]);
    }
    const c = Math.cos(ry), s = Math.sin(ry);
    const base = this.pos.length / 3;
    const put = (lx: number, ly: number) => {
      this.pos.push(x + lx * c, y + ly, z - lx * s);
      this.uv.push(u0 + (lx / w + 0.5) * (u1 - u0), v0 + (ly / h) * (v1 - v0));
    };
    put(0, bodyH * 0.6);
    for (const [lx, ly] of outline) put(lx, ly);
    const n = outline.length;
    for (let i = 0; i < n; i++) this.idx.push(base, base + 1 + i, base + 1 + ((i + 1) % n));
  }

  rose(x: number, y: number, z: number, r: number, ry = 0): void {
    const N = 24;
    const c = Math.cos(ry), s = Math.sin(ry);
    const base = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.uv.push(0.75, 0.75);
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const lx = Math.cos(a) * r, ly = Math.sin(a) * r;
      this.pos.push(x + lx * c, y + ly, z - lx * s);
      this.uv.push(0.75 + Math.cos(a) * 0.235, 0.75 + Math.sin(a) * 0.235);
      if (i < N) this.idx.push(base, base + 1 + i, base + 2 + i);
    }
  }

  build(intensity = 2.2): THREE.Mesh | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    const m = new THREE.MeshBasicMaterial({ map: stainedGlassTexture(), color: new THREE.Color(1, 1, 1).multiplyScalar(intensity), side: THREE.DoubleSide, toneMapped: false, fog: true });
    return new THREE.Mesh(g, m);
  }
}
