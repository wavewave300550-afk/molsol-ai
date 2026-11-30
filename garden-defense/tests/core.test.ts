import assert from "node:assert/strict";
import { test } from "node:test";
import { EventBus } from "../src/core/EventBus.ts";
import { damp } from "../src/utils/math.ts";
import { Random } from "../src/utils/random.ts";

interface TestEvents {
  ping: { n: number };
  other: string;
}

test("event bus delivers payloads and supports unsubscribe", () => {
  const bus = new EventBus<TestEvents>();
  const got: number[] = [];
  const off = bus.on("ping", ({ n }) => got.push(n));
  bus.emit("ping", { n: 1 });
  off();
  bus.emit("ping", { n: 2 });
  assert.deepEqual(got, [1]);
});

test("a handler can unsubscribe itself while the event is being delivered", () => {
  const bus = new EventBus<TestEvents>();
  const calls: string[] = [];
  const off = bus.on("other", () => {
    calls.push("first");
    off();
  });
  bus.on("other", () => calls.push("second"));
  bus.emit("other", "x");
  bus.emit("other", "y");
  assert.deepEqual(calls, ["first", "second", "second"]);
});

test("seeded random is deterministic and in range", () => {
  const a = new Random(42);
  const b = new Random(42);
  for (let i = 0; i < 100; i++) {
    const v = a.next();
    assert.equal(v, b.next());
    assert.ok(v >= 0 && v < 1);
  }
  const r = new Random(1);
  for (let i = 0; i < 200; i++) {
    const n = r.int(2, 4);
    assert.ok(n >= 2 && n <= 4 && Number.isInteger(n));
  }
});

test("damp moves towards the target and never overshoots", () => {
  let v = 0;
  for (let i = 0; i < 60; i++) {
    const next = damp(v, 1, 10, 1 / 60);
    assert.ok(next > v && next <= 1);
    v = next;
  }
  assert.ok(v > 0.99);
  assert.equal(damp(0.5, 1, 10, 0), 0.5);
});
