/**
 * BattleController: runs the turn loop of the pure engine, waits for player input,
 * queues ultimates (which may interrupt the turn order) and stages every result.
 */
import { audio } from '../../audio/audio';
import { Battle } from '../../battle/engine';
import type { ActionResult, BattleEvent, BattleUnit, EnemyEntry, HeroEntry } from '../../battle/types';
import type { EnvTheme } from '../../data/campaign';
import { getEnemy } from '../../data/enemies';
import { RACE_INFO } from '../../data/races';
import type { HeroDef } from '../../data/types';
import type { Portraits } from '../../render/portraits';
import type { Stage } from '../../render/stage';
import { el } from '../../ui/dom';
import { ICON } from '../../ui/icons';
import { BattleHud } from './battleHud';
import { BattleView } from './battleView';
import { chargeAura, expr, hex, performAction, type ActCtx } from './choreo';
import type { UnitView } from './unitView';

export interface BattleConfig {
  title: string;
  theme: EnvTheme;
  heroes: HeroEntry[];
  waves: EnemyEntry[][];
  seed: number;
  music: 'battle' | 'boss' | 'tower';
  tutorial?: boolean;
  auto: boolean;
  speed: 1 | 2;
  onSettings?(auto: boolean, speed: 1 | 2): void;
}

export type BattleOutcome = 'win' | 'lose' | 'retreat';

type Decision = { kind: 'attack'; uid: number } | { kind: 'ult' } | { kind: 'auto' } | { kind: 'abort' };

const STAT_LABEL: Record<string, string> = { atk: 'ATK', def: 'DEF', spd: 'SPD', crit: 'CRIT' };

export class BattleController {
  readonly battle: Battle;
  readonly view: BattleView;
  readonly hud: BattleHud;
  private auto: boolean;
  private speed: 1 | 2;
  private ultQueue: number[] = [];
  private decide: ((d: Decision) => void) | null = null;
  private waitingActor: BattleUnit | null = null;
  private current: BattleUnit | null = null;
  private lastTarget: number | null = null;
  private deaths: Promise<void>[] = [];
  private finished = false;
  private retreat = false;
  private pauseEl: HTMLElement | null = null;
  private tutorialStep = 0;
  private offTap: (() => void) | null = null;
  /** a field tap that landed just before the decision was awaited (kept briefly for responsiveness) */
  private bufferedTap: { x: number; y: number; t: number } | null = null;

  constructor(private stage: Stage, private portraits: Portraits, private root: HTMLElement, private cfg: BattleConfig) {
    this.battle = new Battle({ heroes: cfg.heroes, waves: cfg.waves, seed: cfg.seed });
    this.auto = cfg.auto;
    this.speed = cfg.speed;
    this.hud = new BattleHud(root, portraits, cfg.title, {
      onCard: (uid) => this.onCard(uid),
      onAuto: () => this.toggleAuto(),
      onSpeed: () => this.toggleSpeed(),
      onPause: () => this.pause(),
    });
    this.view = new BattleView(cfg.theme, this.hud.unitLayer, this.hud.flashEl);
    this.hud.wait = (sec) => this.view.clock.wait(sec);
    stage.setView(this.view);
    this.hud.setAuto(this.auto);
    this.hud.setSpeed(this.speed);
    this.applySpeed();
    const onTapLayer = (e: PointerEvent) => this.onTapField(e);
    this.hud.tapLayer.addEventListener('pointerup', onTapLayer);
    this.offTap = () => this.hud.tapLayer.removeEventListener('pointerup', onTapLayer);
  }

  // ------------------------------------------------------------------ helpers
  private v(uid: number): UnitView | undefined {
    return this.view.view(uid);
  }
  private wait(s: number): Promise<void> {
    return this.view.clock.wait(s);
  }
  private applySpeed(): void {
    this.view.clock.timeScale = this.speed === 2 ? 1.9 : 1;
    this.hud.timeScale = this.view.clock.timeScale;
  }
  private canUlt(u: BattleUnit): boolean {
    return u.alive && this.battle.ultReady(u) && !this.battle.isStunned(u) && this.battle.foes(u).length > 0;
  }

