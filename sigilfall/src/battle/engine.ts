/**
 * Pure, deterministic turn-based battle logic. No rendering here: the engine produces
 * BattleEvents which the 3D BattleView animates, and which headless tests/simulations
 * can run thousands of times.
 *
 * Turn order uses an action-value timeline: each unit acts every AV_BASE / SPD time units,
 * so faster units act earlier and more often. Ultimates are out-of-turn actions that can be
 * inserted at any moment (the "interrupt").
 */
import {
  AV_BASE, BASE_CRIT_DMG, BOSS_ATK_SCALE, BOSS_HP_SCALE, DAMAGE_VARIANCE, DEF_K, ENEMY_ATK_SCALE, ENEMY_HP_SCALE, ENERGY_MAX, ENERGY_ON_HIT, ENERGY_ON_KILL,
  ENERGY_ON_NORMAL, ENERGY_START, levelFactor, scaleStats,
} from '../data/balance';
import { getEnemy } from '../data/enemies';
import { getHero } from '../data/heroes';
import { hasAdvantage, raceMultiplier } from '../data/races';
import type { AbilityDef, EffectSpec, EffectTarget, StatKey, UnitDef } from '../data/types';
import { Rng } from '../core/rng';
import { passiveOf } from './passives';
import type { ActionResult, BattleEvent, BattleSetup, BattleUnit, Outcome, Side, Status } from './types';

export class Battle {
  readonly rng: Rng;
  units: BattleUnit[] = [];
  wave = 0;
  readonly waveCount: number;
  turnCount = 0;
  private nextUid = 1;
  private sink: BattleEvent[] = [];
  private actionKeys = new Set<string>();
  private energized = new Set<number>();
  private struck = new Set<number>();
  private lifesteal = new Map<number, number>();
  private pendingCounters: Array<{ src: BattleUnit; dst: BattleUnit; mult: number }> = [];
  private currentActor: BattleUnit | null = null;

  constructor(private setup: BattleSetup) {
    this.rng = new Rng(setup.seed);
    this.waveCount = setup.waves.length;
    for (const h of setup.heroes) {
      this.units.push(this.makeUnit(getHero(h.heroId), 'hero', h.slot, h.level, h.stars, 1, 0));
    }
    this.spawnWave(0);
  }

  // ================================================================== setup
  private makeUnit(def: UnitDef, side: Side, slot: number, level: number, stars: number, mult: number, wave: number): BattleUnit {
    const s = scaleStats(def.base, level, stars, mult);
    if (side === 'enemy') {
      s.maxHp = Math.round(s.maxHp * (def.isBoss ? BOSS_HP_SCALE : ENEMY_HP_SCALE));
      s.atk = Math.round(s.atk * (def.isBoss ? BOSS_ATK_SCALE : ENEMY_ATK_SCALE));
    }
    const u: BattleUnit = {
      uid: this.nextUid++, def, side, slot, level, stars,
      maxHp: s.maxHp, hp: s.maxHp, baseAtk: s.atk, baseDef: s.def, baseSpd: s.spd, baseCrit: s.crit,
      energy: ENERGY_START, alive: true, statuses: [], av: 0, flags: {}, isBoss: !!def.isBoss, wave,
    };
    u.av = AV_BASE / s.spd + slot * 0.01 + (side === 'enemy' ? 0.005 : 0);
    return u;
  }

  private spawnWave(index: number): BattleUnit[] {
    this.wave = index;
    const spawned: BattleUnit[] = [];
    for (const e of this.setup.waves[index] ?? []) {
      const u = this.makeUnit(getEnemy(e.enemyId), 'enemy', e.slot, e.level, 0, e.mult ?? 1, index);
      this.units.push(u);
      spawned.push(u);
    }
    return spawned;
  }

  /** Battle-start passives. Call once before the first turn. */
  start(): BattleEvent[] {
    return this.collect(() => {
      for (const u of this.living()) passiveOf(u).onBattleStart?.(this, u);
    });
  }

