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
import { ICON, ITEM_ICON, ITEM_RARITY } from '../icons';
import { raceIcon } from '../widgets';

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
      ? `<span class="cost">${c.currency === 'scroll' ? ICON.scroll : ICON.starstone}${fmt(c.amount)}</span>`
      : `<span class="cost">${ICON.starstone}${fmt(n === 1 ? SUMMON_COST_SINGLE : SUMMON_COST_TEN)}</span>`;
    const owned = g.ownedHeroes().length;
    const left = SUMMON_PITY - g.data.pity;
    const feat = [...HEROES.filter((h) => !g.owns(h.id)), ...HEROES].slice(0, 3);
    this.root.innerHTML = `
      <div class="panel orn side right sum-panel">
        <div class="sum-banner">
          <div class="k">ASTRAL CONVERGENCE</div>
          <div class="t">Every Hero is <span class="ssr">SSR</span></div>
          <div class="d">Answer the Altar's call. Duplicates become shards for Awakening.</div>
          <div class="feat">${feat.map((h) => `<img data-hero="${h.id}" alt="${h.name}">`).join('')}</div>
        </div>
        <div class="p-body">
          <div class="stat-line">${ICON.sparkle} Hero guaranteed within<span class="spacer"></span><b>${left}</b>&nbsp;pull${left === 1 ? '' : 's'}</div>
          <div class="pbar azure"><i style="width:${(g.data.pity / SUMMON_PITY) * 100}%"></i></div>
          <div class="stat-line">${ICON.team} Heroes collected<span class="spacer"></span><b>${owned}/${HEROES.length}</b></div>
          <div class="pbar rose"><i style="width:${(owned / HEROES.length) * 100}%"></i></div>
          <div class="stat-line" style="margin-top:.6rem"><div class="have"><span class="chip">${ICON.starstone}${fmt(g.count('starstone'))}</span><span class="chip">${ICON.scroll}${fmt(g.count('scroll'))}</span></div><span class="spacer"></span><button class="btn soft small" data-a="rates">${ICON.info} Rates</button></div>
          <div class="note" style="margin-top:.35rem">Every ×10 holds at least one hero. Summon Scrolls are spent before Starstones.</div>
        </div>
        <div class="sum-btns">
          <button class="btn azure" data-n="1" ${c1 ? '' : 'disabled'}><span>Summon ×1</span>${costHtml(c1, 1)}</button>
          <button class="btn primary" data-n="10" ${c10 ? '' : 'disabled'}><span>Summon ×10</span>${costHtml(c10, 10)}</button>
        </div>
      </div>`;
    for (const img of this.root.querySelectorAll<HTMLImageElement>('img[data-hero]')) this.ctx.portraits.into(img, getHero(img.dataset.hero!), 'face');
    this.root.querySelector<HTMLButtonElement>('[data-a=rates]')!.onclick = () => this.showRates();
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-n]')) {
      b.onclick = () => void this.pull(Number(b.dataset.n) as 1 | 10);
    }
  }

  private showRates(): void {
    audio.sfx('tap');
    const total = SUMMON_TABLE.reduce((s, e) => s + e.weight, 0);
    const rows = SUMMON_TABLE.map((e) => {
      const hero = e.result.kind === 'hero';
      const icon = e.result.kind === 'item' ? ITEM_ICON[e.result.itemId] : ICON.sparkle;
      const label = e.result.kind === 'item' ? `${ITEMS[e.result.itemId].name}${e.result.amount > 1 ? ` ×${fmt(e.result.amount)}` : ''}` : 'SSR Hero (any of 14)';
      return `<tr class="${hero ? 'hero' : ''}"><td>${icon}${label}</td><td>${((e.weight / total) * 100).toFixed(1)}%</td></tr>`;
    }).join('');
    this.ctx.app.modal(`
      <button class="icon-btn light sm close" data-a="close" aria-label="Close">${ICON.close}</button>
      <div class="p-head"><div class="kicker">${ICON.info} Astral Convergence</div><div class="h-title">Summon Rates</div><div class="orn-line"></div></div>
      <div class="p-body">
        <table class="rates">${rows}</table>
        <ul class="tips" style="margin-top:.6rem">
          <li>${ICON.star}<span>Every hero is <b>SSR</b> and each is equally likely.</span></li>
          <li>${ICON.check}<span>Every <b>×10</b> summon contains at least one hero. If your very first summon is a ×10, its hero is one you don't own yet.</span></li>
          <li>${ICON.hourglass}<span>If ${SUMMON_PITY} summons pass without a hero, the next one is guaranteed to be a hero.</span></li>
          <li>${ICON.sparkle}<span>A duplicate hero becomes <b>10 shards</b> for Awakening.</span></li>
        </ul>
      </div>`);
  }

  private async pull(n: 1 | 10): Promise<void> {
    if (this.busy) return;
    const g = this.ctx.game;
    const res = g.summon(n);
    if (!res) { audio.sfx('error'); this.ctx.app.toast('Not enough Starstones or Scrolls.', 'err'); return; }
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
    const again = await this.reveal(res, n);
    this.ctx.menu.showOnAltar(null);
    this.root.classList.remove('hidden');
    this.ctx.app.setShellVisible(true);
    this.busy = false;
    this.render();
    if (again) void this.pull(n);
  }

  /** @returns true when the player chose "Summon again" */
  private reveal(res: SummonResult[], n: 1 | 10): Promise<boolean> {
    return new Promise((resolve) => {
      const g = this.ctx.game;
      const heroes = res.filter((x) => x.kind === 'hero').length;
      const r = el('div', 'reveal', `<div class="rv-title">${heroes ? `<span class="num">${heroes}</span> HERO${heroes > 1 ? 'ES' : ''} ANSWERED` : 'SUMMON RESULTS'}</div>`);
      const grid = el('div', `grid${res.length === 1 ? ' one' : ''}`);
      r.appendChild(grid);
      const cost = g.summonCost(n);
      const foot = el('div', 'rv-foot', `
        <button class="btn ghost" data-a="again" ${cost ? '' : 'disabled'}>${ICON.retry} Again ×${n}${cost ? `<span class="cost">${cost.currency === 'scroll' ? ICON.scroll : ICON.starstone}${fmt(cost.amount)}</span>` : ''}</button>
        <button class="btn primary" data-a="ok">${ICON.check} Continue</button>`);
      foot.style.visibility = 'hidden';
      const hint = el('div', 'hint', 'Tap to reveal all');
      r.append(foot, hint);
      res.forEach((x) => {
        const card = el('div', 'rcard');
        if (x.kind === 'hero') {
          const h = getHero(x.heroId);
          card.classList.add('hero');
          card.style.setProperty('--rc', RACE_INFO[h.race].color);
          card.innerHTML = `<div class="face"><span class="ssr">SSR</span>${x.isNew ? '<span class="tag new">NEW</span>' : `<span class="dup">+${x.shards} SHARDS</span>`}<img alt=""><div class="lb">${h.name}<small>${RACE_INFO[h.race].name} · ${h.role}</small></div></div>`;
          this.ctx.portraits.into(card.querySelector('img')!, h, res.length === 1 ? 'bust' : 'face');
          if (res.length === 1) card.querySelector('.lb')!.insertAdjacentHTML('afterbegin', raceIcon(h.race));
        } else {
          const it = ITEMS[x.itemId];
          card.classList.add(`rar-${ITEM_RARITY[x.itemId] ?? 'common'}`);
          card.innerHTML = `<div class="face">${ITEM_ICON[x.itemId]}<div class="lb">${it.name}<small>×${fmt(x.amount)}</small></div></div>`;
        }
        grid.appendChild(card);
      });
      this.ctx.app.overlay(r);
      const cards = [...grid.children] as HTMLElement[];
      let i = 0;
      let timer = 0;
      const done = () => { foot.style.visibility = 'visible'; hint.style.visibility = 'hidden'; };
      const step = () => {
        if (i >= cards.length) { done(); return; }
        const c = cards[i];
        const isHero = res[i].kind === 'hero';
        c.classList.add('in');
        audio.sfx(isHero ? 'revealSSR' : 'reveal', { volume: isHero ? 0.9 : 0.5 });
        i++;
        timer = window.setTimeout(step, isHero ? 520 : 160);
      };
      timer = window.setTimeout(step, 200);
      r.addEventListener('pointerup', (e) => {
        if ((e.target as HTMLElement).closest('.rv-foot')) return;
        if (i < cards.length) { clearTimeout(timer); cards.forEach((c) => c.classList.add('in')); i = cards.length; audio.sfx('reveal', { volume: 0.5 }); done(); }
      });
      const close = (again: boolean) => {
        audio.sfx('confirm');
        r.classList.add('out');
        r.style.pointerEvents = 'none';
        setTimeout(() => r.remove(), 200);
        resolve(again);
      };
      foot.querySelector<HTMLButtonElement>('[data-a=ok]')!.onclick = () => close(false);
      foot.querySelector<HTMLButtonElement>('[data-a=again]')!.onclick = () => close(true);
    });
  }
}
