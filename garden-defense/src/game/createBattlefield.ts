import type { Camera, Object3D, Vector3 } from "three";
import type { AudioEngine } from "../audio/AudioEngine.ts";
import { CombatSystem } from "../combat/CombatSystem.ts";
import { ProjectileSystem } from "../combat/ProjectileSystem.ts";
import { ECONOMY_CONFIG } from "../config.ts";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import { SystemGroup } from "../core/SystemGroup.ts";
import { BloomBank } from "../economy/BloomBank.ts";
import { BloomBuds, type CounterTarget } from "../economy/BloomBuds.ts";
import { PlantProduction } from "../economy/PlantProduction.ts";
import { SeedShop } from "../economy/SeedShop.ts";
import { BurstEffects } from "../effects/BurstEffects.ts";
import { CombatEffects } from "../effects/CombatEffects.ts";
import { Shockwaves } from "../effects/Shockwaves.ts";
import { SoilBurst } from "../effects/SoilBurst.ts";
import { StickyGoo } from "../effects/StickyGoo.ts";
import type { EnemyRegistry } from "../enemies/EnemyRegistry.ts";
import { EnemySystem } from "../enemies/EnemySystem.ts";
import type { GridLayout } from "../grid/GridLayout.ts";
import type { GridModel } from "../grid/GridModel.ts";
import { WaveDirector } from "../levels/WaveDirector.ts";
import type { PlantRegistry } from "../plants/PlantRegistry.ts";
import { type PlacedPlant, PlantSystem } from "../plants/PlantSystem.ts";
import { smoothstep } from "../utils/noise.ts";
import type { Battlefield } from "./LevelSession.ts";

export interface BattlefieldOptions {
  layout: GridLayout;
  grid: GridModel<PlacedPlant>;
  registry: PlantRegistry;
  enemyRegistry: EnemyRegistry;
  /** Lane centre lines and where each lane's enemies come in. */
  lanes: readonly { row: number; z: number; entry: Vector3 }[];
  events: EventBus<GameEvents>;
  /** Scene groups (the game's render layers). */
  layers: { defenders: Object3D; enemies: Object3D; projectiles: Object3D; effects: Object3D };
  /** Width of the curb step at each end of the lawn (for the ground height). */
  curb: number;
  camera?: Camera;
  audio?: AudioEngine;
  requestShadowUpdate?: () => void;
  /** Where collected buds fly to (the energy counter on screen). */
  counterTarget?: () => CounterTarget | null;
  /** Turns field input (planting, collecting) on or off. */
  input?: (enabled: boolean) => void;
  random?: () => number;
}

/** Everything that fights, in one pausable bundle, plus the level-flow controls. */
export interface BattlefieldHandle extends Battlefield {
  /** The battle's systems, ticked together and frozen together. */
  readonly group: SystemGroup;
  readonly plants: PlantSystem;
  readonly enemies: EnemySystem;
  readonly projectiles: ProjectileSystem;
  readonly combat: CombatSystem;
  readonly effects: CombatEffects;
  /** The Burst Balsam's explosions. */
  readonly bursts: BurstEffects;
  /** Shy plants' shockwave rings. */
  readonly shockwaves: Shockwaves;
  /** Sticky goo on slowed zombies. */
  readonly goo: StickyGoo;
  readonly soil: SoilBurst;
  readonly bank: BloomBank;
  readonly shop: SeedShop;
  readonly buds: BloomBuds;
  readonly production: PlantProduction;
  readonly director: WaveDirector;
  readonly groundHeight: (x: number) => number;
  /** X where enemies climb out of the ground. */
  readonly spawnX: number;
  /** X past which an enemy has reached the house. */
  readonly houseX: number;
}

/**
 * Builds the battle: plants, enemies, combat, seeds in flight, effects,
 * Bloom Energy (bank, shop, buds, production) and the wave director, all in
 * one `SystemGroup` in the order they must run. Used by the game and, with
 * plain groups and no camera, by headless tests and balance simulations.
 */