  // ================================================================== queries
  get(uid: number): BattleUnit {
    const u = this.units.find((x) => x.uid === uid);
    if (!u) throw new Error(`no unit ${uid}`);
    return u;
  }
  living(side?: Side): BattleUnit[] {
    return this.units.filter((u) => u.alive && (!side || u.side === side));
  }
  heroes(): BattleUnit[] {
    return this.units.filter((u) => u.side === 'hero');
  }
  currentEnemies(): BattleUnit[] {
    return this.units.filter((u) => u.side === 'enemy' && u.wave === this.wave);
  }
  allies(u: BattleUnit): BattleUnit[] {
    return this.living(u.side);
  }
  foes(u: BattleUnit): BattleUnit[] {
    return this.living(u.side === 'hero' ? 'enemy' : 'hero');
  }
  lowestAlly(u: BattleUnit): BattleUnit | null {
    let best: BattleUnit | null = null;
    for (const a of this.allies(u)) if (!best || a.hp / a.maxHp < best.hp / best.maxHp) best = a;
    return best;
  }
  shieldOf(u: BattleUnit): number {
    return u.statuses.find((s) => s.kind === 'shield')?.value ?? 0;
  }
  isStunned(u: BattleUnit): boolean {
    return u.statuses.some((s) => s.kind === 'stun');
  }
  ultReady(u: BattleUnit): boolean {
    return u.alive && u.energy >= ENERGY_MAX;
  }

  stat(u: BattleUnit, stat: StatKey): number {
    let v = stat === 'atk' ? u.baseAtk : stat === 'def' ? u.baseDef : stat === 'spd' ? u.baseSpd : u.baseCrit;
    let mod = 0;
    for (const s of u.statuses) {
      if (s.stat !== stat) continue;
      if (s.kind === 'buff') mod += s.value;
      else if (s.kind === 'debuff') mod -= s.value;
    }
    if (stat === 'crit') v += mod;
    else v *= Math.max(0.2, 1 + mod);
    const p = passiveOf(u);
    if (p.statMod) v = p.statMod(this, u, stat, v);
    return stat === 'crit' ? Math.min(1, Math.max(0, v)) : v;
  }

  // ================================================================== timeline
  /** Advance the timeline and return the next unit to act. */
  nextActor(): BattleUnit {
    const alive = this.living();
    let best = alive[0];
    for (const u of alive) if (u.av < best.av) best = u;
    const dt = best.av;
    for (const u of alive) u.av -= dt;
    return best;
  }

  /** Upcoming turn order (without mutating state). */
  timeline(n: number): BattleUnit[] {
    const sim = this.living().map((u) => ({ u, av: u.av }));
    const out: BattleUnit[] = [];
    if (!sim.length) return out;
    for (let i = 0; i < n; i++) {
      let best = sim[0];
      for (const s of sim) if (s.av < best.av) best = s;
      out.push(best.u);
      const dt = best.av;
      for (const s of sim) s.av -= dt;
      best.av = AV_BASE / this.stat(best.u, 'spd');
    }
    return out;
  }

  // ================================================================== turn structure
  /** Start-of-turn processing: stun, burn, regen, passives. */
  beginTurn(u: BattleUnit): { events: BattleEvent[]; canAct: boolean } {
    this.turnCount++;
    let canAct = true;
    const events = this.collect(() => {
      this.currentActor = u;
      const stun = u.statuses.find((s) => s.kind === 'stun');
      if (stun) {
        this.emit({ t: 'stunned', dst: u.uid });
        u.statuses = u.statuses.filter((s) => s !== stun);
        this.emit({ t: 'expire', dst: u.uid, kind: 'stun' });
        canAct = false;
      }
      for (const s of u.statuses.filter((x) => x.kind === 'burn')) {
        if (!u.alive) break;
        this.applyDamage(null, u, s.value, false, false, { dot: true });
      }
      for (const s of u.statuses.filter((x) => x.kind === 'regen')) {
        if (!u.alive) break;
        this.heal(u, u, Math.round(u.maxHp * s.value));
      }
      if (u.alive) passiveOf(u).onTurnStart?.(this, u);
      if (!u.alive) canAct = false;
      this.flushLifesteal();
    });
    return { events, canAct };
  }

