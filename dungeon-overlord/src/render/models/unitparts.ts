// Rig builders and pose helpers shared by the monster and adventurer models.
import * as THREE from 'three';
import {
  pivot, mesh, cyl, sphere, cone, torus, wingGeo, taperTube, glowMat, stdMat, ico, cachedGeo,
  smooth, clamp01, castCurve, hump, type Pose,
} from './common';

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Three-phase action curve for a joint: rest -> wind (by w) -> strike (by s) -> back to rest.
 */
export function act3(a: number, rest: number, wind: number, strike: number, w = 0.35, s = 0.55): number {
  if (a < w) return lerp(rest, wind, smooth(a / w));
  if (a < s) return lerp(wind, strike, smooth((a - w) / (s - w)));
  return lerp(strike, rest, smooth((a - s) / (1 - s)));
}

/** charge (0..0.6) then release (0.6..0.75) then recover. Returns [charge, release] both 0..1. */
export function charge(a: number): [number, number] {
  const c = a < 0.6 ? smooth(a / 0.6) : a < 0.75 ? 1 : 1 - smooth((a - 0.75) / 0.25);
  const r = a < 0.6 ? 0 : a < 0.72 ? smooth((a - 0.6) / 0.12) : 1 - smooth((a - 0.72) / 0.28);
  return [c, r];
}

// ---------- limbs ----------

export interface Limb { upper: THREE.Group; lower: THREE.Group; end: THREE.Group; l1: number; l2: number }

export function limbJoints(parent: THREE.Object3D, x: number, y: number, z: number, l1: number, l2: number): Limb {
  const upper = pivot(parent, x, y, z);
  const lower = pivot(upper, 0, -l1, 0);
  const end = pivot(lower, 0, -l2, 0);
  return { upper, lower, end, l1, l2 };
}

/** Tapered segment hanging down from a pivot (r0 at the joint, r1 at the far end). */
export function seg(p: THREE.Object3D, len: number, r0: number, r1: number, mat: THREE.Material, sides = 7): THREE.Mesh {
  return mesh(cyl(r1, r0, len, sides), mat, p, [0, -len / 2, 0]);
}

export function knob(p: THREE.Object3D, r: number, mat: THREE.Material, y = 0, ws = 7, hs = 5): THREE.Mesh {
  return mesh(sphere(r, ws, hs), mat, p, [0, y, 0]);
}

/** Fill both segments of a limb with tapered cylinders + joint spheres. */
export function fillLimb(l: Limb, r0: number, r1: number, r2: number, mat: THREE.Material, mat2?: THREE.Material, sides = 7): void {
  seg(l.upper, l.l1, r0, r1, mat, sides);
  knob(l.upper, r0 * 1.02, mat);
  seg(l.lower, l.l2, r1, r2, mat2 ?? mat, sides);
  knob(l.lower, r1 * 1.05, mat2 ?? mat);
}

// ---------- biped ----------

export interface BipedDims {
  legU: number; legL: number; foot: number; hipW: number;
  torso: number; shoulderW: number; armU: number; armL: number; neck: number;
}

export interface Biped {
  hips: THREE.Group;
  torso: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  armL: Limb; armR: Limb; legL: Limb; legR: Limb;
  hipY: number;
  d: BipedDims;
}

/** Joint hierarchy for an upright creature. The model's left is +X (it faces +Z). */
export function makeBiped(parent: THREE.Object3D, d: BipedDims): Biped {
  const hipY = d.legU + d.legL + d.foot;
  const hips = pivot(parent, 0, hipY, 0);
  const torso = pivot(hips, 0, 0, 0);
  const chest = pivot(torso, 0, d.torso * 0.45, 0);
  const neck = pivot(chest, 0, d.torso * 0.55, 0);
  const head = pivot(neck, 0, d.neck, 0);
  const sh = d.torso * 0.5;
  return {
    hips, torso, chest, neck, head, hipY, d,
    armL: limbJoints(chest, d.shoulderW / 2, sh, 0, d.armU, d.armL),
    armR: limbJoints(chest, -d.shoulderW / 2, sh, 0, d.armU, d.armL),
    legL: limbJoints(hips, d.hipW / 2, 0, 0, d.legU, d.legL),
    legR: limbJoints(hips, -d.hipW / 2, 0, 0, d.legU, d.legL),
  };
}

