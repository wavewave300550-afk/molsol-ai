import {
  CommandPermissionLevel,
  CustomCommandOrigin,
  CustomCommandParamType,
  CustomCommandResult,
  CustomCommandStatus,
  Player,
  system,
} from "@minecraft/server";
import { Actions } from "./actions.js";
import { Codex } from "./codex.js";
import { T } from "./lang.js";
import { data, save } from "./store.js";

/**
 * Slash commands: /mythos:codex, :call, :dismiss, :power [n], :items, :resetcooldowns.
 * Names avoid vanilla commands (summon, ability) so the short aliases (/call, /power...) work too.
 */
export function registerCommands(act: Actions, codex: Codex): void {
  system.beforeEvents.startup.subscribe((ev) => {
    const reg = ev.customCommandRegistry;
    const player = (origin: CustomCommandOrigin): Player | undefined => {
      const e = origin.initiator ?? origin.sourceEntity;
      return e instanceof Player ? e : undefined;
    };
    // commands run in read-only mode: defer the work to the next tick
    const forPlayer =
      (fn: (p: Player, ...args: unknown[]) => void) =>
      (origin: CustomCommandOrigin, ...args: unknown[]): CustomCommandResult => {
        const p = player(origin);
        if (!p) return { status: CustomCommandStatus.Failure, message: "Players only." };
        system.run(() => {
          if (p.isValid) fn(p, ...args);
        });
        return { status: CustomCommandStatus.Success };
      };

    const simple = (name: string, description: string, fn: (p: Player) => void, level = CommandPermissionLevel.Any) =>
      reg.registerCommand({ name: `mythos:${name}`, description, permissionLevel: level, cheatsRequired: false }, forPlayer(fn));

    simple("codex", "Open the Celestial Codex.", (p) => codex.open(p));
    simple("call", "Call your companion to your side.", (p) => act.summon(p));
    simple("dismiss", "Dismiss your companion.", (p) => act.dismiss(p));
    simple("items", "Receive the Jade Seal and the Ruyi Scepter.", (p) => act.giveItems(p));
    reg.registerCommand(
      {
        name: "mythos:power",
        description: "Unleash your selected ability, or ability 1-5.",
        permissionLevel: CommandPermissionLevel.Any,
        cheatsRequired: false,
        optionalParameters: [{ name: "number", type: CustomCommandParamType.Integer }],
      },
      forPlayer((p, n) => act.useAbility(p, typeof n === "number" ? n - 1 : undefined)),
    );
    simple(
      "resetcooldowns",
      "Make every ability ready again.",
      (p) => {
        const d = data(p);
        d.cd = {};
        save(p);
        act.hud.toast(p, T("msg.cooldowns_reset"), 40);
      },
      CommandPermissionLevel.GameDirectors,
    );
  });
}
