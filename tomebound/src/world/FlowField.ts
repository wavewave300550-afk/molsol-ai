import { CollisionMap } from './CollisionMap';

const DIRS: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, 1.4142],
  [1, -1, 1.4142],
  [-1, 1, 1.4142],
  [-1, -1, 1.4142],
];

/**
 * Distance field toward a target tile (the player) over walkable tiles.
 * Enemies without line of sight descend it to navigate around walls,
 * pillars and through doorways. Rebuilt only when the target changes tile or
 * the map's solidity changes (gates opening/closing).
 */
export class FlowField {
  readonly dist: Float32Array;
  private targetTx = -1;
  private targetTy = -1;
  private mapVersion = -1;
  private queue: Int32Array;
  /** Tiles beside a circle obstacle get an extra cost so paths keep clear of pillars. */
  private penalty: Float32Array;

  constructor(private map: CollisionMap) {
    this.dist = new Float32Array(map.width * map.height);
    this.queue = new Int32Array(map.width * map.height * 8);
    this.penalty = new Float32Array(map.width * map.height);
    for (const c of map.circles) {
      const tx = map.tileX(c.x);
      const ty = map.tileY(c.z);
      for (let y = ty - 1; y <= ty + 1; y++)
        for (let x = tx - 1; x <= tx + 1; x++) if (map.inBounds(x, y)) this.penalty[y * map.width + x] += x === tx && y === ty ? 3 : 0.6;
    }
  }

  update(x: number, z: number, force = false): void {
    const tx = this.map.tileX(x);
    const ty = this.map.tileY(z);
    if (!force && tx === this.targetTx && ty === this.targetTy && this.map.version === this.mapVersion) return;
    this.targetTx = tx;
    this.targetTy = ty;
    this.mapVersion = this.map.version;
    this.build(tx, ty);
  }

  private build(tx: number, ty: number): void {
    const { width, height } = this.map;
    const dist = this.dist;
    dist.fill(Infinity);
    if (!this.map.inBounds(tx, ty)) return;
    // Dijkstra-lite: a FIFO relaxation (SPFA) is plenty for these small grids.
    const q = this.queue;
    let head = 0;
    let tail = 0;
    const start = ty * width + tx;
    dist[start] = 0;
    q[tail++] = start;
    while (head < tail) {
      const cur = q[head++];
      const cx = cur % width;
      const cy = (cur / width) | 0;
      const cd = dist[cur];
      for (const [ox, oy, cost] of DIRS) {
        const nx = cx + ox;
        const ny = cy + oy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (this.map.isSolidTile(nx, ny)) continue;
        if (ox !== 0 && oy !== 0 && (this.map.isSolidTile(cx + ox, cy) || this.map.isSolidTile(cx, cy + oy))) continue;
        const ni = ny * width + nx;
        const nd = cd + cost + this.penalty[ni];
        if (nd < dist[ni]) {
          dist[ni] = nd;
          if (tail < q.length) q[tail++] = ni;
        }
      }
    }
  }

  /**
   * Writes a normalised direction toward the target into out (x/z) and
   * returns true, or returns false if the position is unreachable.
   */
  sample(x: number, z: number, out: { x: number; z: number }): boolean {
    const map = this.map;
    const tx = map.tileX(x);
    const ty = map.tileY(z);
    if (!map.inBounds(tx, ty)) return false;
    const here = this.dist[ty * map.width + tx];
    let best = here;
    let bx = -1;
    let by = -1;
    for (const [ox, oy] of DIRS) {
      const nx = tx + ox;
      const ny = ty + oy;
      if (!map.inBounds(nx, ny) || map.isSolidTile(nx, ny)) continue;
      if (ox !== 0 && oy !== 0 && (map.isSolidTile(tx + ox, ty) || map.isSolidTile(tx, ty + oy))) continue;
      const d = this.dist[ny * map.width + nx];
      if (d < best) {
        best = d;
        bx = nx;
        by = ny;
      }
    }
    if (bx < 0) {
      if (!isFinite(here)) return false;
      // already in the target tile: head straight to its centre
      bx = tx;
      by = ty;
    }
    const dx = map.centerX(bx) - x;
    const dz = map.centerZ(by) - z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) return false;
    out.x = dx / len;
    out.z = dz / len;
    return true;
  }

  distanceAt(x: number, z: number): number {
    const tx = this.map.tileX(x);
    const ty = this.map.tileY(z);
    if (!this.map.inBounds(tx, ty)) return Infinity;
    return this.dist[ty * this.map.width + tx];
  }
}
