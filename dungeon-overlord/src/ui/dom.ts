// Tiny DOM helpers for the UI (no framework). Everything is built with createElement /
// textContent; user-provided strings never go through innerHTML.
import { RACE, RARITY, SPECIES } from '../game/data';
import type { Game } from '../game/game';
import type { Cost, ResKey, Role } from '../game/types';
import { icon } from './icons';

export type Child = Node | string | number | null | undefined | false | Child[];
export type Attrs = Record<string, unknown>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') {
        if (typeof v === 'string') el.style.cssText = v;
        else Object.assign(el.style, v);
      } else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k in el && k !== 'list') (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Node, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function fmt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function fmtK(n: number): string {
  const a = Math.abs(n);
  if (a >= 100000) return Math.round(n / 1000) + 'k';
  if (a >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  if (a >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(n));
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const RES_KEYS: ResKey[] = ['gold', 'mana', 'crystal', 'soul'];
export const RES_NAME: Record<ResKey, string> = { gold: 'ทอง', mana: 'มานา', crystal: 'ผลึก', soul: 'วิญญาณ' };
export const RES_EN: Record<ResKey, string> = { gold: 'Gold', mana: 'Mana', crystal: 'Crystal', soul: 'Soul' };

export const ROLE_TH: Record<Role, string> = {
  tank: 'แทงก์', melee: 'ประชิด', ranged: 'ระยะไกล', caster: 'เวทมนตร์', support: 'สนับสนุน', assassin: 'ลอบสังหาร',
};

export const KIND_TH = { normal: 'ปกติ', elite: 'ยอดฝีมือ', hero: 'ปาร์ตี้วีรชน' } as const;

/** Resource cost chips; a chip turns red when the player can't afford that part. */
export function costEl(game: Game | null, c: Cost | null | undefined, opts: { big?: boolean; free?: string } = {}): HTMLElement {
  const el = h('span', { class: 'cost' + (opts.big ? ' big' : '') });
  const keys = RES_KEYS.filter((k) => (c?.[k] ?? 0) > 0);
  if (!keys.length) { el.appendChild(h('span', { class: 'chip free' }, opts.free ?? 'ฟรี')); return el; }
  for (const k of keys) {
    const v = c![k]!;
    const short = game ? game.s.res[k] < v : false;
    el.appendChild(h('span', { class: `chip res-${k}${short ? ' short' : ''}` }, icon(k, 14), fmt(v)));
  }
  return el;
}

/** Gain chips (+n). */
export function gainEl(r: Partial<Record<ResKey, number>>, sign = '+'): HTMLElement {
  const el = h('span', { class: 'cost' });
  for (const k of RES_KEYS) {
    const v = r[k] ?? 0;
    if (!v) continue;
    el.appendChild(h('span', { class: `chip res-${k}` }, icon(k, 14), `${sign}${fmt(v)}`));
  }
  if (!el.childNodes.length) el.appendChild(h('span', { class: 'chip free' }, '—'));
  return el;
}

/** Monster / adventurer portrait with a gradient placeholder until the 3D render is ready. */
export function portrait(get: () => string, opts: { size?: number; color?: string; label?: string; cls?: string } = {}): HTMLElement {
  const size = opts.size ?? 56;
  const box = h('div', {
    class: 'portrait ' + (opts.cls ?? ''),
    style: `width:${size}px;height:${size}px;--pc:${opts.color ?? '#8a6a4a'}`,
  });
  const ph = h('span', { class: 'ph' }, (opts.label ?? '?').slice(0, 2));
  box.appendChild(ph);
  let tries = 0;
  const tryLoad = () => {
    let url = '';
    try { url = get(); } catch { url = ''; }
    if (url) {
      const img = h('img', { src: url, alt: '', draggable: false });
      box.appendChild(img);
      ph.remove();
      return;
    }
    if (++tries < 40 && box.isConnected !== false) setTimeout(tryLoad, 120 + tries * 30);
  };
  tryLoad();
  return box;
}

export function speciesColor(sp: string): string {
  const d = SPECIES[sp as keyof typeof SPECIES];
  return d ? RACE[d.race].color : '#c9a36a';
}

export function rarityColor(r: keyof typeof RARITY): string { return RARITY[r].color; }

export function bar(frac: number, cls = '', label?: string): HTMLElement {
  const f = Math.max(0, Math.min(1, frac));
  return h('div', { class: 'bar ' + cls },
    h('div', { class: 'fill', style: `width:${(f * 100).toFixed(1)}%` }),
    label ? h('span', { class: 'lbl' }, label) : null);
}

export function setBar(el: HTMLElement, frac: number, label?: string): void {
  const fill = el.querySelector('.fill') as HTMLElement | null;
  if (fill) fill.style.width = `${(Math.max(0, Math.min(1, frac)) * 100).toFixed(1)}%`;
  if (label !== undefined) {
    const l = el.querySelector('.lbl');
    if (l) l.textContent = label;
  }
}

export function section(title: string, ...children: Child[]): HTMLElement {
  return h('section', { class: 'sec' }, h('h3', null, title), ...children);
}

export function statRow(label: string, value: Child, cls = ''): HTMLElement {
  return h('div', { class: 'srow ' + cls }, h('span', { class: 'k' }, label), h('span', { class: 'v' }, value));
}
