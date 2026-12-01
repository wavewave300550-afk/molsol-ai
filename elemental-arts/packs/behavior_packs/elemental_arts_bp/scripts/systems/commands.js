import { CommandPermissionLevel, CustomCommandStatus, system } from "@minecraft/server";
import { getData } from "../core/playerData.js";
import { giveArts, giveCodex, hasCodex } from "./arts.js";
/**
 * Slash commands (no cheats required), handy on mobile:
 *   /elemarts:codex  open the Codex (and replace it if lost)
 *   /elemarts:arts   put your element's arts back on the hotbar
 */
export function registerCommands(openCodex) {
    system.beforeEvents.startup.subscribe((ev) => {
        const reg = ev.customCommandRegistry;
        reg.registerCommand({
            name: "elemarts:codex",
            description: "Open the Elemental Arts codex (gives a new one if you lost it).",
            permissionLevel: CommandPermissionLevel.Any,
            cheatsRequired: false,
        }, (origin) => {
            const p = origin.sourceEntity;
            if (!p || p.typeId !== "minecraft:player")
                return { status: CustomCommandStatus.Failure, message: "Only players can open the Codex." };
            const player = p;
            system.run(() => {
                if (!hasCodex(player))
                    giveCodex(player);
                openCodex(player);
            });
            return { status: CustomCommandStatus.Success };
        });
        reg.registerCommand({
            name: "elemarts:arts",
            description: "Return your element's arts to your hotbar.",
            permissionLevel: CommandPermissionLevel.Any,
            cheatsRequired: false,
        }, (origin) => {
            const p = origin.sourceEntity;
            if (!p || p.typeId !== "minecraft:player")
                return { status: CustomCommandStatus.Failure, message: "Players only." };
            const player = p;
            system.run(() => {
                if (!getData(player).active) {
                    player.sendMessage("§7Awaken an element in the Elemental Codex first.");
                    return;
                }
                const n = giveArts(player);
                player.sendMessage(`§aSummoned ${n} arts.`);
            });
            return { status: CustomCommandStatus.Success };
        });
    });
}
