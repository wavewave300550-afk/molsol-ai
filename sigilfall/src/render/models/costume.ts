/**
 * Costume layer for humanoid miniatures: torso garments (plate cuirass, robes, coats,
 * jerkins, kimono, rags), skirts / tabards / hakama on skirt weights, belts with buckles and
 * pouches, pauldrons, capes on spring chains, wings, tails, ghostly wisps, orbiting props
 * and the signature "extras" that make every hero's silhouette unique.
 */
import * as THREE from 'three';
import { G, hslHex, mixHex, shadeHex, type MatName } from './builder';
import type { Ctx } from './humanoid';
import { blob, leaf, loft, mirrorX, orient, ringAt, sheet, sphere, tube, v3, type Ring, type V3 } from './sculpt';

const PI = Math.PI;
type Weights = Array<[string, number]>;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// ====================================================================== shared helpers
/** body ring at y grown by `off` (root space) */
function ringOff(c: Ctx, y: number, off: number, extra: Partial<Ring> = {}): Ring {
  const r = ringAt(c.rings, y);
  return { ...r, y, rx: r.rx + off, zf: r.zf + off, zb: r.zb + off, ...extra };
}

/** Garment shell over the torso between y0 and y1 (open ends). */
function shell(c: Ctx, y0: number, y1: number, off: number | ((y: number) => number), paint: (p: V3, a: number) => number, mat: MatName, n = 6, radial = 22, bone = 'hips'): void {
  const rs: Ring[] = [];
  for (let i = 0; i <= n; i++) {
    const y = y0 + ((y1 - y0) * i) / n;
    rs.push(ringOff(c, y, typeof off === 'number' ? off : off(y)));
  }
  const geo = loft(rs, { radial, sub: 1, capTop: false, capBottom: false, paint });
  c.rb.add(bone, geo, null, { world: true, chain: c.torsoChain, mat });
}

/** Rounded band around the torso at height y (belts, trims, obi). */
function band(c: Ctx, y: number, h: number, off: number, col: number | ((p: V3, a: number) => number), mat: MatName = 'leather', bulge = 0.006, radial = 24): void {
  const rs: Ring[] = [ringOff(c, y - h / 2, off), ringOff(c, y, off + bulge), ringOff(c, y + h / 2, off)];
  const geo = loft(rs, { radial, sub: 1, capTop: false, capBottom: false, paint: typeof col === 'number' ? () => col : col });
  c.rb.add('hips', geo, null, { world: true, chain: c.torsoChain, mat });
}

/** outward-facing point on the torso at (y, angle) */
function onBody(c: Ctx, y: number, a: number, off: number): V3 {
  return c.bodyAt(y, a, off);
}

/** Strap following the torso surface through (y, angle) samples (root space). */
function strap(c: Ctx, path: Array<[number, number]>, off: number, w: number, col: number, mat: MatName = 'leather'): void {
  const pts = path.map(([y, a]) => onBody(c, y, a, off));
  const geo = tube(pts, { r: () => [w, 0.0045], radial: 6, segs: Math.max(10, path.length * 5), ref: (_s, p) => v3(p.x, 0, p.z).normalize(), caps: [true, true] });
  c.rb.add('hips', geo, col, { world: true, chain: c.torsoChain, mat });
}

interface SkirtOpts {
  yTop: number;
  yBot: number;
  off?: number;
  flare: number;
  /** extra depth flare (front/back) relative to flare */
  depth?: number;
  gap?: number; // opening at the front (radians)
  backGap?: number; // slit at the back (radians)
  pleats?: number;
  pleatDepth?: number;
  tatter?: number;
  nu?: number;
  nv?: number;
  thick?: number;
  col: number;
  inner?: number;
  paint?: (u: number, v: number, a: number) => number;
  mat?: MatName;
  /** weight function override */
  weights?: (p: V3) => Weights;
  /** clamp so the skirt clears the legs */
  clearLegs?: boolean;
  kind?: 'body' | 'ghost';
}

/** Flared, pleated, optionally open or tattered skirt sheet hanging from the waist. */
function skirt(c: Ctx, o: SkirtOpts): void {
  const top = ringOff(c, o.yTop, o.off ?? 0.012);
  const gap = o.gap ?? 0;
  const bgap = o.backGap ?? 0;
  const span = PI * 2 - gap - bgap;
  const nu = o.nu ?? 30, nv = o.nv ?? 6;
  const len = o.yTop - o.yBot;
  const lw = c.B.lw;
  const hipX = 0.095 * c.B.hip;
  const pleats = o.pleats ?? 0;
  const pd = o.pleatDepth ?? 0.012;
  const depth = o.depth ?? 0.8;
  const angleOf = (u: number) => {
    if (bgap > 0) {
      // two halves split at the back: u in [0,0.5] = left half, [0.5,1] = right half
      if (u <= 0.5) return PI / 2 - gap / 2 - (u / 0.5) * (span / 2);
      return -PI / 2 - bgap / 2 - ((u - 0.5) / 0.5) * (span / 2);
    }
    return PI / 2 - gap / 2 - u * span;
  };
  const geo = sheet((u, v, out) => {
    const t = 1 - v; // 0 at waist, 1 at hem
    const a = angleOf(u);
    const f = o.flare * Math.pow(t, 0.85);
    const ca = Math.cos(a), sa = Math.sin(a);
    let rx = top.rx + f;
    let zr = (sa >= 0 ? top.zf : top.zb) + f * depth;
    const y = o.yTop - t * len - (o.tatter ? o.tatter * smooth((t - 0.75) / 0.25) * (0.5 + 0.5 * Math.sin(u * 61.0 + Math.sin(u * 23.0) * 2)) * len : 0);
    if (o.clearLegs !== false && y < c.hipY + 0.02) {
      // clear the thighs (which splay a little toward the knee)
      const below = clamp01((c.hipY - y) / (c.thigh + 0.001));
      rx = Math.max(rx, hipX + (0.098 * lw) + 0.016 + below * 0.03);
      zr = Math.max(zr, 0.104 * lw + 0.016);
    }
    const pl = pleats ? pd * t * (0.5 - 0.5 * Math.cos(u * pleats * PI * 2)) : 0;
    out.set((top.cx ?? 0) + ca * (rx + pl), y, (top.cz ?? 0) + sa * (zr + pl));
  }, {
    nu, nv, thick: o.thick ?? 0.007,
    paintOuter: (u, v) => {
      const a = angleOf(u);
      const base = o.paint ? o.paint(u, v, a) : o.col;
      if (!pleats) return base;
      const fold = 0.5 - 0.5 * Math.cos(u * pleats * PI * 2);
      return shadeHex(base, -0.1 * (1 - fold) * (1 - v));
    },
    paintInner: () => o.inner ?? shadeHex(o.col, -0.3),
    walls: [gap > 0 || bgap > 0, gap > 0 || bgap > 0, true, true],
  });
  c.rb.add('hips', geo, null, { world: true, weightFn: o.weights ?? c.skirtWeights, mat: o.mat ?? 'cloth', kind: o.kind ?? 'body' });
}

/** A hanging cloth panel (tabard, loincloth, coat tail) in root space. */
function panel(c: Ctx, o: { x: number; yTop: number; yBot: number; wTop: number; wBot: number; front: boolean; col: number; trim?: number; emblem?: number; tatter?: number; bone?: string; weights?: (p: V3) => Weights; curve?: number; point?: boolean; mat?: MatName }): void {
  const sz = o.front ? 1 : -1;
  const len = o.yTop - o.yBot;
  const geo = sheet((u, v, out) => {
    const t = 1 - v;
    const w = o.wTop + (o.wBot - o.wTop) * t;
    const xx = o.x + (o.front ? (u - 0.5) : (0.5 - u)) * w;
    let y = o.yTop - t * len;
    if (o.point) y += Math.abs(u - 0.5) * 2 * w * 0.45 * smooth((t - 0.6) / 0.4);
    if (o.tatter) y += o.tatter * len * smooth((t - 0.8) / 0.2) * (0.5 + 0.5 * Math.sin(u * 41.0)) ;
    const r = ringAt(c.rings, Math.max(c.rings[0].y, y));
    const zBody = (o.front ? r.zf : r.zb) + 0.02;
    const z = Math.max(zBody, (o.front ? r.zf : r.zb) + 0.02 + t * (o.curve ?? 0.04)) - 0.025 * (2 * (u - 0.5)) * (2 * (u - 0.5)) * (o.curve ? 1 : 0);
    out.set(xx, y, z * sz);
  }, {
    nu: 4, nv: 6, thick: 0.006,
    paintOuter: (u, v) => {
      const t = 1 - v;
      if (o.trim !== undefined && (u < 0.1 || u > 0.9 || t > 0.9)) return o.trim;
      if (o.emblem !== undefined && Math.abs(u - 0.5) < 0.22 && t > 0.2 && t < 0.5) return o.emblem;
      return o.col;
    },
    paintInner: () => shadeHex(o.col, -0.35),
  });
  c.rb.add(o.bone ?? 'hips', geo, null, { world: true, weightFn: o.weights ?? c.skirtWeights, mat: o.mat ?? 'cloth' });
}

/** Tapered lock / fur tuft tube (root or bone space). */
function lock(pts: V3[], w: number, th: number, col: number, tip: number, sharp = 1, radial = 6): THREE.BufferGeometry {
  return tube(pts, {
    r: (t) => { const f = (0.7 + 0.3 * Math.min(1, t * 4)) * Math.pow(Math.max(0, 1 - t), sharp) + 0.004; return [w * 0.5 * f, th * 0.5 * f]; },
    radial, segs: Math.max(5, pts.length * 3), caps: [true, false],
    paint: (t) => mixHex(shadeHex(col, -0.15), tip, Math.pow(t, 1.3) * 0.8),
  });
}

function ensureOrbit(c: Ctx): string {
  if (!c.rb.has('orbit')) c.rb.bone('orbit', 'body', [0, c.torsoY + 0.18 * c.k, 0]);
  return 'orbit';
}

function addSpring(c: Ctx, name: string, parent: string, pos: [number, number, number], stiffness: number, damping: number, weight: number, rot: [number, number, number] = [0, 0, 0]): string {
  if (!c.rb.has(name)) {
    c.rb.bone(name, parent, pos, rot);
    c.springs.push({ bone: name, stiffness, damping, weight });
  }
  return name;
}

// ====================================================================== entry
export function buildCostume(c: Ctx): void {
  const s = c.s;
  const ex = new Set(s.extras ?? []);
  buildGarment(c, ex);
  if (s.belt !== undefined || ['plate', 'leather', 'coat', 'rags', 'bare'].includes(s.torso.style)) buildBelt(c, ex);
  if (s.shoulders) buildShoulders(c);
  if (s.cape) buildCape(c);
  if (s.wings) buildWings(c);
  if (s.tail) buildTail(c);
  if (c.ghost) buildWisp(c);
  if (s.shards !== undefined) buildShards(c, s.shards);
  buildExtras(c, ex);
}