export interface WalkOpts { stride?: number; knee?: number; arm?: number; bob?: number; lean?: number; elbow?: number; armOut?: number }

/** Reset + locomotion + idle breathing. Call first in pose(), then layer actions. */
export function walkBiped(b: Biped, p: Pose, o: WalkOpts = {}): void {
  const stride = o.stride ?? 0.55, knee = o.knee ?? 0.85, arm = o.arm ?? 0.45, bob = o.bob ?? 0.03, lean = o.lean ?? 0.1;
  const m = p.move;
  const s = Math.sin(p.phase), c = Math.cos(p.phase);
  const br = Math.sin(p.t * 2.2);
  b.hips.position.set(0, b.hipY - 0.012 * m + Math.abs(c) * bob * m + br * 0.004, 0);
  b.hips.rotation.set(0, s * 0.08 * m, 0);
  b.torso.rotation.set(lean * m, -s * 0.1 * m, 0);
  b.chest.rotation.set(br * 0.03, 0, 0);
  b.neck.rotation.set(-lean * m * 0.6, 0, 0);
  b.head.rotation.set(Math.sin(p.t * 0.9) * 0.04, Math.sin(p.t * 0.6) * 0.12 * (1 - m), 0);
  b.legL.upper.rotation.set(-s * stride * m, 0, 0);
  b.legR.upper.rotation.set(s * stride * m, 0, 0);
  b.legL.lower.rotation.set(Math.max(0, -c) * knee * m + 0.04, 0, 0);
  b.legR.lower.rotation.set(Math.max(0, c) * knee * m + 0.04, 0, 0);
  b.legL.end.rotation.set(0, 0, 0);
  b.legR.end.rotation.set(0, 0, 0);
  const out = o.armOut ?? 0.12;
  b.armL.upper.rotation.set(s * arm * m + br * 0.03, 0, out);
  b.armR.upper.rotation.set(-s * arm * m + br * 0.03, 0, -out);
  const el = o.elbow ?? -0.25;
  b.armL.lower.rotation.set(el - Math.max(0, s) * 0.3 * m, 0, 0);
  b.armR.lower.rotation.set(el - Math.max(0, -s) * 0.3 * m, 0, 0);
  b.armL.end.rotation.set(0, 0, 0);
  b.armR.end.rotation.set(0, 0, 0);
}

export type AtkStyle = 'swing' | 'chop2h' | 'stab' | 'dual' | 'bow' | 'staff' | 'punch' | 'claw' | 'throw' | 'smash2';
export type SkillStyle = 'raise' | 'slam' | 'spin' | 'lunge' | 'reach' | 'shield' | 'throw' | 'roar' | 'staffup' | 'charge' | 'heal';

