// The application controller: owns the game state, the 3D views, the combat sim and the
// mode / tool / selection state the UI reads. The UI (src/ui) implements UIHost and calls
// the public methods below; it never touches Three.js directly.
import * as THREE from 'three';
import { audio } from '../audio/audio';
import type { SfxName } from '../audio/api';
import { Sim, type Unit } from '../combat/sim';
import { ROOMS, SPECIES, TRAPS } from '../game/data';
import { Game, newGameState, type ChangeKind, type Result } from '../game/game';
import { idx, inWorld, isCoreTile, raidPath, roomAt } from '../game/grid';
import { applyRaid, type RaidSummary } from '../game/raid';
import type { Cost, GameState, RoomType, Settings, TrapType } from '../game/types';
import { generateWave, type WavePlan } from '../game/waves';
import { Tile } from '../game/types';
import { Controls } from '../input/controls';
import { DungeonView } from '../render/dungeonView';
import { Engine } from '../render/engine';
import { Overlay } from '../render/overlay';
import { Portraits } from '../render/portraits';
import { UnitsView } from '../render/unitsView';
import { Vfx } from '../render/vfx';
import { Presenter } from './presenter';
import * as store from './storage';

export type Mode = 'menu' | 'build' | 'combat' | 'result';

export type Tool =
  | { kind: 'none' }
  | { kind: 'dig'; brush: boolean }
  | { kind: 'fill' }
  | { kind: 'room'; room: RoomType; rot: number }
  | { kind: 'door' }
  | { kind: 'trap'; trap: TrapType }
  | { kind: 'deploy'; monster: number }
  | { kind: 'boss'; monster: number };

export type Selection =
  | { kind: 'none' }
  | { kind: 'room'; id: number }
  | { kind: 'trap'; id: number }
  | { kind: 'door'; id: number }
  | { kind: 'monster'; id: number }
  | { kind: 'unit'; id: number }
  | { kind: 'core' };

/** A pending placement awaiting confirmation (rooms, doors, traps). */
export interface Ghost {
  x: number;
  y: number;
  tiles: { x: number; y: number }[];
  ok: boolean;
  msg: string;
  cost: Cost | null;
  label: string;
}

export type AnnounceKind = 'wave' | 'elite' | 'hero' | 'warn' | 'combo' | 'info';

/** Implemented by the DOM UI. */
export interface UIHost {
  onMode(mode: Mode): void;
  /** game state changed (resources, layout, monsters, research, core, wave or everything) */
  onGame(kind: ChangeKind): void;
  onTool(): void;
  onSelect(): void;
  onGhost(): void;
  /** ~8 times per second during combat */
  onCombatTick(): void;
  announce(text: string, sub: string | undefined, kind: AnnounceKind): void;
  showResult(sum: RaidSummary): void;
  toast(msg: string, kind?: 'info' | 'error' | 'good'): void;
  onSettings(): void;
}

const nullUI: UIHost = {
  onMode() {}, onGame() {}, onTool() {}, onSelect() {}, onGhost() {}, onCombatTick() {}, announce() {}, showResult() {}, toast() {}, onSettings() {},
};

export class App {
  ui: UIHost = nullUI;
  engine: Engine;
  game: Game;
  settings: Settings;
  mode: Mode = 'menu';
  tool: Tool = { kind: 'none' };
  sel: Selection = { kind: 'none' };
  ghost: Ghost | null = null;
  sim: Sim | null = null;
  plan: WavePlan | null = null;
  speed: 1 | 2 = 1;
  paused = false;
  lastSummary: RaidSummary | null = null;
  slot: store.SlotId = 'auto';
  portraits: Portraits;
  /** true when saves are also kept in the viewer's claude.ai account */
  cloudReady = false;

  dungeon: DungeonView;
  units: UnitsView;
  vfx: Vfx;
  overlay: Overlay;
  controls: Controls;
  presenter: Presenter;

