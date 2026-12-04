/**
 * Characters: roster, 3D showcase turntable, stats, abilities and awakening.
 */
import { Vector3 } from 'three';
import { audio } from '../../audio/audio';
import { MAX_STARS, scaleStats, powerRating } from '../../data/balance';
import { HEROES, getHero } from '../../data/heroes';
import { RACES, RACE_INFO, strongAgainst, weakAgainst, type Race } from '../../data/races';
import type { AbilityDef } from '../../data/types';
import type { Ctx, Screen } from '../app';
import { el, fmt } from '../dom';
import { ICON } from '../icons';

const TARGET_TXT: Record<string, string> = {
  single: 'Single target', allEnemies: 'All enemies', frontRow: 'Front row', backRow: 'Back row', random: 'Random enemies', targetRow: 'Target row', none: 'Allies',
};

export class CharactersScreen implements Screen {
  readonly root: HTMLElement;
  private sel: string;
  private filter: Race | 'all' = 'all';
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
    this.root.remove();
  }

  private render(): void {
    const g = this.ctx.game;
    const h = getHero(this.sel);
    const owned = g.owns(h.id);
    if (this.shown !== h.id) {
      this.shown = h.id;
      this.ctx.menu.setMode({ kind: 'showcase', heroId: h.id });
    }
    const list = HEROES.filter((x) => this.filter === 'all' || x.race === this.filter)
      .sort((a, b) => Number(g.owns(b.id)) - Number(g.owns(a.id)) || g.heroPower(b.id) - g.heroPower(a.id));
    const stars = g.stars(h.id);
    const st = owned ? g.heroStats(h.id) : scaleStats(h.base, g.level, 0);
    const pow = owned ? g.heroPower(h.id) : powerRating(st);
    const rec = g.data.heroes[h.id];
    const cost = g.awakenCost(h.id);
    const race = RACE_INFO[h.race];
    const ab = (k: string, cls: string, a: AbilityDef | { name: string; desc: string }, tgt?: string) =>
      `<div class="ability"><span class="k ${cls}">${k}</span><span class="an">${a.name}</span>${tgt ? ` <span class="muted" style="font-size:.65rem">· ${tgt}</span>` : ''}<div class="ad">${a.desc}</div></div>`;
    this.root.innerHTML = `
      <div class="panel ch-list">
        <div class="tabs">
          <button class="tab${this.filter === 'all' ? ' on' : ''}" data-f="all">All</button>
          ${RACES.map((r) => `<button class="tab${this.filter === r ? ' on' : ''}" data-f="${r}"><i class="race-dot" style="--rc:${RACE_INFO[r].color}"></i></button>`).join('')}
          <button class="tab" data-a="wheel" title="Race wheel">${ICON.wheel}</button>
        </div>
        <div class="roster scroll-y" style="flex:1;min-height:0">
          ${list.map((x) => `<button class="hcell${g.owns(x.id) ? '' : ' locked'}${x.id === this.sel ? ' sel' : ''}" data-h="${x.id}" style="--rc:${RACE_INFO[x.race].color}"><img data-hero="${x.id}"><span class="st">${'★'.repeat(g.stars(x.id))}</span><span class="nm">${x.name}</span></button>`).join('')}
        </div>
        <div class="muted" style="font-size:.68rem;text-align:center">${g.ownedHeroes().length}/${HEROES.length} heroes · drag the hero to rotate</div>
      </div>
      <div class="panel ch-detail">
        <div class="row" style="align-items:flex-start">
          <div style="flex:1">
            <div class="nm">${h.name}</div>
            <div class="ttl">${h.title}</div>
          </div>
          <span class="ssr">SSR</span>
        </div>
        <div class="row" style="flex-wrap:wrap;gap:.3rem">
          <span class="race-badge" style="--rc:${race.color}">${race.name}</span>
          <span class="race-badge" style="--rc:#8a8aa0">${h.role}</span>
          <span class="stars">${Array.from({ length: MAX_STARS }, (_, i) => (i < stars ? '★' : '<span class="off">★</span>')).join('')}</span>
        </div>
        <div class="scroll-y" style="flex:1;min-height:0;margin-top:.3rem;padding-right:.2rem">
          <div class="kv"><span>Level <span class="muted" style="font-size:.68rem">(= account level)</span></span><b>Lv ${g.level}</b></div>
          <div class="kv"><span>Power</span><b>${fmt(pow)}</b></div>
          <div class="statgrid">
            <div><span>HP</span><b>${fmt(st.maxHp)}</b></div><div><span>ATK</span><b>${fmt(st.atk)}</b></div><div><span>DEF</span><b>${fmt(st.def)}</b></div>
            <div><span>SPD</span><b>${st.spd}</b></div><div><span>CRIT</span><b>${Math.round(st.crit * 100)}%</b></div><div><span>★ Bonus</span><b>+${stars * 10}%</b></div>
          </div>
          <div class="adv-hint">Strong vs ${strongAgainst(h.race).map((r) => `<b style="color:${RACE_INFO[r].color}">${RACE_INFO[r].name}</b>`).join(', ')} · Weak vs ${weakAgainst(h.race).map((r) => `<b style="color:${RACE_INFO[r].color}">${RACE_INFO[r].name}</b>`).join(', ')}</div>
          <h3>Abilities</h3>
          ${ab('NORMAL', 'n', h.normal, TARGET_TXT[h.normal.target])}
          ${ab('PASSIVE', 'p', h.passive)}
          ${ab('ULTIMATE', 'u', h.ultimate, TARGET_TXT[h.ultimate.target])}
          <h3>Awakening</h3>
          ${owned ? (cost ? `
            <div class="awaken"><span style="font-size:.75rem">Shards</span><div class="bar"><i style="width:${Math.min(100, (rec.shards / cost.shards) * 100)}%"></i></div><span style="font-size:.75rem"><b>${rec.shards}</b>/${cost.shards}</span></div>
            <div class="muted" style="font-size:.7rem">Prism Shards (${g.count('prism')}) fill any gap. Cost: ${ICON.gold} ${fmt(cost.gold)} · ★${cost.toStar} grants +10% stats & +1 SPD.</div>
            <button class="btn ${g.canAwaken(h.id) ? 'primary' : ''}" data-a="awaken" style="width:100%;margin-top:.3rem" ${g.canAwaken(h.id) ? '' : 'disabled'}>Awaken to ★${cost.toStar}</button>`
            : `<div class="adv-hint"><b>Fully awakened!</b></div>`)
            : `<div class="adv-hint">Not yet summoned. Find ${h.name} at the <b>Summon</b> altar.</div>`}
          <h3>Story</h3>
          <div class="bio">${h.bio}</div>
          <div class="bio" style="margin-top:.3rem;color:var(--gold2)">“${h.quote}”</div>
        </div>
      </div>`;
    for (const img of this.root.querySelectorAll<HTMLImageElement>('img[data-hero]')) this.ctx.portraits.into(img, getHero(img.dataset.hero!), 'face');
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-h]')) b.onclick = () => { audio.sfx('tap'); this.sel = b.dataset.h!; this.render(); };
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-f]')) b.onclick = () => { audio.sfx('tab'); this.filter = b.dataset.f as Race | 'all'; this.render(); };
    this.root.querySelector<HTMLButtonElement>('[data-a=wheel]')!.onclick = () => this.wheel();
    const aw = this.root.querySelector<HTMLButtonElement>('[data-a=awaken]');
    if (aw) aw.onclick = () => {
      if (g.awaken(h.id)) {
        audio.sfx('levelUp');
        this.ctx.app.toast(`${h.name} awakened to ★${g.stars(h.id)}!`);
        this.ctx.menu.fx.pillar(new Vector3(0, 0, 0), parseInt(race.color.slice(1), 16), 1.2, 6, 1);
        this.render();
      }
    };
  }

  private wheel(): void {
    audio.sfx('tap');
    const pos = (i: number, n: number, r: number) => [100 + Math.cos(-Math.PI / 2 + (i / n) * Math.PI * 2) * r, 100 + Math.sin(-Math.PI / 2 + (i / n) * Math.PI * 2) * r];
    const prim: Race[] = ['human', 'dragon', 'beast', 'ghost'];
    const pts = prim.map((_, i) => pos(i, 4, 62));
    const arrows = prim.map((_, i) => {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % 4];
      const mx = x1 + (x2 - x1) * 0.22, my = y1 + (y2 - y1) * 0.22, ex = x1 + (x2 - x1) * 0.78, ey = y1 + (y2 - y1) * 0.78;
      return `<line x1="${mx}" y1="${my}" x2="${ex}" y2="${ey}" stroke="#ffe7a3" stroke-width="2.5" marker-end="url(#ah)"/>`;
    }).join('');
    const nodes = prim.map((r, i) => `<circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="17" fill="${RACE_INFO[r].color}" stroke="#fff" stroke-width="1.5"/><text x="${pts[i][0]}" y="${pts[i][1] + 4}" text-anchor="middle" font-size="10" font-weight="800" fill="#1a0a20">${RACE_INFO[r].name}</text>`).join('');
    const m = el('div', 'modal-back wheel-modal', `<div class="panel ornate" style="width:30rem">
      <h2>The Race Wheel</h2>
      <div class="row" style="align-items:center;gap:1rem">
        <svg viewBox="0 0 200 200"><defs><marker id="ah" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#ffe7a3"/></marker></defs>
          <circle cx="100" cy="100" r="62" fill="none" stroke="rgba(242,193,78,.2)"/>${arrows}${nodes}
          <circle cx="100" cy="100" r="16" fill="${RACE_INFO.dimension.color}" stroke="#fff" stroke-width="1.5"/><text x="100" y="103" text-anchor="middle" font-size="7.5" font-weight="900" fill="#1a0a20">DIMENSION</text></svg>
        <div style="font-size:.8rem;line-height:1.55">
          <div><b style="color:#ffe7a3">Primary cycle:</b> Human › Dragon › Beast › Ghost › Human</div>
          <div><b style="color:${RACE_INFO.light.color}">Light</b> & <b style="color:${RACE_INFO.dark.color}">Dark</b> beat all four primary races.</div>
          <div><b style="color:${RACE_INFO.dimension.color}">Dimension</b> beats Light & Dark.</div>
          <div>The four primary races beat <b style="color:${RACE_INFO.dimension.color}">Dimension</b>.</div>
          <div class="divider"></div>
          <div>Advantage: damage <b style="color:#9aff8a">×1.25</b>. Otherwise ×1.00 — damage is never reduced.</div>
        </div>
      </div>
      <button class="btn primary" data-a="ok">Got it</button></div>`);
    m.querySelector<HTMLButtonElement>('[data-a=ok]')!.onclick = () => { audio.sfx('back'); m.remove(); };
    this.ctx.app.overlay(m);
  }
}
