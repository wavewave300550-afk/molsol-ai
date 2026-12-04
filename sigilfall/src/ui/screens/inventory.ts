/**
 * Inventory: currencies, materials and consumables; tomes raise the account level.
 */
import { Vector3 } from 'three';
import { audio } from '../../audio/audio';
import { MAX_LEVEL, expToNext } from '../../data/balance';
import { ITEMS, ITEM_ORDER, type ItemId } from '../../data/items';
import type { Ctx, Screen, Section } from '../app';
import { el, fmt } from '../dom';
import { ICON, ITEM_ICON, ITEM_RARITY } from '../icons';

type Tab = 'all' | 'currency' | 'consumable' | 'material';
const RAR_LABEL = { common: 'Common', rare: 'Rare', epic: 'Epic', legend: 'Legendary' } as const;

export class InventoryScreen implements Screen {
  readonly root: HTMLElement;
  private tab: Tab = 'all';
  private sel: ItemId = 'tome_s';
  private qty = 1;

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

  /** EXP a batch of tomes would grant and the level it would reach (mirrors Game.useItem). */
  private preview(id: ItemId, n: number): { exp: number; level: number; used: number } {
    const g = this.ctx.game;
    let level = g.level;
    let exp = g.data.exp;
    let total = 0;
    let used = 0;
    for (let i = 0; i < n && level < MAX_LEVEL; i++) {
      const gain = Math.ceil(expToNext(level) * (id === 'tome_s' ? 0.25 : 1));
      total += gain;
      exp += gain;
      used++;
      while (level < MAX_LEVEL && exp >= expToNext(level)) { exp -= expToNext(level); level++; }
    }
    return { exp: total, level, used };
  }

  private render(): void {
    const g = this.ctx.game;
    const items = ITEM_ORDER.filter((id) => this.tab === 'all' || ITEMS[id].category === this.tab);
    if (!items.includes(this.sel)) this.sel = items[0];
    const it = ITEMS[this.sel];
    const have = g.count(this.sel);
    const capped = g.level >= MAX_LEVEL;
    const rar = ITEM_RARITY[this.sel] ?? 'common';
    this.qty = Math.max(1, Math.min(this.qty, Math.max(1, have)));
    const tabs: [Tab, string, string][] = [['all', 'All', ICON.sparkle], ['currency', 'Currency', ICON.gold], ['consumable', 'Tomes', ICON.book], ['material', 'Materials', ICON.prism]];
    let use = '';
    if (it.usable) {
      const pv = this.preview(this.sel, this.qty);
      use = capped
        ? `<div class="note" style="margin-top:.5rem"><b>Max level reached.</b> Tomes can no longer be used.</div>`
        : `<div class="sec">Use</div>
          <div class="stepper">
            <button class="icon-btn light sm" data-q="-" aria-label="Less" ${this.qty <= 1 ? 'disabled' : ''}>${ICON.minus}</button>
            <div class="qv">${have ? this.qty : 0}<small>OF ${fmt(have)}</small></div>
            <button class="icon-btn light sm" data-q="+" aria-label="More" ${this.qty >= have ? 'disabled' : ''}>${ICON.plus}</button>
            <button class="btn soft small" data-q="max" ${have ? '' : 'disabled'}>Max</button>
          </div>
          ${have ? `<div class="preview">${ICON.exp}+${fmt(pv.exp)} EXP<span class="spacer"></span>Lv ${g.level}${pv.level > g.level ? ` → <b>Lv ${pv.level}</b>` : ''}</div>` : ''}`;
    }
    const goto: Partial<Record<ItemId, [Section, string]>> = { starstone: ['summon', 'Summon'], scroll: ['summon', 'Summon'], gold: ['characters', 'Awaken heroes'], prism: ['characters', 'Awaken heroes'] };
    const gt = goto[this.sel];
    this.root.innerHTML = `
      <div class="inv">
        <div class="panel orn grid-wrap side-flex">
          <div class="p-head"><div class="seg">${tabs.map(([k, l, ic]) => `<button class="${this.tab === k ? 'on' : ''}" data-t="${k}">${ic}${l}</button>`).join('')}</div></div>
          <div class="p-body">
            <div class="grid">
              ${items.map((id) => `<button class="islot rar-${ITEM_RARITY[id] ?? 'common'}${id === this.sel ? ' sel' : ''}${g.count(id) ? '' : ' zero'}" data-i="${id}" aria-label="${ITEMS[id].name}">${ITEMS[id].usable && g.count(id) && !capped ? '<i class="use-dot"></i>' : ''}${ITEM_ICON[id]}<span class="q">${fmt(g.count(id))}</span></button>`).join('')}
            </div>
          </div>
        </div>
        <div class="panel orn detail side-flex">
          <div class="p-head">
            <div class="it-hero"><div class="it-big rar-${rar}">${ITEM_ICON[this.sel]}</div><div style="min-width:0"><div class="rar-txt rar-${rar}">${RAR_LABEL[rar]} · ${it.category}</div><div class="h-title">${it.name}</div><div class="note">Owned <b>${fmt(have)}</b></div></div></div>
          </div>
          <div class="p-body">
            <div class="note" style="color:var(--ink)">${it.desc}</div>
            ${it.usable && !capped ? `<div class="note" style="margin-top:.3rem">Account Lv ${g.level} · EXP ${fmt(g.data.exp)}/${fmt(g.expNeeded)}. Hero levels always match your account level.</div>` : ''}
            ${use}
          </div>
          <div class="p-foot">${it.usable
            ? `<button class="btn primary" data-u="use" ${have && !capped ? '' : 'disabled'}>${ICON.book} Use ×${have ? this.qty : 0}</button>`
            : gt ? `<button class="btn azure" data-go="${gt[0]}">${ICON.chevR} ${gt[1]}</button>` : ''}</div>
        </div>
      </div>`;
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-t]')) b.onclick = () => { audio.sfx('tab'); this.tab = b.dataset.t as Tab; this.render(); };
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-i]')) b.onclick = () => {
      if (this.sel === b.dataset.i) return;
      audio.sfx('tap'); this.sel = b.dataset.i as ItemId; this.qty = 1; this.render();
    };
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-q]')) b.onclick = () => {
      audio.sfx('tap', { volume: 0.5 });
      const q = b.dataset.q;
      this.qty = q === 'max' ? Math.max(1, this.preview(this.sel, have).used) : this.qty + (q === '+' ? 1 : -1);
      this.render();
    };
    const gob = this.root.querySelector<HTMLButtonElement>('[data-go]');
    if (gob) gob.onclick = () => { audio.sfx('tab'); this.ctx.app.go(gob.dataset.go as Section); };
    const ub = this.root.querySelector<HTMLButtonElement>('[data-u]');
    if (ub) ub.onclick = () => {
      const r = g.useItem(this.sel, this.qty);
      if (!r.ok) { audio.sfx('error'); return; }
      audio.sfx('reward');
      if (r.to! > r.from!) this.ctx.menu.fx.burst(new Vector3(-2, 1.2, 0), 0xc8ff8a, 60, 6, 0.3, 0xffffff);
      else this.ctx.app.toast(`+${fmt(r.exp!)} account EXP`, 'ok');
      this.qty = 1;
      this.render();
    };
  }
}
