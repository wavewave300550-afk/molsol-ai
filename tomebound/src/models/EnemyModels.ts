import * as THREE from 'three';
import { crookedCone, eyes, glow, lathe, mat, mesh, raggedLathe } from './parts';
import { clamp, damp } from '../core/math';
import { bookSpinesTexture, brickTextures, glowTexture } from '../render/textures';

/** Enemy corruption palette: violet bodies, magenta glow. */
export const CORRUPTION = {
  glow: 0xff4fd8,
  glowHot: 0xffa0f0,
  ink: 0x1a1030,
  violet: 0x3a2466,
};

/* ========================================================================== */
/* Gloomling — small, fast, horned ink-blob that lunges                       */
/* ========================================================================== */

export interface GloomAnim {
  speed: number;
  windup: number;
  leap: number;
  hurt: number;
}

export class GloomlingModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private footL: THREE.Mesh;
  private footR: THREE.Mesh;
  private eyeGroup: THREE.Group;
  private mouth: THREE.Mesh;
  private time = Math.random() * 10;
  private hop = 0;
  private squash = 1;

  constructor() {
    const skin = mat({ color: 0x2b1f55, roughness: 0.55, rim: 0xb07cff, rimStrength: 0.7, rimPower: 2.2 });
    const belly = mat({ color: 0x4a3586, roughness: 0.6, rim: 0xb07cff, rimStrength: 0.4 });
    const horn = mat({ color: 0xe1d3b4, roughness: 0.45, rim: 0xffffff, rimStrength: 0.2 });
    const spikeMat = mat({ color: 0x5b2a8a, roughness: 0.5, emissive: CORRUPTION.glow, emissiveIntensity: 0.25 });

    const blob = mesh(new THREE.SphereGeometry(0.42, 22, 16), skin, { pos: [0, 0.42, 0], scale: [1, 0.86, 1.05] });
    const tummy = mesh(new THREE.SphereGeometry(0.3, 16, 12), belly, { pos: [0, 0.36, 0.17], scale: [1, 0.9, 0.7] });
    const hornGeo = crookedCone(0.075, 0.38, 0.9, 4, 8);
    const hL = mesh(hornGeo, horn, { pos: [-0.2, 0.68, 0.06], rot: [0, 0, 0.5] });
    const hR = mesh(hornGeo.clone(), horn, { pos: [0.2, 0.68, 0.06], rot: [0, Math.PI, -0.5] });
    const spikes = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const s = mesh(new THREE.ConeGeometry(0.07 - i * 0.008, 0.22 - i * 0.02, 6), spikeMat, {
        pos: [0, 0.78 - i * 0.1, -0.12 - i * 0.08],
        rot: [-0.6 - i * 0.25, 0, 0],
      });
      spikes.add(s);
    }
    this.eyeGroup = eyes(0xffd35a, 0.2, 0.06, 5);
    this.eyeGroup.position.set(0, 0.52, 0.36);
    this.eyeGroup.children.forEach((c) => c.scale.set(1, 0.8, 0.5));
    this.mouth = mesh(new THREE.TorusGeometry(0.12, 0.022, 4, 12, Math.PI), glow(CORRUPTION.glow, 3), {
      pos: [0, 0.34, 0.4],
      rot: [0, 0, Math.PI],
      shadow: false,
    });
    const tail = mesh(new THREE.ConeGeometry(0.08, 0.35, 8), skin, { pos: [0, 0.3, -0.45], rot: [-1.9, 0, 0] });
    this.body.add(blob, tummy, hL, hR, spikes, this.eyeGroup, this.mouth, tail);
    const footGeom = new THREE.SphereGeometry(0.1, 8, 6);
    this.footL = mesh(footGeom, skin, { pos: [-0.17, 0.06, 0.08], scale: [1, 0.6, 1.3] });
    this.footR = mesh(footGeom, skin, { pos: [0.17, 0.06, 0.08], scale: [1, 0.6, 1.3] });
    this.root.add(this.body, this.footL, this.footR);
  }

  update(dt: number, s: GloomAnim): void {
    this.time += dt;
    const moving = clamp(s.speed / 5, 0, 1.4);
    this.hop += dt * (5 + s.speed * 2.2);
    const bounce = Math.abs(Math.sin(this.hop)) * 0.16 * moving;
    let targetSquash = 1 + Math.sin(this.time * 3) * 0.03;
    if (s.windup > 0) targetSquash = 1 - s.windup * 0.3;
    if (s.leap > 0) targetSquash = 1.25;
    this.squash = damp(this.squash, targetSquash, 18, dt);
    const sq = this.squash;
    this.body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    this.body.position.y = bounce + (s.leap > 0 ? Math.sin(s.leap * Math.PI) * 0.7 : 0);
    this.body.rotation.x = moving * 0.18 + (s.leap > 0 ? 0.35 : 0) - s.windup * 0.2 - s.hurt * 0.3;
    this.body.rotation.z = Math.sin(this.hop) * 0.08 * moving;
    this.footL.position.z = 0.08 + Math.sin(this.hop) * 0.15 * moving;
    this.footR.position.z = 0.08 - Math.sin(this.hop) * 0.15 * moving;
    const eyeScale = 1 + s.windup * 0.6;
    this.eyeGroup.scale.setScalar(eyeScale);
    this.mouth.scale.set(1 + s.windup * 0.5, 1 + s.windup * 1.2, 1);
  }
}

