import type { GameContext, PageView, TabId } from '../../game/context';
import type { HubStation } from '../../render/scenes/HubScene';
import { allCharacters } from '../../data/roster';
import { h, pressable } from '../dom';
import { icon, type IconName } from '../icons';
import { createAdventurePage } from './AdventurePage';
import { createCharactersPage } from './CharactersPage';
import { createInventoryPage } from './InventoryPage';
import { createSummonPage } from './SummonPage';
import { createTowerPage } from './TowerPage';

interface TabDef {
  id: TabId;
  label: string;
  icon: IconName;
  color: string;
  edge: string;
  station: HubStation;
  create(ctx: GameContext): PageView;
}

/** Bottom navigation, left to right. Adventure (main story) sits in the centre. */
export const TABS: TabDef[] = [
  { id: 'summon', label: 'Summon', icon: 'summon', color: '#d9c6ff', edge: '#a98bf0', station: 'summon', create: createSummonPage },
  { id: 'characters', label: 'Characters', icon: 'characters', color: '#bfe3ff', edge: '#7fbef3', station: 'characters', create: createCharactersPage },
  { id: 'adventure', label: 'Adventure', icon: 'adventure', color: '#ffe7a3', edge: '#f2b94a', station: 'adventure', create: createAdventurePage },
  { id: 'tower', label: 'Tower', icon: 'tower', color: '#ffc8dd', edge: '#ff8fbd', station: 'tower', create: createTowerPage },
  { id: 'inventory', label: 'Inventory', icon: 'inventory', color: '#c4f2e1', edge: '#6fd2ae', station: 'inventory', create: createInventoryPage },
];

/** Menu UI: account bar, settings, page host and bottom navigation. */
export class AppShell {
  readonly el: HTMLElement;
  private pageHost: HTMLElement;
  private navItems = new Map<TabId, HTMLElement>();
  private current: { tab: TabId; view: PageView } | null = null;
  private levelEl: HTMLElement;
  private nameEl: HTMLElement;
  private top: HTMLElement;
  private panelObserver: ResizeObserver;

  constructor(private readonly ctx: GameContext) {
    this.el = h('div', { class: 'shell' });
    this.el.style.position = 'absolute';
    this.el.style.inset = '0';
    this.el.style.pointerEvents = 'none';

    // top bar: account (left), settings (top-right)
    const top = h('div', { class: 'topbar' });
    this.top = top;
    const first = allCharacters()[0];
    const avatar = h('div', { class: 'avatar' });
    if (first) avatar.append(h('img', { attrs: { src: ctx.portrait(first.id), alt: '', draggable: 'false' } }));
    this.nameEl = h('span', { class: 'name', text: ctx.save.get().accountName });
    this.levelEl = h('span', { class: 'lv', html: '' });
    const account = h('div', { class: 'account' }, avatar, h('div', { class: 'meta' }, this.nameEl, this.levelEl));
    const settings = pressable(h('button', { class: 'icon-btn', html: icon('settings'), attrs: { 'aria-label': 'Settings' } }), () => ctx.openSettings());
    top.append(account, settings);

    this.pageHost = h('div', { class: 'page-host' });

    const nav = h('nav', { class: 'nav' });
    for (const tab of TABS) {
      const item = h('button', {
        class: `nav-item ${tab.id === 'adventure' ? 'center' : ''}`,
        attrs: { 'aria-label': tab.label, 'data-tab': tab.id },
      });
      item.style.setProperty('--tab-color', tab.color);
      item.style.setProperty('--tab-edge', tab.edge);
      item.append(h('span', { class: 'bubble', html: icon(tab.icon) }), h('span', { class: 'label', text: tab.label }));
      pressable(item, () => this.show(tab.id), 'nav');
      nav.append(item);
      this.navItems.set(tab.id, item);
    }

    this.el.append(this.pageHost, top, nav);
    for (const c of [top, nav]) c.style.pointerEvents = 'auto';
    top.style.pointerEvents = 'none';

    this.panelObserver = new ResizeObserver(() => {
      if (this.current) this.ctx.hub.setBand(...this.bandOf(this.current.view));
    });
    ctx.save.changed.on('change', () => this.refreshAccount());
    this.refreshAccount();
  }

  private refreshAccount(): void {
    const s = this.ctx.save.get();
    this.nameEl.textContent = s.accountName;
    this.levelEl.innerHTML = `<small>Lv.</small>${s.accountLevel}`;
  }

  get tab(): TabId | null {
    return this.current?.tab ?? null;
  }

  /** Switches tab: UI slides, the 3D camera flies to the tab's station. */
  show(tab: TabId, instant = false): void {
    if (this.current?.tab === tab) return;
    const def = TABS.find((t) => t.id === tab)!;
    for (const [id, item] of this.navItems) item.classList.toggle('active', id === tab);

    const prev = this.current;
    if (prev) {
      prev.view.dispose?.();
      const old = prev.view.el;
      old.classList.remove('enter');
      old.classList.add('exit');
      setTimeout(() => old.remove(), 230);
    }
    const view = def.create(this.ctx);
    if (!instant) view.el.classList.add('enter');
    this.pageHost.append(view.el);
    this.current = { tab, view };
    const [top, bottom] = this.bandOf(view);
    void this.ctx.hub.goTo(def.station, instant, { top, bottom });
    this.panelObserver.disconnect();
    const panel = view.el.querySelector('.page-panel');
    if (panel) this.panelObserver.observe(panel);
  }

  /** Screen fractions covered by the top bar and by the page panel (layout values, ignores animations). */
  private bandOf(view: PageView): [number, number] {
    const H = Math.max(1, this.el.clientHeight);
    const panel = view.el.querySelector('.page-panel') as HTMLElement | null;
    const topPx = this.top.offsetTop + this.top.offsetHeight + 10;
    if (!panel) return [topPx / H, 0.2];
    const panelTop = view.el.offsetTop + panel.offsetTop - 24;
    return [topPx / H, Math.max(0, (H - panelTop) / H)];
  }

  /** Rebuilds the current page (after a battle or a settings change). */
  refresh(): void {
    if (!this.current) return;
    const tab = this.current.tab;
    this.current.view.dispose?.();
    this.current.view.el.remove();
    this.current = null;
    this.show(tab, true);
  }

  setVisible(v: boolean): void {
    this.el.style.display = v ? '' : 'none';
  }
}
