/**
 * Adventure: chapter diorama with stage nodes, stage details and the story.
 */
import { audio } from '../../audio/audio';
import { stageExp, stageGold } from '../../data/balance';
import { CHAPTERS, stageEnemies, type ChapterDef, type StageDef } from '../../data/campaign';
import { getEnemy } from '../../data/enemies';
import { getHero } from '../../data/heroes';
import { RACES, RACE_INFO, strongAgainst, type Race } from '../../data/races';
import type { Ctx, Screen } from '../app';
import { el } from '../dom';
import { ICON } from '../icons';
import { closeBtn, heroTile, itemTile, raceChip, raceIcon, sec } from '../widgets';

export class AdventureScreen implements Screen {
  readonly root: HTMLElement;
  private chapter: ChapterDef;
  private nodesEl: HTMLElement;
  private chapterEl: HTMLElement;
  private panelHost: HTMLElement;
  private footEl: HTMLElement;
  private offFrame: (() => void) | null = null;
  private selected: StageDef | null = null;

  constructor(private ctx: Ctx) {
    this.chapter = CHAPTERS.find((c) => c.id === ctx.game.currentStage().chapter) ?? CHAPTERS[0];
    this.root = el('div', 'screen adventure');
    this.nodesEl = el('div', 'passthru');
    this.nodesEl.style.cssText = 'position:absolute;inset:0;';
    this.chapterEl = el('div', 'panel orn adv-chapter');
    this.footEl = el('div', 'adv-foot');
    this.panelHost = el('div', 'passthru');
    this.panelHost.style.cssText = 'position:absolute;inset:0;';
    this.root.append(this.nodesEl, this.chapterEl, this.footEl, this.panelHost);
  }

  mount(): void {
    const cur = this.ctx.game.currentStage();
    if (!this.ctx.game.isChapterUnlocked(this.chapter.id)) this.chapter = CHAPTERS.find((c) => c.id === cur.chapter)!;
    this.selected = null;
    this.panelHost.innerHTML = '';
    this.render();
    this.offFrame = this.ctx.menu.onFrame(() => this.placeNodes());
    // first launch: point straight at the first stage
    if (!this.ctx.game.isCleared('1-1')) this.select(cur);
  }

  unmount(): void {
    this.offFrame?.();
    this.offFrame = null;
    this.root.remove();
  }

