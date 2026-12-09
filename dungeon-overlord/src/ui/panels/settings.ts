// Settings: audio, graphics, gameplay toggles, save slots, save codes, main menu.
import type { SlotId } from '../../app/storage';
import type { Settings } from '../../game/types';
import { h, section } from '../dom';
import { icon } from '../icons';
import type { Panel } from '../sheet';
import type { UI } from '../ui';

function slider(ui: UI, label: string, ic: string, key: 'music' | 'sfx'): HTMLElement {
  const app = ui.app;
  const val = h('span', { class: 'sv' }, `${Math.round(app.settings[key] * 100)}%`);
  const input = h('input', {
    type: 'range', min: 0, max: 100, step: 5, value: String(Math.round(app.settings[key] * 100)),
    oninput: (e: Event) => {
      const v = +(e.target as HTMLInputElement).value / 100;
      val.textContent = `${Math.round(v * 100)}%`;
      app.applySettings({ [key]: v } as Partial<Settings>);
    },
    onchange: () => { if (key === 'sfx') app.sfx('coin'); },
  });
  return h('div', { class: 'slider' }, icon(ic, 18), h('span', { class: 'sl' }, label), input, val);
}

function toggle(ui: UI, label: string, key: 'damageNumbers' | 'showPath' | 'shake'): HTMLElement {
  const app = ui.app;
  return h('label', { class: 'toggle' },
    h('input', {
      type: 'checkbox', checked: app.settings[key],
      onchange: (e: Event) => { app.sfx('tab'); app.applySettings({ [key]: (e.target as HTMLInputElement).checked } as Partial<Settings>); },
    }),
    h('span', { class: 'tg' }), h('span', null, label));
}

export function cloudLine(ui: UI): HTMLElement {
  const on = ui.app.cloudReady;
  return h('p', { class: 'cloudline' + (on ? ' on' : '') }, icon(on ? 'check' : 'info', 14),
    on ? 'บันทึกบนบัญชี Claude ของคุณด้วย (ซิงก์ข้ามอุปกรณ์)' : 'บันทึกในเบราว์เซอร์นี้ — ใช้รหัสเซฟเพื่อย้ายเครื่อง');
}

export function importBox(ui: UI): HTMLElement {
  const ta = h('textarea', { class: 'code', rows: 3, placeholder: 'วางรหัสเซฟ (DOV1:...) ที่นี่', spellcheck: false, autocapitalize: 'off', autocomplete: 'off' });
  return section('นำเข้ารหัสเซฟ',
    h('p', { class: 'muted small' }, 'ย้ายความคืบหน้าข้ามอุปกรณ์ด้วยรหัสเซฟ'),
    ta,
    h('div', { class: 'row end' }, h('button', {
      class: 'btn primary', onclick: () => {
        const v = ta.value.trim();
        if (!v) { ui.toast('วางรหัสเซฟก่อน', 'error'); ui.app.sfx('error'); return; }
        if (ui.app.mode === 'combat') { ui.toast('นำเข้าระหว่างการต่อสู้ไม่ได้', 'error'); return; }
        ui.confirm('นำเข้าเซฟ?', 'เกมปัจจุบันจะถูกแทนที่ด้วยข้อมูลจากรหัสนี้', 'นำเข้า', () => {
          if (ui.app.importCode(v)) { ui.app.sfx('confirm'); ui.closeSheet(); } else ui.app.sfx('error');
        });
      },
    }, icon('load', 18), 'นำเข้า')));
}

