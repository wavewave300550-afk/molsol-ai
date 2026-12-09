// The persistent game model: every player action goes through this class.
// Actions return a Result; the UI shows `msg` when ok is false.
import {
  BUILD_ROOMS, CORE_LEVELS, CORE_POS, ENTRANCE, H, RARITY, RESEARCH, ROOMS, SPECIES, TRAPS, W, rarityAllowed,
} from './data';
import {
  boundsFor, corridorAxis, idx, inBounds, isCoreTile, isEntrance, isOpenTile, pathExists, roomAt,
} from './grid';
import {
  Tile, type Cost, type GameState, type MonsterInst, type ResKey, type Resources, type RoomInst, type RoomType,
  type SpeciesId, type Stats, type TrapInst, type TrapType,
} from './types';

export interface Result { ok: boolean; msg?: string }
const ok = (msg?: string): Result => ({ ok: true, msg });
const fail = (msg: string): Result => ({ ok: false, msg });

export const SAVE_VERSION = 1;

export interface Mods {
  digMult: number; roomCostMult: number; doorHpMult: number; deployBonus: number; advMoveMult: number;
  goldInc: number; manaInc: number; crystalInc: number; killGold: number; soulMult: number;
  monHp: number; monAtk: number; monStartMana: number; monManaGain: number; monAspd: number; monMove: number; monRegen: number;
  trapDmg: number; trapCd: number; rogueDetect: number; disarmTime: number; trapStatusDur: number; trapCapBonus: number; overcharge: boolean;
  debuffDur: number; lifesteal: number; advDefDown: number; necro: number; advHealMult: number; advManaMult: number;
  coreHpMult: number; coreBolt: boolean; coreSoulMult: number; coreWrath: boolean; corePulse: boolean;
}

export type ChangeKind = 'res' | 'layout' | 'monsters' | 'research' | 'core' | 'wave' | 'all';

export const TIER_MULT = [1, 1.3, 1.7];
export const RARITY_LEVEL_CAP: Record<string, number> = { common: 30, uncommon: 35, rare: 40, epic: 45, legendary: 50, mythic: 60 };

const ROOM_TILE_TYPES_FOR_TRAPS: (RoomType | null)[] = [null, 'trapcorridor', 'guardian', 'boss'];

export function newGameState(seed = (Math.random() * 1e9) | 0): GameState {
  const tiles = new Array(W * H).fill(Tile.Rock);
  const b6 = boundsFor(6);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x < b6.x0 || x > b6.x1 || y < b6.y0 || y > b6.y1) tiles[idx(x, y)] = Tile.Bedrock;
  }
  const open = (x: number, y: number) => { tiles[idx(x, y)] = Tile.Floor; };
  // the forgotten cavern: a winding tunnel from the entrance to the core
  open(ENTRANCE.x, ENTRANCE.y);
  for (let y = 8; y <= 12; y++) open(16, y);
  for (let x = 16; x <= 18; x++) open(x, 12);
  for (let y = 12; y <= 17; y++) open(18, y);
  for (let x = 16; x <= 18; x++) open(x, 17);
  for (let y = 17; y <= 21; y++) open(16, y);
  for (let y = CORE_POS.y; y < CORE_POS.y + 3; y++) for (let x = CORE_POS.x; x < CORE_POS.x + 3; x++) open(x, y);
  // an empty side cave, ready for a first room
  for (let y = 13; y <= 15; y++) for (let x = 12; x <= 14; x++) open(x, y);
  open(15, 14); open(16, 14);
  for (let y = 12; y <= 14; y++) open(16, y);

  const s: GameState = {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    seed,
    wave: 1,
    bestWave: 0,
    coreLevel: 1,
    res: { gold: 650, mana: 260, crystal: 30, soul: 0 },
    tiles,
    rooms: [{ id: 1, type: 'core', x: CORE_POS.x, y: CORE_POS.y, w: 3, h: 3, level: 1 }],
    doors: [],
    traps: [{ id: 2, type: 'spike', x: 16, y: 10, level: 1 }],
    monsters: [],
    research: [],
    nextId: 3,
    stats: { kills: 0, wins: 0, losses: 0, heroesSlain: 0, playSeconds: 0, monstersSummoned: 0 },
    tutorial: 0,
    lastResult: null,
    retry: 0,
  };
  const mk = (species: SpeciesId, x: number, y: number): MonsterInst => ({
    id: s.nextId++, species, level: 1, xp: 0, tier: 0, ranks: { vit: 0, pow: 0, grd: 0 }, skillLv: 1,
    post: { x, y }, boss: null, kills: 0,
  });
  s.monsters.push(mk('skeleton', 18, 14), mk('skeleton', 16, 19), mk('imp', 17, 17));
  return s;
}

/** Fill in fields missing from older saves; throw if the data is unusable. */
export function migrate(raw: unknown): GameState {
  const s = raw as GameState;
  if (!s || typeof s !== 'object' || !Array.isArray(s.tiles) || s.tiles.length !== W * H) throw new Error('bad save');
  const d = newGameState(s.seed ?? 1);
  const out: GameState = { ...d, ...s };
  out.res = { ...d.res, ...(s.res || {}) };
  out.stats = { ...d.stats, ...(s.stats || {}) };
  out.rooms = Array.isArray(s.rooms) ? s.rooms : d.rooms;
  out.doors = Array.isArray(s.doors) ? s.doors : [];
  out.traps = Array.isArray(s.traps) ? s.traps : [];
  out.monsters = (Array.isArray(s.monsters) ? s.monsters : []).filter((m) => SPECIES[m.species]).map((m) => ({
    ...m, ranks: Object.assign({ vit: 0, pow: 0, grd: 0 }, m.ranks || {}), skillLv: m.skillLv || 1, kills: m.kills || 0, tier: m.tier || 0,
  }));
  out.research = Array.isArray(s.research) ? s.research : [];
  out.version = SAVE_VERSION;
  return out;
}

