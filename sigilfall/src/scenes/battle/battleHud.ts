/**
 * Battle HUD (DOM): turn-order rail, hero cards (tap to unleash ultimates), auto/speed
 * toggles, damage numbers, cut-ins and banners.
 */
import type { BattleUnit } from '../../battle/types';
import { ENERGY_MAX } from '../../data/balance';
import { RACE_INFO } from '../../data/races';
import type { HeroDef } from '../../data/types';
import type { Portraits } from '../../render/portraits';
import { el } from '../../ui/dom';

export interface HudCallbacks {
  onCard(uid: number): void;
  onAuto(): void;
  onSpeed(): void;
  onPause(): void;
}

interface Card {
  uid: number;
  root: HTMLElement;
  hp: HTMLElement;
  en: HTMLElement;
}

export class BattleHud {
  readonly root: HTMLElement;
  readonly unitLayer: HTMLElement;
  readonly fxLayer: HTMLElement;
  readonly flashEl: HTMLElement;
  readonly tapLayer: HTMLElement;
  private order: HTMLElement;
  private cardsEl: HTMLElement;
  private cards = new Map<number, Card>();
  private autoBtn: HTMLButtonElement;
  private speedBtn: HTMLButtonElement;
  private waveEl: HTMLElement;
  private hintEl: HTMLElement;
  private cutEl: HTMLElement;
  private bannerEl: HTMLElement;
  private popStack = new Map<number, { t: number; n: number }>();
  timeScale = 1;

  constructor(parent: HTMLElement, private portraits: Portraits, stageName: string, private cb: HudCallbacks) {
    this.root = el('div', 'battle-hud');
    this.tapLayer = el('div', 'bh-tap');
    this.unitLayer = el('div', 'bh-units');
    this.fxLayer = el('div', 'bh-fx');
    this.flashEl = el('div', 'bh-flash');
    const top = el('div', 'bh-top');
    const pause = el('button', 'bh-pause icon-btn', '<i class="ico-pause"></i>') as HTMLButtonElement;
    pause.setAttribute('aria-label', 'Pause');
    pause.onclick = () => this.cb.onPause();
    const info = el('div', 'bh-stage', `<div class="bh-sname">${stageName}</div>`);
    this.waveEl = el('div', 'bh-wave', '');
    info.appendChild(this.waveEl);
    this.order = el('div', 'bh-order');
    top.append(pause, info, this.order);

    const bottom = el('div', 'bh-bottom');
    this.cardsEl = el('div', 'bh-cards');
    const ctrl = el('div', 'bh-ctrl');
    this.autoBtn = el('button', 'bh-btn auto', '<b>AUTO</b>') as HTMLButtonElement;
    this.speedBtn = el('button', 'bh-btn speed', '<b>×1</b>') as HTMLButtonElement;
    this.autoBtn.onclick = () => this.cb.onAuto();
    this.speedBtn.onclick = () => this.cb.onSpeed();
    ctrl.append(this.speedBtn, this.autoBtn);
    bottom.append(this.cardsEl, ctrl);

    this.hintEl = el('div', 'bh-hint');
    this.cutEl = el('div', 'bh-cutin');
    this.bannerEl = el('div', 'bh-banner');
    this.root.append(this.tapLayer, this.unitLayer, this.fxLayer, top, bottom, this.hintEl, this.cutEl, this.bannerEl, this.flashEl);
    parent.appendChild(this.root);
  }

  // ------------------------------------------------------------------ cards
  setHeroes(units: BattleUnit[]): void {
    this.cardsEl.innerHTML = '';
    this.cards.clear();
    const sorted = [...units].sort((a, b) => a.slot - b.slot);
    for (const u of sorted) {
      const race = RACE_INFO[u.def.race];
      const root = el('button', 'hcard');
      root.style.setProperty('--rc', race.color);
      root.style.setProperty('--rg', race.glow);
      root.innerHTML = `
        <div class="hc-ult">ULT</div>
        <div class="hc-face"><img alt=""></div>
        <div class="hc-name">${u.def.name}</div>
        <div class="hc-bars"><div class="hc-hp"><i></i></div><div class="hc-en"><i></i></div></div>`;
      this.portraits.into(root.querySelector('img')!, u.def as HeroDef, 'face', 'hero');
      root.onpointerdown = (e) => { e.stopPropagation(); this.cb.onCard(u.uid); };
      this.cardsEl.appendChild(root);
      this.cards.set(u.uid, { uid: u.uid, root, hp: root.querySelector('.hc-hp i')!, en: root.querySelector('.hc-en i')! });
    }
  }

