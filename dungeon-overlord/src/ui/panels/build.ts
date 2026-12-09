// Construction menu, room / door / trap context sheets and the trap menu.
import { BUILD_ROOMS, ROOM_ICONS, ROOMS, SPECIES, TRAP_LIST, TRAPS } from '../../game/data';
import type { DamageType, RoomType } from '../../game/types';
import { append, costEl, fmt, h, section, statRow } from '../dom';
import { icon } from '../icons';
import type { Panel } from '../sheet';
import type { UI } from '../ui';
import { collectionPanel, summonPanel } from './monsters';
import { researchPanel } from './research';

export const DMG_TH: Record<DamageType, string> = { phys: 'กายภาพ', magic: 'เวท', true: 'แท้' };

const CAT: { id: 'economy' | 'monster' | 'defense'; name: string }[] = [
  { id: 'economy', name: 'ห้องเศรษฐกิจ' },
  { id: 'monster', name: 'ห้องมอนสเตอร์' },
  { id: 'defense', name: 'ห้องป้องกัน' },
];

const hexc = (n: number) => '#' + n.toString(16).padStart(6, '0');

export function constructionPanel(): Panel {
  return {
    key: 'build',
    title: () => 'ก่อสร้าง',
    sub: () => 'Construction',
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const tool = (label: string, ic: string, sub: string, fn: () => void) => h('button', {
        class: 'toolcard', onclick: () => { app.sfx('tab'); ui.closeSheet(); fn(); },
      }, icon(ic, 24), h('b', null, label), h('small', null, sub));
      body.append(h('div', { class: 'toolrow' },
        tool('ขุด', 'dig', `${g.digCost()} ทอง/ช่อง`, () => app.setTool({ kind: 'dig', brush: false })),
        tool('ถม', 'fill', 'ฟรี', () => app.setTool({ kind: 'fill' })),
        tool('ประตู', 'door', `${g.s.doors.length}/${g.doorCap()} • 80 ทอง`, () => app.setTool({ kind: 'door' }))),
      h('p', { class: 'hint' }, icon('path', 16), 'เส้นทางจากทางเข้าไปยังแกนต้องเปิดอยู่เสมอ • ห้องที่ทับหินจะขุดให้อัตโนมัติ'));

      for (const c of CAT) {
        const grid = h('div', { class: 'cards' });
        for (const t of BUILD_ROOMS.filter((r) => ROOMS[r].category === c.id)) grid.appendChild(roomCard(ui, t));
        body.append(section(c.name, grid));
      }
    },
  };
}

function roomCard(ui: UI, t: RoomType): HTMLElement {
  const app = ui.app;
  const g = app.game;
  const d = ROOMS[t];
  const n = g.roomsOf(t).length;
  const max = g.roomMaxCount(t);
  const locked = d.unlock > g.s.coreLevel;
  const full = n >= max;
  const cost = g.roomCost(t);
  return h('button', {
    class: 'card room' + (locked ? ' locked' : '') + (full ? ' full' : ''),
    style: `--ac:${d.color}`,
    onclick: () => {
      if (locked) { app.sfx('error'); ui.toast(`ต้องการ Dungeon Core ระดับ ${d.unlock}`, 'error'); return; }
      if (full) { app.sfx('error'); ui.toast('สร้างห้องประเภทนี้ครบจำนวนแล้ว', 'error'); return; }
      app.sfx('tab');
      ui.closeSheet();
      app.setTool({ kind: 'room', room: t, rot: 0 });
    },
  },
  h('div', { class: 'card-top' }, h('span', { class: 'cicon' }, icon(ROOM_ICONS[t], 22)),
    h('div', { class: 'ct' }, h('b', null, d.name), h('small', null, d.thai)),
    h('span', { class: 'badge' }, `${d.w}×${d.h}`)),
  h('p', { class: 'cdesc' }, d.desc),
  h('p', { class: 'ceff' }, d.effect(1)),
  h('div', { class: 'card-foot' },
    locked ? h('span', { class: 'lockt' }, icon('lock', 14), `แกน Lv.${d.unlock}`) : costEl(g, cost),
    h('span', { class: 'cnt' }, `${n}/${max}`)));
}

