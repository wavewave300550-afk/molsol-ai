import { describe, expect, it } from 'vitest';
import { BattleEngine, effectKeys, levelScale } from '../src/battle/BattleEngine';
import { simulateBattle } from '../src/battle/autoBattle';
import { buildBattleUnits } from '../src/battle/setup';
import type { UnitInit } from '../src/battle/types';
import { createRng } from '../src/core/rng';
import type { SkillSet, StageDef, TeamSlot } from '../src/core/types';
import { TEST_TUNING, TEST_UNIT_BALANCE } from '../src/data/balance/testBalance';
import { allCharacters, getBalance } from '../src/data/roster';
import { ADVENTURE_CHAPTERS, TOWER_FLOOR_COUNT, towerFloor } from '../src/data/test/testStages';
import { PLACEHOLDER_ENEMIES } from '../src/data/test/placeholderEnemies';

/** The placeholder line-up these tests were written against. */
const PLACEHOLDER_TEAM: TeamSlot[] = [
  { characterId: 'test_aria', slot: { row: 'front', index: 0 } },
  { characterId: 'test_ember', slot: { row: 'front', index: 1 } },
  { characterId: 'test_mochi', slot: { row: 'back', index: 0 } },
  { characterId: 'test_seraphine', slot: { row: 'back', index: 1 } },
  { characterId: 'test_prisma', slot: { row: 'back', index: 2 } },
];

const noVariance = { ...TEST_TUNING, damageVariance: 0 };

const plainSkills: SkillSet = {
  normal: { name: 'Hit', description: '', style: 'melee', effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }] },
  passive: { name: 'None', description: '', trigger: 'battle-start', effects: [] },
  ultimate: { name: 'Big', description: '', style: 'magic', effects: [{ kind: 'damage', target: 'enemy-all', power: 'power' }] },
};

function unit(over: Partial<UnitInit> & Pick<UnitInit, 'uid' | 'side'>): UnitInit {
  return {
    defId: over.uid,
    name: over.uid,
    race: 'human',
    slot: { row: 'front', index: 0 },
    level: 1,
    boss: false,
    model: { kind: 'gltf', url: '' },
    skills: plainSkills,
    numbers: { normal: { power: 100 }, passive: {}, ultimate: { power: 200 } },
    baseStats: { hp: 1000, atk: 100, def: 0, spd: 100 },
    ...over,
  };
}

describe('turn order', () => {
  it('acts from highest to lowest SPD each round', () => {
    const e = new BattleEngine(
      [
        unit({ uid: 'slow', side: 'player', baseStats: { hp: 1000, atk: 1, def: 0, spd: 80 } }),
        unit({ uid: 'fast', side: 'enemy', baseStats: { hp: 1000, atk: 1, def: 0, spd: 130 } }),
        unit({ uid: 'mid', side: 'player', slot: { row: 'back', index: 1 }, baseStats: { hp: 1000, atk: 1, def: 0, spd: 100 } }),
      ],
      noVariance,
      createRng(1),
    );
    e.start();
    const order: string[] = [];
    for (let i = 0; i < 6; i++) {
      const { unit: u } = e.nextActor();
      order.push(u!.uid);
      e.endTurn(u!);
    }
    expect(order).toEqual(['fast', 'mid', 'slow', 'fast', 'mid', 'slow']);
    expect(e.round).toBe(2);
  });

  it('respects SPD buffs gained mid-battle', () => {
    const e = new BattleEngine(
      [
        unit({ uid: 'a', side: 'player', baseStats: { hp: 1000, atk: 1, def: 0, spd: 100 } }),
        unit({ uid: 'b', side: 'enemy', baseStats: { hp: 1000, atk: 1, def: 0, spd: 110 } }),
      ],
      noVariance,
      createRng(1),
    );
    e.unit('a').buffs.push({ key: 'x', stat: 'spd', percent: 20, stacks: 1, maxStacks: 1, turnsLeft: null, fresh: false });
    expect(e.nextActor().unit!.uid).toBe('a');
  });
});