export function settingsPanel(): Panel {
  return {
    key: 'settings',
    title: () => 'ตั้งค่า',
    sub: () => 'Settings',
    render(body, ui) {
      const app = ui.app;
      const q = app.settings.quality;
      const seg = h('div', { class: 'seg' }, ...(['low', 'medium', 'high'] as const).map((k) => h('button', {
        class: q === k ? 'on' : '', onclick: () => { app.sfx('tab'); app.applySettings({ quality: k }); ui.sheet.refresh(); },
      }, k === 'low' ? 'ต่ำ' : k === 'medium' ? 'กลาง' : 'สูง')));
      body.append(
        section('เสียง', slider(ui, 'ดนตรี', 'soul', 'music'), slider(ui, 'เอฟเฟกต์', 'bolt', 'sfx')),
        section('กราฟิก', h('div', { class: 'row between' }, h('span', null, 'คุณภาพ'), seg),
          h('p', { class: 'muted small' }, 'ต่ำ: ไม่มีแสงเรือง ประหยัดแบตเตอรี่ • สูง: แสงเรืองและเงาเต็มที่')),
        section('การเล่น',
          toggle(ui, 'แสดงตัวเลขความเสียหาย', 'damageNumbers'),
          toggle(ui, 'แสดงเส้นทางบุกของศัตรู', 'showPath'),
          toggle(ui, 'กล้องสั่นเมื่อเกิดแรงกระแทก', 'shake')));

      const inGame = app.mode === 'build' || app.mode === 'result';
      if (inGame) {
        const slots = h('div', { class: 'row wrap' });
        for (const id of ['1', '2', '3'] as SlotId[]) {
          const info = app.slotInfo(id);
          slots.append(h('button', {
            class: 'btn slotbtn', onclick: () => {
              const doSave = () => { if (app.saveSlot(id)) { app.sfx('confirm'); ui.sheet.refresh(); } else app.sfx('error'); };
              if (info) ui.confirm(`บันทึกทับช่อง ${id}?`, `ข้อมูลเดิม (Wave ${info.wave}) จะถูกแทนที่`, 'บันทึก', doSave);
              else doSave();
            },
          }, icon('save', 18), h('span', null, h('b', null, `ช่อง ${id}`), h('small', null, info ? `Wave ${info.wave}` : 'ว่าง'))));
        }
        body.append(section('บันทึกเกม', h('p', { class: 'muted small' }, `บันทึกอัตโนมัติทุกครั้งที่มีการเปลี่ยนแปลง (ช่องปัจจุบัน: ${app.slot === 'auto' ? 'อัตโนมัติ' : app.slot})`), cloudLine(ui), slots));

        const out = h('div', { class: 'exportbox' });
        body.append(section('รหัสเซฟ',
          h('button', {
            class: 'btn', onclick: () => {
              app.sfx('click');
              const code = app.exportCode();
              const ta = h('textarea', { class: 'code', rows: 3, readOnly: true, spellcheck: false });
              ta.value = code;
              const copy = h('button', {
                class: 'btn primary', onclick: async () => {
                  let ok = false;
                  try { await navigator.clipboard.writeText(code); ok = true; } catch { ok = false; }
                  if (!ok) {
                    ta.focus(); ta.select();
                    try { ok = document.execCommand('copy'); } catch { ok = false; }
                  }
                  ui.toast(ok ? 'คัดลอกรหัสเซฟแล้ว' : 'เลือกข้อความแล้วคัดลอกด้วยตนเอง', ok ? 'good' : 'info');
                },
              }, icon('copy', 18), 'คัดลอก');
              out.replaceChildren(ta, h('div', { class: 'row end' }, copy));
            },
          }, icon('save', 18), 'สร้างรหัสเซฟ'),
          out));
      }
      if (app.mode !== 'combat') body.append(importBox(ui));

      if (inGame) {
        body.append(h('div', { class: 'row end' }, h('button', {
          class: 'btn', onclick: () => { app.sfx('click'); ui.closeSheet(); app.quitToMenu(); },
        }, icon('back', 18), 'กลับเมนูหลัก')));
      }
      body.append(h('p', { class: 'credits' }, 'DUNGEON OVERLORD • โมเดล 3D เสียง และดนตรีสร้างขึ้นแบบโพรซีเดอรัลทั้งหมด'));
    },
  };
}
