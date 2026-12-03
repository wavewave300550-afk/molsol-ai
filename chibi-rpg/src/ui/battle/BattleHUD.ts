import type { BattleEngine } from '../../battle/BattleEngine';
import type { BattleUnit } from '../../battle/types';
import { hasRaceAdvantage, RACES } from '../../data/races';
import type { BattleScene } from '../../render/scenes/BattleScene';
import { formatNumber, h, pressable } from '../dom';
import { icon, raceIcon } from '../icons';

export interface HudCallbacks {
  onPause(): void;
  onToggleAuto(): void;
  onPortraitTap(uid: string): void;
  onEnemyTap(uid: string): void;
}

interface Tag {
  el: HTMLElement;
  hp: HTMLElement;
  trail: HTMLElement;
  shield: HTMLElement;
  taunt: HTMLElement;
  stacks: HTMLElement;
}

interface Card {
  el: HTMLElement;
  hp: HTMLElement;
  hpBar: HTMLElement;
  shield: HTMLElement;
  en: HTMLElement;
}

/** Floater labels for buffs (dmgReduction lowers damage taken). */
const BUFF_LABEL: Record<string, string> = {
  atk: 'ATK ▲',
  def: 'DEF ▲',
  spd: 'SPD ▲',
  dmgBonus: 'DMG ▲',
  dmgReduction: 'DMG TAKEN ▼',
};

/**
 * Battle overlay. Reads the engine for numbers and the scene for screen
 * positions. Normal attacks: tap an enemy. Ultimates: tap a portrait card.
 * There are deliberately no separate Normal / Ultimate buttons.
 */
export class BattleHUD {
  readonly el: HTMLElement;
  private tags = new Map<string, Tag>();
  private cards = new Map<string, Card>();
  private hints = new Map<string, HTMLElement>();
  private turnOrder: HTMLElement;
  private roundEl: HTMLElement;
  private prompt: HTMLElement;
  private floaters: HTMLElement;
  private autoBtn: HTMLElement;
  private queued = new Set<string>();

  constructor(
    private readonly engine: BattleEngine,
    private readonly scene: BattleScene,
    private readonly portrait: (defId: string) => string,
    stageName: string,
    cb: HudCallbacks,
  ) {
    this.el = h('div', { class: 'battle-hud' });

    // top: pause · stage + round · auto
    const top = h('div', { class: 'bh-top' });
    const pause = pressable(h('button', { class: 'icon-btn interactive', html: icon('pause'), attrs: { 'aria-label': 'Pause' } }), () => cb.onPause());
    this.roundEl = h('span', { class: 'round', text: 'Round 1' });
    const stage = h('div', { class: 'bh-stage' }, h('span', { class: 'nm', text: stageName }), this.roundEl);
    this.autoBtn = pressable(h('button', { class: 'auto-btn interactive', html: `${icon('auto')}<span>AUTO</span>`, attrs: { 'aria-label': 'Auto battle' } }), () => cb.onToggleAuto(), 'toggle');
    top.append(pause, stage, this.autoBtn);

    this.turnOrder = h('div', { class: 'turn-order' });

    // tags above every unit
    const tagLayer = h('div', { class: 'utags' });
    for (const u of engine.units) {
      const hpFill = h('i');
      const trail = h('b');
      const shield = h('u');
      const bar = h('span', { class: 'bar' }, trail, hpFill, shield);
      const tag = h('div', { class: `utag ${u.side} ${u.boss ? 'boss' : ''}`, html: raceIcon(u.race) });
      const taunt = h('span', { class: 'badge taunt', text: '!', attrs: { title: 'Taunted' } });
      const stacks = h('span', { class: 'badge stacks' });
      tag.append(bar, taunt, stacks, h('span', { class: 'adv', text: '▲ ×1.25' }));
      if (u.side === 'enemy') {
        tag.classList.add('interactive');
        tag.addEventListener('click', () => cb.onEnemyTap(u.uid));
      }
      tagLayer.append(tag);
      this.tags.set(u.uid, { el: tag, hp: hpFill, trail, shield, taunt, stacks });
      if (u.side === 'enemy') {
        const hint = h('div', { class: 'tap-hint' });
        hint.style.display = 'none';
        tagLayer.append(hint);
        this.hints.set(u.uid, hint);
      }
    }

    this.prompt = h('div', { class: 'bh-prompt hidden' });

    // portraits (ultimate = tap the portrait when ready)
    const row = h('div', { class: 'portraits' });
    for (const u of engine.units.filter((x) => x.side === 'player')) {
      const hpI = h('i');
      const enI = h('i');
      const shieldU = h('u');
      const hpBar = h('div', { class: 'pbar hp' }, hpI, shieldU);
      const frame = h('div', { class: 'frame' }, h('img', { attrs: { src: portrait(u.defId), alt: u.name, draggable: 'false' } }), h('span', { class: 'race', html: raceIcon(u.race) }), h('span', { class: 'ult', text: 'ULT READY' }));
      frame.style.setProperty('--race-color', RACES[u.race].color);
      const card = h('button', { class: 'pcard interactive', attrs: { 'aria-label': `${u.name} ultimate` } }, frame, h('span', { class: 'nm', text: u.name }), hpBar, h('div', { class: 'pbar en' }, enI));
      pressable(card, () => cb.onPortraitTap(u.uid), null);
      row.append(card);
      this.cards.set(u.uid, { el: card, hp: hpI, hpBar, shield: shieldU, en: enI });
    }

    this.floaters = h('div', { class: 'floaters' });
    this.el.append(tagLayer, this.floaters, top, this.turnOrder, this.prompt, row);
    this.refresh();
  }

