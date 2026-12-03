import * as THREE from 'three';
import { blobShadow, outlineMaterial, paint, place, setOutlinesVisible, toonMaterial } from '../../materials';
import type { UnitModel } from '../PlaceholderModel';
import { merge } from '../../materials';
import { Blinker, box, capsule, cone, cyl, disposeGeometries, faceDecal, gear, hemArc, lathe, part, sphere, torus } from '../kit';

/**
 * Da Vinci — chibi model built from the reference art:
 * brown wavy hair with a low ponytail, amber eyes, white Renaissance shirt,
 * dark brocade vest with crossed leather belts, red sash, burgundy mantle and
 * cape with gold trim and a compass-rose emblem, dark trousers, tall brown
 * boots, a golden mechanical right arm (spinning elbow gear, telescoping
 * piston, articulated fingers), a golden drafting compass in the other hand
 * and a brass telescope tube at the hip.
 *
 * Rig controls (0..1 unless noted), driven by the battle choreography:
 *   thrust  mechanical arm punches forward, piston extends
 *   windup  mechanical arm pulls back
 *   guard   mechanical arm raised across the body
 *   raise   mechanical arm lifted high (fist)
 *   grip    mechanical fingers closed
 *   compass compass arm raised forward
 *   cheer   both arms up
 *   slump   head and arms drop (defeat)
 *   gearSpeed  gear spin multiplier (1 = idle)
 */

const C = {
  skin: '#ffe3d3',
  hair: '#7d4a2b',
  hairDark: '#5f3620',
  hairLight: '#98623a',
  shirt: '#f8f1e4',
  vest: '#553128',
  vestTrim: '#7a4a36',
  sash: '#a3283b',
  cloak: '#8f2a40',
  cloakDark: '#6f1f31',
  gold: '#e3b24f',
  brass: '#c99439',
  brassDark: '#946a26',
  leather: '#6e4127',
  pants: '#3d3038',
  boot: '#6b3f27',
  bootDark: '#53301d',
  steel: '#8d8077',
};

const HEAD_C = new THREE.Vector3(0, 0.86, 0);
const HEAD_R = 0.36;
const NECK = new THREE.Vector3(0, 0.6, 0);

