import * as THREE from 'three';
import { EventBus } from './EventBus';
import type { GameEvents } from './events';
import { Quality, isMobileDevice, type QualityLevel } from './Quality';
import { clamp, smoothstep } from './math';
import { Renderer } from '../render/Renderer';
import { CameraRig } from '../render/CameraRig';
import { cutoutUniforms } from '../render/materials';
import { Input } from '../input/Input';
import { Audio } from '../audio/Audio';
import { UI, type RunSummary } from '../ui/UI';
import type { World } from '../world/World';
import { HubWorld } from '../world/HubWorld';
import { DungeonWorld } from '../world/DungeonWorld';
import { Grimoires } from '../content/registries';

export type GameState = 'loading' | 'title' | 'playing' | 'paused' | 'transition' | 'dead' | 'summary';

const STORAGE_KEY = 'tomebound:settings';
const lead = new THREE.Vector3();
const view = new THREE.Vector3();

interface Settings {
  quality?: QualityLevel;
  muted?: boolean;
}

function loadSettings(): Settings {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Settings;
  } catch {
    return {};
  }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Top-level orchestrator: owns the renderer, camera, input, audio and UI,
 * the active world, the game state machine and the main loop. Worlds and
 * entities reach shared services through it (`world.game.audio`, …).
 */
export class Game {
  readonly events = new EventBus<GameEvents>();
  readonly quality: Quality;
  readonly renderer: Renderer;
  readonly cameraRig = new CameraRig();
  readonly input: Input;
  readonly audio = new Audio();
  readonly ui: UI;
  world: World | null = null;
  state: GameState = 'loading';
  /** The grimoire the mage carries (selection UI comes with more grimoires). */
  equippedGrimoire = 'apprentice-codex';

  private last = 0;
  private hitStopTime = 0;
  private slowTime = 0;
  private slowDuration = 1;
  private slowScale = 1;
  private damagePulse = 0;
  private dimensionId: string | null = null;
  private run = { kills: 0, damageDealt: 0, damageTaken: 0 };
  private width = 1;
  private height = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    const settings = loadSettings();
    if (!Grimoires.has(this.equippedGrimoire)) this.equippedGrimoire = Grimoires.all()[0].id;
    this.quality = new Quality(settings.quality ?? 'auto');
    this.renderer = new Renderer(canvas, this.quality);
    this.input = new Input(canvas);
    if (settings.muted) this.audio.setMuted(true);
    if (isMobileDevice() && matchMedia('(pointer: coarse)').matches) this.input.useDevice('touch');
    this.ui = new UI(this);
    this.ui.fade(true);
    this.ui.setHudVisible(false);
    this.input.onDeviceChange = (d) => this.ui.setDevice(d);
    this.ui.setDevice(this.input.device);
    this.quality.onResolutionChange = () => this.renderer.resize(this.width, this.height);