/* ========================================================================== */
/* Tomeguard — hulking golem of stone and stacked tomes                       */
/* ========================================================================== */

export interface GuardAnim {
  speed: number;
  /** 0..1 arms-raised windup. */
  windup: number;
  /** 0..1 slam progress (arms come down). */
  slam: number;
  hurt: number;
}

export class TomeguardModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private visor: THREE.Mesh;
  private runeMats: THREE.MeshBasicMaterial[] = [];
  private time = Math.random() * 10;
  private walk = 0;

  constructor() {
    const { map: stoneMap } = brickTextures('#5a5872', 77);
    const stone = mat({ color: 0x8a88a6, map: stoneMap, roughness: 0.92, rim: 0x9b8cff, rimStrength: 0.35, flatShading: true });
    const darkStone = mat({ color: 0x4a4762, roughness: 0.95, flatShading: true, rim: 0x9b8cff, rimStrength: 0.3 });
    const gold = mat({ color: 0xd6a94d, roughness: 0.35, metalness: 0.7 });
    const pageMat = mat({ color: 0xe8dcc0, roughness: 0.9 });
    const rune = glow(CORRUPTION.glow, 2.6);
    this.runeMats.push(rune);

    // tome stack torso
    const bookColors = [0x6b2335, 0x283e6b, 0x2f5a45, 0x7a5a2a, 0x4a2a63];
    const torso = new THREE.Group();
    let y = 1.05;
    const sizes: [number, number, number][] = [
      [1.25, 0.32, 0.9],
      [1.15, 0.3, 0.85],
      [1.3, 0.34, 0.95],
      [1.05, 0.28, 0.8],
    ];
    sizes.forEach(([w, h, d], i) => {
      const book = new THREE.Group();
      const cover = mesh(new THREE.BoxGeometry(w, h, d), mat({ color: bookColors[i % bookColors.length], roughness: 0.7, rim: 0xb59cff, rimStrength: 0.3 }));
      const pages = mesh(new THREE.BoxGeometry(w - 0.06, h - 0.08, d + 0.02), pageMat, { pos: [0.03, 0, 0] });
      const band = mesh(new THREE.BoxGeometry(0.08, h + 0.02, d + 0.03), gold, { pos: [-w / 2 + 0.16, 0, 0] });
      book.add(pages, cover, band);
      book.position.y = y + h / 2;
      book.rotation.y = (i % 2 ? 1 : -1) * (0.1 + i * 0.03);
      torso.add(book);
      y += h;
    });
    // glowing rune cracks across the stack
    for (let i = 0; i < 4; i++) {
      const crack = mesh(new THREE.BoxGeometry(0.05, 0.36 + i * 0.05, 0.02), rune, { pos: [-0.3 + i * 0.22, 1.35 + (i % 2) * 0.3, 0.49], rot: [0, 0, 0.4 - i * 0.25], shadow: false });
      torso.add(crack);
    }
    // stone shoulders and pelvis
    const pelvis = mesh(new THREE.DodecahedronGeometry(0.55, 0), darkStone, { pos: [0, 0.95, 0], scale: [1.3, 0.6, 1] });
    const shoulderL = mesh(new THREE.IcosahedronGeometry(0.42, 0), stone, { pos: [-0.82, 2.2, 0] });
    const shoulderR = mesh(new THREE.IcosahedronGeometry(0.42, 0), stone, { pos: [0.82, 2.2, 0] });
    // head: small block with visor slit
    const head = mesh(new THREE.BoxGeometry(0.5, 0.42, 0.5), stone, { pos: [0, 2.48, 0.05], rot: [0, 0.785, 0], scale: [1, 1, 1] });
    head.rotation.set(0.1, 0, 0);
    this.visor = mesh(new THREE.BoxGeometry(0.36, 0.06, 0.04), rune, { pos: [0, 2.5, 0.31], shadow: false });
    const crown = mesh(new THREE.ConeGeometry(0.18, 0.3, 4), darkStone, { pos: [0, 2.82, 0.02] });
    this.body.add(torso, pelvis, shoulderL, shoulderR, head, this.visor, crown);

    const buildArm = (side: 1 | -1) => {
      const a = side === 1 ? this.armR : this.armL;
      const upper = mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.7, 7), stone, { pos: [0, -0.4, 0], shadow: true });
      const fore = mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.7, 7), darkStone, { pos: [0, -1.0, 0.05] });
      const fist = mesh(new THREE.DodecahedronGeometry(0.42, 0), stone, { pos: [0, -1.5, 0.08] });
      const glowBand = mesh(new THREE.TorusGeometry(0.27, 0.035, 5, 12), rune, { pos: [0, -0.75, 0.02], rot: [Math.PI / 2, 0, 0], shadow: false });
      a.add(upper, fore, fist, glowBand);
      a.position.set(0.92 * side, 2.2, 0);
    };
    buildArm(1);
    buildArm(-1);

    const buildLeg = (side: 1 | -1) => {
      const l = side === 1 ? this.legR : this.legL;
      const leg = mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.8, 7), darkStone, { pos: [0, -0.4, 0] });
      const foot = mesh(new THREE.BoxGeometry(0.5, 0.25, 0.7), stone, { pos: [0, -0.78, 0.1] });
      l.add(leg, foot);
      l.position.set(0.38 * side, 0.9, 0);
    };
    buildLeg(1);
    buildLeg(-1);

    this.root.add(this.body, this.armL, this.armR, this.legL, this.legR);
  }

  update(dt: number, s: GuardAnim): void {
    this.time += dt;
    const moving = clamp(s.speed / 2.5, 0, 1.2);
    this.walk += dt * s.speed * 1.6;
    const step = Math.sin(this.walk);
    this.legL.rotation.x = step * 0.45 * moving;
    this.legR.rotation.x = -step * 0.45 * moving;
    this.body.position.y = Math.abs(Math.cos(this.walk)) * 0.08 * moving + Math.sin(this.time * 1.5) * 0.02;
    this.body.rotation.z = step * 0.06 * moving;
    this.body.rotation.x = 0.05 * moving - s.hurt * 0.1 + s.windup * -0.25 + s.slam * 0.45;
    // arms: swing → raise overhead (windup) → smash down (slam)
    const raise = s.windup;
    const smash = s.slam;
    const armX = -raise * 2.9 + smash * 3.6;
    this.armL.rotation.x = step * -0.35 * moving * (1 - raise) + armX;
    this.armR.rotation.x = step * 0.35 * moving * (1 - raise) + armX;
    this.armL.rotation.z = -0.15 + raise * 0.35;
    this.armR.rotation.z = 0.15 - raise * 0.35;
    this.armL.position.y = this.armR.position.y = 2.2 + this.body.position.y;
    const glowK = 2.4 + s.windup * 3 + Math.sin(this.time * 4) * 0.4;
    for (const m of this.runeMats) m.color.set(CORRUPTION.glow).multiplyScalar(glowK);
    this.visor.scale.x = 1 + s.windup * 0.4;
  }
}