// ====================================================================== garments
function buildGarment(c: Ctx, ex: Set<string>): void {
  const { s, k, hipY: Y0 } = c;
  const T = s.torso;
  const trim = c.trim;
  const accent = T.accent ?? s.accent2 ?? trim;
  const skirtCol = s.legs.skirt;
  switch (T.style) {
    case 'plate': {
      const metal = T.color;
      // cuirass with a central keel, pectoral swell and polished highlight
      shell(c, Y0 + 0.19 * k, Y0 + 0.545 * k, (y) => 0.016 + 0.006 * Math.exp(-Math.pow((y - (Y0 + 0.44 * k)) / (0.07 * k), 2)), (p, a) => {
        const front = Math.sin(a);
        const keel = Math.exp(-Math.pow(Math.cos(a) / 0.07, 2)) * Math.max(0, front);
        if (p.y < Y0 + 0.215 * k) return trim;
        // engraved line under the pectoral plates + a filigree arc at the collar
        const pecLine = Math.abs(p.y - (Y0 + 0.34 * k + Math.abs(p.x) * 0.55));
        if (front > 0.2 && pecLine < 0.007 * k) return shadeHex(trim, -0.1);
        return mixHex(metal, shadeHex(metal, 0.4), keel * 0.7);
      }, 'steel', 12, 30, 'torso');
      band(c, Y0 + 0.2 * k, 0.026 * k, 0.02, trim, 'gold', 0.004);
      band(c, Y0 + 0.545 * k, 0.02 * k, 0.012, trim, 'gold', 0.004);
      // faulds: overlapping lames over the belly / hips
      for (let i = 0; i < 2; i++) {
        const y = Y0 + (0.15 - i * 0.075) * k;
        shell(c, y - 0.045 * k, y + 0.03 * k, 0.02 + i * 0.008, (p) => (p.y < y - 0.04 * k ? trim : shadeHex(metal, -0.05 * i)), 'steel', 2, 24);
      }
      // gorget
      band(c, Y0 + 0.575 * k, 0.04 * k, 0.012, shadeHex(metal, 0.05), 'steel', 0.008);
      if (skirtCol === undefined) {
        // tassets over the thighs
        for (const side of ['R', 'L'] as const) {
          const sx = side === 'R' ? -1 : 1;
          const g = sphere(10, 6, (d, o) => o.set(d.x * 0.085 * c.B.lw, d.y * 0.07 * k, d.z * 0.06 + Math.max(0, d.z) * 0.02), { thetaStart: 0.3, thetaEnd: () => PI * 0.62 });
          c.rb.add(`leg${side}`, g, metal, { pos: [sx * 0.012, -0.03 * k, 0.03], rot: [0.1, 0, sx * 0.08], mat: 'steel' });
          c.rb.add(`leg${side}`, G.torus(0.07 * c.B.lw, 0.006, 4, 16, PI), trim, { pos: [sx * 0.012, -0.075 * k, 0.04], rot: [0.3, 0, PI], mat: 'gold' });
        }
      } else {
        skirt(c, { yTop: Y0 + 0.02 * k, yBot: Y0 - c.thigh * 0.85, flare: 0.05, col: skirtCol, pleats: 10, pleatDepth: 0.01, paint: (_u, v) => (v < 0.12 ? trim : skirtCol), nu: 30 });
      }
      break;
    }
    case 'robe': {
      const col = T.color;
      const hemY = c.ghost ? Y0 - 0.32 * k : c.footH * 0.7;
      // upper robe body: front opening trim + embroidery band
      shell(c, Y0 + 0.08 * k, Y0 + 0.56 * k, 0.008, (p, a) => {
        const fx = Math.abs(Math.cos(a));
        const front = Math.sin(a) > 0;
        if (front && fx < 0.06 + (p.y - Y0) * 0.1) return trim;
        return col;
      }, 'cloth', 6, 22, 'torso');
      skirt(c, {
        yTop: Y0 + 0.1 * k, yBot: hemY, flare: (Y0 - hemY) * 0.3 + 0.04, depth: 0.85, col, pleats: 8, pleatDepth: 0.016, nu: 32, nv: 8,
        tatter: T.style === 'robe' && s.cape?.tattered ? 0.08 : c.ghost ? 0.15 : 0,
        paint: (u, v, a) => {
          if (v < 0.06) return trim;
          if (v < 0.1) return accent;
          const fx = Math.abs(Math.cos(a)), front = Math.sin(a) > 0;
          if (front && fx < 0.07) return trim;
          if (front && fx < 0.1) return accent;
          return hash(Math.floor(u * 40) + Math.floor(v * 12) * 41) > 0.985 && ex.has('stars') ? mixHex(col, 0xffffff, 0.6) : col;
        },
        kind: 'body',
      });
      // sash with a hanging tail
      band(c, Y0 + 0.1 * k, 0.04 * k, 0.018, accent, 'silk', 0.006);
      panel(c, { x: 0.05, yTop: Y0 + 0.08 * k, yBot: Y0 - 0.22 * k, wTop: 0.05, wBot: 0.06, front: true, col: accent, trim, point: true, curve: 0.03 });
      bellSleeves(c, col, trim);
      // stole / collar
      for (const sx of [-1, 1]) {
        const pts = [onBody(c, Y0 + 0.585 * k, -PI / 2 + sx * 0.6, 0.012), onBody(c, Y0 + 0.56 * k, PI / 2 - sx * 0.9, 0.016), onBody(c, Y0 + 0.42 * k, PI / 2 - sx * 0.35, 0.018), onBody(c, Y0 + 0.2 * k, PI / 2 - sx * 0.22, 0.018)];
        c.rb.add('hips', tube(pts, { r: () => [0.024 * k, 0.004], radial: 6, segs: 14, ref: (_t, p) => v3(p.x, 0, p.z).normalize() }), accent, { world: true, chain: c.torsoChain, mat: 'silk' });
      }
      break;
    }
    case 'coat': {
      const col = T.color;
      // fitted jacket with lapels / stand collar and a long open skirt
      shell(c, Y0 + 0.04 * k, Y0 + 0.555 * k, 0.012, (p, a) => {
        const fx = Math.cos(a), front = Math.sin(a) > 0;
        if (front && Math.abs(fx) < 0.028) return shadeHex(col, -0.3);
        if (front && Math.abs(fx) < 0.05) return trim;
        return col;
      }, 'cloth', 7, 24, 'torso');
      // gakuran stand collar
      const collarY = Y0 + 0.585 * k;
      c.rb.add('hips', loft([ringOff(c, collarY - 0.02 * k, 0.012), ringOff(c, collarY + 0.035 * k, 0.02)], { radial: 20, sub: 1, capTop: false, capBottom: false, paint: (p) => (p.y > collarY + 0.025 * k ? trim : col) }), null, { world: true, chain: c.torsoChain, mat: 'cloth' });
      // gold buttons
      for (let i = 0; i < 5; i++) {
        const p = onBody(c, Y0 + (0.16 + i * 0.085) * k, PI / 2 - 0.08, 0.016);
        c.rb.add('hips', blob(0.011 * k, 0.011 * k, 0.006, 8, 6), 0xf0c860, { world: true, pos: [p.x, p.y, p.z], chain: c.torsoChain, mat: 'gold' });
      }
      const long = ex.has('coatTails');
      skirt(c, {
        yTop: Y0 + 0.06 * k, yBot: long ? Y0 - c.thigh * 1.05 : Y0 - c.thigh * 0.6, flare: long ? 0.1 : 0.06, depth: 0.9, gap: 0.55, backGap: long ? 0.3 : 0,
        col, nu: 28, nv: 7, pleats: 0,
        paint: (_u, v, a) => (v < 0.06 ? trim : Math.abs(Math.cos(a)) < 0.3 && Math.sin(a) > 0 && Math.abs(Math.cos(a)) > 0.2 ? shadeHex(col, 0.05) : col),
        inner: T.accent !== undefined ? shadeHex(T.accent, -0.35) : shadeHex(col, -0.4),
      });
      sleeveCuffs(c, trim);
      break;
    }
    case 'leather': {
      const col = T.color;
      shell(c, Y0 + 0.02 * k, Y0 + 0.55 * k, 0.012, (p, a) => {
        const fx = Math.cos(a), front = Math.sin(a) > 0;
        // stitched seams & front lacing gap
        if (front && Math.abs(fx) < 0.022) return shadeHex(col, -0.45);
        if (Math.abs(Math.abs(fx) - 0.45) < 0.02) return shadeHex(col, -0.2);
        if (p.y > Y0 + 0.52 * k) return trim;
        return col;
      }, 'leather', 7, 22, 'torso');
      // lacing X
      for (let i = 0; i < 4; i++) {
        const y = Y0 + (0.24 + i * 0.075) * k;
        const a = onBody(c, y, PI / 2 - 0.12, 0.016), b = onBody(c, y + 0.06 * k, PI / 2 + 0.12, 0.016);
        const a2 = onBody(c, y, PI / 2 + 0.12, 0.016), b2 = onBody(c, y + 0.06 * k, PI / 2 - 0.12, 0.016);
        for (const [p, q] of [[a, b], [a2, b2]]) c.rb.add('hips', tube([p, q], { r: 0.0035, radial: 4, segs: 2, linear: true }), 0xd8c8a0, { world: true, chain: c.torsoChain, mat: 'cloth' });
      }
      if (skirtCol !== undefined) skirt(c, { yTop: Y0 + 0.03 * k, yBot: Y0 - c.thigh * 0.6, flare: 0.05, col: skirtCol, gap: 0.0, pleats: 6, pleatDepth: 0.01, nu: 24, paint: (_u, v) => (v < 0.1 ? shadeHex(skirtCol, -0.25) : skirtCol), mat: 'leather' });
      else {
        // four leather tassets
        for (let i = 0; i < 4; i++) {
          const a = PI / 2 + (i - 1.5) * 0.7;
          const x = Math.cos(a) * 0.17, front = Math.sin(a) > 0;
          void front;
          panel(c, { x, yTop: Y0 + 0.03 * k, yBot: Y0 - c.thigh * 0.4, wTop: 0.08, wBot: 0.07, front: true, col: shadeHex(col, -0.08), trim: shadeHex(col, -0.35), mat: 'leather', curve: 0.03 });
        }
      }
      break;
    }
    case 'kimono': {
      const col = T.color;
      const lap = T.trim ?? 0xf4efe6;
      const bareR = s.bareArm === 'R', bareL = s.bareArm === 'L';
      // kimono top: crossed collar (wearer's left over right) as a raised collar band; a
      // slipped-off shoulder shows bare skin on the wearer's side of the overlap line
      const ax = 0.05 * c.B.sh, ay = Y0 + 0.53 * k, bx = -0.08 * c.B.sh, by = Y0 + 0.13 * k;
      const lx = bx - ax, ly = by - ay, ll = Math.hypot(lx, ly);
      const lineX = (y: number) => ax + ((y - ay) / ly) * lx; // overlap edge x at height y
      const backX = (y: number) => -0.075 * c.B.sh * clamp01((ay - y) / (ay - by));
      const yBare = Y0 + 0.17 * k;
      shell(c, Y0 + 0.06 * k, Y0 + 0.545 * k, 0.01, (p) => {
        const front = p.z > 0;
        const sd = (lx * (p.y - ay) - ly * (p.x - ax)) / ll; // >0: wearer's right of the overlap edge
        if (bareR && p.y > yBare && (front ? sd > 0.004 : p.x < backX(p.y) - 0.004)) return c.skin;
        if (bareL && p.y > Y0 + 0.3 * k && p.x > 0.03) return c.skin;
        if (front && sd > -0.01 && sd < 0.03 && !bareR) return lap; // under-collar visible in the V
        return front && sd > -0.05 && sd < 0 ? shadeHex(col, -0.1) : col;
      }, 'silk', 12, 32, 'torso');
      {
        const angAt = (x: number, y: number, front: boolean): [number, number] => {
          const r = ringAt(c.rings, y);
          const a = Math.acos(Math.max(-1, Math.min(1, x / (r.rx + 0.012))));
          return [y, front ? a : -a];
        };
        const path: Array<[number, number]> = [];
        if (bareR) for (let i = 0; i <= 3; i++) { const y = by + 0.02 * k + ((ay + 0.01 * k - by) * i) / 3; path.push(angAt(backX(y), y, false)); }
        else for (let i = 0; i <= 3; i++) { const y = Y0 + 0.3 * k + ((0.25 * k) * i) / 3; path.push(angAt(0.012 + (-0.06 * c.B.sh - 0.012) * (i / 3), y, true)); }
        path.push([Y0 + 0.552 * k, bareR ? -PI / 2 - 0.25 : PI / 2 + 0.9], [Y0 + 0.556 * k, -PI / 2], [Y0 + 0.552 * k, -0.4], [Y0 + 0.548 * k, PI / 2 - 0.9]);
        for (let i = 0; i <= 5; i++) { const y = ay - ((ay - by - 0.02 * k) * i) / 5; path.push(angAt(lineX(y), y, true)); }
        strap(c, path, 0.016, 0.016 * k, lap, 'silk');
      }
      // obi + knot
      band(c, Y0 + 0.11 * k, 0.085 * k, 0.022, (p) => (Math.abs(p.y - (Y0 + 0.11 * k)) < 0.008 * k ? accent : shadeHex(lap, -0.05)), 'silk', 0.008);
      const kb = onBody(c, Y0 + 0.11 * k, -PI / 2, 0.03);
      for (const sx of [-1, 1]) c.rb.add('hips', blob(0.06 * k, 0.04 * k, 0.025, 10, 8), lap, { world: true, pos: [kb.x + sx * 0.045 * k, kb.y + 0.01, kb.z - 0.01], rot: [0, 0, sx * 0.5], chain: c.torsoChain, mat: 'silk' });
      // hakama (wide pleated trousers-skirt) to the ankles
      const hk = skirtCol ?? s.legs.color;
      skirt(c, { yTop: Y0 + 0.08 * k, yBot: c.footH + 0.05, flare: 0.15, depth: 0.7, col: hk, pleats: 10, pleatDepth: 0.024, nu: 50, nv: 8, backGap: 0, paint: (u, v) => {
        const fold = 0.5 + 0.5 * Math.cos(u * 10 * PI * 2);
        return shadeHex(hk, (v < 0.05 ? -0.25 : 0) - 0.2 * fold * (1 - v * 0.5) + 0.08 * v);
      }, mat: 'cloth' });
      // wide kimono sleeves
      if (!bareR) kimonoSleeve(c, 'R', col, lap);
      if (!bareL) kimonoSleeve(c, 'L', col, lap);
      break;
    }
    case 'rags': {
      const col = T.color;
      shell(c, Y0 + 0.0 * k, Y0 + 0.55 * k, 0.01, (p, a) => (hash(Math.floor(a * 6) + Math.floor(p.y * 30)) > 0.85 ? shadeHex(col, -0.25) : col), 'cloth', 6, 20, 'torso');
      skirt(c, { yTop: Y0 + 0.04 * k, yBot: Y0 - c.thigh * 0.55, flare: 0.05, col: skirtCol ?? shadeHex(col, -0.1), tatter: 0.25, nu: 22, nv: 5 });
      break;
    }
    case 'bare': {
      if (skirtCol !== undefined) skirt(c, { yTop: Y0 + 0.05 * k, yBot: Y0 - c.thigh * 0.65, flare: 0.07, col: skirtCol, pleats: 7, pleatDepth: 0.014, tatter: 0.12, nu: 26, nv: 6, mat: 'leather', paint: (_u, v) => (v < 0.12 ? shadeHex(skirtCol, -0.3) : skirtCol) });
      break;
    }
  }
}

