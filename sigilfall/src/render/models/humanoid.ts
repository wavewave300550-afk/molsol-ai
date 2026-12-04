/**
 * Humanoid miniature builder: heroic tabletop proportions (~1:4.8 head ratio), oversized
 * hands, pauldrons and weapons for readable silhouettes. Faces +Z. Character's right = -X.
 */
import { G, RigBuilder, shadeHex } from './builder';
import type { HumanoidSpec } from './spec';
import { buildWeapon } from './weapons';

const BUILDS = {
  small: { h: 0.74, cw: 0.86, lw: 0.92, hs: 1.18 },
  slim: { h: 1.0, cw: 0.9, lw: 0.88, hs: 1.0 },
  normal: { h: 1.0, cw: 1.0, lw: 1.0, hs: 1.0 },
  broad: { h: 1.04, cw: 1.14, lw: 1.12, hs: 1.0 },
  hulk: { h: 1.08, cw: 1.34, lw: 1.32, hs: 0.95 },
};

export interface HumanoidResult {
  height: number;
  reachR: number;
}

export function buildHumanoid(rb: RigBuilder, s: HumanoidSpec): HumanoidResult {
  const B = BUILDS[s.build];
  const { h, cw, lw, hs } = B;
  const thigh = 0.42 * h, shin = 0.4 * h, footH = 0.12;
  const ghost = !!s.ghostly;
  const hipY = thigh + shin + footH + (ghost ? 0.18 : 0);
  const torsoH = 0.56 * h;
  const skin = s.skin;
  const T = s.torso;
  const trim = T.trim ?? shadeHex(T.color, 0.35);
  const bodyKind = ghost ? 'ghost' : 'body';

  // ------------------------------------------------------------------ skeleton
  rb.bone('body', 'root');
  rb.bone('hips', 'body', [0, hipY, 0]);
  rb.bone('torso', 'hips', [0, 0.04, 0]);
  rb.bone('head', 'torso', [0, torsoH + 0.02, 0.01]);
  const shX = 0.33 * cw + 0.03;
  rb.bone('armR', 'torso', [-shX, torsoH - 0.1, 0], [0.12, 0, -0.16]);
  rb.bone('foreR', 'armR', [0, -0.33 * h, 0], [-0.75, 0, 0]);
  rb.bone('handR', 'foreR', [0, -0.27 * h, 0]);
  rb.bone('armL', 'torso', [shX, torsoH - 0.1, 0], [0.12, 0, 0.16]);
  rb.bone('foreL', 'armL', [0, -0.33 * h, 0], [-0.75, 0, 0]);
  rb.bone('handL', 'foreL', [0, -0.27 * h, 0]);
  rb.bone('legR', 'hips', [-0.13 * cw, -0.03, 0], [0, 0, 0.04]);
  rb.bone('shinR', 'legR', [0, -thigh, 0]);
  rb.bone('legL', 'hips', [0.13 * cw, -0.03, 0], [0, 0, -0.04]);
  rb.bone('shinL', 'legL', [0, -thigh, 0]);
  rb.bone('weaponR', 'handR', [0, -0.07, 0.02], [Math.PI / 2, 0, 0]);
  rb.bone('weaponL', 'handL', [0, -0.07, 0.02], [Math.PI / 2, 0, 0]);

  // ------------------------------------------------------------------ legs
  if (ghost) {
    // spectral wisp instead of legs
    rb.add('hips', G.lathe([[0.001, -hipY + 0.12], [0.08, -hipY + 0.3], [0.2 * cw, -0.5], [0.27 * cw, -0.12], [0.24 * cw, 0.06]], 12), T.color, { kind: 'ghost' });
    rb.add('hips', G.cone(0.08, 0.35, 8), shadeHex(T.color, 0.3), { pos: [0.05, -hipY + 0.14, -0.05], rot: [Math.PI - 0.3, 0, 0.2], kind: 'ghost' });
  } else {
    for (const side of ['R', 'L'] as const) {
      const leg = `leg${side}`, sh = `shin${side}`;
      rb.add(leg, G.capsule(0.095 * lw, thigh * 0.55), s.legs.color, { pos: [0, -thigh / 2, 0] });
      rb.add(sh, G.capsule(0.08 * lw, shin * 0.5), s.legs.color, { pos: [0, -shin * 0.42, 0] });
      // boots: chunky miniature boots with a toe
      rb.add(sh, G.cyl(0.1 * lw, 0.09 * lw, shin * 0.45, 9), s.legs.boots, { pos: [0, -shin * 0.62, 0] });
      rb.add(sh, G.box(0.17 * lw, 0.13, 0.3 * lw, 0.35), s.legs.boots, { pos: [0, -shin - 0.03, 0.05] });
      rb.add(sh, G.cyl(0.115 * lw, 0.115 * lw, 0.05, 9), shadeHex(s.legs.boots, 0.15), { pos: [0, -shin * 0.4, 0] });
      if (T.style === 'plate') rb.add(sh, G.sphere(0.075 * lw, 8, 6), shadeHex(s.legs.boots, 0.1), { pos: [0, 0.02, 0.06], scl: [1, 1, 0.8] });
    }
  }

  // ------------------------------------------------------------------ pelvis, belt, skirt
  rb.add('hips', G.box(0.4 * cw, 0.2, 0.28 * cw, 0.35), s.legs.skirt ?? s.legs.color, { pos: [0, 0.0, 0], kind: bodyKind });
  if (s.belt !== undefined) {
    rb.add('hips', G.cyl(0.22 * cw, 0.225 * cw, 0.075, 12), s.belt, { pos: [0, 0.08, 0], scl: [1, 1, 0.72] });
    rb.add('hips', G.box(0.09, 0.08, 0.03, 0.2), shadeHex(trim, 0.1), { pos: [0, 0.08, 0.17 * cw] });
  }
  const skirt = s.legs.skirt;
  if (skirt !== undefined && !ghost && T.style !== 'robe') {
    rb.add('hips', G.lathe([[0.21 * cw, 0.04], [0.26 * cw, -0.15], [0.31 * cw, -thigh * 0.95]], 12), skirt, { scl: [1, 1, 0.78] });
    rb.add('hips', G.torus(0.31 * cw, 0.018, 4, 14), trim, { pos: [0, -thigh * 0.95, 0], rot: [Math.PI / 2, 0, 0], scl: [1, 0.78, 1] });
  }
  if (T.style === 'plate') {
    for (const x of [-0.13, 0.13]) rb.add('hips', G.box(0.16 * cw, 0.22, 0.04, 0.3), shadeHex(T.color, -0.05), { pos: [x * cw, -0.14, 0.15 * cw], rot: [-0.12, 0, 0] });
    rb.add('hips', G.box(0.13 * cw, 0.22, 0.04, 0.3), trim, { pos: [0, -0.14, 0.16 * cw], rot: [-0.12, 0, 0] });
  }

  // ------------------------------------------------------------------ torso
  const chestY = torsoH * 0.62;
  const chestCol = T.style === 'bare' ? skin : T.color;
  rb.add('torso', G.cyl(0.21 * cw, 0.19 * cw, torsoH * 0.42, 10), T.style === 'bare' ? skin : shadeHex(T.color, -0.08), { pos: [0, torsoH * 0.2, 0], scl: [1, 1, 0.75], kind: bodyKind });
  rb.add('torso', G.cyl(0.32 * cw, 0.22 * cw, torsoH * 0.55, 10), chestCol, { pos: [0, chestY, 0], scl: [1, 1, 0.66], kind: bodyKind });
  rb.add('torso', G.sphere(0.2 * cw, 10, 8), chestCol, { pos: [0, chestY + torsoH * 0.22, 0], scl: [1.45, 0.55, 1.05], kind: bodyKind });
  switch (T.style) {
    case 'plate':
      rb.add('torso', G.box(0.06, torsoH * 0.5, 0.04, 0.3), trim, { pos: [0, chestY, 0.2 * cw] });
      rb.add('torso', G.torus(0.13, 0.025, 5, 14), trim, { pos: [0, torsoH * 0.98, 0.0], rot: [Math.PI / 2, 0, 0], scl: [1.2, 1, 1] });
      rb.add('torso', G.box(0.42 * cw, 0.05, 0.3 * cw, 0.3), trim, { pos: [0, chestY - torsoH * 0.27, 0] });
      if (T.accent !== undefined) rb.add('torso', G.oct(0.06), T.accent, { pos: [0, chestY + 0.04, 0.215 * cw], scl: [1, 1.3, 0.5], kind: 'glow' });
      break;
    case 'robe':
      rb.add('hips', G.lathe([[0.22 * cw, 0.1], [0.28 * cw, -0.2], [0.36 * cw, -hipY * 0.7], [0.42 * cw, -hipY + 0.14]], 14), T.color, { scl: [1, 1, 0.85], kind: bodyKind });
      rb.add('hips', G.torus(0.42 * cw, 0.022, 4, 16), trim, { pos: [0, -hipY + 0.14, 0], rot: [Math.PI / 2, 0, 0], scl: [1, 0.85, 1] });
      rb.add('torso', G.box(0.07, torsoH * 0.75, 0.03, 0.3), trim, { pos: [0, chestY - 0.05, 0.205 * cw] });
      rb.add('hips', G.box(0.09, hipY * 0.75, 0.03, 0.3), T.accent ?? trim, { pos: [0, -hipY * 0.36, 0.25 * cw], rot: [-0.14, 0, 0] });
      break;
    case 'leather':
      rb.add('torso', G.box(0.06, torsoH * 0.9, 0.03, 0.3), shadeHex(trim, -0.2), { pos: [0.02, chestY, 0.19 * cw], rot: [0, 0, 0.62] });
      rb.add('torso', G.box(0.07, 0.07, 0.03, 0.2), trim, { pos: [0, chestY, 0.215 * cw] });
      rb.add('torso', G.torus(0.13, 0.03, 5, 12), trim, { pos: [0, torsoH * 0.97, 0], rot: [Math.PI / 2, 0, 0], scl: [1.2, 1, 1] });
      break;
    case 'coat':
      rb.add('torso', G.cyl(0.17, 0.15, 0.16, 10, true), T.color, { pos: [0, torsoH * 1.0, -0.02], scl: [1.15, 1, 1] });
      for (const x of [-0.06, 0.06]) rb.add('torso', G.box(0.025, torsoH * 0.82, 0.03, 0.2), trim, { pos: [x, chestY - 0.03, 0.2 * cw], kind: 'glow' });
      rb.add('torso', G.box(0.36 * cw, hipY * 0.5, 0.04, 0.3), T.color, { pos: [0, -hipY * 0.22, -0.17 * cw], rot: [0.12, 0, 0] });
      for (const x of [-0.16, 0.16]) rb.add('torso', G.box(0.13 * cw, hipY * 0.42, 0.035, 0.3), T.color, { pos: [x * cw, -hipY * 0.17, 0.12 * cw], rot: [-0.08, 0, x * 0.3] });
      if (T.accent !== undefined) rb.add('torso', G.box(0.36 * cw, 0.02, 0.035, 0), T.accent, { pos: [0, -hipY * 0.45, -0.19 * cw], rot: [0.12, 0, 0], kind: 'glow' });
      break;
    case 'bare':
      for (const x of [-0.1, 0.1]) rb.add('torso', G.sphere(0.12 * cw, 9, 7), skin, { pos: [x * cw, chestY + 0.06, 0.12 * cw], scl: [1.1, 0.75, 0.6] });
      for (let i = 0; i < 3; i++) for (const x of [-0.045, 0.045]) rb.add('torso', G.box(0.07, 0.06, 0.04, 0.4), shadeHex(skin, -0.05), { pos: [x * cw, torsoH * (0.16 + i * 0.11), 0.15 * cw] });
      rb.add('torso', G.box(0.07, torsoH * 1.05, 0.03, 0.3), trim, { pos: [0, chestY, 0.2 * cw], rot: [0, 0, 0.7] });
      break;
    case 'kimono':
      for (const sgn of [-1, 1]) rb.add('torso', G.box(0.06, torsoH * 0.46, 0.03, 0.2), trim, { pos: [sgn * 0.075, chestY + 0.1, 0.205 * cw], rot: [0, 0, sgn * 0.5] });
      rb.add('torso', G.cyl(0.24 * cw, 0.23 * cw, 0.14, 12), T.accent ?? trim, { pos: [0, torsoH * 0.12, 0], scl: [1, 1, 0.78] });
      rb.add('torso', G.box(0.12, 0.1, 0.04, 0.3), trim, { pos: [0, torsoH * 0.12, 0.19 * cw] });
      break;
    case 'rags':
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        rb.add('hips', G.cone(0.08, 0.2, 4), T.color, { pos: [Math.sin(ang) * 0.2 * cw, -0.12, Math.cos(ang) * 0.15 * cw], rot: [Math.PI, 0, 0] });
      }
      rb.add('torso', G.box(0.05, torsoH * 0.9, 0.03, 0.2), trim, { pos: [0, chestY, 0.19 * cw], rot: [0, 0, -0.6] });
      break;
  }

  // ------------------------------------------------------------------ arms & hands
  const sleeve = s.arms.color;
  const gauntlet = s.arms.gauntlet;
  const wideSleeves = T.style === 'kimono' || T.style === 'robe';
  for (const side of ['R', 'L'] as const) {
    const arm = `arm${side}`, fore = `fore${side}`, hand = `hand${side}`;
    rb.add(arm, G.capsule(0.08 * lw, 0.22 * h), sleeve, { pos: [0, -0.16 * h, 0], kind: bodyKind });
    rb.add(fore, G.capsule(0.07 * lw, 0.16 * h), gauntlet ?? sleeve, { pos: [0, -0.13 * h, 0], kind: bodyKind });
    if (gauntlet !== undefined) rb.add(fore, G.cyl(0.095 * lw, 0.075 * lw, 0.12, 9), shadeHex(gauntlet, 0.1), { pos: [0, -0.21 * h, 0] });
    if (wideSleeves) rb.add(arm, G.cyl(0.09 * lw, 0.17 * lw, 0.3 * h, 10, true), sleeve, { pos: [0, -0.3 * h, 0.0], rot: [-0.35, 0, 0], kind: bodyKind });
    // oversized miniature hands
    rb.add(hand, G.box(0.13 * lw, 0.14 * lw, 0.12 * lw, 0.45), gauntlet ?? (ghost ? shadeHex(skin, 0.1) : skin), { pos: [0, -0.04, 0.0], kind: ghost && gauntlet === undefined ? 'ghost' : 'body' });
    rb.add(hand, G.box(0.05 * lw, 0.07, 0.06, 0.4), gauntlet ?? skin, { pos: [side === 'R' ? 0.06 : -0.06, -0.02, 0.04] });
  }

  // ------------------------------------------------------------------ shoulders (pauldrons)
  if (s.shoulders) {
    const P = s.shoulders;
    const ptrim = P.trim ?? shadeHex(P.color, 0.3);
    for (const side of ['R', 'L'] as const) {
      const arm = `arm${side}`;
      const sx = side === 'R' ? -1 : 1;
      switch (P.style) {
        case 'plate':
        case 'spiked':
          rb.add(arm, G.hemi(0.17 * lw, 12), P.color, { pos: [sx * 0.03, 0.0, 0], scl: [1.15, 0.85, 1.05], rot: [0, 0, -sx * 0.35] });
          rb.add(arm, G.hemi(0.15 * lw, 12), shadeHex(P.color, -0.1), { pos: [sx * 0.07, -0.08, 0], scl: [1.1, 0.7, 1.0], rot: [0, 0, -sx * 0.6] });
          rb.add(arm, G.torus(0.165 * lw, 0.018, 4, 14), ptrim, { pos: [sx * 0.03, 0.0, 0], rot: [Math.PI / 2, -sx * 0.35, 0], scl: [1.15, 1.05, 1] });
          if (P.style === 'spiked') for (let i = 0; i < 3; i++) rb.add(arm, G.cone(0.04 * lw, 0.2 * lw, 6), ptrim, { pos: [sx * (0.05 + i * 0.03), 0.1, (i - 1) * 0.08], rot: [0, 0, -sx * (0.5 + i * 0.25)] });
          break;
        case 'round':
          rb.add(arm, G.hemi(0.14 * lw, 10), P.color, { pos: [sx * 0.03, 0, 0], scl: [1.1, 0.8, 1.0], rot: [0, 0, -sx * 0.4] });
          rb.add(arm, G.torus(0.135 * lw, 0.014, 4, 12), ptrim, { pos: [sx * 0.03, 0, 0], rot: [Math.PI / 2, -sx * 0.4, 0], scl: [1.1, 1.0, 1] });
          break;
        case 'fur':
          for (let i = 0; i < 4; i++) rb.add(arm, G.sphere(0.1 * lw, 8, 6), shadeHex(P.color, (i % 2) * 0.12), { pos: [sx * (0.02 + (i % 2) * 0.05), 0.02 - i * 0.02, (i - 1.5) * 0.06], scl: [1.2, 0.8, 1] });
          break;
        case 'feather':
          for (let i = 0; i < 5; i++) rb.add(arm, G.sphere(0.06, 7, 5), i % 2 ? P.color : shadeHex(P.color, -0.06), { pos: [sx * (0.05 + i * 0.012), -0.04 - i * 0.012, (i - 2) * 0.05], scl: [0.7, 2.4, 0.5], rot: [0, 0, -sx * (0.3 + i * 0.05)] });
          rb.add(arm, G.sphere(0.04, 8, 6), ptrim, { pos: [sx * 0.04, 0.05, 0.0] });
          break;
        case 'crystal':
          for (let i = 0; i < 3; i++) rb.add(arm, G.oct(0.07), P.color, { pos: [sx * (0.03 + i * 0.03), 0.08 - i * 0.03, (i - 1) * 0.07], scl: [0.7, 1.6, 0.7], rot: [0, 0, -sx * (0.3 + i * 0.3)], kind: 'glow' });
          break;
        case 'skull':
          rb.add(arm, G.sphere(0.1 * lw, 10, 8), P.color, { pos: [sx * 0.05, 0.05, 0], scl: [1, 0.9, 1.1] });
          for (const z of [-0.03, 0.03]) rb.add(arm, G.sphere(0.025, 6, 5), 0x111111, { pos: [sx * 0.13, 0.06, z + 0.02] });
          break;
      }
    }
  }

  // ------------------------------------------------------------------ head
  const head = 'head';
  const headR = 0.2 * hs;
  const hy = headR * 1.02;
  rb.add(head, G.cyl(0.065 * cw, 0.075 * cw, 0.1, 8), skin, { pos: [0, 0.02, 0], kind: bodyKind });
  const faceCol = s.face === 'none' ? 0x0b0a12 : skin;
  rb.add(head, G.sphere(headR, 14, 11), faceCol, { pos: [0, hy, 0], scl: [0.95, 1.04, 1.0], kind: s.face === 'skull' && ghost ? 'body' : bodyKind });
  rb.add(head, G.sphere(headR * 0.72, 10, 8), faceCol, { pos: [0, hy - headR * 0.42, headR * 0.16], scl: [1.0, 0.75, 0.95] });
  const eyeY = hy - headR * 0.02, eyeZ = headR * 0.86, eyeX = headR * 0.36;
  const eyeCol = s.eyes ?? 0x23202a;
  if (s.face === 'none') {
    for (const x of [-eyeX, eyeX]) rb.add(head, G.sphere(headR * 0.13, 8, 6), s.glow, { pos: [x, eyeY, eyeZ], scl: [1.3, 0.8, 0.5], kind: 'glow' });
  } else if (s.face === 'skull') {
    for (const x of [-eyeX, eyeX]) {
      rb.add(head, G.sphere(headR * 0.2, 8, 6), 0x15121a, { pos: [x, eyeY, eyeZ - 0.02], scl: [1, 1, 0.6] });
      rb.add(head, G.sphere(headR * 0.09, 8, 6), s.glow, { pos: [x, eyeY, eyeZ + 0.005], kind: 'glow' });
    }
    for (let i = -2; i <= 2; i++) rb.add(head, G.box(headR * 0.1, headR * 0.14, 0.02, 0.2), shadeHex(skin, 0.15), { pos: [i * headR * 0.12, hy - headR * 0.55, eyeZ - 0.01] });
    rb.add(head, G.cone(headR * 0.07, headR * 0.12, 3), 0x15121a, { pos: [0, hy - headR * 0.25, eyeZ], rot: [Math.PI, 0, 0] });
  } else {
    for (const x of [-eyeX, eyeX]) {
      if (s.eyeGlow) {
        rb.add(head, G.sphere(headR * 0.13, 8, 6), eyeCol, { pos: [x, eyeY, eyeZ], scl: [1.1, 1.1, 0.5], kind: 'glow' });
      } else {
        rb.add(head, G.sphere(headR * 0.14, 8, 6), 0xffffff, { pos: [x, eyeY, eyeZ - 0.01], scl: [1.0, 1.15, 0.45], shade: 0 });
        rb.add(head, G.sphere(headR * 0.1, 8, 6), eyeCol, { pos: [x * 0.98, eyeY - 0.004, eyeZ + 0.004], scl: [1, 1.3, 0.45], shade: 0 });
        rb.add(head, G.sphere(headR * 0.03, 6, 4), 0xffffff, { pos: [x + 0.012, eyeY + 0.016, eyeZ + 0.02], kind: 'glow' });
      }
      const browTilt = s.face === 'fierce' ? 0.5 : s.face === 'stern' ? 0.3 : s.face === 'gentle' ? -0.12 : 0.15;
      rb.add(head, G.box(headR * 0.42, headR * 0.08, 0.03, 0.3), s.hair?.color && s.hair.style !== 'none' ? s.hair.color : shadeHex(skin, -0.45), { pos: [x * 1.05, eyeY + headR * 0.24, eyeZ - 0.005], rot: [0, 0, x < 0 ? -browTilt : browTilt] });
    }
    rb.add(head, G.cone(headR * 0.1, headR * 0.25, 5), shadeHex(skin, -0.04), { pos: [0, hy - headR * 0.22, eyeZ + 0.02], rot: [Math.PI / 2, 0, 0] });
    rb.add(head, G.box(headR * 0.32, headR * 0.05, 0.02, 0.2), shadeHex(skin, -0.35), { pos: [0, hy - headR * 0.5, eyeZ - 0.01] });
  }
  // ears
  if (s.ears) {
    for (const sx of [-1, 1]) {
      switch (s.ears) {
        case 'elf': rb.add(head, G.cone(0.04, 0.2, 5), skin, { pos: [sx * headR * 0.95, hy + 0.02, 0], rot: [0, 0, -sx * 1.2] }); break;
        case 'wolf':
          rb.add(head, G.cone(0.07, 0.17, 4), s.hair?.color ?? skin, { pos: [sx * headR * 0.55, hy + headR * 0.95, -0.02], rot: [0, 0, -sx * 0.3] });
          rb.add(head, G.cone(0.04, 0.11, 4), 0xf0b0b0, { pos: [sx * headR * 0.55, hy + headR * 0.92, 0.015], rot: [0, 0, -sx * 0.3] });
          break;
        case 'bear': rb.add(head, G.sphere(0.06, 8, 6), s.hair?.color ?? skin, { pos: [sx * headR * 0.7, hy + headR * 0.85, -0.02], scl: [1, 1, 0.6] }); break;
        case 'goblin': rb.add(head, G.cone(0.07, 0.34, 5), skin, { pos: [sx * headR * 1.2, hy + 0.02, -0.02], rot: [0, 0, -sx * 1.75], scl: [1, 1, 0.5] }); break;
        case 'fin': rb.add(head, G.shape([[0, 0], [0.15, 0.1], [0.12, -0.08]], 0.02), shadeHex(skin, -0.1), { pos: [sx * headR * 0.9, hy, 0], rot: [0, sx > 0 ? 0 : Math.PI, 0] }); break;
      }
    }
  }
  if (s.snout === 'dragon') {
    rb.add(head, G.box(headR * 0.9, headR * 0.6, headR * 0.9, 0.35), skin, { pos: [0, hy - headR * 0.35, headR * 0.75] });
    for (const x of [-0.04, 0.04]) rb.add(head, G.sphere(0.018, 5, 4), 0x1a1010, { pos: [x, hy - headR * 0.2, headR * 1.2] });
  }
  if (s.beard) {
    const bc = s.beard.color;
    if (s.beard.style === 'full') {
      rb.add(head, G.sphere(headR * 0.75, 10, 8), bc, { pos: [0, hy - headR * 0.6, headR * 0.35], scl: [1.1, 1.0, 0.75] });
      rb.add(head, G.box(headR * 0.7, headR * 0.12, 0.05, 0.4), bc, { pos: [0, hy - headR * 0.38, eyeZ + 0.005] });
    } else if (s.beard.style === 'goatee') {
      rb.add(head, G.cone(headR * 0.22, headR * 0.6, 6), bc, { pos: [0, hy - headR * 0.85, headR * 0.7], rot: [Math.PI + 0.3, 0, 0] });
    } else {
      for (const x of [-0.05, 0.05]) rb.add(head, G.capsule(0.03, 0.2), bc, { pos: [x, hy - headR * 0.9, headR * 0.6] });
    }
  }

  // hair
  if (s.hair && s.hair.style !== 'none' && s.face !== 'none') buildHair(rb, s.hair.style, s.hair.color, headR, hy, !!s.helm && ['knight', 'hood', 'wizard', 'dragon', 'kabuto', 'tricorn'].includes(s.helm.style));
  // horns
  if (s.horns) buildHorns(rb, s.horns.style, s.horns.color, headR, hy);
  // helm
  if (s.helm) buildHelm(rb, s.helm.style, s.helm.color, s.helm.trim ?? shadeHex(s.helm.color, 0.3), headR, hy, s.glow);

  // ------------------------------------------------------------------ back: cape, wings, tail
  if (s.cape) {
    const C = s.cape;
    rb.bone('cape', 'torso', [0, torsoH * 0.95, -0.2 * cw], [0.12, 0, 0]);
    const len = C.long ? hipY + torsoH * 0.75 : hipY * 0.75 + torsoH * 0.6;
    const w0 = 0.46 * cw, w1 = 0.62 * cw;
    const pts: Array<[number, number]> = [[-w0 / 2, 0], [w0 / 2, 0], [w1 / 2, -len]];
    if (C.tattered) for (let i = 4; i >= 0; i--) pts.push([-w1 / 2 + (w1 * i) / 4, -len + (i % 2 ? 0.12 : 0)]);
    else pts.push([-w1 / 2, -len]);
    rb.add('cape', G.shape(pts, 0.03, 0.01), C.color, { pos: [0, 0, -0.025], shade: 0.15, kind: ghost ? 'ghost' : 'body' });
    rb.add('cape', G.shape(pts.map(([x, y]) => [x * 0.94, y * 0.98]), 0.012, 0), C.inner ?? shadeHex(C.color, -0.2), { pos: [0, -0.02, 0.008] });
    rb.add('cape', G.cyl(0.04, 0.04, w0 * 1.05, 8), C.inner ?? trim, { pos: [0, 0, 0], rot: [0, 0, Math.PI / 2] });
  }
  if (s.wings) buildWings(rb, s.wings.style, s.wings.color, s.wings.tip ?? shadeHex(s.wings.color, 0.3), torsoH, cw);
  if (s.tail) {
    const Tl = s.tail;
    rb.bone('tail', 'hips', [0, -0.02, -0.16 * cw], [0.5, 0, 0]);
    if (Tl.style === 'dragon') {
      rb.add('tail', G.taper([[0, 0, 0], [0, -0.2, -0.25], [0, -0.45, -0.45], [0, -0.62, -0.78]], 0.1 * lw, 0.015), Tl.color);
      for (let i = 0; i < 4; i++) rb.add('tail', G.cone(0.03, 0.08, 4), shadeHex(Tl.color, -0.25), { pos: [0, -0.08 - i * 0.14, -0.15 - i * 0.16], rot: [-0.8, 0, 0] });
    } else if (Tl.style === 'wolf' || Tl.style === 'lion') {
      rb.add('tail', G.sphere(0.12, 9, 7), Tl.color, { pos: [0, -0.2, -0.25], scl: [0.8, 0.8, 2.0], rot: [-0.6, 0, 0] });
      rb.add('tail', G.sphere(0.08, 8, 6), shadeHex(Tl.color, 0.15), { pos: [0, -0.4, -0.5], scl: [0.8, 0.8, 1.2], rot: [-0.6, 0, 0] });
    } else {
      for (let i = -1; i <= 1; i++) rb.add('tail', G.taper([[0, 0, 0], [i * 0.15, 0.0, -0.3], [i * 0.3, 0.25, -0.5], [i * 0.38, 0.55, -0.48]], 0.07, 0.01, 6), Tl.color, { kind: 'add' });
    }
  }

  // ------------------------------------------------------------------ extras
  for (const ex of s.extras ?? []) {
    switch (ex) {
      case 'scarf': {
        const sc = T.accent ?? 0xc0303a;
        rb.add('torso', G.torus(0.13 * cw, 0.05, 6, 14), sc, { pos: [0, torsoH * 0.97, 0.01], rot: [Math.PI / 2 - 0.15, 0, 0], scl: [1.2, 1, 1] });
        rb.bone('scarf', 'torso', [0.08, torsoH * 0.94, -0.12 * cw], [0.5, 0, 0.1]);
        rb.add('scarf', G.box(0.09, 0.55, 0.025, 0.3), sc, { pos: [0, -0.27, 0] });
        rb.add('scarf', G.box(0.08, 0.42, 0.025, 0.3), shadeHex(sc, -0.15), { pos: [0.09, -0.2, 0.02], rot: [0, 0, -0.25] });
        break;
      }
      case 'lavaCracks':
        for (let i = 0; i < 5; i++) rb.add('torso', G.box(0.02, 0.14, 0.02, 0), s.glow, { pos: [Math.sin(i * 2.1) * 0.15 * cw, torsoH * (0.25 + i * 0.12), 0.17 * cw], rot: [0, 0, Math.sin(i * 1.7)], kind: 'glow' });
        for (const arm of ['armR', 'armL']) rb.add(arm, G.box(0.02, 0.16, 0.02, 0), s.glow, { pos: [0, -0.15, 0.075 * lw], rot: [0, 0, 0.4], kind: 'glow' });
        break;
      case 'chains':
        for (let i = 0; i < 6; i++) rb.add('torso', G.torus(0.025, 0.008, 4, 8), 0x8a8a90, { pos: [-0.18 * cw + i * 0.07 * cw, chestY + 0.1 - i * 0.04, 0.2 * cw], rot: [0, i % 2 ? Math.PI / 2 : 0, 0] });
        break;
      case 'bones':
        for (let i = 0; i < 3; i++) rb.add('torso', G.torus(0.13 * cw, 0.012, 4, 12, Math.PI), 0xe8e0c8, { pos: [0, chestY - 0.05 + i * 0.07, 0.08 * cw], rot: [0, 0, 0], scl: [1.1, 0.5, 1] });
        break;
      case 'mask':
        rb.add(head, G.sphere(headR * 0.42, 8, 6), 0xf8f4ee, { pos: [headR * 0.82, hy + headR * 0.2, headR * 0.3], scl: [0.4, 1, 0.9], rot: [0, 0.9, 0] });
        rb.add(head, G.cone(0.03, 0.06, 4), 0xc0303a, { pos: [headR * 0.95, hy + headR * 0.55, headR * 0.25] });
        break;
      case 'quiver':
        rb.add('torso', G.cyl(0.07, 0.06, 0.48, 8), 0x6b4a2b, { pos: [0.08, torsoH * 0.55, -0.22 * cw], rot: [0.15, 0, -0.45] });
        for (let i = 0; i < 3; i++) rb.add('torso', G.cone(0.03, 0.1, 4), 0xf0f0f0, { pos: [0.18 + i * 0.03, torsoH * 0.95 + i * 0.02, -0.25 * cw], rot: [0.15, 0, -0.45] });
        break;
      case 'beads':
        for (let i = 0; i < 9; i++) {
          const a = -1.2 + (i / 8) * 2.4;
          rb.add('torso', G.sphere(0.03, 6, 5), i % 3 === 1 ? 0xe8e0c8 : s.glow, { pos: [Math.sin(a) * 0.2 * cw, torsoH * 0.88 - Math.cos(a) * 0.06, Math.cos(a) * 0.17 * cw], kind: i % 3 === 1 ? 'body' : 'glow' });
        }
        break;
      case 'gem':
        rb.add('torso', G.oct(0.07), s.glow, { pos: [0, chestY + 0.04, 0.22 * cw], scl: [1, 1.3, 0.6], kind: 'glow' });
        rb.add('torso', G.sphere(0.16, 8, 6), s.glow, { pos: [0, chestY + 0.04, 0.22 * cw], kind: 'add' });
        break;
      case 'satchel':
      case 'collar':
        rb.add('torso', G.box(0.16, 0.14, 0.08, 0.3), 0x6b4a2b, { pos: [0.2 * cw, 0.02, 0.1] });
        break;
    }
  }

  // orbiting rift shards
  if (s.shards !== undefined) {
    rb.bone('orbit', 'body', [0, hipY + torsoH * 0.6, 0]);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      rb.add('orbit', G.oct(0.06), s.shards, { pos: [Math.cos(a) * 0.62 * cw, Math.sin(i * 2.3) * 0.18, Math.sin(a) * 0.62 * cw], scl: [0.7, 1.5, 0.7], rot: [0.3, a, 0.2], kind: 'glow' });
    }
  }

  // weapons
  let reachR = 0.3;
  if (s.weaponR) reachR = buildWeapon(rb, 'weaponR', s.weaponR).reach;
  if (s.weaponL) {
    if (s.weaponL.type === 'shield') {
      rb.bone('shield', 'foreL', [0.11 * lw, -0.12 * h, 0.04], [0, Math.PI / 2 - 0.2, 0]);
      buildWeapon(rb, 'shield', s.weaponL);
    } else if (s.weaponL.type === 'bow') {
      buildWeapon(rb, 'weaponL', s.weaponL);
    } else buildWeapon(rb, 'weaponL', s.weaponL);
  }

  const height = hipY + torsoH + headR * 2.2 + (s.helm?.style === 'wizard' ? 0.35 : 0);
  return { height, reachR };
}