  private unsub: (() => void) | null = null;
  private clock = new THREE.Clock();
  private time = 0;
  private gameTime = 0;
  private tickAcc = 0;
  private saveTimer = 0;
  private overT = 0;
  private menuSpin = 0;
  private hidden = false;

  constructor(canvas: HTMLCanvasElement, overlayCanvas: HTMLCanvasElement) {
    this.settings = store.loadSettings();
    this.engine = new Engine(canvas, this.settings.quality);
    const latest = store.latestSlot();
    const st = latest ? store.loadSlot(latest.slot) : null;
    this.game = new Game(st ?? newGameState());
    if (latest && st) this.slot = latest.slot;
    this.dungeon = new DungeonView(this.engine, this.game);
    this.vfx = new Vfx(this.engine);
    this.units = new UnitsView(this.engine, this.vfx);
    this.overlay = new Overlay(overlayCanvas, this.engine);
    this.presenter = new Presenter(this);
    this.portraits = new Portraits();
    this.controls = new Controls(canvas, this);
    this.bindGame();
    this.applyAudioSettings();
    this.engine.iso.focus(16.5, 15.5, true);
    this.engine.iso.zoom = this.engine.iso.zoomGoal = 12;
    this.units.showPrep(this.game);
    document.addEventListener('visibilitychange', () => {
      this.hidden = document.hidden;
      if (document.hidden) { audio.suspend(); this.autosave(); } else audio.resume();
    });
    window.addEventListener('pagehide', () => this.autosave());
    // cloud saves (claude.ai artifact runtime): pull newer saves for the menu
    void store.syncFromCloud().then((changed) => {
      this.cloudReady = store.cloud.available;
      if (changed && this.mode === 'menu') {
        const latest2 = store.latestSlot();
        const st2 = latest2 ? store.loadSlot(latest2.slot) : null;
        if (latest2 && st2) { this.slot = latest2.slot; this.setGame(st2); }
      }
      this.ui.onSettings();
      if (this.mode === 'menu') this.ui.onMode('menu');
    });
    const loop = () => {
      requestAnimationFrame(loop);
      this.frame();
    };
    requestAnimationFrame(loop);
  }

  attachUI(ui: UIHost): void { this.ui = ui; ui.onMode(this.mode); ui.onGame('all'); }

  // ------------------------------------------------------------------ game lifecycle

  private bindGame(): void {
    this.unsub?.();
    this.unsub = this.game.on((k) => this.onGameChange(k));
  }

  private onGameChange(k: ChangeKind): void {
    if (k === 'layout' || k === 'core' || k === 'all') this.dungeon.rebuild();
    if (k === 'layout' || k === 'core' || k === 'all' || k === 'monsters' || k === 'research') this.refreshPath();
    if (this.mode === 'build' && (k === 'monsters' || k === 'layout' || k === 'all' || k === 'core' || k === 'research')) this.units.showPrep(this.game);
    if (k !== 'res') this.game.checkTutorial();
    this.refreshSelectionVisual();
    this.saveTimer = 1.5;
    this.ui.onGame(k);
  }

  private setGame(state: GameState): void {
    this.sim = null;
    this.game = new Game(state);
    this.dungeon.setGame(this.game);
    this.bindGame();
    this.dungeon.rebuild();
    this.units.showPrep(this.game);
    this.refreshPath();
    this.ui.onGame('all');
  }

  newGame(slot: store.SlotId = 'auto'): void {
    audio.unlock();
    this.slot = slot;
    this.setGame(newGameState());
    store.saveSlot(slot, this.game.s);
    this.enterBuild(true);
  }

  continueGame(): void {
    audio.unlock();
    const latest = store.latestSlot();
    if (latest) {
      const st = store.loadSlot(latest.slot);
      if (st) { this.slot = latest.slot; this.setGame(st); }
    }
    this.enterBuild(true);
  }