function bellSleeves(c: Ctx, col: number, trim: number): void {
  for (const side of ['R', 'L'] as const) {
    if (c.s.bareArm === side) continue;
    const fore = `fore${side}`;
    const L = c.fore;
    const geo = tube([v3(0, 0.02, 0), v3(0, -L * 0.45, 0.004), v3(0, -L * 0.92, 0.012)], {
      r: (t) => { const r = (0.056 + 0.05 * t * t) * c.B.lw; return [r, r * 1.05]; }, radial: 14, segs: 8, caps: [false, false],
      paint: (t) => (t > 0.86 ? trim : col),
    });
    c.rb.add(fore, geo, null, { mat: 'cloth' });
    // inner (visible through the opening)
    const inner = tube([v3(0, -L * 0.4, 0.004), v3(0, -L * 0.9, 0.012)], { r: (t) => (0.05 + 0.04 * t) * c.B.lw, radial: 12, segs: 3, caps: [false, false] });
    mirrorInside(inner);
    c.rb.add(fore, inner, shadeHex(col, -0.45), { mat: 'cloth' });
  }
}

/** flip a tube inside-out (so its inner wall renders) */
function mirrorInside(g: THREE.BufferGeometry): void {
  const a = g.index!.array as Uint32Array | Uint16Array;
  for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
}

function sleeveCuffs(c: Ctx, trim: number): void {
  for (const side of ['R', 'L'] as const) {
    if (c.s.bareArm === side || c.s.arms.gauntlet !== undefined) continue;
    c.rb.add(`fore${side}`, tube([v3(0, -c.fore * 0.78, 0), v3(0, -c.fore * 0.95, 0.002)], { r: (t) => (0.047 + 0.006 * t) * c.B.lw, radial: 12, segs: 2, caps: [false, false] }), trim, { mat: 'cloth' });
  }
}

function kimonoSleeve(c: Ctx, side: 'R' | 'L', col: number, lap: number): void {
  const { rb, k } = c;
  const arm = `arm${side}`, fore = `fore${side}`, hand = `hand${side}`;
  const S = rb.wpos(arm), E = rb.wpos(fore), Wr = rb.wpos(hand);
  const dU = E.clone().sub(S).normalize(), dF = Wr.clone().sub(E).normalize();
  // wide furisode-like sleeve: flattened bell around the arm, hanging deep toward the back
  const pts = [S.clone().addScaledVector(dU, 0.03 * k), S.clone().lerp(E, 0.55), E.clone(), E.clone().lerp(Wr, 0.72)];
  const r = (t: number): [number, number] => [(0.07 + 0.012 * t) * c.B.lw, (0.075 + 0.07 * smooth(t * 1.4)) * c.B.lw];
  const shift = (t: number): [number, number] => [0, -0.035 * smooth(t * 1.3) * c.B.lw];
  const geo = tube(pts, { r, shift, radial: 14, segs: 12, ref: v3(0, 0, 1), caps: [false, false], paint: (t) => (t > 0.93 ? lap : col) });
  const chain = { bones: [arm, fore], planes: [{ o: E, n: dU.clone().add(dF).normalize(), r: 0.08 * k }] };
  rb.add(arm, geo, null, { world: true, chain, mat: 'silk' });
  const inner = tube(pts.slice(2), { r: (t) => { const a = r(0.7 + t * 0.3); return [a[0] - 0.006, a[1] - 0.006]; }, shift: (t) => shift(0.7 + t * 0.3), radial: 14, segs: 4, ref: v3(0, 0, 1), caps: [false, false] });
  mirrorInside(inner);
  rb.add(arm, inner, shadeHex(col, -0.45), { world: true, chain, mat: 'silk' });
}

// ====================================================================== belt
function buildBelt(c: Ctx, ex: Set<string>): void {
  const { s, k, hipY: Y0 } = c;
  const col = s.belt ?? shadeHex(s.torso.color, -0.45);
  const y = Y0 + (s.torso.style === 'plate' ? 0.035 : 0.06) * k;
  const off = s.torso.style === 'plate' ? 0.03 : s.torso.style === 'coat' ? 0.022 : 0.02;
  band(c, y, 0.04 * k, off, (p) => (Math.abs(p.y - y) > 0.016 * k ? shadeHex(col, -0.25) : col), 'leather', 0.004);
  // buckle
  const p = onBody(c, y, PI / 2, off + 0.008);
  const metal = s.torso.style === 'plate' || s.helm ? 0xe8c46a : 0xc9cfd6;
  c.rb.add('hips', G.box(0.06 * k, 0.05 * k, 0.012, 0.3), metal, { world: true, pos: [p.x, p.y, p.z], chain: c.torsoChain, mat: 'gold' });
  c.rb.add('hips', G.box(0.036 * k, 0.026 * k, 0.014, 0.3), shadeHex(col, -0.2), { world: true, pos: [p.x, p.y, p.z + 0.002], chain: c.torsoChain, mat: 'leather' });
  if (ex.has('crest') || s.torso.style === 'plate') c.rb.add('hips', G.oct(0.011 * k), c.glow, { world: true, pos: [p.x, p.y, p.z + 0.01], scl: [1, 1.3, 0.6], kind: 'glow' });
  if (ex.has('pouches') || ex.has('satchel') || s.torso.style === 'leather') {
    for (const [a, sz] of [[PI / 2 + 0.85, 1], [PI / 2 + 1.35, 0.8], [PI / 2 - 1.1, 0.9]] as Array<[number, number]>) {
      const q = onBody(c, y - 0.03 * k, a, off + 0.02);
      c.rb.add('hips', G.box(0.06 * k * sz, 0.07 * k * sz, 0.04 * sz, 0.35), shadeHex(col, 0.12), { world: true, pos: [q.x, q.y, q.z], rot: [0, a - PI / 2, 0], chain: c.torsoChain, mat: 'leather' });
      c.rb.add('hips', G.box(0.062 * k * sz, 0.03 * k * sz, 0.044 * sz, 0.35), shadeHex(col, -0.05), { world: true, pos: [q.x, q.y + 0.025 * k * sz, q.z + 0.003], rot: [0, a - PI / 2, 0], chain: c.torsoChain, mat: 'leather' });
    }
  }
}