export function roomPanel(id: number): Panel {
  return {
    key: 'room:' + id,
    sel: true,
    title: (ui) => {
      const r = ui.app.game.s.rooms.find((q) => q.id === id);
      return r ? ROOMS[r.type].name : 'ห้อง';
    },
    sub: () => 'Room',
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const r = g.s.rooms.find((q) => q.id === id);
      if (!r) { body.append(h('p', { class: 'muted' }, 'ห้องนี้ถูกรื้อแล้ว')); return; }
      const d = ROOMS[r.type];
      const maxLv = g.roomMaxLevel();
      append(body, [h('div', { class: 'roomhead', style: `--ac:${d.color}` },
        h('span', { class: 'cicon big' }, icon(ROOM_ICONS[r.type], 30)),
        h('div', null, h('div', { class: 'title-font big' }, d.name), h('div', { class: 'muted' }, `${d.thai} • Lv.${r.level}/${maxLv} • ${r.w}×${r.h}`))),
      h('p', null, d.desc),
      section('ผลปัจจุบัน', h('p', { class: 'eff' }, d.effect(r.level))),
      r.level < 5 ? section(r.level < maxLv ? `เลเวล ${r.level + 1}` : `เลเวล ${r.level + 1} (ต้องอัปเกรดแกน)`, h('p', { class: 'eff next' }, d.effect(r.level + 1))) : null]);

      // room-specific shortcuts
      const extra: HTMLElement[] = [];
      const go = (label: string, ic: string, fn: () => void) => h('button', { class: 'btn', onclick: () => { app.sfx('click'); fn(); } }, icon(ic, 18), label);
      if (r.type === 'summoning') extra.push(go('อัญเชิญ', 'summon', () => ui.open(summonPanel())));
      if (r.type === 'training' || r.type === 'evolution') extra.push(go('มอนสเตอร์', 'monster', () => ui.open(collectionPanel())));
      if (r.type === 'library') extra.push(go('วิจัย', 'research', () => ui.open(researchPanel())));
      if (r.type === 'workshop' || r.type === 'trapcorridor') extra.push(go('กับดัก', 'trap', () => ui.open(trapMenuPanel())));
      if (r.type === 'guardian') {
        const inRoom = g.s.monsters.filter((m) => m.post && m.post.x >= r.x && m.post.x < r.x + r.w && m.post.y >= r.y && m.post.y < r.y + r.h);
        body.append(section('มอนสเตอร์ในห้อง', inRoom.length
          ? h('div', { class: 'list' }, ...inRoom.map((m) => h('button', { class: 'litem', onclick: () => { app.sfx('click'); app.select({ kind: 'monster', id: m.id }); } }, h('b', null, SPECIES[m.species].name), h('span', { class: 'muted small' }, `Lv.${m.level}`))))
          : h('p', { class: 'muted' }, 'ยังไม่มี — เลือกมอนสเตอร์จากแถบล่างแล้วแตะช่องในห้องนี้')));
      }
      if (r.type === 'boss') {
        const boss = g.s.monsters.find((m) => m.boss === r.id);
        const cands = g.s.monsters.filter((m) => g.canBeBoss(m) && m.boss !== r.id).sort((a, b) => g.power(b) - g.power(a)).slice(0, 6);
        body.append(section('บอสประจำห้อง',
          boss ? h('button', { class: 'litem', onclick: () => { app.sfx('click'); app.select({ kind: 'monster', id: boss.id }); } },
            icon('crown', 18), h('b', null, SPECIES[boss.species].name), h('span', { class: 'muted small' }, `Lv.${boss.level} • พลัง ${fmt(g.power(boss))}`))
            : h('p', { class: 'muted' }, 'ยังไม่มีบอส — มอนสเตอร์ Lv.10 ขึ้นไปเท่านั้น'),
          cands.length ? h('div', { class: 'list' }, ...cands.map((m) => h('button', {
            class: 'litem', onclick: () => { ui.act(g.assignBoss(m.id, r.id), 'coreUpgrade'); },
          }, icon('plus', 16), h('b', null, SPECIES[m.species].name), h('span', { class: 'muted small' }, `Lv.${m.level} • พลัง ${fmt(g.power(m))}`)))) : null));
      }
      if (extra.length) body.append(h('div', { class: 'row wrap' }, ...extra));
      body.append(h('div', { class: 'row end' }, h('button', {
        class: 'btn danger', onclick: () => {
          const refund = Math.round((d.cost.gold ?? 0) * 0.4 * r.level);
          ui.confirm(`รื้อ ${d.name}?`, `ได้คืน ${fmt(refund)} ทอง • ผลของห้องจะหายไป`, 'รื้อห้อง', () => {
            if (ui.act(g.sellRoom(r.id), 'demolish')) ui.closeSheet();
          }, true);
        },
      }, icon('trash', 18), 'รื้อห้อง')));
    },
    foot(foot, ui) {
      const g = ui.app.game;
      const r = g.s.rooms.find((q) => q.id === id);
      if (!r) return;
      const maxLv = g.roomMaxLevel();
      if (r.level >= maxLv) {
        foot.append(h('div', { class: 'muted center' }, r.level >= 5 ? 'เลเวลสูงสุด' : `เลเวลสูงสุดของแกนระดับนี้ (Lv.${maxLv}) — อัปเกรดแกนเพื่อปลดล็อก`));
        return;
      }
      const c = g.roomUpgradeCost(r);
      foot.append(h('button', {
        class: 'btn primary big wide', onclick: () => ui.act(g.upgradeRoom(r.id), 'upgrade'),
      }, icon('upgrade', 20), `อัปเกรดเป็น Lv.${r.level + 1}`, costEl(g, c)));
    },
  };
}

