/**
 * Formation: pick five heroes (2 front, 3 back) before a battle.
 */
import { audio } from '../../audio/audio';
import type { EnemyEntry } from '../../battle/types';
import { getEnemy } from '../../data/enemies';
import { HEROES, getHero } from '../../data/heroes';
import { RACES, RACE_INFO, hasAdvantage, type Race } from '../../data/races';
import type { Ctx, Screen } from '../app';
import { el, fmt } from '../dom';
import { ICON } from '../icons';

export class FormationScreen implements Screen {
  readonly root: HTMLElement;
  readonly result: Promise<boolean>;
  private resolve!: (v: boolean) => void;
  private team: (string | null)[];
  private selSlot: number | null = null;
  private filter: Race | 'all' = 'all';
  private enemyRaces: Race[];

  constructor(private ctx: Ctx, enemies: EnemyEntry[][], private label: string) {
    this.result = new Promise((r) => (this.resolve = r));
    this.team = [...ctx.game.data.team];
    this.enemyRaces = [...new Set(enemies.flat().map((e) => getEnemy(e.enemyId).race))];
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
    const slot = (i: number) => {
      const id = this.team[i];
      if (!id) return `<button class="slot${this.selSlot === i ? ' sel' : ''}" data-slot="${i}">${i < 2 ? 'FRONT' : 'BACK'}<br>+</button>`;
      const h = getHero(id);
      return `<button class="slot filled${this.selSlot === i ? ' sel' : ''}" data-slot="${i}" style="--rc:${RACE_INFO[h.race].color}"><img data-hero="${id}"><span class="x">✕</span><span class="sn">${h.name}</span></button>`;
    };
    const owned = HEROES.filter((h) => g.owns(h.id) && (this.filter === 'all' || h.race === this.filter))
      .sort((a, b) => Number(this.advantage(b.id)) - Number(this.advantage(a.id)) || g.heroPower(b.id) - g.heroPower(a.id));
    this.root.innerHTML = `
      <div class="left">
        <div class="f-head">
          <button class="icon-btn" data-a="back" aria-label="Back">${ICON.back}</button>
          <div><div class="title">Formation</div><div class="muted" style="font-size:.75rem">${this.label}</div></div>
          <div class="spacer"></div>
          <div class="f-power"><small>TEAM POWER</small>${fmt(this.power())}</div>
        </div>
        <div class="adv-info">Enemy races: ${this.enemyRaces.map((r) => `<span class="race-badge" style="--rc:${RACE_INFO[r].color}">${RACE_INFO[r].name}</span>`).join(' ')}
          <span class="muted">· ▲ marks heroes with race advantage (×1.25)</span></div>
        <div class="f-grid" style="grid-template-rows:auto repeat(3, 4.6rem);grid-template-columns:repeat(2,5.4rem)">
          <div class="rowlbl" style="grid-column:1">BACK ROW</div><div class="rowlbl" style="grid-column:2">FRONT ROW</div>
          <div style="grid-column:1;grid-row:2">${slot(2)}</div>
          <div style="grid-column:1;grid-row:3">${slot(3)}</div>
          <div style="grid-column:1;grid-row:4">${slot(4)}</div>
          <div style="grid-column:2;grid-row:2/span 2;display:flex;align-items:center">${slot(0)}</div>
          <div style="grid-column:2;grid-row:3/span 2;display:flex;align-items:center">${slot(1)}</div>
        </div>
        <div class="row" style="margin-top:auto">
          <button class="btn ghost" data-a="autofill">Auto-Fill</button>
          <div class="spacer"></div>
          <button class="btn primary big" data-a="go" ${this.team.some(Boolean) ? '' : 'disabled'}>${ICON.sword} Battle!</button>
        </div>
      </div>
      <div class="panel right">
        <h2 style="font-size:1rem;margin-bottom:.3rem">Your Heroes <span class="muted" style="font-size:.7rem;font-family:var(--sans)">tap to add / remove</span></h2>
        <div class="tabs" style="margin-bottom:.4rem">
          <button class="tab${this.filter === 'all' ? ' on' : ''}" data-f="all">All</button>
          ${RACES.map((r) => `<button class="tab${this.filter === r ? ' on' : ''}" data-f="${r}"><i class="race-dot" style="--rc:${RACE_INFO[r].color}"></i></button>`).join('')}
        </div>
        <div class="roster scroll-y" style="flex:1;min-height:0">
          ${owned.map((h) => `<button class="hcell${this.team.includes(h.id) ? ' in' : ''}${this.advantage(h.id) ? ' adv' : ''}" data-hero-cell="${h.id}" style="--rc:${RACE_INFO[h.race].color}">
            <img data-hero="${h.id}"><span class="st">${'★'.repeat(g.stars(h.id))}</span><span class="rd"><i class="race-dot" style="--rc:${RACE_INFO[h.race].color}"></i></span><span class="nm">${h.name}</span></button>`).join('')}
        </div>
      </div>`;
    for (const img of this.root.querySelectorAll<HTMLImageElement>('img[data-hero]')) this.ctx.portraits.into(img, getHero(img.dataset.hero!), 'face');
    this.root.querySelector<HTMLButtonElement>('[data-a=back]')!.onclick = () => { audio.sfx('back'); this.resolve(false); };
    this.root.querySelector<HTMLButtonElement>('[data-a=go]')!.onclick = () => {
      if (!this.team.some(Boolean)) return;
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
        if (dest < 0) { audio.sfx('error'); this.ctx.app.toast('Team is full — tap a slot to free it.'); return; }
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
