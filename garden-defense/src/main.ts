import "./style.css";
import { GRID_CONFIG } from "./config.ts";
import { Game } from "./core/Game.ts";
import { checkFieldClearance } from "./debug/fieldClearance.ts";
import { GridInteraction } from "./grid/GridInteraction.ts";
import { GridLayout } from "./grid/GridLayout.ts";
import { GridModel } from "./grid/GridModel.ts";
import { GridView } from "./grid/GridView.ts";
import { TileMarkers } from "./grid/TileMarkers.ts";
import { TileRipple } from "./grid/TileRipple.ts";
import { isWebGLAvailable } from "./render/createRenderer.ts";
import { Hud } from "./ui/Hud.ts";
import { readSafeArea } from "./ui/safeArea.ts";
import { createEnvironment } from "./world/Environment.ts";

function boot(container: HTMLElement) {
  const layout = new GridLayout({
    rows: GRID_CONFIG.rows,
    cols: GRID_CONFIG.cols,
    tileSize: GRID_CONFIG.tileSize,
    surfaceY: GRID_CONFIG.bedHeight + GRID_CONFIG.tileHeight,
  });
  // Tile records (row, column, world position) and occupancy for future plants.
  const model = new GridModel(layout);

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
  const hud = new Hud(container, game.events);

  // Keep every tile clear of the HUD panels and of notches / home indicators.
  game.setInsetProvider(() => {
    const safe = readSafeArea();
    const ui = hud.reservedSpace();
    return {
      top: Math.max(ui.top, safe.top) + 8,
      bottom: Math.max(ui.bottom, safe.bottom) + 8,
      left: safe.left + 14,
      right: safe.right + 14,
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
  };
  applyMotionPreference();
  motionQuery.addEventListener("change", applyMotionPreference);

  game.start();

  const checkClearance = () => checkFieldClearance(game.rig.camera, layout, environment.obstacles);
  if (import.meta.env.DEV) {
    const report = checkClearance();
    if (report.blocked.length > 0) console.warn("Decorations cover tiles:", report.blocked);
  }

  // Handy for poking at the scene from the browser console (and for tests).
  const handle = { game, layout, model, view, markers, interaction, hud, environment, checkClearance };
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
