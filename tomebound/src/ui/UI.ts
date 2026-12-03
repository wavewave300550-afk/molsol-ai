import * as THREE from 'three';
import type { Game } from '../core/Game';
import type { BannerTone } from '../core/events';
import type { Entity } from '../entities/Entity';
import type { Player } from '../entities/Player';
import type { World } from '../world/World';
import type { Device } from '../input/Input';
import type { SpellSlot } from '../content/types';
import type { QualityLevel } from '../core/Quality';
import { TouchControls } from './TouchControls';

const BOOK_ICON =
  '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M24 12 C18 8 10 8 6 10 V38 C10 36 18 36 24 40 C30 36 38 36 42 38 V10 C38 8 30 8 24 12 Z"/><path d="M24 12 V40"/><circle cx="24" cy="6" r="2" fill="currentColor" stroke="none"/><path d="M12 18 h7 M12 24 h7 M29 18 h7 M29 24 h7" stroke-width="1.8" opacity=".7"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const DODGE_ICON =
  '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M8 30 C16 30 18 14 30 14"/><path d="M24 8 L31 14 L24 20"/><path d="M10 38 h10 M6 22 h6" stroke-width="2.4" opacity=".7"/></svg>';
const SIGIL =
  '<svg class="sigil" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="2"><circle cx="50" cy="50" r="44"/><circle cx="50" cy="50" r="34" stroke-dasharray="4 6"/><path d="M50 10 L84 70 L16 70 Z"/><path d="M50 90 L16 30 L84 30 Z" opacity=".6"/><circle cx="50" cy="50" r="6" fill="currentColor"/></svg>';

const KEY_HINTS: Record<Device, Record<SpellSlot | 'dodge', string>> = {
  kbm: { primary: 'LMB', skill1: 'RMB', skill2: 'E', dodge: 'Space' },
  pad: { primary: 'X', skill1: 'Y', skill2: 'B', dodge: 'A' },
  touch: { primary: '', skill1: '', skill2: '', dodge: '' },
};

const SLOTS: SpellSlot[] = ['primary', 'skill1', 'skill2'];

interface HealthBar {
  el: HTMLElement;
  fill: HTMLElement;
  ghost: HTMLElement;
  width: number;
  frame: number;
  last: number;
}

interface FloatingNumber {
  el: HTMLElement;
  pos: THREE.Vector3;
  t: number;
  life: number;
  drift: number;
  active: boolean;
}

interface WorldLabel {
  el: HTMLElement;
  pos: THREE.Vector3;
  range: number;
}

interface Banner {
  title: string;
  subtitle?: string;
  tone: BannerTone;
  duration: number;
}

interface SkillSlotEl {
  root: HTMLElement;
  cd: HTMLElement;
  cdt: HTMLElement;
  kbd: HTMLElement;
  wasCooling: boolean;
}

export interface RunSummary {
  name: string;
  time: number;
  kills: number;
  damageDealt: number;
  damageTaken: number;
}

