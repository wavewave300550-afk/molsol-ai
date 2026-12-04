/**
 * Head-gear, horns and ears. Everything is built in head-bone space around the sculpted
 * head shape (centre (0, hc, 0)), so shells follow the skull exactly.
 */
import * as THREE from 'three';
import { G, mixHex, shadeHex } from './builder';
import type { Ctx } from './humanoid';
import { blob, leaf, mirrorX, orient, sphere, tube, v3, type V3 } from './sculpt';

const PI = Math.PI;

/** shell following the skull, pushed out by `lift` (fraction of the radius) */
function skullShell(c: Ctx, lift: number, thetaEnd: (phi: number) => number, paint: (d: V3, p: V3) => number, ws = 24, hs = 10, deform?: (d: V3, o: V3) => void): THREE.BufferGeometry {
  const C = v3(0, c.head.hc, 0);
  return sphere(ws, hs, (d, o) => {
    c.head.fn(d, o);
    o.sub(C).multiplyScalar(1 + lift + 0.03 * Math.max(0, d.y)).add(C);
    if (deform) deform(d, o);
  }, { thetaEnd, paint });
}

/** Inside-out copy so the inner wall of open shells renders (hoods, helms). */
function inside(g: THREE.BufferGeometry, shrink: number, center: V3): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  const t = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    t.fromBufferAttribute(p, i).sub(center).multiplyScalar(1 - shrink).add(center);
    p.setXYZ(i, t.x, t.y, t.z);
  }
  const a = g.index!.array as Uint32Array | Uint16Array;
  for (let i = 0; i < a.length; i += 3) { const s = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = s; }
  g.computeVertexNormals();
  return g;
}

/** a closed ring tube along a horizontal-ish loop of points */
function loopTube(pts: V3[], r: number, radial = 6): THREE.BufferGeometry {
  return tube([...pts, pts[0], pts[1]], { r, radial, segs: pts.length * 3, caps: [false, false] });
}

/** points along the shell edge (theta = edge(phi)) */
function edgeLoop(c: Ctx, lift: number, edge: (phi: number) => number, n = 20, extra = 0): V3[] {
  const C = v3(0, c.head.hc, 0);
  const out: V3[] = [];
  for (let i = 0; i < n; i++) {
    const phi = (i / n) * PI * 2;
    const th = edge(phi);
    const d = v3(Math.sin(th) * Math.sin(phi), Math.cos(th), Math.sin(th) * Math.cos(phi));
    const o = v3();
    c.head.fn(d, o);
    o.sub(C).multiplyScalar(1 + lift + extra + 0.03 * Math.max(0, d.y)).add(C);
    out.push(o);
  }
  return out;
}

