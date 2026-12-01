import { EntityComponentTypes, EquipmentSlot, system, world } from "@minecraft/server";
import { FULL_CHARGE, getCharge } from "../core/charge.js";
import { remaining } from "../core/cooldowns.js";
import { forgetNotice, noticeActive } from "../core/notice.js";
import { getData } from "../core/playerData.js";
import { STAGE_NUMERALS } from "../elements/catalog.js";
import { getElement, isArtItem } from "../elements/registry.js";
/**
 * Compact, glanceable cooldown bar shown above the hotbar while an art is held
 * (or briefly after casting). Together with the native radial cooldown sweep on
 * each art's hotbar icon this keeps the interface readable on small screens.
 */
const showUntil = new Map();
export function bumpHud(player, ticks = 60) {
    showUntil.set(player.id, system.currentTick + ticks);
}
function heldItemId(player) {
    try {
        return player.getComponent(EntityComponentTypes.Equippable)?.getEquipment(EquipmentSlot.Mainhand)?.typeId;
    }
    catch {
        return undefined;
    }
}
function secs(ticks) {
    const s = ticks / 20;
    return s >= 10 ? `${Math.ceil(s)}s` : `${s.toFixed(1)}s`;
}
export function hudLine(player) {
    const data = getData(player);
    const mod = getElement(data.active);
    if (!mod)
        return undefined;
    const owned = data.owned[mod.info.id];
    if (!owned)
        return undefined;
    const parts = [`${mod.info.color}§l${mod.info.name.toUpperCase()}§r §7${STAGE_NUMERALS[owned.stage - 1]}`];
    for (const ab of mod.abilities) {
        const cd = remaining(player, ab.id);
        if (ab.ultimate) {
            const charge = getCharge(player, mod.info.id);
            if (cd > 0)
                parts.push(`§6★ §7${secs(cd)}`);
            else if (charge >= FULL_CHARGE)
                parts.push(`§6★ §e§lREADY`);
            else
                parts.push(`§6★ §e${Math.floor(charge)}%`);
        }
        else {
            parts.push(cd > 0 ? `§8${ab.slot}§7 ${secs(cd)}` : `§a${ab.slot}§r`);
        }
    }
    return parts.join(" §8|§r ");
}
export function startHud() {
    system.runInterval(() => {
        const now = system.currentTick;
        for (const player of world.getAllPlayers()) {
            const data = getData(player);
            if (!data.settings.hud || !data.active)
                continue;
            if (noticeActive(player))
                continue;
            const held = heldItemId(player);
            if (!(held && isArtItem(held)) && (showUntil.get(player.id) ?? 0) < now)
                continue;
            const line = hudLine(player);
            if (line) {
                try {
                    player.onScreenDisplay.setActionBar(line);
                }
                catch {
                    /* player changing dimension */
                }
            }
        }
    }, 5);
    world.afterEvents.playerLeave.subscribe((ev) => {
        showUntil.delete(ev.playerId);
        forgetNotice(ev.playerId);
    });
}