/* ========================================================================== */
/* Inkwraith — floating hooded caster of tattered ink                         */
/* ========================================================================== */

export interface WraithAnim {
  speed: number;
  /** 0..1 channelling a volley. */
  charge: number;
  hurt: number;
}

export class InkwraithModel {
  readonly root = new THREE.Group();
  private float = new THREE.Group();
  private robe: THREE.Mesh;
  private handL: THREE.Group;
  private handR: THREE.Group;
  private orb: THREE.Mesh;
  private orbGlow: THREE.Sprite;
  private time = Math.random() * 10;
  readonly orbAnchor = new THREE.Object3D();

  constructor() {
    const cloth = mat({ color: 0x1c1236, roughness: 0.85, side: THREE.DoubleSide, rim: 0xc76bff, rimStrength: 0.8, rimPower: 2 });
    const clothInner = mat({ color: 0x0a0614, roughness: 1, side: THREE.BackSide });
    const trim = mat({ color: 0x7d4fc9, roughness: 0.4, metalness: 0.3, emissive: CORRUPTION.glow, emissiveIntensity: 0.2 });
    this.robe = mesh(
      raggedLathe(
        [
          [0.55, 0.0],
          [0.48, 0.3],
          [0.36, 0.8],
          [0.3, 1.2],
          [0.33, 1.45],
          [0.2, 1.62],
        ],
        24,
        0.22,
        5,
      ),
      cloth,
    );
    const inner = mesh(lathe([[0.5, 0.05], [0.3, 0.8], [0.18, 1.5]], 18), clothInner, { shadow: false });
    const hood = mesh(new THREE.SphereGeometry(0.34, 18, 14, Math.PI * 0.62, Math.PI * 1.76), cloth, { pos: [0, 1.72, -0.02], scale: [1, 1.15, 1.1] });
    hood.rotation.y = 0;
    const hoodTip = mesh(new THREE.ConeGeometry(0.2, 0.5, 10), cloth, { pos: [0, 1.95, -0.25], rot: [-1.0, 0, 0] });
    const voidFace = mesh(new THREE.SphereGeometry(0.27, 14, 10), mat({ color: 0x000000, roughness: 1, rimStrength: 0 }), { pos: [0, 1.7, 0.02], shadow: false });
    const e = eyes(CORRUPTION.glow, 0.15, 0.04, 6);
    e.position.set(0, 1.72, 0.26);
    e.children.forEach((c) => c.scale.set(1.4, 0.6, 0.5));
    const collar = mesh(new THREE.TorusGeometry(0.3, 0.035, 6, 18), trim, { pos: [0, 1.48, 0], rot: [Math.PI / 2, 0, 0] });
    const sash = mesh(new THREE.BoxGeometry(0.14, 0.9, 0.04), trim, { pos: [0, 0.9, 0.3], rot: [-0.18, 0, 0] });

    const buildHand = (side: 1 | -1) => {
      const h = new THREE.Group();
      const sleeve = mesh(new THREE.ConeGeometry(0.15, 0.45, 10, 1, true), cloth, { rot: [Math.PI / 2 + 0.3, 0, 0] });
      const claws = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const c = mesh(new THREE.ConeGeometry(0.025, 0.2, 5), glow(0xd9b8ff, 1.6), { pos: [(i - 1) * 0.05, 0, 0.25], rot: [Math.PI / 2, 0, 0], shadow: false });
        claws.add(c);
      }
      h.add(sleeve, claws);
      h.position.set(0.42 * side, 1.25, 0.15);
      return h;
    };
    this.handL = buildHand(-1);
    this.handR = buildHand(1);
    this.orb = mesh(new THREE.IcosahedronGeometry(0.14, 2), glow(CORRUPTION.glowHot, 3), { pos: [0, 1.25, 0.55], shadow: false });
    this.orbGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(CORRUPTION.glow).multiplyScalar(2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
    );
    this.orbGlow.position.copy(this.orb.position);
    this.orbAnchor.position.copy(this.orb.position);

