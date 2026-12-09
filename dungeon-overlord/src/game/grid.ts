// Grid helpers: bounds, walkability, room lookup, A* pathfinding and path validation.
import { CORE_LEVELS, CORE_POS, CENTER, ENTRANCE, H, W } from './data';
import { Tile, type GameState, type RoomInst } from './types';

export const idx = (x: number, y: number) => y * W + x;
export const inWorld = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;

/** Buildable rectangle for a core level (inclusive). */
export function boundsFor(coreLevel: number) {
  const [hx, hy] = CORE_LEVELS[Math.min(6, Math.max(1, coreLevel)) - 1].bounds;
  return { x0: CENTER.x - hx, x1: CENTER.x + hx, y0: CENTER.y - hy, y1: CENTER.y + hy };
}

export function inBounds(x: number, y: number, coreLevel: number): boolean {
  const b = boundsFor(coreLevel);
  return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
}

export const CORE_CENTER = { x: CORE_POS.x + 1, y: CORE_POS.y + 1 };

export const isOpenTile = (s: GameState, x: number, y: number) => inWorld(x, y) && s.tiles[idx(x, y)] === Tile.Floor;

/** Tile -> room id map (-1 = none). */
export function roomMap(s: GameState): Int32Array {
  const m = new Int32Array(W * H).fill(-1);
  for (const r of s.rooms) {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) m[idx(x, y)] = r.id;
  }
  return m;
}

export function roomAt(s: GameState, x: number, y: number): RoomInst | undefined {
  return s.rooms.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
}

export const isEntrance = (x: number, y: number) => x === ENTRANCE.x && y === ENTRANCE.y;
export const isCoreCenter = (x: number, y: number) => x === CORE_CENTER.x && y === CORE_CENTER.y;
export const isCoreTile = (x: number, y: number) => x >= CORE_POS.x && x < CORE_POS.x + 3 && y >= CORE_POS.y && y < CORE_POS.y + 3;

/** Walkability grid for units: floor tiles except the core crystal itself. */
export function walkGrid(s: GameState): Uint8Array {
  const g = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) g[i] = s.tiles[i] === Tile.Floor ? 1 : 0;
  g[idx(CORE_CENTER.x, CORE_CENTER.y)] = 0;
  return g;
}

// ---------- A* ----------

class Heap {
  private a: number[] = [];
  private f: Float64Array;
  constructor(size: number) { this.f = new Float64Array(size); }
  get size() { return this.a.length; }
  push(n: number, f: number) {
    this.f[n] = f;
    const a = this.a;
    a.push(n);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[a[p]] <= this.f[a[i]]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): number {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.f[a[l]] < this.f[a[m]]) m = l;
        if (r < a.length && this.f[a[r]] < this.f[a[m]]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * A* over the walk grid. `extra` adds cost per tile (doors, known traps).
 * Goal is any tile for which isGoal returns true; heuristic uses (gx, gy).
 * Returns tile list from start (exclusive) to goal (inclusive), or null.
 */
export function astar(
  walk: Uint8Array, sx: number, sy: number, gx: number, gy: number,
  isGoal: (x: number, y: number) => boolean,
  extra?: Float32Array, diagonal = true, maxNodes = 4000,
): { x: number; y: number }[] | null {
  if (!inWorld(sx, sy)) return null;
  const N = W * H;
  const g = new Float64Array(N).fill(Infinity);
  const from = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const heap = new Heap(N);
  const s0 = idx(sx, sy);
  g[s0] = 0;
  heap.push(s0, 0);
  const dirs = diagonal ? DIRS8 : DIRS4;
  let found = -1;
  let n = 0;
  while (heap.size && n++ < maxNodes) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % W, cy = (cur / W) | 0;
    if (isGoal(cx, cy)) { found = cur; break; }
    for (const [dx, dy] of dirs) {
      const nx = cx + dx, ny = cy + dy;
      if (!inWorld(nx, ny)) continue;
      const ni = idx(nx, ny);
      if (!walk[ni] || closed[ni]) continue;
      if (dx && dy && (!walk[idx(cx + dx, cy)] || !walk[idx(cx, cy + dy)])) continue; // no corner cutting
      const step = dx && dy ? 1.4142 : 1;
      const ng = g[cur] + step + (extra ? extra[ni] : 0);
      if (ng < g[ni]) {
        g[ni] = ng;
        from[ni] = cur;
        const h = Math.hypot(nx - gx, ny - gy);
        heap.push(ni, ng + h);
      }
    }
  }
  if (found < 0) return null;
  const out: { x: number; y: number }[] = [];
  let c = found;
  while (c !== s0 && c >= 0) {
    out.push({ x: c % W, y: (c / W) | 0 });
    c = from[c];
  }
  out.reverse();
  return out;
}

/** Tiles adjacent to the core crystal that adventurers try to reach. */
export const nearCore = (x: number, y: number) => Math.max(Math.abs(x - CORE_CENTER.x), Math.abs(y - CORE_CENTER.y)) === 1;

/** Is there a route from the entrance to the core? Doors count as passable (they can be broken). */
export function pathExists(s: GameState, blockX = -1, blockY = -1): boolean {
  const walk = walkGrid(s);
  if (blockX >= 0) walk[idx(blockX, blockY)] = 0;
  return !!astar(walk, ENTRANCE.x, ENTRANCE.y, CORE_CENTER.x, CORE_CENTER.y, nearCore, undefined, false, 5000);
}

/** The route adventurers will take (used for the preview line in Wave Preparation). */
export function raidPath(s: GameState): { x: number; y: number }[] {
  const walk = walkGrid(s);
  const extra = new Float32Array(W * H);
  for (const d of s.doors) extra[idx(d.x, d.y)] += 6;
  const p = astar(walk, ENTRANCE.x, ENTRANCE.y, CORE_CENTER.x, CORE_CENTER.y, nearCore, extra, true, 5000);
  return p ? [{ x: ENTRANCE.x, y: ENTRANCE.y }, ...p] : [];
}

/** Line of sight across walkable tiles (supercover DDA). Coordinates in tile space (floats). */
export function los(walk: Uint8Array, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = x1 - x0, dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.01) return true;
  const steps = Math.ceil(dist * 3);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const tx = Math.floor(x0 + dx * t), ty = Math.floor(y0 + dy * t);
    if (!inWorld(tx, ty) || !walk[idx(tx, ty)]) return false;
  }
  return true;
}

/** Number of walkable 4-neighbours and whether the tile is a straight corridor segment. */
export function corridorAxis(s: GameState, x: number, y: number): 'x' | 'z' | null {
  const o = (a: number, b: number) => isOpenTile(s, a, b);
  const ew = o(x - 1, y) && o(x + 1, y);
  const ns = o(x, y - 1) && o(x, y + 1);
  const wallsNS = !o(x, y - 1) && !o(x, y + 1);
  const wallsEW = !o(x - 1, y) && !o(x + 1, y);
  if (ew && wallsNS) return 'x';
  if (ns && wallsEW) return 'z';
  return null;
}
