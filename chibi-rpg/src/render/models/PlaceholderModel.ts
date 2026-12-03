import * as THREE from 'three';
import type { PlaceholderModelSpec, RaceId } from '../../core/types';
import { blobShadow, merge, outlinedMesh, outlineMaterial, paint, place, setOutlinesVisible, toonMaterial } from '../materials';
import { faceTexture } from './faceTexture';

/**
 * TEMPORARY chibi model built from primitives. Same interface as a future real
 * model (see `UnitModel`), so swapping in real art does not touch the battle
 * code.
 *
 * Hierarchy: root (world position / facing)
 *              └ action (lean / squash for attacks and hits)
 *                  └ idle (breathing bob)
 *                      ├ body (torso, legs, tail, wings)
 *                      ├ head (head, hair, ears, horns) + face
 *                      ├ armL / armR (pivot at the shoulder)
 *                      └ extras (halo, orbiting crystals ...)
 */

export interface UnitModel {
  root: THREE.Group;
  action: THREE.Group;
  /** Approximate height for UI placement. */
  height: number;
  radius: number;
  update(time: number, dt: number): void;
  /** 0..1 white flash (hit feedback). */
  setFlash(k: number): void;
  setOpacity(k: number): void;
  /** Arm swing for attacks: 0 rest .. 1 full swing. */
  setSwing(k: number): void;
  dispose(): void;
}

const SEG = 18;

function sphere(r: number, w = SEG, h = Math.round(SEG * 0.75)): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, w, h);
}

function capsule(r: number, len: number): THREE.BufferGeometry {
  return new THREE.CapsuleGeometry(r, len, 5, 12);
}

function cone(r: number, h: number, seg = 10): THREE.BufferGeometry {
  return new THREE.ConeGeometry(r, h, seg);
}

function darker(hex: string, k = 0.82): THREE.Color {
  return new THREE.Color(hex).multiplyScalar(k);
}

interface Built {
  body: THREE.BufferGeometry[];
  head: THREE.BufferGeometry[];
  armL: THREE.BufferGeometry[];
  armR: THREE.BufferGeometry[];
  headCenter: THREE.Vector3;
  headRadius: number;
  shoulderY: number;
  height: number;
  radius: number;
}

// ---------------------------------------------------------------------------
// Body kinds
// ---------------------------------------------------------------------------

function buildChibi(spec: PlaceholderModelSpec): Built {
  const headR = 0.36;
  const headC = new THREE.Vector3(0, 0.86, 0);
  const body: THREE.BufferGeometry[] = [];
  const head: THREE.BufferGeometry[] = [];
  const armL: THREE.BufferGeometry[] = [];
  const armR: THREE.BufferGeometry[] = [];

  // legs + shoes
  for (const s of [-1, 1]) {
    body.push(paint(place(capsule(0.07, 0.1), [s * 0.09, 0.13, 0]), spec.skin));
    body.push(paint(place(sphere(0.085, 12, 8), [s * 0.09, 0.05, 0.02], [0, 0, 0], [1, 0.7, 1.25]), darker(spec.outfit, 0.7)));
  }
  // dress / tunic (lathe)
  const profile = [
    new THREE.Vector2(0.0, 0.16),
    new THREE.Vector2(0.235, 0.16),
    new THREE.Vector2(0.25, 0.2),
    new THREE.Vector2(0.21, 0.32),
    new THREE.Vector2(0.17, 0.44),
    new THREE.Vector2(0.13, 0.54),
    new THREE.Vector2(0.0, 0.56),
  ];
  body.push(paint(new THREE.LatheGeometry(profile, 16), spec.outfit));
  // belt + collar
  body.push(paint(place(new THREE.TorusGeometry(0.205, 0.028, 6, 18), [0, 0.32, 0], [Math.PI / 2, 0, 0]), spec.accent));
  body.push(paint(place(new THREE.TorusGeometry(0.12, 0.03, 6, 16), [0, 0.54, 0], [Math.PI / 2, 0, 0]), spec.accent));
  // neck
  body.push(paint(place(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), [0, 0.57, 0]), spec.skin));

  // head
  head.push(paint(place(sphere(headR, 22, 18), headC.toArray(), [0, 0, 0], [1.04, 0.95, 1]), spec.skin));
  // ears (human-like) small
  addHair(head, spec, headC, headR);

  // arms: pivot at shoulder (0,0,0 of arm group); hang down
  for (const [list, s] of [
    [armL, -1],
    [armR, 1],
  ] as const) {
    list.push(paint(place(capsule(0.058, 0.13), [s * 0.02, -0.11, 0], [0, 0, s * 0.18]), spec.outfit));
    list.push(paint(place(sphere(0.062, 12, 8), [s * 0.045, -0.23, 0.01]), spec.skin));
  }
  addProp(armR, spec);

  return { body, head, armL, armR, headCenter: headC, headRadius: headR, shoulderY: 0.49, height: 1.25, radius: 0.36 };
}

