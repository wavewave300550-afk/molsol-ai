// Procedural models for the 8 adventurer classes, with elite and named-hero variants.
import * as THREE from 'three';
import type { AdvClass, AdvVariant } from '../../game/types';
import { HEROES } from '../../game/data';
import {
  RigModel, type Pose, stdMat, glowMat, rbox, box, sphere, ico, cyl, cone, torus, lathe, jitter,
  taperTube, mesh, pivot, cachedGeo,
} from './common';
import {
  M, makeBiped, walkBiped, attackBiped, skillBiped, type Biped, type AtkStyle, type SkillStyle,
  fillLimb, seg, knob, halo, crown, cape, capeFlow, keep, compact, castCurve, charge, glowNoShadow,
} from './unitparts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const PI = Math.PI;

interface Palette {
  main: number;   // primary cloth / tabard colour
  second: number; // secondary cloth
  trim: number;   // trim / accents (gold on elites)
  metal: number;  // armour metal
  leather: number;
  skin: number;
  hair: number;
  glow: number;   // weapon / magic glow
  capeC: number;
}

const BASE: Record<AdvClass, Palette> = {
  knight: { main: 0x2a4a9a, second: 0x1c2c5a, trim: 0x9aa4b4, metal: 0xaab2be, leather: 0x4a3426, skin: 0xe2b48c, hair: 0x5a3a22, glow: 0x9ad0ff, capeC: 0x2a4a9a },
  warrior: { main: 0x7a3a24, second: 0x4a3a2a, trim: 0x8a8a8a, metal: 0x8a9098, leather: 0x6a4426, skin: 0xd8a07a, hair: 0x8a4a1a, glow: 0xffb070, capeC: 0x7a3a24 },
  assassin: { main: 0x4a3272, second: 0x2a2238, trim: 0x8a6ac0, metal: 0x8a8a98, leather: 0x3a2a44, skin: 0xd8ac88, hair: 0x101010, glow: 0xc070ff, capeC: 0x2c1e40 },
  archer: { main: 0x3a6a32, second: 0x5a4a2a, trim: 0xb8a070, metal: 0x8a9098, leather: 0x6a4a2a, skin: 0xe8bc94, hair: 0xc89a4a, glow: 0xb0ff90, capeC: 0x2e5428 },
  mage: { main: 0x2a3a9a, second: 0x1a2260, trim: 0xd8b04a, metal: 0x8a9098, leather: 0x4a3426, skin: 0xe8c09a, hair: 0xd8d8d8, glow: 0x5ae0ff, capeC: 0x2a3a9a },
  priest: { main: 0xebe6d8, second: 0xc8c0aa, trim: 0xd8b04a, metal: 0xd8b04a, leather: 0x8a6a4a, skin: 0xe8c09a, hair: 0x8a6a4a, glow: 0xfff0a0, capeC: 0xebe6d8 },
  paladin: { main: 0xeeeae0, second: 0xb8bcc4, trim: 0xd8a840, metal: 0xc8ccd4, leather: 0x5a3a24, skin: 0xe2b48c, hair: 0xb88a4a, glow: 0xffe68a, capeC: 0xd8d0b8 },
  rogue: { main: 0x5a3a24, second: 0x3a2a1c, trim: 0x9a2a2a, metal: 0x9098a0, leather: 0x4a2e1c, skin: 0xe0b08a, hair: 0x2a1a10, glow: 0xffd070, capeC: 0x4a3020 },
};