export function buildHeadgear(c: Ctx): void {
  const { rb, head, s } = c;
  const H = s.helm!;
  const col = H.color;
  const trim = H.trim ?? shadeHex(col, 0.4);
  const R = head.R;
  const C = v3(0, head.hc, 0);
  const hs = c.hs;
  const add = (g: THREE.BufferGeometry, color: number | null, o: Parameters<typeof rb.add>[3] = {}) => rb.add('head', g, color, o);
  switch (H.style) {
    case 'knight': case 'visor': case 'greathelm': {
      const closed = H.style !== 'knight';
      const edge = (phi: number) => {
        const back = (1 - Math.cos(phi)) / 2;
        if (closed) return PI * (0.86 - 0.06 * back);
        // open face: brow line in front, cheek guards on the sides
        const side = Math.pow(Math.abs(Math.sin(phi)), 1.5);
        return PI * (0.38 + 0.4 * side * (1 - back) + 0.38 * back);
      };
      const lift = 0.12;
      const g = skullShell(c, lift, edge, (d) => (closed && d.z > 0.75 && Math.abs(d.y + 0.05) < 0.05 ? 0x0a0a10 : mixHex(col, shadeHex(col, 0.3), Math.max(0, d.y))), 26, 12, (d, o) => {
        // central ridge
        o.x *= 1 - 0.05 * Math.max(0, d.y);
        if (Math.abs(d.x) < 0.12 && d.y > 0) o.y += 0.012 * hs * (1 - Math.abs(d.x) / 0.12);
        if (closed && d.z > 0.3) o.z += 0.02 * hs * d.z;
      });
      add(g, null, { mat: 'steel' });
      add(inside(skullShell(c, lift, edge, () => shadeHex(col, -0.6), 26, 12), 0.03, C), null, { mat: 'darkmetal' });
      add(loopTube(edgeLoop(c, lift, edge, 26, 0.005), 0.007 * hs), trim, { mat: 'gold' });
      if (closed) {
        // glowing eye slit
        for (const sx of [-1, 1]) add(blob(R * 0.26, R * 0.035, 0.01, 8, 4), c.glow, { pos: [sx * R * 0.34, head.eyesY + R * 0.02, head.RZ * 1.12], rot: [0, sx * 0.35, 0], kind: 'glow' });
        // breaths
        for (let i = -2; i <= 2; i++) add(G.box(0.006, R * 0.2, 0.01, 0.2), 0x101016, { pos: [i * R * 0.12, head.mouthY, head.RZ * 1.15], mat: 'darkmetal' });
      } else {
        // raised visor brim + nasal
        add(G.torus(R * 1.05, 0.012 * hs, 4, 20, PI * 0.9), shadeHex(col, 0.1), { pos: [0, head.browY + R * 0.18, R * 0.15], rot: [-PI / 2 + 0.45, 0, PI * 0.05], scl: [1, 0.95, 1], mat: 'steel' });
        add(G.box(0.018 * hs, R * 0.45, 0.012, 0.3), trim, { pos: [0, head.browY - R * 0.05, head.RZ * 1.12], rot: [-0.15, 0, 0], mat: 'gold' });
      }
      // raised crest fin along the skull ridge
      {
        const pts: V3[] = [];
        for (let i = 0; i <= 8; i++) {
          const th = -0.35 * PI + (i / 8) * 0.95 * PI;
          const d = v3(0, Math.cos(th), -Math.sin(th));
          const o = v3();
          head.fn(d, o);
          o.sub(C).multiplyScalar(1 + lift + 0.05).add(C);
          pts.push(o);
        }
        add(tube(pts, { r: (t) => [0.008 * hs, (0.03 + 0.03 * Math.sin(t * PI)) * hs], radial: 6, segs: 16, ref: v3(1, 0, 0), paint: (t) => mixHex(trim, shadeHex(trim, 0.3), t) }), null, { mat: 'gold' });
      }
      // plume: a sweep of long locks from the crest falling down the back
      const pc = H.plume ?? s.cape?.color ?? 0xc02030;
      for (let i = 0; i < 9; i++) {
        const u = (i / 8 - 0.5);
        const p0 = v3(u * R * 0.2, head.top + R * 0.16, R * (0.05 - Math.abs(u) * 0.2));
        const g2 = tube([p0, p0.clone().add(v3(u * 0.05, R * 0.55, -R * 0.35)), p0.clone().add(v3(u * 0.1, R * 0.45, -R * 1.1)), p0.clone().add(v3(u * 0.16, -R * 0.2, -R * 1.65)), p0.clone().add(v3(u * 0.2, -R * 0.9, -R * 1.85))], {
          r: (t) => { const f = Math.sin(Math.min(1, t * 1.15 + 0.1) * PI) * (1 - t * 0.35); return [0.045 * hs * f + 0.003, 0.02 * hs * f + 0.002]; },
          radial: 6, segs: 14, ref: v3(1, 0, 0), paint: (t) => mixHex(shadeHex(pc, -0.15), shadeHex(pc, 0.4), t),
        });
        add(g2, null, { mat: 'feather' });
      }
      add(G.cyl(0.022 * hs, 0.03 * hs, 0.05 * hs, 10), trim, { pos: [0, head.top + R * 0.13, R * 0.02], mat: 'gold' });
      break;
    }
    case 'winged': {
      const edge = (phi: number) => { const back = (1 - Math.cos(phi)) / 2; return PI * (0.35 + 0.1 * Math.abs(Math.sin(phi)) + 0.22 * back); };
      const g = skullShell(c, 0.1, edge, (d) => mixHex(col, shadeHex(col, 0.35), Math.max(0, d.y)), 24, 9);
      add(g, null, { mat: 'steel' });
      add(loopTube(edgeLoop(c, 0.1, edge, 24, 0.004), 0.007 * hs), trim, { mat: 'gold' });
      // brow gem
      add(G.oct(0.024 * hs), c.glow, { pos: [0, head.browY + R * 0.18, head.RZ * 1.08], scl: [0.8, 1.3, 0.5], kind: 'glow' });
      // side wings: three layered feathers each
      for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
        const f = leaf((0.28 - i * 0.06) * hs, 0.075 * hs, { nu: 2, nv: 5, ridge: 0.05, curl: 0.05, tipSharp: 0.5, paint: (_u, v) => mixHex(trim, 0xffffff, v * 0.6) });
        orient(f, v3(sx * R * 1.0, head.hc + R * (0.15 - i * 0.1), -R * 0.05 - i * 0.03), v3(sx * (0.45 + i * 0.15), 1 - i * 0.2, -0.75), v3(sx, 0, 0));
        add(f, null, { mat: 'gold' });
      }
      break;
    }
    case 'dragon': {
      // drake-skull helm: plated cap, a fanged upper jaw over the brow, swept horns
      const edge = (phi: number) => { const back = (1 - Math.cos(phi)) / 2; return PI * (0.36 + 0.2 * Math.abs(Math.sin(phi)) + 0.38 * back); };
      const g = skullShell(c, 0.12, edge, (d) => (Math.sin(d.x * 18) * Math.sin(d.y * 14) > 0.55 ? shadeHex(col, -0.15) : mixHex(col, shadeHex(col, 0.3), Math.max(0, d.y))), 24, 10);
      add(g, null, { mat: 'scale' });
      add(inside(skullShell(c, 0.12, edge, () => shadeHex(col, -0.6), 24, 10), 0.03, C), null, { mat: 'darkmetal' });
      // snout
      const sn = v3(0, head.browY + R * 0.28, head.RZ * 0.9);
      const snout = sphere(14, 8, (d, o) => {
        const fwd = Math.max(0, d.z);
        o.set(d.x * R * 0.42 * (1 - 0.4 * fwd), d.y * R * 0.24 * (1 - 0.2 * fwd), d.z * R * 0.62);
        if (d.y < 0) o.y *= 0.4;
      }, { paint: (d) => (d.y > 0.5 && Math.abs(d.x) < 0.25 ? shadeHex(col, 0.25) : col) });
      add(snout, null, { pos: [sn.x, sn.y, sn.z], rot: [0.12, 0, 0], mat: 'scale' });
      for (let i = -2; i <= 2; i++) {
        if (i === 0) continue;
        add(G.cone(0.01 * hs, 0.04 * hs, 4), 0xf2ead2, { pos: [i * R * 0.13, sn.y - R * 0.12, sn.z + R * 0.3 - Math.abs(i) * R * 0.06], rot: [PI, 0, 0], mat: 'bone' });
      }
      for (const sx of [-1, 1]) {
        add(blob(R * 0.1, R * 0.05, 0.01, 8, 4), c.glow, { pos: [sx * R * 0.3, sn.y + R * 0.12, sn.z + R * 0.12], rot: [0, sx * 0.4, -sx * 0.2], kind: 'glow' });
        const hp = [v3(sx * R * 0.55, head.hc + R * 0.55, -R * 0.1), v3(sx * R * 0.75, head.hc + R * 0.8, -R * 0.6), v3(sx * R * 0.8, head.hc + R * 0.85, -R * 1.2), v3(sx * R * 0.7, head.hc + R * 1.1, -R * 1.6)];
        add(tube(hp, { r: (t) => 0.03 * hs * (1 - t) + 0.002, radial: 7, segs: 10, paint: (t) => mixHex(trim, 0xf2ead2, t) }), null, { mat: 'bone' });
        // side fins
        const f = leaf(0.16 * hs, 0.08 * hs, { nu: 2, nv: 4, paint: (_u, v) => mixHex(col, trim, v) });
        orient(f, v3(sx * R * 1.05, head.hc, -R * 0.2), v3(sx * 0.6, 0.3, -1), v3(sx, 0, 0));
        add(f, null, { mat: 'scale' });
      }
      break;
    }
    case 'hood': {
      const edge = (phi: number) => {
        const back = (1 - Math.cos(phi)) / 2;
        return PI * (0.3 + 0.55 * Math.pow(Math.abs(Math.sin(phi)), 1.2) * (1 - back) + 0.68 * back);
      };
      const deform = (d: V3, o: V3) => {
        // pointed peak at the back-top and a deep cowl
        const back = Math.max(0, -d.z);
        o.y += 0.05 * hs * Math.max(0, d.y) * back;
        o.z -= 0.05 * hs * back * Math.max(0, d.y + 0.3);
        if (d.z > 0.2 && d.y > 0.2) o.z += 0.03 * hs * d.z;
      };
      const g = skullShell(c, 0.2, edge, (d) => (d.y > 0.6 ? shadeHex(col, 0.06) : col), 24, 12, deform);
      add(g, null, { mat: 'cloth' });
      add(inside(skullShell(c, 0.2, edge, () => shadeHex(col, -0.7), 24, 12, deform), 0.04, C), null, { mat: 'cloth' });
      add(loopTube(edgeLoop(c, 0.2, edge, 24, 0.01).map((p) => p), 0.008 * hs), trim, { mat: 'cloth' });
      break;
    }
    case 'wizard': {
      // floppy wide brim + tall crooked cone with a starry band
      const brimY = head.hc + head.RY * 0.62;
      const br = R * 1.95;
      const brim = sphere(28, 5, (d, o) => {
        const th = Math.acos(d.y);
        const rr = R * 0.92 + (br - R * 0.92) * (th / (PI * 0.5));
        const droop = Math.pow(th / (PI * 0.5), 2) * R * 0.25 * (0.6 + 0.4 * Math.sin(Math.atan2(d.x, d.z) * 3));
        o.set(Math.sin(Math.atan2(d.x, d.z)) * rr, brimY - droop, Math.cos(Math.atan2(d.x, d.z)) * rr * 0.96);
      }, { thetaEnd: () => PI * 0.5, thetaStart: 0.05 });
      add(brim, col, { mat: 'velvet' });
      const under = sphere(28, 5, (d, o) => {
        const th = Math.acos(d.y);
        const rr = R * 0.92 + (br - R * 0.92) * (th / (PI * 0.5));
        const droop = Math.pow(th / (PI * 0.5), 2) * R * 0.25 * (0.6 + 0.4 * Math.sin(Math.atan2(d.x, d.z) * 3));
        o.set(Math.sin(Math.atan2(d.x, d.z)) * rr, brimY - droop - 0.006, Math.cos(Math.atan2(d.x, d.z)) * rr * 0.96);
      }, { thetaEnd: () => PI * 0.5, thetaStart: 0.05 });
      add(inside(under, 0, v3(0, brimY, 0)), shadeHex(col, -0.45), { mat: 'velvet' });
      const hgt = 0.52 * hs;
      const cone = [v3(0, brimY - 0.01, -R * 0.05), v3(0, brimY + hgt * 0.35, -R * 0.2), v3(R * 0.1, brimY + hgt * 0.7, -R * 0.55), v3(R * 0.5, brimY + hgt * 0.92, -R * 0.95), v3(R * 0.85, brimY + hgt * 0.82, -R * 1.2)];
      const starCol = trim;
      add(tube(cone, {
        r: (t) => { const rr = R * 1.02 * Math.pow(1 - t, 1.15) + 0.004; return [rr, rr]; }, radial: 16, segs: 18, caps: [false, true],
        paint: (t, a) => (t > 0.06 && t < 0.13 ? trim : ((Math.floor(t * 9) * 7 + Math.floor(a * 3)) % 11 === 0 ? mixHex(col, starCol, 0.7) : mixHex(col, shadeHex(col, 0.15), t))),
      }), null, { mat: 'velvet' });
      // glowing stars pinned to the hat
      const curve = new THREE.CatmullRomCurve3(cone);
      for (let i = 0; i < 5; i++) {
        const t = 0.2 + i * 0.15;
        const p = curve.getPointAt(t);
        const rr = R * 1.02 * Math.pow(1 - t, 1.15);
        const a = i * 2.1;
        add(G.oct(0.022 * hs * (1 - t * 0.5)), H.trim ?? c.glow, { pos: [p.x + Math.sin(a) * rr, p.y, p.z + Math.cos(a) * rr], scl: [0.6, 1.4, 0.6], kind: 'glow' });
      }
      add(G.oct(0.03 * hs), H.trim ?? c.glow, { pos: [cone[4].x, cone[4].y - 0.01, cone[4].z], scl: [1, 1.4, 1], kind: 'glow' });
      break;
    }
    case 'crown': case 'circlet': {
      const crown = H.style === 'crown';
      const y = head.browY + R * (crown ? 0.25 : 0.1);
      const ring: V3[] = [];
      for (let i = 0; i < 24; i++) {
        const phi = (i / 24) * PI * 2;
        const d = v3(Math.sin(phi), 0, Math.cos(phi));
        const o = v3();
        // find the head radius at this height by scaling the direction
        head.fn(d.clone().setY((y - head.hc) / head.RY).normalize(), o);
        ring.push(v3(o.x * 1.06, y, o.z * 1.06));
      }
      add(loopTube(ring, (crown ? 0.012 : 0.007) * hs, 6), col, { mat: 'gold' });
      if (crown) for (let i = 0; i < 8; i++) {
        const p = ring[i * 3];
        add(G.cone(0.016 * hs, 0.07 * hs, 4), col, { pos: [p.x, p.y + 0.035 * hs, p.z], mat: 'gold' });
        add(G.sphere(0.008 * hs, 6, 4), i % 2 ? c.glow : 0xd02040, { pos: [p.x, p.y + 0.075 * hs, p.z], kind: 'glow' });
      }
      add(G.oct(0.02 * hs), trim === col ? c.glow : trim, { pos: [ring[0].x, ring[0].y + 0.006, ring[0].z + 0.006], scl: [0.8, 1.3, 0.5], mat: 'gem', emit: 0.6 });
      break;
    }
    case 'kabuto': {
      const edge = (phi: number) => PI * (0.36 + 0.12 * Math.abs(Math.sin(phi)) + 0.16 * (1 - Math.cos(phi)) / 2);
      add(skullShell(c, 0.12, edge, (d) => (Math.abs(Math.sin(Math.atan2(d.x, d.z) * 8)) < 0.08 ? trim : col), 24, 9), null, { mat: 'lacquer' });
      // flared neck guard (shikoro)
      for (let i = 0; i < 3; i++) {
        const g = sphere(22, 2, (d, o) => {
          const th = Math.acos(d.y);
          const rr = R * (1.2 + i * 0.12) * Math.sin(th);
          const ph = Math.atan2(d.x, d.z);
          o.set(Math.sin(ph) * rr, head.hc + R * (0.3 - i * 0.16) - (th - PI * 0.3) * R * 0.5, Math.cos(ph) * rr);
        }, { thetaStart: PI * 0.3, thetaEnd: () => PI * 0.55, phiStart: PI * 0.3, phiLen: PI * 1.4, paint: (d) => (d.y < 0.15 ? trim : shadeHex(col, -0.05 * i)) });
        add(g, null, { mat: 'lacquer' });
      }
      // golden kuwagata crest
      for (const sx of [-1, 1]) add(tube([v3(sx * R * 0.1, head.browY + R * 0.2, head.RZ * 1.05), v3(sx * R * 0.45, head.browY + R * 0.6, head.RZ * 1.1), v3(sx * R * 0.6, head.top + R * 0.6, head.RZ * 0.8)], { r: (t) => [0.018 * hs * (1 - t * 0.7), 0.006], radial: 6, segs: 10, ref: v3(0, 0, 1) }), 0xf0c860, { mat: 'gold' });
      add(G.cyl(0.026 * hs, 0.026 * hs, 0.012, 12), 0xf0c860, { pos: [0, head.browY + R * 0.2, head.RZ * 1.06], rot: [PI / 2, 0, 0], mat: 'gold' });
      break;
    }
    case 'halo': {
      add(G.torus(R * 0.72, 0.012 * hs, 5, 32), H.trim ?? 0xfff0b0, { pos: [0, head.top + R * 0.42, -R * 0.12], rot: [PI / 2 - 0.2, 0, 0], kind: 'glow' });
      break;
    }
    case 'bandana': {
      const edge = (phi: number) => PI * (0.34 + 0.14 * (1 - Math.cos(phi)) / 2);
      const g = sphere(22, 2, (d, o) => { head.fn(d, o); o.sub(C).multiplyScalar(1.07).add(C); }, { thetaStart: PI * 0.24, thetaEnd: edge, paint: () => col });
      add(g, null, { mat: 'cloth' });
      const knot = v3(0, head.hc + R * 0.25, -head.RZ * 1.08);
      add(blob(0.03 * hs, 0.025 * hs, 0.02 * hs, 8, 6), col, { pos: [knot.x, knot.y, knot.z], mat: 'cloth' });
      for (const sx of [-1, 1]) add(tube([knot, knot.clone().add(v3(sx * 0.03, -0.05, -0.04)), knot.clone().add(v3(sx * 0.05, -0.12, -0.05))], { r: (t) => [0.022 * hs * (1 - t * 0.4), 0.004], radial: 4, segs: 6, ref: v3(0, 0, -1) }), col, { mat: 'cloth' });
      break;
    }
    case 'tricorn': {
      const y = head.hc + head.RY * 0.55;
      add(skullShell(c, 0.1, () => PI * 0.32, () => col, 20, 6), null, { mat: 'leather' });
      const brim = sphere(24, 4, (d, o) => {
        const ph = Math.atan2(d.x, d.z);
        const th = Math.acos(d.y);
        const rr = R * (0.95 + 0.9 * th / (PI * 0.5));
        const up = Math.pow(Math.max(0, Math.cos(ph * 3 + PI)), 2) * R * 0.45 * th / (PI * 0.5);
        o.set(Math.sin(ph) * rr, y + up, Math.cos(ph) * rr);
      }, { thetaStart: 0.1, thetaEnd: () => PI * 0.5, paint: (d) => (Math.acos(d.y) > PI * 0.45 ? trim : col) });
      add(brim, null, { mat: 'leather' });
      add(inside(sphere(24, 4, (d, o) => {
        const ph = Math.atan2(d.x, d.z);
        const th = Math.acos(d.y);
        const rr = R * (0.95 + 0.9 * th / (PI * 0.5));
        const up = Math.pow(Math.max(0, Math.cos(ph * 3 + PI)), 2) * R * 0.45 * th / (PI * 0.5);
        o.set(Math.sin(ph) * rr, y + up - 0.006, Math.cos(ph) * rr);
      }, { thetaStart: 0.1, thetaEnd: () => PI * 0.5 }), 0, v3(0, y, 0)), shadeHex(col, -0.4), { mat: 'leather' });
      break;
    }
    case 'mitre': {
      const y = head.hc + head.RY * 0.5;
      for (const sz of [1, -1]) {
        const g = G.shape([[-R * 0.75, 0], [R * 0.75, 0], [R * 0.6, R * 1.2], [0, R * 1.9], [-R * 0.6, R * 1.2]], 0.012 * hs, 0.004, 2);
        add(g, sz > 0 ? col : shadeHex(col, -0.1), { pos: [0, y, sz * R * 0.12], rot: [-sz * 0.12, 0, 0], mat: 'silk' });
      }
      add(loopTube(edgeLoop(c, 0.08, () => PI * 0.3, 20), 0.012 * hs), trim, { mat: 'gold' });
      add(G.box(0.02 * hs, R * 1.5, 0.02, 0.2), trim, { pos: [0, y + R * 0.75, R * 0.14], rot: [-0.12, 0, 0], mat: 'gold' });
      break;
    }
  }
}