export function createBattlefield(o: BattlefieldOptions): BattlefieldHandle {
  const { layout, events } = o;
  const bounds = layout.bounds;
  /** Ground height along a lane: the raised lawn, with a short step at each curb. */
  const groundHeight = (x: number) => {
    if (x >= bounds.minX && x <= bounds.maxX) return layout.surfaceY;
    if (x > bounds.maxX) return layout.surfaceY * (1 - smoothstep(bounds.maxX, bounds.maxX + o.curb, x));
    return layout.surfaceY * smoothstep(bounds.minX - o.curb, bounds.minX, x);
  };
  const shadows = () => o.requestShadowUpdate?.();
  const group = new SystemGroup();

  const soil = new SoilBurst();
  o.layers.effects.add(soil.root);
  const plants = new PlantSystem({
    layout,
    grid: o.grid,
    registry: o.registry,
    layer: o.layers.defenders,
    events,
    lanes: o.lanes,
    burst: (at) => soil.burst(at),
    requestShadowUpdate: shadows,
  });
  const bank = new BloomBank(events, ECONOMY_CONFIG.startingEnergy);
  const shop = new SeedShop({ bank, plants, registry: o.registry, events });

  const effects = new CombatEffects();
  o.layers.effects.add(effects.root);
  const spawnX = bounds.maxX + 2.2;
  const houseX = bounds.minX - 1;
  const enemies = new EnemySystem({
    registry: o.enemyRegistry,
    layer: o.layers.enemies,
    events,
    lanes: o.lanes.map((l) => ({ row: l.row, z: l.z })),
    spawnX,
    exitX: houseX,
    groundHeight,
    burst: (at) => soil.burst(at, 16, 0.85),
    onDefeatLanded: (at) => {
      effects.dustPoof(at, at.y + 0.02, 1.1);
      shadows();
    },
    requestShadowUpdate: shadows,
    random: o.random,
  });
  const laneZ = (row: number) => o.lanes.find((l) => l.row === row)?.z ?? layout.laneZ(row);
  let combat: CombatSystem | null = null;
  const projectiles = new ProjectileSystem({
    layer: o.layers.projectiles,
    // Seeds that miss fly on past the lawn and are cleared well before the fence.
    exitX: spawnX + 1.2,
    groundHeight,
    resolveHit: (p, from, to) => combat?.resolveHit(p, from, to) ?? false,
    trail: (at, kind) => effects.trail(at, kind),
    onTurn: (p) => events.emit("projectile:turned", { row: p.row, x: p.position.x, kind: p.kind }),
    onReturn: (p) => combat?.shotReturned(p),
  });
  const bursts = new BurstEffects();
  o.layers.effects.add(bursts.root);
  const shockwaves = new Shockwaves();
  o.layers.effects.add(shockwaves.root);
  const goo = new StickyGoo(enemies);
  o.layers.effects.add(goo.root);
  combat = new CombatSystem({
    plants,
    enemies,
    projectiles,
    events,
    rangeMaxX: spawnX + 0.5,
    laneZ,
    groundHeight,
    tileSize: layout.tileSize,
    effects,
    burstEffects: bursts,
    shockwaves,
    audio: o.audio,
  });

  const buds = new BloomBuds({
    layer: o.layers.effects,
    bank,
    events,
    area: { minX: bounds.minX, maxX: bounds.maxX, minZ: bounds.minZ, maxZ: bounds.maxZ },
    groundHeight,
    camera: o.camera,
    counterTarget: o.counterTarget,
    audio: o.audio,
    random: o.random,
  });
  const production = new PlantProduction({ plants, buds, events, layer: o.layers.effects, camera: o.camera, audio: o.audio, random: o.random });

  const director = new WaveDirector({
    rows: o.lanes.map((l) => l.row),
    spawn: (species, row) => enemies.spawn(species, row) !== null,
    active: () => enemies.enemies.filter((e) => enemies.isActive(e)),
    events,
    random: o.random,
  });

  // Order matters: arrivals first; plants and cards; then combat decides who
  // stops and who fires, enemies move, seeds fly and hit, particles update;
  // then the Bloom Energy economy.
  group.add(director);
  group.add(soil);
  group.add(plants);
  group.add(shop);
  group.add(combat);
  group.add(enemies);
  group.add(projectiles);
  group.add(effects);
  group.add(bursts);
  group.add(shockwaves);
  group.add(goo);
  group.add(buds);
  group.add(production);

  let startedAt = 0;
  const handle: BattlefieldHandle = {
    group,
    plants,
    enemies,
    projectiles,
    combat,
    effects,
    bursts,
    shockwaves,
    goo,
    soil,
    bank,
    shop,
    buds,
    production,
    director,
    groundHeight,
    spawnX,
    houseX,
    reset(level) {
      o.input?.(false);
      plants.clear();
      enemies.clear();
      projectiles.clear();
      effects.clear();
      bursts.clear();
      shockwaves.clear();
      goo.clear();
      soil.clear();
      combat!.reset();
      production.reset();
      shop.reset();
      const sky = level?.sky ?? { interval: ECONOMY_CONFIG.bud.interval, firstDelay: ECONOMY_CONFIG.bud.interval };
      buds.reset({ interval: sky.interval, firstDelay: sky.firstDelay });
      bank.reset(level ? level.startingEnergy : ECONOMY_CONFIG.startingEnergy);
      director.reset();
      // Some levels start with a garden already growing.
      for (const p of level?.preset ?? []) plants.plant(p.species, { row: p.row, col: p.col }, { animate: false, quiet: true });
      // In a level, reaching the house is a defeat: the intruder keeps going for the door.
      enemies.sinkAtHouse = !level;
      startedAt = group.elapsed;
      shadows();
    },
    setRunning(running) {
      group.paused = !running;
    },
    setInput(enabled) {
      o.input?.(enabled);
    },
    activeEnemies() {
      let n = 0;
      for (const e of enemies.enemies) if (enemies.isActive(e)) n++;
      return n;
    },
    clearEnemies() {
      enemies.clear();
    },
    collectAll() {
      buds.collectAll();
    },
    get time() {
      return group.elapsed - startedAt;
    },
    stats() {
      return { plantsLost: combat!.stats.plantsLost, defeated: combat!.stats.enemiesDefeated, gathered: bank.stats.earned };
    },
  };
  return handle;
}
