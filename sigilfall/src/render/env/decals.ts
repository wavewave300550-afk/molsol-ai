/**
 * Ground decals drawn on canvas: glowing rune circles (rift arena, celestial altar,
 * summon portal). Additive, emissive, depth-tested but not depth-writing, so they sit on
 * any floor without z-fighting. Textures are cached per design and shared.
 */
import * as THREE from 'three';

export interface RuneCircleDesign {
  /** star polygon points (6 = hexagram, 8 = octagram, 0 = none) */
  star: number;
  /** number of glyphs around the rune band */
  glyphs: number;
  /** extra concentric ring radii (0..1) */
  rings: number[];
  seed: number;
}

const cache = new Map<string, THREE.CanvasTexture>();

export function runeCircleTexture(d: RuneCircleDesign): THREE.CanvasTexture {
  const key = JSON.stringify(d);
  const hit = cache.get(key);
  if (hit) return hit;
  const S = 1024, C = S / 2;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  g.lineCap = 'round';
  g.shadowColor = '#fff';
  g.shadowBlur = 10;
  let s = d.seed * 7919 + 3;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const ring = (r: number, w: number) => { g.beginPath(); g.arc(C, C, r * C, 0, Math.PI * 2); g.lineWidth = w; g.stroke(); };
  ring(0.97, 7);
  ring(0.93, 3);
  ring(0.78, 4);
  ring(0.74, 2);
  for (const r of d.rings) ring(r, 3);
  // rune band between 0.78 and 0.93: little angular glyphs built from strokes
  const n = d.glyphs;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    g.save();
    g.translate(C + Math.cos(a) * 0.855 * C, C + Math.sin(a) * 0.855 * C);
    g.rotate(a + Math.PI / 2);
    g.lineWidth = 4;
    const w = 22, h = 30;
    g.beginPath();
    const strokes = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < strokes; k++) {
      const x0 = (Math.floor(rnd() * 3) - 1) * w * 0.5, y0 = (Math.floor(rnd() * 3) - 1) * h * 0.5;
      const x1 = (Math.floor(rnd() * 3) - 1) * w * 0.5, y1 = (Math.floor(rnd() * 3) - 1) * h * 0.5;
      g.moveTo(x0, y0);
      g.lineTo(x1 === x0 && y1 === y0 ? -x0 : x1, y1);
    }
    g.stroke();
    if (rnd() < 0.4) { g.beginPath(); g.arc(0, 0, 5, 0, Math.PI * 2); g.fill(); }
    g.restore();
    // separator ticks
    const a2 = a + Math.PI / n;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(C + Math.cos(a2) * 0.8 * C, C + Math.sin(a2) * 0.8 * C);
    g.lineTo(C + Math.cos(a2) * 0.91 * C, C + Math.sin(a2) * 0.91 * C);
    g.stroke();
  }
  // star polygon(s) inscribed in the inner ring
  if (d.star > 0) {
    const k = d.star, r = 0.74 * C;
    g.lineWidth = 5;
    // even k: two interleaved {k/2}-gons (hexagram = two triangles); odd k: one {k/2} star
    const offs = k % 2 === 0 ? [0, (2 * Math.PI) / k] : [0];
    const pts = k % 2 === 0 ? k / 2 : k;
    for (const off of offs) {
      g.beginPath();
      for (let i = 0; i <= pts; i++) {
        const a = off - Math.PI / 2 + (i * 2 * Math.PI * 2) / k;
        if (i === 0) g.moveTo(C + Math.cos(a) * r, C + Math.sin(a) * r);
        else g.lineTo(C + Math.cos(a) * r, C + Math.sin(a) * r);
      }
      g.closePath();
      g.stroke();
    }
    for (let i = 0; i < k; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / k;
      g.beginPath(); g.arc(C + Math.cos(a) * r, C + Math.sin(a) * r, 0.05 * C, 0, Math.PI * 2); g.lineWidth = 3; g.stroke();
      g.beginPath(); g.arc(C + Math.cos(a) * r, C + Math.sin(a) * r, 0.018 * C, 0, Math.PI * 2); g.fill();
    }
  }
  ring(0.36, 4);
  ring(0.12, 3);
  g.beginPath(); g.arc(C, C, 0.05 * C, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.userData.shared = true;
  cache.set(key, t);
  return t;
}

/** Flat additive rune circle of radius r lying on y (centre x, z). */
export function runeCircle(design: RuneCircleDesign, r: number, color: number, intensity: number): THREE.Mesh {
  const m = new THREE.MeshBasicMaterial({
    map: runeCircleTexture(design), color: new THREE.Color(color).multiplyScalar(intensity),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(r, 64).rotateX(-Math.PI / 2), m);
  mesh.renderOrder = 2;
  return mesh;
}
