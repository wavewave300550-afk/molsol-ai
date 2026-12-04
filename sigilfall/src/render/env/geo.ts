/**
 * Procedural geometry primitives for the dioramas: chamfered stone blocks, fluted column
 * shafts, arch voussoirs, noise-sculpted rocks, faceted crystals, tapered branches, lumpy
 * leaf clusters, drooping pine tiers, grass tufts and flower heads.
 *
 * Everything returns a plain BufferGeometry centred sensibly (usually base at y = 0) so
 * Batch can place, paint and merge it.
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, vnoise } from './util';

/** Box with 45° chamfered edges (cut-stone look, flat facets catch the light). Centred. */
export function chamferBox(w: number, h: number, d: number, c = 0.05): THREE.BufferGeometry {
  c = Math.max(0.001, Math.min(c, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
  const iw = w - 2 * c, ih = h - 2 * c;
  const s = new THREE.Shape();
  s.moveTo(-iw / 2, -ih / 2);
  s.lineTo(iw / 2, -ih / 2);
  s.lineTo(iw / 2, ih / 2);
  s.lineTo(-iw / 2, ih / 2);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * c, bevelEnabled: true, bevelThickness: c, bevelSize: c, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -(d - 2 * c) / 2);
  g.computeVertexNormals();
  return g;
}

/** Hexahedron from 8 corners (0-3 bottom ring, 4-7 top ring, same winding). Flat normals. */
export function hexa(p: THREE.Vector3[]): THREE.BufferGeometry {
  const f = [
    [0, 1, 2, 3], [7, 6, 5, 4], // bottom, top
    [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0],
  ];
  const pos: number[] = [];
  for (const [a, b, c, d] of f) {
    for (const i of [a, b, c, a, c, d]) pos.push(p[i].x, p[i].y, p[i].z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Fluted column shaft (base at y=0) with gentle entasis. */
export function flutedShaft(r: number, h: number, flutes = 12, depth = 0.07, hseg = 4): THREE.BufferGeometry {
  const rs = flutes * 3;
  const g = new THREE.CylinderGeometry(r, r, h, rs, hseg, true);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const t = y / h + 0.5;
    const ent = 1 + 0.06 * Math.sin(t * Math.PI) - 0.08 * t; // entasis + taper
    const fl = 1 - depth * Math.pow(Math.abs(Math.cos((a * flutes) / 2)), 0.6);
    const k = ent * fl;
    p.setXYZ(i, x * k, y + h / 2, z * k);
  }
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const m = mergeVertices(g);
  g.dispose();
  m.computeVertexNormals();
  return m;
}

/** Lathe from (radius, height) pairs; base at y = pts[0][1]. */
export function lathe(pts: Array<[number, number]>, seg = 16): THREE.BufferGeometry {
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(Math.max(0.0001, x), y)), seg);
}

/**
 * Voussoir stones around an arch. Semicircular, or pointed (gothic) when `point` > 0
 * (the two arc centres move apart by `point` × span). Returns one geometry per stone,
 * positioned with the arch spring line at y = 0, centred on x = 0, depth along z.
 */
export function archStones(span: number, thick: number, depth: number, n: number, gap = 0.03, point = 0): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const ri = span / 2;
  const off = point * span;
  const R = ri + off; // radius of each pointed half-arc
  const ro = R + thick;
  // each half spans from angle 0 (spring) to the apex angle
  const apex = Math.acos(off / R);
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    // parameter along the whole arch: 0..0.5 left half, 0.5..1 right half
    const corner = (t: number, rad: number, z: number) => {
      if (point <= 0) {
        const a = Math.PI * (1 - t);
        return new THREE.Vector3(Math.cos(a) * (rad - R + ri), Math.sin(a) * (rad - R + ri), z);
      }
      const left = t <= 0.5;
      const u = left ? t / 0.5 : (1 - t) / 0.5;
      const a = u * apex;
      const cx = left ? off : -off;
      const x = cx + (left ? -Math.cos(a) : Math.cos(a)) * rad;
      return new THREE.Vector3(x, Math.sin(a) * rad, z);
    };
    const g0 = t0 + (i === 0 ? 0 : gap / (Math.PI * ri)), g1 = t1 - (i === n - 1 ? 0 : gap / (Math.PI * ri));
    const zf = depth / 2, zb = -depth / 2;
    const rin = point > 0 ? R : ri, rout = point > 0 ? ro : ri + thick;
    const p = [
      corner(g0, rin, zf), corner(g1, rin, zf), corner(g1, rin, zb), corner(g0, rin, zb),
      corner(g0, rout, zf), corner(g1, rout, zf), corner(g1, rout, zb), corner(g0, rout, zb),
    ];
    // hexa expects bottom ring then top ring with matching winding: inner face = "bottom"
    out.push(hexa([p[0], p[3], p[2], p[1], p[4], p[7], p[6], p[5]]));
  }
  return out;
}

