/**
 * Sculpting primitives for the miniatures: lofted bodies, elliptical tapered tubes along
 * curves (limbs, hair locks, horns, tails), deformable spheres (heads, muscles, skulls),
 * thick parametric sheets (capes, skirts, wing membranes, feathers) and bladed extrusions.
 * Everything is generated indexed without seams so normals come out smooth.
 */
import * as THREE from 'three';

const _v = new THREE.Vector3();
const _c = new THREE.Color();

export type V3 = THREE.Vector3;
export const v3 = (x = 0, y = 0, z = 0): V3 => new THREE.Vector3(x, y, z);

function build(pos: number[], idx: number[], col?: number[] | null, normals = true): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  if (normals) g.computeVertexNormals();
  return g;
}

function pushCol(col: number[] | null, hex: number): void {
  if (!col) return;
  _c.setHex(hex);
  col.push(_c.r, _c.g, _c.b);
}

/** Concatenate indexed geometries (position, normal, optional color). */
export function concat(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const hasCol = list.every((g) => !!g.attributes.color);
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = hasCol ? new Float32Array(nv * 3) : null;
  const idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const g of list) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array as Float32Array, vo * 3);
    nor.set(g.attributes.normal.array as Float32Array, vo * 3);
    if (col) col.set(g.attributes.color.array as Float32Array, vo * 3);
    if (g.index) {
      const a = g.index.array;
      for (let i = 0; i < a.length; i++) idx[io + i] = a[i] + vo;
      io += a.length;
    } else {
      for (let i = 0; i < n; i++) idx[io + i] = i + vo;
      io += n;
    }
    vo += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// ====================================================================== loft
export interface Ring {
  y: number;
  /** half width (x) */
  rx: number;
  /** front (+z) and back (-z) depth */
  zf: number;
  zb: number;
  /** centre offset */
  cx?: number;
  cz?: number;
  /** superellipse exponent (2 = ellipse, higher = boxier) */
  p?: number;
}

/** Point on a loft ring at angle a (0 = +x, PI/2 = +z front). */
export function ringPoint(r: Ring, a: number, out = new THREE.Vector3()): V3 {
  const c = Math.cos(a), s = Math.sin(a);
  const e = 2 / (r.p ?? 2);
  const x = Math.sign(c) * Math.pow(Math.abs(c), e) * r.rx;
  const z = Math.sign(s) * Math.pow(Math.abs(s), e) * (s >= 0 ? r.zf : r.zb);
  return out.set((r.cx ?? 0) + x, r.y, (r.cz ?? 0) + z);
}

/** Interpolated ring at height y (rings sorted by y, smooth Catmull-like blend). */
export function ringAt(rings: Ring[], y: number): Ring {
  if (y <= rings[0].y) return rings[0];
  for (let i = 1; i < rings.length; i++) {
    if (y <= rings[i].y) {
      const a = rings[i - 1], b = rings[i];
      let t = (y - a.y) / Math.max(1e-6, b.y - a.y);
      t = t * t * (3 - 2 * t);
      const L = (x: number | undefined, z: number | undefined, d: number) => (x ?? d) + ((z ?? d) - (x ?? d)) * t;
      return { y, rx: L(a.rx, b.rx, 0), zf: L(a.zf, b.zf, 0), zb: L(a.zb, b.zb, 0), cx: L(a.cx, b.cx, 0), cz: L(a.cz, b.cz, 0), p: L(a.p, b.p, 2) };
    }
  }
  return rings[rings.length - 1];
}

/**
 * Loft along +Y through rings. `sub` inserts smoothly interpolated rings between keys.
 * Caps close the ends with a slight dome.
 */
