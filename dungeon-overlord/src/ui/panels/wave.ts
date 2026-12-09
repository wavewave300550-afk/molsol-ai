// Wave Preparation: preview of the next raid, threats, your defences, and the start button.
import { ADV, HEROES } from '../../game/data';
import { waveReward } from '../../game/raid';
import type { AdvClass, AdvVariant } from '../../game/types';
import { retryBonus } from '../../game/waves';
import { fmt, gainEl, h, KIND_TH, portrait, ROLE_TH, section, statRow } from '../dom';
import { icon } from '../icons';
import type { Panel } from '../sheet';

const THREAT: Record<AdvClass, string> = {
  knight: 'Knight รับความเสียหายแทนเพื่อน — ใช้คำสาป เกราะแตก หรือโจมตีเวท',
  warrior: 'Warrior ยิ่งโดนตียิ่งแรง — รวมพลังฆ่าให้เร็ว',
  assassin: 'Assassin ล่องหนพุ่งใส่มอนสเตอร์แนวหลัง — วางแทงก์คุ้มกันตัวยิงไกล',
  archer: 'Archer ยิงไกลและถอยหนี — ใช้มอนสเตอร์ความเร็วสูงหรือบินได้',
  mage: 'Mage ยิงอุกกาบาตวงกว้าง — อย่ากองมอนสเตอร์ไว้จุดเดียว',
  priest: 'Priest รักษาและชำระล้างสถานะ — ดึงหรือเจาะแนวหลังด้วย Death Knight / Hellhound',
  paladin: 'Paladin แรงต่ออันเดด (+60%) และปีศาจ (+30%) และหยุดการฟื้นคืนชีพ',
  rogue: 'Rogue ตรวจจับและปลดกับดัก — วางมอนสเตอร์คุ้มกันกับดักสำคัญ',
};

const VAR_TH: Record<AdvVariant, string> = { normal: '', elite: 'ยอดฝีมือ', hero: 'วีรชน' };

export function wavePrepPanel(): Panel {
  return {
    key: 'waveprep',
    title: (ui) => `WAVE ${ui.app.game.s.wave}`,
    sub: (ui) => KIND_TH[ui.app.nextWave().kind],
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const s = g.s;
      const plan = app.nextWave();

      body.append(h('div', { class: `wavehead ${plan.kind}` },
        h('div', null,
          h('div', { class: 'title-font big' }, plan.kind === 'hero' ? 'HERO PARTY' : plan.kind === 'elite' ? 'ELITE RAID' : `WAVE ${plan.wave}`),
          h('div', { class: 'muted small' }, `นักผจญภัย ${plan.count} คน • ระดับปาร์ตี้ ${plan.level} • พลัง x${plan.mult.toFixed(2)}`)),
        h('span', { class: `kbadge ${plan.kind}` }, KIND_TH[plan.kind])));

      if (s.retry > 0) body.append(h('p', { class: 'goodnote' }, icon('heart', 16), `ศัตรูบาดเจ็บจากการบุกครั้งก่อน: พลังลดลง ${Math.round(retryBonus(s.retry) * 100)}%`));

      // composition
      const groups = new Map<string, { cls: AdvClass; variant: AdvVariant; heroIndex: number; n: number }>();
      for (const gr of plan.groups) for (const m of gr.members) {
        const k = `${m.cls}|${m.variant}|${m.variant === 'hero' ? m.heroIndex ?? 0 : ''}`;
        const e = groups.get(k);
        if (e) e.n++;
        else groups.set(k, { cls: m.cls, variant: m.variant, heroIndex: m.heroIndex ?? 0, n: 1 });
      }
      const order = { hero: 0, elite: 1, normal: 2 };
      const list = h('div', { class: 'advlist' });
      for (const e of [...groups.values()].sort((a, b) => order[a.variant] - order[b.variant])) {
        const d = ADV[e.cls];
        const hero = e.variant === 'hero' ? HEROES[e.heroIndex] : null;
        list.append(h('div', { class: `advrow ${e.variant}` },
          portrait(() => app.portrait(e.cls, 0, e.variant, e.heroIndex), { size: 44, color: e.variant === 'hero' ? '#ffcf5a' : e.variant === 'elite' ? '#b86cff' : '#c8a070', label: d.name }),
          h('div', { class: 'ar-info' },
            h('div', null, h('b', null, hero ? hero.name : d.name), h('span', { class: 'muted small' }, ` ${hero ? `${d.thai} • ${hero.title}` : d.thai}`),
              e.variant !== 'normal' ? h('span', { class: `vbadge ${e.variant}` }, VAR_TH[e.variant]) : null),
            h('div', { class: 'muted small' }, `${ROLE_TH[d.role]} • ${d.skill.name}: ${d.skill.desc}`)),
          h('span', { class: 'ar-n' }, `x${e.n}`)));
      }
      body.append(section('ผู้บุกรุก', list));

      // threats
      const classes = new Set([...groups.values()].map((e) => e.cls));
      const threats = [...classes].map((c) => THREAT[c]);
      if (plan.kind === 'hero') threats.unshift('วีรชนมีพลังชีวิตและพลังโจมตีสูงมาก ใช้สกิลบ่อย — เตรียมบอสและกับดักคอมโบ');
      if (plan.kind === 'elite') threats.unshift('ยอดฝีมือแข็งแกร่งกว่าปกติ แต่ให้วิญญาณ (Soul) เมื่อถูกสังหาร');
      body.append(section('ภัยคุกคาม', h('ul', { class: 'threats' }, ...threats.map((t) => h('li', null, t)))));

      // defences
      const dep = g.deployed().length;
      const cap = g.deployCap();
      const bosses = s.monsters.filter((m) => m.boss !== null).length;
      const warns: string[] = [];
      if (dep < cap && s.monsters.some((m) => !m.post && m.boss === null)) warns.push(`ยังประจำการไม่ครบ (${dep}/${cap})`);
      if (!s.traps.length) warns.push('ยังไม่มีกับดัก');
      body.append(section('แนวป้องกันของคุณ',
        statRow('มอนสเตอร์ประจำการ', `${dep}/${cap}${bosses ? ` + บอส ${bosses}` : ''}`),
        statRow('กับดัก', `${s.traps.length}/${g.trapCap()}`),
        statRow('ประตู', `${s.doors.length}/${g.doorCap()}`),
        statRow('พลังชีวิตแกน', fmt(g.coreMaxHp())),
        ...warns.map((w) => h('p', { class: 'warn' }, icon('info', 14), w))));

      body.append(section('รางวัลเมื่อชนะ', gainEl(waveReward(plan.wave, plan.kind)), h('p', { class: 'muted small' }, `+ ผลผลิตห้องต่อ Wave และทรัพย์สินจากศัตรู`)));

      body.append(h('label', { class: 'toggle' },
        h('input', {
          type: 'checkbox', checked: app.settings.showPath,
          onchange: (e: Event) => { app.sfx('tab'); app.applySettings({ showPath: (e.target as HTMLInputElement).checked }); },
        }),
        h('span', { class: 'tg' }), h('span', null, 'แสดงเส้นทางบุกของศัตรู')));
    },
    foot(foot, ui) {
      foot.append(h('button', {
        class: 'btn primary big wide start', onclick: () => { ui.closeSheet(); ui.app.startWave(); },
      }, icon('swords', 22), 'เริ่มการต่อสู้'));
    },
  };
}