/** Layer a basic attack on the arms / torso. a = 0..1 action progress. */
export function attackBiped(b: Biped, style: AtkStyle, a: number): void {
  switch (style) {
    case 'swing': {
      b.armR.upper.rotation.x = act3(a, -0.3, -2.5, -0.7);
      b.armR.upper.rotation.z = act3(a, -0.12, -0.5, 0.15);
      b.armR.lower.rotation.x = act3(a, -0.3, -0.9, -0.1);
      b.chest.rotation.y = act3(a, 0, 0.45, -0.45);
      b.torso.rotation.x += act3(a, 0, -0.08, 0.15);
      break;
    }
    case 'chop2h':
    case 'smash2': {
      const up = act3(a, -0.4, -2.8, -0.9);
      b.armR.upper.rotation.x = up;
      b.armL.upper.rotation.x = up;
      b.armR.upper.rotation.z = -0.35;
      b.armL.upper.rotation.z = 0.35;
      b.armR.lower.rotation.x = act3(a, -0.6, -0.9, -0.2);
      b.armL.lower.rotation.x = act3(a, -0.6, -0.9, -0.2);
      b.torso.rotation.x += act3(a, 0, -0.18, style === 'smash2' ? 0.4 : 0.3);
      b.hips.position.y -= hump(clamp01((a - 0.4) / 0.4)) * 0.04;
      break;
    }
    case 'stab': {
      b.armR.upper.rotation.x = act3(a, -0.3, -0.6, -1.55);
      b.armR.lower.rotation.x = act3(a, -0.3, -1.6, -0.05);
      b.chest.rotation.y = act3(a, 0, 0.3, -0.35);
      b.torso.rotation.x += act3(a, 0, -0.05, 0.18);
      break;
    }
    case 'dual': {
      const a1 = clamp01(a * 1.6), a2 = clamp01(a * 1.6 - 0.6);
      b.armR.upper.rotation.x = act3(a1, -0.3, -0.7, -1.5);
      b.armR.lower.rotation.x = act3(a1, -0.3, -1.5, -0.1);
      b.armL.upper.rotation.x = act3(a2, -0.3, -0.7, -1.5);
      b.armL.lower.rotation.x = act3(a2, -0.3, -1.5, -0.1);
      b.chest.rotation.y = act3(a1, 0, 0.25, -0.3) + act3(a2, 0, -0.25, 0.3);
      b.torso.rotation.x += 0.12 * hump(a);
      break;
    }
    case 'bow': {
      // left arm holds the bow forward, right arm draws then releases
      b.armL.upper.rotation.set(-1.5, 0.25, 0.1);
      b.armL.lower.rotation.x = -0.05;
      const draw = a < 0.5 ? smooth(a / 0.5) : 1 - smooth((a - 0.5) / 0.15);
      b.armR.upper.rotation.set(-1.5, 0, 0.12);
      b.armR.lower.rotation.set(0, 0, 0.5 + draw * 2.1);
      b.chest.rotation.y = 0.35;
      break;
    }
    case 'staff': {
      b.armR.upper.rotation.x = act3(a, -0.35, -1.9, -1.25);
      b.armR.lower.rotation.x = act3(a, -0.3, -0.5, -0.1);
      b.torso.rotation.x += act3(a, 0, -0.1, 0.12);
      break;
    }
    case 'punch': {
      b.armR.upper.rotation.x = act3(a, -0.3, -0.5, -1.5);
      b.armR.lower.rotation.x = act3(a, -0.4, -1.8, -0.1);
      b.chest.rotation.y = act3(a, 0, 0.5, -0.4);
      b.torso.rotation.x += act3(a, 0, -0.05, 0.2);
      break;
    }
    case 'claw': {
      b.armR.upper.rotation.x = act3(a, -0.4, -2.0, -0.6);
      b.armR.upper.rotation.z = act3(a, -0.2, -0.6, 0.2);
      b.armL.upper.rotation.x = act3(a, -0.4, -1.2, -0.9);
      b.chest.rotation.y = act3(a, 0, 0.4, -0.4);
      b.torso.rotation.x += act3(a, 0, -0.1, 0.25);
      break;
    }
    case 'throw': {
      b.armR.upper.rotation.x = act3(a, -0.3, -2.7, -1.0);
      b.armR.lower.rotation.x = act3(a, -0.3, -1.2, -0.1);
      b.chest.rotation.y = act3(a, 0, 0.55, -0.35);
      b.armL.upper.rotation.x = act3(a, -0.2, -1.2, -0.2);
      break;
    }
  }
}

