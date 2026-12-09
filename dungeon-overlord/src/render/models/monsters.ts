// Procedural medium-poly models for the 18 monster species and the 3 raid summons.
import * as THREE from 'three';
import type { SpeciesId, SummonId } from '../../game/types';
import { SPECIES } from '../../game/data';
import {
  RigModel, type Pose, stdMat, glowMat, rbox, box, sphere, ico, cyl, cone, torus, capsule, lathe, jitter,
  taperTube, horn, mesh, pivot, cachedGeo, rng,
} from './common';
import {
  M, makeBiped, walkBiped, attackBiped, skillBiped, makeQuad, walkQuad, attackQuad, skillQuad, type Biped, type Quad,
  fillLimb, seg, knob, makeWing, flapWing, type Wing, eyes, ridge, addAura, spinAura, halo, crown, cape, capeFlow,
  act3, charge, lerp, keep, compact, glowNoShadow, smooth, clamp01, hump, castCurve,
} from './unitparts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const PI = Math.PI;

// ---------- shared shapes ----------

/** Flat blade with a point, along +Y from the grip (origin). */
function bladeGeo(len: number, w: number, t = 0.012, curve = 0): THREE.BufferGeometry {
  return cachedGeo(`blade${len},${w},${t},${curve}`, () => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.quadraticCurveTo(w / 2 + curve, len * 0.6, w * 0.2, len * 0.9);
    s.lineTo(0, len);
    s.lineTo(-w * 0.2, len * 0.9);
    s.quadraticCurveTo(-w / 2 + curve * 0.3, len * 0.6, -w / 2, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelThickness: t * 0.5, bevelSize: t * 0.6, bevelSegments: 1, curveSegments: 3 });
    g.translate(0, 0, -t / 2);
    return g;
  });
}

/** Crescent axe head lying in the XY plane, attached at the origin, extending toward +X. */
function axeHeadGeo(size: number): THREE.BufferGeometry {
  return cachedGeo(`axe${size}`, () => {
    const s = new THREE.Shape();
    s.moveTo(0, -size * 0.18);
    s.lineTo(size * 0.35, -size * 0.3);
    s.quadraticCurveTo(size * 0.75, -size * 0.55, size * 0.7, -size * 0.75);
    s.quadraticCurveTo(size * 1.05, 0, size * 0.7, size * 0.75);
    s.quadraticCurveTo(size * 0.75, size * 0.55, size * 0.35, size * 0.3);
    s.lineTo(0, size * 0.18);
    s.lineTo(0, -size * 0.18);
    const g = new THREE.ExtrudeGeometry(s, { depth: size * 0.06, bevelEnabled: true, bevelThickness: size * 0.02, bevelSize: size * 0.03, bevelSegments: 1, curveSegments: 4 });
    g.translate(0, 0, -size * 0.03);
    return g;
  });
}

/** Spade / arrow tail tip in XZ plane pointing -Z. */
function spadeGeo(s: number): THREE.BufferGeometry {
  return cachedGeo(`spade${s}`, () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.quadraticCurveTo(s * 0.7, s * 0.3, 0, s * 1.2);
    sh.quadraticCurveTo(-s * 0.7, s * 0.3, 0, 0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: s * 0.12, bevelEnabled: false, curveSegments: 4 });
    g.rotateX(-PI / 2);
    g.rotateY(PI);
    return g;
  });
}

function ramHorn(side: number, scale: number): THREE.BufferGeometry {
  return taperTube([
    V(0, 0, 0), V(side * 0.06 * scale, 0.06 * scale, -0.04 * scale), V(side * 0.13 * scale, 0.02 * scale, -0.1 * scale),
    V(side * 0.15 * scale, -0.07 * scale, -0.05 * scale), V(side * 0.11 * scale, -0.09 * scale, 0.04 * scale),
  ], 0.035 * scale, 0.006 * scale, 6, 14, `ram${side},${scale}`);
}

function sideHorn(side: number, len: number, r: number, up = 0.6, fwd = 0.2): THREE.BufferGeometry {
  return taperTube([V(0, 0, 0), V(side * len * 0.45, len * 0.1, 0), V(side * len * 0.8, len * up * 0.6, len * fwd * 0.5), V(side * len * 0.85, len * up, len * fwd)],
    r, r * 0.1, 6, 10, `sh${side},${len},${r},${up},${fwd}`);
}

const TIER_SCALE = [1, 1.1, 1.2];

abstract class MonsterBase extends RigModel {
  protected g: THREE.Group;
  protected aura: THREE.Group | null = null;
  protected readonly tier: number;
  protected readonly size: number;
  constructor(size: number, tier: number) {
    super();
    this.size = size;
    this.tier = tier;
    this.g = pivot(this.body);
    this.g.scale.setScalar(size);
  }
  protected setMuzzle(parent: THREE.Object3D, x: number, y: number, z: number): void {
    parent.add(this.muzzle);
    this.muzzle.position.set(x, y, z);
  }
  protected done(key: string, h: number, r: number): void {
    compact(this.g, key + '|' + this.tier);
    this.finalize(h * this.size, r * this.size);
    glowNoShadow(this.root);
  }
}

function eyeCol(base: number, t1: number, t2: number, tier: number): number {
  return tier >= 2 ? t2 : tier === 1 ? t1 : base;
}

// =====================================================================
// UNDEAD
// =====================================================================

class SkeletonModel extends MonsterBase {
  private b: Biped;
  private jaw: THREE.Group;
  private capeP: THREE.Group | null = null;
  constructor(tier: number, private thrall = false) {
    super(thrall ? 0.85 : SPECIES.skeleton.size, tier);
    this.deathStyle = 'crumble';
    const bone = stdMat(thrall ? 0xa6c9b2 : 0xdcd2b6, { rough: 0.7, emissive: thrall ? 0x1f5a35 : 0x000000, emissiveIntensity: 0.5 });
    const dark = stdMat(thrall ? 0x2a3b30 : 0x2b2420);
    const rust = M.metal(thrall ? 0x7d8b82 : 0xa09078, 0.5, 0.4);
    const wood = stdMat(0x5a3d25);
    const eye = thrall ? 0x7dffa8 : eyeCol(0x47e6ff, 0x3dffb0, 0xb8fff4, tier);
    const b = this.b = makeBiped(this.g, { legU: 0.19, legL: 0.19, foot: 0.03, hipW: 0.12, torso: 0.27, shoulderW: 0.26, armU: 0.16, armL: 0.15, neck: 0.07 });
    // pelvis + spine
    mesh(torus(0.05, 0.016, 4, 10, PI * 1.4), bone, b.hips, [0, 0.0, 0.0], [PI / 2, 0, PI / 2 - 0.7 * PI], [1.3, 0.9, 1]);
    for (const s of [1, -1]) mesh(sphere(0.026, 6, 5), bone, b.hips, [s * 0.06, 0.0, 0]);
    mesh(cyl(0.017, 0.022, 0.16, 6), bone, b.torso, [0, 0.08, -0.01]);
    for (let i = 0; i < 3; i++) mesh(cyl(0.026, 0.026, 0.016, 6), bone, b.torso, [0, 0.03 + i * 0.045, -0.012]);
    // ribcage
    const arc = PI * 1.3;
    for (let i = 0; i < 4; i++) {
      const r = 0.08 - Math.abs(i - 1.2) * 0.011;
      mesh(torus(r, 0.011, 4, 10, arc), bone, b.chest, [0, 0.0 + i * 0.038, 0.0], [PI / 2, 0, PI / 2 - arc / 2], [1, 0.82, 1]);
    }
    mesh(cyl(0.017, 0.017, 0.15, 6), bone, b.chest, [0, 0.05, -0.065]);
    mesh(rbox(0.025, 0.11, 0.02, 0.008), bone, b.chest, [0, 0.06, 0.07]);
    mesh(cyl(0.013, 0.013, 0.27, 5), bone, b.chest, [0, 0.14, -0.005], [0, 0, PI / 2]);
    // skull
    mesh(sphere(0.085, 10, 8), bone, b.head, [0, 0.075, -0.005], undefined, [1, 0.95, 1.08]);
    mesh(rbox(0.09, 0.035, 0.06, 0.012), bone, b.head, [0, 0.03, 0.045]);
    for (const s of [1, -1]) mesh(sphere(0.024, 6, 5), dark, b.head, [s * 0.032, 0.082, 0.068]);
    eyes(b.head, 0.032, 0.082, 0.078, 0.013, eye);
    mesh(cone(0.012, 0.025, 3), dark, b.head, [0, 0.052, 0.087], [PI / 2 + 0.3, 0, 0]);
    this.jaw = pivot(b.head, 0, 0.03, 0.0);
    mesh(rbox(0.082, 0.024, 0.07, 0.01), bone, this.jaw, [0, -0.018, 0.045]);
    mesh(box(0.066, 0.012, 0.008), stdMat(0xf2ecd8), this.jaw, [0, -0.004, 0.08]);
    keep(this.jaw);
    // limbs
    fillLimb(b.armL, 0.018, 0.015, 0.013, bone);
    fillLimb(b.armR, 0.018, 0.015, 0.013, bone);
    fillLimb(b.legL, 0.022, 0.019, 0.016, bone);
    fillLimb(b.legR, 0.022, 0.019, 0.016, bone);
    for (const l of [b.armL, b.armR]) {
      mesh(rbox(0.04, 0.035, 0.03, 0.008), bone, l.end, [0, -0.012, 0.005]);
      for (let f = -1; f <= 1; f++) mesh(cone(0.006, 0.03, 3), bone, l.end, [f * 0.012, -0.04, 0.01], [PI + 0.2, 0, 0]);
    }
    for (const l of [b.legL, b.legR]) mesh(rbox(0.05, 0.025, 0.1, 0.01), bone, l.end, [0, -0.015, 0.025]);
    // sword
    const w = pivot(b.armR.end, 0, -0.025, 0.01);
    w.rotation.x = 0.75;
    const len = thrall ? 0.18 : 0.34;
    mesh(bladeGeo(len, 0.045, 0.01), rust, w, [0, 0.03, 0]);
    mesh(rbox(0.1, 0.016, 0.022, 0.006), dark, w, [0, 0.03, 0]);
    mesh(cyl(0.011, 0.011, 0.07, 5), wood, w, [0, -0.005, 0]);
    mesh(sphere(0.016, 5, 4), rust, w, [0, -0.04, 0]);
    this.setMuzzle(b.armR.end, 0, -0.03, 0.04);
    if (!thrall) {
      // round shield on the left forearm
      const sh = pivot(b.armL.lower, 0.03, -0.08, 0.02);
      sh.rotation.set(0, -0.7, -PI / 2);
      mesh(cyl(0.09, 0.09, 0.02, 10), wood, sh);
      mesh(torus(0.088, 0.01, 4, 12), rust, sh, [0, 0, 0], [PI / 2, 0, 0]);
      mesh(sphere(0.025, 6, 4), rust, sh, [0, 0.012, 0], undefined, [1, 0.6, 1]);
    }
    if (tier >= 1) {
      const helm = M.metal(tier === 2 ? 0x3c4650 : 0x6b5a48, 0.45, 0.7);
      mesh(sphere(0.092, 10, 6, ), helm, b.head, [0, 0.095, -0.01], undefined, [1.02, 0.75, 1.1]);
      mesh(horn(0.1, 0.014, 0.6), bone, b.head, [0.06, 0.12, 0], [0, 0, -0.7]);
      mesh(horn(0.1, 0.014, 0.6), bone, b.head, [-0.06, 0.12, 0], [0, 0, 0.7]);
      mesh(sphere(0.05, 8, 6), helm, b.armL.upper, [0.01, 0.0, 0], undefined, [1.1, 0.8, 1]);
      for (let i = 0; i < 3; i++) mesh(cone(0.01, 0.05, 4), bone, b.armL.upper, [0.03 + i * 0.002, 0.035, -0.02 + i * 0.02], [0, 0, -0.6]);
    }
    if (tier >= 2) {
      crown(b.head, 0.15, 0.06, bone, 0x7dfcff, 7);
      this.capeP = cape(b.chest, 0.13, -0.07, 0.24, 0.42, M.cloth(0x1d2a33), true, 3);
      this.aura = addAura(this.g, 0x5ff7ff, 0.32, 0.4);
    }
    this.done(thrall ? 'thrall' : 'skeleton', 0.95, 0.24);
  }
  protected pose(p: Pose): void {
    const b = this.b;
    walkBiped(b, p, { stride: 0.55 });
    if (p.act === 'attack') attackBiped(b, 'swing', p.a);
    else if (p.act === 'skill') skillBiped(b, 'throw', p.a, this.body);
    else if (!this.thrall) b.armL.upper.rotation.x -= 0.35;
    this.jaw.rotation.x = 0.06 + Math.max(0, Math.sin(p.t * 8)) * (p.act ? 0.25 : 0.05);
    if (this.capeP) capeFlow(this.capeP, p);
    spinAura(this.aura, p.t);
  }
}

