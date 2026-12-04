/**
 * createMiniature(): builds a complete painted tabletop miniature — a smooth-skinned,
 * sculpted figure with an expressive face decal — on a bevelled, rim-trimmed plinth.
 *
 * Draw calls per figure: skinned body (all opaque + emissive parts), optional ghost and
 * additive meshes, the face decal and the plinth.
 */
import * as THREE from 'three';
import { G, RigBuilder, mixHex, shadeHex, lockNoShadow, type ModelMaterials } from './builder';
import { buildFloater, buildQuadruped } from './creatures';
import type { Expression, FaceRig } from './face';
import { buildHumanoid, type SpringDef } from './humanoid';
import { sphere, tube, v3 } from './sculpt';
import type { ModelSpec } from './spec';

export type RigKind = 'humanoid' | 'quadruped' | 'floater';
export type { Expression } from './face';

/**
 * The spring bone object. It is a real THREE.Object3D whose toString() returns the bone's
 * name, so name-keyed consumers (`bones[spring.bone]`) resolve it too.
 */
export type SpringBone = THREE.Object3D & string;

/** A secondary-motion bone (hair lock, cape segment, scarf end, tail, ear...). */
export interface MiniSpring {
  /** the spring bone; its pivot is the attachment point */
  bone: SpringBone;
  stiffness: number;
  damping: number;
  weight: number;
}

export interface MiniModel {
  /** outer group: place/rotate this in the world */
  group: THREE.Group;
  bones: Record<string, THREE.Object3D>;
  mats: ModelMaterials;
  baseMats: ModelMaterials;
  kind: RigKind;
  /** figure height in world units (after scale, including the plinth) */
  height: number;
  scale: number;
  baseRadius: number;
  /** attachment points for UI and VFX */
  anchors: { top: THREE.Object3D; chest: THREE.Object3D; weapon: THREE.Object3D | null };
  weaponReach: number;
  /** spring bones for secondary motion (see MiniSpring) */
  springs: MiniSpring[];
  /** change the facial expression (no-op for figures without an anime face) */
  setExpression(e: Expression): void;
  /** per-frame cosmetics: blinking, pulsing runes, ghost shimmer. Allocation-free. */
  update(dt: number, t: number): void;
  dispose(): void;
}

export interface MiniOptions {
  side: 'hero' | 'enemy';
  scale?: number;
  /** omit the plinth (e.g. cut-in close-ups) */
  noBase?: boolean;
}

/** plinth top height (figure feet stand here) */
export const PLINTH_TOP = 0.14;