  /** Fraction of the screen covered by the HUD at the top and bottom. */
  measureBands(): { top: number; bottom: number } {
    const host = this.el.getBoundingClientRect();
    const order = this.turnOrder.getBoundingClientRect();
    const cards = (this.el.querySelector('.portraits') as HTMLElement).getBoundingClientRect();
    const hH = Math.max(1, host.height);
    return { top: (order.bottom - host.top + 6) / hH, bottom: (host.bottom - cards.top + 8) / hH };
  }

  setAuto(on: boolean): void {
    this.autoBtn.classList.toggle('on', on);
  }

  setRound(n: number): void {
    this.roundEl.textContent = `Round ${n}`;
  }

  setQueued(uid: string, on: boolean): void {
    if (on) this.queued.add(uid);
    else this.queued.delete(uid);
    this.refresh();
  }

  /** Waiting for the player to tap an enemy with this unit. */
  setAwaiting(actor: BattleUnit | null): void {
    if (actor) {
      this.prompt.innerHTML = `<b>${actor.name}</b> · แตะศัตรูเพื่อโจมตี`;
      this.prompt.classList.remove('hidden');
    } else {
      this.prompt.classList.add('hidden');
    }
    for (const u of this.engine.units) {
      if (u.side !== 'enemy') continue;
      const tag = this.tags.get(u.uid)!;
      tag.el.classList.toggle('show-adv', !!actor && u.alive && hasRaceAdvantage(actor.race, u.race));
      const hint = this.hints.get(u.uid)!;
      hint.style.display = actor && u.alive ? '' : 'none';
    }
  }

  refresh(): void {
    const active = this.engine.actor;
    for (const u of this.engine.units) {
      const tag = this.tags.get(u.uid)!;
      const pct = (u.hp / u.stats.hp) * 100;
      const shieldPct = Math.min(100, (this.engine.shieldTotal(u) / u.stats.hp) * 100);
      tag.hp.style.width = `${pct}%`;
      tag.trail.style.width = `${pct}%`;
      tag.shield.style.width = `${shieldPct}%`;
      tag.el.classList.toggle('dead', !u.alive);
      tag.el.classList.toggle('taunted', u.alive && this.engine.tauntedBy(u) !== null);
      const stacking = u.buffs.find((b) => b.maxStacks > 1);
      tag.el.classList.toggle('stacking', !!stacking && u.alive);
      if (stacking) {
        tag.stacks.textContent = `${stacking.stacks}`;
        tag.stacks.classList.toggle('max', stacking.stacks >= stacking.maxStacks);
      }
      const card = this.cards.get(u.uid);
      if (card) {
        card.hp.style.width = `${pct}%`;
        card.shield.style.width = `${shieldPct}%`;
        card.hpBar.classList.toggle('low', pct < 30);
        card.en.style.width = `${(u.energy / this.engine.energyMax) * 100}%`;
        card.el.classList.toggle('ready', this.engine.isUltimateReady(u));
        card.el.classList.toggle('queued', this.queued.has(u.uid));
        card.el.classList.toggle('dead', !u.alive);
        card.el.classList.toggle('active', active === u);
        const ult = card.el.querySelector('.ult');
        if (ult) ult.textContent = this.queued.has(u.uid) ? 'QUEUED' : 'ULT READY';
      }
    }
    this.renderTurnOrder();
  }