  /** End-of-turn: tick durations and reset the unit's action value. */
  endTurn(u: BattleUnit): BattleEvent[] {
    return this.collect(() => {
      const keep: Status[] = [];
      for (const s of u.statuses) {
        if (s.kind === 'stun') {
          keep.push(s);
          continue;
        }
        if (s.fresh) {
          s.fresh = false;
          keep.push(s);
          continue;
        }
        s.turns -= 1;
        if (s.turns > 0) keep.push(s);
        else this.emit({ t: 'expire', dst: u.uid, kind: s.kind, stat: s.stat });
      }
      u.statuses = keep;
      u.av = AV_BASE / this.stat(u, 'spd');
      this.currentActor = null;
    });
  }

  outcome(): Outcome {
    if (!this.living('hero').length) return 'lose';
    if (!this.living('enemy').length) return this.wave + 1 < this.waveCount ? 'wave' : 'win';
    return null;
  }

  advanceWave(): { spawned: BattleUnit[]; events: BattleEvent[] } {
    let spawned: BattleUnit[] = [];
    const events = this.collect(() => {
      spawned = this.spawnWave(this.wave + 1);
      for (const u of spawned) this.emit({ t: 'spawn', dst: u.uid });
      for (const u of spawned) passiveOf(u).onBattleStart?.(this, u);
    });
    return { spawned, events };
  }

  // ================================================================== actions
  normal(actor: BattleUnit, targetUid: number | null): ActionResult {
    return this.perform(actor, actor.def.normal, 'normal', targetUid);
  }

  ultimate(actor: BattleUnit, focusUid: number | null): ActionResult {
    if (!this.ultReady(actor)) throw new Error(`${actor.def.name} ultimate not ready`);
    return this.perform(actor, actor.def.ultimate, 'ultimate', focusUid);
  }

