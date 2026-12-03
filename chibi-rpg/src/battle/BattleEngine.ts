import type { EffectDef, SkillSlot, TargetSelector } from '../core/types';
import type { Rng } from '../core/rng';
import type { BattleTuning } from '../data/balance/testBalance';
import { hasRaceAdvantage, raceMultiplier } from '../data/races';
import type { ActionResult, BattleEvent, BattleOutcome, BattleUnit, BuffStat, UnitInit } from './types';

/** Stat multiplier for a level: level 1 = 1.0. */
export function levelScale(level: number, tuning: BattleTuning): number {
  return 1 + tuning.growthPerLevel * (Math.max(1, level) - 1);
}

/**
 * Pure turn-based battle rules. No rendering, no timing: every call returns
 * the list of events it produced so the view can play them back.
 *
 * Turn order: each round, units act from highest to lowest current SPD
 * (ties: player side first, then front row, then slot). A unit picked to act
 * is the fastest alive unit that has not acted yet this round, so SPD changes
 * and deaths during a round are respected.
 */
export class BattleEngine {
  readonly units: BattleUnit[];
  round = 0;
  private currentActor: BattleUnit | null = null;

  constructor(
    inits: UnitInit[],
    private readonly tuning: BattleTuning,
    private readonly rng: Rng,
  ) {
    this.units = inits.map((u) => {
      const scale = levelScale(u.level, tuning);
      const boss = u.boss ? tuning.boss : { hp: 1, atk: 1, def: 1 };
      const stats = {
        hp: Math.round(u.baseStats.hp * scale * boss.hp),
        atk: Math.round(u.baseStats.atk * scale * boss.atk),
        def: Math.round(u.baseStats.def * scale * boss.def),
        spd: u.baseStats.spd,
      };
      return {
        uid: u.uid,
        defId: u.defId,
        name: u.name,
        side: u.side,
        race: u.race,
        slot: u.slot,
        level: u.level,
        boss: u.boss,
        model: u.model,
        skills: u.skills,
        numbers: u.numbers,
        stats,
        hp: stats.hp,
        energy: Math.min(tuning.energy.start, tuning.energy.max),
        buffs: [],
        alive: true,
        actedThisRound: false,
      };
    });
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  unit(uid: string): BattleUnit {
    const u = this.units.find((x) => x.uid === uid);
    if (!u) throw new Error(`No unit ${uid}`);
    return u;
  }

  alive(side: BattleUnit['side']): BattleUnit[] {
    return this.units.filter((u) => u.side === side && u.alive);
  }

  get energyMax(): number {
    return this.tuning.energy.max;
  }

  stat(u: BattleUnit, stat: BuffStat): number {
    let pct = 0;
    for (const b of u.buffs) if (b.stat === stat) pct += b.percent;
    return u.stats[stat] * (1 + pct / 100);
  }

  isUltimateReady(u: BattleUnit): boolean {
    return u.alive && u.energy >= this.tuning.energy.max;
  }

  outcome(): BattleOutcome {
    if (this.alive('enemy').length === 0) return 'victory';
    if (this.alive('player').length === 0) return 'defeat';
    return null;
  }

  get actor(): BattleUnit | null {
    return this.currentActor;
  }

  private orderKey(a: BattleUnit, b: BattleUnit): number {
    const d = this.stat(b, 'spd') - this.stat(a, 'spd');
    if (Math.abs(d) > 1e-9) return d;
    if (a.side !== b.side) return a.side === 'player' ? -1 : 1;
    if (a.slot.row !== b.slot.row) return a.slot.row === 'front' ? -1 : 1;
    return a.slot.index - b.slot.index;
  }

  /** Upcoming actors: rest of this round, then following rounds. */
  turnOrderPreview(count: number): BattleUnit[] {
    const alive = this.units.filter((u) => u.alive).sort((a, b) => this.orderKey(a, b));
    const out: BattleUnit[] = [];
    if (this.currentActor && this.currentActor.alive) out.push(this.currentActor);
    for (const u of alive) if (!u.actedThisRound && u !== this.currentActor) out.push(u);
    while (out.length < count && alive.length > 0) {
      for (const u of alive) {
        if (out.length >= count) break;
        out.push(u);
      }
    }
    return out.slice(0, count);
  }

  // -------------------------------------------------------------------------
  // Flow
  // -------------------------------------------------------------------------

  /** Battle-start passives. */
  start(): BattleEvent[] {
    const events: BattleEvent[] = [];
    for (const u of [...this.units].sort((a, b) => this.orderKey(a, b))) {
      if (u.skills.passive.trigger === 'battle-start') {
        events.push(...this.runPassive(u, null));
      }
    }
    return events;
  }

  /** Picks the next unit to act (starting a new round when needed). */
  nextActor(): { unit: BattleUnit | null; events: BattleEvent[] } {
    const events: BattleEvent[] = [];
    if (this.outcome()) return { unit: null, events };
    let pending = this.units.filter((u) => u.alive && !u.actedThisRound);
    if (pending.length === 0 || this.round === 0) {
      this.round += 1;
      for (const u of this.units) u.actedThisRound = false;
      pending = this.units.filter((u) => u.alive);
      events.push({ type: 'round', round: this.round });
    }
    pending.sort((a, b) => this.orderKey(a, b));
    this.currentActor = pending[0];
    return { unit: pending[0], events };
  }

  /** Turn-start passives for the acting unit. */
  beginTurn(u: BattleUnit): BattleEvent[] {
    if (u.skills.passive.trigger === 'turn-start') return this.runPassive(u, null);
    return [];
  }

  /** Ends the unit's turn: ticks its timed buffs. */
  endTurn(u: BattleUnit): BattleEvent[] {
    const events: BattleEvent[] = [];
    u.actedThisRound = true;
    const keep = [];
    for (const b of u.buffs) {
      if (b.turnsLeft !== null && !b.fresh) b.turnsLeft -= 1;
      b.fresh = false;
      if (b.turnsLeft !== null && b.turnsLeft <= 0) events.push({ type: 'buff-expire', target: u.uid, stat: b.stat });
      else keep.push(b);
    }
    u.buffs = keep;
    if (this.currentActor === u) this.currentActor = null;
    return events;
  }

  performNormal(u: BattleUnit, targetUid: string | null): ActionResult {
    return this.performActive(u, 'normal', targetUid);
  }

  performUltimate(u: BattleUnit, targetUid: string | null): ActionResult {
    if (!this.isUltimateReady(u)) throw new Error(`${u.uid} ultimate not ready`);
    return this.performActive(u, 'ultimate', targetUid);
  }

  // -------------------------------------------------------------------------
  // Targeting
  // -------------------------------------------------------------------------

  opponents(u: BattleUnit): BattleUnit[] {
    return this.alive(u.side === 'player' ? 'enemy' : 'player');
  }

  allies(u: BattleUnit): BattleUnit[] {
    return this.alive(u.side);
  }

  /**
   * Automatic target choice (Auto Battle and enemies).
   * Players: prefer a race advantage, then the lowest HP.
   * Enemies: random living player unit.
   */
  autoTarget(u: BattleUnit): string | null {
    const foes = this.opponents(u);
    if (foes.length === 0) return null;
    if (u.side === 'enemy') return foes[Math.floor(this.rng() * foes.length) % foes.length].uid;
    const sorted = [...foes].sort((a, b) => {
      const adv = Number(hasRaceAdvantage(u.race, b.race)) - Number(hasRaceAdvantage(u.race, a.race));
      if (adv !== 0) return adv;
      const hp = a.hp - b.hp;
      if (hp !== 0) return hp;
      return this.orderKey(a, b);
    });
    return sorted[0].uid;
  }

  private resolveTargets(u: BattleUnit, sel: TargetSelector, chosen: string | null): BattleUnit[] {
    switch (sel) {
      case 'self':
        return u.alive ? [u] : [];
      case 'ally-all':
        return this.allies(u);
      case 'ally-lowest': {
        const allies = this.allies(u);
        if (allies.length === 0) return [];
        return [allies.reduce((m, a) => (a.hp / a.stats.hp < m.hp / m.stats.hp ? a : m))];
      }
      case 'enemy-all':
        return this.opponents(u);
      case 'enemy-single': {
        const foes = this.opponents(u);
        const pick = foes.find((f) => f.uid === chosen) ?? foes.find((f) => f.uid === this.autoTarget(u));
        return pick ? [pick] : [];
      }
    }
  }

  // -------------------------------------------------------------------------
  // Skills
  // -------------------------------------------------------------------------

  private num(u: BattleUnit, slot: SkillSlot, key: string | undefined): number | null {
    if (key === undefined) return null;
    const v = u.numbers[slot][key];
    if (v === undefined) throw new Error(`${u.defId}: missing number '${key}' for ${slot}`);
    return v;
  }

  private performActive(u: BattleUnit, slot: 'normal' | 'ultimate', targetUid: string | null): ActionResult {
    const skill = u.skills[slot];
    const events: BattleEvent[] = [];
    const needsFoe = skill.effects.some((e) => e.target === 'enemy-single');
    const chosen = needsFoe
      ? (this.opponents(u).find((f) => f.uid === targetUid)?.uid ?? this.autoTarget(u))
      : (targetUid ?? null);

    const targetSet = new Set<string>();
    for (const e of skill.effects) for (const t of this.resolveTargets(u, e.target, chosen)) targetSet.add(t.uid);
    events.push({ type: 'skill', unit: u.uid, slot, name: skill.name, targets: [...targetSet] });

    if (slot === 'ultimate') {
      u.energy = 0;
      events.push({ type: 'energy', unit: u.uid, energy: u.energy });
    }

    const hit = new Set<string>();
    for (const effect of skill.effects) {
      events.push(...this.applyEffect(u, slot, effect, chosen, hit));
    }

    if (slot === 'normal' && u.alive) {
      u.energy = Math.min(this.tuning.energy.max, u.energy + this.tuning.energy.onNormalAttack);
      events.push({ type: 'energy', unit: u.uid, energy: u.energy });
    }
    for (const uid of hit) {
      const t = this.unit(uid);
      if (!t.alive) continue;
      t.energy = Math.min(this.tuning.energy.max, t.energy + this.tuning.energy.onHit);
      events.push({ type: 'energy', unit: t.uid, energy: t.energy });
    }

    if (slot === 'normal' && u.alive && u.skills.passive.trigger === 'after-attack' && this.outcome() === null) {
      events.push(...this.runPassive(u, chosen));
    }

    const primary = needsFoe ? chosen : ([...targetSet][0] ?? null);
    return { actor: u.uid, slot, target: primary, events };
  }

  private runPassive(u: BattleUnit, chosen: string | null): BattleEvent[] {
    const passive = u.skills.passive;
    const effectEvents: BattleEvent[] = [];
    const targets = new Set<string>();
    for (const effect of passive.effects) {
      const evs = this.applyEffect(u, 'passive', effect, chosen, new Set());
      for (const ev of evs) if ('target' in ev) targets.add(ev.target);
      effectEvents.push(...evs);
    }
    if (effectEvents.length === 0) return [];
    return [{ type: 'skill', unit: u.uid, slot: 'passive', name: passive.name, targets: [...targets] }, ...effectEvents];
  }

  private applyEffect(u: BattleUnit, slot: SkillSlot, effect: EffectDef, chosen: string | null, hit: Set<string>): BattleEvent[] {
    const events: BattleEvent[] = [];
    const targets = this.resolveTargets(u, effect.target, chosen);
    switch (effect.kind) {
      case 'damage': {
        const power = this.num(u, slot, effect.power) ?? 0;
        for (const t of targets) {
          if (!t.alive) continue;
          const { amount, advantage } = this.computeDamage(u, t, power);
          t.hp = Math.max(0, t.hp - amount);
          hit.add(t.uid);
          events.push({ type: 'damage', source: u.uid, target: t.uid, amount, advantage, hpAfter: t.hp, slot });
          if (t.hp <= 0) {
            t.alive = false;
            t.buffs = [];
            events.push({ type: 'death', unit: t.uid });
          }
        }
        break;
      }
      case 'heal': {
        const pct = this.num(u, slot, effect.percentMaxHp) ?? 0;
        for (const t of targets) {
          if (!t.alive) continue;
          const amount = Math.min(t.stats.hp - t.hp, Math.round((t.stats.hp * pct) / 100));
          if (amount <= 0) continue;
          t.hp += amount;
          events.push({ type: 'heal', source: u.uid, target: t.uid, amount, hpAfter: t.hp });
        }
        break;
      }
      case 'buff': {
        const percent = this.num(u, slot, effect.percent) ?? 0;
        const turns = this.num(u, slot, effect.turns);
        for (const t of targets) {
          if (!t.alive) continue;
          const key = `${u.uid}:${slot}:${effect.stat}`;
          const existing = t.buffs.find((b) => b.key === key);
          const fresh = this.currentActor === t;
          if (existing) {
            existing.percent = percent;
            existing.turnsLeft = turns;
            existing.fresh = fresh;
          } else {
            t.buffs.push({ key, stat: effect.stat, percent, turnsLeft: turns, fresh });
          }
          events.push({ type: 'buff', source: u.uid, target: t.uid, stat: effect.stat, percent, turns });
        }
        break;
      }
    }
    return events;
  }

  computeDamage(attacker: BattleUnit, defender: BattleUnit, power: number): { amount: number; advantage: boolean } {
    const atk = this.stat(attacker, 'atk');
    const def = this.stat(defender, 'def');
    const k = this.tuning.defenseK * levelScale(defender.level, this.tuning);
    const mult = raceMultiplier(attacker.race, defender.race);
    const variance = 1 + (this.rng() * 2 - 1) * this.tuning.damageVariance;
    const amount = Math.max(1, Math.round(((atk * power) / 100) * (k / (k + def)) * mult * variance));
    return { amount, advantage: mult > 1 };
  }
}
