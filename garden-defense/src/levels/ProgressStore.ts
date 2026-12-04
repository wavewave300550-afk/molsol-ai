/** The bits of `Storage` the store needs (so tests can pass a plain object). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** What the player has achieved on one level. */
export interface LevelRecord {
  readonly completed: boolean;
  /** Best result, 0 (never won) to 3 flowers. */
  readonly stars: number;
  readonly wins: number;
  readonly plays: number;
}

export interface WinOutcome {
  readonly firstClear: boolean;
  readonly improved: boolean;
  /** The level this win opened up, if any. */
  readonly unlocked: string | null;
}

interface SaveFile {
  version: 1;
  levels: Record<string, LevelRecord>;
  /** Debug: every level open regardless of progress. */
  unlockAll?: boolean;
  /** Plants the player has already met (their "New!" badge is gone). */
  seen?: string[];
}

export const PROGRESS_KEY = "sprout-siege:progress";
const EMPTY: LevelRecord = { completed: false, stars: 0, wins: 0, plays: 0 };

const count = (n: unknown, max = Number.MAX_SAFE_INTEGER): number =>
  typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : 0;

/**
 * The player's campaign progress, saved in local storage. Level 1 is always
 * open; each level opens when the one before it has been won. Reading is
 * forgiving (a missing, corrupt or older save just starts fresh, and
 * unknown levels are ignored); if storage is unavailable (private mode,
 * blocked), progress still works for the session, it just isn't kept.
 */
export class ProgressStore {
  private readonly ids: readonly string[];
  private readonly storage: StorageLike | null;
  private readonly key: string;
  private data: SaveFile;

  constructor(levelIds: readonly string[], storage: StorageLike | null, key = PROGRESS_KEY) {
    this.ids = levelIds;
    this.storage = storage;
    this.key = key;
    this.data = this.load();
  }

  record(id: string): LevelRecord {
    return this.data.levels[id] ?? EMPTY;
  }

  isUnlocked(id: string): boolean {
    const i = this.ids.indexOf(id);
    if (i < 0) return false;
    if (i === 0 || this.data.unlockAll) return true;
    return this.record(this.ids[i - 1]!).completed;
  }

  /** Levels won at least once. */
  get completedCount(): number {
    return this.ids.filter((id) => this.record(id).completed).length;
  }

  /** Flowers earned across the campaign (best per level). */
  get totalStars(): number {
    return this.ids.reduce((sum, id) => sum + this.record(id).stars, 0);
  }

  /** The furthest level the player can play. */
  get highestUnlocked(): string {
    let last = this.ids[0]!;
    for (const id of this.ids) if (this.isUnlocked(id)) last = id;
    return last;
  }

  /** Counts a level being started. */
  recordPlay(id: string): void {
    if (!this.ids.includes(id)) return;
    const r = this.record(id);
    this.data.levels[id] = { ...r, plays: r.plays + 1 };
    this.save();
  }

  /** Records a win (keeping the best flowers) and reports what it changed. */
  recordWin(id: string, stars: number): WinOutcome {
    if (!this.ids.includes(id)) return { firstClear: false, improved: false, unlocked: null };
    const before = this.record(id);
    const i = this.ids.indexOf(id);
    const next = this.ids[i + 1];
    const wasNextOpen = next ? this.isUnlocked(next) : true;
    const best = Math.max(before.stars, count(stars, 3));
    this.data.levels[id] = { completed: true, stars: best, wins: before.wins + 1, plays: before.plays };
    this.save();
    return {
      firstClear: !before.completed,
      improved: best > before.stars,
      unlocked: next && !wasNextOpen && this.isUnlocked(next) ? next : null,
    };
  }

  /** Debug: every level (and so every plant) is open. */
  get everythingOpen(): boolean {
    return this.data.unlockAll === true;
  }

  /** Whether the player has already met a plant (so it no longer wears a "New!" badge). */
  hasSeen(speciesId: string): boolean {
    return this.data.seen?.includes(speciesId) ?? false;
  }

  /** Notes that the player has met a plant (picked it up or planted it). */
  markSeen(speciesId: string): void {
    if (this.hasSeen(speciesId)) return;
    (this.data.seen ??= []).push(speciesId);
    this.save();
  }

  /** Debug: opens every level. */
  unlockAll(): void {
    this.data.unlockAll = true;
    this.save();
  }

  /** Forgets everything: back to only level 1. */
  reset(): void {
    this.data = { version: 1, levels: {} };
    try {
      this.storage?.removeItem(this.key);
    } catch {
      /* storage unavailable */
    }
  }

  private load(): SaveFile {
    const fresh: SaveFile = { version: 1, levels: {} };
    let raw: string | null = null;
    try {
      raw = this.storage?.getItem(this.key) ?? null;
    } catch {
      return fresh;
    }
    if (!raw) return fresh;
    try {
      const parsed = JSON.parse(raw) as Partial<SaveFile> | null;
      if (!parsed || parsed.version !== 1 || typeof parsed.levels !== "object" || parsed.levels === null) return fresh;
      for (const id of this.ids) {
        const r = (parsed.levels as Record<string, Partial<LevelRecord> | undefined>)[id];
        if (!r || typeof r !== "object") continue;
        const completed = r.completed === true;
        fresh.levels[id] = {
          completed,
          stars: completed ? Math.max(1, count(r.stars, 3)) : 0,
          wins: count(r.wins),
          plays: count(r.plays),
        };
      }
      if (parsed.unlockAll === true) fresh.unlockAll = true;
      if (Array.isArray(parsed.seen)) {
        const seen = parsed.seen.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 64).slice(0, 64);
        if (seen.length) fresh.seen = [...new Set(seen)];
      }
    } catch {
      /* corrupt save: start fresh */
    }
    return fresh;
  }

  private save(): void {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.data));
    } catch {
      /* storage full or unavailable: progress lasts for this session */
    }
  }
}