  private perform(actor: BattleUnit, ab: AbilityDef, kind: 'normal' | 'ultimate', focusUid: number | null): ActionResult {
    this.actionKeys.clear();
    this.energized.clear();
    this.struck.clear();
    this.lifesteal.clear();
    this.pendingCounters = [];

    const foes = this.foes(actor);
    let focus = focusUid != null ? foes.find((f) => f.uid === focusUid) ?? null : null;
    if (!focus && foes.length) focus = this.pickTarget(actor);

    const result: ActionResult = { actor: actor.uid, kind, ability: ab, targets: [], hits: [], post: [] };
    if (kind === 'ultimate') {
      actor.energy = 0;
      result.post.push({ t: 'energy', dst: actor.uid, energy: 0, delta: -ENERGY_MAX });
    }

    const hitSet = new Set<BattleUnit>();
    const hits = ab.hits ?? 1;

    const strike = (t: BattleUnit, mult: number, primary: boolean) => {
      if (!t.alive) return 0;
      hitSet.add(t);
      const lowBonus = ab.lowHpBonus && t.hp / t.maxHp < 0.5 ? 1 + ab.lowHpBonus : 1;
      return this.applyDamage(actor, t, mult * lowBonus, true, primary, { defIgnore: ab.defIgnore ?? 0, lifesteal: ab.lifesteal ?? 0 });
    };

    if (ab.target !== 'none' && ab.mult > 0) {
      const rowOf = (slot: number) => (slot < 2 ? 0 : 1);
      if (ab.target === 'single' && focus) {
        result.targets = [focus.uid];
        for (let h = 0; h < hits && focus.alive; h++) {
          const group = this.collect(() => {
            strike(focus!, ab.mult, true);
            if (ab.splash) {
              for (const o of this.foes(actor)) {
                if (o !== focus && rowOf(o.slot) === rowOf(focus!.slot)) strike(o, ab.mult * ab.splash, false);
              }
            }
            this.flushLifesteal();
          });
          result.hits.push(group);
        }
      } else if (ab.target === 'random') {
        for (let h = 0; h < hits; h++) {
          const pool = this.foes(actor);
          if (!pool.length) break;
          const t = this.rng.pick(pool);
          if (!result.targets.includes(t.uid)) result.targets.push(t.uid);
          result.hits.push(this.collect(() => { strike(t, ab.mult, true); this.flushLifesteal(); }));
        }
      } else {
        let group: BattleUnit[] = [];
        const all = this.foes(actor);
        if (ab.target === 'allEnemies') group = all;
        else if (ab.target === 'frontRow') {
          group = all.filter((u) => u.slot < 2);
          if (!group.length) group = all;
        } else if (ab.target === 'backRow') {
          group = all.filter((u) => u.slot >= 2);
          if (!group.length) group = all;
        } else if (ab.target === 'targetRow' && focus) {
          group = all.filter((u) => rowOf(u.slot) === rowOf(focus!.slot));
        }
        result.targets = group.map((u) => u.uid);
        for (let h = 0; h < hits; h++) {
          const evs = this.collect(() => {
            for (const t of group) strike(t, ab.mult, true);
            this.flushLifesteal();
          });
          if (evs.length) result.hits.push(evs);
        }
      }
    } else if (focus) {
      result.targets = [];
    }

    // execute
    if (ab.execute) {
      const evs = this.collect(() => {
        for (const t of hitSet) {
          if (t.alive && !t.isBoss && t.hp / t.maxHp < ab.execute!) {
            t.hp = 0;
            this.emit({ t: 'execute', dst: t.uid });
            this.emit({ t: 'damage', src: actor.uid, dst: t.uid, amount: 0, crit: false, adv: false, absorbed: 0, hp: 0, shield: 0, killed: true });
            this.kill(t, actor);
          }
        }
      });
      if (evs.length) result.hits.push(evs);
    }

    const post = this.collect(() => {
      // ability effects
      for (const eff of ab.effects ?? []) this.applyEffect(actor, eff, hitSet, focus);
      if (kind === 'normal') {
        this.addEnergy(actor, ENERGY_ON_NORMAL);
        passiveOf(actor).afterNormal?.(this, actor);
      }
      // counters (e.g. Holy Retribution)
      for (const c of this.pendingCounters) {
        if (!c.src.alive || !c.dst.alive) continue;
        this.emit({ t: 'counter', src: c.src.uid, dst: c.dst.uid });
        this.applyDamage(c.src, c.dst, c.mult, false, false, { counter: true });
      }
      this.pendingCounters = [];
      this.flushLifesteal();
    });
    result.post.push(...post);
    return result;
  }

  // ================================================================== effects
  private resolveTargets(actor: BattleUnit, target: EffectTarget, hitSet: Set<BattleUnit>, focus: BattleUnit | null): BattleUnit[] {
    switch (target) {
      case 'hitTargets': return [...hitSet].filter((u) => u.alive);
      case 'primaryTarget': return focus && focus.alive ? [focus] : [];
      case 'self': return actor.alive ? [actor] : [];
      case 'allAllies': return this.allies(actor);
      case 'lowestAlly': { const l = this.lowestAlly(actor); return l ? [l] : []; }
      case 'allEnemies': return this.foes(actor);
    }
  }

