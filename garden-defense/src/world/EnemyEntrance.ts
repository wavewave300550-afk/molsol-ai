import { CatmullRomCurve3, Color, Group, Mesh, Vector3 } from "three";
import { ribbonGeometry } from "../geometry/ribbon.ts";
import type { GridLayout, GroundRect } from "../grid/GridLayout.ts";
import { PALETTE } from "../theme/palette.ts";
import { fbm, smoothstep } from "../utils/noise.ts";
import type { Random } from "../utils/random.ts";
import { geo, part, painted } from "./props/common.ts";
import { createPicketFence } from "./props/fence.ts";
import { createGardenGate } from "./props/gate.ts";

/** Where an enemy appears, how it reaches the lawn, and where its lane ends. */
export interface LaneRoute {
  readonly row: number;
  /** World Z of the lane's centre line. */
  readonly z: number;
  /** Off-screen spawn point on the road. */
  readonly spawn: Vector3;
  /** Centre of the garden gate. */
  readonly gate: Vector3;
  /** Where the lane meets the lawn's right edge. */
  readonly entry: Vector3;
  /** End of the lane on the house side. */
  readonly goal: Vector3;
  /** Ground waypoints from spawn, through the gate and along the trail, to the goal. */
  readonly path: readonly Vector3[];
}

export interface EnemyEntranceInfo {
  readonly root: Group;
  /** X of the right-hand garden fence. */
  readonly fenceX: number;
  readonly gate: Vector3;
  /** The road's centre line, for keeping scenery off it. */
  readonly roadCurve: CatmullRomCurve3;
  readonly roadWidth: number;
  /** Ground area between the lawn and the fence (trails live here). */
  readonly apron: GroundRect;
  readonly lanes: readonly LaneRoute[];
}

/**
 * The enemy side of the garden: a winding dirt road arrives at a rose-arch
 * garden gate in the right-hand fence, and worn trails fan out from the gate
 * to the open end of every lane. Exposes one route per lane for a future
 * wave system.
 */
