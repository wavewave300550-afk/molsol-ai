/**
 * Characters: roster, 3D showcase turntable, stats, abilities, awakening and team membership.
 */
import { Vector3 } from 'three';
import { audio } from '../../audio/audio';
import { MAX_STARS, scaleStats, powerRating } from '../../data/balance';
import { HEROES, getHero } from '../../data/heroes';
import { RACES, RACE_INFO, strongAgainst, weakAgainst, type Race } from '../../data/races';
import type { AbilityDef } from '../../data/types';
import type { Ctx, Screen } from '../app';
import { el, fmt } from '../dom';
import { ICON, RACE_ICON } from '../icons';
import { heroCell } from './formation';
import { raceChip, raceIcon, sec, stars } from '../widgets';

const TARGET_TXT: Record<string, string> = {
  single: 'Single target', allEnemies: 'All enemies', frontRow: 'Front row', backRow: 'Back row', random: 'Random enemies', targetRow: 'Target row', none: 'Allies',
};

type Tab = 'stats' | 'skills' | 'awaken' | 'profile';

export class CharactersScreen implements Screen {
  readonly root: HTMLElement;
  private sel: string;
  private filter: Race | 'all' = 'all';
  private tab: Tab = 'stats';
  private dragOff: (() => void) | null = null;
  private shown: string | null = null;

  constructor(private ctx: Ctx) {
    this.root = el('div', 'screen characters');
    this.sel = ctx.game.data.team.find((x) => !!x) ?? 'kaito';
  }