// ====================================================================== shoulders
function buildShoulders(c: Ctx): void {
  const S = c.s.shoulders!;
  const trim = S.trim ?? c.trim;
  const lw = c.B.lw * (c.s.build === 'hulk' ? 1.08 : 1);
  for (const side of ['R', 'L'] as const) {
    if (S.side && S.side !== side) continue;
    const sx = side === 'R' ? -1 : 1;
    const arm = `arm${side}`;
    const R = 0.088 * lw;
    const add = (g: THREE.BufferGeometry, col: number | null, o: Parameters<typeof c.rb.add>[3] = {}) => {
      if (sx < 0) return c.rb.add(arm, g, col, o);
      const p = o.pos ?? [0, 0, 0], r = o.rot ?? [0, 0, 0];
      c.rb.add(arm, mirrorX(g), col, { ...o, pos: [-p[0], p[1], p[2]], rot: [r[0], -r[1], -r[2]] });
    };
    // dome shell geometry in R-side orientation (outward = -x), mirrored for L
    const dome = (rr: number, y: number, open = 0.5, squash = 0.85) => sphere(16, 7, (d, o) => {
      o.set(d.x * rr * 1.05, d.y * rr * squash, d.z * rr * 0.95);
      o.x -= 0.012; o.y += y;
    }, { thetaEnd: () => PI * open });
    const lame = (rr: number, y: number, col: number, edge: number) => sphere(14, 3, (d, o) => {
      o.set(d.x * rr * 1.05, d.y * rr * 0.85, d.z * rr * 0.95);
      o.x -= 0.012; o.y += y;
    }, { thetaStart: PI * 0.4, thetaEnd: () => PI * 0.6, phiStart: -PI / 2 - PI * 0.62, phiLen: PI * 1.24, paint: (d) => (d.y < -0.27 ? edge : col) });
    switch (S.style) {
      case 'plate': case 'spiked': case 'lion': {
        const base = S.color;
        // domed cap over two stepped lames
        const rr = R * 1.12;
        add(dome(rr, 0.015), base, { mat: 'steel' });
        add(G.torus(rr, 0.0065, 4, 20), trim, { pos: [-0.012, 0.015, 0], rot: [PI / 2, 0, 0], scl: [1.05, 0.95, 1], mat: 'gold' });
        for (let i = 1; i <= 2; i++) add(lame(R * (1.08 - i * 0.05), 0.012 - i * 0.034, shadeHex(base, -0.05 * i), trim), null, { mat: 'steel' });
        // rivets
        for (let i = 0; i < 3; i++) add(G.sphere(0.007, 6, 4), trim, { pos: [-0.012 - R * 0.95, 0.0 - i * 0.03, (i - 1) * 0.03], mat: 'gold' });
        if (S.style === 'spiked') for (let i = 0; i < 3; i++) {
          const g = G.cone(0.016 * lw, 0.09 * lw, 7);
          add(g, shadeHex(base, 0.25), { pos: [-0.03 - R * 0.6, R * 0.5 + 0.02, (i - 1) * 0.04], rot: [(i - 1) * 0.3, 0, 0.75], mat: 'steel' });
        }
        if (S.style === 'lion') lionHead(c, arm, sx, R, base, trim);
        break;
      }
      case 'round': {
        add(dome(R * 1.05, 0.01, 0.5, 0.9), S.color, { mat: 'metal' });
        add(G.torus(R * 1.02, 0.008, 5, 18), trim, { pos: [-0.012, 0.01, 0], rot: [PI / 2, 0, 0], mat: 'gold' });
        add(blob(0.016, 0.016, 0.01, 8, 6), c.glow, { pos: [-0.012 - R * 0.95, 0.04, 0], rot: [0, PI / 2, 0], kind: 'glow' });
        break;
      }
      case 'fur': {
        add(blob(R * 1.25, R * 0.9, R * 1.15, 12, 8, (d) => 0.12 * Math.sin(d.x * 9 + d.z * 7) * Math.sin(d.y * 6)), S.color, { pos: [-0.01, 0.025, 0], mat: 'fur' });
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * PI * 2;
          const p0 = v3(-0.01 + Math.cos(a) * R * 0.9, 0.0, Math.sin(a) * R * 0.9);
          const g = lock([p0, p0.clone().add(v3(Math.cos(a) * 0.03, -0.04, Math.sin(a) * 0.03)), p0.clone().add(v3(Math.cos(a) * 0.04, -0.08, Math.sin(a) * 0.04))], 0.05, 0.02, S.color, shadeHex(S.color, 0.25), 1.2);
          add(g, null, { mat: 'fur' });
        }
        break;
      }
      case 'feather': {
        for (let i = 0; i < 6; i++) {
          const g = leaf(0.12 * lw, 0.05, { nu: 2, nv: 5, ridge: 0.04, paint: (_u, v) => mixHex(S.color, trim, v * 0.7) });
          orient(g, v3(-0.03 + (i % 2) * -0.01, 0.04 - Math.floor(i / 2) * 0.03, (i % 3 - 1) * 0.035), v3(-0.5, -1, (i % 3 - 1) * 0.3), v3(-1, 0, 0));
          add(g, null, { mat: 'feather' });
        }
        break;
      }
      case 'crystal': {
        add(dome(R, 0.01, 0.5, 0.85), S.color, { mat: 'metal' });
        for (let i = 0; i < 4; i++) {
          const g = G.oct(0.03 * lw);
          add(g, S.trim ?? c.glow, { pos: [-0.03 - R * 0.6 - (i % 2) * 0.012, R * 0.5 + i * 0.008, (i - 1.5) * 0.03], rot: [(i - 1.5) * 0.3, 0, 0.5 + i * 0.1], scl: [0.7, 2.2 - (i % 2) * 0.6, 0.7], kind: 'glow' });
        }
        break;
      }
      case 'skull': {
        add(dome(R, 0.01, 0.5, 0.85), shadeHex(c.s.torso.color, -0.2), { mat: 'darkmetal' });
        const sk = 0xe9e2cc;
        add(blob(0.05 * lw, 0.045 * lw, 0.05 * lw, 12, 8), sk, { pos: [-0.012 - R * 0.95, 0.02, 0.0], mat: 'bone' });
        for (const z of [-1, 1]) add(blob(0.012, 0.014, 0.008, 8, 6), c.glow, { pos: [-0.012 - R * 0.95 - 0.04, 0.025, z * 0.018], kind: 'glow' });
        break;
      }
    }
  }
}

function lionHead(c: Ctx, arm: string, sx: number, R: number, base: number, trim: number): void {
  // a gilded lion face on the pauldron, ringed by a sculpted mane
  const out = sx; // +1 for L, -1 for R
  const cx = out * (R * 0.98 + 0.02);
  const g = sphere(12, 9, (d, o) => {
    const muzzle = Math.exp(-Math.pow((d.y + 0.3) / 0.35, 2)) * Math.max(0, d.z) * 0.35;
    o.set(d.x * 0.05, d.y * 0.052, d.z * 0.035 + muzzle * 0.05);
  }, { paint: (d) => (d.z > 0.75 && d.y < -0.25 ? shadeHex(trim, -0.3) : trim) });
  c.rb.add(arm, g, null, { pos: [cx, 0.0, 0.0], rot: [0, out * PI / 2, 0], mat: 'gold' });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * PI * 2;
    const p0 = v3(cx - out * 0.006, Math.cos(a) * 0.045, Math.sin(a) * 0.045);
    const p1 = v3(cx - out * 0.012, Math.cos(a) * 0.075, Math.sin(a) * 0.075 - 0.002);
    const lk = lock([p0, p1, v3(cx - out * 0.025, Math.cos(a + 0.25) * 0.095, Math.sin(a + 0.25) * 0.095)], 0.035, 0.016, mixHex(trim, 0xb07a2a, 0.35), trim, 1.2, 5);
    c.rb.add(arm, lk, null, { mat: 'gold' });
  }
  for (const z of [-1, 1]) c.rb.add(arm, G.sphere(0.006, 6, 4), c.glow, { pos: [cx + out * 0.03, 0.012, z * 0.018], kind: 'glow' });
}

// ====================================================================== cape
function buildCape(c: Ctx): void {
  const C = c.s.cape!;
  const { k, rb } = c;
  const topY = c.hipY + 0.535 * k;
  const r0 = ringAt(c.rings, topY);
  const cz = -(r0.zb + 0.028);
  rb.bone('cape', 'torso', [0, topY - c.torsoY, cz]);
  const bottom = c.ghost ? c.hipY - 0.3 * k : C.long ? 0.05 * k : c.hipY - c.thigh * 0.8;
  const len = topY - bottom;
  const b1 = addSpring(c, 'capeB1', 'cape', [0, -len * 0.36, -0.015], 13, 3.4, 0.9);
  const b2 = addSpring(c, 'capeB2', b1, [0, -len * 0.34, -0.01], 10, 2.8, 1.1);
  const wTop = c.shX * 1.08 + 0.03;
  const wBot = wTop * (C.long ? 1.7 : 1.5);
  const zHip = Math.max(ringAt(c.rings, c.hipY - 0.04 * k).zb, 0.11);
  const nf = 4;
  const tat = C.tattered ? 0.12 : 0;
  const fn = (u: number, v: number, out: V3) => {
    const t = 1 - v;
    const half = wTop + (wBot - wTop) * smooth(t * 1.2);
    const x = (0.5 - u) * 2 * half;
    let y = topY - t * len;
    if (tat) y += tat * len * smooth((t - 0.78) / 0.22) * (0.3 + 0.7 * Math.abs(Math.sin(u * 23.0 + Math.sin(u * 7.0) * 3)));
    const ux = (u - 0.5) * 2;
    // hug the shoulders at the top, fall away over the hips, fold toward the hem
    const zBody = -(Math.max(ringAt(c.rings, Math.max(c.rings[0].y, Math.min(topY, y))).zb, y < c.hipY ? zHip : 0) + 0.03);
    let z = Math.min(zBody, cz) * (1 - 0.35 * ux * ux * (1 - t)) ;
    z += Math.pow(Math.abs(ux), 3) * 0.13 * Math.pow(1 - t, 3); // wrap forward over the shoulders
    z -= t * t * 0.07 + t * 0.02;
    z -= 0.022 * t * (0.5 + 0.5 * Math.sin(ux * PI * nf + 0.7));
    out.set(x, y, z);
  };
  const outer = C.color, inner = C.inner ?? shadeHex(C.color, -0.35);
  const trim = c.s.torso.trim ?? shadeHex(C.color, 0.4);
  const geo = sheet(fn, {
    nu: 18, nv: 10, thick: 0.008,
    paintOuter: (u, v) => {
      const t = 1 - v;
      const fold = 0.5 + 0.5 * Math.sin((u - 0.5) * 2 * PI * nf + 0.7);
      if (!tat && t > 0.95) return trim;
      return shadeHex(outer, -0.14 * fold * t);
    },
    paintInner: () => inner,
  });
  const p1 = rb.wpos(b1), p2 = rb.wpos(b2);
  rb.add('cape', geo, null, { world: true, chain: { bones: ['cape', b1, b2], planes: [{ o: p1, n: v3(0, -1, 0), r: 0.1 * k }, { o: p2, n: v3(0, -1, 0), r: 0.1 * k }] }, mat: 'velvet' });
  // rolled collar along the top edge + clasps
  const pts: V3[] = [];
  for (let i = 0; i <= 8; i++) { const p = v3(); fn(i / 8, 1, p); p.z += 0.006; p.y += 0.006; pts.push(p); }
  rb.add('cape', tube(pts, { r: 0.016 * k, radial: 8, segs: 18 }), inner, { world: true, mat: 'velvet' });
  for (const sx of [-1, 1]) {
    const p = onBody(c, topY - 0.01 * k, PI / 2 - sx * 1.05, 0.02);
    rb.add('torso', G.cyl(0.02 * k, 0.02 * k, 0.008, 12), 0xe8c46a, { world: true, pos: [p.x, p.y, p.z], rot: [PI / 2, 0, -sx * 0.6], mat: 'gold' });
    rb.add('torso', G.sphere(0.009 * k, 8, 6), c.glow, { world: true, pos: [p.x, p.y, p.z + 0.006], kind: 'glow' });
  }
}

