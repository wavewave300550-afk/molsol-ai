import { describe, expect, it } from 'vitest';
import { Game, MemoryStorage, SAVE_KEY, defaultSave, migrate } from '../src/game/state';
import { ALL_STAGES } from '../src/data/campaign';
import { HEROES } from '../src/data/heroes';
import { DUPLICATE_SHARDS, MAX_LEVEL, expToNext } from '../src/data/balance';
import { Rng } from '../src/core/rng';
import { SUMMON_TABLE, rollSummons } from '../src/game/summon';

describe('progression', () => {
  it('account level drives every hero level, including newly summoned heroes', () => {
    const g = new Game(new MemoryStorage());
    g.addExp(expToNext(1) + expToNext(2) + 5);
    expect(g.level).toBe(3);
    const before = g.heroStats('kaito');
    g.addExp(expToNext(3));
    expect(g.heroStats('kaito').atk).toBeGreaterThan(before.atk);
    // a new hero is immediately at the account level
    g.grantHero('renji');
    const renji = g.heroStats('renji');
    const lv1 = new Game(new MemoryStorage());
    lv1.grantHero('renji');
    expect(renji.atk).toBeGreaterThan(lv1.heroStats('renji').atk);
  });

  it('caps at MAX_LEVEL', () => {
    const g = new Game(new MemoryStorage());
    g.addExp(1e12);
    expect(g.level).toBe(MAX_LEVEL);
  });

  it('stage unlocks are linear and first clears pay more', () => {
    const g = new Game(new MemoryStorage());
    expect(g.isStageUnlocked(ALL_STAGES[0].id)).toBe(true);
    expect(g.isStageUnlocked(ALL_STAGES[1].id)).toBe(false);
    const r1 = g.completeStage(ALL_STAGES[0].id, true)!;
    expect(r1.firstClear).toBe(true);
    expect(r1.hero).toBe('fenrik');
    expect(g.owns('fenrik')).toBe(true);
    expect(g.isStageUnlocked(ALL_STAGES[1].id)).toBe(true);
    const r2 = g.completeStage(ALL_STAGES[0].id, true)!;
    expect(r2.firstClear).toBe(false);
    expect(r2.exp).toBeLessThan(r1.exp);
    expect(r2.starstone).toBe(0);
    expect(g.completeStage(ALL_STAGES[1].id, false)).toBeNull();
  });

  it('tower floors must be climbed in order', () => {
    const g = new Game(new MemoryStorage());
    expect(g.completeTower(2, true)).toBeNull();
    expect(g.completeTower(1, true)).not.toBeNull();
    expect(g.data.tower).toBe(1);
  });

  it('duplicates become shards and awakening consumes them', () => {
    const g = new Game(new MemoryStorage());
    g.grantHero('kaito'); // duplicate
    expect(g.data.heroes.kaito.shards).toBe(10);
    expect(g.canAwaken('kaito')).toBe(true);
    const atk0 = g.heroStats('kaito').atk;
    expect(g.awaken('kaito')).toBe(true);
    expect(g.stars('kaito')).toBe(1);
    expect(g.heroStats('kaito').atk).toBeGreaterThan(atk0);
    expect(g.canAwaken('kaito')).toBe(false);
  });

  it('a first-clear hero you already own becomes awakening shards', () => {
    const g = new Game(new MemoryStorage());
    g.grantHero('fenrik'); // e.g. summoned before clearing 1-1
    const shards = g.data.heroes.fenrik.shards;
    const r = g.completeStage(ALL_STAGES[0].id, true)!;
    expect(r.hero).toBe('fenrik');
    expect(r.heroShards).toBe(DUPLICATE_SHARDS);
    expect(g.data.heroes.fenrik.shards).toBe(shards + DUPLICATE_SHARDS);
    // a hero that is new is reported as such
    const g2 = new Game(new MemoryStorage());
    expect(g2.completeStage(ALL_STAGES[0].id, true)!.heroShards).toBeUndefined();
  });

  it('tower replays count as wins but pay nothing', () => {
    const g = new Game(new MemoryStorage());
    expect(g.completeTower(1, true)).not.toBeNull();
    const wins = g.data.stats.wins;
    const gold = g.count('gold');
    expect(g.completeTower(1, true)).toBeNull();
    expect(g.data.stats.wins).toBe(wins + 1);
    expect(g.count('gold')).toBe(gold);
    expect(g.data.tower).toBe(1);
  });

  it('four small tomes always complete a level (rounding up)', () => {
    for (let lv = 1; lv < 40; lv++) {
      const g = new Game(new MemoryStorage());
      g.addExp(Array.from({ length: lv - 1 }, (_, i) => expToNext(i + 1)).reduce((s, n) => s + n, 0));
      expect(g.level).toBe(lv);
      g.addItem('tome_s', 4);
      expect(g.useItem('tome_s', 4).ok).toBe(true);
      expect(g.level).toBe(lv + 1);
    }
  });

  it('tomes grant exp and are consumed', () => {
    const g = new Game(new MemoryStorage());
    const n = g.count('tome_s');
    const r = g.useItem('tome_s', 1);
    expect(r.ok).toBe(true);
    expect(g.count('tome_s')).toBe(n - 1);
    expect(g.data.exp).toBeGreaterThan(0);
  });
});

