/** Quadruped (wolves, drakes) and floater (wisps, void eyes) miniature builders. Face +Z. */
import { G, RigBuilder, shadeHex } from './builder';
import type { FloaterSpec, QuadrupedSpec } from './spec';

export function buildQuadruped(rb: RigBuilder, s: QuadrupedSpec): { height: number } {
  const drake = s.kind === 'drake';
  const legH = drake ? 0.5 : 0.56;
  const bodyY = legH + 0.22;
  rb.bone('body', 'root');
  rb.bone('torso', 'body', [0, bodyY, 0]);
  rb.bone('neck', 'torso', [0, 0.12, 0.42], [drake ? -0.5 : -0.25, 0, 0]);
  rb.bone('head', 'neck', [0, drake ? 0.38 : 0.2, 0.08], [drake ? 0.55 : 0.25, 0, 0]);
  rb.bone('jaw', 'head', [0, -0.06, 0.08]);
  const legs: Array<[string, number, number]> = [['legFR', -0.2, 0.32], ['legFL', 0.2, 0.32], ['legBR', -0.2, -0.34], ['legBL', 0.2, -0.34]];
  for (const [n, x, z] of legs) {
    rb.bone(n, 'torso', [x, -0.05, z]);
    rb.bone(n + '2', n, [0, -legH * 0.5, z > 0 ? 0.02 : -0.04]);
  }
  rb.bone('tail', 'torso', [0, 0.08, -0.5], [drake ? 0.3 : -0.5, 0, 0]);

  // body
  rb.add('torso', G.sphere(0.42, 14, 10), s.body, { scl: [0.82, 0.78, 1.35] });
  rb.add('torso', G.sphere(0.36, 12, 9), s.belly, { pos: [0, -0.12, 0.05], scl: [0.75, 0.6, 1.2] });
  rb.add('torso', G.sphere(0.34, 12, 9), s.body, { pos: [0, 0.06, 0.32], scl: [0.95, 0.95, 0.9] });
  // legs
  for (const [n, , z] of legs) {
    const front = z > 0;
    rb.add(n, G.capsule(front ? 0.11 : 0.12, legH * 0.35), s.body, { pos: [0, -legH * 0.2, 0], rot: [front ? 0.1 : -0.25, 0, 0] });
    rb.add(n + '2', G.capsule(0.075, legH * 0.3), s.body, { pos: [0, -legH * 0.2, 0], rot: [front ? -0.1 : 0.2, 0, 0] });
    rb.add(n + '2', G.box(0.17, 0.09, 0.22, 0.4), shadeHex(s.body, -0.25), { pos: [0, -legH * 0.45, 0.05] });
    for (const x of [-0.05, 0, 0.05]) rb.add(n + '2', G.cone(0.022, 0.08, 4), 0xf0ead8, { pos: [x, -legH * 0.46, 0.17], rot: [Math.PI / 2, 0, 0] });
  }
  // neck & head
  rb.add('neck', G.capsule(drake ? 0.13 : 0.2, drake ? 0.35 : 0.15), s.body, { pos: [0, drake ? 0.18 : 0.08, 0] });
  if (drake) {
    rb.add('head', G.box(0.3, 0.24, 0.36, 0.35), s.body, { pos: [0, 0.05, 0.08] });
    rb.add('head', G.box(0.22, 0.14, 0.28, 0.35), s.body, { pos: [0, 0.02, 0.3] });
    rb.add('jaw', G.box(0.2, 0.07, 0.3, 0.3), s.belly, { pos: [0, -0.04, 0.2] });
    for (let i = 0; i < 4; i++) rb.add('jaw', G.cone(0.015, 0.05, 3), 0xffffff, { pos: [(i - 1.5) * 0.04, 0.02, 0.32], rot: [0, 0, Math.PI] });
    for (const sx of [-1, 1]) {
      rb.add('head', G.taper([[0, 0, 0], [sx * 0.06, 0.1, -0.12], [sx * 0.08, 0.15, -0.32]], 0.05, 0.008), s.horns ?? 0xe8e0c8, { pos: [sx * 0.1, 0.14, -0.02] });
      rb.add('head', G.sphere(0.04, 8, 6), s.eyes, { pos: [sx * 0.12, 0.1, 0.2], kind: 'glow' });
    }
  } else {
    rb.add('head', G.sphere(0.22, 12, 9), s.body, { pos: [0, 0.05, 0.02], scl: [1, 0.9, 1.05] });
    rb.add('head', G.box(0.18, 0.15, 0.3, 0.4), s.body, { pos: [0, -0.02, 0.26] });
    rb.add('head', G.sphere(0.05, 6, 5), 0x18141a, { pos: [0, 0.03, 0.42] });
    rb.add('jaw', G.box(0.15, 0.06, 0.24, 0.35), s.belly, { pos: [0, -0.05, 0.2] });
    for (const sx of [-1, 1]) {
      rb.add('head', G.cone(0.08, 0.2, 4), s.body, { pos: [sx * 0.12, 0.26, -0.05], rot: [-0.2, 0, -sx * 0.25] });
      rb.add('head', G.sphere(0.04, 8, 6), s.eyes, { pos: [sx * 0.1, 0.1, 0.18], scl: [1.2, 0.8, 0.6], kind: 'glow' });
      rb.add('jaw', G.cone(0.02, 0.07, 3), 0xffffff, { pos: [sx * 0.05, 0.03, 0.3], rot: [0, 0, Math.PI] });
    }
    if (s.horns !== undefined) for (const sx of [-1, 1]) rb.add('head', G.taper([[0, 0, 0], [sx * 0.1, 0.08, -0.05], [sx * 0.15, 0.2, 0.05]], 0.04, 0.008), s.horns, { pos: [sx * 0.1, 0.18, 0.05] });
  }
  // back spines / mane
  for (let i = 0; i < 6; i++) {
    rb.add('torso', G.cone(drake ? 0.05 : 0.07, drake ? 0.18 : 0.26, 4), s.accent, { pos: [0, 0.3 - Math.abs(i - 1.5) * 0.02, 0.35 - i * 0.14], rot: [-0.5, 0, 0], kind: !drake && s.accent === s.glow ? 'glow' : 'body' });
  }
  if (!drake) for (let i = 0; i < 7; i++) {
    const a = (i / 6) * Math.PI - Math.PI / 2;
    rb.add('neck', G.cone(0.08, 0.26, 4), shadeHex(s.body, 0.15), { pos: [Math.sin(a) * 0.18, 0.12, -0.05 + Math.cos(a) * 0.05], rot: [-1.2, 0, -a * 0.8] });
  }
  if (s.armor !== undefined) {
    rb.add('torso', G.sphere(0.4, 12, 8, ), s.armor, { pos: [0, 0.12, 0.05], scl: [0.9, 0.5, 1.05] });
    rb.add('torso', G.torus(0.24, 0.03, 5, 14), s.glow, { pos: [0, 0.2, 0.3], rot: [0.4, 0, 0], kind: 'glow' });
  }
  // tail
  if (drake) {
    rb.add('tail', G.taper([[0, 0, 0], [0, -0.1, -0.35], [0, -0.2, -0.7], [0, -0.22, -1.05]], 0.15, 0.02), s.body);
    for (let i = 0; i < 4; i++) rb.add('tail', G.cone(0.035, 0.1, 4), s.accent, { pos: [0, 0.05 - i * 0.06, -0.2 - i * 0.22], rot: [-0.9, 0, 0] });
  } else {
    rb.add('tail', G.sphere(0.13, 9, 7), s.body, { pos: [0, 0, -0.25], scl: [0.8, 0.8, 2.2] });
    rb.add('tail', G.sphere(0.09, 8, 6), s.belly, { pos: [0, 0, -0.52], scl: [0.8, 0.8, 1.2] });
  }
  if (s.wings !== undefined) {
    for (const side of ['L', 'R'] as const) {
      const sx = side === 'L' ? 1 : -1;
      const b = `wing${side}`;
      rb.bone(b, 'torso', [sx * 0.2, 0.3, 0.1], [0.2, 0, sx * 0.3]);
      const span = 1.1;
      const mem: Array<[number, number]> = [[0, 0.1], [span * 0.5, 0.5], [span, 0.35], [span * 0.8, 0.0], [span * 0.65, -0.2], [span * 0.4, -0.05], [span * 0.2, -0.25]];
      rb.add(b, G.shape(mem.map(([x, y]) => [x * sx, y]), 0.025, 0), s.wings, { rot: [Math.PI / 2 - 0.3, 0, 0], shade: 0.1 });
      rb.add(b, G.taper([[0, 0, 0], [sx * span * 0.5, 0, -0.5], [sx * span, 0, -0.35]], 0.05, 0.015), shadeHex(s.body, -0.15), { rot: [0, 0, 0] });
    }
  }
  return { height: bodyY + 0.8 };
}

