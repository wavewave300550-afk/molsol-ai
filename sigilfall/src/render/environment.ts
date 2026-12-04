/**
 * Diorama environments: sky dome, sculpted ground, themed props and ambient particles.
 * Each theme is built into a handful of merged meshes (cheap on iPhone GPUs).
 */
import * as THREE from 'three';
import type { EnvTheme } from '../data/campaign';
import { G, RigBuilder, shadeHex } from './models/builder';
import type { Fx } from './vfx/effects';
import { magicCircleTexture } from './vfx/effects';

interface ThemeDef {
  sky: [number, number, number]; // zenith, horizon, ground-haze
  fog: [number, number, number]; // colour, near, far
  hemi: [number, number, number];
  sun: [number, number];
  sunDir: [number, number, number];
  ground: [number, number, number]; // centre, outer, patch
  ambient: { color: number; color2: number; kind: 'fireflies' | 'embers' | 'motes' | 'wisps' | 'stars' | 'petals' };
  stars?: boolean;
}

export const THEMES: Record<EnvTheme, ThemeDef> = {
  verdant: { sky: [0x5e9be0, 0xcfe8ff, 0xf6e7c8], fog: [0xbcd8e8, 22, 60], hemi: [0xe6f2ff, 0x5c6a3a, 1.35], sun: [0xfff1d8, 2.4], sunDir: [-6, 12, 7], ground: [0x86a85a, 0x5f8a3e, 0x9ab868], ambient: { color: 0xfff6a0, color2: 0xb8ff8a, kind: 'fireflies' } },
  cinder: { sky: [0x2a0f14, 0xb8442a, 0xffa060], fog: [0x6a2a20, 18, 55], hemi: [0xffb08a, 0x3a1a14, 1.1], sun: [0xffc090, 2.2], sunDir: [5, 10, 6], ground: [0x5a4038, 0x2e2220, 0x6e4a3a], ambient: { color: 0xffa040, color2: 0xff3010, kind: 'embers' } },
  gloam: { sky: [0x101a2e, 0x3a5a6a, 0x6a8a8a], fog: [0x2a4048, 12, 45], hemi: [0x9ad8e0, 0x1a2a2a, 1.0], sun: [0xb8e8ff, 1.5], sunDir: [-4, 11, 5], ground: [0x3e5a4a, 0x22342e, 0x4a6a58], ambient: { color: 0x7ff6ff, color2: 0x2a8a9a, kind: 'wisps' }, stars: true },
  twilight: { sky: [0x2a1d4a, 0xd88aa0, 0xffd89a], fog: [0x8a6a8a, 20, 58], hemi: [0xffe6d0, 0x3a2a4a, 1.2], sun: [0xffe0b0, 2.3], sunDir: [-5, 11, 6], ground: [0xd8cfc0, 0x8a7a8a, 0xb8a8b8], ambient: { color: 0xffe9a0, color2: 0xc07bff, kind: 'motes' } },
  rift: { sky: [0x05030f, 0x2a1050, 0x7a2a8a], fog: [0x1a0a30, 16, 55], hemi: [0xc0a0ff, 0x1a0a2a, 1.1], sun: [0xe0c8ff, 2.0], sunDir: [4, 11, 6], ground: [0x3a2a5a, 0x1a1030, 0x5a3a7a], ambient: { color: 0xff58d2, color2: 0x7ff3ff, kind: 'stars' }, stars: true },
  tower: { sky: [0x0a0f2a, 0x34407a, 0x8a7ab0], fog: [0x2a2f5a, 20, 60], hemi: [0xd0d8ff, 0x2a2a3a, 1.2], sun: [0xf0e8ff, 2.1], sunDir: [-5, 12, 6], ground: [0x8a8aa0, 0x4a4a62, 0x9a9ab8], ambient: { color: 0x9fd8ff, color2: 0xffffff, kind: 'motes' }, stars: true },
  altar: { sky: [0x0c0a24, 0x3a2a6a, 0xb08ac0], fog: [0x241a40, 14, 50], hemi: [0xd8c8ff, 0x1a142a, 1.15], sun: [0xfff0e0, 2.0], sunDir: [-3, 12, 6], ground: [0x5a5070, 0x2a2440, 0x6a6088], ambient: { color: 0xffe27a, color2: 0x7ff3ff, kind: 'motes' }, stars: true },
};

