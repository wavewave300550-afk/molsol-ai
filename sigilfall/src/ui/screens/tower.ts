/**
 * Tower: the Spire of Ascension — 100 escalating floors, separate from the story.
 */
import { audio } from '../../audio/audio';
import { getEnemy } from '../../data/enemies';
import { RACE_INFO } from '../../data/races';
import { TOWER_FLOORS, towerFloor } from '../../data/tower';
import type { Ctx, Screen } from '../app';
import { el, fmt } from '../dom';
import { ICON } from '../icons';

export class TowerScreen implements Screen {
  readonly root: HTMLElement;
  constructor(private ctx: Ctx) {
    this.root = el('div', 'screen tower');
  }

  mount(): void {
    this.ctx.menu.setMode({ kind: 'tower', floor: this.ctx.game.data.tower });
    this.render();
  }

  unmount(): void {
    this.root.remove();
  }

  private render(): void {
    const g = this.ctx.game;
    const best = g.data.tower;
    const next = Math.min(TOWER_FLOORS, best + 1);
    const done = best >= TOWER_FLOORS;
    const f = towerFloor(next);
    const counts = new Map<string, number>();
    for (const w of f.waves) for (const e of w) counts.set(e.enemyId, (counts.get(e.enemyId) ?? 0) + 1);
    const from = Math.max(1, next - 2);
    const floors = Array.from({ length: 12 }, (_, i) => from + i).filter((n) => n <= TOWER_FLOORS);
    this.root.innerHTML = `
      <div class="panel tw-left">
        <div class="stage-id">SPIRE OF ASCENSION</div>
        <div class="muted" style="font-size:.74rem;line-height:1.4;margin:.3rem 0">A tower that answers only to strength. Each floor climbs higher than the last — and every tenth floor, a warden waits.</div>
        <div class="kv"><span>Highest Floor</span><b>${best}/${TOWER_FLOORS}</b></div>
        <div class="kv"><span>Your Level</span><b>Lv ${g.level}</b></div>
      </div>
      <div class="panel tw-panel">
        <div class="row"><div><div class="stage-id">${done ? 'SUMMIT REACHED' : f.boss ? 'WARDEN FLOOR' : 'NEXT FLOOR'}</div><div class="tw-floor">Floor ${next}</div></div><div class="spacer"></div>
          <div style="text-align:right"><div class="muted" style="font-size:.7rem">Enemy Level</div><b style="color:${g.level >= f.level ? '#9aff8a' : '#ff9a8a'};font-size:1.1rem">Lv ${f.level}</b></div></div>
        <div class="foes">${[...counts.entries()].map(([id, n]) => { const e = getEnemy(id); return `<div class="foe${e.isBoss ? ' boss' : ''}" style="--rc:${RACE_INFO[e.race].color}"><img data-enemy="${id}"><span class="n">${n > 1 ? '×' + n : ''}</span></div>`; }).join('')}</div>
        <div class="rewards">
          <span class="rw">${ICON.exp}${fmt(f.reward.exp)}</span><span class="rw">${ICON.gold}${fmt(f.reward.gold)}</span><span class="rw first">${ICON.starstone}${f.reward.starstone}</span>
          ${f.reward.scroll ? `<span class="rw first">${ICON.scroll}${f.reward.scroll}</span>` : ''}${f.reward.prism ? `<span class="rw first">${ICON.prism}${f.reward.prism}</span>` : ''}
        </div>
        <div class="tw-list scroll-y">
          ${floors.map((n) => { const t = towerFloor(n); return `<div class="tw-item${n === next && !done ? ' cur' : ''}${n <= best ? ' done' : ''}${t.boss ? ' boss' : ''}"><span class="fl">${n}F</span>${t.boss ? `<span style="color:#ff9a7a">${ICON.skull} Warden</span>` : `<span class="muted">${t.races.map((r) => RACE_INFO[r].name).filter((x, i, a) => a.indexOf(x) === i).join(' / ')}</span>`}<span class="muted" style="font-size:.7rem">Lv ${t.level}</span>${n <= best ? `<span class="rw">${ICON.check}</span>` : `<span class="rw">${ICON.starstone}${t.reward.starstone}</span>`}</div>`; }).join('')}
        </div>
        <button class="btn primary big" data-a="go" ${done ? 'disabled' : ''}>${ICON.sword} Challenge Floor ${next}</button>
      </div>`;
    for (const img of this.root.querySelectorAll<HTMLImageElement>('img[data-enemy]')) this.ctx.portraits.into(img, getEnemy(img.dataset.enemy!), 'face', 'enemy');
    this.root.querySelector<HTMLButtonElement>('[data-a=go]')!.onclick = () => {
      audio.sfx('confirm');
      void this.ctx.app.startBattle({ kind: 'tower', floor: next });
    };
  }
}
