// The DOM user interface. Implements UIHost for the App controller and owns every screen:
// main menu, build HUD, combat HUD, the right-side sheet panels, dialogs, toasts and banners.
import type { AnnounceKind, App, Mode, RaidSummary, UIHost } from '../app/app';
import type { SfxName } from '../audio/api';
import type { ChangeKind, Result } from '../game/game';
import { Game } from '../game/game';
import { h, type Child } from './dom';
import { BuildHud, CameraRow, CombatHud } from './hud';
import { icon } from './icons';
import { MainMenu } from './menu';
import { corePanel } from './panels/economy';
import { doorPanel, roomPanel, trapPanel } from './panels/build';
import { monsterPanel } from './panels/monsters';
import { settingsPanel } from './panels/settings';
import { showResult } from './result';
import { Sheet, type Panel } from './sheet';

export class UI implements UIHost {
  root: HTMLElement;
  app: App;
  sheet: Sheet;
  menu: MainMenu;
  hud: BuildHud;
  combat: CombatHud;
  cam: CameraRow;
  private topcol: HTMLElement;
  private tutorial: HTMLElement;
  private toasts: HTMLElement;
  private modalLayer: HTMLElement;
  private annLayer: HTMLElement;
  private pauseModal: HTMLElement | null = null;
  private resultModal: HTMLElement | null = null;
  private tutOpen = false;
  private unlocked = false;
  private annQueue: { text: string; sub?: string; kind: AnnounceKind }[] = [];
  private annBusy = false;

  constructor(root: HTMLElement, app: App) {
    this.root = root;
    this.app = app;
    root.classList.add('ui-root');
    root.addEventListener('pointerdown', () => {
      if (!this.unlocked) { this.unlocked = true; app.unlockAudio(); }
    }, { capture: true });
    // first touch anywhere (also on the 3D canvas) unlocks audio on iOS
    const unlockAny = () => {
      if (!this.unlocked) { this.unlocked = true; app.unlockAudio(); }
      window.removeEventListener('pointerdown', unlockAny, true);
    };
    window.addEventListener('pointerdown', unlockAny, true);

    this.menu = new MainMenu(this);
    this.hud = new BuildHud(this);
    this.combat = new CombatHud(this);
    this.cam = new CameraRow(this);
    this.tutorial = h('button', { class: 'tutorial', onclick: () => { this.tutOpen = !this.tutOpen; app.sfx('tab'); this.updateTutorial(); } });
    this.toasts = h('div', { class: 'toasts' });
    this.topcol = h('div', { class: 'topcol' }, this.tutorial, this.toasts);
    root.append(this.menu.el, this.hud.el, this.combat.el, this.cam.el, this.topcol);
    this.sheet = new Sheet(this, root);
    this.modalLayer = h('div', { class: 'modal-layer' });
    this.annLayer = h('div', { class: 'ann-layer' });
    root.append(this.annLayer, this.modalLayer);
    this.onMode(app.mode);
  }

  // ------------------------------------------------------------------ UIHost

  onMode(mode: Mode): void {
    const r = this.root;
    for (const m of ['menu', 'build', 'combat', 'result']) r.classList.toggle('mode-' + m, m === mode);
    if (mode !== 'result' && this.resultModal) { this.resultModal.remove(); this.resultModal = null; }
    if (mode === 'menu') { this.sheet.close(); this.menu.refresh(); }
    if (mode === 'combat') {
      this.sheet.close();
      this.combat.reset();
      this.combat.update();
    }
    if (mode === 'result') { this.sheet.close(); this.hidePause(); }
    if (mode !== 'combat') this.hidePause();
    this.hud.refresh('all');
    this.updateTutorial();
  }

  onGame(kind: ChangeKind): void {
    if (this.app.mode === 'menu') { this.menu.refresh(); }
    this.hud.refresh(kind);
    this.updateTutorial();
    if (this.sheet.isOpen) this.sheet.refresh();
  }

  onTool(): void { this.hud.updateTool(); }