// ====================================================================== hair
function buildHair(rb: RigBuilder, style: string, c: number, r: number, hy: number, helmed: boolean): void {
  const h = 'head';
  const dark = shadeHex(c, -0.12);
  // skull cap
  if (helmed) {
    rb.add(h, G.shell(r * 1.06, 1.4, 0.62), c, { pos: [0, hy + r * 0.05, -r * 0.05] });
    return;
  }
  rb.add(h, G.sphere(r * 1.04, 14, 10), c, { pos: [0, hy + r * 0.24, -r * 0.3], scl: [1.02, 0.95, 1.05] });
  rb.add(h, G.shell(r * 1.07, 2.2, 0.55), c, { pos: [0, hy + r * 0.04, -r * 0.04] });
  // fringe
  for (let i = -2; i <= 2; i++) rb.add(h, G.cone(r * 0.22, r * 0.55, 5), i % 2 ? dark : c, { pos: [i * r * 0.26, hy + r * 0.58, r * 0.72], rot: [2.5, 0, i * 0.25] });
  switch (style) {
    case 'spiky':
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 1.6 - Math.PI * 0.8;
        rb.add(h, G.cone(r * 0.24, r * 0.9, 5), i % 2 ? c : dark, { pos: [Math.sin(a) * r * 0.75, hy + r * 0.55 + Math.cos(a) * 0.04, -Math.cos(a) * r * 0.55], rot: [-0.9 - Math.cos(a) * 0.4, 0, -Math.sin(a) * 0.9] });
      }
      break;
    case 'long':
      rb.add(h, G.box(r * 1.7, r * 2.6, r * 0.5, 0.45), c, { pos: [0, hy - r * 0.9, -r * 0.7], rot: [0.12, 0, 0] });
      for (const sx of [-1, 1]) rb.add(h, G.capsule(r * 0.2, r * 1.6), dark, { pos: [sx * r * 0.85, hy - r * 0.6, r * 0.25] });
      break;
    case 'ponytail':
    case 'topknot':
      rb.add(h, G.sphere(r * 0.32, 8, 6), c, { pos: [0, hy + r * 1.0, -r * 0.35] });
      rb.add(h, G.capsule(r * 0.16, r * 1.4), dark, { pos: [0, hy + r * 0.45, -r * 1.05], rot: [-0.5, 0, 0] });
      break;
    case 'mane':
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        rb.add(h, G.cone(r * 0.3, r * 0.75, 5), i % 2 ? c : dark, { pos: [Math.sin(a) * r * 0.85, hy + r * 0.3 + Math.cos(a) * r * 0.45, -r * 0.25 + Math.cos(a) * r * 0.1], rot: [-0.6, 0, -a] });
      }
      break;
    case 'wild':
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        rb.add(h, G.cone(r * 0.25, r * 0.7, 5), i % 2 ? c : dark, { pos: [Math.sin(a) * r * 0.7, hy + r * 0.45, -Math.abs(Math.cos(a)) * r * 0.6], rot: [-1.3, a * 0.2, -Math.sin(a) * 0.8] });
      }
      rb.add(h, G.box(r * 1.4, r * 1.2, r * 0.4, 0.45), c, { pos: [0, hy - r * 0.3, -r * 0.75] });
      break;
    case 'slick':
      rb.add(h, G.cone(r * 0.5, r * 1.1, 7), c, { pos: [0, hy + r * 0.35, -r * 0.9], rot: [-1.9, 0, 0] });
      break;
    case 'short':
      break;
  }
}