/** Layer a skill animation. `body` is the RigModel body (for spins / lunges). */
export function skillBiped(b: Biped, style: SkillStyle, a: number, body: THREE.Group): void {
  const c = castCurve(a);
  const [ch, rel] = charge(a);
  switch (style) {
    case 'raise':
    case 'staffup':
    case 'heal': {
      const up = -0.3 - 2.6 * c;
      b.armR.upper.rotation.set(up, 0, -0.25 - 0.3 * c);
      b.armL.upper.rotation.set(style === 'staffup' ? -0.4 - 1.0 * c : up, 0, 0.25 + 0.3 * c);
      b.armR.lower.rotation.x = -0.2;
      b.armL.lower.rotation.x = -0.2;
      b.torso.rotation.x -= 0.15 * c;
      b.neck.rotation.x = -0.25 * c;
      b.hips.position.y += 0.02 * c;
      break;
    }
    case 'slam': {
      const up = -0.3 - 2.7 * ch + 2.0 * rel;
      b.armR.upper.rotation.set(up, 0, -0.3);
      b.armL.upper.rotation.set(up, 0, 0.3);
      b.torso.rotation.x += -0.2 * ch + 0.55 * rel;
      b.hips.position.y += 0.03 * ch - 0.08 * rel;
      b.legL.upper.rotation.x -= 0.4 * rel;
      b.legR.upper.rotation.x -= 0.4 * rel;
      b.legL.lower.rotation.x += 0.8 * rel;
      b.legR.lower.rotation.x += 0.8 * rel;
      break;
    }
    case 'spin': {
      body.rotation.y += smooth(a) * Math.PI * 4;
      b.armR.upper.rotation.set(-1.4, 0, -1.2);
      b.armL.upper.rotation.set(-1.4, 0, 1.2);
      b.armR.lower.rotation.x = -0.1;
      b.armL.lower.rotation.x = -0.1;
      break;
    }
    case 'lunge': {
      b.hips.position.y -= 0.08 * ch;
      b.legL.upper.rotation.x = -0.7 * ch;
      b.legR.upper.rotation.x = 0.5 * ch;
      b.legL.lower.rotation.x = 1.0 * ch;
      b.legR.lower.rotation.x = 0.6 * ch;
      body.position.z += 0.35 * rel;
      b.torso.rotation.x += 0.5 * ch;
      b.armR.upper.rotation.x = -0.3 - 1.4 * rel;
      b.armL.upper.rotation.x = -0.3 - 1.4 * rel;
      break;
    }
    case 'reach': {
      b.armL.upper.rotation.set(-0.3 - 1.4 * ch, 0, 0.3 - 0.3 * ch);
      b.armL.lower.rotation.x = -0.1 - 1.2 * rel;
      b.chest.rotation.y = -0.35 * ch + 0.5 * rel;
      b.torso.rotation.x += 0.15 * ch - 0.25 * rel;
      break;
    }
    case 'shield': {
      b.armL.upper.rotation.set(-1.4 * c, 0, 0.1);
      b.armL.lower.rotation.x = -0.6 * c;
      b.armR.upper.rotation.set(-0.3 - 1.8 * c, 0, -0.2);
      b.torso.rotation.x += 0.15 * c;
      b.hips.position.y -= 0.05 * c;
      break;
    }
    case 'throw': {
      b.armR.upper.rotation.x = -0.3 - 2.4 * ch + 2.2 * rel;
      b.armR.lower.rotation.x = -0.6 * ch;
      b.chest.rotation.y = 0.6 * ch - 0.5 * rel;
      b.torso.rotation.x += -0.15 * ch + 0.3 * rel;
      b.armL.upper.rotation.x = -1.2 * ch;
      break;
    }
    case 'roar': {
      b.chest.rotation.x -= 0.35 * c;
      b.neck.rotation.x = -0.4 * c;
      b.armR.upper.rotation.set(-0.6 * c, 0, -0.3 - 0.9 * c);
      b.armL.upper.rotation.set(-0.6 * c, 0, 0.3 + 0.9 * c);
      b.armR.lower.rotation.x = -1.2 * c;
      b.armL.lower.rotation.x = -1.2 * c;
      break;
    }
    case 'charge': {
      b.torso.rotation.x += 0.6 * c;
      b.neck.rotation.x = 0.3 * c;
      b.armR.upper.rotation.x = -0.6 * c;
      b.armL.upper.rotation.x = -0.6 * c;
      body.position.z += 0.4 * rel;
      break;
    }
  }
}

// ---------- quadruped ----------

export interface QuadDims {
  /** distance between front and back hips */
  len: number;
  width: number;
  legU: number;
  legL: number;
  foot: number;
  /** neck base relative to the torso pivot */
  neckY: number;
  neckZ: number;
  neckLen: number;
  tailSegs: number;
  tailLen: number;
  tailY: number;
}

export interface Quad {
  torso: THREE.Group;
  front: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  jaw: THREE.Group;
  legs: Limb[]; // FL, FR, BL, BR
  tail: THREE.Group[];
  hipY: number;
  d: QuadDims;
}

