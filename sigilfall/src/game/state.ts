/**
 * Player progression + save system. All persistent state lives in SaveData; the Game
 * class owns every mutation and autosaves after each one.
 */
import { Emitter } from '../core/emitter';
import { Rng } from '../core/rng';
import {
  AWAKEN_GOLD, AWAKEN_SHARDS, DUPLICATE_SHARDS, MAX_LEVEL, MAX_STARS, SUMMON_COST_SINGLE, SUMMON_COST_TEN,
  expToNext, powerRating, scaleStats, stageExp, stageGold, type ScaledStats,
} from '../data/balance';
import { ALL_STAGES, CHAPTERS, getStage, type StageDef } from '../data/campaign';
import { HEROES, HERO_MAP, STARTER_HEROES } from '../data/heroes';
import type { ItemId } from '../data/items';
import { towerFloor } from '../data/tower';
import { rollSummons, type SummonResult } from './summon';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'sigilfall.save';

export interface HeroRecord {
  stars: number;
  shards: number;
  obtained: number;
}

export interface Settings {
  music: number;
  sfx: number;
  speed: 1 | 2;
  auto: boolean;
}

export interface SaveData {
  v: number;
  created: number;
  saved: number;
  level: number;
  exp: number;
  items: Record<ItemId, number>;
  heroes: Record<string, HeroRecord>;
  /** hero ids by slot: 0-1 front row, 2-4 back row */
  team: (string | null)[];
  cleared: Record<string, number>;
  seen: Record<string, 1>;
  tower: number;
  pity: number;
  pulls: number;
  settings: Settings;
  stats: { battles: number; wins: number };
  seed: number;
}

export interface RewardSummary {
  exp: number;
  gold: number;
  starstone: number;
  scroll: number;
  prism: number;
  hero?: string;
  /** set when the first-clear hero was already owned and became awakening shards */
  heroShards?: number;
  firstClear: boolean;
  levelBefore: number;
  levelAfter: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** In-memory fallback when localStorage is unavailable (private mode, sandboxed frames). */
export class MemoryStorage implements StorageLike {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

export function safeStorage(): StorageLike {
  try {
    const ls = globalThis.localStorage;
    const probe = '__sigilfall_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return new MemoryStorage();
  }
}

export function defaultSave(now = Date.now()): SaveData {
  const heroes: Record<string, HeroRecord> = {};
  for (const id of STARTER_HEROES) heroes[id] = { stars: 0, shards: 0, obtained: now };
  return {
    v: SAVE_VERSION,
    created: now,
    saved: now,
    level: 1,
    exp: 0,
    items: { starstone: 1500, gold: 5000, scroll: 0, tome_s: 2, tome_l: 0, prism: 0 },
    heroes,
    team: ['aldric', 'kaito', 'lucien', null, null],
    cleared: {},
    seen: {},
    tower: 0,
    pity: 0,
    pulls: 0,
    settings: { music: 0.6, sfx: 0.9, speed: 1, auto: false },
    stats: { battles: 0, wins: 0 },
    seed: (now ^ 0x51f15e) >>> 0,
  };
}

/** Validate / upgrade a parsed save; returns null if unusable. */
export function migrate(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SaveData>;
  if (typeof r.level !== 'number' || !r.heroes || typeof r.heroes !== 'object') return null;
  const d = defaultSave(r.created ?? Date.now());
  const merged: SaveData = {
    ...d,
    ...r,
    items: { ...d.items, ...(r.items ?? {}) },
    settings: { ...d.settings, ...(r.settings ?? {}) },
    stats: { ...d.stats, ...(r.stats ?? {}) },
    cleared: { ...(r.cleared ?? {}) },
    seen: { ...(r.seen ?? {}) },
    v: SAVE_VERSION,
  } as SaveData;
  // drop unknown heroes, clamp values
  for (const id of Object.keys(merged.heroes)) if (!HERO_MAP[id]) delete merged.heroes[id];
  if (!Object.keys(merged.heroes).length) for (const id of STARTER_HEROES) merged.heroes[id] = { stars: 0, shards: 0, obtained: Date.now() };
  merged.level = Math.max(1, Math.min(MAX_LEVEL, Math.floor(merged.level)));
  const seenIds = new Set<string>();
  merged.team = Array.from({ length: 5 }, (_, i) => {
    const id = Array.isArray(r.team) ? r.team[i] : null;
    if (!id || !merged.heroes[id] || seenIds.has(id)) return null;
    seenIds.add(id);
    return id;
  });
  if (!merged.team.some(Boolean)) merged.team = defaultSave().team.map((id) => (id && merged.heroes[id] ? id : null));
  for (const k of Object.keys(merged.items) as ItemId[]) merged.items[k] = Math.max(0, Math.floor(merged.items[k] || 0));
  return merged;
}

function isUsable(txt: string): boolean {
  try {
    return !!migrate(JSON.parse(txt));
  } catch {
    return false;
  }
}

type GameEvents = { change: SaveData; levelUp: { from: number; to: number } };

export class Game extends Emitter<GameEvents> {
  data: SaveData;
  private rng: Rng;

