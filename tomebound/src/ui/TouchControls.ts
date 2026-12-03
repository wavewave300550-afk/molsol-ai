import type { Input, Action } from '../input/Input';
import type { Player } from '../entities/Player';
import type { SpellSlot } from '../content/types';

const DODGE_ICON =
  '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M8 30 C16 30 18 14 30 14"/><path d="M24 8 L31 14 L24 20"/><path d="M10 38 h10 M6 22 h6" stroke-width="2.4" opacity=".7"/></svg>';

interface TouchButton {
  el: HTMLButtonElement;
  action: Action;
  slot: SpellSlot | null;
  pointer: number | null;
  startX: number;
  startY: number;
  aiming: boolean;
  cd: HTMLElement | null;
  cdt: HTMLElement | null;
}

/**
 * On-screen controls for touch devices: a floating joystick on the left half
 * and an action cluster on the right. Dragging the attack or skill buttons
 * aims manually; a simple tap auto-targets the nearest enemy in front.
 */
export class TouchControls {
  readonly root: HTMLElement;
  private zone: HTMLElement;
  private base: HTMLElement;
  private knob: HTMLElement;
  private joyPointer: number | null = null;
  private joyX = 0;
  private joyY = 0;
  private buttons: TouchButton[] = [];
  private charges: HTMLElement[] = [];
  private readonly radius = 56;

  constructor(
    private layer: HTMLElement,
    private input: Input,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'touch-root';
    this.zone = div('joy-zone');
    this.base = div('joy-base');
    this.knob = div('joy-knob');
    this.base.appendChild(this.knob);
    this.zone.appendChild(this.base);
    this.root.appendChild(this.zone);

    const cluster = div('tbtns');
    this.root.appendChild(cluster);
    this.layer.appendChild(this.root);

    this.zone.addEventListener('pointerdown', this.onJoyDown);
    this.zone.addEventListener('pointermove', this.onJoyMove);
    this.zone.addEventListener('pointerup', this.onJoyUp);
    this.zone.addEventListener('pointercancel', this.onJoyUp);
    this.zone.addEventListener('lostpointercapture', this.onJoyUp);

    this.addButton(cluster, 'attack', 'primary', 'attack');
    this.addButton(cluster, 'skill1', 'skill1', 'skill1');
    this.addButton(cluster, 'skill2', 'skill2', 'skill2');
    const dodge = this.addButton(cluster, 'dodge', null, 'dodge');
    dodge.el.innerHTML = DODGE_ICON;
    const ch = div('charges');
    dodge.el.appendChild(ch);
    for (let i = 0; i < 2; i++) {
      const b = document.createElement('b');
      ch.appendChild(b);
      this.charges.push(b);
    }
  }

  /** Install spell icons for the equipped grimoire. */
  setSpellIcons(icons: Partial<Record<SpellSlot, string>>): void {
    for (const b of this.buttons) {
      if (!b.slot) continue;
      const svg = icons[b.slot] ?? '';
      b.el.innerHTML = `${svg}<span class="cd"></span><span class="cdt"></span><span class="aim-ring"></span>`;
      b.cd = b.el.querySelector('.cd');
      b.cdt = b.el.querySelector('.cdt');
    }
  }

