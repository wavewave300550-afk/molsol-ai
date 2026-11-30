import assert from "node:assert/strict";
import { test } from "node:test";
import { GridLayout } from "../src/grid/GridLayout.ts";
import { GridModel } from "../src/grid/GridModel.ts";

const makeModel = () => new GridModel<string>(new GridLayout({ rows: 5, cols: 9, tileSize: 2 }));

test("a new grid is empty", () => {
  const model = makeModel();
  assert.ok(model.isEmpty({ row: 2, col: 4 }));
  assert.equal(model.get({ row: 0, col: 0 }), null);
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

test("forEachOccupied visits occupied tiles with their cells", () => {
  const model = makeModel();
  model.place({ row: 0, col: 1 }, "x");
  model.place({ row: 3, col: 5 }, "y");
  const seen: string[] = [];
  model.forEachOccupied((value, cell) => seen.push(`${value}@${cell.row},${cell.col}`));
  assert.deepEqual(seen, ["x@0,1", "y@3,5"]);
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
});