export function makeQuad(parent: THREE.Object3D, d: QuadDims): Quad {
  const hipY = d.legU + d.legL + d.foot;
  const torso = pivot(parent, 0, hipY, 0);
  const front = pivot(torso, 0, 0, d.len / 2);
  const neck = pivot(torso, 0, d.neckY, d.neckZ);
  const head = pivot(neck, 0, 0, d.neckLen);
  const jaw = pivot(head, 0, 0, 0);
  const legs = [
    limbJoints(front, d.width / 2, 0, 0, d.legU, d.legL),
    limbJoints(front, -d.width / 2, 0, 0, d.legU, d.legL),
    limbJoints(torso, d.width / 2, 0, -d.len / 2, d.legU, d.legL),
    limbJoints(torso, -d.width / 2, 0, -d.len / 2, d.legU, d.legL),
  ];
  const tail: THREE.Group[] = [];
  let tp: THREE.Object3D = pivot(torso, 0, d.tailY, -d.len / 2 - 0.02);
  const sl = d.tailLen / Math.max(1, d.tailSegs);
  for (let i = 0; i < d.tailSegs; i++) {
    const g = pivot(tp, 0, 0, i === 0 ? 0 : -sl);
    tail.push(g);
    tp = g;
  }
  return { torso, front, neck, head, jaw, legs, tail, hipY, d };
}

export interface QuadWalkOpts { stride?: number; knee?: number; bob?: number; tailSway?: number; neckPitch?: number; gallop?: boolean; tailLift?: number }

export function walkQuad(q: Quad, p: Pose, o: QuadWalkOpts = {}): void {
  const m = p.move;
  const stride = o.stride ?? 0.55, knee = o.knee ?? 0.7, bob = o.bob ?? 0.03;
  const s = Math.sin(p.phase), c = Math.cos(p.phase);
  const br = Math.sin(p.t * 2);
  q.torso.position.set(0, q.hipY + Math.abs(c) * bob * m + br * 0.005, 0);
  q.torso.rotation.set(o.gallop ? s * 0.06 * m : 0, 0, Math.sin(p.phase) * 0.03 * m);
  q.front.rotation.set(0, 0, 0);
  q.torso.scale.set(1, 1, 1);
  const pairs = o.gallop ? [0, 0.4, Math.PI, Math.PI + 0.4] : [0, Math.PI, Math.PI, 0];
  for (let i = 0; i < 4; i++) {
    const ph = p.phase + pairs[i];
    const ls = Math.sin(ph), lc = Math.cos(ph);
    const front = i < 2;
    q.legs[i].upper.rotation.set(-ls * stride * m, 0, 0);
    q.legs[i].lower.rotation.set((front ? -1 : 1) * Math.max(0, -lc) * knee * m + (front ? -0.05 : 0.05), 0, 0);
    q.legs[i].end.rotation.set(0, 0, 0);
  }
  q.neck.rotation.set((o.neckPitch ?? 0) + br * 0.03 + s * 0.04 * m, Math.sin(p.t * 0.7) * 0.15 * (1 - m), 0);
  q.head.rotation.set(0, 0, 0);
  q.jaw.rotation.set(0.04 + Math.max(0, Math.sin(p.t * 1.3)) * 0.04, 0, 0);
  const sway = o.tailSway ?? 0.25;
  for (let i = 0; i < q.tail.length; i++) {
    q.tail[i].rotation.set(i === 0 ? (o.tailLift ?? -0.45) : 0.05, Math.sin(p.t * 2.2 - i * 0.7) * sway * (0.5 + m), 0);
  }
}

export type QuadAtk = 'bite' | 'claw' | 'gore';
export type QuadSkill = 'pounce' | 'breath' | 'howl' | 'rear' | 'charge';

export function attackQuad(q: Quad, style: QuadAtk, a: number, body: THREE.Group): void {
  if (style === 'claw') {
    q.legs[0].upper.rotation.x = act3(a, 0, -1.6, -0.3);
    q.legs[0].lower.rotation.x = act3(a, 0, -1.0, 0);
    q.torso.rotation.x += act3(a, 0, -0.25, 0.1);
  }
  const lunge = act3(a, 0, -0.06, 0.16);
  body.position.z += lunge;
  q.neck.rotation.x += act3(a, 0, style === 'gore' ? 0.5 : -0.35, style === 'gore' ? -0.3 : 0.35);
  q.jaw.rotation.x = act3(a, 0.05, 0.7, 0.02);
  q.torso.rotation.x += act3(a, 0, -0.06, 0.08);
}

