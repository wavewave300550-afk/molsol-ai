// Monster Collection, Summoning, Monster Details and Monster Upgrade sheets.
import { CORE_LEVELS, RACE, RACE_ORDER, RARITY, SPECIES, SPECIES_LIST } from '../../game/data';
import type { MonsterInst, Race, SpeciesId } from '../../game/types';
import { bar, costEl, fmt, h, portrait, ROLE_TH, section, speciesColor, statRow } from '../dom';
import { icon } from '../icons';
import type { Panel } from '../sheet';
import type { UI } from '../ui';

let raceFilter: Race | 'all' = 'all';
let sortBy: 'power' | 'level' | 'rarity' = 'power';

export function monsterName(m: MonsterInst): string {
  const d = SPECIES[m.species];
  return m.tier > 0 ? d.evoNames[m.tier - 1] : d.name;
}

function stars(tier: number): HTMLElement {
  const el = h('span', { class: 'stars' });
  for (let i = 0; i < 2; i++) el.appendChild(h('span', { class: i < tier ? 'on' : '' }, icon('star', 12)));
  return el;
}

function rarityChip(sp: SpeciesId): HTMLElement {
  const r = RARITY[SPECIES[sp].rarity];
  return h('span', { class: 'rchip', style: `--rc:${r.color}` }, r.name);
}

function raceChip(race: Race): HTMLElement {
  return h('span', { class: 'racechip', style: `--rc:${RACE[race].color}` }, RACE[race].name);
}

function mPortrait(ui: UI, m: MonsterInst, size: number): HTMLElement {
  const d = SPECIES[m.species];
  return portrait(() => ui.app.portrait(m.species, m.tier), { size, color: speciesColor(m.species), label: d.name, cls: 'r-' + d.rarity });
}

// ---------------------------------------------------------------- collection

export function collectionPanel(): Panel {
  return {
    key: 'collection',
    title: () => 'มอนสเตอร์',
    sub: (ui) => `${ui.app.game.s.monsters.length}/${ui.app.game.rosterCap()} ตัว`,
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const filters = h('div', { class: 'chips scrollx' },
        h('button', { class: 'fchip' + (raceFilter === 'all' ? ' on' : ''), onclick: () => { raceFilter = 'all'; app.sfx('tab'); ui.sheet.refresh(); } }, 'ทั้งหมด'),
        ...RACE_ORDER.map((r) => h('button', {
          class: 'fchip' + (raceFilter === r ? ' on' : ''), style: `--rc:${RACE[r].color}`,
          onclick: () => { raceFilter = r; app.sfx('tab'); ui.sheet.refresh(); },
        }, RACE[r].thai)));
      const sorts = h('div', { class: 'chips' }, h('span', { class: 'muted small' }, 'เรียง:'),
        ...(['power', 'level', 'rarity'] as const).map((k) => h('button', {
          class: 'fchip sm' + (sortBy === k ? ' on' : ''), onclick: () => { sortBy = k; app.sfx('tab'); ui.sheet.refresh(); },
        }, k === 'power' ? 'พลัง' : k === 'level' ? 'เลเวล' : 'ความหายาก')));
      body.append(h('div', { class: 'row stats' },
        h('span', { class: 'pillstat' }, icon('monster', 16), `ประจำการ ${g.deployed().length}/${g.deployCap()}`),
        h('button', { class: 'btn small', onclick: () => { app.sfx('click'); ui.open(summonPanel(), true); } }, icon('summon', 16), 'อัญเชิญ')),
      filters, sorts);

      let list = g.s.monsters.filter((m) => raceFilter === 'all' || SPECIES[m.species].race === raceFilter);
      const pw = new Map(list.map((m) => [m.id, g.power(m)]));
      list = list.sort((a, b) => sortBy === 'power' ? pw.get(b.id)! - pw.get(a.id)!
        : sortBy === 'level' ? b.level - a.level || pw.get(b.id)! - pw.get(a.id)!
          : RARITY[SPECIES[b.species].rarity].order - RARITY[SPECIES[a.species].rarity].order || pw.get(b.id)! - pw.get(a.id)!);
      if (!list.length) {
        body.append(h('p', { class: 'muted center pad' }, g.s.monsters.length ? 'ไม่มีมอนสเตอร์เผ่านี้' : 'ยังไม่มีมอนสเตอร์ — สร้าง Summoning Chamber แล้วอัญเชิญ'));
        return;
      }
      const grid = h('div', { class: 'mgrid' });
      for (const m of list) {
        const d = SPECIES[m.species];
        grid.appendChild(h('button', {
          class: 'mcard', style: `--rc:${RARITY[d.rarity].color};--race:${RACE[d.race].color}`,
          onclick: () => { app.sfx('click'); ui.open(monsterPanel(m.id, false), true); },
        },
        mPortrait(ui, m, 56),
        m.boss !== null ? h('span', { class: 'mbadge boss' }, icon('crown', 12)) : m.post ? h('span', { class: 'mbadge dep' }, icon('shield', 12)) : null,
        h('span', { class: 'mlv' }, `Lv.${m.level}`),
        h('b', { class: 'mname' }, monsterName(m)),
        h('span', { class: 'mmeta' }, stars(m.tier), h('small', null, fmt(pw.get(m.id)!)))));
      }
      body.append(grid);
    },
  };
}