// ====================================================================== wings
function buildWings(c: Ctx): void {
  const W = c.s.wings!;
  const { k, rb } = c;
  const y = c.hipY + 0.47 * k;
  const zb = ringAt(c.rings, y).zb;
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? 1 : -1;
    const name = `wing${side}`;
    rb.bone(name, 'torso', [sx * 0.06, y - c.torsoY, -(zb + 0.01)], [-0.12, sx * 0.35, 0]);
    const parts: Array<{ g: THREE.BufferGeometry; col: number | null; mat: MatName; kind?: 'body' | 'glow' | 'add' }> = [];
    switch (W.style) {
      case 'feather': case 'spirit': featherWing(parts, W, k, W.style === 'spirit'); break;
      case 'bat': case 'dragon': membraneWing(parts, W, k, W.style === 'dragon'); break;
      case 'crystal': crystalWing(parts, W, k, c.glow); break;
    }
    for (const p of parts) rb.add(name, side === 'L' ? p.g : mirrorX(p.g), p.col, { mat: p.mat, kind: p.kind });
  }
}

type WingParts = Array<{ g: THREE.BufferGeometry; col: number | null; mat: MatName; kind?: 'body' | 'glow' | 'add' }>;

/** Layered angel / spirit wing in wingL space (+x outward, -z back). */
function featherWing(parts: WingParts, W: NonNullable<Ctx['s']['wings']>, k: number, spirit: boolean): void {
  const col = W.color, tip = W.tip ?? shadeHex(W.color, 0.3);
  const S = k * 1.05;
  // wing arm: shoulder → elbow (up/out) → wrist → tip
  const arm = [v3(0, 0, 0), v3(0.16 * S, 0.2 * S, -0.06 * S), v3(0.36 * S, 0.36 * S, -0.1 * S), v3(0.56 * S, 0.34 * S, -0.12 * S)];
  const curve = new THREE.CatmullRomCurve3(arm);
  const mat: MatName = 'feather';
  const kind = spirit ? 'add' as const : 'body' as const;
  if (!spirit) parts.push({ g: tube(arm, { r: (t) => [0.04 * S * (1 - t * 0.6), 0.03 * S * (1 - t * 0.5)], radial: 8, segs: 14, ref: v3(0, 0, -1) }), col: shadeHex(col, 0.05), mat });
  const row = (n: number, t0: number, t1: number, len0: number, len1: number, width: number, ang0: number, ang1: number, zOff: number, shade: number) => {
    for (let i = 0; i < n; i++) {
      const f = n === 1 ? 0 : i / (n - 1);
      const t = t0 + (t1 - t0) * f;
      const p = curve.getPointAt(t);
      const ang = ang0 + (ang1 - ang0) * f; // direction angle in the x-y plane from -y
      const dir = v3(Math.sin(ang), -Math.cos(ang), -0.12);
      let len = (len0 + (len1 - len0) * f) * S;
      const scar = W.scarred && hash(i * 7.3 + n) > 0.7;
      if (scar) len *= 0.72;
      const g = leaf(len, width * S, {
        nu: 2, nv: 5, ridge: 0.05, curl: 0.06, bend: 0.03, tipSharp: 0.55,
        paint: (_u, v) => mixHex(shadeHex(col, shade), scar ? shadeHex(tip, -0.35) : tip, Math.pow(v, 1.6)),
      });
      orient(g, p.clone().add(v3(0, 0, zOff * S)), dir, v3(0, 0, -1));
      parts.push({ g, col: null, mat, kind });
    }
  };
  // primaries fanning from the wrist, secondaries along the forearm, coverts on top
  row(7, 0.62, 1.0, 0.62, 0.42, 0.11, 0.55, 1.35, -0.01, 0);
  row(6, 0.12, 0.6, 0.5, 0.6, 0.12, 0.1, 0.45, 0.0, -0.06);
  row(7, 0.08, 0.92, 0.26, 0.22, 0.1, 0.25, 1.1, -0.025, 0.06);
  row(5, 0.1, 0.85, 0.14, 0.12, 0.09, 0.3, 1.2, -0.035, 0.12);
}

/** Bat / dragon membrane wing in wingL space. */
function membraneWing(parts: WingParts, W: NonNullable<Ctx['s']['wings']>, k: number, dragon: boolean): void {
  const col = W.color, mem = W.tip ?? shadeHex(W.color, -0.25);
  const S = k * (dragon ? 1.1 : 1.0);
  const shoulder = v3(0, 0, 0), elbow = v3(0.2 * S, 0.22 * S, -0.08 * S), wrist = v3(0.38 * S, 0.34 * S, -0.1 * S);
  const boneR = (dragon ? 0.026 : 0.018) * S;
  parts.push({ g: tube([shoulder, elbow.clone().multiplyScalar(0.5).add(v3(0, 0.03 * S, 0)), elbow, wrist], { r: (t) => boneR * (1.3 - 0.5 * t), radial: 7, segs: 12 }), col, mat: dragon ? 'scale' : 'leather' });
  // fingers
  const fingers = [
    { d: v3(0.55, 0.32, -0.12), l: 0.36 },
    { d: v3(0.7, -0.15, -0.12), l: 0.42 },
    { d: v3(0.42, -0.7, -0.1), l: 0.46 },
    { d: v3(0.1, -0.95, -0.06), l: 0.44 },
  ];
  const tips: V3[] = [];
  for (const f of fingers) {
    const tipP = wrist.clone().addScaledVector(f.d.clone().normalize(), f.l * S);
    const mid = wrist.clone().lerp(tipP, 0.5).add(v3(0, 0.03 * S, -0.02 * S));
    tips.push(tipP);
    parts.push({ g: tube([wrist, mid, tipP], { r: (t) => boneR * 0.7 * (1 - t * 0.75), radial: 6, segs: 8 }), col, mat: dragon ? 'scale' : 'leather' });
  }
  // claw / thumb at the wrist
  parts.push({ g: orient(G.cone(boneR * 0.8, 0.07 * S, 6), wrist.clone().add(v3(0.01, 0.03 * S, 0)), v3(0.2, 1, 0.2), v3(0, 0, 1)), col: 0xe8e0c8, mat: 'bone' });
  // membrane: from the body edge (down the back) through every finger, scalloped
  const edges = [v3(0.0, -0.5 * S, -0.04 * S), ...tips.slice().reverse()]; // body edge first, then fingers from bottom to top
  const anchors = [v3(0.02 * S, -0.02 * S, -0.02 * S), wrist, wrist, wrist, wrist];
  const segs = edges.length - 1;
  const geo = sheet((u, v, out) => {
    const fu = u * segs;
    const i = Math.min(segs - 1, Math.floor(fu));
    const f = fu - i;
    const a = anchors[i].clone().lerp(anchors[i + 1], f);
    const e = edges[i].clone().lerp(edges[i + 1], f);
    const scallop = 1 - 0.22 * Math.sin(PI * f) * (i === 0 ? 0.6 : 1);
    const t = (1 - v) * scallop;
    out.copy(a).lerp(e, t);
    out.z -= 0.03 * S * Math.sin(PI * f) * t;
  }, {
    nu: segs * 4, nv: 5, thick: 0.004,
    paintOuter: (u, v) => {
      const f = (u * segs) % 1;
      const vein = Math.abs(f - 0.5) < 0.04 ? 0.08 : 0;
      return shadeHex(mixHex(mem, col, v * 0.4), vein + (W.scarred && hash(Math.floor(u * 9)) > 0.75 && v < 0.3 ? -0.3 : 0));
    },
    paintInner: (_u, v) => shadeHex(mem, 0.08 - v * 0.1),
    walls: [true, true, true, true],
    flip: false,
  });
  parts.push({ g: geo, col: null, mat: dragon ? 'leather' : 'velvet' });
}

function crystalWing(parts: WingParts, W: NonNullable<Ctx['s']['wings']>, k: number, glow: number): void {
  for (let i = 0; i < 7; i++) {
    const a = 0.3 + i * 0.22;
    const len = (0.35 + 0.25 * Math.sin((i / 6) * PI)) * k;
    const dir = v3(Math.sin(a), Math.cos(a) * 0.9 + 0.2, -0.15);
    const g = G.oct(1);
    g.scale(0.035 * k, len * 0.5, 0.02 * k);
    g.translate(0, len * 0.5, 0);
    orient(g, v3(0.03 * k, 0, -0.02), dir, v3(0, 0, -1));
    parts.push({ g, col: i % 2 ? W.color : mixHex(W.color, glow, 0.5), mat: 'gem', kind: i % 3 === 0 ? 'glow' : 'body' });
  }
}

// ====================================================================== tails
function buildTail(c: Ctx): void {
  const Tl = c.s.tail!;
  const { k, rb } = c;
  const zb = ringAt(c.rings, c.hipY - 0.02 * k).zb;
  rb.bone('tail', 'hips', [0, -0.03 * k, -(zb - 0.02)]);
  const col = Tl.color;
  if (Tl.style === 'spirit') {
    const n = Tl.count ?? 3;
    const t1 = addSpring(c, 'tail1', 'tail', [0, 0.1 * k, -0.1 * k], 9, 2.4, 1.0);
    for (let i = 0; i < n; i++) {
      const a = n === 1 ? 0 : (i / (n - 1) - 0.5) * 1.9;
      const L = 0.62 * k;
      const pts = [v3(0, 0, 0), v3(Math.sin(a) * L * 0.25, L * 0.05, -L * 0.3), v3(Math.sin(a) * L * 0.6, L * 0.4, -L * 0.45), v3(Math.sin(a) * L * 0.8, L * 0.85, -L * 0.35)];
      const g = tube(pts, {
        r: (t) => { const r = (0.03 + 0.07 * Math.sin(Math.min(1, t * 1.15) * PI * 0.85)) * k; return [r, r * 0.85]; },
        radial: 10, segs: 14, caps: [true, true],
        paint: (t) => mixHex(col, Tl.color === 0xffffff ? 0xffffff : shadeHex(col, 0.7), smooth((t - 0.6) / 0.35)),
      });
      rb.add('tail', g, null, { kind: 'add', chain: { bones: ['tail', t1], planes: [{ o: rb.wpos('tail', [0, 0.1 * k, -0.15 * k]), n: v3(0, 0.6, -0.8).normalize(), r: 0.12 * k }] } });
      // bright tips
      const tp = pts[3];
      rb.add('tail', G.sphere(0.035 * k, 8, 6), shadeHex(col, 0.6), { pos: [tp.x, tp.y, tp.z], kind: 'glow' });
    }
    return;
  }
  const t1 = addSpring(c, 'tail1', 'tail', [0, -0.08 * k, -0.18 * k], 14, 3, 0.8);
  const t2 = addSpring(c, 'tail2', t1, [0, -0.06 * k, -0.18 * k], 11, 2.6, 1.0);
  let pts: V3[];
  let r: (t: number) => [number, number];
  let mat: MatName = 'scale';
  let paint: ((t: number, a: number) => number) | undefined;
  if (Tl.style === 'dragon') {
    pts = [v3(0, 0.02, 0.04), v3(0, -0.08 * k, -0.18 * k), v3(0.05 * k, -0.2 * k, -0.38 * k), v3(0.16 * k, -0.3 * k, -0.5 * k), v3(0.3 * k, -0.34 * k, -0.52 * k)];
    r = (t) => { const rr = (0.075 * (1 - t) + 0.006) * k * c.B.lw; return [rr, rr * 0.85]; };
    paint = (t, a) => (Math.sin(a) < -0.4 ? shadeHex(col, 0.35) : shadeHex(col, -0.1 * t));
  } else if (Tl.style === 'wolf') {
    pts = [v3(0, 0.02, 0.02), v3(0, -0.04 * k, -0.15 * k), v3(0.03 * k, -0.16 * k, -0.28 * k), v3(0.06 * k, -0.3 * k, -0.32 * k)];
    r = (t) => { const rr = (0.025 + 0.06 * Math.sin(Math.min(1, t * 1.1) * PI * 0.9)) * k; return [rr, rr]; };
    mat = 'fur';
    paint = (t) => (t > 0.8 ? 0xf2f0ea : mixHex(col, shadeHex(col, 0.2), t));
  } else {
    pts = [v3(0, 0.02, 0.02), v3(0, -0.12 * k, -0.12 * k), v3(0.05 * k, -0.3 * k, -0.2 * k), v3(0.12 * k, -0.42 * k, -0.18 * k)];
    r = () => [0.014 * k, 0.014 * k];
    mat = 'fur';
  }
  const g = tube(pts, { r, radial: 10, segs: 16, paint, ref: v3(0, 1, 0) });
  const p1 = rb.wpos(t1), p2 = rb.wpos(t2);
  const chain = { bones: ['tail', t1, t2], planes: [{ o: p1, n: v3(0, -0.4, -1).normalize(), r: 0.08 * k }, { o: p2, n: v3(0, -0.3, -1).normalize(), r: 0.08 * k }] };
  rb.add('tail', g, paint ? null : col, { chain, mat });
  if (Tl.style === 'dragon') {
    // dorsal spines
    const curve = new THREE.CatmullRomCurve3(pts);
    for (let i = 1; i < 7; i++) {
      const t = i / 7;
      const p = curve.getPointAt(t), d = curve.getTangentAt(t);
      const up = v3(0, 1, 0).addScaledVector(d, -d.y).normalize();
      const sp = orient(G.cone(0.02 * k * (1 - t * 0.6), 0.06 * k * (1 - t * 0.5), 5), p.clone().addScaledVector(up, r(t)[1] * 0.8), up.clone().addScaledVector(d, -0.6), d);
      rb.add('tail', sp, c.s.horns?.color ?? shadeHex(col, 0.4), { chain, mat: 'bone' });
    }
  } else if (Tl.style === 'lion') {
    const tp = pts[pts.length - 1];
    rb.add('tail', blob(0.04 * k, 0.06 * k, 0.04 * k, 10, 8, (d) => 0.15 * Math.sin(d.x * 8 + d.y * 6)), shadeHex(col, -0.3), { pos: [tp.x, tp.y, tp.z], chain, mat: 'fur' });
  }
}

