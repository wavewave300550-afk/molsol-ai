/**
 * Quadrupeds (wolves, drakes, boars) and floaters (wisps, void eyes, lanterns), sculpted
 * from lofted tubes with smooth-skinned legs, necks and tails, fur ruffs, scale plates,
 * glowing eyes and snarling jaws. Faces +Z.
 */
import * as THREE from 'three';
import { G, mixHex, shadeHex, type RigBuilder } from './builder';
import type { SpringDef } from './humanoid';
import { blob, leaf, mirrorX, orient, sheet, sphere, tube, v3, type V3 } from './sculpt';
import type { FloaterSpec, QuadrupedSpec } from './spec';

const PI = Math.PI;
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

function spring(rb: RigBuilder, springs: SpringDef[], name: string, parent: string, pos: [number, number, number], k: number, d: number, w: number, rot: [number, number, number] = [0, 0, 0]): string {
  rb.bone(name, parent, pos, rot);
  springs.push({ bone: name, stiffness: k, damping: d, weight: w });
  return name;
}

/** tapered lock / tuft */
function tuft(pts: V3[], w: number, th: number, col: number, tip: number, sharp = 1.1): THREE.BufferGeometry {
  return tube(pts, {
    r: (t) => { const f = (0.75 + 0.25 * Math.min(1, t * 4)) * Math.pow(Math.max(0, 1 - t), sharp) + 0.004; return [w * 0.5 * f, th * 0.5 * f]; },
    radial: 6, segs: Math.max(5, pts.length * 3), caps: [true, false],
    paint: (t) => mixHex(shadeHex(col, -0.12), tip, Math.pow(t, 1.3) * 0.85),
  });
}

