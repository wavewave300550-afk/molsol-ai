import { BattleEngine } from '../battle/BattleEngine';
import { buildBattleUnits } from '../battle/setup';
import type { ActionResult, BattleEvent, BattleOutcome, BattleUnit } from '../battle/types';
import type { AudioSystem } from '../core/audio';
import { createRng, randomSeed } from '../core/rng';
import type { StageDef, TeamSlot } from '../core/types';
import { TEST_TUNING } from '../data/balance/testBalance';
import { RACES } from '../data/races';
import { BattleScene } from '../render/scenes/BattleScene';
import { BattleHUD } from '../ui/battle/BattleHUD';
import { h, pressable, toast } from '../ui/dom';
import { icon } from '../ui/icons';
import { openModal, type ModalHandle } from '../ui/modal';

type PlayerChoice = { kind: 'attack'; target: string } | { kind: 'auto' } | { kind: 'end' };

export interface BattleHost {
  uiRoot: HTMLElement;
  canvas: HTMLCanvasElement;
  audio: AudioSystem;
  portrait(defId: string): string;
  /** The player's saved team. */
  team: readonly TeamSlot[];
  outlines: boolean;
  auto: boolean;
  setAuto(on: boolean): void;
  /** Called once when the player leaves the battle. */
  onExit(result: { stage: StageDef; outcome: BattleOutcome | 'retreat'; next?: 'retry' | 'next' }): void;
}

const BUFF_COLORS = { atk: 0xffb3b3, def: 0x9fd3ff, spd: 0xffe08a, dmgBonus: 0xffa060, dmgReduction: 0xc9b5ff } as const;

/**
 * Runs one battle: asks the engine what happens, plays it back in 3D and the
 * HUD, and collects player input (tap enemy = normal attack, tap portrait =
 * ultimate, Auto toggle).
 */
export class BattleController {
  readonly engine: BattleEngine;
  readonly scene: BattleScene;
  readonly hud: BattleHUD;
  private auto: boolean;
  private paused = false;
  private pauseWaiters: Array<() => void> = [];
  private choiceResolve: ((c: PlayerChoice) => void) | null = null;
  private awaiting: BattleUnit | null = null;
  private busy = false;
  private ultQueue: string[] = [];
  private finished = false;
  private disposed = false;
  private pointerStart: { x: number; y: number } | null = null;
  private pauseModal: ModalHandle | null = null;

  constructor(
    readonly stage: StageDef,
    accountLevel: number,
    private readonly host: BattleHost,
    seed = randomSeed(),
  ) {
    this.engine = new BattleEngine(buildBattleUnits(stage, accountLevel, host.team), TEST_TUNING, createRng(seed));
    this.scene = new BattleScene(this.engine.units, stage.arena, host.outlines);
    this.scene.sfxHandler = (name) => host.audio.play(name);
    this.auto = host.auto;
    this.hud = new BattleHUD(this.engine, this.scene, host.portrait, `${stage.label} · ${stage.name}`, {
      onPause: () => this.openPause(),
      onToggleAuto: () => this.toggleAuto(),
      onPortraitTap: (uid) => this.requestUltimate(uid),
      onEnemyTap: (uid) => this.chooseTarget(uid),
    });
    this.hud.setAuto(this.auto);
    host.uiRoot.append(this.hud.el);
    host.canvas.addEventListener('pointerdown', this.onPointerDown);
    host.canvas.addEventListener('pointerup', this.onPointerUp);
  }

  /** Must be called after the HUD is in the DOM so the camera can frame around it. */
  layout(): void {
    const band = this.hud.measureBands();
    this.scene.setHudBand(band.top, band.bottom);
  }

