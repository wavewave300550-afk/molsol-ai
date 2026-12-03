import { GAME_TITLE, GAME_VERSION } from '../../config/game';
import { TEST_MAX_ACCOUNT_LEVEL } from '../../data/balance/testBalance';
import type { SaveStore } from '../../core/save';
import { h, pressable, sfx } from '../dom';
import { icon } from '../icons';
import { openModal } from '../modal';

export function openSettingsModal(host: HTMLElement, save: SaveStore, opts: { onReset: () => void; onLevelChange: () => void }): void {
  const body = h('div');
  const startLevel = save.get().accountLevel;

  const toggle = (on: boolean, onChange: (v: boolean) => void) => {
    const t = h('button', { class: `toggle ${on ? 'on' : ''}`, attrs: { role: 'switch', 'aria-checked': String(on) } });
    pressable(t, () => {
      const v = !t.classList.contains('on');
      t.classList.toggle('on', v);
      t.setAttribute('aria-checked', String(v));
      onChange(v);
    }, 'toggle');
    return t;
  };

  const s = save.get();

  // sound
  const sound = h('div', { class: 'setting' });
  sound.append(h('span', { class: 'lbl', html: `${icon('sound')}<span>Sound</span>` }), toggle(s.settings.sound, (v) => save.update((d) => void (d.settings.sound = v))));

  const volume = h('div', { class: 'setting' });
  const range = h('input', { attrs: { type: 'range', min: '0', max: '100', value: String(Math.round(s.settings.volume * 100)), 'aria-label': 'Volume' } });
  range.addEventListener('input', () => save.update((d) => void (d.settings.volume = Number(range.value) / 100)));
  range.addEventListener('change', () => sfx('tap'));
  volume.append(h('span', { class: 'lbl', html: `<span style="width:1.6rem"></span><span>Volume</span>` }), range);

  // graphics
  const gfx = h('div', { class: 'setting' });
  const seg = h('div', { class: 'seg' });
  for (const q of ['high', 'low'] as const) {
    const b = h('button', { class: s.settings.quality === q ? 'on' : '', text: q === 'high' ? 'High' : 'Low' });
    pressable(b, () => {
      save.update((d) => void (d.settings.quality = q));
      for (const x of seg.children) x.classList.toggle('on', x === b);
    }, 'toggle');
    seg.append(b);
  }
  gfx.append(h('span', { class: 'lbl', html: `${icon('sparkle')}<span>Graphics<br><span class="sub">Low = ลดความละเอียด/เส้นขอบ</span></span>` }), seg);

  // account level (test tool)
  const lvl = h('div', { class: 'setting' });
  const val = h('span', { class: 'val', text: `Lv.${s.accountLevel}` });
  const step = (d: number) => {
    save.update((x) => void (x.accountLevel = Math.max(1, Math.min(TEST_MAX_ACCOUNT_LEVEL, x.accountLevel + d))));
    val.textContent = `Lv.${save.get().accountLevel}`;
  };
  const minus = pressable(h('button', { class: 'icon-btn', text: '−', attrs: { 'aria-label': 'Level down' } }), () => step(-1));
  const plus = pressable(h('button', { class: 'icon-btn', text: '+', attrs: { 'aria-label': 'Level up' } }), () => step(1));
  lvl.append(h('span', { class: 'lbl', html: `${icon('star')}<span>Account Lv.<br><span class="sub">ทดสอบ</span></span>` }), h('div', { class: 'stepper' }, minus, val, plus));

  const note = h('div', {
    class: 'test-note',
    text: 'เครื่องมือทดสอบ: ปรับเลเวลบัญชีเพื่อตรวจสอบว่าเลเวลตัวละครทุกตัวเปลี่ยนตามบัญชีโดยอัตโนมัติ',
  });

  // reset
  const reset = h('div', { class: 'setting' });
  const resetBtn = h('button', { class: 'btn btn-cream', text: 'Reset' });
  let armed = false;
  pressable(resetBtn, () => {
    if (!armed) {
      armed = true;
      resetBtn.textContent = 'Confirm?';
      resetBtn.classList.replace('btn-cream', 'btn-pink');
      return;
    }
    save.reset();
    val.textContent = `Lv.${save.get().accountLevel}`;
    resetBtn.textContent = 'Done';
    resetBtn.classList.replace('btn-pink', 'btn-mint');
    opts.onReset();
  });
  reset.append(h('span', { class: 'lbl', html: `${icon('back')}<span>Reset progress<br><span class="sub">ล้างด่านที่ผ่านและเลเวล</span></span>` }), resetBtn);

  body.append(sound, volume, gfx, lvl, note, reset, h('div', { class: 'version', text: `${GAME_TITLE} · v${GAME_VERSION}` }));
  openModal(host, {
    title: 'Settings',
    ribbon: 'purple',
    body,
    // pages that show character levels are rebuilt so they follow the account level
    onClose: () => {
      if (save.get().accountLevel !== startLevel) opts.onLevelChange();
    },
  });
}
