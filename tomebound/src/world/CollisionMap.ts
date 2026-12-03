/**
 * Static world collision: a tile grid of solid cells, round obstacles
 * (pillars) and an optional "stay inside this circle" boundary (the floating
 * hub platform). Entities are circles on the XZ plane.
 *
 * Pure math with no three.js dependency, so it is unit-tested directly.
 */
export interface Vec2Like {
  x: number;
  z: number;
}

export interface CircleCollider {
  x: number;
  z: number;
  r: number;
}

export const TILE_FREE = 0;
export const TILE_WALL = 1;
export const TILE_GATE = 2;

export class CollisionMap {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  readonly cells: Uint8Array;
  readonly circles: CircleCollider[] = [];
  boundary: CircleCollider | null = null;
  /** Bumped whenever solidity changes so flow fields know to rebuild. */
  version = 0;

  constructor(width: number, height: number, tileSize: number) {
    this.width = width;
    this.height = height;
    this.tileSize = tileSize;
    this.cells = new Uint8Array(width * height);
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  get(tx: number, ty: number): number {
    if (!this.inBounds(tx, ty)) return TILE_WALL;
    return this.cells[ty * this.width + tx];
  }

  set(tx: number, ty: number, v: number): void {
    if (!this.inBounds(tx, ty)) return;
    const i = ty * this.width + tx;
    if (this.cells[i] !== v) {
      this.cells[i] = v;
      this.version++;
    }
  }

  isSolidTile(tx: number, ty: number): boolean {
    return this.get(tx, ty) !== TILE_FREE;
  }

  tileX(x: number): number {
    return Math.floor(x / this.tileSize);
  }

  tileY(z: number): number {
    return Math.floor(z / this.tileSize);
  }

  centerX(tx: number): number {
    return (tx + 0.5) * this.tileSize;
  }

  centerZ(ty: number): number {
    return (ty + 0.5) * this.tileSize;
  }

  addCircle(x: number, z: number, r: number): void {
    this.circles.push({ x, z, r });
  }

  /** True if the point is inside a solid tile, obstacle, or outside the boundary. */
  isBlocked(x: number, z: number, pad = 0): boolean {
    if (this.isSolidTile(this.tileX(x), this.tileY(z))) return true;
    for (const c of this.circles) {
      const dx = x - c.x;
      const dz = z - c.z;
      const rr = c.r + pad;
      if (dx * dx + dz * dz < rr * rr) return true;
    }
    if (this.boundary) {
      const dx = x - this.boundary.x;
      const dz = z - this.boundary.z;
      if (dx * dx + dz * dz > this.boundary.r * this.boundary.r) return true;
    }
    return false;
  }

  /**
   * Push a circle out of all solids. Mutates `p`. Returns true on contact.
   * Runs a few relaxation passes so corners resolve cleanly.
   */
  resolveCircle(p: Vec2Like, r: number): boolean {
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      const T = this.tileSize;
      const x0 = Math.floor((p.x - r) / T);
      const x1 = Math.floor((p.x + r) / T);
      const y0 = Math.floor((p.z - r) / T);
      const y1 = Math.floor((p.z + r) / T);
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (!this.isSolidTile(tx, ty)) continue;
          const minX = tx * T;
          const minZ = ty * T;
          const cx = Math.max(minX, Math.min(p.x, minX + T));
          const cz = Math.max(minZ, Math.min(p.z, minZ + T));
          let dx = p.x - cx;
          let dz = p.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 > 1e-10) {
            const d = Math.sqrt(d2);
            const push = r - d;
            p.x += (dx / d) * push;
            p.z += (dz / d) * push;
          } else {
            // centre is inside the tile: leave via the nearest face
            const left = p.x - minX;
            const right = minX + T - p.x;
            const top = p.z - minZ;
            const bottom = minZ + T - p.z;
            const m = Math.min(left, right, top, bottom);
            if (m === left) p.x = minX - r;
            else if (m === right) p.x = minX + T + r;
            else if (m === top) p.z = minZ - r;
            else p.z = minZ + T + r;
            dx = dz = 0;
          }
          moved = hit = true;
        }
      }
      for (const c of this.circles) {
        const dx = p.x - c.x;
        const dz = p.z - c.z;
        const rr = r + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 1e-4;
        const push = rr - d;
        p.x += (dx / d) * push;
        p.z += (dz / d) * push;
        moved = hit = true;
      }
      if (this.boundary) {
        const b = this.boundary;
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        const lim = b.r - r;
        const d2 = dx * dx + dz * dz;
        if (d2 > lim * lim) {
          const d = Math.sqrt(d2);
          p.x = b.x + (dx / d) * lim;
          p.z = b.z + (dz / d) * lim;
          moved = hit = true;
        }
      }
      if (!moved) break;
    }
    return hit;
  }

  /** Move a circle by (dx, dz) with sub-stepping so fast dashes never tunnel. */
  moveCircle(p: Vec2Like, r: number, dx: number, dz: number): boolean {
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(dist / (r * 0.5)));
    let hit = false;
    for (let i = 0; i < steps; i++) {
      p.x += dx / steps;
      p.z += dz / steps;
      if (this.resolveCircle(p, r)) hit = true;
    }
    return hit;
  }

  /**
   * Distance along a ray until it enters a solid tile (DDA). Obstacle circles
   * are included when `includeCircles` is set. Returns maxDist if unobstructed.
   */
  raycast(x: number, z: number, dx: number, dz: number, maxDist: number, includeCircles = true): number {
    const len = Math.hypot(dx, dz);
    if (len < 1e-9) return 0;
    dx /= len;
    dz /= len;
    const T = this.tileSize;
    let tx = Math.floor(x / T);
    let ty = Math.floor(z / T);
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dz > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? Math.abs(T / dx) : Infinity;
    const tDeltaY = dz !== 0 ? Math.abs(T / dz) : Infinity;
    let tMaxX = dx !== 0 ? ((dx > 0 ? (tx + 1) * T - x : x - tx * T) / Math.abs(dx)) : Infinity;
    let tMaxY = dz !== 0 ? ((dz > 0 ? (ty + 1) * T - z : z - ty * T) / Math.abs(dz)) : Infinity;
    let t = 0;
    let best = maxDist;
    if (this.isSolidTile(tx, ty)) return 0;
    while (t < maxDist) {
      if (tMaxX < tMaxY) {
        t = tMaxX;
        tMaxX += tDeltaX;
        tx += stepX;
      } else {
        t = tMaxY;
        tMaxY += tDeltaY;
        ty += stepY;
      }
      if (t >= maxDist) break;
      if (this.isSolidTile(tx, ty)) {
        best = t;
        break;
      }
    }
    if (includeCircles) {
      for (const c of this.circles) {
        const ox = c.x - x;
        const oz = c.z - z;
        const proj = ox * dx + oz * dz;
        if (proj < 0 || proj > best) continue;
        const px = ox - dx * proj;
        const pz = oz - dz * proj;
        const d2 = px * px + pz * pz;
        if (d2 > c.r * c.r) continue;
        const hit = proj - Math.sqrt(c.r * c.r - d2);
        if (hit >= 0 && hit < best) best = hit;
      }
    }
    if (this.boundary) {
      // distance to leave the boundary circle (from inside)
      const b = this.boundary;
      const ox = x - b.x;
      const oz = z - b.z;
      const bq = ox * dx + oz * dz;
      const c = ox * ox + oz * oz - b.r * b.r;
      const disc = bq * bq - c;
      if (disc >= 0) {
        const tExit = -bq + Math.sqrt(disc);
        if (tExit >= 0 && tExit < best) best = tExit;
      }
    }
    return best;
  }

  lineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return true;
    return this.raycast(ax, az, dx, dz, d) >= d - 1e-3;
  }

  /** Line of sight for a body of radius r (casts three parallel rays). */
  clearPath(ax: number, az: number, bx: number, bz: number, r: number): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return true;
    const nx = -dz / d;
    const nz = dx / d;
    for (const s of [0, -r, r]) {
      if (this.raycast(ax + nx * s, az + nz * s, dx, dz, d) < d - 1e-3) return false;
    }
    return true;
  }
}