  mount(): void {
    this.shown = null;
    this.render();
    const canvas = this.ctx.stage.canvas;
    let last: number | null = null;
    const down = (e: PointerEvent) => { last = e.clientX; };
    const move = (e: PointerEvent) => { if (last != null) { this.ctx.menu.drag(e.clientX - last); last = e.clientX; } };
    const up = () => { last = null; };
    canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    this.dragOff = () => {
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }

  unmount(): void {
    this.dragOff?.();
    this.ctx.menu.panelShift = 0;
    this.root.remove();
  }

  refresh(): void {
    this.render();
  }

  private render(): void {
    const g = this.ctx.game;
    const h = getHero(this.sel);
    if (this.shown !== h.id) {
      this.shown = h.id;
      this.ctx.menu.setMode({ kind: 'showcase', heroId: h.id });
      // keep the hero centred in the gap between the two panels
      this.ctx.menu.panelShift = 0.45;
    }
    const listScroll = this.root.querySelector('.ch-list .p-body')?.scrollTop ?? 0;
    const list = HEROES.filter((x) => this.filter === 'all' || x.race === this.filter)
      .sort((a, b) => Number(g.owns(b.id)) - Number(g.owns(a.id)) || g.heroPower(b.id) - g.heroPower(a.id));
    const race = RACE_INFO[h.race];
    const inTeam = g.data.team.includes(h.id);
    this.root.innerHTML = `
      <div class="panel orn side left ch-list">
        <div class="p-head">
          <div class="head-row"><div class="h-title">Heroes</div><span class="count">${g.ownedHeroes().length}/${HEROES.length}</span>
            <button class="icon-btn light sm" data-a="wheel" aria-label="Race wheel">${ICON.wheel}</button></div>
          <div class="filters scroll-x">
            <button class="all${this.filter === 'all' ? ' on' : ''}" data-f="all">All</button>
            ${RACES.map((r) => `<button class="${this.filter === r ? 'on' : ''}" data-f="${r}" aria-label="${RACE_INFO[r].name}">${raceIcon(r)}</button>`).join('')}
          </div>
        </div>
        <div class="p-body">
          <div class="roster">${list.map((x) => heroCell(this.ctx, x.id, { sel: x.id === this.sel, inTeam: g.data.team.includes(x.id), attr: `data-h="${x.id}"` })).join('')}</div>
        </div>
        <div class="p-foot"><button class="btn soft small" data-a="team">${ICON.team} Edit Team</button></div>
      </div>
      <div class="ch-stage-hint glass">${ICON.chevL}${ICON.chevR} Drag to rotate</div>
      <div class="panel orn side right ch-detail" style="--rc:${race.color}">
        <div class="p-head">
          <div class="row" style="align-items:flex-start"><div style="flex:1;min-width:0"><div class="ch-name">${h.name}</div><div class="ch-title">${h.title}</div></div><span class="ssr">SSR</span></div>
          <div class="ch-badges">${raceChip(h.race)}<span class="chip">${h.role}</span>${stars(g.stars(h.id))}${inTeam ? '<span class="tag team">IN TEAM</span>' : ''}</div>
        </div>
        <div class="seg">${(['stats', 'skills', 'awaken', 'profile'] as Tab[]).map((t) => `<button class="${this.tab === t ? 'on' : ''}" data-t="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>
        <div class="p-body">${this.tabBody()}</div>
        ${this.footer(inTeam)}
      </div>`;
    this.root.querySelector('.ch-list .p-body')!.scrollTop = listScroll;
    for (const img of this.root.querySelectorAll<HTMLImageElement>('img[data-hero]')) this.ctx.portraits.into(img, getHero(img.dataset.hero!), 'face');
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-h]')) b.onclick = () => {
      if (b.dataset.h === this.sel) return;
      audio.sfx('select'); this.sel = b.dataset.h!; this.render();
    };
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-f]')) b.onclick = () => { audio.sfx('tab'); this.filter = b.dataset.f as Race | 'all'; this.render(); };
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-t]')) b.onclick = () => { audio.sfx('tab'); this.tab = b.dataset.t as Tab; this.render(); };
    this.root.querySelector<HTMLButtonElement>('[data-a=wheel]')!.onclick = () => this.wheel();
    this.root.querySelector<HTMLButtonElement>('[data-a=team]')!.onclick = () => { audio.sfx('tap'); void this.ctx.app.editTeam(); };
    const aw = this.root.querySelector<HTMLButtonElement>('[data-a=awaken]');
    if (aw) aw.onclick = () => {
      if (g.awaken(h.id)) {
        audio.sfx('levelUp');
        this.ctx.app.toast(`${h.name} awakened to ★${g.stars(h.id)}!`, 'ok');
        this.ctx.menu.fx.pillar(new Vector3(0, 0, 0), parseInt(race.color.slice(1), 16), 1.2, 6, 1);
        this.render();
      } else audio.sfx('error');
    };
    const tm = this.root.querySelector<HTMLButtonElement>('[data-a=toggle-team]');
    if (tm) tm.onclick = () => this.toggleTeam();
    const sm = this.root.querySelector<HTMLButtonElement>('[data-a=summon]');
    if (sm) sm.onclick = () => { audio.sfx('tab'); this.ctx.app.go('summon'); };
  }

  private tabBody(): string {
    const g = this.ctx.game;
    const h = getHero(this.sel);
    const owned = g.owns(h.id);
    const st = owned ? g.heroStats(h.id) : scaleStats(h.base, g.level, 0);
    const pow = owned ? g.heroPower(h.id) : powerRating(st);
    const stars = g.stars(h.id);
    if (this.tab === 'stats') {
      const cell = (icon: string, k: string, v: string) => `<div class="stat">${icon}${k}<b>${v}</b></div>`;
      return `
        <div class="power-row"><div><small>POWER</small><br><b>${fmt(pow)}</b></div><div class="lvl"><small>LEVEL</small><br><b>${g.level}</b></div></div>
        <div class="note" style="margin-top:.35rem">Hero level always equals your account level.</div>
        <div class="statgrid">
          ${cell(ICON.heart, 'HP', fmt(st.maxHp))}${cell(ICON.sword, 'ATK', fmt(st.atk))}
          ${cell(ICON.shield, 'DEF', fmt(st.def))}${cell(ICON.speed, 'SPD', String(st.spd))}
          ${cell(ICON.bolt, 'CRIT', `${Math.round(st.crit * 100)}%`)}${cell(ICON.star, 'Awaken', `+${stars * 10}%`)}
        </div>
        ${sec('Race Matchups')}
        <div class="matchup">
          <div><span class="lbl">Strong vs</span>${strongAgainst(h.race).map((r) => raceChip(r)).join('')}</div>
          <div><span class="lbl">Weak vs</span>${weakAgainst(h.race).map((r) => raceChip(r)).join('') || '<span class="muted">None</span>'}</div>
        </div>
        <div class="note" style="margin-top:.4rem">Advantage deals <b>×1.25</b> damage. Damage is never reduced.</div>`;
    }
    if (this.tab === 'skills') {
      const ab = (k: string, cls: string, a: AbilityDef | { name: string; desc: string }, tgt?: string) =>
        `<div class="ability ${cls}"><div class="ah"><span class="k ${cls}">${k}</span><span class="an">${a.name}</span>${tgt ? `<span class="tg">${tgt}</span>` : ''}</div><div class="ad">${a.desc}</div></div>`;
      return `
        ${ab('NORMAL', 'n', h.normal, TARGET_TXT[h.normal.target])}
        ${ab('PASSIVE', 'p', h.passive, 'Automatic')}
        ${ab('ULTIMATE', 'u', h.ultimate, TARGET_TXT[h.ultimate.target])}
        <div class="note">Tap an enemy to use the Normal attack. Passives trigger on their own. Tap the hero's portrait in battle when it glows <b>ULT</b>.</div>`;
    }
    if (this.tab === 'awaken') {
      if (!owned) return `<div class="note">${h.name} has not answered your call yet. Heroes join from the <b>Summon</b> altar or story rewards.</div>`;
      const cost = g.awakenCost(h.id);
      const rec = g.data.heroes[h.id];
      if (!cost) return `<div class="awaken-box"><div class="stars">${'★'.repeat(MAX_STARS)}</div><div class="note" style="margin-top:.3rem"><b>Fully awakened!</b> ${h.name} has reached ★${MAX_STARS}.</div></div>`;
      const prism = g.count('prism');
      const short = Math.max(0, cost.shards - rec.shards);
      return `
        <div class="awaken-box">
          <div class="row"><span class="stars">${Array.from({ length: MAX_STARS }, (_, i) => (i < stars ? '★' : i === stars ? '<span style="color:#ffbf2e;opacity:.55">★</span>' : '<span class="off">★</span>')).join('')}</span><div class="spacer"></div><b style="font-size:.85rem">★${stars} → ★${cost.toStar}</b></div>
          <div class="aw-row">${ICON.sparkle} Shards<div class="pbar rose"><i style="width:${Math.min(100, (rec.shards / cost.shards) * 100)}%"></i></div><b>${rec.shards}/${cost.shards}</b></div>
          <div class="aw-row">${ICON.prism} Prism Shards<span class="spacer"></span><b>${prism}</b>${short ? `<span class="muted">(${Math.min(prism, short)} used)</span>` : ''}</div>
          <div class="aw-row">${ICON.gold} Gold<span class="spacer"></span><b style="color:${g.count('gold') >= cost.gold ? 'inherit' : 'var(--crimson)'}">${fmt(cost.gold)}</b></div>
        </div>
        <div class="note" style="margin-top:.5rem">Each star grants <b>+10% stats</b> and <b>+1 SPD</b>. Duplicate summons give 10 shards; Prism Shards fill any gap.</div>`;
    }
    return `
      <div class="bio">${h.bio}</div>
      <div class="quote">“${h.quote}”</div>
      ${sec('Race')}
      <div class="row" style="align-items:flex-start;gap:.6rem"><span class="race-ic" style="--rc:${RACE_INFO[h.race].color};width:2.2rem;height:2.2rem">${RACE_ICON[h.race]}</span><div class="note"><b>${RACE_INFO[h.race].name} · ${RACE_INFO[h.race].sigil}</b><br>${RACE_INFO[h.race].blurb}</div></div>`;
  }

