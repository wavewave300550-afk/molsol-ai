// Dungeon entrance, wall torches and small clutter.
import * as THREE from 'three';
import { cachedGeo, glowMat, lathe, mesh, pivot, rbox, rng, stdMat, taperTube } from './common';
import {
  M, Prop, bone, candle, crystalCluster, crystalMat, emiMat, flame, glowSprite, motes, rockGeo, skull, tall,
} from './props-common';
import type { PropModel } from './types';

export function createEntranceModel(): PropModel {
  const p = new Prop();
  const g = p.group;
  const r = rng(404);
  const stone = M.stone(), stoneL = M.stoneLight(), dark = M.stoneDark();
  // landing slab
  mesh(rbox(0.96, 0.05, 0.9, 0.02), stoneL, g, [0, 0.025, 0.05]).receiveShadow = true;
  // stairs climbing toward -Z (the surface)
  const steps = 7;
  for (let i = 0; i < steps; i++) {
    const h = 0.17 * (i + 1);
    const m = mesh(rbox(0.9, h, 0.2, 0.02), i % 2 ? stone : stoneL, g, [0, h / 2, -0.4 - i * 0.18]);
    m.receiveShadow = true;
  }
  // side walls along the stairs
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = -0.45 - i * 0.32;
      tall(mesh(rbox(0.18, 1.55 + i * 0.12, 0.34, 0.03), i % 2 ? dark : stone, g, [sx * 0.54, (1.55 + i * 0.12) / 2, z]));
    }
  }
  // the arch
  for (const sx of [-1, 1]) {
    tall(mesh(rbox(0.26, 1.45, 0.3, 0.04), stoneL, g, [sx * 0.55, 0.725, -0.22]));
    mesh(rbox(0.34, 0.14, 0.36, 0.03), stone, g, [sx * 0.55, 0.07, -0.22]);
    mesh(rbox(0.32, 0.1, 0.34, 0.03), stone, g, [sx * 0.55, 1.47, -0.22]);
  }
  const arch = tall(mesh(cachedGeo('entArch', () => new THREE.TorusGeometry(0.55, 0.13, 5, 12, Math.PI)), stoneL, g, [0, 1.45, -0.22], undefined, [1, 0.75, 1.6]));
  void arch;
  // pediment with horns and a glowing skull keystone
  tall(mesh(rbox(0.5, 0.3, 0.32, 0.04), stone, g, [0, 1.95, -0.24]));
  skull(g, M.bone(), [0, 1.84, -0.07], 1.5, 0, emiMat(0xff5a2a, 2));
  for (const sx of [-1, 1]) {
    const h = mesh(taperTube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(sx * 0.2, 0.12, 0), new THREE.Vector3(sx * 0.38, 0.38, 0.04), new THREE.Vector3(sx * 0.42, 0.62, 0.12)], 0.07, 0.008, 6, 10, `entHorn${sx}`), M.bone(), g, [sx * 0.22, 2.0, -0.24]);
    h.castShadow = true;
  }
  // hanging roots / vines over the arch
  const vine = stdMat(0x2c3a22, { rough: 1 });
  for (let i = 0; i < 5; i++) {
    const x = -0.4 + i * 0.2 + (r() - 0.5) * 0.06;
    const len = 0.25 + r() * 0.35;
    mesh(taperTube([new THREE.Vector3(0, 0, 0), new THREE.Vector3((r() - 0.5) * 0.05, -len * 0.5, 0.02), new THREE.Vector3((r() - 0.5) * 0.08, -len, 0.04)], 0.018, 0.004, 4, 6, `vine${i}`), vine, g, [x, 1.72 - Math.abs(x) * 0.4, -0.05]);
  }
  // torches on the pillars
  for (const sx of [-1, 1]) {
    const t = pivot(g, sx * 0.55, 0.9, -0.05);
    mesh(rbox(0.1, 0.14, 0.04, 0.01), M.iron(), t, [0, 0, -0.01]);
    mesh(cachedGeo('entTorch', () => new THREE.CylinderGeometry(0.025, 0.018, 0.22, 6)), M.woodDark(), t, [0, 0.06, 0.07], [0.35, 0, 0]);
    mesh(lathe([[0.01, 0], [0.045, 0.02], [0.055, 0.07], [0.04, 0.07]], 7, 'torchCup'), M.iron(), t, [0, 0.15, 0.1], [0.35, 0, 0]);
    flame(p, t, 0, 0.22, 0.13, 0.95, 'fire', sx + 2);
    p.light(sx * 0.55, 1.15, 0.15, 0xff8a3a, 0.9, 3, 0.6);
  }
  // pale shaft of daylight down the stairs
  const shaftMat = new THREE.MeshBasicMaterial({ color: 0xb8d4ff, transparent: true, opacity: 0.04, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  p.own(shaftMat);
  const shaft = p.dyn(pivot(g, 0, 1.6, -0.9));
  shaft.rotation.x = -0.75;
  for (let i = 0; i < 3; i++) {
    mesh(cachedGeo(`shaft${i}`, () => new THREE.CylinderGeometry(0.22 + i * 0.06, 0.4 + i * 0.1, 2.6, 10, 1, true)), shaftMat, shaft);
  }
  motes(p, g, 0xdde8ff, 10, 0.4, 1.8, 0.08, 0.035, 0.1, 41);
  glowSprite(g, 0xb8d4ff, 1.6, 0.18, [0, 0.4, -0.3]);
  // rubble and bones at the foot of the stairs
  for (let i = 0; i < 5; i++) mesh(rockGeo(0.05 + r() * 0.05, 200 + i), dark, g, [(r() - 0.5) * 0.8, 0.03, 0.25 + r() * 0.2]);
  bone(g, M.bone(), [0.25, 0.01, 0.3], 0.22, 0.6);
  skull(g, M.bone(), [-0.3, 0.0, 0.32], 0.9, 0.8);
  p.anim((_dt, t) => { shaftMat.opacity = 0.035 + Math.sin(t * 0.7) * 0.01; });
  p.light(0, 0.5, 0.1, 0xa8c8ff, 0.55, 2.5);
  return p.finish();
}

export function createWallTorch(): PropModel {
  const p = new Prop();
  const g = p.group;
  const iron = M.iron();
  mesh(rbox(0.12, 0.2, 0.03, 0.01), iron, g, [0, 0.8, 0.015]);
  mesh(cachedGeo('wtArm', () => new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5)), iron, g, [0, 0.78, 0.08], [Math.PI / 2 - 0.4, 0, 0]);
  mesh(cachedGeo('wtRing', () => new THREE.TorusGeometry(0.03, 0.008, 3, 8)), iron, g, [0, 0.84, 0.15], [Math.PI / 2 - 0.35, 0, 0]);
  const torch = pivot(g, 0, 0.84, 0.15);
  torch.rotation.x = 0.35;
  mesh(cachedGeo('wtStick', () => new THREE.CylinderGeometry(0.022, 0.016, 0.26, 6)), M.woodDark(), torch, [0, 0.02, 0]);
  mesh(lathe([[0.012, 0], [0.042, 0.02], [0.05, 0.075], [0.036, 0.075]], 7, 'wtCup'), iron, torch, [0, 0.12, 0]);
  mesh(cachedGeo('wtWrap', () => new THREE.CylinderGeometry(0.03, 0.03, 0.05, 6)), M.leather(), torch, [0, 0.16, 0]);
  flame(p, torch, 0, 0.18, 0, 0.95, 'fire', Math.random() * 10);
  p.light(0, 1.05, 0.3, 0xff8a3a, 1.0, 3.2, 0.6);
  return p.finish();
}

