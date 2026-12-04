import { describe, expect, it } from 'vitest';
import { Battle, simulate } from '../src/battle/engine';
import type { BattleSetup } from '../src/battle/types';
import { ENERGY_MAX } from '../src/data/balance';
import { ALL_STAGES, stageEnemies } from '../src/data/campaign';
import { HEROES } from '../src/data/heroes';
import { ENEMIES } from '../src/data/enemies';

const team = (ids: string[], level: number) => ids.map((heroId, slot) => ({ heroId, slot, level, stars: 0 }));

describe('battle engine', () => {
  it('every hero has exactly normal, passive and ultimate', () => {
    for (const h of HEROES) {
      expect(h.normal.name).toBeTruthy();
      expect(h.passive.name).toBeTruthy();
      expect(h.ultimate.name).toBeTruthy();
      expect(h.rarity).toBe('SSR');
    }
    expect(new Set(HEROES.map((h) => h.id)).size).toBe(HEROES.length);
  });

  it('turn order follows SPD', () => {
    const b = new Battle({ heroes: team(['renji', 'borghan'], 10), waves: [[{ enemyId: 'magma_brute', slot: 0, level: 10 }]], seed: 1 });
    const order = b.timeline(3).map((u) => u.def.id);
    expect(order[0]).toBe('renji'); // SPD 120 acts first
    expect(order.indexOf('renji')).toBeLessThan(order.indexOf('magma_brute') === -1 ? 99 : order.indexOf('magma_brute'));
  });

  it('normal attack damages the chosen target and grants energy', () => {
    const b = new Battle({ heroes: team(['aldric'], 5), waves: [[{ enemyId: 'goblin_raider', slot: 0, level: 5 }, { enemyId: 'goblin_raider', slot: 1, level: 5 }]], seed: 7 });
    b.start();
    const hero = b.living('hero')[0];
    const target = b.living('enemy')[1];
    const before = target.hp;
    const e0 = hero.energy;
    const r = b.normal(hero, target.uid);
    expect(r.targets).toEqual([target.uid]);
    expect(target.hp).toBeLessThan(before);
    expect(hero.energy).toBe(e0 + 25);
  });

  it('race advantage multiplies damage by exactly 1.25', () => {
    // Aldric (human) vs dragon vs ghost with identical defensive stats via estimate()
    const b = new Battle({ heroes: team(['aldric'], 10), waves: [[{ enemyId: 'kobold_flamecaller', slot: 0, level: 10 }, { enemyId: 'bandit_cutthroat', slot: 1, level: 10 }]], seed: 3 });
    const [h] = b.living('hero');
    const [dragon, human] = b.living('enemy');
    human.baseDef = dragon.baseDef;
    expect(b.estimate(h, dragon, 1) / b.estimate(h, human, 1)).toBeCloseTo(1.25, 5);
  });

  it('ultimate requires full energy, resets it and hits all enemies', () => {
    const b = new Battle({ heroes: team(['kaito'], 10), waves: [[{ enemyId: 'goblin_raider', slot: 0, level: 10 }, { enemyId: 'goblin_raider', slot: 1, level: 10 }, { enemyId: 'goblin_shaman', slot: 3, level: 10 }]], seed: 3 });
    b.start();
    const k = b.living('hero')[0];
    k.energy = 50;
    expect(() => b.ultimate(k, null)).toThrow();
    k.energy = ENERGY_MAX;
    const r = b.ultimate(k, null);
    expect(k.energy).toBe(0);
    expect(r.targets.length).toBe(3);
    for (const e of b.currentEnemies()) expect(e.hp).toBeLessThan(e.maxHp);
  });

  it('passives trigger automatically (Undying Echo, Thick Hide, Spirit Veil)', () => {
    const b = new Battle({ heroes: team(['mordecai', 'borghan', 'yuren'], 10), waves: [[{ enemyId: 'goblin_raider', slot: 0, level: 10 }]], seed: 9 });
    const start = b.start();
    expect(start.some((e) => e.t === 'passive')).toBe(true);
    const [m, bo] = b.living('hero');
    expect(b.shieldOf(m)).toBeGreaterThan(0); // spirit veil
    m.statuses = [];
    m.hp = 1;
    const enemy = b.living('enemy')[0];
    enemy.baseAtk = 999999;
    b.normal(enemy, m.uid);
    expect(m.alive).toBe(true); // survived
    expect(m.hp).toBe(1);
    bo.hp = 100;
    b.beginTurn(bo);
    expect(bo.hp).toBeGreaterThan(100);
  });

  it('stun skips a turn and burns tick', () => {
    const b = new Battle({ heroes: team(['aldric'], 10), waves: [[{ enemyId: 'goblin_raider', slot: 0, level: 10 }]], seed: 4 });
    b.start();
    const g = b.living('enemy')[0];
    b.addStatus(g, { kind: 'stun', value: 0, turns: 1 });
    b.addStatus(g, { kind: 'burn', value: 100, turns: 2 });
    const hp = g.hp;
    const { canAct, events } = b.beginTurn(g);
    expect(canAct).toBe(false);
    expect(events.some((e) => e.t === 'stunned')).toBe(true);
    expect(g.hp).toBe(hp - 100);
    b.endTurn(g);
    expect(b.isStunned(g)).toBe(false);
  });

  it('multi-wave battles advance and finish', () => {
    const stage = ALL_STAGES.find((s) => s.waves.length > 1)!;
    const setup: BattleSetup = { heroes: team(['kaito', 'aldric', 'lucien', 'fenrik', 'yuren'], stage.recLevel + 10), waves: stageEnemies(stage), seed: 11 };
    const r = simulate(setup);
    expect(r.outcome).toBe('win');
    expect(r.battle.wave).toBe(stage.waves.length - 1);
  });

  it('heavily underleveled teams lose', () => {
    const stage = ALL_STAGES[ALL_STAGES.length - 1];
    const r = simulate({ heroes: team(['kaito', 'aldric', 'lucien'], 1), waves: stageEnemies(stage), seed: 2 });
    expect(r.outcome).toBe('lose');
  });

  it('no battle ever throws across every stage and hero', () => {
    for (const st of ALL_STAGES) {
      for (let i = 0; i < HEROES.length; i += 5) {
        const ids = HEROES.slice(i, i + 5).map((h) => h.id);
        const r = simulate({ heroes: team(ids, st.recLevel), waves: stageEnemies(st), seed: i + 100 });
        expect(['win', 'lose']).toContain(r.outcome);
      }
    }
  });

  it('every enemy definition is battle-ready', () => {
    for (const e of ENEMIES) {
      const r = simulate({ heroes: team(['kaito', 'aldric'], 30), waves: [[{ enemyId: e.id, slot: 0, level: 5 }]], seed: 5 });
      expect(r.outcome).toBe('win');
    }
  });
});
