/**
 * Adventure: chapter diorama with stage nodes, stage details and the story.
 */
import { audio } from '../../audio/audio';
import { stageExp, stageGold } from '../../data/balance';
import { CHAPTERS, stageEnemies, type ChapterDef, type StageDef } from '../../data/campaign';
import { getEnemy } from '../../data/enemies';
import { getHero } from '../../data/heroes';
import { RACE_INFO, strongAgainst, type Race } from '../../data/races';
import type { Ctx, Screen } from '../app';
import { el, fmt } from '../dom';
import { ICON } from '../icons';

export class AdventureScreen implements Screen {
  readonly root: HTMLElement;
  private chapter: ChapterDef;
  private nodesEl: HTMLElement;
  private chapterEl: HTMLElement;
  private panelHost: HTMLElement;
  private continueBtn: HTMLButtonElement;
  private storyBtn: HTMLButtonElement;
  private offFrame: (() => void) | null = null;
  private selected: StageDef | null = null;

  constructor(private ctx: Ctx) {
    this.chapter = CHAPTERS.find((c) => c.id === ctx.game.currentStage().chapter) ?? CHAPTERS[0];
    this.root = el('div', 'screen adventure');
    this.nodesEl = el('div', 'passthru');
    this.nodesEl.style.cssText = 'position:absolute;inset:0;';
    this.chapterEl = el('div', 'panel adv-chapter');
    this.panelHost = el('div', 'passthru');
    this.panelHost.style.cssText = 'position:absolute;inset:0;';
    this.continueBtn = el('button', 'btn primary big adv-continue') as HTMLButtonElement;
    this.storyBtn = el('button', 'btn ghost small adv-story', '📜 Chapter Story') as HTMLButtonElement;
    this.root.append(this.nodesEl, this.chapterEl, this.continueBtn, this.storyBtn, this.panelHost);
    this.continueBtn.onclick = () => {
      audio.sfx('confirm');
      const cur = this.ctx.game.currentStage();
      if (cur.chapter !== this.chapter.id) { this.chapter = CHAPTERS.find((c) => c.id === cur.chapter)!; this.render(); }
      this.select(cur);
    };
    this.storyBtn.onclick = () => this.replayStory();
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

  private render(): void {
    const g = this.ctx.game;
    const ch = this.chapter;
    const cleared = ch.stages.filter((s) => g.isCleared(s.id)).length;
    const curStage = g.currentStage();
    const currentIdx = ch.stages.findIndex((s) => s.id === curStage.id);
    this.ctx.menu.setMode({
      kind: 'adventure', theme: ch.theme,
      nodes: ch.stages.map((s) => ({ boss: s.boss, cleared: g.isCleared(s.id), unlocked: g.isStageUnlocked(s.id) })),
      current: currentIdx >= 0 ? currentIdx : ch.stages.length - 1,
      leader: g.data.team.find((x) => !!x) ?? null,
      boss: ch.stages[ch.stages.length - 1].waves.flat().find((id) => id && getEnemy(id).isBoss) ?? 'grimmaw',
    });
    const prev = CHAPTERS.find((c) => c.id === ch.id - 1);
    const next = CHAPTERS.find((c) => c.id === ch.id + 1);
    this.chapterEl.innerHTML = `
      <div class="ch-num">CHAPTER ${ch.id}</div>
      <div class="ch-name">${ch.name}</div>
      <div class="ch-region">${ch.region}</div>
      <div class="ch-prog"><div class="bar"><i style="width:${(cleared / ch.stages.length) * 100}%"></i></div>${cleared}/${ch.stages.length}</div>
      <div class="ch-arrows">
        <button class="btn small ghost" data-a="prev" ${prev ? '' : 'disabled'}>◂ Ch.${prev?.id ?? ''}</button>
        <button class="btn small ghost" data-a="next" ${next && g.isChapterUnlocked(next.id) ? '' : 'disabled'}>${next && !g.isChapterUnlocked(next.id) ? '🔒 ' : ''}Ch.${next?.id ?? ''} ▸</button>
      </div>`;
    this.chapterEl.querySelector<HTMLButtonElement>('[data-a=prev]')!.onclick = () => { if (prev) { audio.sfx('tab'); this.chapter = prev; this.closePanel(); this.render(); } };
    this.chapterEl.querySelector<HTMLButtonElement>('[data-a=next]')!.onclick = () => { if (next) { audio.sfx('tab'); this.chapter = next; this.closePanel(); this.render(); } };

    this.nodesEl.innerHTML = '';
    ch.stages.forEach((s, i) => {
      const unlocked = g.isStageUnlocked(s.id);
      const done = g.isCleared(s.id);
      const n = el('button', `node${s.boss ? ' boss' : ''}${done ? ' cleared' : ''}${!unlocked ? ' locked' : ''}${s.id === curStage.id && !done ? ' current' : ''}`,
        `${s.boss ? ICON.skull : !unlocked ? ICON.lock : `${ch.id}-${i + 1}`}${done ? `<span class="ck">${ICON.check}</span>` : ''}<span class="lbl">${s.name}</span>`);
      n.dataset.i = String(i);
      n.onclick = () => {
        if (!unlocked) { audio.sfx('error'); this.ctx.app.toast('Clear the previous stage first.'); return; }
        audio.sfx('tap');
        this.select(s);
      };
      this.nodesEl.appendChild(n);
    });
    const cur = g.currentStage();
    const allDone = g.isCleared(cur.id);
    this.continueBtn.innerHTML = allDone ? `${ICON.sword} Replay ${cur.id}` : `${ICON.play} Continue · ${cur.id}`;
    this.continueBtn.classList.toggle('hidden', !!this.selected);
    this.storyBtn.classList.toggle('hidden', !!this.selected);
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

  private closePanel(): void {
    this.selected = null;
    this.panelHost.innerHTML = '';
    this.ctx.menu.focusNode(null);
    this.continueBtn.classList.remove('hidden');
    this.storyBtn.classList.remove('hidden');
  }

  private select(s: StageDef): void {
    const g = this.ctx.game;
    this.selected = s;
    this.continueBtn.classList.add('hidden');
    this.storyBtn.classList.add('hidden');
    this.ctx.menu.focusNode(s.index);
    const first = !g.isCleared(s.id);
    const waves = stageEnemies(s);
    const counts = new Map<string, number>();
    for (const w of waves) for (const e of w) counts.set(e.enemyId, (counts.get(e.enemyId) ?? 0) + 1);
    const races = new Set<Race>();
    for (const id of counts.keys()) races.add(getEnemy(id).race);
    const counters = new Set<Race>();
    for (const r of races) for (const h of ['human', 'dragon', 'beast', 'ghost', 'light', 'dark', 'dimension'] as Race[]) if (strongAgainst(h).includes(r)) counters.add(h);
    const fr = s.firstReward;
    const firstRw = [
      `<span class="rw first">${ICON.starstone}${fr.starstone}</span>`,
      fr.scroll ? `<span class="rw first">${ICON.scroll}${fr.scroll}</span>` : '',
      fr.prism ? `<span class="rw first">${ICON.prism}${fr.prism}</span>` : '',
      fr.hero && !g.owns(fr.hero) ? `<span class="rw first" style="--rc:${RACE_INFO[getHero(fr.hero).race].color}"><img data-hero="${fr.hero}">${getHero(fr.hero).name}</span>` : '',
    ].join('');
    const p = el('div', 'panel side-panel', `
      <button class="icon-btn close" aria-label="Close">✕</button>
      <div class="stage-id">${s.boss ? 'BOSS STAGE · ' : 'STAGE '}${s.id}</div>
      <div class="stage-name">${s.name}</div>
      <div class="kv"><span>Recommended Level</span><b style="color:${g.level >= s.recLevel ? '#9aff8a' : '#ff9a8a'}">Lv ${s.recLevel}</b></div>
      <div class="kv"><span>Your Level</span><b>Lv ${g.level}</b></div>
      <div class="kv"><span>Waves</span><b>${waves.length}</b></div>
      <h3>Enemies</h3>
      <div class="foes">${[...counts.entries()].map(([id, n]) => { const e = getEnemy(id); return `<div class="foe${e.isBoss ? ' boss' : ''}" style="--rc:${RACE_INFO[e.race].color}" title="${e.name}"><img data-enemy="${id}"><span class="n">${n > 1 ? '×' + n : ''}</span></div>`; }).join('')}</div>
      <div class="adv-hint">Races: ${[...races].map((r) => `<span class="race-badge" style="--rc:${RACE_INFO[r].color}">${RACE_INFO[r].name}</span>`).join(' ')}</div>
      <div class="adv-hint">Advantage: ${[...counters].map((r) => `<b style="color:${RACE_INFO[r].color}">${RACE_INFO[r].name}</b>`).join(', ')} deal ×1.25</div>
      <h3>${first ? 'First Clear Rewards' : 'Rewards'}</h3>
      <div class="rewards">${first ? firstRw : ''}<span class="rw">${ICON.exp}${fmt(stageExp(s.recLevel, first))}</span><span class="rw">${ICON.gold}${fmt(stageGold(s.recLevel, first))}</span></div>
      <div class="panel-foot">
        ${s.intro || s.outro ? '<button class="btn ghost" data-a="story">Story</button>' : ''}
        <button class="btn primary big" data-a="go">${ICON.sword} Battle</button>
      </div>`);
    p.querySelector<HTMLButtonElement>('.close')!.onclick = () => { audio.sfx('back'); this.closePanel(); };
    p.querySelector<HTMLButtonElement>('[data-a=go]')!.onclick = () => { audio.sfx('confirm'); void this.ctx.app.startBattle({ kind: 'stage', stage: s }); };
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
    lines.unshift({ who: 'narrator', text: `Chapter ${this.chapter.id} — ${this.chapter.name}. ${this.chapter.blurb}` });
    await this.ctx.app.story(lines);
  }
}
