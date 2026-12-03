import { describe, expect, it } from 'vitest';
import { CollisionMap, TILE_WALL } from '../src/world/CollisionMap';
import { FlowField } from '../src/world/FlowField';

function box(w: number, h: number): CollisionMap {
  const map = new CollisionMap(w, h, 2);
  for (let x = 0; x < w; x++) {
    map.set(x, 0, TILE_WALL);
    map.set(x, h - 1, TILE_WALL);
  }
  for (let y = 0; y < h; y++) {
    map.set(0, y, TILE_WALL);
    map.set(w - 1, y, TILE_WALL);
  }
  return map;
}

describe('CollisionMap', () => {
  it('stops a moving circle at a wall', () => {
    const map = box(10, 10);
    const p = { x: 10, z: 10 };
    map.moveCircle(p, 0.5, 40, 0);
    // inner edge of the right wall is at x = 18
    expect(p.x).toBeLessThanOrEqual(18 - 0.5 + 1e-3);
    expect(p.x).toBeGreaterThan(16);
    expect(p.z).toBeCloseTo(10);
  });

  it('slides along walls instead of sticking', () => {
    const map = box(10, 10);
    const p = { x: 17, z: 6 };
    map.moveCircle(p, 0.5, 3, 3);
    expect(p.z).toBeGreaterThan(8.5);
  });

  it('pushes circles out of round obstacles', () => {
    const map = box(10, 10);
    map.addCircle(10, 10, 1);
    const p = { x: 10.2, z: 10 };
    map.resolveCircle(p, 0.5);
    expect(Math.hypot(p.x - 10, p.z - 10)).toBeGreaterThanOrEqual(1.5 - 1e-3);
  });

  it('raycasts to the first wall', () => {
    const map = box(10, 10);
    const d = map.raycast(10, 10, 1, 0, 100);
    expect(d).toBeGreaterThan(7.5);
    expect(d).toBeLessThan(8.5);
    expect(map.lineOfSight(4, 4, 16, 16)).toBe(true);
    map.set(5, 5, TILE_WALL);
    expect(map.lineOfSight(4, 4, 16, 16)).toBe(false);
  });
});

describe('FlowField', () => {
  it('routes around a wall towards the target', () => {
    const map = box(12, 12);
    // a wall splitting the room with a gap at the bottom
    for (let y = 0; y < 9; y++) map.set(6, y, TILE_WALL);
    const flow = new FlowField(map);
    flow.update(20, 4, true); // target on the right side, top
    const out = { x: 0, z: 0 };
    expect(flow.sample(4, 4, out)).toBe(true);
    // from the left-top, the path leads down towards the gap first
    expect(out.z).toBeGreaterThan(0.5);
    expect(flow.distanceAt(4, 4)).toBeGreaterThan(flow.distanceAt(20, 4));
  });
});