// ====================================================================== quadrupeds
export function buildQuadruped(rb: RigBuilder, s: QuadrupedSpec): { height: number; springs: SpringDef[] } {
  const springs: SpringDef[] = [];
  const drake = s.kind === 'drake', boar = s.kind === 'boar';
  const boss = s.armor !== undefined;
  const legH = drake ? 0.46 : boar ? 0.42 : 0.56;
  const bodyY = legH + (drake ? 0.2 : 0.22);
  const LZ = drake ? 0.5 : 0.48; // half body length
  rb.bone('body', 'root');
  rb.bone('torso', 'body', [0, bodyY, 0]);
  rb.bone('neck', 'torso', [0, 0.1, LZ * 0.82], [drake ? -0.75 : -0.35, 0, 0]);
  rb.bone('head', 'neck', [0, drake ? 0.42 : 0.24, 0.0], [drake ? 0.85 : 0.4, 0, 0]);
  rb.bone('jaw', 'head', [0, -0.05, 0.06]);
  const fx = drake ? 0.19 : 0.17;
  const legs: Array<[string, number, number, boolean]> = [['legFR', -fx, LZ * 0.62, true], ['legFL', fx, LZ * 0.62, true], ['legBR', -fx, -LZ * 0.72, false], ['legBL', fx, -LZ * 0.72, false]];
  for (const [n, x, z, front] of legs) {
    rb.bone(n, 'torso', [x, -0.06, z]);
    rb.bone(n + '2', n, [0, -legH * (front ? 0.5 : 0.48), front ? 0.02 : -0.09]);
  }
  rb.bone('tail', 'torso', [0, drake ? 0.02 : 0.1, -LZ * 0.98], [drake ? 0.35 : -0.45, 0, 0]);
  const t1 = spring(rb, springs, 'tail1', 'tail', [0, 0, -(drake ? 0.32 : 0.16)], drake ? 14 : 18, 3, 0.8);
  const t2 = spring(rb, springs, 'tail2', t1, [0, 0, -(drake ? 0.32 : 0.16)], drake ? 11 : 14, 2.6, 1.0);

  const body = s.body, belly = s.belly, acc = s.accent;
  const glowAcc = acc === s.glow;
  // ------------------------------------------------------------------ torso (lofted along z)
  const by = bodyY;
  const spine = [v3(0, by + 0.02, -LZ * 1.02), v3(0, by + 0.04, -LZ * 0.55), v3(0, by + 0.02, 0), v3(0, by + (drake ? 0.04 : 0.08), LZ * 0.55), v3(0, by + (drake ? 0.08 : 0.14), LZ * 0.98)];
  const prof = (t: number): [number, number] => {
    // hips → waist → deep chest → shoulders
    const hips = Math.exp(-Math.pow((t - 0.15) / 0.17, 2));
    const chest = Math.exp(-Math.pow((t - 0.7) / 0.22, 2));
    const w = (drake ? 0.2 : boar ? 0.24 : 0.17) + 0.04 * hips + (drake ? 0.05 : 0.07) * chest;
    const h = (drake ? 0.19 : boar ? 0.24 : 0.17) + 0.04 * hips + (drake ? 0.07 : boar ? 0.08 : 0.12) * chest;
    const end = Math.min(1, t * 9, (1 - t) * 7);
    return [w * (0.55 + 0.45 * end), h * (0.6 + 0.4 * end)];
  };
  const torsoGeo = tube(spine, {
    r: prof, radial: 18, segs: 22, ref: v3(0, 1, 0),
    shift: (t) => [0, -0.05 * Math.exp(-Math.pow((t - 0.68) / 0.2, 2)) * (drake ? 0.6 : 1)],
    paint: (t, a) => {
      const down = -Math.sin(a);
      if (down > 0.45) return drake && Math.sin(t * 60) > 0.3 ? shadeHex(belly, -0.12) : belly;
      if (down > 0.2) return mixHex(body, belly, (down - 0.2) / 0.25);
      if (drake && Math.sin(t * 70 + a * 4) > 0.75) return shadeHex(body, -0.15);
      if (!drake && Math.sin(t * 90 + a * 9) > 0.8) return shadeHex(body, 0.08);
      return body;
    },
  });
  rb.add('torso', torsoGeo, null, { world: true, mat: drake ? 'scale' : 'fur' });

  // ------------------------------------------------------------------ legs
  for (const [n, , , front] of legs) {
    const n2 = n + '2';
    const H = rb.wpos(n), K = rb.wpos(n2), A = rb.wpos(n2, [0, -legH * (front ? 0.5 : 0.52), front ? 0.03 : 0.05]);
    const top = H.clone().add(v3(0, 0.12, 0));
    const pts = [top, H.clone().lerp(K, 0.45).add(v3(0, 0, front ? 0.02 : -0.03)), K, K.clone().lerp(A, 0.5), A];
    const thick = (drake ? 1.1 : boar ? 1.15 : 1) * (front ? 1 : 1.12);
    const r = (t: number): [number, number] => {
      const thigh = Math.exp(-Math.pow((t - 0.15) / 0.22, 2));
      const rr = (0.04 + 0.075 * thigh) * thick;
      return [rr * 0.85, rr * (1 + 0.25 * thigh)];
    };
    const kneeT = 0.5;
    const g = tube(pts, { r, radial: 10, segs: 14, ref: v3(0, 0, 1), caps: [false, false], paint: (t) => (t > 0.85 ? shadeHex(body, -0.2) : body) });
    rb.add(n, g, null, { world: true, chain: { bones: ['torso', n, n2], planes: [{ o: H.clone().add(v3(0, 0.03, 0)), n: v3(0, -1, 0), r: 0.06 }, { o: K, n: A.clone().sub(H).normalize(), r: 0.05 }] }, mat: drake ? 'scale' : 'fur' });
    void kneeT;
    // paw: pad + toes + claws
    const pawCol = shadeHex(body, -0.25);
    const az = A.clone();
    rb.add(n2, blob(0.07 * thick, 0.045, 0.09 * thick, 10, 7, (d) => (d.y < 0 ? -0.2 * d.y * d.y : 0)), pawCol, { world: true, pos: [az.x, az.y - 0.02, az.z + 0.03], mat: drake ? 'scale' : 'fur' });
    for (let i = -1; i <= 1; i++) {
      const tp = v3(az.x + i * 0.035 * thick, az.y - 0.03, az.z + 0.1 * thick);
      rb.add(n2, blob(0.022 * thick, 0.022, 0.03, 8, 5), pawCol, { world: true, pos: [tp.x, tp.y, tp.z], mat: 'fur' });
      rb.add(n2, orient(G.cone(0.012 * thick, 0.05, 5), tp.clone().add(v3(0, -0.005, 0.03)), v3(0, -0.5, 1), v3(0, 1, 0)), 0xf0ead8, { world: true, mat: 'bone' });
    }
  }

  // ------------------------------------------------------------------ neck & head
  const nb = rb.wpos('neck'), hb = rb.wpos('head');
  const neckTop = hb.clone().add(v3(0, 0.02, -0.04));
  const neckGeo = tube([nb.clone().add(v3(0, -0.04, -0.12)), nb.clone().lerp(neckTop, 0.5).add(v3(0, 0.02, 0)), neckTop], {
    r: (t) => { const rr = (drake ? 0.12 : boar ? 0.19 : 0.15) * (1 - 0.35 * t); return [rr, rr * 1.12]; }, radial: 14, segs: 10, ref: v3(0, 1, 0.3), caps: [false, false],
    paint: (_t, a) => (-Math.sin(a) > 0.4 ? belly : body),
  });
  rb.add('neck', neckGeo, null, { world: true, chain: { bones: ['torso', 'neck', 'head'], planes: [{ o: nb, n: neckTop.clone().sub(nb).normalize(), r: 0.07 }, { o: hb.clone().add(v3(0, -0.02, -0.03)), n: neckTop.clone().sub(nb).normalize(), r: 0.05 }] }, mat: drake ? 'scale' : 'fur' });

  const eyes = s.eyes;
  if (drake) buildDrakeHead(rb, s, springs);
  else buildBeastHead(rb, s, boar);

  // ------------------------------------------------------------------ back: ruff, spines, plates
  if (!drake) {
    // shaggy ruff around the neck and shoulders
    const ruffCol = boar ? shadeHex(body, -0.2) : shadeHex(body, 0.12);
    for (let i = 0; i < 14; i++) {
      const a = (i / 13) * PI * 1.5 - PI * 0.75; // around the top of the neck
      const base = nb.clone().add(v3(Math.sin(a) * 0.15, 0.04 + Math.cos(a) * 0.12, -0.02 - Math.abs(Math.sin(a)) * 0.03));
      const out = v3(Math.sin(a), Math.cos(a) * 0.8, -0.6).normalize();
      const L = 0.16 + 0.06 * hash(i);
      rb.add('torso', tuft([base, base.clone().addScaledVector(out, L * 0.5).add(v3(0, 0.02, -0.03)), base.clone().addScaledVector(out, L).add(v3(0, -0.05, -0.08))], 0.1, 0.05, ruffCol, shadeHex(ruffCol, 0.2)), null, { world: true, mat: 'fur' });
    }
    // fur tufts along the flanks
    for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) {
      const z = -LZ * 0.6 + i * 0.17;
      const base = v3(sx * 0.17, by - 0.02 + Math.sin(i) * 0.02, z);
      rb.add('torso', tuft([base, base.clone().add(v3(sx * 0.04, -0.04, -0.04)), base.clone().add(v3(sx * 0.05, -0.12, -0.08))], 0.07, 0.025, body, shadeHex(body, -0.15)), null, { world: true, mat: 'fur' });
    }
  }
  // thorn / crest spines along the spine (glow when the accent is the glow colour)
  const nSp = drake ? 9 : 7;
  for (let i = 0; i < nSp; i++) {
    const t = i / (nSp - 1);
    const z = LZ * 0.7 - t * LZ * 1.55;
    const h = (drake ? 0.12 : 0.17) * (1 - Math.abs(t - 0.35) * 0.8) + 0.03;
    const p = v3(0, by + prof(1 - (z + LZ) / (2 * LZ))[1] * 0.92 + 0.02, z);
    const g = leaf(h, h * 0.55, { nu: 2, nv: 4, thick: 0.012, ridge: 0.1, tipSharp: 0.6, paint: (_u, v) => mixHex(acc, glowAcc ? 0xffffff : shadeHex(acc, 0.3), v * 0.5) });
    orient(g, p, v3(0, 1, -0.7), v3(1, 0, 0));
    rb.add('torso', g, null, { world: true, mat: drake ? 'bone' : 'bone', kind: glowAcc && !drake ? 'glow' : 'body' });
  }
  if (boss) {
    // armoured saddle-plates with a glowing rune ring, rift crystals bursting from the back
    const arm = s.armor!;
    for (let i = 0; i < 3; i++) {
      const z = LZ * 0.35 - i * 0.26;
      const g = sphere(16, 6, (d, o) => o.set(d.x * 0.29, d.y * 0.2, d.z * 0.16), { thetaEnd: () => PI * 0.42, paint: (d) => (d.y < 0.45 ? mixHex(arm, s.glow, 0.15) : arm) });
      rb.add('torso', g, null, { world: true, pos: [0, by + 0.1 - i * 0.01, z], rot: [0.12, 0, 0], mat: 'darkmetal' });
    }
    rb.add('torso', G.torus(0.22, 0.012, 4, 28), s.glow, { world: true, pos: [0, by + 0.17, LZ * 0.25], rot: [PI / 2 - 0.15, 0, 0], kind: 'glow' });
    for (let i = 0; i < 5; i++) {
      const p = v3((hash(i) - 0.5) * 0.25, by + 0.2, -0.1 + (hash(i * 3) - 0.5) * 0.5);
      const g = G.oct(0.06);
      g.scale(0.6, 2.4 + hash(i * 7), 0.6);
      orient(g, p, v3((hash(i * 5) - 0.5) * 0.8, 1, (hash(i * 9) - 0.5) * 0.6), v3(0, 0, 1));
      rb.add('torso', g, i % 2 ? s.glow : mixHex(s.glow, 0xffffff, 0.3), { world: true, kind: 'glow' });
    }
  }

  // ------------------------------------------------------------------ tail
  const tb = rb.wpos('tail');
  const tp1 = rb.wpos(t1), tp2 = rb.wpos(t2);
  const tail = drake
    ? [tb.clone().add(v3(0, 0.02, 0.15)), tb, tp1, tp2, tp2.clone().add(rb.wdir(t2, [0, 0, -1]).multiplyScalar(0.35))]
    : [tb.clone().add(v3(0, 0.0, 0.08)), tb, tp1, tp2, tp2.clone().add(rb.wdir(t2, [0, 0.4, -1]).multiplyScalar(0.12))];
  const tChain = { bones: ['torso', 'tail', t1, t2], planes: [{ o: tb, n: rb.wdir('tail', [0, 0, -1]), r: 0.06 }, { o: tp1, n: rb.wdir(t1, [0, 0, -1]), r: 0.08 }, { o: tp2, n: rb.wdir(t2, [0, 0, -1]), r: 0.08 }] };
  rb.add('tail', tube(tail, {
    r: drake ? (t) => { const rr = 0.13 * (1 - t) + 0.01; return [rr, rr * 0.85]; } : (t) => { const rr = 0.04 + 0.075 * Math.sin(Math.min(1, t * 1.05) * PI * 0.85); return [rr, rr]; },
    radial: 12, segs: 20, ref: v3(0, 1, 0),
    paint: drake ? (t, a) => (-Math.sin(a) > 0.4 ? belly : shadeHex(body, -0.1 * t)) : (t) => (t > 0.78 ? (boss ? s.glow : mixHex(body, 0xf2f0ea, 0.6)) : body),
  }), null, { world: true, chain: tChain, mat: drake ? 'scale' : 'fur', emit: !drake && boss ? 0.15 : 0 });
  if (drake) {
    const curve = new THREE.CatmullRomCurve3(tail);
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      const p = curve.getPointAt(t), d = curve.getTangentAt(t);
      const rr = 0.13 * (1 - t) + 0.01;
      rb.add('tail', orient(G.cone(0.035 * (1 - t * 0.5), 0.1 * (1 - t * 0.5), 5), p.clone().add(v3(0, rr * 0.85, 0)), v3(0, 1, 0).addScaledVector(d, -0.8), d), acc, { world: true, chain: tChain, mat: 'bone' });
    }
    // tail blade
    rb.add('tail', orient(G.cone(0.06, 0.18, 4), tail[4].clone(), rb.wdir(t2, [0, 0, -1]), v3(0, 1, 0)), acc, { world: true, chain: tChain, mat: 'bone' });
  }

  // ------------------------------------------------------------------ wings
  if (s.wings !== undefined) {
    for (const side of ['L', 'R'] as const) {
      const sx = side === 'L' ? 1 : -1;
      const b = `wing${side}`;
      rb.bone(b, 'torso', [sx * 0.16, 0.2, LZ * 0.32], [0.1, sx * 0.1, sx * 0.35]);
      const parts: THREE.BufferGeometry[] = [];
      const cols: Array<number | null> = [];
      const S = 1.15;
      const shoulder = v3(0, 0, 0), elbow = v3(0.32 * S, 0.28 * S, -0.1 * S), wrist = v3(0.62 * S, 0.42 * S, -0.22 * S);
      parts.push(tube([shoulder, elbow, wrist], { r: (t) => 0.045 * (1.2 - 0.6 * t), radial: 8, segs: 12 }));
      cols.push(shadeHex(body, -0.1));
      const fingers = [v3(0.55, 0.25, -0.25), v3(0.75, -0.2, -0.3), v3(0.4, -0.7, -0.35), v3(0.05, -0.9, -0.3)];
      const lens = [0.5, 0.6, 0.62, 0.55];
      const tips: V3[] = [];
      fingers.forEach((f, i) => {
        const tip = wrist.clone().addScaledVector(f.normalize(), lens[i] * S);
        tips.push(tip);
        parts.push(tube([wrist, wrist.clone().lerp(tip, 0.5).add(v3(0, 0.04, 0)), tip], { r: (t) => 0.025 * (1 - 0.75 * t), radial: 6, segs: 8 }));
        cols.push(shadeHex(body, -0.1));
      });
      parts.push(orient(G.cone(0.03, 0.12, 6), wrist.clone().add(v3(0, 0.04, 0)), v3(0.2, 1, 0), v3(0, 0, 1)));
      cols.push(0xf0ead8);
      const edges = [v3(-0.05, -0.15, -0.55), ...tips.slice().reverse()];
      const anchors = [v3(0, -0.05, -0.1), wrist, wrist, wrist, wrist];
      const segs = edges.length - 1;
      const mem = sheet((u, vv, out) => {
        const fu = u * segs;
        const i = Math.min(segs - 1, Math.floor(fu));
        const f = fu - i;
        const a = anchors[i].clone().lerp(anchors[i + 1], f);
        const e = edges[i].clone().lerp(edges[i + 1], f);
        const t = (1 - vv) * (1 - 0.2 * Math.sin(PI * f));
        out.copy(a).lerp(e, t);
        out.z -= 0.05 * Math.sin(PI * f) * t;
      }, {
        nu: segs * 4, nv: 5, thick: 0.006,
        paintOuter: (u, vv) => shadeHex(mixHex(s.wings!, body, vv * 0.3), Math.abs(((u * segs) % 1) - 0.5) < 0.05 ? 0.1 : 0),
        paintInner: (_u, vv) => shadeHex(s.wings!, 0.1 - vv * 0.15),
      });
      parts.push(mem);
      cols.push(null);
      parts.forEach((g, i) => rb.add(b, sx > 0 ? g : mirrorX(g), cols[i], { mat: i === parts.length - 1 ? 'leather' : 'scale' }));
    }
  }
  void eyes;
  const headTop = rb.wpos('head').y + (drake ? 0.3 : 0.25);
  return { height: Math.max(headTop, bodyY + 0.35), springs };
}

