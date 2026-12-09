// Resource Dashboard and Dungeon Core Upgrade sheets.
import { CORE_LEVELS, RARITY, ROOMS } from '../../game/data';
import { waveReward } from '../../game/raid';
import type { ResKey, RoomType } from '../../game/types';
import { waveKind } from '../../game/waves';
import { bar, costEl, fmt, fmtK, gainEl, h, KIND_TH, RES_KEYS, RES_NAME, section, statRow } from '../dom';
import { icon } from '../icons';
import type { Panel } from '../sheet';

const TIPS: Record<ResKey, string> = {
  gold: 'รางวัล Wave, ทรัพย์สินที่นักผจญภัยทำตก, Treasury และแกน ใช้ขุด สร้าง วางกับดัก อัปเกรด',
  mana: 'รางวัล Wave, Mana Chamber และแกน ใช้อัญเชิญและฝึกมอนสเตอร์',
  crystal: 'รางวัล Wave, Crystal Mine และแกน ใช้วิจัย อัปเกรดสกิล วิวัฒนาการ และอัปเกรดแกน',
  soul: 'ได้จากการสังหารนักผจญภัยยอดฝีมือและ Hero Party (ทุก 5 และ 10 Wave) ใช้วิวัฒนาการ อัญเชิญระดับตำนาน และอัปเกรดแกน',
};

const ECON: RoomType[] = ['treasury', 'manachamber', 'crystalmine'];

export function dashboardPanel(): Panel {
  return {
    key: 'dashboard',
    title: () => 'ทรัพยากร',
    sub: () => 'Resource Dashboard',
    render(body, ui) {
      const g = ui.app.game;
      const s = g.s;
      const caps = g.caps();
      const inc = g.income();

      const resList = h('div', { class: 'resgrid' });
      for (const k of RES_KEYS) {
        const cap = k === 'gold' ? caps.gold : k === 'mana' ? caps.mana : 0;
        resList.appendChild(h('div', { class: `rescard res-${k}` },
          h('div', { class: 'rc-top' }, icon(k, 22), h('b', null, RES_NAME[k]), h('span', { class: 'rc-v' }, fmt(s.res[k]), cap ? h('small', null, `/${fmtK(cap)}`) : null)),
          cap ? bar(s.res[k] / cap, 'res ' + k) : null,
          h('div', { class: 'rc-inc' }, `+${fmt(inc.total[k])} ต่อ Wave`),
          h('p', { class: 'muted small' }, TIPS[k])));
      }

      const row = (label: string, r: Partial<Record<ResKey, number>>, cls = '') => h('tr', { class: cls }, h('td', null, label),
        ...(['gold', 'mana', 'crystal'] as ResKey[]).map((k) => h('td', null, r[k] ? fmt(r[k]!) : '—')));
      const bonus = {
        gold: inc.total.gold - inc.core.gold - inc.rooms.gold,
        mana: inc.total.mana - inc.core.mana - inc.rooms.mana,
        crystal: inc.total.crystal - inc.core.crystal - inc.rooms.crystal,
      };
      const table = h('table', { class: 'inc' },
        h('thead', null, h('tr', null, h('th', null, 'แหล่ง'), h('th', null, icon('gold', 16)), h('th', null, icon('mana', 16)), h('th', null, icon('crystal', 16)))),
        h('tbody', null,
          row(`แกน Lv.${s.coreLevel}`, inc.core),
          row('ห้องผลิต', inc.rooms),
          bonus.gold || bonus.mana || bonus.crystal ? row('โบนัสวิจัย', bonus) : null,
          row('รวมต่อ Wave', inc.total, 'total')));

      const rooms = s.rooms.filter((r) => ECON.includes(r.type));
      const roomList = h('div', { class: 'list' });
      if (!rooms.length) roomList.appendChild(h('p', { class: 'muted' }, 'ยังไม่มีห้องผลิต สร้าง Treasury / Mana Chamber / Crystal Mine จากเมนูก่อสร้าง'));
      for (const r of rooms) {
        roomList.appendChild(h('button', {
          class: 'litem', onclick: () => { ui.app.sfx('click'); ui.app.select({ kind: 'room', id: r.id }); ui.app.focusSelection(); },
        }, h('span', { class: 'dot', style: `background:${ROOMS[r.type].color}` }), h('b', null, `${ROOMS[r.type].name} Lv.${r.level}`),
        h('span', { class: 'muted small' }, ROOMS[r.type].effect(r.level))));
      }

      const wk = waveKind(s.wave);
      const wr = waveReward(s.wave, wk);
      body.append(
        resList,
        section('รายได้ต่อ Wave', table, h('p', { class: 'muted small' }, 'ได้รับเมื่อชนะ Wave (แพ้ได้ครึ่งหนึ่ง) • ทองและมานาเกินความจุจะสูญเปล่า')),
        section('ห้องเศรษฐกิจ', roomList),
        section(`รางวัล Wave ${s.wave} (${KIND_TH[wk]})`, gainEl(wr), h('p', { class: 'muted small' }, 'บวกทรัพย์สินที่นักผจญภัยทำตกเมื่อถูกสังหาร')),
        section('สถิติ',
          statRow('ชนะ / แพ้', `${s.stats.wins} / ${s.stats.losses}`),
          statRow('สังหารนักผจญภัย', fmt(s.stats.kills)),
          statRow('ปราบวีรชน', fmt(s.stats.heroesSlain)),
          statRow('Wave สูงสุด', String(s.bestWave)),
          statRow('อัญเชิญแล้ว', fmt(s.stats.monstersSummoned))));
    },
  };
}