// ---------------------------------------------------------------- summoning

let lastSummoned: number | null = null;

export function summonPanel(): Panel {
  return {
    key: 'summon',
    title: () => 'อัญเชิญ',
    sub: () => 'Summoning',
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const sl = g.roomLevel('summoning');
      const maxR = CORE_LEVELS[g.s.coreLevel - 1].maxRarity;
      body.append(h('div', { class: 'row stats' },
        h('span', { class: 'pillstat' }, icon('pentagram', 16), sl ? `Summoning Chamber Lv.${sl} • เริ่มที่ Lv.${1 + 2 * (sl - 1)}` : 'ยังไม่มี Summoning Chamber'),
        h('span', { class: 'pillstat' }, icon('monster', 16), `กองทัพ ${g.s.monsters.length}/${g.rosterCap()}`),
        h('span', { class: 'pillstat', style: `color:${RARITY[maxR].color}` }, icon('star', 14), `สูงสุด ${RARITY[maxR].name}`)));
      if (!sl) body.append(h('p', { class: 'warn' }, 'ต้องสร้าง Summoning Chamber ก่อน (เมนูก่อสร้าง > ห้องมอนสเตอร์)'));
      for (const race of RACE_ORDER) {
        const list = h('div', { class: 'slist' });
        for (const sp of SPECIES_LIST.filter((s) => SPECIES[s].race === race)) {
          const d = SPECIES[sp];
          const chk = g.checkSummon(sp);
          const cost = g.summonCost(sp);
          const rarityLocked = RARITY[d.rarity].order > RARITY[maxR].order;
          const owned = g.s.monsters.filter((m) => m.species === sp).length;
          list.appendChild(h('div', { class: 'scard' + (rarityLocked ? ' locked' : ''), style: `--rc:${RARITY[d.rarity].color}` },
            portrait(() => app.portrait(sp, 0), { size: 56, color: RACE[race].color, label: d.name, cls: 'r-' + d.rarity }),
            h('div', { class: 'sinfo' },
              h('div', { class: 'sname' }, h('b', null, d.name), rarityChip(sp), owned ? h('span', { class: 'muted small' }, `มี ${owned}`) : null),
              h('div', { class: 'muted small' }, `${ROLE_TH[d.role]}${d.flying ? ' • บิน' : ''} • ${d.skill.name}`),
              h('div', { class: 'small tip' }, d.tip),
              h('div', { class: 'row' }, costEl(g, cost),
                rarityLocked ? h('span', { class: 'lockt' }, icon('lock', 14), 'อัปเกรดแกน') : null)),
            h('button', {
              class: 'btn' + (chk.ok ? ' primary' : ''), disabled: !chk.ok && rarityLocked,
              onclick: () => {
                const r = g.summon(sp);
                if (!r.ok) { ui.act(r); return; }
                app.sfx('summon');
                lastSummoned = r.monster!.id;
                reveal(ui, r.monster!);
              },
            }, icon('summon', 18), 'อัญเชิญ')));
        }
        body.append(section(`${RACE[race].thai} • ${RACE[race].name}`, h('p', { class: 'muted small' }, RACE[race].desc), list));
      }
    },
  };
}

