/** Settings modal: audio, battle defaults, save code export/import, reset, about. */
import { audio } from '../../audio/audio';
import { HEROES } from '../../data/heroes';
import type { Ctx } from '../app';
import { ICON } from '../icons';

type Tab = 'audio' | 'battle' | 'data' | 'about';

export function openSettings(ctx: Ctx, start: Tab = 'audio'): void {
  const g = ctx.game;
  let tab: Tab = start;
  const d = ctx.app.modal(`
    <button class="icon-btn light sm close" data-a="close" aria-label="Close">${ICON.close}</button>
    <div class="p-head"><div class="h-title">Settings</div><div class="orn-line"></div></div>
    <div class="set-body">
      <div class="set-tabs">
        <button data-t="audio">${ICON.sound} Audio</button>
        <button data-t="battle">${ICON.swords} Battle</button>
        <button data-t="data">${ICON.save} Save Data</button>
        <button data-t="about">${ICON.info} About</button>
      </div>
      <div class="set-pane"></div>
    </div>`, { cls: 'settings' });
  const pane = d.card.querySelector<HTMLElement>('.set-pane')!;

  const applyVolumes = () => {
    audio.setMusicVolume(g.data.settings.music);
    audio.setSfxVolume(g.data.settings.sfx);
  };

  const render = () => {
    const s = g.data.settings;
    for (const b of d.card.querySelectorAll<HTMLButtonElement>('[data-t]')) b.classList.toggle('on', b.dataset.t === tab);
    if (tab === 'audio') {
      const slider = (k: 'music' | 'sfx', icon: string, label: string, sub: string) => `
        <div class="set-row"><div class="lbl">${icon} ${label}<small>${sub}</small></div>
          <input class="range" type="range" min="0" max="100" value="${Math.round(s[k] * 100)}" data-k="${k}" style="--p:${Math.round(s[k] * 100)}%" aria-label="${label} volume"><span class="val">${Math.round(s[k] * 100)}</span></div>`;
      pane.innerHTML = slider('music', ICON.music, 'Music', 'Story, map and battle themes') + slider('sfx', ICON.sound, 'Effects', 'Combat and interface sounds');
      for (const inp of pane.querySelectorAll<HTMLInputElement>('input[type=range]')) {
        const val = inp.parentElement!.querySelector<HTMLElement>('.val')!;
        inp.oninput = () => {
          const v = Number(inp.value) / 100;
          inp.style.setProperty('--p', `${inp.value}%`);
          val.textContent = inp.value;
          if (inp.dataset.k === 'music') { audio.setMusicVolume(v); g.updateSettings({ music: v }); }
          else { audio.setSfxVolume(v); g.updateSettings({ sfx: v }); }
        };
        inp.onchange = () => audio.sfx('tap');
      }
    } else if (tab === 'battle') {
      pane.innerHTML = `
        <div class="set-row"><div class="lbl">Start battles on Auto<small>Heroes attack and cast ultimates on their own. Toggle any time with AUTO.</small></div><button class="switch${s.auto ? ' on' : ''}" data-s="auto" aria-label="Auto battle"></button></div>
        <div class="set-row"><div class="lbl">Battle speed<small>Also switchable mid-battle with the ×1/×2 button.</small></div><div class="seg mini"><button data-sp="1" class="${s.speed === 1 ? 'on' : ''}">×1</button><button data-sp="2" class="${s.speed === 2 ? 'on' : ''}">×2</button></div></div>
        <div class="note" style="margin-top:.5rem">In battle: tap an enemy to attack, tap a glowing hero portrait to unleash an ultimate. Passives trigger on their own.</div>`;
      pane.querySelector<HTMLButtonElement>('[data-s=auto]')!.onclick = () => { audio.sfx('tab'); g.updateSettings({ auto: !g.data.settings.auto }); render(); };
      for (const b of pane.querySelectorAll<HTMLButtonElement>('[data-sp]')) b.onclick = () => { audio.sfx('tab'); g.updateSettings({ speed: Number(b.dataset.sp) as 1 | 2 }); render(); };
    } else if (tab === 'data') {
      pane.innerHTML = `
        <div class="note">Progress saves automatically on this device. Copy the code to back it up or move it to another device.</div>
        <textarea class="code-box" readonly aria-label="Save code">${g.exportCode()}</textarea>
        <div class="row wrap" style="margin-top:.45rem">
          <button class="btn soft small" data-a="copy">${ICON.save} Copy</button>
          <button class="btn soft small" data-a="import">${ICON.up} Import</button>
          <div class="spacer"></div>
          <button class="btn danger small" data-a="reset">Reset</button>
        </div>`;
      const box = pane.querySelector<HTMLTextAreaElement>('.code-box')!;
      pane.querySelector<HTMLButtonElement>('[data-a=copy]')!.onclick = async () => {
        box.select();
        try { await navigator.clipboard.writeText(box.value); ctx.app.toast('Save code copied.', 'ok'); }
        catch { try { document.execCommand('copy'); ctx.app.toast('Save code copied.', 'ok'); } catch { ctx.app.toast('Select the code and copy it manually.'); } }
      };
      const importBtn = pane.querySelector<HTMLButtonElement>('[data-a=import]')!;
      let importing = false;
      importBtn.onclick = () => {
        if (!importing) {
          importing = true;
          box.readOnly = false;
          box.value = '';
          box.placeholder = 'Paste a Sigilfall save code here, then tap Apply.';
          box.focus();
          importBtn.innerHTML = `${ICON.check} Apply`;
          importBtn.classList.replace('soft', 'primary');
          return;
        }
        const code = box.value.trim();
        if (code && g.importCode(code)) {
          applyVolumes();
          audio.sfx('confirm');
          ctx.app.toast('Save imported!', 'ok');
          d.close(true);
          ctx.app.go('adventure');
        } else { audio.sfx('error'); ctx.app.toast('That code is not valid.', 'err'); }
      };
      pane.querySelector<HTMLButtonElement>('[data-a=reset]')!.onclick = async () => {
        if (await ctx.app.confirm('Reset Progress?', 'All heroes, items and story progress on this device will be erased. This cannot be undone.', 'Erase', true)) {
          g.reset();
          applyVolumes();
          d.close(true);
          ctx.app.toast('Progress reset. A new journey begins.');
          ctx.app.go('adventure');
        }
      };
    } else {
      const st = g.data.stats;
      pane.innerHTML = `
        <div class="about-grid">
          <div><b>${st.battles}</b><span>Battles</span></div>
          <div><b>${st.wins}</b><span>Victories</span></div>
          <div><b>${g.ownedHeroes().length}/${HEROES.length}</b><span>Heroes</span></div>
        </div>
        <div class="note"><b>Sigilfall: Otherworld Saga</b> v1.1, a turn-based miniature fantasy RPG. All art, music and sound are generated in your browser.</div>
        <div class="note" style="margin-top:.4rem">Race wheel: Human › Dragon › Beast › Ghost › Human. Light & Dark beat the four primaries; Dimension beats Light & Dark; the primaries beat Dimension. Advantage ×1.25, never reduced.</div>`;
    }
  };
  for (const b of d.card.querySelectorAll<HTMLButtonElement>('[data-t]')) b.onclick = () => { if (tab !== b.dataset.t) { audio.sfx('tab'); tab = b.dataset.t as Tab; render(); } };
  render();
}