function buildBeastHead(rb: RigBuilder, s: QuadrupedSpec, boar: boolean): void {
  const body = s.body, belly = s.belly;
  // skull + muzzle in head space (+z forward)
  const skull = sphere(16, 12, (d, o) => {
    const fwd = Math.max(0, d.z);
    o.set(d.x * 0.15 * (1 - 0.15 * fwd), d.y * 0.13, d.z * 0.16);
    o.y += 0.03;
    // brow ridge
    if (d.z > 0.4 && d.y > 0.1) o.y += 0.02 * d.z;
  }, { paint: (d) => (d.y < -0.4 ? belly : body) });
  rb.add('head', skull, null, { mat: 'fur' });
  const mz = boar ? 0.3 : 0.26;
  const muzzle = tube([v3(0, 0.0, 0.06), v3(0, -0.01, 0.06 + mz * 0.5), v3(0, -0.02, 0.06 + mz)], {
    r: (t) => [0.085 * (1 - 0.35 * t), 0.07 * (1 - 0.3 * t)], radial: 12, segs: 8, ref: v3(0, 1, 0), caps: [false, true],
    paint: (t, a) => (Math.sin(a) < -0.2 ? belly : t > 0.85 ? 0x1a1418 : body),
  });
  rb.add('head', muzzle, null, { mat: 'fur' });
  rb.add('head', blob(0.035, 0.028, 0.025, 8, 6), 0x141018, { pos: [0, 0.02, 0.06 + mz + 0.01], mat: 'leather' });
  // snarl: upper fangs + gum line
  for (const sx of [-1, 1]) {
    rb.add('head', G.cone(0.014, 0.06, 5), 0xf6f0e0, { pos: [sx * 0.045, -0.06, 0.06 + mz * 0.75], rot: [PI, 0, 0], mat: 'bone' });
    if (boar) rb.add('head', tube([v3(sx * 0.06, -0.06, 0.06 + mz * 0.8), v3(sx * 0.1, 0.0, 0.06 + mz * 0.85), v3(sx * 0.1, 0.06, 0.06 + mz * 0.7)], { r: (t) => 0.022 * (1 - t * 0.8), radial: 6, segs: 6 }), 0xf2ead2, { mat: 'bone' });
  }
  for (let i = 0; i < 4; i++) rb.add('head', G.cone(0.008, 0.025, 4), 0xf6f0e0, { pos: [(i - 1.5) * 0.022, -0.05, 0.06 + mz * 0.95], rot: [PI, 0, 0], mat: 'bone' });
  // lower jaw
  const jaw = tube([v3(0, -0.03, -0.02), v3(0, -0.035, mz * 0.6), v3(0, -0.03, mz * 0.95)], {
    r: (t) => [0.07 * (1 - 0.35 * t), 0.03 * (1 - 0.2 * t)], radial: 10, segs: 6, ref: v3(0, 1, 0),
    paint: (_t, a) => (Math.sin(a) > 0.5 ? 0x5a1a22 : belly),
  });
  rb.add('jaw', jaw, null, { mat: 'fur' });
  for (const sx of [-1, 1]) rb.add('jaw', G.cone(0.011, 0.045, 5), 0xf6f0e0, { pos: [sx * 0.035, 0.0, mz * 0.85], mat: 'bone' });
  // eyes: glowing almonds under a heavy brow
  for (const sx of [-1, 1]) {
    const g = blob(0.034, 0.016, 0.012, 10, 6);
    rb.add('head', g, s.eyes, { pos: [sx * 0.085, 0.06, 0.125], rot: [0.1, sx * 0.55, -sx * 0.3], kind: 'glow' });
    rb.add('head', blob(0.05, 0.016, 0.03, 8, 5), shadeHex(body, -0.25), { pos: [sx * 0.08, 0.085, 0.12], rot: [0, sx * 0.4, -sx * 0.35], mat: 'fur' });
  }
  // ears
  for (const sx of [-1, 1]) {
    const ear = sphere(8, 6, (d, o) => {
      const t = (d.y + 1) / 2;
      o.set(d.x * 0.06 * (1 - t * 0.85), t * (boar ? 0.1 : 0.15), d.z * 0.025 * (1 - t * 0.7));
    }, { paint: (d) => (d.z > 0.4 && d.y < 0.5 ? 0x7a4a50 : body) });
    rb.add('head', ear, null, { pos: [sx * 0.09, 0.12, -0.02], rot: [-0.3, 0, -sx * 0.35], mat: 'fur' });
  }
  if (s.horns !== undefined) for (const sx of [-1, 1]) {
    rb.add('head', tube([v3(sx * 0.07, 0.12, 0.04), v3(sx * 0.16, 0.18, -0.02), v3(sx * 0.2, 0.3, 0.06), v3(sx * 0.17, 0.4, 0.14)], { r: (t) => 0.03 * (1 - t) + 0.003, radial: 7, segs: 12, paint: (t) => mixHex(s.horns!, 0xffffff, t * 0.3) }), null, { mat: 'bone' });
  }
}

