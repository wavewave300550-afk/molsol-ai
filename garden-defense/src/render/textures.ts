import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from "three";
import { Random } from "../utils/random.ts";

/**
 * Small procedural textures painted on a canvas at start-up. They are
 * near-white detail maps: the material colour tints them, so one texture
 * serves every shade of grass or paint.
 */

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  return [c, ctx];
}

function finish(c: HTMLCanvasElement, anisotropy = 4): Texture {
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

/** Draws `fn` at the position and its wrapped copies, so the texture tiles seamlessly. */
function wrapped(size: number, x: number, y: number, margin: number, fn: (x: number, y: number) => void): void {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      const px = x + dx;
      const py = y + dy;
      if (px > -margin && px < size + margin && py > -margin && py < size + margin) fn(px, py);
    }
  }
}

let grass: Texture | null = null;

/** Soft lawn detail: mottled patches, short blades and the odd clover leaf. */
export function grassTexture(): Texture {
  if (grass) return grass;
  const size = 256;
  const [c, ctx] = canvas(size, size);
  const rng = new Random(91);
  ctx.fillStyle = "rgb(238,240,236)";
  ctx.fillRect(0, 0, size, size);

  // Mottling.
  for (let i = 0; i < 40; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const r = rng.range(18, 46);
    const light = rng.chance(0.5);
    wrapped(size, x, y, r, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, light ? "rgba(255,255,250,0.35)" : "rgba(200,210,190,0.28)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }

  // Blades.
  ctx.lineCap = "round";
  for (let i = 0; i < 520; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const len = rng.range(4, 10);
    const a = -Math.PI / 2 + rng.range(-0.45, 0.45);
    const light = rng.chance(0.55);
    ctx.strokeStyle = light ? `rgba(255,255,245,${rng.range(0.35, 0.7)})` : `rgba(150,170,140,${rng.range(0.2, 0.42)})`;
    ctx.lineWidth = rng.range(1.2, 2.2);
    wrapped(size, x, y, 12, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
    });
  }

  // A few clover leaves.
  for (let i = 0; i < 7; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const s = rng.range(2.4, 3.4);
    wrapped(size, x, y, 10, (px, py) => {
      ctx.fillStyle = "rgba(150,175,135,0.55)";
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 - Math.PI / 2;
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * s, py + Math.sin(a) * s, s, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
  grass = finish(c, 8);
  return grass;
}

let siding: Texture | null = null;

/** Horizontal lap siding: eight boards, each with a shaded lower lip. Repeat vertically. */
export function sidingTexture(): Texture {
  if (siding) return siding;
  const [c, ctx] = canvas(64, 256);
  const board = 32;
  for (let i = 0; i < 8; i++) {
    const y = i * board;
    const g = ctx.createLinearGradient(0, y, 0, y + board);
    g.addColorStop(0, "rgb(255,255,255)");
    g.addColorStop(0.8, "rgb(240,238,234)");
    g.addColorStop(1, "rgb(214,208,200)");
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 64, board);
    ctx.fillStyle = "rgba(150,140,130,0.55)";
    ctx.fillRect(0, y + board - 2, 64, 2);
  }
  siding = finish(c);
  return siding;
}

let bricks: Texture | null = null;

/** Staggered bricks with pale mortar, tinted by the chimney colour. */
export function brickTexture(): Texture {
  if (bricks) return bricks;
  const [c, ctx] = canvas(128, 128);
  const rng = new Random(17);
  ctx.fillStyle = "rgb(245,236,226)";
  ctx.fillRect(0, 0, 128, 128);
  const bw = 32;
  const bh = 16;
  for (let row = 0; row < 8; row++) {
    const offset = row % 2 === 0 ? 0 : bw / 2;
    for (let col = -1; col < 5; col++) {
      const shade = Math.round(rng.range(196, 236));
      ctx.fillStyle = `rgb(${shade},${Math.round(shade * 0.92)},${Math.round(shade * 0.88)})`;
      ctx.beginPath();
      ctx.roundRect(col * bw + offset + 1.5, row * bh + 1.5, bw - 3, bh - 3, 3);
      ctx.fill();
    }
  }
  bricks = finish(c);
  return bricks;
}

let radial: Texture | null = null;

/** White radial falloff, used for soft contact shadows. */
export function radialTexture(): Texture {
  if (radial) return radial;
  const size = 128;
  const [c, ctx] = canvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.45, "rgba(255,255,255,0.72)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  radial = new CanvasTexture(c);
  radial.colorSpace = SRGBColorSpace;
  return radial;
}
