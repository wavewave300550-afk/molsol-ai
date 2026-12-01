// Minimal, strict mock of @minecraft/server for headless smoke tests.
// Every id the add-on passes to the engine (entities, properties, particles,
// sounds, items, effects, commands) is checked against the real pack files, so
// a typo fails the test instead of silently doing nothing in game.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BP = path.join(ROOT, "packs/behavior_packs/elemental_arts_bp");
const RP = path.join(ROOT, "packs/resource_packs/elemental_arts_rp");
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const listJson = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => readJson(path.join(dir, f)));

export const registry = {
  entities: Object.fromEntries(listJson(path.join(BP, "entities")).map((e) => [e["minecraft:entity"].description.identifier, e["minecraft:entity"]])),
  items: new Set(listJson(path.join(BP, "items")).map((i) => i["minecraft:item"].description.identifier)),
  particles: new Set(listJson(path.join(RP, "particles")).map((p) => p.particle_effect.description.identifier)),
  sounds: new Set(Object.keys(readJson(path.join(RP, "sounds/sound_definitions.json")).sound_definitions)),
};
const EFFECTS = new Set(["resistance", "absorption", "slowness", "weakness", "levitation", "regeneration", "speed", "strength", "slow_falling"]);
const VANILLA_ITEMS = new Set(["minecraft:diamond", "minecraft:emerald", "minecraft:book", "minecraft:cobblestone", "minecraft:stick"]);

export const stats = { particles: {}, sounds: {}, spawned: {}, commands: [], errors: [], damage: [], messages: [], titles: [], fades: 0, cooldowns: {} };
const bump = (o, k) => (o[k] = (o[k] ?? 0) + 1);
function fail(msg) {
  stats.errors.push(msg);
  throw new Error(msg);
}

// --------------------------------------------------------------------------- enums
export const EntityComponentTypes = { Inventory: "minecraft:inventory", Health: "minecraft:health", Tameable: "minecraft:tameable", Equippable: "minecraft:equippable" };
export const EquipmentSlot = { Mainhand: "Mainhand", Offhand: "Offhand" };
export const ItemLockMode = { inventory: "inventory", none: "none", slot: "slot" };
export const EntityDamageCause = { entityAttack: "entityAttack" };
export const GameMode = { Survival: "Survival", Creative: "Creative", Adventure: "Adventure", Spectator: "Spectator" };
export const CommandPermissionLevel = { Any: 0, GameDirectors: 1, Admin: 2, Host: 3, Owner: 4 };
export const CustomCommandStatus = { Success: "Success", Failure: "Failure" };

// --------------------------------------------------------------------------- events
function signal() {
  const subs = [];
  return {
    subscribe(cb) {
      subs.push(cb);
      return cb;
    },
    unsubscribe(cb) {
      const i = subs.indexOf(cb);
      if (i >= 0) subs.splice(i, 1);
    },
    __fire(ev) {
      for (const cb of [...subs]) cb(ev);
    },
    get __count() {
      return subs.length;
    },
  };
}

// --------------------------------------------------------------------------- system
let tick = 0;
let runId = 1;
const timers = new Map();
export const system = {
  get currentTick() {
    return tick;
  },
  run(cb) {
    return this.runTimeout(cb, 1);
  },
  runTimeout(cb, n = 1) {
    const id = runId++;
    timers.set(id, { cb, at: tick + Math.max(1, n), every: 0 });
    return id;
  },
  runInterval(cb, n = 1) {
    const id = runId++;
    timers.set(id, { cb, at: tick + Math.max(1, n), every: Math.max(1, n) });
    return id;
  },
  clearRun(id) {
    timers.delete(id);
  },
  waitTicks(n) {
    return new Promise((r) => this.runTimeout(r, n));
  },
  beforeEvents: { startup: signal() },
};