class DeathKnightModel extends MonsterBase {
  private b: Biped;
  private capeP: THREE.Group;
  private runes: THREE.Mesh;
  constructor(tier: number) {
    super(SPECIES.deathknight.size, tier);
    const steel = M.metal(tier === 2 ? 0x22262e : 0x2e333b, 0.4, 0.8);
    const trim = M.metal(tier >= 1 ? 0x7a6a44 : 0x58616c, 0.35, 0.85);
    const dark = stdMat(0x111217);
    const cloth = M.cloth(tier >= 1 ? 0x2a0f14 : 0x1a1822);
    const glowC = eyeCol(0x6dffb0, 0x7dffd8, 0xd0fff0, tier);
    const b = this.b = makeBiped(this.g, { legU: 0.18, legL: 0.18, foot: 0.04, hipW: 0.16, torso: 0.3, shoulderW: 0.36, armU: 0.16, armL: 0.15, neck: 0.05 });
    // hips: armored skirt
    mesh(lathe([[0.1, 0.04], [0.12, 0.0], [0.15, -0.1], [0.14, -0.11]], 8, 'dkskirt'), steel, b.hips);
    mesh(torus(0.105, 0.018, 4, 10), trim, b.hips, [0, 0.03, 0], [PI / 2, 0, 0]);
    mesh(rbox(0.05, 0.05, 0.02, 0.01), trim, b.hips, [0, 0.03, 0.11]);
    // torso
    mesh(rbox(0.22, 0.13, 0.15, 0.03), steel, b.torso, [0, 0.08, 0]);
    mesh(rbox(0.3, 0.17, 0.2, 0.05), steel, b.chest, [0, 0.07, 0]);
    mesh(rbox(0.05, 0.16, 0.05, 0.02), trim, b.chest, [0, 0.07, 0.085], [0, PI / 4, 0]);
    for (const s of [1, -1]) mesh(rbox(0.1, 0.012, 0.02, 0.005), trim, b.chest, [s * 0.075, 0.12, 0.09], [0, 0, s * 0.35]);
    this.runes = keep(mesh(box(0.022, 0.06, 0.01), glowMat(glowC), b.chest, [0, 0.05, 0.11]));
    // pauldrons with spikes
    for (const [l, s] of [[b.armL, 1], [b.armR, -1]] as [typeof b.armL, number][]) {
      mesh(sphere(0.085, 8, 6), steel, l.upper, [s * 0.02, 0.01, 0], undefined, [1.1, 0.85, 1.05]);
      mesh(torus(0.075, 0.012, 4, 10), trim, l.upper, [s * 0.02, -0.02, 0], [PI / 2, 0, 0]);
      for (let i = 0; i < (tier >= 1 ? 3 : 2); i++) mesh(cone(0.016, 0.09, 4), trim, l.upper, [s * (0.05 + i * 0.005), 0.06, -0.03 + i * 0.03], [0, 0, -s * 0.5]);
      fillLimb(l, 0.045, 0.04, 0.036, steel);
      mesh(rbox(0.07, 0.06, 0.07, 0.015), steel, l.end, [0, -0.02, 0.005]);
    }
    for (const l of [b.legL, b.legR]) {
      fillLimb(l, 0.055, 0.045, 0.04, steel);
      mesh(sphere(0.04, 6, 5), trim, l.lower, [0, 0, 0.03]);
      mesh(rbox(0.08, 0.04, 0.13, 0.015), steel, l.end, [0, -0.02, 0.025]);
    }
    // helm
    mesh(rbox(0.15, 0.16, 0.16, 0.04), steel, b.head, [0, 0.07, 0]);
    mesh(cone(0.06, 0.08, 4), steel, b.head, [0, 0.02, 0.07], [PI / 2 + 0.6, PI / 4, 0], [1, 1, 0.6]);
    mesh(box(0.11, 0.016, 0.01), glowMat(glowC), b.head, [0, 0.08, 0.081]);
    mesh(box(0.012, 0.05, 0.01), glowMat(glowC), b.head, [0, 0.055, 0.081]);
    mesh(rbox(0.02, 0.06, 0.15, 0.008), trim, b.head, [0, 0.16, -0.01]);
    for (const s of [1, -1]) mesh(sideHorn(s, 0.16, 0.022, 0.9, -0.3), stdMat(0x1c1917), b.head, [s * 0.07, 0.11, -0.02]);
    if (tier >= 2) crown(b.head, 0.17, 0.085, trim, 0x7dffd0, 5);
    // cape
    this.capeP = cape(b.chest, 0.13, -0.1, 0.34, 0.6, cloth, true, 7);
    // greatsword
    const w = pivot(b.armR.end, 0, -0.03, 0.01);
    w.rotation.x = 1.05;
    mesh(bladeGeo(0.62, 0.07, 0.014), M.metal(0x5a6270, 0.35, 0.85), w, [0, 0.07, 0]);
    mesh(box(0.014, 0.5, 0.03), glowMat(glowC, 0.95), w, [0, 0.33, 0]);
    mesh(rbox(0.2, 0.025, 0.03, 0.008), trim, w, [0, 0.065, 0]);
    for (const s of [1, -1]) mesh(cone(0.014, 0.06, 4), trim, w, [s * 0.11, 0.08, 0], [0, 0, -s * 1.1]);
    mesh(cyl(0.014, 0.014, 0.12, 6), dark, w, [0, 0.0, 0]);
    mesh(ico(0.022, 0), glowMat(glowC), w, [0, -0.07, 0]);
    this.setMuzzle(b.armL.end, 0, -0.04, 0.03);
    if (tier >= 1) for (let i = 0; i < 4; i++) mesh(cone(0.015, 0.07, 4), trim, b.chest, [-0.1 + i * 0.065, 0.16, -0.08], [-0.5, 0, 0]);
    if (tier >= 2) this.aura = addAura(this.g, 0x6dffb0, 0.38, 0.45);
    this.done('deathknight', 1.0, 0.26);
  }
  protected pose(p: Pose): void {
    const b = this.b;
    walkBiped(b, p, { stride: 0.45, arm: 0.3 });
    if (p.act === 'attack') attackBiped(b, 'chop2h', p.a);
    else if (p.act === 'skill') skillBiped(b, 'reach', p.a, this.body);
    else b.armR.upper.rotation.x -= 0.25;
    capeFlow(this.capeP, p, 0.08);
    this.runes.scale.y = 1 + Math.sin(p.t * 3) * 0.2;
    spinAura(this.aura, p.t);
  }
}

class LichModel extends MonsterBase {
  private b: Biped;
  private orb: THREE.Mesh;
  private shards: THREE.Group;
  private hover: THREE.Group;
  private hem: THREE.Group;
  constructor(tier: number) {
    super(SPECIES.lich.size, tier);
    this.deathStyle = 'crumble';
    const robe = M.cloth(tier === 2 ? 0x1a1030 : 0x221a34);
    const robe2 = M.cloth(tier >= 1 ? 0x3d2a6b : 0x332848);
    const bone = stdMat(0xcfc6aa, { rough: 0.7 });
    const gold = M.metal(0xc9a24a, 0.35, 0.85);
    const glowC = eyeCol(0x5ff2ff, 0x9a7bff, 0xe0d0ff, tier);
    this.hover = pivot(this.g, 0, 0.22, 0);
    const b = this.b = makeBiped(this.hover, { legU: 0.14, legL: 0.14, foot: 0.02, hipW: 0.1, torso: 0.28, shoulderW: 0.26, armU: 0.15, armL: 0.15, neck: 0.06 });
    // robe body (attached to hips so it sways)
    mesh(lathe([[0.2, -0.3], [0.17, -0.2], [0.12, -0.05], [0.09, 0.05], [0.12, 0.14], [0.14, 0.24], [0.08, 0.3]], 9, 'lichrobe'), robe, b.hips);
    this.hem = pivot(b.hips, 0, -0.3, 0);
    const r = rng(11);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * PI * 2;
      mesh(cone(0.05, 0.12 + r() * 0.08, 3), robe, this.hem, [Math.cos(a) * 0.16, -0.05, Math.sin(a) * 0.16], [PI + Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3]);
    }
    keep(this.hem);
    mesh(lathe([[0.15, 0.0], [0.17, 0.08], [0.16, 0.16], [0.11, 0.22]], 9, 'lichcollar'), robe2, b.chest, [0, 0.0, 0]);
    mesh(torus(0.13, 0.02, 4, 12), gold, b.hips, [0, 0.02, 0], [PI / 2, 0, 0]);
    // exposed ribs + phylactery gem
    for (let i = 0; i < 3; i++) mesh(torus(0.05, 0.008, 3, 8, PI), bone, b.chest, [0, 0.03 + i * 0.03, 0.1], [0, 0, 0], [1, 0.6, 1]);
    keep(mesh(ico(0.03, 0), glowMat(glowC), b.chest, [0, 0.1, 0.12]));
    // high collar spikes
    for (const s of [1, -1]) mesh(cone(0.05, 0.16, 4), robe2, b.chest, [s * 0.09, 0.22, -0.04], [-0.3, 0, -s * 0.35]);
    // skull + hood
    mesh(sphere(0.075, 9, 7), bone, b.head, [0, 0.06, 0.01], undefined, [1, 1, 1.1]);
    mesh(rbox(0.07, 0.03, 0.05, 0.01), bone, b.head, [0, 0.015, 0.05]);
    eyes(b.head, 0.028, 0.068, 0.072, 0.014, glowC, stdMat(0x0a0a10));
    mesh(lathe([[0.0, 0.17], [0.07, 0.15], [0.1, 0.08], [0.1, -0.01], [0.085, -0.03]], 9, 'lichhood'), robe2, b.head, [0, 0.0, -0.02], [0, 0, 0], [1.05, 1, 1.05]);
    crown(b.head, 0.14, 0.065, gold, glowC, tier >= 1 ? 7 : 5);
    // arms: flared sleeves and bony hands
    for (const l of [b.armL, b.armR]) {
      seg(l.upper, l.l1, 0.04, 0.05, robe2);
      knob(l.upper, 0.045, robe2);
      mesh(cyl(0.075, 0.045, l.l2 * 0.9, 7, true), robe2, l.lower, [0, -l.l2 * 0.5, 0]);
      mesh(sphere(0.025, 6, 5), bone, l.end, [0, 0.0, 0]);
      for (let f = -1; f <= 1; f++) mesh(cone(0.006, 0.045, 3), bone, l.end, [f * 0.012, -0.03, 0.01], [PI + 0.2, 0, 0]);
    }
    // staff
    const st = pivot(b.armR.end, 0, -0.01, 0.01);
    st.rotation.x = 0.15;
    mesh(cyl(0.012, 0.014, 0.8, 6), stdMat(0x2a2030), st, [0, 0.12, 0]);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * PI * 2;
      mesh(taperTube([V(0, 0, 0), V(Math.cos(a) * 0.05, 0.06, Math.sin(a) * 0.05), V(Math.cos(a) * 0.035, 0.13, Math.sin(a) * 0.035)], 0.01, 0.003, 4, 5, `lprong${i}`), gold, st, [0, 0.5, 0]);
    }
    this.orb = keep(mesh(ico(0.045, 1), glowMat(glowC), st, [0, 0.59, 0]));
    keep(mesh(sphere(0.07, 8, 6), glowMat(glowC, 0.25, true), this.orb, [0, 0, 0]));
    this.setMuzzle(st, 0, 0.59, 0);
    // orbiting rune shards
    this.shards = pivot(this.hover, 0, 0.45, 0);
    for (let i = 0; i < (tier >= 1 ? 5 : 3); i++) {
      const a = (i / (tier >= 1 ? 5 : 3)) * PI * 2;
      mesh(ico(0.022, 0), glowMat(glowC, 0.9), this.shards, [Math.cos(a) * 0.26, Math.sin(a * 2) * 0.04, Math.sin(a) * 0.26], undefined, [0.6, 1.5, 0.6]);
    }
    keep(this.shards);
    if (tier >= 1) for (const s of [1, -1]) mesh(cone(0.03, 0.18, 4), gold, b.chest, [s * 0.15, 0.2, 0], [0, 0, -s * 0.6]);
    if (tier >= 2) { halo(b.head, 0.26, 0.11, glowC); this.aura = addAura(this.g, glowC, 0.34, 0.5); }
    this.done('lich', 1.12, 0.24);
  }
  protected pose(p: Pose): void {
    const b = this.b;
    walkBiped(b, { ...p, move: 0 }, { stride: 0 });
    const fall = 1 - smooth(p.dead * 1.6);
    this.hover.position.y = (0.22 + Math.sin(p.t * 1.6) * 0.035) * fall;
    b.torso.rotation.x = 0.18 * p.move;
    this.hem.rotation.x = -0.25 * p.move + Math.sin(p.t * 2.5) * 0.06;
    this.hem.rotation.z = Math.sin(p.t * 1.9) * 0.05;
    b.armL.upper.rotation.x = -0.3 + Math.sin(p.t * 1.2) * 0.08;
    b.armR.upper.rotation.x = -0.45;
    let glow = 1;
    if (p.act === 'attack') { attackBiped(b, 'staff', p.a); glow = 1 + hump(p.a) * 0.5; }
    else if (p.act === 'skill') { skillBiped(b, 'raise', p.a, this.body); glow = 1 + castCurve(p.a) * 1.2; }
    this.orb.scale.setScalar(glow + Math.sin(p.t * 5) * 0.06);
    this.shards.rotation.y = p.t * (p.act === 'skill' ? 4 : 1);
    spinAura(this.aura, p.t);
  }
}

// =====================================================================
// DEMONS
// =====================================================================