function buildBlob(spec: PlaceholderModelSpec): Built {
  const r = 0.42;
  const c = new THREE.Vector3(0, 0.36, 0);
  const head: THREE.BufferGeometry[] = [];
  head.push(paint(place(sphere(r, 24, 18), c.toArray(), [0, 0, 0], [1.08, 0.86, 1.04]), spec.skin));
  // glossy top highlight
  head.push(paint(place(sphere(0.1, 10, 8), [-0.14, 0.62, 0.18], [0, 0, 0], [1.2, 0.5, 0.8]), '#ffffff'));
  // tiny feet
  const body: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) body.push(paint(place(sphere(0.09, 10, 8), [s * 0.16, 0.05, 0.12], [0, 0, 0], [1.2, 0.6, 1.3]), darker(spec.skin, 0.85)));
  const armL = [paint(place(sphere(0.07, 10, 8), [0, -0.02, 0], [0, 0, 0], [1, 0.8, 1]), darker(spec.skin, 0.9))];
  const armR = [paint(place(sphere(0.07, 10, 8), [0, -0.02, 0], [0, 0, 0], [1, 0.8, 1]), darker(spec.skin, 0.9))];
  return { body, head, armL, armR, headCenter: c, headRadius: r * 0.98, shoulderY: 0.3, height: 0.85, radius: 0.46 };
}

function buildFloater(spec: PlaceholderModelSpec): Built {
  const r = 0.34;
  const c = new THREE.Vector3(0, 0.78, 0);
  const head: THREE.BufferGeometry[] = [];
  head.push(paint(place(sphere(r, 22, 16), c.toArray()), spec.skin));
  const body: THREE.BufferGeometry[] = [];
  // wispy tail
  body.push(paint(place(cone(0.26, 0.5, 14), [0, 0.5, -0.04], [Math.PI + 0.25, 0, 0]), spec.skin));
  body.push(paint(place(cone(0.12, 0.24, 10), [0, 0.22, -0.16], [Math.PI + 0.7, 0, 0]), darker(spec.skin, 0.92)));
  const armL = [paint(place(sphere(0.07, 10, 8), [0, -0.03, 0], [0, 0, 0], [0.8, 1.1, 0.8]), spec.skin)];
  const armR = [paint(place(sphere(0.07, 10, 8), [0, -0.03, 0], [0, 0, 0], [0.8, 1.1, 0.8]), spec.skin)];
  addProp(armR, spec);
  return { body, head, armL, armR, headCenter: c, headRadius: r, shoulderY: 0.66, height: 1.2, radius: 0.36 };
}

// ---------------------------------------------------------------------------
// Hair, props, race features
// ---------------------------------------------------------------------------

