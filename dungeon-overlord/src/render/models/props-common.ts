// Shared building blocks for the dungeon props: the Prop builder (with static-mesh
// merging to keep draw calls low), procedural canvas textures, flames, glow sprites,
// crystals and other reusable pieces.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cachedGeo, glowMat, lathe, mesh, pivot, rng, stdMat } from './common';
import type { LightSpec, PropModel } from './types';

export type Upd = (dt: number, t: number) => void;

// ---------- palette ----------

export const C = {
  stoneDark: 0x3a3542,
  stone: 0x5a5462,
  stoneLight: 0x807888,
  stoneWarm: 0x5c5048,
  obsidian: 0x15121c,
  wood: 0x7a5030,
  woodDark: 0x52341d,
  woodLight: 0x9a6a3a,
  iron: 0x5a5d68,
  ironDark: 0x383a42,
  bronze: 0x9a6a2f,
  gold: 0xf2bd3e,
  bone: 0xd8ceb0,
  boneDark: 0xa89c7c,
  red: 0x7a1420,
  redDark: 0x4a0c14,
  black: 0x1b1820,
  parchment: 0xd9c79a,
  straw: 0xc9a65a,
  leather: 0x6b3f25,
};

export const M = {
  stoneDark: () => stdMat(C.stoneDark, { rough: 0.95 }),
  stone: () => stdMat(C.stone, { rough: 0.92 }),
  stoneLight: () => stdMat(C.stoneLight, { rough: 0.9 }),
  stoneWarm: () => stdMat(C.stoneWarm, { rough: 0.92 }),
  obsidian: () => stdMat(C.obsidian, { rough: 0.3, metal: 0.2 }),
  wood: () => stdMat(C.wood, { rough: 0.9 }),
  woodDark: () => stdMat(C.woodDark, { rough: 0.95 }),
  woodLight: () => stdMat(C.woodLight, { rough: 0.85 }),
  iron: () => stdMat(C.iron, { rough: 0.5, metal: 0.4 }),
  ironDark: () => stdMat(C.ironDark, { rough: 0.55, metal: 0.35 }),
  bronze: () => stdMat(C.bronze, { rough: 0.45, metal: 0.45, emissive: 0x2a1505, emissiveIntensity: 0.4 }),
  gold: () => stdMat(C.gold, { rough: 0.3, metal: 0.85, emissive: 0x6a4300, emissiveIntensity: 0.45 }),
  bone: () => stdMat(C.bone, { rough: 0.8 }),
  boneDark: () => stdMat(C.boneDark, { rough: 0.85 }),
  red: () => stdMat(C.red, { rough: 0.9, side: THREE.DoubleSide }),
  black: () => stdMat(C.black, { rough: 0.9, side: THREE.DoubleSide }),
  parchment: () => stdMat(C.parchment, { rough: 0.95 }),
  straw: () => stdMat(C.straw, { rough: 1 }),
  leather: () => stdMat(C.leather, { rough: 0.9 }),
};

/** Faceted magic crystal: hue-coloured faces that still shade with light, moderate glow. */
export function crystalMat(color: number, intensity = 0.55): THREE.MeshStandardMaterial {
  return stdMat(color, { emissive: color, emissiveIntensity: intensity, rough: 0.2, metal: 0.15 });
}

/** Emissive "magic" material that still reacts to light a little. */
export function emiMat(color: number, intensity = 1.2, opts: { rough?: number; transparent?: boolean; opacity?: number } = {}): THREE.MeshStandardMaterial {
  return stdMat(color, { emissive: color, emissiveIntensity: intensity, rough: opts.rough ?? 0.35, metal: 0.1, transparent: opts.transparent, opacity: opts.opacity });
}

// ---------- Prop builder ----------

export class Prop {
  group = new THREE.Group();
  lights: LightSpec[] = [];
  private upd: Upd[] = [];
  private dynSet = new Set<THREE.Object3D>();
  private owned: { dispose(): void }[] = [];
  private locals = new Set<THREE.Material>();

  light(x: number, y: number, z: number, color: number, intensity: number, radius: number, flicker = 0): void {
    this.lights.push({ x, y, z, color, intensity, radius, flicker });
  }
  anim(fn: Upd): void { this.upd.push(fn); }
  /** Mark an object (and its subtree) as animated: it is kept out of static merging. */
  dyn<T extends THREE.Object3D>(o: T): T { this.dynSet.add(o); return o; }
  own<T extends { dispose(): void }>(d: T): T { this.owned.push(d); return d; }
  /** clone a material for this prop only (for per-instance colour/intensity animation) */
  local<T extends THREE.Material>(m: T): T { const c = m.clone() as T; this.owned.push(c); this.locals.add(c); return c; }

