import "./style.css";
import { AudioEngine } from "./audio/AudioEngine.ts";
import { CombatSystem } from "./combat/CombatSystem.ts";
import { ProjectileSystem } from "./combat/ProjectileSystem.ts";
import { ECONOMY_CONFIG, GRID_CONFIG } from "./config.ts";
import { Game } from "./core/Game.ts";
import { checkFieldClearance } from "./debug/fieldClearance.ts";
import { EnemySystem } from "./enemies/EnemySystem.ts";
import { BloomBank } from "./economy/BloomBank.ts";
import { BloomBuds } from "./economy/BloomBuds.ts";
import { SeedShop } from "./economy/SeedShop.ts";
import { createEnemyRegistry } from "./enemies/index.ts";
import { CombatEffects } from "./effects/CombatEffects.ts";
import { SoilBurst } from "./effects/SoilBurst.ts";
import { GridInteraction } from "./grid/GridInteraction.ts";
import { GridLayout } from "./grid/GridLayout.ts";
import { GridModel } from "./grid/GridModel.ts";
import { GridView } from "./grid/GridView.ts";
import { TileMarkers } from "./grid/TileMarkers.ts";
import { TileRipple } from "./grid/TileRipple.ts";
import { createPlantRegistry } from "./plants/index.ts";
import { renderObjectPortrait } from "./render/portrait.ts";
import { PlantPlacement } from "./plants/PlantPlacement.ts";
import { type PlacedPlant, PlantSystem } from "./plants/PlantSystem.ts";
import { renderPortrait } from "./plants/portrait.ts";
import { isWebGLAvailable } from "./render/createRenderer.ts";
import { worldBehindScreenRect } from "./render/screenTarget.ts";
import { Hud } from "./ui/Hud.ts";
import { readSafeArea } from "./ui/safeArea.ts";
import { DevSpawnPanel } from "./ui/DevSpawnPanel.ts";
import { EnergyCounter } from "./ui/EnergyCounter.ts";
import { SeedTray } from "./ui/SeedTray.ts";
import { smoothstep } from "./utils/noise.ts";
import { CURB_OUTER } from "./world/Environment.ts";
import { createEnvironment } from "./world/Environment.ts";

