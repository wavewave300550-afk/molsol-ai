// Active skills for every monster species and adventurer class.
// can() picks a target (or returns null when the skill has nothing useful to do);
// cast() runs at the skill's release point.
import type { Sim, Unit } from './sim';

export interface SkillTarget { target?: Unit; x?: number; y?: number; dir?: number }
export interface SkillImpl {
  castTime: number;
  /** release point as a fraction of castTime (default 0.6) */
  fire?: number;
  can(sim: Sim, u: Unit): SkillTarget | null;
  cast(sim: Sim, u: Unit, st: SkillTarget): void;
}

const d2 = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const sp = (u: Unit) => (1 + 0.2 * (u.skillLv - 1)) * (u.variant === 'hero' ? 1.25 : 1);
const foes = (sim: Sim, u: Unit, r: number, x = u.x, y = u.y) =>
  sim.units.filter((o) => o.alive && o.side !== u.side && sim.visible(u, o) && Math.hypot(o.x - x, o.y - y) <= r + o.radius * 0.5);
const allies = (sim: Sim, u: Unit, r: number) => sim.units.filter((o) => o.alive && o.side === u.side && d2(o, u) <= r);
const fx = (sim: Sim, kind: string, x: number, y: number, extra: Record<string, unknown> = {}) =>
  sim.events.push({ t: 'fx', kind, x, y, ...extra } as never);
const sfx = (sim: Sim, name: string, x: number, y: number) => sim.events.push({ t: 'sfx', name, x, y });

function nearestFoe(sim: Sim, u: Unit, r: number): Unit | null {
  let best: Unit | null = null;
  let bd = Infinity;
  for (const o of foes(sim, u, r)) { const d = d2(o, u); if (d < bd) { bd = d; best = o; } }
  return best;
}

function inCone(o: Unit, u: Unit, dir: number, len: number, half: number): boolean {
  const dx = o.x - u.x, dy = o.y - u.y;
  const d = Math.hypot(dx, dy);
  if (d > len + o.radius || d < 0.01) return d < 0.01;
  let a = Math.atan2(dx, dy) - dir;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return Math.abs(a) <= half;
}

function nearSegment(o: Unit, x0: number, y0: number, x1: number, y1: number, w: number): boolean {
  const vx = x1 - x0, vy = y1 - y0;
  const l2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((o.x - x0) * vx + (o.y - y0) * vy) / l2));
  return Math.hypot(o.x - (x0 + vx * t), o.y - (y0 + vy * t)) <= w + o.radius * 0.5;
}

/** Furthest point along a straight line that stays walkable (for leaps / charges). */
function clampLine(sim: Sim, u: Unit, x1: number, y1: number): { x: number; y: number } {
  const grid = u.side === 1 ? sim.advWalk : sim.walk;
  const steps = Math.ceil(Math.hypot(x1 - u.x, y1 - u.y) * 4);
  let lx = u.x, ly = u.y;
  for (let i = 1; i <= steps; i++) {
    const x = u.x + ((x1 - u.x) * i) / steps, y = u.y + ((y1 - u.y) * i) / steps;
    if (!sim.walkableAt(grid, x, y, 0.15)) break;
    lx = x; ly = y;
  }
  return { x: lx, y: ly };
}

const BACK = ['ranged', 'caster', 'support'];

// ---------------- monsters ----------------

