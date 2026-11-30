import "./style.css";
import { GRID_CONFIG } from "./config.ts";
import { Game } from "./core/Game.ts";
import { GridInteraction } from "./grid/GridInteraction.ts";
import { GridLayout } from "./grid/GridLayout.ts";
import { GridModel } from "./grid/GridModel.ts";
import { GridView } from "./grid/GridView.ts";
import { TileMarkers } from "./grid/TileMarkers.ts";
import { isWebGLAvailable } from "./render/createRenderer.ts";
import { Hud } from "./ui/Hud.ts";
import { createEnvironment } from "./world/Environment.ts";

function boot(container: HTMLElement) {
  const layout = new GridLayout({
    rows: GRID_CONFIG.rows,
    cols: GRID_CONFIG.cols,
    tileSize: GRID_CONFIG.tileSize,
    surfaceY: GRID_CONFIG.bedHeight + GRID_CONFIG.tileHeight,
  });
  // Occupancy store for future plants; nothing is placed yet.
  const model = new GridModel(layout);

  const game = new Game(container);

  const environment = createEnvironment(layout);
  game.layers.environment.add(environment.root);
  game.addSystem(environment.motion);
  game.lighting.coverArea(environment.shadowArea);

  const view = game.addSystem(new GridView(layout));
  game.layers.field.add(view.root);
  const markers = game.addSystem(new TileMarkers(layout, view));
  game.layers.overlay.add(markers.root);

  const interaction = new GridInteraction({
    layout,
    view,
    markers,
    events: game.events,
    element: game.renderer.domElement,
    camera: game.rig.camera,
  });
  const hud = new Hud(container, game.events);

  // Respect the system "reduce motion" setting: keep scenery and markers still.
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const applyMotionPreference = () => {
    environment.motion.enabled = !motionQuery.matches;
    markers.animate = !motionQuery.matches;
  };
  applyMotionPreference();
  motionQuery.addEventListener("change", applyMotionPreference);

  game.rig.setFocus(environment.focusPoints, environment.coreFocusPoints);
  game.start();

  // Handy for poking at the scene from the browser console.
  const handle = { game, layout, model, view, markers, interaction, hud, environment };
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
