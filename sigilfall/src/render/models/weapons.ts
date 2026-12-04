/**
 * Weapons & off-hand props, sculpted: fullered blades with bevelled edges, wrapped grips,
 * crossguards with gems, pommels, glowing runes and per-hero signature variants (fractured
 * riftblade, sakura katana, lava greataxe, totem maul, star / sun staves, crescent bow,
 * lion kite shield, open grimoire...).
 *
 * Built in weapon-bone space: grip at the origin, the weapon extends along +Y, +Z is the
 * figure's forward and +X its left (the weapon bone is aimed in root space).
 */
import * as THREE from 'three';
import { G, mixHex, shadeHex, type PartOpts, type RigBuilder } from './builder';
import { blade, blob, leaf, orient, sphere, tube, v3, type V3 } from './sculpt';
import type { WeaponSpec } from './spec';

const PI = Math.PI;

export interface WeaponInfo {
  /** distance from grip to the striking end (for VFX trails) */
  reach: number;
}

/** bend a geometry: x += f(y) (curved blades) */
function bendX(g: THREE.BufferGeometry, f: (y: number) => number): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + f(p.getY(i)));
  g.computeVertexNormals();
  return g;
}

export function buildWeapon(rb: RigBuilder, bone: string, w: WeaponSpec, k = 1): WeaponInfo {
  const S = (w.scale ?? 1) * (0.55 + 0.45 * k);
  const col = w.color;
  const acc = w.accent ?? 0x3a2a20;
  const gl = w.glow;
  const metalAcc = acc === 0x111111 || acc < 0x303030 ? 0x8a8f9a : acc;
  const add = (g: THREE.BufferGeometry, c: number | null, o: PartOpts = {}) => rb.add(bone, g, c, o);
  const glow = (g: THREE.BufferGeometry, c: number, o: PartOpts = {}) => rb.add(bone, g, c, { ...o, kind: 'glow' });
  const aura = (g: THREE.BufferGeometry, c: number, o: PartOpts = {}) => rb.add(bone, g, c, { ...o, kind: 'add' });

  /** wrapped grip from y0 to y1 (+ pommel at y0) */
  const grip = (y0: number, y1: number, r: number, wrap: number, pommelCol: number, gem?: number) => {
    add(tube([v3(0, y0, 0), v3(0, y1, 0)], {
      r: (t) => r * (1 + 0.08 * Math.sin(t * PI)), radial: 8, segs: 10, linear: true,
      paint: (t, a) => ((Math.sin(t * 34 + a * 1) > 0.2) ? wrap : shadeHex(wrap, -0.35)),
    }), null, { mat: 'leather' });
    add(blob(r * 1.7, r * 1.5, r * 1.7, 10, 8, (d) => 0.15 * Math.max(0, -d.y)), pommelCol, { pos: [0, y0 - r * 1.2, 0], mat: 'gold' });
    if (gem !== undefined) glow(G.oct(r * 0.9), gem, { pos: [0, y0 - r * 1.3, r * 1.35], scl: [1, 1, 0.5] });
  };
  /** curled crossguard */
  const guard = (y: number, half: number, r: number, c: number, gem?: number, curl = 0.35) => {
    const pts = [v3(-half, y + half * curl, 0), v3(-half * 0.6, y + half * 0.04, 0), v3(0, y - r * 0.4, 0), v3(half * 0.6, y + half * 0.04, 0), v3(half, y + half * curl, 0)];
    add(tube(pts, { r: (t) => r * (0.75 + 0.45 * Math.sin(t * PI)), radial: 8, segs: 16, ref: v3(0, 0, 1) }), c, { mat: 'gold' });
    add(blob(r * 1.6, r * 1.9, r * 1.4, 10, 8), shadeHex(c, 0.1), { pos: [0, y, 0], mat: 'gold' });
    if (gem !== undefined) glow(G.oct(r * 1.1), gem, { pos: [0, y, r * 1.35], scl: [0.85, 1.2, 0.45] });
  };

  switch (w.type) {
    // ------------------------------------------------------------------ straight blades
    case 'sword': case 'greatsword': case 'dagger': {
      const big = w.type === 'greatsword', dag = w.type === 'dagger';
      const L = (big ? 1.15 : dag ? 0.36 : 0.82) * S;
      const W = (big ? 0.075 : dag ? 0.038 : 0.052) * S;
      const gl0 = 0.05 * S;
      grip(-(big ? 0.2 : 0.1) * S, gl0, (big ? 0.024 : 0.02) * S, acc, metalAcc, gl);
      guard(gl0 + 0.01 * S, (big ? 0.17 : dag ? 0.07 : 0.12) * S, 0.017 * S, mixHex(metalAcc, 0xe8c46a, 0.5), gl);
      const bl = blade(L, (t) => {
        const taper = t < 0.82 ? 1 - t * 0.18 : (1 - 0.82 * 0.18) * (1 - (t - 0.82) / 0.18);
        const hw = W * Math.max(0.02, taper) * (t < 0.06 && big ? 0.86 : 1);
        return [-hw, hw];
      }, { thick: (big ? 0.03 : 0.022) * S, fuller: big || !dag ? 1 : 0, segs: 12, body: col, edge: mixHex(col, 0xffffff, 0.55), fullerCol: shadeHex(col, -0.25) });
      add(bl, null, { pos: [0, gl0 + 0.025 * S, 0], mat: 'steel' });
      if (gl !== undefined) {
        // runes along the fuller
        for (let i = 0; i < (big ? 6 : 4); i++) glow(G.box(W * 0.28, 0.035 * S, 0.026 * S, 0), gl, { pos: [0, gl0 + (0.14 + i * 0.12) * S * (big ? 1.2 : 1), 0], rot: [0, 0, i % 2 ? 0.5 : -0.5] });
      }
      return { reach: L + gl0 + 0.03 * S };
    }
    case 'katana': {
      const L = 0.86 * S;
      grip(-0.2 * S, 0.06 * S, 0.018 * S, acc, 0xd8b060);
      // diamond-wrapped tsuka over ray skin
      add(G.cyl(0.075 * S, 0.075 * S, 0.014 * S, 16), 0x3a3030, { pos: [0, 0.07 * S, 0], mat: 'darkmetal' }); // tsuba
      add(G.torus(0.068 * S, 0.006 * S, 4, 18), 0xd8b060, { pos: [0, 0.07 * S, 0], rot: [PI / 2, 0, 0], mat: 'gold' });
      add(G.cyl(0.022 * S, 0.024 * S, 0.03 * S, 8), 0xe8c46a, { pos: [0, 0.092 * S, 0], mat: 'gold' }); // habaki
      const sori = 0.07 * S;
      const bl = blade(L, (t) => {
        const tip = t > 0.9 ? 1 - (t - 0.9) / 0.1 : 1;
        const hw = 0.024 * S * (1 - t * 0.2);
        return [-hw * Math.max(0.05, tip * tip), hw * Math.max(0.05, tip)];
      }, { thick: 0.016 * S, spine: false, segs: 16, body: col, edge: gl !== undefined ? mixHex(col, gl, 0.25) : 0xffffff, fullerCol: col });
      bendX(bl, (y) => -sori * Math.pow(y / L, 2));
      add(bl, null, { pos: [0, 0.105 * S, 0], mat: 'steel' });
      if (gl !== undefined) {
        // hamon glow along the cutting edge + falling sakura petals frozen on the blade
        const pts: V3[] = [];
        for (let i = 0; i <= 10; i++) { const t = i / 10 * 0.9; pts.push(v3(-0.022 * S * (1 - t * 0.2) - sori * t * t, 0.105 * S + t * L, 0)); }
        glow(tube(pts, { r: 0.0035 * S, radial: 4, segs: 20 }), gl);
        for (let i = 0; i < 3; i++) {
          const p = leaf(0.03 * S, 0.022 * S, { nu: 2, nv: 3, paint: () => mixHex(gl, 0xffffff, 0.4) });
          orient(p, v3(-0.05 * S - i * 0.02 * S, (0.3 + i * 0.22) * S, 0.02 * S), v3(Math.sin(i * 2.1), Math.cos(i * 2.1), 0.3), v3(0, 0, 1));
          glow(p, gl);
        }
      }
      return { reach: L + 0.1 * S };
    }
    case 'cutlass': {
      const L = 0.62 * S;
      grip(-0.12 * S, 0.04 * S, 0.018 * S, acc, metalAcc);
      add(G.torus(0.075 * S, 0.01 * S, 5, 14, PI), metalAcc, { pos: [0, -0.02 * S, 0.0], rot: [0, PI / 2, 0], mat: 'gold' });
      const bl = blade(L, (t) => {
        const hw = 0.035 * S * (1 + t * 0.5) * (t > 0.85 ? (1 - t) / 0.15 : 1);
        return [-hw * 0.6, hw];
      }, { thick: 0.016 * S, segs: 10, body: col, edge: 0xffffff, spine: false });
      bendX(bl, (y) => 0.08 * S * Math.pow(y / L, 2));
      add(bl, null, { pos: [0, 0.05 * S, 0], mat: 'steel' });
      if (gl !== undefined) aura(G.box(0.03 * S, L * 0.7, 0.03 * S), gl, { pos: [0.02 * S, L * 0.5, 0] });
      return { reach: L + 0.06 * S };
    }
    case 'riftblade': {
      // Kaito's fractured blade: shards held apart by rift light
      const L = 0.98 * S;
      grip(-0.12 * S, 0.06 * S, 0.021 * S, acc, 0x2d3150);
      // angular guard with a rift-core gem
      const gpts: Array<[number, number]> = [[-0.13, 0.0], [-0.05, 0.03], [0, -0.02], [0.05, 0.03], [0.13, 0.0], [0.06, 0.05], [0, 0.04], [-0.06, 0.05]];
      add(G.shape(gpts.map(([x, y]) => [x * S, y * S]), 0.035 * S, 0.006 * S, 2), shadeHex(acc, 0.25), { pos: [0, 0.06 * S, 0], mat: 'darkmetal' });
      const core = gl ?? 0xff58d2;
      glow(G.oct(0.034 * S), core, { pos: [0, 0.085 * S, 0.02 * S], scl: [1.3, 0.9, 0.7] });
      const segs = [[0.0, 0.3], [0.33, 0.55], [0.58, 0.8], [0.83, 1.0]];
      const prof = (t: number): [number, number] => {
        const base = 0.06 * S * (1 - t * 0.35);
        const jag = (t > 0.25 && t < 0.4) ? 0.012 * S : 0;
        const tip = t > 0.8 ? (1 - t) / 0.2 : 1;
        return [-base * 0.85 * Math.max(0.03, tip) - jag, base * Math.max(0.03, tip * tip)];
      };
      segs.forEach(([a, b], i) => {
        const len = (b - a) * L;
        const g = blade(len, (t) => prof(a + t * (b - a)), { thick: 0.026 * S, fuller: 1, segs: 5, body: col, edge: mixHex(col, 0xbff6ff, 0.6), fullerCol: mixHex(col, core, 0.25) });
        const off = (i % 2 ? 1 : -1) * 0.012 * S * i;
        add(g, null, { pos: [off, 0.11 * S + a * L + i * 0.03 * S, 0], rot: [0, 0, (i % 2 ? -1 : 1) * 0.04 * i], mat: 'steel' });
        // rift light bridging the gap
        if (i > 0) {
          glow(G.oct(0.022 * S), i % 2 ? core : 0x7ff3ff, { pos: [off * 0.5, 0.11 * S + a * L + i * 0.03 * S - 0.016 * S, 0], scl: [1.6, 0.4, 0.6] });
        }
      });
      // a glowing seam down the fuller
      glow(G.box(0.008 * S, L * 0.86, 0.03 * S, 0), core, { pos: [0, 0.11 * S + L * 0.47, 0] });
      return { reach: L + 0.2 * S };
    }
    // ------------------------------------------------------------------ heavy
    case 'axe': {
      const H = 1.12 * S;
      add(tube([v3(0, -0.34 * S, 0), v3(0, H, 0)], { r: (t) => 0.028 * S * (1.1 - 0.15 * t), radial: 8, segs: 12, linear: true, paint: (t) => (t > 0.08 && t < 0.3 && Math.sin(t * 140) > 0 ? shadeHex(acc, -0.4) : acc) }), null, { mat: 'wood' });
      add(blob(0.045 * S, 0.05 * S, 0.045 * S, 10, 8), shadeHex(col, -0.1), { pos: [0, -0.37 * S, 0], mat: 'darkmetal' });
      const hy = H - 0.26 * S;
      // crescent bit (both sides, the front one larger) with a molten edge
      const bit = (sz: number, sx: number) => {
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= 10; i++) { const a = -0.95 + (i / 10) * 1.9; pts.push([0.08 + Math.cos(a) * 0.36 * sz - 0.08 * sz, Math.sin(a) * 0.32 * sz]); }
        pts.push([0.04, 0.09 * sz], [0.0, 0.07], [0.0, -0.07], [0.04, -0.09 * sz]);
        const g = G.shape(pts.map(([x, y]) => [x * S, y * S]), 0.03 * S, 0.014 * S, 3);
        if (sx < 0) g.rotateY(PI);
        const reachX = (0.36 * sz - 0.02) * S;
        // forged look: dark core, bright honed edge band, darker spine
        add(g, null, { pos: [0, hy, 0], mat: 'steel', paint: (p) => {
          const t = Math.abs(p.x) / reachX;
          return t > 0.8 ? shadeHex(col, 0.55) : t > 0.72 ? shadeHex(col, 0.15) : t < 0.25 ? shadeHex(col, -0.35) : shadeHex(col, -0.12);
        } });
      };
      bit(0.88, -1);
      bit(0.55, 1);
      add(G.cyl(0.05 * S, 0.05 * S, 0.16 * S, 10), shadeHex(acc, 0.25), { pos: [0, hy, 0], mat: 'darkmetal' });
      add(G.cone(0.035 * S, 0.2 * S, 6), shadeHex(col, 0.15), { pos: [0, hy + 0.17 * S, 0], mat: 'darkmetal' });
      // molten edge
      if (gl !== undefined) for (const sz of [0.88, 0.55]) {
        const sx = sz > 0.7 ? -1 : 1;
        const pts: V3[] = [];
        for (let i = 0; i <= 12; i++) { const a = -0.92 + (i / 12) * 1.84; pts.push(v3(sx * (0.08 + Math.cos(a) * 0.36 * sz - 0.08 * sz + 0.012) * S, hy + Math.sin(a) * 0.32 * sz * S, 0)); }
        glow(tube(pts, { r: () => [0.01 * S, 0.024 * S], radial: 4, segs: 18, ref: v3(0, 0, 1) }), gl);
      }
      return { reach: H };
    }
    case 'hammer': {
      const H = 1.05 * S;
      add(tube([v3(0, -0.3 * S, 0), v3(0, H, 0)], { r: 0.028 * S, radial: 8, segs: 10, linear: true, paint: (t) => (t < 0.25 && Math.sin(t * 150) > 0 ? shadeHex(acc, -0.4) : acc) }), null, { mat: 'wood' });
      const hy = H - 0.18 * S;
      if (w.variant === 'totem') {
        // carved totem maul: stone drum with a snarling face and glowing runes
        const head = sphere(16, 10, (d, o) => {
          const r = 0.2 * S * (1 + 0.06 * Math.round(Math.sin(Math.atan2(d.x, d.z) * 4)));
          o.set(d.x * r, d.y * 0.24 * S * (Math.abs(d.y) > 0.75 ? 0.95 : 1), d.z * r);
        }, { paint: (d) => (Math.abs(d.y) > 0.6 ? shadeHex(col, -0.25) : col) });
        add(head, null, { pos: [0, hy, 0], rot: [0, 0, PI / 2], mat: 'stone' });
        for (const sx of [-1, 1]) add(G.cyl(0.215 * S, 0.215 * S, 0.035 * S, 16), shadeHex(acc, -0.1), { pos: [sx * 0.15 * S, hy, 0], rot: [0, 0, PI / 2], mat: 'wood' });
        if (gl !== undefined) {
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * PI * 2;
            glow(G.box(0.02 * S, 0.012 * S, 0.06 * S, 0), gl, { pos: [(i % 2 ? 0.05 : -0.05) * S, hy + Math.cos(a) * 0.205 * S, Math.sin(a) * 0.205 * S], rot: [a, 0, 0] });
          }
          for (const sx of [-1, 1]) glow(G.sphere(0.022 * S, 6, 4), gl, { pos: [sx * 0.06 * S, hy + 0.05 * S, 0.2 * S] });
        }
        // carved fangs
        for (let i = -2; i <= 2; i++) add(G.cone(0.014 * S, 0.05 * S, 4), 0xf2ead2, { pos: [i * 0.03 * S, hy - 0.05 * S, 0.205 * S], rot: [PI, 0, 0], mat: 'bone' });
      } else {
        add(G.box(0.4 * S, 0.24 * S, 0.24 * S, 0.18), col, { pos: [0, hy, 0], mat: 'steel' });
        for (const sx of [-1, 1]) add(G.box(0.06 * S, 0.28 * S, 0.28 * S, 0.2), shadeHex(acc, 0.1), { pos: [sx * 0.14 * S, hy, 0], mat: 'darkmetal' });
        if (gl !== undefined) glow(G.box(0.1 * S, 0.1 * S, 0.25 * S, 0.2), gl, { pos: [0, hy, 0] });
      }
      add(G.cone(0.04 * S, 0.14 * S, 6), shadeHex(col, 0.1), { pos: [0, hy + 0.28 * S, 0], mat: 'steel' });
      return { reach: H };
    }
    case 'club': {
      add(tube([v3(0, -0.12 * S, 0), v3(0.01, 0.3 * S, 0), v3(0, 0.66 * S, 0.01)], { r: (t) => (0.03 + 0.07 * t * t) * S, radial: 9, segs: 10, paint: (t, a) => (Math.sin(a * 5 + t * 20) > 0.7 ? shadeHex(acc, -0.25) : acc) }), null, { mat: 'wood' });
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4;
        const y = (0.38 + (i % 3) * 0.1) * S;
        const r = (0.03 + 0.07 * Math.pow(y / (0.66 * S), 2)) * S;
        const p = v3(Math.cos(a) * r, y, Math.sin(a) * r);
        add(orient(G.cone(0.018 * S, 0.07 * S, 5), p, v3(Math.cos(a), 0.2, Math.sin(a)), v3(0, 1, 0)), col, { mat: 'darkmetal' });
      }
      return { reach: 0.7 * S };
    }
    // ------------------------------------------------------------------ polearms
    case 'spear': case 'lance': case 'halberd': {
      if (w.type === 'lance') {
        const Lh = 1.45 * S;
        add(tube([v3(0, -0.35 * S, 0), v3(0, 0.1 * S, 0)], { r: 0.03 * S, radial: 8, segs: 4, linear: true, paint: (t) => (Math.sin(t * 60) > 0 ? acc : shadeHex(acc, -0.3)) }), null, { mat: 'leather' });
        // vamplate
        add(G.lathe([[0.03, 0], [0.16, 0.02], [0.17, 0.05], [0.05, 0.16], [0.03, 0.18]].map(([x, y]) => [x * S, y * S] as [number, number]), 18), shadeHex(col, -0.15), { pos: [0, 0.08 * S, 0], mat: 'steel' });
        add(G.torus(0.165 * S, 0.008 * S, 4, 20), mixHex(acc, 0xe8c46a, 0.6), { pos: [0, 0.115 * S, 0], rot: [PI / 2, 0, 0], mat: 'gold' });
        // fluted lance cone
        add(tube([v3(0, 0.24 * S, 0), v3(0, 0.24 * S + Lh, 0)], { r: (t) => 0.075 * S * (1 - t) + 0.003, radial: 12, segs: 10, linear: true, paint: (_t, a) => (Math.sin(a * 6) > 0.6 ? shadeHex(col, -0.2) : col) }), null, { mat: 'steel' });
        if (gl !== undefined) {
          // a lightning spiral winding up the lance
          const pts: V3[] = [];
          for (let i = 0; i <= 24; i++) { const t = i / 24; const r = 0.08 * S * (1 - t) + 0.01; const a = t * PI * 7; pts.push(v3(Math.cos(a) * r, 0.26 * S + t * Lh * 0.92, Math.sin(a) * r)); }
          glow(tube(pts, { r: 0.006 * S, radial: 4, segs: 60 }), gl);
          // storm fins
          for (const sx of [-1, 1]) {
            const f = leaf(0.24 * S, 0.06 * S, { nu: 2, nv: 4, paint: (_u, v) => mixHex(acc, gl, v) });
            orient(f, v3(sx * 0.05 * S, 0.22 * S, 0), v3(sx * 0.6, 0.5, -0.1), v3(0, 0, 1));
            add(f, null, { mat: 'steel' });
          }
        }
        return { reach: 0.24 * S + Lh };
      }
      const L = 1.75 * S;
      add(tube([v3(0, -0.45 * S, 0), v3(0, L * 0.78, 0)], { r: (t) => 0.024 * S * (1.1 - 0.15 * t), radial: 8, segs: 10, linear: true, paint: (t) => (t > 0.3 && t < 0.4 && Math.sin(t * 200) > 0 ? shadeHex(acc, 0.3) : acc) }), null, { mat: 'wood' });
      const top = L * 0.78;
      add(G.cyl(0.032 * S, 0.026 * S, 0.08 * S, 10), metalAcc, { pos: [0, top, 0], mat: 'steel' });
      const head = blade(0.36 * S, (t) => { const hw = 0.06 * S * Math.sin(Math.min(1, t * 1.5 + 0.12) * PI * 0.62) * (1 - Math.pow(t, 2.2)); return [-hw - 0.004, hw + 0.004]; }, { thick: 0.024 * S, fuller: 1, segs: 10, body: col, edge: 0xffffff, fullerCol: shadeHex(col, -0.2) });
      add(head, null, { pos: [0, top + 0.03 * S, 0], mat: 'steel' });
      if (w.type === 'halberd') {
        add(G.shape([[0, -0.1], [0.24, -0.2], [0.3, -0.05], [0.27, 0.12], [0, 0.08]].map(([x, y]) => [x * S, y * S] as [number, number]), 0.025 * S, 0.008 * S, 3), col, { pos: [0.02 * S, top - 0.04 * S, 0], mat: 'steel' });
        add(G.cone(0.02 * S, 0.14 * S, 5), col, { pos: [-0.09 * S, top - 0.02 * S, 0], rot: [0, 0, PI / 2], mat: 'steel' });
      }
      // horse-hair tassel
      const tc = gl ?? 0xc02030;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * PI * 2;
        add(tube([v3(Math.cos(a) * 0.02 * S, top - 0.02 * S, Math.sin(a) * 0.02 * S), v3(Math.cos(a) * 0.05 * S, top - 0.1 * S, Math.sin(a) * 0.05 * S), v3(Math.cos(a) * 0.06 * S, top - 0.2 * S, Math.sin(a) * 0.06 * S)], { r: (t) => 0.014 * S * (1 - t * 0.7), radial: 5, segs: 5 }), tc, { mat: 'fur' });
      }
      if (gl !== undefined) glow(G.box(0.012 * S, 0.22 * S, 0.028 * S, 0), gl, { pos: [0, top + 0.17 * S, 0] });
      return { reach: top + 0.4 * S };
    }
    // ------------------------------------------------------------------ casters
    case 'staff': {
      const L = 1.45 * S;
      const v = w.variant ?? 'default';
      const crooked = v === 'star' || v === 'totem' || v === 'moon';
      const shaft: V3[] = crooked
        ? [v3(0, -0.4 * S, 0), v3(0.02 * S, 0.2 * S, 0), v3(-0.015 * S, 0.6 * S, 0.01 * S), v3(0.01 * S, L * 0.75, 0)]
        : [v3(0, -0.4 * S, 0), v3(0, L * 0.75, 0)];
      const top = L * 0.75;
      add(tube(shaft, { r: (t) => 0.024 * S * (1.15 - 0.2 * t), radial: 8, segs: 14, linear: !crooked, paint: (t) => (crooked && Math.sin(t * 50) > 0.85 ? shadeHex(acc, -0.3) : acc) }), null, { mat: crooked ? 'wood' : 'gold' });
      add(G.cyl(0.034 * S, 0.034 * S, 0.06 * S, 10), mixHex(col, 0xe8c46a, 0.5), { pos: [0, 0.25 * S, 0], mat: 'gold' });
      add(G.cyl(0.036 * S, 0.03 * S, 0.07 * S, 10), mixHex(col, 0xe8c46a, 0.5), { pos: [0, top, 0], mat: 'gold' });
      const g0 = gl ?? col;
      const cy = top + 0.2 * S;
      if (v === 'star') {
        // five-point star frame around a floating core
        const pts: Array<[number, number]> = [];
        for (let i = 0; i < 10; i++) { const a = PI / 2 + (i / 10) * PI * 2; const r = (i % 2 ? 0.07 : 0.17) * S; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
        add(G.shape(pts, 0.025 * S, 0.008 * S, 1), col, { pos: [0, cy, 0], mat: 'gold' });
        glow(G.ico(0.055 * S, 1), g0, { pos: [0, cy, 0.03 * S] });
        aura(G.sphere(0.14 * S, 10, 8), g0, { pos: [0, cy, 0] });
        for (let i = 0; i < 3; i++) glow(G.oct(0.018 * S), 0xfff2b0, { pos: [Math.cos(i * 2.1) * 0.22 * S, cy + Math.sin(i * 2.1) * 0.2 * S, 0], scl: [0.5, 1.5, 0.5] });
        // ribbons
        for (const sx of [-1, 1]) add(tube([v3(0, top, 0.02 * S), v3(sx * 0.06 * S, top - 0.12 * S, 0.03 * S), v3(sx * 0.04 * S, top - 0.3 * S, 0.0)], { r: () => [0.016 * S, 0.003], radial: 4, segs: 8, ref: v3(0, 0, 1) }), w.accent ?? 0xb070ff, { mat: 'silk' });
      } else if (v === 'sun') {
        add(G.torus(0.13 * S, 0.014 * S, 6, 28), col, { pos: [0, cy, 0], mat: 'gold' });
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * PI * 2;
          const L2 = (i % 2 ? 0.07 : 0.12) * S;
          add(orient(G.cone(0.016 * S, L2, 4), v3(Math.cos(a) * (0.14 * S + L2 / 2), cy + Math.sin(a) * (0.14 * S + L2 / 2), 0), v3(Math.cos(a), Math.sin(a), 0), v3(0, 0, 1)), col, { mat: 'gold' });
        }
        glow(G.ico(0.075 * S, 1), g0, { pos: [0, cy, 0] });
        aura(G.sphere(0.2 * S, 10, 8), g0, { pos: [0, cy, 0] });
      } else if (v === 'moon') {
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= 14; i++) { const a = -PI * 0.8 + (i / 14) * PI * 1.6; pts.push([Math.cos(a) * 0.16 * S, Math.sin(a) * 0.16 * S]); }
        for (let i = 1; i < 14; i++) { const a = PI * 0.73 - (i / 14) * PI * 1.46; pts.push([(-0.047 + Math.cos(a) * 0.125) * S, Math.sin(a) * 0.125 * S]); }
        add(G.shape(pts, 0.025 * S, 0.008 * S, 2), col, { pos: [0, cy + 0.03 * S, 0], rot: [0, 0, PI / 2], mat: 'lacquer' });
        glow(G.ico(0.05 * S, 1), g0, { pos: [0, cy + 0.03 * S, 0] });
        aura(G.sphere(0.13 * S, 10, 8), g0, { pos: [0, cy + 0.03 * S, 0] });
      } else if (v === 'crozier') {
        const pts: V3[] = [];
        for (let i = 0; i <= 14; i++) { const t = i / 14; const a = t * PI * 1.6; const r = 0.13 * S * (1 - t * 0.45); pts.push(v3(-Math.sin(a) * r, top + 0.02 * S + (1 - Math.cos(a)) * r * 0.9 + t * 0.06 * S, 0)); }
        add(tube(pts, { r: (t) => 0.022 * S * (1 - t * 0.5), radial: 8, segs: 24 }), col, { mat: 'gold' });
        const e = pts[pts.length - 1];
        glow(G.ico(0.04 * S, 1), g0, { pos: [e.x, e.y - 0.07 * S, 0] });
        aura(G.sphere(0.1 * S, 8, 6), g0, { pos: [e.x, e.y - 0.07 * S, 0] });
      } else {
        // cradle of prongs around a glowing core
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * PI * 2;
          add(tube([v3(0, top, 0), v3(Math.cos(a) * 0.09 * S, top + 0.12 * S, Math.sin(a) * 0.09 * S), v3(Math.cos(a) * 0.05 * S, top + 0.27 * S, Math.sin(a) * 0.05 * S)], { r: (t) => 0.016 * S * (1 - t * 0.6), radial: 6, segs: 8 }), col, { mat: 'gold' });
        }
        glow(G.ico(0.07 * S, 1), g0, { pos: [0, cy, 0] });
        aura(G.sphere(0.15 * S, 10, 8), g0, { pos: [0, cy, 0] });
        aura(G.torus(0.15 * S, 0.008 * S, 4, 20), g0, { pos: [0, cy, 0], rot: [PI / 2, 0, 0] });
      }
      return { reach: cy + 0.1 * S };
    }
    case 'scythe': {
      const L = 1.7 * S;
      const top = L * 0.78;
      add(tube([v3(0, -0.45 * S, 0), v3(0.03 * S, 0.3 * S, 0), v3(-0.02 * S, 0.8 * S, 0), v3(0, top, 0)], { r: (t) => 0.024 * S * (1.1 - 0.15 * t), radial: 8, segs: 14, paint: (t) => (Math.sin(t * 40) > 0.8 ? shadeHex(acc, -0.3) : acc) }), null, { mat: 'wood' });
      // skull clasp at the blade joint
      add(blob(0.05 * S, 0.055 * S, 0.05 * S, 10, 8), 0xe9e2cc, { pos: [0, top - 0.02 * S, 0.02 * S], mat: 'bone' });
      if (gl !== undefined) for (const sx of [-1, 1]) glow(G.sphere(0.01 * S, 6, 4), gl, { pos: [sx * 0.018 * S, top - 0.01 * S, 0.065 * S] });
      // long curved blade sweeping forward (+z) and down
      const bl = blade(0.78 * S, (t) => { const hw = 0.07 * S * Math.pow(1 - t, 0.8) * (t < 0.05 ? 0.8 : 1); return [-hw * 0.2, hw]; }, { thick: 0.02 * S, segs: 16, body: col, edge: gl !== undefined ? mixHex(col, gl, 0.6) : 0xd0d8e0, spine: true });
      bendX(bl, (y) => -0.3 * S * Math.pow(y / (0.78 * S), 2));
      bl.rotateZ(-PI / 2 - 0.15);
      bl.rotateY(PI / 2);
      add(bl, null, { pos: [0, top + 0.02 * S, 0.0], mat: 'darkmetal' });
      if (gl !== undefined) {
        const pts: V3[] = [];
        for (let i = 0; i <= 12; i++) {
          const t = i / 12;
          const y = t * 0.78 * S;
          const x = 0.07 * S * Math.pow(1 - t, 0.8) - 0.3 * S * Math.pow(t, 2);
          // apply the same rotations: rotZ(-PI/2-0.15) then rotY(PI/2)
          const p = v3(x, y, 0).applyAxisAngle(v3(0, 0, 1), -PI / 2 - 0.15).applyAxisAngle(v3(0, 1, 0), PI / 2);
          pts.push(p.add(v3(0, top + 0.02 * S, 0)));
        }
        glow(tube(pts, { r: (t) => 0.006 * S * (1 - t * 0.6), radial: 4, segs: 24 }), gl);
      }
      // tattered cloth strip
      add(tube([v3(0, top - 0.06 * S, 0.02 * S), v3(0.04 * S, top - 0.2 * S, 0.0), v3(0.02 * S, top - 0.38 * S, -0.02 * S)], { r: (t) => [0.028 * S * (1 - t * 0.4), 0.003], radial: 4, segs: 8, ref: v3(0, 0, 1) }), 0x4a4458, { mat: 'cloth' });
      return { reach: top + 0.25 * S };
    }
    case 'bow': {
      const H = 0.72 * S;
      const crescent = w.variant === 'moon' || w.variant === 'crescent';
      const limb = (sy: number) => {
        const pts = [v3(0, sy * 0.06 * S, 0), v3(0, sy * H * 0.45, -0.1 * S), v3(0, sy * H * 0.85, -0.26 * S), v3(0, sy * H, crescent ? -0.2 * S : -0.3 * S)];
        add(tube(pts, { r: (t) => [0.022 * S * (1 - t * 0.6), 0.03 * S * (1 - t * 0.5)], radial: 7, segs: 12, ref: v3(0, 0, 1), paint: (t) => mixHex(col, shadeHex(col, 0.35), t) }), null, { mat: crescent ? 'steel' : 'wood' });
        if (crescent) {
          // crescent blade fin on the back of the limb
          const pts2: V3[] = [];
          for (let i = 0; i <= 8; i++) { const t = i / 8; pts2.push(v3(0, sy * (0.1 + t * 0.8) * H, -0.1 * S * Math.sin(t * PI * 0.9) + 0.05 * S * Math.sin(t * PI))); }
          add(tube(pts2, { r: (t) => [0.004 * S, 0.03 * S * Math.sin(t * PI) + 0.002], radial: 4, segs: 12, ref: v3(0, 0, 1) }), shadeHex(col, 0.2), { mat: 'steel' });
        }
        return pts[3];
      };
      const tTop = limb(1), tBot = limb(-1);
      add(tube([v3(0, -0.08 * S, 0.005), v3(0, 0.08 * S, 0.005)], { r: 0.03 * S, radial: 8, segs: 4, linear: true, paint: (t) => (Math.sin(t * 50) > 0 ? acc : shadeHex(acc, -0.3)) }), null, { mat: 'leather' });
      const strCol = gl ?? 0xeeeeee;
      const str = tube([tTop, tTop.clone().lerp(tBot, 0.5), tBot], { r: 0.003 * S, radial: 3, segs: 4, linear: true });
      if (gl !== undefined) glow(str, strCol); else add(str, strCol, { mat: 'cloth' });
      if (gl !== undefined) {
        glow(G.oct(0.03 * S), gl, { pos: [0, 0, 0.04 * S], scl: [0.7, 1.4, 0.7] });
        for (const t of [tTop, tBot]) glow(G.sphere(0.014 * S, 6, 4), gl, { pos: [t.x, t.y, t.z] });
      }
      return { reach: 0.6 * S };
    }
    case 'shield': {
      const lion = w.variant === 'lion';
      const kite: Array<[number, number]> = [[-0.27, 0.3], [0, 0.34], [0.27, 0.3], [0.28, 0.02], [0.18, -0.26], [0, -0.46], [-0.18, -0.26], [-0.28, 0.02]];
      const sh = G.shape(kite.map(([x, y]) => [x * S, y * S] as [number, number]), 0.05 * S, 0.018 * S, 6);
      // gentle convex curve
      const p = sh.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - Math.pow(p.getX(i) / (0.3 * S), 2) * 0.05 * S);
      sh.computeVertexNormals();
      add(sh, col, { mat: 'paint' });
      // metal rim
      const rim = kite.map(([x, y]) => v3(x * 1.02 * S, y * 1.02 * S, 0.028 * S - Math.pow(x / 0.3, 2) * 0.05 * S));
      add(tube([...rim, rim[0], rim[1]], { r: 0.016 * S, radial: 6, segs: 40 }), metalAcc, { mat: 'gold' });
      if (lion) {
        // gilded lion head in relief with a radiating mane
        const lc = metalAcc;
        add(sphere(14, 10, (d, o) => {
          const muzzle = Math.exp(-Math.pow((d.y + 0.35) / 0.35, 2)) * Math.max(0, d.z) * 0.6;
          o.set(d.x * 0.085 * S, d.y * 0.095 * S, d.z * 0.04 * S + muzzle * 0.05 * S);
        }, { paint: (d) => (d.z > 0.7 && d.y < -0.3 ? shadeHex(lc, -0.35) : lc) }), null, { pos: [0, 0.03 * S, 0.035 * S], mat: 'gold' });
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * PI * 2;
          const p0 = v3(Math.cos(a) * 0.075 * S, 0.03 * S + Math.sin(a) * 0.085 * S, 0.035 * S);
          const p1 = v3(Math.cos(a + 0.2) * 0.16 * S, 0.03 * S + Math.sin(a + 0.2) * 0.17 * S, 0.03 * S);
          add(tube([p0, p0.clone().lerp(p1, 0.5).add(v3(0, 0, 0.012 * S)), p1], { r: (t) => [0.03 * S * (1 - t * 0.8), 0.012 * S * (1 - t * 0.6)], radial: 5, segs: 6, ref: v3(0, 0, 1) }), mixHex(lc, 0xb07a2a, 0.3), { mat: 'gold' });
        }
        for (const sx of [-1, 1]) glow(G.sphere(0.008 * S, 6, 4), gl ?? 0x9ad8ff, { pos: [sx * 0.03 * S, 0.05 * S, 0.074 * S] });
      } else {
        add(blob(0.08 * S, 0.08 * S, 0.04 * S, 12, 8), metalAcc, { pos: [0, 0.04 * S, 0.03 * S], mat: 'gold' });
        add(G.box(0.05 * S, 0.62 * S, 0.02 * S, 0.3), metalAcc, { pos: [0, -0.06 * S, 0.035 * S], mat: 'gold' });
        add(G.box(0.48 * S, 0.05 * S, 0.02 * S, 0.3), metalAcc, { pos: [0, 0.15 * S, 0.035 * S], mat: 'gold' });
        if (gl !== undefined) glow(G.oct(0.03 * S), gl, { pos: [0, 0.04 * S, 0.075 * S], scl: [1, 1.3, 0.5] });
      }
      // studs
      for (let i = 0; i < kite.length; i++) {
        const [x, y] = kite[i];
        add(G.sphere(0.011 * S, 6, 4), metalAcc, { pos: [x * 0.88 * S, y * 0.88 * S, 0.035 * S - Math.pow(x / 0.3, 2) * 0.05 * S], mat: 'gold' });
      }
      return { reach: 0.4 * S };
    }
    case 'tome': {
      const open = w.variant === 'open';
      const pageCol = 0xf2ead8;
      if (open) {
        for (const sx of [-1, 1]) {
          add(G.box(0.17 * S, 0.24 * S, 0.012 * S, 0.2), col, { pos: [sx * 0.085 * S, 0.12 * S, 0], rot: [0.0, -sx * 0.25, 0], mat: 'leather' });
          add(G.box(0.16 * S, 0.22 * S, 0.02 * S, 0.1), pageCol, { pos: [sx * 0.08 * S, 0.12 * S, 0.014 * S], rot: [0, -sx * 0.22, 0], mat: 'paper' });
          if (gl !== undefined) for (let i = 0; i < 4; i++) glow(G.box(0.1 * S, 0.008 * S, 0.004, 0), gl, { pos: [sx * 0.08 * S, (0.06 + i * 0.04) * S, 0.026 * S + sx * 0.0], rot: [0, -sx * 0.22, 0] });
        }
        if (gl !== undefined) {
          aura(G.sphere(0.16 * S, 10, 8), gl, { pos: [0, 0.18 * S, 0.06 * S] });
          for (let i = 0; i < 3; i++) glow(G.oct(0.016 * S), gl, { pos: [(i - 1) * 0.06 * S, (0.3 + (i % 2) * 0.06) * S, 0.05 * S], scl: [0.6, 1.2, 0.6] });
        }
        return { reach: 0.3 * S };
      }
      add(G.box(0.28 * S, 0.36 * S, 0.09 * S, 0.12), col, { pos: [0, 0.1 * S, 0], mat: 'leather' });
      add(G.box(0.26 * S, 0.33 * S, 0.075 * S, 0.05), pageCol, { pos: [0.015 * S, 0.1 * S, 0], mat: 'paper' });
      add(G.box(0.05 * S, 0.38 * S, 0.1 * S, 0.2), acc, { pos: [-0.13 * S, 0.1 * S, 0], mat: 'leather' });
      for (const sy of [-1, 1]) add(G.box(0.05 * S, 0.05 * S, 0.1 * S, 0.3), 0xd8b060, { pos: [0.13 * S, 0.1 * S + sy * 0.15 * S, 0], mat: 'gold' });
      if (gl !== undefined) glow(G.torus(0.065 * S, 0.01 * S, 4, 16), gl, { pos: [0, 0.1 * S, 0.048 * S] });
      return { reach: 0.3 * S };
    }
    case 'lantern': {
      const c2 = col;
      const flame = gl ?? 0xffe9a0;
      add(G.torus(0.045 * S, 0.01 * S, 5, 12), c2, { pos: [0, 0.02 * S, 0], rot: [0, PI / 2, 0], mat: 'darkmetal' });
      for (let i = 0; i < 3; i++) add(G.torus(0.014 * S, 0.004 * S, 3, 8), c2, { pos: [0, -0.03 * S - i * 0.025 * S, 0], rot: [0, i % 2 ? PI / 2 : 0, 0], mat: 'darkmetal' });
      const y0 = -0.12 * S;
      add(G.lathe([[0.01, 0.0], [0.06, -0.01], [0.09, -0.05], [0.1, -0.07], [0.01, -0.07]].map(([x, y]) => [x * S, y * S] as [number, number]), 6), c2, { pos: [0, y0 + 0.07 * S, 0], mat: 'darkmetal' });
      add(G.lathe([[0.01, 0.0], [0.1, 0.0], [0.11, -0.03], [0.07, -0.06], [0.01, -0.07]].map(([x, y]) => [x * S, y * S] as [number, number]), 6), c2, { pos: [0, y0 - 0.2 * S, 0], mat: 'darkmetal' });
      for (let i = 0; i < 6; i++) add(G.cyl(0.006 * S, 0.006 * S, 0.21 * S, 4), c2, { pos: [Math.cos(i * PI / 3) * 0.09 * S, y0 - 0.1 * S, Math.sin(i * PI / 3) * 0.09 * S], mat: 'darkmetal' });
      glow(blob(0.04 * S, 0.07 * S, 0.04 * S, 8, 8, (d) => 0.3 * Math.max(0, d.y)), flame, { pos: [0, y0 - 0.1 * S, 0] });
      aura(G.sphere(0.13 * S, 10, 8), flame, { pos: [0, y0 - 0.1 * S, 0] });
      aura(G.sphere(0.07 * S, 8, 6), flame, { pos: [0, y0 - 0.1 * S, 0] });
      return { reach: 0.3 * S };
    }
    case 'orb': {
      const gc = gl ?? col;
      glow(G.ico(0.08 * S, 2), col, { pos: [0, 0.13 * S, 0.04 * S] });
      aura(G.sphere(0.15 * S, 12, 10), gc, { pos: [0, 0.13 * S, 0.04 * S] });
      aura(G.torus(0.17 * S, 0.006 * S, 4, 24), gc, { pos: [0, 0.13 * S, 0.04 * S], rot: [1.1, 0, 0.4] });
      aura(G.torus(0.2 * S, 0.005 * S, 4, 24), gc, { pos: [0, 0.13 * S, 0.04 * S], rot: [-0.6, 0.5, 0] });
      return { reach: 0.3 * S };
    }
    case 'claws': {
      for (let i = -1; i <= 1; i++) {
        const bl = blade(0.26 * S, (t) => { const hw = 0.018 * S * (1 - t); return [-hw, hw]; }, { thick: 0.012 * S, segs: 6, body: col, edge: 0xffffff });
        bendX(bl, (y) => -0.05 * S * Math.pow(y / (0.26 * S), 2));
        add(bl, null, { pos: [i * 0.03 * S, 0.06 * S, 0.0], rot: [0, PI / 2, -i * 0.12], mat: 'steel' });
      }
      add(G.box(0.1 * S, 0.06 * S, 0.06 * S, 0.3), acc, { pos: [0, 0.03 * S, 0], mat: 'leather' });
      if (gl !== undefined) aura(G.sphere(0.1 * S, 8, 6), gl, { pos: [0, 0.16 * S, 0] });
      return { reach: 0.34 * S };
    }
    case 'talisman': {
      for (let i = 0; i < 5; i++) {
        const ang = -0.6 + i * 0.3;
        const at: [number, number, number] = [Math.sin(ang) * 0.14 * S, 0.12 * S + Math.cos(ang) * 0.03 * S, -i * 0.004];
        add(G.box(0.07 * S, 0.22 * S, 0.004, 0), col, { pos: at, rot: [0, 0, -ang], mat: 'paper', emit: 0.15 });
        glow(G.box(0.018 * S, 0.13 * S, 0.006, 0), acc, { pos: [at[0], at[1], at[2] + 0.003], rot: [0, 0, -ang] });
      }
      if (gl !== undefined) aura(G.sphere(0.16 * S, 10, 8), gl, { pos: [0, 0.15 * S, 0] });
      return { reach: 0.3 * S };
    }
    case 'none':
      return { reach: 0.2 };
  }
  return { reach: 0.3 };
}