class ImpModel extends MonsterBase {
  private b: Biped;
  private wings: Wing[];
  private fire: THREE.Mesh;
  private hover: THREE.Group;
  private tail: THREE.Group;
  constructor(tier: number) {
    super(SPECIES.imp.size, tier);
    const skin = M.skin(tier === 2 ? 0x7a1030 : 0xb3302a);
    const dark = stdMat(0x3a0d0d);
    const hornM = stdMat(0x2a1a14, { rough: 0.6 });
    const memb = M.membrane(0x5a1414);
    const glowC = eyeCol(0xffd23a, 0xfff07a, 0xffffff, tier);
    const fireC = tier === 2 ? 0x9a4dff : 0xff7a1a;
    this.hover = pivot(this.g, 0, 0.32, 0);
    const b = this.b = makeBiped(this.hover, { legU: 0.12, legL: 0.12, foot: 0.02, hipW: 0.1, torso: 0.2, shoulderW: 0.2, armU: 0.13, armL: 0.12, neck: 0.04 });
    mesh(sphere(0.09, 9, 7), skin, b.torso, [0, 0.07, 0.01], undefined, [1, 1.05, 0.95]);
    mesh(sphere(0.075, 8, 6), skin, b.chest, [0, 0.07, 0], undefined, [1.15, 0.9, 0.9]);
    mesh(sphere(0.06, 7, 5), stdMat(0xd8604a), b.torso, [0, 0.06, 0.05], undefined, [0.9, 1, 0.6]);
    // head: big with ears and horns
    mesh(sphere(0.1, 10, 8), skin, b.head, [0, 0.08, 0.01], undefined, [1.05, 0.95, 1]);
    mesh(rbox(0.08, 0.04, 0.06, 0.015), skin, b.head, [0, 0.03, 0.06]);
    for (const s of [1, -1]) {
      mesh(cone(0.05, 0.2, 4), skin, b.head, [s * 0.13, 0.1, -0.01], [0, 0, -s * 1.15], [1, 1, 0.4]);
      mesh(horn(0.09, 0.018, 0.8), hornM, b.head, [s * 0.04, 0.16, 0.0], [-0.2, 0, -s * 0.35]);
    }
    eyes(b.head, 0.04, 0.09, 0.088, 0.021, glowC, dark);
    mesh(box(0.06, 0.008, 0.01), glowMat(0xff9a3a), b.head, [0, 0.035, 0.092]);
    for (const s of [1, -1]) mesh(cone(0.008, 0.025, 3), stdMat(0xf5ead0), b.head, [s * 0.022, 0.03, 0.09], [PI, 0, 0]);
    for (const l of [b.armL, b.armR]) {
      fillLimb(l, 0.022, 0.018, 0.016, skin);
      for (let f = -1; f <= 1; f++) mesh(cone(0.007, 0.03, 3), dark, l.end, [f * 0.012, -0.02, 0.01], [PI + 0.3, 0, 0]);
    }
    for (const l of [b.legL, b.legR]) {
      fillLimb(l, 0.028, 0.02, 0.016, skin);
      mesh(cone(0.02, 0.05, 4), dark, l.end, [0, -0.01, 0.02], [PI / 2, 0, 0]);
    }
    // tail with spade
    this.tail = pivot(b.hips, 0, 0.0, -0.06);
    mesh(taperTube([V(0, 0, 0), V(0, -0.08, -0.12), V(0, -0.02, -0.25), V(0, 0.08, -0.3)], 0.016, 0.008, 5, 8, 'imptail'), skin, this.tail);
    mesh(spadeGeo(0.06), dark, this.tail, [0, 0.08, -0.3]);
    keep(this.tail);
    this.wings = [1, -1].map((s) => makeWing(b.chest, s as 1 | -1, s * 0.04, 0.1, -0.06, 0.3, 0.22, memb, dark, 3));
    // fireball in right hand
    this.fire = keep(mesh(ico(0.05, 1), glowMat(fireC, 0.95, true), b.armR.end, [0, -0.06, 0.03]));
    keep(mesh(ico(0.03, 1), glowMat(0xffe27a), this.fire));
    this.setMuzzle(b.armR.end, 0, -0.06, 0.03);
    if (tier >= 1) for (const s of [1, -1]) mesh(horn(0.12, 0.02, 1.0), stdMat(0x111111), b.head, [s * 0.07, 0.14, -0.03], [-0.4, 0, -s * 0.8]);
    if (tier >= 2) { crown(b.head, 0.18, 0.055, M.metal(0x2a2a2a), 0xb070ff, 5); this.aura = addAura(this.g, 0xb070ff, 0.24, 0.45); }
    this.done('imp', 0.68, 0.2);
  }
  protected pose(p: Pose): void {
    const b = this.b;
    walkBiped(b, { ...p, move: 0 }, {});
    const fall = 1 - smooth(p.dead * 1.6);
    const f = Math.sin(p.t * (14 + p.move * 6));
    this.hover.position.y = (0.32 + f * 0.015 + Math.sin(p.t * 2) * 0.02) * fall;
    b.torso.rotation.x = 0.25 * p.move;
    b.legL.upper.rotation.x = 0.4 + Math.sin(p.t * 3) * 0.1;
    b.legR.upper.rotation.x = 0.3 + Math.sin(p.t * 3 + 1) * 0.1;
    b.legL.lower.rotation.x = 0.6;
    b.legR.lower.rotation.x = 0.7;
    for (const w of this.wings) flapWing(w, f * 0.6 + 0.2, 0.25 + p.move * 0.2);
    let fs = 1;
    if (p.act === 'attack') { attackBiped(b, 'throw', p.a); fs = p.a > 0.5 ? smooth((p.a - 0.5) * 2) : 1 - smooth(p.a * 2) * 0.3; }
    else if (p.act === 'skill') { skillBiped(b, 'raise', p.a, this.body); fs = 1 + castCurve(p.a) * 1.6; }
    this.fire.scale.setScalar(fs * (1 + Math.sin(p.t * 11) * 0.08));
    this.tail.rotation.y = Math.sin(p.t * 2.5) * 0.4;
    spinAura(this.aura, p.t);
  }
}

class HellhoundModel extends MonsterBase {
  private q: Quad;
  private flames: THREE.Mesh[] = [];
  constructor(tier: number) {
    super(SPECIES.hellhound.size, tier);
    this.gaitRate = 0.9;
    const hide = stdMat(tier === 2 ? 0x24101a : 0x1f1517, { rough: 0.75 });
    const hide2 = stdMat(0x5a1812, { rough: 0.8 });
    const bone = stdMat(0xe8dcc0);
    const fireC = tier === 2 ? 0x8a6bff : tier === 1 ? 0xff4a1a : 0xff7a1a;
    const crack = glowMat(fireC);
    const glowC = eyeCol(0xffb020, 0xffea70, 0xffffff, tier);
    const q = this.q = makeQuad(this.g, { len: 0.4, width: 0.16, legU: 0.16, legL: 0.15, foot: 0.02, neckY: 0.06, neckZ: 0.24, neckLen: 0.13, tailSegs: 4, tailLen: 0.32, tailY: 0.04 });
    // body
    mesh(sphere(0.13, 9, 7), hide, q.torso, [0, 0.03, 0.12], undefined, [1, 1.1, 1.25]);
    mesh(sphere(0.1, 9, 7), hide, q.torso, [0, 0.0, -0.12], undefined, [1, 1, 1.3]);
    mesh(cyl(0.09, 0.11, 0.2, 8), hide, q.torso, [0, 0.0, 0.0], [PI / 2, 0, 0]);
    mesh(sphere(0.09, 7, 5), hide2, q.torso, [0, -0.06, 0.06], undefined, [0.9, 0.6, 1.6]);
    // glowing cracks on flanks
    for (const s of [1, -1]) for (let i = 0; i < 3; i++) {
      mesh(box(0.006, 0.08 - i * 0.015, 0.012), crack, q.torso, [s * 0.11, 0.02, 0.1 - i * 0.09], [0.4 * s, 0, 0.3]);
    }
    // neck + head
    mesh(cyl(0.065, 0.09, 0.17, 7), hide, q.neck, [0, 0.02, 0.05], [PI / 2 - 0.5, 0, 0]);
    mesh(rbox(0.13, 0.11, 0.13, 0.03), hide, q.head, [0, 0.02, 0.02]);
    mesh(rbox(0.08, 0.06, 0.12, 0.02), hide, q.head, [0, 0.0, 0.1]);
    mesh(sphere(0.018, 5, 4), stdMat(0x080808), q.head, [0, 0.025, 0.16]);
    for (const s of [1, -1]) {
      mesh(cone(0.03, 0.1, 4), hide, q.head, [s * 0.05, 0.09, -0.02], [-0.5, 0, -s * 0.25]);
      mesh(cone(0.008, 0.03, 3), bone, q.head, [s * 0.025, -0.03, 0.14], [PI, 0, 0]);
    }
    eyes(q.head, 0.04, 0.045, 0.08, 0.014, glowC);
    mesh(rbox(0.075, 0.025, 0.1, 0.01), hide2, q.jaw, [0, -0.04, 0.09]);
    for (const s of [1, -1]) mesh(cone(0.007, 0.025, 3), bone, q.jaw, [s * 0.025, -0.02, 0.13]);
    keep(q.jaw);
    // spiked collar
    mesh(torus(0.085, 0.018, 4, 10), M.metal(0x3a3a3a), q.neck, [0, 0.0, 0.0], [PI / 2 - 0.5, 0, 0]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      mesh(cone(0.012, 0.04, 4), M.metal(0x8a8a8a), q.neck, [Math.cos(a) * 0.1, Math.sin(a) * 0.09, 0.0], [0, 0, a - PI / 2]);
    }
    // flaming mane
    const fm = glowMat(fireC, 0.85, true);
    const fy = glowMat(0xffd060, 0.9, true);
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const z = lerp(0.24, -0.05, u);
      const h = lerp(0.16, 0.07, u);
      const s = (i % 2 ? 1 : -1) * 0.025;
      const f = keep(mesh(cone(0.035, h, 5), i % 3 === 0 ? fy : fm, q.torso, [s, 0.12, z], [-0.6, 0, s * 4]));
      f.userData.h = h;
      this.flames.push(f);
    }
    for (const l of q.legs) {
      fillLimb(l, 0.04, 0.03, 0.024, hide);
      mesh(rbox(0.045, 0.025, 0.06, 0.01), hide, l.end, [0, -0.008, 0.015]);
      for (let c = -1; c <= 1; c++) mesh(cone(0.006, 0.02, 3), bone, l.end, [c * 0.014, -0.012, 0.05], [PI / 2, 0, 0]);
    }
    q.tail.forEach((t, i) => mesh(cyl(0.022 - i * 0.004, 0.026 - i * 0.004, 0.09, 5), hide, t, [0, 0, -0.045], [PI / 2, 0, 0]));
    this.flames.push(keep(mesh(cone(0.03, 0.09, 5), fm, q.tail[3], [0, 0.02, -0.1], [-1.2, 0, 0])));
    this.setMuzzle(q.head, 0, -0.01, 0.16);
    if (tier >= 1) {
      for (const s of [1, -1]) mesh(sideHorn(s, 0.1, 0.016, 0.7, -0.6), bone, q.head, [s * 0.04, 0.07, 0.0]);
      ridge(q.torso, 4, V(0, 0.1, -0.05), V(0, 0.08, -0.2), 0.06, 0.03, 0.015, bone);
    }
    if (tier >= 2) { this.aura = addAura(this.g, fireC, 0.36, 0.25); }
    this.done('hellhound', 0.62, 0.26);
  }
  protected pose(p: Pose): void {
    const q = this.q;
    walkQuad(q, p, { stride: 0.75, knee: 0.9, bob: 0.04, gallop: true, neckPitch: 0.1, tailLift: -0.15 });
    if (p.act === 'attack') attackQuad(q, 'bite', p.a, this.body);
    else if (p.act === 'skill') skillQuad(q, 'pounce', p.a, this.body);
    this.flames.forEach((f, i) => { f.scale.set(1, 0.75 + Math.abs(Math.sin(p.t * 9 + i * 1.7)) * 0.6, 1); });
    spinAura(this.aura, p.t);
  }
}