  private refreshCards(): void {
    for (const u of this.battle.heroes()) {
      const view = this.v(u.uid);
      this.hud.updateCard(u.uid, {
        hp: view ? view.hp : u.hp,
        maxHp: u.maxHp,
        energy: view ? view.energy : u.energy,
        dead: !u.alive,
        ready: this.canUlt(u) && !!view && view.energy >= 100,
        active: this.current === u,
        queued: this.ultQueue.includes(u.uid),
        stunned: this.battle.isStunned(u),
      });
    }
  }

  private refreshOrder(): void {
    this.hud.setOrder(this.current, this.battle.timeline(8).filter((u) => u !== this.current).slice(0, 7));
  }

  // ------------------------------------------------------------------ input
  private onCard(uid: number): void {
    const u = this.battle.units.find((x) => x.uid === uid);
    if (!u || this.finished) return;
    if (!this.canUlt(u)) {
      audio.sfx('error', { volume: 0.4 });
      return;
    }
    if (this.ultQueue.includes(uid)) return;
    audio.sfx('confirm');
    this.ultQueue.push(uid);
    this.refreshCards();
    if (this.decide) {
      const d = this.decide;
      this.decide = null;
      d({ kind: 'ult' });
    }
  }

  private onTapField(e: PointerEvent): void {
    if (this.finished || this.pauseEl) return;
    if (!this.decide || !this.waitingActor) {
      // the hero's turn is about to start: remember the tap instead of dropping it
      if (!this.auto) this.bufferedTap = { x: e.clientX, y: e.clientY, t: performance.now() };
      return;
    }
    this.tryAttackAt(e.clientX, e.clientY);
  }

  private tryAttackAt(x: number, y: number): boolean {
    if (!this.decide || !this.waitingActor) return false;
    const rect = this.stage.canvas.getBoundingClientRect();
    const uid = this.view.pick(x, y, rect, this.waitingActor.side === 'hero' ? 'enemy' : 'hero');
    if (uid == null) return false;
    audio.sfx('tap');
    this.lastTarget = uid;
    const d = this.decide;
    this.decide = null;
    d({ kind: 'attack', uid });
    return true;
  }

  private toggleAuto(): void {
    this.auto = !this.auto;
    audio.sfx('tab');
    this.hud.setAuto(this.auto);
    this.cfg.onSettings?.(this.auto, this.speed);
    if (this.auto && this.decide) {
      const d = this.decide;
      this.decide = null;
      d({ kind: 'auto' });
    }
  }

  private toggleSpeed(): void {
    this.speed = this.speed === 1 ? 2 : 1;
    audio.sfx('tab');
    this.hud.setSpeed(this.speed);
    this.applySpeed();
    this.cfg.onSettings?.(this.auto, this.speed);
  }

  private pause(): void {
    if (this.pauseEl || this.finished) return;
    audio.sfx('tap');
    this.view.paused = true;
    this.hud.setPaused(true);
    const p = el('div', 'modal-back pause-menu', `
      <div class="panel orn dialog center">
        <div class="p-head"><div class="kicker" style="justify-content:center">${ICON.hourglass} Battle Paused</div><div class="h-title">${this.cfg.title}</div><div class="orn-line"></div></div>
        <div class="p-body">
          <button class="btn primary big" data-a="resume">${ICON.play} Resume</button>
          <button class="btn soft" data-a="retreat">${ICON.back} Retreat</button>
          <div class="note">Retreating ends the battle without rewards.</div>
        </div>
      </div>`);
    p.querySelector<HTMLButtonElement>('[data-a=resume]')!.onclick = () => this.unpause();
    p.querySelector<HTMLButtonElement>('[data-a=retreat]')!.onclick = () => {
      this.retreat = true;
      this.unpause();
      if (this.decide) { const d = this.decide; this.decide = null; d({ kind: 'abort' }); }
    };
    this.root.appendChild(p);
    this.pauseEl = p;
  }

  private unpause(): void {
    audio.sfx('back');
    this.pauseEl?.remove();
    this.pauseEl = null;
    this.view.paused = false;
    this.hud.setPaused(false);
  }

