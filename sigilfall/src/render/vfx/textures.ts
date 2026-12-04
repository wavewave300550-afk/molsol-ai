/**
 * Procedural VFX textures, generated once on canvas and cached:
 * - a sprite atlas (4×2 cells) used by the particle systems,
 * - an anime star-burst flare, a soft shockwave ring, tileable noise,
 * - an intricate rune circle for magic circles.
 */
import * as THREE from 'three';

export const ATLAS_SHAPES = ['glow', 'spark', 'streak', 'ring', 'smoke', 'petal', 'dot', 'shard'] as const;
export type ParticleShape = (typeof ATLAS_SHAPES)[number];

function canvas(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function tex(c: HTMLCanvasElement, srgb = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let atlas: THREE.Texture | null = null;
/** 512×256 atlas: row 0 = glow, spark, streak, ring; row 1 = smoke, petal, dot, shard. White shapes in alpha. */
export function particleAtlas(): THREE.Texture {
  if (atlas) return atlas;
  const S = 128;
  const [c, g] = canvas(S * 4, S * 2);
  const cell = (i: number, fn: (cx: number, cy: number) => void) => {
    const cx = (i % 4) * S + S / 2, cy = Math.floor(i / 4) * S + S / 2;
    g.save();
    g.beginPath();
    g.rect(cx - S / 2, cy - S / 2, S, S);
    g.clip();
    fn(cx, cy);
    g.restore();
  };
  const radial = (cx: number, cy: number, r: number, stops: [number, number][]) => {
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (const [o, a] of stops) grd.addColorStop(o, `rgba(255,255,255,${a})`);
    g.fillStyle = grd;
    g.fillRect(cx - r, cy - r, r * 2, r * 2);
  };
  // 0 glow
  cell(0, (cx, cy) => radial(cx, cy, 62, [[0, 1], [0.18, 0.85], [0.45, 0.32], [0.75, 0.08], [1, 0]]));
  // 1 sparkle: four-point star with a hot core
  cell(1, (cx, cy) => {
    radial(cx, cy, 34, [[0, 0.9], [0.4, 0.25], [1, 0]]);
    for (const [sx, sy] of [[1, 0.075], [0.075, 1], [0.6, 0.045], [0.045, 0.6]] as [number, number][]) {
      g.save();
      g.translate(cx, cy);
      if (sx < 0.7 && sy < 0.7) g.rotate(Math.PI / 4);
      g.scale(sx, sy);
      const grd = g.createRadialGradient(0, 0, 0, 0, 0, 62);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.35, 'rgba(255,255,255,0.55)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(0, 0, 62, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  });
  // 2 streak (horizontal, hot centre line)
  cell(2, (cx, cy) => {
    g.save();
    g.translate(cx, cy);
    g.scale(1, 0.16);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, 62);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.5, 'rgba(255,255,255,0.6)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, 62, 0, Math.PI * 2);
    g.fill();
    g.restore();
  });
  // 3 ring
  cell(3, (cx, cy) => {
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, 62);
    grd.addColorStop(0, 'rgba(255,255,255,0)');
    grd.addColorStop(0.55, 'rgba(255,255,255,0.05)');
    grd.addColorStop(0.8, 'rgba(255,255,255,1)');
    grd.addColorStop(0.9, 'rgba(255,255,255,0.4)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(cx - 64, cy - 64, 128, 128);
  });
  // 4 smoke puff: lumpy cloud built from many soft blobs
  cell(4, (cx, cy) => {
    const r = rng(7);
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2, d = r() * 26;
      const rr = 14 + r() * 22;
      radial(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rr, [[0, 0.32], [0.6, 0.14], [1, 0]]);
    }
  });
  // 5 petal
  cell(5, (cx, cy) => {
    g.save();
    g.translate(cx, cy);
    g.rotate(-0.4);
    const grd = g.createLinearGradient(-40, 0, 40, 0);
    grd.addColorStop(0, 'rgba(255,255,255,0.75)');
    grd.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(-44, 0);
    g.bezierCurveTo(-20, -30, 22, -30, 44, -6);
    g.lineTo(34, 0);
    g.lineTo(44, 6);
    g.bezierCurveTo(22, 30, -20, 30, -44, 0);
    g.fill();
    g.restore();
  });
  // 6 dot: crisp core
  cell(6, (cx, cy) => radial(cx, cy, 40, [[0, 1], [0.45, 1], [0.65, 0.4], [1, 0]]));
  // 7 shard (diamond)
  cell(7, (cx, cy) => {
    g.save();
    g.translate(cx, cy);
    const grd = g.createLinearGradient(-30, -50, 30, 50);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(1, 'rgba(255,255,255,0.55)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(0, -56);
    g.lineTo(22, 0);
    g.lineTo(0, 56);
    g.lineTo(-22, 0);
    g.closePath();
    g.fill();
    g.restore();
  });
  atlas = tex(c);
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  return atlas;
}

let flare: THREE.Texture | null = null;
/** Anime impact star: long spikes plus a round glow. */
export function flareTexture(): THREE.Texture {
  if (flare) return flare;
  const S = 256;
  const [c, g] = canvas(S);
  const cx = S / 2;
  const grd = g.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.12, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0.25)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  const spikes: [number, number, number][] = [[0, 1, 0.05], [Math.PI / 2, 1, 0.05], [Math.PI / 4, 0.55, 0.035], [-Math.PI / 4, 0.55, 0.035], [0.3, 0.38, 0.02], [1.9, 0.42, 0.02], [3.6, 0.36, 0.02], [5.2, 0.4, 0.02]];
  for (const [a, len, w] of spikes) {
    g.save();
    g.translate(cx, cx);
    g.rotate(a);
    g.scale(len, w);
    const sg = g.createRadialGradient(0, 0, 0, 0, 0, cx);
    sg.addColorStop(0, 'rgba(255,255,255,1)');
    sg.addColorStop(0.4, 'rgba(255,255,255,0.5)');
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sg;
    g.beginPath();
    g.arc(0, 0, cx, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  flare = tex(c);
  return flare;
}

let ringT: THREE.Texture | null = null;
/** Shockwave: bright leading edge, soft trailing haze. */
export function shockTexture(): THREE.Texture {
  if (ringT) return ringT;
  const S = 256;
  const [c, g] = canvas(S);
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.04)');
  grd.addColorStop(0.78, 'rgba(255,255,255,0.35)');
  grd.addColorStop(0.9, 'rgba(255,255,255,1)');
  grd.addColorStop(0.95, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  ringT = tex(c);
  return ringT;
}

let noiseT: THREE.Texture | null = null;
/** Tileable value-noise (fbm) in all channels, for scrolling energy shaders. */
export function noiseTexture(): THREE.Texture {
  if (noiseT) return noiseT;
  const S = 128;
  const [c, g] = canvas(S);
  const img = g.createImageData(S, S);
  const r = rng(1337);
  const grid = (n: number) => {
    const v = new Float32Array(n * n);
    for (let i = 0; i < v.length; i++) v[i] = r();
    return (x: number, y: number) => {
      const xi = Math.floor(x) % n, yi = Math.floor(y) % n;
      const xf = x - Math.floor(x), yf = y - Math.floor(y);
      const s = (t: number) => t * t * (3 - 2 * t);
      const a = v[yi * n + xi], b = v[yi * n + ((xi + 1) % n)], cc = v[((yi + 1) % n) * n + xi], d = v[((yi + 1) % n) * n + ((xi + 1) % n)];
      return a + (b - a) * s(xf) + (cc - a) * s(yf) + (a - b - cc + d) * s(xf) * s(yf);
    };
  };
  const octs = [grid(4), grid(8), grid(16), grid(32)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0, amp = 0.5, tot = 0;
    octs.forEach((o, k) => { const f = 4 << k; v += o((x / S) * f, (y / S) * f) * amp; tot += amp; amp *= 0.5; });
    const b = Math.round((v / tot) * 255);
    const i = (y * S + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = b;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  noiseT = tex(c);
  noiseT.wrapS = noiseT.wrapT = THREE.RepeatWrapping;
  return noiseT;
}

let runeT: THREE.Texture | null = null;
/** Intricate anime magic circle with procedural glyph bands. */
export function runeCircleTexture(): THREE.Texture {
  if (runeT) return runeT;
  const S = 1024;
  const [c, g] = canvas(S);
  const r = rng(99);
  g.translate(S / 2, S / 2);
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.shadowColor = 'rgba(255,255,255,0.9)';
  g.shadowBlur = 10;
  const circle = (rad: number, w: number, dash: number[] = []) => { g.setLineDash(dash); g.lineWidth = w; g.beginPath(); g.arc(0, 0, rad, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); };
  circle(500, 7); circle(484, 2.5); circle(420, 3); circle(404, 1.5, [6, 10]); circle(300, 4); circle(286, 1.5); circle(170, 3.5); circle(92, 3); circle(40, 2.5);
  const poly = (rad: number, n: number, step: number, w: number, rot = 0) => {
    g.lineWidth = w;
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = ((i * step) / n) * Math.PI * 2 - Math.PI / 2 + rot;
      const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
  };
  poly(300, 8, 3, 3); poly(300, 4, 1, 2, Math.PI / 4); poly(170, 6, 2, 3); poly(170, 3, 1, 1.5, Math.PI);
  // glyph band: little procedural runes between r=420 and r=484
  const glyph = (size: number) => {
    const strokes = 2 + Math.floor(r() * 3);
    g.lineWidth = 3;
    g.beginPath();
    for (let k = 0; k < strokes; k++) {
      const pts = 2 + Math.floor(r() * 2);
      let x = (r() - 0.5) * size, y = (r() - 0.5) * size;
      g.moveTo(x, y);
      for (let p = 0; p < pts; p++) {
        x = Math.round((r() - 0.5) * 2) * size * 0.5;
        y = Math.round((r() - 0.5) * 2) * size * 0.5;
        g.lineTo(x, y);
      }
    }
    g.stroke();
    if (r() < 0.4) { g.beginPath(); g.arc((r() - 0.5) * size * 0.6, (r() - 0.5) * size * 0.6, size * 0.12, 0, Math.PI * 2); g.fill(); }
  };
  const band = (rad: number, n: number, size: number) => {
    for (let i = 0; i < n; i++) {
      g.save();
      g.rotate((i / n) * Math.PI * 2);
      g.translate(0, -rad);
      glyph(size);
      g.restore();
    }
  };
  band(452, 40, 26);
  band(352, 28, 22);
  band(230, 16, 20);
  // small orbs on the outer ring
  for (let i = 0; i < 16; i++) {
    g.save();
    g.rotate((i / 16) * Math.PI * 2);
    g.beginPath();
    g.arc(0, -404, i % 2 ? 7 : 12, 0, Math.PI * 2);
    if (i % 2) g.fill(); else { g.lineWidth = 3; g.stroke(); }
    g.restore();
  }
  runeT = tex(c);
  runeT.generateMipmaps = true;
  runeT.minFilter = THREE.LinearMipmapLinearFilter;
  runeT.anisotropy = 4;
  return runeT;
}
