import assert from "node:assert/strict";
import { test } from "node:test";
import { cellKey, GridLayout, sameCell } from "../src/grid/GridLayout.ts";

const layout = new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.6 });

test("bounds are centred on the origin by default", () => {
  assert.deepEqual(layout.bounds, { minX: -9, maxX: 9, minZ: -5, maxZ: 5 });
  assert.equal(layout.width, 18);
  assert.equal(layout.depth, 10);
  assert.equal(layout.cellCount, 45);
});

test("cell centres sit in the middle of each tile at surface height", () => {
  const first = layout.cellCenter({ row: 0, col: 0 });
  assert.deepEqual(first.toArray(), [-8, 0.6, -4]);
  const last = layout.cellCenter({ row: 4, col: 8 });
  assert.deepEqual(last.toArray(), [8, 0.6, 4]);
});

test("worldToCell round-trips every cell centre", () => {
  for (const cell of layout.cells()) {
    const c = layout.cellCenter(cell);
    assert.deepEqual(layout.worldToCell(c.x, c.z), cell);
  }
});

test("worldToCell returns null off the field and handles edges", () => {
  assert.equal(layout.worldToCell(-9.01, 0), null);
  assert.equal(layout.worldToCell(9, 0), null, "max edge is exclusive");
  assert.equal(layout.worldToCell(0, 5), null);
  assert.deepEqual(layout.worldToCell(-9, -5), { row: 0, col: 0 });
  assert.deepEqual(layout.worldToCell(8.999, 4.999), { row: 4, col: 8 });
});

test("index and cellAt are inverses in row-major order", () => {
  assert.equal(layout.indexOf({ row: 0, col: 0 }), 0);
  assert.equal(layout.indexOf({ row: 1, col: 0 }), 9);
  for (let i = 0; i < layout.cellCount; i++) assert.equal(layout.indexOf(layout.cellAt(i)), i);
});

test("inBounds rejects out-of-range and fractional cells", () => {
  assert.ok(layout.inBounds({ row: 4, col: 8 }));
  assert.ok(!layout.inBounds({ row: 5, col: 0 }));
  assert.ok(!layout.inBounds({ row: 0, col: -1 }));
  assert.ok(!layout.inBounds({ row: 1.5, col: 2 }));
});

test("clamp keeps cells on the grid", () => {
  assert.deepEqual(layout.clamp({ row: -3, col: 12 }), { row: 0, col: 8 });
  assert.deepEqual(layout.clamp({ row: 2, col: 3 }), { row: 2, col: 3 });
});

test("lanes and columns line up with tile centres", () => {
  assert.equal(layout.laneZ(2), 0);
  assert.equal(layout.columnX(4), 0);
});

test("an offset grid moves with its centre", () => {
  const shifted = new GridLayout({ rows: 2, cols: 2, tileSize: 1, centerX: 10, centerZ: -3 });
  assert.deepEqual(shifted.bounds, { minX: 9, maxX: 11, minZ: -4, maxZ: -2 });
  assert.deepEqual(shifted.worldToCell(10.5, -2.5), { row: 1, col: 1 });
});

test("helpers compare and key cells", () => {
  assert.ok(sameCell({ row: 1, col: 2 }, { row: 1, col: 2 }));
  assert.ok(!sameCell({ row: 1, col: 2 }, null));
  assert.ok(sameCell(null, null));
  assert.equal(cellKey({ row: 3, col: 7 }), "3:7");
});

test("invalid sizes throw", () => {
  assert.throws(() => new GridLayout({ rows: 0, cols: 9, tileSize: 2 }));
  assert.throws(() => new GridLayout({ rows: 5, cols: 9, tileSize: 0 }));
});