const COMBOS = [
  { name: 'SHATTER', text: 'ศัตรูที่ถูกแช่แข็งรับความเสียหายกายภาพ x1.6 — Frost Rune + Spike / มอนสเตอร์สายกายภาพ', color: '#8fe8ff' },
  { name: 'COMBUSTION', text: 'ติดไฟขณะมีพิษ 2 ชั้นขึ้นไป เกิดระเบิดวงกว้าง — Poison Vent + Flame Trap', color: '#ff8a3a' },
  { name: 'CONDUCTION', text: 'สายฟ้าใส่ศัตรูที่ช้าหรือแข็ง แรงขึ้น x1.5 และกระโดดเพิ่ม — Frost / Gravity + Lightning Tower', color: '#9fb8ff' },
];

export function trapMenuPanel(): Panel {
  return {
    key: 'traps',
    title: () => 'กับดัก',
    sub: () => 'Trap Menu',
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const wl = g.roomLevel('workshop');
      body.append(h('div', { class: 'row stats' },
        h('span', { class: 'pillstat' }, icon('trap', 16), `วางแล้ว ${g.s.traps.length}/${g.trapCap()}`),
        h('span', { class: 'pillstat' }, icon('gear', 16), wl ? `Workshop Lv.${wl} • อัปเกรดได้ถึง Lv.${g.trapMaxLevel()}` : 'สร้าง Workshop เพื่ออัปเกรด')),
      h('p', { class: 'hint' }, icon('info', 16), 'วางบนทางเดิน, Trap Corridor (แรงขึ้น), Guardian Chamber และ Boss Chamber • ระวัง Rogue ปลดกับดัก'));
      const grid = h('div', { class: 'cards' });
      for (const t of TRAP_LIST) {
        const d = TRAPS[t];
        const locked = d.unlock > g.s.coreLevel;
        const placed = g.s.traps.filter((q) => q.type === t).length;
        grid.appendChild(h('button', {
          class: 'card trap' + (locked ? ' locked' : ''), style: `--ac:${hexc(d.color)}`,
          onclick: () => {
            if (locked) { app.sfx('error'); ui.toast(`ต้องการ Dungeon Core ระดับ ${d.unlock}`, 'error'); return; }
            app.sfx('tab');
            ui.closeSheet();
            app.setTool({ kind: 'trap', trap: t });
          },
        },
        h('div', { class: 'card-top' }, h('span', { class: 'cicon' }, icon(t === 'healing' ? 'heart' : t === 'lightning' ? 'bolt' : 'trap', 22)),
          h('div', { class: 'ct' }, h('b', null, d.name), h('small', null, d.thai)), placed ? h('span', { class: 'badge' }, `x${placed}`) : null),
        h('p', { class: 'cdesc' }, d.desc),
        h('div', { class: 'tstats' },
          h('span', null, t === 'healing' ? 'รักษา' : DMG_TH[d.dmgType]),
          h('span', null, `CD ${d.cooldown}s`),
          h('span', null, `รัศมี ${d.radius}`),
          d.power ? h('span', null, `พลัง ${d.power}${t === 'healing' || t === 'curse' || t === 'poison' ? (t === 'poison' ? ' ชั้น' : '%') : ''}`) : null),
        h('div', { class: 'card-foot' }, locked ? h('span', { class: 'lockt' }, icon('lock', 14), `แกน Lv.${d.unlock}`) : costEl(g, g.trapCost(t)))));
      }
      body.append(grid, section('คอมโบธาตุ', ...COMBOS.map((c) => h('div', { class: 'combo', style: `--ac:${c.color}` }, h('b', null, c.name), h('span', null, c.text)))));
    },
  };
}