export function buildFloater(rb: RigBuilder, s: FloaterSpec): { height: number } {
  rb.bone('body', 'root');
  rb.bone('torso', 'body', [0, 1.15, 0]);
  rb.bone('head', 'torso', [0, 0, 0]);
  if (s.kind === 'eye') {
    rb.add('torso', G.sphere(0.42, 16, 12), s.body, { scl: [1, 0.95, 1] });
    rb.add('head', G.sphere(0.3, 14, 10), 0xf4f0f8, { pos: [0, 0.02, 0.2], scl: [1, 1, 0.75] });
    rb.add('head', G.sphere(0.16, 12, 9), s.accent, { pos: [0, 0.02, 0.38], scl: [1, 1, 0.4], kind: 'glow' });
    rb.add('head', G.sphere(0.07, 10, 8), 0x050308, { pos: [0, 0.02, 0.43], scl: [0.7, 1.4, 0.4] });
    rb.add('torso', G.torus(0.36, 0.06, 6, 18, Math.PI), shadeHex(s.body, 0.2), { pos: [0, 0.05, 0.1], rot: [0, 0, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const b = `tent${i}`;
      rb.bone(b, 'torso', [Math.cos(a) * 0.25, -0.25, Math.sin(a) * 0.25], [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3]);
      rb.add(b, G.taper([[0, 0, 0], [0, -0.25, 0.03], [0, -0.5, -0.02], [0, -0.7, 0.05]], 0.07, 0.01, 6), i % 2 ? s.body : shadeHex(s.body, 0.15));
      rb.add(b, G.sphere(0.03, 6, 5), s.glow, { pos: [0, -0.7, 0.05], kind: 'glow' });
    }
    for (let i = 0; i < 5; i++) rb.add('torso', G.oct(0.06), s.glow, { pos: [Math.cos(i * 1.25) * 0.55, Math.sin(i * 2.1) * 0.2 + 0.1, Math.sin(i * 1.25) * 0.55], scl: [0.6, 1.5, 0.6], kind: 'glow' });
    rb.add('torso', G.sphere(0.65, 12, 9), s.accent, { kind: 'add', scl: 0.9 });
  } else {
    // wisp: layered flame with a little face
    rb.add('torso', G.sphere(0.32, 14, 10), s.body, { kind: 'glow', scl: [1, 1.05, 1] });
    rb.add('torso', G.cone(0.3, 0.7, 12), s.body, { pos: [0, 0.4, -0.05], rot: [-0.25, 0, 0], kind: 'add' });
    rb.add('torso', G.sphere(0.55, 12, 9), s.glow, { kind: 'add', scl: [1, 1.2, 1] });
    rb.add('torso', G.cone(0.18, 0.5, 8), s.glow, { pos: [0.12, 0.55, -0.1], rot: [-0.4, 0, -0.5], kind: 'add' });
    for (const x of [-0.1, 0.1]) rb.add('head', G.sphere(0.055, 8, 6), s.accent, { pos: [x, 0.04, 0.28], scl: [0.8, 1.3, 0.5], kind: 'glow' });
    rb.add('head', G.torus(0.05, 0.015, 4, 8, Math.PI), s.accent, { pos: [0, -0.08, 0.29], rot: [0, 0, Math.PI], kind: 'glow' });
    for (let i = 0; i < 3; i++) {
      const b = `tent${i}`;
      rb.bone(b, 'torso', [(i - 1) * 0.15, -0.2, -0.05]);
      rb.add(b, G.taper([[0, 0, 0], [0.05, -0.25, -0.05], [-0.05, -0.45, 0]], 0.1, 0.01, 6), s.body, { kind: 'add' });
    }
  }
  return { height: 1.9 };
}