function addHair(head: THREE.BufferGeometry[], spec: PlaceholderModelSpec, c: THREE.Vector3, r: number): void {
  const hair = spec.hair;
  const style = spec.hairStyle ?? 'bob';
  if (style === 'none') return;
  if (style === 'hood') {
    head.push(paint(place(new THREE.SphereGeometry(r * 1.12, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), [c.x, c.y + 0.02, c.z - 0.04], [-0.35, 0, 0]), hair));
    head.push(paint(place(cone(0.1, 0.22, 8), [c.x, c.y + 0.42, c.z - 0.12], [-0.7, 0, 0]), hair));
    head.push(paint(place(sphere(0.06, 10, 8), [c.x, c.y + 0.5, c.z - 0.22]), spec.accent));
    return;
  }
  // cap covering top/back
  head.push(paint(place(new THREE.SphereGeometry(r * 1.07, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), [c.x, c.y + 0.01, c.z - 0.035], [-0.42, 0, 0]), hair));
  // bangs
  const bangs: Array<[number, number, number]> = [
    [-0.2, 0.15, 0.24],
    [-0.07, 0.2, 0.29],
    [0.07, 0.2, 0.29],
    [0.2, 0.15, 0.24],
  ];
  for (const [x, y, z] of bangs) {
    head.push(paint(place(sphere(0.1, 10, 8), [c.x + x, c.y + y, c.z + z], [0.4, 0, x * -1.2], [1, 1.25, 0.55]), hair));
  }
  // side locks
  for (const s of [-1, 1]) {
    head.push(paint(place(capsule(0.06, style === 'long' ? 0.34 : 0.16), [c.x + s * 0.32, c.y - (style === 'long' ? 0.18 : 0.1), c.z + 0.05], [0, 0, s * 0.1]), hair));
  }
  if (style === 'long') {
    head.push(paint(place(capsule(0.22, 0.4), [c.x, c.y - 0.28, c.z - 0.2], [0.18, 0, 0], [1.25, 1, 0.6]), hair));
  }
  if (style === 'twin') {
    for (const s of [-1, 1]) {
      head.push(paint(place(capsule(0.1, 0.2), [c.x + s * 0.44, c.y - 0.12, c.z - 0.08], [0, 0, s * -0.35]), hair));
      head.push(paint(place(sphere(0.055, 8, 6), [c.x + s * 0.36, c.y + 0.1, c.z - 0.06]), spec.accent));
    }
  }
  if (style === 'spiky') {
    const spikes: Array<[number, number, number, number, number]> = [
      [0, 0.36, -0.05, -0.3, 0],
      [-0.2, 0.3, -0.06, -0.2, 0.6],
      [0.2, 0.3, -0.06, -0.2, -0.6],
      [0, 0.24, -0.28, -1.1, 0],
    ];
    for (const [x, y, z, rx, rz] of spikes) head.push(paint(place(cone(0.1, 0.26, 8), [c.x + x, c.y + y, c.z + z], [rx, 0, rz]), hair));
  }
  if (style === 'bob') {
    head.push(paint(place(sphere(r * 0.92, 18, 12), [c.x, c.y - 0.12, c.z - 0.13], [0, 0, 0], [1.08, 0.66, 0.84]), hair));
  }
}

function addProp(arm: THREE.BufferGeometry[], spec: PlaceholderModelSpec): void {
  const p = spec.prop ?? 'none';
  const hand: [number, number, number] = [0.045, -0.24, 0.02];
  if (p === 'sword') {
    arm.push(paint(place(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 8), [hand[0], hand[1], hand[2] + 0.03], [Math.PI / 2, 0, 0]), '#8a6a4a'));
    arm.push(paint(place(new THREE.BoxGeometry(0.16, 0.035, 0.04), [hand[0], hand[1], hand[2] + 0.1]), spec.accent));
    arm.push(paint(place(new THREE.BoxGeometry(0.06, 0.02, 0.42), [hand[0], hand[1], hand[2] + 0.32]), '#eef6ff'));
    arm.push(paint(place(cone(0.042, 0.08, 4), [hand[0], hand[1], hand[2] + 0.57], [Math.PI / 2, Math.PI / 4, 0], [1, 1, 0.5]), '#eef6ff'));
  } else if (p === 'staff') {
    arm.push(paint(place(new THREE.CylinderGeometry(0.022, 0.022, 0.78, 8), [hand[0], hand[1] + 0.12, hand[2]]), '#c49a6c'));
    arm.push(paint(place(new THREE.OctahedronGeometry(0.08, 0), [hand[0], hand[1] + 0.56, hand[2]]), spec.accent));
    arm.push(paint(place(new THREE.TorusGeometry(0.09, 0.015, 6, 16), [hand[0], hand[1] + 0.56, hand[2]]), '#ffe7a3'));
  } else if (p === 'lantern') {
    arm.push(paint(place(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), [hand[0], hand[1] - 0.06, hand[2]]), '#8a7a9a'));
    arm.push(paint(place(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 8), [hand[0], hand[1] - 0.17, hand[2]]), spec.accent));
  } else if (p === 'claw') {
    for (const dx of [-0.03, 0, 0.03]) arm.push(paint(place(cone(0.014, 0.07, 6), [hand[0] + dx, hand[1] - 0.05, hand[2] + 0.04], [0.6, 0, 0]), '#fff8e8'));
  }
}