/** Distinct colour scheme for each named hero (index into HEROES). */
const HERO_PAL: Partial<Palette>[] = [
  { main: 0x8a1a1a, second: 0x3a0e0e, trim: 0xd8a840, metal: 0x50565e, capeC: 0x9a1a1a, glow: 0xff8a5a },        // Brannoc (knight)
  { main: 0x5a2a9a, second: 0x2a1450, trim: 0xd8d8f0, metal: 0xc0c4d8, capeC: 0x3a1a6a, glow: 0xd090ff, hair: 0xf0e0ff }, // Seraphine (mage)
  { main: 0xf4f4ff, second: 0x9ad0ff, trim: 0xd8b04a, metal: 0xe8d090, capeC: 0x9ad0ff, glow: 0xb0e8ff, hair: 0xf0d8a0 }, // Elowen (priest)
  { main: 0x1a7a7a, second: 0x0e3a3a, trim: 0xd8e0e8, metal: 0xc0c8d0, capeC: 0x145a5a, glow: 0x7affe0, hair: 0xe0e0e0 }, // Lyra (archer)
  { main: 0xfff4d8, second: 0xd8a840, trim: 0xffd860, metal: 0xf0d890, capeC: 0xd8a840, glow: 0xfff0a0, hair: 0xf0d8a0 }, // Aldric (paladin)
  { main: 0x1a0a0e, second: 0x0a0608, trim: 0xc01a2a, metal: 0x3a3a44, capeC: 0x5a0a14, glow: 0xff2a4a, hair: 0xe8e8e8 }, // Vex (assassin)
  { main: 0x1a3a6a, second: 0x0e1e3a, trim: 0x9ad0ff, metal: 0x8aa0c0, capeC: 0x1a3a6a, glow: 0x7ad0ff, hair: 0x101820 }, // Kaelen (warrior)
  { main: 0xc8661a, second: 0x5a3a1c, trim: 0x3aa04a, metal: 0xb0b8c0, capeC: 0x9a4a10, glow: 0xffe070, hair: 0xd85a1a }, // Pip (rogue)
];

const ATK: Record<AdvClass, AtkStyle> = {
  knight: 'swing', warrior: 'chop2h', assassin: 'dual', archer: 'bow', mage: 'staff', priest: 'staff', paladin: 'swing', rogue: 'stab',
};
const SKILL: Record<AdvClass, SkillStyle | 'volley'> = {
  knight: 'shield', warrior: 'spin', assassin: 'lunge', archer: 'volley', mage: 'staffup', priest: 'heal', paladin: 'raise', rogue: 'throw',
};

function bladeGeo(len: number, w: number, t = 0.01): THREE.BufferGeometry {
  return cachedGeo(`ablade${len},${w},${t}`, () => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w * 0.4, len * 0.85); s.lineTo(0, len); s.lineTo(-w * 0.4, len * 0.85); s.lineTo(-w / 2, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelThickness: t * 0.5, bevelSize: t * 0.5, bevelSegments: 1 });
    g.translate(0, 0, -t / 2);
    return g;
  });
}

function bowGeo(len: number): THREE.BufferGeometry {
  return taperTube([V(0, -len / 2, 0), V(0, -len * 0.3, -len * 0.14), V(0, 0, -len * 0.18), V(0, len * 0.3, -len * 0.14), V(0, len / 2, 0)], 0.018, 0.009, 5, 12, `bow${len}`);
}

class AdventurerModel extends RigModel {
  private g: THREE.Group;
  private b: Biped;
  private capeP: THREE.Group | null = null;
  private glowM: THREE.Mesh[] = [];
  private string: THREE.Mesh | null = null;
  private atk: AtkStyle;
  private skill: SkillStyle | 'volley';