  // ------------------------------------------------------------------ main loop
  async run(): Promise<BattleOutcome> {
    audio.music(this.cfg.music);
    for (const u of this.battle.units) this.view.addUnit(u);
    this.hud.setHeroes(this.battle.heroes());
    this.hud.setWave(0, this.battle.waveCount);
    // warm up portraits for every enemy in the battle
    for (const u of this.battle.units) void this.portraits.get(u.def, 'face', u.side);
    for (const wave of this.cfg.waves) for (const e of wave) void this.portraits.get(getEnemy(e.enemyId), 'face', 'enemy');
    for (const h of this.battle.heroes()) void this.portraits.get(h.def, 'bust', 'hero');

    // miniatures drop onto the table
    const drops: Promise<void>[] = [];
    let k = 0;
    for (const v of this.view.units.values()) drops.push(v.spawnIn(0.08 * k++).then(() => this.view.fx.ring(v.feet(), 0xe8dcc0, 0.3, 1.4, 0.4)));
    await this.wait(0.35);
    audio.sfx('turnStart', { volume: 0.5 });
    await Promise.all(drops);
    this.refreshCards();
    this.refreshOrder();
    await this.hud.banner(this.battle.waveCount > 1 ? `WAVE 1/${this.battle.waveCount}` : 'BATTLE START', 'wave start', 1000, this.cfg.title);
    await this.applyEvents(this.battle.start());

    let outcome: BattleOutcome = 'lose';
    let guard = 0;
    while (guard++ < 2000) {
      if (this.retreat) { outcome = 'retreat'; break; }
      let o = this.battle.outcome();
      if (o === 'wave') { await this.nextWave(); continue; }
      if (o === 'win' || o === 'lose') { outcome = o; break; }

      if (this.auto) this.queueAutoUlts();
      await this.drainUlts();
      if (this.retreat) continue;
      o = this.battle.outcome();
      if (o) continue;

      const actor = this.battle.nextActor();
      this.current = actor;
      const av = this.v(actor.uid);
      av?.setActive(true);
      this.refreshOrder();
      this.refreshCards();
      const begin = this.battle.beginTurn(actor);
      await this.applyEvents(begin.events);
      await this.flushDeaths();

      if (begin.canAct && actor.alive && this.battle.foes(actor).length) {
        if (actor.side === 'hero') {
          let acted = await this.heroTurn(actor);
          // an ultimate cast during this hero's decision cleared the wave: the turn carries over
          while (!acted && !this.retreat && actor.alive && this.battle.outcome() === 'wave') {
            await this.nextWave();
            acted = await this.heroTurn(actor);
          }
        } else await this.enemyTurn(actor);
      } else if (!begin.canAct && actor.alive) {
        await this.wait(0.35);
      }
      await this.applyEvents(this.battle.endTurn(actor));
      av?.setActive(false);
      this.current = null;
      this.refreshCards();
    }

    this.finished = true;
    this.hud.hint(null);
    this.offTap?.();
    for (const v of this.view.units.values()) { v.setActive(false); v.setTargetable(false); }
    if (outcome === 'win') {
      audio.music(null);
      audio.sfx('victory');
      await this.wait(0.3);
      for (const u of this.battle.heroes()) if (u.alive) void this.v(u.uid)?.anim.play('victory');
      void this.view.wideOn('hero', 0.8);
      await this.hud.banner('VICTORY', 'victory', 1700, 'All foes defeated');
    } else if (outcome === 'lose') {
      audio.music(null);
      audio.sfx('defeat');
      await this.hud.banner('DEFEAT', 'defeat', 1700, 'Your party has fallen');
    }
    return outcome;
  }

