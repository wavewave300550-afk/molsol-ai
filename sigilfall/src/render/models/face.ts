/**
 * Anime faces for the miniatures.
 *
 * A face is a decal mesh conformed to the head surface (two patches: eyes+brows and
 * mouth) sampling a shared expression atlas. The atlas is drawn once per face style in
 * a channel-encoded, premultiplied form:
 *   R = ink (lash lines, pupils, brows / lip lines), G = iris (or mouth interior / blush),
 *   B = white (sclera, highlights, teeth), A = coverage.
 * The shader recolours those layers per character (iris, lash, brow, skin-derived lip
 * colours, optional HDR glowing irises) so every hero shares four textures.
 */
import * as THREE from 'three';
import type { MiniMaterialUniforms } from '../materials';

export type FaceStyle = 'hero' | 'stern' | 'fierce' | 'gentle';
export type Expression = 'neutral' | 'determined' | 'shout' | 'hurt' | 'happy' | 'ko' | 'focus';
export const EXPRESSIONS: Expression[] = ['neutral', 'determined', 'shout', 'hurt', 'happy', 'ko', 'focus'];

const AW = 1024, AH = 1024;
const EW = 512, EH = 192; // eye cells: 2 x 4
const MW = 256, MH = 128; // mouth cells: 4 x 2, below the eye cells

const EYE_IDX: Record<Expression | 'blink', number> = { neutral: 0, determined: 1, shout: 2, hurt: 3, happy: 4, ko: 5, focus: 6, blink: 7 };
const MOUTH = { neutral: 0, smile: 1, firm: 2, shout: 3, grit: 4, open: 5, ko: 6, snarl: 7 } as const;

function eyeCell(i: number): THREE.Vector4 {
  const x = (i % 2) * EW, y = Math.floor(i / 2) * EH;
  return new THREE.Vector4(x / AW, 1 - (y + EH) / AH, EW / AW, EH / AH);
}
function mouthCell(i: number): THREE.Vector4 {
  const x = (i % 4) * MW, y = 4 * EH + Math.floor(i / 4) * MH;
  return new THREE.Vector4(x / AW, 1 - (y + MH) / AH, MW / AW, MH / AH);
}
const EYE_CELLS = Array.from({ length: 8 }, (_, i) => eyeCell(i));
const MOUTH_CELLS = Array.from({ length: 8 }, (_, i) => mouthCell(i));

// channel paints
const W = 'rgb(0,0,255)';
const I = 'rgb(0,255,0)';
const K = 'rgb(255,0,0)';
const mix = (k: number, i: number, w: number, a = 1) => `rgba(${Math.round(k * 255)},${Math.round(i * 255)},${Math.round(w * 255)},${a})`;

// ====================================================================== eye drawing
interface EyeP {
  h: number; // relative eye height
  arc: number; // upper lid arch
  tilt: number; // outer corner up
  open: number; // 0..1
  lower: number; // lower lid lift
  iris: number;
  irisY: number;
  pupil: number;
  slit: boolean;
  lash: number;
  flick: number;
  shine: number;
  mode: 'open' | 'shut' | 'happy' | 'squeeze' | 'faint';
}
interface BrowP { y: number; ang: number; curve: number; thick: number; len: number; inner: number }

interface StyleDef { eye: EyeP; brow: BrowP }