  loadSlot(slot: store.SlotId): boolean {
    audio.unlock();
    const st = store.loadSlot(slot);
    if (!st) { this.ui.toast('ไม่พบเซฟในช่องนี้', 'error'); return false; }
    this.slot = slot;
    this.setGame(st);
    this.enterBuild(true);
    this.ui.toast('โหลดเกมแล้ว', 'good');
    return true;
  }

  saveSlot(slot: store.SlotId): boolean {
    if (this.mode === 'combat') { this.ui.toast('บันทึกระหว่างการต่อสู้ไม่ได้', 'error'); return false; }
    const ok = store.saveSlot(slot, this.game.s);
    this.slot = slot;
    this.ui.toast(ok ? `บันทึกลงช่อง ${slot === 'auto' ? 'อัตโนมัติ' : slot} แล้ว` : 'บันทึกในเครื่องไม่ได้ (โหมดส่วนตัว?) ใช้รหัสเซฟแทน', ok ? 'good' : 'error');
    return ok;
  }

  slotInfo(slot: store.SlotId): store.SlotInfo | null { return store.slotInfo(slot); }
  hasSave(): boolean { return store.latestSlot() !== null; }
  deleteSlot(slot: store.SlotId): void { store.deleteSlot(slot); }
  exportCode(): string { return store.exportCode(this.game.s); }

  importCode(code: string): boolean {
    const st = store.importCode(code);
    if (!st) { this.ui.toast('รหัสเซฟไม่ถูกต้อง', 'error'); return false; }
    this.setGame(st);
    store.saveSlot(this.slot, st);
    this.enterBuild(true);
    this.ui.toast('นำเข้าเซฟสำเร็จ', 'good');
    return true;
  }

  autosave(): void {
    if (this.mode === 'menu' || this.mode === 'combat') return;
    store.saveSlot(this.slot, this.game.s);
  }

  quitToMenu(): void {
    if (this.mode === 'combat') return;
    this.autosave();
    this.setTool({ kind: 'none' });
    this.select({ kind: 'none' });
    this.setMode('menu');
    audio.playMusic('menu');
  }

  private enterBuild(focus: boolean): void {
    this.sim = null;
    this.presenter.reset();
    this.vfx.clear();
    this.dungeon.resetCombatState();
    this.units.showPrep(this.game);
    this.setMode('build');
    this.dungeon.setBuildMode(this.tool.kind !== 'none');
    this.refreshPath();
    audio.playMusic('build');
    audio.setAmbient(true);
    if (focus) {
      this.engine.iso.focus(16.5, 15.5, false);
      this.engine.iso.zoomGoal = 10;
    }
    this.plan = generateWave(this.game.s);
    this.ui.onGame('wave');
  }

  private setMode(m: Mode): void {
    this.mode = m;
    this.ui.onMode(m);
  }

  // ------------------------------------------------------------------ settings

  applySettings(p: Partial<Settings>): void {
    const prevQ = this.settings.quality;
    Object.assign(this.settings, p);
    store.saveSettings(this.settings);
    if (this.settings.quality !== prevQ) this.engine.setQuality(this.settings.quality);
    this.applyAudioSettings();
    this.refreshPath();
    this.ui.onSettings();
  }

  private applyAudioSettings(): void {
    audio.setMusicVolume(this.settings.music);
    audio.setSfxVolume(this.settings.sfx);
  }

  sfx(name: SfxName, opts?: { pitch?: number; volume?: number; pan?: number }): void { audio.sfx(name, opts); }

  /** Call from the first user gesture (iOS needs it to start audio). */
  unlockAudio(): void {
    audio.unlock();
    if (this.mode === 'menu') audio.playMusic('menu');
  }

  // ------------------------------------------------------------------ tools & placement

  setTool(t: Tool): void {
    if (this.mode !== 'build' && t.kind !== 'none') return;
    this.tool = t;
    this.ghost = null;
    this.dungeon.clearGhost();
    this.dungeon.setBuildMode(t.kind !== 'none');
    if (t.kind !== 'none') this.select({ kind: 'none' });
    this.dungeon.setMarkers(t.kind === 'deploy' || t.kind === 'boss' ? this.deployHints(t) : []);
    this.ui.onTool();
    this.ui.onGhost();
  }