function boot(container: HTMLElement) {
  const layout = new GridLayout({
    rows: GRID_CONFIG.rows,
    cols: GRID_CONFIG.cols,
    tileSize: GRID_CONFIG.tileSize,
    surfaceY: GRID_CONFIG.bedHeight + GRID_CONFIG.tileHeight,
  });
  // Tile records (row, column, world position) and which plant stands on each.
  const model = new GridModel<PlacedPlant>(layout);
  const registry = createPlantRegistry();

  const game = new Game(container);

  const environment = createEnvironment(layout);
  game.layers.environment.add(environment.root);
  environment.systems.forEach((system) => game.addSystem(system));
  game.lighting.coverArea(environment.shadowArea);

  const view = game.addSystem(new GridView(layout, { onShadowsDirty: () => game.requestShadowUpdate() }));
  game.layers.field.add(view.root);
  const markers = game.addSystem(new TileMarkers(layout, view));
  const ripple = game.addSystem(new TileRipple(layout));
  game.layers.overlay.add(markers.root, ripple.root);

  const interaction = new GridInteraction({
    layout,
    model,
    view,
    markers,
    ripple,
    events: game.events,
    element: game.renderer.domElement,
    camera: game.rig.camera,
  });
  // Plants: soil effect, the plant system, and the planting flow.
  const soil = game.addSystem(new SoilBurst());
  game.layers.effects.add(soil.root);
  const plants = game.addSystem(
    new PlantSystem({
      layout,
      grid: model,
      registry,
      layer: game.layers.defenders,
      events: game.events,
      lanes: environment.lanes,
      burst: (at) => soil.burst(at),
      requestShadowUpdate: () => game.requestShadowUpdate(),
    }),
  );
  // Bloom Energy: the bank, and the shop that sells seeds (charged only once planted).
  const bank = new BloomBank(game.events, ECONOMY_CONFIG.startingEnergy);
  const shop = game.addSystem(new SeedShop({ bank, plants, registry, events: game.events }));
  const placement = game.addSystem(
    new PlantPlacement({
      plants,
      registry,
      interaction,
      view,
      markers,
      events: game.events,
      layout,
      layer: game.layers.overlay,
      shop,
    }),
  );

  // Enemies: rise at the right end of each lane and shamble left to the house.
  const enemyRegistry = createEnemyRegistry();
  const bounds = layout.bounds;
  /** Ground height along a lane: the raised lawn, with a short step at each curb. */
  const groundHeight = (x: number) => {
    if (x >= bounds.minX && x <= bounds.maxX) return layout.surfaceY;
    if (x > bounds.maxX) return layout.surfaceY * (1 - smoothstep(bounds.maxX, bounds.maxX + CURB_OUTER, x));
    return layout.surfaceY * smoothstep(bounds.minX - CURB_OUTER, bounds.minX, x);
  };
  // Combat: particles and sounds, seeds in flight, and the rules of the fight.
  const effects = new CombatEffects();
  game.layers.effects.add(effects.root);
  const audio = new AudioEngine();
  const MUTE_KEY = "sprout-siege:muted";
  try {
    audio.setMuted(window.localStorage.getItem(MUTE_KEY) === "1");
  } catch {
    /* storage unavailable: sound stays on */
  }
  const spawnX = bounds.maxX + 2.2;
  const enemies = new EnemySystem({
    registry: enemyRegistry,
    layer: game.layers.enemies,
    events: game.events,
    lanes: environment.lanes.map((l) => ({ row: l.row, z: l.z })),
    spawnX,
    exitX: bounds.minX - 1,
    groundHeight,
    burst: (at) => soil.burst(at, 16, 0.85),
    onDefeatLanded: (at) => {
      effects.dustPoof(at, at.y + 0.02, 1.1);
      game.requestShadowUpdate();
    },
    requestShadowUpdate: () => game.requestShadowUpdate(),
  });
  const laneZ = (row: number) => environment.lanes.find((l) => l.row === row)?.z ?? layout.laneZ(row);
  let combat: CombatSystem | null = null;
  const projectiles = new ProjectileSystem({
    layer: game.layers.projectiles,
    // Seeds that miss fly on past the lawn and are cleared well before the fence.
    exitX: spawnX + 1.2,
    groundHeight,
    resolveHit: (p, from, to) => combat?.resolveHit(p, from, to) ?? false,
    trail: (at) => effects.trail(at),
  });
  combat = new CombatSystem({
    plants,
    enemies,
    projectiles,
    events: game.events,
    rangeMaxX: spawnX + 0.5,
    laneZ,
    groundHeight,
    effects,
    audio,
  });
  // Order matters: combat decides who stops and who fires, then enemies move,
  // then seeds fly and hit, then particles update.
  game.addSystem(combat);
  game.addSystem(enemies);
  game.addSystem(projectiles);
  game.addSystem(effects);

  // Bloom buds drift down over the lawn; tapping one flies it to the counter.
  const counter = new EnergyCounter(game.events, bank.balance);
  const canvas = game.renderer.domElement;
  const buds = game.addSystem(
    new BloomBuds({
      layer: game.layers.effects,
      bank,
      events: game.events,
      area: { minX: bounds.minX, maxX: bounds.maxX, minZ: bounds.minZ, maxZ: bounds.maxZ },
      groundHeight,
      camera: game.rig.camera,
      counterTarget: () => {
        const icon = counter.iconRect();
        if (!icon) return null;
        const target = worldBehindScreenRect(game.rig.camera, canvas.getBoundingClientRect(), icon, 7);
        // Arrive a little smaller than the icon, so it disappears into it.
        return target && { position: target.position, size: target.size * 0.7 };
      },
      audio,
    }),
  );
  interaction.setPressInterceptor((raycaster) => buds.collectAlong(raycaster.ray));
  // Keyboard: Enter on a tile collects a bud hovering over it first.
  interaction.beforeTap = (cell, source) => {
    if (source !== "keyboard" || !cell) return false;
    const c = layout.cellCenter(cell);
    return buds.collectNear(c.x, c.z, layout.tileSize * 0.8);
  };
  game.addSystem(counter);

  const hud = new Hud(container, game.events, {
    describeTile: (tile) => plants.at(tile)?.species.name ?? null,
    speciesName: (id) => registry.get(id)?.name ?? id,
    canPlant: (id, tile) => plants.check(id, tile) === null,
    sound: {
      muted: () => audio.muted,
      setMuted: (muted) => {
        audio.setMuted(muted);
        if (!muted) audio.unlock();
        try {
          window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
        } catch {
          /* not persisted */
        }
      },
    },
  });
  const tray = new SeedTray(registry.list(), (id) => placement.toggle(id), game.events);
  const seedBank = document.createElement("div");
  seedBank.className = "seed-bank";
  seedBank.append(counter.root, tray.root);
  hud.mount(seedBank);
  // Cards follow the shop: price affordability and regrowing.
  const syncCards = () => tray.sync((id) => shop.status(id));
  syncCards();
  game.addSystem({ update: syncCards });
  // TEMPORARY: zombie spawn buttons for testing until enemy waves exist.
  const devPanel = new DevSpawnPanel({
    onSpawn: () => enemies.spawn("wanderer"),
    onSpawnAll: () => enemies.spawnEveryLane("wanderer"),
    events: game.events,
  });
  hud.mount(devPanel.root);
  game.events.on("plant:placed", ({ speciesId, tile }) => {
    tray.celebrate(speciesId);
    audio.play("plant", { pan: Math.max(-0.6, Math.min(0.6, tile.center.x / 12)) });
  });
  game.events.on("seed:refused", () => audio.play("denied"));

  // Keep every tile clear of the HUD panels and of notches / home indicators.
  game.setInsetProvider(() => {
    const safe = readSafeArea();
    const ui = hud.reservedSpace();
    return {
      top: Math.max(ui.top, safe.top) + 8,
      bottom: Math.max(ui.bottom, safe.bottom) + 8,
      left: safe.left + 14,
      right: safe.right + 14,
      // Side panels may cover scenery, never the lawn.
      coreLeft: Math.max(ui.left, safe.left) + 10,
      coreRight: Math.max(ui.right, safe.right) + 10,
    };
  });
  game.rig.setFocus(environment.focusPoints, environment.coreFocusPoints);
  game.resize();
  document.fonts?.ready.then(() => game.resize()).catch(() => undefined);

  // Respect the system "reduce motion" setting: the garden holds still.
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const applyMotionPreference = () => {
    const still = motionQuery.matches;
    environment.wind.enabled = !still;
    environment.butterflies.enabled = !still;
    environment.smoke.enabled = !still;
    markers.animate = !still;
    plants.motion = still ? 0 : 1;
    enemies.motion = still ? 0 : 1;
    buds.motion = still ? 0 : 1;
  };
  applyMotionPreference();
  motionQuery.addEventListener("change", applyMotionPreference);

  game.start();

  // Seed card portraits are rendered once the garden is on screen.
  window.setTimeout(() => {
    for (const species of registry.list()) {
      try {
        tray.setPortrait(species.id, renderPortrait(species, { size: 256 }));
      } catch (error) {
        console.warn(`Could not render the ${species.name} portrait`, error);
      }
    }
  }, 60);

  const checkClearance = () => checkFieldClearance(game.rig.camera, layout, environment.obstacles);
  if (import.meta.env.DEV) {
    const report = checkClearance();
    if (report.blocked.length > 0) console.warn("Decorations cover tiles:", report.blocked);
  }

  // Handy for poking at the scene from the browser console (and for tests).
  const handle = {
    game,
    layout,
    model,
    view,
    markers,
    interaction,
    hud,
    environment,
    registry,
    plants,
    placement,
    tray,
    enemies,
    enemyRegistry,
    devPanel,
    combat,
    projectiles,
    effects,
    audio,
    bank,
    shop,
    buds,
    counter,
    checkClearance,
    /** Renders a species portrait at any size/angle (handy for art review). */
    portrait: (id: string, size = 512, orbit = 0) => renderPortrait(registry.require(id), { size, orbit }),
    /** Renders an enemy close-up mid-stride (gait in radians) for art review. */
    enemyPortrait: (id: string, size = 512, orbit = 0, gait = 0.6) => {
      const species = enemyRegistry.require(id);
      const model = species.createModel();
      model.settle(gait);
      try {
        return renderObjectPortrait(model.root, species.portrait, { size, orbit });
      } finally {
        model.dispose();
      }
    },
  };
  (window as unknown as { sproutSiege: typeof handle }).sproutSiege = handle;
  return handle;
}

const container = document.getElementById("app");
if (!container) throw new Error("Missing #app container");
if (isWebGLAvailable()) {
  boot(container);
} else {
  container.innerHTML = `<div class="fallback">This garden needs WebGL. Try a recent version of Chrome, Edge, Firefox or Safari.</div>`;
}
