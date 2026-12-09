// Research tree: 6 branches x 5 tiers. Tap a node to see it in the sticky footer.
import { RESEARCH, RESEARCH_BRANCHES } from '../../game/data';
import { costEl, h } from '../dom';
import { icon } from '../icons';
import type { Panel } from '../sheet';
import type { UI } from '../ui';

let picked: string | null = null;

function pickDefault(ui: UI): string {
  const g = ui.app.game;
  if (picked && RESEARCH.some((r) => r.id === picked)) return picked;
  const avail = RESEARCH.find((r) => g.researchState(r.id) === 'available');
  return avail?.id ?? RESEARCH[0].id;
}

const BRANCH_IC: Record<string, string> = { infra: 'build', prod: 'gold', monster: 'monster', trap: 'trap', dark: 'skull', core: 'core' };

export function researchPanel(): Panel {
  return {
    key: 'research',
    wide: true,
    title: () => 'วิจัย',
    sub: (ui) => {
      const g = ui.app.game;
      const lib = g.roomLevel('library');
      return `${g.s.research.length}/${RESEARCH.length} • ${lib ? `Library Lv.${lib}` : 'ไม่มี Library'}`;
    },
    render(body, ui) {
      const app = ui.app;
      const g = app.game;
      const sel = pickDefault(ui);
      if (!g.roomLevel('library')) body.append(h('p', { class: 'warn' }, 'สร้าง Research Library (แกน Lv.2) เพื่อเริ่มวิจัย • เลเวลของ Library = ระดับการวิจัยสูงสุด'));
      const tree = h('div', { class: 'rtree' });
      for (const b of RESEARCH_BRANCHES) {
        const col = h('div', { class: 'rcol', style: `--bc:${b.color}` },
          h('div', { class: 'rch' }, icon(BRANCH_IC[b.id] ?? 'research', 18), h('b', null, b.thai)));
        for (const r of RESEARCH.filter((q) => q.branch === b.id).sort((a, c) => a.tier - c.tier)) {
          const st = g.researchState(r.id);
          const afford = g.canAfford(r.cost);
          col.append(h('button', {
            class: `rnode ${st}${r.id === sel ? ' sel' : ''}${st === 'available' && afford ? ' afford' : ''}`,
            onclick: () => { picked = r.id; app.sfx('tab'); ui.sheet.refresh(); },
          },
          h('span', { class: 'rt' }, st === 'done' ? icon('check', 12) : st === 'locked' ? icon('lock', 12) : String(r.tier)),
          h('span', { class: 'rn' }, r.thai)));
        }
        tree.append(col);
      }
      body.append(tree);
    },
    foot(foot, ui) {
      const app = ui.app;
      const g = app.game;
      const r = RESEARCH.find((q) => q.id === pickDefault(ui))!;
      const st = g.researchState(r.id);
      const b = RESEARCH_BRANCHES.find((q) => q.id === r.branch)!;
      foot.append(h('div', { class: 'rdetail', style: `--bc:${b.color}` },
        h('div', { class: 'rd-info' },
          h('div', null, h('b', null, r.thai), h('span', { class: 'muted small' }, ` • ${r.name} • ขั้น ${r.tier}`)),
          h('div', { class: 'small' }, r.desc),
          st === 'locked' ? h('div', { class: 'lockt' }, icon('lock', 14), g.researchLockReason(r.id)) : null),
        st === 'done' ? h('span', { class: 'donechip' }, icon('check', 16), 'สำเร็จ')
          : h('button', {
            class: 'btn primary', disabled: st === 'locked',
            onclick: () => { ui.act(g.doResearch(r.id), 'research'); },
          }, icon('research', 18), 'วิจัย', costEl(g, r.cost))));
    },
  };
}