export async function advance(n = 1) {
  for (let i = 0; i < n; i++) {
    tick++;
    for (const [id, t] of [...timers]) {
      if (t.at > tick || !timers.has(id)) continue;
      if (t.every) t.at = tick + t.every;
      else timers.delete(id);
      t.cb();
    }
    await new Promise((r) => setImmediate(r));
  }
}

// --------------------------------------------------------------------------- values
export class MolangVariableMap {
  constructor() {
    this.vars = {};
  }
  setFloat(name, v) {
    if (!name.startsWith("variable.")) fail(`molang variable without prefix: ${name}`);
    if (!Number.isFinite(v)) fail(`non-finite molang value for ${name}`);
    this.vars[name] = v;
  }
}

export class ItemStack {
  constructor(typeId, amount = 1) {
    if (!registry.items.has(typeId) && !VANILLA_ITEMS.has(typeId)) fail(`unknown item ${typeId}`);
    this.typeId = typeId;
    this.amount = amount;
    this.lockMode = ItemLockMode.none;
    this.keepOnDeath = false;
    this.lore = [];
  }
  setLore(l) {
    this.lore = l ?? [];
  }
  getLore() {
    return this.lore;
  }
}

class Container {
  constructor(size = 36) {
    this.size = size;
    this.slots = new Array(size).fill(undefined);
  }
  getItem(i) {
    return this.slots[i];
  }
  setItem(i, it) {
    this.slots[i] = it;
  }
  addItem(it) {
    const i = this.slots.findIndex((s) => !s);
    if (i < 0) return it;
    this.slots[i] = it;
    return undefined;
  }
  find(typeId) {
    return this.slots.filter((s) => s && s.typeId === typeId);
  }
}

// --------------------------------------------------------------------------- entities
let nextEntityId = 1;
const finite = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