  finish(merge = true): PropModel {
    if (merge) mergeStatic(this.group, this.dynSet, this.owned, this.locals);
    const upd = this.upd;
    const owned = this.owned;
    return {
      group: this.group,
      lights: this.lights,
      update: (dt: number, t: number) => { for (let i = 0; i < upd.length; i++) upd[i](dt, t); },
      dispose: () => { for (const d of owned) d.dispose(); this.group.removeFromParent(); },
    };
  }
}

/** Merge every static mesh under root into one mesh per material (huge draw-call saving). */
function mergeStatic(root: THREE.Object3D, dyn: Set<THREE.Object3D>, owned: { dispose(): void }[], locals: Set<THREE.Material>): void {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean; recv: boolean; vc: boolean }>();
  const remove: THREE.Mesh[] = [];
  const tmp = new THREE.Matrix4();
  const visit = (o: THREE.Object3D) => {
    if (dyn.has(o)) return;
    for (const c of [...o.children]) visit(c);
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as { isInstancedMesh?: boolean }).isInstancedMesh || Array.isArray(m.material) || o === root) return;
    if (!m.visible) return;
    const mat = m.material as THREE.Material & { map?: THREE.Texture | null };
    let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && !(k === 'uv' && mat.map)) g.deleteAttribute(k);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (mat.map && !g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    tmp.multiplyMatrices(inv, m.matrixWorld);
    g.applyMatrix4(tmp);
    if (tmp.determinant() < 0) {
      // mirrored transform: flip triangle winding
      const p = g.attributes.position as THREE.BufferAttribute;
      const n = g.attributes.normal as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i += 3) {
        for (const a of [p, n]) {
          const x = a.getX(i + 1), y = a.getY(i + 1), z = a.getZ(i + 1);
          a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2));
          a.setXYZ(i + 2, x, y, z);
        }
      }
    }
    // opaque, untextured shared PBR materials collapse into one vertex-coloured material per
    // (roughness, metalness, emissive) so a whole prop renders in a handful of draw calls
    let target: THREE.Material = mat;
    let vc = false;
    const sm = mat as THREE.MeshStandardMaterial;
    if (sm.isMeshStandardMaterial && !sm.map && !sm.transparent && !sm.vertexColors && !locals.has(mat)) {
      target = stdMat(0xffffff, {
        rough: sm.roughness, metal: sm.metalness, emissive: sm.emissive.getHex(), emissiveIntensity: sm.emissiveIntensity,
        flat: sm.flatShading, side: sm.side, vertexColors: true,
      });
      vc = true;
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = sm.color.r; col[i * 3 + 1] = sm.color.g; col[i * 3 + 2] = sm.color.b; }
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    }
    let b = buckets.get(target);
    if (!b) { b = { geos: [], cast: false, recv: false, vc }; buckets.set(target, b); }
    b.geos.push(g);
    b.cast ||= m.castShadow;
    b.recv ||= m.receiveShadow;
    remove.push(m);
  };
  visit(root);
  for (const m of remove) {
    const parent = m.parent;
    if (!parent) continue;
    for (const c of [...m.children]) parent.attach(c);
    parent.remove(m);
  }
  for (const [mat, b] of buckets) {
    const merged = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    owned.push(merged);
    const mm = new THREE.Mesh(merged, mat);
    mm.castShadow = b.cast;
    mm.receiveShadow = b.recv;
    root.add(mm);
  }
}

/** mark a mesh as a shadow caster and return it */
export function tall<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) c.castShadow = true; });
  return o;
}

export function decal<T extends THREE.Mesh>(m: T): T { m.receiveShadow = true; return m; }

// ---------- canvas textures ----------

const texCache = new Map<string, THREE.Texture>();

function canvasTex(key: string, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat = false): THREE.Texture {
  let t = texCache.get(key);
  if (t) return t;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d')!;
  draw(g, size);
  t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  texCache.set(key, t);
  return t;
}

export function glowTex(): THREE.Texture {
  return canvasTex('glow', 64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    r.addColorStop(0.6, 'rgba(255,255,255,0.12)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, s, s);
  });
}

/** glyph-ish stroke sets used on rune rings */
function drawGlyph(g: CanvasRenderingContext2D, x: number, y: number, s: number, r: () => number): void {
  g.beginPath();
  const n = 2 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const ax = x + (r() - 0.5) * s, ay = y + (r() - 0.5) * s;
    const bx = x + (r() - 0.5) * s, by = y + (r() - 0.5) * s;
    g.moveTo(ax, ay);
    if (r() < 0.4) g.quadraticCurveTo(x, y, bx, by); else g.lineTo(bx, by);
  }
  if (r() < 0.5) { g.moveTo(x + s * 0.18, y); g.arc(x, y, s * 0.18, 0, Math.PI * 2); }
  g.stroke();
}

