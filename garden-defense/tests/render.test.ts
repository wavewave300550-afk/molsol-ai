import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, BoxGeometry, CatmullRomCurve3, Color, Group, InstancedMesh, Mesh, PerspectiveCamera, Vector3 } from "three";
import { checkFieldClearance } from "../src/debug/fieldClearance.ts";
import { blobGeometry, paintGradient } from "../src/geometry/organic.ts";
import { ribbonGeometry } from "../src/geometry/ribbon.ts";
import { GridLayout } from "../src/grid/GridLayout.ts";
import { bakeStatic, markDynamic, setSway } from "../src/render/bakeStatic.ts";
import { CameraShake } from "../src/render/CameraShake.ts";
import { toon } from "../src/render/materials.ts";

test("bakeStatic merges plain coloured meshes into one wind-ready batch", () => {
  const root = new Group();
  const red = new Mesh(new BoxGeometry(1, 1, 1), toon(0xff0000));
  red.position.set(2, 0.5, 0);
  const tree = new Group();
  const crown = new Mesh(new BoxGeometry(1, 2, 1), toon(0x00ff00));
  crown.position.y = 3;
  tree.add(crown);
  setSway(tree, 0.2);
  const animated = new Mesh(new BoxGeometry(1, 1, 1), toon(0x0000ff));
  markDynamic(animated);
  const instanced = new InstancedMesh(new BoxGeometry(1, 1, 1), toon(0xffffff), 3);
  root.add(red, tree, animated, instanced);

  const result = bakeStatic(root);
  assert.equal(result.folded, 2);
  assert.equal(result.batches, 1);
  const batch = root.children.find((c) => c.name.startsWith("scenery-batch")) as Mesh;
  assert.ok(batch, "a batch mesh was added");
  assert.ok(root.children.includes(animated), "dynamic meshes stay");
  assert.ok(root.children.includes(instanced), "instanced meshes stay");
  assert.ok(!root.children.includes(red), "merged meshes are removed");

  const geometry = batch.geometry;
  const color = geometry.attributes.color!;
  const sway = geometry.attributes.sway!;
  const pos = geometry.attributes.position!;
  let sawRed = false;
  let maxSway = 0;
  let maxRedSway = 0;
  for (let i = 0; i < pos.count; i++) {
    const isRed = color.getX(i) > 0.9 && color.getY(i) < 0.1;
    sawRed ||= isRed;
    maxSway = Math.max(maxSway, sway.getX(i));
    if (isRed) maxRedSway = Math.max(maxRedSway, sway.getX(i));
  }
  assert.ok(sawRed, "material colour is baked into vertex colours");
  assert.ok(Math.abs(maxSway - 0.2) < 1e-6, "swaying parts reach their amplitude at the top");
  assert.equal(maxRedSway, 0, "static parts do not sway");
  assert.ok(new Box3().setFromBufferAttribute(pos as never).containsPoint(new Vector3(2, 0.5, 0)), "transforms are baked");
});

test("ribbon geometry always faces up, whichever way the curve runs", () => {
  for (const points of [
    [new Vector3(0, 0, 0), new Vector3(5, 0, 1), new Vector3(10, 0, 0)],
    [new Vector3(10, 0, 0), new Vector3(5, 0, 1), new Vector3(0, 0, 0)],
  ]) {
    const g = ribbonGeometry(new CatmullRomCurve3(points), { width: 2, color: (_t, _s, _x, _z, out) => out.set(0xffffff) });
    const idx = g.index!;
    const pos = g.attributes.position!;
    for (let i = 0; i < idx.count; i += 3) {
      const a = new Vector3().fromBufferAttribute(pos as never, idx.getX(i));
      const b = new Vector3().fromBufferAttribute(pos as never, idx.getX(i + 1));
      const c = new Vector3().fromBufferAttribute(pos as never, idx.getX(i + 2));
      const normal = b.clone().sub(a).cross(c.clone().sub(a));
      assert.ok(normal.y >= 0, "triangle faces up");
    }
  }
});

test("blobs are cached and gradients run dark to light", () => {
  assert.equal(blobGeometry({ seed: 3 }), blobGeometry({ seed: 3 }));
  const painted = paintGradient(blobGeometry({ seed: 3, detail: 1 }), 0x000000, 0xffffff);
  const pos = painted.attributes.position!;
  const col = painted.attributes.color!;
  let lowest = 0;
  let highest = 0;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < pos.getY(lowest)) lowest = i;
    if (pos.getY(i) > pos.getY(highest)) highest = i;
  }
  assert.ok(col.getX(highest) > col.getX(lowest));
  assert.ok(new Color(col.getX(highest), 0, 0).r > 0.9);
});

test("field clearance reports a decoration placed between camera and tiles", () => {
  const layout = new GridLayout({ rows: 5, cols: 9, tileSize: 2, surfaceY: 0.62 });
  const camera = new PerspectiveCamera(34, 16 / 9, 0.5, 400);
  camera.position.set(0, 24, 17);
  camera.lookAt(0, 0, 0);
  const clear = checkFieldClearance(camera, layout, [
    { name: "back-tree", box: new Box3(new Vector3(-2, 0, -12), new Vector3(2, 6, -9)) },
  ]);
  assert.equal(clear.rays, 45 * 9);
  assert.equal(clear.blocked.length, 0);
  const blocked = checkFieldClearance(camera, layout, [
    { name: "tall-statue", box: new Box3(new Vector3(-1, 0, 7), new Vector3(1, 9, 8)) },
  ]);
  assert.ok(blocked.blocked.length > 0);
  assert.ok(blocked.blocked.every((b) => b.obstacle === "tall-statue"));
});

test("the camera shake jolts the view and always settles back where it was (or wherever it was re-framed to)", () => {
  const camera = new PerspectiveCamera();
  camera.position.set(0, 20, 18);
  const rest = camera.position.clone();
  const shake = new CameraShake(camera);
  shake.kick(0.6);
  let moved = 0;
  for (let i = 0; i < 10; i++) {
    shake.update(1 / 60);
    moved = Math.max(moved, camera.position.distanceTo(rest));
  }
  assert.ok(moved > 0.02 && moved < 0.5, `a visible but small jolt (${moved.toFixed(3)})`);
  // Re-framed mid-shake (a resize): that becomes the resting place.
  camera.position.set(1, 21, 19);
  const reframed = camera.position.clone();
  for (let i = 0; i < 120; i++) shake.update(1 / 60);
  assert.equal(shake.shaking, false);
  assert.ok(camera.position.distanceTo(reframed) < 1e-9, "settles exactly on the new framing");
  // Reduced motion: no shake at all.
  shake.motion = 0;
  shake.kick(1);
  shake.update(1 / 60);
  assert.ok(camera.position.distanceTo(reframed) < 1e-9);
});