export function loft(rings: Ring[], o: { radial?: number; sub?: number; capTop?: number | false; capBottom?: number | false; paint?: (p: V3, a: number) => number } = {}): THREE.BufferGeometry {
  const R = o.radial ?? 20;
  const sub = o.sub ?? 2;
  const rs: Ring[] = [];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < sub; k++) rs.push(ringAt(rings, rings[i].y + ((rings[i + 1].y - rings[i].y) * k) / sub));
  }
  rs.push(rings[rings.length - 1]);
  const pos: number[] = [], idx: number[] = [], col: number[] | null = o.paint ? [] : null;
  const p = new THREE.Vector3();
  for (const r of rs) {
    for (let j = 0; j < R; j++) {
      const a = (j / R) * Math.PI * 2;
      ringPoint(r, a, p);
      pos.push(p.x, p.y, p.z);
      if (col && o.paint) pushCol(col, o.paint(p, a));
    }
  }
  for (let i = 0; i < rs.length - 1; i++) {
    for (let j = 0; j < R; j++) {
      const a = i * R + j, b = i * R + ((j + 1) % R), c = (i + 1) * R + j, d = (i + 1) * R + ((j + 1) % R);
      idx.push(a, c, b, b, c, d);
    }
  }
  const cap = (ri: number, dome: number, top: boolean) => {
    const r = rs[ri];
    const ci = pos.length / 3;
    p.set(r.cx ?? 0, r.y + dome * (top ? 1 : -1), r.cz ?? 0);
    pos.push(p.x, p.y, p.z);
    if (col && o.paint) pushCol(col, o.paint(p, 0));
    for (let j = 0; j < R; j++) {
      const a = ri * R + j, b = ri * R + ((j + 1) % R);
      if (top) idx.push(b, a, ci);
      else idx.push(a, b, ci);
    }
  };
  if (o.capTop !== false) cap(rs.length - 1, o.capTop ?? 0, true);
  if (o.capBottom !== false) cap(0, o.capBottom ?? 0, false);
  return build(pos, idx, col);
}

// ====================================================================== tube
export interface TubeOpts {
  radial?: number;
  segs?: number;
  /** radius at normalised arc length s: number, or [side (B axis), normal (N axis)] */
  r: number | ((s: number) => number | [number, number]);
  /** frame reference: the N axis leans toward this direction */
  ref?: V3 | ((s: number, p: V3) => V3);
  caps?: [boolean, boolean];
  paint?: (s: number, a: number) => number;
  /** rotate the cross-section (radians) along s */
  twist?: (s: number) => number;
  /** offset the cross-section centre along N (e.g. bulge a muscle forward) */
  shift?: (s: number) => [number, number];
  linear?: boolean;
}

