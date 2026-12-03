import * as THREE from 'three';
import type { GrimoireTheme } from '../content/types';
import { glow, mat, mesh } from './parts';
import { damp } from '../core/math';
import { glowTexture, glyphTexture, grimoireCoverTexture, pageTexture } from '../render/textures';

/**
 * The floating grimoire — the only weapon type in the game. Built from its
 * definition's theme colours, so every new grimoire gets a matching book.
 *
 * Local frame: the spine runs along +Y; when open the pages face +Z.
 */
export class GrimoireModel {
  readonly root = new THREE.Group();
  private tilt = new THREE.Group();
  private left = new THREE.Group();
  private right = new THREE.Group();
  private flippers: THREE.Group[] = [];
  private flipT: number[] = [];
  private glyphs: THREE.Sprite[] = [];
  private halo: THREE.Sprite;
  private pageGlowMats: THREE.MeshStandardMaterial[] = [];
  private runeMat: THREE.MeshBasicMaterial;
  private glowColor: THREE.Color;
  private openNow = 0.2;
  private powerNow = 0;
  private flare = 0;
  private time = Math.random() * 10;
  /** Target opening 0 (closed) .. 1 (flat). */
  open = 0.25;
  /** Target glow / magic intensity 0..1. */
  power = 0;

  constructor(theme: GrimoireTheme, scale = 1) {
    this.glowColor = new THREE.Color(theme.glow);
    const coverTex = grimoireCoverTexture(theme.cover, theme.trim, 3);
    const coverMat = mat({ color: 0xffffff, map: coverTex, roughness: 0.55, rim: theme.glow, rimStrength: 0.45 });
    const plainCover = mat({ color: theme.cover, roughness: 0.6, rim: theme.glow, rimStrength: 0.3 });
    const trimMat = mat({ color: theme.trim, roughness: 0.3, metalness: 0.75 });
    const pageTex = pageTexture();
    const pagesMat = mat({ color: theme.pages, map: pageTex, roughness: 0.9, emissive: theme.glow, emissiveIntensity: 0 });
    const pageEdgeMat = mat({ color: theme.pages, roughness: 0.95, emissive: theme.glow, emissiveIntensity: 0 });
    this.pageGlowMats.push(pagesMat, pageEdgeMat);
    this.runeMat = glow(theme.glowAlt, 2.5);

    const W = 0.42;
    const H = 0.56;
    const T = 0.035;
    // cover face order for BoxGeometry: +x, -x, +y, -y, +z, -z
    const buildHalf = (side: -1 | 1) => {
      const g = side === -1 ? this.left : this.right;
      const coverMats = [plainCover, plainCover, plainCover, plainCover, plainCover, coverMat];
      const cover = mesh(new THREE.BoxGeometry(W, H, T), coverMats, { pos: [(side * W) / 2, 0, -T / 2] });
      const block = mesh(new THREE.BoxGeometry(W - 0.03, H - 0.04, 0.05), [pageEdgeMat, pageEdgeMat, pageEdgeMat, pageEdgeMat, pagesMat, pageEdgeMat], {
        pos: [(side * (W - 0.03)) / 2, 0, 0.025],
      });
      g.add(cover, block);
      // metal corner caps
      for (const cy of [-1, 1]) {
        const cap = mesh(new THREE.BoxGeometry(0.07, 0.07, T + 0.012), trimMat, { pos: [side * (W - 0.03), (cy * (H - 0.03)) / 2, -T / 2] });
        g.add(cap);
      }
      if (side === 1) {
        // front medallion rune (on the outside of the right cover)
        const rune = mesh(new THREE.TorusGeometry(0.075, 0.012, 6, 20), this.runeMat, { pos: [W / 2, 0, -T - 0.004], shadow: false });
        const gem = mesh(new THREE.OctahedronGeometry(0.035, 0), this.runeMat, { pos: [W / 2, 0, -T - 0.01], shadow: false });
        const clasp = mesh(new THREE.BoxGeometry(0.06, 0.1, 0.05), trimMat, { pos: [W + 0.01, 0, -T / 2] });
        g.add(rune, gem, clasp);
      }
    };
    buildHalf(-1);
    buildHalf(1);

    const spine = mesh(new THREE.CylinderGeometry(0.03, 0.03, H + 0.01, 10), plainCover, { pos: [0, 0, -T / 2] });
    const spineBands = [-0.18, 0, 0.18].map((y) => mesh(new THREE.TorusGeometry(0.032, 0.01, 5, 12), trimMat, { pos: [0, y, -T / 2], rot: [Math.PI / 2, 0, 0] }));

    // loose pages that flip during casts
    const flipGeom = new THREE.PlaneGeometry(W - 0.04, H - 0.06);
    flipGeom.translate((W - 0.04) / 2, 0, 0);
    const flipMat = mat({ color: theme.pages, map: pageTex, roughness: 0.9, side: THREE.DoubleSide, emissive: theme.glow, emissiveIntensity: 0 });
    this.pageGlowMats.push(flipMat);
    for (let i = 0; i < 3; i++) {
      const f = new THREE.Group();
      const page = mesh(flipGeom, flipMat, { pos: [0, 0, 0.055], shadow: false });
      f.add(page);
      f.visible = false;
      this.flippers.push(f);
      this.flipT.push(1);
      this.tilt.add(f);
    }

    // orbiting glyphs
    for (let i = 0; i < 5; i++) {
      const sm = new THREE.SpriteMaterial({
        map: glyphTexture(100 + i),
        color: new THREE.Color(theme.glow).multiplyScalar(2.2),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0,
        fog: false,
      });
      const s = new THREE.Sprite(sm);
      s.scale.setScalar(0.18);
      this.glyphs.push(s);
      this.root.add(s);
    }
    this.halo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(theme.glow).multiplyScalar(1.2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.25, fog: false }),
    );
    this.halo.scale.setScalar(1.2);
    this.halo.position.z = 0.15;

    this.tilt.add(this.left, this.right, spine, ...spineBands, this.halo);
    this.root.add(this.tilt);
    this.root.scale.setScalar(scale);
  }

  /** Brief flare + page flip on spell release. */
  pulse(strength = 1, flips = 1): void {
    this.flare = Math.min(1.5, this.flare + strength);
    for (let i = 0; i < flips; i++) {
      const idx = this.flipT.findIndex((t) => t >= 1);
      if (idx >= 0) {
        this.flipT[idx] = -i * 0.08;
        this.flippers[idx].visible = true;
      }
    }
  }

  get glowColorValue(): THREE.Color {
    return this.glowColor;
  }

  update(dt: number): void {
    this.time += dt;
    const t = this.time;
    this.openNow = damp(this.openNow, this.open, 10, dt);
    this.powerNow = damp(this.powerNow, this.power, 8, dt);
    this.flare = Math.max(0, this.flare - dt * 4);
    const o = this.openNow;
    const halfAngle = (Math.PI / 2) * (1 - o);
    this.left.rotation.y = halfAngle;
    this.right.rotation.y = -halfAngle;

    // breathing open/close + float wobble
    this.tilt.rotation.z = Math.sin(t * 1.3) * 0.06;
    this.tilt.rotation.x = Math.sin(t * 0.9) * 0.05 - 0.15;
    this.tilt.position.y = Math.sin(t * 2.0) * 0.05;

    const glowAmt = this.powerNow * 0.9 + this.flare * 1.2;
    for (const m of this.pageGlowMats) m.emissiveIntensity = glowAmt * 1.6;
    this.runeMat.color.copy(this.glowColor).multiplyScalar(1.8 + glowAmt * 3 + Math.sin(t * 4) * 0.3);
    (this.halo.material as THREE.SpriteMaterial).opacity = 0.18 + glowAmt * 0.6;
    this.halo.scale.setScalar(1.0 + glowAmt * 0.8);

    // page flips travel from the right half to the left half
    for (let i = 0; i < this.flippers.length; i++) {
      if (this.flipT[i] >= 1) continue;
      this.flipT[i] += dt * 5.5;
      const k = Math.max(0, Math.min(1, this.flipT[i]));
      const f = this.flippers[i];
      f.rotation.y = this.flipAngle(k, halfAngle);
      if (this.flipT[i] >= 1) f.visible = false;
    }

    // glyph orbit (only visible when charged)
    const gv = Math.min(1, this.powerNow * 1.2 + this.flare * 0.6);
    for (let i = 0; i < this.glyphs.length; i++) {
      const g = this.glyphs[i];
      const a = t * 1.8 + (i / this.glyphs.length) * Math.PI * 2;
      const r = 0.55 + Math.sin(t * 3 + i) * 0.04;
      g.position.set(Math.cos(a) * r, Math.sin(a * 2 + i) * 0.12, Math.sin(a) * r);
      (g.material as THREE.SpriteMaterial).opacity = gv * (0.6 + 0.4 * Math.sin(t * 6 + i * 2));
      g.visible = gv > 0.02;
    }
  }

  /** Page rotation (about the spine) for flip progress k. */
  private flipAngle(k: number, halfAngle: number): number {
    // The page geometry extends along +X. Rotating by θ about Y points it at
    // angle -θ in the XZ plane, so sweeping θ from -h to h - π carries it from
    // the right half, through the front (+Z), onto the left half.
    const e = k * k * (3 - 2 * k);
    const from = -halfAngle;
    const to = halfAngle - Math.PI;
    return from + (to - from) * e;
  }

  dispose(): void {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mm = m.material;
      if (mm) (Array.isArray(mm) ? mm : [mm]).forEach((x) => x.dispose());
    });
  }
}
