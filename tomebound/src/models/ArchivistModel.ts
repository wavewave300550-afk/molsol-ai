import * as THREE from 'three';
import { eyes, glow, lathe, mat, mesh, raggedLathe } from './parts';
import { damp } from '../core/math';
import { glowTexture, glyphTexture, grimoireCoverTexture } from '../render/textures';
import { CORRUPTION } from './EnemyModels';

const tmp = new THREE.Vector3();

export interface ArchivistAnim {
  /** 0..1 rising / charging pose. */
  rise: number;
  hurt: number;
  /** Enrage level (phase 0, 1, 2). */
  phase: number;
  speed: number;
}

/**
 * The Archivist: a towering robed keeper with a porcelain mask, a floating
 * candle crown, a rotating rune halo, two giant disembodied hands and a ring
 * of orbiting tomes. Hands and tomes are driven by the boss AI.
 */
export class ArchivistModel {
  readonly root = new THREE.Group();
  readonly float = new THREE.Group();
  readonly hands: THREE.Group[] = [];
  /** Goals for the hands in root-local space. */
  readonly handGoals: THREE.Vector3[] = [new THREE.Vector3(-2.1, 2.2, 0.9), new THREE.Vector3(2.1, 2.2, 0.9)];
  /** 0 = open palm, 1 = fist. */
  readonly handClench = [0, 0];
  readonly tomes: THREE.Group[] = [];
  /** Per-tome visibility (fired tomes respawn). */
  readonly tomeActive: boolean[] = [];
  private halo: THREE.Mesh;
  private haloGlyphs: THREE.Sprite[] = [];
  private candles: THREE.Group;
  private flames: THREE.Sprite[] = [];
  private glowMats: THREE.MeshBasicMaterial[] = [];
  private maskEyes: THREE.Group;
  private thirdEye: THREE.Mesh;
  private time = 0;
  private fingerSets: THREE.Group[][] = [];
  tomeOrbitSpeed = 0.6;
  tomeRadius = 2.4;

