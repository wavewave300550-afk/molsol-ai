// Turns combat-sim events into animation, VFX, floating numbers, sound and announcements.
import * as THREE from 'three';
import type { SfxName } from '../audio/api';
import type { Sim, SimEvent, Unit } from '../combat/sim';
import { ENTRANCE } from '../game/data';
import type { App } from './app';

const STATUS_SFX: Partial<Record<string, SfxName>> = {
  freeze: 'freeze', stun: 'smash', curse: 'curse', silence: 'curse', stealth: 'stealth', stone: 'stone', shield: 'shield', taunt: 'roar_construct',
};

const RACE_ROAR: Record<string, SfxName> = {
  undead: 'roar_undead', demon: 'roar_demon', construct: 'roar_construct', slime: 'roar_slime', beast: 'roar_beast', dragon: 'roar_dragon',
};

const MELEE_SFX: Record<string, SfxName> = {
  undead: 'slash', demon: 'slash', construct: 'smash', slime: 'acid', beast: 'bite', dragon: 'bite',
};

const ADV_ATTACK_SFX: Record<string, SfxName> = {
  knight: 'slash', warrior: 'slash', assassin: 'slash', archer: 'arrow', mage: 'bolt', priest: 'holy', paladin: 'smash', rogue: 'slash',
};

const MON_RANGED_SFX: Record<string, SfxName> = {
  imp: 'fireball', lich: 'ice', wyvern: 'acid', poisonslime: 'acid', drake: 'fire', ancientdragon: 'fire', acidslime: 'acid',
};

export class Presenter {
  private app: App;
  private lastSfx = new Map<string, number>();
  private sfxBudget = 0;
  private coreWarned = false;
  private coreHitT = 0;

  constructor(app: App) { this.app = app; }

  reset(): void {
    this.lastSfx.clear();
    this.coreWarned = false;
    this.app.overlay.clear();
  }

  begin(sim: Sim): void {
    this.reset();
    this.app.vfx.clear();
    this.app.vfx.coreTop = this.app.dungeon.coreTop();
    // consume the opening announcement right away
    this.consume(sim);
  }

  // ---------------------------------------------------------------- audio helpers

  private play(name: SfxName, x: number, z: number, minGap = 0.06, volume = 1, pitch = 1): void {
    const now = performance.now() / 1000;
    const last = this.lastSfx.get(name) ?? 0;
    if (now - last < minGap) return;
    if (this.sfxBudget > 14) return;
    this.sfxBudget++;
    this.lastSfx.set(name, now);
    const eng = this.app.engine;
    const p = eng.project(new THREE.Vector3(x, 0.5, z));
    const on = p.x > -40 && p.x < eng.width + 40 && p.y > -40 && p.y < eng.height + 40;
    const pan = THREE.MathUtils.clamp((p.x / eng.width) * 2 - 1, -1, 1) * 0.6;
    this.app.sfx(name, { pan, volume: volume * (on ? 1 : 0.35), pitch: pitch * (0.94 + Math.random() * 0.12) });
  }

  private shake(a: number): void { if (this.app.settings.shake) this.app.engine.iso.shake(a); }

  // ---------------------------------------------------------------- events

  consume(sim: Sim): void {
    const app = this.app;
    this.sfxBudget = Math.max(0, this.sfxBudget - 1.5);
    this.coreHitT = Math.max(0, this.coreHitT - 0.016);
    const evs = sim.events;
    for (let i = 0; i < evs.length; i++) this.handle(sim, evs[i]);
    evs.length = 0;
    app.vfx.syncProjectiles(sim);
    app.vfx.syncZones(sim, app.paused ? 0 : 0.016 * app.speed);
  }

  private vis(u: Unit) { return this.app.units.get(u) ?? this.app.units.ensure(u); }

