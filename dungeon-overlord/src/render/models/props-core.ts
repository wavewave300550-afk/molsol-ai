// The Dungeon Core: six increasingly grand versions, one per core level.
import * as THREE from 'three';
import { cachedGeo, glowMat, horn, lathe, mesh, pivot, rng, stdMat, taperTube, torus } from './common';
import {
  M, Prop, bipyramidGeo, candle, crystalCluster, crystalGeo, emiMat, flame, glowSprite, glowSpriteMat, motes,
  rockGeo, runeDecal, runeTex, skull, tall,
} from './props-common';
import type { CoreModel } from './types';

const CORE_COLORS = [0x4fe3d0, 0x7dff6a, 0xb36bff, 0x5a7dff, 0xff5530, 0xff3df0];
const CORE_HEIGHT = [1.15, 1.75, 2.0, 2.25, 2.55, 2.95];

interface CoreParts {
  /** animated heart (crystal / orb) pivot */
  heart: THREE.Group;
  /** emissive materials dimmed by HP */
  glow: { m: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial; base: number }[];
  /** surfaces that get crack shells */
  crackTargets: THREE.Mesh[];
  halo: THREE.Sprite;
  bob: number;
  spin: number;
}

export function createCoreModel(level: number): CoreModel {
  const L = Math.max(1, Math.min(6, Math.round(level)));
  const p = new Prop();
  const col = CORE_COLORS[L - 1];
  const r = rng(L * 101 + 7);
  const parts = [buildL1, buildL2, buildL3, buildL4, buildL5, buildL6][L - 1](p, col, r);
  const height = CORE_HEIGHT[L - 1];

  // crack shells over the heart crystal(s)
  const crackMat = new THREE.MeshBasicMaterial({ color: 0x050208, alphaMap: runeTex('cracks'), transparent: true, depthWrite: false });
  p.own(crackMat);
  const crack1: THREE.Mesh[] = [];
  const crack2: THREE.Mesh[] = [];
  for (const t of parts.crackTargets) {
    const c1 = new THREE.Mesh(t.geometry, crackMat);
    c1.scale.setScalar(1.03);
    c1.visible = false;
    t.add(c1);
    crack1.push(c1);
    const c2 = new THREE.Mesh(t.geometry, crackMat);
    c2.scale.setScalar(1.05);
    c2.rotation.y = 2.1;
    c2.visible = false;
    t.add(c2);
    crack2.push(c2);
  }

  const st = { hp: 1, pulse: 0, flick: 1, flickT: 0 };
  const heartBase = parts.heart.position.clone();
  const haloBase = parts.halo.scale.x;
  const haloMat = p.local(glowSpriteMat(col, 0.55));
  parts.halo.material = haloMat;
  p.anim((dt, t) => {
    st.pulse = Math.max(0, st.pulse - dt * 3.5);
    // low-HP flicker
    st.flickT -= dt;
    if (st.flickT <= 0) {
      st.flickT = 0.05 + Math.random() * 0.25;
      st.flick = st.hp < 0.4 && Math.random() < (0.45 - st.hp) * 1.6 ? 0.25 + Math.random() * 0.4 : 1;
    }
    const k = (0.35 + 0.65 * st.hp) * st.flick * (1 + st.pulse * 1.8) * (0.9 + Math.sin(t * 2.2) * 0.1);
    for (const gm of parts.glow) {
      if ((gm.m as THREE.MeshStandardMaterial).emissiveIntensity !== undefined && (gm.m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        (gm.m as THREE.MeshStandardMaterial).emissiveIntensity = gm.base * k;
      } else {
        (gm.m as THREE.MeshBasicMaterial).opacity = Math.min(1, gm.base * k);
      }
    }
    haloMat.opacity = 0.55 * Math.min(1.4, k);
    parts.halo.scale.setScalar(haloBase * (1 + st.pulse * 0.4));
    const s = 1 + st.pulse * 0.12;
    parts.heart.scale.setScalar(s);
    const shake = st.hp < 0.3 ? (0.3 - st.hp) * 0.12 : 0;
    parts.heart.position.set(
      heartBase.x + (Math.random() - 0.5) * shake,
      heartBase.y + Math.sin(t * 1.3) * parts.bob,
      heartBase.z + (Math.random() - 0.5) * shake,
    );
    parts.heart.rotation.y += dt * parts.spin;
    for (const c of crack1) c.visible = st.hp < 0.66;
    for (const c of crack2) c.visible = st.hp < 0.33;
  });
  p.light(0, Math.min(height * 0.7, 2), 0, col, 1.6 + L * 0.15, 3.5 + L * 0.4, 0.15);
  const prop = p.finish();
  return Object.assign(prop, {
    height,
    setHp(frac: number) { st.hp = Math.max(0, Math.min(1, frac)); },
    pulse() { st.pulse = 1; },
  });
}

function heartMat(p: Prop, color: number, intensity: number, list: CoreParts['glow'], opts: { transparent?: boolean; opacity?: number } = {}): THREE.MeshStandardMaterial {
  const m = p.local(emiMat(color, intensity, { rough: 0.25, ...opts }));
  list.push({ m, base: intensity });
  return m;
}

function glowLocal(p: Prop, color: number, opacity: number, list: CoreParts['glow']): THREE.MeshBasicMaterial {
  const m = p.local(glowMat(color, opacity, true));
  list.push({ m, base: opacity });
  return m;
}

// ---------- 1: Forgotten Cavern ----------
function buildL1(p: Prop, col: number, r: () => number): CoreParts {
  const g = p.group;
  const glow: CoreParts['glow'] = [];
  const stone = M.stone(), dark = M.stoneDark();
  tall(mesh(rockGeo(0.5, 3), stone, g, [0, 0.12, 0], undefined, [1.15, 0.55, 1.1]));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r() * 0.4;
    mesh(rockGeo(0.12 + r() * 0.12, 10 + i), i % 2 ? dark : stone, g, [Math.cos(a) * (0.62 + r() * 0.25), 0.06, Math.sin(a) * (0.62 + r() * 0.25)]);
  }
  // moss tufts
  const moss = stdMat(0x2f4a2a, { rough: 1 });
  for (let i = 0; i < 5; i++) mesh(rockGeo(0.07, 30 + i), moss, g, [Math.cos(i * 1.3) * 0.4, 0.27, Math.sin(i * 1.3) * 0.35], undefined, [1, 0.35, 1]);
  const cm = heartMat(p, col, 1.1, glow);
  const small = heartMat(p, col, 0.8, glow);
  crystalCluster(g, 0.42, 0.25, 2, small, 0.35, r);
  crystalCluster(g, -0.4, 0.3, 2, small, 0.3, r);
  crystalCluster(g, 0.1, -0.45, 2, small, 0.28, r);
  const heart = p.dyn(pivot(g, 0, 0.3, 0));
  const main = tall(mesh(crystalGeo(0.17, 0.8), cm, heart, [0, 0, 0], [0.12, 0, -0.08]));
  mesh(crystalGeo(0.08, 0.42), cm, heart, [0.14, 0, 0.03], [0.1, 0, -0.5]);
  mesh(crystalGeo(0.07, 0.36), cm, heart, [-0.12, 0, -0.04], [-0.2, 0, 0.55]);
  const halo = glowSprite(heart, col, 1.3, 0.55, [0, 0.45, 0]);
  motes(p, g, col, 6, 0.5, 1.2, 0.2, 0.05, 0.3, 11);
  void glowLocal;
  return { heart, glow, crackTargets: [main], halo, bob: 0, spin: 0 };
}

