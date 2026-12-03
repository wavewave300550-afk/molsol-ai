import { SAVE_KEY } from '../config/game';
import { TEST_MAX_ACCOUNT_LEVEL, TEST_START_ACCOUNT_LEVEL } from '../data/balance/testBalance';
import { defaultTeam, sanitizeTeam, type TeamIds } from '../data/roster';
import { Emitter } from './events';

export type GraphicsQuality = 'high' | 'low';

export interface SaveData {
  accountName: string;
  accountLevel: number;
  clearedStages: string[];
  towerHighest: number;
  /** Battle team (front 2 / back 3). */
  team: TeamIds;
  settings: {
    sound: boolean;
    volume: number;
    quality: GraphicsQuality;
    autoBattle: boolean;
  };
}

function defaults(): SaveData {
  return {
    accountName: 'Traveler',
    accountLevel: TEST_START_ACCOUNT_LEVEL,
    clearedStages: [],
    towerHighest: 0,
    team: defaultTeam(),
    settings: { sound: true, volume: 0.7, quality: 'high', autoBattle: false },
  };
}

/**
 * Local save in localStorage. Falls back to memory when storage is blocked
 * (private mode, sandboxed frames).
 */
export class SaveStore {
  readonly changed = new Emitter<{ change: SaveData }>();
  private data: SaveData;

  constructor() {
    this.data = this.load();
  }

  get(): Readonly<SaveData> {
    return this.data;
  }

  update(fn: (d: SaveData) => void): void {
    fn(this.data);
    this.data.accountLevel = Math.max(1, Math.min(TEST_MAX_ACCOUNT_LEVEL, Math.round(this.data.accountLevel)));
    this.persist();
    this.changed.emit('change', this.data);
  }

  reset(): void {
    const settings = this.data.settings;
    this.data = { ...defaults(), settings };
    this.persist();
    this.changed.emit('change', this.data);
  }

  private load(): SaveData {
    const base = defaults();
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      return {
        ...base,
        ...parsed,
        clearedStages: Array.isArray(parsed.clearedStages) ? parsed.clearedStages : [],
        team: sanitizeTeam(parsed.team),
        settings: { ...base.settings, ...(parsed.settings ?? {}) },
      };
    } catch {
      return base;
    }
  }

  private persist(): void {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.data));
    } catch {
      /* storage unavailable: keep in memory */
    }
  }
}
