import { system, world } from "@minecraft/server";
import { playerSound, S, title } from "../core/fx.js";
import { getData, touch } from "../core/playerData.js";
import { giveCodex } from "./arts.js";
/** First join: hand out the Elemental Codex and point the player at it. */
export function startOnboarding() {
    world.afterEvents.playerSpawn.subscribe((ev) => {
        if (!ev.initialSpawn)
            return;
        const player = ev.player;
        system.runTimeout(() => {
            if (!player.isValid)
                return;
            const data = getData(player);
            if (!data.codexGiven) {
                giveCodex(player);
                data.codexGiven = true;
                touch(player, true);
                title(player, "§6§lElemental Arts", "§7Use the Elemental Codex to awaken your element", 60);
                playerSound(player, S.uiUnlock, 0.8);
                player.sendMessage("§6[Elemental Arts]§r You received the §6Elemental Codex§r. Use it to choose your free starter element. " +
                    "§7(Lost it? Craft Book + Cobblestone, or type /elemarts:codex)");
            }
            else if (!data.starter) {
                player.sendMessage("§6[Elemental Arts]§7 Your element is still waiting. Use the §6Elemental Codex§7 to awaken it.");
            }
        }, 60);
    });
}
