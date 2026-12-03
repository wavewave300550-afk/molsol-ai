import * as THREE from 'three';
import type { EyeStyle } from '../../core/types';
import { merge, outlinedMesh } from '../materials';
import { faceTexture, type FaceOptions } from './faceTexture';

/**
 * Small building kit shared by the chibi models: primitive shortcuts, gears,
 * tapered tubes, the face decal and blinking. Geometry helpers return
 * geometries to be `paint`-ed, `place`-d and merged into one mesh per moving
 * part.
 */

export const SEG = 18;

export function sphere(r: number, w = SEG, h = Math.round(SEG * 0.75)): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, w, h);
}

export function capsule(r: number, len: number, cap = 5, radial = 12): THREE.BufferGeometry {
  return new THREE.CapsuleGeometry(r, len, cap, radial);
}

export function cone(r: number, h: number, seg = 10): THREE.BufferGeometry {
  return new THREE.ConeGeometry(r, h, seg);
}

export function cyl(rTop: number, rBottom: number, h: number, seg = 14, open = false): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open);
}

export function torus(r: number, tube: number, radial = 6, tubular = 18, arc = Math.PI * 2): THREE.BufferGeometry {
  return new THREE.TorusGeometry(r, tube, radial, tubular, arc);
}

export function box(w: number, h: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

export function darker(hex: string, k = 0.82): THREE.Color {
  return new THREE.Color(hex).multiplyScalar(k);
}

export function lathe(points: Array<[number, number]>, seg = 16, phiStart = 0, phiLength = Math.PI * 2): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    seg,
    phiStart,
    phiLength,
  );
}

/**
 * Horizontal ring arc (gold hems) matching `lathe(..., phiStart, phiLength)`:
 * a tube of radius `r` at height `y` covering the same angles.
 */
export function hemArc(r: number, tube: number, y: number, phiStart: number, phiLength: number, tubular = 24): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(r, tube, 6, tubular, phiLength);
  // torus angle a lands at lathe angle phi = PI/2 - a after the X turn; shift so it starts at phiStart
  g.rotateZ(Math.PI / 2 - phiStart - phiLength);
  g.rotateX(Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/** A flat toothed gear lying in the XY plane (axle along Z), centred on the origin. */
export function gear(radius: number, teeth: number, depth: number, hole = radius * 0.35): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const inner = radius * 0.8;
  const steps = teeth * 4;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const phase = i % 4;
    const r = phase === 1 || phase === 2 ? radius : inner;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  if (hole > 0) {
    const h = new THREE.Path();
    h.absarc(0, 0, hole, 0, Math.PI * 2, true);
    shape.holes.push(h);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** Tube along a curve whose radius goes from r0 (start) to r1 (end): horns, claws, tails. */
export function taperedTube(points: THREE.Vector3[], r0: number, r1: number, segments = 14, radial = 8): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, segments, 1, radial, false);
  const pos = g.getAttribute('position');
  const frames = curve.computeFrenetFrames(segments, false);
  const v = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = curve.getPointAt(t);
    const r = THREE.MathUtils.lerp(r0, r1, t);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(center).multiplyScalar(r).add(center);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  void frames;
  // close the tip
  g.computeVertexNormals();
  const tip = sphere(Math.max(r1, 0.004), 6, 4);
  tip.translate(points[points.length - 1].x, points[points.length - 1].y, points[points.length - 1].z);
  const base = sphere(r0, 8, 6);
  base.translate(points[0].x, points[0].y, points[0].z);
  const out = mergeLoose([g, tip, base]);
  return out;
}

/** Merge geometries that may have different attribute sets (keeps position + normal). */
export function mergeLoose(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    return g;
  });
  const total = clean.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  let o = 0;
  for (const g of clean) {
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    o += g.getAttribute('position').count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

/** One moving part: merged geometry + toon material + outline. */
export function part(geos: THREE.BufferGeometry[], mat: THREE.Material, outline: THREE.ShaderMaterial | null): THREE.Object3D {
  const geo = merge(geos);
  if (!outline) return new THREE.Mesh(geo, mat);
  return outlinedMesh(geo, mat, outline);
}

export interface FaceDecal {
  mesh: THREE.Mesh;
  texture: THREE.CanvasTexture;
  material: THREE.MeshBasicMaterial;
}

/** The face painted on the front of the head sphere (same layout as every chibi). */
export function faceDecal(center: THREE.Vector3, headR: number, eyes: string, style: EyeStyle, opts?: FaceOptions, scale: [number, number, number] = [1.04, 0.95, 1]): FaceDecal {
  const texture = faceTexture(eyes, style, opts);
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
  const phiLen = 1.7;
  const geo = new THREE.SphereGeometry(headR * 1.015, 20, 12, Math.PI / 2 - phiLen / 2, phiLen, Math.PI * 0.36, Math.PI * 0.42);
  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 2;
  mesh.position.copy(center);
  mesh.scale.set(...scale);
  return { mesh, texture, material };
}

/** Random blinking; call every frame. */
export class Blinker {
  private timer = 1 + Math.random() * 3;
  private hold = 0;
  /** Force the eyes shut (defeat). */
  closed = false;

  update(dt: number, tex: THREE.Texture): void {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.hold = 0.12;
      this.timer = 2.2 + Math.random() * 3;
    }
    if (this.hold > 0) this.hold -= dt;
    tex.offset.x = this.closed || this.hold > 0 ? 0.5 : 0;
  }
}

/** Soft additive glow sprite texture (flames, sparks). */
let glowTex: THREE.CanvasTexture | null = null;
export function glowTexture(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** Disposes every geometry under an object (materials are owned by the model). */
export function disposeGeometries(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Sprite) o.geometry?.dispose();
  });
}

/** Smooth 0..1 approach (frame-rate independent). */
export function approach(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}
