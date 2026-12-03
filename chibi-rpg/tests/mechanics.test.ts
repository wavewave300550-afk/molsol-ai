import { describe, expect, it } from 'vitest';
import { BattleEngine, MAX_DAMAGE_REDUCTION, levelScale } from '../src/battle/BattleEngine';
import { simulateBattle } from '../src/battle/autoBattle';
import { buildBattleUnits } from '../src/battle/setup';
import type { BattleEvent, UnitInit } from '../src/battle/types';
import { createRng } from '../src/core/rng';
import type { SkillSet, TeamSlot } from '../src/core/types';
import { CHARACTER_BALANCE } from '../src/data/balance/characterBalance';
import { TEST_TUNING } from '../src/data/balance/testBalance';
import { DA_VINCI } from '../src/data/characters/davinci';
import { DRACO } from '../src/data/characters/draco';
import { getCharacter } from '../src/data/roster';
import { ADVENTURE_CHAPTERS, towerFloor } from '../src/data/test/testStages';

const noVariance = { ...TEST_TUNING, damageVariance: 0 };

const plain: SkillSet = {
  normal: { name: 'Hit', description: '', style: 'melee', effects: [{ kind: 'damage', target: 'enemy-single', power: 'power' }] },
  passive: { name: 'None', description: '', trigger: 'battle-start', effects: [] },
  ultimate: { name: 'Big', description: '', style: 'magic', effects: [{ kind: 'damage', target: 'enemy-all', power: 'power' }] },
};

function foe(uid: string, over: Partial<UnitInit> = {}): UnitInit {
  return {
    uid,
    defId: uid,
    name: uid,
    side: 'enemy',
    race: 'human', // neutral vs Da Vinci; Draco tests use a ghost foe (no advantage either way)
    slot: { row: 'front', index: 0 },
    level: 1,
    boss: false,
    model: { kind: 'gltf', url: '' },
    skills: plain,
    numbers: { normal: { power: 100 }, passive: {}, ultimate: { power: 100 } },
    baseStats: { hp: 100000, atk: 100, def: 0, spd: 50 },
    ...over,
  };
}

function hero(defId: 'davinci' | 'draco', uid = 'p0', level = 1): UnitInit {
  const def = getCharacter(defId);
  const bal = CHARACTER_BALANCE[defId];
  return {
    uid,
    defId,
    name: def.name,
    side: 'player',
    race: def.race,
    slot: { row: def.position, index: 0 },
    level,
    boss: false,
    model: def.model,
    skills: def.skills,
    numbers: bal.skills,
    baseStats: bal.base,
  };
}

const ofType = <T extends BattleEvent['type']>(evs: BattleEvent[], t: T) => evs.filter((e): e is Extract<BattleEvent, { type: T }> => e.type === t);