export type RuneKind = 'pentagram' | 'runes' | 'spiral' | 'frost' | 'seal' | 'cracks' | 'caustic' | 'eye' | 'warning' | 'hex' | 'emblem' | 'sparring' | 'band' | 'curse' | 'void';

/** White-on-transparent rune/decal textures; tint with an additive material colour. */
export function runeTex(kind: RuneKind): THREE.Texture {
  return canvasTex('rune-' + kind, kind === 'band' ? 512 : 256, (g, s) => {
    const c = s / 2;
    const r = rng(kind.length * 977 + 13);
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.fillStyle = 'rgba(255,255,255,1)';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.shadowColor = 'rgba(255,255,255,0.9)';
    g.shadowBlur = s * 0.02;
    const ring = (rad: number, w: number) => { g.lineWidth = w; g.beginPath(); g.arc(c, c, rad, 0, Math.PI * 2); g.stroke(); };
    switch (kind) {
      case 'pentagram': {
        ring(s * 0.47, s * 0.018);
        ring(s * 0.38, s * 0.012);
        g.lineWidth = s * 0.016;
        g.beginPath();
        for (let i = 0; i <= 5; i++) {
          const a = -Math.PI / 2 + (i * 2 * Math.PI * 2) / 5;
          const x = c + Math.cos(a) * s * 0.38, y = c + Math.sin(a) * s * 0.38;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
        g.lineWidth = s * 0.008;
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          drawGlyph(g, c + Math.cos(a) * s * 0.425, c + Math.sin(a) * s * 0.425, s * 0.05, r);
        }
        ring(s * 0.1, s * 0.01);
        break;
      }
      case 'runes': {
        ring(s * 0.48, s * 0.012);
        ring(s * 0.36, s * 0.012);
        g.lineWidth = s * 0.01;
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          drawGlyph(g, c + Math.cos(a) * s * 0.42, c + Math.sin(a) * s * 0.42, s * 0.07, r);
        }
        g.lineWidth = s * 0.008;
        g.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          g.moveTo(c + Math.cos(a) * s * 0.36, c + Math.sin(a) * s * 0.36);
          g.lineTo(c + Math.cos(a + Math.PI * 2 / 3) * s * 0.36, c + Math.sin(a + Math.PI * 2 / 3) * s * 0.36);
        }
        g.stroke();
        break;
      }
      case 'band': {
        // a long strip of glyphs (used on ring bands / rune strips); s x s/8 effective
        g.clearRect(0, 0, s, s);
        g.lineWidth = s * 0.006;
        g.beginPath(); g.moveTo(0, s * 0.03); g.lineTo(s, s * 0.03); g.moveTo(0, s * 0.22); g.lineTo(s, s * 0.22); g.stroke();
        for (let i = 0; i < 14; i++) drawGlyph(g, (i + 0.5) * (s / 14), s * 0.125, s * 0.06, r);
        break;
      }
      case 'spiral': {
        g.lineWidth = s * 0.02;
        for (let arm = 0; arm < 4; arm++) {
          g.beginPath();
          for (let i = 0; i <= 60; i++) {
            const u = i / 60;
            const a = arm * Math.PI / 2 + u * Math.PI * 2.2;
            const rad = s * 0.47 * (1 - u * 0.92);
            const x = c + Math.cos(a) * rad, y = c + Math.sin(a) * rad;
            if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
          g.stroke();
        }
        ring(s * 0.47, s * 0.012);
        g.beginPath(); g.arc(c, c, s * 0.05, 0, Math.PI * 2); g.fill();
        break;
      }
      case 'frost': {
        ring(s * 0.46, s * 0.012);
        g.lineWidth = s * 0.016;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const ex = c + Math.cos(a) * s * 0.4, ey = c + Math.sin(a) * s * 0.4;
          g.beginPath(); g.moveTo(c, c); g.lineTo(ex, ey); g.stroke();
          for (const f of [0.45, 0.7]) {
            const mx = c + Math.cos(a) * s * 0.4 * f, my = c + Math.sin(a) * s * 0.4 * f;
            for (const sgn of [-1, 1]) {
              const b = a + sgn * 0.7;
              g.beginPath(); g.moveTo(mx, my); g.lineTo(mx + Math.cos(b) * s * 0.09, my + Math.sin(b) * s * 0.09); g.stroke();
            }
          }
        }
        g.lineWidth = s * 0.008;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2 + 0.26;
          drawGlyph(g, c + Math.cos(a) * s * 0.43, c + Math.sin(a) * s * 0.43, s * 0.04, r);
        }
        break;
      }
      case 'seal': {
        ring(s * 0.46, s * 0.014);
        ring(s * 0.33, s * 0.01);
        g.lineWidth = s * 0.018;
        // leaf-like petals
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          g.save(); g.translate(c, c); g.rotate(a);
          g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(s * 0.1, -s * 0.15, 0, -s * 0.3); g.quadraticCurveTo(-s * 0.1, -s * 0.15, 0, 0); g.stroke();
          g.restore();
        }
        g.lineWidth = s * 0.008;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          drawGlyph(g, c + Math.cos(a) * s * 0.395, c + Math.sin(a) * s * 0.395, s * 0.04, r);
        }
        break;
      }
      case 'curse': {
        ring(s * 0.46, s * 0.012);
        g.lineWidth = s * 0.012;
        g.beginPath();
        for (let i = 0; i <= 7; i++) {
          const a = -Math.PI / 2 + (i * 3 * Math.PI * 2) / 7;
          const x = c + Math.cos(a) * s * 0.4, y = c + Math.sin(a) * s * 0.4;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
        break;
      }
      case 'cracks': {
        g.shadowBlur = s * 0.03;
        const branch = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
          g.lineWidth = w;
          g.beginPath(); g.moveTo(x, y);
          let px = x, py = y;
          const steps = 6;
          for (let i = 0; i < steps; i++) {
            a += (r() - 0.5) * 0.9;
            px += Math.cos(a) * len / steps; py += Math.sin(a) * len / steps;
            g.lineTo(px, py);
            if (depth > 0 && r() < 0.3) { g.stroke(); branch(px, py, a + (r() - 0.5) * 2, len * 0.5, w * 0.6, depth - 1); g.lineWidth = w; g.beginPath(); g.moveTo(px, py); }
          }
          g.stroke();
        };
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2 + r();
          branch(c + Math.cos(a) * s * 0.05, c + Math.sin(a) * s * 0.05, a, s * 0.42, s * 0.022, 2);
        }
        break;
      }
      case 'caustic': {
        g.shadowBlur = 0;
        for (let i = 0; i < 70; i++) {
          const x = r() * s, y = r() * s, rad = s * (0.03 + r() * 0.07);
          g.lineWidth = s * (0.004 + r() * 0.01);
          g.globalAlpha = 0.3 + r() * 0.5;
          g.beginPath();
          g.ellipse(x, y, rad, rad * (0.6 + r() * 0.5), r() * 3, 0, Math.PI * 2);
          g.stroke();
        }
        g.globalAlpha = 1;
        break;
      }
      case 'eye': {
        g.shadowBlur = 0;
        const rg = g.createRadialGradient(c, c, 0, c, c, s * 0.48);
        rg.addColorStop(0, 'rgba(0,0,0,1)');
        rg.addColorStop(0.18, 'rgba(0,0,0,1)');
        rg.addColorStop(0.2, 'rgba(255,255,255,1)');
        rg.addColorStop(0.55, 'rgba(255,255,255,0.7)');
        rg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = rg;
        g.beginPath(); g.ellipse(c, c, s * 0.48, s * 0.3, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(0,0,0,1)';
        g.beginPath(); g.ellipse(c, c, s * 0.05, s * 0.2, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.8)';
        g.lineWidth = s * 0.006;
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          g.beginPath(); g.moveTo(c + Math.cos(a) * s * 0.12, c + Math.sin(a) * s * 0.1);
          g.lineTo(c + Math.cos(a) * s * 0.28, c + Math.sin(a) * s * 0.2); g.stroke();
        }
        break;
      }
      case 'void': {
        g.shadowBlur = 0;
        for (let arm = 0; arm < 6; arm++) {
          g.lineWidth = s * 0.03;
          g.beginPath();
          for (let i = 0; i <= 50; i++) {
            const u = i / 50;
            const a = arm * Math.PI / 3 + u * Math.PI * 1.6;
            const rad = s * 0.48 * u;
            g.globalAlpha = 0.9 * (1 - u * 0.6);
            const x = c + Math.cos(a) * rad, y = c + Math.sin(a) * rad;
            if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
          g.stroke();
        }
        g.globalAlpha = 1;
        break;
      }
      case 'warning': {
        g.shadowBlur = s * 0.04;
        g.lineWidth = s * 0.06;
        g.beginPath(); g.moveTo(c, s * 0.08); g.lineTo(s * 0.92, c); g.lineTo(c, s * 0.92); g.lineTo(s * 0.08, c); g.closePath(); g.stroke();
        g.fillRect(c - s * 0.045, s * 0.26, s * 0.09, s * 0.32);
        g.beginPath(); g.arc(c, s * 0.7, s * 0.055, 0, Math.PI * 2); g.fill();
        break;
      }
      case 'hex': {
        g.shadowBlur = 0;
        g.lineWidth = s * 0.012;
        const hr = s * 0.08;
        for (let yy = -1; yy < 9; yy++) {
          for (let xx = -1; xx < 9; xx++) {
            const x = xx * hr * 1.75 + (yy % 2 ? hr * 0.87 : 0), y = yy * hr * 1.5;
            g.beginPath();
            for (let i = 0; i <= 6; i++) {
              const a = Math.PI / 6 + (i / 6) * Math.PI * 2;
              const px = x + Math.cos(a) * hr, py = y + Math.sin(a) * hr;
              if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
            }
            g.stroke();
          }
        }
        break;
      }
      case 'emblem': {
        // horned skull crest in a shield
        g.lineWidth = s * 0.03;
        g.beginPath();
        g.moveTo(c, s * 0.1); g.lineTo(s * 0.84, s * 0.2); g.lineTo(s * 0.78, s * 0.62); g.quadraticCurveTo(c, s * 0.95, s * 0.22, s * 0.62); g.lineTo(s * 0.16, s * 0.2); g.closePath(); g.stroke();
        g.beginPath(); g.arc(c, s * 0.45, s * 0.14, 0, Math.PI * 2); g.fill();
        g.fillRect(c - s * 0.09, s * 0.52, s * 0.18, s * 0.12);
        g.globalCompositeOperation = 'destination-out';
        g.beginPath(); g.arc(c - s * 0.055, s * 0.45, s * 0.04, 0, Math.PI * 2); g.arc(c + s * 0.055, s * 0.45, s * 0.04, 0, Math.PI * 2); g.fill();
        g.globalCompositeOperation = 'source-over';
        g.lineWidth = s * 0.025;
        g.beginPath(); g.moveTo(c - s * 0.12, s * 0.38); g.quadraticCurveTo(c - s * 0.28, s * 0.3, c - s * 0.24, s * 0.16); g.stroke();
        g.beginPath(); g.moveTo(c + s * 0.12, s * 0.38); g.quadraticCurveTo(c + s * 0.28, s * 0.3, c + s * 0.24, s * 0.16); g.stroke();
        break;
      }
      case 'sparring': {
        ring(s * 0.47, s * 0.02);
        ring(s * 0.43, s * 0.006);
        g.lineWidth = s * 0.01;
        g.beginPath(); g.moveTo(c - s * 0.3, c); g.lineTo(c + s * 0.3, c); g.moveTo(c, c - s * 0.3); g.lineTo(c, c + s * 0.3); g.stroke();
        ring(s * 0.12, s * 0.01);
        break;
      }
    }
  });
}