  private async nextWave(): Promise<void> {
    await this.flushDeaths();
    await this.wait(0.3);
    for (const u of this.battle.units) if (u.side === 'enemy' && !u.alive) this.view.removeUnit(u.uid);
    const { spawned, events } = this.battle.advanceWave();
    const boss = spawned.some((u) => u.isBoss);
    this.hud.setWave(this.battle.wave, this.battle.waveCount);
    if (boss) {
      audio.music('boss');
      audio.sfx('advantage', { pitch: 0.6 });
      await this.hud.banner('BOSS BATTLE', 'boss', 1500, spawned.find((u) => u.isBoss)?.def.name ?? '');
    } else {
      await this.hud.banner(`WAVE ${this.battle.wave + 1}/${this.battle.waveCount}`, 'wave', 1000, 'Reinforcements approach');
    }
    const drops: Promise<void>[] = [];
    spawned.forEach((u, i) => {
      const v = this.view.addUnit(u);
      drops.push(v.spawnIn(i * 0.1).then(() => {
        this.view.fx.ring(v.feet(), u.isBoss ? 0xff4a3a : 0xe8dcc0, 0.3, u.isBoss ? 4 : 1.4, 0.5);
        if (u.isBoss) this.view.shake(0.5);
      }));
    });
    await Promise.all(drops);
    await this.applyEvents(events);
    this.refreshOrder();
  }

  // ------------------------------------------------------------------ turns
  private queueAutoUlts(): void {
    for (const h of this.battle.living('hero')) if (this.battle.wantsUltimate(h) && !this.ultQueue.includes(h.uid)) this.ultQueue.push(h.uid);
  }

  /** @returns true once the hero has performed its normal attack */
  private async heroTurn(actor: BattleUnit): Promise<boolean> {
    while (actor.alive && this.battle.foes(actor).length && !this.retreat) {
      if (this.auto) {
        this.queueAutoUlts();
        if (this.ultQueue.length) { await this.drainUlts(); continue; }
        await this.wait(0.12);
        await this.stageAction(this.battle.normal(actor, null));
        return true;
      }
      // manual: wait for a tap on an enemy (or an ultimate / auto toggle)
      const d = await this.awaitDecision(actor);
      if (d.kind === 'abort') return false;
      if (d.kind === 'ult') { await this.drainUlts(); continue; }
      if (d.kind === 'auto') continue;
      if (!this.battle.foes(actor).some((f) => f.uid === d.uid)) continue;
      await this.stageAction(this.battle.normal(actor, d.uid));
      return true;
    }
    return false;
  }

  private awaitDecision(actor: BattleUnit): Promise<Decision> {
    this.waitingActor = actor;
    for (const f of this.battle.foes(actor)) this.v(f.uid)?.setTargetable(true);
    this.updateHint();
    const p = new Promise<Decision>((resolve) => {
      this.decide = resolve;
    });
    const b = this.bufferedTap;
    this.bufferedTap = null;
    if (b && performance.now() - b.t < 450) this.tryAttackAt(b.x, b.y);
    return p.finally(() => {
      this.waitingActor = null;
      for (const v of this.view.units.values()) v.setTargetable(false);
      this.hud.hint(null);
    });
  }

  private updateHint(): void {
    const ready = this.battle.living('hero').some((h) => this.canUlt(h));
    if (this.cfg.tutorial && ready && this.tutorialStep < 2) {
      this.tutorialStep = 2;
      this.hud.hint('Ultimate ready! Tap the glowing portrait to unleash it — even mid-turn.');
    } else if (this.cfg.tutorial || this.tutorialStep === 0) {
      this.tutorialStep = Math.max(this.tutorialStep, 1);
      this.hud.hint(`${this.waitingActor?.def.name}'s turn — tap an enemy to attack`);
    } else {
      this.hud.hint(`${this.waitingActor?.def.name}'s turn`);
    }
  }

  private async enemyTurn(actor: BattleUnit): Promise<void> {
    await this.wait(0.15);
    if (this.battle.ultReady(actor)) await this.doUltimate(actor);
    else await this.stageAction(this.battle.normal(actor, null));
  }