describe('Da Vinci (tank)', () => {
  it('is a frontline human tank', () => {
    expect(DA_VINCI.race).toBe('human');
    expect(DA_VINCI.role).toBe('tank');
    expect(DA_VINCI.position).toBe('front');
    expect(DA_VINCI.rarity).toBe('SSR');
  });

  it('passive reduces incoming damage for the whole battle', () => {
    const e = new BattleEngine([hero('davinci'), foe('e0')], noVariance, createRng(1));
    const dv = e.unit('p0');
    const raw = e.computeDamage(e.unit('e0'), dv, 100).amount;
    e.start();
    expect(e.damageReduction(dv)).toBe(CHARACTER_BALANCE.davinci.skills.passive.reduce);
    const reduced = e.computeDamage(e.unit('e0'), dv, 100).amount;
    expect(reduced).toBe(Math.round(raw * (1 - CHARACTER_BALANCE.davinci.skills.passive.reduce / 100)));
  });

  it('damage reduction is capped', () => {
    const e = new BattleEngine([hero('davinci'), foe('e0')], noVariance, createRng(1));
    const dv = e.unit('p0');
    dv.buffs.push({ key: 'x', stat: 'dmgReduction', percent: 95, stacks: 1, maxStacks: 1, turnsLeft: null, fresh: false });
    expect(e.damageReduction(dv)).toBe(MAX_DAMAGE_REDUCTION);
  });

  it('Normal attack hits and grants a shield that absorbs damage, then expires', () => {
    const e = new BattleEngine([hero('davinci'), foe('e0', { baseStats: { hp: 100000, atk: 100, def: 0, spd: 200 } })], noVariance, createRng(1));
    e.start();
    const dv = e.unit('p0');
    // enemy is faster: let it act once so it is Da Vinci's turn next
    let turn = e.nextActor();
    expect(turn.unit!.uid).toBe('e0');
    e.endTurn(turn.unit!);
    turn = e.nextActor();
    expect(turn.unit!.uid).toBe('p0');
    const res = e.performNormal(dv, 'e0');
    expect(ofType(res.events, 'damage')[0].target).toBe('e0');
    const sh = ofType(res.events, 'shield')[0];
    expect(sh.amount).toBe(Math.round((dv.stats.hp * CHARACTER_BALANCE.davinci.skills.normal.shield) / 100));
    e.endTurn(dv); // fresh: survives his own turn end
    expect(e.shieldTotal(dv)).toBe(sh.amount);

    const hpBefore = dv.hp;
    const hit = e.performNormal(e.unit('e0'), 'p0');
    const dmg = ofType(hit.events, 'damage')[0];
    expect(dmg.absorbed).toBe(Math.min(dmg.amount, sh.amount));
    expect(dv.hp).toBe(hpBefore - (dmg.amount - dmg.absorbed));

    // after his next turn the 1-turn shield is gone
    e.endTurn(dv);
    expect(e.shieldTotal(dv)).toBe(0);
  });

  it('gains extra Ultimate energy when hit (mechanical energy)', () => {
    const e = new BattleEngine([hero('davinci'), foe('e0')], noVariance, createRng(1));
    e.start();
    const dv = e.unit('p0');
    const before = dv.energy;
    const res = e.performNormal(e.unit('e0'), 'p0');
    expect(dv.energy).toBe(Math.min(100, before + TEST_TUNING.energy.onHit + CHARACTER_BALANCE.davinci.skills.passive.energy));
    // the passive plays back after the hit, named
    const skills = ofType(res.events, 'skill').map((s) => s.name);
    expect(skills).toContain('Ingenious Guard');
    const firstDamage = res.events.findIndex((x) => x.type === 'damage');
    const passiveAt = res.events.findIndex((x) => x.type === 'skill' && x.slot === 'passive');
    expect(passiveAt).toBeGreaterThan(firstDamage);
  });

  it('Ultimate damages all enemies, shields him and taunts them', () => {
    const e = new BattleEngine(
      [hero('davinci'), hero('draco', 'p1'), foe('e0'), foe('e1', { slot: { row: 'back', index: 0 } })],
      noVariance,
      createRng(3),
    );
    e.start();
    const dv = e.unit('p0');
    dv.energy = 100;
    const res = e.performUltimate(dv, null);
    expect(ofType(res.events, 'damage').map((d) => d.target).sort()).toEqual(['e0', 'e1']);
    expect(ofType(res.events, 'shield')[0].amount).toBe(Math.round((dv.stats.hp * CHARACTER_BALANCE.davinci.skills.ultimate.shield) / 100));
    expect(ofType(res.events, 'taunt').map((t) => t.target).sort()).toEqual(['e0', 'e1']);

    // taunted enemies can only target Da Vinci, even when told otherwise
    for (const id of ['e0', 'e1']) {
      const f = e.unit(id);
      expect(e.validTargets(f).map((x) => x.uid)).toEqual(['p0']);
      for (let i = 0; i < 5; i++) expect(e.autoTarget(f)).toBe('p0');
    }
    const forced = e.performNormal(e.unit('e0'), 'p1');
    expect(ofType(forced.events, 'damage')[0].target).toBe('p0');

    // lasts tauntTurns of the enemy's own turns
    const f = e.unit('e1');
    for (let i = 0; i < CHARACTER_BALANCE.davinci.skills.ultimate.tauntTurns; i++) {
      expect(e.tauntedBy(f)?.uid).toBe('p0');
      e.endTurn(f);
    }
    expect(e.tauntedBy(f)).toBeNull();
  });

  it('taunt ends when Da Vinci falls', () => {
    const e = new BattleEngine([hero('davinci'), hero('draco', 'p1'), foe('e0')], noVariance, createRng(3));
    const dv = e.unit('p0');
    dv.energy = 100;
    e.performUltimate(dv, null);
    dv.hp = 0;
    dv.alive = false;
    expect(e.validTargets(e.unit('e0')).map((x) => x.uid)).toEqual(['p1']);
  });
});