  constructor() {
    const robe = mat({ color: 0x1d1a44, roughness: 0.8, side: THREE.DoubleSide, rim: 0x9d7bff, rimStrength: 0.55, rimPower: 2.4 });
    const robeDark = mat({ color: 0x100d26, roughness: 0.9, side: THREE.DoubleSide, rim: 0x7b5bff, rimStrength: 0.4 });
    const gold = mat({ color: 0xd9ac52, roughness: 0.3, metalness: 0.8, rim: 0xffe3a0, rimStrength: 0.3 });
    const porcelain = mat({ color: 0xeee6dc, roughness: 0.35, rim: 0xffd0f4, rimStrength: 0.35 });
    const bone = mat({ color: 0xd8cfc4, roughness: 0.5, rim: 0xff9ae8, rimStrength: 0.5 });
    const runeGlow = glow(CORRUPTION.glow, 2.6);
    const hotGlow = glow(CORRUPTION.glowHot, 3.5);
    this.glowMats.push(runeGlow, hotGlow);

    // ------------------------------------------------------------- robe ---
    const outer = mesh(
      raggedLathe(
        [
          [1.55, 0.15],
          [1.45, 0.6],
          [1.15, 1.6],
          [0.95, 2.5],
          [1.05, 3.05],
          [0.7, 3.45],
          [0.35, 3.6],
        ],
        32,
        0.35,
        3,
      ),
      robe,
    );
    const under = mesh(lathe([[1.3, 0.25], [0.9, 1.8], [0.6, 3.3]], 24), robeDark, { shadow: false });
    const trims = [0.75, 1.65].map((y, i) =>
      mesh(new THREE.TorusGeometry(i === 0 ? 1.4 : 1.13, 0.045, 6, 40), gold, { pos: [0, y, 0], rot: [Math.PI / 2, 0, 0] }),
    );
    // vertical glowing rune channel down the front
    const channel = mesh(new THREE.BoxGeometry(0.16, 2.2, 0.05), runeGlow, { pos: [0, 1.6, 1.12], rot: [-0.2, 0, 0], shadow: false });
    const glyphStrip = [0, 1, 2, 3].map((i) =>
      mesh(new THREE.OctahedronGeometry(0.11, 0), hotGlow, { pos: [0, 0.9 + i * 0.5, 1.2 - i * 0.09], scale: [1, 1, 0.4], shadow: false }),
    );
    // mantle and high collar
    const mantle = mesh(lathe([[1.45, 2.85], [1.25, 3.05], [0.8, 3.35], [0.4, 3.55]], 30), robeDark);
    const mantleTrim = mesh(new THREE.TorusGeometry(1.43, 0.05, 6, 40), gold, { pos: [0, 2.86, 0], rot: [Math.PI / 2, 0, 0] });
    const collar = mesh(new THREE.CylinderGeometry(0.95, 0.55, 1.1, 24, 1, true, Math.PI * 0.7, Math.PI * 1.6), robe, { pos: [0, 3.85, -0.1] });
    const collarTrim = mesh(new THREE.TorusGeometry(0.95, 0.04, 6, 30, Math.PI * 1.6), gold, { pos: [0, 4.4, -0.1], rot: [Math.PI / 2, 0, Math.PI * 0.7 - Math.PI / 2] });
    // chest emblem: an open book sigil
    const emblem = new THREE.Group();
    const coverTex = grimoireCoverTexture(0x2a1440, 0xd9ac52, 9);
    const pageL = mesh(new THREE.BoxGeometry(0.5, 0.6, 0.05), mat({ color: 0xffffff, map: coverTex, roughness: 0.6 }), { pos: [-0.26, 0, 0], rot: [0, 0.35, 0] });
    const pageR = mesh(new THREE.BoxGeometry(0.5, 0.6, 0.05), mat({ color: 0xffffff, map: coverTex, roughness: 0.6 }), { pos: [0.26, 0, 0], rot: [0, -0.35, 0] });
    const emblemGem = mesh(new THREE.OctahedronGeometry(0.12, 0), hotGlow, { pos: [0, 0, 0.12], shadow: false });
    emblem.add(pageL, pageR, emblemGem);
    emblem.position.set(0, 2.95, 0.95);
    emblem.rotation.x = -0.25;

    // ------------------------------------------------------------- head ---
    const head = new THREE.Group();
    head.position.set(0, 3.95, 0.15);
    const hood = mesh(new THREE.SphereGeometry(0.62, 22, 16, Math.PI * 0.65, Math.PI * 1.7), robe, { scale: [1, 1.2, 1.1] });
    const hoodTip = mesh(new THREE.ConeGeometry(0.35, 0.9, 12), robe, { pos: [0, 0.45, -0.45], rot: [-1.1, 0, 0] });
    const voidInside = mesh(new THREE.SphereGeometry(0.55, 14, 12), mat({ color: 0x000000, roughness: 1, rimStrength: 0 }), { shadow: false });
    const mask = mesh(new THREE.SphereGeometry(0.46, 22, 16, 0, Math.PI, 0, Math.PI), porcelain, { pos: [0, -0.02, 0.2], scale: [0.85, 1.12, 0.55] });
    mask.rotation.y = 0;
    this.maskEyes = eyes(CORRUPTION.glow, 0.32, 0.055, 6);
    this.maskEyes.position.set(0, 0.02, 0.47);
    this.maskEyes.children.forEach((c) => c.scale.set(1.8, 0.45, 0.4));
    this.thirdEye = mesh(new THREE.OctahedronGeometry(0.075, 0), hotGlow, { pos: [0, 0.26, 0.45], scale: [0.8, 1.3, 0.4], shadow: false });
    const maskLine = mesh(new THREE.BoxGeometry(0.02, 0.32, 0.02), gold, { pos: [0, -0.2, 0.45] });
    head.add(voidInside, hood, hoodTip, mask, this.maskEyes, this.thirdEye, maskLine);

    // rotating rune halo behind the head
    this.halo = mesh(new THREE.TorusGeometry(1.05, 0.035, 6, 64), runeGlow, { pos: [0, 4.05, -0.55], shadow: false });
    for (let i = 0; i < 8; i++) {
      const sm = new THREE.SpriteMaterial({
        map: glyphTexture(200 + i),
        color: new THREE.Color(CORRUPTION.glow).multiplyScalar(2.5),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        fog: false,
      });
      const s = new THREE.Sprite(sm);
      s.scale.setScalar(0.32);
      this.haloGlyphs.push(s);
      this.halo.add(s);
    }

    // floating candle crown
    this.candles = new THREE.Group();
    this.candles.position.set(0, 4.75, 0.1);
    const wax = mat({ color: 0xe9dfc9, roughness: 0.7 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const c = new THREE.Group();
      const h = 0.25 + (i % 3) * 0.08;
      const stick = mesh(new THREE.CylinderGeometry(0.06, 0.07, h, 8), wax, { pos: [0, h / 2, 0] });
      const flame = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(0xff9ee8).multiplyScalar(3), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
      );
      flame.position.y = h + 0.1;
      flame.scale.set(0.25, 0.4, 1);
      this.flames.push(flame);
      c.add(stick, flame);
      c.position.set(Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75);
      this.candles.add(c);
    }

    this.float.add(outer, under, ...trims, channel, ...glyphStrip, mantle, mantleTrim, collar, collarTrim, emblem, head, this.halo, this.candles);

    // ------------------------------------------------------------ hands ---
    for (let side = 0; side < 2; side++) {
      const s = side === 0 ? -1 : 1;
      const h = new THREE.Group();
      const palm = mesh(new THREE.BoxGeometry(0.62, 0.22, 0.7), bone, { pos: [0, 0, 0] });
      const sigil = mesh(new THREE.TorusGeometry(0.16, 0.025, 5, 20), runeGlow, { pos: [0, -0.12, 0], rot: [Math.PI / 2, 0, 0], shadow: false });
      const cuff = mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.3, 12), gold, { pos: [0, 0, -0.45], rot: [Math.PI / 2, 0, 0] });
      const sleeve = mesh(new THREE.ConeGeometry(0.55, 0.8, 14, 1, true), robe, { pos: [0, 0, -0.95], rot: [-Math.PI / 2, 0, 0] });
      const fingers: THREE.Group[] = [];
      for (let f = 0; f < 4; f++) {
        const fg = new THREE.Group();
        const seg1 = mesh(new THREE.CapsuleGeometry(0.065, 0.28, 4, 8), bone, { pos: [0, 0, 0.17], rot: [Math.PI / 2, 0, 0] });
        const seg2 = new THREE.Group();
        const tip = mesh(new THREE.CapsuleGeometry(0.055, 0.22, 4, 8), bone, { pos: [0, 0, 0.14], rot: [Math.PI / 2, 0, 0] });
        const ring = f === 1 ? mesh(new THREE.TorusGeometry(0.075, 0.02, 5, 10), gold, { pos: [0, 0, 0.12] }) : null;
        seg2.add(tip);
        seg2.position.z = 0.34;
        fg.add(seg1, seg2);
        if (ring) fg.add(ring);
        fg.position.set((f - 1.5) * 0.15, 0, 0.33);
        h.add(fg);
        fingers.push(fg);
      }
      const thumb = new THREE.Group();
      thumb.add(mesh(new THREE.CapsuleGeometry(0.07, 0.25, 4, 8), bone, { pos: [0, 0, 0.15], rot: [Math.PI / 2, 0, 0] }));
      thumb.position.set(-s * 0.32, 0, 0.05);
      thumb.rotation.y = -s * 0.9;
      h.add(palm, sigil, cuff, sleeve, thumb);
      fingers.push(thumb);
      this.fingerSets.push(fingers);
      h.position.copy(this.handGoals[side]);
      this.hands.push(h);
      this.root.add(h);
    }

    // ------------------------------------------------------------ tomes ---
    const tomeColors = [0x6b2335, 0x283e6b, 0x2f5a45, 0x5a2a7a, 0x7a5a2a, 0x2a4a6b];
    for (let i = 0; i < 6; i++) {
      const tome = new THREE.Group();
      const cover = mesh(new THREE.BoxGeometry(0.62, 0.16, 0.48), mat({ color: tomeColors[i], roughness: 0.6, rim: 0xff9ae8, rimStrength: 0.4 }));
      const pages = mesh(new THREE.BoxGeometry(0.56, 0.12, 0.5), mat({ color: 0xe8dcc0, roughness: 0.9 }), { pos: [0.03, 0, 0] });
      const sig = mesh(new THREE.OctahedronGeometry(0.06, 0), runeGlow, { pos: [0, 0.09, 0], scale: [1, 0.4, 1], shadow: false });
      tome.add(cover, pages, sig);
      this.tomes.push(tome);
      this.tomeActive.push(true);
      this.root.add(tome);
    }

    this.root.add(this.float);
  }

  /** Root-local orbit position of tome i (for firing projectiles from it). */
  tomeLocal(i: number, out: THREE.Vector3): THREE.Vector3 {
    const a = this.time * this.tomeOrbitSpeed + (i / this.tomes.length) * Math.PI * 2;
    return out.set(Math.cos(a) * this.tomeRadius, 1.9 + Math.sin(this.time * 2 + i) * 0.2, Math.sin(a) * this.tomeRadius);
  }

  update(dt: number, s: ArchivistAnim): void {
    this.time += dt;
    const t = this.time;
    this.float.position.y = 0.25 + Math.sin(t * 1.3) * 0.12 + s.rise * 0.9;
    this.float.rotation.x = -s.rise * 0.12 + s.hurt * 0.05;
    this.float.rotation.z = Math.sin(t * 0.7) * 0.02;
    this.halo.rotation.z += dt * (0.4 + s.phase * 0.5);
    for (let i = 0; i < this.haloGlyphs.length; i++) {
      const a = (i / this.haloGlyphs.length) * Math.PI * 2;
      this.haloGlyphs[i].position.set(Math.cos(a) * 1.05, Math.sin(a) * 1.05, 0.05);
    }
    this.candles.rotation.y += dt * 0.5;
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      const k = 1 + Math.sin(t * 13 + i * 2.3) * 0.15 + Math.sin(t * 29 + i) * 0.08;
      f.scale.set(0.25 * k, 0.42 * k, 1);
    }
    const intensity = 2.4 + s.phase * 1.2 + s.rise * 2 + Math.sin(t * 3) * 0.3;
    this.glowMats[0].color.set(CORRUPTION.glow).multiplyScalar(intensity);
    this.glowMats[1].color.set(CORRUPTION.glowHot).multiplyScalar(intensity * 1.2);
    this.thirdEye.scale.set(0.8 + s.rise * 0.5, 1.3 + s.rise * 0.8, 0.4);

    // hands glide to their goals; fingers curl with clench
    for (let i = 0; i < 2; i++) {
      const h = this.hands[i];
      const g = this.handGoals[i];
      const bob = Math.sin(t * 1.6 + i * 1.7) * 0.12;
      h.position.x = damp(h.position.x, g.x, 7, dt);
      h.position.y = damp(h.position.y, g.y + bob, 7, dt);
      h.position.z = damp(h.position.z, g.z, 7, dt);
      // palms face down; tilt toward the boss's front
      h.rotation.x = 0.35 + this.handClench[i] * 0.4;
      h.rotation.y = (i === 0 ? 1 : -1) * 0.25;
      const c = this.handClench[i];
      const fingers = this.fingerSets[i];
      for (let f = 0; f < fingers.length - 1; f++) {
        fingers[f].rotation.x = 0.25 + c * 1.1 + Math.sin(t * 2 + f) * 0.05;
        (fingers[f].children[1] as THREE.Object3D).rotation.x = 0.3 + c * 1.3;
      }
    }

    // tome orbit
    for (let i = 0; i < this.tomes.length; i++) {
      const tome = this.tomes[i];
      this.tomeLocal(i, tmp);
      tome.position.lerp(tmp, 1 - Math.exp(-8 * dt));
      tome.rotation.y = -(t * this.tomeOrbitSpeed + (i / this.tomes.length) * Math.PI * 2);
      tome.rotation.z = Math.sin(t * 2 + i) * 0.25;
      const target = this.tomeActive[i] ? 1 : 0.001;
      const sc = damp(tome.scale.x, target, 6, dt);
      tome.scale.setScalar(sc);
    }
  }
}