export function createMiniature(spec: ModelSpec, opts: MiniOptions): MiniModel {
  const rb = new RigBuilder();
  let height = 2;
  let reach = 0.4;
  let springDefs: SpringDef[] = [];
  let attach: ((u: ModelMaterials['body']['userData']['u']) => FaceRig | null) | null = null;
  if (spec.rig === 'humanoid') {
    const r = buildHumanoid(rb, spec);
    height = r.height;
    reach = r.reachR;
    springDefs = r.springs;
    attach = r.attach;
  } else if (spec.rig === 'quadruped') {
    const r = buildQuadruped(rb, spec);
    height = r.height;
    springDefs = r.springs;
  } else {
    const r = buildFloater(rb, spec);
    height = r.height;
    springDefs = r.springs;
  }

  // anchors (not bones: added after the skeleton is built)
  const top = new THREE.Object3D();
  const chest = new THREE.Object3D();
  const mats = rb.finalizeSkinned({ rim: spec.rig === 'humanoid' ? 0xfff1d6 : 0xffe0c0, ghostOpacity: 0.62 });
  rb.root.add(top);
  top.position.set(0, height + 0.15, 0);
  (rb.bones.torso ?? rb.bones.body).add(chest);
  chest.position.set(0, spec.rig === 'humanoid' ? 0.26 : 0, 0);
  const face = attach ? attach(mats.body.userData.u) : null;

  const scale = (spec.size ?? 1) * (opts.scale ?? 1);
  const group = new THREE.Group();
  const rig = rb.root;
  rig.scale.setScalar(scale);
  group.add(rig);

  // ---------------------------------------------------------------- plinth
  const hero = opts.side === 'hero';
  const baseR = (spec.rig === 'quadruped' ? 0.82 : 0.6) * Math.max(1, scale * 0.9);
  let baseMats: ModelMaterials;
  if (!opts.noBase) {
    const bb = buildPlinth(baseR, hero, spec.baseRim, spec.rig === 'floater');
    baseMats = bb.finalize({ rim: 0xfff1d6 });
    bb.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = false;
        o.receiveShadow = true;
      }
    });
    group.add(bb.root);
  } else {
    baseMats = new RigBuilder().finalize({});
  }
  rig.position.y = opts.noBase ? 0 : PLINTH_TOP;

  // ---------------------------------------------------------------- springs
  const springs: MiniSpring[] = [];
  for (const d of springDefs) {
    const b = rb.bones[d.bone];
    if (!b) continue;
    // name-keyed consumers (e.g. bones[spring.bone]) still resolve through the bone's name
    Object.defineProperty(b, 'toString', { value: () => d.bone, enumerable: false, configurable: true });
    springs.push({ bone: b as SpringBone, stiffness: d.stiffness, damping: d.damping, weight: d.weight });
  }

  // ---------------------------------------------------------------- per-frame cosmetics
  const uBody = mats.body.userData.u;
  const uGhost = mats.ghost.userData.u;
  const glow0 = uBody.uGlow.value;
  const addBoost = mats.add.color.r;
  const phase = Math.random() * 6.28;
  let lastT = -1;
  let lastExternal = -1e9;
  let ko = false;
  const tick = (dt: number, t: number) => {
    if (t === lastT) return;
    lastT = t;
    face?.update(dt);
    const pulse = 1 + 0.14 * Math.sin(t * 2.3 + phase) + 0.05 * Math.sin(t * 5.1 + phase * 2);
    const g = ko ? glow0 * 0.35 : glow0 * pulse;
    uBody.uGlow.value = g;
    uGhost.uGlow.value = g;
    uBody.uTime.value = t;
    uGhost.uTime.value = t;
    mats.add.color.setScalar(addBoost * (ko ? 0.3 : 0.85 + 0.15 * pulse));
  };
  // self-drive from the render loop when nobody calls update() (title / portraits / old callers)
  let clock = -1;
  const body = rig.children.find((o) => o.name === 'skin:body');
  if (body) {
    body.onBeforeRender = () => {
      const now = performance.now() / 1000;
      if (now - lastExternal < 0.3) return;
      const dt = clock < 0 ? 0 : Math.min(0.1, now - clock);
      clock = now;
      tick(dt, now);
    };
  }

  const anchorsWeapon = rb.bones.weaponR ?? null;
  return {
    group, bones: rb.bones, mats, baseMats, kind: spec.rig, height: height * scale + (opts.noBase ? 0 : PLINTH_TOP), scale, baseRadius: baseR,
    anchors: { top, chest, weapon: anchorsWeapon }, weaponReach: reach,
    springs,
    setExpression(e: Expression) {
      ko = e === 'ko';
      face?.setExpression(e);
    },
    update(dt: number, t: number) {
      lastExternal = performance.now() / 1000;
      tick(dt, t);
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      for (const m of Object.values(mats)) m.dispose();
      for (const m of Object.values(baseMats)) m.dispose();
      face?.dispose();
    },
  };
}