  updateCard(uid: number, s: { hp: number; maxHp: number; energy: number; dead: boolean; ready: boolean; active: boolean; queued: boolean; stunned: boolean }): void {
    const c = this.cards.get(uid);
    if (!c) return;
    c.hp.style.transform = `scaleX(${Math.max(0, s.hp / s.maxHp)})`;
    c.en.style.transform = `scaleX(${Math.min(1, s.energy / ENERGY_MAX)})`;
    const cl = c.root.classList;
    cl.toggle('dead', s.dead);
    cl.toggle('ready', s.ready && !s.dead);
    cl.toggle('active', s.active && !s.dead);
    cl.toggle('queued', s.queued);
    cl.toggle('stunned', s.stunned);
    cl.toggle('low', s.hp / s.maxHp < 0.3);
  }

  // ------------------------------------------------------------------ toggles
  setAuto(on: boolean): void {
    this.autoBtn.classList.toggle('on', on);
  }
  setSpeed(x: number): void {
    this.speedBtn.innerHTML = `<b>×${x}</b>`;
    this.speedBtn.classList.toggle('on', x > 1);
  }
  setWave(i: number, n: number): void {
    this.waveEl.textContent = n > 1 ? `WAVE ${i + 1}/${n}` : '';
  }
  hint(text: string | null): void {
    this.hintEl.textContent = text ?? '';
    this.hintEl.classList.toggle('show', !!text);
  }

  // ------------------------------------------------------------------ turn order
  setOrder(current: BattleUnit | null, upcoming: BattleUnit[]): void {
    const list = current ? [current, ...upcoming] : upcoming;
    const html: string[] = [];
    list.slice(0, 8).forEach((u, i) => {
      const src = this.portraits.peek(u.def.id, 'face') ?? '';
      html.push(`<div class="to ${u.side}${i === 0 && current ? ' now' : ''}${u.isBoss ? ' boss' : ''}" style="--rc:${RACE_INFO[u.def.race].color}"><img src="${src}" alt=""></div>`);
    });
    this.order.innerHTML = html.join('');
    // fill in portraits that were not ready yet
    list.slice(0, 8).forEach((u, i) => {
      if (!this.portraits.peek(u.def.id, 'face')) {
        const img = this.order.children[i]?.querySelector('img');
        if (img) this.portraits.into(img as HTMLImageElement, u.def, 'face', u.side);
      }
    });
  }

  // ------------------------------------------------------------------ floating text
  private stackFor(uid: number): number {
    const now = performance.now();
    const s = this.popStack.get(uid);
    if (s && now - s.t < 450) {
      s.n = (s.n + 1) % 4;
      s.t = now;
      return s.n;
    }
    this.popStack.set(uid, { t: now, n: 0 });
    return 0;
  }

  number(uid: number, x: number, y: number, text: string, cls: string): void {
    const n = this.stackFor(uid);
    const d = el('div', `dmg ${cls}`, text);
    d.style.left = `${x + (n % 2 ? 16 : -10)}px`;
    d.style.top = `${y - n * 22}px`;
    d.style.animationDuration = `${1.0 / Math.max(1, this.timeScale * 0.75)}s`;
    this.fxLayer.appendChild(d);
    setTimeout(() => d.remove(), 1400);
  }

  pop(x: number, y: number, text: string, cls = ''): void {
    const d = el('div', `pop ${cls}`, text);
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    this.fxLayer.appendChild(d);
    setTimeout(() => d.remove(), 1500);
  }

  // ------------------------------------------------------------------ cut-in & banners
  async cutIn(o: { name: string; title: string; ult: string; quote: string; race: string; img: string; enemy: boolean; dur: number }): Promise<void> {
    const race = RACE_INFO[o.race as keyof typeof RACE_INFO];
    const c = this.cutEl;
    c.className = `bh-cutin ${o.enemy ? 'enemy' : 'hero'}`;
    c.style.setProperty('--rc', race.color);
    c.style.setProperty('--rg', race.glow);
    c.style.setProperty('--dur', `${o.dur}s`);
    c.innerHTML = `
      <div class="ci-band"><div class="ci-lines"></div><div class="ci-art"><img src="${o.img}" alt=""></div></div>
      <div class="ci-text">
        <div class="ci-ult">${o.ult}</div>
        <div class="ci-who">${o.name} <span>${o.title}</span></div>
        ${o.quote ? `<div class="ci-quote">“${o.quote}”</div>` : ''}
      </div>`;
    void c.offsetWidth;
    c.classList.add('play');
    await new Promise((r) => setTimeout(r, o.dur * 1000));
    c.classList.remove('play');
    c.classList.add('out');
    setTimeout(() => { c.className = 'bh-cutin'; c.innerHTML = ''; }, 260);
  }

  banner(text: string, cls = '', ms = 1300): Promise<void> {
    const b = this.bannerEl;
    b.className = `bh-banner ${cls}`;
    b.innerHTML = `<span>${text}</span>`;
    void b.offsetWidth;
    b.classList.add('show');
    return new Promise((r) => setTimeout(() => { b.classList.remove('show'); r(); }, ms));
  }

  dispose(): void {
    this.root.remove();
  }
}
