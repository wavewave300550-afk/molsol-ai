/** Settings modal: audio, battle defaults, save code export/import, reset. */
import { audio } from '../../audio/audio';
import type { Ctx } from '../app';
import { el } from '../dom';

export function openSettings(ctx: Ctx): void {
  const g = ctx.game;
  const s = g.data.settings;
  const m = el('div', 'modal-back', `
    <div class="panel ornate" style="width:26rem">
      <h2>Settings</h2>
      <div class="slider">♪ Music<input type="range" min="0" max="100" value="${Math.round(s.music * 100)}" data-k="music"></div>
      <div class="slider">✦ Effects<input type="range" min="0" max="100" value="${Math.round(s.sfx * 100)}" data-k="sfx"></div>
      <div class="divider"></div>
      <h3>Save Data</h3>
      <div class="muted" style="font-size:.75rem">Progress saves automatically on this device. Copy the code below to back it up or move it.</div>
      <textarea class="code-box" readonly>${g.exportCode()}</textarea>
      <div class="row">
        <button class="btn small ghost" data-a="copy">Copy Code</button>
        <button class="btn small ghost" data-a="import">Import Code</button>
        <div class="spacer"></div>
        <button class="btn small danger" data-a="reset">Reset</button>
      </div>
      <div class="divider"></div>
      <div class="row"><span class="muted" style="font-size:.7rem">Battles ${g.data.stats.battles} · Wins ${g.data.stats.wins}</span><div class="spacer"></div><button class="btn primary" data-a="close">Close</button></div>
    </div>`);
  for (const inp of m.querySelectorAll<HTMLInputElement>('input[type=range]')) {
    inp.oninput = () => {
      const v = Number(inp.value) / 100;
      if (inp.dataset.k === 'music') { audio.setMusicVolume(v); g.updateSettings({ music: v }); }
      else { audio.setSfxVolume(v); g.updateSettings({ sfx: v }); }
    };
    inp.onchange = () => audio.sfx('tap');
  }
  const box = m.querySelector<HTMLTextAreaElement>('.code-box')!;
  m.querySelector<HTMLButtonElement>('[data-a=copy]')!.onclick = async () => {
    box.select();
    try { await navigator.clipboard.writeText(box.value); ctx.app.toast('Save code copied.'); }
    catch { try { document.execCommand('copy'); ctx.app.toast('Save code copied.'); } catch { ctx.app.toast('Select the code and copy it manually.'); } }
  };
  const importBtn = m.querySelector<HTMLButtonElement>('[data-a=import]')!;
  let importing = false;
  importBtn.onclick = () => {
    if (!importing) {
      importing = true;
      box.readOnly = false;
      box.value = '';
      box.placeholder = 'Paste a Sigilfall save code here, then tap Apply.';
      box.focus();
      importBtn.textContent = 'Apply';
      return;
    }
    const code = box.value.trim();
    if (code && g.importCode(code)) { ctx.app.toast('Save imported!'); m.remove(); ctx.app.go('adventure'); }
    else { audio.sfx('error'); ctx.app.toast('That code is not valid.'); }
  };
  m.querySelector<HTMLButtonElement>('[data-a=reset]')!.onclick = async () => {
    if (await ctx.app.confirm('Reset Progress?', 'All heroes, items and story progress on this device will be erased. This cannot be undone.', 'Erase', true)) {
      g.reset();
      m.remove();
      ctx.app.toast('Progress reset. A new journey begins.');
      ctx.app.go('adventure');
    }
  };
  m.querySelector<HTMLButtonElement>('[data-a=close]')!.onclick = () => { audio.sfx('back'); m.remove(); };
  m.addEventListener('pointerdown', (e) => { if (e.target === m) { audio.sfx('back'); m.remove(); } });
  ctx.app.overlay(m);
}