function wingPos(b: Built, s: number): [number, number, number] {
  return [s * b.radius * 0.6, b.shoulderY + 0.03, -b.radius * 0.6];
}

function addRace(race: RaceId, b: Built, spec: PlaceholderModelSpec, extras: THREE.Group, glow: THREE.Material[]): void {
  const c = b.headCenter;
  const r = b.headRadius;
  const top = c.y + r * 0.9;
  switch (race) {
    case 'human': {
      // ribbon bow
      for (const s of [-1, 1]) b.head.push(paint(place(cone(0.08, 0.14, 4), [c.x + 0.2 + s * 0.075, top - 0.02, c.z - 0.08], [0, 0, s * Math.PI / 2], [1, 1, 0.5]), spec.accent));
      b.head.push(paint(place(sphere(0.04, 8, 6), [c.x + 0.2, top - 0.02, c.z - 0.08]), spec.accent));
      break;
    }
    case 'dragon': {
      for (const s of [-1, 1]) {
        b.head.push(paint(place(cone(0.06, 0.22, 8), [c.x + s * 0.17, top + 0.02, c.z - 0.06], [-0.5, 0, s * -0.45]), '#fff1d0'));
      }
      b.body.push(paint(place(cone(0.1, 0.42, 8), [0, 0.22, -b.radius * 0.9], [-1.9, 0, 0]), spec.hair));
      for (const s of [-1, 1]) b.body.push(paint(place(sphere(0.16, 10, 8), wingPos(b, s), [0.2, s * 0.6, s * 0.5], [1.2, 0.8, 0.22]), spec.hair));
      break;
    }
    case 'beast': {
      for (const s of [-1, 1]) {
        b.head.push(paint(place(cone(0.1, 0.2, 4), [c.x + s * 0.2, top + 0.02, c.z - 0.02], [0, Math.PI / 4, s * -0.35], [1, 1, 0.55]), spec.hair));
        b.head.push(paint(place(cone(0.055, 0.12, 4), [c.x + s * 0.2, top + 0.0, c.z + 0.012], [0, Math.PI / 4, s * -0.35], [1, 1, 0.4]), '#ffc1d6'));
      }
      b.body.push(paint(place(capsule(0.08, 0.3), [0, 0.3, -b.radius * 0.85], [-0.9, 0, 0]), spec.hair));
      b.body.push(paint(place(sphere(0.09, 10, 8), [0, 0.46, -b.radius * 0.85 - 0.14]), '#fff8ee'));
      break;
    }
    case 'ghost': {
      const wisp = new THREE.Mesh(paint(place(sphere(0.09, 12, 10), [0, 0, 0], [0, 0, 0], [1, 1.5, 1]), '#e6e8ff'), glow[0]);
      wisp.position.set(c.x + 0.28, top + 0.18, c.z);
      wisp.userData.float = 1;
      extras.add(wisp);
      break;
    }
    case 'light': {
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 28), glow[1]);
      halo.rotation.x = Math.PI / 2 - 0.25;
      halo.position.set(c.x, top + 0.14, c.z - 0.04);
      halo.userData.float = 1;
      extras.add(halo);
      for (const s of [-1, 1]) b.body.push(paint(place(sphere(0.18, 12, 8), wingPos(b, s), [0.3, s * 0.7, s * 0.4], [1.1, 0.7, 0.2]), '#ffffff'));
      break;
    }
    case 'dark': {
      for (const s of [-1, 1]) b.head.push(paint(place(cone(0.05, 0.18, 8), [c.x + s * 0.2, top - 0.01, c.z + 0.02], [0.3, 0, s * -0.9]), '#5a3d7a'));
      for (const s of [-1, 1]) b.body.push(paint(place(cone(0.16, 0.3, 3), wingPos(b, s), [0.2, s * 0.5, s * 1.2], [1, 1, 0.2]), '#6a4a9a'));
      break;
    }
    case 'dimension': {
      for (let i = 0; i < 3; i++) {
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), glow[2]);
        crystal.scale.set(1, 1.6, 1);
        crystal.userData.orbit = { phase: (i / 3) * Math.PI * 2, radius: b.radius + 0.18, y: b.height * 0.55 };
        extras.add(crystal);
      }
      break;
    }
  }
}