export function trapPanel(id: number): Panel {
  return {
    key: 'trap:' + id,
    sel: true,
    title: () => 'กับดัก',
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const tr = g.s.traps.find((q) => q.id === id);
      if (!tr) { body.append(h('p', { class: 'muted' }, 'กับดักนี้ถูกขายแล้ว')); return; }
      const d = TRAPS[tr.type];
      const lm = (L: number) => 1 + 0.55 * (L - 1);
      const room = g.s.rooms.find((r) => tr.x >= r.x && tr.x < r.x + r.w && tr.y >= r.y && tr.y < r.y + r.h);
      body.append(h('div', { class: 'roomhead', style: `--ac:${hexc(d.color)}` },
        h('span', { class: 'cicon big' }, icon('trap', 30)),
        h('div', null, h('div', { class: 'title-font big' }, d.name), h('div', { class: 'muted' }, `${d.thai} • Lv.${tr.level}/${g.trapMaxLevel()}`))),
      h('p', null, d.desc),
      section('ค่าสถานะ',
        statRow('ประเภท', tr.type === 'healing' ? 'รักษา' : DMG_TH[d.dmgType]),
        d.power ? statRow('พลัง', tr.type === 'healing' || tr.type === 'gravity' || tr.type === 'curse' ? String(d.power) : `${fmt(d.power * lm(tr.level))}${tr.level < 5 ? ` → ${fmt(d.power * lm(tr.level + 1))}` : ''}`) : null,
        statRow('คูลดาวน์', `${d.cooldown} วินาที`),
        statRow('รัศมี', `${d.radius} ช่อง`),
        statRow('ตำแหน่ง', room?.type === 'trapcorridor' ? 'Trap Corridor (พลัง +, คูลดาวน์ -20%)' : room ? `${room.type === 'boss' ? 'Boss' : 'Guardian'} Chamber` : 'ทางเดิน')),
      h('div', { class: 'row end' }, h('button', {
        class: 'btn danger', onclick: () => {
          const refund = Math.round(d.cost * 0.5 * tr.level);
          ui.confirm(`ขาย ${d.name}?`, `ได้คืน ${fmt(refund)} ทอง`, 'ขาย', () => { if (ui.act(g.sellTrap(tr.id), 'demolish')) ui.closeSheet(); }, true);
        },
      }, icon('trash', 18), 'ขายกับดัก')));
    },
    foot(foot, ui) {
      const g = ui.app.game;
      const tr = g.s.traps.find((q) => q.id === id);
      if (!tr) return;
      if (tr.level >= g.trapMaxLevel()) {
        foot.append(h('div', { class: 'muted center' }, tr.level >= 5 ? 'เลเวลสูงสุด' : g.roomLevel('workshop') ? 'อัปเกรด Workshop เพื่อเพิ่มเลเวลสูงสุด' : 'สร้าง Workshop เพื่ออัปเกรดกับดัก'));
        return;
      }
      foot.append(h('button', { class: 'btn primary big wide', onclick: () => ui.act(g.upgradeTrap(tr.id), 'upgrade') },
        icon('upgrade', 20), `อัปเกรดเป็น Lv.${tr.level + 1}`, costEl(g, g.trapUpgradeCost(tr))));
    },
  };
}

