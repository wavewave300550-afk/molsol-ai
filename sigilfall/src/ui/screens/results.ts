/**
 * Victory / defeat panel with rewards, account EXP and follow-up actions.
 */
import { audio } from '../../audio/audio';
import { MAX_LEVEL, expToNext } from '../../data/balance';
import { getHero } from '../../data/heroes';
import { RACE_INFO } from '../../data/races';
import type { RewardSummary } from '../../game/state';
import type { BattleTarget, Ctx } from '../app';
import { el, fmt } from '../dom';
import { ICON } from '../icons';
import { itemTile } from '../widgets';

export type ResultChoice = 'next' | 'retry' | 'menu' | 'formation';

export function showResults(ctx: Ctx, host: HTMLElement, o: { won: boolean; reward: RewardSummary | null; target: BattleTarget; hasNext: boolean }): Promise<ResultChoice> {
  return new Promise((resolve) => {
    const g = ctx.game;
    const r = o.reward;
    const root = el('div', `results ${o.won ? 'win' : 'lose'}`);
    const tower = o.target.kind === 'tower';
    let d = 350;
    const step = () => (d += 90);
    const tiles: string[] = [];
    if (r) {
      if (r.gold) tiles.push(itemTile('gold', r.gold, '', step()));
      if (r.starstone) tiles.push(itemTile('starstone', r.starstone, r.firstClear && !tower ? 'FIRST' : '', step()));
      if (r.scroll) tiles.push(itemTile('scroll', r.scroll, r.firstClear && !tower ? 'FIRST' : '', step()));
      if (r.prism) tiles.push(itemTile('prism', r.prism, r.firstClear && !tower ? 'FIRST' : '', step()));
    }
    const lvUp = !!r && r.levelAfter > r.levelBefore;
    const xpPct = g.level >= MAX_LEVEL ? 100 : (g.data.exp / expToNext(g.level)) * 100;
    const heroHtml = r?.hero ? (() => {
      const h = getHero(r.hero!);
      return r.heroShards
        ? `<div class="newhero" style="--rc:${RACE_INFO[h.race].color}"><img data-hero="${h.id}" alt=""><div><div class="t">ALREADY IN YOUR PARTY</div><b>${h.name}</b><div class="note">Converted into <b>+${r.heroShards} shards</b> for Awakening.</div></div></div>`
        : `<div class="newhero" style="--rc:${RACE_INFO[h.race].color}"><img data-hero="${h.id}" alt=""><div><div class="t">NEW HERO JOINED!</div><b>${h.name}</b><div class="note">${h.title}</div></div></div>`;
    })() : '';
    const label = o.target.kind === 'stage' ? `Stage ${o.target.stage.id} · ${o.target.stage.name}` : `Spire of Ascension · Floor ${o.target.floor}`;
    const towerReplay = tower && o.won && !r;
    root.innerHTML = `
      <div class="panel orn res-card">
        <div class="res-banner">
          <p class="big">${o.won ? 'VICTORY' : 'DEFEAT'}</p>
          <i class="wing"></i>
          <div class="lbl">${label}${r?.firstClear && !tower ? '<span class="tag first">FIRST CLEAR</span>' : ''}</div>
        </div>
        <div class="p-body">
          ${o.won && r ? `
            <div class="xpline">${ICON.exp}<b>+${fmt(r.exp)}</b><div class="pbar"><i style="width:0%"></i></div><span>Lv ${g.level}${g.level >= MAX_LEVEL ? ' MAX' : ''}</span></div>
            ${lvUp ? `<div class="lvup"><b>ACCOUNT LEVEL UP!  Lv <span class="num">${r.levelBefore}</span> → <span class="num">${r.levelAfter}</span></b><span>Every hero rises to Lv ${r.levelAfter}.</span></div>` : ''}
            ${tiles.length ? `<div class="sec">Rewards</div><div class="tiles">${tiles.join('')}</div>` : ''}
            ${heroHtml}` : towerReplay ? `<div class="note" style="text-align:center;margin-top:.4rem">This floor was already cleared, so no rewards this time.</div>` : `
            <ul class="tips">
              <li>${ICON.wheel}<span>Use the <b>race wheel</b>: Human › Dragon › Beast › Ghost › Human. Light & Dark beat all four; Dimension beats Light & Dark.</span></li>
              <li>${ICON.book}<span>Read <b>Tomes of Insight</b> in the Inventory to raise your account level.</span></li>
              <li>${ICON.navSummon}<span><b>Summon</b> new heroes and <b>awaken</b> duplicates in Characters.</span></li>
              <li>${ICON.bolt}<span>Tap a glowing portrait to unleash an <b>ultimate</b> at any moment, even mid-turn.</span></li>
            </ul>`}
        </div>
        <div class="p-foot">
          ${o.won
            ? `<button class="btn soft" data-a="menu">${ICON.map} ${tower ? 'Spire' : 'Map'}</button>${tower ? '' : `<button class="btn soft" data-a="retry">${ICON.retry} Replay</button>`}${o.hasNext ? `<button class="btn primary big" data-a="next">Next ${ICON.chevR}</button>` : ''}`
            : `<button class="btn soft" data-a="menu">${ICON.back} Leave</button><button class="btn soft" data-a="formation">${ICON.team} Team</button><button class="btn primary big" data-a="retry">${ICON.retry} Retry</button>`}
        </div>
      </div>`;
    host.appendChild(root);
    for (const img of root.querySelectorAll<HTMLImageElement>('img[data-hero]')) ctx.portraits.into(img, getHero(img.dataset.hero!), 'face');
    const bar = root.querySelector<HTMLElement>('.xpline .pbar i');
    if (bar) setTimeout(() => { bar.style.width = `${xpPct}%`; }, 250);
    if (o.won) {
      audio.sfx('reward', { delay: 0.35 });
      if (lvUp) audio.sfx('levelUp', { delay: 0.9 });
      if (r?.hero && !r.heroShards) audio.sfx('revealSSR', { delay: 1.2 });
    }
    let chosen = false;
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-a]')) {
      b.onclick = () => {
        if (chosen) return;
        chosen = true;
        audio.sfx(b.dataset.a === 'menu' ? 'back' : 'confirm');
        root.remove();
        resolve(b.dataset.a as ResultChoice);
      };
    }
  });
}