function buildDrakeHead(rb: RigBuilder, s: QuadrupedSpec, springs: SpringDef[]): void {
  const body = s.body, belly = s.belly, acc = s.accent;
  void springs;
  const skull = sphere(16, 12, (d, o) => {
    const fwd = Math.max(0, d.z);
    o.set(d.x * 0.15 * (1 - 0.35 * fwd), d.y * 0.11 * (1 - 0.2 * fwd), d.z * 0.3);
    o.z += 0.08;
    if (d.y > 0.3 && d.z > -0.2 && d.z < 0.5) o.y += 0.03 * d.y; // brow plates
  }, { paint: (d) => (d.y < -0.35 ? belly : Math.sin(d.x * 20) * Math.sin(d.z * 16) > 0.5 ? shadeHex(body, -0.15) : body) });
  rb.add('head', skull, null, { mat: 'scale' });
  rb.add('head', blob(0.12, 0.035, 0.24, 10, 6), shadeHex(body, -0.05), { pos: [0, -0.06, 0.16], mat: 'scale' });
  // lower jaw with teeth
  const jaw = sphere(12, 8, (d, o) => {
    const fwd = Math.max(0, d.z);
    o.set(d.x * 0.11 * (1 - 0.35 * fwd), d.y * 0.035, d.z * 0.22);
    o.z += 0.12;
  }, { paint: (d) => (d.y > 0.4 ? 0x6a1a1a : belly) });
  rb.add('jaw', jaw, null, { pos: [0, -0.02, 0], mat: 'scale' });
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) {
    rb.add('head', G.cone(0.009, 0.035, 4), 0xf6f0e0, { pos: [sx * (0.075 - i * 0.012), -0.09, 0.12 + i * 0.055], rot: [PI, 0, 0], mat: 'bone' });
    rb.add('jaw', G.cone(0.008, 0.03, 4), 0xf6f0e0, { pos: [sx * (0.07 - i * 0.012), 0.025, 0.12 + i * 0.05], mat: 'bone' });
  }
  // nostrils with ember glow, eyes
  for (const sx of [-1, 1]) {
    rb.add('head', G.sphere(0.012, 6, 4), s.glow, { pos: [sx * 0.03, 0.0, 0.37], kind: 'glow' });
    rb.add('head', blob(0.03, 0.014, 0.012, 10, 6), s.eyes, { pos: [sx * 0.105, 0.04, 0.16], rot: [0, sx * 0.6, -sx * 0.2], kind: 'glow' });
    rb.add('head', blob(0.05, 0.015, 0.04, 8, 5), shadeHex(body, -0.3), { pos: [sx * 0.1, 0.065, 0.15], rot: [0, sx * 0.4, -sx * 0.25], mat: 'scale' });
  }
  // swept horns + cheek frills
  const hc = s.horns ?? 0xe8e0c8;
  for (const sx of [-1, 1]) {
    rb.add('head', tube([v3(sx * 0.08, 0.08, 0.02), v3(sx * 0.13, 0.15, -0.12), v3(sx * 0.15, 0.2, -0.3), v3(sx * 0.12, 0.3, -0.45)], { r: (t) => 0.035 * (1 - t) + 0.003, radial: 7, segs: 12, paint: (t) => mixHex(hc, 0xffffff, t * 0.3) }), null, { mat: 'bone' });
    rb.add('head', tube([v3(sx * 0.05, 0.1, 0.1), v3(sx * 0.07, 0.17, 0.02), v3(sx * 0.07, 0.2, -0.08)], { r: (t) => 0.018 * (1 - t) + 0.002, radial: 5, segs: 6 }), hc, { mat: 'bone' });
    const fr = leaf(0.2, 0.12, { nu: 3, nv: 4, ridge: 0.05, paint: (u, v) => (Math.abs(Math.sin(u * 9)) < 0.25 ? acc : mixHex(acc, body, v)) });
    orient(fr, v3(sx * 0.12, -0.02, -0.02), v3(sx * 0.8, 0.2, -1), v3(sx, 0, 0));
    rb.add('head', fr, null, { mat: 'scale' });
  }
}