// ====================================================================== ghost wisp
function buildWisp(c: Ctx): void {
  const { k, rb, hipY } = c;
  const w1 = addSpring(c, 'wisp1', 'hips', [0, -0.25 * k, -0.04], 8, 2.2, 1.2);
  const col = c.s.torso.color;
  const pts = [v3(0, hipY + 0.05 * k, 0), v3(0, hipY - 0.2 * k, -0.02), v3(0.04, hipY - 0.42 * k, -0.08), v3(-0.04, hipY - 0.55 * k, -0.2), v3(-0.1, hipY - 0.58 * k, -0.34)];
  const g = tube(pts, {
    r: (t) => { const rr = 0.16 * (1 - t) * (1 - t * 0.3) + 0.01; return [rr * 1.1 * c.B.hip, rr * c.B.depth]; },
    radial: 14, segs: 14, caps: [false, true],
    paint: (t) => mixHex(mixHex(col, c.glow, 0.25), c.glow, t * 0.7),
  });
  rb.add('hips', g, null, { world: true, kind: 'ghost', chain: { bones: ['hips', w1], planes: [{ o: rb.wpos(w1), n: v3(0, -1, 0), r: 0.12 * k }] } });
}

// ====================================================================== orbiting shards
function buildShards(c: Ctx, col: number): void {
  const o = ensureOrbit(c);
  const k = c.k;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    const r = 0.44 * k;
    const g = G.oct(0.04 * k);
    c.rb.add(o, g, i % 2 ? col : mixHex(col, 0xffffff, 0.35), { pos: [Math.cos(a) * r, (i % 3 - 1) * 0.1 * k, Math.sin(a) * r], rot: [0.3 * i, a, 0.5], scl: [0.55, 1.6, 0.55], kind: 'glow' });
  }
}

