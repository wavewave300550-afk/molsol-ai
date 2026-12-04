/**
 * Battle HUD (DOM): turn-order rail, hero portrait cards (tap to unleash ultimates),
 * auto/speed toggles, damage numbers, cut-ins and banners.
 */
import type { BattleUnit } from '../../battle/types';
import { ENERGY_MAX } from '../../data/balance';
import { RACE_INFO } from '../../data/races';
import type { HeroDef } from '../../data/types';
import type { Portraits } from '../../render/portraits';
import { el, numerals } from '../../ui/dom';
import { ICON } from '../../ui/icons';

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
  sig: string;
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
  private orderSig = '';
  timeScale = 1;
  /** paused / time-scaled wait supplied by the controller (falls back to wall clock) */
  wait: (s: number) => Promise<void> = (s) => new Promise((r) => setTimeout(r, s * 1000));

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
    const info = el('div', 'bh-stage', `<div class="bh-sname">${numerals(stageName)}</div>`);
    this.waveEl = el('div', 'bh-wave', '');
    info.appendChild(this.waveEl);
    this.order = el('div', 'bh-order');
    top.append(pause, info, this.order);

    const bottom = el('div', 'bh-bottom');
    this.cardsEl = el('div', 'bh-cards');
    const ctrl = el('div', 'bh-ctrl');
    this.speedBtn = el('button', 'bh-btn speed', '<b>×1</b>SPEED') as HTMLButtonElement;
    this.autoBtn = el('button', 'bh-btn auto', `${ICON.retry}AUTO`) as HTMLButtonElement;
    this.speedBtn.setAttribute('aria-label', 'Battle speed');
    this.autoBtn.setAttribute('aria-label', 'Auto battle');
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

  setPaused(on: boolean): void {
    this.root.classList.toggle('paused', on);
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
      root.setAttribute('aria-label', `${u.def.name} ultimate`);
      root.innerHTML = `
        <i class="hc-plate"></i>
        <div class="hc-ult">ULT</div>
        <div class="hc-turn">TURN</div>
        <div class="hc-face"><img alt=""><i class="rc"></i></div>
        <div class="hc-name">${u.def.name.split(' ')[0]}</div>
        <div class="hc-bars"><div class="hc-hp"><i></i></div><div class="hc-en"><i></i></div></div>`;
      this.portraits.into(root.querySelector('img')!, u.def as HeroDef, 'face', 'hero');
      // pointerdown (not click) so an ultimate fires the instant the finger lands, even mid-animation
      root.onpointerdown = (e) => { e.stopPropagation(); e.preventDefault(); this.cb.onCard(u.uid); };
      this.cardsEl.appendChild(root);
      this.cards.set(u.uid, { uid: u.uid, root, hp: root.querySelector('.hc-hp i')!, en: root.querySelector('.hc-en i')!, sig: '' });
    }
  }

  updateCard(uid: number, s: { hp: number; maxHp: number; energy: number; dead: boolean; ready: boolean; active: boolean; queued: boolean; stunned: boolean }): void {
    const c = this.cards.get(uid);
    if (!c) return;
    c.hp.style.transform = `scaleX(${Math.max(0, s.hp / s.maxHp)})`;
    c.en.style.transform = `scaleX(${Math.min(1, s.energy / ENERGY_MAX)})`;
    const cl = c.root.classList;
    cl.toggle('dead', s.dead);
    cl.toggle('ready', s.ready && !s.dead && !s.queued);
    cl.toggle('active', s.active && !s.dead);
    cl.toggle('queued', s.queued && !s.dead);
    cl.toggle('stunned', s.stunned && !s.dead);
    cl.toggle('low', s.hp / s.maxHp < 0.3);
  }

  /** screen-space centre of a hero card (for cancelled-ultimate feedback) */
  cardPoint(uid: number): { x: number; y: number } | null {
    const c = this.cards.get(uid);
    if (!c) return null;
    const r = c.root.getBoundingClientRect();
    const h = this.root.getBoundingClientRect();
    return { x: r.left - h.left + r.width / 2, y: r.top - h.top };
  }

  // ------------------------------------------------------------------ toggles
  setAuto(on: boolean): void {
    this.autoBtn.classList.toggle('on', on);
  }
  setSpeed(x: number): void {
    this.speedBtn.innerHTML = `<b>×${x}</b>SPEED`;
    this.speedBtn.classList.toggle('on', x > 1);
  }
  setWave(i: number, n: number): void {
    this.waveEl.innerHTML = n > 1 ? `WAVE ${Array.from({ length: n }, (_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}` : '';
  }
  hint(text: string | null): void {
    if (text) this.hintEl.textContent = text;
    this.hintEl.classList.toggle('show', !!text);
  }

  // ------------------------------------------------------------------ turn order
  setOrder(current: BattleUnit | null, upcoming: BattleUnit[]): void {
    const list = (current ? [current, ...upcoming] : upcoming).slice(0, 7);
    const sig = `${current?.uid ?? '-'}|${list.map((u) => u.uid).join(',')}`;
    if (sig === this.orderSig) return;
    this.orderSig = sig;
    const html: string[] = [];
    list.forEach((u, i) => {
      const src = this.portraits.peek(u.def.id, 'face') ?? '';
      const now = i === 0 && !!current;
      html.push(`<div class="to ${u.side}${now ? ' now' : ''}${u.isBoss ? ' boss' : ''}"><img src="${src}" alt=""></div>`);
      if (now && list.length > 1) html.push('<span class="to-lbl">NEXT</span>');
    });
    this.order.innerHTML = html.join('');
    // fill in portraits that were not ready yet
    const imgs = this.order.querySelectorAll<HTMLImageElement>('.to img');
    list.forEach((u, i) => {
      if (!this.portraits.peek(u.def.id, 'face') && imgs[i]) this.portraits.into(imgs[i], u.def, 'face', u.side);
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
    d.style.left = `${x + (n % 2 ? 18 : -12)}px`;
    d.style.top = `${y - n * 24}px`;
    const dur = 1.05 / Math.max(1, this.timeScale * 0.75);
    d.style.animationDuration = `${dur}s`;
    this.fxLayer.appendChild(d);
    setTimeout(() => d.remove(), dur * 1000 + 300);
  }

  pop(x: number, y: number, text: string, cls = ''): void {
    const d = el('div', `pop ${cls}`, text);
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    this.fxLayer.appendChild(d);
    setTimeout(() => d.remove(), 1500);
  }

  // ------------------------------------------------------------------ cut-in & banners
  /** `dur` is in battle seconds: the cut-in follows ×2 speed and holds while paused. */
  async cutIn(o: { name: string; title: string; ult: string; quote: string; race: string; img: string; enemy: boolean; dur: number }): Promise<void> {
    const race = RACE_INFO[o.race as keyof typeof RACE_INFO];
    const c = this.cutEl;
    c.className = `bh-cutin ${o.enemy ? 'enemy' : 'hero'}`;
    c.style.setProperty('--rc', race.color);
    c.style.setProperty('--rg', race.glow);
    c.style.setProperty('--dur', `${o.dur / this.timeScale}s`);
    c.innerHTML = `
      <div class="ci-band"><div class="ci-lines"></div><div class="ci-art"><img src="${o.img}" alt=""></div></div>
      <div class="ci-text">
        <div class="ci-kind">${o.enemy ? 'ENEMY ULTIMATE' : 'ULTIMATE'}</div>
        <div class="ci-ult">${o.ult}</div>
        <div class="ci-who">${o.name} <span>${o.title}</span></div>
        ${o.quote ? `<div class="ci-quote">“${o.quote}”</div>` : ''}
      </div>`;
    void c.offsetWidth;
    c.classList.add('play');
    await this.wait(o.dur);
    c.classList.remove('play');
    c.classList.add('out');
    setTimeout(() => { if (c.classList.contains('out')) { c.className = 'bh-cutin'; c.innerHTML = ''; } }, 260);
  }

  /** `ms` is in battle time (scaled by ×2, held while paused). */
  async banner(text: string, cls = '', ms = 1300, sub = ''): Promise<void> {
    const b = this.bannerEl;
    b.className = `bh-banner ${cls}`;
    b.innerHTML = `<div class="band"><span>${numerals(text)}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
    b.style.animationDuration = `${ms / 1000 / this.timeScale}s`;
    void b.offsetWidth;
    b.classList.add('show');
    await this.wait(ms / 1000);
    if (!cls.includes('victory') && !cls.includes('defeat')) b.classList.remove('show');
  }

  clearBanner(): void {
    this.bannerEl.className = 'bh-banner';
  }

  dispose(): void {
    this.root.remove();
  }
}
