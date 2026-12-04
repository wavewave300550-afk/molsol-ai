/**
 * One shared, tiling 256² RGBA noise texture drives every procedural env shader
 * (sky clouds, terrain breakup, water ripples, lava crust, fog drift). Sampling it is far
 * cheaper on phones than evaluating fbm per pixel.
 *
 *   R  low-frequency fbm (4 cells, 5 octaves)      — macro colour patches, cloud shapes
 *   G  mid-frequency fbm (8 cells, 4 octaves)      — strokes, ripples, detail
 *   B  Worley F2-F1 edge distance (10 cells)       — cracks, cobbles, lava crust seams
 *   A  Worley cell id hash                          — per-stone / per-plate variation
 *
 * Generated once (≈25 ms) and cached for the session; flagged `userData.shared` so
 * environment disposal leaves it alone.
 */
import * as THREE from 'three';

let tex: THREE.DataTexture | null = null;

function lattice(n: number, seed: number): Float32Array {
  const a = new Float32Array(n * n);
  let s = seed >>> 0;
  for (let i = 0; i < a.length; i++) {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    s ^= s >>> 13;
    a[i] = (s >>> 0) / 4294967296;
  }
  return a;
}

function periodicFbm(size: number, base: number, oct: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) {
    const cells = base << o;
    const L = lattice(cells, seed + o * 131);
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells;
      const iy = Math.floor(fy);
      let ty = fy - iy;
      ty = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
      const y0 = (iy % cells) * cells, y1 = ((iy + 1) % cells) * cells;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells;
        const ix = Math.floor(fx);
        let tx = fx - ix;
        tx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
        const x0 = ix % cells, x1 = (ix + 1) % cells;
        const a = L[y0 + x0], b = L[y0 + x1], c = L[y1 + x0], d = L[y1 + x1];
        out[y * size + x] += (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty) * amp;
      }
    }
    norm += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

function periodicWorley(size: number, cells: number, seed: number): { edge: Float32Array; id: Float32Array } {
  const pts = lattice(cells * 2, seed); // jitter x,y per cell
  const ids = lattice(cells, seed + 77);
  const edge = new Float32Array(size * size);
  const id = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const py = (y / size) * cells;
    const cy = Math.floor(py);
    for (let x = 0; x < size; x++) {
      const px = (x / size) * cells;
      const cx = Math.floor(px);
      let d1 = 1e9, d2 = 1e9, best = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const gx = cx + ox, gy = cy + oy;
          const wx = ((gx % cells) + cells) % cells, wy = ((gy % cells) + cells) % cells;
          const k = wy * cells + wx;
          const fx = gx + 0.15 + pts[k * 2 % pts.length] * 0.7;
          const fy = gy + 0.15 + pts[(k * 2 + 1) % pts.length] * 0.7;
          const d = Math.hypot(fx - px, fy - py);
          if (d < d1) { d2 = d1; d1 = d; best = ids[k]; } else if (d < d2) d2 = d;
        }
      }
      edge[y * size + x] = Math.min(1, (d2 - d1) * 1.6);
      id[y * size + x] = best;
    }
  }
  return { edge, id };
}

export function envNoiseTexture(): THREE.DataTexture {
  if (tex) return tex;
  const S = 256;
  const r = periodicFbm(S, 4, 5, 1337);
  const g = periodicFbm(S, 8, 4, 4242);
  const w = periodicWorley(S, 10, 99);
  const data = new Uint8Array(S * S * 4);
  // stretch the fbm channels to use the full range (fbm clusters around 0.5)
  const stretch = (v: number) => Math.max(0, Math.min(255, Math.round(((v - 0.5) * 1.9 + 0.5) * 255)));
  for (let i = 0; i < S * S; i++) {
    data[i * 4] = stretch(r[i]);
    data[i * 4 + 1] = stretch(g[i]);
    data[i * 4 + 2] = Math.round(w.edge[i] * 255);
    data[i * 4 + 3] = Math.round(w.id[i] * 255);
  }
  tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  tex.userData.shared = true;
  return tex;
}

/** GLSL helpers shared by env shaders. */
export const GLSL_COMMON = /* glsl */ `
float envHash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float envHash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
`;
