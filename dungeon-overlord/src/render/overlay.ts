// 2D canvas over the WebGL view: HP / mana bars, status pips, damage numbers, combo
// call-outs and unit labels. Kept sparse so the battle stays readable on a phone.
import * as THREE from 'three';
import type { App } from '../app/app';
import { STATUS_INFO } from '../game/data';
import type { Engine } from './engine';

interface Floater {
  x: number; y: number; z: number;
  text: string;
  color: string;
  size: number;
  t: number;
  life: number;
  vy: number;
  bold: boolean;
  key?: number;
  amount?: number;
  stroke?: string;
}

const TITLE_FONT = '"Cinzel","Trajan Pro",Georgia,serif';
const BODY_FONT = '"Kanit","Sukhumvit Set","Thonburi",system-ui,sans-serif';
const DMG_COLOR: Record<string, string> = { phys: '#ffffff', magic: '#d6a8ff', true: '#ffe08a' };

export class Overlay {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private engine: Engine;
  private floaters: Floater[] = [];
  private dpr = 1;
  private v = new THREE.Vector3();
  private w = 1;
  private h = 1;

  constructor(canvas: HTMLCanvasElement, engine: Engine) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.engine = engine;
  }

  resize(w: number, h: number): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w; this.h = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
  }

  clear(): void { this.floaters = []; }

  // ---------------------------------------------------------------- floaters

  damage(key: number, x: number, y: number, z: number, amount: number, type: string, crit: boolean, dot: boolean, toMonster: boolean): void {
    if (amount < 0.5) return;
    if (dot) {
      // merge damage-over-time ticks per unit
      const f = this.floaters.find((q) => q.key === key && q.t < 0.35 && q.amount !== undefined && !q.bold);
      if (f) { f.amount! += amount; f.text = String(Math.round(f.amount!)); return; }
    }
    if (this.floaters.length > 60) this.floaters.shift();
    const color = toMonster ? (dot ? '#ff9a7a' : '#ff6a5a') : dot ? '#b6ff8a' : crit ? '#ffd23a' : DMG_COLOR[type] ?? '#fff';
    this.floaters.push({
      x: x + (Math.random() - 0.5) * 0.3, y, z: z + (Math.random() - 0.5) * 0.3, text: String(Math.round(amount)) + (crit ? '!' : ''),
      color, size: crit ? 20 : dot ? 12 : 15, t: 0, life: crit ? 1.0 : 0.8, vy: crit ? 46 : 36, bold: crit, key, amount, stroke: crit ? '#5a2200' : undefined,
    });
  }

  heal(x: number, y: number, z: number, amount: number): void {
    if (amount < 1) return;
    this.floaters.push({ x, y, z, text: '+' + Math.round(amount), color: '#7dff8a', size: 13, t: 0, life: 0.8, vy: 30, bold: false });
  }

  text(x: number, y: number, z: number, text: string, color: string, size = 14, life = 1.1): void {
    this.floaters.push({ x, y, z, text, color, size, t: 0, life, vy: 24, bold: true, stroke: '#000' });
  }

  combo(name: string, x: number, z: number): void {
    const color = name === 'SHATTER' ? '#9fe8ff' : name === 'COMBUSTION' ? '#ff9a3a' : '#c8b0ff';
    this.floaters.push({ x, y: 1.6, z, text: name + '!', color, size: 22, t: 0, life: 1.3, vy: 20, bold: true, stroke: '#1a0820' });
  }

  // ---------------------------------------------------------------- frame

  draw(app: App, dt: number): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (app.mode === 'menu') return;
    const zoom = this.engine.iso.zoom;
    const scale = THREE.MathUtils.clamp(12 / zoom, 0.7, 1.35);

    if (app.mode === 'combat' && app.sim) this.drawCombat(app, scale);
    else if (app.mode === 'build') this.drawBuild(app, scale);

    // floaters
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.t += dt;
      if (f.t >= f.life) { this.floaters.splice(i, 1); continue; }
      const p = this.engine.project(this.v.set(f.x, f.y, f.z));
      const k = f.t / f.life;
      const pop = f.bold ? 1 + Math.max(0, 0.35 - f.t) * 1.6 : 1;
      const sz = f.size * pop * Math.max(0.8, scale);
      const yy = p.y - f.vy * Math.sqrt(k) * 1.1;
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      ctx.font = `${f.bold ? 800 : 700} ${sz}px ${f.size >= 20 ? TITLE_FONT : BODY_FONT}`;
      ctx.lineWidth = f.bold ? 4 : 3;
      ctx.strokeStyle = f.stroke ?? 'rgba(0,0,0,0.85)';
      ctx.strokeText(f.text, p.x, yy);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, p.x, yy);
    }
    ctx.globalAlpha = 1;
  }

  private bar(x: number, y: number, w: number, h: number, frac: number, color: string, back = 'rgba(10,6,12,0.85)', extra = 0, extraColor = '#fff'): void {
    const ctx = this.ctx;
    ctx.fillStyle = back;
    ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, frac)), h);
    if (extra > 0) {
      ctx.fillStyle = extraColor;
      ctx.globalAlpha = 0.75;
      ctx.fillRect(x - w / 2 + w * Math.min(1, frac), y, w * Math.min(1 - Math.min(1, frac), extra), h);
      ctx.globalAlpha = 1;
    }
  }

  private drawCombat(app: App, scale: number): void {
    const sim = app.sim!;
    const ctx = this.ctx;
    const sel = app.sel.kind === 'unit' ? app.sel.id : -1;
    for (const v of app.units.list()) {
      const u = v.u;
      if (!u || !u.alive) continue;
      const stealthed = u.side === 1 && u.statuses.some((s) => s.type === 'stealth');
      const important = u.boss || u.variant !== 'normal' || u.id === sel;
      if (u.hp >= u.maxHp && !important && !u.statuses.length) continue;
      const p = this.engine.project(this.v.set(v.x, v.h + 0.18, v.z));
      const big = u.boss || u.variant === 'hero';
      const w = (big ? 44 : u.variant === 'elite' ? 34 : 26) * scale;
      const hh = Math.max(3, (big ? 5 : 4) * scale);
      ctx.globalAlpha = stealthed ? 0.45 : 1;
      if (u.hp < u.maxHp || important) {
        const shield = u.statuses.find((s) => s.type === 'shield');
        const col = u.side === 0 ? (u.kind === 'summon' ? '#7ad0a0' : '#4ee07a') : u.variant === 'hero' ? '#ffb02e' : '#ff4a3a';
        this.bar(p.x, p.y, w, hh, u.hp / u.maxHp, col, undefined, shield ? shield.mag / u.maxHp : 0, '#fff4c0');
        if (u.maxMana > 0 && (important || u.mana > 0)) this.bar(p.x, p.y + hh + 2, w, Math.max(2, hh * 0.5), u.mana / u.maxMana, '#5aa8ff');
      }
      // labels
      if (u.variant === 'hero' || u.boss) {
        ctx.font = `700 ${Math.round(11 * scale)}px ${TITLE_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.9)';
        const label = u.boss ? '♛ ' + u.name : u.name;
        ctx.strokeText(label, p.x, p.y - 3);
        ctx.fillStyle = u.boss ? '#ff8ad8' : '#ffd66a';
        ctx.fillText(label, p.x, p.y - 3);
      } else if (u.variant === 'elite') {
        ctx.font = `700 ${Math.round(9 * scale)}px ${TITLE_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = '#d6a0ff';
        ctx.fillText('ELITE', p.x, p.y - 2);
      }
      // status pips
      let ix = p.x - w / 2;
      const iy = p.y + hh + (u.maxMana > 0 ? 6 : 4) + 3;
      const seen = new Set<string>();
      for (const s of u.statuses) {
        if (seen.has(s.type) || seen.size >= 5) continue;
        seen.add(s.type);
        const info = STATUS_INFO[s.type];
        if (!info) continue;
        const r = 3.2 * scale;
        ctx.beginPath();
        ctx.arc(ix + r, iy + r, r, 0, Math.PI * 2);
        ctx.fillStyle = info.color;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = info.debuff ? 'rgba(0,0,0,0.9)' : 'rgba(255,255,255,0.9)';
        ctx.stroke();
        if (s.stacks > 1) {
          ctx.font = `700 ${Math.round(8 * scale)}px ${BODY_FONT}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#fff';
          ctx.fillText(String(s.stacks), ix + r * 2 + 0.5, iy + r);
          ix += 5 * scale;
        }
        ix += r * 2 + 2;
      }
      ctx.globalAlpha = 1;
    }
    // doors
    for (const d of sim.doors) {
      if (d.broken || d.hp >= d.maxHp) continue;
      const p = this.engine.project(this.v.set(d.x, 1.55, d.y));
      this.bar(p.x, p.y, 30 * scale, 4 * scale, d.hp / d.maxHp, '#d8a04a');
    }
    // traps being disarmed
    for (const t of sim.traps) {
      if (!t.disarming || t.disabled) continue;
      const p = this.engine.project(this.v.set(t.x, 0.9, t.y));
      const prog = (t.disarming.act?.t ?? 0) / (t.disarming.act?.dur || 1);
      this.bar(p.x, p.y, 26 * scale, 4 * scale, prog, '#ffd27a');
      ctx.font = `700 ${Math.round(10 * scale)}px ${BODY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#ffd27a';
      ctx.fillText('ปลดกับดัก…', p.x, p.y - 2);
    }
    // core bar above the crystal when hurt
    const c = sim.core;
    if (c.hp < c.maxHp) {
      const p = this.engine.project(this.v.set(c.x, app.dungeon.coreTop() + 0.5, c.y));
      this.bar(p.x, p.y, 70 * scale, 6 * scale, c.hp / c.maxHp, '#c070ff');
    }
  }

  private drawBuild(app: App, scale: number): void {
    const ctx = this.ctx;
    // selected monster: name + level tag
    if (app.sel.kind !== 'monster') return;
    const id = app.sel.id;
    const v = app.units.list().find((q) => q.inst?.id === id);
    if (!v || !v.inst) return;
    const p = this.engine.project(this.v.set(v.x, v.h + 0.2, v.z));
    ctx.font = `700 ${Math.round(12 * scale)}px ${BODY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    const t = `Lv.${v.inst.level}`;
    ctx.strokeText(t, p.x, p.y);
    ctx.fillStyle = '#ffe2a0';
    ctx.fillText(t, p.x, p.y);
  }
}