class ArchdemonModel extends MonsterBase {
  private b: Biped;
  private wings: Wing[];
  private flame: THREE.Mesh;
  private runes: THREE.Mesh[] = [];
  private tail: THREE.Group;
  constructor(tier: number) {
    super(SPECIES.archdemon.size, tier);
    const skin = M.skin(tier === 2 ? 0x5a0f2a : 0x8f1d1f);
    const skin2 = stdMat(0x5c1214, { rough: 0.8 });
    const armor = M.metal(0x1c1616, 0.4, 0.8);
    const hornM = stdMat(0x2b201a, { rough: 0.55 });
    const memb = M.membrane(tier === 2 ? 0x2a0b2e : 0x420d10);
    const glowC = eyeCol(0xffa020, 0xffe060, 0xffffff, tier);
    const fireC = tier === 2 ? 0xa060ff : 0xff6a10;
    const b = this.b = makeBiped(this.g, { legU: 0.17, legL: 0.18, foot: 0.05, hipW: 0.15, torso: 0.3, shoulderW: 0.34, armU: 0.16, armL: 0.16, neck: 0.05 });
    // pelvis + loin armor
    mesh(rbox(0.17, 0.08, 0.12, 0.03), armor, b.hips, [0, 0.0, 0]);
    mesh(rbox(0.08, 0.14, 0.02, 0.01), M.cloth(0x2a0a0a), b.hips, [0, -0.08, 0.06]);
    // muscular torso
    mesh(sphere(0.12, 9, 7), skin, b.torso, [0, 0.08, 0], undefined, [1, 1, 0.8]);
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) mesh(rbox(0.045, 0.03, 0.03, 0.01), skin2, b.torso, [s * 0.025, 0.04 + i * 0.035, 0.085]);
    mesh(sphere(0.15, 10, 7), skin, b.chest, [0, 0.07, 0], undefined, [1.2, 0.85, 0.85]);
    for (const s of [1, -1]) mesh(sphere(0.07, 7, 5), skin2, b.chest, [s * 0.06, 0.08, 0.08], undefined, [1, 0.8, 0.5]);
    // chest runes: a burning sigil
    const rm = glowMat(fireC);
    this.runes.push(keep(mesh(torus(0.05, 0.006, 3, 12), rm, b.chest, [0, 0.07, 0.125])));
    this.runes.push(keep(mesh(box(0.008, 0.09, 0.006), rm, b.chest, [0, 0.07, 0.128])));
    this.runes.push(keep(mesh(box(0.07, 0.008, 0.006), rm, b.chest, [0, 0.08, 0.128])));
    // shoulder armor
    for (const [l, s] of [[b.armL, 1], [b.armR, -1]] as [typeof b.armL, number][]) {
      mesh(sphere(0.075, 7, 5), armor, l.upper, [s * 0.02, 0.02, 0], undefined, [1.1, 0.8, 1]);
      mesh(cone(0.018, 0.1, 4), armor, l.upper, [s * 0.05, 0.08, 0], [0, 0, -s * 0.4]);
      fillLimb(l, 0.05, 0.042, 0.035, skin);
      mesh(rbox(0.06, 0.08, 0.06, 0.015), armor, l.lower, [0, -0.1, 0]);
      mesh(sphere(0.042, 6, 5), skin, l.end, [0, -0.02, 0]);
    }
    // digitigrade legs with hooves
    for (const l of [b.legL, b.legR]) {
      fillLimb(l, 0.06, 0.042, 0.03, skin);
      mesh(cyl(0.035, 0.04, 0.05, 6), stdMat(0x111111), l.end, [0, -0.02, 0.01]);
    }
    // head with ram horns
    mesh(sphere(0.085, 9, 7), skin, b.head, [0, 0.07, 0.0], undefined, [1, 1.05, 1]);
    mesh(rbox(0.1, 0.06, 0.08, 0.02), skin, b.head, [0, 0.03, 0.04]);
    mesh(rbox(0.12, 0.025, 0.04, 0.01), skin2, b.head, [0, 0.095, 0.065]);
    eyes(b.head, 0.032, 0.075, 0.083, 0.014, glowC);
    for (const s of [1, -1]) {
      mesh(ramHorn(s, 1.3), hornM, b.head, [s * 0.06, 0.12, 0.0]);
      mesh(cone(0.006, 0.025, 3), stdMat(0xf5ead0), b.head, [s * 0.025, 0.01, 0.08], [PI, 0, 0]);
    }
    if (tier >= 1) for (const s of [1, -1]) mesh(horn(0.2, 0.025, 0.4), hornM, b.head, [s * 0.04, 0.14, -0.02], [-0.3, 0, -s * 0.25]);
    if (tier >= 2) crown(b.head, 0.17, 0.075, M.metal(0x222222, 0.3, 0.9), 0xb070ff, 7);
    // tail
    this.tail = pivot(b.hips, 0, -0.02, -0.07);
    mesh(taperTube([V(0, 0, 0), V(0, -0.1, -0.15), V(0, -0.15, -0.32), V(0, -0.1, -0.45)], 0.03, 0.01, 6, 10, 'adtail'), skin, this.tail);
    mesh(spadeGeo(0.08), armor, this.tail, [0, -0.1, -0.45]);
    keep(this.tail);
    // wings
    this.wings = [1, -1].map((s) => makeWing(b.chest, s as 1 | -1, s * 0.06, 0.12, -0.09, 0.46, 0.34, memb, hornM, 4, hornM));
    // flaming sword
    const w = pivot(b.armR.end, 0, -0.03, 0.01);
    w.rotation.x = 1.0;
    mesh(bladeGeo(0.6, 0.075, 0.014, 0.02), M.metal(0x261a18, 0.35, 0.8), w, [0, 0.08, 0]);
    this.flame = keep(mesh(bladeGeo(0.66, 0.11, 0.01, 0.03), glowMat(fireC, 0.6, true), w, [0, 0.06, 0]));
    mesh(rbox(0.18, 0.03, 0.035, 0.01), armor, w, [0, 0.07, 0]);
    mesh(cyl(0.016, 0.016, 0.13, 6), stdMat(0x2a1a14), w, [0, 0.0, 0]);
    this.setMuzzle(b.armL.end, 0, -0.03, 0.04);
    if (tier >= 2) this.aura = addAura(this.g, 0xb070ff, 0.42, 0.5);
    this.done('archdemon', 1.0, 0.3);
  }
  protected pose(p: Pose): void {
    const b = this.b;
    walkBiped(b, p, { stride: 0.45, arm: 0.3 });
    for (const l of [b.legL, b.legR]) { l.upper.rotation.x -= 0.3; l.lower.rotation.x += 0.6; l.end.rotation.x = -0.3; }
    b.hips.position.y -= 0.015;
    let spread = 0.15 + Math.sin(p.t * 1.5) * 0.08, sweep = 0.75;
    if (p.act === 'attack') attackBiped(b, 'swing', p.a);
    else if (p.act === 'skill') { skillBiped(b, 'raise', p.a, this.body); const c = castCurve(p.a); spread = 0.15 + c * 0.5; sweep = 0.75 - c * 0.6; }
    else b.armR.upper.rotation.x -= 0.25;
    if (p.move > 0.1) spread += Math.sin(p.phase * 2) * 0.1 * p.move;
    for (const w of this.wings) flapWing(w, spread, sweep, -0.1);
    this.flame.scale.set(1 + Math.sin(p.t * 13) * 0.08, 1 + Math.sin(p.t * 9) * 0.05, 1);
    const rg = 1 + Math.sin(p.t * 4) * 0.15;
    this.runes.forEach((r) => r.scale.setScalar(rg));
    this.tail.rotation.y = Math.sin(p.t * 1.7) * 0.3;
    spinAura(this.aura, p.t);
  }
}

// =====================================================================
// CONSTRUCTS
// =====================================================================

class StoneGolemModel extends MonsterBase {
  private b: Biped;
  private runes: THREE.Mesh[] = [];
  constructor(tier: number) {
    super(SPECIES.stonegolem.size, tier);
    this.deathStyle = 'crumble';
    const stone = stdMat(tier === 2 ? 0x5d6470 : 0x7c786e, { rough: 0.95 });
    const stone2 = stdMat(0x5e5a52, { rough: 0.95 });
    const moss = stdMat(0x4c6a2c, { rough: 1 });
    const runeC = eyeCol(0x48e3ff, 0x6affb0, 0xc8f8ff, tier);
    const rune = glowMat(runeC);
    const b = this.b = makeBiped(this.g, { legU: 0.12, legL: 0.11, foot: 0.04, hipW: 0.2, torso: 0.28, shoulderW: 0.44, armU: 0.17, armL: 0.17, neck: 0.0 });
    const rock = (r: number, seed: number) => cachedGeo(`grock${r},${seed}`, () => jitter(new THREE.IcosahedronGeometry(r, 1), r * 0.35, seed));
    mesh(rock(0.13, 1), stone2, b.hips, [0, 0.02, 0], undefined, [1.2, 0.8, 1]);
    mesh(rock(0.2, 2), stone, b.chest, [0, 0.06, 0], undefined, [1.25, 1, 0.95]);
    mesh(rock(0.13, 3), stone, b.torso, [0, 0.07, 0.01]);
    mesh(rock(0.09, 4), stone2, b.chest, [0, 0.12, -0.1]);
    // moss patches
    mesh(sphere(0.08, 7, 4), moss, b.chest, [0.09, 0.18, -0.02], undefined, [1.2, 0.35, 1]);
    mesh(sphere(0.06, 7, 4), moss, b.chest, [-0.12, 0.15, 0.03], undefined, [1, 0.35, 1]);
    // rune cracks
    this.runes.push(keep(mesh(box(0.012, 0.13, 0.01), rune, b.chest, [0.02, 0.04, 0.2], [0, 0, 0.3])));
    this.runes.push(keep(mesh(box(0.06, 0.012, 0.01), rune, b.chest, [-0.03, 0.08, 0.195], [0, 0, -0.2])));
    this.runes.push(keep(mesh(box(0.01, 0.07, 0.01), rune, b.torso, [-0.04, 0.06, 0.12], [0, 0, -0.4])));
    // head sunk between shoulders
    const h = pivot(b.head, 0, -0.02, 0.06);
    mesh(rock(0.07, 5), stone, h, [0, 0.03, 0]);
    mesh(box(0.08, 0.014, 0.02), stone2, h, [0, 0.06, 0.05]);
    eyes(h, 0.025, 0.035, 0.06, 0.013, runeC);
    // arms: stacked rocks and huge fists
    for (const [l, s] of [[b.armL, 1], [b.armR, -1]] as [typeof b.armL, number][]) {
      mesh(rock(0.09, 6 + s), stone, l.upper, [s * 0.02, 0.0, 0]);
      mesh(rock(0.07, 8 + s), stone2, l.upper, [0, -0.1, 0]);
      mesh(rock(0.065, 10 + s), stone, l.lower, [0, -0.06, 0]);
      mesh(rock(0.1, 12 + s), stone, l.end, [0, -0.04, 0.01], undefined, [1, 1.1, 1]);
      this.runes.push(keep(mesh(box(0.01, 0.05, 0.01), rune, l.lower, [0, -0.06, 0.065])));
    }
    for (const l of [b.legL, b.legR]) {
      mesh(rock(0.08, 14), stone2, l.upper, [0, -0.06, 0]);
      mesh(rock(0.075, 15), stone, l.lower, [0, -0.05, 0]);
      mesh(rbox(0.13, 0.06, 0.15, 0.02), stone2, l.end, [0, -0.01, 0.02]);
    }
    this.setMuzzle(b.armR.end, 0, -0.06, 0.06);
    if (tier >= 1) {
      for (const s of [1, -1]) mesh(cone(0.04, 0.16, 5), stdMat(0x8a7f9a, { rough: 0.5, emissive: runeC, emissiveIntensity: 0.25 }), b.chest, [s * 0.18, 0.18, -0.02], [0, 0, -s * 0.4]);
      mesh(cone(0.05, 0.15, 5), stdMat(0x8a7f9a, { rough: 0.5, emissive: runeC, emissiveIntensity: 0.25 }), b.chest, [0, 0.22, -0.1], [-0.4, 0, 0]);
    }
    if (tier >= 2) { crown(h, 0.1, 0.06, stdMat(0x9ad8ff, { rough: 0.3, emissive: runeC, emissiveIntensity: 0.6 }), runeC, 5); this.aura = addAura(this.g, runeC, 0.38, 0.4); }
    this.done('stonegolem', 0.82, 0.3);
  }
  protected pose(p: Pose): void {
    const b = this.b;
    walkBiped(b, p, { stride: 0.4, knee: 0.5, arm: 0.35, bob: 0.025, lean: 0.06, armOut: 0.25 });
    if (p.act === 'attack') attackBiped(b, 'smash2', p.a);
    else if (p.act === 'skill') skillBiped(b, 'slam', p.a, this.body);
    const g = 1 + Math.sin(p.t * 2.5) * 0.25 + (p.act === 'skill' ? castCurve(p.a) : 0);
    this.runes.forEach((r) => r.scale.set(1, g, 1));
    spinAura(this.aura, p.t);
  }
}

class GargoyleModel extends MonsterBase {
  private b: Biped;
  private wings: Wing[];
  private hover: THREE.Group;
  private tail: THREE.Group;
  constructor(tier: number) {
    super(SPECIES.gargoyle.size, tier);
    this.deathStyle = 'crumble';
    const stone = stdMat(tier === 2 ? 0x3a3f4a : 0x737a86, { rough: 0.9 });
    const stone2 = stdMat(0x545a66, { rough: 0.9 });
    const memb = stdMat(tier === 2 ? 0x2c303a : 0x5a606c, { rough: 0.9, side: THREE.DoubleSide });
    const glowC = eyeCol(0xff7030, 0xff3020, 0xffd0a0, tier);
    this.hover = pivot(this.g, 0, 0.16, 0);
    const b = this.b = makeBiped(this.hover, { legU: 0.14, legL: 0.15, foot: 0.03, hipW: 0.14, torso: 0.24, shoulderW: 0.3, armU: 0.17, armL: 0.17, neck: 0.04 });
    mesh(rbox(0.15, 0.08, 0.1, 0.03), stone2, b.hips, [0, 0, 0]);
    mesh(sphere(0.1, 8, 6), stone, b.torso, [0, 0.06, 0], undefined, [1, 1, 0.85]);
    mesh(sphere(0.13, 8, 6), stone, b.chest, [0, 0.06, 0], undefined, [1.15, 0.9, 0.85]);
    for (let i = 0; i < 4; i++) mesh(cone(0.02, 0.06, 4), stone2, b.chest, [0, 0.12 - i * 0.04, -0.1], [-0.9, 0, 0]);
    // head: horned, pointed ears, fanged
    mesh(rbox(0.12, 0.1, 0.11, 0.03), stone, b.head, [0, 0.05, 0.02]);
    mesh(rbox(0.08, 0.05, 0.07, 0.02), stone2, b.head, [0, 0.02, 0.08]);
    eyes(b.head, 0.03, 0.065, 0.077, 0.013, glowC);
    for (const s of [1, -1]) {
      mesh(horn(0.13, 0.02, -0.6), stone2, b.head, [s * 0.04, 0.09, -0.01], [-0.3, 0, -s * 0.3]);
      mesh(cone(0.025, 0.08, 4), stone, b.head, [s * 0.07, 0.07, 0.0], [0, 0, -s * 1.2], [1, 1, 0.5]);
      mesh(cone(0.007, 0.025, 3), stdMat(0xd8d4c8), b.head, [s * 0.02, -0.005, 0.11], [PI, 0, 0]);
    }
    for (const l of [b.armL, b.armR]) {
      fillLimb(l, 0.035, 0.03, 0.026, stone);
      for (let f = -1; f <= 1; f++) mesh(cone(0.009, 0.05, 3), stone2, l.end, [f * 0.016, -0.03, 0.015], [PI + 0.35, 0, 0]);
    }
    for (const l of [b.legL, b.legR]) {
      fillLimb(l, 0.045, 0.032, 0.026, stone);
      for (let f = -1; f <= 1; f++) mesh(cone(0.01, 0.045, 3), stone2, l.end, [f * 0.018, -0.015, 0.03], [PI / 2, 0, 0]);
    }
    this.tail = pivot(b.hips, 0, -0.02, -0.06);
    mesh(taperTube([V(0, 0, 0), V(0, -0.08, -0.12), V(0, -0.1, -0.26), V(0, -0.04, -0.36)], 0.025, 0.008, 5, 8, 'gtail'), stone, this.tail);
    mesh(spadeGeo(0.05), stone2, this.tail, [0, -0.04, -0.36]);
    keep(this.tail);
    this.wings = [1, -1].map((s) => makeWing(b.chest, s as 1 | -1, s * 0.05, 0.12, -0.08, 0.42, 0.32, memb, stone2, 3, stone2));
    this.setMuzzle(b.armR.end, 0, -0.04, 0.04);
    if (tier >= 1) {
      for (const s of [1, -1]) mesh(sphere(0.06, 6, 5), M.metal(0x2a2a30), s > 0 ? b.armL.upper : b.armR.upper, [s * 0.015, 0.02, 0], undefined, [1.1, 0.8, 1]);
      ridge(b.head, 3, V(0, 0.12, 0.0), V(0, 0.1, -0.06), 0.06, 0.04, 0.015, stone2, -0.6);
    }
    if (tier >= 2) { crown(b.head, 0.13, 0.065, stdMat(0x3a3c48, { rough: 0.4, metal: 0.3, emissive: glowC, emissiveIntensity: 0.3 }), glowC, 5); this.aura = addAura(this.g, glowC, 0.34, 0.45); }
    this.done('gargoyle', 0.92, 0.26);
  }
  protected pose(p: Pose): void {
    const b = this.b;
    walkBiped(b, { ...p, move: p.move * 0.3 }, { stride: 0.4 });
    const fall = 1 - smooth(p.dead * 1.6);
    const flap = Math.sin(p.t * (5 + p.move * 5));
    this.hover.position.y = (0.16 + flap * 0.02 + p.move * 0.06) * fall;
    // crouched perch pose
    b.torso.rotation.x += 0.35 + p.move * 0.25;
    b.neck.rotation.x = -0.35 - p.move * 0.2;
    for (const l of [b.legL, b.legR]) { l.upper.rotation.x -= 0.7; l.lower.rotation.x += 1.0; l.end.rotation.x = -0.3; }
    b.hips.position.y -= 0.05;
    b.armL.upper.rotation.x -= 0.3; b.armR.upper.rotation.x -= 0.3;
    let ang = 0.45 + flap * 0.25 * (0.4 + p.move), sweep = 0.9 - p.move * 0.5;
    if (p.act === 'attack') attackBiped(b, 'claw', p.a);
    else if (p.act === 'skill') {
      const [ch, rel] = charge(p.a);
      b.torso.rotation.x += 0.5 * rel;
      this.body.position.z += 0.3 * rel;
      this.hover.position.y += 0.15 * ch - 0.15 * rel;
      ang = 0.9 * ch - 0.2 * rel; sweep = 0.2 + 0.9 * rel;
      b.armL.upper.rotation.x = -0.3 - 1.5 * rel; b.armR.upper.rotation.x = -0.3 - 1.5 * rel;
    }
    for (const w of this.wings) flapWing(w, ang, sweep, -0.2);
    this.tail.rotation.y = Math.sin(p.t * 1.6) * 0.3;
    spinAura(this.aura, p.t);
  }
}

