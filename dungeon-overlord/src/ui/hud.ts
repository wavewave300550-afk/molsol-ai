// Heads-up displays: the build-mode HUD (resources, tool rails, deploy strip, tool / placement
// bar, Start Wave), the camera buttons and the combat HUD (wave, core HP, speed, pause, unit card).
import { CORE_LEVELS, HEROES, RACE, RARITY, ROOMS, SPECIES, STATUS_INFO, TRAPS } from '../game/data';
import type { ChangeKind } from '../game/game';
import type { ResKey, TrapType } from '../game/types';
import { waveKind } from '../game/waves';
import { bar, clear, costEl, fmt, fmtK, fmtTime, h, KIND_TH, portrait, RES_KEYS, RES_NAME, setBar, speciesColor } from './dom';
import { icon } from './icons';
import { constructionPanel, trapMenuPanel } from './panels/build';
import { corePanel, dashboardPanel } from './panels/economy';
import { collectionPanel, summonPanel } from './panels/monsters';
import { researchPanel } from './panels/research';
import { settingsPanel } from './panels/settings';
import { wavePrepPanel } from './panels/wave';
import type { UI } from './ui';

function railBtn(name: string, label: string, onclick: () => void): HTMLButtonElement {
  return h('button', { class: 'rbtn', onclick }, icon(name, 22), h('span', null, label));
}

interface Pill { el: HTMLElement; val: HTMLElement; cap: HTMLElement; shown: number; target: number; raf: number }

export class BuildHud {
  el: HTMLElement;
  private ui: UI;
  private pills = {} as Record<ResKey, Pill>;
  private waveEl: HTMLElement;
  private rail: Record<string, HTMLButtonElement> = {};
  private strip: HTMLElement;
  private stripList: HTMLElement;
  private stripLabel: HTMLElement;
  private toolBar: HTMLElement;
  private startBtn: HTMLButtonElement;
  private stripKey = '';

  constructor(ui: UI) {
    this.ui = ui;
    const app = ui.app;
    const open = (fn: () => void) => () => { app.sfx('click'); if (app.tool.kind !== 'none') app.cancelTool(); fn(); };

    // ---- top bar
    const res = h('button', { class: 'resbar', onclick: open(() => ui.open(dashboardPanel())) });
    for (const k of RES_KEYS) {
      const val = h('b', null, '0');
      const cap = h('small', null, '');
      const el = h('div', { class: `pill res-${k}`, title: RES_NAME[k] }, icon(k, 18), h('span', { class: 'pv' }, val, cap));
      res.appendChild(el);
      this.pills[k] = { el, val, cap, shown: -1, target: 0, raf: 0 };
    }
    this.waveEl = h('div', { class: 'waveinfo' });
    const menuBtn = h('button', { class: 'ibtn', 'aria-label': 'เมนู', onclick: open(() => ui.open(settingsPanel())) }, icon('menu', 22));
    const top = h('div', { class: 'topbar build' }, res, this.waveEl, menuBtn);

    // ---- rails
    const tool = (fn: () => void) => () => { app.sfx('tab'); fn(); };
    this.rail.dig = railBtn('dig', 'ขุด', tool(() => {
      if (app.tool.kind === 'dig') app.cancelTool();
      else { ui.closeSheet(); app.setTool({ kind: 'dig', brush: false }); }
    }));
    this.rail.fill = railBtn('fill', 'ถม', tool(() => {
      if (app.tool.kind === 'fill') app.cancelTool();
      else { ui.closeSheet(); app.setTool({ kind: 'fill' }); }
    }));
    this.rail.build = railBtn('build', 'ก่อสร้าง', open(() => ui.open(constructionPanel())));
    this.rail.door = railBtn('door', 'ประตู', tool(() => {
      if (app.tool.kind === 'door') app.cancelTool();
      else { ui.closeSheet(); app.setTool({ kind: 'door' }); }
    }));
    this.rail.trap = railBtn('trap', 'กับดัก', open(() => ui.open(trapMenuPanel())));
    const left = h('div', { class: 'rail left' }, this.rail.dig, this.rail.fill, this.rail.build, this.rail.door, this.rail.trap);

    this.rail.monsters = railBtn('monster', 'มอนสเตอร์', open(() => ui.open(collectionPanel())));
    this.rail.summon = railBtn('summon', 'อัญเชิญ', open(() => ui.open(summonPanel())));
    this.rail.research = railBtn('research', 'วิจัย', open(() => ui.open(researchPanel())));
    this.rail.core = railBtn('core', 'แกน', open(() => ui.open(corePanel(false))));
    this.rail.dash = railBtn('resources', 'ทรัพยากร', open(() => ui.open(dashboardPanel())));
    const right = h('div', { class: 'rail right' }, this.rail.monsters, this.rail.summon, this.rail.research, this.rail.core, this.rail.dash);

    // ---- bottom
    this.stripLabel = h('div', { class: 'strip-label' });
    this.stripList = h('div', { class: 'strip-list' });
    this.strip = h('div', { class: 'strip bottom-center' }, this.stripLabel, this.stripList);
    this.toolBar = h('div', { class: 'toolbar bottom-center wide' });
    this.startBtn = h('button', { class: 'startbtn', onclick: open(() => ui.open(wavePrepPanel())) },
      icon('swords', 24), h('span', null, h('b', null, 'เริ่ม Wave'), h('small', { class: 'sw' }, '')));

    this.el = h('div', { class: 'layer hud-build' }, top, left, right, this.strip, this.toolBar, this.startBtn);
  }