  onSelect(): void {
    const sel = this.app.sel;
    if (sel.kind === 'unit') { this.combat.showUnit(); return; }
    this.combat.hideUnit();
    if (sel.kind === 'none') {
      if (this.sheet.isOpen && this.sheet.stack.some((p) => p.sel)) this.sheet.close();
      return;
    }
    if (this.app.mode !== 'build') return;
    let p: Panel | null = null;
    if (sel.kind === 'monster') p = monsterPanel(sel.id, true);
    else if (sel.kind === 'trap') p = trapPanel(sel.id);
    else if (sel.kind === 'door') p = doorPanel(sel.id);
    else if (sel.kind === 'room') {
      const room = this.app.game.s.rooms.find((q) => q.id === sel.id);
      p = room && room.type === 'core' ? corePanel(true) : roomPanel(sel.id);
    } else if (sel.kind === 'core') p = corePanel(true);
    if (p) this.sheet.open(p);
  }

  onGhost(): void { this.hud.updateGhost(); }

  onCombatTick(): void {
    this.combat.update();
    if (this.app.mode === 'combat' && this.app.paused && !this.sheet.isOpen) this.showPause();
    else if (!this.app.paused) this.hidePause();
  }

  announce(text: string, sub: string | undefined, kind: AnnounceKind): void {
    if (this.annQueue.length > 3) this.annQueue.shift();
    this.annQueue.push({ text, sub, kind });
    if (!this.annBusy) this.nextAnnounce();
  }

  showResult(sum: RaidSummary): void {
    this.hidePause();
    this.sheet.close();
    this.resultModal?.remove();
    this.resultModal = showResult(this, sum);
    this.modalLayer.appendChild(this.resultModal);
  }