class IronGolemModel extends MonsterBase {
  private b: Biped;
  private furnace: THREE.Mesh;
  private visor: THREE.Mesh;
  constructor(tier: number) {
    super(SPECIES.irongolem.size, tier);
    this.deathStyle = 'crumble';
    const iron = M.metal(tier === 2 ? 0x3c4250 : 0x5c626b, 0.45, 0.75);
    const iron2 = M.metal(0x3a3e44, 0.55, 0.7);
    const rivet = M.metal(0x9a8a6a, 0.35, 0.8);
    const fireC = tier === 2 ? 0x6ab8ff : tier === 1 ? 0xffb030 : 0xff7a20;
    const b = this.b = makeBiped(this.g, { legU: 0.14, legL: 0.13, foot: 0.05, hipW: 0.2, torso: 0.3, shoulderW: 0.46, armU: 0.17, armL: 0.18, neck: 0.02 });
    mesh(rbox(0.22, 0.09, 0.16, 0.03), iron2, b.hips, [0, 0, 0]);
    mesh(cyl(0.08, 0.1, 0.12, 8), iron2, b.torso, [0, 0.06, 0]);
    mesh(rbox(0.36, 0.24, 0.24, 0.05), iron, b.chest, [0, 0.07, 0]);
    // furnace grill
    mesh(rbox(0.15, 0.13, 0.02, 0.006), stdMat(0x140c08), b.chest, [0, 0.06, 0.122]);
    this.furnace = keep(mesh(box(0.12, 0.1, 0.01), glowMat(fireC), b.chest, [0, 0.06, 0.135]));
    for (let i = 0; i < 4; i++) mesh(box(0.012, 0.12, 0.012), iron2, b.chest, [-0.045 + i * 0.03, 0.06, 0.144]);
    // rivets
    for (const [x, y] of [[-0.15, 0.16], [0.15, 0.16], [-0.15, -0.02], [0.15, -0.02], [-0.09, 0.17], [0.09, 0.17]]) mesh(sphere(0.012, 5, 4), rivet, b.chest, [x, y, 0.12]);
    // back pipes
    for (const s of [1, -1]) {
      mesh(cyl(0.025, 0.025, 0.2, 6), iron2, b.chest, [s * 0.08, 0.17, -0.12]);
      mesh(cyl(0.032, 0.025, 0.03, 6), rivet, b.chest, [s * 0.08, 0.28, -0.12]);
    }
    // head
    mesh(rbox(0.13, 0.11, 0.12, 0.03), iron, b.head, [0, 0.05, 0.02]);
    this.visor = keep(mesh(box(0.09, 0.014, 0.01), glowMat(fireC), b.head, [0, 0.06, 0.082]));
    mesh(box(0.014, 0.04, 0.01), glowMat(fireC), b.head, [0, 0.04, 0.082]);
    for (const [l, s] of [[b.armL, 1], [b.armR, -1]] as [typeof b.armL, number][]) {
      mesh(rbox(0.15, 0.1, 0.16, 0.03), iron, l.upper, [s * 0.03, 0.01, 0]);
      for (const z of [-0.05, 0.05]) mesh(sphere(0.012, 5, 4), rivet, l.upper, [s * 0.1, 0.03, z]);
      seg(l.upper, l.l1, 0.05, 0.045, iron2, 8);
      mesh(sphere(0.055, 7, 5), iron2, l.lower, [0, 0, 0]);
      seg(l.lower, l.l2, 0.06, 0.07, iron, 8);
      mesh(cyl(0.012, 0.012, 0.14, 5), rivet, l.lower, [s * 0.065, -0.07, -0.02]);
      mesh(rbox(0.15, 0.13, 0.15, 0.03), iron, l.end, [0, -0.05, 0.01]);
      mesh(rbox(0.16, 0.03, 0.16, 0.01), iron2, l.end, [0, -0.0, 0.01]);
    }
    for (const l of [b.legL, b.legR]) {
      seg(l.upper, l.l1, 0.07, 0.065, iron2, 8);
      mesh(sphere(0.06, 7, 5), iron, l.lower, [0, 0, 0.01]);
      seg(l.lower, l.l2, 0.07, 0.08, iron, 8);
      mesh(rbox(0.13, 0.06, 0.18, 0.02), iron2, l.end, [0, -0.02, 0.03]);
    }
    this.setMuzzle(b.chest, 0, 0.06, 0.15);
    if (tier >= 1) {
      for (const s of [1, -1]) for (let i = 0; i < 3; i++) mesh(cone(0.02, 0.08, 4), rivet, s > 0 ? b.armL.upper : b.armR.upper, [s * 0.06, 0.07, -0.05 + i * 0.05]);
      mesh(rbox(0.2, 0.06, 0.04, 0.02), rivet, b.chest, [0, 0.2, 0.1]);
    }
    if (tier >= 2) { crown(b.head, 0.12, 0.07, rivet, fireC, 6); this.aura = addAura(this.g, fireC, 0.42, 0.45); }
    this.done('irongolem', 0.86, 0.32);
  }
  protected pose(p: Pose): void {
    const b = this.b;
    walkBiped(b, p, { stride: 0.35, knee: 0.45, arm: 0.25, bob: 0.02, lean: 0.04, armOut: 0.3 });
    let flare = 0;
    if (p.act === 'attack') attackBiped(b, 'punch', p.a);
    else if (p.act === 'skill') { skillBiped(b, 'roar', p.a, this.body); flare = castCurve(p.a); }
    const f = 1 + Math.sin(p.t * 3) * 0.08 + flare * 0.6;
    this.furnace.scale.set(f, f, 1);
    this.visor.scale.x = 1 + flare * 0.3;
    spinAura(this.aura, p.t);
  }
}

// =====================================================================
// SLIMES
// =====================================================================

type SlimeKind = 'acid' | 'poison' | 'king' | 'slimeling' | 'royal';

class SlimeModel extends MonsterBase {
  private blob: THREE.Group;
  private bubbles: THREE.Mesh[] = [];
  private pupils: THREE.Mesh[] = [];
  private R: number;
  constructor(private kind: SlimeKind, tier: number) {
    super(kind === 'king' ? SPECIES.kingslime.size : kind === 'poison' ? SPECIES.poisonslime.size : kind === 'acid' ? SPECIES.acidslime.size : kind === 'royal' ? 1.05 : 0.55, tier);
    this.deathStyle = 'melt';
    this.gaitRate = 1.1;
    const col = kind === 'poison' ? (tier === 2 ? 0x6a1aa0 : 0x9645c8) : kind === 'king' || kind === 'royal' ? (tier === 2 ? 0x2a7aff : 0x2ec4c0) : (tier === 2 ? 0x7aff3a : 0xb4e62a);
    const coreC = kind === 'poison' ? 0x47106a : kind === 'king' || kind === 'royal' ? 0x0f5a6a : 0x4c7a10;
    const jelly = M.jelly(col, kind === 'king' ? 0.68 : 0.74);
    const R = this.R = 0.3;
    this.blob = pivot(this.g, 0, 0, 0);
    mesh(lathe([[0.001, 0], [R * 0.85, 0], [R, R * 0.12], [R * 0.98, R * 0.45], [R * 0.82, R * 0.8], [R * 0.5, R * 1.08], [0.001, R * 1.18]], 14, 'slimebody'), jelly, this.blob);
    // inner core
    mesh(ico(R * 0.32, 1), stdMat(coreC, { rough: 0.4, emissive: coreC, emissiveIntensity: 0.6 }), this.blob, [0, R * 0.45, -R * 0.05]);
    // face
    const white = stdMat(0xf4f8ec, { rough: 0.3 });
    const black = stdMat(0x101010, { rough: 0.3 });
    for (const s of [1, -1]) {
      mesh(sphere(R * 0.18, 8, 6), white, this.blob, [s * R * 0.3, R * 0.7, R * 0.8], undefined, [1, 1.15, 0.6]);
      this.pupils.push(keep(mesh(sphere(R * 0.09, 6, 5), black, this.blob, [s * R * 0.3, R * 0.68, R * 0.9])));
      mesh(box(R * 0.3, R * 0.06, R * 0.05), black, this.blob, [s * R * 0.3, R * 0.92, R * 0.76], [0.4, 0, s * -0.35]);
    }
    mesh(torus(R * 0.16, R * 0.04, 4, 10, PI), black, this.blob, [0, R * 0.5, R * 0.97], [0.25, 0, PI]);
    for (const s of [1, -1]) mesh(cone(R * 0.045, R * 0.11, 3), white, this.blob, [s * R * 0.09, R * 0.47, R * 0.99], [PI + 0.2, 0, 0]);
    // drips at the base
    const r = rng(kind.length * 7 + tier);
    for (let i = 0; i < 7; i++) {
      const a = r() * PI * 2;
      mesh(sphere(R * (0.08 + r() * 0.06), 6, 4), jelly, this.blob, [Math.cos(a) * R * 0.95, R * 0.05, Math.sin(a) * R * 0.95], undefined, [1, 0.6, 1]);
    }
    if (kind === 'poison') {
      const wart = stdMat(0x5a1a7a, { rough: 0.6 });
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * PI * 2 + 0.3;
        const ry = i % 2 ? 0.75 : 0.95;
        mesh(cone(R * 0.08, R * 0.25, 5), wart, this.blob, [Math.cos(a) * R * 0.6, R * ry, Math.sin(a) * R * 0.6 - R * 0.1], [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6]);
      }
      for (let i = 0; i < 5; i++) {
        this.bubbles.push(keep(mesh(sphere(R * 0.07, 6, 4), glowMat(0x9aff4a, 0.9), this.blob, [(r() - 0.5) * R, R * 0.3, (r() - 0.5) * R * 0.8])));
      }
    }
    if (kind === 'acid' || kind === 'slimeling') {
      for (let i = 0; i < 4; i++) this.bubbles.push(keep(mesh(sphere(R * 0.05, 6, 4), glowMat(0xeaff7a, 0.9), this.blob, [(r() - 0.5) * R, R * 0.3, (r() - 0.5) * R * 0.8])));
    }
    if (kind === 'king' || kind === 'royal') {
      const gold = M.metal(0xe0b040, 0.3, 0.9);
      crown(this.blob, R * 1.12, R * (kind === 'king' ? 0.32 : 0.22), gold, 0xff3a5a, 6);
      if (kind === 'king') {
        // swallowed treasures
        const w = pivot(this.blob, R * 0.25, R * 0.35, -R * 0.2);
        w.rotation.set(0.6, 0.4, 0.9);
        mesh(bladeGeo(R * 0.9, R * 0.1, 0.01), M.metal(0x9aa0a8, 0.35, 0.85), w);
        mesh(rbox(R * 0.3, R * 0.05, R * 0.06, 0.01), gold, w);
        mesh(sphere(R * 0.14, 8, 6), stdMat(0xd8d0b4), this.blob, [-R * 0.35, R * 0.35, -R * 0.15]);
        for (let i = 0; i < 3; i++) mesh(cyl(R * 0.03, R * 0.03, R * 0.4, 5), stdMat(0xd8d0b4), this.blob, [-R * 0.1 + i * R * 0.15, R * 0.18, -R * 0.35], [0.3 * i, 0, 1.2 + i * 0.4]);
        mesh(cyl(R * 0.08, R * 0.08, R * 0.02, 8), gold, this.blob, [R * 0.05, R * 0.15, R * 0.1], [0.4, 0, 0.3]);
      }
    }
    if (tier >= 1 && kind !== 'king') {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * PI * 2 + PI / 4;
        mesh(ico(R * 0.1, 0), stdMat(coreC, { emissive: col, emissiveIntensity: 0.5 }), this.blob, [Math.cos(a) * R * 0.75, R * 0.6, Math.sin(a) * R * 0.75]);
      }
    }
    if (tier >= 1 && kind === 'king') mesh(torus(R * 1.02, R * 0.04, 4, 16), M.metal(0xe0b040, 0.3, 0.9), this.blob, [0, R * 0.12, 0], [PI / 2, 0, 0]);
    if (tier >= 2) this.aura = addAura(this.g, col, R * 1.25, R * 0.9);
    this.setMuzzle(this.blob, 0, R * 0.5, R * 0.95);
    keep(this.blob);
    this.done('slime' + kind, R * 1.2, R * 0.95);
  }
  protected pose(p: Pose): void {
    const m = p.move;
    const hop = Math.abs(Math.sin(p.phase * 0.5));
    const idle = Math.sin(p.t * 3);
    let sy = 1 + idle * 0.04 + (hop - 0.5) * 0.18 * m;
    let sxz = 1 / Math.sqrt(sy);
    let y = hop * 0.06 * m;
    let z = 0;
    if (p.act === 'attack') {
      const c = act3(p.a, 0, -1, 1);
      sy *= 1 - c * 0.15; sxz *= 1 + c * 0.05;
      z = Math.max(0, c) * 0.14;
      this.blob.scale.set(sxz, sy, sxz * (1 + Math.max(0, c) * 0.25));
    } else if (p.act === 'skill') {
      const [ch, rel] = charge(p.a);
      const k = 1 + ch * 0.25 - rel * 0.2;
      this.blob.scale.set(sxz * k, sy * (1 + ch * 0.15 - rel * 0.3), sxz * k);
    } else {
      this.blob.scale.set(sxz, sy, sxz);
    }
    if (p.hit > 0) this.blob.scale.x *= 1 + p.hit * 0.12;
    this.blob.position.set(0, y, z);
    this.blob.rotation.z = Math.sin(p.t * 1.7) * 0.04;
    this.bubbles.forEach((b, i) => {
      const u = (p.t * 0.25 + i * 0.27) % 1;
      b.position.y = this.R * (0.15 + u * 0.75);
      b.scale.setScalar(0.6 + u * 0.6);
    });
    const look = Math.sin(p.t * 0.7) * this.R * 0.03;
    this.pupils.forEach((pp, i) => { pp.position.x = (i === 0 ? 1 : -1) * this.R * 0.3 + look; });
    spinAura(this.aura, p.t);
  }
}