  refresh(kind: ChangeKind): void {
    const app = this.ui.app;
    const g = app.game;
    const s = g.s;
    // resources
    const caps = g.caps();
    for (const k of RES_KEYS) {
      const p = this.pills[k];
      const cap = k === 'gold' ? caps.gold : k === 'mana' ? caps.mana : 0;
      p.cap.textContent = cap ? '/' + fmtK(cap) : '';
      p.el.classList.toggle('full', cap > 0 && s.res[k] >= cap);
      this.animate(p, s.res[k]);
    }
    // wave info
    const wk = waveKind(s.wave);
    const L = CORE_LEVELS[s.coreLevel - 1];
    this.waveEl.replaceChildren(
      h('div', { class: 'wv' }, h('b', null, `WAVE ${s.wave}`), h('span', { class: `kbadge ${wk}` }, KIND_TH[wk])),
      h('div', { class: 'cl', style: `color:#${L.color.toString(16).padStart(6, '0')}` }, `Lv.${L.level} ${L.name}`));
    const sw = this.startBtn.querySelector('.sw');
    if (sw) sw.textContent = wk === 'hero' ? 'HERO PARTY!' : wk === 'elite' ? 'ELITE' : `Wave ${s.wave}`;
    this.startBtn.classList.toggle('hero', wk === 'hero');
    this.startBtn.classList.toggle('elite', wk === 'elite');
    // rails badges
    this.rail.summon.classList.toggle('dim', !g.roomLevel('summoning'));
    this.rail.research.classList.toggle('dim', !g.roomLevel('library'));
    const cu = g.coreUpgradeCost();
    this.rail.core.classList.toggle('ready', !!cu && g.canAfford(cu) && (cu.gold ?? 0) <= caps.gold);
    if (kind === 'monsters' || kind === 'all' || kind === 'layout' || kind === 'core' || kind === 'research' || kind === 'res') this.renderStrip();
    this.updateTool();
  }