  /** `scene` rebuilds the 3D diorama (chapter changes); otherwise only the DOM is refreshed. */
  private render(scene = true): void {
    const g = this.ctx.game;
    const ch = this.chapter;
    const cleared = ch.stages.filter((s) => g.isCleared(s.id)).length;
    const curStage = g.currentStage();
    const currentIdx = ch.stages.findIndex((s) => s.id === curStage.id);
    if (scene) this.ctx.menu.setMode({
      kind: 'adventure', theme: ch.theme,
      nodes: ch.stages.map((s) => ({ boss: s.boss, cleared: g.isCleared(s.id), unlocked: g.isStageUnlocked(s.id) })),
      current: currentIdx >= 0 ? currentIdx : ch.stages.length - 1,
      leader: g.data.team.find((x) => !!x) ?? null,
      boss: ch.stages[ch.stages.length - 1].waves.flat().find((id) => id && getEnemy(id).isBoss) ?? 'grimmaw',
    });
    if (scene && this.selected) this.ctx.menu.focusNode(this.selected.index);
    const prev = CHAPTERS.find((c) => c.id === ch.id - 1);
    const next = CHAPTERS.find((c) => c.id === ch.id + 1);
    const nextOpen = !!next && g.isChapterUnlocked(next.id);
    this.chapterEl.innerHTML = `
      <div class="kicker">${ICON.map} Chapter ${ch.id}</div>
      <div class="chap-name">${ch.name}</div>
      <div class="chap-region">${ch.region}</div>
      <div class="chap-nav">
        <button class="icon-btn light sm" data-a="prev" aria-label="Previous chapter" ${prev ? '' : 'disabled'}>${ICON.chevL}</button>
        <div class="chap-prog"><div class="pbar"><i style="width:${(cleared / ch.stages.length) * 100}%"></i></div><span>${cleared}/${ch.stages.length}</span></div>
        <button class="icon-btn light sm" data-a="next" aria-label="Next chapter" ${next ? '' : 'disabled'}>${next && !nextOpen ? ICON.lock : ICON.chevR}</button>
      </div>`;
    this.chapterEl.querySelector<HTMLButtonElement>('[data-a=prev]')!.onclick = () => { if (prev) { audio.sfx('tab'); this.chapter = prev; this.closePanel(false); this.render(); } };
    this.chapterEl.querySelector<HTMLButtonElement>('[data-a=next]')!.onclick = () => {
      if (!next) return;
      if (!nextOpen) { audio.sfx('error'); this.ctx.app.toast(`Clear ${ch.stages[ch.stages.length - 1].id} to open Chapter ${next.id}.`, 'err'); return; }
      audio.sfx('tab'); this.chapter = next; this.closePanel(false); this.render();
    };

    this.nodesEl.innerHTML = '';
    ch.stages.forEach((s, i) => {
      const unlocked = g.isStageUnlocked(s.id);
      const done = g.isCleared(s.id);
      const current = s.id === curStage.id && !done;
      const n = el('button', `node${s.boss ? ' boss' : ''}${done ? ' cleared' : ''}${!unlocked ? ' locked' : ''}${current ? ' current' : ''}${this.selected?.id === s.id ? ' sel' : ''}`,
        `${s.boss ? ICON.skull : !unlocked ? ICON.lock : `${ch.id}-${i + 1}`}${done ? `<span class="ck">${ICON.check}</span>` : ''}${current ? '<span class="flag">NEXT</span>' : ''}${current || this.selected?.id === s.id ? `<span class="lbl">${s.name}</span>` : ''}`);
      n.dataset.i = String(i);
      n.setAttribute('aria-label', `Stage ${s.id} ${s.name}`);
      n.onclick = () => {
        if (!unlocked) { audio.sfx('error'); this.ctx.app.toast('Clear the previous stage first.', 'err'); return; }
        audio.sfx('select');
        this.select(s);
      };
      this.nodesEl.appendChild(n);
    });

    // bottom-left: continue CTA + chapter story
    const cur = g.currentStage();
    const allDone = g.isCleared(cur.id);
    this.footEl.innerHTML = `
      <button class="btn primary big adv-continue" data-a="continue">${allDone ? ICON.retry : ICON.play}<span class="stack">${allDone ? 'Replay' : 'Continue'}<span class="sub">${cur.id} · ${cur.name}</span></span></button>
      <button class="btn ghost adv-story" data-a="story">${ICON.book} Story</button>`;
    this.footEl.querySelector<HTMLButtonElement>('[data-a=continue]')!.onclick = () => {
      audio.sfx('confirm');
      const c = this.ctx.game.currentStage();
      if (c.chapter !== this.chapter.id) { this.chapter = CHAPTERS.find((x) => x.id === c.chapter)!; this.render(); }
      this.select(c);
    };
    this.footEl.querySelector<HTMLButtonElement>('[data-a=story]')!.onclick = () => void this.replayStory();
    this.footEl.classList.toggle('hidden', !!this.selected);
    this.placeNodes();
  }