/** Elliptical tapered tube along a Catmull-Rom curve through `pts`. */
export function tube(pts: V3[], opts: TubeOpts): THREE.BufferGeometry {
  const r0 = opts.r;
  const o = { ...opts, r: typeof r0 === 'number' ? () => r0 : r0 };
  const R = o.radial ?? 8;
  const S = o.segs ?? Math.max(6, pts.length * 4);
  const curve = o.linear ? new THREE.CurvePath<THREE.Vector3>() : new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
  if (o.linear) for (let i = 0; i < pts.length - 1; i++) (curve as THREE.CurvePath<THREE.Vector3>).add(new THREE.LineCurve3(pts[i], pts[i + 1]));
  const pos: number[] = [], idx: number[] = [], col: number[] | null = o.paint ? [] : null;
  const C = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3();
  const prevN = new THREE.Vector3(0, 0, 1);
  const refDefault = new THREE.Vector3(0, 0, 1);
  const centers: V3[] = [], tangents: V3[] = [];
  for (let i = 0; i <= S; i++) {
    const s = i / S;
    curve.getPointAt(s, C);
    curve.getTangentAt(s, T).normalize();
    const ref = o.ref ? (typeof o.ref === 'function' ? o.ref(s, C) : o.ref) : refDefault;
    N.copy(ref).addScaledVector(T, -ref.dot(T));
    if (N.lengthSq() < 1e-6) N.copy(prevN).addScaledVector(T, -prevN.dot(T));
    N.normalize();
    prevN.copy(N);
    B.crossVectors(T, N).normalize();
    const rr = o.r(s);
    const rx = typeof rr === 'number' ? rr : rr[0];
    const rz = typeof rr === 'number' ? rr : rr[1];
    const tw = o.twist ? o.twist(s) : 0;
    const sh = o.shift ? o.shift(s) : null;
    const cx = C.x + (sh ? N.x * sh[1] + B.x * sh[0] : 0), cy = C.y + (sh ? N.y * sh[1] + B.y * sh[0] : 0), cz = C.z + (sh ? N.z * sh[1] + B.z * sh[0] : 0);
    for (let j = 0; j < R; j++) {
      const a = (j / R) * Math.PI * 2 + tw;
      const ca = Math.cos(a) * rx, sa = Math.sin(a) * rz;
      pos.push(cx + B.x * ca + N.x * sa, cy + B.y * ca + N.y * sa, cz + B.z * ca + N.z * sa);
      if (col && o.paint) pushCol(col, o.paint(s, a));
    }
    centers.push(new THREE.Vector3(cx, cy, cz));
    tangents.push(T.clone());
  }
  for (let i = 0; i < S; i++) {
    for (let j = 0; j < R; j++) {
      const a = i * R + j, b = i * R + ((j + 1) % R), c = (i + 1) * R + j, d = (i + 1) * R + ((j + 1) % R);
      idx.push(a, c, b, b, c, d);
    }
  }
  const caps = o.caps ?? [true, true];
  const cap = (ring: number, center: V3, dir: V3, start: boolean) => {
    const ci = pos.length / 3;
    const rr = o.r(start ? 0 : 1);
    const rad = typeof rr === 'number' ? rr : Math.min(rr[0], rr[1]);
    _v.copy(center).addScaledVector(dir, rad * 0.55 * (start ? -1 : 1));
    pos.push(_v.x, _v.y, _v.z);
    if (col && o.paint) pushCol(col, o.paint(start ? 0 : 1, 0));
    for (let j = 0; j < R; j++) {
      const a = ring * R + j, b = ring * R + ((j + 1) % R);
      if (start) idx.push(a, b, ci);
      else idx.push(b, a, ci);
    }
  };
  if (caps[0]) cap(0, centers[0], tangents[0], true);
  if (caps[1]) cap(S, centers[S], tangents[S], false);
  return build(pos, idx, col);
}

// ====================================================================== deformable sphere
/**
 * Seamless UV sphere through a deformation `fn(dir, out)`. Directions use theta from +Y
 * (top) and phi around Y from +Z (front). `thetaEnd(phi)` < PI leaves the bottom open
 * (caps, hoods, hair shells).
 */
