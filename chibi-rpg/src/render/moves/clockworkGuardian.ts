import * as THREE from 'three';
import { outlineMaterial, paint, place, toonMaterial } from '../materials';
import { capsule, cyl, gear, hemArc, part, sphere, torus } from '../models/kit';

/**
 * The brass clockwork guardian Da Vinci deploys with "Aegis of Invention":
 * a round, friendly construct (chibi proportions) with a burgundy tabard and
 * a compass emblem, spinning gears and a glowing core. Built on demand for
 * the Ultimate and disposed with it.
 */
export interface Guardian {
  root: THREE.Group;
  /** 0..1: right fist raised overhead. */
  raise: number;
  /** 0..1: fade (1 = solid). */
  opacity: number;
  update(dt: number): void;
}

const C = {
  brass: '#d7a443',
  brassDark: '#a8762c',
  copper: '#c07a4a',
  steel: '#8c8fa3',
  cloak: '#8f2a40',
  gold: '#f0c35a',
};

export function buildGuardian(outlines: boolean): Guardian {
  const mat = toonMaterial({ vertexColors: true });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xfff0b8 });
  const outline = outlines ? outlineMaterial(0x4a2f2a, 0.022) : null;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const g: THREE.BufferGeometry[] = [];
  // stubby legs and feet
  for (const s of [-1, 1]) {
    g.push(paint(place(cyl(0.13, 0.15, 0.3, 12), [s * 0.22, 0.2, 0]), C.steel));
    g.push(paint(place(sphere(0.19, 14, 10), [s * 0.23, 0.08, 0.05], [0, 0, 0], [1, 0.55, 1.3]), C.brassDark));
    g.push(paint(place(torus(0.14, 0.025, 6, 16), [s * 0.22, 0.3, 0], [Math.PI / 2, 0, 0]), C.gold));
  }
  // round barrel body with bands and rivets
  g.push(paint(place(sphere(0.48, 22, 16), [0, 0.78, 0], [0, 0, 0], [1, 0.92, 0.9]), C.brass));
  for (const y of [0.58, 0.98]) g.push(paint(place(torus(y === 0.58 ? 0.43 : 0.4, 0.03, 6, 28), [0, y, 0], [Math.PI / 2, 0, 0]), C.brassDark));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    g.push(paint(place(sphere(0.025, 6, 4), [Math.sin(a) * 0.44, 0.78, Math.cos(a) * 0.4]), C.gold));
  }
  // burgundy tabard with gold hem and compass emblem
  g.push(paint(place(new THREE.CylinderGeometry(0.36, 0.42, 0.46, 18, 1, true, -0.75, 1.5), [0, 0.68, 0.02]), C.cloak));
  g.push(paint(hemArc(0.42, 0.018, 0.45, -0.75, 1.5, 18).translate(0, 0, 0.02), C.gold));
  g.push(paint(place(torus(0.09, 0.016, 6, 20), [0, 0.67, 0.43], [0, 0, 0]), C.gold));
  for (let i = 0; i < 4; i++) g.push(paint(place(new THREE.ConeGeometry(0.03, 0.2, 4), [0, 0.67, 0.435], [0, 0, (i * Math.PI) / 2], [1, 1, 0.3]), C.gold));
  // dome head with a visor
  g.push(paint(place(sphere(0.3, 20, 14), [0, 1.33, 0]), C.copper));
  g.push(paint(place(torus(0.29, 0.03, 6, 24), [0, 1.27, 0], [Math.PI / 2, 0, 0]), C.gold));
  g.push(paint(place(cyl(0.03, 0.04, 0.14, 8), [0, 1.68, 0]), C.brassDark));
  g.push(paint(place(sphere(0.05, 8, 6), [0, 1.77, 0]), C.gold));
  g.push(paint(place(new THREE.BoxGeometry(0.36, 0.1, 0.08), [0, 1.33, 0.26]), '#3a2a33'));
  body.add(part(g, mat, outline));

  // glowing eyes and chest core
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(sphere(0.045, 10, 8), glowMat);
    eye.position.set(s * 0.09, 1.33, 0.3);
    eye.scale.set(1, 0.7, 0.6);
    body.add(eye);
  }
  const core = new THREE.Mesh(sphere(0.07, 12, 8), glowMat);
  core.position.set(0, 0.67, 0.47);
  core.scale.set(1, 1, 0.5);
  body.add(core);

  // big gear on the back + shoulder gears (spinning)
  const gearMat = toonMaterial({ color: C.brass });
  const backGear = new THREE.Mesh(gear(0.42, 14, 0.06, 0.12), gearMat);
  backGear.position.set(0, 0.95, -0.42);
  body.add(backGear);
  const shoulderGears: THREE.Mesh[] = [];

  // arms (pivot at the shoulders)
  const arms: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.5, 0.98, 0);
    const ag: THREE.BufferGeometry[] = [];
    ag.push(paint(place(capsule(0.09, 0.24), [s * 0.05, -0.2, 0]), C.steel));
    ag.push(paint(place(torus(0.1, 0.025, 6, 14), [s * 0.05, -0.2, 0], [Math.PI / 2, 0, 0]), C.gold));
    ag.push(paint(place(sphere(0.2, 16, 12), [s * 0.06, -0.48, 0.02]), C.brass));
    for (let i = 0; i < 3; i++) ag.push(paint(place(capsule(0.04, 0.06), [s * 0.06 + (i - 1) * 0.08, -0.55, 0.17], [Math.PI / 2, 0, 0]), C.brassDark));
    pivot.add(part(ag, mat, outline));
    const sg = new THREE.Mesh(gear(0.16, 9, 0.05, 0.05), gearMat);
    sg.rotation.y = Math.PI / 2;
    sg.position.set(s * 0.06, 0, 0);
    pivot.add(sg);
    shoulderGears.push(sg);
    body.add(pivot);
    arms.push(pivot);
  }

  const mats: THREE.Material[] = [mat, glowMat, gearMat];
  let time = 0;
  let lastOpacity = 1;
  const guardian: Guardian = {
    root,
    raise: 0,
    opacity: 1,
    update(dt: number) {
      time += dt;
      backGear.rotation.z += dt * 2.4;
      shoulderGears.forEach((sg, i) => (sg.rotation.x += dt * (i ? -5 : 5)));
      body.position.y = Math.sin(time * 3) * 0.02;
      // the -x arm (the camera side when facing the enemy) lifts the fist overhead
      arms[0].rotation.z = -0.25 - guardian.raise * 2.5;
      arms[0].rotation.x = -guardian.raise * 0.35;
      arms[1].rotation.z = 0.25 + guardian.raise * 0.4;
      glowMat.color.setRGB(1, 0.93 + Math.sin(time * 9) * 0.05, 0.7 + Math.sin(time * 9) * 0.1);
      if (guardian.opacity !== lastOpacity) {
        lastOpacity = guardian.opacity;
        const transparent = guardian.opacity < 1;
        for (const m of mats) {
          if (m.transparent !== transparent) {
            m.transparent = transparent;
            m.needsUpdate = true;
          }
          m.opacity = guardian.opacity;
        }
        root.traverse((o) => {
          if (o.userData.outline) o.visible = !transparent;
        });
      }
    },
  };
  return guardian;
}