// =====================================================================
// MAGICAL BEASTS
// =====================================================================

class DireWolfModel extends MonsterBase {
  private q: Quad;
  constructor(tier: number) {
    super(SPECIES.direwolf.size, tier);
    this.gaitRate = 0.85;
    const fur = stdMat(tier === 2 ? 0x2c3442 : 0x6d717a, { rough: 0.95 });
    const furD = stdMat(tier === 2 ? 0x141822 : 0x3b3e45, { rough: 0.95 });
    const furL = stdMat(0xa7abb2, { rough: 0.95 });
    const bone = stdMat(0xf0e8d6);
    const glowC = eyeCol(0xffb52a, 0x7ad8ff, 0xd8f4ff, tier);
    const q = this.q = makeQuad(this.g, { len: 0.4, width: 0.16, legU: 0.14, legL: 0.13, foot: 0.02, neckY: 0.06, neckZ: 0.22, neckLen: 0.13, tailSegs: 4, tailLen: 0.3, tailY: 0.05 });
    mesh(sphere(0.13, 9, 7), fur, q.torso, [0, 0.02, 0.11], undefined, [0.95, 1.15, 1.2]);
    mesh(sphere(0.09, 8, 6), fur, q.torso, [0, 0.01, -0.12], undefined, [1, 1, 1.3]);
    mesh(cyl(0.075, 0.1, 0.22, 8), fur, q.torso, [0, 0.01, 0.0], [PI / 2, 0, 0]);
    mesh(sphere(0.08, 7, 5), furL, q.torso, [0, -0.05, 0.08], undefined, [0.85, 0.6, 1.5]);
    // back fur spikes + neck ruff
    ridge(q.torso, 7, V(0, 0.1, 0.18), V(0, 0.08, -0.16), 0.08, 0.05, 0.025, furD, -0.9);
    for (let i = 0; i < 7; i++) {
      const a = (i / 6) * PI - PI / 2;
      mesh(cone(0.03, 0.1, 4), furD, q.neck, [Math.sin(a) * 0.08, 0.03 + Math.cos(a) * 0.04, -0.01], [-1.2, 0, -Math.sin(a) * 0.8]);
    }
    mesh(cyl(0.055, 0.08, 0.17, 7), fur, q.neck, [0, 0.02, 0.05], [PI / 2 - 0.6, 0, 0]);
    // head: long snout
    mesh(sphere(0.07, 8, 6), fur, q.head, [0, 0.03, 0.0], undefined, [1, 0.95, 1.05]);
    mesh(rbox(0.065, 0.05, 0.13, 0.02), fur, q.head, [0, 0.01, 0.1]);
    mesh(sphere(0.016, 5, 4), stdMat(0x0a0a0a), q.head, [0, 0.03, 0.165]);
    for (const s of [1, -1]) {
      mesh(cone(0.028, 0.09, 4), furD, q.head, [s * 0.04, 0.1, -0.02], [-0.25, 0, -s * 0.2], [1, 1, 0.6]);
      mesh(cone(0.007, 0.03, 3), bone, q.head, [s * 0.02, -0.02, 0.15], [PI, 0, 0]);
    }
    eyes(q.head, 0.035, 0.05, 0.06, 0.012, glowC);
    mesh(rbox(0.055, 0.02, 0.11, 0.01), furD, q.jaw, [0, -0.03, 0.09]);
    for (const s of [1, -1]) mesh(cone(0.006, 0.022, 3), bone, q.jaw, [s * 0.02, -0.015, 0.13]);
    keep(q.jaw);
    for (const l of q.legs) {
      fillLimb(l, 0.035, 0.026, 0.02, fur, furD);
      mesh(rbox(0.04, 0.022, 0.055, 0.01), furD, l.end, [0, -0.008, 0.015]);
    }
    q.tail.forEach((t, i) => mesh(sphere(0.05 - i * 0.003, 6, 5), i === 3 ? furL : fur, t, [0, 0, -0.05], undefined, [0.85, 0.85, 1.5]));
    this.setMuzzle(q.head, 0, 0.0, 0.17);
    if (tier >= 1) {
      mesh(torus(0.075, 0.015, 4, 10), M.metal(0x5a4a3a), q.neck, [0, 0.0, 0.0], [PI / 2 - 0.6, 0, 0]);
      ridge(q.torso, 5, V(0, 0.12, 0.12), V(0, 0.1, -0.08), 0.1, 0.06, 0.02, stdMat(0x9ad8ff, { emissive: glowC, emissiveIntensity: 0.4 }), -0.9);
    }
    if (tier >= 2) { this.aura = addAura(this.g, glowC, 0.34, 0.28); halo(q.head, 0.14, 0.05, glowC); }
    this.done('direwolf', 0.6, 0.26);
  }
  protected pose(p: Pose): void {
    const q = this.q;
    walkQuad(q, p, { stride: 0.8, knee: 0.9, bob: 0.04, gallop: true, tailSway: 0.35, tailLift: -0.55 });
    if (p.act === 'attack') attackQuad(q, 'bite', p.a, this.body);
    else if (p.act === 'skill') skillQuad(q, 'howl', p.a, this.body);
    spinAura(this.aura, p.t);
  }
}

class MinotaurModel extends MonsterBase {
  private b: Biped;
  private tail: THREE.Group;
  constructor(tier: number) {
    super(SPECIES.minotaur.size, tier);
    const fur = stdMat(tier === 2 ? 0x3a2418 : 0x6e4426, { rough: 0.9 });
    const furD = stdMat(0x3e2414, { rough: 0.95 });
    const skin = stdMat(0x8a5a3c, { rough: 0.8 });
    const hornM = stdMat(tier === 2 ? 0x2a2a2a : 0xe6dac0, { rough: 0.5 });
    const cloth = M.cloth(0x7a1e1e);
    const gold = M.metal(0xd8a840, 0.3, 0.9);
    const glowC = eyeCol(0xff3020, 0xff7020, 0xffe0a0, tier);
    const b = this.b = makeBiped(this.g, { legU: 0.17, legL: 0.17, foot: 0.04, hipW: 0.17, torso: 0.3, shoulderW: 0.38, armU: 0.17, armL: 0.17, neck: 0.04 });
    mesh(rbox(0.19, 0.08, 0.13, 0.03), furD, b.hips, [0, 0.01, 0]);
    mesh(torus(0.1, 0.018, 4, 10), stdMat(0x3a2516), b.hips, [0, 0.03, 0], [PI / 2, 0, 0], [1, 0.75, 1]);
    mesh(rbox(0.1, 0.16, 0.015, 0.005), cloth, b.hips, [0, -0.08, 0.075]);
    mesh(rbox(0.12, 0.14, 0.015, 0.005), cloth, b.hips, [0, -0.07, -0.07]);
    mesh(sphere(0.11, 8, 6), skin, b.torso, [0, 0.08, 0.01], undefined, [1.05, 1, 0.8]);
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) mesh(rbox(0.045, 0.028, 0.03, 0.01), skin, b.torso, [s * 0.026, 0.04 + i * 0.033, 0.085]);
    mesh(sphere(0.15, 10, 7), fur, b.chest, [0, 0.07, -0.01], undefined, [1.25, 0.9, 0.85]);
    for (const s of [1, -1]) mesh(sphere(0.075, 7, 5), skin, b.chest, [s * 0.06, 0.07, 0.08], undefined, [1, 0.8, 0.5]);
    // shaggy shoulders
    for (const s of [1, -1]) mesh(cachedGeo(`mtuft${s}`, () => jitter(new THREE.IcosahedronGeometry(0.08, 1), 0.03, s > 0 ? 3 : 4)), furD, b.chest, [s * 0.15, 0.17, -0.02]);
    mesh(cachedGeo('mhump', () => jitter(new THREE.IcosahedronGeometry(0.1, 1), 0.035, 9)), furD, b.chest, [0, 0.19, -0.06], undefined, [1.4, 0.8, 1]);
    // bull head
    mesh(rbox(0.14, 0.13, 0.14, 0.04), fur, b.head, [0, 0.06, 0.0]);
    mesh(rbox(0.11, 0.08, 0.1, 0.03), skin, b.head, [0, 0.02, 0.1]);
    for (const s of [1, -1]) mesh(sphere(0.012, 4, 3), stdMat(0x1a0a0a), b.head, [s * 0.025, 0.03, 0.152]);
    mesh(torus(0.025, 0.006, 4, 10), gold, b.head, [0, -0.005, 0.152], [0, 0, 0]);
    eyes(b.head, 0.05, 0.08, 0.065, 0.013, glowC);
    for (const s of [1, -1]) {
      mesh(sideHorn(s, 0.24, 0.032, 0.55, 0.45), hornM, b.head, [s * 0.06, 0.1, 0.0]);
      mesh(cone(0.03, 0.08, 4), fur, b.head, [s * 0.09, 0.07, -0.03], [0, 0, -s * 1.4], [1, 1, 0.5]);
    }
    mesh(cachedGeo('mtuft', () => jitter(new THREE.IcosahedronGeometry(0.05, 0), 0.02, 2)), furD, b.head, [0, 0.13, 0.0]);
    // arms
    for (const [l, s] of [[b.armL, 1], [b.armR, -1]] as [typeof b.armL, number][]) {
      mesh(sphere(0.07, 7, 5), skin, l.upper, [s * 0.01, -0.01, 0]);
      fillLimb(l, 0.055, 0.045, 0.04, skin);
      mesh(cyl(0.05, 0.048, 0.06, 7), stdMat(0x3a2516), l.lower, [0, -0.12, 0]);
      mesh(sphere(0.045, 6, 5), skin, l.end, [0, -0.02, 0]);
    }
    for (const l of [b.legL, b.legR]) {
      fillLimb(l, 0.065, 0.045, 0.035, fur);
      mesh(cyl(0.04, 0.045, 0.05, 6), stdMat(0x1a1210), l.end, [0, -0.02, 0.01]);
    }
    this.tail = pivot(b.hips, 0, -0.02, -0.07);
    mesh(taperTube([V(0, 0, 0), V(0, -0.1, -0.06), V(0, -0.2, -0.05)], 0.012, 0.008, 4, 6, 'mtail'), fur, this.tail);
    mesh(cone(0.03, 0.07, 5), furD, this.tail, [0, -0.23, -0.05], [PI, 0, 0]);
    keep(this.tail);
    // great axe
    const w = pivot(b.armR.end, 0, -0.03, 0.01);
    w.rotation.x = 1.0;
    mesh(cyl(0.016, 0.016, 0.75, 6), stdMat(0x4a2e18), w, [0, 0.22, 0]);
    for (const s of [1, -1]) mesh(axeHeadGeo(0.2), M.metal(tier >= 1 ? 0x585e68 : 0x8a9098, 0.4, 0.8), w, [0, 0.52, 0], [0, s > 0 ? 0 : PI, 0]);
    mesh(cyl(0.03, 0.03, 0.08, 6), gold, w, [0, 0.52, 0]);
    mesh(cone(0.03, 0.08, 4), M.metal(0x8a9098), w, [0, 0.63, 0]);
    this.setMuzzle(b.head, 0, 0.02, 0.16);
    if (tier >= 1) {
      for (const [l, s] of [[b.armL, 1], [b.armR, -1]] as [typeof b.armL, number][]) {
        mesh(sphere(0.08, 7, 5), M.metal(0x4a4e56), l.upper, [s * 0.02, 0.01, 0], undefined, [1.1, 0.7, 1]);
        mesh(cone(0.018, 0.08, 4), gold, l.upper, [s * 0.05, 0.06, 0], [0, 0, -s * 0.5]);
      }
    }
    if (tier >= 2) { mesh(torus(0.05, 0.01, 4, 10), gold, b.head, [0, 0.12, 0], [PI / 2, 0, 0]); this.aura = addAura(this.g, 0xff6a30, 0.4, 0.45); }
    this.done('minotaur', 1.0, 0.3);
  }
  protected pose(p: Pose): void {
    const b = this.b;
    walkBiped(b, p, { stride: 0.5, arm: 0.3, lean: 0.14 });
    for (const l of [b.legL, b.legR]) { l.upper.rotation.x -= 0.2; l.lower.rotation.x += 0.4; l.end.rotation.x = -0.2; }
    b.hips.position.y -= 0.01;
    b.neck.rotation.x += 0.15;
    if (p.act === 'attack') attackBiped(b, 'chop2h', p.a);
    else if (p.act === 'skill') skillBiped(b, 'charge', p.a, this.body);
    else b.armR.upper.rotation.x -= 0.3;
    this.tail.rotation.z = Math.sin(p.t * 2.2) * 0.3;
    spinAura(this.aura, p.t);
  }
}