export class Entity {
  constructor(typeId, dimension, location) {
    this.id = String(-1000 - nextEntityId++);
    this.typeId = typeId;
    this.dimension = dimension;
    this.location = { ...location };
    this.valid = true;
    this.props = {};
    this.effects = {};
    this.knocks = [];
    this.health = 20;
    this.rotation = { x: 0, y: 0 };
    this.families = typeId.startsWith("elemarts:") ? ["elemarts_fx", "inanimate"] : ["mob", "monster"];
    const def = registry.entities[typeId];
    if (def) {
      for (const [k, p] of Object.entries(def.description.properties ?? {})) this.props[k] = p.default;
    }
  }
  get isValid() {
    return this.valid;
  }
  setProperty(k, v) {
    if (!this.valid) fail(`setProperty on removed ${this.typeId}`);
    const def = registry.entities[this.typeId]?.description.properties?.[k];
    if (!def) fail(`${this.typeId} has no property ${k}`);
    if (def.type === "int" && (!Number.isInteger(v) || v < def.range[0] || v > def.range[1])) fail(`${k}=${v} out of range`);
    if (def.type === "float" && (!Number.isFinite(v) || v < def.range[0] || v > def.range[1])) fail(`${k}=${v} out of range`);
    (this.propLog ??= []).push([k, v]);
    this.props[k] = v;
  }
  getProperty(k) {
    return this.props[k];
  }
  teleport(loc, opts) {
    if (!this.valid) fail(`teleport of removed ${this.typeId}`);
    if (!finite(loc)) fail(`teleport to non-finite location ${JSON.stringify(loc)}`);
    this.location = { ...loc };
    if (opts?.rotation) this.rotation = { ...opts.rotation };
  }
  remove() {
    this.valid = false;
    this.dimension.entities.delete(this);
  }
  getComponent(id) {
    if (id === "minecraft:health" && !this.typeId.startsWith("elemarts:")) {
      const self = this;
      return { get currentValue() { return self.health; } };
    }
    return undefined;
  }
  applyDamage(n, opts) {
    if (!(n > 0) || !Number.isFinite(n)) fail(`bad damage ${n}`);
    if (!opts?.damagingEntity) fail("damage without source");
    this.health -= n;
    stats.damage.push({ target: this.typeId, amount: n });
    return true;
  }
  applyKnockback(h, v) {
    if (!Number.isFinite(h.x) || !Number.isFinite(h.z) || !Number.isFinite(v)) fail("bad knockback");
    this.knocks.push([h, v]);
  }
  clearVelocity() {}
  extinguishFire() {
    this.extinguished = (this.extinguished ?? 0) + 1;
    return true;
  }
  addEffect(id, dur, opts) {
    if (!EFFECTS.has(id)) fail(`unknown effect ${id}`);
    if (!(dur > 0)) fail(`bad effect duration ${dur}`);
    this.effects[id] = { dur, amp: opts?.amplifier ?? 0 };
  }
  removeEffect(id) {
    delete this.effects[id];
    return true;
  }
  getHeadLocation() {
    return { x: this.location.x, y: this.location.y + 1.62, z: this.location.z };
  }
  getRotation() {
    return { ...this.rotation };
  }
  getVelocity() {
    return { x: 0, y: 0, z: 0 };
  }
  getViewDirection() {
    const yaw = (this.rotation.y * Math.PI) / 180;
    const pitch = (this.rotation.x * Math.PI) / 180;
    return { x: -Math.sin(yaw) * Math.cos(pitch), y: -Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
  }
}

export class Player extends Entity {
  constructor(name, dimension, location) {
    super("minecraft:player", dimension, location);
    this.name = name;
    this.dyn = {};
    this.gameMode = GameMode.Survival;
    this.container = new Container();
    this.selectedSlotIndex = 0;
    this.families = ["player"];
    this.onScreenDisplay = {
      setActionBar: (t) => (this.actionbar = t),
      setTitle: (t, o) => stats.titles.push([t, o?.subtitle]),
    };
    this.camera = { fade: () => stats.fades++ };
  }
  getComponent(id) {
    if (id === "minecraft:inventory") return { container: this.container };
    if (id === "minecraft:equippable") return { getEquipment: () => this.container.getItem(this.selectedSlotIndex) };
    return super.getComponent(id);
  }
  getDynamicProperty(k) {
    return this.dyn[k];
  }
  setDynamicProperty(k, v) {
    if (typeof v === "string" && v.length > 32767) fail("dynamic property too long");
    this.dyn[k] = v;
  }
  getGameMode() {
    return this.gameMode;
  }
  runCommand(cmd) {
    if (!/^camerashake add @s \d+\.\d{2} \d+\.\d{2} positional$/.test(cmd)) fail(`unexpected command: ${cmd}`);
    stats.commands.push(cmd);
    return { successCount: 1 };
  }
  playSound(id) {
    if (!registry.sounds.has(id)) fail(`unknown sound ${id}`);
    bump(stats.sounds, id);
  }
  sendMessage(m) {
    stats.messages.push(String(m));
  }
  startItemCooldown(cat, ticks) {
    if (!(ticks > 0)) fail("bad cooldown");
    stats.cooldowns[cat] = ticks;
  }
  getEntitiesFromViewDirection(opts) {
    const head = this.getHeadLocation();
    const dir = this.getViewDirection();
    const out = [];
    for (const e of this.dimension.getEntities(opts)) {
      if (e === this) continue;
      const to = { x: e.location.x - head.x, y: e.location.y + 0.9 - head.y, z: e.location.z - head.z };
      const d = Math.hypot(to.x, to.y, to.z);
      const cos = (to.x * dir.x + to.y * dir.y + to.z * dir.z) / d;
      if (cos > 0.995 && d <= (opts?.maxDistance ?? 64)) out.push({ entity: e, distance: d });
    }
    return out.sort((a, b) => a.distance - b.distance);
  }
  getBlockFromViewDirection(opts) {
    const head = this.getHeadLocation();
    return this.dimension.getBlockFromRay(head, this.getViewDirection(), opts);
  }
}

// --------------------------------------------------------------------------- dimension
export class Dimension {
  constructor(id) {
    this.id = id;
    this.entities = new Set();
    this.groundY = 64;
  }
  spawnEntity(typeId, location, opts) {
    if (!registry.entities[typeId]) fail(`unknown entity ${typeId}`);
    if (!registry.entities[typeId].description.is_summonable) fail(`${typeId} not summonable`);
    if (!finite(location)) fail("spawn at non-finite location");
    const e = new Entity(typeId, this, location);
    e.rotation = { x: 0, y: opts?.initialRotation ?? 0 };
    this.entities.add(e);
    bump(stats.spawned, typeId);
    return e;
  }
  addMob(typeId, location) {
    const e = new Entity(typeId, this, location);
    this.entities.add(e);
    return e;
  }
  getEntities(q = {}) {
    let list = [...this.entities].filter((e) => e.valid);
    if (q.location && q.maxDistance !== undefined) {
      list = list.filter((e) => Math.hypot(e.location.x - q.location.x, e.location.y - q.location.y, e.location.z - q.location.z) <= q.maxDistance);
    }
    if (q.families) list = list.filter((e) => q.families.every((f) => e.families.includes(f)));
    if (q.excludeFamilies) list = list.filter((e) => !q.excludeFamilies.some((f) => e.families.includes(f)));
    if (q.excludeTypes) list = list.filter((e) => !q.excludeTypes.includes(e.typeId));
    return list;
  }
  getPlayers(q = {}) {
    return this.getEntities(q).filter((e) => e instanceof Player);
  }
  spawnParticle(id, loc, vars) {
    if (!registry.particles.has(id)) fail(`unknown particle ${id}`);
    if (!(vars instanceof MolangVariableMap)) fail("particle without MolangVariableMap");
    if (!finite(loc)) fail(`particle ${id} at non-finite location`);
    bump(stats.particles, id);
  }
  playSound(id, loc, opts) {
    if (!registry.sounds.has(id)) fail(`unknown sound ${id}`);
    if (!finite(loc)) fail("sound at non-finite location");
    if (opts && (!(opts.volume > 0) || !(opts.pitch > 0))) fail("bad sound options");
    bump(stats.sounds, id);
  }
  getBlockFromRay(start, dir, opts) {
    if (!finite(start) || !finite(dir)) fail("ray with non-finite input");
    if (dir.y < -0.5 && start.y > this.groundY) {
      if (start.y - this.groundY > (opts?.maxDistance ?? 64)) return undefined;
      return { block: { location: { x: Math.floor(start.x), y: this.groundY - 1, z: Math.floor(start.z) } }, face: "Up", faceLocation: { x: 0.5, y: 1, z: 0.5 } };
    }
    if (dir.y < -0.05 && start.y > this.groundY) {
      const t = (start.y - this.groundY) / -dir.y;
      if (t > (opts?.maxDistance ?? 64)) return undefined;
      const p = { x: start.x + dir.x * t, y: this.groundY, z: start.z + dir.z * t };
      return { block: { location: { x: Math.floor(p.x), y: this.groundY - 1, z: Math.floor(p.z) } }, face: "Up", faceLocation: { x: p.x - Math.floor(p.x), y: 1, z: p.z - Math.floor(p.z) } };
    }
    return undefined;
  }
  spawnItem(item, loc) {
    return new Entity("minecraft:item", this, loc);
  }
}

// --------------------------------------------------------------------------- world
const overworld = new Dimension("minecraft:overworld");
export const world = {
  afterEvents: {
    itemUse: signal(),
    playerSpawn: signal(),
    playerLeave: signal(),
    entityHurt: signal(),
    worldLoad: signal(),
  },
  beforeEvents: {
    playerInteractWithBlock: signal(),
    playerInteractWithEntity: signal(),
    playerLeave: signal(),
  },
  gameRules: { pvp: true },
  getDimension(id) {
    if (id === "overworld" || id === "minecraft:overworld") return overworld;
    throw new Error("dimension not loaded");
  },
  getAllPlayers() {
    return overworld.getPlayers();
  },
};
export const __overworld = overworld;