  /** Execute queued hero ultimates (interrupting the turn order). */
  private async drainUlts(): Promise<void> {
    while (this.ultQueue.length && !this.retreat) {
      const uid = this.ultQueue.shift()!;
      const u = this.battle.units.find((x) => x.uid === uid);
      if (!u) continue;
      if (!this.canUlt(u)) {
        // stunned, drained or knocked out before it could fire: say so instead of failing silently
        const p = this.hud.cardPoint(uid);
        if (p && u.alive && this.battle.foes(u).length) {
          this.hud.pop(p.x, p.y - 6, this.battle.isStunned(u) ? 'STUNNED' : 'ULT CANCELLED', 'debuff');
          audio.sfx('error', { volume: 0.35 });
        }
        continue;
      }
      if (this.battle.outcome()) { this.ultQueue.length = 0; break; }
      await this.doUltimate(u);
      if (this.battle.outcome() === 'wave') break;
    }
    this.refreshCards();
  }

  private async doUltimate(u: BattleUnit): Promise<void> {
    this.hud.hint(null);
    const focus = u.side === 'hero' && this.lastTarget != null && this.battle.foes(u).some((f) => f.uid === this.lastTarget) ? this.lastTarget : null;
    const res = this.battle.ultimate(u, focus);
    // the engine zeroes energy before the strikes; show that now so energy gained by the
    // ultimate itself (kills, crits, passives) isn't wiped by a late reset event
    const resetAt = res.post.findIndex((e) => e.t === 'energy' && e.dst === u.uid && e.energy === 0);
    if (resetAt >= 0) this.applyEvent(res.post.splice(resetAt, 1)[0]);
    this.refreshCards();
    const view = this.v(u.uid);
    if (!view) return;
    const race = RACE_INFO[u.def.race];
    const isHero = u.side === 'hero';
    // ---- cinematic intro: close-up and charge, then the cut-in
    const ctx = this.makeCtx(res, true);
    view.anim.speed = 1;
    audio.sfx('magicCast', { volume: 0.6, pitch: 0.7 });
    expr(view, 'determined');
    void this.view.dim(0.85, 0.3);
    if (isHero) {
      // swing around the hero from the front to a heroic 3/4 angle while they power up
      void this.view.orbit(view, 1.5, -0.55, 0.5);
      await this.wait(0.12);
    } else await this.view.closeUp(view, 0.32);
    this.view.spotlight(view, hex(race.glow), 14);
    const stopAura = chargeAura(ctx);
    void view.anim.play('charge', { fade: 0.15 });
    this.view.impulse(view.chestWorld(), 0.06, 2);
    await this.wait(isHero ? 0.6 : 0.3);
    const img = isHero ? (this.portraits.peek(u.def.id, 'bust') ?? this.portraits.peek(u.def.id, 'face') ?? '') : (this.portraits.peek(u.def.id, 'face') ?? '');
    audio.sfx('cutIn');
    await this.hud.cutIn({
      name: u.def.name, title: u.def.title, ult: u.def.ultimate.name,
      quote: isHero ? (u.def as HeroDef).quote ?? '' : '', race: u.def.race, img, enemy: !isHero,
      dur: isHero ? 1.25 : u.isBoss ? 1.0 : 0.8,
    });
    stopAura();
    this.view.spotlight(null);
    void this.view.dim(0.35, 0.2);
    // ---- the strike itself
    await performAction(ctx);
    await this.applyEvents(res.post, 0.05);
    this.syncEnergy();
    await Promise.all([this.view.dim(0, 0.35), this.view.cameraHome(0.5)]);
    await this.flushDeaths();
    this.refreshOrder();
  }

  // ------------------------------------------------------------------ staging
  private makeCtx(res: ActionResult, ult: boolean): ActCtx {
    const actor = this.v(res.actor)!;
    const race = RACE_INFO[actor.unit.def.race];
    const groups = res.hits.map((g) => {
      const ids = new Set<number>();
      for (const e of g) if (e.t === 'damage' && !e.counter && !e.dot) ids.add(e.dst);
      return [...ids].map((id) => this.v(id)).filter((x): x is UnitView => !!x);
    });
    const targets = res.targets.map((id) => this.v(id)).filter((x): x is UnitView => !!x);
    return {
      v: this.view, actor, ab: res.ability, ult,
      focus: targets[0] ?? null, targets, groups, hits: res.hits.length,
      land: (i) => { void this.applyEvents(res.hits[i]); },
      col: hex(race.color), glow: hex(race.glow),
    };
  }