export function skillQuad(q: Quad, style: QuadSkill, a: number, body: THREE.Group): void {
  const [ch, rel] = charge(a);
  const c = castCurve(a);
  switch (style) {
    case 'pounce':
    case 'charge': {
      q.torso.position.y -= 0.07 * ch * (1 - rel);
      for (const l of q.legs) l.lower.rotation.x *= 1 - ch * 0.5;
      q.legs[2].upper.rotation.x = 0.5 * ch - 0.9 * rel;
      q.legs[3].upper.rotation.x = 0.5 * ch - 0.9 * rel;
      q.legs[0].upper.rotation.x = -0.9 * rel;
      q.legs[1].upper.rotation.x = -0.9 * rel;
      body.position.z += (style === 'charge' ? 0.5 : 0.4) * rel;
      body.position.y += style === 'pounce' ? 0.25 * hump(clamp01((a - 0.55) / 0.35)) : 0;
      q.neck.rotation.x += style === 'charge' ? 0.4 * c : -0.2 * ch + 0.3 * rel;
      q.jaw.rotation.x = 0.6 * rel;
      break;
    }
    case 'breath': {
      q.neck.rotation.x += -0.55 * ch + 0.85 * rel;
      q.jaw.rotation.x = 0.15 * ch + 0.75 * rel;
      q.torso.rotation.x += -0.12 * ch + 0.08 * rel;
      q.torso.scale.set(1 + 0.08 * ch, 1 + 0.08 * ch, 1);
      break;
    }
    case 'howl': {
      q.neck.rotation.x += -1.0 * c;
      q.jaw.rotation.x = 0.6 * c;
      q.torso.rotation.x += -0.3 * c;
      q.legs[2].upper.rotation.x = 0.5 * c;
      q.legs[3].upper.rotation.x = 0.5 * c;
      q.legs[2].lower.rotation.x = 0.6 * c;
      q.legs[3].lower.rotation.x = 0.6 * c;
      q.torso.position.y -= 0.05 * c;
      break;
    }
    case 'rear': {
      q.torso.rotation.x += -0.75 * ch + 0.75 * rel;
      q.torso.position.y += 0.15 * ch * (1 - rel);
      q.legs[0].upper.rotation.x = -1.0 * ch;
      q.legs[1].upper.rotation.x = -0.8 * ch;
      q.legs[0].lower.rotation.x = -0.6 * ch;
      q.legs[1].lower.rotation.x = -0.6 * ch;
      q.legs[2].upper.rotation.x = 0.6 * ch;
      q.legs[3].upper.rotation.x = 0.6 * ch;
      q.neck.rotation.x += -0.4 * ch + 0.5 * rel;
      q.jaw.rotation.x = 0.8 * c;
      break;
    }
  }
}

// ---------- wings ----------

export interface Wing { pivot: THREE.Group; side: 1 | -1 }

/**
 * Membrane wing attached at (x, y, z) of `parent`, spreading toward side * X.
 * Flap with flapWing(w, angle, sweep).
 */
export function makeWing(
  parent: THREE.Object3D, side: 1 | -1, x: number, y: number, z: number,
  span: number, chord: number, membrane: THREE.Material, boneMat: THREE.Material, fingers = 3, claw?: THREE.Material,
): Wing {
  const p = pivot(parent, x, y, z);
  const inner = pivot(p);
  if (side < 0) inner.scale.x = -1;
  const g = wingGeo(span, chord, fingers);
  mesh(g, membrane, inner, [0, 0, 0], [Math.PI / 2, 0, 0]);
  // leading-edge arm bone
  const wrist = new THREE.Vector3(span * 0.35, 0, chord * 0.35);
  const tip = new THREE.Vector3(span, 0, chord * 0.15);
  const br = Math.max(0.012, chord * 0.05);
  mesh(taperTube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(span * 0.18, 0.01, chord * 0.25), wrist, tip], br, br * 0.25, 5, 8,
    `wbone${span},${chord}`), boneMat, inner);
  for (let i = 1; i < fingers; i++) {
    const fx = (i / fingers) * span;
    const fy = -chord * (0.25 + 0.6 * (1 - i / fingers));
    mesh(taperTube([wrist, new THREE.Vector3((wrist.x + fx) / 2, 0.005, (wrist.z + fy) / 2), new THREE.Vector3(fx, 0, fy)], br * 0.6, br * 0.15, 4, 4,
      `wfing${span},${chord},${i}`), boneMat, inner);
  }
  if (claw) mesh(cone(br * 1.2, br * 4, 5), claw, inner, [wrist.x, 0, wrist.z + br * 1.5], [Math.PI / 2, 0, 0]);
  return { pivot: p, side };
}