describe('Draco (mage)', () => {
  it('is a backline dragon mage', () => {
    expect(DRACO.race).toBe('dragon');
    expect(DRACO.role).toBe('mage');
    expect(DRACO.position).toBe('back');
  });

  it('stacks Dragonblood after Normal and Ultimate, up to the max, raising damage', () => {
    const { percent, stacks } = CHARACTER_BALANCE.draco.skills.passive;
    const e = new BattleEngine([hero('draco'), foe('e0', { race: 'ghost' })], noVariance, createRng(1));
    e.start();
    const dr = e.unit('p0');
    const base = e.computeDamage(dr, e.unit('e0'), 100).amount;
    const res = e.performNormal(dr, 'e0');
    expect(ofType(res.events, 'buff')[0]).toMatchObject({ stat: 'dmgBonus', stacks: 1, percent });
    dr.energy = 100;
    const ult = e.performUltimate(dr, null);
    expect(ofType(ult.events, 'buff')[0]).toMatchObject({ stacks: 2, percent: percent * 2 });
    for (let i = 0; i < 10; i++) e.performNormal(dr, 'e0');
    expect(e.buffTotal(dr, 'dmgBonus')).toBe(percent * stacks);
    const boosted = e.computeDamage(dr, e.unit('e0'), 100).amount;
    expect(boosted).toBe(Math.round(base * (1 + (percent * stacks) / 100)));
  });

  it('Ultimate hits every enemy', () => {
    const e = new BattleEngine([hero('draco'), foe('e0'), foe('e1', { slot: { row: 'back', index: 1 } }), foe('e2', { slot: { row: 'back', index: 2 } })], noVariance, createRng(1));
    const dr = e.unit('p0');
    dr.energy = 100;
    const res = e.performUltimate(dr, null);
    expect(ofType(res.events, 'damage')).toHaveLength(3);
  });
});

describe('integration', () => {
  const team: TeamSlot[] = [
    { characterId: 'davinci', slot: { row: 'front', index: 0 } },
    { characterId: 'test_aria', slot: { row: 'front', index: 1 } },
    { characterId: 'test_mochi', slot: { row: 'back', index: 0 } },
    { characterId: 'test_seraphine', slot: { row: 'back', index: 1 } },
    { characterId: 'draco', slot: { row: 'back', index: 2 } },
  ];

  it('both characters use the account level', () => {
    for (const lv of [1, 9, 33]) {
      const units = buildBattleUnits(towerFloor(1), lv, team);
      const e = new BattleEngine(units, noVariance, createRng(1));
      for (const id of ['davinci', 'draco'] as const) {
        const u = e.units.find((x) => x.defId === id)!;
        expect(u.level).toBe(lv);
        expect(u.stats.hp).toBe(Math.round(CHARACTER_BALANCE[id].base.hp * levelScale(lv, TEST_TUNING)));
      }
    }
  });

  it('a team with both clears chapter 1 at the levels the placeholders need', () => {
    const stages = ADVENTURE_CHAPTERS[0].stages;
    let wins = 0;
    let total = 0;
    for (const [i, stage] of stages.entries()) {
      for (let seed = 1; seed <= 10; seed++) {
        const e = new BattleEngine(buildBattleUnits(stage, 1 + i, team), TEST_TUNING, createRng(seed * 31 + i));
        const r = simulateBattle(e, 800);
        expect(r.outcome).not.toBeNull();
        total++;
        if (r.outcome === 'victory') wins++;
      }
    }
    expect(wins / total).toBeGreaterThan(0.8);
  });
});
