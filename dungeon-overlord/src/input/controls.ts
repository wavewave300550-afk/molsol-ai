// Touch-first camera & placement input.
//  1 finger drag  : pan (or paint dig/fill when the brush is on)
//  2 fingers      : pinch zoom + twist rotate + pan
//  tap            : select / place (App.tapTile)
//  mouse          : left drag pan, right drag rotate, wheel zoom
import * as THREE from 'three';
import type { App } from '../app/app';
import { H, W } from '../game/data';
import { Tile } from '../game/types';
import { WALL_H } from '../render/dungeonView';

interface Ptr { id: number; x: number; y: number; x0: number; y0: number; t0: number; button: number }

const TAP_SLOP = 10;

export class Controls {
  private app: App;
  private el: HTMLElement;
  private ptrs = new Map<number, Ptr>();
  private moved = false;
  private multi = false;
  private pinch: { d: number; a: number; mx: number; my: number } | null = null;
  private lastPaint = '';

  constructor(el: HTMLElement, app: App) {
    this.el = el;
    this.app = app;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointercancel', (e) => this.cancel(e));
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.cancel(e); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const f = Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      const iso = this.app.engine.iso;
      iso.zoomGoal = THREE.MathUtils.clamp(iso.zoomGoal * f, iso.minZoom, iso.maxZoom);
    }, { passive: false });
    // iOS Safari: block page pinch-zoom gestures on the game surface
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) el.addEventListener(ev, (e) => e.preventDefault());
  }

  private brush(): boolean {
    const t = this.app.tool;
    return this.app.mode === 'build' && t.kind === 'dig' && t.brush;
  }

  private down(e: PointerEvent): void {
    this.app.unlockAudio();
    this.el.setPointerCapture?.(e.pointerId);
    this.ptrs.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), button: e.button });
    if (this.ptrs.size === 1) {
      this.moved = false;
      this.multi = false;
      this.lastPaint = '';
      if (this.brush()) this.paint(e.clientX, e.clientY);
    } else if (this.ptrs.size === 2) {
      this.multi = true;
      this.pinch = this.pinchState();
    }
  }

  private pinchState(): { d: number; a: number; mx: number; my: number } {
    const [a, b] = [...this.ptrs.values()];
    return { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }

  private move(e: PointerEvent): void {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    const iso = this.app.engine.iso;
    if (this.ptrs.size >= 2 && this.pinch) {
      const n = this.pinchState();
      const f = this.pinch.d / n.d;
      iso.zoomBy(f);
      let da = n.a - this.pinch.a;
      if (da > Math.PI) da -= Math.PI * 2;
      if (da < -Math.PI) da += Math.PI * 2;
      if (Math.abs(da) < 0.5) iso.rotateBy(-da, false);
      iso.panPixels(n.mx - this.pinch.mx, n.my - this.pinch.my, this.app.engine.height);
      this.pinch = n;
      this.moved = true;
      return;
    }
    if (!this.moved && Math.hypot(p.x - p.x0, p.y - p.y0) > TAP_SLOP) this.moved = true;
    if (!this.moved) return;
    if (e.pointerType === 'mouse' && (p.button === 2 || e.buttons === 2)) {
      iso.rotateBy(-dx * 0.008, false);
      return;
    }
    if (this.brush() && !this.multi) { this.paint(e.clientX, e.clientY); return; }
    iso.panPixels(dx, dy, this.app.engine.height);
  }

  private up(e: PointerEvent): void {
    const p = this.ptrs.get(e.pointerId);
    this.ptrs.delete(e.pointerId);
    if (!p) return;
    if (this.ptrs.size === 1) { this.pinch = null; return; }
    if (this.ptrs.size > 0) return;
    this.pinch = null;
    const iso = this.app.engine.iso;
    if (this.multi) {
      // settle rotation on the nearest 45° after a twist
      const step = Math.PI / 4;
      iso.yawGoal = Math.round(iso.yaw / step) * step;
      return;
    }
    if (e.pointerType === 'mouse' && p.button === 2) {
      const step = Math.PI / 4;
      iso.yawGoal = Math.round(iso.yaw / step) * step;
      return;
    }
    if (!this.moved && !this.brush()) this.tap(e.clientX, e.clientY);
  }

  private cancel(e: PointerEvent): void {
    this.ptrs.delete(e.pointerId);
    if (this.ptrs.size < 2) this.pinch = null;
  }

  /** Screen point -> tile, honouring rock tops (which sit WALL_H above the floor). */
  pickTile(sx: number, sy: number): { x: number; y: number; world: THREE.Vector3 } | null {
    const eng = this.app.engine;
    const s = this.app.game.s;
    const top = eng.pick(sx, sy, WALL_H);
    if (top) {
      const x = Math.floor(top.x), y = Math.floor(top.z);
      if (x >= 0 && y >= 0 && x < W && y < H && s.tiles[y * W + x] !== Tile.Floor) return { x, y, world: top };
    }
    const floor = eng.pick(sx, sy, 0);
    if (!floor) return null;
    return { x: Math.floor(floor.x), y: Math.floor(floor.z), world: floor };
  }

  private tap(sx: number, sy: number): void {
    const t = this.pickTile(sx, sy);
    if (!t) return;
    this.app.tapTile(t.x, t.y, t.world);
  }

  private paint(sx: number, sy: number): void {
    const t = this.pickTile(sx, sy);
    if (!t) return;
    const k = t.x + ',' + t.y;
    if (k === this.lastPaint) return;
    this.lastPaint = k;
    this.app.tapTile(t.x, t.y, t.world, true);
  }
}