/** angle > 0 lifts the tip, sweep > 0 folds it back along the body. */
export function flapWing(w: Wing, angle: number, sweep = 0, pitch = 0): void {
  w.pivot.rotation.set(pitch, w.side * sweep, w.side * angle);
}

// ---------- decorations ----------

/** Pair of glowing eyes on a head pivot. */
export function eyes(head: THREE.Object3D, x: number, y: number, z: number, r: number, color: number, socket?: THREE.Material): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const s of [1, -1]) {
    if (socket) mesh(sphere(r * 1.5, 6, 5), socket, head, [s * x, y, z - r * 0.4]);
    out.push(mesh(sphere(r, 6, 5), glowMat(color), head, [s * x, y, z]));
  }
  return out;
}

/** Spikes along a line (back ridges, manes). Returns the meshes for flicker animation. */
export function ridge(parent: THREE.Object3D, n: number, from: THREE.Vector3, to: THREE.Vector3, h0: number, h1: number, r: number, mat: THREE.Material, tilt = -0.4): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0.5 : i / (n - 1);
    const p = from.clone().lerp(to, u);
    const h = lerp(h0, h1, u);
    out.push(mesh(cone(r * (h / Math.max(h0, h1)) + r * 0.3, h, 4), mat, parent, [p.x, p.y + h * 0.4, p.z], [tilt, 0, 0]));
  }
  return out;
}

/** Floating aura shards + ground ring for ascended (tier 2) units. Animate with spinAura. */
export function addAura(parent: THREE.Object3D, color: number, radius: number, y: number, n = 6): THREE.Group {
  const g = pivot(parent, 0, y, 0);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    mesh(ico(radius * 0.09, 0), glowMat(color, 0.9, true), g, [Math.cos(a) * radius, Math.sin(i * 1.7) * radius * 0.15, Math.sin(a) * radius], [a, a * 2, 0], [0.7, 1.6, 0.7]);
  }
  mesh(torus(radius * 0.9, radius * 0.025, 4, 24), glowMat(color, 0.55, true), parent, [0, 0.02, 0], [Math.PI / 2, 0, 0]);
  return g;
}

export function spinAura(g: THREE.Group | null, t: number): void {
  if (!g) return;
  g.rotation.y = t * 0.9;
  g.position.y = g.userData.baseY ?? (g.userData.baseY = g.position.y);
  g.position.y = (g.userData.baseY as number) + Math.sin(t * 1.7) * 0.03;
}

/** Halo ring above the head. */
export function halo(parent: THREE.Object3D, y: number, r: number, color: number): THREE.Mesh {
  return mesh(torus(r, r * 0.12, 4, 18), glowMat(color, 0.9, true), parent, [0, y, 0], [Math.PI / 2, 0, 0]);
}

/** Spiky crown (gold by default). */
export function crown(parent: THREE.Object3D, y: number, r: number, mat: THREE.Material, gem?: number, spikes = 6): THREE.Group {
  const g = pivot(parent, 0, y, 0);
  mesh(cyl(r, r * 0.92, r * 0.45, 10, true), mat, g, [0, 0, 0]);
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * Math.PI * 2;
    mesh(cone(r * 0.2, r * 0.55, 4), mat, g, [Math.cos(a) * r * 0.95, r * 0.45, Math.sin(a) * r * 0.95]);
  }
  if (gem !== undefined) mesh(ico(r * 0.16, 0), glowMat(gem), g, [0, r * 0.05, r * 0.98]);
  return g;
}

/** Hanging cape made of a subdivided plane; returns the pivot (rotate .x for flow). */
export function cape(parent: THREE.Object3D, y: number, z: number, w: number, h: number, mat: THREE.Material, tattered = false, seed = 1): THREE.Group {
  const p = pivot(parent, 0, y, z);
  mesh(cachedGeo(`cape${w},${h},${tattered},${seed}`, () => capeGeo(w, h, tattered, seed)), mat, p);
  return p;
}