  private animate(p: Pill, v: number): void {
    if (p.shown < 0) { p.shown = v; p.target = v; p.val.textContent = fmt(v); return; }
    if (v === p.target) return;
    const up = v > p.target;
    p.target = v;
    p.el.classList.remove('up', 'down');
    void p.el.offsetWidth;
    p.el.classList.add(up ? 'up' : 'down');
    cancelAnimationFrame(p.raf);
    const from = p.shown;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 450);
      p.shown = Math.round(from + (v - from) * (1 - (1 - k) * (1 - k)));
      p.val.textContent = fmt(p.shown);
      if (k < 1) p.raf = requestAnimationFrame(step);
    };
    p.raf = requestAnimationFrame(step);
  }

  /** Flash the resource pills named in a "... ไม่พอ" message. */
  flashShort(msg: string): void {
    for (const k of RES_KEYS) {
      if (!msg.includes(RES_NAME[k])) continue;
      const el = this.pills[k].el;
      el.classList.remove('short');
      void el.offsetWidth;
      el.classList.add('short');
    }
  }

  private renderStrip(): void {
    const app = this.ui.app;
    const g = app.game;
    const idle = g.s.monsters.filter((m) => !m.post && m.boss === null).sort((a, b) => g.power(b) - g.power(a));
    const dep = g.deployed().length;
    const cap = g.deployCap();
    const sel = app.tool.kind === 'deploy' ? app.tool.monster : -1;
    const key = `${idle.map((m) => `${m.id}:${m.level}:${m.tier}`).join(',')}|${dep}/${cap}|${sel}`;
    if (key === this.stripKey) return;
    this.stripKey = key;
    this.stripLabel.replaceChildren(h('b', null, `${dep}/${cap}`), h('span', null, 'ประจำการ'));
    this.stripLabel.classList.toggle('full', dep >= cap);
    clear(this.stripList);
    if (!idle.length) {
      this.stripList.appendChild(h('div', { class: 'strip-empty' },
        h('span', { class: 'se-t' }, g.s.monsters.length ? 'มอนสเตอร์ทุกตัวประจำการแล้ว' : 'ยังไม่มีมอนสเตอร์ว่าง'),
        h('button', { class: 'btn small', onclick: () => { app.sfx('click'); this.ui.open(summonPanel()); } }, icon('summon', 16), 'อัญเชิญ')));
      return;
    }
    for (const m of idle) {
      const d = SPECIES[m.species];
      const b = h('button', {
        class: 'strip-item' + (m.id === sel ? ' active' : ''),
        style: `--rc:${RARITY[d.rarity].color}`,
        onclick: () => {
          app.sfx('tab');
          if (app.tool.kind === 'deploy' && app.tool.monster === m.id) app.cancelTool();
          else { this.ui.closeSheet(); app.setTool({ kind: 'deploy', monster: m.id }); }
        },
      }, portrait(() => app.portrait(m.species, m.tier), { size: 44, color: speciesColor(m.species), label: d.name }),
      h('span', { class: 'lv' }, `${m.level}`));
      this.stripList.appendChild(b);
    }
  }

  updateTool(): void {
    const app = this.ui.app;
    const t = app.tool;
    for (const [k, b] of Object.entries(this.rail)) {
      const on = (k === 'dig' && t.kind === 'dig') || (k === 'fill' && t.kind === 'fill') || (k === 'build' && t.kind === 'room')
        || (k === 'door' && t.kind === 'door') || (k === 'trap' && t.kind === 'trap');
      b.classList.toggle('active', on);
    }
    this.el.classList.toggle('tool-on', t.kind !== 'none');
    if (t.kind === 'deploy' || t.kind === 'none') { this.stripKey = ''; this.renderStrip(); }
    this.updateGhost();
  }

  updateGhost(): void {
    const ui = this.ui;
    const app = ui.app;
    const g = app.game;
    const t = app.tool;
    const tb = this.toolBar;
    clear(tb);
    if (t.kind === 'none') return;
    const cancel = h('button', { class: 'btn', onclick: () => { app.sfx('close'); app.cancelTool(); } }, icon('close', 18), 'ยกเลิก');
    const done = h('button', { class: 'btn primary', onclick: () => { app.sfx('click'); app.cancelTool(); } }, icon('check', 18), 'เสร็จ');
    const info = h('div', { class: 'tinfo' });
    tb.appendChild(info);
    const btns = h('div', { class: 'tbtns' });
    tb.appendChild(btns);
    switch (t.kind) {
      case 'dig': {
        info.append(h('div', { class: 'tl' }, icon('dig', 18), h('b', null, 'ขุด'), costEl(g, { gold: g.digCost() }), h('span', null, '/ช่อง')),
          h('div', { class: 'ts' }, t.brush ? 'ลาก 1 นิ้วเพื่อขุดต่อเนื่อง • 2 นิ้วเลื่อนกล้อง' : 'แตะหินที่ติดกับพื้นที่ขุดแล้ว'));
        btns.append(h('button', {
          class: 'btn' + (t.brush ? ' on' : ''), onclick: () => { app.sfx('tab'); app.setTool({ kind: 'dig', brush: !t.brush }); },
        }, icon('brush', 18), 'แปรง'), done);
        return;
      }
      case 'fill':
        info.append(h('div', { class: 'tl' }, icon('fill', 18), h('b', null, 'ถมหิน'), h('span', { class: 'chip free' }, 'ฟรี')),
          h('div', { class: 'ts' }, 'แตะพื้นว่างเพื่อถมกลับเป็นหิน • ห้ามปิดเส้นทางสู่แกน'));
        btns.append(done);
        return;
      case 'deploy': {
        const m = g.monster(t.monster);
        info.append(h('div', { class: 'tl' }, icon('monster', 18), h('b', null, m ? SPECIES[m.species].name : 'มอนสเตอร์'),
          h('span', null, `${g.deployed().length}/${g.deployCap()}`)),
        h('div', { class: 'ts' }, 'แตะช่องบนพื้นเพื่อประจำการ • ห้อง Guardian เสริมพลัง'));
        btns.append(cancel);
        return;
      }
      case 'boss': {
        const m = g.monster(t.monster);
        info.append(h('div', { class: 'tl' }, icon('crown', 18), h('b', null, `บอส: ${m ? SPECIES[m.species].name : ''}`)),
          h('div', { class: 'ts' }, 'แตะห้อง Boss Chamber เพื่อแต่งตั้ง'));
        btns.append(cancel);
        return;
      }
      default: {
        const gh = app.ghost;
        const label = t.kind === 'room' ? ROOMS[t.room].name : t.kind === 'door' ? 'ประตู (Door)' : '';
        const ic = t.kind === 'room' ? 'build' : t.kind === 'door' ? 'door' : 'trap';
        if (!gh) {
          const cost = t.kind === 'room' ? g.roomCost(t.room) : t.kind === 'door' ? g.doorCost() : g.trapCost(t.trap);
          const name = t.kind === 'trap' ? trapName(t.trap) : label;
          let extra = '';
          if (t.kind === 'trap') extra = ` • กับดัก ${g.s.traps.length}/${g.trapCap()}`;
          if (t.kind === 'door') extra = ` • ประตู ${g.s.doors.length}/${g.doorCap()}`;
          info.append(h('div', { class: 'tl' }, icon(ic, 18), h('b', null, name), costEl(g, cost)),
            h('div', { class: 'ts' }, `แตะพื้นที่เพื่อวาง${extra}`));
        } else {
          info.append(h('div', { class: 'tl' }, icon(ic, 18), h('b', null, gh.label), costEl(g, gh.cost)),
            h('div', { class: 'ts' + (gh.ok ? '' : ' bad') }, gh.ok ? (gh.msg ? `${gh.msg} • แตะซ้ำเพื่อยืนยัน` : 'แตะซ้ำหรือกดยืนยัน') : gh.msg));
        }
        if (t.kind === 'room' && ROOMS[t.room].w !== ROOMS[t.room].h) {
          btns.append(h('button', { class: 'ibtn', 'aria-label': 'หมุน', onclick: () => { app.sfx('tab'); app.rotateGhost(); } }, icon('rotate', 20)));
        }
        btns.append(cancel);
        if (gh) {
          btns.append(h('button', {
            class: 'btn primary', disabled: !gh.ok, onclick: () => { app.confirmPlacement(); },
          }, icon('check', 18), 'ยืนยัน'));
        }
      }
    }
  }
}

