import * as THREE from 'three';
import { mulberry32 } from '../core/math';

/**
 * Procedural textures drawn on canvases at startup. Everything in the game is
 * generated in code, so there are no external art files to license or load.
 * Results are cached: these textures are shared and must never be disposed
 * by a world.
 */

const cache = new Map<string, THREE.Texture>();

function cached<T extends THREE.Texture>(key: string, make: () => T): T {
  let t = cache.get(key) as T | undefined;
  if (!t) {
    t = make();
    cache.set(key, t);
  }
  return t;
}

function canvas(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement, srgb: boolean, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function shade(hex: string, amt: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amt)));
  return '#' + c.getHexString();
}

/** Soft radial glow used by sprites and halos. */
export function glowTexture(): THREE.Texture {
  return cached('glow', () => {
    const [c, ctx] = canvas(128);
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return toTexture(c, false, false);
  });
}

/** Irregular flagstones. Returns a colour map plus a matching bump map. */
export function flagstoneTextures(base = '#4a4458', seed = 7): { map: THREE.Texture; bump: THREE.Texture } {
  const key = `flag:${base}:${seed}`;
  const map = cached(key + ':map', () => drawFlagstones(base, seed, false));
  const bump = cached(key + ':bump', () => drawFlagstones(base, seed, true));
  return { map, bump };
}

function drawFlagstones(base: string, seed: number, heightMode: boolean): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = canvas(size);
  const rnd = mulberry32(seed);
  ctx.fillStyle = heightMode ? '#1a1a1a' : shade(base, -0.16);
  ctx.fillRect(0, 0, size, size);
  const cells = 4;
  const cs = size / cells;
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      // occasionally merge into a long slab
      const wide = rnd() < 0.18 && gx < cells - 1;
      const w = wide ? cs * 2 : cs;
      const x0 = gx * cs;
      const y0 = gy * cs;
      const gap = 5 + rnd() * 3;
      const j = () => (rnd() - 0.5) * 7;
      ctx.beginPath();
      ctx.moveTo(x0 + gap + j(), y0 + gap + j());
      ctx.lineTo(x0 + w - gap + j(), y0 + gap + j());
      ctx.lineTo(x0 + w - gap + j(), y0 + cs - gap + j());
      ctx.lineTo(x0 + gap + j(), y0 + cs - gap + j());
      ctx.closePath();
      if (heightMode) {
        const v = 150 + Math.floor(rnd() * 60);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
      } else {
        ctx.fillStyle = shade(base, (rnd() - 0.5) * 0.1);
      }
      ctx.fill();
      if (!heightMode) {
        ctx.strokeStyle = shade(base, 0.07);
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (wide) gx++;
    }
  }
  // surface grit and cracks
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = rnd() * 2.2;
    const l = rnd();
    ctx.fillStyle = heightMode
      ? `rgba(${l > 0.5 ? 255 : 0},${l > 0.5 ? 255 : 0},${l > 0.5 ? 255 : 0},0.08)`
      : `rgba(${l > 0.5 ? 255 : 0},${l > 0.5 ? 240 : 0},${l > 0.5 ? 255 : 0},0.05)`;
    ctx.fillRect(x, y, r, r);
  }
  ctx.strokeStyle = heightMode ? 'rgba(0,0,0,0.6)' : 'rgba(10,6,20,0.45)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) {
    let x = rnd() * size;
    let y = rnd() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (rnd() - 0.5) * 40;
      y += (rnd() - 0.5) * 40;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return toTexture(c, !heightMode);
}

/** Running-bond stone bricks for walls. */
export function brickTextures(base = '#3e3850', seed = 11): { map: THREE.Texture; bump: THREE.Texture } {
  const key = `brick:${base}:${seed}`;
  const map = cached(key + ':map', () => drawBricks(base, seed, false));
  const bump = cached(key + ':bump', () => drawBricks(base, seed, true));
  return { map, bump };
}

