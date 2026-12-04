/**
 * Inventory: currencies, materials and consumables; tomes raise the account level.
 */
import { Vector3 } from 'three';
import { audio } from '../../audio/audio';
import { MAX_LEVEL } from '../../data/balance';
import { ITEMS, ITEM_ORDER, type ItemId } from '../../data/items';
import type { Ctx, Screen } from '../app';
import { el, fmt } from '../dom';
import { ITEM_ICON } from '../icons';

type Tab = 'all' | 'currency' | 'consumable' | 'material';

export class InventoryScreen implements Screen {
  readonly root: HTMLElement;
  private tab: Tab = 'all';
  private sel: ItemId = 'tome_s';

  constructor(private ctx: Ctx) {
    this.root = el('div', 'screen inventory');
  }

  mount(): void {
    this.ctx.menu.setMode({ kind: 'team', heroIds: this.ctx.game.data.team });
    this.render();
  }

  unmount(): void {
    this.root.remove();
  }

  private render(): void {
    const g = this.ctx.game;
    const items = ITEM_ORDER.filter((id) => this.tab === 'all' || ITEMS[id].category === this.tab);
    const it = ITEMS[this.sel];
    const have = g.count(this.sel);
    const capped = g.level >= MAX_LEVEL;
    const tabs: [Tab, string][] = [['all', 'All'], ['currency', 'Currency'], ['consumable', 'Consumables'], ['material', 'Materials']];
    this.root.innerHTML = `
      <div class="inv">
        <div class="panel grid-wrap">
          <div class="tabs">${tabs.map(([k, l]) => `<button class="tab${this.tab === k ? ' on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>
          <div class="grid scroll-y">
            ${items.map((id) => `<button class="islot${id === this.sel ? ' sel' : ''}${id === 'tome_l' || id === 'prism' ? ' r-legend' : id === 'scroll' ? ' r-epic' : ''}" data-i="${id}">${ITEM_ICON[id]}<span class="q">${fmt(g.count(id))}</span></button>`).join('')}
          </div>
        </div>
        <div class="panel detail">
          <div class="row"><div class="big-ico">${ITEM_ICON[this.sel]}</div><div><div class="stage-id">${it.category.toUpperCase()}</div><div class="stage-name" style="padding:0">${it.name}</div><div class="muted" style="font-size:.8rem">Owned: <b style="color:var(--gold2)">${fmt(have)}</b></div></div></div>
          <div class="divider"></div>
          <div style="font-size:.85rem;line-height:1.5">${it.desc}</div>
          ${it.usable ? `
            <div class="muted" style="font-size:.75rem;margin-top:.3rem">Account Lv ${g.level}${capped ? ' (MAX)' : ` · EXP ${fmt(g.data.exp)}/${fmt(g.expNeeded)}`}. Hero levels always match your account level.</div>
            <div class="qty" style="margin-top:auto">
              <button class="btn" data-u="1" ${have >= 1 && !capped ? '' : 'disabled'}>Use ×1</button>
              <button class="btn" data-u="5" ${have >= 5 && !capped ? '' : 'disabled'}>Use ×5</button>
              <button class="btn primary" data-u="max" ${have >= 1 && !capped ? '' : 'disabled'}>Use All</button>
            </div>` : `<div class="muted" style="font-size:.75rem;margin-top:auto">${this.sel === 'starstone' || this.sel === 'scroll' ? 'Spend at the Summon altar.' : this.sel === 'prism' ? 'Used automatically when awakening heroes in Characters.' : 'Spent on hero awakening.'}</div>`}
        </div>
      </div>`;
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-t]')) b.onclick = () => { audio.sfx('tab'); this.tab = b.dataset.t as Tab; this.render(); };
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-i]')) b.onclick = () => { audio.sfx('tap'); this.sel = b.dataset.i as ItemId; this.render(); };
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-u]')) {
      b.onclick = () => {
        const n = b.dataset.u === 'max' ? g.count(this.sel) : Number(b.dataset.u);
        const r = g.useItem(this.sel, n);
        if (!r.ok) { audio.sfx('error'); return; }
        audio.sfx('reward');
        if (r.to! > r.from!) {
          this.ctx.menu.fx.burst(new Vector3(-2, 1.2, 0), 0xc8ff8a, 60, 6, 0.3, 0xffffff);
        } else this.ctx.app.toast(`+${fmt(r.exp!)} account EXP`);
        this.render();
      };
    }
  }
}