function trapName(t: TrapType): string { return TRAPS[t].name; }

// ---------------------------------------------------------------- camera row

export class CameraRow {
  el: HTMLElement;
  constructor(ui: UI) {
    const app = ui.app;
    this.el = h('div', { class: 'camrow' },
      h('button', { class: 'ibtn sm', 'aria-label': 'หมุนซ้าย', onclick: () => app.rotateCamera(-1) }, icon('rotl', 20)),
      h('button', { class: 'ibtn sm', 'aria-label': 'หมุนขวา', onclick: () => app.rotateCamera(1) }, icon('rotr', 20)),
      h('button', { class: 'ibtn sm', 'aria-label': 'ซูมออก', onclick: () => { app.sfx('tab'); app.zoomCamera(-1); } }, icon('zoomout', 20)),
      h('button', { class: 'ibtn sm', 'aria-label': 'ซูมเข้า', onclick: () => { app.sfx('tab'); app.zoomCamera(1); } }, icon('zoomin', 20)),
      h('button', { class: 'ibtn sm', 'aria-label': 'กลับกึ่งกลาง', onclick: () => { app.sfx('tab'); app.resetCamera(); } }, icon('center', 20)));
  }
}

// ---------------------------------------------------------------- combat HUD

export class CombatHud {
  el: HTMLElement;
  private ui: UI;
  private waveEl: HTMLElement;
  private coreBar: HTMLElement;
  private enemiesEl: HTMLElement;
  private killsEl: HTMLElement;
  private timeEl: HTMLElement;
  private speedBtn: HTMLButtonElement;
  private pauseBtn: HTMLButtonElement;
  private card: HTMLElement;
  private cardKey = '';
  private lastCore = -1;
  private coreWrap: HTMLElement;

