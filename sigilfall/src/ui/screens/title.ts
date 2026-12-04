import { audio } from '../../audio/audio';
import type { Ctx, Screen } from '../app';
import { el } from '../dom';

export class TitleScreen implements Screen {
  readonly root: HTMLElement;
  constructor(private ctx: Ctx, private onStart: () => void) {
    this.root = el('div', 'screen title-screen', `
      <div class="logo">
        <h1>SIGILFALL</h1>
        <div class="sub">OTHERWORLD SAGA</div>
      </div>
      <div class="tap-start">TAP TO BEGIN</div>
      <div class="title-foot">A turn-based miniature fantasy · v1.0</div>`);
    this.root.style.pointerEvents = 'auto';
    let started = false;
    this.root.addEventListener('pointerup', () => {
      if (started) return;
      started = true;
      audio.unlock();
      audio.setMusicVolume(this.ctx.game.data.settings.music);
      audio.setSfxVolume(this.ctx.game.data.settings.sfx);
      audio.sfx('confirm');
      this.root.style.transition = 'opacity .5s';
      this.root.style.opacity = '0';
      setTimeout(() => this.onStart(), 450);
    });
  }
  mount(): void {
    this.ctx.menu.setMode({ kind: 'title' }, true);
    this.ctx.stage.setView(this.ctx.menu);
  }
  unmount(): void {
    this.root.remove();
  }
}