// ====================================================================== floaters
export function buildFloater(rb: RigBuilder, s: FloaterSpec): { height: number; springs: SpringDef[] } {
  const springs: SpringDef[] = [];
  rb.bone('body', 'root');
  rb.bone('torso', 'body', [0, 1.15, 0]);
  rb.bone('head', 'torso', [0, 0, 0]);
  if (s.kind === 'eye') {
    // armoured lids around a huge glowing eye, a crown of tendrils below
    const shell = sphere(20, 14, (d, o) => {
      const r = 0.42 * (1 + 0.05 * Math.sin(Math.atan2(d.x, d.z) * 7) * Math.max(0, -d.y));
      o.set(d.x * r, d.y * r * 0.95, d.z * r);
    }, { paint: (d) => (Math.sin(d.y * 14) > 0.7 ? shadeHex(s.body, 0.15) : s.body) });
    rb.add('torso', shell, null, { mat: 'scale' });
    // eyeball
    rb.add('head', blob(0.3, 0.3, 0.22, 18, 12), 0xf4eef8, { pos: [0, 0.02, 0.2], mat: 'gem' });
    const iris = sphere(16, 8, (d, o) => o.set(d.x * 0.17, d.y * 0.17, d.z * 0.06), { paint: (d) => mixHex(s.accent, 0xffffff, Math.max(0, 0.7 - Math.hypot(d.x, d.y)) * 0.6) });
    rb.add('head', iris, null, { pos: [0, 0.02, 0.4], kind: 'glow' });
    rb.add('head', blob(0.035, 0.12, 0.02, 8, 8), 0x050308, { pos: [0, 0.02, 0.465], mat: 'gem' });
    // heavy upper / lower lids
    for (const sy of [1, -1]) {
      const lid = sphere(18, 5, (d, o) => o.set(d.x * 0.36, d.y * 0.34, d.z * 0.3), { thetaEnd: () => PI * 0.36, paint: (d) => (d.y < 0.35 ? shadeHex(s.body, 0.35) : s.body) });
      rb.add('torso', lid, null, { pos: [0, 0.02, 0.12], rot: [sy > 0 ? 0.45 : PI - 0.5, 0, 0], mat: 'scale' });
    }
    // crown spikes
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * PI * 2;
      rb.add('torso', orient(G.cone(0.04, 0.24, 5), v3(Math.sin(a) * 0.32, 0.25, Math.cos(a) * 0.32 - 0.05), v3(Math.sin(a) * 0.5, 1, Math.cos(a) * 0.5 - 0.2), v3(0, 0, 1)), shadeHex(s.body, 0.25), { mat: 'bone' });
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      const b = `tent${i}`;
      rb.bone(b, 'torso', [Math.cos(a) * 0.24, -0.26, Math.sin(a) * 0.24], [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3]);
      const pts = [v3(0, 0.05, 0), v3(0, -0.25, 0.03), v3(Math.cos(a) * 0.05, -0.52, -0.02), v3(Math.cos(a) * 0.08, -0.72, 0.06)];
      rb.add(b, tube(pts, { r: (t) => 0.06 * (1 - t) + 0.008, radial: 8, segs: 12, paint: (t, aa) => (Math.sin(aa) > 0.5 && Math.sin(t * 40) > 0.3 ? s.accent : i % 2 ? s.body : shadeHex(s.body, 0.15)) }), null, { mat: 'scale' });
      rb.add(b, G.sphere(0.028, 6, 5), s.glow, { pos: [pts[3].x, pts[3].y, pts[3].z], kind: 'glow' });
    }
    for (let i = 0; i < 5; i++) rb.add('torso', G.oct(0.06), s.glow, { pos: [Math.cos(i * 1.25) * 0.6, Math.sin(i * 2.1) * 0.2 + 0.1, Math.sin(i * 1.25) * 0.6], scl: [0.55, 1.6, 0.55], kind: 'glow' });
    rb.add('torso', G.sphere(0.62, 14, 10), s.accent, { kind: 'add', scl: 0.92 });
  } else if (s.kind === 'lantern') {
    // haunted lantern: iron cage, ghost flame, drifting chains
    rb.add('torso', G.lathe([[0.02, 0.32], [0.16, 0.26], [0.26, 0.16], [0.28, 0.12], [0.02, 0.12]], 8), s.body, { mat: 'darkmetal' });
    rb.add('torso', G.lathe([[0.02, -0.2], [0.28, -0.2], [0.26, -0.26], [0.12, -0.34], [0.02, -0.36]], 8), s.body, { mat: 'darkmetal' });
    for (let i = 0; i < 8; i++) rb.add('torso', G.cyl(0.012, 0.012, 0.34, 4), s.body, { pos: [Math.cos(i * PI / 4) * 0.25, -0.04, Math.sin(i * PI / 4) * 0.25], mat: 'darkmetal' });
    rb.add('torso', G.torus(0.08, 0.02, 5, 12), s.body, { pos: [0, 0.4, 0], mat: 'darkmetal' });
    rb.add('head', blob(0.12, 0.2, 0.12, 12, 10, (d) => 0.3 * Math.max(0, d.y)), s.glow, { pos: [0, -0.02, 0], kind: 'glow' });
    for (const x of [-0.05, 0.05]) rb.add('head', blob(0.02, 0.035, 0.01, 8, 6), 0x101018, { pos: [x, 0.0, 0.115], mat: 'stone' });
    rb.add('torso', G.sphere(0.45, 12, 9), s.accent, { kind: 'add' });
    for (let i = 0; i < 3; i++) {
      const b = `tent${i}`;
      rb.bone(b, 'torso', [(i - 1) * 0.15, -0.34, 0]);
      for (let j = 0; j < 5; j++) rb.add(b, G.torus(0.025, 0.007, 4, 8), s.body, { pos: [0, -j * 0.045, 0], rot: [0, j % 2 ? PI / 2 : 0, 0], mat: 'darkmetal' });
    }
  } else {
    // wisp: a soft flame body with a cute-creepy face, petals of fire and trailing tails
    const core = sphere(18, 14, (d, o) => {
      const up = Math.max(0, d.y);
      o.set(d.x * 0.3 * (1 - 0.3 * up * up), d.y * 0.32 + up * up * 0.12, d.z * 0.3 * (1 - 0.3 * up * up));
    }, { paint: (d) => mixHex(s.body, 0xffffff, Math.max(0, d.z) * 0.35) });
    rb.add('torso', core, null, { kind: 'glow' });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * PI * 2;
      const p0 = v3(Math.sin(a) * 0.18, 0.1, Math.cos(a) * 0.18);
      const L = 0.4 + 0.25 * hash(i);
      rb.add('torso', tube([p0, p0.clone().add(v3(Math.sin(a) * 0.12, L * 0.5, Math.cos(a) * 0.1 - 0.05)), p0.clone().add(v3(Math.sin(a + 0.6) * 0.05, L, -0.12))], {
        r: (t) => 0.1 * Math.pow(1 - t, 1.3) + 0.004, radial: 8, segs: 10, paint: (t) => mixHex(s.body, s.glow, t),
      }), null, { kind: 'add' });
    }
    rb.add('torso', G.sphere(0.55, 12, 9), s.glow, { kind: 'add', scl: [1, 1.15, 1] });
    for (const x of [-0.1, 0.1]) rb.add('head', blob(0.045, 0.07, 0.02, 10, 8), s.accent, { pos: [x, 0.04, 0.29], rot: [0, x * 3, 0], mat: 'gem' });
    rb.add('head', G.torus(0.045, 0.014, 4, 10, PI), s.accent, { pos: [0, -0.07, 0.29], rot: [0, 0, PI], mat: 'gem' });
    for (let i = 0; i < 3; i++) {
      const b = `tent${i}`;
      rb.bone(b, 'torso', [(i - 1) * 0.14, -0.22, -0.05]);
      rb.add(b, tube([v3(0, 0.05, 0), v3(0.05, -0.2, -0.06), v3(-0.04, -0.42, 0), v3(0.02, -0.55, -0.05)], { r: (t) => 0.1 * (1 - t) + 0.006, radial: 8, segs: 12, paint: (t) => mixHex(s.body, s.glow, t) }), null, { kind: 'add' });
    }
    for (let i = 0; i < 5; i++) rb.add('torso', G.oct(0.03), s.glow, { pos: [Math.cos(i * 1.3) * 0.45, Math.sin(i * 2.2) * 0.25 + 0.1, Math.sin(i * 1.3) * 0.45], scl: [0.6, 1.4, 0.6], kind: 'glow' });
  }
  return { height: 1.9, springs };
}
