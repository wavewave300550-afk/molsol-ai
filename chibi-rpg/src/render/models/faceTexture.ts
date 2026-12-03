import * as THREE from 'three';
import type { EyeStyle } from '../../core/types';

/**
 * Draws a chibi face (eyes, blush, mouth) on a canvas. The texture holds two
 * frames side by side: [eyes open | eyes closed]; blinking shifts the offset.
 */

const FRAME = 256;
const cache = new Map<string, THREE.CanvasTexture>();

/** Extra face details for dedicated character models. */
export interface FaceOptions {
  /** cat = small "w" (default), smirk = confident half smile, fang = open grin with a fang. */
  mouth?: 'cat' | 'smirk' | 'fang';
  /** Draw eyebrows in this colour. */
  brows?: string;
  /** Brow shape: calm (soft arc) or bold (angled, confident). */
  browShape?: 'calm' | 'bold';
}

function shade(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s * 1.05), Math.max(0, Math.min(1, hsl.l + amount)));
  return `#${c.getHexString()}`;
}

const LINE = '#4a3358';

function drawOpenEye(g: CanvasRenderingContext2D, x: number, y: number, color: string, style: EyeStyle, flip: boolean): void {
  g.save();
  g.translate(x, y);
  if (flip) g.scale(-1, 1);

  if (style === 'dot' || style === 'angry') {
    g.fillStyle = LINE;
    g.beginPath();
    g.ellipse(0, 0, 15, 21, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(-5, -8, 6, 0, Math.PI * 2);
    g.fill();
    if (style === 'angry') {
      g.strokeStyle = LINE;
      g.lineWidth = 7;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(-20, -36);
      g.lineTo(16, -26);
      g.stroke();
    }
    g.restore();
    return;
  }

  const rx = style === 'sharp' ? 24 : 26;
  const ry = style === 'sleepy' ? 30 : 34;

  // iris
  const grad = g.createLinearGradient(0, -ry, 0, ry);
  grad.addColorStop(0, shade(color, -0.3));
  grad.addColorStop(0.55, color);
  grad.addColorStop(1, shade(color, 0.22));
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  g.fill();

  // pupil
  g.fillStyle = shade(color, -0.42);
  g.beginPath();
  g.ellipse(0, 2, rx * 0.45, ry * 0.5, 0, 0, Math.PI * 2);
  g.fill();

  // highlights
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.ellipse(-rx * 0.38, -ry * 0.38, rx * 0.36, ry * 0.3, -0.3, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(rx * 0.4, ry * 0.42, rx * 0.16, 0, Math.PI * 2);
  g.fill();
  if (style === 'sparkle') {
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.arc(rx * 0.1, ry * 0.15, 3.5, 0, Math.PI * 2);
    g.fill();
  }

  // upper lash line
  g.strokeStyle = LINE;
  g.lineCap = 'round';
  g.lineWidth = 8;
  g.beginPath();
  if (style === 'sleepy') {
    g.moveTo(-rx - 4, -ry * 0.25);
    g.quadraticCurveTo(0, -ry * 0.55, rx + 4, -ry * 0.25);
  } else if (style === 'sharp') {
    g.moveTo(-rx - 2, -ry * 0.55);
    g.quadraticCurveTo(0, -ry * 1.15, rx + 8, -ry * 0.95);
  } else {
    g.moveTo(-rx - 2, -ry * 0.45);
    g.quadraticCurveTo(0, -ry * 1.22, rx + 4, -ry * 0.5);
  }
  g.stroke();
  // little lash flick
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(rx + 2, -ry * 0.55);
  g.lineTo(rx + 12, -ry * 0.75);
  g.stroke();

  if (style === 'sleepy') {
    // heavy lid: cover the top of the eye with skin-less transparent cut
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.ellipse(0, -ry * 0.95, rx + 10, ry * 0.62, 0, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = LINE;
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(-rx - 4, -ry * 0.3);
    g.quadraticCurveTo(0, -ry * 0.42, rx + 4, -ry * 0.3);
    g.stroke();
  }
  g.restore();
}

function drawClosedEye(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.save();
  g.translate(x, y);
  g.strokeStyle = LINE;
  g.lineWidth = 8;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-24, 0);
  g.quadraticCurveTo(0, 18, 24, 0);
  g.stroke();
  g.restore();
}

function drawBrows(g: CanvasRenderingContext2D, cx: number, eyeY: number, dx: number, color: string, shape: 'calm' | 'bold'): void {
  g.save();
  g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineWidth = shape === 'bold' ? 9 : 7;
  for (const s of [-1, 1]) {
    const x = cx + s * dx;
    const y = eyeY - 50;
    g.beginPath();
    if (shape === 'bold') {
      // inner end lower: confident / mischievous
      g.moveTo(x - s * 24, y + 8);
      g.quadraticCurveTo(x, y - 6, x + s * 22, y - 2);
    } else {
      g.moveTo(x - s * 22, y + 4);
      g.quadraticCurveTo(x, y - 8, x + s * 22, y + 2);
    }
    g.stroke();
  }
  g.restore();
}

function drawMouth(g: CanvasRenderingContext2D, cx: number, my: number, style: EyeStyle, mouth: FaceOptions['mouth']): void {
  g.strokeStyle = LINE;
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (mouth === 'smirk') {
    g.beginPath();
    g.moveTo(cx - 14, my);
    g.quadraticCurveTo(cx + 2, my + 8, cx + 15, my - 5);
    g.stroke();
    return;
  }
  if (mouth === 'fang') {
    // open grin
    g.fillStyle = '#7a2a3a';
    g.beginPath();
    g.moveTo(cx - 17, my - 4);
    g.quadraticCurveTo(cx, my - 1, cx + 17, my - 4);
    g.quadraticCurveTo(cx + 4, my + 20, cx - 17, my - 4);
    g.fill();
    g.stroke();
    // tongue
    g.fillStyle = '#ff8a9a';
    g.beginPath();
    g.ellipse(cx + 2, my + 8, 7, 4, 0, 0, Math.PI * 2);
    g.fill();
    // fang
    g.fillStyle = '#ffffff';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(cx - 11, my - 3);
    g.lineTo(cx - 6, my + 8);
    g.lineTo(cx - 3, my - 2);
    g.closePath();
    g.fill();
    g.stroke();
    return;
  }
  g.beginPath();
  if (style === 'angry') {
    g.moveTo(cx - 10, my + 4);
    g.quadraticCurveTo(cx, my - 4, cx + 10, my + 4);
  } else if (style === 'dot') {
    g.fillStyle = '#e87a9a';
    g.ellipse(cx, my, 7, 5, 0, 0, Math.PI * 2);
    g.fill();
  } else {
    // small "w" cat mouth
    g.moveTo(cx - 12, my - 2);
    g.quadraticCurveTo(cx - 6, my + 7, cx, my);
    g.quadraticCurveTo(cx + 6, my + 7, cx + 12, my - 2);
  }
  g.stroke();
}

function drawFrame(g: CanvasRenderingContext2D, ox: number, color: string, style: EyeStyle, closed: boolean, opts: FaceOptions = {}): void {
  const eyeY = 112;
  const dx = 57;
  const cx = ox + FRAME / 2;

  // blush
  for (const s of [-1, 1]) {
    const bx = cx + s * (dx + 14);
    const by = eyeY + 46;
    const grad = g.createRadialGradient(bx, by, 2, bx, by, 26);
    grad.addColorStop(0, 'rgba(255,140,170,0.75)');
    grad.addColorStop(1, 'rgba(255,140,170,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(bx, by, 26, 15, 0, 0, Math.PI * 2);
    g.fill();
  }

  for (const s of [-1, 1]) {
    if (closed) drawClosedEye(g, cx + s * dx, eyeY + 4);
    else drawOpenEye(g, cx + s * dx, eyeY, color, style, s > 0);
  }
  if (opts.brows) drawBrows(g, cx, eyeY, dx, opts.brows, opts.browShape ?? 'calm');
  drawMouth(g, cx, eyeY + 58, style, opts.mouth);
}

export function faceTexture(eyeColor: string, style: EyeStyle, opts?: FaceOptions): THREE.CanvasTexture {
  const key = `${eyeColor}:${style}:${opts ? JSON.stringify(opts) : ''}`;
  let tex = cache.get(key);
  if (!tex) {
    const c = document.createElement('canvas');
    c.width = FRAME * 2;
    c.height = FRAME;
    const g = c.getContext('2d')!;
    drawFrame(g, 0, eyeColor, style, false, opts);
    drawFrame(g, FRAME, eyeColor, style, true, opts);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 2;
    tex.repeat.set(0.5, 1);
    cache.set(key, tex);
  }
  const t = tex.clone();
  t.repeat.set(0.5, 1);
  t.needsUpdate = true;
  return t;
}