  private handle(sim: Sim, e: SimEvent): void {
    const app = this.app;
    const vfx = app.vfx;
    const ov = app.overlay;
    switch (e.t) {
      case 'spawn': {
        const v = this.vis(e.u);
        if (e.u.kind === 'adv') {
          vfx.rising(e.u.x, e.u.y, e.u.variant === 'hero' ? 0xffd36a : e.u.variant === 'elite' ? 0xc08aff : 0xbfd8ff, 0.4, e.u.variant === 'normal' ? 8 : 20);
          if (e.u.variant === 'hero') { vfx.flare(e.u.x, 1, e.u.y, 0xffd36a, 2.5, 0.6); vfx.light(e.u.x, 1.2, e.u.y, 0xffd36a, 5, 0.8); }
        }
        void v;
        break;
      }
      case 'attack': {
        const v = this.vis(e.u);
        const dur = e.u.act?.dur ?? 0.5;
        v.model.play('attack', THREE.MathUtils.clamp(0.5 / dur, 0.7, 2.6));
        const u = e.u;
        let s: SfxName;
        if (u.kind === 'adv') s = ADV_ATTACK_SFX[u.key] ?? 'slash';
        else if (e.ranged) s = MON_RANGED_SFX[u.key] ?? 'bolt';
        else s = MELEE_SFX[u.race ?? 'undead'] ?? 'slash';
        this.play(s, u.x, u.y, 0.07, 0.55);
        break;
      }
      case 'cast': {
        const v = this.vis(e.u);
        const dur = e.u.act?.dur ?? 0.85;
        v.model.play('skill', THREE.MathUtils.clamp(0.85 / dur, 0.6, 2.2));
        const u = e.u;
        const color = u.side === 0 ? '#9dffcf' : u.variant === 'hero' ? '#ffd36a' : '#ffb0a0';
        ov.text(u.x, v.h + 0.55, u.y, e.name, color, 12, 1.2);
        if (u.side === 0 && u.race) this.play(RACE_ROAR[u.race], u.x, u.y, 0.5, 0.5);
        vfx.flare(u.x, v.h * 0.6, u.y, u.side === 0 ? 0x7dffcf : 0xffe0a0, 1.2, 0.35);
        break;
      }
      case 'dmg': {
        const u = e.u;
        const v = app.units.get(u);
        if (!v) break;
        const h = v.h;
        if (app.settings.damageNumbers) ov.damage(u.id, u.x, h + 0.25, u.y, e.amount, e.type, e.crit, e.dot, u.side === 0);
        if (!e.dot) {
          v.model.flash(e.type === 'magic' ? 0xc08aff : e.type === 'true' ? 0xffe08a : 0xffffff, e.crit ? 1 : 0.7);
          if (e.amount > u.maxHp * 0.05 && !u.act) v.model.play('hit');
          vfx.burst(u.x, h * 0.55, u.y, e.type === 'magic' ? 0xc08aff : 0xfff0d0, e.crit ? 10 : 5, 2.2, 0.08, 0.25);
          this.play(e.crit ? 'crit' : e.type === 'magic' ? 'hitMagic' : 'hitPhys', u.x, u.y, 0.05, e.crit ? 0.8 : 0.45);
          if (e.crit && (u.boss || u.variant === 'hero')) this.shake(0.08);
        }
        break;
      }
      case 'heal': {
        const u = e.u;
        const v = app.units.get(u);
        if (!v) break;
        if (app.settings.damageNumbers && e.amount >= 2) ov.heal(u.x, v.h + 0.3, u.y, e.amount);
        v.model.flash(0x6aff8a, 0.5);
        vfx.rising(u.x, u.y, 0x8aff9a, u.radius + 0.1, 4, 1.2);
        break;
      }
      case 'shielded': {
        const v = app.units.get(e.u);
        if (!v) break;
        if (app.settings.damageNumbers) ov.text(e.u.x, v.h + 0.3, e.u.y, 'BLOCK', '#fff4c0', 11, 0.7);
        this.play('block', e.u.x, e.u.y, 0.1, 0.5);
        break;
      }
      case 'status': {
        const u = e.u;
        const v = app.units.get(u);
        if (!v) break;
        const h = v.h;
        switch (e.status) {
          case 'freeze': vfx.shards(u.x, u.y, 0xc8f4ff, 12); v.model.flash(0x8fe8ff, 0.9); break;
          case 'stun': vfx.burst(u.x, h + 0.1, u.y, 0xffe066, 8, 1.5, 0.08, 0.4); break;
          case 'burn': vfx.burst(u.x, h * 0.5, u.y, 0xff7a1a, 8, 1.6, 0.12, 0.4, -2); break;
          case 'poison': vfx.burst(u.x, h * 0.5, u.y, 0x8dff3a, 6, 1.2, 0.1, 0.5, -1); break;
          case 'curse': vfx.rising(u.x, u.y, 0xb04aff, u.radius + 0.2, 10, 1); break;
          case 'slow': vfx.ringBurst(u.x, u.y, 0x7ab8ff, 0.6, 0.4); break;
          case 'armorbreak': vfx.burst(u.x, h * 0.6, u.y, 0xff9a5a, 8, 2, 0.07, 0.4, 6); break;
          case 'shield': vfx.bubble(app.units.anchor(u), 0xfff0a0, Math.max(0.45, v.r * 1.5), 3); break;
          case 'stealth': vfx.cloud(u.x, u.y, 0x3a3048, 0.6, 6); break;
          case 'haste': vfx.streak(u.x - 0.3, u.y, u.x + 0.3, u.y, 0xffffa0, 0.4, 6); break;
          case 'rage': v.model.flash(0xff3a2a, 0.8); break;
          case 'stone': v.model.flash(0xc8c8c8, 1); break;
        }
        const s = STATUS_SFX[e.status];
        if (s) this.play(s, u.x, u.y, 0.15, 0.5);
        break;
      }
      case 'death': {
        const u = e.u;
        const v = app.units.get(u);
        this.play(u.side === 0 ? 'death' : 'advDeath', u.x, u.y, 0.08, 0.7);
        vfx.dust(u.x, u.y, u.side === 0 ? 0x5a4a58 : 0x6a5a48, 8);
        if (u.boss || u.variant === 'hero') { this.shake(0.18); vfx.flare(u.x, 0.8, u.y, u.side === 0 ? 0xff6ad8 : 0xffd36a, 3, 0.6); }
        if (app.sel.kind === 'unit' && app.sel.id === u.id) app.select({ kind: 'none' });
        void v;
        break;
      }
      case 'revive': {
        this.play('revive', e.u.x, e.u.y, 0.2, 0.7);
        vfx.rising(e.u.x, e.u.y, 0x7dffb2, 0.5, 18, 1.8);
        break;
      }
      case 'fx': this.fx(sim, e); break;
      case 'trap': {
        const t = e.trap;
        const m = app.dungeon.traps.get(t.inst.id)?.model;
        m?.trigger();
        const x = t.x, z = t.y;
        switch (t.def.id) {
          case 'spike': vfx.dust(x, z, 0x8a7a68, 5); vfx.burst(x, 0.3, z, 0xffffff, 5, 1.5, 0.06, 0.25); this.play('trapSpike', x, z, 0.08, 0.8); break;
          case 'poison': vfx.cloud(x, z, 0x5aa020, t.def.radius, 12); vfx.burst(x, 0.2, z, 0x9dff3a, 10, 1.5, 0.1, 0.6, -1); this.play('trapVent', x, z, 0.15, 0.8); break;
          case 'flame': vfx.column(x, z, 0xff6a1a, 1.4, 0.35); this.play('fire', x, z, 0.12, 0.9); break;
          case 'frost': vfx.nova(x, z, t.def.radius, 0x8fe8ff); this.play('trapRune', x, z, 0.12, 0.8); this.play('ice', x, z, 0.12, 0.6); break;
          case 'lightning': this.play('trapTower', x, z, 0.12, 0.8); this.play('lightning', x, z, 0.08, 0.8); break;
          case 'gravity': this.play('gravity', x, z, 0.15, 0.9); break;
          case 'curse': vfx.ringBurst(x, z, 0xb04aff, t.def.radius, 0.6); vfx.rising(x, z, 0xb04aff, 0.4, 14, 2); this.play('trapTotem', x, z, 0.15, 0.8); break;
          case 'healing': vfx.ringBurst(x, z, 0x7dff8a, t.def.radius, 0.6); vfx.rising(x, z, 0x9dffb0, t.def.radius * 0.7, 18, 1.4); this.play('heal', x, z, 0.2, 0.6); break;
        }
        break;
      }
      case 'trapReveal': {
        app.dungeon.traps.get(e.trap.inst.id)?.model.setRevealed(true);
        app.overlay.text(e.trap.x, 0.9, e.trap.y, '!', '#ffd27a', 18, 0.8);
        break;
      }
      case 'trapDisarm': {
        app.dungeon.traps.get(e.trap.inst.id)?.model.setDisabled(true);
        vfx.burst(e.trap.x, 0.3, e.trap.y, 0xffd27a, 14, 2, 0.08, 0.5, 5);
        this.play('disarm', e.trap.x, e.trap.y, 0.1, 0.9);
        break;
      }
      case 'door': {
        const d = app.dungeon.doors.get(e.door.inst.id)?.model;
        d?.setHp(Math.max(0, e.door.hp / e.door.maxHp));
        if (e.broken) {
          d?.break();
          vfx.dust(e.door.x, e.door.y, 0x8a6a48, 16);
          this.play('doorBreak', e.door.x, e.door.y, 0.1, 1);
          this.shake(0.12);
          app.ui.toast('ประตูถูกพังแล้ว!', 'error');
        } else {
          this.play('doorBash', e.door.x, e.door.y, 0.25, 0.7);
          vfx.burst(e.door.x, 0.7, e.door.y, 0xd8b080, 4, 1.5, 0.06, 0.3, 6);
        }
        break;
      }
      case 'core': {
        const core = app.dungeon.core;
        const c = sim.core;
        core?.pulse();
        core?.setHp(Math.max(0, c.hp / c.maxHp));
        if (app.settings.damageNumbers) ov.damage(-1, c.x, app.dungeon.coreTop() + 0.2, c.y, e.amount, 'phys', false, false, true);
        if (this.coreHitT <= 0) { this.coreHitT = 0.25; this.play('coreHit', c.x, c.y, 0.2, 0.8); this.shake(0.06); }
        if (!this.coreWarned && c.hp < c.maxHp * 0.35) {
          this.coreWarned = true;
          app.ui.announce('แกนดันเจี้ยนกำลังถูกทำลาย!', 'Dungeon Core อยู่ในอันตราย', 'warn');
          this.play('coreAlarm', c.x, c.y, 1, 1);
        }
        break;
      }
      case 'combo': {
        ov.combo(e.name, e.x, e.y);
        const col = e.name === 'SHATTER' ? 0x9fe8ff : e.name === 'COMBUSTION' ? 0xff8a2a : 0xb8a0ff;
        vfx.flare(e.x, 0.8, e.y, col, 2.2, 0.4);
        this.play('combo', e.x, e.y, 0.2, 0.9);
        break;
      }
      case 'text': ov.text(e.x, 1.3, e.y, e.text, e.color, 13, 1.2); break;
      case 'sfx': this.play(e.name as SfxName, e.x, e.y, 0.06, 0.85); break;
      case 'announce': {
        app.ui.announce(e.text, e.sub, e.kind);
        if (e.kind === 'hero') {
          this.app.engine.iso.focus(ENTRANCE.x + 0.5, ENTRANCE.y + 3);
          this.shake(0.15);
        }
        break;
      }
    }
  }