// ---------- glow / flame ----------

const spriteMatCache = new Map<string, THREE.SpriteMaterial>();
export function glowSpriteMat(color: number, opacity = 0.6): THREE.SpriteMaterial {
  const key = `${color}|${opacity}`;
  let m = spriteMatCache.get(key);
  if (!m) {
    m = new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    spriteMatCache.set(key, m);
  }
  return m;
}

export function glowSprite(parent: THREE.Object3D, color: number, size: number, opacity = 0.6, pos: [number, number, number] = [0, 0, 0]): THREE.Sprite {
  const s = new THREE.Sprite(glowSpriteMat(color, opacity));
  s.scale.setScalar(size);
  s.position.set(pos[0], pos[1], pos[2]);
  s.renderOrder = 5;
  parent.add(s);
  return s;
}

const decalMatCache = new Map<string, THREE.MeshBasicMaterial>();
/** additive textured decal lying flat on the floor (material shared per kind/colour/opacity) */
export function runeDecal(parent: THREE.Object3D, kind: RuneKind, color: number, size: number, y = 0.015, opacity = 0.9): THREE.Mesh {
  const key = `${kind}|${color}|${opacity}`;
  let mat = decalMatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ map: runeTex(kind), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
    decalMatCache.set(key, mat);
  }
  const geo = cachedGeo('plane1', () => new THREE.PlaneGeometry(1, 1));
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.scale.set(size, size, 1);
  m.renderOrder = 2;
  parent.add(m);
  return m;
}