  private placeNodes(): void {
    const kids = this.nodesEl.children;
    if (!kids.length) return;
    const host = this.root.getBoundingClientRect();
    for (let i = 0; i < kids.length; i++) {
      const p = this.ctx.menu.nodeScreen(i);
      const k = kids[i] as HTMLElement;
      if (!p) { k.style.display = 'none'; continue; }
      k.style.display = '';
      k.style.transform = `translate(${(p.x - host.left).toFixed(1)}px, ${(p.y - host.top).toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  private closePanel(focus = true): void {
    this.selected = null;
    this.panelHost.innerHTML = '';
    if (focus) this.ctx.menu.focusNode(null);
    this.footEl.classList.remove('hidden');
    for (const n of this.nodesEl.querySelectorAll('.node.sel')) n.classList.remove('sel');
  }

  private select(s: StageDef): void {
    const g = this.ctx.game;
    this.selected = s;
    this.footEl.classList.add('hidden');
    this.ctx.menu.focusNode(s.index);
    this.render(false);
    const first = !g.isCleared(s.id);
    const waves = stageEnemies(s);
    const counts = new Map<string, number>();
    for (const w of waves) for (const e of w) counts.set(e.enemyId, (counts.get(e.enemyId) ?? 0) + 1);
    const races = new Set<Race>();
    for (const id of counts.keys()) races.add(getEnemy(id).race);
    const counters = RACES.filter((h) => [...races].some((r) => strongAgainst(h).includes(r)));
    const fr = s.firstReward;
    let d = 0;
    const next = () => (d += 60);
    const tiles = [
      ...(first ? [
        fr.hero ? heroTile(fr.hero, 'FIRST', g.owns(fr.hero) ? '+10 Shards' : '', next()) : '',
        itemTile('starstone', fr.starstone, 'FIRST', next()),
        fr.scroll ? itemTile('scroll', fr.scroll, 'FIRST', next()) : '',
        fr.prism ? itemTile('prism', fr.prism, 'FIRST', next()) : '',
      ] : []),
      itemTile('exp', stageExp(s.recLevel, first), '', next()),
      itemTile('gold', stageGold(s.recLevel, first), '', next()),
    ].join('');
    const lvOk = g.level >= s.recLevel;
    const p = el('div', 'panel orn side right stage-panel', `
      ${closeBtn()}
      <div class="p-head">
        <div class="kicker${s.boss ? ' boss' : ''}">${s.boss ? `${ICON.skull} Boss Stage` : `${ICON.swords} Stage`} ${s.id}</div>
        <div class="h-title stage-name">${s.name}</div>
        <div class="lv-row">
          <span class="chip ${lvOk ? 'ok' : 'bad'}" title="Recommended level">${ICON.up} Rec. Lv ${s.recLevel}</span>
          <span class="chip">${ICON.flame} ${waves.length} Wave${waves.length > 1 ? 's' : ''}</span>
        </div>
      </div>
      <div class="p-body">
        ${sec('Enemies')}
        <div class="foes">${[...counts.entries()].map(([id, n]) => { const e = getEnemy(id); return `<div class="foe${e.isBoss ? ' boss' : ''}" style="--rc:${RACE_INFO[e.race].color}" title="${e.name}"><img data-enemy="${id}" alt="">${raceIcon(e.race)}<span class="n">${n > 1 ? '×' + n : ''}</span></div>`; }).join('')}</div>
        <div class="adv-line">${ICON.sword} Strong here: ${counters.map((r) => raceChip(r)).join('')}<span class="muted">×1.25 dmg</span></div>
        ${sec(first ? 'First Clear Rewards' : 'Replay Rewards')}
        <div class="tiles">${tiles}</div>
        ${s.intro || s.outro ? `<button class="btn soft small" data-a="story" style="margin-top:.75rem">${ICON.book} Watch stage story</button>` : ''}
      </div>
      <div class="p-foot"><button class="btn primary big cta" data-a="go">${ICON.swords} Battle</button></div>`);
    p.querySelector<HTMLButtonElement>('[data-a=close]')!.onclick = () => { audio.sfx('back'); this.closePanel(); };
    const go = p.querySelector<HTMLButtonElement>('[data-a=go]')!;
    go.onclick = () => {
      if (go.disabled) return;
      go.disabled = true;
      audio.sfx('confirm');
      void this.ctx.app.startBattle({ kind: 'stage', stage: s }).finally(() => { go.disabled = false; });
    };
    const story = p.querySelector<HTMLButtonElement>('[data-a=story]');
    if (story) story.onclick = async () => {
      audio.sfx('tap');
      const lines = [...(s.intro ?? []), ...(g.isCleared(s.id) ? s.outro ?? [] : [])];
      await this.ctx.app.story(lines);
    };
    for (const img of p.querySelectorAll<HTMLImageElement>('img[data-enemy]')) this.ctx.portraits.into(img, getEnemy(img.dataset.enemy!), 'face', 'enemy');
    for (const img of p.querySelectorAll<HTMLImageElement>('img[data-hero]')) this.ctx.portraits.into(img, getHero(img.dataset.hero!), 'face', 'hero');
    this.panelHost.innerHTML = '';
    this.panelHost.appendChild(p);
  }

  private async replayStory(): Promise<void> {
    audio.sfx('tap');
    const g = this.ctx.game;
    const lines = this.chapter.stages.flatMap((s) => (g.isCleared(s.id) ? [...(s.intro ?? []), ...(s.outro ?? [])] : g.isStageUnlocked(s.id) ? s.intro ?? [] : []));
    if (!lines.length) { this.ctx.app.toast('No story unlocked yet in this chapter.'); return; }
    lines.unshift({ who: 'narrator', text: `Chapter ${this.chapter.id}: ${this.chapter.name}. ${this.chapter.blurb}` });
    await this.ctx.app.story(lines);
  }
}