  private footer(inTeam: boolean): string {
    const g = this.ctx.game;
    const h = getHero(this.sel);
    if (!g.owns(h.id)) return `<div class="p-foot"><button class="btn azure" data-a="summon">${ICON.navSummon} Go to Summon</button></div>`;
    if (this.tab === 'awaken') {
      const cost = g.awakenCost(h.id);
      if (!cost) return '';
      const ok = g.canAwaken(h.id);
      return `<div class="p-foot"><button class="btn ${ok ? 'primary' : ''}" data-a="awaken" ${ok ? '' : 'disabled'}>${ICON.star} Awaken to ★${cost.toStar}</button></div>`;
    }
    const full = !inTeam && !g.data.team.includes(null);
    return `<div class="p-foot"><button class="btn ${inTeam ? 'soft' : 'azure'}" data-a="toggle-team" ${full ? 'disabled' : ''}>${inTeam ? `${ICON.minus} Remove from Team` : full ? 'Team is full (5/5)' : `${ICON.plus} Add to Team`}</button></div>`;
  }

  private toggleTeam(): void {
    const g = this.ctx.game;
    const team = [...g.data.team];
    const at = team.indexOf(this.sel);
    if (at >= 0) {
      if (team.filter(Boolean).length <= 1) { audio.sfx('error'); this.ctx.app.toast('Your team needs at least one hero.', 'err'); return; }
      team[at] = null;
      audio.sfx('back');
    } else {
      const free = team.indexOf(null);
      if (free < 0) { audio.sfx('error'); return; }
      team[free] = this.sel;
      audio.sfx('confirm');
    }
    g.setTeam(team);
    this.ctx.app.toast(at >= 0 ? `${getHero(this.sel).name} left the team.` : `${getHero(this.sel).name} joined the team!`, 'ok');
    this.render();
  }