// ====================================================================== horns
function buildHorns(rb: RigBuilder, style: string, c: number, r: number, hy: number): void {
  for (const sx of [-1, 1]) {
    switch (style) {
      case 'dragon':
        rb.add('head', G.taper([[0, 0, 0], [sx * 0.08, 0.1, -0.12], [sx * 0.1, 0.16, -0.32], [sx * 0.08, 0.3, -0.48]], 0.055, 0.008), c, { pos: [sx * r * 0.55, hy + r * 0.6, -r * 0.1] });
        break;
      case 'demon':
        rb.add('head', G.taper([[0, 0, 0], [sx * 0.1, 0.12, 0.02], [sx * 0.12, 0.28, 0.08], [sx * 0.06, 0.42, 0.12]], 0.05, 0.006), c, { pos: [sx * r * 0.6, hy + r * 0.62, 0] });
        break;
      case 'ram':
        rb.add('head', G.taper([[0, 0, 0], [sx * 0.12, 0.08, -0.1], [sx * 0.2, -0.04, -0.12], [sx * 0.2, -0.16, 0.0], [sx * 0.12, -0.12, 0.1]], 0.065, 0.015), c, { pos: [sx * r * 0.65, hy + r * 0.5, -r * 0.1] });
        break;
      case 'antler':
        rb.add('head', G.taper([[0, 0, 0], [sx * 0.15, 0.2, -0.05], [sx * 0.3, 0.35, -0.05]], 0.03, 0.01), c, { pos: [sx * r * 0.5, hy + r * 0.7, 0] });
        break;
      case 'crystal':
        rb.add('head', G.oct(0.09), c, { pos: [sx * r * 0.6, hy + r * 0.85, -0.02], scl: [0.6, 2.0, 0.6], rot: [0, 0, -sx * 0.4], kind: 'glow' });
        break;
    }
  }
}