// ====================================================================== horns
export function buildHorns(c: Ctx): void {
  const { rb, head, s } = c;
  const Hn = s.horns!;
  const R = head.R;
  const hs = c.hs;
  const col = Hn.color;
  const tipCol = Hn.style === 'crystal' ? c.glow : mixHex(col, 0xf2ead2, 0.55);
  for (const sx of [-1, 1]) {
    let pts: V3[];
    let r0 = 0.032 * hs;
    switch (Hn.style) {
      case 'dragon':
        pts = [v3(sx * R * 0.5, head.hc + R * 0.62, R * 0.15), v3(sx * R * 0.72, head.hc + R * 0.95, -R * 0.25), v3(sx * R * 0.82, head.hc + R * 1.15, -R * 0.75), v3(sx * R * 0.78, head.hc + R * 1.45, -R * 1.15)];
        break;
      case 'demon':
        pts = [v3(sx * R * 0.48, head.hc + R * 0.7, R * 0.2), v3(sx * R * 0.85, head.hc + R * 1.0, R * 0.05), v3(sx * R * 1.05, head.hc + R * 1.45, -R * 0.1), v3(sx * R * 0.92, head.hc + R * 1.85, R * 0.12)];
        r0 = 0.036 * hs;
        break;
      case 'ram': {
        pts = [];
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * PI * 1.65;
          const rr = R * (0.55 - i * 0.022);
          pts.push(v3(sx * (R * 0.75 + i * 0.008 * hs), head.hc + R * 0.35 + Math.cos(a) * rr, -R * 0.15 + Math.sin(a) * rr * -1));
        }
        r0 = 0.045 * hs;
        break;
      }
      case 'antler':
        pts = [v3(sx * R * 0.45, head.hc + R * 0.75, 0), v3(sx * R * 0.7, head.hc + R * 1.2, -R * 0.1), v3(sx * R * 1.0, head.hc + R * 1.6, -R * 0.2), v3(sx * R * 1.15, head.hc + R * 2.0, -R * 0.1)];
        r0 = 0.02 * hs;
        break;
      default:
        pts = [v3(sx * R * 0.45, head.hc + R * 0.7, R * 0.1), v3(sx * R * 0.6, head.hc + R * 1.25, R * 0.0)];
        break;
    }
    if (Hn.style === 'crystal') {
      for (let i = 0; i < 3; i++) rb.add('head', G.oct(0.03 * hs), i === 1 ? c.glow : col, { pos: [sx * R * (0.35 + i * 0.15), head.hc + R * (0.85 - i * 0.12), -R * 0.1 * i], rot: [0, 0, -sx * (0.3 + i * 0.2)], scl: [0.6, 2.2 - i * 0.4, 0.6], kind: i === 1 ? 'glow' : 'body', mat: 'gem' });
      continue;
    }
    const g = tube(pts, {
      r: (t) => r0 * Math.pow(1 - t, 0.9) + 0.002, radial: 8, segs: Math.max(10, pts.length * 3),
      paint: (t) => (Math.abs(Math.sin(t * 26)) < 0.25 && t < 0.8 ? shadeHex(col, -0.18) : mixHex(col, tipCol, Math.pow(t, 1.5))),
    });
    rb.add('head', g, null, { mat: 'bone' });
    if (Hn.style === 'antler') {
      const curve = new THREE.CatmullRomCurve3(pts);
      for (const t of [0.4, 0.7]) {
        const p = curve.getPointAt(t);
        rb.add('head', tube([p, p.clone().add(v3(sx * 0.01, R * 0.35, R * 0.15))], { r: (u) => 0.012 * hs * (1 - u) + 0.002, radial: 6, segs: 4 }), col, { mat: 'bone' });
      }
    }
  }
}