    this.float.add(this.robe, inner, hood, hoodTip, voidFace, e, collar, sash, this.handL, this.handR, this.orb, this.orbGlow, this.orbAnchor);
    this.float.position.y = 0.35;
    this.root.add(this.float);
  }

  update(dt: number, s: WraithAnim): void {
    this.time += dt;
    const t = this.time;
    this.float.position.y = 0.35 + Math.sin(t * 2.2) * 0.12;
    this.float.rotation.x = clamp(s.speed / 4, 0, 1) * 0.2 - s.hurt * 0.3;
    this.robe.rotation.y = Math.sin(t * 1.5) * 0.12;
    this.robe.scale.set(1 + Math.sin(t * 3.1) * 0.03, 1, 1 + Math.cos(t * 2.7) * 0.03);
    const c = s.charge;
    this.handL.position.set(-0.42 + c * 0.22, 1.25 + c * 0.1 + Math.sin(t * 2 + 1) * 0.05, 0.15 + c * 0.3);
    this.handR.position.set(0.42 - c * 0.22, 1.25 + c * 0.1 + Math.sin(t * 2) * 0.05, 0.15 + c * 0.3);
    this.handL.rotation.y = c * 0.6;
    this.handR.rotation.y = -c * 0.6;
    const os = c * (1 + Math.sin(t * 20) * 0.1);
    this.orb.scale.setScalar(Math.max(0.001, os));
    this.orb.visible = c > 0.02;
    this.orbGlow.scale.setScalar(0.2 + c * 1.3);
    (this.orbGlow.material as THREE.SpriteMaterial).opacity = c;
    this.orbGlow.visible = c > 0.02;
    this.orbAnchor.position.set(0, 1.25 + 0.35, 0.55);
  }
}

