/**
 * Weapon & off-hand geometry. Built in weapon-local space: grip at the origin, the weapon
 * extends along +Y. The weapon bone is rotated so +Y points forward from the fist.
 */
import type { RigBuilder } from './builder';
import { G, shadeHex } from './builder';
import type { WeaponSpec } from './spec';

export interface WeaponInfo {
  /** distance from grip to the striking end (for VFX trails) */
  reach: number;
}

export function buildWeapon(rb: RigBuilder, bone: string, w: WeaponSpec): WeaponInfo {
  const c = w.color;
  const a = w.accent ?? 0x3a2a20;
  const gl = w.glow;
  const add = (g: THREE_BG, col: number, o: Parameters<RigBuilder['add']>[3] = {}) => rb.add(bone, g, col, o);
  const glow = (g: THREE_BG, col: number, o: Parameters<RigBuilder['add']>[3] = {}) => rb.add(bone, g, col, { ...o, kind: 'glow' });
  const aura = (g: THREE_BG, col: number, o: Parameters<RigBuilder['add']>[3] = {}) => rb.add(bone, g, col, { ...o, kind: 'add' });
  const grip = (len: number, col = a) => {
    add(G.cyl(0.028, 0.03, len, 7), col, { pos: [0, -len * 0.15, 0] });
    add(G.sphere(0.045, 8, 6), shadeHex(col, 0.2), { pos: [0, -len * 0.15 - len / 2 - 0.02, 0] });
  };

  switch (w.type) {
    case 'sword':
    case 'greatsword':
    case 'dagger': {
      const L = w.type === 'greatsword' ? 1.25 : w.type === 'dagger' ? 0.42 : 0.85;
      const W = w.type === 'greatsword' ? 0.085 : w.type === 'dagger' ? 0.045 : 0.06;
      grip(w.type === 'greatsword' ? 0.28 : 0.17);
      add(G.box(W * 4.6, 0.05, 0.08, 0.3), a === 0x111111 ? 0x777788 : shadeHex(a, 0.25), { pos: [0, 0.07, 0] });
      add(G.shape([[-W, 0], [W, 0], [W * 0.85, L * 0.86], [0, L], [-W * 0.85, L * 0.86]], 0.028, 0.008), c, { pos: [0, 0.09, 0], shade: 0.15 });
      if (gl) glow(G.box(W * 0.35, L * 0.75, 0.035, 0), gl, { pos: [0, 0.09 + L * 0.42, 0] });
      return { reach: L + 0.1 };
    }
    case 'katana': {
      grip(0.26);
      add(G.cyl(0.07, 0.07, 0.025, 10), a === 0x111111 ? 0x8a7040 : a, { pos: [0, 0.06, 0] });
      const pts: Array<[number, number]> = [[-0.026, 0], [0.022, 0], [0.035, 0.45], [0.06, 0.86], [0.03, 1.0], [0.018, 0.88], [-0.006, 0.45]];
      add(G.shape(pts, 0.02, 0.006), c, { pos: [0, 0.075, 0], shade: 0.1 });
      if (gl) aura(G.shape(pts.map(([x, y]) => [x * 1.8, y * 1.02]), 0.01, 0), gl, { pos: [0, 0.07, 0] });
      return { reach: 1.05 };
    }
    case 'cutlass': {
      grip(0.16);
      add(G.torus(0.08, 0.016, 5, 10, Math.PI), a, { pos: [0, 0.02, 0.0], rot: [0, Math.PI / 2, 0] });
      add(G.shape([[-0.05, 0], [0.04, 0], [0.09, 0.5], [0.06, 0.68], [-0.02, 0.55]], 0.024, 0.006), c, { pos: [0, 0.08, 0] });
      if (gl) aura(G.box(0.03, 0.5, 0.03, 0), gl, { pos: [0.02, 0.38, 0] });
      return { reach: 0.75 };
    }
    case 'riftblade': {
      grip(0.2, a);
      add(G.oct(0.07), gl ?? c, { pos: [0, 0.07, 0], scl: [1.6, 0.8, 1], kind: 'glow' });
      const pts: Array<[number, number]> = [[-0.07, 0], [0.06, 0], [0.09, 0.3], [0.05, 0.42], [0.08, 0.7], [0.02, 1.05], [-0.04, 0.78], [-0.08, 0.55], [-0.05, 0.4], [-0.09, 0.25]];
      add(G.shape(pts, 0.03, 0.01), c, { pos: [0, 0.1, 0], shade: 0.1 });
      if (gl) {
        aura(G.shape(pts.map(([x, y]) => [x * 1.35, y * 1.04 - 0.02]), 0.012, 0), gl, { pos: [0, 0.1, 0] });
        glow(G.box(0.022, 0.8, 0.04, 0), gl, { pos: [0, 0.48, 0] });
      }
      return { reach: 1.1 };
    }
    case 'axe': {
      const s = w.scale ?? 1;
      add(G.cyl(0.035, 0.045, 1.25, 7), a, { pos: [0, 0.25, 0] });
      add(G.sphere(0.06, 8, 6), shadeHex(c, -0.2), { pos: [0, -0.38, 0] });
      const bit: Array<[number, number]> = [[0, -0.12], [0.12, -0.2], [0.34, -0.3], [0.4, 0], [0.34, 0.3], [0.12, 0.2], [0, 0.12]];
      add(G.shape(bit, 0.05, 0.015), c, { pos: [0.03, 0.72, 0], scl: s, shade: 0.2 });
      add(G.shape(bit, 0.05, 0.015), c, { pos: [-0.03, 0.72, 0], rot: [0, Math.PI, 0], scl: s * 0.85, shade: 0.2 });
      add(G.cone(0.05, 0.22, 6), shadeHex(c, 0.15), { pos: [0, 0.98, 0] });
      add(G.cyl(0.06, 0.06, 0.12, 8), shadeHex(a, 0.3), { pos: [0, 0.72, 0] });
      if (gl) aura(G.shape([[0.38, -0.3], [0.44, 0], [0.38, 0.3], [0.33, 0.27], [0.37, 0], [0.33, -0.27]], 0.06, 0), gl, { pos: [0.03, 0.72, 0], scl: s });
      return { reach: 1.0 };
    }
    case 'hammer': {
      const s = w.scale ?? 1;
      add(G.cyl(0.035, 0.04, 1.1, 7), a, { pos: [0, 0.2, 0] });
      add(G.box(0.46, 0.28, 0.28, 0.2), c, { pos: [0, 0.78, 0], scl: s, shade: 0.3 });
      add(G.box(0.08, 0.32, 0.32, 0.2), shadeHex(a, 0.1), { pos: [0.15 * s, 0.78, 0], scl: [1, s, s] });
      add(G.box(0.08, 0.32, 0.32, 0.2), shadeHex(a, 0.1), { pos: [-0.15 * s, 0.78, 0], scl: [1, s, s] });
      if (gl) glow(G.box(0.12, 0.12, 0.3, 0.2), gl, { pos: [0, 0.78, 0], scl: s });
      add(G.cone(0.05, 0.16, 6), shadeHex(c, 0.1), { pos: [0, 0.98 * s, 0] });
      return { reach: 0.9 };
    }
    case 'club': {
      add(G.cyl(0.11, 0.045, 0.75, 8), a, { pos: [0, 0.3, 0] });
      for (let i = 0; i < 5; i++) add(G.cone(0.025, 0.08, 5), c, { pos: [Math.cos(i * 1.3) * 0.1, 0.45 + i * 0.05, Math.sin(i * 1.3) * 0.1], rot: [Math.sin(i * 1.3) * 1.4, 0, -Math.cos(i * 1.3) * 1.4] });
      return { reach: 0.7 };
    }
    case 'spear':
    case 'lance':
    case 'halberd': {
      const s = w.scale ?? 1;
      if (w.type === 'lance') {
        add(G.cyl(0.035, 0.035, 0.4, 7), a, { pos: [0, -0.1, 0] });
        add(G.cone(0.17, 0.16, 12), shadeHex(c, -0.1), { pos: [0, 0.16, 0], rot: [Math.PI, 0, 0] });
        add(G.cone(0.11, 1.45 * s, 12), c, { pos: [0, 0.24 + 0.72 * s, 0], shade: 0.25 });
        if (gl) aura(G.cone(0.035, 1.2 * s, 6), gl, { pos: [0, 0.3 + 0.6 * s, 0.06] });
        return { reach: 1.7 * s };
      }
      add(G.cyl(0.03, 0.035, 1.9 * s, 7), a, { pos: [0, 0.3, 0] });
      add(G.shape([[-0.07, 0], [0.07, 0], [0.04, 0.26], [0, 0.42], [-0.04, 0.26]], 0.03, 0.008), c, { pos: [0, 0.3 + 0.95 * s, 0] });
      add(G.cyl(0.045, 0.045, 0.08, 8), shadeHex(c, 0.2), { pos: [0, 0.3 + 0.93 * s, 0] });
      if (w.type === 'halberd') add(G.shape([[0, -0.12], [0.3, -0.18], [0.32, 0.1], [0, 0.1]], 0.03, 0.01), c, { pos: [0.02, 0.3 + 0.8 * s, 0] });
      if (gl) glow(G.box(0.02, 0.3, 0.04, 0), gl, { pos: [0, 0.3 + 1.1 * s, 0] });
      return { reach: 1.65 * s };
    }
    case 'staff': {
      add(G.cyl(0.03, 0.036, 1.6, 7), a === 0xffffff ? c : shadeHex(c, -0.05), { pos: [0, 0.25, 0] });
      add(G.cyl(0.045, 0.045, 0.08, 7), a, { pos: [0, 0.6, 0] });
      // topper: cradle of prongs around a glowing core
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2;
        add(G.taper([[0, 0, 0], [Math.cos(ang) * 0.1, 0.12, Math.sin(ang) * 0.1], [Math.cos(ang) * 0.06, 0.26, Math.sin(ang) * 0.06]], 0.025, 0.008, 5), a, { pos: [0, 1.04, 0] });
      }
      if (gl) {
        glow(G.ico(0.085, 1), gl, { pos: [0, 1.17, 0] });
        aura(G.sphere(0.17, 10, 8), gl, { pos: [0, 1.17, 0] });
        aura(G.torus(0.16, 0.012, 4, 20), gl, { pos: [0, 1.17, 0], rot: [Math.PI / 2, 0, 0] });
      }
      return { reach: 1.2 };
    }
    case 'scythe': {
      add(G.cyl(0.03, 0.036, 1.8, 7), a, { pos: [0, 0.3, 0] });
      add(G.cyl(0.05, 0.05, 0.1, 8), shadeHex(a, 0.2), { pos: [0, 1.16, 0] });
      const blade: Array<[number, number]> = [[0, -0.06], [0.25, -0.02], [0.55, -0.12], [0.8, -0.38], [0.62, -0.1], [0.3, 0.1], [0, 0.08]];
      add(G.shape(blade, 0.03, 0.01), c, { pos: [0.0, 1.16, 0], rot: [0, -Math.PI / 2, 0], scl: w.scale ?? 1, shade: 0.2 });
      if (gl) aura(G.shape([[0.55, -0.16], [0.86, -0.45], [0.62, -0.08], [0.3, 0.12], [0.26, 0.02], [0.55, -0.08]], 0.034, 0), gl, { pos: [0, 1.16, 0], rot: [0, -Math.PI / 2, 0], scl: w.scale ?? 1 });
      return { reach: 1.3 };
    }
    case 'bow': {
      add(G.torus(0.55, 0.03, 5, 18, 2.3), c, { pos: [0, 0, -0.42], rot: [0, Math.PI / 2, Math.PI / 2 - 1.15], shade: 0.2 });
      add(G.cyl(0.04, 0.04, 0.16, 7), a, { pos: [0, 0, 0], rot: [Math.PI / 2, 0, 0] });
      add(G.cyl(0.006, 0.006, 1.0, 3), 0xeeeeee, { pos: [0, -0.06, -0.33], rot: [Math.PI / 2, 0, 0], kind: 'glow' });
      if (gl) aura(G.sphere(0.06, 8, 6), gl, { pos: [0, 0.03, 0] });
      return { reach: 0.6 };
    }
    case 'shield': {
      const kite: Array<[number, number]> = [[-0.3, 0.32], [0.3, 0.32], [0.3, -0.05], [0, -0.48], [-0.3, -0.05]];
      add(G.shape(kite, 0.07, 0.03), c, { pos: [0, 0, 0], shade: 0.25 });
      add(G.shape(kite.map(([x, y]) => [x * 1.08, y * 1.06 + 0.01]), 0.05, 0.02), a, { pos: [0, 0, -0.02] });
      add(G.sphere(0.09, 10, 8), a, { pos: [0, 0.06, 0.05], scl: [1, 1, 0.6] });
      add(G.box(0.07, 0.5, 0.03, 0.3), a, { pos: [0, -0.04, 0.045] });
      add(G.box(0.46, 0.07, 0.03, 0.3), a, { pos: [0, 0.16, 0.045] });
      return { reach: 0.4 };
    }
    case 'tome': {
      add(G.box(0.3, 0.38, 0.1, 0.12), c, { pos: [0, 0, 0] });
      add(G.box(0.27, 0.35, 0.08, 0.05), 0xf2ead8, { pos: [0.02, 0, 0] });
      add(G.box(0.05, 0.4, 0.11, 0.2), a, { pos: [-0.14, 0, 0] });
      if (gl) glow(G.torus(0.07, 0.012, 4, 14), gl, { pos: [0, 0, 0.055] });
      return { reach: 0.3 };
    }
    case 'lantern': {
      add(G.torus(0.05, 0.012, 4, 10), c, { pos: [0, 0.05, 0] });
      add(G.cyl(0.07, 0.09, 0.05, 6), c, { pos: [0, -0.04, 0] });
      add(G.cyl(0.09, 0.07, 0.05, 6), c, { pos: [0, -0.3, 0] });
      for (let i = 0; i < 4; i++) add(G.cyl(0.01, 0.01, 0.24, 3), c, { pos: [Math.cos(i * 1.57) * 0.08, -0.17, Math.sin(i * 1.57) * 0.08] });
      glow(G.sphere(0.06, 8, 6), gl ?? 0xffe9a0, { pos: [0, -0.17, 0] });
      aura(G.sphere(0.15, 10, 8), gl ?? 0xffe9a0, { pos: [0, -0.17, 0] });
      return { reach: 0.3 };
    }
    case 'orb': {
      glow(G.ico(0.1, 1), c, { pos: [0, 0.12, 0.05] });
      aura(G.sphere(0.2, 10, 8), gl ?? c, { pos: [0, 0.12, 0.05] });
      aura(G.torus(0.2, 0.01, 4, 20), gl ?? c, { pos: [0, 0.12, 0.05], rot: [1.1, 0, 0.4] });
      return { reach: 0.3 };
    }
    case 'claws': {
      for (let i = -1; i <= 1; i++) add(G.cone(0.03, 0.32, 5), c, { pos: [i * 0.05, 0.2, 0], rot: [0.0, 0, -i * 0.12], scl: [1, 1, 0.5] });
      return { reach: 0.4 };
    }
    case 'talisman': {
      for (let i = 0; i < 4; i++) {
        const ang = -0.5 + i * 0.33;
        add(G.box(0.08, 0.27, 0.006, 0), c, { pos: [Math.sin(ang) * 0.14, 0.13 + Math.cos(ang) * 0.02, 0.0], rot: [0, 0, -ang], shade: 0 });
        rb.add(bone, G.box(0.03, 0.16, 0.008, 0), a, { pos: [Math.sin(ang) * 0.14, 0.13, 0.003], rot: [0, 0, -ang], shade: 0 });
      }
      if (gl) aura(G.sphere(0.18, 10, 8), gl, { pos: [0, 0.15, 0] });
      return { reach: 0.3 };
    }
    case 'none':
      return { reach: 0.2 };
  }
}

type THREE_BG = import('three').BufferGeometry;