export function sphere(ws: number, hs: number, fn: (d: V3, out: V3) => void, o: { thetaEnd?: (phi: number) => number; thetaStart?: number; phiStart?: number; phiLen?: number; paint?: (d: V3, p: V3) => number } = {}): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], col: number[] | null = o.paint ? [] : null;
  const d = new THREE.Vector3(), p = new THREE.Vector3();
  const full = o.phiLen === undefined;
  const phi0 = o.phiStart ?? 0, phiL = o.phiLen ?? Math.PI * 2;
  const cols = full ? ws : ws + 1;
  const th0 = o.thetaStart ?? 0;
  const hasPole = th0 === 0;
  const closedBottom = !o.thetaEnd;
  // top pole
  if (hasPole) {
    d.set(0, 1, 0);
    fn(d, p);
    pos.push(p.x, p.y, p.z);
    if (col && o.paint) pushCol(col, o.paint(d, p));
  }
  const rowsStart = hasPole ? 1 : 0;
  const rowsEnd = closedBottom ? hs - 1 : hs;
  for (let i = rowsStart; i <= rowsEnd; i++) {
    for (let j = 0; j < cols; j++) {
      const phi = phi0 + (j / ws) * phiL;
      const te = o.thetaEnd ? o.thetaEnd(phi) : Math.PI;
      const th = th0 + ((te - th0) * i) / hs;
      d.set(Math.sin(th) * Math.sin(phi), Math.cos(th), Math.sin(th) * Math.cos(phi));
      fn(d, p);
      pos.push(p.x, p.y, p.z);
      if (col && o.paint) pushCol(col, o.paint(d, p));
    }
  }
  const off = hasPole ? 1 : 0;
  const rowIdx = (i: number, j: number) => off + (i - rowsStart) * cols + (full ? j % cols : j);
  const jmax = full ? ws : ws;
  if (hasPole) for (let j = 0; j < jmax; j++) idx.push(0, rowIdx(1, j), rowIdx(1, j + 1));
  for (let i = rowsStart; i < rowsEnd; i++) {
    for (let j = 0; j < jmax; j++) {
      const a = rowIdx(i, j), b = rowIdx(i, j + 1), c = rowIdx(i + 1, j), e = rowIdx(i + 1, j + 1);
      idx.push(a, c, b, b, c, e);
    }
  }
  if (closedBottom) {
    d.set(0, -1, 0);
    fn(d, p);
    const bi = pos.length / 3;
    pos.push(p.x, p.y, p.z);
    if (col && o.paint) pushCol(col, o.paint(d, p));
    for (let j = 0; j < jmax; j++) idx.push(rowIdx(rowsEnd, j), bi, rowIdx(rowsEnd, j + 1));
  }
  return build(pos, idx, col);
}

/** Ellipsoid blob helper (muscles, pads, gems) with optional per-direction bulge. */
export function blob(rx: number, ry: number, rz: number, ws = 12, hs = 9, bulge?: (d: V3) => number): THREE.BufferGeometry {
  return sphere(ws, hs, (d, out) => {
    const k = bulge ? 1 + bulge(d) : 1;
    out.set(d.x * rx * k, d.y * ry * k, d.z * rz * k);
  });
}

// ====================================================================== sheets
export interface SheetOpts {
  nu: number;
  nv: number;
  thick: number;
  paintOuter?: (u: number, v: number) => number;
  paintInner?: (u: number, v: number) => number;
  /** which boundary walls to build: [u=0, u=1, v=0, v=1] */
  walls?: [boolean, boolean, boolean, boolean];
  /** flip outward side */
  flip?: boolean;
}

