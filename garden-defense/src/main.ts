import "./style.css";
import "./ui/screens.css";
import { AudioEngine } from "./audio/AudioEngine.ts";
import { GameAudio } from "./audio/GameAudio.ts";
import { Ambience } from "./audio/music/Ambience.ts";
import { MusicPlayer } from "./audio/music/MusicPlayer.ts";
import { GRID_CONFIG } from "./config.ts";
import type { SessionState } from "./core/events.ts";
import { Game } from "./core/Game.ts";
import { checkFieldClearance } from "./debug/fieldClearance.ts";
import { createEnemyRegistry } from "./enemies/index.ts";
import { createBattlefield } from "./game/createBattlefield.ts";
import { LevelSession } from "./game/LevelSession.ts";
import { GridInteraction } from "./grid/GridInteraction.ts";
import { GridLayout } from "./grid/GridLayout.ts";
import { GridModel } from "./grid/GridModel.ts";
import { GridView } from "./grid/GridView.ts";
import { TileMarkers } from "./grid/TileMarkers.ts";
import { TileRipple } from "./grid/TileRipple.ts";
import { LEVELS } from "./levels/levels.ts";
import { ProgressStore } from "./levels/ProgressStore.ts";
import { levelRoster, STARTER_PLANTS } from "./levels/unlocks.ts";
import { createPlantRegistry } from "./plants/index.ts";
import { PlantPlacement } from "./plants/PlantPlacement.ts";
import type { PlacedPlant } from "./plants/PlantSystem.ts";
import { renderPortrait } from "./plants/portrait.ts";
import { isWebGLAvailable } from "./render/createRenderer.ts";
import { CameraShake } from "./render/CameraShake.ts";
import { renderObjectPortrait } from "./render/portrait.ts";
import { ShovelCursor } from "./tools/ShovelCursor.ts";
import { worldBehindScreenRect } from "./render/screenTarget.ts";
import { Banner } from "./ui/Banner.ts";
import { DebugPanel } from "./ui/DebugPanel.ts";
import { EnergyCounter } from "./ui/EnergyCounter.ts";
import { Hud } from "./ui/Hud.ts";
import { LevelAnnouncer } from "./ui/LevelAnnouncer.ts";
import { LevelSelect } from "./ui/LevelSelect.ts";
import { PauseMenu } from "./ui/PauseMenu.ts";
import { ResultScreen } from "./ui/ResultScreen.ts";
import { readSafeArea } from "./ui/safeArea.ts";
import { SeedTray } from "./ui/SeedTray.ts";
import { AudioSettings } from "./ui/AudioSettings.ts";
import { SettingsScreen } from "./ui/SettingsScreen.ts";
import { WaveMeter } from "./ui/WaveMeter.ts";
import { CURB_OUTER, createEnvironment } from "./world/Environment.ts";

/** Local storage if the browser lets us use it (private modes may not). */
/** How a new kind of zombie is introduced the first time it shows up. */
const ZOMBIE_INTROS: Record<string, string> = {
  diva: "Tougher than a Wanderer, and furious once her wig flies off!",
  acrobat: "He leaps right over the first plant in his way!",
};

function safeStorage(): Storage | null {
  try {
    const storage = window.localStorage;
    storage.setItem("sprout-siege:probe", "1");
    storage.removeItem("sprout-siege:probe");
    return storage;
  } catch {
    return null;
  }
}

/**
 * Tracks whether the player is using the keyboard or a pointer, so focus
 * rings show for keyboard players only (screens focus their main button).
 */
function trackInputModality(): void {
  const root = document.documentElement;
  root.dataset.input = "pointer";
  window.addEventListener("pointerdown", () => (root.dataset.input = "pointer"), { capture: true, passive: true });
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Tab" || e.key.startsWith("Arrow") || e.key === "Enter" || e.key === " ") root.dataset.input = "keyboard";
    },
    { capture: true, passive: true },
  );
}

