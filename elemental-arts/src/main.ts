/**
 * Elemental Arts — entry point.
 *
 * Architecture
 *   core/      engine-level services: scheduler (coroutines), persistence,
 *              cooldowns, combat, ultimate charge, particles/sounds, effect
 *              entities, terrain queries, inventory economy.
 *   elements/  the 44-element catalog (ranks, costs, fusion recipes) plus one
 *              module per implemented element; each exposes four arts and an
 *              ultimate through the same AbilityDef interface.
 *   systems/   gameplay glue: casting input, progression, HUD, onboarding,
 *              art items, slash commands.
 *   ui/        the Elemental Codex forms.
 *
 * To add an element later: create elements/<name>/ with its AbilityDefs,
 * register it below, and add its art items/assets. Nothing else changes.
 */
import { startChargeSources } from "./core/charge.js";
import { log } from "./core/constants.js";
import { startFxSweeper } from "./core/fxEntities.js";
import { startPersistence } from "./core/playerData.js";
import { startScheduler } from "./core/scheduler.js";
import { earth } from "./elements/earth/index.js";
import { registerElement } from "./elements/registry.js";
import { water } from "./elements/water/index.js";
import { setCodexOpener, startCasting } from "./systems/casting.js";
import { registerCommands } from "./systems/commands.js";
import { startHud } from "./systems/hud.js";
import { startOnboarding } from "./systems/onboarding.js";
import { openCodex } from "./ui/codex.js";

registerElement(earth);
registerElement(water);

registerCommands(openCodex);
setCodexOpener(openCodex);
startScheduler();
startPersistence();
startFxSweeper();
startChargeSources();
startCasting();
startHud();
startOnboarding();

log("loaded — elements awakened: Earth, Water");
