import type { GuardianSession } from "./session.js";

/**
 * Action-bar text for one player. Plain text with colour codes only - no UI files are touched.
 *
 *   MIDNIGHT SENTINEL   1 [2] 3  4  U
 *   Long Hand | READY
 */
export function renderHud(s: GuardianSession, now: number): string {
    const def = s.def;
    const ab = s.ability;
    const n = def.abilities.length;
    const head = `${def.hudColor ?? "§d"}§l${def.name}§r`;
    const notice = s.noticeText(now);

    if (s.state === "dormant" || s.state === "desummoning") {
        const hint = notice ?? "§fUse§7: summon §8| §fSneak+Use§7: ability §8| §fSneak+Jump§7: guardian";
        return `${head} §8| §b${ab.name} §7(${s.abilityIndex + 1}/${n})\n${hint}`;
    }

    let pips = "";
    for (let i = 0; i < n; i++) {
        const a = def.abilities[i];
        const ready = s.cooldownLeft(a.id, now) === 0;
        const label = a.ultimate ? "U" : String(i + 1);
        const col = ready ? (a.ultimate ? "§6" : "§a") : "§8";
        pips += i === s.abilityIndex ? `§f[${col}${label}§f]` : ` ${col}${label} `;
    }

    const left = s.cooldownLeft(ab.id, now);
    let status: string;
    if (notice) status = notice;
    else if (s.frozen) status = "§9TIME IS STOPPED";
    else if (s.state === "summoning") status = "§7manifesting...";
    else if (left > 0) status = `§c${(left / 20).toFixed(1)}s`;
    else if (s.busy) status = "§e...";
    else status = "§aREADY";

    let extra: string | undefined;
    try {
        extra = def.hudStatus?.(s, now);
    } catch {
        extra = undefined;
    }
    return `${head} ${pips}\n§b${ab.name} §8| ${status}${extra ? ` §8| ${extra}` : ""}`;
}