/** Noise-sculpted boulder (smooth normals, flattened base at y≈0). */
export function rockGeo(r: number, seed = 1, detail = 1, flat = 0.35, rough = 0.35): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(1, detail);
  base.deleteAttribute('normal');
  base.deleteAttribute('uv');
  const g = mergeVertices(base);
  base.dispose();
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * 1.3 + seed * 7.1, v.z * 1.3 + v.y * 0.9 - seed, 3, seed);
    // chunky planar facets: quantise a second noise for a chiselled look
    const q = vnoise(v.x * 2.1 + seed, v.y * 2.1 - v.z, seed + 9);
    v.multiplyScalar(1 + n * rough + Math.round(q * 2) * 0.05);
    if (v.y < -flat) v.y = -flat + (v.y + flat) * 0.15;
    p.setXYZ(i, v.x * r, (v.y + flat) * r, v.z * r);
  }
  g.computeVertexNormals();
  return g;
}

/** Faceted crystal: hexagonal prism with a pyramidal tip. Base at y = 0. */
export function crystalGeo(r: number, h: number, sides = 6, tip = 0.35, taper = 0.85): THREE.BufferGeometry {
  const pts: Array<[number, number]> = [[0.0001, 0], [r * 0.92, 0], [r, h * 0.08], [r * taper, h * (1 - tip)], [0.0001, h]];
  const g = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), sides);
  return g.toNonIndexed();
}

/** Tapered tube along a polyline (branches, roots, ribs, horns). */
export function taperTube(path: Array<[number, number, number]>, r0: number, r1: number, radial = 7, segsPer = 3): THREE.BufferGeometry {
  const pts = path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = Math.max(3, (path.length - 1) * segsPer);
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, c);
    const r = r0 + (r1 - r0) * Math.pow(t, 0.8);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** Lumpy leaf cluster unit blob (radius ≈ 1, y in [-1, 1]); smooth radial normals. */
export function blobGeo(detail = 2, seed = 3, lump = 0.18): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(1, detail);
  base.deleteAttribute('normal');
  base.deleteAttribute('uv');
  const g = mergeVertices(base);
  base.dispose();
  const p = g.attributes.position as THREE.BufferAttribute;
  const nrm = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // spherical normals: lumps change the silhouette only, shading stays soft and painterly
    nrm.set([v.x, v.y, v.z], i * 3);
    const n = vnoise(v.x * 2.4 + seed, v.y * 2.4 + v.z * 1.7, seed) * 0.6 + vnoise(v.x * 5 - seed, v.z * 5 + v.y * 3, seed + 1) * 0.4;
    const flatBottom = v.y < -0.3 ? 0.8 + 0.2 * (1 + v.y) : 1;
    v.multiplyScalar((1 + n * lump) * flatBottom);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}