// ---------- 2: Monster Den ----------
function buildL2(p: Prop, col: number, r: () => number): CoreParts {
  const g = p.group;
  const glow: CoreParts['glow'] = [];
  const earth = stdMat(0x3a2e2a, { rough: 1 });
  mesh(lathe([[0, 0.28], [0.5, 0.26], [0.95, 0.14], [1.25, 0.02], [1.3, 0]], 12, 'denMound'), earth, g).receiveShadow = true;
  const bone = M.bone();
  // ribcage of giant bones around the crystal
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const pts = [
      new THREE.Vector3(ca * 1.05, 0.05, sa * 1.05),
      new THREE.Vector3(ca * 1.0, 0.7, sa * 1.0),
      new THREE.Vector3(ca * 0.75, 1.25, sa * 0.75),
      new THREE.Vector3(ca * 0.48, 1.55, sa * 0.48),
    ];
    tall(mesh(taperTube(pts, 0.07, 0.025, 6, 10, `rib${i}`), bone, g));
  }
  // tusks
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const tk = pivot(g, Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2);
    tk.rotation.y = -a + Math.PI / 2;
    tall(mesh(horn(0.9, 0.1, -0.9), M.bone(), tk, [0, 0, 0], [0, Math.PI, 0]));
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    skull(g, bone, [Math.cos(a) * 0.62, 0.17, Math.sin(a) * 0.62], 1.3, -a + Math.PI / 2 + Math.PI);
  }
  candle(p, g, 0.85, -0.55, 0.22, 1, 'green');
  candle(p, g, -0.8, 0.6, 0.18, 2, 'green');
  const cm = heartMat(p, col, 1.2, glow);
  const side = heartMat(p, col, 0.9, glow);
  const heart = p.dyn(pivot(g, 0, 0.26, 0));
  const main = tall(mesh(crystalGeo(0.24, 1.35), cm, heart));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const h = 0.55 + r() * 0.35;
    const c = mesh(crystalGeo(h * 0.18, h), side, heart, [Math.cos(a) * 0.17, -0.02, Math.sin(a) * 0.17]);
    c.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
  }
  const halo = glowSprite(heart, col, 1.8, 0.55, [0, 0.7, 0]);
  motes(p, g, col, 10, 0.6, 1.8, 0.25, 0.06, 0.2, 12);
  return { heart, glow, crackTargets: [main], halo, bob: 0, spin: 0.1 };
}

