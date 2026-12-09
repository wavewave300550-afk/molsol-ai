// Procedural canvas textures for the dungeon: flagstone floors, wall masonry / cave rock,
// rock tops and small sprites (soft glow, ring, arrow). Generated once and cached.
import * as THREE from 'three';
import { rng } from '../game/rng';

const cache = new Map<string, THREE.Texture>();

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!];
}

function finish(c: HTMLCanvasElement, key: string, repeat = true, srgb = true): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  cache.set(key, t);
  return t;
}

function noise(ctx: CanvasRenderingContext2D, size: number, r: () => number, amount: number, alpha = 0.12): void {
  for (let i = 0; i < amount; i++) {
    const x = r() * size, y = r() * size, s = 1 + r() * 3;
    const v = r() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * r()})`;
    ctx.fillRect(x, y, s, s);
  }
}

/** Flagstone floor: 4 irregular slabs per tile with dark grout and wear. */
export function floorTexture(theme: number): THREE.Texture {
  const key = `floor${theme}`;
  if (cache.has(key)) return cache.get(key)!;
  const S = 256;
  const [c, ctx] = canvas(S);
  const r = rng(11 + theme);
  const base = ['#5a5249', '#4f4a44', '#4a4350', '#3f4253', '#4d3b35', '#3e3346'][theme] ?? '#555';
  ctx.fillStyle = '#1d1a18';
  ctx.fillRect(0, 0, S, S);
  const slabs: [number, number, number, number][] = [];
  const split = S * (0.42 + r() * 0.16);
  const split2 = S * (0.4 + r() * 0.2);
  slabs.push([0, 0, split, split2], [split, 0, S - split, S * (0.55 + r() * 0.1)]);
  slabs.push([0, split2, S * (0.6 + r() * 0.1), S - split2]);
  const ly = slabs[1][3];
  slabs.push([slabs[2][2], ly, S - slabs[2][2], S - ly]);
  for (const [x, y, w, h] of slabs) {
    const g = 5;
    const col = new THREE.Color(base).offsetHSL(0, (r() - 0.5) * 0.04, (r() - 0.5) * 0.06);
    ctx.fillStyle = `#${col.getHexString()}`;
    ctx.beginPath();
    const j = () => (r() - 0.5) * 6;
    ctx.moveTo(x + g + j(), y + g + j());
    ctx.lineTo(x + w - g + j(), y + g + j());
    ctx.lineTo(x + w - g + j(), y + h - g + j());
    ctx.lineTo(x + g + j(), y + h - g + j());
    ctx.closePath();
    ctx.fill();
    // bevel light / shade
    const grd = ctx.createLinearGradient(x, y, x + w, y + h);
    grd.addColorStop(0, 'rgba(255,255,255,0.07)');
    grd.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = grd;
    ctx.fill();
    // cracks
    ctx.strokeStyle = 'rgba(10,8,6,0.45)';
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 2; k++) {
      if (r() < 0.5) continue;
      ctx.beginPath();
      let px = x + w * r(), py = y + h * r();
      ctx.moveTo(px, py);
      for (let s = 0; s < 4; s++) { px += (r() - 0.5) * 30; py += (r() - 0.5) * 30; ctx.lineTo(px, py); }
      ctx.stroke();
    }
  }
  noise(ctx, S, r, 2600, 0.1);
  // moss / grime in corners
  for (let i = 0; i < 6; i++) {
    const x = r() * S, y = r() * S;
    const g2 = ctx.createRadialGradient(x, y, 0, x, y, 20 + r() * 30);
    g2.addColorStop(0, theme === 4 ? 'rgba(120,30,10,0.18)' : 'rgba(30,50,25,0.16)');
    g2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, S, S);
  }
  return finish(c, key);
}