  constructor(private cls: AdvClass, private variant: AdvVariant, heroIndex = 0) {
    super();
    const pal: Palette = { ...BASE[cls] };
    if (variant === 'hero') Object.assign(pal, HERO_PAL[Math.max(0, Math.min(HERO_PAL.length - 1, heroIndex))]);
    if (variant === 'elite') pal.trim = 0xd8a840;
    this.atk = ATK[cls];
    this.skill = SKILL[cls];
    const elite = variant !== 'normal';
    const heroAccent = variant === 'hero';
    this.g = pivot(this.body);

    const main = M.cloth(pal.main);
    const second = M.cloth(pal.second);
    const trim = elite ? stdMat(pal.trim, { rough: 0.4, metal: 0.4, emissive: pal.trim, emissiveIntensity: heroAccent ? 0.35 : 0.18 }) : M.metal(pal.trim, 0.45, 0.6);
    const metal = M.metal(pal.metal, 0.38, 0.8);
    const leather = stdMat(pal.leather, { rough: 0.85 });
    const skin = M.skin(pal.skin);
    const hair = stdMat(pal.hair, { rough: 0.9 });
    const dark = stdMat(0x1a1410);
    const wood = stdMat(0x6a4626);
    const glowW = glowMat(pal.glow, heroAccent ? 0.95 : 0.85, heroAccent);

    const armored = cls === 'knight' || cls === 'paladin';
    const robed = cls === 'mage' || cls === 'priest';
    const b = this.b = makeBiped(this.g, { legU: 0.18, legL: 0.18, foot: 0.04, hipW: 0.12, torso: 0.27, shoulderW: armored ? 0.3 : 0.26, armU: 0.15, armL: 0.14, neck: 0.05 });

    // ---- legs ----
    for (const l of [b.legL, b.legR]) {
      if (armored) {
        fillLimb(l, 0.048, 0.04, 0.036, metal);
        mesh(sphere(0.035, 6, 5), trim, l.lower, [0, 0, 0.03]);
        mesh(rbox(0.075, 0.04, 0.12, 0.015), metal, l.end, [0, -0.02, 0.025]);
      } else {
        seg(l.upper, l.l1, 0.044, 0.036, robed ? second : cls === 'warrior' ? leather : second);
        knob(l.upper, 0.044, robed ? second : leather);
        seg(l.lower, l.l2, 0.04, 0.034, leather);
        knob(l.lower, 0.037, leather);
        mesh(rbox(0.065, 0.04, 0.11, 0.015), dark, l.end, [0, -0.02, 0.022]);
      }
    }
    // ---- hips / skirt ----
    mesh(torus(0.085, 0.016, 4, 10), leather, b.hips, [0, 0.02, 0], [PI / 2, 0, 0], [1, 0.8, 1]);
    mesh(rbox(0.03, 0.03, 0.012, 0.005), trim, b.hips, [0, 0.02, 0.07]);
    if (robed) {
      mesh(lathe([[0.075, 0.04], [0.1, -0.05], [0.14, -0.22], [0.16, -0.36]], 9, 'advrobe'), main, b.hips);
      mesh(torus(0.158, 0.012, 3, 12), trim, b.hips, [0, -0.355, 0], [PI / 2, 0, 0]);
    } else if (armored) {
      mesh(lathe([[0.09, 0.03], [0.11, -0.02], [0.13, -0.12]], 8, 'advfauld'), metal, b.hips);
      mesh(rbox(0.1, 0.17, 0.012, 0.004), main, b.hips, [0, -0.08, 0.1]);
    } else {
      mesh(lathe([[0.085, 0.03], [0.1, -0.02], [0.115, -0.1]], 8, 'advtunic'), cls === 'warrior' ? leather : main, b.hips);
    }
    // ---- torso ----
    const torsoG = lathe([[0.085, -0.0], [0.08, 0.06], [0.1, 0.16], [0.11, 0.22], [0.08, 0.28]], 9, 'advtorso');
    mesh(torsoG, cls === 'warrior' ? skin : main, b.torso, [0, 0.0, 0], undefined, [1.05, 1, 0.85]);
    if (armored) {
      mesh(rbox(0.25, 0.16, 0.17, 0.04), metal, b.chest, [0, 0.07, 0]);
      mesh(rbox(0.12, 0.22, 0.012, 0.004), main, b.chest, [0, 0.0, 0.088]);
      if (cls === 'paladin') {
        mesh(torus(0.035, 0.008, 4, 10), trim, b.chest, [0, 0.06, 0.098]);
        for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; mesh(cone(0.008, 0.025, 3), trim, b.chest, [Math.cos(a) * 0.05, 0.06 + Math.sin(a) * 0.05, 0.097], [0, 0, a - PI / 2]); }
      } else {
        mesh(box(0.012, 0.08, 0.006), trim, b.chest, [0, 0.06, 0.097]);
        mesh(box(0.06, 0.012, 0.006), trim, b.chest, [0, 0.08, 0.097]);
      }
    } else if (cls === 'warrior') {
      mesh(box(0.03, 0.3, 0.02), leather, b.chest, [0, 0.03, 0.065], [0, 0, 0.65]);
      mesh(cachedGeo('wfur', () => jitter(new THREE.TorusGeometry(0.13, 0.05, 5, 10), 0.03, 4)), stdMat(0x8a7a5e, { rough: 1 }), b.chest, [0, 0.17, -0.01], [PI / 2, 0, 0], [1, 0.8, 1]);
      for (let i = 0; i < 3; i++) for (const s of [1, -1]) mesh(rbox(0.04, 0.025, 0.02, 0.008), stdMat(0xc08a68), b.torso, [s * 0.025, 0.05 + i * 0.03, 0.08]);
    } else {
      mesh(rbox(0.2, 0.15, 0.15, 0.04), cls === 'priest' ? main : cls === 'rogue' ? leather : second, b.chest, [0, 0.07, 0]);
      if (cls === 'priest') for (const s of [1, -1]) mesh(box(0.025, 0.26, 0.01), trim, b.chest, [s * 0.035, 0.0, 0.08]);
      if (cls === 'rogue' || cls === 'archer') mesh(box(0.025, 0.28, 0.015), leather, b.chest, [0, 0.05, 0.075], [0, 0, -0.6]);
      if (cls === 'mage') mesh(rbox(0.06, 0.18, 0.01, 0.004), trim, b.chest, [0, 0.03, 0.078]);
    }
    // ---- arms ----
    for (const [l, s] of [[b.armL, 1], [b.armR, -1]] as [typeof b.armL, number][]) {
      if (armored) {
        mesh(sphere(0.07, 8, 6), metal, l.upper, [s * 0.015, 0.01, 0], undefined, [1.15, 0.85, 1.05]);
        mesh(torus(0.065, 0.01, 4, 10), trim, l.upper, [s * 0.015, -0.015, 0], [PI / 2, 0, 0]);
        fillLimb(l, 0.038, 0.034, 0.03, metal);
        mesh(rbox(0.05, 0.05, 0.055, 0.015), metal, l.end, [0, -0.015, 0.005]);
      } else {
        const sleeve = cls === 'warrior' ? skin : robed ? main : cls === 'rogue' ? skin : main;
        seg(l.upper, l.l1, 0.035, 0.03, sleeve);
        knob(l.upper, 0.036, sleeve);
        if (robed) {
          mesh(cyl(0.06, 0.035, l.l2 * 0.9, 7, true), main, l.lower, [0, -l.l2 * 0.48, 0]);
          mesh(torus(0.058, 0.008, 3, 10), trim, l.lower, [0, -l.l2 * 0.9, 0], [PI / 2, 0, 0]);
        } else {
          seg(l.lower, l.l2, 0.03, 0.03, cls === 'warrior' ? skin : leather);
          mesh(cyl(0.034, 0.032, 0.06, 6), leather, l.lower, [0, -0.1, 0]);
        }
        knob(l.lower, 0.03, cls === 'warrior' ? skin : leather);
        mesh(sphere(0.03, 6, 5), cls === 'assassin' ? dark : skin, l.end, [0, -0.01, 0]);
      }
    }
    // ---- head ----
    mesh(sphere(0.082, 10, 8), skin, b.head, [0, 0.07, 0.005]);
    for (const s of [1, -1]) mesh(sphere(0.011, 4, 3), dark, b.head, [s * 0.028, 0.08, 0.077]);
    mesh(sphere(0.012, 4, 3), skin, b.head, [0, 0.06, 0.085]);