  private applyEffect(actor: BattleUnit, eff: EffectSpec, hitSet: Set<BattleUnit>, focus: BattleUnit | null): void {
    for (const t of this.resolveTargets(actor, eff.target, hitSet, focus)) {
      if ('chance' in eff && eff.chance !== undefined && !this.rng.chance(eff.chance)) continue;
      switch (eff.type) {
        case 'buff':
        case 'debuff':
          this.addStatus(t, { kind: eff.type, stat: eff.stat, value: eff.value, turns: eff.turns });
          break;
        case 'burn':
          this.addStatus(t, { kind: 'burn', value: Math.round(this.stat(actor, 'atk') * eff.value), turns: eff.turns });
          break;
        case 'stun':
          if (!t.isBoss || this.rng.chance(0.5)) this.addStatus(t, { kind: 'stun', value: 0, turns: eff.turns });
          break;
        case 'shield': {
          const base = eff.scale === 'casterMaxHp' ? actor.maxHp : this.stat(actor, 'atk');
          this.addShield(actor, t, Math.round(base * eff.value), eff.turns);
          break;
        }
        case 'heal': {
          const base = eff.scale === 'casterAtk' ? this.stat(actor, 'atk') : t.maxHp;
          this.heal(actor, t, Math.round(base * eff.value));
          break;
        }
        case 'regen':
          this.addStatus(t, { kind: 'regen', value: eff.value, turns: eff.turns });
          break;
        case 'energy':
          this.addEnergy(t, eff.value);
          if (eff.value < 0 && t.side !== actor.side) passiveOf(actor).onDrain?.(this, actor);
          break;
        case 'cleanse': {
          const had = t.statuses.some((s) => s.kind === 'debuff' || s.kind === 'burn' || s.kind === 'stun');
          if (had) {
            t.statuses = t.statuses.filter((s) => s.kind !== 'debuff' && s.kind !== 'burn' && s.kind !== 'stun');
            this.emit({ t: 'cleanse', dst: t.uid });
          }
          break;
        }
      }
    }
  }

  addStatus(t: BattleUnit, s: Status): void {
    if (!t.alive) return;
    if (this.currentActor === t) s.fresh = true;
    // same kind+stat refreshes instead of stacking
    const existing = t.statuses.find((x) => x.kind === s.kind && x.stat === s.stat);
    if (existing) {
      existing.value = Math.max(existing.value, s.value);
      existing.turns = Math.max(existing.turns, s.turns);
      existing.fresh = existing.fresh || s.fresh;
    } else t.statuses.push(s);
    this.emit({ t: 'status', dst: t.uid, kind: s.kind, stat: s.stat, value: s.value, turns: s.turns });
  }

  addShield(src: BattleUnit, t: BattleUnit, amount: number, turns: number): void {
    if (!t.alive || amount <= 0) return;
    const existing = t.statuses.find((x) => x.kind === 'shield');
    if (existing) {
      existing.value += amount;
      existing.turns = Math.max(existing.turns, turns);
      if (this.currentActor === t) existing.fresh = true;
    } else {
      t.statuses.push({ kind: 'shield', value: amount, turns, fresh: this.currentActor === t });
    }
    this.emit({ t: 'shield', src: src.uid, dst: t.uid, amount, shield: this.shieldOf(t) });
  }

  heal(src: BattleUnit, t: BattleUnit, amount: number): void {
    if (!t.alive || amount <= 0) return;
    const real = Math.min(amount, t.maxHp - t.hp);
    t.hp += real;
    this.emit({ t: 'heal', src: src.uid, dst: t.uid, amount: Math.round(amount), hp: t.hp });
  }

  addEnergy(u: BattleUnit, delta: number): void {
    if (!u.alive || delta === 0) return;
    const before = u.energy;
    u.energy = Math.max(0, Math.min(ENERGY_MAX, u.energy + delta));
    if (u.energy !== before) this.emit({ t: 'energy', dst: u.uid, energy: u.energy, delta: u.energy - before });
  }

  // ================================================================== damage
  /** Expected (no crit, no variance) damage — used by AI and UI previews. */
  estimate(attacker: BattleUnit, target: BattleUnit, mult: number, defIgnore = 0): number {
    const atk = this.stat(attacker, 'atk');
    const def = this.stat(target, 'def') * (1 - defIgnore);
    const mitig = def / (def + DEF_K * levelFactor(attacker.level));
    return atk * mult * (1 - mitig) * raceMultiplier(attacker.def.race, target.def.race);
  }