function reveal(ui: UI, m: MonsterInst): void {
  const app = ui.app;
  const d = SPECIES[m.species];
  const close = ui.modal(h('div', { class: 'reveal', style: `--rc:${RARITY[d.rarity].color}` },
    h('div', { class: 'rv-rays' }),
    h('div', { class: 'rv-card' },
      mPortrait(ui, m, 120),
      h('div', { class: 'rv-name title-font' }, d.name),
      h('div', { class: 'row center' }, rarityChip(m.species), raceChip(d.race)),
      h('p', { class: 'muted small' }, d.lore)),
    h('div', { class: 'row center' },
      h('button', { class: 'btn', onclick: () => { app.sfx('click'); close(); ui.open(monsterPanel(m.id, false), true); } }, icon('info', 18), 'รายละเอียด'),
      h('button', { class: 'btn primary', onclick: () => { app.sfx('click'); close(); } }, icon('check', 18), 'ตกลง'),
      h('button', { class: 'btn', onclick: () => { close(); ui.closeSheet(); app.setTool({ kind: 'deploy', monster: m.id }); } }, icon('shield', 18), 'ประจำการ'))), 'reveal-wrap');
  void lastSummoned;
}

// ---------------------------------------------------------------- details

export function monsterPanel(id: number, sel: boolean): Panel {
  return {
    key: 'monster:' + id,
    sel,
    title: (ui) => { const m = ui.app.game.monster(id); return m ? monsterName(m) : 'มอนสเตอร์'; },
    sub: (ui) => { const m = ui.app.game.monster(id); return m ? `Lv.${m.level}` : ''; },
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const m = g.monster(id);
      if (!m) { body.append(h('p', { class: 'muted' }, 'ไม่พบมอนสเตอร์ตัวนี้แล้ว')); return; }
      const d = SPECIES[m.species];
      const st = g.monsterStats(m);
      const cap = g.levelCap(m.species);
      const need = g.xpNeed(m.level);
      const bossRoom = m.boss !== null ? g.s.rooms.find((r) => r.id === m.boss) : null;

      body.append(h('div', { class: 'mhead', style: `--rc:${RARITY[d.rarity].color}` },
        mPortrait(ui, m, 92),
        h('div', { class: 'mh-info' },
          h('div', { class: 'title-font big' }, monsterName(m)),
          m.tier > 0 ? h('div', { class: 'muted small' }, d.name) : null,
          h('div', { class: 'row wrap' }, raceChip(d.race), rarityChip(m.species), h('span', { class: 'rolechip' }, ROLE_TH[d.role]), stars(m.tier)),
          h('div', { class: 'small' }, m.boss !== null ? h('span', { class: 'bosschip' }, icon('crown', 12), 'บอสประจำห้อง') : m.post ? h('span', { class: 'depchip' }, icon('shield', 12), 'ประจำการอยู่') : h('span', { class: 'muted' }, 'สำรอง'),
            ` • พลัง ${fmt(g.power(m))} • สังหาร ${m.kills}`))));

      body.append(h('div', { class: 'xpwrap' },
        h('div', { class: 'row between' }, h('b', null, `Lv.${m.level}`), h('span', { class: 'muted small' }, m.level >= cap ? `สูงสุด Lv.${cap}` : `EXP ${Math.floor(m.xp)}/${need} • เพดาน Lv.${cap}`)),
        bar(m.level >= cap ? 1 : m.xp / need, 'xp')));

      // actions
      const acts = h('div', { class: 'row wrap acts' });
      if (m.boss === null) acts.append(h('button', { class: 'btn', onclick: () => { app.sfx('tab'); ui.closeSheet(); app.setTool({ kind: 'deploy', monster: m.id }); } }, icon('shield', 18), m.post ? 'ย้าย' : 'ประจำการ'));
      if (m.post) {
        acts.append(h('button', { class: 'btn', onclick: () => { app.sfx('tab'); app.select({ kind: 'monster', id: m.id }); app.focusSelection(); } }, icon('eye', 18), 'ดู'));
        acts.append(h('button', { class: 'btn', onclick: () => ui.act(g.recall(m.id), 'close') }, icon('back', 18), 'เรียกกลับ'));
      }
      const hasBossRoom = g.s.rooms.some((r) => r.type === 'boss');
      if (g.canBeBoss(m) && hasBossRoom && m.boss === null) acts.append(h('button', { class: 'btn', onclick: () => { app.sfx('tab'); ui.closeSheet(); app.setTool({ kind: 'boss', monster: m.id }); } }, icon('crown', 18), 'ตั้งเป็นบอส'));
      acts.append(h('button', {
        class: 'btn danger', onclick: () => {
          const refund = Math.round((g.summonCost(m.species).mana ?? 0) * 0.3);
          ui.confirm(`ปล่อย ${monsterName(m)}?`, `มอนสเตอร์จะหายไปถาวร ได้คืน ${fmt(refund)} มานา`, 'ปล่อย', () => {
            if (ui.act(g.release(m.id), 'demolish')) { if (ui.sheet.stack.length > 1) ui.sheet.back(); else ui.closeSheet(); }
          }, true);
        },
      }, icon('trash', 18), 'ปล่อย'));
      body.append(acts);

      const sg = h('div', { class: 'statgrid' },
        statRow('พลังชีวิต', fmt(st.hp)), statRow('มานา (สกิล)', fmt(st.mana)),
        statRow('โจมตีกายภาพ', fmt(st.patk)), statRow('โจมตีเวท', fmt(st.matk)),
        statRow('ป้องกันกายภาพ', fmt(st.pdef)), statRow('ต้านเวท', fmt(st.mres)),
        statRow('ความเร็วโจมตี', `${st.aspd}/วิ`), statRow('ความเร็วเดิน', String(st.move)),
        statRow('ระยะโจมตี', `${st.range} ช่อง`), statRow('คริติคอล', `${Math.round(st.crit * 100)}%`));
      if (st.ccRes) sg.append(statRow('ต้านสถานะ', `${Math.round(st.ccRes * 100)}%`));
      body.append(section('ค่าสถานะ', sg, bossRoom ? h('p', { class: 'muted small' }, `รวมโบนัสบอสจาก Boss Chamber Lv.${bossRoom.level}`) : null));

      body.append(section('ทักษะ',
        h('div', { class: 'skill' }, h('div', { class: 'row between' }, h('b', null, d.skill.name), h('span', { class: 'lvb' }, `Lv.${m.skillLv}/5`)), h('p', null, d.skill.desc)),
        h('div', { class: 'skill passive' }, h('div', { class: 'row between' }, h('b', null, d.passive.name), h('span', { class: 'muted small' }, 'ติดตัว')), h('p', null, d.passive.desc)),
        h('div', { class: 'skill evo' + (m.tier ? '' : ' locked') }, h('div', { class: 'row between' }, h('b', null, d.evoPerk.name), h('span', { class: 'muted small' }, m.tier ? 'วิวัฒนาการแล้ว' : 'ปลดล็อกเมื่อวิวัฒนาการ')), h('p', null, d.evoPerk.desc))));
      body.append(section('คำแนะนำ', h('p', null, d.tip)), section('ตำนาน', h('p', { class: 'lore' }, d.lore)));
    },
    foot(foot, ui) {
      const m = ui.app.game.monster(id);
      if (!m) return;
      foot.append(h('button', { class: 'btn primary big wide', onclick: () => { ui.app.sfx('click'); ui.open(upgradePanel(id, sel), true); } }, icon('upgrade', 20), 'อัปเกรด / วิวัฒนาการ'));
    },
  };
}