const STYLE: Record<FaceStyle, StyleDef> = {
  hero: {
    eye: { h: 0.96, arc: 0.34, tilt: 0.06, open: 1, lower: 0, iris: 0.66, irisY: -0.06, pupil: 0.42, slit: false, lash: 0.2, flick: 0.32, shine: 1, mode: 'open' },
    brow: { y: 1.5, ang: 0.12, curve: 0.08, thick: 0.17, len: 1.15, inner: 0 },
  },
  gentle: {
    eye: { h: 1.04, arc: 0.48, tilt: -0.06, open: 1, lower: 0, iris: 0.72, irisY: -0.08, pupil: 0.4, slit: false, lash: 0.17, flick: 0.2, shine: 1.15, mode: 'open' },
    brow: { y: 1.62, ang: -0.06, curve: 0.16, thick: 0.11, len: 1.1, inner: 0.06 },
  },
  stern: {
    eye: { h: 0.74, arc: 0.12, tilt: 0.14, open: 1, lower: 0.04, iris: 0.6, irisY: 0.02, pupil: 0.4, slit: false, lash: 0.22, flick: 0.38, shine: 0.85, mode: 'open' },
    brow: { y: 1.3, ang: 0.24, curve: 0.02, thick: 0.2, len: 1.2, inner: -0.06 },
  },
  fierce: {
    eye: { h: 0.72, arc: 0.06, tilt: 0.26, open: 1, lower: 0.05, iris: 0.5, irisY: 0.02, pupil: 0.36, slit: true, lash: 0.24, flick: 0.48, shine: 0.75, mode: 'open' },
    brow: { y: 1.24, ang: 0.42, curve: -0.04, thick: 0.24, len: 1.25, inner: -0.12 },
  },
};

function exprEye(style: FaceStyle, e: Expression | 'blink'): { eye: EyeP; brow: BrowP; eyeL?: Partial<EyeP>; blush?: number; sweat?: boolean } {
  const base = STYLE[style];
  const eye = { ...base.eye };
  const brow = { ...base.brow };
  switch (e) {
    case 'neutral': break;
    case 'determined':
      eye.open = 0.84; eye.pupil *= 0.9; eye.lower += 0.05;
      brow.ang += 0.2; brow.y -= 0.1; brow.inner -= 0.08;
      break;
    case 'shout':
      eye.open = 1.08; eye.iris *= 0.82; eye.pupil *= 0.8; eye.lower -= 0.04;
      brow.ang += 0.42; brow.y -= 0.02; brow.inner -= 0.16; brow.thick *= 1.1;
      break;
    case 'hurt':
      eye.open = 0.55; eye.lower += 0.18; eye.iris *= 0.95;
      brow.ang = -0.38; brow.y += 0.04; brow.inner = 0.22; brow.curve = 0.05;
      return { eye, brow, eyeL: { mode: 'squeeze' }, sweat: true };
    case 'happy':
      eye.mode = 'happy';
      brow.ang = -0.1; brow.y += 0.12; brow.curve = 0.2; brow.inner = 0.06;
      return { eye, brow, blush: 1 };
    case 'ko':
      eye.mode = 'faint';
      brow.ang = -0.32; brow.y += 0.02; brow.inner = 0.18;
      break;
    case 'focus':
      eye.open = 0.62; eye.lower += 0.1; eye.iris *= 0.92;
      brow.ang += 0.1; brow.y -= 0.14; brow.curve = -0.02;
      break;
    case 'blink':
      eye.mode = 'shut';
      break;
  }
  return { eye, brow };
}

type Pt = [number, number];
function bez(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
}