/** Thick two-sided surface from a parametric function (u,v ∈ 0..1). */
export function sheet(fn: (u: number, v: number, out: V3) => void, o: SheetOpts): THREE.BufferGeometry {
  const { nu, nv } = o;
  const W = nu + 1;
  const outer: number[] = [], idx: number[] = [];
  const p = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    fn(i / nu, j / nv, p);
    outer.push(p.x, p.y, p.z);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    if (o.flip) idx.push(a, c, b, b, c, d);
    else idx.push(a, b, c, b, d, c);
  }
  const gO = build(outer, idx, o.paintOuter ? gridCol(nu, nv, o.paintOuter) : null);
  const nO = gO.attributes.normal.array as Float32Array;
  const inner: number[] = [];
  for (let k = 0; k < outer.length; k += 3) inner.push(outer[k] - nO[k] * o.thick, outer[k + 1] - nO[k + 1] * o.thick, outer[k + 2] - nO[k + 2] * o.thick);
  const idxI: number[] = [];
  for (let k = 0; k < idx.length; k += 3) idxI.push(idx[k], idx[k + 2], idx[k + 1]);
  const gI = build(inner, idxI, o.paintInner ? gridCol(nu, nv, o.paintInner) : o.paintOuter ? gridCol(nu, nv, o.paintOuter) : null);
  const parts = [gO, gI];
  // walls
  const walls = o.walls ?? [true, true, true, true];
  const edge = (list: number[], paintAt: (k: number) => [number, number]) => {
    const pos: number[] = [], wi: number[] = [], col: number[] | null = o.paintOuter ? [] : null;
    for (let k = 0; k < list.length; k++) {
      const vi = list[k];
      pos.push(outer[vi * 3], outer[vi * 3 + 1], outer[vi * 3 + 2], inner[vi * 3], inner[vi * 3 + 1], inner[vi * 3 + 2]);
      if (col && o.paintOuter) { const [u, v] = paintAt(k); const h = o.paintInner ? o.paintInner(u, v) : o.paintOuter(u, v); pushCol(col, o.paintOuter(u, v)); pushCol(col, h); }
    }
    for (let k = 0; k < list.length - 1; k++) {
      const a = k * 2, b = a + 1, c = a + 2, d = a + 3;
      if (o.flip) wi.push(a, c, b, b, c, d);
      else wi.push(a, b, c, b, d, c);
    }
    const g = build(pos, wi, col, false);
    // flat-ish normals: compute then fix orientation by testing against the sheet normal
    g.computeVertexNormals();
    return g;
  };
  const colU0: number[] = [], colU1: number[] = [], rowV0: number[] = [], rowV1: number[] = [];
  for (let j = 0; j <= nv; j++) { colU0.push(j * W); colU1.push(j * W + nu); }
  for (let i = 0; i <= nu; i++) { rowV0.push(i); rowV1.push(nv * W + i); }
  if (walls[0]) parts.push(edge(colU0.slice().reverse(), (k) => [0, 1 - k / nv]));
  if (walls[1]) parts.push(edge(colU1, (k) => [1, k / nv]));
  if (walls[2]) parts.push(edge(rowV0, (k) => [k / nu, 0]));
  if (walls[3]) parts.push(edge(rowV1.slice().reverse(), (k) => [1 - k / nu, 1]));
  return concat(parts);
}

function gridCol(nu: number, nv: number, f: (u: number, v: number) => number): number[] {
  const col: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pushCol(col, f(i / nu, j / nv));
  return col;
}

/**
 * Leaf / feather / petal / blade-like plate: length along +Y, width along X, slight
 * curl around Y and a central ridge on +Z. Two-sided with thickness.
 */
export function leaf(len: number, width: number, o: { thick?: number; curl?: number; ridge?: number; bend?: number; nu?: number; nv?: number; shape?: (v: number) => number; paint?: (u: number, v: number) => number; paintBack?: (u: number, v: number) => number; tipSharp?: number } = {}): THREE.BufferGeometry {
  const nu = o.nu ?? 4, nv = o.nv ?? 8;
  const shape = o.shape ?? ((v: number) => Math.pow(Math.sin(Math.PI * Math.min(1, v * 0.92 + 0.04)), o.tipSharp ?? 0.7));
  return sheet((u, v, out) => {
    const x = (u * 2 - 1) * width * 0.5 * shape(v);
    const y = v * len;
    const z = (o.curl ?? 0) * (u * 2 - 1) * (u * 2 - 1) * width * shape(v) - (o.ridge ?? 0) * (1 - Math.abs(u * 2 - 1)) * shape(v) * width + (o.bend ?? 0) * v * v * len;
    out.set(x, y, -z);
  }, { nu, nv, thick: o.thick ?? 0.006, paintOuter: o.paint, paintInner: o.paintBack ?? o.paint, walls: [true, true, false, false] });
}

// ====================================================================== blade
/**
 * Blade: planform half-widths along length (left/right edges) with a diamond/fullered
 * cross-section. `profile(t)` returns [leftEdge, rightEdge] x offsets at t ∈ 0..1 (y = t*len).
 * `edge` darkens/lightens the bevel through paint. Returns geometry with colours.
 */
