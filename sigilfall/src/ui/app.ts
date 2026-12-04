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
import { el, fmt, sleep } from './dom';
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
  private veil: HTMLElement;
  private screen: Screen | null = null;
  private lastCounts: Record<string, number> = {};
  section: Section = 'adventure';
  private screens: Partial<Record<Section, Screen>> = {};
  private inBattle = false;

  constructor(game: Game, stage: Stage, portraits: Portraits, menu: MenuView, ui: HTMLElement) {
    this.ui = ui;
    this.ctx = { game, stage, portraits, menu, app: this };
    this.shell = el('div', 'screen shell');
    this.veil = el('div', 'veil');
    this.contentHost = el('div', 'content passthru');
    this.topbar = el('div', 'topbar');
    this.navbar = el('div', 'navbar');
    this.shell.append(this.veil, this.contentHost, this.topbar, this.navbar);
    this.buildTop();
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
  private buildTop(): void {
    this.topbar.innerHTML = `
      <div class="acct glass"><div class="lv"></div><div class="info"><div class="nm"><span>Sigilbearer</span><small></small></div><div class="pbar"><i></i></div></div></div>
      <div class="spacer"></div>
      <div class="curs">${(['starstone', 'gold', 'scroll'] as const).map((c) => `<div class="cur glass" data-c="${c}">${ICON[c]}<span></span></div>`).join('')}</div>
      <button class="icon-btn" data-a="settings" aria-label="Settings">${ICON.gear}</button>`;
    this.topbar.querySelector<HTMLButtonElement>('[data-a=settings]')!.onclick = () => { audio.sfx('tap'); openSettings(this.ctx); };
  }

  refreshTop(): void {
    const g = this.ctx.game;
    const max = g.level >= MAX_LEVEL;
    const xpPct = max ? 100 : Math.min(100, (g.data.exp / g.expNeeded) * 100);
    const q = <T extends HTMLElement>(sel: string) => this.topbar.querySelector<T>(sel)!;
    q('.acct .lv').textContent = String(g.level);
    q('.acct .nm small').textContent = max ? 'Lv MAX' : `EXP ${Math.floor(xpPct)}%`;
    q('.acct .pbar i').style.width = `${xpPct}%`;
    for (const c of ['starstone', 'gold', 'scroll'] as const) {
      const n = g.count(c);
      const chip = q(`.cur[data-c=${c}]`);
      chip.querySelector('span')!.textContent = fmt(n);
      if (this.lastCounts[c] !== undefined && this.lastCounts[c] !== n) {
        chip.classList.remove('bump');
        void chip.offsetWidth;
        chip.classList.add('bump');
      }
      this.lastCounts[c] = n;
    }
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
    const dock = el('nav', 'dock');
    for (const [id, label, icon] of items) {
      const b = el('button', `nav${id === 'adventure' ? ' center' : ''}`, `${id === 'adventure' ? '<div class="emb"></div>' : ''}<span class="ni">${icon}${id === 'summon' ? '<i class="badge hidden"></i>' : ''}</span><span class="nl">${label}</span>`);
      b.dataset.s = id;
      b.setAttribute('aria-label', label);
      b.onclick = () => {
        if (id === 'tower' && !this.towerUnlocked()) {
          audio.sfx('error');
          this.toast('The Spire of Ascension opens after clearing Adventure 1-3.', 'err');
          return;
        }
        if (id === this.section && this.screen) { audio.sfx('tap', { volume: 0.4 }); return; }
        audio.sfx('tab');
        this.go(id);
      };
      dock.appendChild(b);
    }
    this.navbar.appendChild(dock);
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
    // soft veil hides the 3D backdrop swap
    this.veil.classList.remove('on');
    void this.veil.offsetWidth;
    this.veil.classList.add('on');
    audio.music(section === 'summon' ? 'summon' : section === 'tower' ? 'tower' : 'adventure');
  }

  setShellVisible(on: boolean): void {
    this.shell.classList.toggle('hidden', !on);
  }

  // ------------------------------------------------------------------ feedback
  toast(text: string, kind: 'info' | 'err' | 'ok' = 'info'): void {
    for (const old of this.ui.querySelectorAll('.toast')) old.remove();
    const t = el('div', `toast ${kind}`, `${kind === 'err' ? ICON.info : kind === 'ok' ? ICON.check : ICON.sparkle}<span>${text}</span>`);
    this.ui.appendChild(t);
    setTimeout(() => t.remove(), 2700);
  }

  private levelUpToast(from: number, to: number): void {
    if (this.inBattle) return;
    audio.sfx('levelUp');
    this.toast(`Account Level Up! Lv ${from} → ${to} · every hero grows stronger.`, 'ok');
  }

  /**
   * Open a modal dialog. `panel` is the inner HTML of the dialog card; tapping the dimmed
   * backdrop closes it when `dismiss` is set.
   */
  modal(panel: string, o: { cls?: string; dismiss?: boolean; onClose?: () => void } = {}): { root: HTMLElement; card: HTMLElement; close(silent?: boolean): void } {
    const m = el('div', 'modal-back', `<div class="panel orn dialog ${o.cls ?? ''}">${panel}</div>`);
    const card = m.firstElementChild as HTMLElement;
    let open = true;
    const close = (silent = false) => {
      if (!open) return;
      open = false;
      if (!silent) audio.sfx('panelClose');
      m.classList.add('out');
      m.style.pointerEvents = 'none';
      setTimeout(() => m.remove(), 180);
      o.onClose?.();
    };
    if (o.dismiss !== false) m.addEventListener('pointerdown', (e) => { if (e.target === m) close(); });
    for (const b of m.querySelectorAll<HTMLButtonElement>('[data-a=close]')) b.onclick = () => close();
    this.ui.appendChild(m);
    audio.sfx('panelOpen', { volume: 0.7 });
    return { root: m, card, close };
  }

  confirm(title: string, body: string, ok = 'Confirm', danger = false): Promise<boolean> {
    return new Promise((resolve) => {
      let answered = false;
      const d = this.modal(`
        <div class="p-head"><div class="h-title">${title}</div><div class="orn-line"></div></div>
        <div class="p-body"><div class="note">${body}</div></div>
        <div class="p-foot"><button class="btn soft" data-a="no">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-a="yes">${ok}</button></div>`,
      { cls: 'center', onClose: () => { if (!answered) resolve(false); } });
      const done = (v: boolean) => { answered = true; audio.sfx(v ? 'confirm' : 'back'); d.close(true); resolve(v); };
      d.root.querySelector<HTMLButtonElement>('[data-a=no]')!.onclick = () => done(false);
      d.root.querySelector<HTMLButtonElement>('[data-a=yes]')!.onclick = () => done(true);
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
    const title = target.kind === 'stage' ? `<span class="num">${target.stage.id}</span> · ${target.stage.name}` : `Spire Floor <span class="num">${target.floor}</span>`;
    // brief loading card while the battlefield is built
    const load = el('div', 'battle-load', `<div class="bl"><div class="kicker">${ICON.swords} ${target.kind === 'stage' ? `${target.stage.boss ? 'Boss Stage' : 'Stage'} ${target.stage.id}` : 'Spire of Ascension'}</div><div class="h-title">${target.kind === 'stage' ? target.stage.name : `Floor <span class="num">${target.floor}</span>`}</div><div class="sig">${SIGIL_SVG}</div></div>`);
    this.ui.appendChild(load);
    await sleep(60);
    const isBoss = target.kind === 'stage' ? target.stage.boss : towerFloor(target.floor).boss;
    const ctrl = new BattleController(this.ctx.stage, this.ctx.portraits, host, {
      title,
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
    load.classList.add('out');
    setTimeout(() => load.remove(), 360);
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
    ctrl.hud.clearBanner();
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

  /** Team editor (Formation in "manage" mode) opened from Characters. */
  async editTeam(): Promise<void> {
    this.setShellVisible(false);
    const f = new FormationScreen(this.ctx, [], '', { manage: true });
    this.ui.appendChild(f.root);
    f.mount();
    const saved = await f.result;
    f.unmount();
    this.setShellVisible(true);
    this.go(this.section);
    if (saved) this.toast('Team saved.', 'ok');
  }

  async story(lines: DialogueLine[]): Promise<void> {
    this.setShellVisible(false);
    await playDialogue(this.ctx, lines, this.ui);
    this.setShellVisible(true);
    audio.music('adventure');
  }
}

/** The emblem used for loading spinners and the title backdrop. */
export const SIGIL_SVG = `<svg viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="#ffe39a" stroke-width="1.6"><circle cx="50" cy="50" r="46" opacity=".55"/><circle cx="50" cy="50" r="38" stroke-dasharray="2 4"/><path d="M50 8 86 71H14Z" opacity=".8"/><path d="M50 92 14 29h72Z" opacity=".8"/><circle cx="50" cy="50" r="15"/></g><path d="M50 36l3.6 10.4L64 50l-10.4 3.6L50 64l-3.6-10.4L36 50l10.4-3.6z" fill="#fff3c4"/></svg>`;

function chapterTheme(s: StageDef) {
  return CHAPTERS.find((c) => c.id === s.chapter)?.theme ?? 'verdant';
}

export function heroName(id: string): string {
  return getHero(id).name;
}