describe('damage', () => {
  it('applies the 1.25 race multiplier only on advantage', () => {
    const e = new BattleEngine(
      [
        unit({ uid: 'h', side: 'player', race: 'human' }),
        unit({ uid: 'd', side: 'enemy', race: 'dragon' }),
        unit({ uid: 'g', side: 'enemy', race: 'ghost', slot: { row: 'front', index: 1 } }),
      ],
      noVariance,
      createRng(1),
    );
    const vsDragon = e.computeDamage(e.unit('h'), e.unit('d'), 100);
    const vsGhost = e.computeDamage(e.unit('h'), e.unit('g'), 100);
    expect(vsDragon.advantage).toBe(true);
    expect(vsGhost.advantage).toBe(false);
    expect(vsDragon.amount).toBe(125);
    expect(vsGhost.amount).toBe(100);
  });

  it('kills a unit at 0 HP and ends the battle', () => {
    const e = new BattleEngine(
      [unit({ uid: 'p', side: 'player', baseStats: { hp: 1000, atk: 5000, def: 0, spd: 100 } }), unit({ uid: 'x', side: 'enemy' })],
      noVariance,
      createRng(1),
    );
    e.start();
    const { unit: actor } = e.nextActor();
    const res = e.performNormal(actor!, 'x');
    expect(res.events.some((ev) => ev.type === 'death' && ev.unit === 'x')).toBe(true);
    expect(e.outcome()).toBe('victory');
  });
});

describe('energy and ultimate', () => {
  it('fills energy from attacks and hits, and the ultimate empties it', () => {
    const e = new BattleEngine([unit({ uid: 'p', side: 'player' }), unit({ uid: 'x', side: 'enemy', baseStats: { hp: 99999, atk: 1, def: 0, spd: 1 } })], noVariance, createRng(1));
    e.start();
    const p = e.unit('p');
    expect(p.energy).toBe(TEST_TUNING.energy.start);
    expect(e.isUltimateReady(p)).toBe(false);
    expect(() => e.performUltimate(p, 'x')).toThrow();
    while (!e.isUltimateReady(p)) e.performNormal(p, 'x');
    const res = e.performUltimate(p, null);
    expect(res.events.some((ev) => ev.type === 'damage' && ev.target === 'x' && ev.slot === 'ultimate')).toBe(true);
    expect(p.energy).toBe(0);
    expect(e.unit('x').energy).toBeGreaterThan(TEST_TUNING.energy.start);
  });
});

describe('passives', () => {
  it('battle-start passive applies a permanent buff', () => {
    const units = buildBattleUnits(ADVENTURE_CHAPTERS[0].stages[0], 1, PLACEHOLDER_TEAM);
    const e = new BattleEngine(units, noVariance, createRng(3));
    const events = e.start();
    const aria = e.units.find((u) => u.defId === 'test_aria')!;
    expect(events.some((ev) => ev.type === 'skill' && ev.unit === aria.uid && ev.slot === 'passive')).toBe(true);
    expect(e.stat(aria, 'def')).toBeCloseTo(aria.stats.def * 1.2);
    for (let i = 0; i < 10; i++) e.endTurn(aria);
    expect(e.stat(aria, 'def')).toBeCloseTo(aria.stats.def * 1.2);
  });

  it('timed buffs expire after the given number of the owner’s turns', () => {
    const units = buildBattleUnits(ADVENTURE_CHAPTERS[0].stages[0], 1, PLACEHOLDER_TEAM);
    const e = new BattleEngine(units, noVariance, createRng(3));
    e.start();
    const ember = e.units.find((u) => u.defId === 'test_ember')!;
    const foe = e.alive('enemy')[0];
    foe.stats.hp = 1e9;
    foe.hp = 1e9;
    // Simulate Ember's own turn: after-attack passive gives ATK +10% for 2 turns.
    (e as unknown as { currentActor: unknown }).currentActor = ember;
    e.performNormal(ember, foe.uid);
    expect(e.stat(ember, 'atk')).toBeCloseTo(ember.stats.atk * 1.1);
    e.endTurn(ember); // turn of application does not count
    expect(e.stat(ember, 'atk')).toBeCloseTo(ember.stats.atk * 1.1);
    e.endTurn(ember);
    expect(e.stat(ember, 'atk')).toBeCloseTo(ember.stats.atk * 1.1);
    e.endTurn(ember);
    expect(e.stat(ember, 'atk')).toBeCloseTo(ember.stats.atk);
  });
});