  private wheel(): void {
    audio.sfx('tap');
    const pos = (i: number, n: number, r: number) => [100 + Math.cos(-Math.PI / 2 + (i / n) * Math.PI * 2) * r, 100 + Math.sin(-Math.PI / 2 + (i / n) * Math.PI * 2) * r];
    const prim: Race[] = ['human', 'dragon', 'beast', 'ghost'];
    const pts = prim.map((_, i) => pos(i, 4, 66));
    const arrows = prim.map((_, i) => {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % 4];
      const mx = x1 + (x2 - x1) * 0.24, my = y1 + (y2 - y1) * 0.24, ex = x1 + (x2 - x1) * 0.74, ey = y1 + (y2 - y1) * 0.74;
      return `<line x1="${mx}" y1="${my}" x2="${ex}" y2="${ey}" stroke="#c99a44" stroke-width="2.5" marker-end="url(#ah)"/>`;
    }).join('');
    const node = (r: Race, x: number, y: number, rad: number) => `<g><circle cx="${x}" cy="${y}" r="${rad}" fill="${RACE_INFO[r].color}" stroke="#fff" stroke-width="2.5"/><g transform="translate(${x - rad * 0.6} ${y - rad * 0.6}) scale(${(rad * 1.2) / 32})" color="#fff">${RACE_ICON[r].replace(/<svg[^>]*>/, '').replace('</svg>', '')}</g></g>`;
    const nodes = prim.map((r, i) => node(r, pts[i][0], pts[i][1], 17)).join('');
    const label = (r: Race, x: number, y: number) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="9" font-weight="900" fill="#c8c1da" font-family="Nunito Variable, sans-serif">${RACE_INFO[r].name.toUpperCase()}</text>`;
    const labels = prim.map((r, i) => label(r, pts[i][0], pts[i][1] + (i === 2 ? -22 : 29))).join('');
    this.ctx.app.modal(`
      <button class="icon-btn light sm close" data-a="close" aria-label="Close">${ICON.close}</button>
      <div class="p-head"><div class="kicker">${ICON.wheel} Combat basics</div><div class="h-title">The Race Wheel</div><div class="orn-line"></div></div>
      <div class="p-body">
        <div class="wheel-wrap">
          <svg viewBox="0 0 200 200"><defs><marker id="ah" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#c99a44"/></marker></defs>
            <circle cx="100" cy="100" r="66" fill="none" stroke="rgba(201,154,68,.25)" stroke-dasharray="3 4"/>${arrows}${nodes}${labels}
            ${node('dimension', 100, 100, 18)}</svg>
          <div class="wheel-text">
            <div><b>Primary cycle:</b> Human › Dragon › Beast › Ghost › Human</div>
            <div>${raceChip('light')} & ${raceChip('dark')} beat all four primary races.</div>
            <div>${raceChip('dimension')} beats Light & Dark.</div>
            <div>The four primary races beat Dimension.</div>
            <div style="margin-top:.4rem">Advantage: damage <b style="color:var(--mint)">×1.25</b>. Every other matchup is ×1.00, so damage is never reduced.</div>
          </div>
        </div>
      </div>`, { cls: 'wide' });
  }
}