  /** keep every energy bar equal to the engine's value once an action has fully played out */
  private syncEnergy(): void {
    for (const u of this.battle.units) {
      const v = this.v(u.uid);
      if (v && v.energy !== u.energy) v.setEnergy(u.energy);
    }
  }

  private async stageAction(res: ActionResult): Promise<void> {
    const ctx = this.makeCtx(res, false);
    await performAction(ctx);
    await this.applyEvents(res.post, 0.04);
    this.syncEnergy();
    await this.flushDeaths();
    this.refreshOrder();
  }

  private async flushDeaths(): Promise<void> {
    if (!this.deaths.length) return;
    const d = this.deaths;
    this.deaths = [];
    await Promise.all(d);
  }

  // ------------------------------------------------------------------ events → visuals
  private async applyEvents(events: BattleEvent[], stagger = 0): Promise<void> {
    for (const e of events) {
      const delay = this.applyEvent(e);
      if (stagger && delay) await this.wait(stagger);
    }
    this.refreshCards();
  }

  /** returns true when the event produced something visible */
  private applyEvent(e: BattleEvent): boolean {
    const fx = this.view.fx;
    const top = (uid: number) => {
      const v = this.v(uid);
      return v ? this.view.project(v.topWorld()) : { x: this.view.w / 2, y: this.view.h / 2 };
    };
    const chestScr = (uid: number) => {
      const v = this.v(uid);
      return v ? this.view.project(v.chestWorld()) : { x: this.view.w / 2, y: this.view.h / 2 };
    };
    switch (e.t) {
      case 'damage': {
        const v = this.v(e.dst);
        if (!v) return false;
        v.setHp(e.hp, e.shield);
        const p = chestScr(e.dst);
        if (e.amount > 0 || e.absorbed > 0) {
          const cls = e.dot ? 'dot' : e.crit ? 'crit' : e.adv ? 'adv' : '';
          let text = e.amount > 0 ? String(e.amount) : '0';
          if (e.crit) text = `${text}<small>CRIT!</small>`;
          if (e.adv && !e.dot) text = `<em>▲</em>${text}`;
          this.hud.number(e.dst, p.x, p.y, text, `${cls} ${v.unit.side}`);
          if (e.absorbed > 0) this.hud.number(e.dst, p.x + 30, p.y + 18, `<small>-${e.absorbed}</small>`, 'absorb');
        }
        if (!e.dot) {
          v.flash(0xffffff, 1);
          if (!e.killed && v.anim.current !== 'charge') void v.anim.play('hit', { restart: true, fade: 0.05 });
          const src = this.v(e.src);
          const race = src ? RACE_INFO[src.unit.def.race] : null;
          const chest = v.chestWorld();
          fx.impact(chest, race ? hex(race.glow) : 0xffffff, {
            power: e.crit ? 1.7 : e.adv ? 1.2 : 0.85, crit: e.crit, color2: race ? hex(race.color) : undefined,
            dir: src ? chest.clone().sub(src.chestWorld()).setY(0) : undefined,
          });
          this.view.hitStop(e.crit ? 0.1 : e.adv ? 0.06 : 0.04);
          expr(v, e.killed ? 'ko' : 'hurt');
          if (!e.killed) void this.view.clock.wait(0.7).then(() => { if (!v.dead) expr(v, 'neutral'); });
          if (e.crit) { this.view.shake(0.3); this.view.impulse(chest, 0.1, 4); audio.sfx('crit', { volume: 0.8 }); }
          else audio.sfx(e.adv ? 'heavyHit' : 'hit', { volume: 0.55 });
          if (e.adv) audio.sfx('advantage', { volume: 0.35 });
        } else {
          v.flash(0xff6a20, 0.8);
          fx.particles.emit(10, { pos: v.chestWorld(), spread: 0.4, vel: v.chestWorld().set(0, 2, 0), color: 0xff8a30, color2: 0xff2000, life: [0.3, 0.6], size: [0.12, 0.22], shape: 'glow', intensity: 1.6 });
          fx.particles.emit(3, { pos: v.chestWorld(), spread: 0.3, vel: v.chestWorld().set(0, 1.2, 0), color: 0x2a2224, life: [0.5, 0.9], size: [0.2, 0.3], sizeEnd: 2, shape: 'smoke', blend: 'alpha', alpha: 0.4 });
          audio.sfx('fire', { volume: 0.4, pitch: 1.4 });
        }
        if (e.killed) this.deaths.push(this.killView(v));
        return true;
      }
      case 'heal': {
        const v = this.v(e.dst);
        if (!v) return false;
        v.setHp(e.hp);
        if (e.amount <= 0) return false;
        const p = chestScr(e.dst);
        this.hud.number(e.dst, p.x, p.y, `+${e.amount}`, 'heal');
        fx.particles.emit(14, { pos: v.feet().setY(0.3), spread: 0.5, spreadY: 0.2, vel: v.feet().set(0, 2.2, 0), color: 0x8affa0, color2: 0xffffff, life: [0.4, 0.8], size: [0.03, 0.06], shape: 'spark', intensity: 2 });
        fx.ring(v.feet(), 0x8affa0, 0.2, v.model.baseRadius * 2, 0.5);
        v.flash(0x8affa0, 0.5);
        audio.sfx('heal', { volume: 0.5 });
        return true;
      }
      case 'shield': {
        const v = this.v(e.dst);
        if (!v) return false;
        v.setHp(v.hp, e.shield);
        fx.dome(v.feet(), 0x9fd8ff, v.model.baseRadius * 1.9 + 0.3, 0.9);
        const p = top(e.dst);
        this.hud.pop(p.x, p.y, `SHIELD +${e.amount}`, 'shield');
        audio.sfx('shield', { volume: 0.45 });
        return true;
      }
      case 'status': {
        const v = this.v(e.dst);
        if (!v) return false;
        const u = v.unit;
        v.setStatuses(u.statuses);
        const p = top(e.dst);
        let text = '';
        let cls = e.kind as string;
        if (e.kind === 'buff') text = `${STAT_LABEL[e.stat ?? ''] ?? ''} UP`;
        else if (e.kind === 'debuff') text = `${STAT_LABEL[e.stat ?? ''] ?? ''} DOWN`;
        else if (e.kind === 'burn') text = 'BURN';
        else if (e.kind === 'stun') text = 'STUN';
        else if (e.kind === 'regen') text = 'REGEN';
        else cls = '';
        if (text) this.hud.pop(p.x, p.y - 14, text, cls);
        if (e.kind === 'buff' || e.kind === 'regen') { fx.aura(v.feet().setY(0.2), 0xffe27a, v.model.baseRadius, 8); audio.sfx('buff', { volume: 0.4 }); }
        if (e.kind === 'debuff' || e.kind === 'stun') { fx.particles.emit(10, { pos: v.topWorld(), spread: 0.3, vel: v.topWorld().set(0, -1.5, 0), color: 0xa46cf5, life: [0.4, 0.7], size: [0.08, 0.16] }); audio.sfx(e.kind === 'stun' ? 'stun' : 'debuff', { volume: 0.4 }); }
        return !!text;
      }
      case 'expire': {
        const v = this.v(e.dst);
        if (v) { v.setStatuses(v.unit.statuses); if (e.kind === 'shield') v.setHp(v.hp, this.battle.shieldOf(v.unit)); }
        return false;
      }
      case 'energy': {
        const v = this.v(e.dst);
        if (!v) return false;
        const was = v.energy;
        v.setEnergy(e.energy);
        if (v.unit.side === 'hero' && was < 100 && e.energy >= 100 && v.unit.alive) {
          audio.sfx('ultReady', { volume: 0.6 });
          fx.aura(v.feet().setY(0.2), hex(RACE_INFO[v.unit.def.race].color), v.model.baseRadius, 14);
        }
        if (e.delta < 0 && e.delta > -100) {
          const p = top(e.dst);
          this.hud.pop(p.x, p.y, `ENERGY ${e.delta}`, 'debuff');
        }
        return false;
      }
      case 'death':
        return false;
      case 'passive': {
        const p = top(e.src);
        this.hud.pop(p.x, p.y - 30, e.name, 'passive');
        const v = this.v(e.src);
        if (v) fx.aura(v.feet().setY(0.2), hex(RACE_INFO[v.unit.def.race].glow), v.model.baseRadius, 6);
        return true;
      }
      case 'survive': {
        const v = this.v(e.dst);
        if (v) { v.setHp(e.hp); fx.flare(v.chestWorld(), 0xb9f7ff, 2.5, 0.5); }
        const p = top(e.dst);
        this.hud.pop(p.x, p.y - 20, 'UNDYING!', 'survive');
        return true;
      }
      case 'stunned': {
        const p = top(e.dst);
        this.hud.pop(p.x, p.y - 10, 'STUNNED', 'stun');
        const v = this.v(e.dst);
        if (v) void v.anim.play('stunned', { restart: true });
        audio.sfx('stun', { volume: 0.4 });
        return true;
      }
      case 'counter': {
        const src = this.v(e.src);
        const dst = this.v(e.dst);
        if (src && dst) {
          void src.anim.play('thrust', { restart: true });
          fx.slash(dst.chestWorld(), Math.PI / 2, hex(RACE_INFO[src.unit.def.race].color), 1.2, 0.3, 0.25);
          const p = top(e.src);
          this.hud.pop(p.x, p.y - 20, 'COUNTER', 'passive');
          audio.sfx('slash', { volume: 0.6, pitch: 1.3 });
        }
        return true;
      }
      case 'execute': {
        const p = top(e.dst);
        this.hud.pop(p.x, p.y - 10, 'EXECUTE!', 'execute');
        this.view.flash('#ff2a3a', 0.35, 0.3);
        return true;
      }
      case 'cleanse': {
        const v = this.v(e.dst);
        if (v) { v.setStatuses(v.unit.statuses); fx.burst(v.chestWorld(), 0xffffff, 14, 3, 0.18); }
        const p = top(e.dst);
        this.hud.pop(p.x, p.y - 10, 'CLEANSE', 'heal');
        return true;
      }
      case 'spawn':
        return false;
    }
    return false;
  }