// ---------- shared carved dais ----------
function dais(g: THREE.Object3D, rad: number, mat: THREE.Material, trim: THREE.Material, seg = 8): void {
  mesh(cachedGeo(`dais1${rad}${seg}`, () => new THREE.CylinderGeometry(rad, rad + 0.06, 0.14, seg)), mat, g, [0, 0.07, 0], [0, Math.PI / seg, 0]).receiveShadow = true;
  mesh(cachedGeo(`dais2${rad}${seg}`, () => new THREE.CylinderGeometry(rad * 0.78, rad * 0.8, 0.14, seg)), mat, g, [0, 0.21, 0], [0, Math.PI / seg, 0]).receiveShadow = true;
  mesh(cachedGeo(`daisT${rad}${seg}`, () => new THREE.TorusGeometry(rad * 0.79, 0.018, 3, seg * 4)), trim, g, [0, 0.285, 0], [Math.PI / 2, 0, 0]);
  mesh(cachedGeo(`daisT2${rad}${seg}`, () => new THREE.TorusGeometry(rad + 0.01, 0.015, 3, seg * 4)), trim, g, [0, 0.145, 0], [Math.PI / 2, 0, 0]);
}

function chain(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, sag: number, mat: THREE.Material): void {
  const n = Math.ceil(a.distanceTo(b) / 0.075);
  const link = cachedGeo('chainLink', () => new THREE.TorusGeometry(0.035, 0.009, 3, 6));
  const prev = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const pnt = new THREE.Vector3().lerpVectors(a, b, u);
    pnt.y -= Math.sin(u * Math.PI) * sag;
    if (i > 0) {
      const m = mesh(link, mat, parent, [(pnt.x + prev.x) / 2, (pnt.y + prev.y) / 2, (pnt.z + prev.z) / 2]);
      m.lookAt(pnt);
      m.rotateY(Math.PI / 2);
      m.scale.set(1.35, 1, 1);
      if (i % 2) m.rotateX(Math.PI / 2);
    }
    prev.copy(pnt);
  }
}