export type FlameKind = 'fire' | 'blue' | 'green' | 'purple' | 'red' | 'white';
const FLAME: Record<FlameKind, { outer: number; inner: number; glow: number }> = {
  fire: { outer: 0xff5a14, inner: 0xffd46b, glow: 0xff7a2a },
  blue: { outer: 0x2f7bff, inner: 0xc8ecff, glow: 0x3d8bff },
  green: { outer: 0x35e05a, inner: 0xe0ffb8, glow: 0x4dff6a },
  purple: { outer: 0xa040ff, inner: 0xf1d0ff, glow: 0xb050ff },
  red: { outer: 0xff2a14, inner: 0xffa070, glow: 0xff3020 },
  white: { outer: 0x9fc8ff, inner: 0xffffff, glow: 0xcfe4ff },
};
export const FLAME_GLOW = (k: FlameKind) => FLAME[k].glow;

const flameGeo = () => lathe([[0, 0], [0.065, 0.04], [0.085, 0.11], [0.06, 0.2], [0.025, 0.29], [0, 0.36]], 7, 'flameOuter');
const flameGeoInner = () => lathe([[0, 0], [0.04, 0.03], [0.05, 0.08], [0.03, 0.15], [0, 0.22]], 6, 'flameInner');

/** Animated stylized flame (two additive teardrops + halo sprite). Returns the flame pivot. */
export function flame(p: Prop, parent: THREE.Object3D, x: number, y: number, z: number, size = 1, kind: FlameKind = 'fire', seed = 0, halo = true): THREE.Group {
  const g = p.dyn(pivot(parent, x, y, z));
  const pal = FLAME[kind];
  const outer = mesh(flameGeo(), glowMat(pal.outer, 0.85, true), g);
  const inner = mesh(flameGeoInner(), glowMat(pal.inner, 1, true), g, [0, 0.01, 0]);
  outer.renderOrder = 6; inner.renderOrder = 7;
  const h = halo ? glowSprite(g, pal.glow, 0.75, 0.5, [0, 0.14, 0]) : null;
  g.scale.setScalar(size);
  const ph = seed * 1.7;
  p.anim((_dt, t) => {
    const f = 1 + Math.sin(t * 13 + ph) * 0.16 + Math.sin(t * 29 + ph * 3) * 0.08;
    const w = 1 - (f - 1) * 0.6;
    outer.scale.set(w, f, w);
    outer.rotation.y = t * 2.5 + ph;
    outer.rotation.z = Math.sin(t * 7 + ph) * 0.08;
    inner.scale.set(1, 0.85 + (f - 1) * 1.4, 1);
    if (h) h.scale.setScalar(0.75 * (0.92 + (f - 1) * 0.7));
  });
  return g;
}