    window.addEventListener('resize', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch') this.input.useDevice('touch');
        this.audio.unlock();
      },
      { capture: true },
    );
    window.addEventListener('keydown', () => this.audio.unlock(), { capture: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.state === 'playing') this.pause();
        else this.audio.suspend(true);
      } else if (this.state !== 'paused') this.audio.suspend(false);
    });
    this.onResize();
    this.listen();
  }

  private listen(): void {
    this.events.on('damage', ({ target, info, amount }) => {
      if (target.team === 'player') {
        this.run.damageTaken += amount;
        this.damagePulse = Math.min(1, this.damagePulse + 0.35 + amount / 50);
      } else if (info.source?.team === 'player' && target.team === 'enemy') {
        this.run.damageDealt += amount;
      }
    });
    this.events.on('death', ({ entity }) => {
      if (entity.team === 'enemy') this.run.kills++;
    });
    this.events.on('player:died', () => this.onPlayerDied());
  }

  /* ---------------------------------------------------------------- start --- */

  async start(): Promise<void> {
    this.last = performance.now();
    requestAnimationFrame(this.frame);
    await this.loadWorld(() => new HubWorld(this));
    // title framing: hold the camera on the portal
    const hub = this.world as HubWorld;
    this.cameraRig.override = hub.portal.root.position.clone().setY(1.5);
    this.cameraRig.overrideZoom = 0.95;
    this.cameraRig.snap(this.cameraRig.override);
    hub.player.controllable = false;
    this.input.enabled = false;
    this.state = 'title';
    this.ui.fade(false);
    this.ui.showTitle(true);
    // debug / testing shortcuts: ?play skips the title, ?dungeon jumps straight in
    const params = new URLSearchParams(location.search);
    if (params.has('play') || params.has('dungeon')) this.begin();
    if (params.has('dungeon')) this.enterDimension(params.get('dungeon') || 'sunken-athenaeum');
  }

  /** Leave the title screen. */
  begin(): void {
    if (this.state !== 'title' || !this.world) return;
    this.audio.unlock();
    this.audio.setMood('hub');
    this.audio.play('uiClick');
    this.ui.showTitle(false);
    this.ui.setHudVisible(true);
    this.cameraRig.override = null;
    this.world.player.controllable = true;
    this.input.enabled = true;
    this.input.reset();
    this.state = 'playing';
    this.events.emit('world:enter', { kind: this.world.kind, name: this.world.displayName, subtitle: this.world.subtitle });
  }

  /* -------------------------------------------------------- world changes --- */

  private async loadWorld(make: () => World): Promise<void> {
    const old = this.world;
    this.world = null;
    old?.dispose();
    const w = make();
    w.build();
    this.cameraRig.override = null;
    this.cameraRig.zoom = w.cameraZoom;
    this.cameraRig.snap(w.player.position);
    const extras = w instanceof DungeonWorld ? w.prewarmModels() : [];
    await w.prewarm(this.renderer.gl, this.cameraRig.camera, extras);
    this.ui.bindWorld(w);
    for (const poi of w.pointsOfInterest()) this.ui.addLabel(poi.pos, poi.title, poi.subtitle);
    this.hitStopTime = 0;
    this.slowTime = 0;
    this.damagePulse = 0;
    this.world = w;
    // one real frame under the fader compiles shadow variants as well
    this.renderer.render(w.scene, this.cameraRig.camera, 0);
  }

  private async transition(make: () => World, after?: () => void): Promise<void> {
    if (this.state === 'transition' || this.state === 'loading') return;
    this.state = 'transition';
    this.input.enabled = false;
    this.input.reset();
    this.ui.touch.reset();
    this.ui.showPause(false);
    this.ui.showDeath(false);
    this.audio.suspend(false);
    this.ui.fade(true);
    await wait(560);
    try {
      await this.loadWorld(make);
    } catch (err) {
      console.error('Failed to load world', err);
    }
    const w = this.world;
    if (!w) return;
    this.audio.setMood(w.kind === 'hub' ? 'hub' : 'dungeon');
    this.audio.setMusicIntensity(0);
    await wait(120);
    this.ui.fade(false);
    this.state = 'playing';
    this.input.enabled = true;
    this.events.emit('world:enter', { kind: w.kind, name: w.displayName, subtitle: w.subtitle });
    after?.();
  }

  enterDimension(id: string): void {
    this.dimensionId = id;
    this.run = { kills: 0, damageDealt: 0, damageTaken: 0 };
    this.audio.play('portal');
    void this.transition(() => new DungeonWorld(this, id));
  }

  /** Called by the dungeon's exit portal after the boss falls. */
  completeDimension(id: string, name: string, time: number): void {
    this.events.emit('dimension:cleared', { id, name, time });
    const summary: RunSummary = { name, time, ...this.run };
    this.dimensionId = null;
    this.audio.play('portal');
    void this.transition(
      () => new HubWorld(this),
      () => {
        this.state = 'summary';
        this.input.enabled = false;
        setTimeout(() => this.ui.showVictory(summary), 900);
      },
    );
  }

  closeSummary(): void {
    if (this.state !== 'summary') return;
    this.audio.play('uiClick');
    this.ui.showVictory(null);
    this.state = 'playing';
    this.input.enabled = true;
    this.input.reset();
  }

  returnToHub(): void {
    this.audio.play('uiClick');
    this.dimensionId = null;
    void this.transition(() => new HubWorld(this));
  }

  /** Give up the current dimension from the pause menu. */
  abandon(): void {
    if (this.state !== 'paused' || this.world?.kind !== 'dungeon') return;
    this.returnToHub();
  }

  retry(): void {
    this.audio.play('uiClick');
    const id = this.dimensionId;
    if (!id) {
      this.returnToHub();
      return;
    }
    this.run = { kills: 0, damageDealt: 0, damageTaken: 0 };
    void this.transition(() => new DungeonWorld(this, id));
  }

  private onPlayerDied(): void {
    if (this.state !== 'playing') return;
    this.state = 'dead';
    this.input.enabled = false;
    this.ui.touch.reset();
    this.slowMotion(0.3, 1.6);
    this.audio.setMusicIntensity(0);
    setTimeout(() => {
      if (this.state === 'dead') this.ui.showDeath(true);
    }, 2000);
  }

  /* ---------------------------------------------------------------- pause --- */

  togglePause(): void {
    if (this.state === 'playing') this.pause();
    else if (this.state === 'paused') this.resume();
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.reset();
    this.ui.touch.reset();
    this.ui.showPause(true);
    this.audio.suspend(true);
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.ui.showPause(false);
    this.audio.suspend(false);
    this.audio.play('uiClick');
    this.input.reset();
  }

  setQuality(level: QualityLevel): void {
    this.quality.set(level);
    this.renderer.applyQuality();
    this.saveSettings();
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
    this.saveSettings();
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ quality: this.quality.choice, muted: this.audio.muted } satisfies Settings));
    } catch {
      /* private mode */
    }
  }

  /* ----------------------------------------------------------- game feel --- */

  /** Freeze gameplay for a few frames on heavy hits. */
  hitStop(duration: number): void {
    this.hitStopTime = Math.max(this.hitStopTime, Math.min(duration, 0.14));
  }

  /** Slow time down, easing back to normal over `duration` seconds. */
  slowMotion(scale: number, duration: number): void {
    this.slowScale = scale;
    this.slowTime = duration;
    this.slowDuration = duration;
  }

  /* ----------------------------------------------------------------- loop --- */

  private onResize = (): void => {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.renderer.resize(this.width, this.height);
    this.cameraRig.resize(this.width, this.height);
    this.ui.resize(this.width, this.height);
  };

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const raw = clamp((now - this.last) / 1000, 0, 0.25);
    this.last = now;
    const dt = Math.min(raw, 1 / 30);
    this.input.poll();
    if (this.input.wasPressed('pause')) {
      this.input.consume('pause');
      if (this.state === 'summary') this.closeSummary();
      else this.togglePause();
    }

    const w = this.world;
    const paused = this.state === 'paused';
    if (w) {
      if (!paused) {
        if (this.state === 'playing') this.quality.sample(raw);
        let scale = 1;
        if (this.hitStopTime > 0) {
          this.hitStopTime -= dt;
          scale = 0.04;
        }
        if (this.slowTime > 0) {
          this.slowTime -= dt;
          const k = 1 - this.slowTime / this.slowDuration;
          scale *= this.slowScale + (1 - this.slowScale) * smoothstep(0.35, 1, k);
        }
        w.update(dt * scale);
        this.cameraRig.zoom = w.cameraZoom;
        const p = w.player;
        lead.set(p.velocity.x, 0, p.velocity.z).multiplyScalar(0.2);
        if (lead.lengthSq() > 4) lead.setLength(2);
        this.cameraRig.update(dt, p.position, lead);
        this.updateGrade(dt, w);
      }
      this.updateCutout(w);
      const pixelScale = this.cameraRig.pixelScale(this.renderer.drawingBufferHeight);
      w.fx.setParticleScale(pixelScale);
      this.renderer.render(w.scene, this.cameraRig.camera, paused ? 0 : dt);
    }
    this.ui.update(paused ? 0 : raw, w);
    this.audio.update();
    this.input.endFrame();
  };

  /** See-through circle around the player for walls between them and the camera. */
  private updateCutout(w: World): void {
    const cam = this.cameraRig.camera;
    const p = w.player;
    view.set(p.position.x, p.position.y + 1, p.position.z);
    const depth = -view.clone().applyMatrix4(cam.matrixWorldInverse).z;
    view.project(cam);
    cutoutUniforms.uCutCenter.value.set(view.x * 0.5 + 0.5, view.y * 0.5 + 0.5);
    cutoutUniforms.uCutDepth.value = depth;
    cutoutUniforms.uCutAspect.value = this.width / Math.max(1, this.height);
    cutoutUniforms.uCutRadius.value = this.width < this.height ? 0.12 : 0.16;
    cutoutUniforms.uCutEnabled.value = w.kind === 'dungeon' && p.alive ? 1 : 0;
  }

  /** Post-process grade: damage pulse, low-health heartbeat, death desaturation. */
  private updateGrade(dt: number, w: World): void {
    const g = this.renderer.grade.uniforms;
    this.damagePulse = Math.max(0, this.damagePulse - dt * 2.2);
    const p = w.player;
    const hpf = p.hp / p.maxHp;
    let low = 0;
    if (p.alive && hpf < 0.3) low = (0.3 - hpf) * 1.2 * (0.6 + 0.4 * Math.sin(w.time * 6));
    g.uDamage.value = Math.min(0.75, this.damagePulse * 0.55 + low);
    const targetSat = p.alive ? 1 : 0.25;
    g.uSaturation.value += (targetSat - g.uSaturation.value) * Math.min(1, dt * 2);
  }
}
