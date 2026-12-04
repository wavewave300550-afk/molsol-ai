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

export function showResults(ctx: Ctx, host: HTMLElement, o: { won: boolean; reward: RewardSummary | null; target: BattleTarget; hasNext: boolean }): Promise<'next' | 'retry' | 'menu' | 'formation'> {
  return new Promise((resolve) => {
    const g = ctx.game;
    const r = o.reward;
    const root = el('div', `results ${o.won ? 'win' : 'lose'}`);
    const items: string[] = [];
    if (r) {
      if (r.gold) items.push(`<span class="rw">${ICON.gold}${fmt(r.gold)}</span>`);
      if (r.starstone) items.push(`<span class="rw first">${ICON.starstone}${fmt(r.starstone)}</span>`);
      if (r.scroll) items.push(`<span class="rw first">${ICON.scroll}${r.scroll}</span>`);
      if (r.prism) items.push(`<span class="rw first">${ICON.prism}${r.prism}</span>`);
    }
    const lvUp = r && r.levelAfter > r.levelBefore;
    const xpPct = g.level >= MAX_LEVEL ? 100 : (g.data.exp / expToNext(g.level)) * 100;
    const heroHtml = r?.hero ? (() => {
      const h = getHero(r.hero!);
      return `<div class="newhero" style="--rc:${RACE_INFO[h.race].color}"><img data-hero="${h.id}"><div><div style="font-family:var(--comic);font-size:1rem;color:#ff9ae6">NEW HERO JOINED!</div><b>${h.name}</b> <span class="muted" style="font-size:.75rem">${h.title}</span></div></div>`;
    })() : '';
    const label = o.target.kind === 'stage' ? `${o.target.stage.id} · ${o.target.stage.name}` : `Spire Floor ${o.target.floor}`;
    root.innerHTML = `
      <div class="panel ornate">
        <p class="big">${o.won ? 'VICTORY' : 'DEFEAT'}</p>
        <div class="muted" style="text-align:center;font-size:.8rem;margin-bottom:.4rem">${label}${r?.firstClear && o.target.kind === 'stage' ? ' · <b style="color:var(--gold2)">FIRST CLEAR</b>' : ''}</div>
        ${o.won && r ? `
          <div class="xpline">${ICON.exp}<b>+${fmt(r.exp)}</b><div class="bar"><i></i></div><span>Lv ${g.level}</span></div>
          ${lvUp ? `<div class="lvup">ACCOUNT LEVEL UP! Lv ${r.levelBefore} → ${r.levelAfter}</div><div class="muted" style="text-align:center;font-size:.72rem">All heroes rise to Lv ${r.levelAfter}.</div>` : ''}
          <div class="rewards" style="justify-content:center;margin:.4rem 0">${items.join('')}</div>
          ${heroHtml}` : `
          <ul class="tips">
            <li>Exploit the <b>race wheel</b>: Human › Dragon › Beast › Ghost › Human. Light & Dark beat all four; Dimension beats Light & Dark.</li>
            <li>Read <b>Tomes of Insight</b> from the Inventory to raise your account level.</li>
            <li><b>Summon</b> new heroes and <b>awaken</b> duplicates in Characters.</li>
            <li>Hold ultimates for the right moment — tap a glowing portrait to strike out of turn.</li>
          </ul>`}
        <div class="row" style="margin-top:.6rem">
          ${o.won ? `<button class="btn ghost" data-a="menu">${o.target.kind === 'stage' ? 'Map' : 'Spire'}</button><button class="btn ghost" data-a="retry">Replay</button>${o.hasNext ? `<button class="btn primary" data-a="next" style="flex:1">Next ▸</button>` : ''}`
            : `<button class="btn ghost" data-a="menu">Leave</button><button class="btn ghost" data-a="formation">Formation</button><button class="btn primary" data-a="retry" style="flex:1">Retry</button>`}
        </div>
      </div>`;
    host.appendChild(root);
    for (const img of root.querySelectorAll<HTMLImageElement>('img[data-hero]')) ctx.portraits.into(img, getHero(img.dataset.hero!), 'face');
    const bar = root.querySelector<HTMLElement>('.xpline .bar i');
    if (bar) setTimeout(() => { bar.style.width = `${xpPct}%`; }, 150);
    if (o.won) {
      audio.sfx('reward', { delay: 0.3 });
      if (lvUp) audio.sfx('levelUp', { delay: 0.9 });
      if (r?.hero) audio.sfx('revealSSR', { delay: 1.2 });
    }
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-a]')) {
      b.onclick = () => {
        audio.sfx(b.dataset.a === 'menu' ? 'back' : 'confirm');
        root.remove();
        resolve(b.dataset.a as 'next' | 'retry' | 'menu' | 'formation');
      };
    }
  });
}
