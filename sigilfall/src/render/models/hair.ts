/**
 * Anime hair: a scalp cap with a sculpted hairline plus clumps of curved, tapered,
 * flattened locks (elliptical tubes along Catmull-Rom curves) — bangs framing the face,
 * side locks, back volume and a per-style silhouette (spikes, long curtain, ponytail,
 * topknot, mane...). Free-hanging locks are skinned to spring bones (pivot at the
 * attachment point) so the lead's secondary-motion pass can swing them.
 */
import * as THREE from 'three';
import { mixHex, shadeHex, hslHex } from './builder';
import type { Ctx } from './humanoid';
import { sphere, tube, v3, type V3 } from './sculpt';

const PI = Math.PI;

interface LockDef {
  pts: V3[];
  w: number;
  th: number;
  sharp?: number;
  col?: number;
  /** spring bone this lock hangs from (else rigid on the head) */
  bone?: string;
  /** direction for the head→spring blend plane (defaults to the lock's own root→tip) */
  emitTip?: boolean;
  radial?: number;
  segs?: number;
  /** explicit frame reference (thickness axis); defaults to the scalp normal */
  ref?: V3;
}

function rnd(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildHair(c: Ctx): void {
  const { rb, s, head } = c;
  const H = s.hair!;
  const base = H.color;
  const tip = H.tip ?? shadeHex(base, 0.16);
  const C = v3(0, head.hc, 0);
  const R = head.R;
  const dirOf = (th: number, ph: number, out = v3()) => out.set(Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph));
  const tmpP = v3();
  /** point on the scalp at spherical (theta from top, phi from front toward +x), lifted outward */
  const scalp = (th: number, ph: number, lift: number) => {
    head.fn(dirOf(th, ph), tmpP);
    return tmpP.clone().sub(C).multiplyScalar(1 + lift).add(C);
  };
  const outward = (p: V3) => p.clone().sub(C).normalize();
  const helmed = !!s.helm && ['knight', 'hood', 'wizard', 'dragon', 'kabuto', 'tricorn', 'mitre', 'greathelm', 'visor', 'winged'].includes(s.helm.style);
  const r = rnd(Math.floor(base * 0.37) + H.style.length * 97);

  // ---------------------------------------------------------------- springs
  const headPos = rb.wpos('head');
  const addSpring = (name: string, local: [number, number, number], stiff: number, damp: number, weight: number) => {
    if (!rb.has(name)) {
      rb.bone(name, 'head', local);
      c.springs.push({ bone: name, stiffness: stiff, damping: damp, weight });
    }
    return name;
  };

  const locks: LockDef[] = [];
  const style = H.style;
  const hairlineFront = style === 'slick' ? 0.3 : style === 'topknot' ? 0.3 : 0.36;
  // ---------------------------------------------------------------- cap
  const capEnd = (ph: number) => {
    const back = (1 - Math.cos(ph)) / 2; // 0 front, 1 back
    const side = Math.pow(Math.abs(Math.sin(ph)), 2);
    return PI * (hairlineFront + (0.7 - hairlineFront) * back + 0.12 * side * (1 - back));
  };
  const capLift = helmed ? 0.035 : 0.06;
  const capGeo = sphere(26, 12, (d, out) => {
    head.fn(d, out);
    out.sub(C).multiplyScalar(1 + capLift + 0.02 * Math.max(0, d.y)).add(C);
  }, {
    thetaEnd: capEnd,
    paint: (d) => mixHex(shadeHex(base, -0.18), base, Math.min(1, Math.max(0, d.y * 1.4 + 0.3))),
  });
  rb.add('head', capGeo, null, { mat: 'hair' });
  if (helmed && style !== 'long' && style !== 'ponytail' && style !== 'topknot' && style !== 'mane') {
    // only a fringe peeks out under the helm
    for (let i = -2; i <= 2; i++) {
      const ph = i * 0.2;
      locks.push({ pts: [scalp(0.33 * PI, ph, 0.04), scalp(0.4 * PI, ph * 1.1, 0.07), scalp(0.46 * PI, ph * 1.15, 0.05)], w: R * 0.2, th: R * 0.06, sharp: 1.1 });
    }
    emitLocks(c, locks, base, tip, C);
    return;
  }

  // ---------------------------------------------------------------- bangs (all styles but slick/topknot get a full fringe)
  const bangs = (n: number, spread: number, len: number, part = 0, sweep = 0) => {
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
      const ph = part + u * spread;
      const th0 = 0.16 * PI + Math.abs(u) * 0.06 * PI;
      const th1 = (0.43 + len * (1 - Math.abs(u) * 0.35) + (i % 2) * 0.03) * PI;
      const sw = sweep * (1 - Math.abs(u) * 0.3);
      locks.push({
        pts: [scalp(th0, ph, 0.03), scalp((th0 + th1) * 0.5, ph + sw * 0.5, 0.12), scalp(th1 - 0.04 * PI, ph + sw * 0.9, 0.1), scalp(th1, ph + sw * 1.1 + u * 0.05, 0.06)],
        w: R * (0.44 - Math.abs(u) * 0.1), th: R * 0.075, sharp: 1.25,
      });
    }
  };
  // side locks in front of the ears
  const sideLocks = (len: number, perSide: number, bone?: (sx: number) => string, width = 0.24) => {
    for (const sx of [-1, 1]) for (let k = 0; k < perSide; k++) {
      const ph = sx * (0.62 + k * 0.22) * (PI / 2);
      const p0 = scalp(0.3 * PI, ph, 0.03), p1 = scalp(0.5 * PI, ph * 1.05, 0.1);
      const p2 = scalp(0.66 * PI, ph * 1.08, 0.12);
      const pts = [p0, p1, p2];
      if (len > 0) {
        const drop = len * (1 - k * 0.2);
        pts.push(p2.clone().add(v3(sx * R * 0.12, -drop * 0.45, R * 0.1)), p2.clone().add(v3(sx * R * 0.16, -drop, R * 0.06 - k * R * 0.1)));
      }
      locks.push({ pts, w: R * width * (1 - k * 0.15), th: R * 0.08, sharp: 1.05, bone: bone ? bone(sx) : undefined });
    }
  };
  // back volume: rows of locks from the crown down the back
  const backCurtain = (len: number, n: number, bone?: string, flare = 0.25, w = 0.34) => {
    for (let i = 0; i < n; i++) {
      const u = (i / (n - 1)) * 2 - 1;
      const ph = PI + u * 1.35;
      const p0 = scalp(0.22 * PI, ph, 0.02), p1 = scalp(0.5 * PI, ph, 0.13), p2 = scalp(0.68 * PI, ph, 0.14);
      const out = outward(p2);
      const pts = [p0, p1, p2];
      if (len > 0) {
        const sx = Math.sin(ph);
        pts.push(
          p2.clone().add(v3(sx * R * flare * 0.5, -len * 0.4, -R * 0.12 + out.z * R * 0.1)),
          p2.clone().add(v3(sx * R * flare, -len * (0.85 + 0.15 * Math.cos(u * PI)), -R * 0.18)),
        );
      }
      locks.push({ pts, w: R * w, th: R * 0.09, sharp: 0.9, bone });
    }
  };

  switch (style) {
    case 'spiky': {
      bangs(5, 0.55, 0.08, -0.04, -0.14);
      // chunky spikes sweeping back and up (anime protagonist), nape flicks, side spikes
      const spike = (th: number, ph: number, len: number, up: number, back: number, w: number) => {
        const p0 = scalp(th, ph, 0.0);
        const o = outward(p0);
        const tipP = p0.clone().addScaledVector(o, len * 0.6).add(v3(Math.sin(ph) * len * 0.12, len * up, -len * back));
        const mid = p0.clone().lerp(tipP, 0.5).addScaledVector(o, len * 0.1);
        locks.push({ pts: [p0.clone().addScaledVector(o, -R * 0.05), mid, tipP], w, th: w * 0.62, sharp: 1.0, radial: 6 });
      };
      for (let i = 0; i < 7; i++) {
        const ph = PI + (i / 6 - 0.5) * 2.6;
        spike(0.24 * PI + (i % 2) * 0.06 * PI, ph, R * (0.85 + 0.25 * r()), 0.28, 0.7, R * 0.58);
      }
      for (let i = 0; i < 4; i++) {
        const ph = (i < 2 ? -1 : 1) * (0.35 + (i % 2) * 0.45);
        spike(0.14 * PI, ph, R * (0.75 + 0.2 * r()), 0.45, 0.45, R * 0.55);
      }
      spike(0.05 * PI, 0.2, R * 0.85, 0.5, 0.5, R * 0.55);
      for (let i = 0; i < 5; i++) {
        const ph = PI + (i / 4 - 0.5) * 1.7;
        spike(0.52 * PI, ph, R * (0.5 + 0.2 * r()), -0.35, 0.5, R * 0.46);
      }
      for (const sx of [-1, 1]) spike(0.4 * PI, sx * 0.5 * PI, R * 0.55, -0.25, 0.15, R * 0.42);
      sideLocks(0.0, 1, undefined, 0.3);
      break;
    }
    case 'long': {
      const hb = addSpring('hairB', [0, head.hc - head.RY * 0.2, -head.RZ * 0.9], 18, 4.5, 0.85);
      const hL = addSpring('hairL', [head.R * 0.85, head.hc - head.RY * 0.35, head.RZ * 0.1], 22, 5, 0.7);
      const hR = addSpring('hairR', [-head.R * 0.85, head.hc - head.RY * 0.35, head.RZ * 0.1], 22, 5, 0.7);
      bangs(6, 0.62, 0.08, 0.05, 0.08);
      sideLocks(c.k * 0.42, 2, (sx) => (sx > 0 ? hL : hR), 0.26);
      backCurtain(c.k * 0.62, 9, hb, 0.4, 0.36);
      break;
    }
    case 'ponytail': {
      const pony = addSpring('pony', [0, head.hc + head.RY * 0.35, -head.RZ * 1.0], 14, 3.5, 0.9);
      bangs(5, 0.5, 0.06);
      sideLocks(c.k * 0.12, 1);
      backCurtain(0, 7, undefined, 0, 0.32);
      tail(c, locks, rb.wpos(pony).sub(headPos), R, pony, r);
      break;
    }
    case 'topknot': {
      // slicked back with a samurai topknot and a long tail from it
      for (let i = 0; i < 9; i++) {
        const ph = (i / 8 - 0.5) * 2.4;
        locks.push({ pts: [scalp(0.3 * PI, ph, 0.03), scalp(0.12 * PI, ph * 0.4 + PI * 0.04, 0.08), scalp(0.12 * PI, PI - ph * 0.3, 0.08)], w: R * 0.3, th: R * 0.06, sharp: 0.6 });
      }
      const pony = addSpring('pony', [0, head.top - 0.01, -head.RZ * 0.5], 12, 3, 0.95);
      // knot
      const kp = rb.wpos(pony).sub(headPos);
      locks.push({ pts: [kp.clone().add(v3(0, -R * 0.08, R * 0.12)), kp.clone().add(v3(0, R * 0.12, 0)), kp.clone().add(v3(0, R * 0.08, -R * 0.2))], w: R * 0.26, th: R * 0.2, sharp: 0.4 });
      tail(c, locks, kp.clone().add(v3(0, 0, -R * 0.15)), R * 0.9, pony, r, true);
      // loose ronin strands framing the face
      for (const sx of [-1, 1]) locks.push({ pts: [scalp(0.28 * PI, sx * 0.45, 0.06), scalp(0.48 * PI, sx * 0.62, 0.14), scalp(0.62 * PI, sx * 0.66, 0.12).add(v3(0, -R * 0.1, R * 0.06))], w: R * 0.13, th: R * 0.05, sharp: 1.3 });
      break;
    }
    case 'short': {
      bangs(5, 0.55, 0.02, 0.1, 0.1);
      for (let i = 0; i < 9; i++) {
        const ph = PI + (i / 8 - 0.5) * 3.2;
        const p0 = scalp(0.2 * PI, ph, 0.03);
        locks.push({ pts: [p0, scalp(0.42 * PI, ph, 0.12), scalp(0.6 * PI, ph, 0.1)], w: R * 0.36, th: R * 0.09, sharp: 1.1 });
      }
      sideLocks(0, 1, undefined, 0.22);
      break;
    }
    case 'mane': {
      // a lion's mane of fire: thick swept-back locks in three tiers falling to the shoulders,
      // flame tufts licking backwards off the crown, tips glowing when glowTips is set
      const hb = addSpring('hairB', [0, head.hc, -head.RZ * 0.9], 20, 4, 0.6);
      bangs(5, 0.55, 0.05, 0, 0);
      for (let row = 0; row < 3; row++) for (let i = 0; i < 9 - row; i++) {
        const u = (i / (8 - row)) * 2 - 1;
        const ph = PI + u * (1.85 - row * 0.3);
        const th = (0.14 + row * 0.16) * PI;
        const p0 = scalp(th, ph, 0.02);
        const o = outward(p0);
        const len = R * (1.15 + r() * 0.35 + row * 0.3);
        const p1 = p0.clone().addScaledVector(o, len * 0.32).add(v3(0, len * 0.12, -len * 0.25));
        const p2 = p0.clone().addScaledVector(o, len * 0.55).add(v3(Math.sin(ph) * len * 0.12, -len * 0.2 - row * R * 0.25, -len * 0.55));
        const p3 = p2.clone().add(v3(Math.sin(ph) * len * 0.05, -len * 0.3, -len * 0.1 + (r() - 0.5) * R * 0.2));
        locks.push({ pts: [p0, p1, p2, p3], w: R * (0.6 - row * 0.06), th: R * 0.3, sharp: 1.05, bone: row > 0 ? hb : undefined, emitTip: H.glowTips, segs: 10 });
      }
      // flame tufts on the crown, swept back
      for (let i = 0; i < 5; i++) {
        const ph = (i / 4 - 0.5) * 1.5;
        const p0 = scalp(0.12 * PI, ph, 0.02);
        locks.push({ pts: [p0, p0.clone().add(v3(Math.sin(ph) * R * 0.15, R * 0.38, -R * 0.12)), p0.clone().add(v3(Math.sin(ph) * R * 0.3, R * 0.52, -R * 0.62)), p0.clone().add(v3(Math.sin(ph) * R * 0.36, R * 0.42, -R * 1.0))], w: R * 0.48, th: R * 0.17, sharp: 1.3, emitTip: H.glowTips, segs: 10 });
      }
      sideLocks(c.k * 0.08, 1, undefined, 0.36);
      break;
    }
    case 'wild': {
      const hb = addSpring('hairB', [0, head.hc - head.RY * 0.3, -head.RZ * 0.9], 20, 4.5, 0.7);
      bangs(5, 0.6, 0.1, 0.05, -0.1);
      for (let i = 0; i < 12; i++) {
        const ph = PI + (i / 11 - 0.5) * 3.4 + (r() - 0.5) * 0.3;
        const th = 0.2 * PI + (i % 3) * 0.12 * PI;
        const p0 = scalp(th, ph, 0.02);
        const o = outward(p0);
        const len = R * (0.7 + r() * 0.5);
        locks.push({ pts: [p0, p0.clone().addScaledVector(o, len * 0.5).add(v3(0, -len * 0.1, -len * 0.1)), p0.clone().addScaledVector(o, len).add(v3(0, -len * 0.45, -len * 0.25))], w: R * 0.28, th: R * 0.1, sharp: 1.3, bone: th > 0.35 * PI ? hb : undefined });
      }
      sideLocks(c.k * 0.1, 1, undefined, 0.26);
      break;
    }
    case 'slick': {
      // swept back, with a couple of loose strands over the forehead
      for (let i = 0; i < 9; i++) {
        const ph = (i / 8 - 0.5) * 2.2;
        locks.push({ pts: [scalp(0.3 * PI, ph, 0.03), scalp(0.15 * PI, ph * 0.7, 0.12), scalp(0.4 * PI, PI - ph * 0.5, 0.14), scalp(0.62 * PI, PI - ph * 0.6, 0.12)], w: R * 0.32, th: R * 0.08, sharp: 0.8 });
      }
      const hb = addSpring('hairB', [0, head.hc - head.RY * 0.4, -head.RZ * 0.9], 18, 4.5, 0.8);
      for (let i = 0; i < 6; i++) {
        const u = (i / 5) * 2 - 1;
        const ph = PI + u * 0.9;
        const p0 = scalp(0.55 * PI, ph, 0.08);
        locks.push({ pts: [p0, p0.clone().add(v3(Math.sin(ph) * R * 0.2, -R * 0.4, -R * 0.12)), p0.clone().add(v3(Math.sin(ph) * R * 0.35, -R * 0.9, -R * 0.08))], w: R * 0.26, th: R * 0.08, sharp: 1.2, bone: hb });
      }
      for (const sx of [-1, 1]) locks.push({ pts: [scalp(0.2 * PI, sx * 0.12, 0.08), scalp(0.36 * PI, sx * 0.3, 0.16), scalp(0.5 * PI, sx * 0.34, 0.1)], w: R * 0.14, th: R * 0.05, sharp: 1.3 });
      break;
    }
  }
  emitLocks(c, locks, base, tip, C, r);
}

