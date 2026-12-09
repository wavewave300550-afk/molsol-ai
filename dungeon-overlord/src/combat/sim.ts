// Real-time auto-combat simulation. Pure logic (no Three.js) so it also runs headless
// for balance testing. The renderer reads units / projectiles / zones and the event list.
import { ADV, CORE_POS, ENTRANCE, HEROES, SPECIES, TRAPS } from '../game/data';
import type { Game, Mods } from '../game/game';
import { CORE_CENTER, astar, idx, inWorld, los, nearCore, roomMap, walkGrid, corridorAxis } from '../game/grid';
import { H, W } from '../game/data';
import { rng } from '../game/rng';
import type {
  AdvClass, AdvVariant, DamageType, DoorInst, MonsterInst, Race, Role, RoomInst, SpeciesId, Stats, StatusType,
  SummonId, TrapDef, TrapInst,
} from '../game/types';
import type { WaveMember, WavePlan } from '../game/waves';
import { ADV_SKILLS, MONSTER_SKILLS, type SkillTarget } from './skills';

export type Side = 0 | 1;

export interface Status {
  type: StatusType;
  dur: number;
  mag: number;
  stacks: number;
  src: Unit | null;
  tick: number;
}

export interface Act {
  kind: 'attack' | 'skill' | 'channel';
  t: number;
  dur: number;
  fire: number;
  fired: boolean;
  target: Unit | null;
  st?: SkillTarget;
  door?: DoorRt;
  core?: boolean;
  trap?: TrapRt;
  skill?: string;
}

export interface Unit {
  id: number;
  side: Side;
  kind: 'monster' | 'summon' | 'adv';
  key: SpeciesId | SummonId | AdvClass;
  name: string;
  race: Race | null;
  role: Role;
  tier: number;
  boss: boolean;
  variant: AdvVariant;
  heroIndex: number;
  level: number;
  inst: MonsterInst | null;
  x: number;
  y: number;
  facing: number;
  radius: number;
  flying: boolean;
  st: Stats;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  ccRes: number;
  skillLv: number;
  alive: boolean;
  deadT: number;
  gone: boolean;
  atkCd: number;
  castCheck: number;
  act: Act | null;
  target: Unit | null;
  retarget: number;
  door: DoorRt | null;
  disarm: TrapRt | null;
  post: { x: number; y: number } | null;
  home: RoomInst | null;
  path: { x: number; y: number }[] | null;
  pathKey: number;
  pathT: number;
  statuses: Status[];
  flags: Record<string, number>;
  speedNow: number;
  dmgDone: number;
  kills: number;
  pull: { x: number; y: number; t: number } | null;
  lastHitBy: Unit | null;
  owner: Unit | null;
  /** temporary summons disappear after this many seconds */
  life: number;
}

export interface DoorRt { inst: DoorInst; x: number; y: number; tx: number; ty: number; hp: number; maxHp: number; broken: boolean; axis: 'x' | 'z' }
export interface TrapRt {
  inst: TrapInst; def: TrapDef; x: number; y: number; tx: number; ty: number; level: number;
  cd: number; disabled: boolean; revealed: boolean; power: number; cdMax: number; statusMult: number; corridor: boolean;
  disarming: Unit | null;
}
export interface CoreRt { x: number; y: number; hp: number; maxHp: number; boltCd: number; wrathUsed: boolean }

export interface Projectile {
  id: number;
  kind: string;
  x: number; y: number;
  sx: number; sy: number;
  tx: number; ty: number;
  target: Unit | null;
  speed: number;
  arc: number;
  /** 0..1 travelled */
  prog: number;
  height: number;
  side: Side;
  onHit: (p: Projectile) => void;
  done: boolean;
}

export interface Zone {
  id: number;
  kind: 'poison' | 'fire' | 'holy' | 'smoke' | 'frost';
  x: number; y: number; r: number;
  t: number; dur: number; tick: number;
  side: Side; // owner side; affects the other side (holy also heals its own side)
  src: Unit | null;
  power: number;
  slow?: number;
}

export type SimEvent =
  | { t: 'spawn'; u: Unit }
  | { t: 'attack'; u: Unit; ranged: boolean }
  | { t: 'cast'; u: Unit; name: string }
  | { t: 'dmg'; u: Unit; amount: number; type: DamageType; crit: boolean; dot: boolean }
  | { t: 'heal'; u: Unit; amount: number }
  | { t: 'shielded'; u: Unit; amount: number }
  | { t: 'status'; u: Unit; status: StatusType }
  | { t: 'death'; u: Unit }
  | { t: 'revive'; u: Unit }
  | { t: 'fx'; kind: string; x: number; y: number; r?: number; x2?: number; y2?: number; dir?: number; color?: number; u?: Unit; u2?: Unit }
  | { t: 'trap'; trap: TrapRt }
  | { t: 'trapReveal'; trap: TrapRt }
  | { t: 'trapDisarm'; trap: TrapRt }
  | { t: 'door'; door: DoorRt; broken: boolean }
  | { t: 'core'; amount: number }
  | { t: 'combo'; name: string; x: number; y: number }
  | { t: 'text'; x: number; y: number; text: string; color: string }
  | { t: 'sfx'; name: string; x: number; y: number }
  | { t: 'announce'; text: string; sub?: string; kind: 'wave' | 'elite' | 'hero' | 'warn' };

export interface RaidResult {
  won: boolean;
  wave: number;
  time: number;
  kills: number;
  eliteKills: number;
  heroKills: number;
  lootGold: number;
  lootSoul: number;
  coreHpFrac: number;
  xp: Map<number, number>;
  dmgBy: Map<number, number>;
  killsBy: Map<number, number>;
  survivors: number;
}

const BACKLINE: Role[] = ['ranged', 'caster', 'support'];
const STACK_MAX: Partial<Record<StatusType, number>> = { burn: 3, poison: 5, armorbreak: 4, rage: 6 };
const CC: StatusType[] = ['freeze', 'stun', 'slow', 'silence', 'taunt'];
const DEBUFFS: StatusType[] = ['burn', 'poison', 'freeze', 'slow', 'stun', 'curse', 'armorbreak', 'silence', 'taunt'];

