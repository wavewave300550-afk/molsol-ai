import { GAME_TITLE } from '../config/game';
import { AudioSystem } from '../core/audio';
import { SaveStore } from '../core/save';
import type { StageDef } from '../core/types';
import { allCharacters, getCharacter, getEnemy, teamSlots } from '../data/roster';
import { PLACEHOLDER_ENEMIES } from '../data/test/placeholderEnemies';
import { findStage } from '../data/test/testStages';
import { PortraitRenderer } from '../render/portraits';
import { RenderSystem } from '../render/RenderSystem';
import { HubScene } from '../render/scenes/HubScene';
import { h, setUiAudio, toast } from '../ui/dom';
import { icon, installIconDefs } from '../ui/icons';
import { AppShell } from '../ui/screens/AppShell';
import { openRaceChart } from '../ui/screens/RaceChartModal';
import { openSettingsModal } from '../ui/screens/SettingsModal';
import { BattleController } from './BattleController';
import type { GameContext } from './context';

/** Top-level game: owns the renderer, save, audio, menu shell and battles. */
export class Game implements GameContext {
  readonly save = new SaveStore();
  readonly audio = new AudioSystem();
  readonly render: RenderSystem;
  readonly uiRoot: HTMLElement;
  hub!: HubScene;
  private portraits: PortraitRenderer;
  private portraitUrls = new Map<string, string>();
  private shell!: AppShell;
  private battle: BattleController | null = null;
  private curtain: HTMLElement;
  private transitioning = false;

  constructor(root: HTMLElement) {
    installIconDefs();
    setUiAudio(this.audio);
    this.render = new RenderSystem(root);
    this.uiRoot = h('div', { class: 'ui-root' });
    root.append(this.uiRoot);
    this.curtain = h('div', { class: 'curtain', html: `<div class="emblem">${icon('sparkle')}</div>` });
    root.append(this.curtain);
    this.portraits = new PortraitRenderer(this.render.renderer);
    this.applySettings();
    this.save.changed.on('change', () => this.applySettings());
  }

  private applySettings(): void {
    const s = this.save.get().settings;
    this.audio.setEnabled(s.sound);
    this.audio.setVolume(s.volume);
    if (this.render) this.render.setQuality(s.quality);
    const outlines = s.quality === 'high';
    if (this.hub && this.hub.outlinesOn !== outlines) this.hub.setOutlines(outlines);
    this.battle?.scene.setOutlines(outlines);
  }

  async boot(progress: (k: number) => void): Promise<void> {
    const chars = allCharacters();
    const enemyIds = PLACEHOLDER_ENEMIES.map((e) => e.id);
    const total = chars.length + enemyIds.length + 2;
    let done = 0;
    const step = async () => {
      done++;
      progress(done / total);
      await new Promise((r) => setTimeout(r, 0));
    };

    await document.fonts?.ready;
    await step();
    for (const c of chars) {
      this.portrait(c.id);
      await step();
    }
    for (const id of enemyIds) {
      this.portrait(id);
      await step();
    }
    this.hub = new HubScene(chars, this.save.get().settings.quality === 'high');
    this.render.setScene(this.hub);
    this.shell = new AppShell(this);
    this.uiRoot.append(this.shell.el);
    this.shell.show('adventure', true);
    await step();
    this.render.onFrame(() => this.battle?.frame());
    this.exposeDebug();
  }

  portrait(defId: string): string {
    let url = this.portraitUrls.get(defId);
    if (!url) {
      const isChar = allCharacters().some((c) => c.id === defId);
      const def = isChar ? getCharacter(defId) : getEnemy(defId);
      url = this.portraits.get(defId, def.model, def.race);
      this.portraitUrls.set(defId, url);
    }
    return url;
  }

  toast(message: string): void {
    toast(this.uiRoot, message);
  }

  openSettings(): void {
    openSettingsModal(this.uiRoot, this.save, { onReset: () => this.shell.refresh(), onLevelChange: () => this.shell.refresh() });
  }

  openRaceChart(): void {
    openRaceChart(this.uiRoot);
  }

  // -------------------------------------------------------------------------
  // Battles
  // -------------------------------------------------------------------------