export const MONSTER_SKILLS: Record<string, SkillImpl> = {
  skeleton: {
    castTime: 0.6,
    can: (sim, u) => { const t = u.target && u.target.alive && d2(u, u.target) < 4.5 ? u.target : nearestFoe(sim, u, 4.5); return t ? { target: t } : null; },
    cast: (sim, u, st) => {
      const t = st.target!;
      sfx(sim, 'arrow', u.x, u.y);
      sim.projectile('bone', u, t, t.x, t.y, () => {
        sim.damage(u, t, sim.atk(u, 'phys') * 2 * sp(u), 'phys');
        sim.addStatus(t, 'slow', 2, 0.3, u);
      }, u.side, 10, 0.3);
    },
  },

  deathknight: {
    castTime: 0.7,
    can: (sim, u) => {
      const c = foes(sim, u, 6).filter((o) => d2(o, u) > 1.6);
      if (!c.length) return null;
      c.sort((a, b) => (BACK.includes(b.role) ? 1 : 0) - (BACK.includes(a.role) ? 1 : 0) || d2(b, u) - d2(a, u));
      return { target: c[0] };
    },
    cast: (sim, u, st) => {
      const t = st.target!;
      if (!t.alive) return;
      fx(sim, 'chain', u.x, u.y, { x2: t.x, y2: t.y, u, u2: t, color: 0x7dffb2 });
      sfx(sim, 'curse', t.x, t.y);
      const dx = t.x - u.x, dy = t.y - u.y, d = Math.hypot(dx, dy) || 1;
      t.pull = { x: u.x + (dx / d) * 0.8, y: u.y + (dy / d) * 0.8, t: 0.35 };
      t.act = null;
      sim.damage(u, t, sim.atk(u, 'phys') * 1.2 * sp(u), 'magic');
      sim.addStatus(t, 'stun', 1.2 + 0.1 * u.skillLv, 1, u);
      if (u.tier >= 1) {
        sim.addStatus(t, 'curse', 4, 0.2, u);
        sim.addStatus(u, 'shield', 6, u.maxHp * 0.2, u);
      }
    },
  },

  lich: {
    castTime: 0.85,
    can: (sim, u) => {
      const c = sim.cluster(u, 1, u.st.range + 0.5, 1.6);
      return c ? { x: c.x, y: c.y, target: c.unit } : null;
    },
    cast: (sim, u, st) => {
      const r = 1.6 * (u.tier >= 1 ? 1.5 : 1);
      fx(sim, 'nova', st.x!, st.y!, { r, color: 0x8fe8ff });
      sfx(sim, 'freeze', st.x!, st.y!);
      for (const o of foes(sim, u, r, st.x, st.y)) {
        sim.damage(u, o, sim.atk(u, 'magic') * 2.2 * sp(u), 'magic');
        sim.addStatus(o, 'freeze', 1.5, 1, u);
      }
    },
  },

  imp: {
    castTime: 0.6,
    can: (sim, u) => {
      const c = sim.cluster(u, 1, u.st.range + 0.5, 1.2);
      return c ? { x: c.x, y: c.y, target: c.unit } : null;
    },
    cast: (sim, u, st) => {
      const t = st.target!;
      sfx(sim, 'fireball', u.x, u.y);
      const boom = (x: number, y: number, k: number) => {
        fx(sim, 'explosion', x, y, { r: 1.2 * Math.sqrt(k), color: 0xff7a1a });
        sfx(sim, 'explosion', x, y);
        for (const o of foes(sim, u, 1.2 * Math.sqrt(k), x, y)) {
          sim.damage(u, o, sim.atk(u, 'magic') * 1.8 * sp(u) * k, 'magic');
          sim.addStatus(o, 'burn', 3, u.st.matk * 0.25, u);
        }
      };
      sim.projectile('fireball', u, t.alive ? t : null, st.x!, st.y!, (p) => {
        boom(p.x, p.y, 1);
        if (u.tier >= 1) {
          sim.later(0.2, () => boom(p.x + 0.8, p.y + 0.3, 0.5));
          sim.later(0.35, () => boom(p.x - 0.6, p.y - 0.6, 0.5));
        }
      }, u.side, 7, 0.6);
    },
  },

  hellhound: {
    castTime: 0.45,
    fire: 0.3,
    can: (sim, u) => {
      const c = foes(sim, u, 5).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
      return c.length ? { target: c[0] } : null;
    },
    cast: (sim, u, st) => {
      const t = st.target!;
      if (!t.alive) return;
      const land = clampLine(sim, u, t.x - Math.sin(u.facing) * 0.4, t.y - Math.cos(u.facing) * 0.4);
      u.pull = { x: land.x, y: land.y, t: 0.3 };
      u.flags.leaping = 1;
      fx(sim, 'leap', u.x, u.y, { x2: land.x, y2: land.y, u, color: 0xff5a1a });
      sfx(sim, 'bite', t.x, t.y);
      sim.later(0.3, () => {
        if (!u.alive) return;
        const hits = u.tier >= 1 ? foes(sim, u, 1.2) : t.alive ? [t] : [];
        for (const o of hits) {
          sim.damage(u, o, sim.atk(u, 'phys') * 2.2 * sp(u) * (o === t ? 1 : 0.6), 'phys');
          sim.addStatus(o, 'burn', 3, u.st.matk * 0.3, u, 2);
        }
        fx(sim, 'explosion', u.x, u.y, { r: 1, color: 0xff4a1a });
      });
    },
  },

  archdemon: {
    castTime: 1.0,
    can: (sim, u) => {
      const c = sim.cluster(u, 1, 5, 1.6);
      return c ? { x: c.x, y: c.y, target: c.unit } : null;
    },
    cast: (sim, u, st) => {
      sfx(sim, 'curse', u.x, u.y);
      for (let i = 0; i < 5; i++) {
        const a = sim.rand() * Math.PI * 2, r = sim.rand() * 1.4;
        const x = st.x! + Math.cos(a) * r, y = st.y! + Math.sin(a) * r;
        sim.later(0.25 * i, () => {
          fx(sim, 'meteor', x, y, { r: 1, color: 0xff5a10 });
          sim.later(0.45, () => {
            fx(sim, 'explosion', x, y, { r: 1, color: 0xff5a10 });
            sfx(sim, 'explosion', x, y);
            for (const o of foes(sim, u, 1, x, y)) {
              sim.damage(u, o, sim.atk(u, 'magic') * 1.5 * sp(u), 'magic');
              sim.addStatus(o, 'burn', 3, u.st.matk * 0.25, u);
            }
          });
        });
      }
    },
  },

  stonegolem: {
    castTime: 0.8,
    fire: 0.65,
    can: (sim, u) => (foes(sim, u, 1.4).length ? { x: u.x, y: u.y } : null),
    cast: (sim, u) => {
      fx(sim, 'slam', u.x, u.y, { r: 1.6, color: 0xc9b38a });
      sfx(sim, 'smash', u.x, u.y);
      for (const o of foes(sim, u, 1.6)) {
        sim.damage(u, o, sim.atk(u, 'phys') * 1.5 * sp(u), 'phys');
        sim.addStatus(o, 'stun', 1.2, 1, u);
        if (u.tier >= 1) sim.addStatus(o, 'taunt', 2, 0, u);
      }
    },
  },

  gargoyle: {
    castTime: 0.5,
    fire: 0.3,
    can: (sim, u) => {
      const c = foes(sim, u, 6);
      if (!c.length) return null;
      const back = c.filter((o) => BACK.includes(o.role));
      const pool = back.length ? back : c;
      pool.sort((a, b) => d2(b, u) - d2(a, u));
      return { target: pool[0] };
    },
    cast: (sim, u, st) => {
      const t = st.target!;
      if (!t.alive) return;
      const land = { x: t.x - Math.sin(u.facing) * 0.5, y: t.y - Math.cos(u.facing) * 0.5 };
      u.pull = { x: land.x, y: land.y, t: 0.35 };
      u.flags.leaping = 1;
      fx(sim, 'leap', u.x, u.y, { x2: land.x, y2: land.y, u, color: 0xb8b8c8 });
      sim.later(0.35, () => {
        if (!u.alive || !t.alive) return;
        sfx(sim, 'smash', t.x, t.y);
        fx(sim, 'slam', t.x, t.y, { r: 0.9, color: 0xd0d0ff });
        sim.damage(u, t, sim.atk(u, 'phys') * 1.8 * sp(u), 'phys');
        sim.addStatus(t, 'silence', 2.5, 1, u);
        if (u.tier >= 1) sim.addStatus(t, 'stun', 1, 1, u);
      });
    },
  },

  irongolem: {
    castTime: 0.7,
    can: (sim, u) => (foes(sim, u, 3).length ? { x: u.x, y: u.y } : null),
    cast: (sim, u) => {
      fx(sim, 'taunt', u.x, u.y, { r: 3, color: 0xff5040, u });
      sfx(sim, 'roar_construct', u.x, u.y);
      sim.addStatus(u, 'fortify', 4, 0.4, u);
      for (const o of foes(sim, u, u.tier >= 1 ? 4 : 3)) {
        sim.addStatus(o, 'taunt', 3, 0, u);
        if (u.tier >= 1) {
          const d = d2(o, u);
          if (d > 1) o.pull = { x: o.x + ((u.x - o.x) / d) * 1, y: o.y + ((u.y - o.y) / d) * 1, t: 0.3 };
        }
      }
    },
  },

  acidslime: {
    castTime: 0.6,
    can: (sim, u) => {
      const t = u.target && u.target.alive && d2(u, u.target) < 4 ? u.target : nearestFoe(sim, u, 4);
      return t ? { target: t, x: t.x, y: t.y } : null;
    },
    cast: (sim, u, st) => {
      const t = st.target!;
      sfx(sim, 'acid', u.x, u.y);
      sim.projectile('acid', u, t.alive ? t : null, st.x!, st.y!, (p) => {
        fx(sim, 'splash', p.x, p.y, { r: 1, color: 0xb6ff3a });
        for (const o of foes(sim, u, 1, p.x, p.y)) {
          sim.damage(u, o, sim.atk(u, 'magic') * 1.5 * sp(u), 'magic');
          sim.addStatus(o, 'armorbreak', 6, u.tier >= 1 ? 0.2 : 0.15, u, 2);
        }
      }, u.side, 7, 0.7);
    },
  },

  poisonslime: {
    castTime: 0.7,
    can: (sim, u) => {
      const c = sim.cluster(u, 1, 4, 1.6);
      return c ? { x: c.x, y: c.y } : null;
    },
    cast: (sim, u, st) => {
      sfx(sim, 'poison', st.x!, st.y!);
      sim.zones.push({
        id: sim.units.length * 1000 + Math.floor(sim.time * 100), kind: 'poison', x: st.x!, y: st.y!, r: 1.6, t: 0, dur: 5, tick: 0,
        side: 0, src: u, power: u.st.matk * 0.18 * sp(u), slow: u.tier >= 1 ? 0.25 : 0,
      });
    },
  },

  kingslime: {
    castTime: 0.9,
    can: (sim, u) => {
      const n = sim.units.filter((s) => s.alive && s.key === 'slimeling' && s.owner === u).length;
      return n < 4 && foes(sim, u, 6).length ? { x: u.x, y: u.y } : null;
    },
    cast: (sim, u) => {
      sfx(sim, 'summonMinion', u.x, u.y);
      for (let i = 0; i < 2; i++) {
        const a = sim.rand() * Math.PI * 2;
        const s = sim.addSummon('slimeling', u, u.x + Math.cos(a) * 0.6, u.y + Math.sin(a) * 0.6, 0.3 + 0.03 * u.skillLv);
        s.tier = u.tier;
      }
    },
  },

  direwolf: {
    castTime: 0.7,
    can: (sim, u) => (foes(sim, u, 4).length ? { x: u.x, y: u.y } : null),
    cast: (sim, u) => {
      fx(sim, 'howl', u.x, u.y, { r: 4, color: 0x9fe0ff, u });
      sfx(sim, 'howl', u.x, u.y);
      for (const a of allies(sim, u, 4)) sim.addStatus(a, 'haste', 5, 0.35 * sp(u), u);
      if (u.tier >= 1) for (const o of foes(sim, u, 3)) sim.addStatus(o, 'slow', 3, 0.3, u);
    },
  },

  minotaur: {
    castTime: 0.8,
    fire: 0.45,
    can: (sim, u) => {
      const t = u.target && u.target.alive && d2(u, u.target) < 5 ? u.target : nearestFoe(sim, u, 5);
      return t ? { target: t } : null;
    },
    cast: (sim, u, st) => {
      const t = st.target!;
      const dx = t.x - u.x, dy = t.y - u.y, d = Math.hypot(dx, dy) || 1;
      const len = Math.max(d + 0.8, 2.5);
      const end = clampLine(sim, u, u.x + (dx / d) * len, u.y + (dy / d) * len);
      const x0 = u.x, y0 = u.y;
      u.pull = { x: end.x, y: end.y, t: 0.4 };
      u.flags.leaping = 1;
      fx(sim, 'charge', x0, y0, { x2: end.x, y2: end.y, u, color: 0xffb070 });
      sfx(sim, 'charge', u.x, u.y);
      sim.later(0.2, () => {
        for (const o of sim.units) {
          if (!o.alive || o.side === u.side || !nearSegment(o, x0, y0, end.x, end.y, 0.75)) continue;
          sim.damage(u, o, sim.atk(u, 'phys') * 2 * sp(u), 'phys');
          sim.addStatus(o, 'stun', 1.2, 1, u);
          if (u.tier >= 1) {
            const px = -(end.y - y0) / len, py = (end.x - x0) / len;
            const side = (o.x - x0) * px + (o.y - y0) * py > 0 ? 1 : -1;
            o.pull = { x: o.x + px * side * 0.9, y: o.y + py * side * 0.9, t: 0.25 };
          }
        }
      });
    },
  },

  chimera: {
    castTime: 0.75,
    can: (sim, u) => {
      const t = u.target && u.target.alive && d2(u, u.target) < 3 ? u.target : nearestFoe(sim, u, 3);
      return t ? { target: t, dir: Math.atan2(t.x - u.x, t.y - u.y) } : null;
    },
    cast: (sim, u, st) => {
      const dir = st.target && st.target.alive ? Math.atan2(st.target.x - u.x, st.target.y - u.y) : st.dir!;
      fx(sim, 'breath', u.x, u.y, { dir, r: 3, color: 0xff7a1a, u });
      fx(sim, 'breath', u.x, u.y, { dir: dir + 0.25, r: 2.6, color: 0x8dff3a, u });
      fx(sim, 'breath', u.x, u.y, { dir: dir - 0.25, r: 2.6, color: 0x9fd8ff, u });
      sfx(sim, 'breath', u.x, u.y);
      for (const o of sim.units) {
        if (!o.alive || o.side === u.side || !inCone(o, u, dir, 3, 0.55)) continue;
        sim.damage(u, o, sim.atk(u, 'magic') * 1.6 * sp(u), 'magic');
        sim.addStatus(o, 'burn', 3, u.st.matk * 0.2, u);
        sim.addStatus(o, 'poison', 4, u.st.matk * 0.1, u, 2);
        sim.addStatus(o, 'slow', 2.5, 0.35, u);
      }
    },
  },

  wyvern: {
    castTime: 0.6,
    fire: 0.3,
    can: (sim, u) => {
      const t = u.target && u.target.alive && d2(u, u.target) < 4.5 ? u.target : nearestFoe(sim, u, 4.5);
      return t ? { target: t } : null;
    },
    cast: (sim, u, st) => {
      const t = st.target!;
      const dx = t.x - u.x, dy = t.y - u.y, d = Math.hypot(dx, dy) || 1;
      const end = clampLine(sim, u, t.x + (dx / d) * 1.5, t.y + (dy / d) * 1.5);
      const x0 = u.x, y0 = u.y;
      u.pull = { x: end.x, y: end.y, t: 0.45 };
      u.flags.leaping = 1;
      fx(sim, 'strafe', x0, y0, { x2: end.x, y2: end.y, u, color: 0x9dff6a });
      sfx(sim, 'breath', u.x, u.y);
      sim.later(0.25, () => {
        for (const o of sim.units) {
          if (!o.alive || o.side === u.side || !nearSegment(o, x0, y0, end.x, end.y, 0.7)) continue;
          sim.damage(u, o, sim.atk(u, 'phys') * 1.7 * sp(u), 'phys');
          sim.addStatus(o, 'poison', 4, u.st.patk * 0.12, u);
          if (u.tier >= 1) sim.addStatus(o, 'armorbreak', 5, 0.15, u, 2);
        }
      });
    },
  },

  drake: {
    castTime: 0.85,
    can: (sim, u) => {
      const t = u.target && u.target.alive && d2(u, u.target) < 2.5 ? u.target : nearestFoe(sim, u, 2.5);
      return t ? { target: t, dir: Math.atan2(t.x - u.x, t.y - u.y) } : null;
    },
    cast: (sim, u, st) => {
      const dir = st.target && st.target.alive ? Math.atan2(st.target.x - u.x, st.target.y - u.y) : st.dir!;
      fx(sim, 'breath', u.x, u.y, { dir, r: 2.6, color: 0xff6a10, u });
      sfx(sim, 'breath', u.x, u.y);
      for (const o of sim.units) {
        if (!o.alive || o.side === u.side || !inCone(o, u, dir, 2.6, 0.62)) continue;
        sim.damage(u, o, sim.atk(u, 'magic') * 2 * sp(u), 'magic');
        sim.addStatus(o, 'burn', 3, u.st.matk * 0.25, u, 2);
      }
      if (u.tier >= 1) {
        sim.zones.push({ id: Math.floor(sim.time * 1000) + u.id, kind: 'fire', x: u.x + Math.sin(dir) * 1.4, y: u.y + Math.cos(dir) * 1.4, r: 1, t: 0, dur: 3, tick: 0, side: 0, src: u, power: u.st.matk * 0.4 });
      }
    },
  },

  ancientdragon: {
    castTime: 1.1,
    fire: 0.5,
    can: (sim, u) => {
      const c = sim.cluster(u, 1, 6, 2.6);
      return c ? { x: c.x, y: c.y } : null;
    },
    cast: (sim, u, st) => {
      const blast = (k: number) => {
        fx(sim, 'cataclysm', st.x!, st.y!, { r: 2.6, color: 0xff4a10 });
        sim.later(0.8, () => {
          fx(sim, 'explosion', st.x!, st.y!, { r: 2.6, color: 0xff5a10 });
          sfx(sim, 'explosion', st.x!, st.y!);
          for (const o of foes(sim, u, 2.6, st.x, st.y)) {
            sim.damage(u, o, sim.atk(u, 'magic') * 3 * sp(u) * k, 'magic');
            sim.addStatus(o, 'stun', 1.2, 1, u);
          }
          sim.zones.push({ id: Math.floor(sim.time * 1000) + u.id, kind: 'fire', x: st.x!, y: st.y!, r: 2, t: 0, dur: 4, tick: 0, side: 0, src: u, power: u.st.matk * 0.3 });
        });
      };
      sfx(sim, 'roar_dragon', u.x, u.y);
      blast(1);
      if (u.tier >= 1) sim.later(1.5, () => blast(0.5));
    },
  },
};