  constructor(ui: UI) {
    this.ui = ui;
    const app = ui.app;
    this.waveEl = h('div', { class: 'cwave' });
    this.coreBar = bar(1, 'core', '');
    this.coreWrap = h('div', { class: 'ccore' }, icon('core', 18), this.coreBar);
    this.enemiesEl = h('b', null, '0');
    this.killsEl = h('b', null, '0');
    this.timeEl = h('b', null, '0:00');
    this.speedBtn = h('button', { class: 'ibtn speed', 'aria-label': 'ความเร็ว', onclick: () => { app.sfx('tab'); app.setSpeed(app.speed === 1 ? 2 : 1); } }, 'x1');
    this.pauseBtn = h('button', { class: 'ibtn', 'aria-label': 'หยุด', onclick: () => { app.sfx('click'); app.togglePause(); } }, icon('pause', 20));
    const top = h('div', { class: 'topbar combat' },
      this.waveEl,
      this.coreWrap,
      h('div', { class: 'cstats' },
        h('span', { class: 'cs' }, icon('skull', 16), h('small', null, 'ศัตรู'), this.enemiesEl),
        h('span', { class: 'cs' }, icon('sword', 16), h('small', null, 'สังหาร'), this.killsEl),
        h('span', { class: 'cs' }, icon('hourglass', 16), this.timeEl)),
      h('div', { class: 'cbtns' }, this.speedBtn, this.pauseBtn));
    this.card = h('div', { class: 'unitcard bottom-center' });
    this.card.style.display = 'none';
    this.el = h('div', { class: 'layer hud-combat' }, top, this.card);
  }

  reset(): void { this.lastCore = -1; this.cardKey = ''; this.hideUnit(); }