// ====================================================================== ears
export function buildEars(c: Ctx): void {
  const { rb, head, s } = c;
  const R = head.R;
  const kind = s.ears!;
  const hairCol = s.hair?.color ?? shadeHex(s.skin, -0.2);
  for (const sx of [-1, 1]) {
    const side = sx > 0 ? 'L' : 'R';
    const sp = v3(), n = v3();
    head.fn(v3(sx, -0.1, -0.05).normalize(), sp);
    switch (kind) {
      case 'elf': case 'goblin': {
        const long = kind === 'goblin' ? 1.25 : 1;
        const f = leaf(R * 0.85 * long, R * 0.36 * long, { nu: 3, nv: 6, thick: 0.008, ridge: 0.06, curl: 0.12, tipSharp: 0.9, shape: (v) => Math.pow(Math.sin(PI * Math.min(1, 0.2 + v * 0.85)), 0.8) * (1 - v * 0.3), paint: (u, v) => (Math.abs(u - 0.5) < 0.2 && v < 0.7 ? shadeHex(s.skin, -0.12) : s.skin) });
        orient(f, sp.clone().add(v3(-sx * 0.004, 0, 0)), v3(sx * 1, kind === 'goblin' ? 0.12 : 0.55, -0.35), v3(0, 0, 1));
        rb.add('head', sx > 0 ? f : f, null, { mat: 'skin' });
        break;
      }
      case 'wolf': case 'bear': {
        const name = `ear${side}`;
        const top = v3(sx * R * 0.55, head.hc + head.RY * 0.78, -R * 0.1);
        if (!rb.has(name)) {
          rb.bone(name, 'head', [top.x, top.y, top.z]);
          c.springs.push({ bone: name, stiffness: 30, damping: 4, weight: 0.35 });
        }
        if (kind === 'wolf') {
          const g = sphere(8, 6, (d, o) => {
            const t = (d.y + 1) / 2;
            o.set(d.x * R * 0.3 * (1 - t * 0.85), t * R * 0.62, d.z * R * 0.12 * (1 - t * 0.7) - t * R * 0.08);
          }, { paint: (d) => (d.z > 0.4 && Math.abs(d.x) < 0.6 && d.y < 0.6 ? 0xf0b8b0 : (d.y > 0.7 ? shadeHex(hairCol, -0.3) : hairCol)) });
          rb.add(name, g, null, { rot: [-0.15, 0, -sx * 0.32], mat: 'fur' });
        } else {
          rb.add(name, blob(R * 0.24, R * 0.22, R * 0.1, 10, 8), hairCol, { pos: [0, R * 0.12, 0], mat: 'fur' });
          rb.add(name, blob(R * 0.13, R * 0.12, R * 0.04, 8, 6), 0x8a5a40, { pos: [0, R * 0.12, R * 0.07], mat: 'fur' });
        }
        break;
      }
      case 'fin': {
        const f = leaf(R * 0.6, R * 0.5, { nu: 3, nv: 5, ridge: 0.02, paint: (u) => (Math.abs(Math.sin(u * 12)) < 0.3 ? shadeHex(s.skin, -0.2) : mixHex(s.skin, c.glow, 0.25)) });
        orient(f, sp, v3(sx, 0.4, -0.6), v3(sx, 0, 0));
        rb.add('head', f, null, { mat: 'scale' });
        break;
      }
    }
    void n; void mirrorX;
  }
}
