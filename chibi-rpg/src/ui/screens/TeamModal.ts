import type { CharacterDef, CharacterRole, Row } from '../../core/types';
import { candidatesFor, fullTeamSize, getCharacter, TEAM_ROWS, teamSize, type TeamIds } from '../../data/roster';
import { RACES } from '../../data/races';
import type { GameContext } from '../../game/context';
import { h, pressable } from '../dom';
import { icon, raceIcon } from '../icons';
import { openModal } from '../modal';

export const ROLE_LABEL: Record<CharacterRole, string> = {
  tank: 'Tank',
  warrior: 'Warrior',
  mage: 'Mage',
  ranger: 'Ranger',
  support: 'Support',
};

export const ROW_LABEL: Record<Row, string> = { front: 'Frontline', back: 'Backline' };

/**
 * Team editor: 2 front + 3 back. Every character has a fixed position, so each
 * row only lists the characters that belong to it. Tap to add or remove.
 */
export function openTeamModal(ctx: GameContext, onSaved?: () => void): void {
  const saved = ctx.save.get().team;
  const draft: TeamIds = { front: [...saved.front], back: [...saved.back] };
  const need = fullTeamSize();
  const body = h('div', { class: 'team-editor' });
  const save = h('button', { class: 'btn btn-mint', html: `${icon('check')}<span>Save Team</span>` });
  const counter = h('div', { class: 'hint team-count' });

  const sectionFor = (row: Row) => {
    const sec = h('div', { class: `team-row ${row}` });
    const render = () => {
      sec.innerHTML = '';
      const ids = draft[row];
      const filled = ids.filter(Boolean).length;
      sec.append(h('div', { class: 'team-row-head' }, h('span', { class: 'ttl', text: ROW_LABEL[row] }), h('span', { class: 'cnt', text: `${filled}/${TEAM_ROWS[row]}` })));
      // the slots in battle order
      const slots = h('div', { class: 'team-slots' });
      ids.forEach((id) => {
        const slot = h('div', { class: `team-slot ${id ? 'filled' : ''}` });
        if (id) {
          const c = getCharacter(id);
          slot.style.setProperty('--race-color', RACES[c.race].color);
          slot.append(h('img', { attrs: { src: ctx.portrait(id), alt: c.name, draggable: 'false' } }));
        } else {
          slot.append(h('span', { class: 'plus', text: '+' }));
        }
        slots.append(slot);
      });
      sec.append(slots);
      // candidates for this row
      const list = h('div', { class: 'team-cands' });
      for (const c of candidatesFor(row)) list.append(candidate(c, row));
      sec.append(list);
    };
    const candidate = (c: CharacterDef, r: Row) => {
      const picked = draft[r].includes(c.id);
      const el = h('button', { class: `team-cand ${picked ? 'picked' : ''}`, attrs: { 'aria-label': c.name, 'aria-pressed': String(picked) } });
      el.style.setProperty('--race-color', RACES[c.race].color);
      el.style.setProperty('--race-deep', RACES[c.race].deep);
      el.append(
        h('img', { attrs: { src: ctx.portrait(c.id), alt: '', draggable: 'false' } }),
        h('span', { class: 'race', html: raceIcon(c.race) }),
        h('span', { class: 'nm', text: c.name }),
        h('span', { class: 'role', text: c.role ? ROLE_LABEL[c.role] : ROW_LABEL[c.position] }),
      );
      if (picked) el.append(h('span', { class: 'tick', html: icon('check') }));
      pressable(el, () => toggle(c.id, r), 'tap');
      return el;
    };
    renders.push(render);
    return sec;
  };

  const renders: Array<() => void> = [];
  const refresh = () => {
    for (const r of renders) r();
    const size = teamSize(draft);
    counter.textContent = size === need ? `ทีมครบ ${size}/${need} ตัว` : `เลือกให้ครบ ${need} ตัว (ตอนนี้ ${size}/${need})`;
    save.classList.toggle('disabled', size !== need);
  };

  const toggle = (id: string, row: Row) => {
    const ids = draft[row];
    const at = ids.indexOf(id);
    if (at >= 0) {
      // remove and keep the remaining members packed to the front slots
      const rest = ids.filter((x) => x && x !== id);
      draft[row] = Array.from({ length: TEAM_ROWS[row] }, (_, i) => rest[i] ?? null);
    } else {
      const free = ids.indexOf(null);
      if (free < 0) {
        ctx.toast(`${ROW_LABEL[row]} เต็มแล้ว · แตะตัวที่เลือกไว้เพื่อนำออกก่อน`);
        return;
      }
      ids[free] = id;
    }
    refresh();
  };

  body.append(
    h('div', { class: 'hint', text: 'แถวหน้า 2 · แถวหลัง 3 · ตัวละครแต่ละตัวมีตำแหน่งประจำ' }),
    h('div', { class: 'team-scroll' }, sectionFor('front'), sectionFor('back')),
    counter,
    h('div', { class: 'cta-row' }, save),
  );
  refresh();

  const modal = openModal(ctx.uiRoot, { title: 'Team', ribbon: 'mint', body, className: 'team-modal' });
  pressable(save, () => {
    if (teamSize(draft) !== need) {
      ctx.toast(`เลือกตัวละครให้ครบ ${need} ตัวก่อนบันทึก`);
      return;
    }
    ctx.save.update((d) => {
      d.team = { front: [...draft.front], back: [...draft.back] };
    });
    ctx.toast('บันทึกทีมแล้ว');
    modal.close();
    onSaved?.();
  }, 'confirm');
}

/** Small "Team" button for pages that start battles. */
export function teamButton(ctx: GameContext, onSaved?: () => void): HTMLElement {
  const btn = h('button', { class: 'btn btn-cream team-btn', attrs: { 'aria-label': 'Edit team' } });
  const render = () => {
    btn.innerHTML = '<span>Team</span>';
    btn.append(teamStrip(ctx));
  };
  render();
  pressable(btn, () =>
    openTeamModal(ctx, () => {
      render();
      onSaved?.();
    }),
  );
  return btn;
}

/** The current team as small portraits (front row, then back row). */
export function teamStrip(ctx: GameContext): HTMLElement {
  const t = ctx.save.get().team;
  const strip = h('div', { class: 'team-strip' });
  for (const row of ['front', 'back'] as const) {
    const g = h('div', { class: `grp ${row}` });
    for (const id of t[row]) {
      if (!id) continue;
      g.append(h('img', { attrs: { src: ctx.portrait(id), alt: getCharacter(id).name, draggable: 'false' } }));
    }
    strip.append(g);
  }
  return strip;
}