export class Game {
  s: GameState;
  private listeners = new Set<(k: ChangeKind) => void>();
  private modsCache: Mods | null = null;

  constructor(state: GameState) { this.s = state; }

  on(fn: (k: ChangeKind) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(k: ChangeKind): void {
    if (k === 'research' || k === 'core' || k === 'layout' || k === 'all') this.modsCache = null;
    for (const f of this.listeners) f(k);
  }

  // ---------- modifiers ----------

  has(id: string): boolean { return this.s.research.includes(id); }

  mods(): Mods {
    if (this.modsCache) return this.modsCache;
    const h = (id: string) => this.has(id);
    const core6 = this.s.coreLevel >= 6 ? 1.5 : 1;
    const m: Mods = {
      digMult: h('i1') ? 0.5 : 1,
      roomCostMult: h('i4') ? 0.8 : 1,
      doorHpMult: (h('i2') ? 2 : 1) * (h('i5') ? 1.5 : 1),
      deployBonus: h('i3') ? 2 : 0,
      advMoveMult: h('i5') ? 0.88 : 1,
      goldInc: (h('p1') ? 1.25 : 1) * core6,
      manaInc: (h('p2') ? 1.25 : 1) * core6,
      crystalInc: (h('p3') ? 1.35 : 1) * core6,
      killGold: h('p4') ? 1.5 : 1,
      soulMult: h('p5') ? 1.5 : 1,
      monHp: (h('m1') ? 1.15 : 1) * (this.s.coreLevel >= 6 ? 1.15 : 1),
      monAtk: (h('m2') ? 1.12 : 1) * (this.s.coreLevel >= 6 ? 1.15 : 1),
      monStartMana: h('m3') ? 0.4 : 0,
      monManaGain: h('m3') ? 1.2 : 1,
      monAspd: h('m4') ? 1.12 : 1,
      monMove: h('m4') ? 1.1 : 1,
      monRegen: h('m5') ? 0.015 : 0,
      trapDmg: (h('t1') ? 1.25 : 1) * (1 + 0.12 * (this.s.coreLevel - 1)),
      trapCd: h('t2') ? 0.8 : 1,
      rogueDetect: h('t3') ? 0.6 : 1,
      disarmTime: h('t3') ? 1.6 : 1,
      trapStatusDur: h('t4') ? 1.4 : 1,
      trapCapBonus: h('t4') ? 2 : 0,
      overcharge: h('t5'),
      debuffDur: h('d1') ? 1.3 : 1,
      lifesteal: h('d2') ? 0.1 : 0,
      advDefDown: h('d3') ? 0.12 : 0,
      necro: h('d4') ? 0.25 : 0,
      advHealMult: h('d5') ? 0.6 : 1,
      advManaMult: h('d5') ? 0.8 : 1,
      coreHpMult: h('c1') ? 1.4 : 1,
      coreBolt: h('c2'),
      coreSoulMult: h('c3') ? 0.75 : 1,
      coreWrath: h('c4'),
      corePulse: h('c5'),
    };
    this.modsCache = m;
    return m;
  }

  // ---------- resources ----------

  caps(): { gold: number; mana: number } {
    const lv = (t: RoomType) => this.s.rooms.filter((r) => r.type === t).reduce((a, r) => a + r.level, 0);
    return {
      gold: 1500 + 1000 * lv('treasury') + 1000 * (this.s.coreLevel - 1),
      mana: 1200 + 800 * lv('manachamber') + 600 * (this.s.coreLevel - 1),
    };
  }

  /** Production per wave, by source. */
  income(): { core: Resources; rooms: Resources; total: Resources } {
    const L = this.s.coreLevel;
    const m = this.mods();
    const core: Resources = { gold: 80 + 40 * L, mana: 60 + 35 * L, crystal: 4 + 3 * L, soul: 0 };
    const rooms: Resources = { gold: 0, mana: 0, crystal: 0, soul: 0 };
    for (const r of this.s.rooms) {
      if (r.type === 'treasury') rooms.gold += 60 * r.level;
      if (r.type === 'manachamber') rooms.mana += 60 * r.level;
      if (r.type === 'crystalmine') rooms.crystal += 10 * r.level;
    }
    const total: Resources = {
      gold: Math.round((core.gold + rooms.gold) * m.goldInc),
      mana: Math.round((core.mana + rooms.mana) * m.manaInc),
      crystal: Math.round((core.crystal + rooms.crystal) * m.crystalInc),
      soul: 0,
    };
    return { core, rooms, total };
  }

  canAfford(c: Cost): boolean {
    return (Object.keys(c) as ResKey[]).every((k) => (this.s.res[k] ?? 0) >= (c[k] ?? 0));
  }

  missing(c: Cost): string {
    const names: Record<ResKey, string> = { gold: 'ทอง', mana: 'มานา', crystal: 'ผลึก', soul: 'วิญญาณ' };
    const lack = (Object.keys(c) as ResKey[]).filter((k) => (this.s.res[k] ?? 0) < (c[k] ?? 0));
    return lack.length ? `${lack.map((k) => names[k]).join(', ')} ไม่พอ` : '';
  }

  private pay(c: Cost): boolean {
    if (!this.canAfford(c)) return false;
    for (const k of Object.keys(c) as ResKey[]) this.s.res[k] -= c[k] ?? 0;
    this.emit('res');
    return true;
  }

  /** Add resources, respecting gold/mana storage caps. Returns what was actually added. */
  gain(r: Partial<Resources>): Resources {
    const caps = this.caps();
    const got: Resources = { gold: 0, mana: 0, crystal: 0, soul: 0 };
    for (const k of Object.keys(r) as ResKey[]) {
      const v = Math.max(0, Math.round(r[k] ?? 0));
      const before = this.s.res[k];
      let after = before + v;
      if (k === 'gold') after = Math.max(before, Math.min(after, caps.gold));
      if (k === 'mana') after = Math.max(before, Math.min(after, caps.mana));
      this.s.res[k] = after;
      got[k] = after - before;
    }
    this.emit('res');
    return got;
  }

  // ---------- rooms ----------

  roomsOf(t: RoomType): RoomInst[] { return this.s.rooms.filter((r) => r.type === t); }
  roomLevel(t: RoomType): number { return this.roomsOf(t).reduce((a, r) => Math.max(a, r.level), 0); }
  roomMaxLevel(): number { return CORE_LEVELS[this.s.coreLevel - 1].roomMaxLevel; }
  roomMaxCount(t: RoomType): number {
    if (t === 'boss') return this.s.coreLevel >= 5 ? 2 : 1;
    return ROOMS[t].maxCount;
  }

  digCost(): number { return Math.round(10 * this.mods().digMult); }

  roomCost(t: RoomType): Cost {
    const base = ROOMS[t].cost;
    const n = this.roomsOf(t).length;
    const k = (1 + 0.5 * n) * this.mods().roomCostMult;
    const c: Cost = {};
    for (const key of Object.keys(base) as ResKey[]) c[key] = Math.round((base[key] ?? 0) * k);
    return c;
  }

  roomUpgradeCost(r: RoomInst): Cost {
    const base = ROOMS[r.type].cost;
    const k = this.mods().roomCostMult;
    const c: Cost = { gold: Math.round((base.gold ?? 100) * 0.9 * r.level * k) };
    if (r.level >= 2) c.crystal = Math.round((10 + (base.crystal ?? 0) * 0.5) * r.level);
    return c;
  }

  roomFootprint(t: RoomType, rot: number): { w: number; h: number } {
    const d = ROOMS[t];
    return rot % 2 ? { w: d.h, h: d.w } : { w: d.w, h: d.h };
  }

  /** Validate a room placement. Returns dig tiles count on success. */
  checkRoom(t: RoomType, x: number, y: number, rot: number): Result & { dig?: number; cost?: Cost } {
    const d = ROOMS[t];
    if (d.unlock > this.s.coreLevel) return fail(`ต้องการ Dungeon Core ระดับ ${d.unlock}`);
    if (this.roomsOf(t).length >= this.roomMaxCount(t)) return fail('สร้างห้องประเภทนี้ครบจำนวนแล้ว');
    const { w, h } = this.roomFootprint(t, rot);
    let dig = 0;
    let touches = false;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      if (!inBounds(xx, yy, this.s.coreLevel)) return fail('อยู่นอกเขตก่อสร้าง');
      if (isEntrance(xx, yy) || isCoreTile(xx, yy)) return fail('ทับทางเข้าหรือแกนดันเจี้ยน');
      if (roomAt(this.s, xx, yy)) return fail('ทับห้องอื่น');
      if (this.s.doors.some((dd) => dd.x === xx && dd.y === yy)) return fail('ทับประตู');
      if (this.s.traps.some((tt) => tt.x === xx && tt.y === yy) && t !== 'trapcorridor' && t !== 'guardian' && t !== 'boss') return fail('ทับกับดัก');
      const tile = this.s.tiles[idx(xx, yy)];
      if (tile === Tile.Bedrock) return fail('ชั้นหินแข็ง ขุดไม่ได้');
      if (tile === Tile.Rock) dig++;
      else touches = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = xx + dx, ny = yy + dy;
        if ((nx < x || nx >= x + w || ny < y || ny >= y + h) && isOpenTile(this.s, nx, ny)) touches = true;
      }
    }
    if (!touches) return fail('ห้องต้องเชื่อมกับพื้นที่ที่ขุดแล้ว');
    const cost = { ...this.roomCost(t) };
    cost.gold = (cost.gold ?? 0) + dig * this.digCost();
    if (!this.canAfford(cost)) return { ...fail(this.missing(cost)), dig, cost };
    return { ok: true, dig, cost };
  }

  placeRoom(t: RoomType, x: number, y: number, rot: number): Result {
    const c = this.checkRoom(t, x, y, rot);
    if (!c.ok || !c.cost) return c;
    if (!this.pay(c.cost)) return fail(this.missing(c.cost));
    const { w, h } = this.roomFootprint(t, rot);
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.s.tiles[idx(xx, yy)] = Tile.Floor;
    // traps inside rooms that don't allow them are removed (only possible for allowed types anyway)
    this.s.rooms.push({ id: this.s.nextId++, type: t, x, y, w, h, level: 1 });
    this.emit('layout');
    return ok(`สร้าง ${ROOMS[t].name} แล้ว`);
  }

  upgradeRoom(id: number): Result {
    const r = this.s.rooms.find((q) => q.id === id);
    if (!r || r.type === 'core') return fail('ไม่พบห้อง');
    if (r.level >= this.roomMaxLevel()) return fail(`อัปเกรดแกนดันเจี้ยนเพื่อปลดล็อกเลเวลห้องที่สูงขึ้น`);
    const c = this.roomUpgradeCost(r);
    if (!this.pay(c)) return fail(this.missing(c));
    r.level++;
    this.emit('layout');
    return ok(`${ROOMS[r.type].name} Lv.${r.level}`);
  }

  sellRoom(id: number): Result {
    const r = this.s.rooms.find((q) => q.id === id);
    if (!r || r.type === 'core') return fail('ไม่สามารถรื้อห้องนี้ได้');
    if (r.type === 'boss' && this.s.monsters.some((m) => m.boss === r.id)) {
      for (const m of this.s.monsters) if (m.boss === r.id) { m.boss = null; m.post = null; }
    }
    const refund = Math.round((ROOMS[r.type].cost.gold ?? 0) * 0.4 * r.level);
    this.s.rooms = this.s.rooms.filter((q) => q !== r);
    // traps left on tiles that no longer allow them
    this.s.traps = this.s.traps.filter((t) => this.trapTileOk(t.x, t.y));
    this.gain({ gold: refund });
    this.emit('layout');
    this.emit('monsters');
    return ok(`รื้อห้องแล้ว ได้คืน ${refund} ทอง`);
  }

  // ---------- digging ----------

  checkDig(x: number, y: number): Result {
    if (!inBounds(x, y, this.s.coreLevel)) return fail('อยู่นอกเขตก่อสร้าง');
    const t = this.s.tiles[idx(x, y)];
    if (t === Tile.Bedrock) return fail('ชั้นหินแข็ง');
    if (t === Tile.Floor) return fail('ขุดแล้ว');
    const adj = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => isOpenTile(this.s, x + dx, y + dy));
    if (!adj) return fail('ต้องขุดต่อจากพื้นที่ที่เปิดแล้ว');
    if (this.s.res.gold < this.digCost()) return fail('ทองไม่พอ');
    return ok();
  }

  dig(x: number, y: number): Result {
    const c = this.checkDig(x, y);
    if (!c.ok) return c;
    this.s.res.gold -= this.digCost();
    this.s.tiles[idx(x, y)] = Tile.Floor;
    this.emit('res');
    this.emit('layout');
    return ok();
  }

  checkFill(x: number, y: number): Result {
    if (!isOpenTile(this.s, x, y)) return fail('เป็นหินอยู่แล้ว');
    if (isEntrance(x, y) || isCoreTile(x, y)) return fail('ถมทางเข้าหรือแกนไม่ได้');
    if (roomAt(this.s, x, y)) return fail('รื้อห้องก่อนจึงจะถมได้');
    if (this.s.doors.some((d) => d.x === x && d.y === y)) return fail('มีประตูอยู่');
    if (this.s.traps.some((d) => d.x === x && d.y === y)) return fail('มีกับดักอยู่');
    if (this.s.monsters.some((m) => m.post && m.post.x === x && m.post.y === y)) return fail('มีมอนสเตอร์ประจำการอยู่');
    if (!pathExists(this.s, x, y)) return fail('ห้ามปิดเส้นทางจากทางเข้าไปยังแกน');
    return ok();
  }

  fill(x: number, y: number): Result {
    const c = this.checkFill(x, y);
    if (!c.ok) return c;
    this.s.tiles[idx(x, y)] = Tile.Rock;
    this.emit('layout');
    return ok();
  }

  // ---------- doors ----------

  doorCap(): number { return 2 + this.s.coreLevel; }
  doorCost(): Cost { return { gold: 80 }; }
  doorUpgradeCost(level: number): Cost { return level === 1 ? { gold: 220 } : { gold: 450, crystal: 25 }; }
  doorMaxHp(level: number): number {
    return Math.round(320 * level * (1 + 0.3 * (this.s.coreLevel - 1)) * (1 + 0.04 * (this.s.wave - 1)) * this.mods().doorHpMult);
  }

  checkDoor(x: number, y: number): Result {
    if (this.s.doors.length >= this.doorCap()) return fail(`ประตูครบ ${this.doorCap()} บานแล้ว`);
    if (!isOpenTile(this.s, x, y)) return fail('ต้องวางบนทางเดิน');
    if (isEntrance(x, y) || isCoreTile(x, y) || roomAt(this.s, x, y)) return fail('ต้องวางบนทางเดินนอกห้อง');
    if (this.s.doors.some((d) => d.x === x && d.y === y)) return fail('มีประตูแล้ว');
    if (this.s.traps.some((d) => d.x === x && d.y === y)) return fail('มีกับดักอยู่');
    if (!corridorAxis(this.s, x, y)) return fail('ประตูต้องอยู่ในทางเดินตรงกว้าง 1 ช่อง');
    if (!this.canAfford(this.doorCost())) return fail(this.missing(this.doorCost()));
    return ok();
  }

  placeDoor(x: number, y: number): Result {
    const c = this.checkDoor(x, y);
    if (!c.ok) return c;
    this.pay(this.doorCost());
    this.s.doors.push({ id: this.s.nextId++, x, y, level: 1 });
    this.emit('layout');
    return ok('ติดตั้งประตูแล้ว');
  }

  upgradeDoor(id: number): Result {
    const d = this.s.doors.find((q) => q.id === id);
    if (!d) return fail('ไม่พบประตู');
    if (d.level >= 3) return fail('เลเวลสูงสุดแล้ว');
    const c = this.doorUpgradeCost(d.level);
    if (!this.pay(c)) return fail(this.missing(c));
    d.level++;
    this.emit('layout');
    return ok(d.level === 2 ? 'ประตูเหล็ก' : 'ประตูเหล็กหนาม');
  }

  removeDoor(id: number): Result {
    this.s.doors = this.s.doors.filter((d) => d.id !== id);
    this.gain({ gold: 30 });
    this.emit('layout');
    return ok('รื้อประตูแล้ว');
  }

  // ---------- traps ----------

  trapCap(): number {
    return CORE_LEVELS[this.s.coreLevel - 1].traps + this.roomLevel('workshop') + this.mods().trapCapBonus;
  }
  trapMaxLevel(): number { const w = this.roomLevel('workshop'); return w ? Math.min(5, 1 + w) : 1; }
  trapCost(t: TrapType): Cost { return { gold: Math.round(TRAPS[t].cost * (1 - 0.05 * this.roomLevel('workshop'))) }; }
  trapUpgradeCost(tr: TrapInst): Cost {
    const c: Cost = { gold: Math.round(TRAPS[tr.type].cost * 0.8 * tr.level) };
    if (tr.level >= 2) c.crystal = 6 * tr.level;
    return c;
  }

  trapTileOk(x: number, y: number): boolean {
    if (!isOpenTile(this.s, x, y) || isEntrance(x, y) || isCoreTile(x, y)) return false;
    if (this.s.doors.some((d) => d.x === x && d.y === y)) return false;
    const r = roomAt(this.s, x, y);
    return ROOM_TILE_TYPES_FOR_TRAPS.includes(r ? r.type : null);
  }

  checkTrap(t: TrapType, x: number, y: number): Result {
    if (TRAPS[t].unlock > this.s.coreLevel) return fail(`ต้องการ Dungeon Core ระดับ ${TRAPS[t].unlock}`);
    if (this.s.traps.length >= this.trapCap()) return fail(`กับดักครบ ${this.trapCap()} ช่องแล้ว`);
    if (!this.trapTileOk(x, y)) return fail('วางได้บนทางเดิน ทางเดินกับดัก ห้องประจำการ และห้องบอส');
    if (this.s.traps.some((q) => q.x === x && q.y === y)) return fail('มีกับดักอยู่แล้ว');
    if (!this.canAfford(this.trapCost(t))) return fail(this.missing(this.trapCost(t)));
    return ok();
  }

  placeTrap(t: TrapType, x: number, y: number): Result {
    const c = this.checkTrap(t, x, y);
    if (!c.ok) return c;
    this.pay(this.trapCost(t));
    this.s.traps.push({ id: this.s.nextId++, type: t, x, y, level: 1 });
    this.emit('layout');
    return ok(`วาง ${TRAPS[t].name} แล้ว`);
  }

  upgradeTrap(id: number): Result {
    const tr = this.s.traps.find((q) => q.id === id);
    if (!tr) return fail('ไม่พบกับดัก');
    if (tr.level >= this.trapMaxLevel()) return fail(this.roomLevel('workshop') ? 'อัปเกรด Workshop เพื่อเพิ่มเลเวลสูงสุด' : 'ต้องสร้าง Workshop ก่อน');
    const c = this.trapUpgradeCost(tr);
    if (!this.pay(c)) return fail(this.missing(c));
    tr.level++;
    this.emit('layout');
    return ok(`${TRAPS[tr.type].name} Lv.${tr.level}`);
  }

  sellTrap(id: number): Result {
    const tr = this.s.traps.find((q) => q.id === id);
    if (!tr) return fail('ไม่พบกับดัก');
    const refund = Math.round(TRAPS[tr.type].cost * 0.5 * tr.level);
    this.s.traps = this.s.traps.filter((q) => q !== tr);
    this.gain({ gold: refund });
    this.emit('layout');
    return ok(`ขายกับดักแล้ว ได้คืน ${refund} ทอง`);
  }

  // ---------- monsters ----------

  deployCap(): number {
    let c = CORE_LEVELS[this.s.coreLevel - 1].deploy + this.mods().deployBonus;
    for (const r of this.roomsOf('guardian')) c += r.level + 1;
    return c;
  }
  deployed(): MonsterInst[] { return this.s.monsters.filter((m) => m.post && m.boss === null); }

  summonCost(sp: SpeciesId): Cost {
    const o = RARITY[SPECIES[sp].rarity].order;
    const k = 1 - 0.06 * Math.max(0, this.roomLevel('summoning') - 1);
    const c: Cost = { mana: Math.round([60, 130, 240, 420, 700, 1100][o] * k) };
    const cr = [0, 0, 12, 35, 80, 150][o];
    const so = [0, 0, 0, 0, 15, 40][o];
    if (cr) c.crystal = Math.round(cr * k);
    if (so) c.soul = so;
    return c;
  }

  checkSummon(sp: SpeciesId): Result {
    if (!this.roomLevel('summoning')) return fail('ต้องสร้าง Summoning Chamber ก่อน');
    if (!rarityAllowed(SPECIES[sp].rarity, this.s.coreLevel)) return fail('อัปเกรด Dungeon Core เพื่อปลดล็อกความหายากระดับนี้');
    if (this.s.monsters.length >= this.rosterCap()) return fail(`กองทัพเต็ม (${this.rosterCap()} ตัว)`);
    const c = this.summonCost(sp);
    if (!this.canAfford(c)) return fail(this.missing(c));
    return ok();
  }

  rosterCap(): number { return 10 + 4 * this.s.coreLevel; }

  summon(sp: SpeciesId): Result & { monster?: MonsterInst } {
    const c = this.checkSummon(sp);
    if (!c.ok) return c;
    this.pay(this.summonCost(sp));
    const startLv = 1 + 2 * Math.max(0, this.roomLevel('summoning') - 1);
    const m: MonsterInst = {
      id: this.s.nextId++, species: sp, level: Math.min(startLv, this.levelCap(sp)), xp: 0, tier: 0,
      ranks: { vit: 0, pow: 0, grd: 0 }, skillLv: 1, post: null, boss: null, kills: 0,
    };
    this.s.monsters.push(m);
    this.s.stats.monstersSummoned++;
    this.emit('monsters');
    return { ok: true, msg: `อัญเชิญ ${SPECIES[sp].name} สำเร็จ`, monster: m };
  }

  monster(id: number): MonsterInst | undefined { return this.s.monsters.find((m) => m.id === id); }

  levelCap(sp: SpeciesId): number {
    const t = this.roomLevel('training');
    const train = t ? 8 + 8 * t : 8;
    return Math.min(RARITY_LEVEL_CAP[SPECIES[sp].rarity], train);
  }

  xpNeed(level: number): number { return Math.round(30 + 20 * Math.pow(level, 1.25)); }

  levelUpCost(m: MonsterInst): Cost {
    const rm = RARITY[SPECIES[m.species].rarity].mult;
    const k = 1 - 0.05 * this.roomLevel('training');
    const base = (15 + 8 * Math.pow(m.level, 1.25)) * Math.sqrt(rm) * k;
    return { gold: Math.round(base * 0.8), mana: Math.round(base * 0.7) };
  }

  levelUp(id: number): Result {
    const m = this.monster(id);
    if (!m) return fail('ไม่พบมอนสเตอร์');
    if (m.level >= this.levelCap(m.species)) return fail(this.roomLevel('training') ? 'ถึงเลเวลสูงสุดแล้ว อัปเกรด Training Chamber' : 'ถึงเลเวลสูงสุดแล้ว สร้าง Training Chamber เพื่อฝึกต่อ');
    const c = this.levelUpCost(m);
    if (!this.pay(c)) return fail(this.missing(c));
    m.level++;
    m.xp = 0;
    this.emit('monsters');
    return ok(`${SPECIES[m.species].name} Lv.${m.level}`);
  }

  /** Combat XP. Returns levels gained. */
  addXp(m: MonsterInst, xp: number): number {
    const mult = 1 + 0.2 * this.roomLevel('training');
    m.xp += xp * mult;
    let gained = 0;
    while (m.level < this.levelCap(m.species) && m.xp >= this.xpNeed(m.level)) {
      m.xp -= this.xpNeed(m.level);
      m.level++;
      gained++;
    }
    if (m.level >= this.levelCap(m.species)) m.xp = Math.min(m.xp, this.xpNeed(m.level));
    return gained;
  }

  statUpgradeCost(m: MonsterInst, track: 'vit' | 'pow' | 'grd'): Cost {
    const r = m.ranks[track];
    const rm = Math.pow(RARITY[SPECIES[m.species].rarity].mult, 0.6);
    return { gold: Math.round(60 * Math.pow(r + 1, 1.5) * rm), mana: Math.round(30 * Math.pow(r + 1, 1.5) * rm) };
  }

  statUpgrade(id: number, track: 'vit' | 'pow' | 'grd'): Result {
    const m = this.monster(id);
    if (!m) return fail('ไม่พบมอนสเตอร์');
    if (m.ranks[track] >= 5) return fail('อัปเกรดสูงสุดแล้ว');
    const c = this.statUpgradeCost(m, track);
    if (!this.pay(c)) return fail(this.missing(c));
    m.ranks[track]++;
    this.emit('monsters');
    return ok('อัปเกรดค่าสถานะแล้ว');
  }

  skillUpgradeCost(m: MonsterInst): Cost {
    const rm = Math.pow(RARITY[SPECIES[m.species].rarity].mult, 0.7);
    return { crystal: Math.round(12 * m.skillLv * rm) };
  }
  skillReqLevel(m: MonsterInst): number { return 5 * m.skillLv; }

  skillUpgrade(id: number): Result {
    const m = this.monster(id);
    if (!m) return fail('ไม่พบมอนสเตอร์');
    if (m.skillLv >= 5) return fail('สกิลเลเวลสูงสุดแล้ว');
    if (m.level < this.skillReqLevel(m)) return fail(`ต้องการ Lv.${this.skillReqLevel(m)}`);
    const c = this.skillUpgradeCost(m);
    if (!this.pay(c)) return fail(this.missing(c));
    m.skillLv++;
    this.emit('monsters');
    return ok(`${SPECIES[m.species].skill.name} Lv.${m.skillLv}`);
  }

  evolveReq(m: MonsterInst): { level: number; chamber: number; cost: Cost } | null {
    if (m.tier >= 2) return null;
    const rm = RARITY[SPECIES[m.species].rarity].mult;
    if (m.tier === 0) return { level: 10, chamber: 1, cost: { crystal: Math.round(30 * rm), soul: Math.round(5 * rm), mana: Math.round(100 * Math.sqrt(rm)) } };
    return { level: 25, chamber: 3, cost: { crystal: Math.round(120 * rm), soul: Math.round(25 * rm), mana: Math.round(300 * Math.sqrt(rm)) } };
  }

  evolve(id: number): Result {
    const m = this.monster(id);
    if (!m) return fail('ไม่พบมอนสเตอร์');
    const req = this.evolveReq(m);
    if (!req) return fail('วิวัฒนาการสูงสุดแล้ว');
    const ch = this.roomLevel('evolution');
    if (!ch) return fail('ต้องสร้าง Evolution Chamber ก่อน');
    if (ch < req.chamber) return fail(`ต้องการ Evolution Chamber Lv.${req.chamber}`);
    if (m.level < req.level) return fail(`ต้องการ Lv.${req.level}`);
    if (!this.pay(req.cost)) return fail(this.missing(req.cost));
    m.tier++;
    this.emit('monsters');
    return ok(`วิวัฒนาการเป็น ${SPECIES[m.species].evoNames[m.tier - 1]}!`);
  }

  checkPost(m: MonsterInst, x: number, y: number): Result {
    if (!isOpenTile(this.s, x, y)) return fail('ต้องวางบนพื้นที่ที่ขุดแล้ว');
    if (!inBounds(x, y, this.s.coreLevel)) return fail('อยู่นอกเขต');
    if (isEntrance(x, y)) return fail('วางที่ทางเข้าไม่ได้');
    if (x === CORE_POS.x + 1 && y === CORE_POS.y + 1) return fail('วางบนแกนไม่ได้');
    if (this.s.monsters.some((q) => q !== m && q.post && q.post.x === x && q.post.y === y)) return fail('มีมอนสเตอร์อยู่แล้ว');
    if (!m.post && m.boss === null && this.deployed().length >= this.deployCap()) return fail(`ประจำการได้สูงสุด ${this.deployCap()} ตัว (สร้าง Guardian Chamber เพื่อเพิ่ม)`);
    const r = roomAt(this.s, x, y);
    if (r && r.type === 'boss' && m.boss !== r.id) return fail('ห้องบอสสำหรับบอสเท่านั้น');
    return ok();
  }

  deploy(id: number, x: number, y: number): Result {
    const m = this.monster(id);
    if (!m) return fail('ไม่พบมอนสเตอร์');
    if (m.boss !== null) return fail('บอสประจำอยู่ในห้องบอส');
    const c = this.checkPost(m, x, y);
    if (!c.ok) return c;
    m.post = { x, y };
    this.emit('monsters');
    return ok();
  }

  recall(id: number): Result {
    const m = this.monster(id);
    if (!m) return fail('ไม่พบมอนสเตอร์');
    m.post = null;
    m.boss = null;
    this.emit('monsters');
    return ok('เรียกกลับแล้ว');
  }

  release(id: number): Result {
    const m = this.monster(id);
    if (!m) return fail('ไม่พบมอนสเตอร์');
    const refund = Math.round((this.summonCost(m.species).mana ?? 0) * 0.3);
    this.s.monsters = this.s.monsters.filter((q) => q !== m);
    this.gain({ mana: refund });
    this.emit('monsters');
    return ok(`ปล่อยมอนสเตอร์แล้ว ได้คืน ${refund} มานา`);
  }

  canBeBoss(m: MonsterInst): boolean { return m.level >= 10; }

  assignBoss(id: number, roomId: number): Result {
    const m = this.monster(id);
    const r = this.s.rooms.find((q) => q.id === roomId && q.type === 'boss');
    if (!m || !r) return fail('ไม่พบ');
    if (!this.canBeBoss(m)) return fail('บอสต้องมีเลเวล 10 ขึ้นไป');
    for (const q of this.s.monsters) if (q.boss === r.id && q !== m) { q.boss = null; q.post = null; }
    m.boss = r.id;
    const cx = r.x + Math.floor(r.w / 2), cy = r.y + Math.floor(r.h / 2);
    m.post = { x: cx, y: cy };
    this.emit('monsters');
    return ok(`${SPECIES[m.species].name} เป็นบอสประจำห้องแล้ว`);
  }

  /** Final combat stats for a monster (level, tier, upgrades, research, boss). */
  monsterStats(m: MonsterInst): Stats & { ccRes: number } {
    const d = SPECIES[m.species];
    const md = this.mods();
    const L = m.level;
    const tm = TIER_MULT[m.tier] ?? 1;
    let hpM = (1 + 0.13 * (L - 1)) * tm * (1 + 0.1 * m.ranks.vit) * md.monHp;
    // 1.2: monsters hit harder than their listed base so a defended dungeon can win fights
    let atkM = 1.2 * (1 + 0.12 * (L - 1)) * tm * (1 + 0.1 * m.ranks.pow) * md.monAtk;
    const defM = (1 + 0.06 * (L - 1)) * (1 + 0.12 * m.tier) * (1 + 0.12 * m.ranks.grd);
    if (m.species === 'minotaur' && m.tier >= 1) hpM *= 1.25;
    let ccRes = m.species === 'stonegolem' ? 0.5 : 0;
    if (m.boss !== null) {
      const r = this.s.rooms.find((q) => q.id === m.boss);
      const bl = r ? r.level : 1;
      hpM *= 1.6 + 0.15 * (bl - 1);
      atkM *= 1.3 + 0.1 * (bl - 1);
      ccRes = Math.max(ccRes, 0.5);
    }
    const b = d.base;
    return {
      hp: Math.round(b.hp * hpM),
      mana: b.mana,
      patk: Math.round(b.patk * atkM),
      matk: Math.round(b.matk * atkM),
      pdef: Math.round(b.pdef * defM),
      mres: Math.round(b.mres * defM),
      aspd: +(b.aspd * md.monAspd).toFixed(2),
      move: +(b.move * md.monMove).toFixed(2),
      range: b.range + (m.species === 'wyvern' && m.tier >= 1 ? 1 : 0),
      crit: b.crit,
      ccRes,
    };
  }

  power(m: MonsterInst): number {
    const s = this.monsterStats(m);
    return Math.round(Math.sqrt(s.hp * (s.patk + s.matk) * s.aspd * (1 + (s.pdef + s.mres) / 200)) * 2);
  }

  // ---------- research ----------

  researchState(id: string): 'done' | 'available' | 'locked' {
    if (this.has(id)) return 'done';
    const r = RESEARCH.find((q) => q.id === id)!;
    const lib = this.roomLevel('library');
    if (lib < r.tier) return 'locked';
    if (r.tier > 1 && !this.has(`${id[0]}${r.tier - 1}`)) return 'locked';
    return 'available';
  }

  researchLockReason(id: string): string {
    const r = RESEARCH.find((q) => q.id === id)!;
    const lib = this.roomLevel('library');
    if (!lib) return 'ต้องสร้าง Research Library';
    if (lib < r.tier) return `ต้องการ Research Library Lv.${r.tier}`;
    if (r.tier > 1 && !this.has(`${id[0]}${r.tier - 1}`)) return 'ต้องวิจัยขั้นก่อนหน้า';
    return '';
  }

  doResearch(id: string): Result {
    const st = this.researchState(id);
    if (st === 'done') return fail('วิจัยแล้ว');
    if (st === 'locked') return fail(this.researchLockReason(id));
    const r = RESEARCH.find((q) => q.id === id)!;
    if (!this.pay(r.cost)) return fail(this.missing(r.cost));
    this.s.research.push(id);
    this.emit('research');
    return ok(`วิจัย ${r.name} สำเร็จ`);
  }

  // ---------- core ----------

  coreMaxHp(): number { return Math.round(CORE_LEVELS[this.s.coreLevel - 1].hp * this.mods().coreHpMult); }

  coreUpgradeCost(): Cost | null {
    if (this.s.coreLevel >= 6) return null;
    const c = { ...CORE_LEVELS[this.s.coreLevel].cost };
    if (c.soul) c.soul = Math.round(c.soul * this.mods().coreSoulMult);
    return c;
  }

  upgradeCore(): Result {
    const c = this.coreUpgradeCost();
    if (!c) return fail('ระดับสูงสุดแล้ว');
    const caps = this.caps();
    if ((c.gold ?? 0) > caps.gold) return fail(`ความจุทองไม่พอ (${caps.gold}) สร้างหรืออัปเกรด Treasury`);
    if (!this.pay(c)) return fail(this.missing(c));
    this.s.coreLevel++;
    this.emit('core');
    this.emit('layout');
    return ok(`Dungeon Core กลายเป็น ${CORE_LEVELS[this.s.coreLevel - 1].name}!`);
  }

  // ---------- tutorial ----------

  static readonly OBJECTIVES = [
    { text: 'สร้าง Summoning Chamber ในถ้ำว่างข้างทางเดิน', hint: 'เปิดเมนูก่อสร้าง เลือกห้องอัญเชิญ แล้วแตะพื้นที่ว่าง' },
    { text: 'อัญเชิญมอนสเตอร์ตัวใหม่', hint: 'เปิดเมนูมอนสเตอร์ > อัญเชิญ' },
    { text: 'ประจำการมอนสเตอร์ 4 ตัวตามเส้นทาง', hint: 'เลือกมอนสเตอร์ในแถบล่างแล้วแตะช่องทางเดิน' },
    { text: 'วางกับดักเพิ่มอีก 1 อัน', hint: 'เปิดเมนูกับดัก เลือก Poison Vent แล้วแตะทางเดิน' },
    { text: 'สร้าง Treasury หรือ Mana Chamber', hint: 'ห้องเศรษฐกิจให้ทรัพยากรทุก Wave' },
    { text: 'กดเริ่ม Wave เพื่อรับมือนักผจญภัย', hint: 'ปุ่มเริ่ม Wave มุมขวาล่าง' },
  ];

  checkTutorial(): void {
    if (this.s.tutorial < 0) return;
    const s = this.s;
    const done = [
      () => this.roomLevel('summoning') > 0,
      () => s.stats.monstersSummoned > 0,
      () => this.deployed().length >= 4,
      () => s.traps.length >= 2,
      () => this.roomLevel('treasury') > 0 || this.roomLevel('manachamber') > 0,
      () => s.stats.wins + s.stats.losses > 0,
    ];
    let changed = false;
    while (s.tutorial >= 0 && s.tutorial < done.length && done[s.tutorial]()) { s.tutorial++; changed = true; }
    if (s.tutorial >= done.length) { s.tutorial = -1; changed = true; }
    if (changed) this.emit('wave');
  }
}

export const ALL_BUILD_ROOMS = BUILD_ROOMS;