/** Ponytail / topknot tail: a bundle of locks swinging from a spring bone. */
function tail(c: Ctx, locks: LockDef[], root: V3, R: number, bone: string, r: () => number, straight = false): void {
  const n = straight ? 5 : 6;
  const len = c.k * (straight ? 0.5 : 0.55);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2;
    const ox = Math.cos(a) * R * 0.08, oz = Math.sin(a) * R * 0.06;
    locks.push({
      pts: [root.clone().add(v3(ox, R * 0.05, oz)), root.clone().add(v3(ox * 1.6, -len * 0.2, -R * 0.35 + oz)), root.clone().add(v3(ox * 2.2 + (r() - 0.5) * R * 0.2, -len * 0.62, -R * 0.42)), root.clone().add(v3(ox * 1.2, -len, -R * 0.22))],
      w: R * 0.26, th: R * 0.14, sharp: 1.1, bone,
    });
  }
  // tie ring
  locks.push({ pts: [root.clone().add(v3(-R * 0.1, 0, 0)), root.clone().add(v3(0, 0.002, -R * 0.08)), root.clone().add(v3(R * 0.1, 0, 0))], w: R * 0.08, th: R * 0.08, col: 0xc0303a, sharp: 0 });
}

function emitLocks(c: Ctx, locks: LockDef[], base: number, tip: number, C: V3, r: () => number = Math.random): void {
  const { rb } = c;
  const headM = rb.rest('head');
  let li = 0;
  for (const L of locks) {
    li++;
    const col = L.col ?? hslHex(base, (r() - 0.5) * 0.015, 0, (r() - 0.5) * 0.06);
    const streak = L.emitTip || li % 4 === 1;
    const tipC = streak ? tip : mixHex(base, tip, 0.25);
    const sharp = L.sharp ?? 1;
    const ref = L.ref ? L.ref : (_s: number, p: V3) => p.clone().sub(C).normalize();
    const geo = tube(L.pts, {
      r: (t) => {
        const f = (0.7 + 0.3 * Math.min(1, t * 4)) * Math.pow(Math.max(0, 1 - t), sharp) + 0.004;
        return [L.w * 0.5 * f, L.th * 0.5 * f];
      },
      radial: L.radial ?? 6,
      segs: L.segs ?? Math.max(6, L.pts.length * 3),
      ref,
      caps: [true, false],
      paint: (t) => mixHex(shadeHex(col, -0.16), mixHex(col, tipC, L.emitTip ? 0.85 : 0.6), Math.pow(t, 1.5)),
    });
    let emitAttr: Float32Array | null = null;
    if (L.emitTip) {
      // per-vertex emissive ramp toward the tip (fire mane)
      const n = geo.attributes.position.count;
      emitAttr = new Float32Array(n);
      const R6 = L.radial ?? 6;
      for (let i = 0; i < n; i++) {
        const ring = Math.floor(i / R6);
        const t = ring / (L.segs ?? Math.max(6, L.pts.length * 3));
        emitAttr[i] = Math.max(0, (t - 0.45) / 0.55);
      }
      geo.setAttribute('emit', new THREE.BufferAttribute(emitAttr, 1));
    }
    if (L.bone) {
      // blend head → spring bone along the lock
      const root = L.pts[0].clone().applyMatrix4(headM);
      const end = L.pts[L.pts.length - 1].clone().applyMatrix4(headM);
      const dir = end.clone().sub(root);
      const len = dir.length();
      dir.normalize();
      rb.add('head', geo, null, { mat: 'hair', chain: { bones: ['head', L.bone], planes: [{ o: root.clone().addScaledVector(dir, len * 0.3), n: dir, r: len * 0.28 }] } });
    } else rb.add('head', geo, null, { mat: 'hair' });
  }
}

