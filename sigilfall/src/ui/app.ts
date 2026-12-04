/**
 * App: owns the menu shell (top bar + five-section navigation), switches screens,
 * and runs the story → formation → battle → results flow.
 */
import { audio } from '../audio/audio';
import { MAX_LEVEL } from '../data/balance';
import { CHAPTERS, getStage, nextStageId, stageEnemies, type DialogueLine, type StageDef } from '../data/campaign';
import { getHero } from '../data/heroes';
import { TOWER_FLOORS, towerFloor } from '../data/tower';
import type { EnemyEntry, HeroEntry } from '../battle/types';
import type { Game, RewardSummary } from '../game/state';
import type { Portraits } from '../render/portraits';
import type { Stage } from '../render/stage';
import { BattleController, type BattleOutcome } from '../scenes/battle/battleController';
import type { MenuView } from '../scenes/menuView';
import { el, fmt } from './dom';
import { ICON } from './icons';
import { AdventureScreen } from './screens/adventure';
import { CharactersScreen } from './screens/characters';
import { playDialogue } from './screens/dialogue';
import { FormationScreen } from './screens/formation';
import { InventoryScreen } from './screens/inventory';
import { showResults } from './screens/results';
import { openSettings } from './screens/settings';
import { SummonScreen } from './screens/summon';
import { TitleScreen } from './screens/title';
import { TowerScreen } from './screens/tower';

export interface Screen {
  root: HTMLElement;
  mount(): void;
  unmount(): void;
  refresh?(): void;
}

export type Section = 'summon' | 'characters' | 'adventure' | 'tower' | 'inventory';

export interface Ctx {
  game: Game;
  stage: Stage;
  portraits: Portraits;
  menu: MenuView;
  app: App;
}

export type BattleTarget = { kind: 'stage'; stage: StageDef } | { kind: 'tower'; floor: number };

export class App {
  readonly ctx: Ctx;
  private ui: HTMLElement;
  private shell: HTMLElement;
  private topbar: HTMLElement;
  private navbar: HTMLElement;
  private contentHost: HTMLElement;
  private screen: Screen | null = null;
  section: Section = 'adventure';
  private screens: Partial<Record<Section, Screen>> = {};
  private inBattle = false;

  constructor(game: Game, stage: Stage, portraits: Portraits, menu: MenuView, ui: HTMLElement) {
    this.ui = ui;
    this.ctx = { game, stage, portraits, menu, app: this };
    this.shell = el('div', 'screen shell');
    this.contentHost = el('div', 'content passthru');
    this.topbar = el('div', 'topbar');
    this.navbar = el('div', 'navbar');
    this.shell.append(this.contentHost, this.topbar, this.navbar);
    this.buildNav();
    game.on('change', () => this.refreshTop());
    game.on('levelUp', ({ from, to }) => this.levelUpToast(from, to));
  }

  // ------------------------------------------------------------------ boot
  showTitle(): void {
    const t = new TitleScreen(this.ctx, () => {
      t.unmount();
      this.enterMenus();
    });
    this.ui.appendChild(t.root);
    t.mount();
  }

  private enterMenus(): void {
    this.ui.appendChild(this.shell);
    this.refreshTop();
    this.go('adventure');
  }

  // ------------------------------------------------------------------ top bar / nav
  refreshTop(): void {
    const g = this.ctx.game;
    const xpPct = g.level >= MAX_LEVEL ? 100 : Math.min(100, (g.data.exp / g.expNeeded) * 100);
    this.topbar.innerHTML = `
      <div class="acct"><div class="lv">${g.level}</div><div><div class="nm">Sigilbearer <span class="muted" style="font-size:.7rem">Lv ${g.level}${g.level >= MAX_LEVEL ? ' MAX' : ''}</span></div><div class="xp"><i style="width:${xpPct}%"></i></div></div></div>
      <div class="spacer"></div>
      <div class="cur" data-c="starstone">${ICON.starstone}<span>${fmt(g.count('starstone'))}</span></div>
      <div class="cur" data-c="gold">${ICON.gold}<span>${fmt(g.count('gold'))}</span></div>
      <div class="cur" data-c="scroll">${ICON.scroll}<span>${fmt(g.count('scroll'))}</span></div>
      <button class="icon-btn" data-a="settings" aria-label="Settings">${ICON.gear}</button>`;
    this.topbar.querySelector<HTMLButtonElement>('[data-a=settings]')!.onclick = () => { audio.sfx('tap'); openSettings(this.ctx); };
    this.navbar.querySelector('[data-s=tower]')?.classList.toggle('locked', !this.towerUnlocked());
    const canSummon = !!g.summonCost(1);
    this.navbar.querySelector('[data-s=summon] .badge')?.classList.toggle('hidden', !canSummon);
  }