// ---------- 3: Cursed Labyrinth ----------
function buildL3(p: Prop, col: number, r: () => number): CoreParts {
  const g = p.group;
  const glow: CoreParts['glow'] = [];
  const trim = heartMat(p, col, 1.0, glow);
  dais(g, 1.18, M.stone(), trim);
  const rd = p.dyn(runeDecal(g, 'runes', col, 1.75, 0.292, 0.6));
  const stoneL = M.stoneLight(), iron = M.ironDark();
  const heartY = 1.35;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * 1.12, z = sz * 1.12;
    mesh(cachedGeo('l3base', () => new THREE.BoxGeometry(0.3, 0.16, 0.3)), stoneL, g, [x, 0.08, z]);
    tall(mesh(cachedGeo('l3pil', () => new THREE.CylinderGeometry(0.1, 0.12, 1.55, 6)), M.stone(), g, [x, 0.93, z]));
    mesh(cachedGeo('l3cap', () => new THREE.BoxGeometry(0.28, 0.12, 0.28)), stoneL, g, [x, 1.75, z]);
    mesh(bipyramidGeo(0.06, 0.18, 4), trim, g, [x, 1.92, z]);
    chain(g, new THREE.Vector3(x * 0.95, 1.7, z * 0.95), new THREE.Vector3(x * 0.2, heartY, z * 0.2), 0.18, iron);
  }
  const heart = p.dyn(pivot(g, 0, heartY, 0));
  const cm = heartMat(p, col, 1.4, glow);
  const main = tall(mesh(bipyramidGeo(0.28, 1.05, 6), cm, heart));
  mesh(torus(0.2, 0.025, 4, 12), iron, heart, [0, 0, 0], [Math.PI / 2, 0, 0]);
  const halo = glowSprite(heart, col, 1.9, 0.55);
  // rotating rune rings
  const ringA = p.dyn(pivot(heart, 0, 0, 0));
  const ringB = p.dyn(pivot(heart, 0, 0, 0));
  const bandMat = p.local(new THREE.MeshBasicMaterial({ map: runeTex('band'), color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  glow.push({ m: bandMat, base: 0.9 });
  const bandGeo = cachedGeo('l3band', () => new THREE.CylinderGeometry(0.62, 0.62, 0.16, 32, 1, true));
  mesh(bandGeo, bandMat, ringA);
  mesh(torus(0.62, 0.01, 3, 40), glowLocal(p, col, 0.8, glow), ringA, [0, 0.08, 0], [Math.PI / 2, 0, 0]);
  mesh(bandGeo, bandMat, ringB, [0, 0, 0], undefined, [0.8, 1, 0.8]);
  ringA.rotation.x = 0.35;
  ringB.rotation.z = 1.1;
  p.anim((_dt, t) => {
    ringA.rotation.y = t * 0.6;
    ringB.rotation.y = -t * 0.8;
    ringB.rotation.x = Math.sin(t * 0.4) * 0.5;
    rd.rotation.z = t * 0.08;
  });
  motes(p, g, col, 12, 0.9, 2.0, 0.25, 0.06, 0.3, 13);
  void r;
  return { heart, glow, crackTargets: [main], halo, bob: 0.06, spin: 0.25 };
}

// ---------- 4: Abyssal Fortress ----------
function buildL4(p: Prop, col: number, r: () => number): CoreParts {
  const g = p.group;
  const glow: CoreParts['glow'] = [];
  const trim = heartMat(p, col, 1.2, glow);
  const obs = M.obsidian();
  dais(g, 1.25, obs, trim, 6);
  p.dyn(runeDecal(g, 'runes', col, 1.9, 0.292, 0.5));
  // obsidian spires
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const h = 1.5 + (i % 2) * 0.5 + r() * 0.2;
    const sp = pivot(g, Math.cos(a) * 1.12, 0, Math.sin(a) * 1.12);
    sp.rotation.set(Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12);
    tall(mesh(crystalGeo(0.17, h), obs, sp, [0, 0, 0], [0, r() * 3, 0]));
    mesh(crystalGeo(0.08, h * 0.55), obs, sp, [0.1, 0, 0.05], [0.2, 0, -0.35]);
    mesh(bipyramidGeo(0.04, 0.12, 4), trim, sp, [0, h + 0.05, 0]);
    mesh(cachedGeo(`vein${h.toFixed(2)}`, () => new THREE.BoxGeometry(0.015, h * 0.7, 0.015)), trim, sp, [0, h * 0.4, 0.14]);
  }
  // claw cage
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const pts = [new THREE.Vector3(ca * 0.55, 0.28, sa * 0.55), new THREE.Vector3(ca * 0.62, 0.9, sa * 0.62), new THREE.Vector3(ca * 0.5, 1.5, sa * 0.5), new THREE.Vector3(ca * 0.22, 1.95, sa * 0.22)];
    tall(mesh(taperTube(pts, 0.06, 0.012, 5, 10, `claw4${i}`), obs, g));
  }
  const heart = p.dyn(pivot(g, 0, 1.45, 0));
  const om = heartMat(p, col, 1.6, glow);
  const orb = mesh(cachedGeo('l4orb', () => new THREE.IcosahedronGeometry(0.34, 1)), om, heart);
  mesh(cachedGeo('l4orbIn', () => new THREE.IcosahedronGeometry(0.2, 0)), glowLocal(p, 0xe0e8ff, 0.9, glow), heart);
  const halo = glowSprite(heart, col, 2.2, 0.55);
  // orbiting shards
  const orbit = p.dyn(pivot(heart, 0, 0, 0));
  orbit.rotation.x = 0.4;
  const sm = heartMat(p, col, 1.2, glow);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    mesh(bipyramidGeo(0.045, 0.18, 4), sm, orbit, [Math.cos(a) * 0.62, Math.sin(i * 1.7) * 0.06, Math.sin(a) * 0.62], [0, -a, 0.4]);
  }
  p.anim((_dt, t) => { orbit.rotation.y = t * 0.9; });
  motes(p, g, col, 14, 1.0, 2.3, 0.28, 0.06, 0.3, 14);
  return { heart, glow, crackTargets: [orb], halo, bob: 0.05, spin: 0.2 };
}

