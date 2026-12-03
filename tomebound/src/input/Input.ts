import * as THREE from 'three';

export type Action = 'attack' | 'skill1' | 'skill2' | 'dodge' | 'interact' | 'pause';
export type Device = 'kbm' | 'touch' | 'pad';
type Source = 'kb' | 'mouse' | 'touch' | 'pad';

const KEY_ACTIONS: Record<string, Action> = {
  Space: 'dodge',
  ShiftLeft: 'dodge',
  ShiftRight: 'dodge',
  KeyJ: 'attack',
  KeyK: 'skill1',
  KeyQ: 'skill1',
  KeyL: 'skill2',
  KeyE: 'skill2',
  KeyF: 'interact',
  Enter: 'interact',
  Escape: 'pause',
  KeyP: 'pause',
};

const PAD_BUTTONS: [number, Action][] = [
  [0, 'dodge'], // A / Cross
  [2, 'attack'], // X / Square
  [7, 'attack'], // RT
  [3, 'skill1'], // Y / Triangle
  [4, 'skill1'], // LB
  [1, 'skill2'], // B / Circle
  [5, 'skill2'], // RB
  [9, 'pause'], // Start
];

/**
 * Unified input. Keyboard + mouse, touch (fed by TouchControls) and gamepads
 * all write into the same action state; gameplay only ever reads actions,
 * a screen-space move vector and an optional aim.
 */
export class Input {
  /** Movement in screen space: x right, y up, length ≤ 1. */
  readonly move = new THREE.Vector2();
  /** Mouse position in normalised device coordinates. */
  readonly pointer = new THREE.Vector2();
  /** Mouse aiming is active (desktop). */
  pointerActive = false;
  /** Explicit aim direction in screen space (right stick or touch drag). */
  readonly aimStick = new THREE.Vector2();
  aimStickActive = false;
  device: Device = 'kbm';
  enabled = true;
  onDeviceChange: ((d: Device) => void) | null = null;

  private held: Record<Source, Set<Action>> = { kb: new Set(), mouse: new Set(), touch: new Set(), pad: new Set() };
  private pressed = new Set<Action>();
  private keys = new Set<string>();
  private touchMove = new THREE.Vector2();
  private padMove = new THREE.Vector2();
  private padAim = new THREE.Vector2();
  private touchAim = new THREE.Vector2();
  private touchAimActive = false;
  private prevPadButtons: boolean[] = [];

  constructor(private canvas: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Switch the active device (e.g. on the first touch, before any control is used). */
  useDevice(d: Device): void {
    this.setDevice(d);
  }

  private setDevice(d: Device): void {
    if (this.device !== d) {
      this.device = d;
      this.onDeviceChange?.(d);
    }
  }

  /** Mark an action held/released for a source; records press edges. */
  setHeld(source: Source, action: Action, isHeld: boolean): void {
    const set = this.held[source];
    if (isHeld) {
      if (!set.has(action)) {
        if (!this.isDown(action)) this.pressed.add(action);
        set.add(action);
      }
    } else set.delete(action);
  }

  isDown(a: Action): boolean {
    if (!this.enabled && a !== 'pause') return false;
    return this.held.kb.has(a) || this.held.mouse.has(a) || this.held.touch.has(a) || this.held.pad.has(a);
  }

  wasPressed(a: Action): boolean {
    if (!this.enabled && a !== 'pause') return false;
    return this.pressed.has(a);
  }

  /** Consume a press so it is not handled twice. */
  consume(a: Action): void {
    this.pressed.delete(a);
  }

  setTouchMove(x: number, y: number): void {
    this.touchMove.set(x, y);
    this.setDevice('touch');
  }

  setTouchAim(x: number, y: number, active: boolean): void {
    this.touchAim.set(x, y);
    this.touchAimActive = active;
  }

  /** Called once per frame before gameplay reads input. */
  poll(): void {
    this.pollGamepad();
    // keyboard move vector
    const kx = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const ky = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    if (this.device === 'touch') this.move.copy(this.touchMove);
    else if (this.device === 'pad') this.move.copy(this.padMove);
    else this.move.set(kx, ky);
    if (this.move.lengthSq() > 1) this.move.normalize();
    if (!this.enabled) this.move.set(0, 0);

    if (this.device === 'pad') {
      this.aimStickActive = this.padAim.lengthSq() > 0.2;
      if (this.aimStickActive) this.aimStick.copy(this.padAim).normalize();
    } else if (this.device === 'touch') {
      this.aimStickActive = this.touchAimActive;
      if (this.aimStickActive) this.aimStick.copy(this.touchAim).normalize();
    } else this.aimStickActive = false;
  }

  /** Clear per-frame press edges (call at the end of each frame). */
  endFrame(): void {
    this.pressed.clear();
  }

  /** Drop all held state (on pause / focus loss) so nothing sticks. */
  reset(): void {
    for (const s of Object.values(this.held)) s.clear();
    this.keys.clear();
    this.pressed.clear();
    this.touchMove.set(0, 0);
    this.touchAimActive = false;
  }

  private pollGamepad(): void {
    const pads = navigator.getGamepads?.() ?? [];
    let pad: Gamepad | null = null;
    for (const p of pads) if (p && p.connected) { pad = p; break; }
    if (!pad) return;
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
    this.padMove.set(dz(pad.axes[0] ?? 0), -dz(pad.axes[1] ?? 0));
    this.padAim.set(dz(pad.axes[2] ?? 0), -dz(pad.axes[3] ?? 0));
    let any = this.padMove.lengthSq() > 0 || this.padAim.lengthSq() > 0;
    for (const [idx, action] of PAD_BUTTONS) {
      const b = pad.buttons[idx];
      const isDown = !!b && (b.pressed || b.value > 0.5);
      if (isDown) any = true;
      if (isDown !== !!this.prevPadButtons[idx]) {
        // several buttons share an action: recompute from all of them
        const anyHeld = PAD_BUTTONS.some(([j, a]) => a === action && pad!.buttons[j] && (pad!.buttons[j].pressed || pad!.buttons[j].value > 0.5));
        this.setHeld('pad', action, anyHeld);
      }
      this.prevPadButtons[idx] = isDown;
    }
    if (any) this.setDevice('pad');
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    this.keys.add(e.code);
    const a = KEY_ACTIONS[e.code];
    if (a) {
      this.setHeld('kb', a, true);
      if (e.code === 'Space' || e.code === 'Enter') e.preventDefault();
    }
    if (e.code.startsWith('Arrow')) e.preventDefault();
    this.setDevice('kbm');
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    const a = KEY_ACTIONS[e.code];
    if (a) {
      // only release if no other key bound to the same action is still held
      const still = Object.entries(KEY_ACTIONS).some(([code, act]) => act === a && this.keys.has(code));
      if (!still) this.setHeld('kb', a, false);
    }
  };

  private onBlur = (): void => {
    this.reset();
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.pointerActive = true;
    this.setDevice('kbm');
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    this.onPointerMove(e);
    if (e.button === 0) this.setHeld('mouse', 'attack', true);
    if (e.button === 2) this.setHeld('mouse', 'skill1', true);
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    if (e.button === 0) this.setHeld('mouse', 'attack', false);
    if (e.button === 2) this.setHeld('mouse', 'skill1', false);
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
  }
}