const v3 = new THREE.Vector3();

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, '0')}`;
}

/**
 * All DOM-based UI: HUD, overhead health bars, damage numbers, banners,
 * menus and touch controls. Reads game state each frame and listens to
 * gameplay events; it never drives gameplay directly except through the
 * Game's public methods (pause, retry, …).
 */
export class UI {
  readonly touch: TouchControls;
  private hud: HTMLElement;
  private worldUi: HTMLElement;
  private overlay: HTMLElement;
  private w = 1;
  private h = 1;
  private frame = 0;

  // HUD
  private hpBar!: HTMLElement;
  private hpFill!: HTMLElement;
  private hpGhost!: HTMLElement;
  private hpText!: HTMLElement;
  private pfName!: HTMLElement;
  private pips: HTMLElement[] = [];
  private seals!: HTMLElement;
  private boss!: HTMLElement;
  private bossName!: HTMLElement;
  private bossTitle!: HTMLElement;
  private bossFill!: HTMLElement;
  private bossGhost!: HTMLElement;
  private bossEntity: Entity | null = null;
  private skills!: HTMLElement;
  private skillSlots = new Map<SpellSlot | 'dodge', SkillSlotEl>();
  private bannerEl!: HTMLElement;
  private areaEl!: HTMLElement;
  private prompt!: HTMLElement;
  private promptLabel!: HTMLElement;
  private promptFill!: HTMLElement;
  private fps!: HTMLElement;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private lastHp = -1;
  private lastMaxHp = -1;

  // banners
  private queue: Banner[] = [];
  private bannerTime = 0;
  private bannerActive = false;
  private areaTimer = 0;

  // world-space UI
  private bars = new Map<Entity, HealthBar>();
  private numbers: FloatingNumber[] = [];
  private labels: WorldLabel[] = [];

  // menus
  private fader!: HTMLElement;
  private title!: HTMLElement;
  private pause!: HTMLElement;
  private death!: HTMLElement;
  private victory!: HTMLElement;
  private victoryBody!: HTMLElement;
  private soundBtn!: HTMLButtonElement;
  private qualityBtns: HTMLButtonElement[] = [];
  private abandonBtn!: HTMLButtonElement;
  private controlsEls: HTMLElement[] = [];
  private titleHint!: HTMLElement;
  private device: Device = 'kbm';

  constructor(private game: Game) {
    this.hud = document.getElementById('hud')!;
    this.worldUi = document.getElementById('world-ui')!;
    this.overlay = document.getElementById('overlay')!;
    this.touch = new TouchControls(document.getElementById('touch-layer')!, game.input);
    this.buildHud();
    this.buildMenus();
    for (let i = 0; i < 48; i++) {
      const e = el('div', 'dmg');
      e.style.display = 'none';
      this.worldUi.appendChild(e);
      this.numbers.push({ el: e, pos: new THREE.Vector3(), t: 0, life: 0.9, drift: 0, active: false });
    }
    this.listen();
    this.resize(window.innerWidth, window.innerHeight);
  }

  /* ------------------------------------------------------------- building --- */

  private buildHud(): void {
    const tl = el('div', 'hud-tl');
    tl.appendChild(el('div', 'emblem', BOOK_ICON));
    const bars = el('div', 'pf-bars');
    this.pfName = el('div', 'pf-name', 'Mage');
    bars.appendChild(this.pfName);
    this.hpBar = el('div', 'hp');
    this.hpGhost = el('div', 'ghost');
    this.hpFill = el('div', 'fill');
    this.hpText = el('span');
    this.hpBar.append(this.hpGhost, this.hpFill, this.hpText);
    bars.appendChild(this.hpBar);
    const pips = el('div', 'pips', '<label>Dodge</label>');
    for (let i = 0; i < 2; i++) {
      const p = el('div', 'pip', '<i></i>');
      pips.appendChild(p);
      this.pips.push(p.firstElementChild as HTMLElement);
    }
    bars.appendChild(pips);
    tl.appendChild(bars);
    this.hud.appendChild(tl);

    const tr = el('div', 'hud-tr');
    this.seals = el('div', 'seals');
    const pauseBtn = el('button', 'icon-btn', PAUSE_ICON);
    pauseBtn.setAttribute('aria-label', 'Pause');
    pauseBtn.addEventListener('click', () => this.game.togglePause());
    tr.append(this.seals, pauseBtn);
    this.hud.appendChild(tr);

    this.boss = el('div', 'boss');
    this.bossName = el('div', 'boss-name');
    this.bossTitle = el('div', 'boss-title');
    const bb = el('div', 'boss-bar');
    this.bossGhost = el('div', 'ghost');
    this.bossFill = el('div', 'fill');
    bb.append(this.bossGhost, this.bossFill);
    for (const f of [1 / 3, 2 / 3]) {
      const m = el('div', 'mark');
      m.style.left = `${f * 100}%`;
      bb.appendChild(m);
    }
    this.boss.append(this.bossName, this.bossTitle, bb);
    this.hud.appendChild(this.boss);

    this.skills = el('div', 'skills');
    for (const slot of [...SLOTS, 'dodge'] as const) {
      const root = el('div', 'skill');
      const icon = el('div', 'icon', slot === 'dodge' ? DODGE_ICON : '');
      icon.style.display = 'contents';
      const cd = el('div', 'cd');
      const cdt = el('div', 'cdt');
      const kbd = el('kbd');
      root.append(icon, cd, cdt, kbd);
      this.skills.appendChild(root);
      this.skillSlots.set(slot, { root, cd, cdt, kbd, wasCooling: false });
    }
    this.hud.appendChild(this.skills);

    this.bannerEl = el('div', 'banner');
    this.areaEl = el('div', 'banner area');
    this.prompt = el('div', 'prompt');
    this.promptLabel = el('span');
    this.promptFill = el('i');
    this.prompt.append(this.promptLabel, this.promptFill);
    this.fps = el('div', 'fps');
    if (new URLSearchParams(location.search).has('fps')) this.fps.classList.add('show');
    this.hud.append(this.bannerEl, this.areaEl, this.prompt, this.fps, el('div', 'rotate-hint', 'Rotate for a wider view'));
  }

  private buildMenus(): void {
    this.fader = el('div', 'fader', SIGIL);

    // title
    this.title = el('div', 'screen title-screen');
    const t = el('div', 'title');
    t.appendChild(el('h1', 'logo', 'TOMEBOUND'));
    t.appendChild(el('p', 'tag', 'Every spell is written somewhere'));
    const begin = el('button', 'btn begin', 'Open the Codex');
    begin.addEventListener('click', () => this.game.begin());
    t.appendChild(begin);
    this.titleHint = el('div', 'hint');
    t.appendChild(this.titleHint);
    this.title.append(t, el('div', 'credit', 'A grimoire-bound dungeon crawler · prototype'));

    // pause
    this.pause = el('div', 'screen dim');
    const pc = el('div', 'card');
    pc.appendChild(el('h2', '', 'Paused'));
    const pm = el('div', 'menu');
    const resume = el('button', 'btn', 'Resume');
    resume.addEventListener('click', () => this.game.resume());
    pm.appendChild(resume);
    pc.appendChild(pm);

    const sound = el('div', 'setting', '<span>Sound</span>');
    this.soundBtn = el('button', 'btn ghost');
    this.soundBtn.style.padding = '7px 14px';
    this.soundBtn.addEventListener('click', () => {
      this.game.setMuted(!this.game.audio.muted);
      this.syncSettings();
    });
    sound.appendChild(this.soundBtn);
    pc.appendChild(sound);

    const qual = el('div', 'setting', '<span>Graphics</span>');
    const seg = el('div', 'seg');
    for (const q of ['auto', 'high', 'medium', 'low'] as QualityLevel[]) {
      const b = el('button', '', q[0].toUpperCase() + q.slice(1));
      b.dataset.q = q;
      b.addEventListener('click', () => {
        this.game.setQuality(q);
        this.syncSettings();
      });
      seg.appendChild(b);
      this.qualityBtns.push(b);
    }
    qual.appendChild(seg);
    pc.appendChild(qual);

    const controls = el('div', 'controls');
    this.controlsEls.push(controls);
    pc.appendChild(controls);

    const pm2 = el('div', 'menu');
    this.abandonBtn = el('button', 'btn ghost', 'Abandon Dimension');
    this.abandonBtn.addEventListener('click', () => this.game.abandon());
    pm2.appendChild(this.abandonBtn);
    pc.appendChild(pm2);
    this.pause.appendChild(pc);

    // death
    this.death = el('div', 'screen dim');
    const dc = el('div', 'card');
    dc.innerHTML = '<h2 style="color:#ffc0d2">You Have Fallen</h2><p>The ink runs dry… but every tome can be rewritten.</p>';
    const dm = el('div', 'menu');
    const retry = el('button', 'btn', 'Rise Again');
    retry.addEventListener('click', () => this.game.retry());
    const home = el('button', 'btn ghost', 'Return to the Sanctum');
    home.addEventListener('click', () => this.game.returnToHub());
    dm.append(retry, home);
    dc.appendChild(dm);
    this.death.appendChild(dc);

    // victory
    this.victory = el('div', 'screen dim');
    const vc = el('div', 'card');
    vc.appendChild(el('h2', '', 'Dimension Cleared'));
    this.victoryBody = el('div');
    vc.appendChild(this.victoryBody);
    const vm = el('div', 'menu');
    const cont = el('button', 'btn', 'Continue');
    cont.addEventListener('click', () => this.game.closeSummary());
    vm.appendChild(cont);
    vc.appendChild(vm);
    this.victory.appendChild(vc);

    this.overlay.append(this.title, this.pause, this.death, this.victory, this.fader);
    this.syncSettings();
    this.setDevice(this.game.input.device);
  }

  private controlsHtml(): string {
    if (this.device === 'touch') {
      return [
        ['Left thumb', 'Move (floating stick)'],
        ['Large button', 'Arcane Bolt — hold to chain, drag to aim'],
        ['Small buttons', 'Rune Lance / Arcane Nova — drag to aim'],
        ['Swirl', 'Dodge (2 charges, untouchable)'],
      ]
        .map(([k, v]) => `<span><kbd>${k}</kbd></span><span>${v}</span>`)
        .join('');
    }
    if (this.device === 'pad') {
      return [
        ['L-Stick', 'Move'],
        ['R-Stick', 'Aim'],
        ['X / RT', 'Arcane Bolt'],
        ['Y / LB', 'Rune Lance'],
        ['B / RB', 'Arcane Nova'],
        ['A', 'Dodge'],
        ['Start', 'Pause'],
      ]
        .map(([k, v]) => `<span><kbd>${k}</kbd></span><span>${v}</span>`)
        .join('');
    }
    return [
      ['<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', 'Move'],
      ['<kbd>Mouse</kbd>', 'Aim'],
      ['<kbd>LMB</kbd><kbd>J</kbd>', 'Arcane Bolt (hold)'],
      ['<kbd>RMB</kbd><kbd>Q</kbd>', 'Rune Lance'],
      ['<kbd>E</kbd>', 'Arcane Nova'],
      ['<kbd>Space</kbd><kbd>Shift</kbd>', 'Dodge'],
      ['<kbd>Esc</kbd>', 'Pause'],
    ]
      .map(([k, v]) => `<span>${k}</span><span>${v}</span>`)
      .join('');
  }

  setDevice(d: Device): void {
    this.device = d;
    document.body.classList.toggle('touch', d === 'touch');
    for (const c of this.controlsEls) c.innerHTML = this.controlsHtml();
    for (const [slot, s] of this.skillSlots) s.kbd.textContent = KEY_HINTS[d][slot];
    this.titleHint.innerHTML =
      d === 'touch'
        ? 'Left thumb moves · right buttons cast · swirl to dodge'
        : d === 'pad'
          ? 'Left stick moves · right stick aims · X casts · A dodges'
          : 'WASD to move · aim with the mouse · click to cast · Space to dodge';
  }

  syncSettings(): void {
    this.soundBtn.textContent = this.game.audio.muted ? 'Off' : 'On';
    for (const b of this.qualityBtns) b.classList.toggle('on', b.dataset.q === this.game.quality.choice);
  }

  /* --------------------------------------------------------------- events --- */

  private listen(): void {
    const ev = this.game.events;
    ev.on('damage', ({ target, info, amount }) => {
      if (amount <= 0) return;
      const isPlayer = target.team === 'player';
      const big = !isPlayer && (amount >= 30 || !!info.crit);
      this.spawnNumber(target, Math.round(amount).toString(), isPlayer ? 'player' : big ? 'big' : '');
    });
    ev.on('heal', ({ target, amount }) => {
      if (amount >= 1) this.spawnNumber(target, `+${Math.round(amount)}`, 'heal');
    });
    ev.on('banner', (b) => this.pushBanner({ title: b.title, subtitle: b.subtitle, tone: b.tone ?? 'info', duration: b.duration ?? 2 }));
    ev.on('boss:start', ({ boss, name, title }) => {
      this.bossEntity = boss;
      this.bossName.textContent = name;
      this.bossTitle.textContent = title;
      this.bossFill.style.transform = 'scaleX(1)';
      this.bossGhost.style.transform = 'scaleX(1)';
      this.boss.classList.add('show');
    });
    ev.on('boss:end', () => {
      setTimeout(() => {
        this.boss.classList.remove('show');
        this.bossEntity = null;
      }, 1200);
    });
    ev.on('seals', ({ remaining, total }) => this.setSeals(remaining, total));
    ev.on('spell:cast', ({ slot }) => {
      const s = this.skillSlots.get(slot);
      if (!s) return;
      s.root.classList.remove('press');
      void s.root.offsetWidth;
      s.root.classList.add('press');
      setTimeout(() => s.root.classList.remove('press'), 90);
    });
    ev.on('world:enter', ({ name, subtitle }) => this.showArea(name, subtitle));
    ev.on('portal:progress', (p) => {
      if (!p) {
        this.prompt.classList.remove('show');
        return;
      }
      this.prompt.classList.add('show');
      if (this.promptLabel.textContent !== p.label) this.promptLabel.textContent = p.label;
      this.promptFill.style.transform = `scaleX(${p.progress.toFixed(3)})`;
    });
  }

  private setSeals(remaining: number, total: number): void {
    if (total <= 0) {
      this.seals.classList.remove('show');
      return;
    }
    this.seals.classList.add('show');
    this.seals.textContent = remaining > 0 ? `Seals remaining · ${remaining} / ${total}` : 'The Grand Index is open';
  }

  private pushBanner(b: Banner): void {
    if (this.queue.some((q) => q.title === b.title)) return;
    // the newest message matters most: keep the queue short
    if (this.queue.length >= 2) this.queue.shift();
    this.queue.push(b);
    if (!this.bannerActive) this.nextBanner();
  }

  private nextBanner(): void {
    const b = this.queue.shift();
    if (!b) {
      this.bannerActive = false;
      return;
    }
    this.bannerActive = true;
    this.bannerTime = b.duration;
    this.bannerEl.className = `banner ${b.tone}`;
    this.bannerEl.innerHTML = `<h2></h2>${b.subtitle ? '<div class="rule"></div><p></p>' : ''}`;
    this.bannerEl.querySelector('h2')!.textContent = b.title;
    if (b.subtitle) this.bannerEl.querySelector('p')!.textContent = b.subtitle;
    void this.bannerEl.offsetWidth;
    this.bannerEl.classList.add('show');
  }

  private showArea(name: string, subtitle?: string): void {
    this.areaEl.innerHTML = `<h2></h2><div class="rule"></div><p></p>`;
    this.areaEl.querySelector('h2')!.textContent = name;
    this.areaEl.querySelector('p')!.textContent = subtitle ?? '';
    this.areaEl.classList.add('show');
    this.areaTimer = 3.2;
  }

  private spawnNumber(target: Entity, text: string, cls: string): void {
    let n = this.numbers.find((x) => !x.active);
    if (!n) {
      // recycle the oldest
      n = this.numbers.reduce((a, b) => (a.t > b.t ? a : b));
    }
    n.active = true;
    n.t = 0;
    n.life = cls === 'big' ? 1.1 : 0.85;
    n.drift = (Math.random() - 0.5) * 0.9;
    n.pos.copy(target.position);
    n.pos.y += target.headHeight * 0.85;
    n.pos.x += (Math.random() - 0.5) * 0.5;
    n.pos.z += (Math.random() - 0.5) * 0.5;
    n.el.className = `dmg ${cls}`;
    n.el.textContent = text;
    n.el.style.display = '';
  }

  /* ---------------------------------------------------------------- world --- */

  /** Reset world-bound UI for a freshly entered world. */
  bindWorld(world: World): void {
    for (const b of this.bars.values()) b.el.remove();
    this.bars.clear();
    for (const n of this.numbers) {
      n.active = false;
      n.el.style.display = 'none';
    }
    for (const l of this.labels) l.el.remove();
    this.labels = [];
    this.queue = [];
    this.bannerActive = false;
    this.bannerTime = 0;
    this.bannerEl.classList.remove('show');
    this.prompt.classList.remove('show');
    this.boss.classList.remove('show');
    this.bossEntity = null;
    this.lastHp = -1;
    const player = world.player;
    this.pfName.textContent = player.grimoire.name;
    const icons: Partial<Record<SpellSlot, string>> = {};
    for (const slot of SLOTS) {
      icons[slot] = player.spells[slot].def.icon;
      const s = this.skillSlots.get(slot)!;
      (s.root.firstElementChild as HTMLElement).innerHTML = player.spells[slot].def.icon;
      s.root.title = player.spells[slot].def.name;
    }
    this.touch.setSpellIcons(icons);
    this.touch.reset();
    const dw = world as World & { sealsRemaining?: number; sealsTotal?: number };
    this.setSeals(dw.sealsRemaining ?? 0, dw.sealsTotal ?? 0);
    this.abandonBtn.style.display = world.kind === 'dungeon' ? '' : 'none';
  }

  /** Floating name plates above points of interest. */
  addLabel(pos: THREE.Vector3, title: string, subtitle = '', range = 11): void {
    const e = el('div', 'wlabel');
    e.textContent = title;
    if (subtitle) {
      const s = el('small');
      s.textContent = subtitle;
      e.appendChild(s);
    }
    this.worldUi.appendChild(e);
    this.labels.push({ el: e, pos: pos.clone(), range });
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
  }

  private project(p: THREE.Vector3, out: { x: number; y: number }): boolean {
    v3.copy(p).project(this.game.cameraRig.camera);
    if (v3.z > 1 || v3.z < -1) return false;
    out.x = (v3.x * 0.5 + 0.5) * this.w;
    out.y = (-v3.y * 0.5 + 0.5) * this.h;
    return out.x > -100 && out.x < this.w + 100 && out.y > -100 && out.y < this.h + 100;
  }

  update(dt: number, world: World | null): void {
    this.frame++;
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.fps.textContent = `${Math.round(this.fpsFrames / this.fpsAcc)} fps · ${this.game.quality.settings.level} · ${(this.game.quality.resolutionScale * 100).toFixed(0)}%`;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    // banners
    if (this.bannerActive) {
      this.bannerTime -= dt;
      if (this.bannerTime <= 0 && this.bannerEl.classList.contains('show')) {
        this.bannerEl.classList.remove('show');
        this.bannerTime = -0.001;
        setTimeout(() => this.nextBanner(), 420);
        this.bannerActive = true;
      }
    }
    if (this.areaTimer > 0) {
      this.areaTimer -= dt;
      if (this.areaTimer <= 0) this.areaEl.classList.remove('show');
    }
    if (!world || !world.player) return;
    const player = world.player;
    this.updatePlayerFrame(player);
    this.updateSkills(player);
    this.touch.update(player);
    this.updateBoss();
    this.updateBars(world);
    this.updateNumbers(dt);
    this.updateLabels(player);
  }

  private updatePlayerFrame(p: Player): void {
    if (p.hp !== this.lastHp || p.maxHp !== this.lastMaxHp) {
      const f = Math.max(0, p.hp / p.maxHp);
      this.hpFill.style.transform = `scaleX(${f.toFixed(4)})`;
      this.hpGhost.style.transform = `scaleX(${f.toFixed(4)})`;
      this.hpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
      this.hpBar.classList.toggle('low', f < 0.3 && f > 0);
      this.lastHp = p.hp;
      this.lastMaxHp = p.maxHp;
    }
    for (let i = 0; i < this.pips.length; i++) {
      let f = 0;
      if (i < p.dodgeCharges) f = 1;
      else if (i === p.dodgeCharges) f = p.dodgeRecharge / p.dodgeRechargeTime;
      this.pips[i].style.transform = `scaleX(${f.toFixed(3)})`;
    }
  }

  private updateSkills(p: Player): void {
    for (const slot of SLOTS) {
      const s = this.skillSlots.get(slot)!;
      const f = p.cooldownFraction(slot);
      s.cd.style.setProperty('--p', `${(f * 100).toFixed(1)}%`);
      const left = p.spells[slot].cooldown;
      const txt = f > 0 && left > 0.05 ? (left >= 1 ? Math.ceil(left).toString() : left.toFixed(1)) : '';
      if (s.cdt.textContent !== txt) s.cdt.textContent = txt;
      const cooling = f > 0;
      if (s.wasCooling && !cooling && p.spells[slot].def.cooldown > 1) {
        s.root.classList.remove('ready');
        void s.root.offsetWidth;
        s.root.classList.add('ready');
      }
      s.wasCooling = cooling;
    }
    const d = this.skillSlots.get('dodge')!;
    const df = p.dodgeCharges > 0 ? 0 : 1 - p.dodgeRecharge / p.dodgeRechargeTime;
    d.cd.style.setProperty('--p', `${(df * 100).toFixed(1)}%`);
    const dt = p.dodgeCharges > 0 ? (p.dodgeCharges > 1 ? '' : '1') : '';
    if (d.cdt.textContent !== dt) d.cdt.textContent = dt;
  }

  private updateBoss(): void {
    const b = this.bossEntity;
    if (!b) return;
    const f = Math.max(0, b.hp / b.maxHp).toFixed(4);
    this.bossFill.style.transform = `scaleX(${f})`;
    this.bossGhost.style.transform = `scaleX(${f})`;
  }

  private updateBars(world: World): void {
    const pt = { x: 0, y: 0 };
    for (const e of world.entities) {
      if (!e.showHealthBar || e.removed) continue;
      const visible = e.alive && (e.lastHitAge < 4 || e.hp < e.maxHp);
      let bar = this.bars.get(e);
      if (!visible) {
        if (bar && bar.el.style.opacity !== '0') bar.el.style.opacity = '0';
        if (bar) bar.frame = this.frame;
        continue;
      }
      v3.copy(e.position);
      v3.y += e.headHeight;
      const onScreen = this.project(v3, pt);
      if (!bar) {
        const root = el('div', `wbar${e.team === 'enemy' && e.displayName === 'Training Dummy' ? ' dummy' : ''}`);
        const ghost = el('b');
        const fill = el('i');
        root.append(ghost, fill);
        const width = Math.round(Math.min(96, Math.max(44, 36 + e.maxHp * 0.1)));
        root.style.width = `${width}px`;
        root.style.marginLeft = '0';
        this.worldUi.appendChild(root);
        bar = { el: root, fill, ghost, width, frame: 0, last: -1 };
        this.bars.set(e, bar);
      }
      bar.frame = this.frame;
      if (!onScreen) {
        bar.el.style.opacity = '0';
        continue;
      }
      bar.el.style.opacity = '1';
      bar.el.style.transform = `translate3d(${(pt.x - bar.width / 2).toFixed(1)}px, ${pt.y.toFixed(1)}px, 0)`;
      if (bar.last !== e.hp) {
        const f = Math.max(0, e.hp / e.maxHp).toFixed(4);
        bar.fill.style.transform = `scaleX(${f})`;
        bar.ghost.style.transform = `scaleX(${f})`;
        bar.last = e.hp;
      }
    }
    // drop bars of entities that left the world
    for (const [e, bar] of this.bars) {
      if (bar.frame !== this.frame) {
        bar.el.remove();
        this.bars.delete(e);
      }
    }
  }

  private updateNumbers(dt: number): void {
    const pt = { x: 0, y: 0 };
    for (const n of this.numbers) {
      if (!n.active) continue;
      n.t += dt;
      const k = n.t / n.life;
      if (k >= 1) {
        n.active = false;
        n.el.style.display = 'none';
        continue;
      }
      const rise = 1 - Math.pow(1 - k, 3);
      v3.copy(n.pos);
      v3.y += rise * 1.3;
      if (!this.project(v3, pt)) {
        n.el.style.opacity = '0';
        continue;
      }
      const pop = n.t < 0.1 ? 1.6 - n.t * 6 : 1;
      const alpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      n.el.style.opacity = alpha.toFixed(3);
      n.el.style.transform = `translate3d(${(pt.x + n.drift * rise * 30).toFixed(1)}px, ${pt.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
    }
  }

  private updateLabels(player: Player): void {
    const pt = { x: 0, y: 0 };
    for (const l of this.labels) {
      const d = Math.hypot(l.pos.x - player.position.x, l.pos.z - player.position.z);
      const a = Math.max(0, Math.min(1, (l.range - d) / 4));
      if (a <= 0 || !this.project(l.pos, pt)) {
        l.el.style.opacity = '0';
        continue;
      }
      // fade out near the top edge so plates never sit under the HUD
      const edge = Math.max(0, Math.min(1, (pt.y - 70) / 60));
      l.el.style.opacity = (a * edge * 0.92).toFixed(3);
      l.el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }

  /* ---------------------------------------------------------------- menus --- */

  setHudVisible(v: boolean): void {
    this.hud.style.visibility = v ? '' : 'hidden';
    this.worldUi.style.visibility = v ? '' : 'hidden';
    document.getElementById('touch-layer')!.style.visibility = v ? '' : 'hidden';
  }

  showTitle(v: boolean): void {
    this.title.classList.toggle('show', v);
  }

  showPause(v: boolean): void {
    if (v) this.syncSettings();
    this.pause.classList.toggle('show', v);
  }

  showDeath(v: boolean): void {
    this.death.classList.toggle('show', v);
  }

  showVictory(s: RunSummary | null): void {
    if (s) {
      this.victoryBody.innerHTML = `
        <p>${s.name} falls silent. Its seals are yours.</p>
        <div class="controls" style="grid-template-columns:1fr auto;max-width:300px">
          <span>Time</span><span>${formatTime(s.time)}</span>
          <span>Foes banished</span><span>${s.kills}</span>
          <span>Damage dealt</span><span>${Math.round(s.damageDealt).toLocaleString()}</span>
          <span>Damage taken</span><span>${Math.round(s.damageTaken).toLocaleString()}</span>
        </div>`;
    }
    this.victory.classList.toggle('show', !!s);
  }

  fade(v: boolean): void {
    this.fader.classList.toggle('show', v);
  }
}