/** Draw one eye in local coords (x: -1 outer .. +1 inner, y up). Context already transformed. */
function drawEye(g: CanvasRenderingContext2D, P: EyeP): void {
  const h = P.h;
  const O: Pt = [-1, 0.08 + P.tilt * 0.55];
  const In: Pt = [1, -0.2 - P.tilt * 0.1];
  const lowY = -0.92 * h + P.lower * h;
  const top = (0.95 * h) * P.open + lowY * (1 - P.open) * 0.6;
  const u1: Pt = [-0.78, top + P.arc * 0.25 - 0.02 + P.tilt * 0.3];
  const u2: Pt = [0.38, top + P.arc * 0.12];
  const l1: Pt = [0.42, lowY];
  const l2: Pt = [-0.62, lowY + 0.06];
  const upper = (t: number) => bez(O, u1, u2, In, t);
  const lower = (t: number) => bez(In, l1, l2, O, t);

  if (P.mode === 'shut' || P.mode === 'faint' || P.mode === 'squeeze' || P.mode === 'happy') {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = K;
    if (P.mode === 'happy') {
      // ^ arc
      g.lineWidth = P.lash * 1.15;
      g.beginPath();
      g.moveTo(-0.95, -0.25);
      g.quadraticCurveTo(-0.05, 0.75, 0.9, -0.2);
      g.stroke();
      g.lineWidth = P.lash * 0.5;
      g.beginPath();
      g.moveTo(-0.95, -0.25);
      g.lineTo(-1.18, -0.42);
      g.stroke();
      return;
    }
    if (P.mode === 'squeeze') {
      // > shape (pain)
      g.lineWidth = P.lash * 1.1;
      g.beginPath();
      g.moveTo(-0.8, 0.45);
      g.quadraticCurveTo(0.25, 0.05, 0.75, -0.05);
      g.quadraticCurveTo(0.25, -0.18, -0.8, -0.5);
      g.stroke();
      return;
    }
    // shut / faint: downward lash curve with little lashes
    const yy = P.mode === 'faint' ? -0.25 : -0.2;
    g.lineWidth = P.lash * 1.05;
    g.beginPath();
    g.moveTo(-1.0, yy + 0.12);
    g.quadraticCurveTo(-0.05, yy - 0.42, 0.95, yy + 0.02);
    g.stroke();
    g.lineWidth = P.lash * 0.55;
    for (const [x0, y0, x1, y1] of [[-0.85, yy - 0.02, -1.05, yy - 0.28], [-0.55, yy - 0.18, -0.68, yy - 0.42]]) {
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
    return;
  }

  // ---------------- open eye
  const shape = new Path2D();
  shape.moveTo(...O);
  shape.bezierCurveTo(...u1, ...u2, ...In);
  shape.bezierCurveTo(...l1, ...l2, ...O);
  shape.closePath();
  // sclera with lid shadow
  const sg = g.createLinearGradient(0, top, 0, lowY);
  sg.addColorStop(0, mix(0.42, 0, 0.58));
  sg.addColorStop(0.42, mix(0.1, 0, 0.9));
  sg.addColorStop(1, W);
  g.fillStyle = sg;
  g.fill(shape);
  g.save();
  g.clip(shape);
  const ix = 0.06, iy = P.irisY + (lowY + top) * 0.08;
  const irx = P.iris * 0.62, iry = P.iris * 0.98 * Math.max(0.85, h);
  // iris base
  g.fillStyle = I;
  g.beginPath(); g.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2); g.fill();
  // iris inner gradient: dark top (lid shadow), bright lower crescent
  const ig = g.createLinearGradient(0, iy + iry, 0, iy - iry);
  ig.addColorStop(0, mix(0.72, 0.28, 0));
  ig.addColorStop(0.38, mix(0.25, 0.75, 0));
  ig.addColorStop(0.62, mix(0, 0.95, 0.05, 0.6));
  ig.addColorStop(1, mix(0, 0.55, 0.45));
  g.fillStyle = ig;
  g.beginPath(); g.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2); g.fill();
  // radial striations
  g.strokeStyle = mix(0.55, 0.45, 0, 0.45);
  g.lineWidth = 0.025;
  for (let k = 0; k < 14; k++) {
    const an = (k / 14) * Math.PI * 2;
    g.beginPath();
    g.moveTo(ix + Math.cos(an) * irx * 0.42, iy + Math.sin(an) * iry * 0.42);
    g.lineTo(ix + Math.cos(an) * irx * 0.86, iy + Math.sin(an) * iry * 0.86);
    g.stroke();
  }
  // lower glow crescent
  g.fillStyle = mix(0, 0.45, 0.55, 0.75);
  g.beginPath();
  g.ellipse(ix, iy - iry * 0.52, irx * 0.62, iry * 0.3, 0, 0, Math.PI * 2);
  g.fill();
  // limbal ring
  g.strokeStyle = mix(0.85, 0.15, 0);
  g.lineWidth = 0.07;
  g.beginPath(); g.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2); g.stroke();
  // pupil
  g.fillStyle = K;
  g.beginPath();
  if (P.slit) g.ellipse(ix, iy + 0.02, irx * 0.2, iry * 0.72, 0, 0, Math.PI * 2);
  else g.ellipse(ix, iy + iry * 0.06, irx * P.pupil, iry * P.pupil * 0.95, 0, 0, Math.PI * 2);
  g.fill();
  // upper lid cast shadow over the iris
  const lg = g.createLinearGradient(0, top + 0.05, 0, top - 0.55);
  lg.addColorStop(0, mix(0.6, 0, 0.0, 0.85));
  lg.addColorStop(1, mix(0.6, 0, 0, 0));
  g.fillStyle = lg;
  g.fillRect(-1.2, top - 0.6, 2.4, 0.7);
  g.restore();

  // upper lash line: thick tapered band following the lid
  g.fillStyle = K;
  g.beginPath();
  const N = 22;
  const thick = (t: number) => P.lash * (0.35 + 0.95 * Math.pow(1 - t, 0.8)) * (t < 0.05 ? 0.6 + t * 8 : 1);
  for (let k = 0; k <= N; k++) { const [x, y] = upper(k / N); g.lineTo(x, y + thick(k / N) * 0.75); }
  for (let k = N; k >= 0; k--) { const [x, y] = upper(k / N); g.lineTo(x, y - thick(k / N) * 0.25); }
  g.closePath();
  g.fill();
  // outer flick
  g.beginPath();
  g.moveTo(O[0] + 0.12, O[1] + P.lash * 0.7);
  g.quadraticCurveTo(O[0] - 0.12, O[1] + P.lash * 0.5, O[0] - 0.12 - P.flick * 0.55, O[1] + P.flick * 0.42);
  g.quadraticCurveTo(O[0] - 0.08, O[1] - 0.02, O[0] + 0.15, O[1] - P.lash * 0.3);
  g.closePath();
  g.fill();
  // lower lash (outer part) + inner corner hint
  g.strokeStyle = mix(0.85, 0, 0, 0.9);
  g.lineCap = 'round';
  g.lineWidth = P.lash * 0.36;
  g.beginPath();
  for (let k = 0; k <= 12; k++) { const [x, y] = lower(0.45 + (k / 12) * 0.55); if (k === 0) g.moveTo(x, y); else g.lineTo(x, y); }
  g.stroke();
  g.lineWidth = P.lash * 0.22;
  g.beginPath();
  for (let k = 0; k <= 6; k++) { const [x, y] = lower(0.08 + (k / 6) * 0.25); if (k === 0) g.moveTo(x, y); else g.lineTo(x, y); }
  g.globalAlpha = 0.5;
  g.stroke();
  g.globalAlpha = 1;
  // double-lid crease
  g.strokeStyle = mix(1, 0, 0, 0.55);
  g.lineWidth = 0.05;
  g.beginPath();
  for (let k = 0; k <= 10; k++) { const [x, y] = upper(0.08 + k * 0.07); const yy = y + P.lash + 0.16 + 0.05 * Math.sin(k * 0.3); if (k === 0) g.moveTo(x + 0.04, yy); else g.lineTo(x + 0.04, yy); }
  g.stroke();
  // highlights (on top of everything)
  g.fillStyle = W;
  const hs = P.shine;
  g.beginPath(); g.ellipse(ix - irx * 0.38, iy + iry * 0.34, 0.16 * hs, 0.2 * hs, -0.5, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(ix + irx * 0.4, iy - iry * 0.42, 0.07 * hs, 0.07 * hs, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = mix(0, 0, 1, 0.55);
  g.beginPath(); g.ellipse(ix - irx * 0.05, iy - iry * 0.6, 0.12 * hs, 0.04 * hs, 0, 0, Math.PI * 2); g.fill();
}

function drawBrow(g: CanvasRenderingContext2D, B: BrowP): void {
  // inner end at x=+0.95, outer end at x=-len
  const N = 16;
  const yAt = (x: number) => B.y + B.ang * (x - 0.0) * 0.5 + B.curve * (1 - x * x) + (x > 0.5 ? B.inner * (x - 0.5) * 2 : 0);
  const thAt = (t: number) => B.thick * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.85)));
  g.fillStyle = K;
  g.beginPath();
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const x = 0.95 - t * (0.95 + B.len);
    g.lineTo(x, yAt(x) + thAt(t) * 0.5);
  }
  for (let k = N; k >= 0; k--) {
    const t = k / N;
    const x = 0.95 - t * (0.95 + B.len);
    g.lineTo(x, yAt(x) - thAt(t) * 0.5);
  }
  g.closePath();
  g.fill();
}