    switch (cls) {
      case 'knight': {
        mesh(cyl(0.09, 0.09, 0.13, 10), metal, b.head, [0, 0.08, 0]);
        mesh(sphere(0.09, 10, 5, ), metal, b.head, [0, 0.14, 0], undefined, [1, 0.5, 1]);
        mesh(box(0.1, 0.012, 0.02), dark, b.head, [0, 0.085, 0.085]);
        mesh(box(0.01, 0.05, 0.02), dark, b.head, [0, 0.06, 0.088]);
        const plume = elite ? pal.trim : 0xc02a2a;
        mesh(taperTube([V(0, 0, 0.03), V(0, 0.08, -0.02), V(0, 0.07, -0.12), V(0, -0.02, -0.18)], 0.03, 0.01, 6, 8, 'plume'), M.cloth(variant === 'hero' ? pal.main : plume), b.head, [0, 0.17, 0]);
        // tower shield on the left forearm
        const sh = pivot(b.armL.lower, 0.045, -0.07, 0.04);
        sh.rotation.set(0, 0.25, 0);
        mesh(rbox(0.2, 0.3, 0.025, 0.02), metal, sh, [0, 0, 0.0]);
        mesh(rbox(0.17, 0.27, 0.02, 0.015), main, sh, [0, 0, 0.008]);
        mesh(box(0.025, 0.2, 0.01), trim, sh, [0, 0, 0.02]);
        mesh(box(0.13, 0.025, 0.01), trim, sh, [0, 0.04, 0.02]);
        this.sword(b, metal, trim, leather, 0.36, glowW, variant);
        break;
      }
      case 'warrior': {
        mesh(sphere(0.085, 9, 6), hair, b.head, [0, 0.1, -0.02], undefined, [1.02, 0.75, 1.02]);
        mesh(torus(0.083, 0.012, 4, 12), M.cloth(pal.main), b.head, [0, 0.1, 0], [PI / 2 + 0.15, 0, 0]);
        mesh(cone(0.06, 0.08, 6), hair, b.head, [0, 0.02, 0.06], [PI + 0.3, 0, 0]);
        // greatsword
        const w = pivot(b.armR.end, 0, -0.02, 0.01);
        w.rotation.x = 1.05;
        mesh(bladeGeo(0.5, 0.07, 0.012), metal, w, [0, 0.06, 0]);
        mesh(rbox(0.16, 0.025, 0.03, 0.01), trim, w, [0, 0.06, 0]);
        mesh(cyl(0.014, 0.014, 0.12, 6), leather, w, [0, 0.0, 0]);
        if (elite) this.glowM.push(keep(mesh(box(0.012, 0.4, 0.016), glowW, w, [0, 0.28, 0])));
        this.setMuzzle(b.armR.end, 0, -0.03, 0.05);
        break;
      }
      case 'assassin': {
        mesh(lathe([[0.0, 0.2], [0.06, 0.18], [0.1, 0.1], [0.1, 0.0], [0.09, -0.02]], 9, 'ahood'), main, b.head, [0, 0.0, -0.015], undefined, [1.05, 1, 1.1]);
        mesh(rbox(0.13, 0.06, 0.05, 0.02), second, b.head, [0, 0.04, 0.06]);
        mesh(cone(0.06, 0.16, 5), main, b.head, [0, 0.05, -0.1], [-1.9, 0, 0]);
        for (const [l, s] of [[b.armL, 1], [b.armR, -1]] as [typeof b.armL, number][]) {
          const d = pivot(l.end, 0, -0.02, 0.01);
          d.rotation.x = 1.25;
          mesh(bladeGeo(0.17, 0.035, 0.008), metal, d, [0, 0.03, 0]);
          this.glowM.push(keep(mesh(box(0.006, 0.12, 0.012), glowW, d, [0, 0.09, 0])));
          mesh(rbox(0.06, 0.014, 0.02, 0.005), trim, d, [0, 0.03, 0]);
          mesh(cyl(0.01, 0.01, 0.05, 5), dark, d, [0, 0.005, 0]);
          if (s < 0) this.setMuzzle(l.end, 0, -0.03, 0.06);
        }
        this.capeP = cape(b.chest, 0.15, -0.075, 0.22, 0.42, main, true, 5);
        break;
      }
      case 'archer': {
        mesh(lathe([[0.0, 0.2], [0.06, 0.18], [0.1, 0.1], [0.1, 0.0], [0.09, -0.02]], 9, 'ahood'), main, b.head, [0, 0.0, -0.015], undefined, [1.05, 1, 1.1]);
        mesh(sphere(0.05, 6, 5), hair, b.head, [0, 0.04, -0.06]);
        this.capeP = cape(b.chest, 0.15, -0.075, 0.24, 0.46, M.cloth(pal.capeC), true, 4);
        // quiver
        const qv = pivot(b.chest, 0.05, 0.08, -0.1);
        qv.rotation.set(0.15, 0, -0.35);
        mesh(cyl(0.035, 0.03, 0.22, 7), leather, qv);
        for (let i = 0; i < 4; i++) {
          mesh(cyl(0.004, 0.004, 0.1, 3), wood, qv, [-0.015 + i * 0.01, 0.15, (i % 2) * 0.01]);
          mesh(cone(0.012, 0.04, 3), M.cloth(0xe8e0d0), qv, [-0.015 + i * 0.01, 0.2, (i % 2) * 0.01]);
        }
        // longbow in the left hand
        const bw = pivot(b.armL.end, 0, -0.02, 0.0);
        bw.rotation.x = -PI / 2;
        mesh(bowGeo(0.5), variant === 'hero' ? metal : stdMat(0x8a5a30, { rough: 0.7 }), bw);
        mesh(cyl(0.014, 0.014, 0.06, 6), leather, bw);
        this.string = keep(mesh(cyl(0.002, 0.002, 0.5, 3), stdMat(0xe8e0d0), bw, [0, 0, 0.0]));
        if (elite) this.glowM.push(keep(mesh(sphere(0.02, 6, 5), glowW, bw, [0, 0, -0.09])));
        this.setMuzzle(bw, 0, 0, -0.05);
        break;
      }
      case 'mage': {
        mesh(sphere(0.07, 7, 5), hair, b.head, [0, 0.02, 0.05], undefined, [0.9, 1.1, 0.7]);
        mesh(cyl(0.15, 0.15, 0.012, 12), main, b.head, [0, 0.13, 0]);
        const hat = taperTube([V(0, 0, 0), V(0, 0.12, 0), V(0, 0.22, -0.03), V(0, 0.27, -0.1)], 0.09, 0.008, 9, 10, 'mhat');
        mesh(hat, main, b.head, [0, 0.13, 0]);
        mesh(torus(0.088, 0.012, 3, 12), trim, b.head, [0, 0.145, 0], [PI / 2, 0, 0]);
        // staff with crystal
        const st = pivot(b.armR.end, 0, -0.01, 0.01);
        st.rotation.x = 0.1;
        mesh(cyl(0.012, 0.014, 0.78, 6), wood, st, [0, 0.12, 0]);
        mesh(torus(0.035, 0.008, 4, 8), trim, st, [0, 0.5, 0], [PI / 2, 0, 0]);
        const cr = keep(mesh(ico(0.04, 0), glowMat(pal.glow), st, [0, 0.56, 0], undefined, [0.8, 1.4, 0.8]));
        this.glowM.push(cr);
        this.glowM.push(keep(mesh(sphere(0.06, 8, 6), glowMat(pal.glow, 0.25, true), st, [0, 0.56, 0])));
        this.setMuzzle(st, 0, 0.56, 0);
        break;
      }
      case 'priest': {
        // mitre
        mesh(rbox(0.1, 0.16, 0.06, 0.03), main, b.head, [0, 0.19, 0], undefined, [1, 1, 1]);
        mesh(cone(0.05, 0.06, 4), main, b.head, [0, 0.29, 0], [0, PI / 4, 0], [1, 1, 0.6]);
        mesh(box(0.012, 0.08, 0.01), trim, b.head, [0, 0.2, 0.032]);
        mesh(box(0.05, 0.012, 0.01), trim, b.head, [0, 0.21, 0.032]);
        mesh(sphere(0.06, 6, 5), hair, b.head, [0, 0.05, -0.05]);
        // holy staff
        const st = pivot(b.armR.end, 0, -0.01, 0.01);
        st.rotation.x = 0.1;
        mesh(cyl(0.011, 0.013, 0.75, 6), M.metal(pal.trim, 0.35, 0.85), st, [0, 0.12, 0]);
        mesh(torus(0.05, 0.01, 4, 12), M.metal(pal.trim, 0.35, 0.85), st, [0, 0.55, 0]);
        mesh(box(0.012, 0.1, 0.012), M.metal(pal.trim, 0.35, 0.85), st, [0, 0.55, 0]);
        const orb = keep(mesh(sphere(0.03, 8, 6), glowMat(pal.glow), st, [0, 0.55, 0]));
        this.glowM.push(orb);
        this.glowM.push(keep(mesh(sphere(0.065, 8, 6), glowMat(pal.glow, 0.22, true), st, [0, 0.55, 0])));
        // book on the hip
        mesh(rbox(0.07, 0.09, 0.025, 0.008), stdMat(0x6a2a1a), b.hips, [0.1, -0.02, 0.02], [0, 0.3, 0]);
        this.setMuzzle(st, 0, 0.55, 0);
        break;
      }
      case 'paladin': {
        mesh(sphere(0.09, 10, 7), metal, b.head, [0, 0.09, 0], undefined, [1, 0.95, 1.05]);
        mesh(box(0.11, 0.05, 0.03), dark, b.head, [0, 0.075, 0.075]);
        mesh(box(0.012, 0.07, 0.02), trim, b.head, [0, 0.13, 0.08]);
        for (const s of [1, -1]) mesh(cone(0.03, 0.12, 4), trim, b.head, [s * 0.08, 0.13, -0.02], [-0.4, 0, -s * 0.9], [0.4, 1, 1]);
        // round shield with sun emblem
        const sh = pivot(b.armL.lower, 0.045, -0.07, 0.03);
        sh.rotation.set(PI / 2, 0, 0.3);
        mesh(cyl(0.12, 0.12, 0.022, 12), metal, sh);
        mesh(cyl(0.105, 0.105, 0.024, 12), main, sh);
        mesh(torus(0.115, 0.01, 4, 14), trim, sh, [0, 0, 0], [PI / 2, 0, 0]);
        mesh(cyl(0.035, 0.035, 0.03, 10), trim, sh);
        for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; mesh(cone(0.012, 0.04, 3), trim, sh, [Math.cos(a) * 0.06, 0.014, Math.sin(a) * 0.06], [PI / 2, 0, -a + PI / 2]); }
        // war hammer
        const w = pivot(b.armR.end, 0, -0.02, 0.01);
        w.rotation.x = 1.1;
        mesh(cyl(0.012, 0.012, 0.36, 6), wood, w, [0, 0.12, 0]);
        mesh(rbox(0.13, 0.07, 0.07, 0.015), metal, w, [0, 0.3, 0]);
        mesh(rbox(0.14, 0.02, 0.075, 0.006), trim, w, [0, 0.3, 0]);
        this.glowM.push(keep(mesh(sphere(0.05, 7, 5), glowMat(pal.glow, elite ? 0.4 : 0.18, true), w, [0, 0.3, 0])));
        this.setMuzzle(b.armR.end, 0, -0.03, 0.05);
        break;
      }
      case 'rogue': {
        mesh(sphere(0.085, 9, 6), M.cloth(pal.trim), b.head, [0, 0.1, -0.01], undefined, [1.03, 0.7, 1.03]);
        mesh(cone(0.025, 0.08, 4), M.cloth(pal.trim), b.head, [0, 0.1, -0.1], [-1.9, 0, 0]);
        mesh(sphere(0.05, 6, 5), hair, b.head, [0, 0.03, -0.06]);
        // satchel + pouches
        mesh(rbox(0.08, 0.08, 0.04, 0.01), leather, b.hips, [-0.11, -0.04, 0.0], [0, -0.3, 0]);
        mesh(box(0.02, 0.32, 0.012), leather, b.chest, [0.0, 0.04, -0.075], [0, 0, 0.7]);
        for (const x of [0.05, 0.085]) mesh(rbox(0.035, 0.035, 0.025, 0.008), leather, b.hips, [x, 0.0, 0.065]);
        // short sword + lockpick
        const w = pivot(b.armR.end, 0, -0.02, 0.01);
        w.rotation.x = 1.2;
        mesh(bladeGeo(0.24, 0.04, 0.008), metal, w, [0, 0.03, 0]);
        mesh(rbox(0.07, 0.014, 0.02, 0.005), trim, w, [0, 0.03, 0]);
        mesh(cyl(0.01, 0.01, 0.06, 5), leather, w, [0, 0.0, 0]);
        const lp = pivot(b.armL.end, 0, -0.02, 0.01);
        lp.rotation.x = 1.3;
        mesh(cyl(0.004, 0.004, 0.08, 3), metal, lp, [0, 0.04, 0]);
        mesh(torus(0.012, 0.003, 3, 6), metal, lp, [0, 0.0, 0]);
        this.setMuzzle(b.armR.end, 0, -0.03, 0.05);
        break;
      }
    }

    // ---- variant extras ----
    if (elite) {
      for (const [l, s] of [[b.armL, 1], [b.armR, -1]] as [typeof b.armL, number][]) {
        mesh(sphere(0.075, 8, 6), trim, l.upper, [s * 0.02, 0.02, 0], undefined, [1.15, 0.6, 1.1]);
        if (heroAccent) mesh(cone(0.015, 0.07, 4), trim, l.upper, [s * 0.05, 0.06, 0], [0, 0, -s * 0.6]);
      }
      if (!this.capeP) this.capeP = cape(b.chest, 0.16, -0.08, 0.27, heroAccent ? 0.56 : 0.48, M.cloth(heroAccent ? pal.capeC : pal.main), false, 2);
    }
    if (heroAccent) {
      if (cls === 'priest' || cls === 'paladin') this.glowM.push(keep(halo(b.head, cls === 'priest' ? 0.33 : 0.24, 0.09, pal.glow)));
      else if (cls === 'mage') mesh(ico(0.025, 0), glowMat(pal.glow), b.head, [0, 0.38, -0.08]);
      else crown(b.head, cls === 'knight' ? 0.22 : 0.16, cls === 'knight' ? 0.095 : 0.087, trim, pal.glow, 5);
    }

    if (variant === 'elite') this.root.scale.setScalar(1.12);
    if (variant === 'hero') this.root.scale.setScalar(1.2);
    compact(this.g, `adv|${cls}|${variant}|${variant === 'hero' ? heroIndex : 0}`);
    const sc = this.root.scale.x;
    this.finalize(0.92 * sc, 0.22 * sc);
    glowNoShadow(this.root);
  }

  private sword(b: Biped, metal: THREE.Material, trim: THREE.Material, leather: THREE.Material, len: number, glowW: THREE.Material, v: AdvVariant): void {
    const w = pivot(b.armR.end, 0, -0.02, 0.01);
    w.rotation.x = 1.1;
    mesh(bladeGeo(len, 0.05, 0.01), metal, w, [0, 0.04, 0]);
    mesh(rbox(0.12, 0.02, 0.025, 0.008), trim, w, [0, 0.04, 0]);
    mesh(cyl(0.011, 0.011, 0.07, 5), leather, w, [0, 0.0, 0]);
    mesh(sphere(0.016, 5, 4), trim, w, [0, -0.04, 0]);
    if (v !== 'normal') this.glowM.push(keep(mesh(box(0.008, len * 0.8, 0.014), glowW, w, [0, 0.04 + len * 0.42, 0])));
    this.setMuzzle(b.armR.end, 0, -0.03, 0.05);
  }

  private setMuzzle(parent: THREE.Object3D, x: number, y: number, z: number): void {
    parent.add(this.muzzle);
    this.muzzle.position.set(x, y, z);
  }

  protected pose(p: Pose): void {
    const b = this.b;
    walkBiped(b, p, { stride: 0.6, arm: 0.5 });
    const shieldArm = this.cls === 'knight' || this.cls === 'paladin';
    if (p.act === 'attack') {
      attackBiped(b, this.atk, p.a);
    } else if (p.act === 'skill') {
      if (this.skill === 'volley') {
        attackBiped(b, 'bow', p.a);
        b.armL.upper.rotation.x = -2.2;
        b.armR.upper.rotation.x = -2.1;
        b.torso.rotation.x -= 0.25 * castCurve(p.a);
      } else skillBiped(b, this.skill, p.a, this.body);
    } else {
      // ready stances
      if (shieldArm) { b.armL.upper.rotation.x -= 0.55; b.armL.lower.rotation.x -= 0.5; }
      if (this.cls === 'archer') { b.armL.upper.rotation.x -= 0.2; }
      if (this.cls === 'assassin') { b.armL.upper.rotation.x -= 0.4; b.armR.upper.rotation.x -= 0.4; b.torso.rotation.x += 0.12; }
      if (this.cls === 'mage' || this.cls === 'priest') b.armR.upper.rotation.x -= 0.15;
    }
    if (this.string) {
      const draw = p.act === 'attack' || (p.act === 'skill' && this.skill === 'volley') ? (p.a < 0.5 ? p.a / 0.5 : Math.max(0, 1 - (p.a - 0.5) / 0.15)) : 0;
      this.string.position.z = draw * 0.12;
    }
    const gl = 1 + Math.sin(p.t * 4) * 0.08 + (p.act === 'skill' ? castCurve(p.a) * 0.8 : 0);
    for (const m of this.glowM) m.scale.setScalar(gl);
    if (this.capeP) capeFlow(this.capeP, p, 0.06);
    void charge;
  }
}

export function buildAdventurer(cls: AdvClass, variant: AdvVariant = 'normal', heroIndex = 0): RigModel {
  return new AdventurerModel(cls, variant, heroIndex);
}

export { HEROES };