// ====================================================================== plinth
function buildPlinth(R: number, hero: boolean, rimOverride: number | undefined, floater: boolean): RigBuilder {
  const bb = new RigBuilder();
  const rim = rimOverride ?? (hero ? 0xd9b45a : 0xb0363a);
  const stone = hero ? 0x2a2733 : 0x2a2224;
  const H = PLINTH_TOP;
  // bevelled lacquered body
  const prof: Array<[number, number]> = [
    [0.0, 0.0], [R * 1.045, 0.0], [R * 1.075, 0.012], [R * 1.075, 0.032], [R * 1.045, 0.044],
    [R * 1.0, 0.052], [R * 0.985, H - 0.026], [R * 1.012, H - 0.018], [R * 1.012, H - 0.008], [R * 0.992, H - 0.001], [0.0, H - 0.001],
  ];
  const lathe = G.lathe(prof, 56);
  bb.add('root', lathe, null, {
    mat: 'lacquer', shade: 0.25, grad: 0.35,
    paint: (p) => (p.y < 0.05 ? shadeHex(stone, -0.15) : p.y > H - 0.03 ? shadeHex(stone, 0.12) : stone),
  });
  // metallic trims: base band and top lip
  bb.add('root', G.torus(R * 1.078, 0.011, 6, 64), rim, { pos: [0, 0.022, 0], rot: [Math.PI / 2, 0, 0], mat: 'gold', shade: 0 });
  bb.add('root', G.torus(R * 1.014, 0.0065, 5, 64), rim, { pos: [0, H - 0.013, 0], rot: [Math.PI / 2, 0, 0], mat: 'gold', shade: 0 });
  // engraved filigree studs around the side
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    bb.add('root', G.oct(0.014), mixHex(rim, 0xffffff, 0.2), { pos: [Math.cos(a) * R * 0.99, H * 0.55, Math.sin(a) * R * 0.99], rot: [0, -a, 0], scl: [0.5, 1.2, 1], mat: 'gold', shade: 0 });
  }
  // sculpted top: mossy turf for heroes, cracked ash-stone for enemies
  const rnd = mulberry(Math.floor(R * 1000) + (hero ? 1 : 2));
  const topCol = hero ? 0x4c6a34 : 0x4a4038;
  const bump = (x: number, z: number) => 0.006 * Math.sin(x * 23 + 1.3) * Math.sin(z * 19 + 0.4) + 0.004 * Math.sin(x * 51) * Math.sin(z * 47);
  const disc = sphere(40, 6, (d, o) => {
    const th = Math.acos(Math.max(-1, Math.min(1, d.y)));
    const r = Math.min(1, th / (Math.PI * 0.5)) * R * 0.985;
    const phi = Math.atan2(d.x, d.z);
    const x = Math.sin(phi) * r, z = Math.cos(phi) * r;
    o.set(x, H + 0.002 + (r < R * 0.95 ? bump(x, z) : 0) * Math.min(1, (R * 0.98 - r) / 0.05), z);
  }, {
    thetaEnd: () => Math.PI * 0.5,
    paint: (_d, p) => {
      const n = Math.sin(p.x * 31 + p.z * 7) * Math.sin(p.z * 29 - p.x * 5);
      if (hero) return n > 0.55 ? 0x6b8a40 : n < -0.6 ? 0x3a5228 : topCol;
      // flagstone cracks
      const cx = Math.abs(Math.sin(p.x * 9 + Math.sin(p.z * 5))), cz = Math.abs(Math.sin(p.z * 8 + Math.sin(p.x * 4)));
      if (cx < 0.07 || cz < 0.07) return 0x1e1816;
      return n > 0.5 ? 0x5a5048 : topCol;
    },
  });
  bb.add('root', disc, null, { mat: hero ? 'fur' : 'stone', shade: 0.1 });
  if (hero) {
    // grass tufts, pebbles and tiny flowers
    for (let i = 0; i < 9; i++) {
      const a = rnd() * Math.PI * 2, d = R * (0.5 + rnd() * 0.4);
      const cx = Math.cos(a) * d, cz = Math.sin(a) * d;
      for (let k = 0; k < 4; k++) {
        const ba = rnd() * Math.PI * 2;
        const h = 0.05 + rnd() * 0.05;
        const p0 = v3(cx + Math.cos(ba) * 0.012, H, cz + Math.sin(ba) * 0.012);
        bb.add('root', tube([p0, p0.clone().add(v3(Math.cos(ba) * h * 0.25, h * 0.6, Math.sin(ba) * h * 0.25)), p0.clone().add(v3(Math.cos(ba) * h * 0.55, h, Math.sin(ba) * h * 0.55))], { r: (t) => 0.006 * (1 - t) + 0.0008, radial: 3, segs: 4, caps: [false, false] }), mixHex(0x7da44a, 0xb8d070, rnd() * 0.5), { mat: 'cloth', shade: 0.2 });
      }
      if (i % 3 === 0) bb.add('root', G.ico(0.008, 0), i % 2 ? 0xf4e070 : 0xf0f0ff, { pos: [cx + 0.02, H + 0.05, cz], mat: 'paint', emit: 0.1 });
    }
    for (let i = 0; i < 4; i++) {
      const a = rnd() * Math.PI * 2, d = R * (0.45 + rnd() * 0.45);
      bb.add('root', G.ico(0.025 + rnd() * 0.02, 1), 0x8a857a, { pos: [Math.cos(a) * d, H, Math.sin(a) * d], scl: [1, 0.55, 1], mat: 'stone' });
    }
  } else {
    for (let i = 0; i < 6; i++) {
      const a = rnd() * Math.PI * 2, d = R * (0.45 + rnd() * 0.45);
      bb.add('root', G.ico(0.03 + rnd() * 0.025, 1), i % 2 ? 0x5a524a : 0x3a3230, { pos: [Math.cos(a) * d, H, Math.sin(a) * d], scl: [1, 0.5, 1], rot: [0, rnd() * 3, 0], mat: 'stone' });
    }
    // embers in the cracks
    for (let i = 0; i < 5; i++) {
      const a = rnd() * Math.PI * 2, d = R * (0.3 + rnd() * 0.55);
      bb.add('root', G.oct(0.01), 0xff6a30, { pos: [Math.cos(a) * d, H + 0.003, Math.sin(a) * d], scl: [1, 0.3, 1], emit: 1 });
    }
  }
  if (floater) {
    // a little rune circle under hovering figures
    bb.add('root', G.torus(R * 0.55, 0.006, 3, 48), hero ? 0xffe9a0 : 0xff8a70, { pos: [0, H + 0.01, 0], rot: [Math.PI / 2, 0, 0], emit: 1 });
  }
  void lockNoShadow;
  return bb;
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