/** One drooping pine tier: star-shaped cone whose points hang down. Base ring at y = 0. */
export function pineTier(r: number, h: number, points = 9, droop = 0.25, seed = 1): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = points * 2;
  pos.push(0, h, 0); // apex 0
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + seed;
    const outer = i % 2 === 0;
    const rr = outer ? r * (0.9 + 0.2 * Math.abs(Math.sin(i * 12.9898 + seed))) : r * 0.62;
    pos.push(Math.cos(a) * rr, outer ? -droop * r : 0.05 * h, Math.sin(a) * rr);
  }
  pos.push(0, 0.12 * h, 0); // underside centre
  const uc = n + 1;
  for (let i = 0; i < n; i++) {
    const a = 1 + i, b = 1 + ((i + 1) % n);
    idx.push(0, b, a);
    idx.push(uc, a, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Grass tuft: `blades` bent blades, height normalised to y ∈ [0, 1] (for wind weighting). */
export function tuftGeo(blades = 5, seed = 1, spread = 0.22, width = 0.06): THREE.BufferGeometry {
  const pos: number[] = [];
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let b = 0; b < blades; b++) {
    const a = rnd() * Math.PI * 2;
    const lean = 0.25 + rnd() * 0.45;
    const hgt = 0.65 + rnd() * 0.35;
    const ox = Math.cos(a) * spread * rnd(), oz = Math.sin(a) * spread * rnd();
    const dx = Math.cos(a), dz = Math.sin(a);
    const px = -dz, pz = dx; // blade width direction
    const w = width * (0.7 + rnd() * 0.6);
    const pt = (t: number, side: number) => {
      const bend = lean * t * t;
      return [ox + dx * bend * 0.6 + px * w * side * (1 - t), hgt * t, oz + dz * bend * 0.6 + pz * w * side * (1 - t)];
    };
    const r0l = pt(0, -1), r0r = pt(0, 1), r1l = pt(0.5, -1), r1r = pt(0.5, 1), tip = pt(1, 0);
    pos.push(...r0l, ...r0r, ...r1r, ...r0l, ...r1r, ...r1l, ...r1l, ...r1r, ...tip);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Small five-petal flower head on a short stem (y ∈ [0, 1]). */
export function flowerGeo(petals = 5): THREE.BufferGeometry {
  const pos: number[] = [];
  const top = 1;
  // stem (thin quad cross)
  const sw = 0.03;
  pos.push(-sw, 0, 0, sw, 0, 0, sw, top * 0.92, 0, -sw, 0, 0, sw, top * 0.92, 0, -sw, top * 0.92, 0);
  for (let i = 0; i < petals; i++) {
    const a0 = (i / petals) * Math.PI * 2;
    const a1 = a0 + Math.PI / petals;
    const a2 = a0 + (2 * Math.PI) / petals;
    const r = 0.32;
    pos.push(0, top, 0, Math.cos(a2) * r * 0.55, top + 0.02, Math.sin(a2) * r * 0.55, Math.cos(a1) * r, top + 0.06, Math.sin(a1) * r);
    pos.push(0, top, 0, Math.cos(a1) * r, top + 0.06, Math.sin(a1) * r, Math.cos(a0) * r * 0.55, top + 0.02, Math.sin(a0) * r * 0.55);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Flat cloth strip (banners) hanging from y = 0 down to -h, with a swallowtail end. */
export function bannerGeo(w: number, h: number, segs = 6): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < segs; i++) {
    const y0 = -(i / segs) * h, y1 = -((i + 1) / segs) * h;
    const last = i === segs - 1;
    if (!last) {
      pos.push(-w / 2, y0, 0, -w / 2, y1, 0, w / 2, y1, 0, -w / 2, y0, 0, w / 2, y1, 0, w / 2, y0, 0);
    } else {
      // swallowtail
      pos.push(-w / 2, y0, 0, -w / 2, y1, 0, 0, y0 - (y0 - y1) * 0.4, 0);
      pos.push(w / 2, y0, 0, 0, y0 - (y0 - y1) * 0.4, 0, w / 2, y1, 0);
      pos.push(-w / 2, y0, 0, 0, y0 - (y0 - y1) * 0.4, 0, w / 2, y0, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Ring band (torus with flattened section) lying in the XZ plane. */
export function ringBand(R: number, w: number, h: number, seg = 48): THREE.BufferGeometry {
  return lathe([[R - w / 2, -h / 2], [R + w / 2, -h / 2], [R + w / 2, h / 2], [R - w / 2, h / 2], [R - w / 2, -h / 2]], seg);
}

/** Standing stone: tapered, chamfered slab with a slanted, chipped top. Base at y = 0. */
export function menhirGeo(w: number, h: number, d: number, seed = 1): THREE.BufferGeometry {
  const g = chamferBox(w, h, d, Math.min(w, d) * 0.18);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) + h / 2, z = p.getZ(i);
    const t = y / h;
    const taper = 1 - t * 0.28;
    const slant = t > 0.85 ? (x / w) * h * 0.12 : 0;
    const n = vnoise(x * 3 + seed, y * 2.2 + z * 3, seed) * 0.06;
    p.setXYZ(i, x * taper * (1 + n), y - Math.max(0, slant) + n * 0.5, z * taper * (1 + n));
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Leaf cluster for instanced foliage: a small lumpy core plus `cards` leaf cards spread over
 * the sphere, mostly turned toward +Z (all cameras look from that side) with random tilt.
 * Spherical normals keep the lighting soft; `aCard` marks card vertices (alpha-tested
 * against the leaf texture) and `aLeafUv` addresses it.
 */
export function leafClusterGeo(cards = 22, seed = 7, core = 0.8): THREE.BufferGeometry {
  const blob = blobGeo(1, seed, 0.16);
  const bp = blob.attributes.position as THREE.BufferAttribute;
  const bn = blob.attributes.normal as THREE.BufferAttribute;
  const bi = blob.index!;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], card: number[] = [], idx: number[] = [];
  for (let i = 0; i < bp.count; i++) {
    pos.push(bp.getX(i) * core, bp.getY(i) * core, bp.getZ(i) * core);
    nor.push(bn.getX(i), bn.getY(i), bn.getZ(i));
    uv.push(0.5, 0.5);
    card.push(0);
  }
  for (let i = 0; i < bi.count; i++) idx.push(bi.getX(i));
  blob.dispose();
  let s = seed * 7919 + 17;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const c = new THREE.Vector3(), n = new THREE.Vector3(), r = new THREE.Vector3(), u = new THREE.Vector3();
  for (let k = 0; k < cards; k++) {
    // fibonacci-ish spread over the sphere, biased upward and toward the front
    const t = (k + 0.5) / cards;
    const y = 1 - t * 1.75;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const a = k * 2.39996 + rnd() * 0.4;
    c.set(Math.cos(a) * rad, y, Math.sin(a) * rad).normalize();
    const radius = 0.78 + rnd() * 0.22;
    n.copy(c).add(new THREE.Vector3((rnd() - 0.5) * 0.6, 0.25, 0.9)).normalize();
    r.crossVectors(new THREE.Vector3(0, 1, 0), n);
    if (r.lengthSq() < 1e-4) r.set(1, 0, 0);
    r.normalize();
    u.crossVectors(n, r).normalize();
    const rot = rnd() * Math.PI * 2;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const R2 = r.clone().multiplyScalar(cr).addScaledVector(u, sr);
    const U2 = u.clone().multiplyScalar(cr).addScaledVector(r, -sr);
    const size = 0.42 + rnd() * 0.2;
    const base = pos.length / 3;
    for (const [sx, sy, uu, vv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
      const p = c.clone().multiplyScalar(radius).addScaledVector(R2, sx * size).addScaledVector(U2, sy * size);
      pos.push(p.x, p.y, p.z);
      nor.push(c.x, c.y, c.z);
      uv.push(uu, vv);
      card.push(1);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aLeafUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aCard', new THREE.Float32BufferAttribute(card, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/**
 * Hanging willow strand for instanced foliage: a vertical chain of leaf cards spanning
 * y ∈ [-1, 1] (instance-scaled to the strand length), narrowing toward the tip.
 * Same attributes as leafClusterGeo so it shares the foliage material.
 */
export function willowStrandGeo(cards = 14, seed = 3): THREE.BufferGeometry {
  let s = seed * 7919 + 31;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], card: number[] = [], idx: number[] = [];
  for (let k = 0; k < cards; k++) {
    const t = k / (cards - 1);
    const y = 1 - t * 2;
    const w = 0.34 * (1 - t * 0.55);
    const phi = (rnd() - 0.5) * 2.2;
    const nx = Math.sin(phi), nz = Math.cos(phi);
    const cx = (rnd() - 0.5) * w * 0.8, cz = (rnd() - 0.5) * 0.12;
    const rot = (rnd() - 0.5) * 1.2;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    // card axes: right = (nz, 0, -nx) rotated about the normal; up = y
    const size = w;
    const base = pos.length / 3;
    for (const [sx, sy, uu, vv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
      const rx = sx * cr - sy * sr, ry = sx * sr + sy * cr;
      pos.push(cx + nz * rx * size, y + ry * size * 1.3, cz - nx * rx * size);
      nor.push(nx * 0.9, 0.35, nz * 0.9);
      uv.push(uu, vv);
      card.push(1);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aLeafUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aCard', new THREE.Float32BufferAttribute(card, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
