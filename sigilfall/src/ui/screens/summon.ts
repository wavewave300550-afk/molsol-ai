/**
 * Summon: single and ten-pull at the Astral Altar, with a 3D portal sequence and card reveal.
 */
import { audio } from '../../audio/audio';
import { SUMMON_COST_SINGLE, SUMMON_COST_TEN, SUMMON_PITY } from '../../data/balance';
import { getHero, HEROES } from '../../data/heroes';
import { ITEMS } from '../../data/items';
import { RACE_INFO } from '../../data/races';
import { SUMMON_TABLE, type SummonResult } from '../../game/summon';
import type { Ctx, Screen } from '../app';
import { el, fmt } from '../dom';
import { ICON, ITEM_ICON } from '../icons';

export class SummonScreen implements Screen {
  readonly root: HTMLElement;
  private busy = false;

  constructor(private ctx: Ctx) {
    this.root = el('div', 'screen summon');
  }

  mount(): void {
    this.ctx.menu.setMode({ kind: 'summon' });
    this.render();
  }

  unmount(): void {
    this.root.remove();
  }

  private render(): void {
    const g = this.ctx.game;
    const c1 = g.summonCost(1);
    const c10 = g.summonCost(10);
    const costHtml = (c: ReturnType<typeof g.summonCost>, n: 1 | 10) => c
      ? `<span class="cost">${c.currency === 'scroll' ? ICON.scroll : ICON.starstone}${c.amount}</span>`
      : `<span class="cost">${ICON.starstone}${n === 1 ? SUMMON_COST_SINGLE : SUMMON_COST_TEN}</span>`;
    const owned = g.ownedHeroes().length;
    const left = SUMMON_PITY - g.data.pity;
    this.root.innerHTML = `
      <div class="panel sum-panel">
        <div class="sum-banner">
          <div class="t">Astral Convergence</div>
          <div class="d">Every hero answering the Altar is <span class="ssr">SSR</span>. Duplicates become shards for <b>Awakening</b>.</div>
        </div>
        <div class="pity">Heroes collected: <b>${owned}/${HEROES.length}</b></div>
        <div class="pity">A hero is guaranteed within <b>${left}</b> summon${left === 1 ? '' : 's'} · every ×10 holds at least one hero.</div>
        <div class="row"><button class="btn small ghost" data-a="rates">${ICON.info} Rates</button><span class="muted" style="font-size:.72rem">Scrolls are used before Starstones.</span></div>
        <div class="sum-btns">
          <button class="btn" data-n="1" ${c1 ? '' : 'disabled'}><span>Summon ×1</span>${costHtml(c1, 1)}</button>
          <button class="btn primary big" data-n="10" ${c10 ? '' : 'disabled'}><span>Summon ×10</span>${costHtml(c10, 10)}</button>
        </div>
      </div>`;
    this.root.querySelector<HTMLButtonElement>('[data-a=rates]')!.onclick = () => this.showRates();
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-n]')) {
      b.onclick = () => void this.pull(Number(b.dataset.n) as 1 | 10);
    }
  }

  private showRates(): void {
    audio.sfx('tap');
    const total = SUMMON_TABLE.reduce((s, e) => s + e.weight, 0);
    const m = el('div', 'modal-back', `<div class="panel ornate" style="width:22rem">
      <h2>Summon Rates</h2>
      <table class="rates">${SUMMON_TABLE.map((e) => `<tr><td>${e.label}</td><td>${((e.weight / total) * 100).toFixed(1)}%</td></tr>`).join('')}</table>
      <div class="muted" style="font-size:.72rem;line-height:1.4">Each SSR hero is equally likely. A ×10 summon always includes at least one hero; your first ×10 grants a hero you don't own yet. If ${SUMMON_PITY} summons pass without a hero, the next is guaranteed.</div>
      <button class="btn primary" data-a="ok">Close</button></div>`);
    m.querySelector<HTMLButtonElement>('[data-a=ok]')!.onclick = () => { audio.sfx('back'); m.remove(); };
    this.ctx.app.overlay(m);
  }

  private async pull(n: 1 | 10): Promise<void> {
    if (this.busy) return;
    const g = this.ctx.game;
    const res = g.summon(n);
    if (!res) { audio.sfx('error'); this.ctx.app.toast('Not enough Starstones or Scrolls.'); return; }
    this.busy = true;
    this.ctx.app.setShellVisible(false);
    this.root.classList.add('hidden');
    audio.sfx('summonCharge');
    const best = res.some((r) => r.kind === 'hero') ? 'hero' : 'none';
    // warm up portraits during the animation
    for (const r of res) if (r.kind === 'hero') void this.ctx.portraits.get(getHero(r.heroId), 'face');
    await this.ctx.menu.summonSequence(best);
    audio.sfx('summonBurst');
    const firstHero = res.find((r) => r.kind === 'hero') as Extract<SummonResult, { kind: 'hero' }> | undefined;
    this.ctx.menu.showOnAltar(firstHero?.heroId ?? null);
    await this.reveal(res);
    this.ctx.menu.showOnAltar(null);
    this.root.classList.remove('hidden');
    this.ctx.app.setShellVisible(true);
    this.busy = false;
    this.render();
  }

  private reveal(res: SummonResult[]): Promise<void> {
    return new Promise((resolve) => {
      const r = el('div', 'reveal');
      const grid = el('div', `grid${res.length === 1 ? ' one' : ''}`);
      r.appendChild(grid);
      const btn = el('button', 'btn primary', 'Continue') as HTMLButtonElement;
      btn.style.visibility = 'hidden';
      r.appendChild(btn);
      res.forEach((x) => {
        const card = el('div', 'rcard');
        if (x.kind === 'hero') {
          const h = getHero(x.heroId);
          card.classList.add('hero');
          card.style.setProperty('--rc', RACE_INFO[h.race].color);
          card.innerHTML = `<div class="face"><span class="tag ssr">SSR</span>${x.isNew ? '<span class="newt">NEW!</span>' : `<span class="dup">+${x.shards} SHARDS</span>`}<img alt=""><div class="lb">${h.name}<br><span class="muted" style="font-weight:600;font-size:.58rem">${RACE_INFO[h.race].name} · ${h.role}</span></div></div>`;
          this.ctx.portraits.into(card.querySelector('img')!, h, 'face');
        } else {
          const it = ITEMS[x.itemId];
          card.innerHTML = `<div class="face">${ITEM_ICON[x.itemId]}<div class="lb">${it.name}<br><b style="color:var(--gold2)">×${fmt(x.amount)}</b></div></div>`;
        }
        grid.appendChild(card);
      });
      this.ctx.app.overlay(r);
      const cards = [...grid.children] as HTMLElement[];
      let i = 0;
      const step = () => {
        if (i >= cards.length) { btn.style.visibility = 'visible'; return; }
        const c = cards[i];
        const isHero = res[i].kind === 'hero';
        c.classList.add('in');
        audio.sfx(isHero ? 'revealSSR' : 'reveal', { volume: isHero ? 1 : 0.6 });
        i++;
        setTimeout(step, isHero ? 520 : 170);
      };
      setTimeout(step, 200);
      let skipped = false;
      r.addEventListener('pointerup', (e) => {
        if (e.target === btn) return;
        if (!skipped && i < cards.length) { skipped = true; cards.forEach((c) => c.classList.add('in')); i = cards.length; btn.style.visibility = 'visible'; }
      });
      btn.onclick = () => { audio.sfx('confirm'); r.remove(); resolve(); };
    });
  }
}