  constructor(private storage: StorageLike = safeStorage()) {
    super();
    this.data = this.load() ?? defaultSave();
    this.rng = new Rng(this.data.seed ^ this.data.pulls);
  }

  // ------------------------------------------------------------------ persistence
  load(): SaveData | null {
    const read = (key: string): SaveData | null => {
      try {
        const txt = this.storage.getItem(key);
        return txt ? migrate(JSON.parse(txt)) : null;
      } catch {
        return null;
      }
    };
    // fall back to the backup slot when the main save is missing, corrupt or unusable
    return read(SAVE_KEY) ?? read(SAVE_KEY + '.bak');
  }

  save(): void {
    this.data.saved = Date.now();
    try {
      const txt = JSON.stringify(this.data);
      const prev = this.storage.getItem(SAVE_KEY);
      // only rotate a save that is still usable into the backup slot
      if (prev && prev !== txt && isUsable(prev)) this.storage.setItem(SAVE_KEY + '.bak', prev);
      this.storage.setItem(SAVE_KEY, txt);
    } catch {
      /* storage full or blocked: keep playing in memory */
    }
  }

  private commit(): void {
    this.save();
    this.emit('change', this.data);
  }

  reset(): void {
    this.data = defaultSave();
    this.rng = new Rng(this.data.seed);
    this.commit();
  }

  exportCode(): string {
    const json = JSON.stringify(this.data);
    return 'SGF1.' + btoa(unescape(encodeURIComponent(json)));
  }

  importCode(code: string): boolean {
    try {
      const body = code.trim().replace(/^SGF1\./, '');
      const parsed = migrate(JSON.parse(decodeURIComponent(escape(atob(body)))));
      if (!parsed) return false;
      this.data = parsed;
      this.commit();
      return true;
    } catch {
      return false;
    }
  }

  // ------------------------------------------------------------------ account
  get level(): number { return this.data.level; }
  get expNeeded(): number { return expToNext(this.data.level); }

  addExp(amount: number): { from: number; to: number } {
    const from = this.data.level;
    if (this.data.level >= MAX_LEVEL) return { from, to: from };
    this.data.exp += Math.max(0, Math.round(amount));
    while (this.data.level < MAX_LEVEL && this.data.exp >= expToNext(this.data.level)) {
      this.data.exp -= expToNext(this.data.level);
      this.data.level++;
    }
    if (this.data.level >= MAX_LEVEL) this.data.exp = 0;
    const to = this.data.level;
    if (to > from) this.emit('levelUp', { from, to });
    return { from, to };
  }