const DOOR_NAMES = ['ประตูไม้', 'ประตูเหล็ก', 'ประตูเหล็กหนาม'];

export function doorPanel(id: number): Panel {
  return {
    key: 'door:' + id,
    sel: true,
    title: () => 'ประตู',
    render(body, ui) {
      const g = ui.app.game;
      const d = g.s.doors.find((q) => q.id === id);
      if (!d) { body.append(h('p', { class: 'muted' }, 'ประตูนี้ถูกรื้อแล้ว')); return; }
      body.append(h('div', { class: 'roomhead', style: '--ac:#c9a36a' },
        h('span', { class: 'cicon big' }, icon('door', 30)),
        h('div', null, h('div', { class: 'title-font big' }, DOOR_NAMES[d.level - 1]), h('div', { class: 'muted' }, `Lv.${d.level}/3`))),
      h('p', null, 'ประตูกั้นเส้นทาง นักผจญภัยต้องทุบให้พังก่อนผ่าน มอนสเตอร์เดินผ่านได้ ซื้อเวลาให้กับดักและมอนสเตอร์'),
      section('ค่าสถานะ',
        statRow('พลังชีวิต', `${fmt(g.doorMaxHp(d.level))}${d.level < 3 ? ` → ${fmt(g.doorMaxHp(d.level + 1))}` : ''}`),
        statRow('ประตูทั้งหมด', `${g.s.doors.length}/${g.doorCap()}`)),
      h('p', { class: 'muted small' }, 'ประตูที่พังจะซ่อมให้ฟรีหลังจบ Wave • พลังชีวิตเพิ่มตาม Wave และระดับแกน'),
      h('div', { class: 'row end' }, h('button', {
        class: 'btn danger', onclick: () => ui.confirm('รื้อประตู?', 'ได้คืน 30 ทอง', 'รื้อ', () => { if (ui.act(g.removeDoor(d.id), 'demolish')) ui.closeSheet(); }, true),
      }, icon('trash', 18), 'รื้อประตู')));
    },
    foot(foot, ui) {
      const g = ui.app.game;
      const d = g.s.doors.find((q) => q.id === id);
      if (!d) return;
      if (d.level >= 3) { foot.append(h('div', { class: 'muted center' }, 'เลเวลสูงสุด')); return; }
      foot.append(h('button', { class: 'btn primary big wide', onclick: () => ui.act(g.upgradeDoor(d.id), 'upgrade') },
        icon('upgrade', 20), DOOR_NAMES[d.level], costEl(g, g.doorUpgradeCost(d.level))));
    },
  };
}