function drawEyeCell(g: CanvasRenderingContext2D, ox: number, oy: number, style: FaceStyle, e: Expression | 'blink'): void {
  const ex = exprEye(style, e);
  const a = EW * 0.125; // eye half-width in px
  const b = a * 0.93;
  const cy = oy + EH * 0.56;
  for (const s of [1, -1] as const) {
    const cx = ox + EW * (s > 0 ? 0.265 : 0.735);
    g.save();
    g.translate(cx, cy);
    g.scale(s * a, -b);
    const P = s < 0 && ex.eyeL ? { ...ex.eye, ...ex.eyeL } : ex.eye;
    drawEye(g, P);
    drawBrow(g, ex.brow);
    g.restore();
  }
  if (ex.blush) {
    for (const s of [1, -1]) {
      const cx = ox + EW * (s > 0 ? 0.2 : 0.8);
      const gg = g.createRadialGradient(cx, oy + EH * 0.93, 2, cx, oy + EH * 0.93, EW * 0.09);
      gg.addColorStop(0, mix(0, 1, 0, 0.55));
      gg.addColorStop(1, mix(0, 1, 0, 0));
      g.fillStyle = gg;
      g.fillRect(cx - EW * 0.1, oy + EH * 0.8, EW * 0.2, EH * 0.2);
      g.strokeStyle = mix(0, 1, 0, 0.5);
      g.lineWidth = 3;
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.moveTo(cx - 14 + k * 12, oy + EH * 0.97);
        g.lineTo(cx - 6 + k * 12, oy + EH * 0.87);
        g.stroke();
      }
    }
  }
  if (ex.sweat) {
    const sx = ox + EW * 0.93, sy = oy + EH * 0.3;
    g.fillStyle = mix(0, 0, 1, 0.85);
    g.beginPath();
    g.moveTo(sx, sy);
    g.quadraticCurveTo(sx + 12, sy + 26, sx, sy + 32);
    g.quadraticCurveTo(sx - 12, sy + 26, sx, sy);
    g.fill();
  }
}