// ---------- 5: Demonic Citadel ----------
function buildL5(p: Prop, col: number, r: () => number): CoreParts {
  const g = p.group;
  const glow: CoreParts['glow'] = [];
  const basalt = stdMat(0x1e1416, { rough: 0.85 });
  const lava = heartMat(p, 0xff4a14, 1.6, glow);
  dais(g, 1.32, basalt, lava, 8);
  // lava ring channel
  mesh(cachedGeo('l5lavaRing', () => new THREE.TorusGeometry(1.05, 0.07, 4, 40)), lava, g, [0, 0.29, 0], [Math.PI / 2, 0, 0], [1, 1, 0.3]);
  const cr = p.dyn(runeDecal(g, 'cracks', 0xff5a1a, 2.0, 0.293, 0.85));
  // horned spires curving inward
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const sp = pivot(g, Math.cos(a) * 1.15, 0.1, Math.sin(a) * 1.15);
    sp.rotation.y = Math.atan2(-Math.cos(a), -Math.sin(a));
    tall(mesh(horn(2.2, 0.17, 0.28), M.obsidian(), sp));
    // ring spikes on the horn
    for (let k = 0; k < 3; k++) mesh(cachedGeo('l5spk', () => new THREE.ConeGeometry(0.04, 0.2, 4)), M.obsidian(), sp, [0, 0.4 + k * 0.45, 0.06 + k * 0.12], [-0.6, 0, 0]);
    mesh(cachedGeo('l5vein', () => new THREE.BoxGeometry(0.02, 0.9, 0.02)), lava, sp, [0, 0.6, 0.15], [0.2, 0, 0]);
  }
  // smaller spikes ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    mesh(cachedGeo('l5spike', () => new THREE.ConeGeometry(0.07, 0.45, 5)), basalt, g, [Math.cos(a) * 0.85, 0.5, Math.sin(a) * 0.85], [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3]);
  }
  const heart = p.dyn(pivot(g, 0, 1.6, 0));
  const core = heartMat(p, col, 2.0, glow);
  const molten = mesh(cachedGeo('l5core', () => { const ge = new THREE.IcosahedronGeometry(0.4, 1); return ge; }), core, heart);
  mesh(cachedGeo('l5coreIn', () => new THREE.IcosahedronGeometry(0.26, 0)), glowLocal(p, 0xffd080, 0.9, glow), heart);
  // crust plates around the molten core
  const crust = p.dyn(pivot(heart, 0, 0, 0));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const y = (r() - 0.5) * 0.4;
    const m = mesh(rockGeo(0.16, 70 + i), basalt, crust, [Math.cos(a) * 0.42, y, Math.sin(a) * 0.42], undefined, [1, 1, 0.5]);
    m.lookAt(0, y, 0);
  }
  const halo = glowSprite(heart, col, 2.5, 0.6);
  // orbiting rock chunks
  const orbit = p.dyn(pivot(g, 0, 1.4, 0));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    mesh(rockGeo(0.12, 90 + i), basalt, orbit, [Math.cos(a) * 0.95, Math.sin(a * 2) * 0.2, Math.sin(a) * 0.95]);
    mesh(rockGeo(0.05, 95 + i), lava, orbit, [Math.cos(a) * 0.95, Math.sin(a * 2) * 0.2 - 0.08, Math.sin(a) * 0.95]);
  }
  // molten drips falling into the lava ring
  const drips: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) drips.push(p.dyn(mesh(cachedGeo('drip', () => new THREE.SphereGeometry(0.04, 5, 4)), lava, g, [0, -10, 0])));
  p.anim((_dt, t) => {
    crust.rotation.y = -t * 0.4;
    orbit.rotation.y = t * 0.3;
    cr.rotation.z = t * 0.03;
    molten.rotation.x = t * 0.2;
    for (let i = 0; i < drips.length; i++) {
      const u = ((t * 0.6 + i / 3) % 1);
      const a = i * 2.1;
      drips[i].position.set(Math.cos(a) * 0.25 * (1 + u), 1.4 - u * 1.1, Math.sin(a) * 0.25 * (1 + u));
      drips[i].scale.set(1, 1 + u, 1);
    }
  });
  motes(p, g, 0xff7a2a, 22, 1.1, 2.6, 0.4, 0.06, 0.3, 15);
  return { heart, glow, crackTargets: [molten], halo, bob: 0.05, spin: 0.15 };
}