  cancelTool(): void { this.setTool({ kind: 'none' }); }

  /** Rotate the pending room (1x3 trap corridor etc). */
  rotateGhost(): void {
    if (this.tool.kind !== 'room') return;
    this.tool = { ...this.tool, rot: (this.tool.rot + 1) % 2 };
    if (this.ghost) this.previewAt(this.ghost.x, this.ghost.y);
    this.ui.onTool();
  }

  private deployHints(t: Tool): { x: number; y: number }[] {
    const s = this.game.s;
    if (t.kind === 'boss') {
      return s.rooms.filter((r) => r.type === 'boss').map((r) => ({ x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) }));
    }
    if (t.kind !== 'deploy') return [];
    const m = this.game.monster(t.monster);
    if (!m) return [];
    // suggest guardian chamber tiles that are still free
    const out: { x: number; y: number }[] = [];
    for (const r of s.rooms) {
      if (r.type !== 'guardian') continue;
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (this.game.checkPost(m, x, y).ok) out.push({ x, y });
    }
    return out;
  }

  /** Called by the controls with a tile under a tap. */
  tapTile(x: number, y: number, world: THREE.Vector3, dragging = false): void {
    if (this.mode === 'menu' || this.mode === 'result') return;
    if (this.mode === 'combat') { this.pickCombat(world); return; }
    const t = this.tool;
    switch (t.kind) {
      case 'none': this.pickBuild(x, y, world); return;
      case 'dig': {
        if (!inWorld(x, y) || this.game.s.tiles[idx(x, y)] === Tile.Floor) return;
        const r = this.game.dig(x, y);
        if (r.ok) { this.sfx('dig', { pitch: 0.9 + Math.random() * 0.2 }); this.vfx.dust(x + 0.5, y + 0.5, 0x8a7a68); this.flashGhost([{ x, y }], true); }
        else if (!dragging) { this.ui.toast(r.msg ?? 'ขุดไม่ได้', 'error'); this.flashGhost([{ x, y }], false); this.sfx('error'); }
        return;
      }
      case 'fill': {
        if (!inWorld(x, y) || this.game.s.tiles[idx(x, y)] !== Tile.Floor) return;
        const r = this.game.fill(x, y);
        if (r.ok) { this.sfx('fill'); this.vfx.dust(x + 0.5, y + 0.5, 0x6a6058); }
        else if (!dragging) { this.ui.toast(r.msg ?? 'ถมไม่ได้', 'error'); this.flashGhost([{ x, y }], false); this.sfx('error'); }
        return;
      }
      case 'deploy': {
        const r = this.game.deploy(t.monster, x, y);
        if (r.ok) {
          this.sfx('place');
          this.vfx.summonBurst(x + 0.5, y + 0.5, 0x6dffcf);
          const id = t.monster;
          this.setTool({ kind: 'none' });
          this.select({ kind: 'monster', id });
        } else { this.ui.toast(r.msg ?? 'วางไม่ได้', 'error'); this.flashGhost([{ x, y }], false); this.sfx('error'); }
        return;
      }
      case 'boss': {
        const room = roomAt(this.game.s, x, y);
        if (!room || room.type !== 'boss') { this.ui.toast('แตะห้องบอส (Boss Chamber)', 'error'); this.sfx('error'); return; }
        const r = this.game.assignBoss(t.monster, room.id);
        if (r.ok) {
          this.sfx('coreUpgrade');
          this.ui.toast(r.msg ?? 'แต่งตั้งบอสแล้ว', 'good');
          const id = t.monster;
          this.setTool({ kind: 'none' });
          this.select({ kind: 'monster', id });
        } else { this.ui.toast(r.msg ?? 'ไม่สำเร็จ', 'error'); this.sfx('error'); }
        return;
      }
      default: {
        // rooms / doors / traps: first tap previews, tapping the same spot again confirms
        const ox = t.kind === 'room' ? this.roomOrigin(x, y).x : x;
        const oy = t.kind === 'room' ? this.roomOrigin(x, y).y : y;
        if (this.ghost && this.ghost.x === ox && this.ghost.y === oy && this.ghost.ok) { this.confirmPlacement(); return; }
        this.previewAt(ox, oy);
        this.sfx('tab');
      }
    }
  }

  private roomOrigin(x: number, y: number): { x: number; y: number } {
    if (this.tool.kind !== 'room') return { x, y };
    const f = this.game.roomFootprint(this.tool.room, this.tool.rot);
    return { x: x - Math.floor((f.w - 1) / 2), y: y - Math.floor((f.h - 1) / 2) };
  }

  private previewAt(x: number, y: number): void {
    const t = this.tool;
    let g: Ghost | null = null;
    if (t.kind === 'room') {
      const f = this.game.roomFootprint(t.room, t.rot);
      const c = this.game.checkRoom(t.room, x, y, t.rot);
      const tiles: { x: number; y: number }[] = [];
      for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) tiles.push({ x: x + i, y: y + j });
      const cost = c.cost ?? this.game.roomCost(t.room);
      const msg = c.ok ? (c.dig ? `รวมค่าขุด ${c.dig} ช่อง` : '') : (c.msg ?? '');
      g = { x, y, tiles, ok: c.ok, msg, cost, label: ROOMS[t.room].name };
    } else if (t.kind === 'door') {
      const c = this.game.checkDoor(x, y);
      g = { x, y, tiles: [{ x, y }], ok: c.ok, msg: c.ok ? '' : c.msg ?? '', cost: this.game.doorCost(), label: 'ประตู (Door)' };
    } else if (t.kind === 'trap') {
      const c = this.game.checkTrap(t.trap, x, y);
      g = { x, y, tiles: [{ x, y }], ok: c.ok, msg: c.ok ? '' : c.msg ?? '', cost: this.game.trapCost(t.trap), label: TRAPS[t.trap].name };
      if (c.ok) this.dungeon.setRange(x + 0.5, y + 0.5, TRAPS[t.trap].radius, TRAPS[t.trap].color);
      else this.dungeon.setRange(null);
    }
    this.ghost = g;
    if (g) this.dungeon.setGhost(g.tiles, g.ok);
    this.ui.onGhost();
  }

  confirmPlacement(): void {
    const g = this.ghost;
    const t = this.tool;
    if (!g) return;
    let r: Result = { ok: false, msg: '' };
    if (t.kind === 'room') r = this.game.placeRoom(t.room, g.x, g.y, t.rot);
    else if (t.kind === 'door') r = this.game.placeDoor(g.x, g.y);
    else if (t.kind === 'trap') r = this.game.placeTrap(t.trap, g.x, g.y);
    if (!r.ok) {
      this.ui.toast(r.msg || 'ทำไม่ได้', 'error');
      this.sfx('error');
      this.previewAt(g.x, g.y);
      return;
    }
    this.sfx(t.kind === 'room' ? 'build' : 'place');
    for (const tile of g.tiles) this.vfx.dust(tile.x + 0.5, tile.y + 0.5, 0xb09070);
    if (t.kind === 'room') this.vfx.ringBurst(g.x + g.tiles.reduce((a, q) => Math.max(a, q.x - g.x + 1), 0) / 2, g.y + g.tiles.reduce((a, q) => Math.max(a, q.y - g.y + 1), 0) / 2, ROOMS[t.room].color, 2);
    if (r.msg) this.ui.toast(r.msg, 'good');
    this.ghost = null;
    this.dungeon.clearGhost();
    this.dungeon.setRange(null);
    // keep traps / doors tool active for quick multi-placement; rooms finish
    if (t.kind === 'room') {
      const placed = this.game.s.rooms[this.game.s.rooms.length - 1];
      this.setTool({ kind: 'none' });
      if (placed) this.select({ kind: 'room', id: placed.id });
    } else this.ui.onGhost();
  }

  private ghostFlashT = 0;
  private flashGhost(tiles: { x: number; y: number }[], ok: boolean): void {
    this.dungeon.setGhost(tiles, ok);
    this.ghostFlashT = 0.35;
  }

  // ------------------------------------------------------------------ selection

  private pickBuild(x: number, y: number, world: THREE.Vector3): void {
    const s = this.game.s;
    // monsters first (by distance to the tap point)
    let best: { id: number; d: number } | null = null;
    for (const m of s.monsters) {
      if (!m.post) continue;
      const d = Math.hypot(m.post.x + 0.5 - world.x, m.post.y + 0.5 - world.z);
      if (d < 0.75 && (!best || d < best.d)) best = { id: m.id, d };
    }
    if (best) { this.select({ kind: 'monster', id: best.id }); this.sfx('click'); return; }
    const trap = s.traps.find((t) => t.x === x && t.y === y);
    if (trap) { this.select({ kind: 'trap', id: trap.id }); this.sfx('click'); return; }
    const door = s.doors.find((d) => d.x === x && d.y === y);
    if (door) { this.select({ kind: 'door', id: door.id }); this.sfx('click'); return; }
    if (isCoreTile(x, y)) { this.select({ kind: 'core' }); this.sfx('click'); return; }
    const room = roomAt(s, x, y);
    if (room) { this.select({ kind: 'room', id: room.id }); this.sfx('click'); return; }
    this.select({ kind: 'none' });
  }

  private pickCombat(world: THREE.Vector3): void {
    const sim = this.sim;
    if (!sim) return;
    let best: Unit | null = null;
    let bd = 0.9;
    for (const u of sim.units) {
      if (!u.alive) continue;
      const d = Math.hypot(u.x - world.x, u.y - world.z);
      if (d < bd) { bd = d; best = u; }
    }
    if (best) { this.select({ kind: 'unit', id: best.id }); this.sfx('click'); return; }
    if (Math.hypot(sim.core.x - world.x, sim.core.y - world.z) < 1.6) { this.select({ kind: 'core' }); return; }
    this.select({ kind: 'none' });
  }

  select(sel: Selection): void {
    this.sel = sel;
    this.refreshSelectionVisual();
    this.ui.onSelect();
  }

  /** Selected monster instance (build) or its live unit (combat). */
  selectedUnit(): Unit | null {
    if (this.sel.kind !== 'unit' || !this.sim) return null;
    const id = this.sel.id;
    return this.sim.units.find((u) => u.id === id) ?? null;
  }

  private refreshSelectionVisual(): void {
    const s = this.game.s;
    const sel = this.sel;
    this.dungeon.setRange(null);
    switch (sel.kind) {
      case 'room': {
        const r = s.rooms.find((q) => q.id === sel.id);
        if (!r) { this.dungeon.setSelection(null); break; }
        const tiles: { x: number; y: number }[] = [];
        for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) tiles.push({ x: r.x + i, y: r.y + j });
        this.dungeon.setGhost(tiles, true, new THREE.Color(ROOMS[r.type].color).getHex());
        this.dungeon.setSelection(null);
        return;
      }
      case 'trap': {
        const t = s.traps.find((q) => q.id === sel.id);
        if (!t) break;
        this.dungeon.setSelection(t.x + 0.5, t.y + 0.5, 0.55);
        this.dungeon.setRange(t.x + 0.5, t.y + 0.5, TRAPS[t.type].radius, TRAPS[t.type].color);
        break;
      }
      case 'door': {
        const d = s.doors.find((q) => q.id === sel.id);
        if (d) this.dungeon.setSelection(d.x + 0.5, d.y + 0.5, 0.6);
        break;
      }
      case 'monster': {
        const m = this.game.monster(sel.id);
        if (m?.post) this.dungeon.setSelection(m.post.x + 0.5, m.post.y + 0.5, 0.55 * Math.max(1, SPECIES[m.species].size * 0.8));
        else this.dungeon.setSelection(null);
        break;
      }
      case 'core': {
        const c = this.dungeon.coreWorld();
        this.dungeon.setSelection(c.x, c.z, 1.6);
        break;
      }
      case 'unit': break; // follows the unit every frame
      default: this.dungeon.setSelection(null);
    }
    if (this.tool.kind === 'none') this.dungeon.clearGhost();
  }

  focusSelection(): void {
    const sel = this.sel;
    const s = this.game.s;
    let p: { x: number; y: number } | null = null;
    if (sel.kind === 'monster') { const m = this.game.monster(sel.id); if (m?.post) p = { x: m.post.x + 0.5, y: m.post.y + 0.5 }; }
    else if (sel.kind === 'room') { const r = s.rooms.find((q) => q.id === sel.id); if (r) p = { x: r.x + r.w / 2, y: r.y + r.h / 2 }; }
    else if (sel.kind === 'trap') { const t = s.traps.find((q) => q.id === sel.id); if (t) p = { x: t.x + 0.5, y: t.y + 0.5 }; }
    else if (sel.kind === 'core') { const c = this.dungeon.coreWorld(); p = { x: c.x, y: c.z }; }
    else if (sel.kind === 'unit') { const u = this.selectedUnit(); if (u) p = { x: u.x, y: u.y }; }
    if (p) this.engine.iso.focus(p.x, p.y);
  }

  focusTile(x: number, y: number): void { this.engine.iso.focus(x + 0.5, y + 0.5); }

  // ------------------------------------------------------------------ camera helpers for the UI

  rotateCamera(dir: 1 | -1): void { this.engine.iso.rotateBy(dir * Math.PI / 4, true); this.sfx('tab'); }
  zoomCamera(dir: 1 | -1): void { this.engine.iso.zoomGoal = THREE.MathUtils.clamp(this.engine.iso.zoomGoal * (dir > 0 ? 0.8 : 1.25), this.engine.iso.minZoom, this.engine.iso.maxZoom); }
  resetCamera(): void { this.engine.iso.focus(16.5, 15.5); this.engine.iso.zoomGoal = 10; this.engine.iso.yawGoal = Math.round(this.engine.iso.yawGoal / (Math.PI * 2)) * Math.PI * 2 + Math.PI / 4; }

  private refreshPath(): void {
    if (this.mode === 'build' && this.settings.showPath) this.dungeon.setPath(raidPath(this.game.s));
    else this.dungeon.setPath(null);
  }

  // ------------------------------------------------------------------ waves

  nextWave(): WavePlan {
    if (!this.plan || this.plan.wave !== this.game.s.wave) this.plan = generateWave(this.game.s);
    return this.plan;
  }

  startWave(): void {
    if (this.mode !== 'build') return;
    audio.unlock();
    const plan = generateWave(this.game.s);
    this.plan = plan;
    this.setTool({ kind: 'none' });
    this.select({ kind: 'none' });
    this.autosave();
    this.sim = new Sim(this.game, plan);
    this.presenter.begin(this.sim);
    this.units.showCombat(this.sim);
    this.dungeon.setBuildMode(false);
    this.dungeon.setPath(null);
    this.paused = false;
    this.overT = 0;
    this.setMode('combat');
    audio.playMusic(plan.kind === 'hero' ? 'hero' : 'combat');
    this.sfx(plan.kind === 'hero' ? 'heroHorn' : plan.kind === 'elite' ? 'eliteHorn' : 'waveStart');
    // look toward the entrance where the raid begins
    this.engine.iso.focus(16.5, 11.5);
    this.engine.iso.zoomGoal = Math.min(this.engine.iso.zoomGoal, 10);
  }

  setSpeed(s: 1 | 2): void { this.speed = s; this.ui.onCombatTick(); }
  togglePause(): void { this.setPaused(!this.paused); }
  setPaused(p: boolean): void {
    if (this.mode !== 'combat') return;
    this.paused = p;
    this.ui.onCombatTick();
  }

  forfeit(): void {
    if (!this.sim || this.sim.over) return;
    this.sim.forfeit();
    this.paused = false;
  }

  private raidFinale(sim: Sim): void {
    const c = sim.core;
    if (sim.result && !sim.result.won) {
      this.vfx.explosion(c.x, c.y, 2.4, 0xc070ff);
      this.vfx.explosion(c.x, c.y, 1.4, 0xffffff);
      this.dungeon.core?.setHp(0);
      if (this.settings.shake) this.engine.iso.shake(0.5);
      this.engine.iso.focus(c.x, c.y);
      this.sfx('explosion', { volume: 1 });
    } else {
      this.vfx.ringBurst(c.x, c.y, 0xffd36a, 6, 1.2);
      this.vfx.rising(c.x, c.y, 0xffe6a0, 1.2, 40, 2.2);
    }
  }

  private endRaid(): void {
    const sim = this.sim!;
    const sum = applyRaid(this.game, sim.plan, sim.result!);
    this.lastSummary = sum;
    store.saveSlot(this.slot, this.game.s);
    this.setMode('result');
    audio.playMusic('none');
    this.sfx(sum.won ? 'victory' : 'defeat');
    this.ui.showResult(sum);
  }

  /** From the Victory / Defeat screen back to preparation. */
  finishResult(): void {
    if (this.mode !== 'result') return;
    this.enterBuild(false);
  }

  // ------------------------------------------------------------------ portraits

  portrait(key: string, tier = 0, variant: 'normal' | 'elite' | 'hero' = 'normal', heroIndex = 0): string {
    return this.portraits.get(key, tier, variant, heroIndex);
  }

  // ------------------------------------------------------------------ frame

  private frame(): void {
    if (this.hidden) { this.clock.getDelta(); return; }
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time += dt;
    const iso = this.engine.iso;

    if (this.mode === 'menu') {
      this.menuSpin += dt;
      iso.yawGoal += dt * 0.06;
      iso.yaw = iso.yawGoal;
    }

    let gdt = dt;
    if (this.mode === 'combat' && this.sim) {
      const sim = this.sim;
      gdt = this.paused ? 0 : dt * this.speed;
      if (!sim.over) sim.update(gdt);
      this.presenter.consume(sim);
      this.tickAcc += dt;
      if (this.tickAcc > 0.12) { this.tickAcc = 0; this.ui.onCombatTick(); }
      if (sim.over) {
        if (this.overT === 0) this.raidFinale(sim);
        this.overT += dt;
        if (this.overT > 2.6) this.endRaid();
      }
    }
    // slow-motion finale while the last blows land
    if (this.mode === 'combat' && this.sim?.over) gdt = dt * 0.35;
    this.gameTime += gdt;

    if (this.ghostFlashT > 0) {
      this.ghostFlashT -= dt;
      if (this.ghostFlashT <= 0 && this.tool.kind !== 'room' && this.tool.kind !== 'trap' && this.tool.kind !== 'door') this.dungeon.clearGhost();
    }

    if (this.saveTimer > 0) {
      this.saveTimer -= dt;
      if (this.saveTimer <= 0) this.autosave();
    }

    this.dungeon.update(dt, this.time);
    this.units.update(gdt, this.gameTime, dt);
    this.vfx.update(gdt, dt, this.gameTime);
    this.engine.update(dt);
    if (this.sel.kind === 'unit') {
      const u = this.selectedUnit();
      if (u && u.alive) this.dungeon.setSelection(u.x, u.y, Math.max(0.4, u.radius * 1.8), u.side === 0 ? 0x6dffcf : 0xff6a5a);
      else if (u && !u.alive) this.select({ kind: 'none' });
    }
    this.engine.render();
    this.overlay.draw(this, dt);
  }
}

export type { RaidSummary };