/** Wall faces: rough cave rock (theme 0) or masonry blocks (later themes). 1 tile wide, full wall height. */
export function wallTexture(theme: number): THREE.Texture {
  const key = `wall${theme}`;
  if (cache.has(key)) return cache.get(key)!;
  const S = 256;
  const [c, ctx] = canvas(S);
  const r = rng(77 + theme);
  const base = ['#4a4038', '#4b4540', '#433c4c', '#363a4c', '#3e2e2a', '#35283d'][theme] ?? '#444';
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  if (theme === 0) {
    // layered cave rock strata
    for (let i = 0; i < 26; i++) {
      const y = r() * S;
      ctx.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,240,220'},${0.05 + r() * 0.08})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= S; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * 6 + (r() - 0.5) * 6);
      ctx.lineTo(S, y + 10 + r() * 18);
      ctx.lineTo(0, y + 10 + r() * 18);
      ctx.fill();
    }
  } else {
    // masonry courses
    const rows = 5;
    const rh = S / rows;
    for (let row = 0; row < rows; row++) {
      const n = 2 + (row % 2);
      const off = row % 2 ? -S / (n * 2) : 0;
      for (let k = 0; k <= n; k++) {
        const x = off + (k * S) / n;
        const w = S / n;
        const col = new THREE.Color(base).offsetHSL(0, 0, (r() - 0.5) * 0.08);
        ctx.fillStyle = `#${col.getHexString()}`;
        ctx.fillRect(x + 3, row * rh + 3, w - 6, rh - 6);
        const g = ctx.createLinearGradient(0, row * rh, 0, row * rh + rh);
        g.addColorStop(0, 'rgba(255,255,255,0.08)');
        g.addColorStop(1, 'rgba(0,0,0,0.25)');
        ctx.fillStyle = g;
        ctx.fillRect(x + 3, row * rh + 3, w - 6, rh - 6);
      }
    }
    if (theme >= 4) {
      // glowing veins (lava / nether) painted dark; the emissive comes from the rune map
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        let x = r() * S, y = 0;
        ctx.moveTo(x, y);
        while (y < S) { x += (r() - 0.5) * 30; y += 20; ctx.lineTo(x, y); }
        ctx.stroke();
      }
    }
  }
  noise(ctx, S, r, 3000, 0.12);
  // darker toward the floor (grime)
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, 'rgba(0,0,0,0.05)');
  g.addColorStop(0.75, 'rgba(0,0,0,0.0)');
  g.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return finish(c, key);
}

/** Top of the solid rock (seen from above): dark broken stone. */
export function rockTopTexture(): THREE.Texture {
  const key = 'rocktop';
  if (cache.has(key)) return cache.get(key)!;
  const S = 256;
  const [c, ctx] = canvas(S);
  const r = rng(5);
  ctx.fillStyle = '#2a2523';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 60; i++) {
    const x = r() * S, y = r() * S, s = 10 + r() * 40;
    const col = new THREE.Color('#2f2a27').offsetHSL(0, 0, (r() - 0.5) * 0.06);
    ctx.fillStyle = `#${col.getHexString()}`;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const rr = s * (0.6 + r() * 0.5);
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.fill();
  }
  noise(ctx, S, r, 2500, 0.15);
  return finish(c, key);
}

/** Soft radial glow sprite (white, tint via material colour). */
export function glowTexture(): THREE.Texture {
  const key = 'glow';
  if (cache.has(key)) return cache.get(key)!;
  const S = 128;
  const [c, ctx] = canvas(S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return finish(c, key, false, false);
}

/** Ring decal (telegraphs, selection, shockwaves). */
export function ringTexture(): THREE.Texture {
  const key = 'ring';
  if (cache.has(key)) return cache.get(key)!;
  const S = 256;
  const [c, ctx] = canvas(S);
  const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.15)');
  g.addColorStop(0.88, 'rgba(255,255,255,1)');
  g.addColorStop(0.95, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return finish(c, key, false, false);
}

/** Filled disc with soft edge (blob shadows, AoE areas). */
export function discTexture(): THREE.Texture {
  const key = 'disc';
  if (cache.has(key)) return cache.get(key)!;
  const S = 128;
  const [c, ctx] = canvas(S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return finish(c, key, false, false);
}

/** Chevron strip for the adventurer path preview (scrolls along V). */
export function arrowTexture(): THREE.Texture {
  const key = 'arrow';
  if (cache.has(key)) return cache.get(key)!;
  const S = 64;
  const [c, ctx] = canvas(S);
  ctx.clearRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(255,255,255,1)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(14, 40);
  ctx.lineTo(32, 22);
  ctx.lineTo(50, 40);
  ctx.stroke();
  const t = finish(c, key, true, false);
  return t;
}

/** Magic circle used for rune decals (summoning circle style), drawn in white. */
export function runeCircleTexture(): THREE.Texture {
  const key = 'runes';
  if (cache.has(key)) return cache.get(key)!;
  const S = 512;
  const [c, ctx] = canvas(S);
  const r = rng(99);
  ctx.translate(S / 2, S / 2);
  ctx.strokeStyle = 'white';
  ctx.fillStyle = 'white';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(0, 0, S * 0.46, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, S * 0.4, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, S * 0.22, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let i = 0; i <= 5; i++) {
    const a = (i * 2 * (Math.PI * 2)) / 5 - Math.PI / 2;
    ctx.lineTo(Math.cos(a) * S * 0.4, Math.sin(a) * S * 0.4);
  }
  ctx.stroke();
  ctx.font = `${S * 0.045}px serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const glyphs = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.fillText(glyphs[Math.floor(r() * glyphs.length)], 0, -S * 0.43);
    ctx.restore();
  }
  return finish(c, key, false, false);
}
