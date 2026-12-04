/**
 * Formation: pick five heroes (2 front, 3 back) before a battle, or edit the saved team.
 */
import { audio } from '../../audio/audio';
import type { EnemyEntry } from '../../battle/types';
import { getEnemy } from '../../data/enemies';
import { HEROES, getHero } from '../../data/heroes';
import { RACES, RACE_INFO, hasAdvantage, type Race } from '../../data/races';
import type { Ctx, Screen } from '../app';
import { el, fmt } from '../dom';
import { ICON } from '../icons';
import { raceChip, raceIcon } from '../widgets';

/** Roster card shared by Formation and Characters. */
export function heroCell(ctx: Ctx, id: string, o: { sel?: boolean; inTeam?: boolean; adv?: boolean; check?: boolean; attr?: string }): string {
  const g = ctx.game;
  const h = getHero(id);
  const owned = g.owns(id);
  const st = g.stars(id);
  return `<button class="hcell${owned ? '' : ' locked'}${o.sel ? ' sel' : ''}${o.check ? ' in' : ''}" ${o.attr ?? ''} style="--rc:${RACE_INFO[h.race].color}" aria-label="${h.name}">
    <span class="art"><img data-hero="${id}" alt="">${raceIcon(h.race)}${o.inTeam && !o.check ? '<span class="tag team">TEAM</span>' : ''}${o.adv ? `<span class="adv" title="Race advantage">${ICON.up}</span>` : ''}${st ? `<span class="st">${'★'.repeat(st)}</span>` : ''}${o.check ? `<span class="check"><i>${ICON.check}</i></span>` : ''}${owned ? '' : `<span class="lockic">${ICON.lock}</span>`}</span>
    <span class="nm">${h.name.split(' ')[0]}</span></button>`;
}

export class FormationScreen implements Screen {
  readonly root: HTMLElement;
  readonly result: Promise<boolean>;
  private resolve!: (v: boolean) => void;
  private team: (string | null)[];
  private selSlot: number | null = null;
  private filter: Race | 'all' = 'all';
  private enemyRaces: Race[];
  private manage: boolean;

  constructor(private ctx: Ctx, enemies: EnemyEntry[][], private label: string, opts: { manage?: boolean } = {}) {
    this.result = new Promise((r) => (this.resolve = r));
    this.team = [...ctx.game.data.team];
    this.enemyRaces = [...new Set(enemies.flat().map((e) => getEnemy(e.enemyId).race))];
    this.manage = !!opts.manage;
    this.root = el('div', 'screen formation');
  }

  mount(): void {
    this.render();
    this.ctx.menu.setMode({ kind: 'team', heroIds: this.team });
    this.ctx.stage.setView(this.ctx.menu);
  }

  unmount(): void {
    this.root.remove();
  }

  private advantage(id: string): boolean {
    const r = getHero(id).race;
    return this.enemyRaces.some((e) => hasAdvantage(r, e));
  }

  private power(): number {
    return this.team.reduce((s, id) => s + (id ? this.ctx.game.heroPower(id) : 0), 0);
  }