  towerUnlocked(): boolean {
    return this.ctx.game.isCleared('1-3');
  }

  private buildNav(): void {
    const items: [Section, string, string][] = [
      ['summon', 'Summon', ICON.navSummon],
      ['characters', 'Characters', ICON.navChars],
      ['adventure', 'Adventure', ICON.navAdventure],
      ['tower', 'Tower', ICON.navTower],
      ['inventory', 'Inventory', ICON.navInventory],
    ];
    for (const [id, label, icon] of items) {
      const b = el('button', `nav${id === 'adventure' ? ' center' : ''}`, `${id === 'adventure' ? '<div class="emb"></div>' : ''}${icon}<span>${label}</span>${id === 'summon' ? '<i class="badge hidden"></i>' : ''}`);
      b.dataset.s = id;
      b.onclick = () => {
        if (id === 'tower' && !this.towerUnlocked()) {
          audio.sfx('error');
          this.toast('The Spire of Ascension opens after clearing Adventure 1-3.');
          return;
        }
        audio.sfx('tab');
        this.go(id);
      };
      this.navbar.appendChild(b);
    }
  }

  go(section: Section): void {
    if (this.screen) this.screen.unmount();
    this.section = section;
    for (const b of this.navbar.querySelectorAll<HTMLElement>('.nav')) b.classList.toggle('on', b.dataset.s === section);
    let s = this.screens[section];
    if (!s) {
      const c = this.ctx;
      s = section === 'adventure' ? new AdventureScreen(c)
        : section === 'summon' ? new SummonScreen(c)
        : section === 'characters' ? new CharactersScreen(c)
        : section === 'tower' ? new TowerScreen(c)
        : new InventoryScreen(c);
      this.screens[section] = s;
    }
    this.contentHost.innerHTML = '';
    this.contentHost.appendChild(s.root);
    this.screen = s;
    s.mount();
    this.ctx.stage.setView(this.ctx.menu);
    audio.music(section === 'summon' ? 'summon' : section === 'tower' ? 'tower' : 'adventure');
  }

  setShellVisible(on: boolean): void {
    this.shell.classList.toggle('hidden', !on);
  }

  // ------------------------------------------------------------------ feedback
  toast(text: string): void {
    const t = el('div', 'toast', text);
    this.ui.appendChild(t);
    setTimeout(() => t.remove(), 2500);
  }

  private levelUpToast(from: number, to: number): void {
    if (this.inBattle) return;
    audio.sfx('levelUp');
    this.toast(`Account Level Up! Lv ${from} → ${to} — every hero grows stronger.`);
  }

  confirm(title: string, body: string, ok = 'Confirm', danger = false): Promise<boolean> {
    return new Promise((resolve) => {
      const m = el('div', 'modal-back', `<div class="panel ornate small"><h2>${title}</h2><p style="font-size:.85rem;line-height:1.4">${body}</p>
        <div class="row"><button class="btn ghost" data-a="no">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-a="yes">${ok}</button></div></div>`);
      const done = (v: boolean) => { audio.sfx(v ? 'confirm' : 'back'); m.remove(); resolve(v); };
      m.querySelector<HTMLButtonElement>('[data-a=no]')!.onclick = () => done(false);
      m.querySelector<HTMLButtonElement>('[data-a=yes]')!.onclick = () => done(true);
      this.ui.appendChild(m);
    });
  }

  overlay(node: HTMLElement): void {
    this.ui.appendChild(node);
  }

  // ------------------------------------------------------------------ battle flow
  /** Story (if any) → formation → battle → results. */
  async startBattle(target: BattleTarget, skipFormation = false): Promise<void> {
    const g = this.ctx.game;
    const enemies: EnemyEntry[][] = target.kind === 'stage' ? stageEnemies(target.stage) : towerFloor(target.floor).waves;
    if (target.kind === 'stage' && target.stage.intro && !g.hasSeen(`intro:${target.stage.id}`)) {
      this.setShellVisible(false);
      await playDialogue(this.ctx, target.stage.intro, this.ui);
      g.markSeen(`intro:${target.stage.id}`);
      this.setShellVisible(true);
    }
    if (!skipFormation) {
      this.setShellVisible(false);
      const f = new FormationScreen(this.ctx, enemies, target.kind === 'stage' ? `${target.stage.id} · ${target.stage.name}` : `Spire Floor ${target.floor}`);
      this.ui.appendChild(f.root);
      f.mount();
      const go = await f.result;
      f.unmount();
      f.root.remove();
      if (!go) {
        this.setShellVisible(true);
        this.go(this.section);
        return;
      }
    }
    await this.runBattle(target, enemies);
  }