// ====================================================================== mouths
function drawMouthCell(g: CanvasRenderingContext2D, ox: number, oy: number, style: FaceStyle, kind: keyof typeof MOUTH): void {
  const cx = ox + MW / 2, cy = oy + MH * 0.6;
  // nose hint: a soft shadow tick at the top of the cell
  g.strokeStyle = mix(1, 0, 0, 0.5);
  g.lineCap = 'round';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(cx + 2, oy + 8);
  g.quadraticCurveTo(cx - 6, oy + 18, cx - 2, oy + 21);
  g.stroke();
  const wid = style === 'gentle' ? 0.85 : style === 'fierce' ? 1.1 : 1;
  g.lineJoin = 'round';
  g.strokeStyle = K;
  g.lineWidth = 6;
  const line = (pts: Pt[], w = 6, alpha = 1) => {
    g.lineWidth = w;
    g.globalAlpha = alpha;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(cx + x * wid, cy + y) : g.moveTo(cx + x * wid, cy + y)));
    g.stroke();
    g.globalAlpha = 1;
  };
  const openMouth = (w: number, top: number, bot: number, teethTop: boolean, teethBot: boolean, tongue: boolean, fangs = false) => {
    const p = new Path2D();
    p.moveTo(cx - w * wid, cy + top * 0.2);
    p.quadraticCurveTo(cx, cy + top, cx + w * wid, cy + top * 0.2);
    p.quadraticCurveTo(cx + w * 0.7 * wid, cy + bot, cx, cy + bot);
    p.quadraticCurveTo(cx - w * 0.7 * wid, cy + bot, cx - w * wid, cy + top * 0.2);
    p.closePath();
    g.fillStyle = I;
    g.fill(p);
    g.save();
    g.clip(p);
    // depth gradient
    const dg = g.createLinearGradient(0, cy + top, 0, cy + bot);
    dg.addColorStop(0, mix(0.5, 0.5, 0));
    dg.addColorStop(1, mix(0.1, 0.9, 0));
    g.fillStyle = dg;
    g.fill(p);
    if (tongue) {
      g.fillStyle = mix(0, 0.55, 0.45);
      g.beginPath();
      g.ellipse(cx, cy + bot - 2, w * 0.55 * wid, (bot - top) * 0.32, 0, 0, Math.PI * 2);
      g.fill();
    }
    if (teethTop) { g.fillStyle = W; g.fillRect(cx - w * wid, cy + top - 4, w * 2 * wid, (bot - top) * 0.28 + 4); }
    if (teethBot) { g.fillStyle = W; g.fillRect(cx - w * wid, cy + bot - (bot - top) * 0.24, w * 2 * wid, (bot - top) * 0.3); }
    if (teethTop && teethBot) {
      g.strokeStyle = mix(0.6, 0.3, 0.1);
      g.lineWidth = 2.5;
      for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(cx + k * w * 0.32 * wid, cy + top); g.lineTo(cx + k * w * 0.32 * wid, cy + bot); g.stroke(); }
    }
    g.restore();
    if (fangs) {
      g.fillStyle = W;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + s * w * 0.62 * wid, cy + top * 0.62);
        g.lineTo(cx + s * w * 0.42 * wid, cy + top * 0.62);
        g.lineTo(cx + s * w * 0.52 * wid, cy + top * 0.62 + (bot - top) * 0.75);
        g.closePath();
        g.fill();
        g.beginPath();
        g.moveTo(cx + s * w * 0.3 * wid, cy + bot);
        g.lineTo(cx + s * w * 0.12 * wid, cy + bot);
        g.lineTo(cx + s * w * 0.22 * wid, cy + bot - (bot - top) * 0.55);
        g.closePath();
        g.fill();
      }
    }
    g.strokeStyle = K;
    g.lineWidth = 4.5;
    g.stroke(p);
  };
  switch (kind) {
    case 'neutral': line([[-16, 0], [-4, 2], [10, 1], [17, -1]], 5.5); break;
    case 'smile': line([[-22, -5], [-10, 3], [6, 4], [22, -6]], 5.5); line([[-25, -8], [-21, -4]], 3.5, 0.7); break;
    case 'firm': line([[-20, 2], [-6, -1], [8, -1], [20, 3]], 6.5); line([[-6, 10], [6, 10]], 3, 0.35); break;
    case 'shout': openMouth(30, -14, 30, true, false, true); break;
    case 'grit': openMouth(26, -8, 12, true, true, false); break;
    case 'open': openMouth(26, -6, 26, true, false, true); break;
    case 'ko': line([[-16, 2], [-8, -3], [0, 2], [8, -3], [16, 2]], 4.5); break;
    case 'snarl': openMouth(32, -10, 22, false, false, false, true); line([[-38, -14], [-30, -8]], 4, 0.8); line([[38, -14], [30, -8]], 4, 0.8); break;
  }
}