class ChimeraModel extends MonsterBase {
  private q: Quad;
  private goat: THREE.Group;
  private snakeJaw: THREE.Group;
  private wings: Wing[];
  constructor(tier: number) {
    super(SPECIES.chimera.size, tier);
    this.gaitRate = 0.85;
    const fur = stdMat(tier === 2 ? 0x8a5a2a : 0xc49046, { rough: 0.9 });
    const furL = stdMat(0xe0bd7a, { rough: 0.9 });
    const mane = stdMat(tier === 2 ? 0x2a1208 : 0x6a3a18, { rough: 0.95 });
    const goatF = stdMat(0x5a5048, { rough: 0.95 });
    const hornM = stdMat(0xd8ccb0, { rough: 0.5 });
    const snake = stdMat(0x4a7a2a, { rough: 0.6 });
    const bone = stdMat(0xf2ead8);
    const memb = M.membrane(0x4a2a20);
    const glowC = eyeCol(0xc8ff3a, 0xffe03a, 0xffffff, tier);
    const q = this.q = makeQuad(this.g, { len: 0.42, width: 0.18, legU: 0.14, legL: 0.13, foot: 0.03, neckY: 0.07, neckZ: 0.23, neckLen: 0.12, tailSegs: 6, tailLen: 0.48, tailY: 0.05 });
    mesh(sphere(0.14, 9, 7), fur, q.torso, [0, 0.03, 0.11], undefined, [1, 1.1, 1.15]);
    mesh(sphere(0.11, 9, 7), fur, q.torso, [0, 0.01, -0.12], undefined, [1, 1, 1.25]);
    mesh(cyl(0.1, 0.12, 0.22, 8), fur, q.torso, [0, 0.01, 0.0], [PI / 2, 0, 0]);
    mesh(sphere(0.09, 7, 5), furL, q.torso, [0, -0.06, 0.05], undefined, [0.9, 0.55, 1.6]);
    // lion mane: ring of tufts around the neck
    mesh(cachedGeo('cmane', () => jitter(new THREE.IcosahedronGeometry(0.15, 1), 0.06, 5)), mane, q.neck, [0, 0.02, 0.02], undefined, [1.05, 1.05, 0.8]);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * PI * 2;
      mesh(cone(0.04, 0.12, 4), mane, q.neck, [Math.cos(a) * 0.12, Math.sin(a) * 0.12 + 0.02, -0.02], [-1.3, 0, a - PI / 2]);
    }
    // lion head
    mesh(rbox(0.13, 0.12, 0.12, 0.04), fur, q.head, [0, 0.02, 0.03]);
    mesh(rbox(0.09, 0.07, 0.08, 0.03), furL, q.head, [0, -0.005, 0.1]);
    mesh(sphere(0.018, 5, 4), stdMat(0x3a2018), q.head, [0, 0.025, 0.14]);
    eyes(q.head, 0.035, 0.05, 0.085, 0.013, glowC);
    for (const s of [1, -1]) mesh(sphere(0.025, 5, 4), fur, q.head, [s * 0.055, 0.08, 0.0]);
    mesh(rbox(0.08, 0.025, 0.08, 0.01), furL, q.jaw, [0, -0.045, 0.09]);
    for (const s of [1, -1]) mesh(cone(0.008, 0.03, 3), bone, q.jaw, [s * 0.025, -0.025, 0.125]);
    keep(q.jaw);
    // goat head rising from the back
    this.goat = pivot(q.torso, 0, 0.12, 0.02);
    mesh(cyl(0.035, 0.05, 0.16, 6), goatF, this.goat, [0, 0.07, 0], [-0.3, 0, 0]);
    const gh = pivot(this.goat, 0, 0.15, 0.03);
    mesh(rbox(0.07, 0.08, 0.13, 0.025), goatF, gh, [0, 0.0, 0.04]);
    mesh(cone(0.02, 0.07, 4), goatF, gh, [0, -0.07, 0.08], [PI, 0, 0]);
    eyes(gh, 0.03, 0.02, 0.06, 0.01, glowC);
    for (const s of [1, -1]) mesh(ramHorn(s, 0.9), hornM, gh, [s * 0.025, 0.04, -0.01]);
    keep(this.goat);
    // wings
    this.wings = [1, -1].map((s) => makeWing(q.torso, s as 1 | -1, s * 0.07, 0.1, 0.06, 0.3, 0.22, memb, mane, 3));
    // legs with claws
    for (const l of q.legs) {
      fillLimb(l, 0.045, 0.034, 0.028, fur);
      mesh(sphere(0.035, 6, 5), fur, l.end, [0, -0.01, 0.015], undefined, [1, 0.6, 1.2]);
      for (let c = -1; c <= 1; c++) mesh(cone(0.007, 0.025, 3), bone, l.end, [c * 0.016, -0.015, 0.05], [PI / 2, 0, 0]);
    }
    // snake tail
    q.tail.forEach((t, i) => mesh(cyl(0.022 - i * 0.002, 0.025 - i * 0.002, 0.09, 6), snake, t, [0, 0, -0.04], [PI / 2, 0, 0]));
    const sh = pivot(q.tail[5], 0, 0, -0.09);
    mesh(rbox(0.055, 0.035, 0.08, 0.015), snake, sh, [0, 0.01, -0.03]);
    eyes(sh, 0.018, 0.025, -0.05, 0.008, 0xffe03a);
    this.snakeJaw = pivot(sh, 0, 0, 0);
    mesh(rbox(0.045, 0.012, 0.06, 0.005), stdMat(0x2a4a18), this.snakeJaw, [0, -0.012, -0.035]);
    for (const s of [1, -1]) mesh(cone(0.004, 0.02, 3), bone, sh, [s * 0.012, -0.005, -0.06], [PI, 0, 0]);
    sh.rotation.x = -0.9;
    keep(this.snakeJaw);
    this.setMuzzle(q.head, 0, 0.0, 0.15);
    if (tier >= 1) ridge(q.torso, 5, V(0, 0.14, -0.04), V(0, 0.1, -0.2), 0.07, 0.04, 0.018, hornM, -0.8);
    if (tier >= 2) { crown(q.head, 0.1, 0.05, M.metal(0xd8a840, 0.3, 0.9), 0xff3a5a, 5); this.aura = addAura(this.g, glowC, 0.4, 0.3); }
    this.done('chimera', 0.7, 0.3);
  }
  protected pose(p: Pose): void {
    const q = this.q;
    walkQuad(q, p, { stride: 0.7, knee: 0.85, bob: 0.035, gallop: true, tailSway: 0.4 });
    // snake tail curls upward
    q.tail.forEach((t, i) => { t.rotation.x = -0.25 - (i > 2 ? 0.25 : 0); });
    let gx = Math.sin(p.t * 1.3) * 0.1, sj = 0.1, wing = 0.3 + Math.sin(p.t * 2) * 0.1;
    if (p.act === 'attack') attackQuad(q, 'bite', p.a, this.body);
    else if (p.act === 'skill') {
      skillQuad(q, 'breath', p.a, this.body);
      const [ch, rel] = charge(p.a);
      gx = -0.4 * ch + 0.6 * rel; sj = 0.6 * rel; wing = 0.3 + ch * 0.5;
    }
    this.goat.rotation.x = gx;
    this.snakeJaw.rotation.x = sj + Math.max(0, Math.sin(p.t * 3)) * 0.2;
    for (const w of this.wings) flapWing(w, wing, 0.9 - p.move * 0.3, 0);
    spinAura(this.aura, p.t);
  }
}

// =====================================================================
// DRAGONS
// =====================================================================

class WyvernModel extends MonsterBase {
  private hover: THREE.Group;
  private bodyG: THREE.Group;
  private neck: THREE.Group[] = [];
  private head: THREE.Group;
  private jaw: THREE.Group;
  private wings: Wing[];
  private tail: THREE.Group[] = [];
  private legs: THREE.Group[] = [];
  constructor(tier: number) {
    super(SPECIES.wyvern.size, tier);
    const scale = stdMat(tier === 2 ? 0x22304a : 0x3e6b48, { rough: 0.7 });
    const scaleD = stdMat(tier === 2 ? 0x121a2a : 0x23402b, { rough: 0.7 });
    const belly = stdMat(0xb8b47a, { rough: 0.8 });
    const memb = M.membrane(tier === 2 ? 0x2a2050 : 0x2c4a36);
    const hornM = stdMat(0xd8ccae, { rough: 0.5 });
    const stingC = tier === 2 ? 0x7ad8ff : 0xc84aff;
    const glowC = eyeCol(0xffe03a, 0xff9a3a, 0xffffff, tier);
    this.hover = pivot(this.g, 0, 0.5, 0);
    this.bodyG = pivot(this.hover, 0, 0, 0);
    mesh(capsule(0.09, 0.18, 4, 8), scale, this.bodyG, [0, 0, 0], [PI / 2, 0, 0], [1, 1, 0.95]);
    mesh(capsule(0.07, 0.14, 4, 8), belly, this.bodyG, [0, -0.035, 0.02], [PI / 2, 0, 0], [1, 1, 0.7]);
    ridge(this.bodyG, 5, V(0, 0.085, 0.12), V(0, 0.075, -0.12), 0.06, 0.04, 0.018, scaleD, -0.8);
    // neck chain
    let np: THREE.Object3D = this.bodyG;
    for (let i = 0; i < 2; i++) {
      const n = pivot(np, 0, i === 0 ? 0.03 : 0.0, i === 0 ? 0.16 : 0.1);
      mesh(cyl(0.045 - i * 0.008, 0.055 - i * 0.008, 0.12, 7), scale, n, [0, 0, 0.05], [PI / 2, 0, 0]);
      this.neck.push(n);
      np = n;
    }
    this.head = pivot(np, 0, 0.01, 0.11);
    mesh(rbox(0.09, 0.07, 0.1, 0.025), scale, this.head, [0, 0.01, 0.02]);
    mesh(rbox(0.06, 0.04, 0.1, 0.015), scale, this.head, [0, 0.0, 0.1]);
    eyes(this.head, 0.035, 0.03, 0.05, 0.011, glowC);
    for (const s of [1, -1]) mesh(horn(0.12, 0.014, -1.0), hornM, this.head, [s * 0.03, 0.04, -0.02], [-1.2, 0, -s * 0.2]);
    this.jaw = pivot(this.head, 0, -0.02, 0.0);
    mesh(rbox(0.05, 0.018, 0.1, 0.008), belly, this.jaw, [0, -0.01, 0.08]);
    for (const s of [1, -1]) mesh(cone(0.005, 0.02, 3), hornM, this.jaw, [s * 0.015, 0.003, 0.12]);
    keep(this.jaw);
    // wings (its arms)
    this.wings = [1, -1].map((s) => makeWing(this.bodyG, s as 1 | -1, s * 0.07, 0.05, 0.08, 0.52, 0.36, memb, scaleD, 4, hornM));
    // legs with talons
    for (const s of [1, -1]) {
      const l = pivot(this.bodyG, s * 0.06, -0.04, -0.06);
      mesh(cyl(0.03, 0.04, 0.12, 6), scale, l, [0, -0.06, 0]);
      const lw = pivot(l, 0, -0.12, 0);
      mesh(cyl(0.018, 0.025, 0.12, 5), scaleD, lw, [0, -0.06, 0]);
      for (let c = -1; c <= 1; c++) mesh(cone(0.008, 0.045, 3), hornM, lw, [c * 0.015, -0.12, 0.02], [PI / 2 + 0.5, 0, 0]);
      this.legs.push(l);
    }
    // tail with stinger
    let tp: THREE.Object3D = this.bodyG;
    for (let i = 0; i < 5; i++) {
      const t = pivot(tp, 0, 0, i === 0 ? -0.15 : -0.1);
      mesh(cyl(0.04 - i * 0.007, 0.045 - i * 0.007, 0.11, 6), scale, t, [0, 0, -0.05], [PI / 2, 0, 0]);
      this.tail.push(t);
      tp = t;
    }
    mesh(cone(0.025, 0.1, 5), glowMat(stingC), tp, [0, 0.01, -0.13], [-PI / 2 - 0.4, 0, 0]);
    this.setMuzzle(this.head, 0, 0.0, 0.15);
    if (tier >= 1) for (const s of [1, -1]) mesh(horn(0.08, 0.012, 0.5), hornM, this.head, [s * 0.045, 0.02, 0.06], [-0.9, 0, -s * 0.9]);
    if (tier >= 2) { crown(this.head, 0.06, 0.04, M.metal(0xc8d8ff, 0.3, 0.9), 0x7ad8ff, 5); this.aura = addAura(this.g, 0x7ad8ff, 0.38, 0.45); }
    this.done('wyvern', 0.82, 0.3);
  }
  protected pose(p: Pose): void {
    const fall = 1 - smooth(p.dead * 1.6);
    const fr = 4.5 + p.move * 3;
    const f = Math.sin(p.t * fr);
    this.hover.position.y = (0.5 - f * 0.04) * fall + 0.05 * (1 - fall);
    this.bodyG.rotation.set(0.12 * p.move, 0, Math.sin(p.t * 1.1) * 0.05);
    let ang = f * 0.6 + 0.15, sweep = 0.1, pitch = 0;
    let neckX = 0.25 + Math.sin(p.t * 1.5) * 0.05, jaw = 0.05;
    if (p.act === 'attack') {
      const c = act3(p.a, 0, -0.5, 0.6);
      neckX += c * -0.4;
      jaw = Math.max(0, -c) * 0.6 + 0.05;
    } else if (p.act === 'skill') {
      const [ch, rel] = charge(p.a);
      this.bodyG.rotation.x += 0.5 * rel - 0.2 * ch;
      this.body.position.z += 0.3 * rel;
      ang = 0.8 * ch + f * 0.2 * (1 - ch); sweep = 0.9 * rel; pitch = 0;
      jaw = 0.5 * rel;
    }
    this.neck[0].rotation.x = -neckX;
    this.neck[1].rotation.x = neckX * 0.8;
    this.head.rotation.x = neckX * 0.4;
    this.jaw.rotation.x = jaw;
    for (const w of this.wings) flapWing(w, ang, sweep, pitch);
    this.legs.forEach((l, i) => { l.rotation.x = 0.5 + Math.sin(p.t * 2 + i) * 0.1; });
    this.tail.forEach((t, i) => { t.rotation.y = Math.sin(p.t * 2 - i * 0.6) * 0.18; t.rotation.x = i === 4 ? -0.6 : 0.08; });
    spinAura(this.aura, p.t);
  }
}