  // ------------------------------------------------------------------ items
  count(id: ItemId): number { return this.data.items[id] ?? 0; }
  addItem(id: ItemId, n: number): void { this.data.items[id] = Math.max(0, this.count(id) + Math.round(n)); }

  useItem(id: ItemId, n = 1): { ok: boolean; exp?: number; from?: number; to?: number } {
    if (this.count(id) < n || n <= 0) return { ok: false };
    if (id !== 'tome_s' && id !== 'tome_l') return { ok: false };
    if (this.data.level >= MAX_LEVEL) return { ok: false };
    let total = 0;
    let from = this.data.level;
    let used = 0;
    for (let i = 0; i < n && this.data.level < MAX_LEVEL; i++) {
      const gain = Math.ceil(expToNext(this.data.level) * (id === 'tome_s' ? 0.25 : 1));
      total += gain;
      this.addExp(gain);
      used++;
    }
    this.data.items[id] -= used;
    this.commit();
    return { ok: true, exp: total, from, to: this.data.level };
  }

  // ------------------------------------------------------------------ heroes
  owns(id: string): boolean { return !!this.data.heroes[id]; }
  ownedHeroes(): string[] { return HEROES.filter((h) => this.owns(h.id)).map((h) => h.id); }
  stars(id: string): number { return this.data.heroes[id]?.stars ?? 0; }

  /** Hero level always equals the account level. */
  heroStats(id: string): ScaledStats {
    return scaleStats(HERO_MAP[id].base, this.data.level, this.stars(id));
  }
  heroPower(id: string): number { return powerRating(this.heroStats(id)); }
  teamPower(): number {
    return this.data.team.reduce((s, id) => s + (id ? this.heroPower(id) : 0), 0);
  }

  grantHero(id: string): boolean {
    if (!HERO_MAP[id]) return false;
    if (this.owns(id)) {
      this.data.heroes[id].shards += DUPLICATE_SHARDS;
      return false;
    }
    this.data.heroes[id] = { stars: 0, shards: 0, obtained: Date.now() };
    const empty = this.data.team.indexOf(null);
    if (empty >= 0) this.data.team[empty] = id;
    return true;
  }

  awakenCost(id: string): { shards: number; gold: number; toStar: number } | null {
    const st = this.stars(id);
    if (!this.owns(id) || st >= MAX_STARS) return null;
    return { shards: AWAKEN_SHARDS[st + 1], gold: AWAKEN_GOLD[st + 1], toStar: st + 1 };
  }

  canAwaken(id: string): boolean {
    const c = this.awakenCost(id);
    if (!c) return false;
    const rec = this.data.heroes[id];
    return rec.shards + this.count('prism') >= c.shards && this.count('gold') >= c.gold;
  }

  awaken(id: string): boolean {
    const c = this.awakenCost(id);
    if (!c || !this.canAwaken(id)) return false;
    const rec = this.data.heroes[id];
    const fromOwn = Math.min(rec.shards, c.shards);
    rec.shards -= fromOwn;
    this.data.items.prism -= c.shards - fromOwn;
    this.data.items.gold -= c.gold;
    rec.stars = c.toStar;
    this.commit();
    return true;
  }

  setTeam(team: (string | null)[]): void {
    const seen = new Set<string>();
    this.data.team = Array.from({ length: 5 }, (_, i) => {
      const id = team[i] ?? null;
      if (!id || !this.owns(id) || seen.has(id)) return null;
      seen.add(id);
      return id;
    });
    this.commit();
  }

  // ------------------------------------------------------------------ summoning
  summonCost(count: 1 | 10): { currency: 'scroll' | 'starstone'; amount: number } | null {
    if (this.count('scroll') >= count) return { currency: 'scroll', amount: count };
    const stones = count === 10 ? SUMMON_COST_TEN : SUMMON_COST_SINGLE;
    if (this.count('starstone') >= stones) return { currency: 'starstone', amount: stones };
    return null;
  }