export type ClutterKind = 'bones' | 'rubble' | 'mushrooms' | 'stalagmite' | 'crystals' | 'candles';

export function createClutter(kind: ClutterKind, seed: number): PropModel {
  const p = new Prop();
  const g = p.group;
  const r = rng(seed * 31 + 5);
  g.rotation.y = r() * Math.PI * 2;
  switch (kind) {
    case 'bones': {
      const b = M.bone();
      for (let i = 0; i < 3; i++) bone(g, b, [(r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3], 0.16 + r() * 0.1, r() * 6);
      skull(g, b, [(r() - 0.5) * 0.15, 0, (r() - 0.5) * 0.15], 0.9 + r() * 0.3, r() * 6);
      if (r() < 0.5) mesh(cachedGeo('ribs', () => new THREE.TorusGeometry(0.06, 0.01, 3, 8, Math.PI)), b, g, [0.1, 0.02, -0.08], [Math.PI / 2, 0, r()]);
      break;
    }
    case 'rubble': {
      const n = 4 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const s = 0.04 + r() * 0.08;
        mesh(rockGeo(s, Math.floor(r() * 300)), i % 2 ? M.stone() : M.stoneDark(), g, [(r() - 0.5) * 0.35, s * 0.4, (r() - 0.5) * 0.35]).castShadow = s > 0.07;
      }
      break;
    }
    case 'mushrooms': {
      const cols = [0x3de0d0, 0x7a5cff, 0x4dff9a];
      const col = cols[Math.floor(r() * cols.length)];
      const cap = emiMat(col, 0.9);
      const stem = stdMat(0xcfc6b0, { rough: 0.9 });
      const n = 3 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const s = 0.5 + r() * 0.8;
        const x = (r() - 0.5) * 0.3, z = (r() - 0.5) * 0.3;
        const m = pivot(g, x, 0, z);
        m.scale.setScalar(s);
        m.rotation.set((r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3);
        mesh(cachedGeo('mStem', () => new THREE.CylinderGeometry(0.018, 0.026, 0.14, 6)), stem, m, [0, 0.07, 0]);
        mesh(cachedGeo('mCap', () => new THREE.SphereGeometry(0.06, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)), cap, m, [0, 0.13, 0], undefined, [1, 0.7, 1]);
        mesh(cachedGeo('mGill', () => new THREE.CircleGeometry(0.058, 8)), glowMat(col, 0.7), m, [0, 0.13, 0], [Math.PI / 2, 0, 0]);
      }
      glowSprite(g, col, 0.6, 0.35, [0, 0.12, 0]);
      p.light(0, 0.2, 0, col, 0.3, 1.2);
      break;
    }
    case 'stalagmite': {
      const n = 1 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const h = (i === 0 ? 0.5 : 0.25) + r() * 0.2;
        const rad = h * 0.28;
        const geo = cachedGeo(`stal${h.toFixed(2)}`, () => lathe([[0, 0], [rad, 0], [rad * 0.85, h * 0.2], [rad * 0.5, h * 0.55], [rad * 0.2, h * 0.85], [0, h]], 7));
        tall(mesh(geo, i % 2 ? M.stoneDark() : M.stone(), g, [(r() - 0.5) * 0.25 * i, 0, (r() - 0.5) * 0.25 * i], [(r() - 0.5) * 0.15, r() * 3, (r() - 0.5) * 0.15]));
      }
      break;
    }
    case 'crystals': {
      const col = r() < 0.5 ? 0xb04dff : 0x3de0ff;
      crystalCluster(g, 0, 0, 3 + Math.floor(r() * 3), crystalMat(col, 0.7), 0.3 + r() * 0.15, r);
      glowSprite(g, col, 0.55, 0.35, [0, 0.15, 0]);
      p.light(0, 0.25, 0, col, 0.35, 1.4);
      break;
    }
    case 'candles': {
      for (let i = 0; i < 3; i++) candle(p, g, (r() - 0.5) * 0.22, (r() - 0.5) * 0.22, 0.07 + r() * 0.12, seed + i);
      p.light(0, 0.25, 0, 0xffa050, 0.35, 1.3, 0.4);
      break;
    }
  }
  return p.finish();
}