const RARITY_TH = (r: keyof typeof RARITY) => `${RARITY[r].name}`;

export function corePanel(sel: boolean): Panel {
  return {
    key: 'core',
    sel,
    title: () => 'Dungeon Core',
    sub: () => 'อัปเกรดแกน',
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const s = g.s;
      const L = CORE_LEVELS[s.coreLevel - 1];
      const N = CORE_LEVELS[s.coreLevel] ?? null;
      const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
      const area = (b: [number, number]) => `${b[0] * 2 + 1}×${b[1] * 2 + 1}`;

      body.append(h('div', { class: 'corehead', style: `--cc:${hex(L.color)}` },
        h('div', { class: 'core-gem' }, icon('core', 40)),
        h('div', null,
          h('div', { class: 'title-font big' }, L.name),
          h('div', { class: 'muted' }, `ระดับ ${L.level} • ${L.thai}`),
          h('div', { class: 'small' }, `พลังชีวิตแกน ${fmt(g.coreMaxHp())}`))));

      const cmp = (label: string, a: string, b: string | null) => h('div', { class: 'srow cmp' },
        h('span', { class: 'k' }, label), h('span', { class: 'v' }, a, b && b !== a ? h('span', { class: 'up' }, ' → ', b) : null));
      const capsNow = { deploy: g.deployCap(), traps: g.trapCap() };
      body.append(section('ความสามารถ',
        cmp('พลังชีวิตแกน', fmt(L.hp), N ? fmt(N.hp) : null),
        cmp('พื้นที่ก่อสร้าง', area(L.bounds), N ? area(N.bounds) : null),
        cmp('ประจำการพื้นฐาน', String(L.deploy), N ? String(N.deploy) : null),
        cmp('ช่องกับดักพื้นฐาน', String(L.traps), N ? String(N.traps) : null),
        cmp('ความหายากสูงสุด', RARITY_TH(L.maxRarity), N ? RARITY_TH(N.maxRarity) : null),
        cmp('เลเวลห้องสูงสุด', String(L.roomMaxLevel), N ? String(N.roomMaxLevel) : null),
        h('p', { class: 'muted small' }, `ปัจจุบัน: ประจำการ ${capsNow.deploy} ตัว • กับดัก ${capsNow.traps} ช่อง (รวมโบนัสห้องและวิจัย)`)));

      if (N) {
        const cost = g.coreUpgradeCost()!;
        const caps = g.caps();
        const capBad = (cost.gold ?? 0) > caps.gold;
        body.append(section(`ระดับถัดไป: ${N.name}`,
          h('div', { class: 'muted' }, N.thai),
          h('ul', { class: 'unlocks' }, ...N.unlockText.map((t) => h('li', null, t))),
          h('div', { class: 'row' }, h('span', null, 'ค่าใช้จ่าย'), costEl(g, cost, { big: true })),
          capBad ? h('p', { class: 'warn' }, `ต้องมีความจุทองอย่างน้อย ${fmt(cost.gold ?? 0)} (ตอนนี้ ${fmt(caps.gold)}) — สร้างหรืออัปเกรด Treasury`) : null));
      } else body.append(section('ระดับสูงสุด', h('p', null, 'แกนดันเจี้ยนอยู่ในระดับสูงสุด — อาณาจักรยมโลกเป็นของท่านแล้ว')));

      const road = h('div', { class: 'roadmap' });
      for (const c of CORE_LEVELS) {
        road.appendChild(h('div', { class: 'rstep' + (c.level === s.coreLevel ? ' cur' : c.level < s.coreLevel ? ' done' : ''), style: `--cc:${hex(c.color)}` },
          h('span', { class: 'rn' }, String(c.level)), h('span', null, c.name)));
      }
      body.append(section('เส้นทางสู่ยมโลก', road));
    },
    foot(foot, ui) {
      const app = ui.app;
      const g = app.game;
      const cost = g.coreUpgradeCost();
      if (!cost) { foot.append(h('div', { class: 'muted center' }, 'สูงสุด')); return; }
      const can = g.canAfford(cost) && (cost.gold ?? 0) <= g.caps().gold;
      foot.append(h('button', {
        class: 'btn primary big wide' + (can ? ' glow' : ''), onclick: () => {
          const r = g.upgradeCore();
          if (ui.act(r, 'coreUpgrade')) {
            const L = CORE_LEVELS[g.s.coreLevel - 1];
            ui.announce(L.name, `แกนดันเจี้ยนระดับ ${L.level} • ${L.thai}`, 'hero');
          }
        },
      }, icon('upgrade', 20), 'อัปเกรดแกน', costEl(g, cost)));
    },
  };
}