export function blade(len: number, profile: (t: number) => [number, number], o: { thick: number; fuller?: number; segs?: number; body: number; edge: number; fullerCol?: number; spine?: boolean } ): THREE.BufferGeometry {
  const S = o.segs ?? 14;
  // cross-section columns across the width: 0 edgeL, 1 bevelL, 2 fullerL, 3 centre, 4 fullerR, 5 bevelR, 6 edgeR
  const cs: Array<[number, number, 'e' | 'b' | 'f']> = o.spine
    ? [[0, 0, 'e'], [0.3, 0.75, 'b'], [0.65, 1, 'b'], [1, 1, 'b']]
    : o.fuller
      ? [[0, 0, 'e'], [0.22, 0.75, 'b'], [0.36, 1, 'b'], [0.44, 0.55, 'f'], [0.5, 0.5, 'f'], [0.56, 0.55, 'f'], [0.64, 1, 'b'], [0.78, 0.75, 'b'], [1, 0, 'e']]
      : [[0, 0, 'e'], [0.24, 0.6, 'b'], [0.5, 1, 'b'], [0.76, 0.6, 'b'], [1, 0, 'e']];
  const pos: number[] = [], idx: number[] = [], col: number[] = [];
  const C = cs.length;
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= S; i++) {
      const t = i / S;
      const [l, r] = profile(t);
      const w = r - l;
      const taper = 1 - Math.pow(t, 3) * 0.5;
      for (let k = 0; k < C; k++) {
        const [f, h, kind] = cs[k];
        const x = l + w * f;
        const z = side * h * o.thick * 0.5 * taper * Math.min(1, w / Math.max(1e-4, (profile(0)[1] - profile(0)[0])) + 0.15);
        pos.push(x, t * len, z);
        pushCol(col, kind === 'e' ? o.edge : kind === 'f' ? (o.fullerCol ?? o.body) : o.body);
      }
    }
    for (let i = 0; i < S; i++) for (let k = 0; k < C - 1; k++) {
      const a = base + i * C + k, b = a + 1, c = a + C, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  // close the base (y=0) between the two faces
  const half = (S + 1) * C;
  for (let k = 0; k < C - 1; k++) {
    const a = k, b = k + 1, c = half + k, d = half + k + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = build(pos, idx, col, false);
  // faceted-but-soft: flat-ish shading reads as a forged bevel
  const ng = g.toNonIndexed();
  g.dispose();
  ng.computeVertexNormals();
  return ng;
}

/** Simple helper: Catmull-Rom points from tuples. */
export const P = (...pts: Array<[number, number, number]>): V3[] => pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));

/** Mirror a geometry across X (positions & normals) keeping triangles front-facing. */
export function mirrorX(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i));
  const n = g.attributes.normal as THREE.BufferAttribute | undefined;
  if (n) for (let i = 0; i < n.count; i++) n.setX(i, -n.getX(i));
  if (g.index) {
    const a = g.index.array as Uint16Array | Uint32Array;
    for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
    g.index.needsUpdate = true;
  } else {
    const cols = Object.values(g.attributes) as THREE.BufferAttribute[];
    for (const at of cols) {
      const s = at.itemSize, arr = at.array as Float32Array;
      for (let i = 0; i < at.count; i += 3) for (let k = 0; k < s; k++) {
        const t = arr[(i + 1) * s + k]; arr[(i + 1) * s + k] = arr[(i + 2) * s + k]; arr[(i + 2) * s + k] = t;
      }
    }
  }
  return g;
}

/** Orient a geometry so local +Y points along `dir` and local +Z leans toward `face`, then move it to `at`. */
export function orient(g: THREE.BufferGeometry, at: V3, dir: V3, face: V3): THREE.BufferGeometry {
  const y = dir.clone().normalize();
  const z = face.clone().addScaledVector(y, -face.dot(y));
  if (z.lengthSq() < 1e-8) z.set(0, 0, 1).addScaledVector(y, -y.z);
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(at);
  g.applyMatrix4(m);
  return g;
}