  summon(count: 1 | 10): SummonResult[] | null {
    const cost = this.summonCost(count);
    if (!cost) return null;
    this.data.items[cost.currency] -= cost.amount;
    const st = { pity: this.data.pity, pulls: this.data.pulls, owned: new Set(Object.keys(this.data.heroes)) };
    const results = rollSummons(this.rng, count, st, DUPLICATE_SHARDS);
    this.data.pity = st.pity;
    this.data.pulls = st.pulls;
    for (const r of results) {
      if (r.kind === 'hero') this.grantHero(r.heroId);
      else this.addItem(r.itemId, r.amount);
    }
    this.commit();
    return results;
  }

  // ------------------------------------------------------------------ campaign
  isCleared(stageId: string): boolean { return (this.data.cleared[stageId] ?? 0) > 0; }

  isStageUnlocked(stageId: string): boolean {
    const i = ALL_STAGES.findIndex((s) => s.id === stageId);
    if (i <= 0) return i === 0;
    return this.isCleared(ALL_STAGES[i - 1].id);
  }

  isChapterUnlocked(ch: number): boolean {
    const c = CHAPTERS.find((x) => x.id === ch);
    return !!c && this.isStageUnlocked(c.stages[0].id);
  }

  /** The furthest stage the player can play (first uncleared, or the last stage). */
  currentStage(): StageDef {
    return ALL_STAGES.find((s) => !this.isCleared(s.id)) ?? ALL_STAGES[ALL_STAGES.length - 1];
  }

  private grant(r: Omit<RewardSummary, 'levelBefore' | 'levelAfter' | 'firstClear'>): { from: number; to: number } {
    this.addItem('gold', r.gold);
    this.addItem('starstone', r.starstone);
    this.addItem('scroll', r.scroll);
    this.addItem('prism', r.prism);
    if (r.hero) this.grantHero(r.hero);
    return this.addExp(r.exp);
  }

  completeStage(stageId: string, won: boolean): RewardSummary | null {
    this.data.stats.battles++;
    if (!won) {
      this.commit();
      return null;
    }
    this.data.stats.wins++;
    const st = getStage(stageId);
    const first = !this.isCleared(stageId);
    const fr = st.firstReward;
    const r = {
      exp: stageExp(st.recLevel, first),
      gold: stageGold(st.recLevel, first),
      starstone: first ? fr.starstone : 0,
      scroll: first ? fr.scroll ?? 0 : 0,
      prism: first ? fr.prism ?? 0 : 0,
      hero: first && fr.hero ? fr.hero : undefined,
    };
    const dupShards = r.hero && this.owns(r.hero) ? DUPLICATE_SHARDS : 0;
    this.data.cleared[stageId] = (this.data.cleared[stageId] ?? 0) + 1;
    const lv = this.grant(r);
    this.commit();
    return { ...r, heroShards: dupShards || undefined, firstClear: first, levelBefore: lv.from, levelAfter: lv.to };
  }

  completeTower(floor: number, won: boolean): RewardSummary | null {
    this.data.stats.battles++;
    if (won) this.data.stats.wins++;
    if (!won || floor !== this.data.tower + 1) {
      this.commit();
      return null;
    }
    const f = towerFloor(floor);
    this.data.tower = floor;
    const r = { ...f.reward, hero: undefined };
    const lv = this.grant(r);
    this.commit();
    return { ...r, firstClear: true, levelBefore: lv.from, levelAfter: lv.to };
  }

  // ------------------------------------------------------------------ misc
  markSeen(key: string): void {
    this.data.seen[key] = 1;
    this.commit();
  }
  hasSeen(key: string): boolean { return !!this.data.seen[key]; }

  updateSettings(s: Partial<Settings>): void {
    Object.assign(this.data.settings, s);
    this.commit();
  }

  /** Convenience used by UI after granting things outside of the helpers above. */
  touch(): void { this.commit(); }
}