export const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export class Sim {
  game: Game;
  plan: WavePlan;
  mods: Mods;
  time = 0;
  units: Unit[] = [];
  projectiles: Projectile[] = [];
  zones: Zone[] = [];
  traps: TrapRt[] = [];
  doors: DoorRt[] = [];
  core: CoreRt;
  events: SimEvent[] = [];
  walk: Uint8Array;      // monsters: every floor tile except the crystal
  advWalk: Uint8Array;   // adventurers: intact doors block
  flow: Float32Array;    // adventurer distance field to the core
  over = false;
  result: RaidResult | null = null;
  rand: () => number;
  private nextId = 1;
  private timers: { at: number; fn: () => void }[] = [];
  private spawnQueue: { at: number; m: WaveMember }[] = [];
  private roomOf: Int32Array;
  private rooms: Map<number, RoomInst>;
  private flowDirty = true;
  private loot = { gold: 0, soul: 0 };
  private counts = { kills: 0, elite: 0, hero: 0 };
  private xp = new Map<number, number>();
  private wrathArmed = false;
  private stepAcc = 0;
  static readonly DT = 1 / 30;

  constructor(game: Game, plan: WavePlan) {
    this.game = game;
    this.plan = plan;
    this.mods = game.mods();
    this.rand = rng(game.s.seed * 31 + plan.wave * 977);
    const s = game.s;
    this.walk = walkGrid(s);
    this.advWalk = this.walk.slice();
    this.flow = new Float32Array(W * H);
    this.roomOf = roomMap(s);
    this.rooms = new Map(s.rooms.map((r) => [r.id, r]));
    const cmax = game.coreMaxHp();
    this.core = { x: CORE_CENTER.x + 0.5, y: CORE_CENTER.y + 0.5, hp: cmax, maxHp: cmax, boltCd: 1, wrathUsed: false };
    this.wrathArmed = this.mods.coreWrath;

    for (const d of s.doors) {
      const hp = game.doorMaxHp(d.level);
      const axis = corridorAxis(s, d.x, d.y) ?? 'x';
      const rt: DoorRt = { inst: d, x: d.x + 0.5, y: d.y + 0.5, tx: d.x, ty: d.y, hp, maxHp: hp, broken: false, axis };
      this.doors.push(rt);
      this.advWalk[idx(d.x, d.y)] = 0;
    }
    for (const t of s.traps) {
      const def = TRAPS[t.type];
      const room = this.roomAt(t.x, t.y);
      const corridor = !!room && room.type === 'trapcorridor';
      const lm = 1 + 0.55 * (t.level - 1);
      this.traps.push({
        inst: t, def, x: t.x + 0.5, y: t.y + 0.5, tx: t.x, ty: t.y, level: t.level,
        cd: 0.5 + this.rand() * 0.5, disabled: false, revealed: false,
        power: def.power * lm * (def.id === 'healing' || def.id === 'gravity' || def.id === 'curse' ? 1 : this.mods.trapDmg) * (corridor ? 1.3 + 0.1 * room!.level : 1),
        cdMax: def.cooldown * this.mods.trapCd * (corridor ? 0.8 : 1),
        statusMult: this.mods.trapStatusDur * (corridor ? 1.15 : 1),
        corridor, disarming: null,
      });
    }
    for (const m of s.monsters) {
      if (!m.post) continue;
      this.addMonster(m);
    }
    // spawn schedule
    let t = 1.2;
    for (const g of plan.groups) {
      let k = 0;
      for (const m of g.members) this.spawnQueue.push({ at: t + g.delay + k++ * 0.75, m });
    }
    this.spawnQueue.sort((a, b) => a.at - b.at);
    this.computeFlow();
    const ann: SimEvent = plan.kind === 'hero'
      ? { t: 'announce', kind: 'hero', text: 'HERO PARTY', sub: 'เหล่าวีรชนบุกเข้ามาแล้ว!' }
      : plan.kind === 'elite'
        ? { t: 'announce', kind: 'elite', text: `WAVE ${plan.wave}`, sub: 'นักผจญภัยระดับยอดฝีมือ!' }
        : { t: 'announce', kind: 'wave', text: `WAVE ${plan.wave}`, sub: 'นักผจญภัยกำลังบุกรุก' };
    this.events.push(ann);
  }

  // ---------- setup ----------

  roomAt(x: number, y: number): RoomInst | null {
    if (!inWorld(x, y)) return null;
    const id = this.roomOf[idx(x, y)];
    return id >= 0 ? this.rooms.get(id) ?? null : null;
  }

  private baseUnit(side: Side, kind: Unit['kind'], key: Unit['key'], st: Stats, x: number, y: number): Unit {
    return {
      id: this.nextId++, side, kind, key, name: '', race: null, role: 'melee', tier: 0, boss: false, variant: 'normal', heroIndex: -1,
      level: 1, inst: null, x, y, facing: side === 0 ? Math.PI : 0, radius: 0.24, flying: false, st,
      hp: st.hp, maxHp: st.hp, mana: 0, maxMana: st.mana, ccRes: 0, skillLv: 1,
      alive: true, deadT: 0, gone: false, atkCd: this.rand() * 0.5, castCheck: 0, act: null, target: null, retarget: 0,
      door: null, disarm: null, post: null, home: null, path: null, pathKey: -1, pathT: 0, statuses: [], flags: {},
      speedNow: 0, dmgDone: 0, kills: 0, pull: null, lastHitBy: null, owner: null, life: 0,
    };
  }

  private addMonster(m: MonsterInst): Unit {
    const d = SPECIES[m.species];
    const st = this.game.monsterStats(m);
    const u = this.baseUnit(0, 'monster', m.species, st, m.post!.x + 0.5, m.post!.y + 0.5);
    u.name = d.name;
    u.race = d.race;
    u.role = d.role;
    u.tier = m.tier;
    u.boss = m.boss !== null;
    u.level = m.level;
    u.inst = m;
    u.radius = Math.min(0.45, Math.max(0.18, 0.22 * d.size)) * (u.boss ? 1.2 : 1);
    u.flying = !!d.flying;
    u.ccRes = st.ccRes;
    u.skillLv = m.skillLv;
    u.post = { x: u.x, y: u.y };
    u.mana = st.mana * this.mods.monStartMana;
    const r = this.roomAt(m.post!.x, m.post!.y);
    u.home = r && (r.type === 'guardian' || r.type === 'boss') ? r : null;
    if (m.species === 'chimera') this.addStatus(u, 'stealth', 999, 1, null);
    this.units.push(u);
    return u;
  }

  /** Temporary combat creature on the dungeon side. */
  addSummon(key: SummonId, owner: Unit, x: number, y: number, frac: number, life = 0): Unit {
    const base = owner.st;
    const st: Stats = {
      ...base,
      hp: Math.round(base.hp * frac), patk: Math.round(Math.max(base.patk, base.matk) * frac * 1.2), matk: Math.round(base.matk * frac),
      pdef: Math.round(base.pdef * 0.7), mres: Math.round(base.mres * 0.7), aspd: 0.9, move: 1.5, range: 0.9, mana: 999, crit: 0.05,
    };
    const u = this.baseUnit(0, 'summon', key, st, x, y);
    u.name = key === 'thrall' ? 'Skeleton Thrall' : key === 'slimeling' ? 'Slimeling' : 'Royal Slime';
    u.race = key === 'thrall' ? 'undead' : 'slime';
    u.role = 'melee';
    u.owner = owner;
    u.radius = key === 'royalslime' ? 0.3 : 0.2;
    u.tier = owner.tier;
    u.life = life;
    u.level = owner.level;
    this.units.push(u);
    this.events.push({ t: 'spawn', u });
    this.events.push({ t: 'fx', kind: key === 'thrall' ? 'raise' : 'splat', x, y, u });
    return u;
  }

  private spawnAdventurer(m: WaveMember): void {
    const d = ADV[m.cls];
    const mult = this.plan.mult;
    const v = m.variant;
    const w = this.plan.wave;
    const hpK = v === 'hero' ? 1.3 + 0.035 * w : v === 'elite' ? 1.5 + 0.02 * w : 1;
    const atkK = v === 'hero' ? 1.05 + 0.012 * w : v === 'elite' ? 1.15 + 0.01 * w : 1;
    const defK = v === 'hero' ? 1.5 : v === 'elite' ? 1.3 : 1;
    const defMult = (1 + (mult - 1) * 0.25) * defK * (1 - this.mods.advDefDown);
    const b = d.base;
    const st: Stats = {
      hp: Math.round(b.hp * mult * hpK), mana: b.mana,
      patk: Math.round(b.patk * mult * atkK), matk: Math.round(b.matk * mult * atkK),
      pdef: Math.round(b.pdef * defMult), mres: Math.round(b.mres * defMult),
      aspd: b.aspd * (v === 'hero' ? 1.15 : 1), move: b.move * this.mods.advMoveMult, range: b.range, crit: b.crit + (v === 'hero' ? 0.1 : 0),
    };
    const u = this.baseUnit(1, 'adv', m.cls, st, ENTRANCE.x + 0.5 + (this.rand() - 0.5) * 0.3, ENTRANCE.y + 0.5);
    u.name = v === 'hero' && m.heroIndex !== undefined ? HEROES[m.heroIndex].name : v === 'elite' ? `Veteran ${d.name}` : d.name;
    u.role = d.role;
    u.variant = v;
    u.heroIndex = m.heroIndex ?? -1;
    u.radius = v === 'hero' ? 0.27 : v === 'elite' ? 0.25 : 0.22;
    u.ccRes = v === 'hero' ? 0.5 : v === 'elite' ? 0.3 : 0;
    u.level = this.plan.level + (v === 'hero' ? 5 : v === 'elite' ? 3 : 0);
    u.mana = v === 'hero' ? st.mana * 0.5 : 0;
    u.facing = 0;
    if (m.cls === 'assassin') this.addStatus(u, 'stealth', 999, 1, null);
    this.units.push(u);
    this.events.push({ t: 'spawn', u });
    if (v === 'hero') this.events.push({ t: 'announce', kind: 'hero', text: u.name, sub: HEROES[u.heroIndex].title });
  }

  // ---------- main loop ----------

  /** Advance by real time dt (already multiplied by game speed). Runs fixed sub-steps. */
  update(dt: number): void {
    if (this.over) return;
    this.stepAcc += Math.min(dt, 0.25);
    while (this.stepAcc >= Sim.DT && !this.over) {
      this.stepAcc -= Sim.DT;
      this.step(Sim.DT);
    }
  }

  step(dt: number): void {
    this.time += dt;
    while (this.spawnQueue.length && this.spawnQueue[0].at <= this.time) this.spawnAdventurer(this.spawnQueue.shift()!.m);
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.timers[i].at <= this.time) { const t = this.timers[i]; this.timers.splice(i, 1); t.fn(); }
    }
    if (this.flowDirty) this.computeFlow();

    // global auras computed once per step
    const dragons = this.units.filter((u) => u.alive && u.key === 'ancientdragon');
    for (const u of this.units) {
      if (!u.alive) continue;
      u.flags.feared = u.side === 1 && dragons.some((d) => dist(d, u) < 4) ? 1 : 0;
    }

    for (const u of this.units) this.updateUnit(u, dt);
    this.separate();
    this.updateProjectiles(dt);
    this.updateZones(dt);
    this.updateTraps(dt);
    this.updateCore(dt);

    for (const u of this.units) {
      if (!u.alive && !u.gone) {
        u.deadT += dt;
        if (u.deadT > 2.2 && !(u.flags.reviveAt > 0)) u.gone = true;
      }
    }
    if (this.units.length > 120) this.units = this.units.filter((u) => !u.gone || u.kind === 'monster');
    this.checkEnd();
  }

  private checkEnd(): void {
    if (this.core.hp <= 0) return this.finish(false);
    const advLeft = this.units.some((u) => u.side === 1 && u.alive);
    if (!advLeft && this.spawnQueue.length === 0) return this.finish(true);
    if (this.time > 180) {
      // a stalemate: the survivors flee the dungeon
      for (const u of this.units) if (u.side === 1 && u.alive) { u.alive = false; u.gone = true; }
      this.events.push({ t: 'announce', kind: 'warn', text: 'ผู้บุกรุกถอยหนี!', sub: 'หมดเวลา — นักผจญภัยที่เหลือหนีออกจากดันเจี้ยน' });
      this.finish(true);
    }
  }

  private finish(won: boolean): void {
    if (this.over) return;
    this.over = true;
    const dmgBy = new Map<number, number>();
    const killsBy = new Map<number, number>();
    for (const u of this.units) {
      if (u.kind === 'monster' && u.inst) {
        dmgBy.set(u.inst.id, (dmgBy.get(u.inst.id) ?? 0) + u.dmgDone);
        killsBy.set(u.inst.id, (killsBy.get(u.inst.id) ?? 0) + u.kills);
        this.xp.set(u.inst.id, (this.xp.get(u.inst.id) ?? 0) + 8 + 2 * this.plan.wave);
      }
    }
    this.result = {
      won, wave: this.plan.wave, time: this.time, kills: this.counts.kills, eliteKills: this.counts.elite, heroKills: this.counts.hero,
      lootGold: Math.round(this.loot.gold), lootSoul: Math.round(this.loot.soul),
      coreHpFrac: Math.max(0, this.core.hp / this.core.maxHp), xp: this.xp, dmgBy, killsBy,
      survivors: this.units.filter((u) => u.side === 1 && u.alive).length,
    };
  }

  /** Give up the raid (counts as a defeat). */
  forfeit(): void { this.finish(false); }

  /** Adventurers still to come + alive. */
  enemiesLeft(): number { return this.spawnQueue.length + this.units.filter((u) => u.side === 1 && u.alive && u.kind === 'adv').length; }

  totalEnemies(): number { return this.plan.count; }

  later(delay: number, fn: () => void): void { this.timers.push({ at: this.time + delay, fn }); }

  // ---------- pathing ----------

  computeFlow(): void {
    this.flowDirty = false;
    const f = this.flow;
    f.fill(Infinity);
    const walk = this.walk; // doors are passable (with a cost) for planning; the units bash them
    const extra = new Float32Array(W * H);
    for (const d of this.doors) if (!d.broken) extra[idx(d.tx, d.ty)] += 6;
    for (const t of this.traps) if (t.revealed && !t.disabled) extra[idx(t.tx, t.ty)] += 3;
    // Dijkstra from all tiles next to the crystal
    const open: number[] = [];
    for (let y = CORE_POS.y - 1; y <= CORE_POS.y + 3; y++) for (let x = CORE_POS.x - 1; x <= CORE_POS.x + 3; x++) {
      if (inWorld(x, y) && walk[idx(x, y)] && nearCore(x, y)) { f[idx(x, y)] = 0; open.push(idx(x, y)); }
    }
    // simple bucket-less Dijkstra with a sorted queue (grid is small)
    const q = open.slice();
    const inq = new Uint8Array(W * H);
    for (const i of q) inq[i] = 1;
    while (q.length) {
      let bi = 0;
      for (let i = 1; i < q.length; i++) if (f[q[i]] < f[q[bi]]) bi = i;
      const cur = q[bi];
      q[bi] = q[q.length - 1];
      q.pop();
      inq[cur] = 0;
      const cx = cur % W, cy = (cur / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (!inWorld(nx, ny)) continue;
        const ni = idx(nx, ny);
        if (!walk[ni]) continue;
        if (dx && dy && (!walk[idx(cx + dx, cy)] || !walk[idx(cx, cy + dy)])) continue;
        const nd = f[cur] + (dx && dy ? 1.414 : 1) + extra[ni];
        if (nd < f[ni]) {
          f[ni] = nd;
          if (!inq[ni]) { q.push(ni); inq[ni] = 1; }
        }
      }
    }
  }

  markFlowDirty(): void { this.flowDirty = true; }

  /** Next tile toward the core for an adventurer standing on (tx, ty). */
  private flowNext(tx: number, ty: number): { x: number; y: number } | null {
    const f = this.flow;
    let best = f[idx(tx, ty)];
    let bx = -1, by = -1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = tx + dx, ny = ty + dy;
      if (!inWorld(nx, ny)) continue;
      const ni = idx(nx, ny);
      if (!this.walk[ni]) continue;
      if (dx && dy && (!this.walk[idx(tx + dx, ty)] || !this.walk[idx(tx, ty + dy)])) continue;
      if (f[ni] < best - 1e-4) { best = f[ni]; bx = nx; by = ny; }
    }
    return bx >= 0 ? { x: bx, y: by } : null;
  }

  private gridFor(u: Unit): Uint8Array { return u.side === 1 ? this.advWalk : this.walk; }

  walkableAt(grid: Uint8Array, x: number, y: number, r = 0.2): boolean {
    const ok = (px: number, py: number) => {
      const tx = Math.floor(px), ty = Math.floor(py);
      return inWorld(tx, ty) && grid[idx(tx, ty)] === 1;
    };
    return ok(x, y) && ok(x + r, y) && ok(x - r, y) && ok(x, y + r) && ok(x, y - r);
  }

  private tryMove(u: Unit, nx: number, ny: number): void {
    const g = this.gridFor(u);
    const r = 0.2;
    if (this.walkableAt(g, nx, ny, r)) { u.x = nx; u.y = ny; return; }
    if (this.walkableAt(g, nx, u.y, r)) { u.x = nx; return; }
    if (this.walkableAt(g, u.x, ny, r)) { u.y = ny; return; }
    // currently inside an invalid spot (e.g. pushed): step toward the tile centre
    const cx = Math.floor(u.x) + 0.5, cy = Math.floor(u.y) + 0.5;
    if (!this.walkableAt(g, u.x, u.y, r)) { u.x += (cx - u.x) * 0.2; u.y += (cy - u.y) * 0.2; }
  }

  /** Move toward a point, using A* when the straight line is blocked. Returns true when arrived. */
  moveTo(u: Unit, tx: number, ty: number, dt: number, stop = 0.1): boolean {
    const d = Math.hypot(tx - u.x, ty - u.y);
    if (d <= stop) { u.speedNow = 0; return true; }
    const speed = this.moveSpeed(u);
    const grid = this.gridFor(u);
    let gx = tx, gy = ty;
    if (!los(grid, u.x, u.y, tx, ty)) {
      const key = idx(Math.floor(tx), Math.floor(ty));
      u.pathT -= dt;
      if (!u.path || u.pathKey !== key || u.pathT <= 0) {
        const goalX = Math.floor(tx), goalY = Math.floor(ty);
        u.path = astar(grid, Math.floor(u.x), Math.floor(u.y), goalX, goalY,
          (x, y) => (x === goalX && y === goalY) || Math.hypot(x + 0.5 - tx, y + 0.5 - ty) < Math.max(1.1, stop), undefined, true, 1500);
        u.pathKey = key;
        u.pathT = 0.8 + this.rand() * 0.4;
      }
      if (u.path && u.path.length) {
        let n = u.path[0];
        if (Math.floor(u.x) === n.x && Math.floor(u.y) === n.y && u.path.length > 1) { u.path.shift(); n = u.path[0]; }
        gx = n.x + 0.5; gy = n.y + 0.5;
        if (u.path.length > 1 && los(grid, u.x, u.y, u.path[1].x + 0.5, u.path[1].y + 0.5)) { gx = u.path[1].x + 0.5; gy = u.path[1].y + 0.5; }
      } else {
        u.speedNow = 0;
        return false;
      }
    }
    const dd = Math.hypot(gx - u.x, gy - u.y) || 1;
    const step = Math.min(speed * dt, dd);
    u.facing = Math.atan2(gx - u.x, gy - u.y);
    this.tryMove(u, u.x + ((gx - u.x) / dd) * step, u.y + ((gy - u.y) / dd) * step);
    u.speedNow = speed;
    return false;
  }

  private separate(): void {
    const us = this.units;
    for (let i = 0; i < us.length; i++) {
      const a = us[i];
      if (!a.alive || a.pull) continue;
      for (let j = i + 1; j < us.length; j++) {
        const b = us[j];
        if (!b.alive || b.pull) continue;
        if (a.flying !== b.flying) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const min = (a.radius + b.radius) * 0.85;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 < 1e-8) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) * 0.5;
        const nx = dx / d, ny = dy / d;
        // heavier (boss / bigger) units get pushed less
        const wa = b.radius / (a.radius + b.radius), wb = 1 - wa;
        this.tryMove(a, a.x - nx * push * wa * 1.2, a.y - ny * push * wa * 1.2);
        this.tryMove(b, b.x + nx * push * wb * 1.2, b.y + ny * push * wb * 1.2);
      }
    }
  }

  // ---------- stats ----------

  has(u: Unit, t: StatusType): boolean { return u.statuses.some((s) => s.type === t); }
  status(u: Unit, t: StatusType): Status | undefined { return u.statuses.find((s) => s.type === t); }
  mag(u: Unit, t: StatusType): number { const s = this.status(u, t); return s ? s.mag * (t === 'armorbreak' ? s.stacks : 1) : 0; }

  private disabled(u: Unit): boolean { return this.has(u, 'stun') || this.has(u, 'freeze') || this.has(u, 'stone'); }

  moveSpeed(u: Unit): number {
    let s = u.st.move * (1 - Math.min(0.8, this.mag(u, 'slow')));
    const h = this.mag(u, 'haste');
    if (h) s *= 1 + h * 0.6;
    return s;
  }

  aspd(u: Unit): number {
    let a = u.st.aspd * (1 - Math.min(0.8, this.mag(u, 'slow')) * 0.6);
    a *= 1 + this.mag(u, 'haste');
    if (u.flags.feared) a *= 0.75;
    return a;
  }

  atk(u: Unit, type: 'phys' | 'magic'): number {
    let v = type === 'phys' ? u.st.patk : u.st.matk;
    v *= 1 - this.mag(u, 'curse');
    const rage = this.status(u, 'rage');
    if (rage) v *= 1 + 0.06 * rage.stacks;
    if (u.key === 'direwolf') {
      const n = this.units.filter((o) => o !== u && o.alive && o.side === 0 && o.race === 'beast' && dist(o, u) < 3).length;
      v *= 1 + 0.1 * Math.min(3, n);
    }
    if (u.key === 'minotaur') v *= 1 + 0.7 * (1 - u.hp / u.maxHp);
    if (u.flags.undying) v *= 1.3;
    if (u.flags.feared) v *= 0.85;
    return v;
  }

  def(u: Unit, type: DamageType): number {
    if (type === 'true') return 0;
    let d = type === 'phys' ? u.st.pdef : u.st.mres;
    d *= 1 - this.mag(u, 'curse');
    if (type === 'phys') d *= 1 - Math.min(0.9, this.mag(u, 'armorbreak'));
    if (u.home && u.home.type === 'guardian' && this.roomAt(Math.floor(u.x), Math.floor(u.y)) === u.home) d *= 1.15 + 0.05 * u.home.level;
    return Math.max(0, d);
  }

  // ---------- damage / heal / status ----------

  damage(src: Unit | null, tgt: Unit, raw: number, type: DamageType, o: { crit?: boolean; dot?: boolean; noRedirect?: boolean; trap?: boolean } = {}): number {
    if (!tgt.alive || raw <= 0) return 0;
    if (this.has(tgt, 'stone')) return 0;
    let amt = raw;
    if (src && src.key === 'paladin' && tgt.race === 'undead') amt *= 1.6;
    if (src && src.key === 'paladin' && tgt.race === 'demon') amt *= 1.3;
    if (tgt.side === 1 && this.has(tgt, 'burn') && this.units.some((u) => u.alive && u.key === 'archdemon' && u.tier >= 1)) amt *= 1.25;
    if (type === 'phys' && !o.dot && this.has(tgt, 'freeze')) {
      amt *= 1.6;
      this.removeStatus(tgt, 'freeze');
      this.events.push({ t: 'combo', name: 'SHATTER', x: tgt.x, y: tgt.y });
    }
    const fort = this.mag(tgt, 'fortify');
    if (fort) amt *= 1 - fort;
    if (tgt.key === 'drake' && type === 'magic') amt *= 0.75;
    if (tgt.key === 'stonegolem' && type === 'phys') amt *= 0.85;
    // knight guardian: absorbs part of the damage aimed at nearby allies
    if (tgt.side === 1 && tgt.key !== 'knight' && !o.noRedirect && !o.dot) {
      const k = this.units.find((u) => u.alive && u.side === 1 && u.key === 'knight' && u !== tgt && dist(u, tgt) < 2);
      if (k) {
        const part = amt * 0.2;
        amt -= part;
        this.damage(src, k, part, type, { noRedirect: true, dot: true });
      }
    }
    let dealt = amt * (100 / (100 + this.def(tgt, type)));
    // shields
    const sh = this.status(tgt, 'shield');
    if (sh) {
      const absorb = Math.min(sh.mag, dealt);
      sh.mag -= absorb;
      dealt -= absorb;
      if (sh.mag <= 0.5) this.removeStatus(tgt, 'shield');
      if (absorb > 0) this.events.push({ t: 'shielded', u: tgt, amount: absorb });
    }
    // gargoyle stone form
    if (tgt.key === 'gargoyle' && !tgt.flags.stoneUsed && tgt.hp - dealt < tgt.maxHp * 0.3) {
      tgt.flags.stoneUsed = 1;
      dealt = Math.max(0, Math.min(dealt, tgt.hp - tgt.maxHp * 0.3));
      tgt.hp -= dealt;
      this.applyStone(tgt);
      return dealt;
    }
    tgt.hp -= dealt;
    if (src) { src.dmgDone += dealt; }
    tgt.lastHitBy = src;
    this.events.push({ t: 'dmg', u: tgt, amount: dealt, type, crit: !!o.crit, dot: !!o.dot });
    // mana from taking damage
    tgt.mana = Math.min(tgt.maxMana, tgt.mana + (dealt / tgt.maxHp) * 45 * (tgt.side === 0 ? this.mods.monManaGain : this.mods.advManaMult));
    if (src && src.alive && !o.dot) {
      let ls = 0;
      if (src.key === 'deathknight') ls += 0.2;
      if (src.side === 0) ls += this.mods.lifesteal;
      if (ls > 0) this.heal(src, dealt * ls, src, true);
      if (tgt.key === 'irongolem' && type === 'phys' && dist(src, tgt) < 1.8) this.damage(tgt, src, dealt * 0.25, 'true', { dot: true, noRedirect: true });
      if (tgt.key === 'poisonslime' && dist(src, tgt) < 1.6) this.addStatus(src, 'poison', 4, tgt.st.matk * 0.12, tgt);
    }
    if (tgt.key === 'warrior') this.addStatus(tgt, 'rage', 6, 1, tgt);
    if (tgt.hp <= 0) this.kill(tgt, src);
    return dealt;
  }

  heal(u: Unit, amount: number, src: Unit | null, quiet = false): number {
    if (!u.alive) return 0;
    let a = amount;
    if (u.side === 1) a *= this.mods.advHealMult;
    if (this.has(u, 'poison')) a *= 0.6;
    const before = u.hp;
    u.hp = Math.min(u.maxHp, u.hp + a);
    const got = u.hp - before;
    if (got >= 1 && !quiet) this.events.push({ t: 'heal', u, amount: got });
    return got;
  }

  addStatus(u: Unit, type: StatusType, dur: number, mag: number, src: Unit | null, stacks = 1): void {
    if (!u.alive) return;
    if (this.has(u, 'stone') && DEBUFFS.includes(type)) return;
    if (type === 'burn' && u.key === 'drake') return;
    let d = dur;
    if (CC.includes(type)) d *= 1 - u.ccRes;
    if (u.side === 1 && DEBUFFS.includes(type)) d *= this.mods.debuffDur;
    if (d <= 0.05) return;
    const ex = this.status(u, type);
    const max = type === 'armorbreak' && src && src.tier >= 1 && src.key === 'acidslime' ? 6 : STACK_MAX[type];
    if (type === 'burn' && (this.status(u, 'poison')?.stacks ?? 0) >= 2) this.combust(u, src);
    if (ex) {
      ex.dur = Math.max(ex.dur, d);
      ex.mag = Math.max(ex.mag, mag);
      if (max) ex.stacks = Math.min(max, ex.stacks + stacks);
      if (type === 'taunt') ex.src = src;
    } else {
      u.statuses.push({ type, dur: d, mag, stacks: max ? Math.min(max, stacks) : 1, src, tick: 0 });
      if (type !== 'rage') this.events.push({ t: 'status', u, status: type });
      if (type === 'stun' || type === 'freeze') u.act = null;
    }
  }

  removeStatus(u: Unit, type: StatusType): void { u.statuses = u.statuses.filter((s) => s.type !== type); }

  cleanse(u: Unit): void {
    const before = u.statuses.length;
    u.statuses = u.statuses.filter((s) => !DEBUFFS.includes(s.type));
    if (u.statuses.length !== before) this.events.push({ t: 'fx', kind: 'cleanse', x: u.x, y: u.y, u });
  }

  private combust(u: Unit, src: Unit | null): void {
    const p = this.status(u, 'poison')!;
    const power = p.mag * p.stacks * 6 + 20 * this.plan.mult;
    this.removeStatus(u, 'poison');
    this.events.push({ t: 'combo', name: 'COMBUSTION', x: u.x, y: u.y });
    this.events.push({ t: 'fx', kind: 'explosion', x: u.x, y: u.y, r: 1.3, color: 0x9dff3a });
    for (const e of this.enemiesNear(u.side === 1 ? 0 : 1, u.x, u.y, 1.3)) this.damage(src, e, power, 'magic', { dot: true });
  }

  private applyStone(u: Unit): void {
    u.statuses = u.statuses.filter((s) => !DEBUFFS.includes(s.type));
    u.statuses.push({ type: 'stone', dur: 2.5, mag: 0, stacks: 1, src: u, tick: 0 });
    u.act = null;
    this.events.push({ t: 'status', u, status: 'stone' });
    this.events.push({ t: 'text', x: u.x, y: u.y, text: 'STONE FORM', color: '#c8c8c8' });
    this.events.push({ t: 'sfx', name: 'stone', x: u.x, y: u.y });
    if (u.tier >= 1) for (const e of this.enemiesNear(1, u.x, u.y, 2.5)) this.addStatus(e, 'taunt', 2.5, 0, u);
  }

  kill(u: Unit, killer: Unit | null): void {
    if (!u.alive) return;
    u.alive = false;
    u.hp = 0;
    u.deadT = 0;
    u.act = null;
    u.pull = null;
    u.statuses = [];
    this.events.push({ t: 'death', u });
    if (killer) killer.kills++;

    if (u.side === 0) {
      if (u.key === 'skeleton' && !u.flags.revived && !(killer && killer.key === 'paladin')) {
        u.flags.reviveAt = this.time + 3;
      }
      if (u.key === 'kingslime') {
        for (let i = 0; i < 2; i++) this.addSummon('royalslime', u, u.x + (i ? 0.4 : -0.4), u.y, 0.35);
      }
      if (u.key === 'poisonslime' && u.tier >= 1) {
        this.zones.push({ id: this.nextId++, kind: 'poison', x: u.x, y: u.y, r: 2.2, t: 0, dur: 6, tick: 0, side: 0, src: u, power: u.st.matk * 0.2, slow: 0.25 });
      }
      return;
    }

    // adventurer slain
    const v = u.variant;
    this.counts.kills++;
    if (v === 'elite') this.counts.elite++;
    if (v === 'hero') this.counts.hero++;
    const w = this.plan.wave;
    const gold = (6 + 1.6 * w) * (v === 'hero' ? 10 : v === 'elite' ? 4 : 1) * this.mods.killGold;
    const soul = (v === 'hero' ? 20 : v === 'elite' ? 5 : 1) * (1 + Math.floor(w / 10) * 0.5) * this.mods.soulMult;
    this.loot.gold += gold;
    this.loot.soul += soul;
    this.events.push({ t: 'fx', kind: 'soul', x: u.x, y: u.y });
    // xp
    const xpv = (12 + 3 * w) * (v === 'hero' ? 4 : v === 'elite' ? 2 : 1);
    const giver = killer && killer.kind === 'monster' ? killer : killer && killer.owner && killer.owner.kind === 'monster' ? killer.owner : null;
    if (giver && giver.inst) this.xp.set(giver.inst.id, (this.xp.get(giver.inst.id) ?? 0) + xpv);
    for (const m of this.units) {
      if (m.kind === 'monster' && m.inst && m !== giver && m.alive && dist(m, u) < 4) this.xp.set(m.inst.id, (this.xp.get(m.inst.id) ?? 0) + xpv * 0.4);
    }
    // raise the dead
    const lich = this.units.find((l) => l.alive && l.key === 'lich' && dist(l, u) < 4.5);
    const thralls = (owner: Unit) => this.units.filter((t) => t.alive && t.key === 'thrall' && t.owner === owner).length;
    if (lich && thralls(lich) < (lich.tier >= 1 ? 5 : 3)) {
      this.addSummon('thrall', lich, u.x, u.y, 0.4 + 0.05 * lich.skillLv);
    } else if (this.mods.necro > 0 && this.rand() < this.mods.necro) {
      const anyMonster = this.units.find((m) => m.side === 0 && m.alive && m.kind === 'monster');
      if (anyMonster) this.addSummon('thrall', anyMonster, u.x, u.y, 0.35);
    }
    if (killer && killer.key === 'chimera' && killer.tier >= 1 && killer.alive) this.addStatus(killer, 'stealth', 999, 1, null);
  }

  private revive(u: Unit): void {
    u.alive = true;
    u.gone = false;
    u.flags.revived = 1;
    u.flags.reviveAt = 0;
    u.hp = u.maxHp * (u.tier >= 1 ? 1 : 0.5);
    if (u.tier >= 1) u.flags.undying = 1;
    u.deadT = 0;
    u.target = null;
    this.events.push({ t: 'revive', u });
    this.events.push({ t: 'text', x: u.x, y: u.y, text: 'REASSEMBLE', color: '#9fffe0' });
  }

  // ---------- queries ----------

  enemiesNear(side: Side, x: number, y: number, r: number): Unit[] {
    // units OF `side` near the point
    return this.units.filter((u) => u.alive && u.side === side && Math.hypot(u.x - x, u.y - y) <= r + u.radius * 0.5);
  }

  foesOf(u: Unit): Unit[] { return this.units.filter((o) => o.alive && o.side !== u.side); }

  visible(viewer: Unit, t: Unit): boolean {
    if (!this.has(t, 'stealth')) return true;
    if (viewer.key === 'rogue' && dist(viewer, t) < 2.5) return true;
    return dist(viewer, t) < 0.9;
  }

  /** Centre of the densest cluster of `side` units within `range` of u. */
  cluster(u: Unit, side: Side, range: number, radius: number): { x: number; y: number; n: number; unit: Unit } | null {
    let best: { x: number; y: number; n: number; unit: Unit } | null = null;
    for (const c of this.units) {
      if (!c.alive || c.side !== side || dist(c, u) > range) continue;
      if (side !== u.side && !this.visible(u, c)) continue;
      const n = this.units.filter((o) => o.alive && o.side === side && dist(o, c) <= radius).length;
      if (!best || n > best.n) best = { x: c.x, y: c.y, n, unit: c };
    }
    return best;
  }

  // ---------- unit update ----------

  private updateUnit(u: Unit, dt: number): void {
    if (!u.alive) {
      if (u.flags.reviveAt > 0 && this.time >= u.flags.reviveAt) this.revive(u);
      return;
    }
    // statuses
    for (let i = u.statuses.length - 1; i >= 0; i--) {
      const s = u.statuses[i];
      s.dur -= dt;
      if (s.type === 'burn' || s.type === 'poison') {
        s.tick += dt;
        if (s.tick >= 0.5) {
          s.tick -= 0.5;
          this.damage(s.src, u, s.mag * s.stacks * 0.5, s.type === 'burn' ? 'magic' : 'true', { dot: true });
          if (!u.alive) return;
        }
      }
      if (s.dur <= 0) {
        u.statuses.splice(i, 1);
        if (s.type === 'stone') this.heal(u, u.maxHp * 0.35, u);
      }
    }
    if (u.life > 0) {
      u.life -= dt;
      if (u.life <= 0) { this.kill(u, null); return; }
    }
    // regen
    if (u.side === 0) {
      let rg = this.mods.monRegen;
      if (u.home && u.home.type === 'guardian') rg += 0.01;
      if (rg > 0 && u.hp < u.maxHp) this.heal(u, u.maxHp * rg * dt, u, true);
    }
    // per-unit periodic passives
    u.flags.pt = (u.flags.pt ?? 0) + dt;
    if (u.flags.pt >= 1) {
      u.flags.pt -= 1;
      this.passiveTick(u);
    }
    u.mana = Math.min(u.maxMana, u.mana + dt * 4 * (u.side === 0 ? this.mods.monManaGain : this.mods.advManaMult));
    u.atkCd -= dt;
    u.castCheck -= dt;

    // forced movement (pulls, leaps, charges)
    if (u.pull) {
      const p = u.pull;
      const step = Math.min(1, dt / Math.max(dt, p.t));
      const nx = u.x + (p.x - u.x) * step, ny = u.y + (p.y - u.y) * step;
      if (u.flying || u.flags.leaping) { u.x = nx; u.y = ny; } else this.tryMove(u, nx, ny);
      p.t -= dt;
      u.speedNow = 3;
      if (p.t <= 0) {
        u.pull = null;
        u.flags.leaping = 0;
        // a leap may end inside a wall when targets moved: snap back to a walkable spot
        if (!this.walkableAt(this.gridFor(u), u.x, u.y, 0.05)) this.snapToWalkable(u);
      }
      return;
    }

    if (this.disabled(u)) { u.speedNow = 0; u.act = null; return; }

    // ongoing action
    if (u.act) {
      const a = u.act;
      a.t += dt;
      u.speedNow = 0;
      const tgt = a.target;
      if (tgt) u.facing = Math.atan2(tgt.x - u.x, tgt.y - u.y);
      else if (a.st && a.st.x !== undefined) u.facing = Math.atan2(a.st.x - u.x, (a.st.y ?? u.y) - u.y);
      if (!a.fired && a.t >= a.fire) {
        a.fired = true;
        this.resolveAct(u, a);
      }
      if (a.t >= a.dur) u.act = null;
      return;
    }

    if (u.side === 0) this.thinkMonster(u, dt);
    else this.thinkAdventurer(u, dt);
  }

  private snapToWalkable(u: Unit): void {
    const g = this.gridFor(u);
    let best: { x: number; y: number } | null = null;
    let bd = Infinity;
    const cx = Math.floor(u.x), cy = Math.floor(u.y);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = cx + dx, y = cy + dy;
      if (!inWorld(x, y) || !g[idx(x, y)]) continue;
      const d = Math.hypot(x + 0.5 - u.x, y + 0.5 - u.y);
      if (d < bd) { bd = d; best = { x: x + 0.5, y: y + 0.5 }; }
    }
    if (best) { u.x = best.x; u.y = best.y; }
  }

  private passiveTick(u: Unit): void {
    if (u.key === 'hellhound') {
      for (const e of this.enemiesNear(1, u.x, u.y, 1.5)) this.damage(u, e, u.st.matk * 0.35, 'magic', { dot: true });
    }
    if (u.key === 'kingslime') {
      u.flags.gel = (u.flags.gel ?? 0) + 1;
      if (u.flags.gel >= 8) {
        u.flags.gel = 0;
        this.addStatus(u, 'shield', 8, u.maxHp * 0.15 * (u.tier >= 1 ? 2 : 1), u);
        this.events.push({ t: 'fx', kind: 'shield', x: u.x, y: u.y, u });
      }
    }
    if (u.key === 'priest') {
      u.flags.purify = (u.flags.purify ?? 0) + 1;
      if (u.flags.purify >= 6) {
        const ally = this.units.find((a) => a.alive && a.side === 1 && dist(a, u) < 4 && a.statuses.some((s) => DEBUFFS.includes(s.type)));
        if (ally) { u.flags.purify = 0; this.cleanse(ally); }
      }
    }
  }

  private startAttack(u: Unit, target: Unit | null, extra: Partial<Act> = {}): void {
    const as = this.aspd(u);
    u.atkCd = 1 / as;
    const dur = Math.min(0.55, 0.85 / as);
    u.act = { kind: 'attack', t: 0, dur, fire: dur * 0.5, fired: false, target, ...extra };
    this.events.push({ t: 'attack', u, ranged: u.st.range > 1.6 });
    if (this.has(u, 'stealth') && u.key !== 'chimera') this.removeStatus(u, 'stealth');
  }

  private tryCast(u: Unit): boolean {
    if (u.mana < u.maxMana || this.has(u, 'silence') || u.castCheck > 0) return false;
    const impl = u.side === 0 ? MONSTER_SKILLS[u.key as string] : ADV_SKILLS[u.key as string];
    if (!impl) return false;
    const st = impl.can(this, u);
    if (!st) { u.castCheck = 0.4; return false; }
    u.mana = 0;
    const name = u.side === 0 ? (SPECIES[u.key as SpeciesId]?.skill.name ?? '') : ADV[u.key as AdvClass].skill.name;
    u.act = { kind: 'skill', t: 0, dur: impl.castTime, fire: impl.castTime * (impl.fire ?? 0.6), fired: false, target: st.target ?? null, st, skill: name };
    this.events.push({ t: 'cast', u, name });
    if (this.has(u, 'stealth') && u.key !== 'chimera') this.removeStatus(u, 'stealth');
    return true;
  }

  private resolveAct(u: Unit, a: Act): void {
    if (a.kind === 'skill') {
      const impl = u.side === 0 ? MONSTER_SKILLS[u.key as string] : ADV_SKILLS[u.key as string];
      impl?.cast(this, u, a.st!);
      return;
    }
    if (a.kind === 'channel' && a.trap) {
      const t = a.trap;
      t.disabled = true;
      t.disarming = null;
      u.disarm = null;
      this.events.push({ t: 'trapDisarm', trap: t });
      this.events.push({ t: 'text', x: t.x, y: t.y, text: 'DISARMED', color: '#ffd27a' });
      this.markFlowDirty();
      return;
    }
    if (a.door) {
      const d = a.door;
      if (d.broken) return;
      d.hp -= this.atk(u, 'phys') + this.atk(u, 'magic') * 0.5;
      this.events.push({ t: 'door', door: d, broken: d.hp <= 0 });
      if (d.hp <= 0) {
        d.broken = true;
        this.advWalk[idx(d.tx, d.ty)] = 1;
        this.markFlowDirty();
        for (const o of this.units) if (o.side === 1) o.path = null;
      }
      return;
    }
    if (a.core) {
      const dmg = (this.atk(u, 'phys') + this.atk(u, 'magic')) * (u.variant === 'hero' ? 1.5 : 1);
      this.core.hp -= dmg;
      this.events.push({ t: 'core', amount: dmg });
      if (u.st.range > 1.6) this.projectile(u.key === 'mage' ? 'arcane' : 'arrow', u, null, this.core.x, this.core.y, () => {}, u.side);
      return;
    }
    const t = a.target;
    if (!t || !t.alive) return;
    // priests heal instead of attacking when someone is hurt
    if (u.key === 'priest' && t.side === u.side) {
      this.heal(t, this.atk(u, 'magic') * 1.3 + t.maxHp * 0.02, u);
      this.events.push({ t: 'fx', kind: 'healbeam', x: u.x, y: u.y, x2: t.x, y2: t.y, u, u2: t });
      u.mana = Math.min(u.maxMana, u.mana + 12 * this.mods.advManaMult);
      return;
    }
    const magic = u.st.matk > u.st.patk;
    const type: DamageType = magic ? 'magic' : 'phys';
    let mult = 1;
    let crit = this.rand() < u.st.crit;
    if (u.key === 'chimera' && u.flags.lastTarget !== t.id) { crit = true; mult *= 1.5; this.removeStatus(u, 'stealth'); }
    u.flags.lastTarget = t.id;
    if (crit) mult *= 1.6;
    const raw = this.atk(u, type) * mult;
    const hit = () => {
      if (!t.alive) return;
      this.damage(u, t, raw, type, { crit });
      this.onHitEffects(u, t);
    };
    const gain = 12 * (u.side === 0 ? this.mods.monManaGain : this.mods.advManaMult);
    u.mana = Math.min(u.maxMana, u.mana + gain);
    if (u.st.range > 1.6) {
      const kind = PROJ_KIND[u.key as string] ?? (magic ? 'bolt' : 'arrow');
      this.projectile(kind, u, t, t.x, t.y, hit, u.side);
    } else {
      hit();
      this.events.push({ t: 'fx', kind: 'impact', x: t.x, y: t.y, u: t, color: magic ? 0xb07cff : 0xffffff });
    }
  }

  private onHitEffects(u: Unit, t: Unit): void {
    switch (u.key) {
      case 'imp': this.addStatus(t, 'burn', 3, u.st.matk * 0.22, u); break;
      case 'archdemon': this.addStatus(t, 'curse', 4, 0.2, u); break;
      case 'acidslime': this.addStatus(t, 'armorbreak', 6, u.tier >= 1 ? 0.2 : 0.15, u); break;
      case 'wyvern': this.addStatus(t, 'poison', 4, u.st.patk * 0.12, u); break;
      case 'mage': this.addStatus(t, 'slow', 1.5, 0.2, u); break;
      case 'slimeling': if (u.tier >= 1) this.addStatus(t, 'armorbreak', 5, 0.15, u); break;
    }
  }

  projectile(kind: string, src: Unit, target: Unit | null, tx: number, ty: number, onHit: (p: Projectile) => void, side: Side, speed = 9, arc = 0): Projectile {
    const p: Projectile = {
      id: this.nextId++, kind, x: src.x, y: src.y, sx: src.x, sy: src.y, tx, ty, target, speed, arc, prog: 0, height: 0, side, onHit, done: false,
    };
    this.projectiles.push(p);
    return p;
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (p.done) continue;
      if (p.target && p.target.alive) { p.tx = p.target.x; p.ty = p.target.y; }
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      const step = p.speed * dt;
      const total = Math.hypot(p.tx - p.sx, p.ty - p.sy) || 1;
      if (d <= step || d < 0.05) {
        p.x = p.tx; p.y = p.ty; p.prog = 1; p.done = true;
        p.onHit(p);
      } else {
        p.x += (dx / d) * step;
        p.y += (dy / d) * step;
        p.prog = Math.min(1, 1 - d / total);
      }
      p.height = p.arc * Math.sin(Math.PI * p.prog);
    }
    this.projectiles = this.projectiles.filter((p) => !p.done);
  }

  private updateZones(dt: number): void {
    for (const z of this.zones) {
      z.t += dt;
      z.tick += dt;
      if (z.tick < 0.5) continue;
      z.tick -= 0.5;
      const foes = this.enemiesNear(z.side === 0 ? 1 : 0, z.x, z.y, z.r);
      switch (z.kind) {
        case 'poison':
          for (const e of foes) { this.addStatus(e, 'poison', 3, z.power, z.src); if (z.slow) this.addStatus(e, 'slow', 1, z.slow, z.src); }
          break;
        case 'fire':
          for (const e of foes) { this.damage(z.src, e, z.power * 0.5, 'magic', { dot: true }); this.addStatus(e, 'burn', 2, z.power * 0.3, z.src); }
          break;
        case 'holy':
          for (const e of foes) this.damage(z.src, e, z.power * 0.5 * (e.race === 'undead' ? 2 : 1), 'magic', { dot: true });
          for (const a of this.enemiesNear(z.side, z.x, z.y, z.r)) this.heal(a, a.maxHp * 0.012, z.src, true);
          break;
        case 'frost':
          for (const e of foes) this.addStatus(e, 'slow', 1, 0.4, z.src);
          break;
        case 'smoke':
          break;
      }
    }
    this.zones = this.zones.filter((z) => z.t < z.dur);
  }

  // ---------- AI: monsters ----------

  private thinkMonster(u: Unit, dt: number): void {
    if (this.tryCast(u)) return;
    const taunt = this.status(u, 'taunt');
    let t: Unit | null = taunt && taunt.src && taunt.src.alive ? taunt.src : null;
    const home = u.post ?? (u.owner ? { x: u.owner.x, y: u.owner.y } : { x: u.x, y: u.y });
    const leash = u.boss ? 5 : u.kind === 'summon' ? 12 : 6.5;
    if (!t) {
      t = u.target;
      u.retarget -= dt;
      if (t && (!t.alive || !this.visible(u, t) || dist(home, t) > leash + 1.5 || u.retarget <= 0)) t = null;
      if (!t) {
        t = this.pickMonsterTarget(u, home, leash);
        u.retarget = 1.2;
      }
    }
    u.target = t;
    if (t) {
      const reach = u.st.range + t.radius * 0.6 + u.radius * 0.4;
      const d = dist(u, t);
      if (d <= reach) {
        u.speedNow = 0;
        u.facing = Math.atan2(t.x - u.x, t.y - u.y);
        if (u.atkCd <= 0) this.startAttack(u, t);
        return;
      }
      // don't chase too far from the post
      if (dist(home, t) > leash + 1 && !taunt) { u.target = null; }
      else { this.moveTo(u, t.x, t.y, dt, reach * 0.9); return; }
    }
    // return to post / follow owner
    if (dist(u, home) > 0.15) this.moveTo(u, home.x, home.y, dt, u.post ? 0.1 : 1.2);
    else u.speedNow = 0;
  }

  private pickMonsterTarget(u: Unit, home: { x: number; y: number }, leash: number): Unit | null {
    const aggro = 3.2 + (u.st.range > 1.6 ? u.st.range * 0.5 : 0);
    const grid = this.walk;
    let best: Unit | null = null;
    let bestScore = Infinity;
    const assassin = u.role === 'assassin';
    for (const e of this.units) {
      if (!e.alive || e.side === u.side || !this.visible(u, e)) continue;
      const d = dist(u, e);
      const dh = dist(home, e);
      if (d > aggro && dh > aggro && !(u.kind === 'summon' && d < 8)) continue;
      if (dh > leash + 1) continue;
      if (d > 1.5 && !los(grid, u.x, u.y, e.x, e.y)) continue;
      let score = d;
      if (assassin && BACKLINE.includes(e.role)) score -= 3;
      if (assassin) score += (e.hp / e.maxHp) * 2;
      if ((u.role === 'ranged' || u.role === 'caster') && d <= u.st.range) score -= 1;
      if (e.lastHitBy && e.lastHitBy.side === u.side) score -= 0.5;
      if (score < bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  // ---------- AI: adventurers ----------

  private thinkAdventurer(u: Unit, dt: number): void {
    if (this.tryCast(u)) return;
    // priests: heal first
    if (u.key === 'priest') {
      // a priest cannot mend its own wounds (only Sanctuary heals it): a lone priest is vulnerable
      const hurt = this.units.filter((a) => a.alive && a.side === 1 && a !== u && a.hp < a.maxHp * 0.85 && dist(a, u) < u.st.range + 1.5)
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (hurt) {
        if (dist(u, hurt) <= u.st.range) {
          if (u.atkCd <= 0) this.startAttack(u, hurt);
          u.speedNow = 0;
        } else this.moveTo(u, hurt.x, hurt.y, dt, u.st.range * 0.9);
        return;
      }
    }
    const taunt = this.status(u, 'taunt');
    let t: Unit | null = taunt && taunt.src && taunt.src.alive ? taunt.src : null;
    if (!t) {
      t = u.target;
      u.retarget -= dt;
      if (t && (!t.alive || !this.visible(u, t) || dist(u, t) > 6.5 || u.retarget <= 0)) t = null;
      if (!t) { t = this.pickAdvTarget(u); u.retarget = 1; }
    }
    u.target = t;
    if (t) {
      const reach = u.st.range + t.radius * 0.6 + u.radius * 0.4;
      const d = dist(u, t);
      // archers / mages keep their distance from melee monsters
      if (u.st.range > 2 && d < 1.3 && t.st.range < 1.6 && u.atkCd > 0.25) {
        const ax = u.x - (t.x - u.x) / (d || 1), ay = u.y - (t.y - u.y) / (d || 1);
        const sp = this.moveSpeed(u) * 0.8 * dt;
        this.tryMove(u, u.x + (ax - u.x) * sp, u.y + (ay - u.y) * sp);
        u.speedNow = this.moveSpeed(u) * 0.8;
        return;
      }
      if (d <= reach) {
        u.speedNow = 0;
        u.facing = Math.atan2(t.x - u.x, t.y - u.y);
        if (u.atkCd <= 0) this.startAttack(u, t);
        return;
      }
      if (!this.moveTo(u, t.x, t.y, dt, reach * 0.9) && u.speedNow === 0 && !u.path) u.target = null; // unreachable
      return;
    }
    // rogues: disarm revealed traps on the way
    if (u.key === 'rogue') {
      if (!u.disarm || u.disarm.disabled) {
        u.disarm = this.traps.find((tr) => tr.revealed && !tr.disabled && (!tr.disarming || tr.disarming === u || !tr.disarming.alive) && dist(tr, u) < 3.5) ?? null;
      }
      if (u.disarm) {
        const tr = u.disarm;
        tr.disarming = u;
        if (this.moveTo(u, tr.x, tr.y, dt, 0.55)) {
          u.act = { kind: 'channel', t: 0, dur: 1.2 * this.mods.disarmTime, fire: 1.2 * this.mods.disarmTime, fired: false, target: null, trap: tr };
          this.events.push({ t: 'sfx', name: 'disarm', x: tr.x, y: tr.y });
        }
        return;
      }
    }
    // march to the core
    const tx = Math.floor(u.x), ty = Math.floor(u.y);
    const atCore = Math.hypot(u.x - this.core.x, u.y - this.core.y) <= 1.15 + (u.st.range > 1.6 ? u.st.range - 0.9 : 0.35);
    if (atCore) {
      u.speedNow = 0;
      u.facing = Math.atan2(this.core.x - u.x, this.core.y - u.y);
      if (u.atkCd <= 0) {
        const as = this.aspd(u);
        u.atkCd = 1 / as;
        const dur = Math.min(0.55, 0.85 / as);
        u.act = { kind: 'attack', t: 0, dur, fire: dur * 0.5, fired: false, target: null, core: true };
        this.events.push({ t: 'attack', u, ranged: u.st.range > 1.6 });
      }
      return;
    }
    let next = this.flowNext(tx, ty);
    if (!next) {
      // off the field (pushed into a dead end): path to the core directly
      this.moveTo(u, this.core.x, this.core.y, dt, 1.1);
      return;
    }
    const door = this.doors.find((d) => !d.broken && d.tx === next!.x && d.ty === next!.y);
    if (door) {
      const dd = dist(u, door);
      if (dd <= 1.05) {
        u.speedNow = 0;
        u.facing = Math.atan2(door.x - u.x, door.y - u.y);
        if (u.atkCd <= 0) {
          const as = this.aspd(u);
          u.atkCd = 1 / as;
          const dur = Math.min(0.55, 0.85 / as);
          u.act = { kind: 'attack', t: 0, dur, fire: dur * 0.5, fired: false, target: null, door };
          this.events.push({ t: 'attack', u, ranged: false });
        }
        return;
      }
      this.moveTo(u, door.x, door.y, dt, 1.0);
      return;
    }
    // look one tile further for smoother motion
    const n2 = this.flowNext(next.x, next.y);
    let gx = next.x + 0.5, gy = next.y + 0.5;
    if (n2 && !this.doors.some((d) => !d.broken && d.tx === n2.x && d.ty === n2.y) && los(this.advWalk, u.x, u.y, n2.x + 0.5, n2.y + 0.5)) { gx = n2.x + 0.5; gy = n2.y + 0.5; }
    const d = Math.hypot(gx - u.x, gy - u.y) || 1;
    const sp = this.moveSpeed(u);
    u.facing = Math.atan2(gx - u.x, gy - u.y);
    this.tryMove(u, u.x + ((gx - u.x) / d) * Math.min(sp * dt, d), u.y + ((gy - u.y) / d) * Math.min(sp * dt, d));
    u.speedNow = sp;
  }

  private pickAdvTarget(u: Unit): Unit | null {
    const sight = 3.6 + (u.st.range > 1.6 ? 1 : 0);
    let best: Unit | null = null;
    let bestScore = Infinity;
    for (const e of this.units) {
      if (!e.alive || e.side === u.side || !this.visible(u, e)) continue;
      const d = dist(u, e);
      const retaliate = u.lastHitBy === e && d < 6.5;
      if (d > sight && !retaliate) continue;
      if (!retaliate && d > 1.5 && !los(this.advWalk, u.x, u.y, e.x, e.y)) continue;
      let score = d;
      if (u.key === 'assassin') { if (BACKLINE.includes(e.role)) score -= 4; score += (e.hp / e.maxHp) * 2; }
      if (u.key === 'paladin' && (e.race === 'undead' || e.race === 'demon')) score -= 1.5;
      if (u.key === 'knight' && e.target && e.target.side === 1 && e.target !== u) score -= 1;
      if (e.kind === 'summon') score += 0.5;
      if (score < bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  // ---------- traps / core ----------

  private updateTraps(dt: number): void {
    const advs = this.units.filter((u) => u.side === 1 && u.alive);
    // rogue detection
    for (const r of advs) {
      if (r.key !== 'rogue') continue;
      const range = 2.8 * this.mods.rogueDetect;
      for (const t of this.traps) {
        if (!t.revealed && !t.disabled && dist(r, t) <= range) {
          t.revealed = true;
          this.events.push({ t: 'trapReveal', trap: t });
          this.markFlowDirty();
        }
      }
    }
    for (const t of this.traps) {
      if (t.disabled) continue;
      t.cd -= dt;
      if (t.cd > 0) continue;
      const id = t.def.id;
      if (id === 'healing') {
        const mons = this.enemiesNear(0, t.x, t.y, t.def.radius).filter((m) => m.hp < m.maxHp);
        if (mons.length) {
          for (const m of mons) this.heal(m, m.maxHp * (t.power / 100), null);
          this.fireTrap(t);
        }
        continue;
      }
      const near = advs.filter((a) => dist(a, t) <= (id === 'spike' ? 0.6 : t.def.radius * (id === 'gravity' && this.mods.overcharge ? 1.3 : 1)) + a.radius * 0.3
        && !(t.revealed && a.key === 'rogue'));
      if (!near.length) continue;
      if (id === 'lightning' && !near.some((a) => los(this.walk, t.x, t.y, a.x, a.y))) continue;
      this.fireTrap(t);
      const sm = t.statusMult;
      switch (id) {
        case 'spike': {
          const v = near.sort((a, b) => dist(a, t) - dist(b, t))[0];
          this.damage(null, v, t.power, 'phys', { trap: true });
          break;
        }
        case 'poison':
          for (const a of near) this.addStatus(a, 'poison', 4 * sm, 7 * (1 + 0.55 * (t.level - 1)) * this.mods.trapDmg, null, 3);
          break;
        case 'flame':
          for (const a of near) { this.damage(null, a, t.power, 'magic', { trap: true }); this.addStatus(a, 'burn', 3 * sm, t.power * 0.12, null, 2); }
          if (this.mods.overcharge) this.zones.push({ id: this.nextId++, kind: 'fire', x: t.x, y: t.y, r: 1.2, t: 0, dur: 2.5, tick: 0, side: 0, src: null, power: t.power * 0.25 });
          break;
        case 'frost':
          for (const a of near) {
            this.damage(null, a, t.power, 'magic', { trap: true });
            if (this.has(a, 'slow') || this.has(a, 'freeze')) this.addStatus(a, 'freeze', 1.6 * sm, 1, null);
            else this.addStatus(a, 'slow', 3 * sm, 0.45, null);
          }
          break;
        case 'lightning': {
          let cur = near.filter((a) => los(this.walk, t.x, t.y, a.x, a.y)).sort((a, b) => dist(a, t) - dist(b, t))[0];
          let jumps = 3 + (this.mods.overcharge ? 2 : 0);
          let power = t.power;
          const hit = new Set<Unit>();
          let fx = t.x, fy = t.y;
          while (cur && jumps-- > 0) {
            hit.add(cur);
            let p = power;
            if (this.has(cur, 'slow') || this.has(cur, 'freeze')) {
              p *= 1.5;
              jumps++;
              this.events.push({ t: 'combo', name: 'CONDUCTION', x: cur.x, y: cur.y });
            }
            this.events.push({ t: 'fx', kind: 'lightning', x: fx, y: fy, x2: cur.x, y2: cur.y });
            this.damage(null, cur, p, 'magic', { trap: true });
            fx = cur.x; fy = cur.y;
            power *= 0.85;
            const from = cur;
            cur = advs.filter((a) => a.alive && !hit.has(a) && dist(a, from) < 2.6).sort((a, b) => dist(a, from) - dist(b, from))[0];
          }
          break;
        }
        case 'gravity': {
          const r = t.def.radius * (this.mods.overcharge ? 1.3 : 1);
          for (const a of advs.filter((q) => dist(q, t) <= r)) {
            const d = dist(a, t);
            const k = Math.max(0, d - 0.35) / (d || 1);
            a.pull = { x: a.x + (t.x - a.x) * k, y: a.y + (t.y - a.y) * k, t: 0.45 };
            a.act = null;
            this.addStatus(a, 'slow', 2 * sm, 0.4, null);
          }
          this.events.push({ t: 'fx', kind: 'gravity', x: t.x, y: t.y, r });
          break;
        }
        case 'curse':
          for (const a of near) this.addStatus(a, 'curse', 1.6 * sm, Math.min(0.5, 0.25 + 0.03 * (t.level - 1)), null);
          break;
      }
    }
  }

  private fireTrap(t: TrapRt): void {
    t.cd = t.cdMax;
    this.events.push({ t: 'trap', trap: t });
  }

  private updateCore(dt: number): void {
    const c = this.core;
    if (this.mods.corePulse) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.01 * dt);
    if (this.wrathArmed && !c.wrathUsed && c.hp < c.maxHp * 0.5) {
      c.wrathUsed = true;
      this.events.push({ t: 'fx', kind: 'wrath', x: c.x, y: c.y, r: 5 });
      this.events.push({ t: 'announce', kind: 'warn', text: "OVERLORD'S WRATH" });
      for (const a of this.enemiesNear(1, c.x, c.y, 5)) {
        this.addStatus(a, 'stun', 2.5, 1, null);
        this.damage(null, a, a.maxHp * 0.1, 'true');
      }
    }
    if (!this.mods.coreBolt) return;
    c.boltCd -= dt;
    if (c.boltCd > 0) return;
    const L = this.game.s.coreLevel;
    const targets = this.units.filter((u) => u.alive && u.side === 1 && Math.hypot(u.x - c.x, u.y - c.y) < 4.5)
      .sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y));
    if (!targets.length) return;
    c.boltCd = 1.4;
    const dmg = (30 + 28 * (L - 1)) * (1 + 0.06 * (this.plan.wave - 1)) * (this.mods.corePulse ? 1.5 : 1);
    const n = this.mods.corePulse ? 3 : 1;
    for (let i = 0; i < Math.min(n, targets.length); i++) {
      const tg = targets[i];
      const fake = { x: c.x, y: c.y } as Unit;
      const p = this.projectile('corebolt', fake, tg, tg.x, tg.y, () => this.damage(null, tg, dmg, 'magic'), 0, 8, 0.6);
      p.height = 1.5;
    }
    this.events.push({ t: 'sfx', name: 'bolt', x: c.x, y: c.y });
  }
}

const PROJ_KIND: Record<string, string> = {
  imp: 'fire', lich: 'frost', wyvern: 'spit', archer: 'arrow', mage: 'arcane', priest: 'holy',
  poisonslime: 'spit', drake: 'fire', ancientdragon: 'fire',
};