// ====================================================================== extras
function buildExtras(c: Ctx, ex: Set<string>): void {
  const { s, k, rb, hipY: Y0, head } = c;
  const has = (e: string) => ex.has(e);
  const R = head.R;

  if (has('scarf')) {
    const col = s.accent2 ?? 0x7ff3ff;
    const y = Y0 + 0.575 * k;
    // wrapped roll around the neck
    const nb = rb.wpos('neck');
    const nr = 0.052 * c.B.neck * (0.75 + 0.25 * c.hs) + 0.04;
    const ring: V3[] = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * PI * 2;
      ring.push(v3(Math.sin(a) * nr * 1.12, nb.y + 0.0 * k - Math.cos(a) * 0.012 * k, Math.cos(a) * nr * 1.05 + 0.008));
    }
    rb.add('torso', tube([...ring, ring[0], ring[1]], { r: () => [0.03 * k, 0.026 * k], radial: 8, segs: 32, ref: v3(0, 1, 0), caps: [false, false], paint: (t) => (Math.abs(Math.sin(t * PI * 10)) < 0.2 ? shadeHex(col, -0.18) : col) }), null, { world: true, mat: 'cloth' });
    rb.add('torso', blob(0.04 * k, 0.035 * k, 0.03 * k, 10, 8), col, { world: true, pos: [0.04 * k, nb.y - 0.01 * k, nr + 0.01], mat: 'cloth' });
    // trailing ends from the back of the neck
    const zb = ringAt(c.rings, y).zb;
    rb.bone('scarf', 'torso', [0.03, y - c.torsoY, -(zb + 0.02)]);
    const e1 = addSpring(c, 'scarfE1', 'scarf', [0, -0.08 * k, -0.08 * k], 10, 2.4, 1.3);
    const sc0 = rb.wpos('scarf');
    for (const [dx, len, wv] of [[0.02, 0.5, 1], [-0.03, 0.36, -1]] as Array<[number, number, number]>) {
      const L = len * k;
      const g = sheet((u, v, out) => {
        const t = 1 - v;
        const wd = 0.06 * k * (1 - 0.15 * t);
        out.set(sc0.x + dx + (0.5 - u) * wd + Math.sin(t * 3 + wv) * 0.03 * t, sc0.y - t * L * 0.55, sc0.z - t * L * 0.75 - 0.01 * Math.sin(u * PI));
      }, { nu: 2, nv: 7, thick: 0.006, paintOuter: (_u, v) => (v < 0.08 ? shadeHex(col, 0.35) : col), paintInner: () => shadeHex(col, -0.25) });
      rb.add('scarf', g, null, { world: true, chain: { bones: ['scarf', e1], planes: [{ o: rb.wpos(e1), n: v3(0, -0.55, -0.8).normalize(), r: 0.08 * k }] }, mat: 'cloth' });
    }
  }

  if (has('coatTails') && s.torso.style !== 'coat') {
    for (const sx of [-1, 1]) {
      const b = addSpring(c, sx < 0 ? 'coatR' : 'coatL', 'hips', [sx * 0.07, -0.1 * k, -0.14], 14, 3, 0.9);
      panel(c, { x: sx * 0.07, yTop: Y0 + 0.04 * k, yBot: Y0 - c.thigh * 1.2, wTop: 0.1, wBot: 0.08, front: false, col: s.torso.color, trim: c.trim, point: true, weights: (p) => { const w = clamp01((Y0 - p.y) / (c.thigh * 0.8)); return [['hips', 1 - w], [b, w]]; } });
    }
  }

  if (has('tabard')) {
    const col = s.torso.accent ?? s.accent2 ?? 0x2b4fa0;
    panel(c, { x: 0, yTop: Y0 + 0.2 * k, yBot: Y0 - c.thigh * 0.95, wTop: 0.15, wBot: 0.17, front: true, col, trim: c.trim, emblem: c.trim, point: true, curve: 0.05 });
    panel(c, { x: 0, yTop: Y0 + 0.2 * k, yBot: Y0 - c.thigh * 0.9, wTop: 0.16, wBot: 0.18, front: false, col, trim: c.trim, point: true, curve: 0.05 });
  }
  if (has('loincloth')) {
    const col = s.accent2 ?? shadeHex(s.legs.color, -0.2);
    panel(c, { x: 0, yTop: Y0 + 0.04 * k, yBot: Y0 - c.thigh * 0.7, wTop: 0.12, wBot: 0.1, front: true, col, tatter: 0.1, curve: 0.04 });
    panel(c, { x: 0, yTop: Y0 + 0.04 * k, yBot: Y0 - c.thigh * 0.6, wTop: 0.13, wBot: 0.11, front: false, col, tatter: 0.1, curve: 0.04 });
  }

  if (has('lionMantle') || has('furCollar')) {
    const col = has('lionMantle') ? (s.accent2 ?? 0xc08a3a) : (s.shoulders?.style === 'fur' ? s.shoulders.color : 0xd9cdb8);
    const tip = shadeHex(col, has('lionMantle') ? -0.25 : 0.25);
    const y = Y0 + 0.555 * k;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * PI * 2 + 0.1;
      const p0 = onBody(c, y, a, 0.01);
      const outD = v3(p0.x, 0, p0.z).normalize();
      const L = (has('lionMantle') ? 0.13 : 0.09) * k * (0.8 + 0.4 * hash(i));
      const g = lock([p0, p0.clone().addScaledVector(outD, L * 0.5).add(v3(0, L * 0.2, 0)), p0.clone().addScaledVector(outD, L * 0.9).add(v3(0, -L * 0.45, 0))], 0.085 * k, 0.04 * k, col, tip, 1.1);
      rb.add('torso', g, null, { world: true, mat: 'fur' });
    }
  }

  if (has('mantle')) {
    const col = s.accent2 ?? shadeHex(s.torso.color, -0.15);
    const y0 = Y0 + 0.6 * k;
    const rs: Ring[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const y = y0 - t * 0.2 * k;
      const r = ringAt(c.rings, Math.min(Y0 + 0.585 * k, y));
      rs.push({ y, rx: r.rx + 0.02 + t * 0.1 * k * c.B.sh, zf: r.zf + 0.02 + t * 0.04, zb: r.zb + 0.02 + t * 0.06, p: 2.2 });
    }
    rb.add('torso', loft(rs.reverse(), { radial: 22, sub: 1, capTop: false, capBottom: false, paint: (p) => (p.y < y0 - 0.185 * k ? c.trim : col) }), null, { world: true, mat: 'velvet' });
  }

  if (has('hood')) {
    const col = s.cape?.color ?? shadeHex(s.torso.color, -0.1);
    const y = Y0 + 0.58 * k;
    const zb = ringAt(c.rings, y).zb;
    const g = blob(0.13 * k * c.B.sh, 0.09 * k, 0.07 * k, 12, 8, (d) => (d.y > 0.3 ? -0.2 * d.y : 0));
    rb.add('torso', g, col, { world: true, pos: [0, y - 0.03 * k, -(zb + 0.04 * k)], rot: [-0.3, 0, 0], mat: 'cloth' });
    rb.add('torso', tube([onBody(c, y, PI / 2 - 1.3, 0.02), onBody(c, y + 0.02, -PI / 2, 0.06), onBody(c, y, PI / 2 + 1.3, 0.02)], { r: 0.03 * k, radial: 8, segs: 12 }), shadeHex(col, -0.08), { world: true, mat: 'cloth' });
  }

  if (has('quiver')) {
    const y = Y0 + 0.34 * k;
    const zb = ringAt(c.rings, y).zb;
    const col = s.belt ?? 0x5a3a22;
    const at = v3(-0.04, y - c.torsoY, -(zb + 0.04));
    rb.add('torso', G.cyl(0.042 * k, 0.034 * k, 0.4 * k, 12), col, { pos: [at.x, at.y, at.z], rot: [0.12, 0, 0.45], mat: 'leather' });
    rb.add('torso', G.torus(0.043 * k, 0.006, 4, 14), 0xd8b060, { pos: [at.x - 0.085 * k, at.y + 0.17 * k, at.z + 0.02 * k], rot: [PI / 2 + 0.12, 0.45, 0], mat: 'gold' });
    for (let i = 0; i < 4; i++) {
      const ox = (i - 1.5) * 0.016;
      const base = v3(at.x - 0.09 * k + ox, at.y + 0.2 * k, at.z + 0.02 * k + (i % 2) * 0.012);
      rb.add('torso', G.cyl(0.004, 0.004, 0.12 * k, 4), 0x8a6a40, { pos: [base.x, base.y, base.z], rot: [0.12, 0, 0.45], mat: 'wood' });
      const f = leaf(0.06 * k, 0.03 * k, { nu: 2, nv: 3, paint: () => (i % 2 ? 0xf2f0ea : (s.accent2 ?? 0x3aa060)) });
      orient(f, v3(base.x - 0.028 * k, base.y + 0.045 * k, base.z), v3(-0.42, 0.9, 0.1), v3(0, 0, -1));
      rb.add('torso', f, null, { mat: 'feather' });
    }
    strap(c, [[Y0 + 0.53 * k, PI / 2 - 1.15], [Y0 + 0.4 * k, PI / 2 - 0.3], [Y0 + 0.2 * k, PI / 2 + 0.5], [Y0 + 0.12 * k, PI / 2 + 1.3]], 0.016, 0.014 * k, shadeHex(col, -0.1));
  }

  if (has('satchel')) {
    const col = s.belt ?? 0x6b4a2b;
    const p = onBody(c, Y0 + 0.0 * k, PI / 2 - 1.5, 0.05);
    rb.add('hips', G.box(0.12 * k, 0.1 * k, 0.05, 0.35), col, { world: true, pos: [p.x, p.y, p.z], rot: [0, -0.15, 0], weightFn: () => [['hips', 1]], mat: 'leather' });
    rb.add('hips', G.box(0.124 * k, 0.05 * k, 0.054, 0.35), shadeHex(col, -0.15), { world: true, pos: [p.x, p.y + 0.03 * k, p.z + 0.002], rot: [0, -0.15, 0], mat: 'leather' });
    strap(c, [[Y0 + 0.53 * k, PI / 2 + 1.1], [Y0 + 0.4 * k, PI / 2 + 0.25], [Y0 + 0.2 * k, PI / 2 - 0.55], [Y0 + 0.04 * k, PI / 2 - 1.4]], 0.016, 0.012 * k, shadeHex(col, -0.12));
  }

  if (has('beads')) {
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = PI / 2 + ((i / (n - 1)) - 0.5) * 2.6;
      const yy = Y0 + 0.555 * k - 0.11 * k * Math.cos((a - PI / 2) * 0.6) ;
      const p = onBody(c, yy, a, 0.022);
      rb.add('torso', G.sphere(i === Math.floor(n / 2) ? 0.022 * k : 0.014 * k, 8, 6), i === Math.floor(n / 2) ? (s.accent2 ?? 0xc0303a) : 0x3a2418, { world: true, pos: [p.x, p.y, p.z], mat: i === Math.floor(n / 2) ? 'gem' : 'wood' });
    }
  }

  if (has('bones')) {
    for (let i = 0; i < 5; i++) {
      const a = PI / 2 + (i - 2) * 0.35;
      const p = onBody(c, Y0 + 0.5 * k - Math.abs(i - 2) * 0.025 * k, a, 0.02);
      rb.add('torso', G.capsule(0.009 * k, 0.05 * k, 4), 0xe9e2cc, { world: true, pos: [p.x, p.y - 0.02 * k, p.z], rot: [0.2, 0, (i - 2) * 0.2], mat: 'bone' });
    }
    // small skull on the belt
    const p = onBody(c, Y0 + 0.02 * k, PI / 2 - 0.7, 0.05);
    rb.add('hips', blob(0.038 * k, 0.036 * k, 0.034 * k, 10, 8), 0xe9e2cc, { world: true, pos: [p.x, p.y, p.z], mat: 'bone' });
    for (const sx of [-1, 1]) rb.add('hips', G.sphere(0.008 * k, 6, 4), 0x120a0a, { world: true, pos: [p.x + sx * 0.013 * k, p.y + 0.005, p.z + 0.03 * k], mat: 'stone' });
  }

  if (has('chains')) {
    const col = 0x8a8f98;
    const path: V3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      path.push(onBody(c, Y0 + (0.52 - 0.42 * t) * k, PI / 2 + 1.1 - 2.4 * t, 0.025));
    }
    const curve = new THREE.CatmullRomCurve3(path);
    const n = 18;
    for (let i = 0; i < n; i++) {
      const p = curve.getPointAt(i / n), d = curve.getTangentAt(i / n);
      const g = G.torus(0.014 * k, 0.0045 * k, 4, 8);
      orient(g, p, d, i % 2 ? v3(0, 0, 1) : v3(1, 0, 0));
      rb.add('hips', g, col, { world: true, chain: c.torsoChain, mat: 'darkmetal' });
    }
    // dangling chain from the left wrist
    for (let i = 0; i < 5; i++) {
      const g = G.torus(0.012 * k, 0.004 * k, 4, 8);
      rb.add('foreL', g, col, { pos: [0.02, -c.fore * 0.7 - i * 0.022 * k, 0.02], rot: [0, i % 2 ? PI / 2 : 0, 0], mat: 'darkmetal' });
    }
  }

  if (has('lavaCracks')) {
    const glow = c.glow;
    for (let i = 0; i < 9; i++) {
      const a0 = PI / 2 + (hash(i * 3.1) - 0.5) * 2.2;
      const y0 = Y0 + (0.12 + hash(i * 5.7) * 0.38) * k;
      const pts: V3[] = [];
      let a = a0, y = y0;
      for (let j = 0; j < 4; j++) {
        pts.push(onBody(c, y, a, 0.0015));
        a += (hash(i * 13 + j) - 0.5) * 0.35;
        y += (hash(i * 17 + j * 3) - 0.5) * 0.07 * k;
      }
      rb.add('hips', tube(pts, { r: (t) => 0.0045 * (1 - t * 0.6) + 0.001, radial: 4, segs: 8, linear: true }), glow, { world: true, chain: c.torsoChain, kind: 'glow' });
    }
    for (const side of ['R', 'L'] as const) for (let j = 0; j < 2; j++) {
      const sx = side === 'R' ? -1 : 1;
      rb.add(`fore${side}`, tube([v3(sx * 0.04, -0.05 - j * 0.08, 0.02), v3(sx * 0.045, -0.09 - j * 0.08, 0.0), v3(sx * 0.04, -0.12 - j * 0.08, -0.02)], { r: 0.004, radial: 4, segs: 5 }), glow, { kind: 'glow' });
    }
  }

  if (has('bandages')) {
    for (const side of ['R', 'L'] as const) {
      const g = tube([v3(0, -c.fore * 0.25, 0), v3(0, -c.fore * 0.95, 0.004)], {
        r: (t) => (0.047 - 0.008 * t) * c.B.lw + 0.004, radial: 12, segs: 10, caps: [false, false],
        paint: (t, a) => (Math.abs(Math.sin(t * 30 + a * 0.5)) < 0.2 ? 0xc8c0ae : 0xeee8da),
      });
      rb.add(`fore${side}`, g, null, { mat: 'cloth' });
    }
    if (s.bareArm) {
      // sarashi chest wrap on the bared side
      band(c, Y0 + 0.36 * k, 0.12 * k, 0.003, (p) => (Math.abs(Math.sin(p.y * 260)) < 0.18 ? 0xcfc6b2 : 0xf0ebe0), 'cloth', 0.002);
    }
  }

  if (has('strawHat')) {
    // sandogasa slung on the back
    const y = Y0 + 0.42 * k;
    const zb = ringAt(c.rings, y).zb;
    const g = G.lathe([[0.004, 0.11], [0.06, 0.085], [0.16, 0.035], [0.25, -0.005], [0.255, -0.012], [0.004, 0.03]].map(([x, yy]) => [x * k, yy * k] as [number, number]), 20);
    rb.add('torso', g, 0xd9c48a, { world: true, pos: [0, y, -(zb + 0.06 * k)], rot: [-PI / 2 + 0.25, 0, 0.15], mat: 'paper' });
    strap(c, [[Y0 + 0.555 * k, PI / 2 - 1.2], [Y0 + 0.56 * k, PI / 2], [Y0 + 0.555 * k, PI / 2 + 1.2]], 0.02, 0.004, 0x8a2a20, 'cloth');
  }

  if (has('crest')) {
    const p = onBody(c, Y0 + 0.43 * k, PI / 2, 0.03);
    rb.add('torso', G.torus(0.04 * k, 0.008 * k, 5, 16), c.trim, { world: true, pos: [p.x, p.y, p.z], mat: 'gold' });
    rb.add('torso', G.oct(0.034 * k), c.glow, { world: true, pos: [p.x, p.y, p.z + 0.004], scl: [0.9, 1.2, 0.5], kind: 'glow' });
  }
  if (has('gem')) {
    const p = onBody(c, Y0 + 0.565 * k, PI / 2, 0.03);
    rb.add('torso', G.oct(0.022 * k), s.accent2 ?? c.glow, { world: true, pos: [p.x, p.y, p.z], scl: [0.9, 1.2, 0.6], mat: 'gem', emit: 0.4 });
  }
  if (has('collar')) {
    const y = Y0 + 0.585 * k;
    const col = s.torso.trim ?? shadeHex(s.torso.color, 0.2);
    rb.add('hips', loft([ringOff(c, y - 0.02 * k, 0.014), ringOff(c, y + 0.06 * k, 0.04)], { radial: 20, sub: 1, capTop: false, capBottom: false, paint: () => col }), null, { world: true, chain: c.torsoChain, mat: 'velvet' });
  }

  if (has('bell')) {
    const p = onBody(c, Y0 + 0.03 * k, PI / 2 + 0.6, 0.06);
    rb.add('hips', G.lathe([[0.001, 0.05], [0.02, 0.048], [0.028, 0.02], [0.04, -0.02], [0.044, -0.03], [0.001, -0.03]].map(([x, y]) => [x * k * 1.1, y * k * 1.1] as [number, number]), 14), 0x6f8a7a, { world: true, pos: [p.x, p.y - 0.06 * k, p.z], weightFn: () => [['hips', 1]], mat: 'dull' });
    rb.add('hips', G.cyl(0.004, 0.004, 0.06 * k, 4), 0x8a2a20, { world: true, pos: [p.x, p.y - 0.01 * k, p.z], mat: 'cloth' });
  }

  if (has('feathers')) {
    for (let i = 0; i < 3; i++) {
      const g = leaf(0.15 * k, 0.04 * k, { nu: 2, nv: 4, ridge: 0.05, paint: (_u, v) => mixHex(i === 1 ? 0xf2f0ea : (s.accent2 ?? 0xc04030), 0x2a2a2a, v * v * 0.6) });
      orient(g, v3(R * 0.82, head.hc + R * 0.1, -R * 0.3 - i * 0.02), v3(0.35 + i * 0.15, 0.6, -0.5 + i * 0.25), v3(1, 0, 0));
      rb.add('head', g, null, { mat: 'feather' });
    }
  }

  if (has('tusks')) {
    for (const sx of [-1, 1]) {
      const p = v3(), n = v3();
      head.surface(sx * R * 0.34, head.mouthY - head.RY * 0.08, p, n);
      rb.add('head', tube([p.clone().add(v3(0, -0.01, -0.01)), p.clone().add(v3(sx * 0.01, 0.025 * c.hs, 0.02)), p.clone().add(v3(sx * 0.016, 0.05 * c.hs, 0.012))], { r: (t) => 0.013 * c.hs * (1 - t * 0.9), radial: 6, segs: 6 }), 0xf2ead2, { mat: 'bone' });
    }
  }
  if (has('warpaint')) {
    const col = s.accent2 ?? 0xc0303a;
    for (const sx of [-1, 1]) for (let i = 0; i < 2; i++) {
      const p = v3(), n = v3();
      head.surface(sx * R * (0.55 + i * 0.05), head.eyesY - head.RY * (0.3 + i * 0.12), p, n);
      const g = blob(R * 0.2, R * 0.03, 0.003, 8, 4);
      orient(g, p.clone().addScaledVector(n, 0.002), v3(sx * 0.95, -0.3, 0), n);
      rb.add('head', g, col, { mat: 'paint' });
    }
  }

  if (has('mask') && !has('kitsune')) {
    // cloth half-mask over the lower face
    const col = s.accent2 ?? 0x1c1a22;
    const g = sphere(16, 6, (d, o) => { head.fn(d, o); o.sub(v3(0, head.hc, 0)).multiplyScalar(1.05).add(v3(0, head.hc, 0)); }, { thetaStart: PI * 0.58, thetaEnd: () => PI * 0.9, phiStart: -PI * 0.55, phiLen: PI * 1.1 });
    rb.add('head', g, col, { mat: 'cloth' });
  }
  if (has('kitsune')) {
    // fox mask worn on the side of the head
    const g = sphere(12, 9, (d, o) => {
      const snout = Math.max(0, d.z) * Math.exp(-Math.pow((d.y + 0.2) / 0.5, 2));
      o.set(d.x * R * 0.48, d.y * R * 0.55, d.z * R * 0.22 + snout * R * 0.3);
    }, { paint: (d) => (d.z > 0.3 && ((Math.abs(Math.abs(d.x) - 0.35) < 0.1 && d.y > -0.05 && d.y < 0.3) || (d.y < -0.6 && d.z > 0.6)) ? 0xd02030 : 0xf6f2ea) });
    const at = v3(R * 0.78, head.hc + R * 0.35, R * 0.05);
    rb.add('head', g, null, { pos: [at.x, at.y, at.z], rot: [0, 1.2, 0.35], mat: 'lacquer' });
    for (const sx of [-1, 1]) rb.add('head', G.cone(R * 0.12, R * 0.3, 4), 0xf6f2ea, { pos: [at.x + 0.005, at.y + R * 0.5, at.z + sx * R * 0.2], rot: [sx * 0.3, 0, -0.35], mat: 'lacquer' });
    rb.add('head', G.torus(R * 0.4, 0.003, 3, 16), 0xd02030, { pos: [at.x - 0.01, at.y, at.z], rot: [0, 1.2 + PI / 2, 0], mat: 'cloth' });
  }

  if (has('bearPelt')) {
    const col = s.shoulders?.color ?? 0x5a3c26;
    // bear head as a hood: skull dome, snout over the brow, ears, glinting eyes, fangs
    const gHead = sphere(16, 10, (d, o) => { head.fn(d, o); o.sub(v3(0, head.hc, 0)).multiplyScalar(1.22).add(v3(0, head.hc + head.RY * 0.1, -0.01)); }, { thetaEnd: (phi) => PI * (0.36 + 0.24 * (1 - Math.cos(phi)) / 2) });
    rb.add('head', gHead, col, { mat: 'fur' });
    const sn = v3(0, head.hc + head.RY * 0.72, head.RZ * 0.85);
    rb.add('head', blob(R * 0.42, R * 0.3, R * 0.5, 12, 8, (d) => 0.1 * Math.max(0, d.z)), shadeHex(col, 0.08), { pos: [sn.x, sn.y, sn.z], rot: [0.25, 0, 0], mat: 'fur' });
    rb.add('head', blob(R * 0.15, R * 0.1, R * 0.1, 8, 6), 0x1a1210, { pos: [sn.x, sn.y + R * 0.06, sn.z + R * 0.48], mat: 'leather' });
    for (const sx of [-1, 1]) {
      rb.add('head', blob(R * 0.2, R * 0.2, R * 0.08, 10, 6), shadeHex(col, -0.1), { pos: [sx * R * 0.72, head.hc + head.RY * 1.05, -R * 0.05], rot: [0, 0, -sx * 0.4], mat: 'fur' });
      rb.add('head', G.sphere(R * 0.05, 6, 4), 0xffb040, { pos: [sx * R * 0.26, sn.y + R * 0.18, sn.z + R * 0.12], kind: 'glow' });
      rb.add('head', G.cone(R * 0.05, R * 0.18, 5), 0xf2ead2, { pos: [sx * R * 0.28, sn.y - R * 0.32, sn.z + R * 0.15], rot: [PI + 0.15, 0, 0], mat: 'bone' });
    }
    // pelt draped over the shoulders with paws on the chest
    const y = Y0 + 0.56 * k;
    const rs: Ring[] = [];
    for (let i = 0; i <= 3; i++) {
      const t = i / 3;
      const r = ringAt(c.rings, y - t * 0.08 * k);
      rs.push({ y: y + 0.03 * k - t * 0.15 * k, rx: r.rx + 0.03 + t * 0.07 * c.B.sh, zf: r.zf + 0.02 + t * 0.02, zb: r.zb + 0.03 + t * 0.06, p: 2.2 });
    }
    rb.add('torso', loft(rs.reverse(), { radial: 20, sub: 1, capTop: false, capBottom: false, paint: (p, a) => shadeHex(col, -0.08 * Math.abs(Math.sin(a * 7 + p.y * 30))) }), null, { world: true, mat: 'fur' });
    for (const sx of [-1, 1]) {
      const p = onBody(c, Y0 + 0.44 * k, PI / 2 - sx * 0.55, 0.035);
      rb.add('torso', blob(0.045 * k, 0.06 * k, 0.03 * k, 10, 8), col, { world: true, pos: [p.x, p.y, p.z], mat: 'fur' });
      for (let i = -1; i <= 1; i++) rb.add('torso', G.cone(0.007 * k, 0.03 * k, 4), 0xf2ead2, { world: true, pos: [p.x + i * 0.016 * k, p.y - 0.06 * k, p.z + 0.012], rot: [PI, 0, 0], mat: 'bone' });
    }
  }

  if (has('sunburst')) {
    // radiant halo behind the head (hdr, blooms)
    const hc = head.hc + head.RY * 0.1;
    const z = -head.RZ * 1.25;
    const col = s.accent2 ?? 0xffd27a;
    rb.add('head', G.torus(R * 1.35, 0.008 * c.hs, 4, 40), col, { pos: [0, hc, z], kind: 'glow' });
    rb.add('head', G.torus(R * 1.12, 0.004 * c.hs, 3, 36), mixHex(col, 0xffffff, 0.5), { pos: [0, hc, z], kind: 'glow' });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * PI * 2;
      const L = (i % 2 ? 0.1 : 0.2) * c.hs;
      const g = G.cone(0.016 * c.hs, L, 4);
      g.scale(1, 1, 0.3);
      g.translate(0, L / 2 + R * 1.38, 0);
      g.rotateZ(a);
      g.translate(0, hc, z);
      rb.add('head', g, col, { kind: 'glow' });
    }
  }

  if (has('moon')) {
    const o = ensureOrbit(c);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 16; i++) { const a = -PI * 0.8 + (i / 16) * PI * 1.6; pts.push([Math.cos(a) * 0.12 * k, Math.sin(a) * 0.12 * k]); }
    for (let i = 1; i < 16; i++) { const a = PI * 0.73 - (i / 16) * PI * 1.46; pts.push([(-0.035 + Math.cos(a) * 0.094) * k, Math.sin(a) * 0.094 * k]); }
    const g = G.shape(pts, 0.02 * k, 0.006, 4);
    rb.add(o, g, 0x1a1428, { pos: [-0.5 * k, 0.26 * k, -0.1 * k], rot: [0, 0.6, 0.3], mat: 'lacquer' });
    rb.add(o, G.torus(0.135 * k, 0.004, 3, 24, PI * 1.5), s.accent2 ?? c.glow, { pos: [-0.5 * k, 0.26 * k, -0.1 * k], rot: [0, 0.6, 0.3 - PI * 0.75], kind: 'glow' });
  }

  if (has('ofuda')) {
    const o = ensureOrbit(c);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2 + 0.3;
      const r = 0.42 * k;
      const pos: [number, number, number] = [Math.cos(a) * r, (i % 2 ? 0.08 : -0.06) * k + 0.08 * k, Math.sin(a) * r];
      rb.add(o, G.box(0.055 * k, 0.13 * k, 0.004, 0.1), 0xf4ecd4, { pos, rot: [0.1 * (i % 3), -a + PI / 2, 0.15 * (i % 2 ? 1 : -1)], mat: 'paper', emit: 0.12 });
      rb.add(o, G.box(0.012 * k, 0.09 * k, 0.006, 0.1), 0xd02030, { pos, rot: [0.1 * (i % 3), -a + PI / 2, 0.15 * (i % 2 ? 1 : -1)], kind: 'glow' });
    }
  }

  if (has('stars')) {
    const o = ensureOrbit(c);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * PI * 2;
      const r = (0.36 + 0.1 * hash(i)) * k;
      rb.add(o, G.oct(0.018 * k), i % 2 ? 0xfff2b0 : (s.accent2 ?? 0xb8a0ff), { pos: [Math.cos(a) * r, (hash(i * 3) - 0.3) * 0.5 * k, Math.sin(a) * r], scl: [0.5, 1.4, 0.5], kind: 'glow' });
    }
  }

  if (has('sigil')) {
    // glowing Sigilbearer mark on the back of the left hand + wrist ring
    const g = G.torus(0.028 * k, 0.004, 3, 18);
    rb.add('handL', g, c.glow, { pos: [0.02 * k, -0.05 * k, 0.0], rot: [0, PI / 2, 0], kind: 'glow' });
    rb.add('handL', G.oct(0.016 * k), c.glow, { pos: [0.024 * k, -0.05 * k, 0.0], scl: [0.4, 1.3, 1], kind: 'glow' });
    rb.add('foreL', G.torus(0.05 * c.B.lw * k, 0.003, 3, 18), c.glow, { pos: [0, -c.fore * 0.85, 0], rot: [PI / 2, 0, 0], kind: 'glow' });
  }

  void hslHex;
}
