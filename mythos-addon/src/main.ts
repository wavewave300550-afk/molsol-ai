import { Player, system, world } from "@minecraft/server";
import { TheLong } from "./companions/long.js";
import { Actions } from "./core/actions.js";
import { Codex } from "./core/codex.js";
import { registerCommands } from "./core/commands.js";
import { registerControls } from "./core/controls.js";
import { Hud } from "./core/hud.js";
import { Manager } from "./core/manager.js";

/*
 * Mythos Companions — summonable companions from myth, legend and nature.
 * Every companion registers a CompanionDef; the framework handles ownership, input,
 * HUD, cooldowns, cleanup and persistence. 001: The Long (龍).
 */

const manager = new Manager();
manager.register(TheLong);

const hud = new Hud(manager);
const actions = new Actions(manager, hud);
const codex = new Codex(actions);

registerCommands(actions, codex);
registerControls(actions, codex);

let booted = false;
function boot(): void {
  if (booted) return;
  booted = true;
  manager.sweepAll();
  for (const p of world.getAllPlayers()) actions.join(p);
}

world.afterEvents.worldLoad.subscribe(() => boot());
// after a /reload the world is already loaded
system.runTimeout(() => {
  try {
    if (world.getAllPlayers().length) boot();
  } catch {
    // world not ready yet; worldLoad will boot
  }
}, 20);

world.afterEvents.entityLoad.subscribe((ev) => manager.sweepEntity(ev.entity));

world.afterEvents.playerSpawn.subscribe((ev) => {
  if (ev.initialSpawn) {
    if (booted) actions.join(ev.player);
  } else {
    manager.get(ev.player)?.cine.clear();
  }
});

world.afterEvents.playerLeave.subscribe((ev) => {
  manager.onPlayerLeave(ev.playerId);
  hud.forget(ev.playerId);
});

world.afterEvents.playerDimensionChange.subscribe((ev) => manager.onDimensionChange(ev.player));

world.afterEvents.entityDie.subscribe(
  (ev) => {
    const p = ev.deadEntity;
    if (p instanceof Player) manager.get(p)?.interrupt();
  },
  { entityTypes: ["minecraft:player"] },
);

system.runInterval(() => manager.tick(), 1);
system.runInterval(() => hud.tick(), 4);