  private async curtainClose(): Promise<void> {
    this.curtain.classList.add('closed');
    this.audio.play('whoosh');
    await new Promise((r) => setTimeout(r, 520));
  }

  private async curtainOpen(): Promise<void> {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    this.curtain.classList.remove('closed');
    await new Promise((r) => setTimeout(r, 500));
  }

  startBattle(stage: StageDef): void {
    if (this.transitioning || this.battle) return;
    this.transitioning = true;
    void (async () => {
      await this.curtainClose();
      this.shell.setVisible(false);
      const s = this.save.get();
      const battle = new BattleController(stage, s.accountLevel, {
        uiRoot: this.uiRoot,
        canvas: this.render.canvas,
        audio: this.audio,
        portrait: (id) => this.portrait(id),
        team: teamSlots(s.team),
        outlines: s.settings.quality === 'high',
        auto: s.settings.autoBattle,
        setAuto: (on) => this.save.update((d) => void (d.settings.autoBattle = on)),
        onExit: (res) => this.endBattle(res),
      });
      this.battle = battle;
      this.render.setScene(battle.scene);
      battle.layout();
      await this.curtainOpen();
      this.transitioning = false;
      void battle.run();
    })();
  }

  private endBattle(res: { stage: StageDef; outcome: 'victory' | 'defeat' | 'retreat' | null; next?: 'retry' | 'next' }): void {
    if (res.outcome === 'victory') {
      this.save.update((d) => {
        if (res.stage.mode === 'adventure' && !d.clearedStages.includes(res.stage.id)) d.clearedStages.push(res.stage.id);
        if (res.stage.mode === 'tower') d.towerHighest = Math.max(d.towerHighest, Number(res.stage.id.slice(6)));
      });
    }
    let nextStage: StageDef | undefined;
    if (res.next === 'retry') nextStage = res.stage;
    if (res.next === 'next') nextStage = this.nextStageAfter(res.stage);

    this.transitioning = true;
    void (async () => {
      await this.curtainClose();
      const b = this.battle;
      this.battle = null;
      b?.dispose();
      this.render.setScene(this.hub);
      this.shell.setVisible(true);
      this.shell.refresh();
      this.transitioning = false;
      if (nextStage) {
        this.startBattleAfterCurtain(nextStage);
      } else {
        await this.curtainOpen();
      }
    })();
  }

  /** Chains straight into the next battle while the curtain is closed. */
  private startBattleAfterCurtain(stage: StageDef): void {
    this.curtain.classList.remove('closed');
    this.startBattle(stage);
  }

  private nextStageAfter(stage: StageDef): StageDef | undefined {
    if (stage.mode === 'tower') return findStage(`tower-${Number(stage.id.slice(6)) + 1}`);
    const parts = stage.id.split('-');
    return findStage(`${parts[0]}-${parts[1]}-${Number(parts[2]) + 1}`);
  }

  // -------------------------------------------------------------------------
  // Debug hooks for automated mobile checks
  // -------------------------------------------------------------------------

  private exposeDebug(): void {
    (window as unknown as { __game: unknown }).__game = {
      title: GAME_TITLE,
      perf: () => ({ fps: this.render.fps, frameMs: this.render.frameMs, cpuMs: this.render.cpuMs, ...this.render.info(), pixelRatio: this.render.pixelRatio }),
      state: () => ({
        tab: this.shell.tab,
        inBattle: !!this.battle,
        battle: this.battle
          ? {
              stage: this.battle.stage.id,
              round: this.battle.engine.round,
              outcome: this.battle.engine.outcome(),
              actor: this.battle.engine.actor?.uid ?? null,
              units: this.battle.engine.units.map((u) => ({ uid: u.uid, name: u.name, side: u.side, race: u.race, level: u.level, boss: u.boss, hp: u.hp, max: u.stats.hp, energy: u.energy, alive: u.alive })),
            }
          : null,
        save: this.save.get(),
      }),
      screenOf: (uid: string) => {
        if (!this.battle) return null;
        const p = this.battle.scene.toScreen(uid, 0.5);
        const r = this.render.canvas.getBoundingClientRect();
        return { x: p.x + r.left, y: p.y + r.top };
      },
    };
  }
}