// ====================================================================== atlas cache
const atlases = new Map<FaceStyle, THREE.CanvasTexture>();
function atlas(style: FaceStyle): THREE.CanvasTexture {
  const hit = atlases.get(style);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = AW;
  c.height = AH;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, AW, AH);
  (['neutral', 'determined', 'shout', 'hurt', 'happy', 'ko', 'focus', 'blink'] as const).forEach((e) => {
    const i = EYE_IDX[e];
    drawEyeCell(g, (i % 2) * EW, Math.floor(i / 2) * EH, style, e);
  });
  (Object.keys(MOUTH) as Array<keyof typeof MOUTH>).forEach((k) => {
    const i = MOUTH[k];
    drawMouthCell(g, (i % 4) * MW, 4 * EH + Math.floor(i / 4) * MH, style, k);
  });
  const t = new THREE.CanvasTexture(c);
  t.premultiplyAlpha = true;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  atlases.set(style, t);
  return t;
}

// ====================================================================== material
export interface FaceColors {
  iris: number;
  ink: number;
  brow: number;
  skin: number;
  glow?: number; // HDR iris glow strength (0 = none)
  white?: number;
}

export interface FaceUniforms {
  uEyeCell: { value: THREE.Vector4 };
  uMouthCell: { value: THREE.Vector4 };
  uIrisGlow: { value: number };
}

