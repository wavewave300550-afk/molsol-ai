// Main menu (over the slowly orbiting dungeon), load-game and how-to-play sheets.
import { CORE_LEVELS } from '../game/data';
import type { SlotId, SlotInfo } from '../app/storage';
import { h, section } from './dom';
import { icon } from './icons';
import { settingsPanel } from './panels/settings';
import type { Panel } from './sheet';
import type { UI } from './ui';

const SLOT_IDS: SlotId[] = ['auto', '1', '2', '3'];

function latest(ui: UI): SlotInfo | null {
  let best: SlotInfo | null = null;
  for (const s of SLOT_IDS) {
    const i = ui.app.slotInfo(s);
    if (i && (!best || i.savedAt > best.savedAt)) best = i;
  }
  return best;
}

function when(t: number): string {
  if (!t) return '';
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export class MainMenu {
  el: HTMLElement;
  private ui: UI;
  private contBtn: HTMLButtonElement;
  private contSub: HTMLElement;

  constructor(ui: UI) {
    this.ui = ui;
    const app = ui.app;
    this.contSub = h('small', null, '');
    this.contBtn = h('button', { class: 'mbtn primary', onclick: () => { app.sfx('confirm'); app.continueGame(); } },
      icon('play', 22), h('span', null, h('b', null, 'เล่นต่อ'), this.contSub));
    const newBtn = h('button', {
      class: 'mbtn', onclick: () => {
        app.sfx('click');
        if (app.hasSave()) {
          ui.confirm('เริ่มเกมใหม่?', 'ความคืบหน้าในช่องบันทึกอัตโนมัติจะถูกเขียนทับ (ช่องบันทึก 1–3 ยังอยู่)', 'เริ่มใหม่', () => { app.sfx('confirm'); app.newGame('auto'); }, true);
        } else app.newGame('auto');
      },
    }, icon('plus', 22), h('span', null, h('b', null, 'เกมใหม่')));
    const loadBtn = h('button', { class: 'mbtn', onclick: () => { app.sfx('click'); ui.open(loadPanel()); } }, icon('load', 22), h('span', null, h('b', null, 'โหลดเกม')));
    const setBtn = h('button', { class: 'mbtn', onclick: () => { app.sfx('click'); ui.open(settingsPanel()); } }, icon('settings', 22), h('span', null, h('b', null, 'ตั้งค่า')));
    const howBtn = h('button', { class: 'mbtn', onclick: () => { app.sfx('click'); ui.open(howtoPanel()); } }, icon('info', 22), h('span', null, h('b', null, 'วิธีเล่น')));
    this.el = h('div', { class: 'layer menu-screen' },
      h('div', { class: 'menu-panel' },
        h('div', { class: 'logo' },
          h('div', { class: 'logo-top' }, 'DUNGEON'),
          h('div', { class: 'logo-main' }, 'OVERLORD'),
          h('div', { class: 'logo-sub' }, 'จงสร้างดันเจี้ยน ปลุกอสูร และบดขยี้เหล่าผู้กล้า')),
        h('div', { class: 'menu-btns' }, this.contBtn, newBtn, loadBtn, setBtn, howBtn),
        h('div', { class: 'menu-foot' }, 'v1.0 • ออกแบบสำหรับ iPhone แนวนอน')));
  }

  refresh(): void {
    const l = latest(this.ui);
    this.contBtn.disabled = !l;
    this.contSub.textContent = l ? `Wave ${l.wave} • ${CORE_LEVELS[l.coreLevel - 1]?.name ?? ''}` : 'ยังไม่มีเซฟ';
  }
}

export function loadPanel(): Panel {
  return {
    key: 'load',
    title: () => 'โหลดเกม',
    render(body, ui) {
      const app = ui.app;
      const list = h('div', { class: 'slots' });
      for (const id of SLOT_IDS) {
        const info = app.slotInfo(id);
        list.appendChild(h('div', { class: 'slot' + (info ? '' : ' empty') },
          h('div', { class: 'slot-id' }, id === 'auto' ? 'AUTO' : id),
          h('div', { class: 'slot-info' },
            info ? [
              h('b', null, `Wave ${info.wave} • ${CORE_LEVELS[info.coreLevel - 1]?.name ?? ''}`),
              h('small', null, `มอนสเตอร์ ${info.monsters} ตัว • สูงสุด Wave ${info.bestWave} • ${when(info.savedAt)}`),
            ] : h('small', null, id === 'auto' ? 'บันทึกอัตโนมัติ (ว่าง)' : 'ว่าง')),
          info ? h('div', { class: 'row' },
            h('button', { class: 'btn primary', onclick: () => { app.sfx('confirm'); ui.closeSheet(); app.loadSlot(id); } }, 'โหลด'),
            h('button', {
              class: 'ibtn ghost', 'aria-label': 'ลบ', onclick: () => ui.confirm('ลบเซฟ?', `ลบข้อมูลในช่อง ${id === 'auto' ? 'อัตโนมัติ' : id} ถาวร`, 'ลบ', () => {
                app.deleteSlot(id); app.sfx('demolish'); ui.sheet.refresh(); ui.menu.refresh();
              }, true),
            }, icon('trash', 18))) : null));
      }
      body.append(section('ช่องบันทึก', list), importBox(ui));
    },
  };
}

export function importBox(ui: UI): HTMLElement {
  const ta = h('textarea', { class: 'code', rows: 3, placeholder: 'วางรหัสเซฟ (DOV1:...) ที่นี่', spellcheck: false, autocapitalize: 'off', autocomplete: 'off' });
  return section('นำเข้ารหัสเซฟ',
    h('p', { class: 'muted' }, 'ย้ายความคืบหน้าข้ามอุปกรณ์ด้วยรหัสเซฟจากหน้าตั้งค่า'),
    ta,
    h('div', { class: 'row end' }, h('button', {
      class: 'btn primary', onclick: () => {
        const v = ta.value.trim();
        if (!v) { ui.toast('วางรหัสเซฟก่อน', 'error'); ui.app.sfx('error'); return; }
        ui.confirm('นำเข้าเซฟ?', 'เกมปัจจุบันจะถูกแทนที่ด้วยข้อมูลจากรหัสนี้', 'นำเข้า', () => {
          if (ui.app.importCode(v)) { ui.app.sfx('confirm'); ui.closeSheet(); } else ui.app.sfx('error');
        });
      },
    }, icon('load', 18), 'นำเข้า')));
}

export function howtoPanel(): Panel {
  const step = (n: number, title: string, text: string) => h('div', { class: 'howstep' }, h('span', { class: 'hn' }, String(n)), h('div', null, h('b', null, title), h('p', null, text)));
  return {
    key: 'howto',
    title: () => 'วิธีเล่น',
    render(body) {
      body.append(
        section('วงจรของจอมมาร',
          step(1, 'สะสมทรัพยากร', 'ทอง มานา ผลึก และวิญญาณ ได้จากรางวัล Wave ห้องผลิต และการสังหารนักผจญภัย'),
          step(2, 'ขุดและก่อสร้าง', 'ขุดหิน สร้างห้อง ทางเดิน และประตู เส้นทางจากทางเข้าไปยังแกนต้องเปิดอยู่เสมอ'),
          step(3, 'อัญเชิญและพัฒนา', 'อัญเชิญมอนสเตอร์ 18 ชนิดจาก 6 เผ่า เพิ่มเลเวล อัปเกรด วิวัฒนาการ และแต่งตั้งบอส'),
          step(4, 'วางกำลังและกับดัก', 'ประจำการมอนสเตอร์ตามเส้นทาง วางกับดักให้เกิดคอมโบธาตุ'),
          step(5, 'เริ่ม Wave', 'ไม่มีเวลาจำกัดระหว่างเตรียมตัว เมื่อพร้อมกดเริ่ม Wave แล้วชมการต่อสู้แบบเรียลไทม์'),
          step(6, 'วิจัยและอัปเกรดแกน', 'ใช้รางวัลวิจัยเทคโนโลยี 6 สาย และอัปเกรดแกนดันเจี้ยน 6 ระดับ เพื่อรับมือศัตรูที่แข็งแกร่งขึ้น')),
        section('การควบคุม',
          h('ul', { class: 'howlist' },
            h('li', null, h('b', null, 'ลาก 1 นิ้ว'), ' — เลื่อนกล้อง'),
            h('li', null, h('b', null, 'บีบ 2 นิ้ว'), ' — ซูมเข้า/ออก'),
            h('li', null, h('b', null, 'บิด 2 นิ้ว'), ' — หมุนกล้อง (หรือปุ่มหมุนมุมซ้ายล่าง)'),
            h('li', null, h('b', null, 'แตะ'), ' — เลือกห้อง มอนสเตอร์ กับดัก หรือวางสิ่งก่อสร้าง'),
            h('li', null, h('b', null, 'โหมดแปรงขุด'), ' — ลาก 1 นิ้วเพื่อขุดต่อเนื่อง ใช้ 2 นิ้วเลื่อนกล้อง'))),
        section('การต่อสู้',
          h('ul', { class: 'howlist' },
            h('li', null, 'ทุก 5 Wave เป็น Wave ยอดฝีมือ ทุก 10 Wave คือ Hero Party'),
            h('li', null, 'สถานะ: เผาไหม้ พิษ แช่แข็ง ช้าลง มึนงง คำสาป เกราะแตก ใบ้'),
            h('li', null, 'คอมโบ: SHATTER (น้ำแข็ง + กายภาพ), COMBUSTION (ไฟ + พิษ), CONDUCTION (สายฟ้า + ช้า/แข็ง)'),
            h('li', null, 'แกนถูกทำลาย = พ่ายแพ้ แต่ยังได้ผลผลิตครึ่งหนึ่ง และศัตรูจะอ่อนแอลงเมื่อสู้ซ้ำ'),
            h('li', null, 'ระหว่างต่อสู้ปรับความเร็ว x1/x2 หรือหยุดชั่วคราวได้'))));
    },
  };
}
