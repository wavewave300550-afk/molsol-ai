import { CylinderGeometry, DodecahedronGeometry, Group } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { PALETTE } from "../../theme/palette.ts";
import type { Random } from "../../utils/random.ts";
import { geo, part } from "./common.ts";

let rockGeometry: DodecahedronGeometry | null = null;

export function createRock(rng: Random, size = 1): Group {
  rockGeometry ??= new DodecahedronGeometry(1, 0);
  const root = new Group();
  root.name = "rock";
  const main = part(rockGeometry, PALETTE.rock);
  main.scale.set(size * rng.range(0.5, 0.7), size * rng.range(0.32, 0.45), size * rng.range(0.45, 0.6));
  main.rotation.set(rng.range(0, 1), rng.range(0, Math.PI), rng.range(0, 0.4));
  main.position.y = size * 0.15;
  root.add(main);
  if (rng.chance(0.6)) {
    const pebble = part(rockGeometry, PALETTE.rockShade);
    pebble.scale.setScalar(size * rng.range(0.18, 0.26));
    pebble.position.set(size * 0.55, size * 0.08, size * rng.range(-0.3, 0.3));
    pebble.rotation.set(rng.range(0, 3), rng.range(0, 3), 0);
    root.add(pebble);
  }
  return root;
}

/** Flat round stepping stone. */
export function createSteppingStone(rng: Random, size = 1): Group {
  const root = new Group();
  root.name = "stepping-stone";
  const stone = part(geo().cylinder, PALETTE.stone, { castShadow: false });
  stone.scale.set(size * rng.range(0.42, 0.5), 0.1, size * rng.range(0.36, 0.44));
  stone.rotation.y = rng.range(0, Math.PI);
  stone.position.y = 0.05;
  root.add(stone);
  return root;
}

export function createMailbox(): Group {
  const g = geo();
  const root = new Group();
  root.name = "mailbox";
  const post = part(g.box, PALETTE.fenceDark);
  post.scale.set(0.18, 1.1, 0.18);
  post.position.y = 0.55;
  const body = part(new RoundedBoxGeometry(0.75, 0.48, 0.42, 3, 0.16), PALETTE.mailbox);
  body.position.y = 1.25;
  const flag = part(g.box, 0xff5a5a);
  flag.scale.set(0.05, 0.35, 0.05);
  flag.position.set(0.12, 1.55, 0.24);
  const flagTip = part(g.box, 0xff5a5a);
  flagTip.scale.set(0.2, 0.12, 0.05);
  flagTip.position.set(0.2, 1.67, 0.24);
  root.add(post, body, flag, flagTip);
  return root;
}

/** Wooden signpost with two blank arrow boards. */
export function createSignpost(): Group {
  const g = geo();
  const root = new Group();
  root.name = "signpost";
  const post = part(new CylinderGeometry(0.1, 0.12, 2.1, 8), PALETTE.trunk);
  post.position.y = 1.05;
  root.add(post);
  for (const [y, dir] of [
    [1.75, 1],
    [1.3, -1],
  ] as const) {
    const board = part(g.roundedBox, PALETTE.sign);
    board.scale.set(1.1, 0.34, 0.1);
    board.position.set(dir * 0.42, y, 0.1);
    board.rotation.y = dir * 0.12;
    const tip = part(g.box, PALETTE.sign);
    tip.scale.set(0.26, 0.26, 0.1);
    tip.rotation.z = Math.PI / 4;
    tip.position.set(dir * 0.98, y, 0.1);
    root.add(board, tip);
  }
  return root;
}

/** Terracotta pot with a small round shrub. */
export function createPlanter(rng: Random): Group {
  const g = geo();
  const root = new Group();
  root.name = "planter";
  const pot = part(new CylinderGeometry(0.32, 0.24, 0.48, 14), 0xe2815a);
  pot.position.y = 0.24;
  const rim = part(new CylinderGeometry(0.36, 0.36, 0.1, 14), 0xd06f4b);
  rim.position.y = 0.48;
  const shrub = part(g.sphere, rng.pick([PALETTE.leaf, PALETTE.leafLight]));
  shrub.scale.setScalar(0.36);
  shrub.position.y = 0.72;
  root.add(pot, rim, shrub);
  return root;
}
