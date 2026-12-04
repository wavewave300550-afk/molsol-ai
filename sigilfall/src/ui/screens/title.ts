/**
 * Title: logo with a slowly turning sigil over the altar lineup; tap anywhere to begin.
 */
import { audio } from '../../audio/audio';
import { SIGIL_SVG, type Ctx, type Screen } from '../app';
import { el } from '../dom';

export class TitleScreen implements Screen {
  readonly root: HTMLElement;
  constructor(private ctx: Ctx, private onStart: () => void) {
    this.root = el('div', 'screen title-screen', `
      <div class="shade"></div>
      <div class="logo-wrap">
        <div class="sigil">${SIGIL_SVG}</div>
        <div class="pre">A MINIATURE FANTASY RPG</div>
        <h1>SIGILFALL</h1>
        <div class="sub"><i></i>OTHERWORLD SAGA<i></i></div>
      </div>
      <div class="tap-start"><span>TAP TO BEGIN</span></div>
      <div class="title-foot">v2.0 · Best played in landscape with sound on</div>
      <div class="burst"></div>`);
    this.root.style.pointerEvents = 'auto';
    let started = false;
    this.root.addEventListener('pointerup', (e) => {
      if (started) return;
      started = true;
      audio.unlock();
      audio.setMusicVolume(this.ctx.game.data.settings.music);
      audio.setSfxVolume(this.ctx.game.data.settings.sfx);
      audio.sfx('confirm');
      this.root.style.setProperty('--bx', `${e.clientX}px`);
      this.root.style.setProperty('--by', `${e.clientY}px`);
      this.root.classList.add('leaving');
      setTimeout(() => {
        this.root.style.transition = 'opacity .35s';
        this.root.style.opacity = '0';
      }, 300);
      setTimeout(() => this.onStart(), 620);
    });
  }
  mount(): void {
    this.ctx.menu.setMode({ kind: 'title' }, true);
    this.ctx.stage.setView(this.ctx.menu);
    audio.music('title');
  }
  unmount(): void {
    this.root.remove();
  }
}