  private async killView(v: UnitView): Promise<void> {
    if (v.dead) return;
    audio.sfx('death', { volume: 0.6 });
    // the blow that ends the battle lands with a heavier finisher sting
    const b = this.battle;
    if (v.unit.side === 'enemy' && !b.living('enemy').length && b.wave + 1 >= b.waveCount) audio.sfx('finisher');
    else if (v.unit.isBoss) audio.sfx('finisher', { volume: 0.8 });
    const p = v.chestWorld();
    const color = hex(RACE_INFO[v.unit.def.race].glow);
    expr(v, 'ko');
    const done = v.die();
    await this.wait(0.5);
    const fx = this.view.fx;
    fx.particles.emit(26, { pos: p, spread: 0.5, vel: p.clone().set(0, 2.2, 0), speed: 1, color, color2: 0xffffff, life: [0.6, 1.2], size: [0.025, 0.05], drag: 0.8, shape: 'spark', intensity: 2.2 });
    fx.particles.emit(8, { pos: v.feet().setY(0.3), spread: 0.5, spreadY: 0.2, vel: p.clone().set(0, 0.8, 0), color: 0x3a3440, life: [0.8, 1.4], size: [0.3, 0.5], sizeEnd: 2.4, shape: 'smoke', blend: 'alpha', alpha: 0.45 });
    fx.ring(v.feet(), color, 0.3, v.model.baseRadius * 2.6, 0.6);
    fx.light(p, color, 10, 0.5);
    await done;
    this.refreshOrder();
  }

  dispose(): void {
    this.finished = true;
    this.offTap?.();
    if (this.decide) { const d = this.decide; this.decide = null; d({ kind: 'abort' }); }
    this.pauseEl?.remove();
    this.hud.dispose();
    if (this.stage.view === this.view) this.stage.setView(null);
    this.view.dispose();
  }
}
