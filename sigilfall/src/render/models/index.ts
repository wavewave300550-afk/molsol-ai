/**
 * createMiniature(): builds a complete tabletop miniature — rigged figure on a painted
 * plinth — from a ModelSpec.
 */
import * as THREE from 'three';
import { G, RigBuilder, type ModelMaterials } from './builder';
import { buildFloater, buildQuadruped } from './creatures';
import { buildHumanoid } from './humanoid';
import type { ModelSpec } from './spec';

export type RigKind = 'humanoid' | 'quadruped' | 'floater';

export interface MiniModel {
  /** outer group: place/rotate this in the world */
  group: THREE.Group;
  bones: Record<string, THREE.Object3D>;
  mats: ModelMaterials;
  baseMats: ModelMaterials;
  kind: RigKind;
  /** figure height in world units (after scale) */
  height: number;
  scale: number;
  baseRadius: number;
  /** attachment points for UI and VFX */
  anchors: { top: THREE.Object3D; chest: THREE.Object3D; weapon: THREE.Object3D | null };
  weaponReach: number;
  dispose(): void;
}

export interface MiniOptions {
  side: 'hero' | 'enemy';
  scale?: number;
  /** omit the plinth (e.g. cut-in close-ups) */
  noBase?: boolean;
}

export function createMiniature(spec: ModelSpec, opts: MiniOptions): MiniModel {
  const rb = new RigBuilder();
  let height = 2;
  let reach = 0.4;
  if (spec.rig === 'humanoid') {
    const r = buildHumanoid(rb, spec);
    height = r.height;
    reach = r.reachR;
  } else if (spec.rig === 'quadruped') height = buildQuadruped(rb, spec).height;
  else height = buildFloater(rb, spec).height;

  // anchors
  const top = new THREE.Object3D();
  const chest = new THREE.Object3D();
  rb.bones.root.add(top);
  top.position.set(0, height + 0.15, 0);
  (rb.bones.torso ?? rb.bones.body).add(chest);
  chest.position.set(0, spec.rig === 'humanoid' ? 0.3 : 0, 0);

  const mats = rb.finalize({ rim: spec.rig === 'humanoid' ? 0xfff1d6 : 0xffe0c0 });
  const scale = (spec.size ?? 1) * (opts.scale ?? 1);
  const group = new THREE.Group();
  const rig = rb.root;
  rig.scale.setScalar(scale);
  group.add(rig);

  // ---------------------------------------------------------------- plinth
  const baseR = (spec.rig === 'quadruped' ? 0.82 : 0.6) * Math.max(1, scale * 0.9);
  const bb = new RigBuilder();
  const hero = opts.side === 'hero';
  const rim = spec.baseRim ?? (hero ? 0xd9b45a : 0xa8423a);
  const stone = hero ? 0x2c2a33 : 0x2e2626;
  const top2 = hero ? 0x4f6a3a : 0x5a4a3a;
  if (!opts.noBase) {
    bb.add('root', G.cyl(baseR, baseR * 1.06, 0.13, 28), stone, { pos: [0, 0.065, 0], shade: 0.4 });
    bb.add('root', G.torus(baseR * 1.03, 0.022, 5, 32), rim, { pos: [0, 0.1, 0], rot: [Math.PI / 2, 0, 0] });
    bb.add('root', G.cyl(baseR * 0.98, baseR * 0.98, 0.02, 28), top2, { pos: [0, 0.135, 0], shade: 0 });
    // painted tufts & pebbles for the miniature look
    const rnd = mulberry(Math.floor(baseR * 1000) + (hero ? 1 : 2));
    for (let i = 0; i < 7; i++) {
      const a = rnd() * Math.PI * 2, d = baseR * (0.45 + rnd() * 0.45);
      if (i % 2) bb.add('root', G.ico(0.04 + rnd() * 0.03), 0x8a857a, { pos: [Math.cos(a) * d, 0.15, Math.sin(a) * d], scl: [1, 0.6, 1] });
      else for (let k = 0; k < 3; k++) bb.add('root', G.cone(0.018, 0.09 + rnd() * 0.05, 3), hero ? 0x8fb34a : 0x8a7a4a, { pos: [Math.cos(a) * d + (k - 1) * 0.025, 0.18, Math.sin(a) * d], rot: [(k - 1) * 0.3, 0, (k - 1) * 0.3] });
    }
  }
  const baseMats = bb.finalize({ rim: 0xffffff });
  bb.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = false;
      o.receiveShadow = true;
    }
  });
  group.add(bb.root);
  rig.position.y = opts.noBase ? 0 : 0.14;

  const anchorsWeapon = rb.bones.weaponR ?? null;
  return {
    group, bones: rb.bones, mats, baseMats, kind: spec.rig, height: height * scale + 0.14, scale, baseRadius: baseR,
    anchors: { top, chest, weapon: anchorsWeapon }, weaponReach: reach,
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      for (const m of Object.values(mats)) m.dispose();
      for (const m of Object.values(baseMats)) m.dispose();
    },
  };
}

function mulberry(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