// ---------- 6: Netherworld Dominion ----------
function buildL6(p: Prop, col: number, r: () => number): CoreParts {
  const g = p.group;
  const glow: CoreParts['glow'] = [];
  const trim = heartMat(p, col, 1.4, glow);
  dais(g, 1.4, M.obsidian(), trim, 8);
  const voidMat = p.local(new THREE.MeshBasicMaterial({ map: runeTex('void'), color: 0xb030ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  glow.push({ m: voidMat, base: 0.9 });
  const vd = p.dyn(mesh(cachedGeo('plane1', () => new THREE.PlaneGeometry(1, 1)), voidMat, g, [0, 0.293, 0], [-Math.PI / 2, 0, 0], [2.1, 2.1, 1]));
  const vd2 = p.dyn(runeDecal(g, 'runes', col, 2.6, 0.15, 0.5));
  vd2.position.y = 0.152;
  // crown of spires leaning inward
  const spireMat = stdMat(0x1a0f24, { rough: 0.3, metal: 0.5 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const h = 2.4 + (i % 2) * 0.35;
    const pts = [new THREE.Vector3(ca * 1.22, 0.1, sa * 1.22), new THREE.Vector3(ca * 1.3, h * 0.4, sa * 1.3), new THREE.Vector3(ca * 1.36, h * 0.8, sa * 1.36), new THREE.Vector3(ca * 1.52, h, sa * 1.52)];
    tall(mesh(taperTube(pts, 0.12, 0.015, 6, 12, `crown${i}`), spireMat, g));
    mesh(bipyramidGeo(0.05, 0.16, 4), trim, g, [ca * 1.52, h + 0.06, sa * 1.52]);
    mesh(cachedGeo('l6band', () => new THREE.TorusGeometry(0.1, 0.02, 3, 8)), trim, g, [ca * 1.3, 0.9, sa * 1.3], [Math.PI / 2, 0, 0]);
  }
  const heart = p.dyn(pivot(g, 0, 1.75, 0));
  const cm = heartMat(p, col, 1.5, glow, { transparent: true, opacity: 0.92 });
  const main = tall(mesh(bipyramidGeo(0.44, 1.7, 8), cm, heart));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    mesh(bipyramidGeo(0.12, 0.6, 5), cm, heart, [Math.cos(a) * 0.38, -0.35, Math.sin(a) * 0.38], [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6]);
  }
  // the eye: camera-facing iris inside the crystal
  const eyeMat = p.local(new THREE.SpriteMaterial({ map: runeTex('eye'), color: 0xffb0ff, transparent: true, depthTest: false, toneMapped: false }));
  const eye = new THREE.Sprite(eyeMat);
  eye.scale.set(0.7, 0.7, 1);
  eye.renderOrder = 10;
  heart.add(eye);
  const halo = glowSprite(heart, col, 3.0, 0.6);
  // orbiting rings on different axes
  const rings: THREE.Group[] = [];
  const ringCols = [col, 0x9a5cff, 0xffd0ff];
  for (let i = 0; i < 3; i++) {
    const rg = p.dyn(pivot(g, 0, 1.75, 0));
    rg.rotation.set(0.5 + i * 0.6, i * 1.1, i * 0.4);
    mesh(torus(0.85 + i * 0.15, 0.014, 3, 48), glowLocal(p, ringCols[i], 0.85, glow), rg);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      mesh(bipyramidGeo(0.035, 0.1, 4), trim, rg, [Math.cos(a) * (0.85 + i * 0.15), Math.sin(a) * (0.85 + i * 0.15), 0]);
    }
    rings.push(rg);
  }
  p.anim((_dt, t) => {
    vd.rotation.z = -t * 0.4;
    vd2.rotation.z = t * 0.1;
    for (let i = 0; i < rings.length; i++) rings[i].rotateZ(_dt * (0.5 + i * 0.25) * (i % 2 ? -1 : 1));
    const blink = Math.max(0, Math.sin(t * 0.35) - 0.97) * 30;
    eye.scale.set(0.7, 0.7 * Math.max(0.08, 1 - blink), 1);
  });
  motes(p, g, 0xff7aff, 26, 1.2, 3.0, 0.35, 0.07, 0.3, 16);
  void r;
  return { heart, glow, crackTargets: [main], halo, bob: 0.07, spin: 0.18 };
}

// kept for API symmetry with other prop files
export const CORE_TOP = CORE_HEIGHT;
void flame;