export function buildDaVinciModel(opts: { outlines: boolean; scale?: number }): UnitModel {
  const mat = toonMaterial({ vertexColors: true });
  const outline = outlineMaterial(0x5a3a4a, 0.016);
  const thin = outlineMaterial(0x5a3a4a, 0.009);

  const root = new THREE.Group();
  const action = new THREE.Group();
  const idle = new THREE.Group();
  root.add(action);
  action.add(idle);

  // ---------------------------------------------------------------- body
  const body: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const x = s * 0.095;
    body.push(paint(place(cyl(0.07, 0.066, 0.17), [x, 0.1, 0]), C.boot));
    body.push(paint(place(sphere(0.085, 12, 8), [x, 0.045, 0.035], [0, 0, 0], [1, 0.68, 1.4]), C.bootDark));
    body.push(paint(place(cyl(0.09, 0.08, 0.055, 14), [x, 0.195, 0.005], [0.12, 0, 0]), C.boot));
    body.push(paint(place(torus(0.083, 0.011, 6, 18), [x, 0.168, 0.004], [Math.PI / 2, 0, 0]), C.gold));
    body.push(paint(place(new THREE.OctahedronGeometry(0.022, 0), [x, 0.115, 0.072], [0, 0, 0], [1, 1.4, 0.5]), C.gold));
    body.push(paint(place(capsule(0.066, 0.07), [x, 0.25, 0]), C.pants));
  }
  // white shirt tails / coat skirt
  body.push(paint(lathe([[0, 0.2], [0.205, 0.2], [0.24, 0.225], [0.228, 0.3], [0.198, 0.36], [0, 0.37]], 18), C.shirt));
  // brocade vest
  body.push(paint(lathe([[0, 0.3], [0.2, 0.3], [0.207, 0.36], [0.183, 0.46], [0.14, 0.54], [0, 0.56]], 18), C.vest));
  // brocade dots
  for (let i = 0; i < 6; i++) {
    const a = -0.9 + (i % 3) * 0.9 + Math.PI;
    const y = i < 3 ? 0.4 : 0.47;
    const r = i < 3 ? 0.198 : 0.17;
    body.push(paint(place(sphere(0.012, 6, 4), [Math.sin(a) * r, y, Math.cos(a) * r]), C.vestTrim));
  }
  // open shirt collar (V) at the chest
  body.push(paint(place(box(0.11, 0.13, 0.02), [0, 0.49, 0.152], [-0.32, 0, 0]), C.shirt));
  body.push(paint(place(box(0.05, 0.05, 0.02), [0, 0.465, 0.162], [-0.32, 0, Math.PI / 4]), C.skin));
  for (const s of [-1, 1]) body.push(paint(place(cone(0.04, 0.09, 4), [s * 0.055, 0.552, 0.11], [-0.9, 0, s * 0.9], [1, 1, 0.4]), C.shirt));
  // sash + belt + buckle
  body.push(paint(place(torus(0.203, 0.036, 8, 22), [0, 0.312, 0], [Math.PI / 2, 0, 0]), C.sash));
  body.push(paint(place(sphere(0.05, 10, 8), [0.13, 0.3, 0.16], [0, 0, 0], [1, 0.8, 0.7]), C.sash));
  body.push(paint(place(box(0.05, 0.13, 0.02), [0.15, 0.22, 0.16], [0.08, 0, -0.18]), C.sash));
  body.push(paint(place(torus(0.207, 0.017, 6, 22), [0, 0.35, 0], [Math.PI / 2, 0, 0]), C.leather));
  body.push(paint(place(box(0.065, 0.048, 0.02), [0, 0.35, 0.21]), C.gold));
  body.push(paint(place(box(0.035, 0.022, 0.024), [0, 0.35, 0.212]), C.brassDark));
  // crossed leather belts + brass ring
  for (const s of [-1, 1]) body.push(paint(place(box(0.03, 0.3, 0.012), [0, 0.445, 0.168], [-0.3, 0, s * 0.62]), C.leather));
  body.push(paint(place(torus(0.022, 0.007, 6, 14), [0, 0.445, 0.178], [-0.3, 0, 0]), C.gold));
  // neck
  body.push(paint(place(cyl(0.06, 0.07, 0.1, 10), [0, 0.575, 0]), C.skin));
  // burgundy mantle over the shoulders (open at the front) + gold edge
  body.push(paint(lathe([[0.262, 0.468], [0.252, 0.505], [0.2, 0.572], [0.11, 0.605]], 22, 0.75, Math.PI * 2 - 1.5), C.cloak));
  body.push(paint(hemArc(0.262, 0.013, 0.468, 0.75, Math.PI * 2 - 1.5, 30), C.gold));
  // front stole panels with gold hems
  for (const s of [-1, 1]) {
    body.push(paint(place(box(0.085, 0.3, 0.018), [s * 0.13, 0.33, 0.18], [-0.14, s * -0.35, 0]), C.cloak));
    body.push(paint(place(box(0.087, 0.022, 0.022), [s * 0.13, 0.185, 0.2], [-0.14, s * -0.35, 0]), C.gold));
  }
  // brass gear medallions on the shoulders
  for (const s of [-1, 1]) {
    body.push(paint(place(gear(0.058, 9, 0.02, 0.0), [s * 0.215, 0.535, 0.085], [-0.4, s * 0.75, 0]), C.brass));
    body.push(paint(place(sphere(0.022, 8, 6), [s * 0.218, 0.538, 0.097]), C.gold));
  }
  // brass telescope tube at the hip
  const tube = [paint(cyl(0.036, 0.036, 0.26, 12), C.leather), paint(place(cyl(0.03, 0.036, 0.03, 12), [0, 0.145, 0]), C.brassDark)];
  for (const d of [-0.12, 0.08]) tube.push(paint(place(torus(0.038, 0.011, 6, 14), [0, d, 0], [Math.PI / 2, 0, 0]), C.brass));
  body.push(place(merge(tube), [-0.215, 0.27, -0.05], [0.35, 0, 0.42]));
  const bodyMesh = part(body, mat, outline);

  // ---------------------------------------------------------------- cape (sways)
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 0.57, -0.06);
  const cape: THREE.BufferGeometry[] = [];
  const capeArc = 2.3;
  const capeStart = Math.PI - capeArc / 2;
  cape.push(paint(lathe([[0.3, -0.48], [0.27, -0.3], [0.23, -0.12], [0.17, 0.0]], 20, capeStart, capeArc), C.cloak));
  cape.push(paint(hemArc(0.3, 0.016, -0.48, capeStart, capeArc), C.gold));
  // compass-rose emblem on the back
  cape.push(paint(place(torus(0.075, 0.011, 6, 22), [0, -0.3, -0.272], [0.12, 0, 0]), C.gold));
  for (let i = 0; i < 4; i++) cape.push(paint(place(cone(0.022, 0.2, 4), [0, -0.3, -0.276], [0.12, 0, (i * Math.PI) / 2], [1, 1, 0.25]), C.gold));
  capePivot.add(part(cape, mat, outline));

  // ---------------------------------------------------------------- head
  const head = new THREE.Group();
  head.position.copy(NECK);
  const hg: THREE.BufferGeometry[] = [];
  const c = HEAD_C.clone().sub(NECK);
  hg.push(paint(place(sphere(HEAD_R, 22, 18), c.toArray(), [0, 0, 0], [1.04, 0.95, 1]), C.skin));
  // hair: cap, back volume, side-swept bangs, long wavy side locks
  hg.push(paint(place(new THREE.SphereGeometry(HEAD_R * 1.08, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.56), [c.x, c.y + 0.012, c.z - 0.035], [-0.42, 0, 0]), C.hair));
  hg.push(paint(place(sphere(HEAD_R * 0.96, 18, 12), [c.x, c.y - 0.07, c.z - 0.11], [0, 0, 0], [1.1, 0.92, 0.86]), C.hair));
  const bangs: Array<[number, number, number, number, string]> = [
    [-0.24, 0.1, 0.22, -0.55, C.hair],
    [-0.12, 0.17, 0.28, -0.35, C.hairLight],
    [0.02, 0.2, 0.3, 0.2, C.hair],
    [0.15, 0.17, 0.27, 0.55, C.hairDark],
    [0.25, 0.08, 0.2, 0.75, C.hair],
  ];
  for (const [x, y, z, rz, col] of bangs) hg.push(paint(place(sphere(0.105, 10, 8), [c.x + x, c.y + y, c.z + z], [0.45, 0, rz], [0.85, 1.35, 0.5]), col));
  for (const s of [-1, 1]) {
    hg.push(paint(place(capsule(0.066, 0.26), [c.x + s * 0.315, c.y - 0.19, c.z + 0.05], [0.05, 0, s * 0.16]), C.hair));
    hg.push(paint(place(sphere(0.07, 10, 8), [c.x + s * 0.345, c.y - 0.37, c.z + 0.07], [0, 0, 0], [1, 1.1, 1]), C.hairDark));
    hg.push(paint(place(sphere(0.06, 10, 8), [c.x + s * 0.3, c.y - 0.05, c.z + 0.12], [0, 0, 0], [0.8, 1.3, 0.7]), C.hairLight));
  }
  // a stray strand on top
  hg.push(paint(place(cone(0.03, 0.14, 6), [c.x + 0.04, c.y + 0.38, c.z - 0.02], [-0.6, 0, -0.5]), C.hair));
  // ponytail tie
  hg.push(paint(place(torus(0.05, 0.017, 6, 14), [c.x, c.y - 0.14, c.z - 0.33], [0.9, 0, 0]), C.leather));
  const headMesh = part(hg, mat, outline);
  head.add(headMesh);
  const face = faceDecal(c, HEAD_R, '#c98b2b', 'gentle', { mouth: 'smirk', brows: C.hairDark, browShape: 'calm' });
  head.add(face.mesh);

  // ponytail (sways)
  const pony = new THREE.Group();
  pony.position.set(c.x, c.y - 0.15, c.z - 0.35);
  const pg: THREE.BufferGeometry[] = [];
  pg.push(paint(place(capsule(0.085, 0.13), [0, -0.1, -0.035], [0.28, 0, 0]), C.hair));
  pg.push(paint(place(capsule(0.07, 0.12), [0, -0.25, -0.06], [-0.08, 0, 0.08]), C.hairDark));
  pg.push(paint(place(sphere(0.062, 10, 8), [0.012, -0.36, -0.035], [0, 0, 0], [1, 1.2, 1]), C.hair));
  pg.push(paint(place(cone(0.04, 0.1, 6), [0.02, -0.43, -0.01], [Math.PI - 0.3, 0, 0]), C.hair));
  pony.add(part(pg, mat, outline));
  head.add(pony);

  // ---------------------------------------------------------------- mechanical arm (near side, -x)
  const mech = new THREE.Group();
  mech.position.set(-0.2, 0.49, 0.02);
  const up: THREE.BufferGeometry[] = [];
  up.push(paint(place(sphere(0.088, 12, 10), [-0.02, -0.075, 0], [0, 0, 0], [1, 1.25, 1]), C.shirt));
  up.push(paint(place(torus(0.06, 0.016, 6, 16), [-0.03, -0.15, 0], [Math.PI / 2, 0, -0.15]), C.brassDark));
  mech.add(part(up, mat, outline));
  // elbow gear (spins)
  const elbowGear = new THREE.Group();
  elbowGear.position.set(-0.085, -0.155, 0);
  elbowGear.rotation.y = Math.PI / 2;
  elbowGear.add(part([paint(gear(0.055, 9, 0.022), C.brass), paint(place(sphere(0.018, 8, 6), [0, 0, 0.012]), C.gold)], mat, thin));
  mech.add(elbowGear);
  // forearm (bends at the elbow)
  const fore = new THREE.Group();
  fore.position.set(-0.03, -0.155, 0);
  const fg: THREE.BufferGeometry[] = [];
  fg.push(paint(place(cyl(0.052, 0.062, 0.12, 14), [0, -0.065, 0]), C.gold));
  fg.push(paint(place(torus(0.06, 0.012, 6, 16), [0, -0.03, 0], [Math.PI / 2, 0, 0]), C.brassDark));
  fg.push(paint(place(torus(0.054, 0.012, 6, 16), [0, -0.115, 0], [Math.PI / 2, 0, 0]), C.brassDark));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    fg.push(paint(place(sphere(0.011, 6, 4), [Math.sin(a) * 0.058, -0.072, Math.cos(a) * 0.058]), C.brassDark));
  }
  fore.add(part(fg, mat, outline));
  mech.add(fore);
  // telescoping piston + hand
  const piston = new THREE.Group();
  piston.position.set(0, -0.12, 0);
  piston.add(part([paint(place(cyl(0.032, 0.032, 0.1, 10), [0, -0.02, 0]), C.steel)], mat, thin));
  const hand = new THREE.Group();
  hand.position.set(0, -0.085, 0);
  const hgm: THREE.BufferGeometry[] = [];
  hgm.push(paint(place(torus(0.05, 0.014, 6, 16), [0, 0.0, 0], [Math.PI / 2, 0, 0]), C.brassDark));
  hgm.push(paint(place(sphere(0.066, 12, 10), [0, -0.045, 0.005], [0, 0, 0], [1.05, 0.85, 0.78]), C.gold));
  // thumb
  hgm.push(paint(place(capsule(0.017, 0.04), [0.05, -0.05, 0.035], [0.4, 0, -0.9]), C.gold));
  hand.add(part(hgm, mat, outline));
  // fingers (curl together at the knuckles)
  const fingers = new THREE.Group();
  fingers.position.set(0, -0.085, 0.005);
  const fng: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const x = -0.042 + i * 0.028;
    fng.push(paint(place(capsule(0.016, 0.036), [x, -0.025, 0]), C.gold));
    fng.push(paint(place(sphere(0.014, 6, 4), [x, -0.052, 0]), C.brassDark));
    fng.push(paint(place(cone(0.014, 0.04, 6), [x, -0.08, 0.004], [Math.PI, 0, 0]), C.gold));
  }
  fingers.add(part(fng, mat, thin));
  hand.add(fingers);
  piston.add(hand);
  fore.add(piston);
  // a little glowing core in the forearm
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true });
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), coreMat);
  core.position.set(0, -0.07, 0.062);
  fore.add(core);

  // ---------------------------------------------------------------- human arm (far side, +x) with the compass
  const arm = new THREE.Group();
  arm.position.set(0.2, 0.49, 0.02);
  const ag: THREE.BufferGeometry[] = [];
  ag.push(paint(place(sphere(0.088, 12, 10), [0.02, -0.08, 0], [0, 0, 0], [1, 1.3, 1]), C.shirt));
  ag.push(paint(place(torus(0.046, 0.016, 6, 14), [0.035, -0.17, 0.005], [Math.PI / 2, 0, 0.2]), C.shirt));
  ag.push(paint(place(sphere(0.054, 12, 8), [0.04, -0.215, 0.01]), C.skin));
  arm.add(part(ag, mat, outline));
  const compass = new THREE.Group();
  compass.position.set(0.04, -0.215, 0.06);
  const hinge = part([paint(place(torus(0.022, 0.008, 6, 12), [0, 0.035, 0]), C.gold), paint(place(sphere(0.014, 8, 6), [0, 0.012, 0]), C.brass)], mat, thin);
  compass.add(hinge);
  const legs: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(0, 0.012, 0);
    leg.add(part([paint(place(cone(0.012, 0.22, 6), [0, -0.11, 0], [Math.PI, 0, 0]), C.gold)], mat, thin));
    leg.rotation.z = s * 0.2;
    compass.add(leg);
    legs.push(leg);
  }
  arm.add(compass);

  idle.add(bodyMesh, capePivot, head, mech, arm);
  const shadow = blobShadow(0.36 * 1.25);
  root.add(shadow);
  const scale = opts.scale ?? 1;
  root.scale.setScalar(scale);
  setOutlinesVisible(root, opts.outlines);

  const blinker = new Blinker();
  const phase = Math.random() * Math.PI * 2;
  const rig: Record<string, number> = { thrust: 0, windup: 0, guard: 0, raise: 0, grip: 0.35, compass: 0, cheer: 0, slump: 0, gearSpeed: 1 };
  let gearAngle = 0;
  const allMats: THREE.Material[] = [mat, face.material, coreMat];

  return {
    root,
    action,
    height: 1.25 * scale,
    radius: 0.36 * scale,
    charId: 'davinci',
    rig,
    update(time: number, dt: number) {
      const t = time + phase;
      const k = Math.sin(t * 2.6);
      const slump = rig.slump;
      idle.position.y = Math.max(0, k) * 0.012 * (1 - slump);
      head.rotation.z = Math.sin(t * 1.3) * 0.04;
      head.rotation.x = slump * 0.45 - rig.cheer * 0.15;
      head.position.y = NECK.y + k * 0.008;
      capePivot.rotation.x = -0.05 - Math.sin(t * 1.7) * 0.04 - rig.thrust * 0.25 - rig.cheer * 0.15;
      capePivot.rotation.z = Math.sin(t * 1.2) * 0.03;
      pony.rotation.x = 0.1 + Math.sin(t * 1.9 + 0.6) * 0.08 - rig.thrust * 0.3;
      pony.rotation.z = Math.sin(t * 1.4) * 0.12;

      // mechanical arm
      const rest = 0.14 + Math.sin(t * 2.6) * 0.04;
      mech.rotation.x = -1.45 * rig.thrust + 0.65 * rig.windup - 1.05 * rig.guard - 0.2 * rig.raise + slump * 0.25;
      mech.rotation.z = -rest - 2.45 * rig.raise - 0.35 * rig.guard - 2.2 * rig.cheer + slump * 0.12;
      mech.rotation.y = 0.5 * rig.guard;
      fore.rotation.x = -1.35 * rig.guard - 0.5 * rig.windup;
      piston.position.y = -0.12 - 0.1 * rig.thrust;
      gearAngle += dt * (1.4 + 6 * rig.thrust + 3 * rig.raise) * rig.gearSpeed;
      elbowGear.rotation.z = gearAngle;
      hand.rotation.y = Math.sin(t * 0.9) * 0.2 * (1 - rig.thrust);
      const flex = 0.5 + 0.5 * Math.sin(t * 1.1);
      const grip = THREE.MathUtils.clamp(rig.grip + (flex > 0.92 ? (flex - 0.92) * 6 : 0) - rig.thrust * 0.6 + rig.raise, 0, 1.2);
      fingers.rotation.x = grip * 1.35;
      coreMat.color.setRGB(1, 0.85 + 0.15 * Math.sin(t * 5), 0.5 + 0.3 * rig.gearSpeed * (0.5 + 0.5 * Math.sin(t * 7)));

      // compass arm
      arm.rotation.x = -1.2 * rig.compass + slump * 0.2;
      arm.rotation.z = rest + 2.2 * rig.cheer + 0.2 * rig.compass;
      const open = 0.18 + 0.08 * Math.sin(t * 0.8) + 0.25 * rig.compass;
      legs[0].rotation.z = -open;
      legs[1].rotation.z = open;
      compass.rotation.x = 0.3 + rig.compass * 1.1;

      blinker.closed = slump > 0.6;
      blinker.update(dt, face.texture);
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
      root.traverse((o) => {
        if (o.userData.outline) o.visible = k > 0.95 && opts.outlines;
      });
    },
    setSwing(k: number) {
      rig.thrust = k;
    },
    dispose() {
      disposeGeometries(root);
      mat.dispose();
      coreMat.dispose();
      face.material.dispose();
      face.texture.dispose();
      (shadow.material as THREE.Material).dispose();
    },
  };
}