/* ========================================================================== */
/* Training dummy (hub)                                                       */
/* ========================================================================== */

export class DummyModel {
  readonly root = new THREE.Group();
  private sway = new THREE.Group();
  private wobble = 0;
  private wobbleV = 0;

  constructor() {
    const wood = mat({ color: 0x6b4a2e, roughness: 0.85 });
    const straw = mat({ color: 0xc9a55a, roughness: 0.95, rim: 0xffe0a0, rimStrength: 0.25 });
    const cloth = mat({ color: 0x7a2a3a, roughness: 0.8 });
    const target = mat({ color: 0xeee2c8, roughness: 0.8 });
    const post = mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.9, 8), wood, { pos: [0, 0.95, 0] });
    const base = mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.18, 10), mat({ color: 0x5c5870, roughness: 0.9 }), { pos: [0, 0.09, 0] });
    const sack = mesh(lathe([[0.05, 0.75], [0.36, 0.85], [0.4, 1.2], [0.34, 1.55], [0.05, 1.62]], 14), straw);
    const head = mesh(new THREE.SphereGeometry(0.24, 12, 10), straw, { pos: [0, 1.86, 0] });
    const scarf = mesh(new THREE.TorusGeometry(0.22, 0.06, 6, 14), cloth, { pos: [0, 1.64, 0], rot: [Math.PI / 2, 0, 0] });
    const bar = mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6), wood, { pos: [0, 1.35, 0], rot: [0, 0, Math.PI / 2] });
    const ring1 = mesh(new THREE.TorusGeometry(0.2, 0.035, 6, 20), cloth, { pos: [0, 1.2, 0.39] });
    const bull = mesh(new THREE.CircleGeometry(0.17, 18), target, { pos: [0, 1.2, 0.385] });
    const dot = mesh(new THREE.CircleGeometry(0.07, 14), cloth, { pos: [0, 1.2, 0.39] });
    const hat = mesh(new THREE.ConeGeometry(0.26, 0.5, 12), mat({ color: 0x3a3070, roughness: 0.8 }), { pos: [0, 2.2, 0], rot: [0.2, 0, 0.1] });
    this.sway.add(post, sack, head, scarf, bar, ring1, bull, dot, hat);
    this.root.add(base, this.sway);
  }

  hit(strength = 1): void {
    this.wobbleV += 5 * strength;
  }

  update(dt: number): void {
    // damped spring wobble
    this.wobbleV += -this.wobble * 60 * dt;
    this.wobbleV *= Math.exp(-5 * dt);
    this.wobble += this.wobbleV * dt;
    this.sway.rotation.x = -this.wobble * 0.25;
  }
}

/** Shared book-spine row (shelves, prop stacks). */
export function shelfBooksMaterial(): THREE.MeshStandardMaterial {
  return mat({ color: 0xffffff, map: bookSpinesTexture(21), roughness: 0.8 });
}