  private renderTurnOrder(): void {
    const list = this.engine.turnOrderPreview(7);
    this.turnOrder.innerHTML = '';
    list.forEach((u, i) => {
      if (i === 1) this.turnOrder.append(h('span', { class: 'sep' }));
      const el = h('div', { class: `to ${u.side} ${i === 0 && this.engine.actor ? 'now' : ''}` }, h('img', { attrs: { src: this.portrait(u.defId), alt: '', draggable: 'false' } }));
      this.turnOrder.append(el);
    });
  }

  /** Called every frame: keeps tags glued to the 3D units. */
  update(): void {
    for (const u of this.engine.units) {
      const tag = this.tags.get(u.uid)!;
      const p = this.scene.toScreen(u.uid, 1.05);
      tag.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`;
      const hint = this.hints.get(u.uid);
      if (hint && hint.style.display !== 'none') hint.style.transform = `translate(${p.x}px, ${p.y - 26}px) translate(-50%, -100%)`;
    }
  }

  // -------------------------------------------------------------------------
  // Floating feedback
  // -------------------------------------------------------------------------

  private floatAt(uid: string, k: number, el: HTMLElement, life = 1100): void {
    const p = this.scene.toScreen(uid, k);
    el.style.left = `${p.x + (Math.random() - 0.5) * 18}px`;
    el.style.top = `${p.y}px`;
    this.floaters.append(el);
    setTimeout(() => el.remove(), life);
  }

  damage(uid: string, amount: number, advantage: boolean, targetSide: 'player' | 'enemy', absorbed = 0): void {
    const el = h('div', { class: `dmg ${targetSide} ${advantage ? 'adv' : ''}`, text: formatNumber(amount) });
    if (absorbed > 0) el.append(h('small', { class: 'absorbed', text: `SHIELD −${formatNumber(absorbed)}` }));
    this.floatAt(uid, 0.75, el);
  }

  heal(uid: string, amount: number): void {
    this.floatAt(uid, 0.75, h('div', { class: 'dmg heal', text: `+${formatNumber(amount)}` }));
  }

  buff(uid: string, stat: string, percent: number, stacks = 1, maxStacks = 1): void {
    const label = BUFF_LABEL[stat] ?? `${stat.toUpperCase()} ▲`;
    const stackText = maxStacks > 1 ? ` (${stacks}/${maxStacks})` : '';
    this.floatAt(uid, 0.55, h('div', { class: `dmg buff ${stat}`, text: `${label}${percent}%${stackText}` }), 1300);
  }

  /** Small status floater (shield gained, taunted, energy gained). */
  note(uid: string, text: string, kind: 'shield' | 'taunt' | 'energy'): void {
    this.floatAt(uid, kind === 'taunt' ? 1.2 : 0.5, h('div', { class: `dmg buff note ${kind}`, text }), 1300);
  }

  skillName(uid: string, name: string, kind: 'passive' | 'normal' | 'enemy'): void {
    this.floatAt(uid, 1.35, h('div', { class: `skill-pop ${kind}`, text: name }), 1400);
  }

  /** Ultimate cut-in banner. */
  cutIn(unit: BattleUnit, skillName: string): Promise<void> {
    const layer = h('div', { class: 'cutin' });
    const band = h('div', { class: 'band' });
    band.append(
      h('div', { class: 'who' }, h('img', { attrs: { src: this.portrait(unit.defId), alt: '' } })),
      h('div', { class: 'words' }, h('div', { class: 'k', text: unit.side === 'player' ? 'ULTIMATE' : 'ENEMY ULTIMATE' }), h('div', { class: 's', text: skillName }), h('div', { class: 'n', text: unit.name })),
    );
    layer.append(h('div', { class: 'dim' }), band);
    this.el.append(layer);
    return new Promise((resolve) => {
      setTimeout(() => {
        layer.remove();
        resolve();
      }, 1050);
    });
  }

  hideTransient(): void {
    this.prompt.classList.add('hidden');
  }
}