  private applyDamage(
    attacker: BattleUnit | null, t: BattleUnit, multOrFlat: number, canCrit: boolean, _primary: boolean,
    opts: { defIgnore?: number; lifesteal?: number; dot?: boolean; counter?: boolean } = {},
  ): number {
    if (!t.alive) return 0;
    let amount: number;
    let crit = false;
    let adv = false;
    if (opts.dot || !attacker) {
      amount = multOrFlat; // flat damage (burn)
    } else {
      amount = this.estimate(attacker, t, multOrFlat, opts.defIgnore ?? 0);
      adv = hasAdvantage(attacker.def.race, t.def.race);
      const ap = passiveOf(attacker);
      if (ap.dealMult) amount *= ap.dealMult(this, attacker, t);
      if (canCrit && this.rng.chance(this.stat(attacker, 'crit'))) {
        crit = true;
        amount *= BASE_CRIT_DMG + (ap.critDmgBonus?.(attacker) ?? 0);
      }
      amount *= 1 + this.rng.range(-DAMAGE_VARIANCE, DAMAGE_VARIANCE);
    }
    const tp = passiveOf(t);
    if (tp.takeMult) amount *= tp.takeMult(this, t, attacker);
    amount = Math.max(1, Math.round(amount));

    // shields absorb first
    let absorbed = 0;
    const sh = t.statuses.find((s) => s.kind === 'shield');
    if (sh) {
      absorbed = Math.min(sh.value, amount);
      sh.value -= absorbed;
      if (sh.value <= 0) t.statuses = t.statuses.filter((s) => s !== sh);
    }
    const rest = amount - absorbed;
    t.hp -= rest;
    let killed = false;
    if (t.hp <= 0) {
      t.hp = 0;
      if (tp.onLethal?.(this, t)) {
        this.emit({ t: 'damage', src: attacker?.uid ?? 0, dst: t.uid, amount, crit, adv, absorbed, hp: t.hp, shield: this.shieldOf(t), killed: false, dot: opts.dot, counter: opts.counter });
        this.emit({ t: 'survive', dst: t.uid, hp: t.hp });
        return amount;
      }
      killed = true;
    }
    this.emit({ t: 'damage', src: attacker?.uid ?? 0, dst: t.uid, amount, crit, adv, absorbed, hp: t.hp, shield: this.shieldOf(t), killed, dot: opts.dot, counter: opts.counter });

    if (attacker && !opts.dot) {
      // energy for being hit (once per action)
      if (!this.energized.has(t.uid) && !killed) {
        this.energized.add(t.uid);
        this.addEnergy(t, ENERGY_ON_HIT);
      }
      if (crit) passiveOf(attacker).onCrit?.(this, attacker);
      passiveOf(attacker).afterDamageDealt?.(this, attacker, t, amount);
      if (opts.lifesteal) this.pendingLifesteal(attacker, amount * opts.lifesteal);
      if (!killed && !opts.counter && !this.struck.has(t.uid)) {
        this.struck.add(t.uid);
        tp.onStruck?.(this, t, attacker);
      }
    }
    if (killed) this.kill(t, attacker);
    return amount;
  }

  private kill(t: BattleUnit, killer: BattleUnit | null): void {
    t.alive = false;
    t.hp = 0;
    t.statuses = [];
    this.emit({ t: 'death', dst: t.uid });
    if (killer && killer.alive) {
      this.addEnergy(killer, ENERGY_ON_KILL);
      passiveOf(killer).onKill?.(this, killer, t);
    }
    for (const u of this.living(t.side === 'hero' ? 'enemy' : 'hero')) passiveOf(u).onFoeDeath?.(this, u, t);
  }

  // ================================================================== helpers used by passives
  passiveNote(u: BattleUnit): void {
    this.emit({ t: 'passive', src: u.uid, name: u.def.passive.name });
  }
  oncePerAction(u: BattleUnit, key: string): boolean {
    const k = `${u.uid}:${key}`;
    if (this.actionKeys.has(k)) return false;
    this.actionKeys.add(k);
    return true;
  }
  pendingLifesteal(u: BattleUnit, amount: number): void {
    this.lifesteal.set(u.uid, (this.lifesteal.get(u.uid) ?? 0) + amount);
  }
  private flushLifesteal(): void {
    for (const [uid, amt] of this.lifesteal) {
      const u = this.get(uid);
      if (u.alive && amt >= 1) this.heal(u, u, Math.round(amt));
    }
    this.lifesteal.clear();
  }
  counter(src: BattleUnit, dst: BattleUnit, mult: number): void {
    this.pendingCounters.push({ src, dst, mult });
  }