/** A cloud of additive glow points in one draw call. setPoint(i, x, y, z, brightness 0..1). */
export function glowPoints(p: Prop, parent: THREE.Object3D, color: number, count: number, size: number): { pts: THREE.Points; set: (i: number, x: number, y: number, z: number, b: number) => void; flush: () => void } {
  const geo = p.own(new THREE.BufferGeometry());
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = p.own(new THREE.PointsMaterial({
    map: glowTex(), size, sizeAttenuation: true, vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  parent.add(pts);
  p.dyn(pts);
  const base = new THREE.Color(color);
  return {
    pts,
    set(i, x, y, z, b) {
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      col[i * 3] = base.r * b; col[i * 3 + 1] = base.g * b; col[i * 3 + 2] = base.b * b;
    },
    flush() { geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; },
  };
}

/** Rising ember / mote particles in a column (one draw call). */
export function motes(p: Prop, parent: THREE.Object3D, color: number, count: number, radius: number, height: number, speed = 0.3, size = 0.06, y0 = 0, seed = 1): void {
  const r = rng(seed);
  const g = p.dyn(pivot(parent, 0, y0, 0));
  const cloud = glowPoints(p, g, color, count, size * 2.2);
  const ms: { a: number; rad: number; off: number; sp: number }[] = [];
  for (let i = 0; i < count; i++) ms.push({ a: r() * Math.PI * 2, rad: r() * radius, off: r(), sp: speed * (0.6 + r() * 0.8) });
  p.anim((_dt, t) => {
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i];
      const u = (t * m.sp / height + m.off) % 1;
      const a = m.a + t * 0.4;
      cloud.set(i, Math.cos(a) * m.rad, u * height, Math.sin(a) * m.rad, Math.sin(u * Math.PI));
    }
    cloud.flush();
  });
}

// ---------- reusable pieces ----------

/** faceted crystal pointing up, base at y=0 */
export function crystalGeo(r: number, h: number): THREE.BufferGeometry {
  return lathe([[0, 0], [r, h * 0.12], [r * 0.82, h * 0.72], [0, h]], 6, `cr${r},${h}`);
}

/** double-pointed crystal centred at origin */
export function bipyramidGeo(r: number, h: number, seg = 6): THREE.BufferGeometry {
  return lathe([[0, -h / 2], [r, -h * 0.12], [r * 0.95, h * 0.1], [0, h / 2]], seg, `bp${r},${h},${seg}`);
}

export function crystalCluster(parent: THREE.Object3D, x: number, z: number, n: number, mat: THREE.Material, scale: number, r: () => number, tilt = 0.45): THREE.Group {
  const g = pivot(parent, x, 0, z);
  for (let i = 0; i < n; i++) {
    const h = scale * (0.35 + r() * 0.55) * (i === 0 ? 1.4 : 1);
    const rad = h * (0.16 + r() * 0.06);
    const a = r() * Math.PI * 2;
    const off = i === 0 ? 0 : scale * 0.1 * (0.5 + r());
    const c = mesh(crystalGeo(rad, h), mat, g, [Math.cos(a) * off, -0.02, Math.sin(a) * off]);
    c.rotation.set(i === 0 ? (r() - 0.5) * 0.2 : Math.cos(a + Math.PI / 2) * tilt * (0.6 + r() * 0.6), r() * 3, i === 0 ? (r() - 0.5) * 0.2 : -Math.sin(a + Math.PI / 2) * tilt * (0.6 + r() * 0.6));
    c.castShadow = true;
  }
  return g;
}

/** rough rock chunk */
export function rockGeo(r: number, seed: number): THREE.BufferGeometry {
  return cachedGeo(`rock${r},${seed}`, () => jitterIco(r, seed));
}
function jitterIco(r: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const rr = rng(seed);
  const p = g.attributes.position as THREE.BufferAttribute;
  // icosahedron is non-indexed: displace by quantised position so shared corners stay welded
  const seen = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let f = seen.get(k);
    if (f === undefined) { f = 0.75 + rr() * 0.5; seen.set(k, f); }
    p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.8, p.getZ(i) * f);
  }
  g.computeVertexNormals();
  return g;
}