class DragonModel extends MonsterBase {
  private q: Quad;
  private wings: Wing[];
  private throat: THREE.Mesh;
  private embers: THREE.Mesh[] = [];
  constructor(private ancient: boolean, tier: number) {
    super(ancient ? SPECIES.ancientdragon.size : SPECIES.drake.size, tier);
    this.gaitRate = 0.8;
    const sc = ancient ? (tier === 2 ? 0x2a2050 : 0x3e3450) : (tier === 2 ? 0x5a1a40 : 0xa4431e);
    const scale = stdMat(sc, { rough: 0.6, metal: ancient ? 0.25 : 0.1 });
    const scaleD = stdMat(ancient ? 0x1e1828 : 0x5a1d10, { rough: 0.6 });
    const belly = stdMat(ancient ? 0x5a3a3a : 0xd6a35a, { rough: 0.75 });
    const hornM = stdMat(ancient ? 0xd8c8a0 : 0xe6d2a8, { rough: 0.45 });
    const memb = M.membrane(ancient ? 0x3a1620 : 0x6a2414);
    const fireC = tier === 2 ? 0xa070ff : ancient ? 0xff4a1a : 0xff8a1a;
    const glowC = eyeCol(ancient ? 0xff6a1a : 0xffd03a, 0xffe070, 0xffffff, tier);
    const q = this.q = makeQuad(this.g, ancient
      ? { len: 0.5, width: 0.22, legU: 0.15, legL: 0.15, foot: 0.03, neckY: 0.1, neckZ: 0.32, neckLen: 0.24, tailSegs: 7, tailLen: 0.7, tailY: 0.05 }
      : { len: 0.48, width: 0.2, legU: 0.13, legL: 0.13, foot: 0.03, neckY: 0.08, neckZ: 0.29, neckLen: 0.16, tailSegs: 6, tailLen: 0.5, tailY: 0.04 });
    const L = q.d.len;
    // body
    mesh(sphere(0.15, 10, 8), scale, q.torso, [0, 0.04, L * 0.25], undefined, [1, 1.05, 1.25]);
    mesh(sphere(0.13, 10, 8), scale, q.torso, [0, 0.02, -L * 0.25], undefined, [1, 1, 1.25]);
    mesh(cyl(0.12, 0.13, L * 0.6, 9), scale, q.torso, [0, 0.03, 0], [PI / 2, 0, 0]);
    mesh(capsule(0.1, L * 0.6, 3, 8), belly, q.torso, [0, -0.05, 0.02], [PI / 2, 0, 0], [1, 0.6, 1]);
    for (let i = 0; i < 5; i++) mesh(rbox(0.16, 0.012, 0.05, 0.005), belly, q.torso, [0, -0.1, -0.15 + i * 0.075], [0, 0, 0]);
    // spine plates / ridge
    ridge(q.torso, ancient ? 7 : 6, V(0, 0.17, L * 0.45), V(0, 0.14, -L * 0.45), ancient ? 0.12 : 0.08, 0.05, ancient ? 0.035 : 0.025, scaleD, -0.6);
    // neck
    const nseg = ancient ? 3 : 2;
    for (let i = 0; i < nseg; i++) {
      const z = (i / nseg) * q.d.neckLen;
      mesh(cyl(0.07 - i * 0.008, 0.085 - i * 0.008, q.d.neckLen / nseg + 0.04, 8), scale, q.neck, [0, 0.0, z + q.d.neckLen / nseg / 2], [PI / 2, 0, 0]);
      mesh(cone(0.02, 0.06, 4), scaleD, q.neck, [0, 0.07, z + 0.03], [-0.6, 0, 0]);
    }
    this.throat = keep(mesh(sphere(0.05, 7, 5), glowMat(fireC, 0.7, true), q.neck, [0, -0.04, q.d.neckLen * 0.5], undefined, [1, 0.6, 2]));
    // head
    const hs = ancient ? 1.25 : 1;
    mesh(rbox(0.14 * hs, 0.1 * hs, 0.13 * hs, 0.03), scale, q.head, [0, 0.02, 0.03]);
    mesh(rbox(0.1 * hs, 0.06 * hs, 0.13 * hs, 0.02), scale, q.head, [0, 0.01, 0.13 * hs]);
    mesh(rbox(0.12 * hs, 0.02, 0.05, 0.01), scaleD, q.head, [0, 0.07 * hs, 0.06 * hs]);
    for (const s of [1, -1]) mesh(sphere(0.012, 4, 3), stdMat(0x0a0a0a), q.head, [s * 0.025 * hs, 0.035 * hs, 0.2 * hs]);
    eyes(q.head, 0.05 * hs, 0.05 * hs, 0.085 * hs, 0.014 * hs, glowC);
    // horns
    for (const s of [1, -1]) {
      mesh(horn(0.2 * hs, 0.025 * hs, -1.0), hornM, q.head, [s * 0.05 * hs, 0.06 * hs, -0.02], [-1.0, 0, -s * 0.35]);
      mesh(horn(0.11 * hs, 0.016 * hs, -0.8), hornM, q.head, [s * 0.07 * hs, 0.02 * hs, -0.01], [-1.2, 0, -s * 0.9]);
      if (ancient) {
        mesh(horn(0.14 * hs, 0.018 * hs, -0.9), hornM, q.head, [s * 0.025 * hs, 0.08 * hs, 0.0], [-0.8, 0, -s * 0.15]);
        mesh(cone(0.015, 0.06, 4), hornM, q.head, [s * 0.06 * hs, -0.02, 0.1 * hs], [0, 0, -s * 1.3]);
      }
    }
    mesh(rbox(0.09 * hs, 0.03 * hs, 0.13 * hs, 0.01), belly, q.jaw, [0, -0.04 * hs, 0.11 * hs]);
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) mesh(cone(0.007, 0.025, 3), stdMat(0xf5ecd8), q.jaw, [s * 0.035 * hs, -0.02 * hs, (0.08 + i * 0.04) * hs]);
    keep(q.jaw);
    // legs
    for (const l of q.legs) {
      fillLimb(l, ancient ? 0.06 : 0.055, 0.045, 0.038, scale, scaleD);
      mesh(rbox(0.07, 0.03, 0.08, 0.01), scaleD, l.end, [0, -0.01, 0.02]);
      for (let c = -1; c <= 1; c++) mesh(cone(0.01, 0.04, 3), hornM, l.end, [c * 0.022, -0.015, 0.07], [PI / 2, 0, 0]);
    }
    // tail
    q.tail.forEach((t, i) => {
      const r = 0.07 - i * (0.06 / q.tail.length);
      mesh(cyl(r * 0.85, r, q.d.tailLen / q.tail.length + 0.02, 7), scale, t, [0, 0, -q.d.tailLen / q.tail.length / 2], [PI / 2, 0, 0]);
      mesh(cone(0.018, 0.05 - i * 0.004, 4), scaleD, t, [0, r, -0.03], [-0.6, 0, 0]);
    });
    mesh(cone(0.04, 0.1, 4), scaleD, q.tail[q.tail.length - 1], [0, 0, -q.d.tailLen / q.tail.length - 0.04], [-PI / 2, 0, 0], [1.6, 1, 0.4]);
    // wings
    this.wings = [1, -1].map((s) => makeWing(q.torso, s as 1 | -1, s * 0.1, 0.14, L * 0.2,
      ancient ? 0.52 : 0.36, ancient ? 0.42 : 0.28, memb, scaleD, 4, hornM));
    // ember cracks
    if (ancient || tier >= 1) {
      const em = glowMat(fireC);
      for (const s of [1, -1]) for (let i = 0; i < 3; i++) {
        this.embers.push(keep(mesh(box(0.008, 0.07, 0.014), em, q.torso, [s * 0.15, 0.02, 0.15 - i * 0.12], [0.3 * s, 0, 0.4])));
      }
      this.embers.push(keep(mesh(sphere(0.05, 7, 5), glowMat(fireC, 0.8, true), q.torso, [0, -0.02, L * 0.42], undefined, [1.2, 0.8, 0.6])));
    }
    this.setMuzzle(q.head, 0, -0.01, 0.22 * hs);
    if (tier >= 2) { crown(q.head, 0.1 * hs, 0.06 * hs, M.metal(0xd8b050, 0.3, 0.9), fireC, 7); this.aura = addAura(this.g, fireC, 0.5, 0.4); }
    this.done(ancient ? 'ancientdragon' : 'drake', ancient ? 0.75 : 0.6, ancient ? 0.34 : 0.3);
  }
  protected pose(p: Pose): void {
    const q = this.q;
    walkQuad(q, p, { stride: 0.5, knee: 0.7, bob: 0.025, neckPitch: -0.35, tailSway: 0.2 });
    q.head.rotation.x = 0.35;
    q.tail.forEach((t, i) => { t.rotation.x = i === 0 ? 0.15 : -0.02; });
    let wa = this.ancient ? 0.45 + Math.sin(p.t * 1.2) * 0.1 : 0.55, ws = this.ancient ? 0.8 : 1.1;
    let thr = 0.5 + Math.sin(p.t * 2) * 0.15;
    if (p.act === 'attack') attackQuad(q, this.ancient ? 'claw' : 'bite', p.a, this.body);
    else if (p.act === 'skill') {
      skillQuad(q, this.ancient ? 'rear' : 'breath', p.a, this.body);
      const [ch, rel] = charge(p.a);
      thr = 0.5 + ch * 0.6 + rel * 0.4;
      if (this.ancient) { wa = 0.45 + ch * 0.5 - rel * 0.3; ws = 0.8 - ch * 0.7; }
      else { wa = 0.55 + ch * 0.3; }
    }
    if (p.move > 0.1 && this.ancient) wa += Math.sin(p.phase) * 0.1 * p.move;
    for (const w of this.wings) flapWing(w, wa, ws, 0);
    this.throat.scale.set(thr, thr * 0.6, thr * 2);
    const e = 1 + Math.sin(p.t * 3.2) * 0.25;
    this.embers.forEach((m, i) => m.scale.set(1, e * (i % 2 ? 1.1 : 0.9), 1));
    spinAura(this.aura, p.t);
  }
}

// ---------- factory ----------

export function buildMonster(species: SpeciesId | SummonId, tier: number): RigModel {
  switch (species) {
    case 'skeleton': return new SkeletonModel(tier);
    case 'thrall': return new SkeletonModel(0, true);
    case 'deathknight': return new DeathKnightModel(tier);
    case 'lich': return new LichModel(tier);
    case 'imp': return new ImpModel(tier);
    case 'hellhound': return new HellhoundModel(tier);
    case 'archdemon': return new ArchdemonModel(tier);
    case 'stonegolem': return new StoneGolemModel(tier);
    case 'gargoyle': return new GargoyleModel(tier);
    case 'irongolem': return new IronGolemModel(tier);
    case 'acidslime': return new SlimeModel('acid', tier);
    case 'poisonslime': return new SlimeModel('poison', tier);
    case 'kingslime': return new SlimeModel('king', tier);
    case 'slimeling': return new SlimeModel('slimeling', 0);
    case 'royalslime': return new SlimeModel('royal', 0);
    case 'direwolf': return new DireWolfModel(tier);
    case 'minotaur': return new MinotaurModel(tier);
    case 'chimera': return new ChimeraModel(tier);
    case 'wyvern': return new WyvernModel(tier);
    case 'drake': return new DragonModel(false, tier);
    case 'ancientdragon': return new DragonModel(true, tier);
  }
}

export { TIER_SCALE };
