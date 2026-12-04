/**
 * Tower: the Spire of Ascension — 100 escalating floors, separate from the story.
 */
import { audio } from '../../audio/audio';
import { getEnemy } from '../../data/enemies';
import { RACE_INFO } from '../../data/races';
import { TOWER_FLOORS, towerFloor } from '../../data/tower';
import type { Ctx, Screen } from '../app';
import { el } from '../dom';
import { ICON } from '../icons';
import { itemTile, raceIcon, sec } from '../widgets';

type Diff = 'easy' | 'normal' | 'hard' | 'extreme';

/** Difficulty from the gap between the strongest enemy's level and the account level. */
export function towerDifficulty(enemyLevel: number, level: number): Diff {
  const d = enemyLevel - level;
  return d <= -3 ? 'easy' : d <= 0 ? 'normal' : d <= 3 ? 'hard' : 'extreme';
}
const DIFF_LABEL: Record<Diff, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard', extreme: 'Extreme' };
const DIFF_BARS: Record<Diff, number> = { easy: 1, normal: 2, hard: 3, extreme: 4 };

export class TowerScreen implements Screen {
  readonly root: HTMLElement;
  private sel = 1;

  constructor(private ctx: Ctx) {
    this.root = el('div', 'screen tower');
  }

  mount(): void {
    this.ctx.menu.setMode({ kind: 'tower', floor: this.ctx.game.data.tower });
    this.sel = Math.min(TOWER_FLOORS, this.ctx.game.data.tower + 1);
    this.render(true);
  }

  unmount(): void {
    this.root.remove();
  }

  private render(scrollToSel = false): void {
    const g = this.ctx.game;
    const best = g.data.tower;
    const next = Math.min(TOWER_FLOORS, best + 1);
    const summit = best >= TOWER_FLOORS;
    const f = towerFloor(this.sel);
    const topLevel = f.boss ? f.level + 1 : f.level;
    const diff = towerDifficulty(topLevel, g.level);
    const counts = new Map<string, number>();
    for (const w of f.waves) for (const e of w) counts.set(e.enemyId, (counts.get(e.enemyId) ?? 0) + 1);
    const lo = Math.max(1, next - 3);
    const hi = Math.min(TOWER_FLOORS, lo + 13);
    const floors = Array.from({ length: hi - lo + 1 }, (_, i) => hi - i);
    const listScroll = this.root.querySelector('.tw-list')?.scrollTop;
    const cleared = this.sel <= best;
    const state = cleared ? 'cleared' : this.sel === next ? 'next' : 'locked';
    this.root.innerHTML = `
      <div class="panel orn tw-left">
        <div class="kicker">${ICON.navTower} Spire of Ascension</div>
        <div class="tw-prog"><b>${best}</b><span>/ ${TOWER_FLOORS} floors</span></div>
        <div class="pbar" style="margin-top:.35rem"><i style="width:${(best / TOWER_FLOORS) * 100}%"></i></div>
        <div class="note">A tower that answers only to strength. Every tenth floor, a warden waits.</div>
        <div class="row wrap"><span class="chip blue">${ICON.navChars} Your Lv ${g.level}</span>${summit ? '<span class="chip ok">Summit reached!</span>' : ''}</div>
      </div>
      <div class="panel orn side right tw-panel">
        <div class="p-head">
          <div class="kicker${f.boss ? ' boss' : ''}">${f.boss ? `${ICON.skull} Warden Floor` : state === 'cleared' ? `${ICON.check} Cleared` : state === 'next' ? `${ICON.up} Next Floor` : `${ICON.lock} Locked`}</div>
          <div class="tw-floor">Floor <span class="num">${this.sel}</span></div>
          <div class="lv-row">
            <span class="diff-chip diff ${diff}"><span class="diff-meter">${[1, 2, 3, 4].map((k) => `<i class="${k <= DIFF_BARS[diff] ? 'on' : ''}"></i>`).join('')}</span>${DIFF_LABEL[diff]}</span>
            <span class="chip">Enemy Lv ${f.level}${f.boss ? ` · Warden Lv ${f.level + 1}` : ''}</span>
          </div>
        </div>
        <div class="tw-split">
          <div class="tw-info">
            ${sec('Enemies')}
            <div class="foes">${[...counts.entries()].map(([id, n]) => { const e = getEnemy(id); return `<div class="foe${e.isBoss ? ' boss' : ''}" style="--rc:${RACE_INFO[e.race].color}" title="${e.name}"><img data-enemy="${id}" alt="">${raceIcon(e.race)}<span class="n">${n > 1 ? '×' + n : ''}</span></div>`; }).join('')}</div>
            ${sec(cleared ? 'Rewards (claimed)' : 'Clear Rewards')}
            <div class="tiles${cleared ? ' claimed' : ''}">
              ${itemTile('exp', f.reward.exp)}${itemTile('gold', f.reward.gold)}${itemTile('starstone', f.reward.starstone)}
              ${f.reward.scroll ? itemTile('scroll', f.reward.scroll) : ''}${f.reward.prism ? itemTile('prism', f.reward.prism) : ''}
            </div>
          </div>
          <div class="tw-list scroll-y">
            ${floors.map((n) => {
              const t = towerFloor(n);
              const d = towerDifficulty(t.boss ? t.level + 1 : t.level, g.level);
              return `<button class="tw-item${n === next && !summit ? ' nextf' : ''}${n <= best ? ' done' : ''}${n > next ? ' future' : ''}${t.boss ? ' boss' : ''}${n === this.sel ? ' sel' : ''}" data-f="${n}"><span class="fl">${n}F</span>${n <= best ? ICON.check : t.boss ? ICON.skull : `<i class="dot diff ${d}"></i>`}</button>`;
            }).join('')}
          </div>
        </div>
        <div class="p-foot">
          ${state === 'next' && !summit ? `<button class="btn primary big cta" data-a="go">${ICON.swords} Challenge</button>`
            : state === 'cleared' ? `<button class="btn soft" data-a="jump">${ICON.up} Go to Floor ${next}${summit ? ' (summit)' : ''}</button>`
            : `<button class="btn soft" data-a="jump">${ICON.lock} Clear Floor ${next} first</button>`}
        </div>
      </div>`;
    for (const img of this.root.querySelectorAll<HTMLImageElement>('img[data-enemy]')) this.ctx.portraits.into(img, getEnemy(img.dataset.enemy!), 'face', 'enemy');
    const list = this.root.querySelector<HTMLElement>('.tw-list')!;
    if (scrollToSel || listScroll === undefined) {
      const it = list.querySelector<HTMLElement>('.tw-item.sel');
      if (it) {
        const lr = list.getBoundingClientRect();
        const ir = it.getBoundingClientRect();
        list.scrollTop += ir.top - lr.top - (list.clientHeight - ir.height) / 2;
      }
    } else list.scrollTop = listScroll;
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-f]')) b.onclick = () => { audio.sfx('tap'); this.sel = Number(b.dataset.f); this.render(); };
    const go = this.root.querySelector<HTMLButtonElement>('[data-a=go]');
    if (go) go.onclick = () => {
      if (go.disabled) return;
      go.disabled = true;
      audio.sfx('confirm');
      void this.ctx.app.startBattle({ kind: 'tower', floor: next }).finally(() => { go.disabled = false; });
    };
    const jump = this.root.querySelector<HTMLButtonElement>('[data-a=jump]');
    if (jump) jump.onclick = () => { audio.sfx('tap'); this.sel = next; this.render(true); };
  }
}