describe('levels', () => {
  it('player characters use the account level', () => {
    for (const lv of [1, 7, 25]) {
      const units = buildBattleUnits(ADVENTURE_CHAPTERS[0].stages[0], lv);
      for (const u of units.filter((x) => x.side === 'player')) expect(u.level).toBe(lv);
      const e = new BattleEngine(units, noVariance, createRng(1));
      const aria = e.units.find((u) => u.defId === 'test_aria')!;
      expect(aria.stats.hp).toBe(Math.round(TEST_UNIT_BALANCE.test_aria.base.hp * levelScale(lv, TEST_TUNING)));
    }
  });
});

describe('data integrity', () => {
  it('all characters are SSR and have numbers for every skill key', () => {
    const keyCheck = (id: string, skills: SkillSet) => {
      const bal = getBalance(id);
      expect(bal, id).toBeDefined();
      for (const slot of ['normal', 'passive', 'ultimate'] as const) {
        const effects = slot === 'passive' ? [...skills.passive.effects, ...(skills.passive.also ?? []).flatMap((h) => h.effects)] : skills[slot].effects;
        for (const eff of effects) {
          for (const k of effectKeys(eff)) expect(bal.skills[slot][k], `${id}.${slot}.${k}`).toBeTypeOf('number');
        }
      }
    };
    for (const c of allCharacters()) {
      expect(c.rarity).toBe('SSR');
      keyCheck(c.id, c.skills);
    }
    for (const en of PLACEHOLDER_ENEMIES) keyCheck(en.id, en.skills);
  });

  it('every stage has at most 2 front and 3 back enemies in distinct slots', () => {
    const stages: StageDef[] = [...ADVENTURE_CHAPTERS.flatMap((c) => c.stages)];
    for (let f = 1; f <= TOWER_FLOOR_COUNT; f++) stages.push(towerFloor(f));
    for (const s of stages) {
      const keys = s.enemies.map((e) => `${e.slot.row}${e.slot.index}`);
      expect(new Set(keys).size, s.id).toBe(keys.length);
      for (const e of s.enemies) expect(e.slot.index).toBeLessThan(e.slot.row === 'front' ? 2 : 3);
    }
  });
});

describe('full battle simulation', () => {
  it('every battle ends with a result', () => {
    const stages: StageDef[] = [...ADVENTURE_CHAPTERS.flatMap((c) => c.stages), towerFloor(1), towerFloor(10), towerFloor(30)];
    for (const stage of stages) {
      for (let seed = 1; seed <= 5; seed++) {
        const e = new BattleEngine(buildBattleUnits(stage, 1), TEST_TUNING, createRng(seed));
        const res = simulateBattle(e);
        expect(res.outcome, `${stage.id} seed ${seed}`).not.toBeNull();
      }
    }
  });

  it('the first story stage is winnable on Auto at account level 1', () => {
    let wins = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const e = new BattleEngine(buildBattleUnits(ADVENTURE_CHAPTERS[0].stages[0], 1, PLACEHOLDER_TEAM), TEST_TUNING, createRng(seed));
      if (simulateBattle(e).outcome === 'victory') wins++;
    }
    expect(wins).toBe(20);
  });
});