function drawBricks(base: string, seed: number, heightMode: boolean): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = canvas(size);
  const rnd = mulberry32(seed);
  ctx.fillStyle = heightMode ? '#202020' : shade(base, -0.18);
  ctx.fillRect(0, 0, size, size);
  const rows = 8;
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * 0.5;
    const cols = 4;
    const cw = size / cols;
    for (let k = -1; k < cols + 1; k++) {
      const x = (k + off) * cw;
      const g = 3 + rnd() * 2;
      if (heightMode) {
        const v = 140 + Math.floor(rnd() * 70);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
      } else {
        ctx.fillStyle = shade(base, (rnd() - 0.5) * 0.12);
      }
      ctx.fillRect(x + g, r * rh + g, cw - g * 2, rh - g * 2);
      if (!heightMode) {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(x + g, r * rh + g, cw - g * 2, 3);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(x + g, r * rh + rh - g - 4, cw - g * 2, 4);
      }
    }
  }
  for (let i = 0; i < 3000; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const a = rnd() * 0.07;
    ctx.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.5})`;
    ctx.fillRect(x, y, 2, 2);
  }
  // moss / damp streaks near the bottom (not in height mode)
  if (!heightMode) {
    for (let i = 0; i < 14; i++) {
      const x = rnd() * size;
      const g = ctx.createLinearGradient(0, size * 0.6, 0, size);
      g.addColorStop(0, 'rgba(60,90,90,0)');
      g.addColorStop(1, 'rgba(60,110,100,0.22)');
      ctx.fillStyle = g;
      ctx.fillRect(x, size * 0.6, 10 + rnd() * 30, size * 0.4);
    }
  }
  return toTexture(c, !heightMode);
}

/** Wood planks with grain. */
export function woodTexture(base = '#5a3a26', seed = 3): THREE.Texture {
  return cached(`wood:${base}:${seed}`, () => {
    const [c, ctx] = canvas(256);
    const rnd = mulberry32(seed);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      const y = rnd() * 256;
      ctx.strokeStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,220,180,0.07)';
      ctx.lineWidth = 0.5 + rnd() * 1.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= 256; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * 2);
      ctx.stroke();
    }
    for (let p = 0; p < 4; p++) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, p * 64, 256, 2);
    }
    return toTexture(c, true);
  });
}

/** A shelf row full of book spines, tiled horizontally. */
export function bookSpinesTexture(seed = 21): THREE.Texture {
  return cached(`books:${seed}`, () => {
    const W = 512;
    const H = 256;
    const [c, ctx] = canvas(W, H);
    const rnd = mulberry32(seed);
    const palette = ['#6b2335', '#283e6b', '#2f5a45', '#7a5a2a', '#4a2a63', '#7c3b2a', '#1f4d56', '#5c5c66', '#80632f'];
    ctx.fillStyle = '#140d0a';
    ctx.fillRect(0, 0, W, H);
    const rows = 2;
    const rh = H / rows;
    for (let r = 0; r < rows; r++) {
      let x = 0;
      while (x < W) {
        const w = 10 + Math.floor(rnd() * 18);
        const h = rh * (0.62 + rnd() * 0.33);
        const col = palette[Math.floor(rnd() * palette.length)];
        const y = (r + 1) * rh - h - 6;
        const lean = rnd() < 0.08;
        ctx.save();
        if (lean) {
          ctx.translate(x + w / 2, y + h);
          ctx.rotate(-0.18);
          ctx.translate(-(x + w / 2), -(y + h));
        }
        const g = ctx.createLinearGradient(x, 0, x + w, 0);
        g.addColorStop(0, shade(col, -0.12));
        g.addColorStop(0.35, shade(col, 0.08));
        g.addColorStop(1, shade(col, -0.2));
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w - 1, h);
        ctx.fillStyle = 'rgba(232,196,106,0.75)';
        const bands = 1 + Math.floor(rnd() * 3);
        for (let b = 0; b < bands; b++) ctx.fillRect(x + 1, y + 8 + b * 10 + rnd() * 4, w - 3, 2);
        if (rnd() < 0.5) {
          ctx.fillStyle = 'rgba(232,196,106,0.5)';
          ctx.fillRect(x + w / 2 - 2, y + h * 0.45, 3, h * 0.18);
        }
        ctx.restore();
        x += w;
        if (rnd() < 0.06) x += 8 + rnd() * 20; // gaps
      }
      // shelf plank
      ctx.fillStyle = '#3a2416';
      ctx.fillRect(0, (r + 1) * rh - 6, W, 6);
    }
    return toTexture(c, true);
  });
}

/** Draws one procedural rune glyph (strokes on a 3x3 lattice) into ctx. */
export function drawGlyph(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, rnd: () => number): void {
  const pts: [number, number][] = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) pts.push([cx + (x - 1) * size * 0.5, cy + (y - 1) * size * 0.5]);
  const strokes = 2 + Math.floor(rnd() * 3);
  ctx.beginPath();
  let cur = Math.floor(rnd() * 9);
  ctx.moveTo(pts[cur][0], pts[cur][1]);
  for (let s = 0; s < strokes; s++) {
    let next = Math.floor(rnd() * 9);
    if (next === cur) next = (next + 4) % 9;
    ctx.lineTo(pts[next][0], pts[next][1]);
    cur = next;
  }
  ctx.stroke();
  if (rnd() < 0.5) {
    const p = pts[Math.floor(rnd() * 9)];
    ctx.beginPath();
    ctx.arc(p[0], p[1], size * 0.12, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** White rune circle on transparent background; tint it with material colour. */
export function runeCircleTexture(seed = 5, variant: 'ornate' | 'simple' = 'ornate'): THREE.Texture {
  return cached(`rune:${seed}:${variant}`, () => {
    const S = 512;
    const [c, ctx] = canvas(S);
    const rnd = mulberry32(seed);
    const cx = S / 2;
    ctx.strokeStyle = 'white';
    ctx.fillStyle = 'white';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'white';
    ctx.shadowBlur = 6;
    const ring = (r: number, w: number) => {
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.arc(cx, cx, r, 0, Math.PI * 2);
      ctx.stroke();
    };
    ring(244, 5);
    ring(230, 2);
    if (variant === 'ornate') {
      // glyph band
      const n = 18;
      ctx.lineWidth = 2.6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        ctx.save();
        ctx.translate(cx + Math.cos(a) * 205, cx + Math.sin(a) * 205);
        ctx.rotate(a + Math.PI / 2);
        drawGlyph(ctx, 0, 0, 26, rnd);
        ctx.restore();
      }
      ring(180, 3);
      // ticks
      ctx.lineWidth = 2;
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const r0 = i % 6 === 0 ? 160 : 170;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cx + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * 180, cx + Math.sin(a) * 180);
        ctx.stroke();
      }
    }
    // two interlocking triangles (hexagram) + inner circle
    const tri = (r: number, rot: number) => {
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const a = rot + (i / 3) * Math.PI * 2;
        const x = cx + Math.cos(a) * r;
        const y = cx + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    const inner = variant === 'ornate' ? 158 : 220;
    ctx.lineWidth = 3;
    tri(inner, -Math.PI / 2);
    tri(inner, Math.PI / 2);
    ring(inner * 0.5, 2.5);
    ring(inner * 0.22, 4);
    // small orbs at hexagram tips
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * inner, cx + Math.sin(a) * inner, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    const t = toTexture(c, false, false);
    return t;
  });
}

/** Single rune glyph, used for floating glyph particles and UI. */
export function glyphTexture(seed: number): THREE.Texture {
  return cached(`glyph:${seed}`, () => {
    const [c, ctx] = canvas(64);
    const rnd = mulberry32(seed);
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'white';
    ctx.shadowBlur = 6;
    drawGlyph(ctx, 32, 32, 40, rnd);
    return toTexture(c, false, false);
  });
}

/** Soft cloud puff for the sea of clouds around the hub. */
export function cloudTexture(): THREE.Texture {
  return cached('cloud', () => {
    const [c, ctx] = canvas(256);
    const rnd = mulberry32(99);
    for (let i = 0; i < 26; i++) {
      const x = 128 + (rnd() - 0.5) * 140;
      const y = 140 + (rnd() - 0.5) * 60;
      const r = 30 + rnd() * 50;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.35)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
    }
    return toTexture(c, false, false);
  });
}

/** A single page of parchment with scribbles, for floating page props. */
export function pageTexture(): THREE.Texture {
  return cached('page', () => {
    const [c, ctx] = canvas(128, 160);
    const rnd = mulberry32(42);
    ctx.fillStyle = '#e9dcc0';
    ctx.fillRect(0, 0, 128, 160);
    const g = ctx.createRadialGradient(64, 80, 20, 64, 80, 110);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(90,60,20,0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 160);
    ctx.strokeStyle = 'rgba(40,30,60,0.55)';
    ctx.lineWidth = 1.5;
    for (let y = 18; y < 150; y += 9) {
      ctx.beginPath();
      let x = 12;
      ctx.moveTo(x, y);
      while (x < 116) {
        x += 3 + rnd() * 6;
        ctx.lineTo(Math.min(x, 116), y + (rnd() - 0.5) * 2);
      }
      ctx.stroke();
    }
    return toTexture(c, true, false);
  });
}

/** Grimoire cover texture: tooled leather with a rune medallion. */
export function grimoireCoverTexture(cover: number, trim: number, seed = 1): THREE.Texture {
  return cached(`cover:${cover}:${trim}:${seed}`, () => {
    const [c, ctx] = canvas(256, 320);
    const rnd = mulberry32(seed);
    const base = '#' + new THREE.Color(cover).getHexString();
    const gold = '#' + new THREE.Color(trim).getHexString();
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 320);
    for (let i = 0; i < 1800; i++) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(rnd() * 256, rnd() * 320, 2, 2);
    }
    ctx.strokeStyle = gold;
    ctx.lineWidth = 6;
    ctx.strokeRect(14, 14, 228, 292);
    ctx.lineWidth = 2;
    ctx.strokeRect(26, 26, 204, 268);
    // corner flourishes
    for (const [x, y] of [
      [26, 26],
      [230, 26],
      [26, 294],
      [230, 294],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
    // medallion
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(128, 160, 58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(128, 160, 46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    drawGlyph(ctx, 128, 160, 50, rnd);
    return toTexture(c, true, false);
  });
}
