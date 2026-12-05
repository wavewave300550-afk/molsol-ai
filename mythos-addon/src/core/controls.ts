import { ButtonState, EntityComponentTypes, InputButton, Player, world } from "@minecraft/server";
import { ITEM } from "../generated/constants.js";
import { Actions } from "./actions.js";
import { Codex } from "./codex.js";
import { heldItem } from "./hud.js";
import { T, join } from "./lang.js";
import { data } from "./store.js";

function riding(p: Player): boolean {
  try {
    return !!p.getComponent(EntityComponentTypes.Riding)?.entityRidingOn;
  } catch {
    return false;
  }
}

/**
 * Inputs, all touch-friendly:
 *  - Jade Seal: use to summon / dismiss; use while sneaking to open the Codex.
 *  - Ruyi Scepter: use to unleash the selected ability (during flight: land).
 *  - Crouch: each distinct press selects the next ability (configurable).
 *  - Interact with your dragon ("Commune" button on touch): open the Codex, or unleash the
 *    selected ability while holding the scepter.
 */
export function registerControls(act: Actions, codex: Codex): void {
  const useItem = (p: Player, id: string | undefined) => {
    if (id === ITEM.seal) {
      if (!act.debounce(p)) return;
      if (p.isSneaking) codex.open(p);
      else act.toggleSummon(p);
    } else if (id === ITEM.scepter) {
      if (!act.debounce(p)) return;
      act.useAbility(p);
    }
  };

  world.afterEvents.itemUse.subscribe((ev) => useItem(ev.source, ev.itemStack.typeId));

  world.afterEvents.playerInteractWithBlock.subscribe((ev) => {
    if (!ev.isFirstEvent) return;
    useItem(ev.player, ev.beforeItemStack?.typeId);
  });

  world.afterEvents.playerInteractWithEntity.subscribe((ev) => {
    const p = ev.player;
    const target = ev.target;
    if (!target.typeId.startsWith("mythos:")) return;
    const c = act.m.get(p);
    if (!c || !c.entity || c.entity.id !== target.id) {
      if (act.debounce(p)) act.hud.toast(p, join("§7", T("msg.not_yours")), 40);
      return;
    }
    if (!act.debounce(p)) return;
    if (ev.beforeItemStack?.typeId === ITEM.scepter) act.useAbility(p);
    else codex.open(p);
  });

  world.afterEvents.playerButtonInput.subscribe(
    (ev) => {
      const p = ev.player;
      const c = act.m.get(p);
      // the crouch that dismounts may arrive after the dismount itself: ignore it too
      if (!c || riding(p) || c.t - c.riddenAt < 10) return;
      const mode = data(p).cycle;
      if (mode === 2) return;
      const held = heldItem(p);
      if (held === ITEM.seal) return;
      if (mode === 1 && held !== ITEM.scepter) return;
      act.cycle(p, 1);
    },
    { buttons: [InputButton.Sneak], state: ButtonState.Pressed },
  );
}