/** skull: cranium + face + jaw, ~0.12 tall at scale 1, facing +Z */
export function skull(parent: THREE.Object3D, mat: THREE.Material, pos: [number, number, number], scale = 1, rotY = 0, eyes?: THREE.Material): THREE.Group {
  const g = pivot(parent, pos[0], pos[1], pos[2]);
  g.rotation.y = rotY;
  g.scale.setScalar(scale);
  mesh(cachedGeo('skullCran', () => new THREE.SphereGeometry(0.07, 8, 6)), mat, g, [0, 0.075, -0.005], undefined, [1, 0.95, 1.1]);
  mesh(cachedGeo('skullFace', () => new THREE.BoxGeometry(0.09, 0.05, 0.07)), mat, g, [0, 0.04, 0.03]);
  mesh(cachedGeo('skullJaw', () => new THREE.BoxGeometry(0.07, 0.025, 0.06)), mat, g, [0, 0.012, 0.03]);
  const em = eyes ?? stdMat(0x0c0a10, { rough: 1 });
  mesh(cachedGeo('skullEye', () => new THREE.SphereGeometry(0.016, 6, 4)), em, g, [-0.022, 0.072, 0.058]);
  mesh(cachedGeo('skullEye', () => new THREE.SphereGeometry(0.016, 6, 4)), em, g, [0.022, 0.072, 0.058]);
  return g;
}

/** long bone along X, length ~len */
export function bone(parent: THREE.Object3D, mat: THREE.Material, pos: [number, number, number], len: number, rotY = 0): THREE.Group {
  const g = pivot(parent, pos[0], pos[1], pos[2]);
  g.rotation.y = rotY;
  mesh(cachedGeo(`boneShaft${len}`, () => new THREE.CylinderGeometry(0.014, 0.014, len, 5)), mat, g, [0, 0.016, 0], [0, 0, Math.PI / 2]);
  for (const s of [-1, 1]) {
    mesh(cachedGeo('boneKnob', () => new THREE.SphereGeometry(0.024, 6, 4)), mat, g, [s * len / 2, 0.02, 0.012]);
    mesh(cachedGeo('boneKnob', () => new THREE.SphereGeometry(0.024, 6, 4)), mat, g, [s * len / 2, 0.02, -0.012]);
  }
  return g;
}

/** brazier: legs + bowl + coals + flame. returns the flame pivot */
export function brazier(p: Prop, parent: THREE.Object3D, x: number, z: number, scale = 1, kind: FlameKind = 'fire', seed = 0): THREE.Group {
  const g = pivot(parent, x, 0, z);
  g.scale.setScalar(scale);
  const iron = M.iron();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = mesh(cachedGeo('brLeg', () => new THREE.CylinderGeometry(0.018, 0.025, 0.55, 5)), iron, g, [Math.cos(a) * 0.12, 0.26, Math.sin(a) * 0.12]);
    leg.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25);
    leg.castShadow = true;
  }
  mesh(cachedGeo('brRing', () => new THREE.TorusGeometry(0.1, 0.015, 4, 10)), iron, g, [0, 0.3, 0], [Math.PI / 2, 0, 0]);
  const bowl = mesh(lathe([[0.02, 0], [0.12, 0.02], [0.2, 0.1], [0.22, 0.14], [0.2, 0.15], [0.18, 0.07], [0.02, 0.04]], 10, 'brBowl'), iron, g, [0, 0.47, 0]);
  bowl.castShadow = true;
  // spikes around the rim
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    mesh(cachedGeo('brSpike', () => new THREE.ConeGeometry(0.018, 0.09, 4)), iron, g, [Math.cos(a) * 0.21, 0.66, Math.sin(a) * 0.21], [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3]);
  }
  const coal = emiMat(FLAME[kind].outer, 1.4);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    mesh(rockGeo(0.05, 40 + i), coal, g, [Math.cos(a) * 0.08, 0.57, Math.sin(a) * 0.08]);
  }
  return flame(p, g, 0, 0.58, 0, 1.25, kind, seed);
}