function boot(container: HTMLElement) {
  trackInputModality();
  // Debug mode (testing tools on screen): add ?debug to the address.
  const debug = new URLSearchParams(window.location.search).has("debug") || /(^|[#&])debug\b/.test(window.location.hash);
  const storage = safeStorage();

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

  const audio = new AudioEngine();
  // Music and effects volumes and the mute switch, remembered between visits.
  const sound = new AudioSettings(audio, storage, {
    legacyMuteKey: "sprout-siege:muted",
    tick: (level) => audio.playNamed("uiSlider", { pitch: 0.6 + level, volume: 0.8, steady: true }),
    sample: () => audio.play("collect", { volume: 0.8 }),
    toggled: (muted) => {
      if (!muted) audio.playNamed("uiToggle");
    },
  });
  const canvas = game.renderer.domElement;

  // The battle: plants, zombies, combat, Bloom Energy and the waves, in one
  // bundle that pauses as one (see createBattlefield).
  let placement: PlantPlacement | null = null;
  let counter: EnergyCounter | null = null;
  const enemyRegistry = createEnemyRegistry();
  const field = createBattlefield({
    layout,
    grid: model,
    registry,
    enemyRegistry,
    lanes: environment.lanes,
    events: game.events,
    layers: {
      defenders: game.layers.defenders,
      enemies: game.layers.enemies,
      projectiles: game.layers.projectiles,
      effects: game.layers.effects,
    },
    curb: CURB_OUTER,
    camera: game.rig.camera,
    audio,
    requestShadowUpdate: () => game.requestShadowUpdate(),
    // Collected buds fly into the energy counter's icon.
    counterTarget: () => {
      const icon = counter?.iconRect();
      if (!icon) return null;
      const target = worldBehindScreenRect(game.rig.camera, canvas.getBoundingClientRect(), icon, 7);
      // Arrive a little smaller than the icon, so it disappears into it.
      return target && { position: target.position, size: target.size * 0.7 };
    },
    input: (enabled) => {
      interaction.enabled = enabled;
      if (placement) placement.enabled = enabled;
    },
  });
  game.addSystem(field.group);
  const { plants, enemies, bank, shop, buds, director } = field;

  // A Burst Balsam going off jolts the camera (gently; never with reduced motion).
  const shake = game.addSystem(new CameraShake(game.rig.camera));
  field.bursts.onBurst = () => shake.kick(0.55);

  // The spade that hovers over the plant the shovel would dig up.
  const shovelCursor = game.addSystem(new ShovelCursor(layout.tileSize * 0.72));
  game.layers.overlay.add(shovelCursor.root);

  const seeds = game.addSystem(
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
      shovel: shovelCursor,
    }),
  );
  placement = seeds;
  interaction.setPressInterceptor((raycaster) => buds.collectAlong(raycaster.ray));
  // Keyboard: Enter on a tile collects a bud hovering over it first.
  interaction.beforeTap = (cell, source) => {
    if (source !== "keyboard" || !cell) return false;
    const c = layout.cellCenter(cell);
    return buds.collectNear(c.x, c.z, layout.tileSize * 0.8);
  };
  const energyCounter = game.addSystem(new EnergyCounter(game.events, bank.balance));
  counter = energyCounter;

  // The game flow: level select → playing ⇄ paused → won / lost.
  const progress = new ProgressStore(
    LEVELS.map((l) => l.id),
    storage,
  );
  const session = game.addSystem(new LevelSession({ levels: LEVELS, field, director, progress, events: game.events }));

  // The sound director: zombie voices and footsteps, the new plants' sounds, the music and the garden ambience.
  const gameAudio = new GameAudio({
    sound: audio,
    events: game.events,
    enemies: () => enemies.enemies,
    isActive: (e) => enemies.isActive(e),
    scene: () => session.level?.scene ?? null,
    // Both are synthesised live and keep their own clock, so they carry on while paused (muffled).
    createMusic: (buses) => new MusicPlayer(buses.context, buses.music),
    createAmbience: (buses) => new Ambience(buses.context, buses.ambience),
  });
  // It lives in the battle's group, so zombies fall silent while the game is paused.
  field.group.add(gameAudio);

  const hud = new Hud(container, game.events, {
    describeTile: (tile) => plants.at(tile)?.species.name ?? null,
    speciesName: (id) => registry.get(id)?.name ?? id,
    canPlant: (id, tile) => plants.check(id, tile) === null,
    sound,
  });
  const tray = new SeedTray(registry.list(), (id) => seeds.toggle(id), game.events, { onShovel: () => seeds.toggleShovel() });
  // Rendered plant portraits (seed cards, the victory screen, level cards).
  const portraits = new Map<string, string>();
  const plantInfo = (id: string) => {
    const species = registry.get(id);
    return species ? { name: species.name, blurb: species.blurb, portrait: portraits.get(id) ?? null } : null;
  };
  // The seeds the player has earned so far; a plant met for the first time wears a "New!" ribbon.
  const freshPlants = (roster: readonly string[]) => roster.filter((id) => !STARTER_PLANTS.includes(id) && !progress.hasSeen(id));
  const refreshRoster = () => {
    const roster = levelRoster(registry.list(), LEVELS, progress, session.level).map((s) => s.id);
    tray.setRoster(roster, new Set(freshPlants(roster)));
    seeds.setRoster(roster);
    return roster;
  };
  const seedBank = document.createElement("div");
  seedBank.className = "seed-bank";
  seedBank.append(energyCounter.root, tray.root);
  hud.mount(seedBank);
  // Cards follow the shop: price affordability and regrowing.
  const syncCards = () => tray.sync((id) => shop.status(id));
  syncCards();
  game.addSystem({ update: syncCards });
  const waveMeter = game.addSystem(new WaveMeter({ director, session }, game.events, () => session.pause()));
  hud.mount(waveMeter.root);

  // Each plant goes in with its own little voice: deeper for the cactus, brighter for the balsam.
  const plantPitch: Record<string, number> = { "thorn-bastion": 0.78, "burst-balsam": 1.14, "sticky-dew": 1.06, "seed-blaster": 0.96 };
  game.events.on("plant:placed", ({ speciesId, tile }) => {
    tray.celebrate(speciesId);
    audio.play("plant", { pan: Math.max(-0.6, Math.min(0.6, tile.center.x / 12)), pitch: plantPitch[speciesId] ?? 1 });
  });
  game.events.on("seed:refused", () => audio.play("denied"));
  game.events.on("seed:armed", ({ speciesId }) => {
    if (!speciesId) return;
    progress.markSeen(speciesId);
    tray.markSeen(speciesId);
  });

  // Announcements over the garden, then the menu screens above everything.
  const banner = new Banner(container);
  game.addSystem(
    new LevelAnnouncer({
      events: game.events,
      banner,
      levels: LEVELS,
      session,
      prepLeft: () => director.prepLeft,
      audio,
      tip: (text, ms) => hud.tip(text, ms),
      // The music's own victory and defeat pieces take over from the short fanfares when it can be heard.
      fanfare: () => !gameAudio.musicPlayer || audio.musicVolume < 0.05,
      // A new kind of zombie gets a proper introduction the first time it turns up.
      newcomer: (speciesId) => {
        const key = `zombie:${speciesId}`;
        const species = enemyRegistry.get(speciesId);
        if (speciesId === "wanderer" || !species || progress.hasSeen(key)) return null;
        progress.markSeen(key);
        return { name: species.name, line: ZOMBIE_INTROS[speciesId] ?? species.blurb };
      },
      // A plant just earned gets introduced before the level's own tips.
      leadTips: () =>
        freshPlants(seeds.available).map((id) => {
          const species = registry.require(id);
          return `New plant: ${species.name}! ${species.blurb}`;
        }),
    }),
  );
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const tap = () => audio.play("uiTap");
  const levelSelect = new LevelSelect(container, {
    levels: LEVELS,
    progress,
    onPlay: (id) => session.start(id),
    sound,
    tap,
    deny: () => audio.play("denied"),
    onSettings: () => settingsScreen.open(),
    plantInfo,
  });
  const settingsScreen = new SettingsScreen(container, {
    sound,
    tap,
    opened: () => audio.playNamed("uiOpen"),
    closed: () => audio.playNamed("uiClose"),
  });
  const pauseMenu = new PauseMenu(container, {
    onResume: () => session.resume(),
    onRestart: () => session.restart(),
    onMenu: () => session.toMenu(),
    sound,
    tap,
  });
  const results = new ResultScreen(container, {
    onNext: () => session.next(),
    onReplay: () => session.restart(),
    onMenu: () => session.toMenu(),
    tap,
    flower: (i) => audio.play("star", { pitch: 1 + i * 0.12 }),
    calm: () => motionQuery.matches,
    plantInfo,
    reward: () => audio.playNamed("unlock"),
  });

  const showScreens = (state: SessionState) => {
    // CSS uses this to tuck the battle HUD away on the menu and dim it behind screens.
    container.dataset.session = state;
    if (state === "menu") {
      settingsScreen.close();
      pauseMenu.close();
      results.close();
      hud.clear();
      levelSelect.open();
    } else if (state === "playing") {
      if (pauseMenu.isOpen) audio.playNamed("uiClose");
      settingsScreen.close();
      levelSelect.close();
      pauseMenu.close();
      results.close();
      canvas.focus({ preventScroll: true });
    } else if (state === "paused") {
      pauseMenu.open(session.level);
      audio.playNamed("uiOpen");
    }
    // Won and lost screens open with their results (below).
  };
  game.events.on("session:state", ({ state }) => showScreens(state));
  game.events.on("level:started", () => hud.clear());
  // Each level starts with exactly the seeds the player has earned (before the announcer reads them).
  game.events.on("session:state", ({ state }) => {
    if (state === "playing") refreshRoster();
  });
  game.events.on("level:won", (result) => {
    const level = session.level;
    if (level) results.showWin(level, result, session.nextLevel, progress.completedCount === LEVELS.length);
  });
  game.events.on("level:lost", ({ defeated }) => {
    const level = session.level;
    if (level) results.showLoss(level, defeated);
  });

  // P or Esc pauses and resumes (Esc first puts back a seed in hand or clears a selection).
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    if (e.code !== "KeyP" && e.code !== "Escape") return;
    if (session.state !== "playing" && session.state !== "paused") return;
    e.preventDefault();
    session.togglePause();
  });
  // Leaving the page (switching apps, locking the phone) pauses the game.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) session.pause();
  });
  window.addEventListener("pagehide", () => session.pause());

  let debugPanel: DebugPanel | null = null;
  if (debug) {
    const playing = () => session.state === "playing";
    debugPanel = game.addSystem(
      new DebugPanel({
        spawn: () => playing() && enemies.spawn("wanderer"),
        spawnAll: () => playing() && enemies.spawnEveryLane("wanderer"),
        spawnDiva: () => playing() && enemyRegistry.get("diva") && enemies.spawn("diva"),
        spawnAcrobat: () => playing() && enemyRegistry.get("acrobat") && enemies.spawn("acrobat"),
        energy: () => playing() && bank.earn(100, "grant"),
        skip: () => director.hurry(),
        win: () => session.forceWin(),
        lose: () => session.forceLose(),
        unlockAll: () => {
          progress.unlockAll();
          if (session.state === "menu") levelSelect.open();
        },
        status: () => `${director.state} · wave ${director.wave}/${director.waves} · ${field.activeEnemies()} out`,
      }),
    );
    hud.mount(debugPanel.root);
    container.dataset.debug = "true";
  }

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
  const applyMotionPreference = () => {
    const still = motionQuery.matches;
    environment.wind.enabled = !still;
    environment.butterflies.enabled = !still;
    environment.smoke.enabled = !still;
    markers.animate = !still;
    plants.motion = still ? 0 : 1;
    enemies.motion = still ? 0 : 1;
    buds.motion = still ? 0 : 1;
    shovelCursor.motion = still ? 0 : 1;
    shake.motion = still ? 0 : 1;
  };
  applyMotionPreference();
  motionQuery.addEventListener("change", applyMotionPreference);

  showScreens(session.state);
  game.start();

  refreshRoster();
  // Seed card portraits are rendered once the garden is on screen, one per frame so the page stays responsive.
  const portraitQueue = [...registry.list()];
  const renderNextPortrait = () => {
    const species = portraitQueue.shift();
    if (!species) {
      levelSelect.refreshArt();
      return;
    }
    try {
      const url = renderPortrait(species, { size: 256 });
      portraits.set(species.id, url);
      tray.setPortrait(species.id, url);
    } catch (error) {
      console.warn(`Could not render the ${species.name} portrait`, error);
    }
    requestAnimationFrame(renderNextPortrait);
  };
  window.setTimeout(renderNextPortrait, 60);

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
    field,
    plants,
    placement: seeds,
    shovelCursor,
    tray,
    refreshRoster,
    enemies,
    enemyRegistry,
    combat: field.combat,
    projectiles: field.projectiles,
    effects: field.effects,
    audio,
    sound,
    gameAudio,
    settingsScreen,
    bank,
    shop,
    buds,
    production: field.production,
    counter: energyCounter,
    director,
    session,
    progress,
    levels: LEVELS,
    waveMeter,
    banner,
    levelSelect,
    pauseMenu,
    results,
    debugPanel,
    checkClearance,
    /** Renders a species portrait at any size/angle (handy for art review). */
    portrait: (id: string, size = 512, orbit = 0) => renderPortrait(registry.require(id), { size, orbit }),
    /** Renders an enemy close-up mid-stride (gait in radians) for art review. */
    enemyPortrait: (id: string, size = 512, orbit = 0, gait = 0.6) => {
      const species = enemyRegistry.require(id);
      const enemyModel = species.createModel();
      enemyModel.settle(gait);
      try {
        return renderObjectPortrait(enemyModel.root, species.portrait, { size, orbit });
      } finally {
        enemyModel.dispose();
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