// ====================================================================== helms
function buildHelm(rb: RigBuilder, style: string, c: number, t: number, r: number, hy: number, glow: number): void {
  const h = 'head';
  switch (style) {
    case 'knight':
      rb.add(h, G.shell(r * 1.14, 1.5, 0.66), c, { pos: [0, hy + r * 0.1, -r * 0.03], scl: [1, 0.98, 1.05] });
      rb.add(h, G.torus(r * 1.08, r * 0.08, 5, 18), t, { pos: [0, hy + r * 0.15, -r * 0.03], rot: [Math.PI / 2 - 0.1, 0, 0] });
      rb.add(h, G.box(r * 0.16, r * 0.6, r * 0.2, 0.3), t, { pos: [0, hy + r * 0.05, r * 1.05] });
      for (let i = 0; i < 5; i++) rb.add(h, G.sphere(r * 0.2, 7, 5), i % 2 ? 0xd03a3a : 0xb02a2a, { pos: [0, hy + r * 1.15 + Math.sin(i * 0.6) * 0.03, r * 0.3 - i * r * 0.3], scl: [0.7, 1.4, 1] });
      break;
    case 'winged':
      rb.add(h, G.shell(r * 1.1, 1.2, 0.5), c, { pos: [0, hy + r * 0.12, -r * 0.05], scl: [1, 0.9, 1.05] });
      rb.add(h, G.torus(r * 1.05, r * 0.07, 5, 18), t, { pos: [0, hy + r * 0.2, -r * 0.03], rot: [Math.PI / 2 - 0.1, 0, 0] });
      for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) rb.add(h, G.sphere(r * 0.2, 7, 5), i === 0 ? t : 0xffffff, { pos: [sx * (r * 1.05 + i * 0.03), hy + r * 0.45 + i * 0.07, -r * 0.2 - i * 0.07], scl: [0.35, 1.8 - i * 0.3, 0.9], rot: [0.6, 0, -sx * (0.5 + i * 0.15)] });
      rb.add(h, G.oct(r * 0.14), glow, { pos: [0, hy + r * 0.38, r * 1.0], kind: 'glow' });
      break;
    case 'dragon':
      rb.add(h, G.shell(r * 1.13, 1.5, 0.64), c, { pos: [0, hy + r * 0.12, -r * 0.05], scl: [1, 0.95, 1.08] });
      rb.add(h, G.box(r * 1.5, r * 0.25, r * 0.5, 0.4), t, { pos: [0, hy + r * 0.3, r * 0.8], rot: [0.3, 0, 0] });
      for (let i = 0; i < 4; i++) rb.add(h, G.cone(r * 0.12, r * 0.5, 5), t, { pos: [0, hy + r * 1.05 - i * 0.06, r * 0.4 - i * r * 0.35], rot: [-0.7 - i * 0.2, 0, 0] });
      for (const sx of [-1, 1]) rb.add(h, G.taper([[0, 0, 0], [sx * 0.12, 0.08, -0.15], [sx * 0.16, 0.2, -0.35]], 0.045, 0.006), t, { pos: [sx * r * 0.75, hy + r * 0.5, -r * 0.1] });
      break;
    case 'hood':
      rb.add(h, G.shell(r * 1.25, 1.7, 0.78), c, { pos: [0, hy + r * 0.12, -r * 0.08], scl: [1.0, 1.05, 1.1] });
      rb.add(h, G.sphere(r * 1.12, 12, 9), shadeHex(c, -0.55), { pos: [0, hy + r * 0.08, -r * 0.22] });
      rb.add(h, G.cone(r * 0.8, r * 1.0, 8), c, { pos: [0, hy + r * 0.7, -r * 0.9], rot: [-2.1, 0, 0] });
      rb.add(h, G.torus(r * 0.95, r * 0.08, 5, 16), t, { pos: [0, hy + r * 0.0, r * 0.55], rot: [0.2, 0, 0], scl: [1, 1.15, 1] });
      rb.add('torso', G.lathe([[0.18, 0.62], [0.36, 0.45], [0.4, 0.35]], 12), c, { scl: [1, 1, 0.8] });
      break;
    case 'wizard':
      rb.add(h, G.cyl(r * 2.0, r * 2.05, r * 0.08, 18), c, { pos: [0, hy + r * 0.72, 0] });
      rb.add(h, G.taper([[0, 0, 0], [0, r * 1.2, -0.02], [0, r * 2.0, -0.1], [0, r * 2.5, -0.35]], r * 1.05, r * 0.08, 10), c, { pos: [0, hy + r * 0.72, 0] });
      rb.add(h, G.torus(r * 1.0, r * 0.1, 5, 16), t, { pos: [0, hy + r * 0.86, 0], rot: [Math.PI / 2, 0, 0] });
      for (let i = 0; i < 4; i++) rb.add(h, G.oct(r * 0.08), glow, { pos: [Math.sin(i * 1.6) * r * 0.6, hy + r * (1.2 + i * 0.35), Math.cos(i * 1.6) * r * 0.55], kind: 'glow' });
      break;
    case 'crown':
      rb.add(h, G.cyl(r * 0.95, r * 0.9, r * 0.3, 12, true), c, { pos: [0, hy + r * 0.8, 0] });
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        rb.add(h, G.cone(r * 0.12, r * (i % 2 ? 0.5 : 0.85), 4), i % 2 ? c : t, { pos: [Math.sin(a) * r * 0.92, hy + r * 1.1, Math.cos(a) * r * 0.92], kind: i % 2 ? 'body' : 'glow' });
      }
      break;
    case 'circlet':
      rb.add(h, G.torus(r * 1.02, r * 0.05, 4, 18), c, { pos: [0, hy + r * 0.4, 0], rot: [Math.PI / 2 - 0.15, 0, 0] });
      rb.add(h, G.oct(r * 0.13), t, { pos: [0, hy + r * 0.47, r * 1.0], kind: 'glow' });
      break;
    case 'kabuto':
      rb.add(h, G.shell(r * 1.12, 1.3, 0.5), c, { pos: [0, hy + r * 0.12, -r * 0.05], scl: [1, 0.95, 1.05] });
      rb.add(h, G.cyl(r * 1.3, r * 1.45, r * 0.25, 14, true), c, { pos: [0, hy - r * 0.05, -r * 0.1] });
      rb.add(h, G.shape([[-0.2, 0], [0, 0.05], [0.2, 0], [0.26, 0.24], [0, 0.08], [-0.26, 0.24]], 0.02), t, { pos: [0, hy + r * 0.75, r * 0.85], kind: 'glow' });
      break;
    case 'halo':
      rb.add(h, G.torus(r * 0.85, r * 0.07, 6, 24), c, { pos: [0, hy + r * 1.45, -r * 0.2], rot: [Math.PI / 2 - 0.35, 0, 0], kind: 'glow' });
      rb.add(h, G.torus(r * 0.85, r * 0.22, 6, 24), c, { pos: [0, hy + r * 1.45, -r * 0.2], rot: [Math.PI / 2 - 0.35, 0, 0], kind: 'add' });
      break;
    case 'bandana':
      rb.add(h, G.torus(r * 1.0, r * 0.12, 5, 16), c, { pos: [0, hy + r * 0.4, 0], rot: [Math.PI / 2 - 0.15, 0, 0] });
      rb.add(h, G.box(r * 0.25, r * 0.7, r * 0.06, 0.3), c, { pos: [r * 0.2, hy + r * 0.1, -r * 1.05], rot: [0.3, 0, 0.3] });
      break;
    case 'tricorn':
      rb.add(h, G.cyl(r * 1.0, r * 1.1, r * 0.55, 3), c, { pos: [0, hy + r * 0.85, 0], rot: [0, Math.PI, 0], scl: [1.6, 1, 1.6] });
      rb.add(h, G.torus(r * 1.2, r * 0.06, 4, 3), t, { pos: [0, hy + r * 0.62, 0], rot: [Math.PI / 2, 0, Math.PI / 2], scl: [1.45, 1.45, 1] });
      break;
  }
}