  toast(msg: string, kind: 'info' | 'error' | 'good' = 'info'): void {
    if (!msg) return;
    // the same message twice in a row just restarts its timer
    const last = this.toasts.lastElementChild as HTMLElement | null;
    if (last && last.dataset.msg === msg) { last.classList.remove('bump'); void last.offsetWidth; last.classList.add('bump'); return; }
    const t = h('div', { class: `toast ${kind}`, dataset: { msg } }, icon(kind === 'error' ? 'close' : kind === 'good' ? 'check' : 'info', 16), h('span', null, msg));
    this.toasts.appendChild(t);
    while (this.toasts.childElementCount > 3) this.toasts.firstElementChild!.remove();
    if (kind === 'error' && msg.includes('ไม่พอ')) this.hud.flashShort(msg);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 220); }, kind === 'error' ? 2600 : 2200);
  }

  onSettings(): void {
    const k = this.sheet.top?.key;
    if (k === 'settings' || k === 'load') this.sheet.refresh();
    if (this.app.mode === 'menu') this.menu.refresh();
  }

  // ------------------------------------------------------------------ helpers for panels

  open(p: Panel, push = false): void {
    if (!push && !p.sel) {
      const k = this.app.sel.kind;
      if (k !== 'none' && k !== 'unit') this.app.select({ kind: 'none' });
    }
    this.sheet.open(p, push);
  }

  closeSheet(): void { this.sheet.close(); }

  /** Called by the sheet after it closes. */
  onSheetClosed(): void {
    if (this.app.mode === 'combat' && this.app.paused) this.showPause();
  }

  /** Show a Result: toast + sound. Returns ok. */
  act(r: Result, okSfx: SfxName = 'confirm'): boolean {
    if (r.ok) { if (r.msg) this.toast(r.msg, 'good'); this.app.sfx(okSfx); }
    else { this.toast(r.msg ?? 'ทำไม่ได้', 'error'); this.app.sfx('error'); }
    return r.ok;
  }

  confirm(title: string, msg: Child, okLabel: string, onOk: () => void, danger = false): void {
    let m: HTMLElement;
    const close = () => m.remove();
    m = h('div', { class: 'modal-wrap' },
      h('div', { class: 'modal dialog' },
        h('h2', null, title),
        h('div', { class: 'dmsg' }, msg),
        h('div', { class: 'row end' },
          h('button', { class: 'btn', onclick: () => { this.app.sfx('close'); close(); } }, 'ยกเลิก'),
          h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => { close(); onOk(); } }, okLabel))));
    this.modalLayer.appendChild(m);
    this.app.sfx('open');
  }

  /** A generic modal with custom content; returns a close function. */
  modal(content: Child, cls = ''): () => void {
    const m = h('div', { class: 'modal-wrap' }, h('div', { class: 'modal ' + cls }, content));
    this.modalLayer.appendChild(m);
    return () => m.remove();
  }

  // ------------------------------------------------------------------ pause

  private showPause(): void {
    if (this.pauseModal) return;
    const app = this.app;
    this.pauseModal = h('div', { class: 'modal-wrap dim' },
      h('div', { class: 'modal pause' },
        h('h2', { class: 'title-font' }, 'หยุดชั่วคราว'),
        h('div', { class: 'col' },
          h('button', { class: 'btn primary big', onclick: () => { app.sfx('click'); app.setPaused(false); } }, icon('play', 20), 'เล่นต่อ'),
          h('button', { class: 'btn big', onclick: () => { app.sfx('click'); this.hidePause(); this.open(settingsPanel()); } }, icon('settings', 20), 'ตั้งค่า'),
          h('button', {
            class: 'btn danger big', onclick: () => {
              this.confirm('ยอมแพ้?', 'การต่อสู้นี้จะนับเป็นความพ่ายแพ้ แกนดันเจี้ยนจะเสียทรัพยากรบางส่วน', 'ยอมแพ้', () => { app.forfeit(); });
            },
          }, icon('flag', 20), 'ยอมแพ้'))));
    this.modalLayer.appendChild(this.pauseModal);
  }

  private hidePause(): void {
    this.pauseModal?.remove();
    this.pauseModal = null;
  }

  // ------------------------------------------------------------------ tutorial chip

  updateTutorial(): void {
    const s = this.app.game.s;
    const show = this.app.mode === 'build' && s.tutorial >= 0 && s.tutorial < Game.OBJECTIVES.length;
    this.tutorial.style.display = show ? '' : 'none';
    if (!show) return;
    const o = Game.OBJECTIVES[s.tutorial];
    const key = `${s.tutorial}|${this.tutOpen}`;
    if (this.tutorial.dataset.key === key) return;
    this.tutorial.dataset.key = key;
    this.tutorial.replaceChildren(
      h('span', { class: 'tstep' }, `${s.tutorial + 1}/${Game.OBJECTIVES.length}`),
      h('span', { class: 'ttext' }, o.text, this.tutOpen ? h('span', { class: 'thint' }, o.hint) : null),
      icon(this.tutOpen ? 'minus' : 'info', 16));
    this.tutorial.classList.remove('pop');
    void this.tutorial.offsetWidth;
    this.tutorial.classList.add('pop');
  }

  // ------------------------------------------------------------------ announcements

  private nextAnnounce(): void {
    const a = this.annQueue.shift();
    if (!a) { this.annBusy = false; return; }
    this.annBusy = true;
    const small = a.kind === 'combo' || a.kind === 'info';
    this.annLayer.querySelectorAll('.ann:not(.out)').forEach((e) => e.classList.add('out'));
    const el = h('div', { class: `ann ${a.kind}` },
      h('div', { class: 'ann-line' }),
      h('div', { class: 'ann-text' }, a.text),
      a.sub ? h('div', { class: 'ann-sub' }, a.sub) : null,
      h('div', { class: 'ann-line' }));
    this.annLayer.appendChild(el);
    const dur = small ? 1300 : a.kind === 'hero' ? 2600 : 2200;
    setTimeout(() => el.classList.add('out'), dur);
    setTimeout(() => { el.remove(); }, dur + 400);
    setTimeout(() => this.nextAnnounce(), small ? 500 : Math.min(dur, this.annQueue.length ? 1200 : dur));
  }
}