export function createEnemyEntrance(
  layout: GridLayout,
  rng: Random,
  options: { curbOuter: number; backFenceZ: number },
): EnemyEntranceInfo {
  const b = layout.bounds;
  const root = new Group();
  root.name = "enemy-entrance";
  const lawnEdge = b.maxX + options.curbOuter;
  const fenceX = lawnEdge + 3.9;
  const gate = new Vector3(fenceX, 0, layout.centerZ);

  // Right-hand fence with the gate in the middle.
  const gateInfo = createGardenGate(rng, 2.8);
  gateInfo.root.position.copy(gate);
  root.add(gateInfo.root);
  const gapHalf = gateInfo.opening / 2 + 0.38;
  const fenceSouthEnd = b.maxZ + 18;
  for (const [z0, z1] of [
    [options.backFenceZ, gate.z - gapHalf],
    [gate.z + gapHalf, fenceSouthEnd],
  ] as const) {
    const fence = createPicketFence(z1 - z0, rng);
    fence.rotation.y = -Math.PI / 2;
    fence.position.set(fenceX, 0, z0);
    root.add(fence);
  }

  // The road: in through the gate, then curving away to the north-east.
  const roadWidth = 3.0;
  const roadCurve = new CatmullRomCurve3(
    [
      new Vector3(fenceX - 0.6, 0, gate.z),
      new Vector3(fenceX + 2.6, 0, gate.z + 0.3),
      new Vector3(fenceX + 5.6, 0, gate.z - 1.4),
      new Vector3(fenceX + 8.2, 0, gate.z - 5.2),
      new Vector3(fenceX + 10.0, 0, gate.z - 11),
      new Vector3(fenceX + 11.0, 0, gate.z - 22),
    ],
    false,
    "centripetal",
  );
  const dirt = new Color(PALETTE.dirt);
  const dirtDark = new Color(PALETTE.dirtDark);
  const road = new Mesh(
    ribbonGeometry(roadCurve, {
      width: roadWidth,
      segments: 140,
      across: 10,
      wobble: (t, edge) => (fbm(t * 18, edge * 3.3, 4) - 0.5) * 0.55,
      color: (_t, s, x, z, out) => {
        const n = fbm(x * 0.7, z * 0.7, 8);
        const edgeShade = 1 - smoothstep(0, 0.2, Math.min(s, 1 - s));
        // Two faint wheel ruts.
        const rut = Math.max(0, 1 - Math.abs(s - 0.3) * 14) + Math.max(0, 1 - Math.abs(s - 0.7) * 14);
        return out.copy(dirt).lerp(dirtDark, Math.min(1, smoothstep(0.45, 0.8, n) * 0.5 + edgeShade * 0.6 + rut * 0.35));
      },
    }),
    painted(),
  );
  road.name = "road";
  road.position.y = 0.03;
  road.castShadow = false;
  road.receiveShadow = true;
  root.add(road);

  // A trodden dirt pad just inside the gate, where the trails meet.
  const trail = new Color(PALETTE.dirtTrail);
  const grass = new Color(PALETTE.meadowShade).multiplyScalar(0.92);
  // Worn ground: dirt in the middle, fading into grass at the edges.
  const worn = (s: number, x: number, z: number, out: Color) =>
    out
      .copy(trail)
      .lerp(dirtDark, fbm(x * 1.3, z * 1.3, 9) * 0.25)
      .lerp(grass, (1 - smoothstep(0, 0.3, Math.min(s, 1 - s))) * 0.6);
  // Inside the gate: a short worn path to a dirt walk that runs along the
  // lawn's right edge, past the curb opening of every lane.
  const walkX = lawnEdge + 0.78;
  const walkZ0 = layout.laneZ(0) - 1.25;
  const walkZ1 = layout.laneZ(layout.rows - 1) + 1.25;
  const surface = (curve: CatmullRomCurve3, width: (t: number) => number, y: number, seed: number) => {
    const mesh = new Mesh(
      ribbonGeometry(curve, {
        width,
        segments: 40,
        across: 8,
        wobble: (t, edge) => (fbm(t * 7 + seed, edge * 2.1, 6) - 0.5) * 0.22,
        color: (_t, s, x, z, out) => worn(s, x, z, out),
      }),
      painted(),
    );
    mesh.position.y = y;
    mesh.castShadow = false;
    root.add(mesh);
  };
  surface(
    new CatmullRomCurve3([new Vector3(fenceX + 0.6, 0, gate.z), new Vector3(fenceX - 1.2, 0, gate.z), new Vector3(walkX, 0, gate.z)]),
    (t) => 1.25 + Math.sin(t * Math.PI) * 0.35,
    0.045,
    1,
  );
  surface(
    new CatmullRomCurve3([new Vector3(walkX, 0, walkZ0), new Vector3(walkX + 0.1, 0, layout.centerZ), new Vector3(walkX, 0, walkZ1)]),
    () => 1.45,
    0.04,
    2,
  );

  // Route data: road → gate → edge walk → lane opening → along the lane to the house.
  const lanes: LaneRoute[] = [];
  const spawn = roadCurve.getPointAt(0.42);
  for (let row = 0; row < layout.rows; row++) {
    const z = layout.laneZ(row);
    const goal = new Vector3(b.minX - 1, 0, z);
    const entry = new Vector3(b.maxX, layout.surfaceY, z);
    lanes.push({
      row,
      z,
      spawn: spawn.clone(),
      gate: gate.clone(),
      entry,
      goal,
      path: [
        spawn.clone(),
        roadCurve.getPointAt(0.12),
        gate.clone(),
        new Vector3(walkX, 0, gate.z),
        new Vector3(walkX, 0, z),
        new Vector3(b.maxX, 0, z),
        goal,
      ],
    });
  }

  // Pebbles scattered along the road.
  const pebbles = new Group();
  for (let i = 0; i < 46; i++) {
    const t = rng.range(0.02, 0.7);
    const p = roadCurve.getPointAt(t);
    const tangent = roadCurve.getTangentAt(t);
    const side = rng.range(-1.2, 1.2);
    const pebble = part(geo().sphereLow, rng.pick([PALETTE.pebble, 0xd8c7a8, 0xbfae92]), { castShadow: false });
    const k = rng.range(0.06, 0.13);
    pebble.scale.set(k * rng.range(1, 1.5), k * 0.55, k);
    pebble.position.set(p.x - tangent.z * side, 0.05, p.z + tangent.x * side);
    pebble.rotation.y = rng.range(0, Math.PI);
    pebbles.add(pebble);
  }
  root.add(pebbles);

  return {
    root,
    fenceX,
    gate,
    roadCurve,
    roadWidth,
    apron: { minX: lawnEdge, maxX: fenceX, minZ: options.backFenceZ, maxZ: b.maxZ + options.curbOuter },
    lanes,
  };
}
