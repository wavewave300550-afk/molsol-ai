// Victory / Defeat screen.
import type { RaidSummary } from '../app/app';
import { ADV, SPECIES } from '../game/data';
import type { AdvClass, ResKey } from '../game/types';
import { retryBonus } from '../game/waves';
import { fmt, fmtTime, h, KIND_TH, portrait, RES_KEYS, RES_NAME, speciesColor } from './dom';
import { icon } from './icons';
import { monsterName } from './panels/monsters';
import type { UI } from './ui';

function countUp(el: HTMLElement, to: number, prefix = '+', delay = 0): void {
  const t0 = performance.now() + delay;
  el.textContent = prefix + '0';
  const step = (t: number) => {
    const k = Math.max(0, Math.min(1, (t - t0) / 900));
    el.textContent = prefix + fmt(to * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const ADV_TIP: Partial<Record<AdvClass, string>> = {
  priest: 'มี Priest คอยรักษา — ใช้ Death Knight ดึงตัว หรือวางมอนสเตอร์ระยะไกลเล็งแนวหลัง',
  rogue: 'Rogue ปลดกับดัก — วางมอนสเตอร์ใกล้กับดักเพื่อคุ้มกัน หรือวิจัย Concealment Runes',
  paladin: 'Paladin แรงต่ออันเดดและปีศาจ — ผสมมอนสเตอร์เผ่า Construct / Beast / Dragon',
  mage: 'Mage โจมตีวงกว้าง — กระจายตำแหน่งมอนสเตอร์',
  assassin: 'Assassin เล็งแนวหลัง — วางแทงก์ไว้ใกล้มอนสเตอร์ที่บอบบาง',
  knight: 'Knight รับดาเมจแทนเพื่อน — ใช้ Curse Totem หรือ Acid Slime ลดเกราะ',
};

export function showResult(ui: UI, sum: RaidSummary): HTMLElement {
  const app = ui.app;
  const g = app.game;
  const won = sum.won;
  const gained = h('div', { class: 'gains' });
  let i = 0;
  for (const k of RES_KEYS) {
    const v = sum.gained[k] ?? 0;
    if (!v) continue;
    const num = h('b', null, '+0');
    gained.append(h('div', { class: `gain res-${k}` }, icon(k, 26), h('div', null, num, h('small', null, RES_NAME[k]))));
    countUp(num, v, '+', 250 + 120 * i++);
  }
  if (!gained.childNodes.length) gained.append(h('p', { class: 'muted' }, 'ไม่ได้รับทรัพยากร'));

  const breakdown = h('div', { class: 'breakdown' }, ...sum.breakdown.filter((b) => RES_KEYS.some((k) => (b.res[k] ?? 0) > 0)).map((b) => h('div', { class: 'bd' },
    h('span', null, b.label),
    h('span', { class: 'cost' }, ...(Object.keys(b.res) as ResKey[]).filter((k) => (b.res[k] ?? 0) > 0)
      .map((k) => h('span', { class: `chip res-${k}` }, icon(k, 13), fmt(b.res[k]!)))))));

  const lostKeys = (Object.keys(sum.lost) as ResKey[]).filter((k) => (sum.lost[k] ?? 0) > 0);
  const lost = lostKeys.length ? h('div', { class: 'lost' }, h('b', null, 'สูญเสีย '),
    ...lostKeys.map((k) => h('span', { class: `chip res-${k} short` }, icon(k, 13), `-${fmt(sum.lost[k])}`))) : null;

  let mvp: HTMLElement | null = null;
  if (sum.mvp && (sum.mvp.dmg > 0 || sum.mvp.kills > 0)) {
    const m = g.monster(sum.mvp.id);
    const sp = m?.species;
    mvp = h('div', { class: 'mvp' },
      sp ? portrait(() => app.portrait(sp, m!.tier), { size: 64, color: speciesColor(sp), label: sum.mvp.name }) : null,
      h('div', null,
        h('div', { class: 'mvp-t' }, icon('star', 14), 'MVP'),
        h('b', null, m ? monsterName(m) : sum.mvp.name),
        h('div', { class: 'muted small' }, `ความเสียหาย ${fmt(sum.mvp.dmg)} • สังหาร ${sum.mvp.kills}`)));
  }

  const ups = sum.levelUps.length ? h('div', { class: 'levelups' },
    h('div', { class: 'muted small' }, 'เลเวลอัป'),
    ...sum.levelUps.slice(0, 8).map((u) => h('span', { class: 'lvchip' }, icon('upgrade', 12), `${u.name} Lv.${u.level}`)),
    sum.levelUps.length > 8 ? h('span', { class: 'muted small' }, `+${sum.levelUps.length - 8}`) : null) : null;

  const stats = h('div', { class: 'rstats' },
    h('div', null, icon('hourglass', 18), h('span', null, 'เวลา'), h('b', null, fmtTime(sum.time))),
    h('div', null, icon('skull', 18), h('span', null, 'สังหาร'), h('b', null, String(sum.kills))),
    sum.eliteKills ? h('div', null, icon('star', 18), h('span', null, 'ยอดฝีมือ'), h('b', null, String(sum.eliteKills))) : null,
    sum.heroKills ? h('div', null, icon('crown', 18), h('span', null, 'วีรชน'), h('b', null, String(sum.heroKills))) : null,
    h('div', null, icon('core', 18), h('span', null, 'แกนเหลือ'), h('b', null, `${Math.round(sum.coreHpFrac * 100)}%`)));

  let tips: HTMLElement | null = null;
  if (!won) {
    const t: string[] = [];
    const dep = g.deployed().length;
    if (dep < g.deployCap() && g.s.monsters.some((m) => !m.post && m.boss === null)) t.push(`ประจำการมอนสเตอร์ให้ครบ (${dep}/${g.deployCap()})`);
    if (g.s.traps.length < g.trapCap()) t.push(`วางกับดักเพิ่ม (${g.s.traps.length}/${g.trapCap()}) และจับคู่ให้เกิดคอมโบ`);
    const classes = new Set<AdvClass>();
    for (const gr of app.sim?.plan.groups ?? []) for (const m of gr.members) classes.add(m.cls);
    for (const c of classes) if (ADV_TIP[c]) t.push(ADV_TIP[c]!);
    if (!g.roomLevel('training')) t.push('สร้าง Training Chamber และเพิ่มเลเวลมอนสเตอร์ด้วยมานา');
    t.push('สร้างประตูในทางเดินแคบเพื่อซื้อเวลา และทำทางเดินให้ยาวขึ้น');
    tips = h('div', { class: 'tips' },
      h('p', { class: 'goodnote' }, icon('heart', 16), `ผู้บุกรุกจะกลับมาพร้อมบาดแผล — พลังลดลง ${Math.round(retryBonus(g.s.retry) * 100)}% ในการบุกครั้งถัดไป`),
      h('ul', null, ...t.slice(0, 4).map((x) => h('li', null, x))));
  }

  const el = h('div', { class: 'modal-wrap dim result-wrap' },
    h('div', { class: 'modal result ' + (won ? 'win' : 'lose') },
      h('div', { class: 'res-head' },
        h('div', { class: 'res-title' }, won ? 'VICTORY' : 'DEFEAT'),
        h('div', { class: 'res-sub' }, `${won ? 'ชัยชนะ' : 'พ่ายแพ้'} • Wave ${sum.wave} ${sum.kind !== 'normal' ? `(${KIND_TH[sum.kind]})` : ''}`)),
      h('div', { class: 'res-body' },
        h('div', { class: 'res-col' }, stats, mvp, ups, tips),
        h('div', { class: 'res-col' }, h('div', { class: 'muted small' }, 'ได้รับ'), gained, breakdown, lost)),
      h('div', { class: 'res-foot' },
        h('button', { class: 'btn primary big', onclick: () => { app.sfx('confirm'); el.remove(); app.finishResult(); } },
          won ? 'กลับสู่ดันเจี้ยน' : 'เตรียมรับมืออีกครั้ง', icon('play', 18)))));
  void ADV;
  void SPECIES;
  return el;
}