// ====================================================================== wings
function buildWings(rb: RigBuilder, style: string, c: number, tip: number, torsoH: number, cw: number): void {
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? 1 : -1;
    const bone = `wing${side}`;
    rb.bone(bone, 'torso', [sx * 0.12 * cw, torsoH * 0.78, -0.2 * cw], [0.25, sx * 0.5, sx * 0.15]);
    if (style === 'feather' || style === 'spirit') {
      const kind = style === 'spirit' ? 'add' : 'body';
      const spanX = 0.8, spanY = 0.66;
      rb.add(bone, G.taper([[0, 0, 0], [sx * spanX * 0.5, spanY * 0.8, -0.02], [sx * spanX, spanY, -0.04]], 0.07, 0.035), c, { kind });
      // primaries / secondaries: broad overlapping feathers fanning down from the arm
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        const ax = sx * spanX * t, ay = spanY * Math.min(1, t * 1.25) * (1 - 0.12 * t);
        const len = 0.5 + 0.38 * t;
        const ang = 0.1 + 0.7 * t;
        const dx = sx * Math.sin(ang), dy = -Math.cos(ang);
        rb.add(bone, G.sphere(0.1, 8, 6), t > 0.8 ? tip : shadeHex(c, -0.04 * (i % 2)), { pos: [ax + dx * len * 0.48, ay + dy * len * 0.48, -0.04 - t * 0.03], scl: [1.25, len * 5.0, 0.22], rot: [0, 0, sx * ang], kind });
      }
      // coverts
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        rb.add(bone, G.sphere(0.1, 8, 6), c, { pos: [sx * spanX * t * 0.9, spanY * t * 0.85 - 0.08, 0.01], scl: [1.3, 2.2, 0.3], rot: [0, 0, sx * (0.25 + t * 0.55)], kind });
      }
    } else if (style === 'bat' || style === 'dragon') {
      const span = style === 'dragon' ? 1.05 : 0.95;
      const mem: Array<[number, number]> = [[0, 0.05], [span * 0.45, 0.55], [span, 0.42], [span * 0.82, 0.05], [span * 0.72, -0.25], [span * 0.48, -0.12], [span * 0.3, -0.38], [span * 0.14, -0.12]];
      rb.add(bone, G.shape(mem.map(([x, y]) => [x * sx, y]), 0.02, 0), c, { shade: 0.1 });
      rb.add(bone, G.taper([[0, 0.05, 0], [sx * span * 0.45, 0.55, 0.01], [sx * span, 0.44, 0.01]], 0.04, 0.012), tip);
      for (const [x, y] of [[span * 0.72, -0.25], [span * 0.3, -0.38]]) rb.add(bone, G.taper([[sx * span * 0.45, 0.55, 0.01], [sx * x, y, 0.01]], 0.02, 0.008), tip);
    } else {
      for (let i = 0; i < 4; i++) rb.add(bone, G.oct(0.12), i % 2 ? c : tip, { pos: [sx * (0.2 + i * 0.16), 0.3 - i * 0.05, 0], scl: [0.5, 2.2 - i * 0.3, 0.3], rot: [0, 0, sx * (0.8 - i * 0.3)], kind: 'glow' });
    }
  }
}