function capeGeo(w: number, h: number, tattered: boolean, seed: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 3, 4);
  const pos = g.attributes.position as THREE.BufferAttribute;
  let s = seed;
  for (let i = 0; i < pos.count; i++) {
    const yy = pos.getY(i);
    const xx = pos.getX(i);
    const v = (yy + h / 2) / h; // 1 at top, 0 at bottom
    // wrap slightly around the shoulders
    pos.setZ(i, -Math.abs(xx) * 0.35 * v - (1 - v) * 0.05);
    pos.setX(i, xx * (1 + (1 - v) * 0.25));
    if (tattered && v < 0.05) { s = (s * 9301 + 49297) % 233280; pos.setY(i, yy + (s / 233280) * h * 0.25); }
  }
  g.translate(0, -h / 2, 0);
  g.computeVertexNormals();
  return g;
}

export function capeFlow(p: THREE.Group, pose: Pose, base = 0.1): void {
  p.rotation.x = base + pose.move * 0.55 + Math.sin(pose.t * 2.3) * 0.04;
}

/** Shorthand material factories with consistent looks. */
export const M = {
  // metalness is capped: the dungeon has no environment map, and fully metallic surfaces render black without one
  metal: (c: number, rough = 0.45, metal = 0.35) => stdMat(c, { rough: Math.max(0.4, rough), metal: Math.min(0.42, metal) }),
  cloth: (c: number) => stdMat(c, { rough: 0.95, side: THREE.DoubleSide }),
  skin: (c: number) => stdMat(c, { rough: 0.8 }),
  glowy: (c: number, e: number, i = 1) => stdMat(c, { emissive: e, emissiveIntensity: i, rough: 0.6 }),
  jelly: (c: number, op = 0.72) => stdMat(c, { rough: 0.18, metal: 0.05, transparent: true, opacity: op, flat: false, emissive: c, emissiveIntensity: 0.18 }),
  membrane: (c: number) => stdMat(c, { rough: 0.8, side: THREE.DoubleSide }),
};

export { smooth, clamp01, hump, castCurve };

// ---------- draw-call compaction ----------

import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const mergedCache = new Map<string, THREE.BufferGeometry>();

/** Mark a mesh as individually animated so compact() leaves it alone. */
export function keep<T extends THREE.Object3D>(o: T): T { o.userData.keep = true; return o; }

/**
 * Merge static sibling meshes that share a material into one mesh per (group, material).
 * Cuts a unit from ~60 draw calls to ~15. `key` must identify the exact build (species+tier+variant),
 * because merged geometries are cached and shared between instances.
 */
export function compact(root: THREE.Object3D, key: string): void {
  const groups: THREE.Object3D[] = [];
  root.traverse((o) => { if (!(o as THREE.Mesh).isMesh) groups.push(o); });
  groups.forEach((grp, gi) => {
    const byMat = new Map<THREE.Material, THREE.Mesh[]>();
    for (const c of grp.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || m.children.length > 0 || m.userData.keep || Array.isArray(m.material)) continue;
      const mat = m.material as THREE.Material;
      let l = byMat.get(mat);
      if (!l) { l = []; byMat.set(mat, l); }
      l.push(m);
    }
    let mi = 0;
    for (const [mat, list] of byMat) {
      mi++;
      if (list.length < 2) continue;
      const k = `${key}|${gi}|${mi}|${list.length}`;
      let geo = mergedCache.get(k);
      if (!geo) {
        const parts: THREE.BufferGeometry[] = [];
        for (const m of list) {
          m.updateMatrix();
          let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
          for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
          if (!g.attributes.normal) g.computeVertexNormals();
          g.applyMatrix4(m.matrix);
          if (m.matrix.determinant() < 0) {
            const p = g.attributes.position as THREE.BufferAttribute;
            const n = g.attributes.normal as THREE.BufferAttribute;
            for (let i = 0; i < p.count; i += 3) {
              for (const a of [p, n]) {
                const x = a.getX(i + 1), y = a.getY(i + 1), z = a.getZ(i + 1);
                a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2));
                a.setXYZ(i + 2, x, y, z);
              }
            }
          }
          g.morphAttributes = {};
          parts.push(g);
        }
        geo = mergeGeometries(parts, false) ?? undefined;
        if (!geo) continue;
        mergedCache.set(k, geo);
      }
      for (const m of list) grp.remove(m);
      const merged = new THREE.Mesh(geo, mat);
      grp.add(merged);
    }
  });
}

/** Glows, auras and halos should not cast shadows. Call after finalize(). */
export function glowNoShadow(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && (m.material as THREE.Material).type === 'MeshBasicMaterial') m.castShadow = false;
  });
}
