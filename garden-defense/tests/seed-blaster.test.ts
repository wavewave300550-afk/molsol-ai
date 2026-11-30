import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, type Mesh, SkinnedMesh, Vector3 } from "three";
import { SEED_BLASTER, SeedBlasterModel } from "../src/plants/species/seedBlaster.ts";

const stats = (model: SeedBlasterModel) => {
  let tris = 0;
  let meshes = 0;
  model.root.traverse((o) => {
    // Only what is drawn counts (bite patches stay hidden until the plant is bitten).
    if ((o as Mesh).isMesh && o.visible) {
      meshes++;
      const g = (o as Mesh).geometry;
      const count = g.index ? g.index.count : g.attributes.position!.count;
      tris += Math.min(count, g.drawRange.count) / 3;
    }
  });
  return { tris, meshes };
};

test("Seed Blaster builds a detailed but affordable rig", () => {
  const model = new SeedBlasterModel(0);
  const { tris, meshes } = stats(model);
  console.log(`seed blaster: ${meshes} meshes, ${Math.round(tris)} triangles`);
  assert.ok(meshes <= 6, "six draw calls or fewer per healthy plant");
  assert.ok(tris > 4000, "not a primitive placeholder");
  assert.ok(tris < 14000, "light enough to fill the lawn");
  const names = new Set<string>();
  model.root.traverse((o) => names.add(o.name));
  for (const part of ["soil", "foliage", "stem", "fruit", "pupils", "lids", "muzzle"]) assert.ok(names.has(part), `has ${part}`);
  let skinned = false;
  model.root.traverse((o) => (skinned ||= o instanceof SkinnedMesh));
  assert.ok(skinned, "the stem is a skinned, bendable mesh");
});

test("the plant fits its tile and stands at a readable height", () => {
  const model = new SeedBlasterModel(1);
  model.root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model.root);
  assert.ok(box.min.y >= -0.05, `nothing below the tile surface (min y ${box.min.y.toFixed(3)})`);
  assert.ok(box.max.y > 1.2 && box.max.y < 1.9, `height ${box.max.y.toFixed(2)}`);
  for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) assert.ok(Math.abs(v) < 1.25, `footprint ${v.toFixed(2)} stays near its tile`);
});

test("the fruit's nozzle points down the lane (+X) and slightly up", () => {
  const model = new SeedBlasterModel(0);
  const position = new Vector3();
  const direction = new Vector3();
  assert.ok(model.getMuzzle(position, direction));
  assert.ok(direction.x > 0.9, `direction ${direction.toArray()}`);
  assert.ok(direction.y > 0.05 && direction.y < 0.5);
  assert.ok(position.x > 0.8 && position.y > 1.0, `muzzle at ${position.toArray()}`);
});

test("planting animates, settles, and never produces NaN transforms", () => {
  const model = new SeedBlasterModel(2);
  model.playPlanting();
  assert.ok(model.isAnimating);
  let bad = false;
  for (let i = 0; i < 240; i++) {
    model.update(1 / 60, i / 60);
    model.root.traverse((o) => {
      if (![o.position.x, o.position.y, o.scale.x, o.scale.y, o.rotation.z].every(Number.isFinite)) bad = true;
    });
  }
  assert.equal(bad, false);
  assert.equal(model.isAnimating, false, "growth finishes within four seconds");
  model.poke();
  assert.ok(model.isAnimating, "a poke wobbles the plant");
});

test("plants share geometry, so a full lawn does not duplicate buffers", () => {
  const a = new SeedBlasterModel(0);
  const b = new SeedBlasterModel(0);
  // Every mesh shares its vertex buffers (bite patches wrap the shared buffers
  // in a per-plant geometry so each plant can reveal its own bites).
  const buffers = (m: SeedBlasterModel) => {
    const list: unknown[] = [];
    m.root.traverse((o) => {
      if (!(o as Mesh).isMesh) return;
      const g = (o as Mesh).geometry;
      list.push(g.attributes.position, g.index);
    });
    return list;
  };
  const left = buffers(a);
  const right = buffers(b);
  assert.equal(left.length, right.length);
  left.forEach((buffer, i) => assert.equal(buffer, right[i]));
});

test("the species definition is complete", () => {
  assert.equal(SEED_BLASTER.id, "seed-blaster");
  assert.equal(SEED_BLASTER.name, "Seed Blaster");
  assert.ok(SEED_BLASTER.hitVolumes.length > 0);
  assert.ok(SEED_BLASTER.createModel() instanceof SeedBlasterModel);
});
