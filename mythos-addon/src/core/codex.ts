import { Player, RawMessage, system } from "@minecraft/server";
import { ActionFormData, ActionFormResponse, FormCancelationReason, ModalFormData, ModalFormResponse } from "@minecraft/server-ui";
import { AbilityDef, Companion, CompanionDef } from "./companion.js";
import { Actions } from "./actions.js";
import { abilityName, selectedIndex } from "./hud.js";
import { T, join } from "./lang.js";
import { data, save } from "./store.js";

const UI = "textures/mythos/ui/";

/** Show a form, retrying while the player is busy (chat or another screen still open). */
async function present<R extends ActionFormResponse | ModalFormResponse>(
  p: Player,
  show: () => Promise<R>,
  tries = 20,
): Promise<R | undefined> {
  for (let i = 0; i < tries; i++) {
    if (!p.isValid) return undefined;
    const r = await show();
    if (!r.canceled || r.cancelationReason !== FormCancelationReason.UserBusy) return r;
    await new Promise<void>((res) => system.runTimeout(res, 10));
  }
  return undefined;
}

function abilityStatus(p: Player, c: Companion | undefined, def: CompanionDef, a: AbilityDef, i: number): RawMessage {
  const parts: (string | RawMessage)[] = [];
  const sel = c ? selectedIndex(p, c) : (data(p).sel[def.id] ?? 0);
  if (c && c.ability === a) parts.push("§6", T("codex.status.active"));
  else if (c && c.cooldownLeft(a) > 0) parts.push("§4", T("codex.status.cooldown", Math.ceil(c.cooldownLeft(a))));
  else parts.push("§2", T("codex.status.ready"));
  if (i === sel) parts.push(" §8· §5", T("codex.status.selected"));
  return join(...parts);
}

/** The Celestial Codex: summon, abilities, settings and relics, all reachable by touch. */
export class Codex {
  constructor(private readonly act: Actions) {}

  open(p: Player): void {
    void this.main(p);
  }

  private async main(p: Player): Promise<void> {
    const c = this.act.m.get(p);
    const def = c?.def ?? this.act.m.defaultDef;
    const f = new ActionFormData()
      .title(T("codex.title"))
      .body(join(T(`${def.id}.lore`), "\n\n", T("codex.controls")))
      .button(c ? T("codex.dismiss") : T("codex.summon"), def.icon)
      .button(T("codex.abilities"), `${UI}abilities`)
      .button(T("codex.settings"), `${UI}settings`)
      .button(T("codex.items"), `${UI}items`);
    const r = await present(p, () => f.show(p));
    if (!r || r.canceled || r.selection === undefined) return;
    switch (r.selection) {
      case 0:
        this.act.toggleSummon(p);
        break;
      case 1:
        await this.abilities(p);
        break;
      case 2:
        await this.settings(p);
        break;
      case 3:
        this.act.giveItems(p);
        break;
    }
  }

  private async abilities(p: Player): Promise<void> {
    const c = this.act.m.get(p);
    const def = c?.def ?? this.act.m.defaultDef;
    const f = new ActionFormData().title(T("codex.abilities_title")).body(T("codex.abilities_body"));
    def.abilities.forEach((a, i) => f.button(join(abilityName(def.id, a.id), "\n", abilityStatus(p, c, def, a, i)), a.icon));
    f.button(T("codex.back"), `${UI}back`);
    const r = await present(p, () => f.show(p));
    if (!r || r.canceled || r.selection === undefined) return;
    if (r.selection >= def.abilities.length) return this.main(p);
    return this.ability(p, r.selection);
  }

  private async ability(p: Player, i: number): Promise<void> {
    const c = this.act.m.get(p);
    const def = c?.def ?? this.act.m.defaultDef;
    const a = def.abilities[i];
    const f = new ActionFormData()
      .title(abilityName(def.id, a.id))
      .body(join(T(`${def.id}.ability.${a.id}.desc`), "\n\n§7", T("codex.cooldown_info", a.cooldown)))
      .button(T("codex.select"), a.icon);
    if (c) f.button(T("codex.use_now"), `${UI}use`);
    f.button(T("codex.back"), `${UI}back`);
    const r = await present(p, () => f.show(p));
    if (!r || r.canceled || r.selection === undefined) return;
    if (r.selection === 0) {
      this.act.select(p, i);
      this.act.hud.toast(p, join("§6✦ ", T("msg.selected", abilityName(def.id, a.id))), 40);
    } else if (c && r.selection === 1) {
      this.act.useAbility(p, i);
    } else {
      return this.abilities(p);
    }
  }

  private async settings(p: Player): Promise<void> {
    const d = data(p);
    const f = new ModalFormData()
      .title(T("settings.title"))
      .dropdown(T("settings.cycle"), [T("settings.cycle.always"), T("settings.cycle.holding"), T("settings.cycle.off")], {
        defaultValueIndex: d.cycle,
      })
      .dropdown(T("settings.hud"), [T("settings.hud.smart"), T("settings.hud.always"), T("settings.hud.off")], {
        defaultValueIndex: d.hud,
      })
      .dropdown(T("settings.cine"), [T("settings.cine.smart"), T("settings.cine.always"), T("settings.cine.off")], {
        defaultValueIndex: d.cine,
      })
      .toggle(T("settings.shake"), { defaultValue: d.shake })
      .submitButton(T("settings.save"));
    const r = await present(p, () => f.show(p));
    if (!r || r.canceled || !r.formValues) return;
    const [cycle, hud, cine, shake] = r.formValues;
    if (typeof cycle === "number") d.cycle = cycle;
    if (typeof hud === "number") d.hud = hud;
    if (typeof cine === "number") d.cine = cine;
    if (typeof shake === "boolean") d.shake = shake;
    save(p);
    this.act.hud.toast(p, join("§a✔ ", T("msg.settings_saved")), 40);
  }
}