  update(): void {
    const app = this.ui.app;
    const sim = app.sim;
    if (!sim) return;
    const plan = sim.plan;
    const key = `${plan.wave}|${plan.kind}`;
    if (this.waveEl.dataset.key !== key) {
      this.waveEl.dataset.key = key;
      this.waveEl.replaceChildren(h('b', null, `WAVE ${plan.wave}`), h('span', { class: `kbadge ${plan.kind}` }, KIND_TH[plan.kind]));
    }
    const c = sim.core;
    const frac = c.hp / c.maxHp;
    setBar(this.coreBar, frac, `${fmt(Math.max(0, c.hp))} / ${fmt(c.maxHp)}`);
    this.coreBar.classList.toggle('low', frac < 0.35);
    if (this.lastCore >= 0 && c.hp < this.lastCore - 0.5) {
      this.coreWrap.classList.remove('hit');
      void this.coreWrap.offsetWidth;
      this.coreWrap.classList.add('hit');
    }
    this.lastCore = c.hp;
    this.enemiesEl.textContent = `${sim.enemiesLeft()}/${sim.totalEnemies()}`;
    this.killsEl.textContent = String(Math.max(0, sim.totalEnemies() - sim.enemiesLeft()));
    this.timeEl.textContent = fmtTime(sim.time);
    this.speedBtn.textContent = `x${app.speed}`;
    this.speedBtn.classList.toggle('on', app.speed === 2);
    this.pauseBtn.replaceChildren(icon(app.paused ? 'play' : 'pause', 20));
    this.pauseBtn.classList.toggle('on', app.paused);
    if (app.sel.kind === 'unit') this.updateUnit();
  }

  showUnit(): void { this.cardKey = ''; this.card.style.display = ''; this.updateUnit(); }
  hideUnit(): void { this.card.style.display = 'none'; }

  private updateUnit(): void {
    const app = this.ui.app;
    const u = app.selectedUnit();
    if (!u) { this.hideUnit(); return; }
    const key = `${u.id}`;
    if (this.cardKey !== key) {
      this.cardKey = key;
      const isMon = u.side === 0;
      let name = u.name;
      let sub = '';
      if (u.kind === 'adv') {
        if (u.variant === 'hero' && u.heroIndex >= 0) { name = HEROES[u.heroIndex]?.name ?? u.name; sub = HEROES[u.heroIndex]?.title ?? ''; }
        else sub = u.variant === 'elite' ? 'ยอดฝีมือ' : 'นักผจญภัย';
      } else if (u.kind === 'summon') sub = 'ร่างอัญเชิญ';
      else {
        const d = SPECIES[u.key as keyof typeof SPECIES];
        if (d) { sub = `${RACE[d.race].thai} • ${RARITY[d.rarity].name}`; if (u.tier > 0) name = d.evoNames[u.tier - 1]; }
        if (u.boss) sub = 'บอส • ' + sub;
      }
      const pkey = String(u.key);
      clear(this.card);
      this.card.append(
        portrait(() => app.portrait(pkey, u.tier, u.variant, Math.max(0, u.heroIndex)), {
          size: 48, color: isMon ? speciesColor(pkey) : '#d8a860', label: name,
        }),
        h('div', { class: 'uc-main' },
          h('div', { class: 'uc-name' }, h('b', null, name), h('span', { class: 'lvb' }, `Lv.${u.level}`)),
          h('div', { class: 'uc-sub' }, sub),
          bar(1, 'hp ' + (isMon ? 'ally' : 'foe'), ''),
          u.maxMana > 0 ? bar(0, 'mp', '') : null,
          h('div', { class: 'uc-st' })),
        h('button', { class: 'ibtn sm ghost', 'aria-label': 'ปิด', onclick: () => { app.sfx('close'); app.select({ kind: 'none' }); } }, icon('close', 18)));
    }
    const bars = this.card.querySelectorAll('.bar');
    setBar(bars[0] as HTMLElement, u.hp / u.maxHp, `${fmt(Math.max(0, u.hp))} / ${fmt(u.maxHp)}`);
    if (bars[1]) setBar(bars[1] as HTMLElement, u.mana / Math.max(1, u.maxMana), `${Math.round(u.mana)} / ${u.maxMana}`);
    const st = this.card.querySelector('.uc-st') as HTMLElement;
    const sk = u.statuses.map((s) => s.type + s.stacks).join(',');
    if (st && st.dataset.k !== sk) {
      st.dataset.k = sk;
      st.replaceChildren(...u.statuses.filter((s, i, a) => a.findIndex((q) => q.type === s.type) === i).map((s) => {
        const info = STATUS_INFO[s.type];
        return h('span', { class: 'stchip', style: `--sc:${info?.color ?? '#ccc'}` }, info?.thai ?? s.type, s.stacks > 1 ? ` x${s.stacks}` : '');
      }));
    }
  }
}