// ---------------------------------------------------------------------------

const glowMats = {
  ghost: new THREE.MeshBasicMaterial({ color: 0xdfe4ff, transparent: true, opacity: 0.85 }),
  light: new THREE.MeshBasicMaterial({ color: 0xffe69a }),
  dimension: new THREE.MeshBasicMaterial({ color: 0xa8f0ff }),
  lantern: new THREE.MeshBasicMaterial({ color: 0xfff2a8 }),
  orb: new THREE.MeshBasicMaterial({ color: 0xffffff }),
};

export function buildPlaceholderModel(spec: PlaceholderModelSpec, race: RaceId, opts: { outlines: boolean }): UnitModel {
  const built = spec.body === 'blob' ? buildBlob(spec) : spec.body === 'floater' ? buildFloater(spec) : buildChibi(spec);
  const extras = new THREE.Group();
  addRace(race, built, spec, extras, [glowMats.ghost, glowMats.light, glowMats.dimension]);

  const mat = toonMaterial({ vertexColors: true });
  const outline = outlineMaterial(0x6b4f7a, spec.body === 'chibi' ? 0.016 : 0.02);

  const root = new THREE.Group();
  const action = new THREE.Group();
  const idle = new THREE.Group();
  root.add(action);
  action.add(idle);

  const bodyMesh = outlinedMesh(merge(built.body), mat, outline);
  const headGroup = new THREE.Group();
  const headMesh = outlinedMesh(merge(built.head), mat, outline);
  headGroup.add(headMesh);

  // face decal: front part of a slightly larger sphere
  const faceTex = faceTexture(spec.eyes, spec.eyeStyle);
  const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, transparent: true, depthWrite: false });
  const fr = built.headRadius * 1.015;
  const phiLen = spec.body === 'blob' ? 1.5 : 1.7;
  const faceGeo = new THREE.SphereGeometry(fr, 20, 12, Math.PI / 2 - phiLen / 2, phiLen, Math.PI * 0.36, Math.PI * 0.42);
  const face = new THREE.Mesh(faceGeo, faceMat);
  face.renderOrder = 2;
  face.position.copy(built.headCenter);
  if (spec.body === 'chibi') face.scale.set(1.04, 0.95, 1);
  if (spec.body === 'blob') {
    face.scale.set(1.08, 0.86, 1.04);
    face.position.y += 0.02;
  }
  headGroup.add(face);

  const armL = new THREE.Group();
  const armR = new THREE.Group();
  armL.add(outlinedMesh(merge(built.armL), mat, outline));
  armR.add(outlinedMesh(merge(built.armR), mat, outline));
  const armX = spec.body === 'chibi' ? 0.2 : spec.body === 'blob' ? 0.42 : 0.33;
  armL.position.set(-armX, built.shoulderY, 0.02);
  armR.position.set(armX, built.shoulderY, 0.02);

  // glowing hand items
  if (spec.prop === 'orb') {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 10), glowMats.orb);
    orb.position.set(0.05, -0.36, 0.12);
    orb.userData.float = 1;
    armR.add(orb);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 6, 20), new THREE.MeshBasicMaterial({ color: spec.accent }));
    ring.position.copy(orb.position);
    ring.userData.spin = 1;
    armR.add(ring);
  }
  if (spec.prop === 'lantern') {
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), glowMats.lantern);
    light.position.set(0.045, -0.41, 0.02);
    armR.add(light);
  }

  idle.add(bodyMesh, headGroup, armL, armR, extras);

  const shadow = blobShadow(built.radius * 1.25);
  root.add(shadow);

  const scale = spec.scale ?? 1;
  root.scale.setScalar(scale);
  setOutlinesVisible(root, opts.outlines);
  extras.traverse((o) => {
    o.userData.baseY = o.position.y;
  });

  const isFloater = spec.body === 'floater';
  const phase = Math.random() * Math.PI * 2;
  let blinkTimer = 1 + Math.random() * 3;
  let blinkHold = 0;
  let swing = 0;
  const allMats: THREE.Material[] = [mat, faceMat];

  return {
    root,
    action,
    height: built.height * scale,
    radius: built.radius * scale,
    update(time: number, dt: number) {
      const t = time + phase;
      if (isFloater) {
        idle.position.y = 0.08 + Math.sin(t * 2.2) * 0.06;
      } else if (spec.body === 'blob') {
        const k = Math.sin(t * 3.2);
        idle.scale.set(1 + k * 0.035, 1 - k * 0.045, 1 + k * 0.035);
      } else {
        const k = Math.sin(t * 2.6);
        idle.position.y = Math.max(0, k) * 0.012;
        headGroup.rotation.z = Math.sin(t * 1.3) * 0.04;
        headGroup.position.y = k * 0.008;
      }
      const rest = isFloater ? 0.35 : 0.12;
      armL.rotation.z = -rest - Math.sin(t * 2.6) * 0.05;
      armR.rotation.z = rest + Math.sin(t * 2.6) * 0.05 + swing * 1.2;
      armR.rotation.x = -swing * 1.6;

      for (const o of extras.children) {
        const orbit = o.userData.orbit as { phase: number; radius: number; y: number } | undefined;
        if (orbit) {
          const a = t * 1.4 + orbit.phase;
          o.position.set(Math.cos(a) * orbit.radius, orbit.y + Math.sin(t * 2 + orbit.phase) * 0.06, Math.sin(a) * orbit.radius);
          o.rotation.y = t * 2;
        } else if (o.userData.float) {
          o.position.y = (o.userData.baseY as number) + Math.sin(t * 2.4) * 0.03;
          o.rotation.z = Math.sin(t * 1.7) * 0.15;
        }
      }
      armR.traverse((o) => {
        if (o.userData.spin) o.rotation.y = t * 3;
      });

      blinkTimer -= dt;
      if (blinkTimer <= 0) {
        blinkHold = 0.12;
        blinkTimer = 2.2 + Math.random() * 3;
      }
      if (blinkHold > 0) blinkHold -= dt;
      faceTex.offset.x = blinkHold > 0 ? 0.5 : 0;
    },
    setFlash(k: number) {
      mat.emissive.setRGB(k * 0.9, k * 0.85, k * 0.9);
    },
    setOpacity(k: number) {
      const transparent = k < 1;
      if (mat.transparent !== transparent) {
        mat.transparent = transparent;
        mat.needsUpdate = true;
      }
      for (const m of allMats) m.opacity = k;
      (shadow.material as THREE.MeshBasicMaterial).opacity = k;
      extras.visible = k > 0.3;
      root.traverse((o) => {
        if (o.userData.outline) o.visible = k > 0.95 && opts.outlines;
      });
    },
    setSwing(k: number) {
      swing = k;
    },
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
        }
      });
      mat.dispose();
      faceMat.dispose();
      faceTex.dispose();
      (shadow.material as THREE.Material).dispose();
    },
  };
}