// ====================================================================== beards
export function buildBeard(c: Ctx): void {
  const { rb, s, head } = c;
  const bd = s.beard!;
  const col = bd.color;
  const R = head.R;
  const p = v3(), n = v3();
  const locks: LockDef[] = [];
  const C = v3(0, head.hc, 0);
  if (bd.style === 'full') {
    // sculpted, neatly trimmed beard: a shell over the jaw that starts below the lower lip,
    // climbs the jawline into sideburns, plus a short moustache
    const C = v3(0, head.hc, 0);
    const shellG = sphere(22, 8, (d, o) => {
      head.fn(d, o);
      const ph = Math.atan2(d.x, d.z);
      const th = Math.acos(Math.max(-1, Math.min(1, d.y)));
      const a = Math.abs(ph);
      // beard line (theta where the beard starts) by angle around the head
      const line = a < 0.45 ? PI * (0.86 + 0.03 * (a / 0.45)) : a < 1.55 ? PI * (0.89 - 0.33 * ((a - 0.45) / 1.1)) : PI * 0.56;
      const inside = th < line || a > 1.75;
      const depth = inside ? -0.01 : 0.07 * Math.min(1, (th - line) / 0.18) * (a > 1.45 ? 0.5 : 1);
      o.sub(C).multiplyScalar(1 + depth).add(C);
      if (!inside && d.z > 0.3) o.y -= R * 0.05 * Math.max(0, -d.y); // fuller chin
    }, { thetaStart: PI * 0.5, thetaEnd: () => PI, paint: (d) => (Math.sin(Math.atan2(d.x, d.z) * 22) > 0.6 ? shadeHex(col, -0.12) : col) });
    rb.add('head', shellG, null, { mat: 'hair' });
    for (const sx of [-1, 1]) {
      head.surface(sx * R * 0.06, head.mouthY + head.RY * 0.11, p, n);
      locks.push({ pts: [p.clone().addScaledVector(n, 0.003), p.clone().add(v3(sx * R * 0.16, -R * 0.02, -R * 0.01)), p.clone().add(v3(sx * R * 0.3, -R * 0.1, -R * 0.08))], w: R * 0.12, th: R * 0.05, sharp: 1.1 });
    }
  } else if (bd.style === 'goatee') {
    head.surface(0, head.chin + head.RY * 0.12, p, n);
    locks.push({ pts: [p.clone().addScaledVector(n, -0.004), p.clone().add(v3(0, -R * 0.22, R * 0.08)), p.clone().add(v3(0, -R * 0.5, R * 0.02))], w: R * 0.22, th: R * 0.12, sharp: 1.4 });
    for (const sx of [-1, 1]) {
      head.surface(sx * R * 0.08, head.mouthY + head.RY * 0.12, p, n);
      locks.push({ pts: [p.clone().addScaledVector(n, 0.004), p.clone().add(v3(sx * R * 0.2, -R * 0.05, 0)), p.clone().add(v3(sx * R * 0.26, -R * 0.25, -R * 0.02))], w: R * 0.08, th: R * 0.05, sharp: 1.2 });
    }
  } else {
    for (const sx of [-1, 1]) {
      head.surface(sx * R * 0.3, head.mouthY - head.RY * 0.2, p, n);
      locks.push({ pts: [p.clone(), p.clone().add(v3(0, -R * 0.4, R * 0.08)), p.clone().add(v3(0, -R * 0.9, R * 0.04))], w: R * 0.16, th: R * 0.14, sharp: 0.5 });
    }
  }
  emitLocks(c, locks, col, shadeHex(col, 0.12), C);
}