  private render(): void {
    const g = this.ctx.game;
    const scroll = this.root.querySelector('.f-roster .p-body')?.scrollTop ?? 0;
    const slot = (i: number) => {
      const id = this.team[i];
      const row = i < 2 ? 'FRONT' : 'BACK';
      if (!id) return `<button class="slot${this.selSlot === i ? ' sel' : ''}" data-slot="${i}" aria-label="Empty ${row.toLowerCase()} slot"><span><span class="plus">+</span>${row}</span></button>`;
      const h = getHero(id);
      return `<button class="slot filled${this.selSlot === i ? ' sel' : ''}" data-slot="${i}" style="--rc:${RACE_INFO[h.race].color}" aria-label="Remove ${h.name}"><img data-hero="${id}" alt="">${raceIcon(h.race)}<span class="x">${ICON.close}</span><span class="sn">${h.name.split(' ')[0]}</span></button>`;
    };
    const owned = HEROES.filter((h) => g.owns(h.id) && (this.filter === 'all' || h.race === this.filter))
      .sort((a, b) => Number(this.advantage(b.id)) - Number(this.advantage(a.id)) || g.heroPower(b.id) - g.heroPower(a.id));
    const count = this.team.filter(Boolean).length;
    this.root.innerHTML = `
      <div class="left">
        <div class="f-head">
          <button class="icon-btn" data-a="back" aria-label="Back">${ICON.back}</button>
          <div class="ttl"><div class="kicker">${this.manage ? `${ICON.team} Party` : `${ICON.swords} ${this.label}`}</div><div class="h-title">${this.manage ? 'Edit Team' : 'Formation'}</div></div>
          <div class="spacer"></div>
          <div class="f-power glass"><small>TEAM POWER</small><b>${fmt(this.power())}</b></div>
        </div>
        ${this.enemyRaces.length ? `<div class="f-info glass"><span class="lbl">Enemies</span>${this.enemyRaces.map((r) => raceChip(r)).join('')}<span class="lbl" style="margin-left:.3rem"><span class="adv-mini">${ICON.up}</span> = advantage</span></div>` : `<div class="f-info glass"><span class="lbl">Tap a hero to add them · tap a slot to free it</span></div>`}
        <div class="f-board">
          <div class="f-grid glass">
            <div class="rowlbl" style="grid-column:1">BACK ROW</div><div class="rowlbl" style="grid-column:2">FRONT ROW</div>
            <div style="grid-column:1;grid-row:2">${slot(2)}</div>
            <div style="grid-column:1;grid-row:3">${slot(3)}</div>
            <div style="grid-column:1;grid-row:4">${slot(4)}</div>
            <div class="fcell" style="grid-column:2;grid-row:2/span 2">${slot(0)}</div>
            <div class="fcell" style="grid-column:2;grid-row:3/span 2">${slot(1)}</div>
          </div>
        </div>
        <div class="f-actions">
          <button class="btn ghost" data-a="autofill">${ICON.sparkle} Auto-Fill</button>
          <span class="f-count glass">${count}/5</span>
          <div class="spacer"></div>
          <button class="btn primary big cta" data-a="go" ${count ? '' : 'disabled'}>${this.manage ? `${ICON.check} Save Team` : `${ICON.swords} Battle`}</button>
        </div>
      </div>
      <div class="panel orn right f-roster">
        <div class="p-head">
          <div class="row"><div class="h-title" style="font-size:1.05rem;flex:1">Your Heroes</div><span class="chip">${g.ownedHeroes().length}</span></div>
          <div class="filters scroll-x">
            <button class="all${this.filter === 'all' ? ' on' : ''}" data-f="all">All</button>
            ${RACES.map((r) => `<button class="${this.filter === r ? 'on' : ''}" data-f="${r}" aria-label="${RACE_INFO[r].name}">${raceIcon(r)}</button>`).join('')}
          </div>
        </div>
        <div class="p-body">
          <div class="roster">${owned.map((h) => heroCell(this.ctx, h.id, { check: this.team.includes(h.id), adv: this.advantage(h.id), attr: `data-hero-cell="${h.id}"` })).join('') || '<div class="note">No heroes of this race yet.</div>'}</div>
        </div>
      </div>`;
    this.root.querySelector('.f-roster .p-body')!.scrollTop = scroll;
    for (const img of this.root.querySelectorAll<HTMLImageElement>('img[data-hero]')) this.ctx.portraits.into(img, getHero(img.dataset.hero!), 'face');
    this.root.querySelector<HTMLButtonElement>('[data-a=back]')!.onclick = () => { audio.sfx('back'); this.resolve(false); };
    const go = this.root.querySelector<HTMLButtonElement>('[data-a=go]')!;
    go.onclick = () => {
      if (!this.team.some(Boolean) || go.disabled) return;
      go.disabled = true;
      audio.sfx('confirm');
      this.ctx.game.setTeam(this.team);
      this.resolve(true);
    };
    this.root.querySelector<HTMLButtonElement>('[data-a=autofill]')!.onclick = () => { audio.sfx('tap'); this.autoFill(); };
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-f]')) b.onclick = () => { audio.sfx('tab'); this.filter = b.dataset.f as Race | 'all'; this.render(); };
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-slot]')) {
      b.onclick = () => {
        const i = Number(b.dataset.slot);
        if (this.team[i]) {
          audio.sfx('back');
          this.team[i] = null;
          this.selSlot = i;
          this.changed();
        } else {
          audio.sfx('tap');
          this.selSlot = this.selSlot === i ? null : i;
          this.render();
        }
      };
    }
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-hero-cell]')) {
      b.onclick = () => {
        const id = b.dataset.heroCell!;
        const at = this.team.indexOf(id);
        if (at >= 0) {
          audio.sfx('back');
          this.team[at] = null;
          this.changed();
          return;
        }
        let dest = this.selSlot != null && !this.team[this.selSlot] ? this.selSlot : this.team.indexOf(null);
        if (dest < 0 && this.selSlot != null) dest = this.selSlot;
        if (dest < 0) { audio.sfx('error'); this.ctx.app.toast('Team is full · tap a slot to free it.', 'err'); return; }
        audio.sfx('confirm');
        this.team[dest] = id;
        this.selSlot = null;
        this.changed();
      };
    }
  }

  private changed(): void {
    this.render();
    this.ctx.menu.setMode({ kind: 'team', heroIds: this.team });
  }

  /** strongest heroes first, preferring race advantage; guardians/warriors to the front */
  private autoFill(): void {
    const g = this.ctx.game;
    const pick = g.ownedHeroes()
      .map((id) => ({ id, score: g.heroPower(id) * (this.advantage(id) ? 1.3 : 1) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((x) => x.id);
    const front = pick.filter((id) => ['Guardian', 'Warrior'].includes(getHero(id).role));
    const back = pick.filter((id) => !front.includes(id));
    const order = [...front.slice(0, 2), ...back, ...front.slice(2)];
    // keep two front-liners if possible
    const team: (string | null)[] = [null, null, null, null, null];
    const fr = order.filter((id) => front.includes(id)).slice(0, 2);
    const rest = order.filter((id) => !fr.includes(id));
    fr.forEach((id, i) => (team[i] = id));
    let slot = fr.length;
    for (const id of rest) {
      while (slot < 5 && team[slot]) slot++;
      if (slot < 5) team[slot++] = id;
    }
    this.team = team;
    this.changed();
  }
}