describe('summoning', () => {
  it('rates sum to 100 and include resources', () => {
    expect(SUMMON_TABLE.reduce((s, e) => s + e.weight, 0)).toBe(100);
    expect(SUMMON_TABLE.some((e) => e.result.kind === 'item')).toBe(true);
  });

  it('single and ten pulls cost the right currency and ten guarantees a hero', () => {
    const g = new Game(new MemoryStorage());
    const stones = g.count('starstone');
    const ten = g.summon(10)!;
    expect(ten.length).toBe(10);
    expect(ten.some((r) => r.kind === 'hero')).toBe(true);
    // the first ten-pull hero is new
    expect(ten.some((r) => r.kind === 'hero' && r.isNew)).toBe(true);
    expect(g.count('starstone')).toBeGreaterThanOrEqual(stones - 1000);
    g.addItem('scroll', 1);
    const s = g.count('starstone');
    expect(g.summon(1)!.length).toBe(1);
    expect(g.count('scroll')).toBe(0);
    expect(g.count('starstone')).toBeGreaterThanOrEqual(s); // scroll used, not stones
  });

  it('cannot summon without currency', () => {
    const g = new Game(new MemoryStorage());
    g.data.items.starstone = 50;
    g.data.items.scroll = 0;
    expect(g.summon(1)).toBeNull();
  });

  it('pity guarantees a hero within the limit and rates are sane', () => {
    const rng = new Rng(42);
    const st = { pity: 0, pulls: 1, owned: new Set<string>(['kaito']) };
    let heroes = 0;
    let maxGap = 0, gap = 0;
    for (let i = 0; i < 20000; i++) {
      const [r] = rollSummons(rng, 1, st, 10);
      if (r.kind === 'hero') { heroes++; maxGap = Math.max(maxGap, gap); gap = 0; } else gap++;
    }
    expect(maxGap).toBeLessThan(40);
    expect(heroes / 20000).toBeGreaterThan(0.075);
    expect(heroes / 20000).toBeLessThan(0.11);
  });

  it('all heroes are obtainable', () => {
    const rng = new Rng(1);
    const st = { pity: 0, pulls: 1, owned: new Set<string>() };
    const seen = new Set<string>();
    for (let i = 0; i < 3000; i++) for (const r of rollSummons(rng, 1, st, 10)) if (r.kind === 'hero') seen.add(r.heroId);
    expect(seen.size).toBe(HEROES.length);
  });
});

describe('save system', () => {
  it('persists and reloads', () => {
    const mem = new MemoryStorage();
    const g = new Game(mem);
    g.addExp(500);
    g.completeStage(ALL_STAGES[0].id, true);
    g.setTeam(['kaito', 'aldric', 'lucien', 'fenrik', null]);
    const g2 = new Game(mem);
    expect(g2.level).toBe(g.level);
    expect(g2.isCleared(ALL_STAGES[0].id)).toBe(true);
    expect(g2.data.team).toEqual(['kaito', 'aldric', 'lucien', 'fenrik', null]);
  });

  it('survives corrupt saves via the backup slot', () => {
    const mem = new MemoryStorage();
    const g = new Game(mem);
    g.addExp(300);
    g.touch();
    g.addExp(10);
    g.touch(); // creates a .bak
    mem.setItem(SAVE_KEY, '{corrupt');
    const g2 = new Game(mem);
    expect(g2.level).toBeGreaterThanOrEqual(1);
    expect(g2.data.heroes.kaito).toBeTruthy();
  });

  it('export / import round-trips', () => {
    const g = new Game(new MemoryStorage());
    g.completeStage(ALL_STAGES[0].id, true);
    const code = g.exportCode();
    const g2 = new Game(new MemoryStorage());
    expect(g2.importCode(code)).toBe(true);
    expect(g2.owns('fenrik')).toBe(true);
    expect(g2.importCode('garbage')).toBe(false);
  });

  it('migrate rejects junk and sanitises team', () => {
    expect(migrate(null)).toBeNull();
    expect(migrate({ foo: 1 })).toBeNull();
    const d = defaultSave();
    const m = migrate({ ...d, team: ['kaito', 'kaito', 'nobody', null, 'aldric'] })!;
    expect(m.team[2]).toBeNull();
    expect(m.team.filter(Boolean)).toEqual(['kaito', 'aldric']);
  });

  it('team setter removes duplicates and unowned heroes', () => {
    const g = new Game(new MemoryStorage());
    g.setTeam(['kaito', 'kaito', 'renji', 'aldric', null]);
    expect(g.data.team).toEqual(['kaito', null, null, 'aldric', null]);
  });
});