const lin = (hex: number) => new THREE.Color(hex);

function faceMaterial(style: FaceStyle, c: FaceColors, shared: MiniMaterialUniforms): { mat: THREE.MeshStandardMaterial; u: FaceUniforms } {
  const skin = new THREE.Color(c.skin);
  const lip = skin.clone().multiplyScalar(0.42).lerp(new THREE.Color(0x5a1a1a), 0.35);
  const blush = skin.clone().lerp(new THREE.Color(0xff6a7a), 0.6);
  const u = {
    uAtlas: { value: atlas(style) },
    uEyeCell: { value: EYE_CELLS[0].clone() },
    uMouthCell: { value: MOUTH_CELLS[0].clone() },
    uIris: { value: lin(c.iris) },
    uInk: { value: lin(c.ink) },
    uBrow: { value: lin(c.brow) },
    uWhite: { value: lin(c.white ?? 0xfbf8f4) },
    uBlush: { value: blush },
    uLip: { value: lip },
    uMouth: { value: new THREE.Color(0x5e1820) },
    uTeeth: { value: new THREE.Color(0xfbf6ee) },
    uIrisGlow: { value: c.glow ?? 0 },
    uFlash: shared.uFlash,
    uFlashAmt: shared.uFlashAmt,
  };
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, premultipliedAlpha: true });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 fuv;\nvarying vec2 vFuv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvFuv = fuv;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uAtlas; uniform vec4 uEyeCell; uniform vec4 uMouthCell;
uniform vec3 uIris, uInk, uBrow, uWhite, uBlush, uLip, uMouth, uTeeth, uFlash;
uniform float uIrisGlow, uFlashAmt;
varying vec2 vFuv;`,
      )
      .replace(
        '#include <map_fragment>',
        `bool isMouth = vFuv.x > 1.5;
	vec2 luv = vec2( isMouth ? vFuv.x - 2.0 : vFuv.x, vFuv.y );
	if ( luv.x < 0.0 || luv.x > 1.0 || luv.y < 0.0 || luv.y > 1.0 ) discard;
	vec4 cell = isMouth ? uMouthCell : uEyeCell;
	vec4 tx = texture2D( uAtlas, cell.xy + luv * cell.zw );
	if ( tx.a < 0.004 ) discard;
	vec3 inkC = isMouth ? uLip : mix( uInk, uBrow, smoothstep( 0.66, 0.74, luv.y ) );
	vec3 gC = isMouth ? uMouth : mix( uBlush, uIris, smoothstep( 0.1, 0.16, luv.y ) );
	vec3 wC = isMouth ? uTeeth : uWhite;
	vec3 faceCol = ( tx.r * inkC + tx.g * gC + tx.b * wC ) / tx.a;
	diffuseColor = vec4( faceCol, tx.a );
	float irisAmt = isMouth ? 0.0 : ( tx.g / tx.a ) * smoothstep( 0.1, 0.16, luv.y );`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * 0.28 + uIris * irisAmt * uIrisGlow;')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix( outgoingLight, uFlash, uFlashAmt );\n\t#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'mini-face-v2';
  return { mat, u };
}

// ====================================================================== decal geometry
export interface FaceLayout {
  /** eyes patch rect in head space: centre x/y, width, height */
  eyes: { y: number; w: number; h: number };
  mouth: { y: number; w: number; h: number };
}

/**
 * Build the decal mesh. `surface(x, y)` must return the front head surface point and normal
 * at head-space (x, y). Patches are offset slightly outward.
 */
function decalGeometry(surface: (x: number, y: number, p: THREE.Vector3, n: THREE.Vector3) => void, L: FaceLayout): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const patch = (cx: number, cy: number, w: number, h: number, nu: number, nv: number, uoff: number) => {
    const base = pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv;
      surface(cx + (u - 0.5) * w, cy + (v - 0.5) * h, p, n);
      pos.push(p.x + n.x * 0.0035, p.y + n.y * 0.0035, p.z + n.z * 0.0035);
      nor.push(n.x, n.y, n.z);
      uv.push(u + uoff, v);
    }
    const Wd = nu + 1;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * Wd + i, b = a + 1, c = a + Wd, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  };
  patch(0, L.eyes.y, L.eyes.w, L.eyes.h, 18, 8, 0);
  patch(0, L.mouth.y, L.mouth.w, L.mouth.h, 8, 5, 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('fuv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// ====================================================================== controller
export class FaceRig {
  readonly mesh: THREE.Mesh;
  private u: FaceUniforms;
  private expr: Expression = 'neutral';
  private blinkT = 1 + Math.random() * 3;
  private blinking = 0;
  private glowBase: number;
  private monster: boolean;

  constructor(style: FaceStyle, colors: FaceColors, shared: MiniMaterialUniforms, surface: (x: number, y: number, p: THREE.Vector3, n: THREE.Vector3) => void, layout: FaceLayout, opts: { monster?: boolean } = {}) {
    const { mat, u } = faceMaterial(style, colors, shared);
    this.u = u;
    this.glowBase = colors.glow ?? 0;
    this.monster = !!opts.monster;
    this.mesh = new THREE.Mesh(decalGeometry(surface, layout), mat);
    this.mesh.name = 'face';
    this.mesh.renderOrder = 1;
    this.setExpression('neutral');
  }

  setExpression(e: Expression): void {
    this.expr = e;
    this.u.uEyeCell.value.copy(EYE_CELLS[EYE_IDX[e]]);
    const m = this.monster
      ? ({ neutral: MOUTH.snarl, determined: MOUTH.snarl, shout: MOUTH.snarl, hurt: MOUTH.grit, happy: MOUTH.open, ko: MOUTH.ko, focus: MOUTH.firm } as const)[e]
      : ({ neutral: MOUTH.neutral, determined: MOUTH.firm, shout: MOUTH.shout, hurt: MOUTH.grit, happy: MOUTH.open, ko: MOUTH.ko, focus: MOUTH.firm } as const)[e];
    this.u.uMouthCell.value.copy(MOUTH_CELLS[m]);
    this.u.uIrisGlow.value = this.glowBase * (e === 'shout' ? 1.6 : e === 'focus' ? 1.3 : 1);
  }

  get expression(): Expression { return this.expr; }

  update(dt: number): void {
    if (this.expr === 'happy' || this.expr === 'ko') return;
    if (this.blinking > 0) {
      this.blinking -= dt;
      if (this.blinking <= 0) this.u.uEyeCell.value.copy(EYE_CELLS[EYE_IDX[this.expr]]);
      return;
    }
    this.blinkT -= dt;
    if (this.blinkT <= 0) {
      this.blinking = 0.11;
      this.blinkT = 2.2 + Math.random() * 3.4;
      this.u.uEyeCell.value.copy(EYE_CELLS[EYE_IDX.blink]);
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
