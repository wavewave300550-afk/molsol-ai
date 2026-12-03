import { RACE_ADVANTAGE, RACE_IDS, RACES } from '../../data/races';
import { h } from '../dom';
import { raceIcon } from '../icons';
import { openModal } from '../modal';

/** Read-only view of the race advantage rules. */
export function openRaceChart(host: HTMLElement): void {
  const body = h('div', { class: 'race-chart' });
  for (const r of RACE_IDS) {
    const row = h('div', { class: 'race-row' });
    row.append(h('span', { class: 'from', html: `${raceIcon(r)}<span>${RACES[r].name}</span>` }), h('span', { class: 'arrow', text: '▶' }));
    const beats = h('span', { class: 'beats' });
    for (const b of RACE_ADVANTAGE[r]) beats.insertAdjacentHTML('beforeend', `<span title="${RACES[b].name}">${raceIcon(b)}</span>`);
    row.append(beats);
    body.append(row);
  }
  body.append(h('div', { class: 'race-note', text: 'ชนะทาง = ความเสียหาย ×1.25 · กรณีอื่นทั้งหมด ×1.00 (ไม่มีการลดความเสียหาย)' }));
  openModal(host, { title: 'Race Chart', ribbon: 'gold', body });
}