export interface Environment {
  group: THREE.Group;
  theme: EnvTheme;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  baseSun: number;
  baseHemi: number;
  update(dt: number, t: number, fx: Fx | null): void;
  dispose(): void;
}

function skyDome(c: [number, number, number], stars: boolean): THREE.Object3D {
  const g = new THREE.SphereGeometry(90, 24, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { cTop: { value: new THREE.Color(c[0]) }, cMid: { value: new THREE.Color(c[1]) }, cBot: { value: new THREE.Color(c[2]) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 cTop; uniform vec3 cMid; uniform vec3 cBot; varying vec3 vP;
      void main(){ float h = vP.y; vec3 col = h > 0.0 ? mix(cMid, cTop, pow(h, 0.55)) : mix(cMid, cBot, pow(-h, 0.5));
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
      }`,
  });
  const grp = new THREE.Group();
  const dome = new THREE.Mesh(g, m);
  dome.renderOrder = -10;
  grp.add(dome);
  if (stars) {
    const n = 500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 0.9);
      pos.set([Math.sin(ph) * Math.cos(th) * 80, Math.cos(ph) * 80, Math.sin(ph) * Math.sin(th) * 80], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    grp.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, sizeAttenuation: true, fog: false, transparent: true, opacity: 0.85 })));
  }
  return grp;
}

function noise2(x: number, z: number): number {
  return Math.sin(x * 0.31 + Math.sin(z * 0.23) * 1.7) * 0.5 + Math.sin(z * 0.27 + x * 0.13) * 0.35 + Math.sin(x * 0.9 + z * 1.1) * 0.15;
}

function groundMesh(th: ThemeDef, theme: EnvTheme): THREE.Mesh {
  const g = new THREE.CircleGeometry(40, 72, 0, Math.PI * 2);
  // add radial rings for displacement
  const geo = new THREE.PlaneGeometry(80, 80, 80, 80);
  geo.rotateX(-Math.PI / 2);
  g.dispose();
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const cA = new THREE.Color(th.ground[0]), cB = new THREE.Color(th.ground[1]), cC = new THREE.Color(th.ground[2]);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    // flat battle area, rolling terrain outside
    const d = Math.hypot(x / 1.5, z);
    const edge = THREE.MathUtils.smoothstep(d, 9, 20);
    let y = noise2(x, z) * 1.2 * edge + edge * edge * 2.5;
    if (theme === 'tower' || theme === 'altar') y = d > 13 ? -30 : 0;
    pos.setY(i, y);
    const n = noise2(x * 2.3, z * 2.1) * 0.5 + 0.5;
    tmp.copy(cA).lerp(cB, Math.min(1, edge * 1.2 + 0.15)).lerp(cC, n * 0.35 * (1 - edge));
    if (theme === 'twilight' && d < 11) {
      const checker = (Math.floor(x / 1.6) + Math.floor(z / 1.6)) & 1;
      tmp.copy(checker ? cA : cC).multiplyScalar(0.92 + n * 0.12);
    }
    if (theme === 'tower' || theme === 'altar') {
      const ring = Math.floor(d / 1.6) & 1;
      tmp.copy(ring ? cA : cC).multiplyScalar(0.85 + n * 0.15);
      if (d > 12) tmp.copy(cB);
    }
    col.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.receiveShadow = true;
  return m;
}

/** Keep props out of the battle lane and out of the camera foreground. */
function propSpot(rnd: () => number, minR = 10, maxR = 30): [number, number] {
  for (let k = 0; k < 30; k++) {
    const a = rnd() * Math.PI * 2;
    const r = minR + rnd() * (maxR - minR);
    const x = Math.cos(a) * r * 1.35, z = Math.sin(a) * r;
    if (z > 3 && Math.abs(x) < 16) continue; // foreground
    if (Math.abs(x) < 10 && Math.abs(z) < 5.5) continue; // battle lane
    return [x, z];
  }
  return [0, -20];
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0) / 4294967296);
}

function buildProps(theme: EnvTheme): THREE.Group {
  const rb = new RigBuilder();
  const R = rng(theme.length * 977 + 13);
  const add = (geo: THREE.BufferGeometry, col: number, pos: [number, number, number], o: Parameters<RigBuilder['add']>[3] = {}) => rb.add('root', geo, col, { ...o, pos });
  const yAt = (x: number, z: number) => {
    const d = Math.hypot(x / 1.5, z);
    const e = THREE.MathUtils.smoothstep(d, 9, 20);
    return noise2(x, z) * 1.2 * e + e * e * 2.5;
  };
  const tree = (x: number, z: number, s: number, leaf: number, trunk: number) => {
    const y = yAt(x, z);
    add(G.cyl(0.18 * s, 0.28 * s, 1.6 * s, 7), trunk, [x, y + 0.8 * s, z]);
    add(G.ico(1.1 * s, 1), leaf, [x, y + 2.2 * s, z], { scl: [1, 0.85, 1] });
    add(G.ico(0.8 * s, 1), shadeHex(leaf, 0.12), [x + 0.5 * s, y + 2.7 * s, z + 0.2 * s]);
    add(G.ico(0.7 * s, 1), shadeHex(leaf, -0.1), [x - 0.55 * s, y + 2.5 * s, z - 0.2 * s]);
  };
  const pine = (x: number, z: number, s: number, leaf: number) => {
    const y = yAt(x, z);
    add(G.cyl(0.12 * s, 0.18 * s, 0.8 * s, 6), 0x5a3a24, [x, y + 0.4 * s, z]);
    for (let i = 0; i < 3; i++) add(G.cone((1.0 - i * 0.25) * s, 1.3 * s, 8), shadeHex(leaf, i * 0.06), [x, y + (1.2 + i * 0.75) * s, z]);
  };
  const rock = (x: number, z: number, s: number, col: number) => add(G.ico(s, 0), col, [x, yAt(x, z) + s * 0.35, z], { scl: [1.2, 0.75, 1], rot: [R(), R() * 3, R()] });

  switch (theme) {
    case 'verdant': {
      for (let i = 0; i < 26; i++) { const [x, z] = propSpot(R, 11, 32); (R() < 0.5 ? tree : (a: number, b: number, s: number, l: number) => pine(a, b, s, l))(x, z, 0.9 + R() * 0.8, [0x4f8f3a, 0x5fa040, 0x3f7a3a][i % 3], 0x6b4a2b); }
      for (let i = 0; i < 18; i++) { const [x, z] = propSpot(R, 9, 22); rock(x, z, 0.3 + R() * 0.5, 0x8a8a80); }
      for (let i = 0; i < 40; i++) { const [x, z] = propSpot(R, 9, 18); add(G.sphere(0.08, 5, 4), [0xffe14a, 0xff8ab0, 0xffffff, 0x9fd8ff][i % 4], [x, yAt(x, z) + 0.12, z], { kind: 'glow' }); }
      // ruined arch behind the battlefield
      for (const sx of [-1, 1]) add(G.box(0.9, 4.2, 0.9, 0.1), 0xa8a294, [sx * 2.6, 2.1, -9]);
      add(G.box(6.6, 0.8, 1.0, 0.1), 0xb8b2a4, [0, 4.4, -9], { rot: [0, 0, 0.05] });
      for (let i = 0; i < 6; i++) add(G.ico(0.4, 0), 0x5fa040, [-2.6 + i * 1.0, 4.9, -9], { scl: [1, 0.6, 1] });
      for (let i = 0; i < 4; i++) add(G.ico(9 + i * 2, 1), shadeHex(0x4f7a4a, -0.1 * i), [-30 + i * 22, -4, -45 - i * 4], { scl: [1.6, 0.6, 1] });
      break;
    }
    case 'cinder': {
      for (let i = 0; i < 24; i++) { const [x, z] = propSpot(R, 10, 30); add(G.cone(0.6 + R() * 0.8, 2 + R() * 4, 6), [0x3a2a26, 0x2a201e, 0x4a3430][i % 3], [x, yAt(x, z) + 1.5, z], { rot: [R() * 0.2, R() * 3, R() * 0.2] }); }
      for (let i = 0; i < 10; i++) { const [x, z] = propSpot(R, 9, 22); add(G.cyl(1 + R(), 1.2 + R(), 0.05, 10), 0xff6a20, [x, yAt(x, z) + 0.05, z], { kind: 'glow', scl: [1.4, 1, 1] }); }
      for (let i = 0; i < 12; i++) { const [x, z] = propSpot(R, 9, 22); add(G.oct(0.4 + R() * 0.3), 0x1a1020, [x, yAt(x, z) + 0.5, z], { scl: [0.6, 1.8, 0.6], rot: [R() * 0.5, 0, R() * 0.5] }); }
      add(G.cone(14, 18, 10), 0x2a1a18, [10, 4, -50]);
      add(G.cyl(2.5, 3, 1, 10), 0xff7a30, [10, 13, -50], { kind: 'glow' });
      add(G.cone(10, 12, 9), 0x3a2220, [-25, 2, -42]);
      for (let i = 0; i < 6; i++) { const [x, z] = propSpot(R, 10, 18); add(G.taper([[0, 0, 0], [0.3, 1.2, 0], [-0.2, 2.2, 0.2], [0.6, 2.8, 0]], 0.18, 0.04), 0x2a1d18, [x, yAt(x, z), z]); }
      break;
    }
    case 'gloam': {
      for (let i = 0; i < 18; i++) {
        const [x, z] = propSpot(R, 10, 28);
        const y = yAt(x, z);
        const s = 0.8 + R() * 0.8;
        add(G.taper([[0, 0, 0], [0.2 * s, 1.5 * s, 0], [-0.3 * s, 2.6 * s, 0.2], [0.5 * s, 3.4 * s, -0.2]], 0.25 * s, 0.05), 0x2a2a30, [x, y, z]);
        add(G.taper([[0, 0, 0], [0.8 * s, 0.4 * s, 0.1], [1.3 * s, 0.2 * s, 0.2]], 0.08 * s, 0.02), 0x2a2a30, [x - 0.2 * s, y + 2.3 * s, z]);
      }
      for (let i = 0; i < 9; i++) { const [x, z] = propSpot(R, 9, 22); add(G.cyl(1.2 + R() * 1.5, 1.4 + R() * 1.5, 0.04, 14), 0x1a3a40, [x, yAt(x, z) + 0.04, z], { scl: [1.5, 1, 1], shade: 0 }); }
      for (let i = 0; i < 8; i++) {
        const [x, z] = propSpot(R, 9, 20);
        const y = yAt(x, z);
        add(G.cyl(0.06, 0.08, 2, 5), 0x3a3028, [x, y + 1, z]);
        add(G.box(0.3, 0.36, 0.3, 0.2), 0x3a3a40, [x, y + 2.1, z]);
        add(G.sphere(0.13, 8, 6), 0x9ff8ff, [x, y + 2.1, z], { kind: 'glow' });
      }
      for (let i = 0; i < 30; i++) { const [x, z] = propSpot(R, 9, 20); add(G.cone(0.05, 0.9 + R() * 0.6, 4), 0x5a6a3a, [x, yAt(x, z) + 0.45, z]); }
      add(G.box(3, 9, 3, 0.05), 0x4a4a52, [-6, 3.5, -16], { rot: [0, 0.4, 0.12] });
      add(G.cone(2.4, 3, 4), 0x2a3038, [-5.6, 9.2, -16], { rot: [0, 0.4 + Math.PI / 4, 0.12] });
      break;
    }
    case 'twilight': {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const x = Math.cos(a) * 15, z = Math.sin(a) * 9 - 2;
        if (z > 3 && Math.abs(x) < 16) continue;
        const hgt = 3 + (i % 3) * 2.5;
        add(G.cyl(0.6, 0.7, hgt, 10), 0xe8e0d4, [x, hgt / 2, z]);
        add(G.box(1.6, 0.4, 1.6, 0.1), 0xd8d0c4, [x, hgt + 0.2, z]);
      }
      for (let i = 0; i < 5; i++) {
        const x = -12 + i * 6;
        add(G.box(2.2, 5, 0.3, 0.05), [0xffb04a, 0xc07bff, 0x7fc8ff, 0xff6a8a, 0xffe27a][i], [x, 5, -18], { kind: 'glow' });
        add(G.box(2.8, 6, 0.6, 0.05), 0xb8a8a0, [x, 5, -18.4]);
      }
      add(G.box(34, 12, 1, 0.02), 0x8a7a88, [0, 6, -19]);
      for (let i = 0; i < 8; i++) { const [x, z] = propSpot(R, 10, 16); const y = 0; add(G.cyl(0.25, 0.35, 1.1, 8), 0xc8b898, [x, y + 0.55, z]); add(G.sphere(0.25, 8, 6), i % 2 ? 0xffe27a : 0xc07bff, [x, y + 1.25, z], { kind: 'glow' }); }
      for (let i = 0; i < 10; i++) { const [x, z] = propSpot(R, 9, 20); add(G.box(1 + R(), 0.5, 0.8, 0.1), 0xd8d0c4, [x, 0.25, z], { rot: [R() * 0.3, R() * 3, R() * 0.4] }); }
      break;
    }
    case 'rift': {
      for (let i = 0; i < 12; i++) {
        const x = (R() - 0.5) * 70, z = -18 - R() * 30, y = 4 + R() * 14, s = 1 + R() * 2.5;
        add(G.cone(s, s * 2.2, 7), 0x3a2a5a, [x, y, z], { rot: [Math.PI, R() * 3, 0] });
        add(G.cyl(s, s * 0.95, 0.4, 7), 0x6a4a8a, [x, y + s * 1.1, z]);
        add(G.oct(s * 0.35), i % 2 ? 0xff58d2 : 0x7ff3ff, [x, y + s * 1.6, z], { kind: 'glow', scl: [0.6, 1.6, 0.6] });
      }
      for (let i = 0; i < 22; i++) { const [x, z] = propSpot(R, 9, 24); add(G.oct(0.3 + R() * 0.6), i % 2 ? 0xff58d2 : 0x7ff3ff, [x, yAt(x, z) + 0.5, z], { kind: 'glow', scl: [0.55, 1.9, 0.55], rot: [R() * 0.6, R() * 3, R() * 0.6] }); }
      for (let i = 0; i < 14; i++) { const [x, z] = propSpot(R, 9, 22); rock(x, z, 0.4 + R() * 0.6, 0x2a2040); }
      for (let i = 0; i < 10; i++) { const [x, z] = propSpot(R, 9, 18); add(G.box(0.08, 0.02, 2 + R() * 3, 0), 0xff58d2, [x, yAt(x, z) + 0.03, z], { kind: 'glow', rot: [0, R() * 3, 0] }); }
      break;
    }
    case 'tower':
    case 'altar': {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        const x = Math.cos(a) * 12.5, z = Math.sin(a) * 12.5;
        if (z > 4 && Math.abs(x) < 14) continue;
        const hgt = theme === 'tower' ? 6 : 4.5;
        add(G.cyl(0.5, 0.6, hgt, 8), 0x9a98b0, [x, hgt / 2, z]);
        add(G.oct(0.45), theme === 'tower' ? 0x9fd8ff : 0xffe27a, [x, hgt + 0.9, z], { kind: 'glow', scl: [0.7, 1.4, 0.7] });
      }
      add(G.cyl(13, 12, 1.2, 40), 0x5a5a72, [0, -0.62, 0]);
      for (let i = 0; i < 12; i++) {
        const x = (R() - 0.5) * 70, z = -22 - R() * 30, y = -4 + R() * 12, s = 0.5 + R() * 1.2;
        add(G.ico(s, 1), theme === 'tower' ? 0x5a5a7a : 0x4a3a6a, [x, y, z], { rot: [R(), R(), R()], scl: [1, 0.7, 1] });
        add(G.cone(s * 0.8, s * 1.6, 6), theme === 'tower' ? 0x4a4a68 : 0x3a2a58, [x, y - s * 1.0, z], { rot: [Math.PI, 0, 0] });
        if (i % 3 === 0) add(G.oct(s * 0.25), theme === 'tower' ? 0x9fd8ff : 0xffe27a, [x, y + s * 0.8, z], { kind: 'glow', scl: [0.7, 1.5, 0.7] });
      }
      break;
    }
  }
  rb.finalize({ rim: 0xffffff });
  rb.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = false;
      o.receiveShadow = true;
    }
  });
  return rb.root;
}

export function buildEnvironment(theme: EnvTheme): Environment {
  const th = THEMES[theme];
  const group = new THREE.Group();
  group.add(skyDome(th.sky, !!th.stars));
  group.add(groundMesh(th, theme));
  group.add(buildProps(theme));

  let rune: THREE.Mesh | null = null;
  if (theme === 'tower' || theme === 'altar') {
    rune = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: magicCircleTexture(), color: theme === 'tower' ? 0x7fb8ff : 0xffd27a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    rune.rotation.x = -Math.PI / 2;
    rune.position.y = 0.03;
    rune.scale.setScalar(theme === 'tower' ? 22 : 9);
    group.add(rune);
  }

  const hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2]);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(th.sun[0], th.sun[1]);
  sun.position.set(...th.sunDir);
  sun.castShadow = true;
  const sc = sun.shadow.camera;
  sc.left = -12; sc.right = 12; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 40;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.02;
  group.add(sun);
  group.add(sun.target);

  let acc = 0;
  return {
    group, theme, sun, hemi, baseSun: th.sun[1], baseHemi: th.hemi[2],
    update(dt, _t, fx) {
      if (rune) rune.rotation.z += dt * 0.05;
      if (!fx) return;
      acc += dt;
      const rate = 0.12;
      while (acc > rate) {
        acc -= rate;
        const a = th.ambient;
        const p = new THREE.Vector3((Math.random() - 0.5) * 26, 0.3 + Math.random() * 3, (Math.random() - 0.5) * 14 - 1);
        switch (a.kind) {
          case 'embers': fx.particles.emit(1, { pos: p.setY(0.2), vel: new THREE.Vector3(0.3, 1.6, 0), speed: 0.6, color: a.color, color2: a.color2, life: [1.5, 3], size: [0.06, 0.12], sizeEnd: 0.3, drag: 0.2 }); break;
          case 'fireflies': fx.particles.emit(1, { pos: p, speed: 0.4, color: a.color, color2: a.color2, life: [2, 4], size: [0.08, 0.14], sizeEnd: 0.6, drag: 0.1 }); break;
          case 'wisps': fx.particles.emit(1, { pos: p, vel: new THREE.Vector3(0.2, 0.3, 0), speed: 0.3, color: a.color, color2: a.color2, life: [2.5, 4], size: [0.15, 0.3], sizeEnd: 0.4, drag: 0.1 }); break;
          case 'stars': fx.particles.emit(1, { pos: p, vel: new THREE.Vector3(0, 0.5, 0), speed: 0.2, color: Math.random() < 0.5 ? a.color : a.color2, life: [1.5, 3], size: [0.05, 0.12], sizeEnd: 0.2, drag: 0.1 }); break;
          default: fx.particles.emit(1, { pos: p, vel: new THREE.Vector3(0, 0.35, 0), speed: 0.2, color: a.color, color2: a.color2, life: [2, 4], size: [0.05, 0.1], sizeEnd: 0.5, drag: 0.1 });
        }
      }
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
      group.removeFromParent();
    },
  };
}