  private addButton(parent: HTMLElement, cls: string, slot: SpellSlot | null, action: Action): TouchButton {
    const el = document.createElement('button');
    el.className = `tbtn ${cls}`;
    el.setAttribute('aria-label', cls);
    parent.appendChild(el);
    const b: TouchButton = { el, action, slot, pointer: null, startX: 0, startY: 0, aiming: false, cd: null, cdt: null };
    this.buttons.push(b);
    const canAim = slot !== null;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (b.pointer !== null) return;
      b.pointer = e.pointerId;
      b.startX = e.clientX;
      b.startY = e.clientY;
      b.aiming = false;
      el.setPointerCapture(e.pointerId);
      el.classList.add('down');
      this.input.setTouchMove(this.joyX, this.joyY); // marks device as touch
      this.input.setHeld('touch', action, true);
    });
    el.addEventListener('pointermove', (e) => {
      if (b.pointer !== e.pointerId || !canAim) return;
      const dx = e.clientX - b.startX;
      const dy = e.clientY - b.startY;
      if (!b.aiming && dx * dx + dy * dy > 18 * 18) {
        b.aiming = true;
        el.classList.add('aiming');
      }
      if (b.aiming) this.input.setTouchAim(dx, -dy, true);
    });
    const up = (e: PointerEvent) => {
      if (b.pointer !== e.pointerId) return;
      b.pointer = null;
      el.classList.remove('down', 'aiming');
      this.input.setHeld('touch', action, false);
      if (b.aiming) {
        b.aiming = false;
        // keep the aim for one more frame so a release-timed cast still uses it
        requestAnimationFrame(() => {
          if (!this.buttons.some((o) => o.aiming)) this.input.setTouchAim(0, 0, false);
        });
      }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    return b;
  }

  private onJoyDown = (e: PointerEvent): void => {
    if (this.joyPointer !== null) return;
    e.preventDefault();
    this.joyPointer = e.pointerId;
    this.zone.setPointerCapture(e.pointerId);
    const r = this.zone.getBoundingClientRect();
    const x = Math.max(this.radius + 8, Math.min(r.width - this.radius - 8, e.clientX - r.left));
    const y = Math.max(this.radius + 8, Math.min(r.height - this.radius - 8, e.clientY - r.top));
    this.base.style.left = `${x}px`;
    this.base.style.top = `${y}px`;
    this.base.classList.add('active');
    this.updateKnob(e);
  };

  private onJoyMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyPointer) return;
    this.updateKnob(e);
  };

  private onJoyUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyPointer) return;
    this.joyPointer = null;
    this.joyX = this.joyY = 0;
    this.input.setTouchMove(0, 0);
    this.knob.style.transform = '';
    this.base.classList.remove('active');
    this.base.style.left = '';
    this.base.style.top = '';
  };

  private updateKnob(e: PointerEvent): void {
    const br = this.base.getBoundingClientRect();
    const cx = br.left + br.width / 2;
    const cy = br.top + br.height / 2;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > this.radius) {
      dx *= this.radius / len;
      dy *= this.radius / len;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    // small dead zone, then a slightly eased response curve
    const n = Math.min(1, len / this.radius);
    const mag = n < 0.12 ? 0 : Math.min(1, ((n - 0.12) / 0.7) ** 0.85);
    const ang = Math.atan2(-dy, dx);
    this.joyX = Math.cos(ang) * mag;
    this.joyY = Math.sin(ang) * mag;
    this.input.setTouchMove(this.joyX, this.joyY);
  }

  /** Cooldown sweeps and dodge charges. */
  update(player: Player | null): void {
    if (!player) return;
    for (const b of this.buttons) {
      if (!b.slot || !b.cd || !b.cdt) continue;
      const f = player.cooldownFraction(b.slot);
      b.cd.style.setProperty('--p', `${(f * 100).toFixed(1)}%`);
      const left = player.spells[b.slot].cooldown;
      const txt = f > 0 && left > 0.05 ? (left >= 1 ? Math.ceil(left).toString() : left.toFixed(1)) : '';
      if (b.cdt.textContent !== txt) b.cdt.textContent = txt;
    }
    for (let i = 0; i < this.charges.length; i++) this.charges[i].classList.toggle('off', i >= player.dodgeCharges);
  }

  /** Release everything (pause, world change). */
  reset(): void {
    for (const b of this.buttons) {
      b.pointer = null;
      b.aiming = false;
      b.el.classList.remove('down', 'aiming');
    }
    this.joyPointer = null;
    this.joyX = this.joyY = 0;
    this.knob.style.transform = '';
    this.base.classList.remove('active');
    this.input.setTouchAim(0, 0, false);
  }
}

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}