/** a banner hanging from a crossbar on a pole; cloth sways */
export function banner(p: Prop, parent: THREE.Object3D, x: number, z: number, rotY: number, cloth: THREE.Material, emblemColor: number, height = 1.25, seed = 0): void {
  const g = pivot(parent, x, 0, z);
  g.rotation.y = rotY;
  const wood = M.woodDark();
  const iron = M.iron();
  tall(mesh(cachedGeo(`bnPole${height}`, () => new THREE.CylinderGeometry(0.03, 0.035, height, 6)), wood, g, [0, height / 2, 0]));
  mesh(cachedGeo('bnBar', () => new THREE.CylinderGeometry(0.02, 0.02, 0.5, 5)), wood, g, [0, height - 0.08, 0.02], [0, 0, Math.PI / 2]);
  mesh(cachedGeo('bnTip', () => new THREE.ConeGeometry(0.04, 0.12, 4)), iron, g, [0, height + 0.06, 0]);
  const sway = p.dyn(pivot(g, 0, height - 0.08, 0.04));
  const clothGeo = cachedGeo('bnCloth', () => {
    const s = new THREE.Shape();
    s.moveTo(-0.22, 0); s.lineTo(0.22, 0); s.lineTo(0.22, -0.62); s.lineTo(0, -0.75); s.lineTo(-0.22, -0.62); s.closePath();
    return new THREE.ShapeGeometry(s);
  });
  const c = mesh(clothGeo, cloth, sway);
  c.castShadow = true;
  const em = new THREE.MeshBasicMaterial({ map: runeTex('emblem'), color: emblemColor, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  p.own(em);
  mesh(cachedGeo('plane1', () => new THREE.PlaneGeometry(1, 1)), em, sway, [0, -0.33, 0.004], undefined, [0.34, 0.34, 1]);
  mesh(cachedGeo('plane1', () => new THREE.PlaneGeometry(1, 1)), em, sway, [0, -0.33, -0.004], [0, Math.PI, 0], [0.34, 0.34, 1]);
  p.anim((_dt, t) => { sway.rotation.x = Math.sin(t * 1.3 + seed) * 0.06; sway.rotation.z = Math.sin(t * 0.9 + seed * 2) * 0.03; });
}

/** candle with wax drips + small flame */
export function candle(p: Prop, parent: THREE.Object3D, x: number, z: number, h = 0.14, seed = 0, kind: FlameKind = 'fire'): void {
  const wax = stdMat(0xe8dcc0, { rough: 0.7, emissive: 0x3a2a10, emissiveIntensity: 0.4 });
  mesh(cachedGeo(`cdl${h}`, () => new THREE.CylinderGeometry(0.025, 0.03, h, 6)), wax, parent, [x, h / 2, z]);
  mesh(cachedGeo('cdlPool', () => new THREE.CylinderGeometry(0.045, 0.05, 0.012, 7)), wax, parent, [x, 0.006, z]);
  flame(p, parent, x, h, z, 0.32, kind, seed, false);
}

/** gear wheel geometry in the XY plane (axle along Z) */
export function gearGeo(r: number, teeth: number, thick: number): THREE.BufferGeometry {
  return cachedGeo(`gear${r},${teeth},${thick}`, () => {
    const s = new THREE.Shape();
    const inner = r * 0.82;
    for (let i = 0; i < teeth; i++) {
      const a0 = (i / teeth) * Math.PI * 2;
      const a1 = a0 + (Math.PI * 2 / teeth) * 0.3;
      const a2 = a0 + (Math.PI * 2 / teeth) * 0.5;
      const a3 = a0 + (Math.PI * 2 / teeth) * 0.8;
      const pts: [number, number][] = [[inner, a0], [r, a1], [r, a2], [inner, a3]];
      pts.forEach(([rad, a], j) => { const px = Math.cos(a) * rad, py = Math.sin(a) * rad; if (i === 0 && j === 0) s.moveTo(px, py); else s.lineTo(px, py); });
    }
    s.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, 0, r * 0.25, 0, Math.PI * 2, true);
    s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 6 });
    g.translate(0, 0, -thick / 2);
    return g;
  });
}

export function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
