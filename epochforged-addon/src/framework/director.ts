import { ButtonState, Entity, InputButton, Player, system, world } from "@minecraft/server";
import { Boss } from "./boss.js";
import { loadSettings, setReducedFx, settings } from "./fx.js";
import { summonRegistry } from "./summon.js";

type Factory = (e: Entity, fresh: boolean) => Boss;

const factories = new Map<string, Factory>();
export const bosses = new Map<string, Boss>();
const jumpListeners = new Set<(p: Player) => void>();
const DIMENSIONS = ["minecraft:overworld", "minecraft:nether", "minecraft:the_end"];

/** Registers a boss type; the director spawns, resumes, ticks and cleans up instances. */
export function registerBoss(typeId: string, factory: Factory): void {
  factories.set(typeId, factory);
}

export function onJumpPressed(fn: (p: Player) => void): () => void {
  jumpListeners.add(fn);
  return () => jumpListeners.delete(fn);
}

function adopt(e: Entity, fresh: boolean): void {
  if (!e.isValid || bosses.has(e.id)) return;
  const f = factories.get(e.typeId);
  if (!f) return;
  try {
    bosses.set(e.id, f(e, fresh));
  } catch (err) {
    console.warn(`[EPOCHFORGED] could not start ${e.typeId}: ${err}`);
  }
}

/** Machines left over from an unloaded fight have no owner any more: remove them. */
function sweepOrphan(e: Entity): void {
  if (!e.isValid || summonRegistry.has(e.id)) return;
  try {
    if (e.matches({ families: ["epf_summon"] })) e.remove();
  } catch {
    // ignore
  }
}

export function startDirector(): void {
  world.afterEvents.entitySpawn.subscribe(({ entity }) => {
    if (factories.has(entity.typeId)) adopt(entity, true);
  });
  world.afterEvents.entityLoad.subscribe(({ entity }) => {
    if (factories.has(entity.typeId)) adopt(entity, false);
    else if (entity.typeId.startsWith("epf:")) system.runTimeout(() => sweepOrphan(entity), 2);
  });
  world.afterEvents.entityRemove.subscribe(({ removedEntityId }) => {
    const b = bosses.get(removedEntityId);
    if (b) {
      b.destroy();
      bosses.delete(removedEntityId);
    }
  });
  world.beforeEvents.entityHurt.subscribe((ev) => {
    const id = ev.hurtEntity.id;
    const b = bosses.get(id);
    if (b) {
      b.beforeHurt(ev);
      return;
    }
    const s = summonRegistry.get(id);
    if (s) s.beforeHurt(ev);
  });
  world.afterEvents.entityHurt.subscribe((ev) => {
    const id = ev.hurtEntity.id;
    const b = bosses.get(id);
    if (b) {
      b.afterHurt(ev);
      return;
    }
    const s = summonRegistry.get(id);
    if (s) s.afterHurt(ev);
  });
  world.afterEvents.playerButtonInput.subscribe((ev) => {
    for (const fn of jumpListeners) fn(ev.player);
  }, { buttons: [InputButton.Jump], state: ButtonState.Pressed });

  system.afterEvents.scriptEventReceive.subscribe((ev) => {
    if (ev.id !== "epf:settings") return;
    const [key, value] = ev.message.trim().toLowerCase().split(/\s+/);
    if (key === "reduced_fx" && (value === "on" || value === "off")) {
      setReducedFx(value === "on");
    }
    const who = ev.sourceEntity;
    if (who && who.typeId === "minecraft:player") {
      (who as Player).sendMessage({ translate: settings.reducedFx ? "epf.settings.reduced_on" : "epf.settings.reduced_off" });
    }
  });

  system.runInterval(() => {
    const now = system.currentTick;
    for (const [id, b] of bosses) {
      try {
        b.tick(now);
      } catch (err) {
        console.warn(`[EPOCHFORGED] ${b.cfg.key} tick error: ${err}`);
      }
      if (b.gone) bosses.delete(id);
    }
  }, 1);

  // resume fights after /reload or a world restart
  system.run(() => {
    loadSettings();
    for (const dimId of DIMENSIONS) {
      let dim;
      try {
        dim = world.getDimension(dimId);
      } catch {
        continue;
      }
      for (const e of dim.getEntities({ families: ["epf_boss"] })) adopt(e, false);
      for (const e of dim.getEntities({ families: ["epf_summon"] })) sweepOrphan(e);
    }
  });
}
