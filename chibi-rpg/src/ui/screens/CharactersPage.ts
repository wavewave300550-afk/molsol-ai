import { levelScale } from '../../battle/BattleEngine';
import type { CharacterDef } from '../../core/types';
import { TEST_TUNING } from '../../data/balance/testBalance';
import { allCharacters, getBalance } from '../../data/roster';
import { RACE_ADVANTAGE, RACES } from '../../data/races';
import type { GameContext, PageView } from '../../game/context';
import { h, pressable } from '../dom';
import { icon, raceIcon } from '../icons';
import { fillDescription } from './common';
import { openTeamModal, ROLE_LABEL, ROW_LABEL } from './TeamModal';

/** Character list and details. Level always equals the account level. */
export function createCharactersPage(ctx: GameContext): PageView {
  const el = h('div', { class: 'page' });
  const panel = h('div', { class: 'panel page-panel' });
  const chars = allCharacters();
  const ribbon = h('div', { class: 'ribbon blue', text: `Characters · ${chars.length}` });
  panel.append(ribbon);

  let selected: string | null = null;
  const grid = h('div', { class: 'char-grid' });
  const detail = h('div', { class: 'detail' });
  const actions = h('div', { class: 'cta-row' });

  const lv = () => ctx.save.get().accountLevel;

  const card = (c: CharacterDef) => {
    const race = RACES[c.race];
    const team = ctx.save.get().team;
    const inTeam = [...team.front, ...team.back].includes(c.id);
    const el = h('button', { class: `char-card ${selected === c.id ? 'selected' : ''} ${inTeam ? 'in-team' : ''}`, attrs: { 'aria-label': c.name } });
    el.style.setProperty('--race-color', race.color);
    el.style.setProperty('--race-deep', race.deep);
    el.append(
      h('img', { class: 'pic', attrs: { src: ctx.portrait(c.id), alt: c.name, draggable: 'false' } }),
      h('span', { class: 'ssr', text: 'SSR' }),
      h('span', { class: 'race', html: raceIcon(c.race) }),
      h('span', { class: 'nm', text: c.name }),
      h('span', { class: 'lv', html: `<small>Lv.</small>${lv()}` }),
    );
    if (inTeam) el.append(h('span', { class: 'team-flag', text: 'TEAM' }));
    pressable(el, () => select(selected === c.id ? null : c.id));
    return el;
  };

  const renderGrid = () => {
    grid.innerHTML = '';
    for (const c of chars) grid.append(card(c));
  };

  const renderDetail = () => {
    detail.innerHTML = '';
    actions.innerHTML = '';
    if (!selected) {
      detail.append(h('div', { class: 'hint', text: 'แตะตัวละครเพื่อดูรายละเอียด · ตัวละครทุกตัวเป็น SSR และใช้เลเวลเดียวกับบัญชี' }));
      const chart = h('button', { class: 'btn btn-cream', html: `${icon('chart')}<span>Race Chart</span>` });
      pressable(chart, () => ctx.openRaceChart());
      const team = h('button', { class: 'btn btn-mint', html: `${icon('characters')}<span>Team</span>` });
      pressable(team, () => openTeamModal(ctx, () => renderGrid()));
      actions.append(team, chart);
      return;
    }
    const c = chars.find((x) => x.id === selected)!;
    const bal = getBalance(c.id);
    const scale = levelScale(lv(), TEST_TUNING);
    const race = RACES[c.race];
    const beats = RACE_ADVANTAGE[c.race];

    const head = h('div', { class: 'head' });
    head.append(
      h('span', { class: 'chip', html: `${raceIcon(c.race)}<span>${race.name}</span>` }),
      h('div', { class: 'who' }, h('div', { class: 'nm', text: c.name }), h('div', { class: 'ttl', text: c.title })),
      h('span', { class: 'ssr', text: 'SSR' }),
      h('span', { class: 'lv', html: `<small>Lv.</small>${lv()}` }),
    );
    const roleRow = h('div', { class: 'foes' });
    if (c.role) roleRow.append(h('span', { class: `chip role ${c.role}`, text: ROLE_LABEL[c.role] }));
    roleRow.append(h('span', { class: `chip pos ${c.position}`, text: ROW_LABEL[c.position] }));
    const beatsRow = h('div', { class: 'foes' });
    beatsRow.append(h('span', { class: 'hint', text: 'ชนะทาง ×1.25:' }));
    for (const b of beats) beatsRow.insertAdjacentHTML('beforeend', `<span class="chip">${raceIcon(b)}<span>${RACES[b].name}</span></span>`);

    const stats = h('div', { class: 'stats' });
    const statRow: Array<[string, 'hp' | 'atk' | 'def' | 'spd', number]> = [
      ['HP', 'hp', Math.round(bal.base.hp * scale)],
      ['ATK', 'atk', Math.round(bal.base.atk * scale)],
      ['DEF', 'def', Math.round(bal.base.def * scale)],
      ['SPD', 'spd', bal.base.spd],
    ];
    for (const [label, ic, v] of statRow) stats.append(h('div', { class: 'stat', html: `${icon(ic)}<b>${v}</b><span>${label}</span>` }));

    const skills = h('div', { class: 'detail-skills', style: { display: 'flex', flexDirection: 'column', gap: '0.45rem' } });
    const how = { normal: 'แตะศัตรูเมื่อถึงเทิร์น', passive: 'ทำงานอัตโนมัติ', ultimate: 'แตะรูปโปรไฟล์เมื่อพร้อม' };
    for (const slot of ['normal', 'passive', 'ultimate'] as const) {
      const s = c.skills[slot];
      const box = h('div', { class: 'skill' });
      box.append(
        h('div', { class: 'top' }, h('span', { class: `kind ${slot}`, text: slot.toUpperCase() }), h('span', { class: 'sname', text: s.name }), h('span', { class: 'how', text: how[slot] })),
        h('p', { text: fillDescription(s.description, bal.skills[slot]) }),
      );
      skills.append(box);
    }
    detail.append(head, roleRow, beatsRow, stats, skills);
    if (c.placeholder) detail.append(h('div', { class: 'test-note', text: 'ตัวละครทดสอบ: โมเดล 3D และตัวเลขทั้งหมดเป็นค่าชั่วคราว' }));
  };

  const select = (id: string | null) => {
    selected = id;
    ctx.hub.focusCharacter(id);
    renderGrid();
    renderDetail();
  };

  renderGrid();
  renderDetail();
  panel.append(grid, h('div', { style: { height: '0.7rem' } }), detail, actions);
  el.append(panel);
  return {
    el,
    dispose() {
      ctx.hub.focusCharacter(null);
    },
  };
}
