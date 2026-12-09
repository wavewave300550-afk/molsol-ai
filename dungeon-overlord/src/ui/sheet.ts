// Right-side sheet with a navigation stack (Collection -> Details -> Upgrade ...).
import { clear, h } from './dom';
import { icon } from './icons';
import type { UI } from './ui';

export interface Panel {
  /** identity, e.g. 'monster:12' (re-opening the same key just refreshes) */
  key: string;
  title: (ui: UI) => string;
  /** small subtitle / badge next to the title */
  sub?: (ui: UI) => string;
  render(body: HTMLElement, ui: UI): void;
  /** optional sticky footer (main action buttons) */
  foot?(foot: HTMLElement, ui: UI): void;
  /** bound to the world selection: closing the sheet clears the selection */
  sel?: boolean;
  /** wider sheet (research tree) */
  wide?: boolean;
}

export class Sheet {
  el: HTMLElement;
  private head: HTMLElement;
  private titleEl: HTMLElement;
  private subEl: HTMLElement;
  private backBtn: HTMLButtonElement;
  private body: HTMLElement;
  private foot: HTMLElement;
  stack: Panel[] = [];
  private ui: UI;

  constructor(ui: UI, parent: HTMLElement) {
    this.ui = ui;
    this.backBtn = h('button', { class: 'ibtn ghost', 'aria-label': 'ย้อนกลับ', onclick: () => { ui.app.sfx('close'); this.back(); } }, icon('back', 22));
    this.titleEl = h('div', { class: 'stitle' });
    this.subEl = h('div', { class: 'ssub' });
    this.head = h('div', { class: 'sheet-head' },
      this.backBtn,
      h('div', { class: 'stitles' }, this.titleEl, this.subEl),
      h('button', { class: 'ibtn ghost', 'aria-label': 'ปิด', onclick: () => { ui.app.sfx('close'); this.close(); } }, icon('close', 22)));
    this.body = h('div', { class: 'sheet-body' });
    this.foot = h('div', { class: 'sheet-foot' });
    this.el = h('div', { class: 'sheet' }, this.head, this.body, this.foot);
    parent.appendChild(this.el);
  }

  get top(): Panel | null { return this.stack[this.stack.length - 1] ?? null; }
  get isOpen(): boolean { return this.stack.length > 0; }

  open(p: Panel, push = false): void {
    if (!push) this.stack = [];
    const top = this.top;
    if (top && top.key === p.key) this.stack[this.stack.length - 1] = p;
    else this.stack.push(p);
    this.render(true);
    if (!this.el.classList.contains('open')) this.ui.app.sfx('open');
    this.el.classList.add('open');
    this.ui.root.classList.add('sheet-open');
  }

  back(): void {
    if (this.stack.length <= 1) { this.close(); return; }
    this.stack.pop();
    this.render(true);
  }

  close(): void {
    if (!this.stack.length) return;
    const hadSel = this.stack.some((p) => p.sel);
    this.stack = [];
    this.el.classList.remove('open', 'wide');
    this.ui.root.classList.remove('sheet-open', 'sheet-wide');
    if (hadSel) {
      const k = this.ui.app.sel.kind;
      if (k !== 'none' && k !== 'unit') this.ui.app.select({ kind: 'none' });
    }
    this.ui.onSheetClosed();
  }

  /** Re-render the top panel (keeps the scroll position). */
  refresh(): void { if (this.stack.length) this.render(false); }

  private render(resetScroll: boolean): void {
    const p = this.top;
    if (!p) return;
    const scroll = this.body.scrollTop;
    clear(this.body);
    clear(this.foot);
    this.titleEl.textContent = p.title(this.ui);
    this.subEl.textContent = p.sub ? p.sub(this.ui) : '';
    this.subEl.style.display = this.subEl.textContent ? '' : 'none';
    this.backBtn.style.display = this.stack.length > 1 ? '' : 'none';
    this.el.classList.toggle('wide', !!p.wide);
    this.ui.root.classList.toggle('sheet-wide', !!p.wide);
    p.render(this.body, this.ui);
    if (p.foot) { p.foot(this.foot, this.ui); this.foot.style.display = ''; } else this.foot.style.display = 'none';
    this.body.scrollTop = resetScroll ? 0 : scroll;
  }
}