// ---------------------------------------------------------------- upgrade

const TRACKS: { k: 'vit' | 'pow' | 'grd'; name: string; eff: string; ic: string }[] = [
  { k: 'vit', name: 'พลังชีวิต (VIT)', eff: '+10% HP ต่อขั้น', ic: 'heart' },
  { k: 'pow', name: 'พลังโจมตี (POW)', eff: '+10% โจมตี ต่อขั้น', ic: 'sword' },
  { k: 'grd', name: 'การป้องกัน (GRD)', eff: '+12% ป้องกัน ต่อขั้น', ic: 'shield' },
];

export function upgradePanel(id: number, sel: boolean): Panel {
  return {
    key: 'upgrade:' + id,
    sel,
    title: () => 'อัปเกรด',
    sub: (ui) => { const m = ui.app.game.monster(id); return m ? `${monsterName(m)} Lv.${m.level}` : ''; },
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const m = g.monster(id);
      if (!m) { body.append(h('p', { class: 'muted' }, 'ไม่พบมอนสเตอร์ตัวนี้แล้ว')); return; }
      const d = SPECIES[m.species];
      const cap = g.levelCap(m.species);
      const tl = g.roomLevel('training');

      // level
      const lvBox = h('div', { class: 'upbox' },
        h('div', { class: 'upt' }, icon('upgrade', 20), h('b', null, 'เพิ่มเลเวล'), h('span', { class: 'lvb' }, `Lv.${m.level}/${cap}`)),
        h('p', { class: 'muted small' }, tl ? `Training Chamber Lv.${tl} • ได้ EXP จากการต่อสู้ด้วย` : 'สร้าง Training Chamber เพื่อเลเวลเกิน 8 • ได้ EXP จากการต่อสู้ด้วย'));
      if (m.level < cap) lvBox.append(h('button', { class: 'btn primary', onclick: () => ui.act(g.levelUp(m.id), 'levelUp') }, `Lv.${m.level + 1}`, costEl(g, g.levelUpCost(m))));
      else lvBox.append(h('div', { class: 'muted small' }, m.level >= 60 ? 'เลเวลสูงสุด' : `ถึงเพดาน (${tl ? 'อัปเกรด Training Chamber' : 'ต้องมี Training Chamber'} หรือความหายาก)`));
      body.append(section('เลเวล', lvBox));

      // stats
      const sbox = h('div', { class: 'tracks' });
      for (const t of TRACKS) {
        const r = m.ranks[t.k];
        const pips = h('span', { class: 'pips' });
        for (let i = 0; i < 5; i++) pips.append(h('i', { class: i < r ? 'on' : '' }));
        sbox.append(h('div', { class: 'track' },
          h('div', { class: 'tr-l' }, icon(t.ic, 18), h('div', null, h('b', null, t.name), h('small', { class: 'muted' }, t.eff)), pips),
          r < 5 ? h('button', { class: 'btn', onclick: () => ui.act(g.statUpgrade(m.id, t.k), 'upgrade') }, icon('plus', 16), costEl(g, g.statUpgradeCost(m, t.k)))
            : h('span', { class: 'muted small' }, 'สูงสุด')));
      }
      body.append(section('อัปเกรดค่าสถานะ', sbox));

      // skill
      const req = g.skillReqLevel(m);
      const skBox = h('div', { class: 'upbox' },
        h('div', { class: 'upt' }, icon('bolt', 20), h('b', null, d.skill.name), h('span', { class: 'lvb' }, `Lv.${m.skillLv}/5`)),
        h('p', { class: 'muted small' }, 'พลังสกิล +20% ต่อเลเวล'));
      if (m.skillLv < 5) {
        skBox.append(m.level < req
          ? h('div', { class: 'lockt' }, icon('lock', 14), `ต้องการ Lv.${req}`)
          : h('button', { class: 'btn primary', onclick: () => ui.act(g.skillUpgrade(m.id), 'upgrade') }, `สกิล Lv.${m.skillLv + 1}`, costEl(g, g.skillUpgradeCost(m))));
      } else skBox.append(h('div', { class: 'muted small' }, 'สกิลเลเวลสูงสุด'));
      body.append(section('อัปเกรดสกิล', skBox));

      // evolution
      const ev = g.evolveReq(m);
      const evBox = h('div', { class: 'upbox evo' });
      if (!ev) evBox.append(h('div', { class: 'upt' }, icon('dna', 20), h('b', null, d.evoNames[1]), stars(2)), h('p', null, 'ร่างสุดท้ายแล้ว'));
      else {
        const ch = g.roomLevel('evolution');
        const nextName = d.evoNames[m.tier];
        evBox.append(
          h('div', { class: 'upt' }, icon('dna', 20), h('b', null, `${monsterName(m)} → ${nextName}`), stars(m.tier + 1)),
          h('p', { class: 'small' }, `ทุกค่าสถานะ x${m.tier === 0 ? '1.3' : '1.7'} (เทียบร่างแรก) • ขนาดใหญ่ขึ้น`, m.tier === 0 ? h('span', null, ` • ปลดล็อก ${d.evoPerk.name}`) : null),
          h('div', { class: 'reqs' },
            h('span', { class: m.level >= ev.level ? 'ok' : 'no' }, `Lv.${ev.level}`),
            h('span', { class: ch >= ev.chamber ? 'ok' : 'no' }, `Evolution Chamber Lv.${ev.chamber}`)),
          h('button', { class: 'btn primary', onclick: () => {
            if (ui.act(g.evolve(m.id), 'evolve')) ui.announce(d.evoNames[m.tier - 1], 'วิวัฒนาการสำเร็จ!', 'info');
          } }, icon('dna', 18), 'วิวัฒนาการ', costEl(g, ev.cost)));
      }
      body.append(section('วิวัฒนาการ', evBox));

      // boss
      const bossRooms = g.s.rooms.filter((r) => r.type === 'boss');
      const bBox = h('div', { class: 'upbox' },
        h('div', { class: 'upt' }, icon('crown', 20), h('b', null, 'แต่งตั้งบอส'), m.boss !== null ? h('span', { class: 'bosschip' }, 'บอสอยู่แล้ว') : null),
        h('p', { class: 'muted small' }, 'บอสได้รับ HP +60%, โจมตี +30%, ต้านทานสถานะ 50% และไม่นับรวมช่องประจำการ'));
      if (m.boss !== null) bBox.append(h('button', { class: 'btn', onclick: () => ui.act(g.recall(m.id), 'close') }, icon('back', 16), 'ปลดจากบอส'));
      else if (!g.canBeBoss(m)) bBox.append(h('div', { class: 'lockt' }, icon('lock', 14), 'ต้องการ Lv.10'));
      else if (!bossRooms.length) bBox.append(h('div', { class: 'lockt' }, icon('lock', 14), 'สร้าง Boss Chamber (แกน Lv.3)'));
      else bBox.append(h('button', { class: 'btn primary', onclick: () => { app.sfx('tab'); ui.closeSheet(); app.setTool({ kind: 'boss', monster: m.id }); } }, icon('crown', 16), 'เลือกห้องบอส'));
      body.append(section('บอส', bBox));
    },
  };
}
