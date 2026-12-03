import * as THREE from 'three';
import type { Entity } from '../entities/Entity';
import type { SpellContext, SpellDef } from '../content/types';
import { Shape } from '../fx/Particles';

/**
 * Arcane spell set used by the starter grimoire. Spells read their colours
 * from the casting grimoire's theme, so another grimoire can reuse them with
 * a different look, or ship its own SpellDefs.
 */

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const hits: Entity[] = [];

const icon = (body: string) =>
  `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

/** Cast origin: the grimoire, unless it is clipping into a wall. */
function origin(ctx: SpellContext, y = 1.3): THREE.Vector3 {
  const o = ctx.origin;
  const col = ctx.world.collision;
  if (col.isBlocked(o.x, o.z) || !col.lineOfSight(ctx.caster.position.x, ctx.caster.position.z, o.x, o.z)) {
    return new THREE.Vector3(ctx.caster.position.x + ctx.direction.x * 0.4, y, ctx.caster.position.z + ctx.direction.z * 0.4);
  }
  return new THREE.Vector3(o.x, y, o.z);
}

/** Direction from a point toward the soft-locked target, else the aim direction. */
function aimFrom(ctx: SpellContext, from: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  if (ctx.target && ctx.target.alive) {
    out.set(ctx.target.position.x - from.x, 0, ctx.target.position.z - from.z);
    if (out.lengthSq() > 0.04) return out.normalize();
  }
  if (ctx.aimPoint) {
    out.set(ctx.aimPoint.x - from.x, 0, ctx.aimPoint.z - from.z);
    // only trust the aim point if it's in front of the caster
    if (out.lengthSq() > 1 && out.x * ctx.direction.x + out.z * ctx.direction.z > 0) return out.normalize();
  }
  return out.copy(ctx.direction);
}

/* -------------------------------------------------------------------------- */

export const ArcaneBolt: SpellDef = {
  id: 'arcane-bolt',
  name: 'Arcane Bolt',
  description: 'Rapid seeking bolts. Every third bolt is empowered.',
  icon: icon('<path d="M8 40 L30 18"/><path d="M24 12 L36 12 L36 24"/><circle cx="36" cy="12" r="3" fill="currentColor"/><path d="M12 30 l-4 2 M18 36 l-2 4" stroke-width="2"/>'),
  cooldown: 0,
  windup: 0,
  recovery: 0.17,
  comboRecovery: [0.16, 0.16, 0.32],
  combo: 3,
  moveMultiplier: 0.72,
  range: 17,
  autoRepeat: true,
  release(ctx) {
    const { world, grimoire } = ctx;
    const empowered = ctx.comboIndex === 2;
    const from = origin(ctx);
    const dir = aimFrom(ctx, from, tmp);
    const th = grimoire.theme;
    world.projectiles.spawn({
      team: 'player',
      source: ctx.caster,
      position: from,
      direction: dir,
      speed: empowered ? 26 : 24,
      damage: empowered ? 20 : 10,
      radius: empowered ? 0.45 : 0.32,
      life: 0.75,
      element: grimoire.element,
      knockback: empowered ? 7 : 1.5,
      hitStop: empowered ? 0.035 : 0,
      shake: empowered ? 0.12 : 0.04,
      homing: ctx.target ? { target: ctx.target, turnRate: 6 } : undefined,
      style: {
        color: th.glow,
        core: th.glowAlt,
        size: empowered ? 0.22 : 0.14,
        glowSize: empowered ? 1.5 : 0.95,
        trailWidth: empowered ? 0.3 : 0.18,
        trailSegments: 12,
        sparkleRate: empowered ? 40 : 18,
        impact: empowered ? 16 : 8,
        form: empowered ? 'shard' : 'orb',
      },
      onHit: (_p, target) => world.game.audio.play('boltHit', { pitch: empowered ? 0.8 : 1, pan: panOf(world, target) }),
    });
    world.fx.flash(from, th.glow, empowered ? 1.6 : 1.0, 0.12, 2.2);
    world.fx.burst(from, { count: empowered ? 8 : 4, color: th.glow, speed: 3, size: 0.18, life: 0.25, dir, dirBias: 0.6, shape: Shape.Sparkle });
    world.fx.light(from, th.glow, empowered ? 14 : 6, 6, 0.12);
    world.game.audio.play('bolt', { pitch: empowered ? 0.75 : 1 + ctx.comboIndex * 0.06 });
  },
};

/* -------------------------------------------------------------------------- */

export const RuneLance: SpellDef = {
  id: 'rune-lance',
  name: 'Rune Lance',
  description: 'Charge briefly, then fire a piercing lance of runes through every foe in a line.',
  icon: icon('<path d="M6 42 L40 8"/><path d="M40 8 L30 10 M40 8 L38 18"/><circle cx="16" cy="32" r="4"/><circle cx="26" cy="22" r="3"/>'),
  cooldown: 4,
  windup: 0.26,
  recovery: 0.24,
  moveMultiplier: 0.3,
  range: 15,
  begin(ctx) {
    const { world, grimoire } = ctx;
    const o = ctx.caster.book.root.position;
    world.fx.implode(o, grimoire.theme.glow, 1.4, 22, 0.26, 0.2);
    world.fx.runeCircle(ctx.caster.position, grimoire.theme.glow, 1.3, 0.55, 2.2, 3);
    world.game.audio.play('lanceCharge');
  },
  release(ctx) {
    const { world, grimoire } = ctx;
    const th = grimoire.theme;
    const from = origin(ctx, 1.3);
    const dir = aimFrom(ctx, from, tmp);
    const maxLen = 15;
    const len = Math.max(1, world.collision.raycast(from.x, from.z, dir.x, dir.z, maxLen, false));
    const to = tmp2.set(from.x + dir.x * len, from.y, from.z + dir.z * len);
    world.combat.hostilesOnSegment('player', from, to, 0.7, hits);
    for (const e of hits) {
      world.combat.deal(e, {
        amount: 42,
        source: ctx.caster,
        element: grimoire.element,
        knockback: 9,
        direction: dir.clone(),
        hitStop: 0.06,
        stagger: true,
        point: e.position.clone().setY(1.2),
      });
      world.fx.burst(tmp.copy(e.position).setY(1.2), { count: 16, color: th.glow, speed: 6, size: 0.3, life: 0.45, shape: Shape.Sparkle });
    }
    world.fx.beam(from, to, th.glow, 1.25, 0.38, th.glowAlt);
    world.fx.beam(from, to, th.glowAlt, 0.4, 0.22, 0xffffff);
    // rune sparks along the lance
    const steps = Math.ceil(len * 2);
    for (let i = 0; i < steps; i++) {
      const k = i / steps;
      world.fx.emit(from.x + (to.x - from.x) * k, from.y + (Math.random() - 0.5) * 0.3, from.z + (to.z - from.z) * k, th.glow, {
        vx: (Math.random() - 0.5) * 2,
        vy: Math.random() * 2,
        vz: (Math.random() - 0.5) * 2,
        life: 0.5 + Math.random() * 0.3,
        size: 0.28,
        sizeEnd: 0.02,
        intensity: 2.5,
        shape: Shape.Sparkle,
      });
    }
    world.fx.flash(from, th.glow, 2.4, 0.2, 2.6);
    world.fx.flash(to, th.glow, 2.8, 0.3, 2.4);
    world.fx.ring(to, th.glow, 1.8, 0.4, 0.1, 2.5);
    world.fx.light(from, th.glow, 30, 10, 0.25);
    world.game.cameraRig.addTrauma(0.22);
    world.game.audio.play('lance');
    // recoil
    ctx.caster.knock.addScaledVector(dir, -3);
  },
  cancel(ctx) {
    ctx.world.game.audio.stop('lanceCharge');
  },
};

/* -------------------------------------------------------------------------- */

export const ArcaneNova: SpellDef = {
  id: 'arcane-nova',
  name: 'Arcane Nova',
  description: 'Erupt in a ring of force that hurls foes back and erases nearby enemy magic.',
  icon: icon('<circle cx="24" cy="24" r="6" fill="currentColor"/><circle cx="24" cy="24" r="13"/><path d="M24 3 v5 M24 40 v5 M3 24 h5 M40 24 h5 M9 9 l4 4 M35 35 l4 4 M39 9 l-4 4 M9 39 l4 -4"/>'),
  cooldown: 7,
  windup: 0.16,
  recovery: 0.3,
  moveMultiplier: 0.2,
  range: 5,
  begin(ctx) {
    const { world, grimoire } = ctx;
    world.fx.implode(tmp.copy(ctx.caster.position).setY(1), grimoire.theme.glow, 2.5, 30, 0.18, 0.25);
    world.game.audio.play('novaCharge');
  },
  release(ctx) {
    const { world, grimoire, caster } = ctx;
    const th = grimoire.theme;
    const radius = 5.2;
    const c = caster.position;
    world.combat.hostilesInRadius('player', c, radius, hits);
    for (const e of hits) {
      const d = new THREE.Vector3(e.position.x - c.x, 0, e.position.z - c.z);
      if (d.lengthSq() < 1e-4) d.set(0, 0, 1);
      d.normalize();
      world.combat.deal(e, {
        amount: 34,
        source: caster,
        element: grimoire.element,
        knockback: 16,
        direction: d,
        hitStop: 0.07,
        stagger: true,
        point: e.position.clone().setY(1.1),
      });
    }
    // erase enemy projectiles caught in the blast
    for (const p of world.projectiles.active) {
      if (p.spec.team === 'player') continue;
      const dx = p.pos.x - c.x;
      const dz = p.pos.z - c.z;
      if (dx * dx + dz * dz < radius * radius) world.projectiles.expire(p, false);
    }
    const center = tmp.copy(c).setY(0.9);
    world.fx.ring(c, th.glow, radius, 0.5, 0.06, 3);
    world.fx.ring(c, th.glowAlt, radius * 0.75, 0.38, 0.1, 2.5);
    world.fx.runeCircle(c, th.glow, radius * 0.9, 0.7, 2.4, -2);
    world.fx.flash(center, th.glow, 6, 0.3, 2.2, 0.8);
    world.fx.burst(center, { count: 70, color: th.glow, speed: 14, speedJitter: 0.4, size: 0.32, life: 0.5, flat: 0.15, drag: 4, shape: Shape.Sparkle });
    world.fx.burst(center, { count: 30, color: th.glowAlt, speed: 6, size: 0.4, life: 0.7, up: 0.6, drag: 2 });
    world.fx.light(center, th.glow, 45, 14, 0.4);
    world.game.cameraRig.addTrauma(0.45);
    world.game.hitStop(0.04);
    world.game.audio.play('nova');
  },
  cancel(ctx) {
    ctx.world.game.audio.stop('novaCharge');
  },
};

function panOf(world: SpellContext['world'], e: Entity): number {
  const p = world.player.position;
  const dx = e.position.x - p.x;
  const dz = e.position.z - p.z;
  // screen-right direction for the isometric camera
  return Math.max(-1, Math.min(1, (dx * 0.707 - dz * 0.707) / 12));
}
