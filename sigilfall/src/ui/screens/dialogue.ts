/**
 * Visual-novel dialogue overlay with typewriter text, speaker busts, [SYSTEM] windows
 * and a skip button.
 */
import { audio } from '../../audio/audio';
import type { DialogueLine } from '../../data/campaign';
import { ENEMY_MAP } from '../../data/enemies';
import { HERO_MAP } from '../../data/heroes';
import { RACE_INFO } from '../../data/races';
import type { Ctx } from '../app';
import { el } from '../dom';
import { ICON } from '../icons';

export function playDialogue(ctx: Ctx, lines: DialogueLine[], host: HTMLElement): Promise<void> {
  audio.music('title'); // the story theme plays under every scene
  return new Promise((resolve) => {
    const root = el('div', 'vn');
    const bustL = el('img', 'bust l hidden');
    const bustR = el('img', 'bust r hidden');
    const box = el('div', 'box', '<div class="who"></div><div class="txt"></div><div class="nxt"></div>');
    const skip = el('button', 'btn small ghost skip', `Skip ${ICON.speed}`);
    root.append(bustL, bustR, box, skip);
    host.appendChild(root);
    const whoEl = box.querySelector<HTMLElement>('.who')!;
    const txtEl = box.querySelector<HTMLElement>('.txt')!;
    let i = -1;
    let typing = 0;
    let full = '';
    let shown = 0;
    let lastHeroSide: 'l' | 'r' = 'l';

    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      cancelAnimationFrame(typing);
      root.style.transition = 'opacity .25s';
      root.style.opacity = '0';
      root.style.pointerEvents = 'none';
      setTimeout(() => { root.remove(); resolve(); }, 220);
    };

    const type = () => {
      shown = Math.min(full.length, shown + 1.4);
      txtEl.textContent = full.slice(0, Math.floor(shown));
      if (shown < full.length) typing = requestAnimationFrame(type);
    };

    const next = () => {
      if (shown < full.length) {
        shown = full.length;
        txtEl.textContent = full;
        cancelAnimationFrame(typing);
        return;
      }
      i++;
      if (i >= lines.length) return finish();
      const line = lines[i];
      root.classList.remove('system', 'narrator');
      const hero = HERO_MAP[line.who];
      const enemy = ENEMY_MAP[line.who];
      let name = '';
      if (line.who === 'system') { root.classList.add('system'); name = 'SYSTEM'; audio.sfx('unlock', { volume: 0.4 }); }
      else if (line.who === 'narrator') { root.classList.add('narrator'); name = ''; }
      else if (hero) name = hero.name;
      else if (enemy) name = enemy.name;
      else name = line.who;
      whoEl.textContent = name;
      whoEl.style.display = name ? '' : 'none';
      const def = hero ?? enemy;
      whoEl.style.setProperty('--rc', def ? RACE_INFO[def.race].color : '#f2c14e');
      // busts: heroes on the left, enemies on the right
      if (def) {
        const img = hero ? bustL : bustR;
        const other = hero ? bustR : bustL;
        const fresh = img.classList.contains('hidden');
        img.classList.remove('hidden', 'dim');
        if (fresh) { img.classList.remove('enter'); void img.offsetWidth; img.classList.add('enter'); }
        other.classList.add('dim');
        ctx.portraits.into(img, def, 'bust', hero ? 'hero' : 'enemy');
        lastHeroSide = hero ? 'l' : 'r';
      } else {
        bustL.classList.add('dim');
        bustR.classList.add('dim');
      }
      void lastHeroSide;
      full = line.text;
      shown = 0;
      txtEl.innerHTML = '';
      cancelAnimationFrame(typing);
      typing = requestAnimationFrame(type);
      if (line.who !== 'system') audio.sfx('tap', { volume: 0.15, pitch: 1.5 });
    };

    root.addEventListener('pointerup', (e) => {
      if ((e.target as HTMLElement).closest('.skip')) return;
      next();
    });
    skip.onclick = (e) => {
      e.stopPropagation();
      audio.sfx('back');
      finish();
    };
    next();
  });
}