  private fx(sim: Sim, e: Extract<SimEvent, { t: 'fx' }>): void {
    const app = this.app;
    const vfx = app.vfx;
    const c = e.color ?? 0xffffff;
    const r = e.r ?? 1;
    const hOf = (u?: Unit) => (u ? (app.units.get(u)?.h ?? 1) : 1);
    switch (e.kind) {
      case 'explosion': vfx.explosion(e.x, e.y, r, c); this.shake(0.1 * Math.min(2, r)); break;
      case 'nova': vfx.nova(e.x, e.y, r, c); break;
      case 'slam': vfx.slam(e.x, e.y, r, c); this.shake(0.12); break;
      case 'meteor': vfx.meteor(e.x, e.y, r, c, r > 1.2 ? 0.55 : 0.45); break;
      case 'cataclysm':
        vfx.runeCircle(e.x, e.y, c, r, 1.2);
        vfx.meteor(e.x, e.y, r * 0.8, c, 0.8);
        this.shake(0.1);
        break;
      case 'breath': {
        const m = e.u ? app.units.muzzle(e.u) : new THREE.Vector3(e.x, 0.8, e.y);
        vfx.breath(m.x, m.y, m.z, e.dir ?? 0, r, c);
        break;
      }
      case 'leap':
      case 'charge':
      case 'strafe':
        vfx.streak(e.x, e.y, e.x2 ?? e.x, e.y2 ?? e.y, c, e.kind === 'strafe' ? 1.2 : 0.5, e.kind === 'charge' ? 30 : 20);
        if (e.kind === 'charge') vfx.dust(e.x, e.y, 0x8a7a68, 8);
        if (e.kind === 'strafe') {
          // acid rain along the line
          for (let i = 0; i <= 6; i++) {
            const k = i / 6;
            vfx.burst(e.x + ((e.x2 ?? e.x) - e.x) * k, 0.2, e.y + ((e.y2 ?? e.y) - e.y) * k, c, 4, 1.5, 0.1, 0.5, 4);
          }
        }
        break;
      case 'teleport':
        vfx.cloud(e.x, e.y, 0x3a2850, 0.7, 8);
        vfx.streak(e.x, e.y, e.x2 ?? e.x, e.y2 ?? e.y, c, 0.6, 14);
        vfx.flare(e.x2 ?? e.x, 0.6, e.y2 ?? e.y, c, 1.4, 0.3);
        break;
      case 'taunt':
      case 'howl':
      case 'shieldwall':
        vfx.ringBurst(e.x, e.y, c, r, 0.6);
        vfx.ringBurst(e.x, e.y, c, r * 0.6, 0.45);
        if (e.kind === 'shieldwall' && e.u) vfx.bubble(app.units.anchor(e.u), c, 0.8, 1.6);
        break;
      case 'holy':
        vfx.ringBurst(e.x, e.y, c, r, 0.7);
        vfx.groundGlow(e.x, e.y, c, r, 0.9, 0.5);
        vfx.rising(e.x, e.y, c, r * 0.6, 24, 1.6);
        vfx.light(e.x, 1.2, e.y, c, 5, 0.6);
        break;
      case 'whirlwind': vfx.whirl(e.x, e.y, r, c, e.u ? app.units.anchor(e.u) : undefined); break;
      case 'splash': vfx.burst(e.x, 0.2, e.y, c, 14, 2.4, 0.12, 0.5, 5); vfx.groundGlow(e.x, e.y, c, r, 0.6, 0.5); break;
      case 'chain':
      case 'healbeam': {
        const a = e.u ? app.units.muzzle(e.u) : new THREE.Vector3(e.x, 1, e.y);
        const bh = e.u2 ? hOf(e.u2) * 0.55 : 0.6;
        const b = new THREE.Vector3(e.x2 ?? e.x, bh, e.y2 ?? e.y);
        vfx.beam(a, b, e.kind === 'healbeam' ? 0xa8ffb0 : c, e.kind === 'healbeam' ? 0.05 : 0.08, 0.4, e.kind === 'chain' ? 0.08 : 0);
        if (e.kind === 'healbeam') vfx.rising(b.x, b.z, 0xa8ffb0, 0.3, 6, 1.2);
        break;
      }
      case 'lightning': {
        const y1 = Math.abs(e.x - Math.floor(e.x) - 0.5) < 0.01 && Math.abs(e.y - Math.floor(e.y) - 0.5) < 0.01 ? 1.5 : 0.7;
        vfx.lightning(e.x, y1, e.y, e.x2 ?? e.x, 0.6, e.y2 ?? e.y);
        break;
      }
      case 'gravity': vfx.implode(e.x, e.y, r, 0x9a6aff); break;
      case 'wrath':
        vfx.explosion(e.x, e.y, 2.2, 0xff3a5a);
        vfx.ringBurst(e.x, e.y, 0xff6a8a, r, 0.9);
        this.shake(0.35);
        this.play('explosion', e.x, e.y, 0.1, 1);
        break;
      case 'impact': vfx.burst(e.x, hOf(e.u) * 0.55, e.y, c, 6, 2, 0.08, 0.25); break;
      case 'raise': vfx.rising(e.x, e.y, 0x7dffb2, 0.4, 14, 1.4); vfx.groundGlow(e.x, e.y, 0x5aff9a, 0.6, 0.8, 0.6); break;
      case 'splat': vfx.burst(e.x, 0.2, e.y, 0x9dff3a, 10, 1.8, 0.1, 0.5, 5); break;
      case 'cleanse': vfx.rising(e.x, e.y, 0xffffff, 0.4, 14, 1.6); break;
      case 'soul': {
        const cw = app.dungeon.coreWorld();
        vfx.soul(e.x, e.y, cw.x, cw.z);
        break;
      }
      case 'shield': if (e.u) vfx.bubble(app.units.anchor(e.u), 0xfff0a0, 0.6, 2); break;
      default: vfx.flare(e.x, 0.6, e.y, c, 1.2, 0.3);
    }
    void sim;
  }
}