// summons have no active skill
MONSTER_SKILLS.thrall = { castTime: 1, can: () => null, cast: () => {} };
MONSTER_SKILLS.slimeling = MONSTER_SKILLS.thrall;
MONSTER_SKILLS.royalslime = MONSTER_SKILLS.thrall;

// ---------------- adventurers ----------------

export const ADV_SKILLS: Record<string, SkillImpl> = {
  knight: {
    castTime: 0.7,
    can: (sim, u) => (foes(sim, u, 2.5).length ? { x: u.x, y: u.y } : null),
    cast: (sim, u) => {
      fx(sim, 'shieldwall', u.x, u.y, { r: 3, color: 0xffe08a, u });
      sfx(sim, 'shield', u.x, u.y);
      for (const o of foes(sim, u, 2.5)) sim.addStatus(o, 'taunt', 2.5, 0, u);
      for (const a of allies(sim, u, 3)) sim.addStatus(a, 'fortify', 4, 0.25 * (u.variant === 'hero' ? 1.4 : 1), u);
    },
  },

  warrior: {
    castTime: 0.7,
    can: (sim, u) => (foes(sim, u, 1.3).length ? { x: u.x, y: u.y } : null),
    cast: (sim, u) => {
      fx(sim, 'whirlwind', u.x, u.y, { r: 1.4, color: 0xffffff, u });
      sfx(sim, 'slash', u.x, u.y);
      for (const o of foes(sim, u, 1.4)) sim.damage(u, o, sim.atk(u, 'phys') * 1.8 * sp(u), 'phys');
    },
  },

  assassin: {
    castTime: 0.4,
    fire: 0.4,
    can: (sim, u) => {
      const c = foes(sim, u, 6);
      if (!c.length) return null;
      const back = c.filter((o) => BACK.includes(o.role));
      const pool = (back.length ? back : c).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
      return { target: pool[0] };
    },
    cast: (sim, u, st) => {
      const t = st.target!;
      if (!t.alive) return;
      fx(sim, 'teleport', u.x, u.y, { x2: t.x, y2: t.y, u, color: 0x9a5cff });
      sfx(sim, 'teleport', u.x, u.y);
      const behind = { x: t.x + Math.sin(t.facing) * -0.55, y: t.y + Math.cos(t.facing) * -0.55 };
      if (sim.walkableAt(sim.advWalk, behind.x, behind.y, 0.1)) { u.x = behind.x; u.y = behind.y; } else { u.x = t.x - 0.3; u.y = t.y; }
      u.facing = Math.atan2(t.x - u.x, t.y - u.y);
      sim.damage(u, t, sim.atk(u, 'phys') * 2.5 * sp(u), 'phys', { crit: true });
      sim.events.push({ t: 'fx', kind: 'impact', x: t.x, y: t.y, u: t, color: 0xb07cff });
    },
  },

  archer: {
    castTime: 0.8,
    can: (sim, u) => (foes(sim, u, 5).length ? { x: u.x, y: u.y } : null),
    cast: (sim, u) => {
      const c = foes(sim, u, 5);
      sfx(sim, 'arrow', u.x, u.y);
      for (let i = 0; i < 5; i++) {
        const t = c[Math.floor(sim.rand() * c.length)];
        sim.later(i * 0.08, () => {
          if (!t || !t.alive) return;
          sim.projectile('arrow', u, t, t.x, t.y, () => sim.damage(u, t, sim.atk(u, 'phys') * 1.1 * sp(u), 'phys'), u.side, 12, 0.5);
        });
      }
    },
  },

  mage: {
    castTime: 0.9,
    can: (sim, u) => {
      const c = sim.cluster(u, 0, 4.5, 1.6);
      return c ? { x: c.x, y: c.y } : null;
    },
    cast: (sim, u, st) => {
      fx(sim, 'meteor', st.x!, st.y!, { r: 1.4, color: 0x7aa8ff });
      sfx(sim, 'fireball', u.x, u.y);
      sim.later(0.55, () => {
        fx(sim, 'explosion', st.x!, st.y!, { r: 1.4, color: 0x7a9cff });
        sfx(sim, 'explosion', st.x!, st.y!);
        for (const o of foes(sim, u, 1.4, st.x, st.y)) {
          sim.damage(u, o, sim.atk(u, 'magic') * 1.7 * sp(u), 'magic');
          sim.addStatus(o, 'burn', 3, u.st.matk * 0.2, u);
        }
      });
    },
  },

  priest: {
    castTime: 0.9,
    can: (sim, u) => {
      const a = allies(sim, u, 4);
      const need = a.some((o) => o.hp < o.maxHp * 0.7) || a.filter((o) => o.statuses.some((s) => ['burn', 'poison', 'freeze', 'stun', 'curse', 'silence', 'slow'].includes(s.type))).length >= 2;
      return need ? { x: u.x, y: u.y } : null;
    },
    cast: (sim, u) => {
      fx(sim, 'holy', u.x, u.y, { r: 4, color: 0xfff0a0, u });
      sfx(sim, 'holy', u.x, u.y);
      for (const a of allies(sim, u, 4)) {
        sim.heal(a, a.maxHp * 0.25 * sp(u) + sim.atk(u, 'magic') * 2, u);
        sim.cleanse(a);
      }
    },
  },

  paladin: {
    castTime: 0.8,
    can: (sim, u) => (foes(sim, u, 1.8).length ? { x: u.x, y: u.y } : null),
    cast: (sim, u) => {
      sfx(sim, 'holy', u.x, u.y);
      sim.zones.push({ id: Math.floor(sim.time * 1000) + u.id, kind: 'holy', x: u.x, y: u.y, r: 1.8, t: 0, dur: 4, tick: 0, side: 1, src: u, power: sim.atk(u, 'magic') * 0.9 * sp(u) });
    },
  },

  rogue: {
    castTime: 0.5,
    can: (sim, u) => {
      const c = sim.cluster(u, 0, 3, 1.8);
      return c && c.n >= 1 ? { x: c.x, y: c.y } : null;
    },
    cast: (sim, u, st) => {
      sfx(sim, 'stealth', st.x!, st.y!);
      sim.zones.push({ id: Math.floor(sim.time * 1000) + u.id, kind: 'smoke', x: st.x!, y: st.y!, r: 1.8, t: 0, dur: 2.5, tick: 0, side: 1, src: u, power: 0 });
      for (const o of foes(sim, u, 1.8, st.x, st.y)) {
        sim.addStatus(o, 'silence', 2.5, 1, u);
        sim.addStatus(o, 'slow', 2.5, 0.4, u);
      }
    },
  },
};