  private async runBattle(target: BattleTarget, enemies: EnemyEntry[][]): Promise<void> {
    const g = this.ctx.game;
    this.setShellVisible(false);
    this.screen?.unmount();
    this.inBattle = true;
    const heroes: HeroEntry[] = [];
    g.data.team.forEach((id, slot) => { if (id) heroes.push({ heroId: id, slot, level: g.level, stars: g.stars(id) }); });
    const host = el('div', 'screen battle-host');
    this.ui.appendChild(host);
    const isBoss = target.kind === 'stage' ? target.stage.boss : towerFloor(target.floor).boss;
    const ctrl = new BattleController(this.ctx.stage, this.ctx.portraits, host, {
      title: target.kind === 'stage' ? `${target.stage.id} · ${target.stage.name}` : `Spire of Ascension · Floor ${target.floor}`,
      theme: target.kind === 'stage' ? chapterTheme(target.stage) : 'tower',
      heroes, waves: enemies,
      seed: (Date.now() ^ (g.data.stats.battles * 2654435761)) >>> 0,
      music: target.kind === 'tower' ? 'tower' : 'battle',
      tutorial: target.kind === 'stage' && target.stage.id === '1-1' && !g.isCleared('1-1'),
      auto: g.data.settings.auto, speed: g.data.settings.speed,
      onSettings: (auto, speed) => g.updateSettings({ auto, speed }),
    });
    void isBoss;
    const dbg = (window as unknown as { sigilfall?: Record<string, unknown> }).sigilfall;
    if (dbg) dbg.battle = ctrl;
    let outcome: BattleOutcome = 'lose';
    try {
      outcome = await ctrl.run();
    } catch (e) {
      console.error('battle failed', e);
    }
    const won = outcome === 'win';
    let reward: RewardSummary | null = null;
    if (outcome !== 'retreat') reward = target.kind === 'stage' ? g.completeStage(target.stage.id, won) : g.completeTower(target.floor, won);
    this.inBattle = false;

    let next: 'next' | 'retry' | 'menu' | 'formation' = 'menu';
    if (outcome !== 'retreat') {
      next = await showResults(this.ctx, host, { won, reward, target, hasNext: this.hasNext(target) });
    }
    ctrl.dispose();
    host.remove();

    // outro story after a first clear
    if (won && target.kind === 'stage' && target.stage.outro && !g.hasSeen(`outro:${target.stage.id}`)) {
      this.ctx.stage.setView(this.ctx.menu);
      await playDialogue(this.ctx, target.stage.outro, this.ui);
      g.markSeen(`outro:${target.stage.id}`);
    }
    this.setShellVisible(true);
    this.refreshTop();
    if (next === 'retry') return this.startBattle(target, true);
    if (next === 'formation') return this.startBattle(target, false);
    if (next === 'next') {
      const nt = this.nextTarget(target);
      if (nt) return this.startBattle(nt);
    }
    this.go(target.kind === 'stage' ? 'adventure' : 'tower');
  }

  private hasNext(t: BattleTarget): boolean {
    return !!this.nextTarget(t);
  }

  private nextTarget(t: BattleTarget): BattleTarget | null {
    const g = this.ctx.game;
    if (t.kind === 'stage') {
      const n = nextStageId(t.stage.id);
      return n && g.isStageUnlocked(n) ? { kind: 'stage', stage: getStage(n) } : null;
    }
    const f = g.data.tower + 1;
    return f <= TOWER_FLOORS && f === t.floor + 1 ? { kind: 'tower', floor: f } : null;
  }

  async story(lines: DialogueLine[]): Promise<void> {
    this.setShellVisible(false);
    await playDialogue(this.ctx, lines, this.ui);
    this.setShellVisible(true);
    audio.music('adventure');
  }
}

function chapterTheme(s: StageDef) {
  return CHAPTERS.find((c) => c.id === s.chapter)?.theme ?? 'verdant';
}

export function heroName(id: string): string {
  return getHero(id).name;
}