  // ================================================================== AI
  /** Target choice used by enemies, auto-battle and as the fallback focus. */
  pickTarget(actor: BattleUnit): BattleUnit {
    const foes = this.foes(actor);
    if (actor.side === 'enemy') {
      // enemies press the front row harder and like wounded targets
      return this.rng.weighted(foes, (f) => (f.slot < 2 ? 2.2 : 1) * (1.3 - 0.5 * (f.hp / f.maxHp)));
    }
    // heroes: prefer kills, race advantage, then low HP
    let best = foes[0];
    let bestScore = -Infinity;
    for (const f of foes) {
      const est = this.estimate(actor, f, actor.def.normal.mult * (actor.def.normal.hits ?? 1), actor.def.normal.defIgnore ?? 0);
      const kill = est >= f.hp + this.shieldOf(f) ? 3 : 0;
      const score = kill + (est / (f.hp + this.shieldOf(f) + 1)) * 2 + (hasAdvantage(actor.def.race, f.def.race) ? 0.6 : 0) + (f.isBoss ? 0.1 : 0) - f.slot * 0.01;
      if (score > bestScore) { bestScore = score; best = f; }
    }
    return best;
  }

  /** Should an auto-controlled unit fire its ultimate now? */
  wantsUltimate(u: BattleUnit): boolean {
    if (!this.ultReady(u) || this.isStunned(u)) return false;
    const ab = u.def.ultimate;
    if (ab.target === 'none') {
      const healing = (ab.effects ?? []).some((e) => e.type === 'heal');
      if (healing) {
        const allies = this.allies(u);
        const missing = allies.reduce((s, a) => s + (a.maxHp - a.hp), 0) / allies.reduce((s, a) => s + a.maxHp, 0);
        const anyLow = allies.some((a) => a.hp / a.maxHp < 0.55);
        const debuffed = allies.some((a) => a.statuses.some((s) => s.kind === 'debuff' || s.kind === 'burn'));
        return anyLow || missing > 0.22 || debuffed;
      }
    }
    return this.foes(u).length > 0;
  }

  // ================================================================== event plumbing
  private emit(e: BattleEvent): void {
    this.sink.push(e);
  }
  private collect(fn: () => void): BattleEvent[] {
    const prev = this.sink;
    const mine: BattleEvent[] = [];
    this.sink = mine;
    try {
      fn();
    } finally {
      this.sink = prev;
    }
    return mine;
  }
}

/**
 * Run an entire battle without rendering (auto-battle for both sides). Used by tests,
 * balance simulations and as the reference for the interactive loop in BattleView.
 */
export function simulate(setup: BattleSetup, maxTurns = 400): { outcome: 'win' | 'lose' | 'timeout'; turns: number; battle: Battle } {
  const b = new Battle(setup);
  b.start();
  let turns = 0;
  while (turns < maxTurns) {
    let o = b.outcome();
    if (o === 'wave') { b.advanceWave(); o = b.outcome(); }
    if (o === 'win' || o === 'lose') return { outcome: o, turns, battle: b };
    // hero ultimates may interrupt before any turn
    for (const h of b.living('hero')) if (b.wantsUltimate(h) && b.living('enemy').length) b.ultimate(h, null);
    o = b.outcome();
    if (o) continue;
    const actor = b.nextActor();
    turns++;
    const { canAct } = b.beginTurn(actor);
    if (canAct && actor.alive && b.foes(actor).length) {
      if (actor.side === 'enemy' && b.ultReady(actor)) b.ultimate(actor, null);
      else b.normal(actor, null);
    }
    b.endTurn(actor);
  }
  return { outcome: 'timeout', turns, battle: b };
}