  frame(): void {
    this.hud.update();
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------

  private onPointerDown = (e: PointerEvent) => {
    this.pointerStart = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e: PointerEvent) => {
    const s = this.pointerStart;
    this.pointerStart = null;
    if (!s || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 14) return;
    const rect = this.host.canvas.getBoundingClientRect();
    const uid = this.scene.pick(e.clientX - rect.left, e.clientY - rect.top, 'enemy');
    if (uid) this.chooseTarget(uid);
  };

  private chooseTarget(uid: string): void {
    if (!this.choiceResolve || this.busy || this.paused) return;
    const t = this.engine.unit(uid);
    if (!t.alive || t.side !== 'enemy') return;
    if (this.awaiting && !this.engine.validTargets(this.awaiting).includes(t)) return;
    this.host.audio.play('tap');
    const resolve = this.choiceResolve;
    this.choiceResolve = null;
    resolve({ kind: 'attack', target: uid });
  }

  private requestUltimate(uid: string): void {
    if (this.finished || this.paused) return;
    const u = this.engine.unit(uid);
    if (!u.alive) return;
    if (!this.engine.isUltimateReady(u)) {
      this.host.audio.play('locked');
      toast(this.host.uiRoot, `${u.name}: Energy ${Math.floor(u.energy)}/${this.engine.energyMax}`, 1100);
      return;
    }
    if (this.ultQueue.includes(uid)) return;
    this.host.audio.play('confirm');
    this.ultQueue.push(uid);
    this.hud.setQueued(uid, true);
    // Waiting for input: fire right away (the current turn keeps waiting).
    if (this.choiceResolve && !this.busy) void this.runQueuedUltimatesWhileWaiting();
  }

  private async runQueuedUltimatesWhileWaiting(): Promise<void> {
    this.busy = true;
    this.hud.setAwaiting(null);
    this.scene.setTargetable([]);
    await this.processUltimateQueue();
    this.busy = false;
    if (this.engine.outcome() && this.choiceResolve) {
      const r = this.choiceResolve;
      this.choiceResolve = null;
      r({ kind: 'end' });
      return;
    }
    if (this.awaiting && this.choiceResolve) this.showAwaiting(this.awaiting);
  }

  private toggleAuto(): void {
    this.auto = !this.auto;
    this.host.setAuto(this.auto);
    this.hud.setAuto(this.auto);
    if (this.auto && this.choiceResolve && !this.busy) {
      const r = this.choiceResolve;
      this.choiceResolve = null;
      r({ kind: 'auto' });
    }
  }

  private showAwaiting(u: BattleUnit): void {
    this.hud.setAwaiting(u);
    this.scene.setTargetable(this.engine.validTargets(u).map((x) => x.uid));
  }

  private waitForChoice(u: BattleUnit): Promise<PlayerChoice> {
    this.awaiting = u;
    this.showAwaiting(u);
    this.host.audio.play('turn');
    return new Promise((resolve) => {
      this.choiceResolve = resolve;
    });
  }

  // -------------------------------------------------------------------------
  // Pause
  // -------------------------------------------------------------------------

  private openPause(): void {
    if (this.finished || this.paused) return;
    this.paused = true;
    this.scene.tweens.timeScale = 0;
    const body = h('div', { class: 'result' });
    const btns = h('div', { class: 'btns' });
    const resume = pressable(h('button', { class: 'btn btn-mint', text: 'Resume' }), () => this.pauseModal?.close(), 'back');
    const retreat = pressable(h('button', { class: 'btn btn-cream', text: 'Retreat' }), () => {
      this.pauseModal?.close();
      this.exit('retreat');
    });
    body.append(h('div', { class: 'msg', text: 'พักการต่อสู้ · ถอยทัพจะออกจากด่านโดยไม่บันทึกผล' }), btns);
    btns.append(resume, retreat);
    this.pauseModal = openModal(this.host.uiRoot, {
      title: 'Paused',
      ribbon: 'blue',
      body,
      onClose: () => {
        this.pauseModal = null;
        this.resume();
      },
    });
  }

  private resume(): void {
    this.paused = false;
    this.scene.tweens.timeScale = 1;
    const w = this.pauseWaiters;
    this.pauseWaiters = [];
    for (const fn of w) fn();
  }

  private gate(): Promise<void> {
    if (!this.paused) return Promise.resolve();
    return new Promise((r) => this.pauseWaiters.push(r));
  }

  // -------------------------------------------------------------------------
  // Main loop
  // -------------------------------------------------------------------------

  async run(): Promise<void> {
    this.hud.refresh();
    await this.scene.tweens.wait(0.5);
    await this.playEvents(this.engine.start());

    while (!this.engine.outcome() && !this.disposed) {
      await this.gate();
      await this.processUltimateQueue();
      if (this.engine.outcome() || this.disposed) break;

      const { unit, events } = this.engine.nextActor();
      for (const ev of events) if (ev.type === 'round') this.hud.setRound(ev.round);
      if (!unit) break;
      this.scene.setActive(unit.uid);
      this.hud.refresh();
      await this.playEvents(this.engine.beginTurn(unit));
      if (this.engine.outcome() || this.disposed) break;

      let result: ActionResult | null = null;
      if (unit.side === 'player') {
        if (this.auto) this.queueReadyUltimates();
        await this.processUltimateQueue();
        if (this.engine.outcome() || this.disposed || !unit.alive) {
          this.engine.endTurn(unit);
          continue;
        }
        let target: string | null = null;
        if (!this.auto) {
          const choice = await this.waitForChoice(unit);
          this.awaiting = null;
          this.hud.setAwaiting(null);
          this.scene.setTargetable([]);
          if (choice.kind === 'end' || this.disposed) break;
          if (choice.kind === 'attack') target = choice.target;
        }
        await this.gate();
        if (this.auto && target === null) {
          this.queueReadyUltimates();
          await this.processUltimateQueue();
          if (this.engine.outcome() || this.disposed) break;
        }
        result = this.engine.performNormal(unit, target ?? this.engine.autoTarget(unit));
      } else {
        await this.scene.tweens.wait(0.25);
        result = this.engine.isUltimateReady(unit)
          ? this.engine.performUltimate(unit, this.engine.autoTarget(unit))
          : this.engine.performNormal(unit, this.engine.autoTarget(unit));
      }
      await this.playAction(result);
      await this.playEvents(this.engine.endTurn(unit));
      this.hud.refresh();
      await this.scene.tweens.wait(0.12);
    }

    if (this.disposed) return;
    this.scene.setActive(null);
    this.hud.setAwaiting(null);
    this.scene.setTargetable([]);
    this.hud.refresh();
    const outcome = this.engine.outcome();
    if (outcome) await this.showResult(outcome);
  }

  private queueReadyUltimates(): void {
    for (const p of this.engine.alive('player')) {
      if (this.engine.isUltimateReady(p) && !this.ultQueue.includes(p.uid)) {
        this.ultQueue.push(p.uid);
        this.hud.setQueued(p.uid, true);
      }
    }
  }

  /** Player ultimates are extra actions; they do not use up a turn. */
  private async processUltimateQueue(): Promise<void> {
    while (this.ultQueue.length && !this.engine.outcome() && !this.disposed) {
      await this.gate();
      const uid = this.ultQueue.shift()!;
      this.hud.setQueued(uid, false);
      const u = this.engine.unit(uid);
      if (!this.engine.isUltimateReady(u)) continue;
      const result = this.engine.performUltimate(u, this.engine.autoTarget(u));
      await this.playAction(result);
      this.hud.refresh();
    }
  }

  // -------------------------------------------------------------------------
  // Playback
  // -------------------------------------------------------------------------

  private splitGroups(events: BattleEvent[]): BattleEvent[][] {
    const groups: BattleEvent[][] = [];
    for (const ev of events) {
      if (ev.type === 'skill' || groups.length === 0) groups.push([ev]);
      else groups[groups.length - 1].push(ev);
    }
    return groups;
  }

  private colorFor(u: BattleUnit): number {
    return Number.parseInt(RACES[u.race].color.slice(1), 16);
  }

  /**
   * Applies one group of events to the scene and HUD. `fromPassive` shows the
   * small energy gains of passives (other energy changes only move the bars).
   */
  private applyImpact(events: BattleEvent[], fromPassive = false): string[] {
    const deaths: string[] = [];
    let anyHit = false;
    let anyAdv = false;
    for (const ev of events) {
      switch (ev.type) {
        case 'damage': {
          const t = this.engine.unit(ev.target);
          this.scene.hit(ev.target, ev.advantage || ev.slot === 'ultimate');
          this.hud.damage(ev.target, ev.amount, ev.advantage, t.side, ev.absorbed);
          anyHit = true;
          anyAdv ||= ev.advantage;
          break;
        }
        case 'heal':
          this.scene.heal(ev.target);
          this.hud.heal(ev.target, ev.amount);
          this.host.audio.play('heal');
          break;
        case 'buff':
          this.scene.buff(ev.target, BUFF_COLORS[ev.stat]);
          this.hud.buff(ev.target, ev.stat, ev.percent, ev.stacks, ev.maxStacks);
          this.host.audio.play('buff');
          break;
        case 'shield':
          this.scene.shieldFlash(ev.target);
          this.hud.note(ev.target, `SHIELD +${ev.amount}`, 'shield');
          this.host.audio.play('shield');
          break;
        case 'taunt':
          this.scene.tauntLink(ev.source, ev.target);
          this.hud.note(ev.target, 'TAUNTED', 'taunt');
          this.host.audio.play('taunt');
          break;
        case 'energy':
          if (fromPassive && ev.gain) this.hud.note(ev.unit, `EN +${ev.gain}`, 'energy');
          break;
        case 'death':
          deaths.push(ev.unit);
          break;
        default:
          break;
      }
    }
    if (anyHit) this.host.audio.play(anyAdv ? 'hitAdv' : 'hit');
    this.syncStatus();
    this.hud.refresh();
    return deaths;
  }

  /** Shield bubbles follow the engine state (shields absorb, expire or end with the unit). */
  private syncStatus(): void {
    for (const u of this.engine.units) this.scene.setShield(u.uid, u.alive && this.engine.shieldTotal(u) > 0);
  }

  private async playAction(result: ActionResult): Promise<void> {
    const actor = this.engine.unit(result.actor);
    const [main, ...rest] = this.splitGroups(result.events);
    const skill = actor.skills[result.slot === 'ultimate' ? 'ultimate' : 'normal'];
    const isUlt = result.slot === 'ultimate';
    const color = this.colorFor(actor);
    this.scene.setActive(actor.uid);

    if (isUlt) {
      this.host.audio.play('ult');
      const charge = this.scene.movesFor(actor.uid)?.ultCharge(this.scene, actor.uid) ?? this.scene.ultimateCharge(actor.uid, color);
      await Promise.all([this.hud.cutIn(actor, skill.name), charge]);
    }

    const damageTargets = [...new Set(main.filter((e) => e.type === 'damage').map((e) => (e as { target: string }).target))];
    const allyTargets = [...new Set(main.filter((e) => e.type === 'heal' || e.type === 'buff').map((e) => (e as { target: string }).target))];
    let deaths: string[] = [];
    const impact = () => {
      deaths = this.applyImpact(main);
    };

    const moves = this.scene.movesFor(actor.uid);
    if (moves && damageTargets.length > 0) {
      if (isUlt) {
        await moves.ultRelease(this.scene, actor.uid, damageTargets, impact);
      } else {
        await moves.normal(this.scene, actor.uid, damageTargets[0], impact);
      }
    } else if (damageTargets.length === 0) {
      await this.scene.supportCast(actor.uid, allyTargets.length ? allyTargets : [actor.uid], 0xc4f2e1, impact);
    } else if (damageTargets.length === 1 && skill.style === 'melee') {
      this.host.audio.play('swing');
      await this.scene.meleeAttack(actor.uid, damageTargets[0], color, impact, isUlt);
    } else if (damageTargets.length === 1 && skill.style === 'ranged') {
      this.host.audio.play('whoosh');
      await this.scene.rangedAttack(actor.uid, damageTargets[0], color, impact, isUlt);
    } else {
      this.host.audio.play('whoosh');
      await this.scene.magicAttack(actor.uid, damageTargets, color, impact, isUlt);
    }

    if (deaths.length) {
      this.host.audio.play('death');
      await Promise.all(deaths.map((d) => this.scene.die(d)));
    }
    if (isUlt) await this.scene.cameraReset();

    for (const group of rest) await this.playEvents(group);
    this.hud.refresh();
  }

  /** Passive skills and other non-action events. */
  private async playEvents(events: BattleEvent[]): Promise<void> {
    for (const group of this.splitGroups(events)) {
      const head = group[0];
      if (head.type === 'skill' && head.slot === 'passive') {
        const u = this.engine.unit(head.unit);
        this.hud.skillName(u.uid, head.name, 'passive');
        await this.scene.tweens.wait(0.15);
        const deaths = this.applyImpact(group, true);
        for (const d of deaths) await this.scene.die(d);
        await this.scene.tweens.wait(0.45);
      } else {
        this.applyImpact(group);
      }
    }
  }

  // -------------------------------------------------------------------------
  // End
  // -------------------------------------------------------------------------

  private async showResult(outcome: Exclude<BattleOutcome, null>): Promise<void> {
    this.finished = true;
    const win = outcome === 'victory';
    this.host.audio.play(win ? 'victory' : 'defeat');
    if (win) this.scene.cheer('player');
    await this.scene.tweens.wait(win ? 0.9 : 0.6);

    const body = h('div', { class: `result ${win ? 'win' : 'lose'}` });
    body.append(
      h('div', { class: 'big', text: win ? 'Victory!' : 'Defeat' }),
      h('div', {
        class: 'msg',
        text: win
          ? this.stage.mode === 'tower'
            ? `ผ่าน ${this.stage.label} แล้ว! ชั้นถัดไปเปิดแล้ว`
            : `ผ่านด่าน ${this.stage.label} แล้ว!`
          : 'ลองใช้ Ultimate และโจมตีเผ่าที่ชนะทางดูอีกครั้งนะ',
      }),
    );
    const btns = h('div', { class: 'btns' });
    const home = pressable(h('button', { class: 'btn btn-cream', html: `${icon('back')}<span>Menu</span>` }), () => this.exit(outcome));
    btns.append(home);
    if (win) {
      btns.append(pressable(h('button', { class: 'btn btn-pink', html: `<span>Next</span>${icon('adventure')}` }), () => this.exit(outcome, 'next'), 'confirm'));
    } else {
      btns.append(pressable(h('button', { class: 'btn btn-mint', html: `${icon('auto')}<span>Retry</span>` }), () => this.exit(outcome, 'retry'), 'confirm'));
    }
    body.append(btns);
    openModal(this.host.uiRoot, { title: win ? 'Stage Clear' : 'Try Again', ribbon: win ? 'gold' : 'purple', body, closable: false });
  }

  private exited = false;
  private exit(outcome: BattleOutcome | 'retreat', next?: 'retry' | 'next'): void {
    if (this.exited) return;
    this.exited = true;
    this.finished = true;
    for (const layer of this.host.uiRoot.querySelectorAll('.modal-layer')) layer.remove();
    this.host.onExit({ stage: this.stage, outcome, next });
  }

  dispose(): void {
    this.disposed = true;
    if (this.choiceResolve) {
      const r = this.choiceResolve;
      this.choiceResolve = null;
      r({ kind: 'end' });
    }
    this.resume();
    this.host.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.host.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.hud.el.remove();
    this.scene.dispose();
  }
}
