import assert from "node:assert/strict";
import { test } from "node:test";
import { GridLayout } from "../src/grid/GridLayout.ts";
import { GridModel, tileId } from "../src/grid/GridModel.ts";

const makeModel = () => new GridModel<string>(new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.62 }));

test("every one of the 45 tiles has a record with its row, column and world centre", () => {
  const model = makeModel();
  assert.equal(model.tiles.length, 45);
  const ids = new Set(model.tiles.map((t) => t.id));
  assert.equal(ids.size, 45, "ids are unique");
  const t = model.tile({ row: 2, col: 5 });
  assert.equal(t.id, "r2c5");
  assert.equal(t.row, 2);
  assert.equal(t.col, 5);
  assert.equal(t.index, 23);
  assert.deepEqual(t.center, { x: 2, y: 0.62, z: 0 });
  assert.equal(t.plantable, true);
  assert.ok(Object.isFrozen(t.center));
});

test("tiles can be looked up by id", () => {
  const model = makeModel();
  assert.equal(model.tileById("r0c0"), model.tiles[0]);
  assert.equal(model.tileById("r4c8")?.index, 44);
  assert.equal(model.tileById("r5c0"), undefined);
  assert.equal(model.tileById("nonsense"), undefined);
  assert.equal(tileId({ row: 3, col: 1 }), "r3c1");
});

test("a new grid is empty and plantable", () => {
  const model = makeModel();
  assert.ok(model.isEmpty({ row: 2, col: 4 }));
  assert.ok(model.canPlant({ row: 2, col: 4 }));
  assert.equal(model.get({ row: 0, col: 0 }), null);
});

test("canPlant respects occupancy and the plantable flag", () => {
  const model = makeModel();
  model.place({ row: 1, col: 1 }, "sprout");
  assert.equal(model.canPlant({ row: 1, col: 1 }), false);
  model.tile({ row: 0, col: 0 }).plantable = false;
  assert.equal(model.canPlant({ row: 0, col: 0 }), false);
});

test("place fills a tile once and refuses a second occupant", () => {
  const model = makeModel();
  assert.equal(model.place({ row: 1, col: 3 }, "sprout"), true);
  assert.equal(model.place({ row: 1, col: 3 }, "other"), false);
  assert.equal(model.get({ row: 1, col: 3 }), "sprout");
});

test("remove empties a tile and returns its occupant", () => {
  const model = makeModel();
  model.place({ row: 4, col: 8 }, "sprout");
  assert.equal(model.remove({ row: 4, col: 8 }), "sprout");
  assert.ok(model.isEmpty({ row: 4, col: 8 }));
  assert.equal(model.remove({ row: 4, col: 8 }), null);
});

test("lane returns one row from the house side outwards", () => {
  const model = makeModel();
  model.place({ row: 2, col: 0 }, "a");
  model.place({ row: 2, col: 8 }, "b");
  model.place({ row: 3, col: 0 }, "other-lane");
  const lane = model.lane(2);
  assert.equal(lane.length, 9);
  assert.equal(lane[0], "a");
  assert.equal(lane[8], "b");
  assert.equal(lane.filter(Boolean).length, 2);
  assert.throws(() => model.lane(5), RangeError);
});

test("forEachOccupied visits occupied tiles with their records", () => {
  const model = makeModel();
  model.place({ row: 0, col: 1 }, "x");
  model.place({ row: 3, col: 5 }, "y");
  const seen: string[] = [];
  model.forEachOccupied((value, tile) => seen.push(`${value}@${tile.id}`));
  assert.deepEqual(seen, ["x@r0c1", "y@r3c5"]);
});

test("clear empties everything", () => {
  const model = makeModel();
  model.place({ row: 0, col: 0 }, "x");
  model.clear();
  assert.ok(model.isEmpty({ row: 0, col: 0 }));
});

test("out-of-range cells throw instead of corrupting state", () => {
  const model = makeModel();
  assert.throws(() => model.get({ row: 5, col: 0 }), RangeError);
  assert.throws(() => model.place({ row: 0, col: 9 }, "x"), RangeError);
  assert.throws(() => model.tile({ row: -1, col: 0 }), RangeError);
});
