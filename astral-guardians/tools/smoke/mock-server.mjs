// Strict emulation of the part of @minecraft/server (2.6.0) that Astral Guardians uses.
//
// It is deliberately unforgiving: unknown identifiers, out-of-range property values, non-finite
// vectors, touching removed entities, and changing the world from inside a before-event (which the
// real game rejects as "read-only mode") are all recorded in `__issues`, and the smoke test fails
// if there are any. Entities have simple physics (velocity integration with drag) and the vanilla
// half-second hurt cooldown, so movement and multi-hit logic are exercised for real.
import fs from "node:fs";

const DATA = JSON.parse(fs.readFileSync(process.env.ASTRAL_MOCK_DATA, "utf8"));
export const __issues = [];
function issue(msg) {
  __issues.push(msg);
}

// ------------------------------------------------------------------ enums
export const EntityDamageCause = Object.fromEntries(
  ["anvil", "blockExplosion", "campfire", "charging", "contact", "drowning", "entityAttack", "entityExplosion", "fall",
   "fallingBlock", "fire", "fireTick", "fireworks", "flyIntoWall", "freezing", "lava", "lightning", "maceSmash", "magic",
   "magma", "none", "override", "piston", "projectile", "ramAttack", "selfDestruct", "sonicBoom", "soulCampfire",
   "stalactite", "stalagmite", "starve", "suffocation", "temperature", "thorns", "void", "wither"].map((k) => [k, k]),
);
export const GameMode = { Adventure: "Adventure", Creative: "Creative", Spectator: "Spectator", Survival: "Survival" };
export const CommandPermissionLevel = { Any: 0, GameDirectors: 1, Admin: 2, Host: 3, Owner: 4 };
export const CustomCommandStatus = { Success: 0, Failure: 1 };
export const CustomCommandParamType = { BlockType: "BlockType", Boolean: "Boolean", EntitySelector: "EntitySelector", EntityType: "EntityType",
  Enum: "Enum", Float: "Float", Integer: "Integer", ItemType: "ItemType", Location: "Location", PlayerSelector: "PlayerSelector", String: "String" };
export const InputButton = { Jump: "Jump", Sneak: "Sneak" };
export const ButtonState = { Pressed: "Pressed", Released: "Released" };
export const InputPermissionCategory = { Camera: 1, Movement: 2, LateralMovement: 4, Sneak: 5, Jump: 6, Mount: 7, Dismount: 8 };
export const EquipmentSlot = { Chest: "Chest", Feet: "Feet", Head: "Head", Legs: "Legs", Mainhand: "Mainhand", Offhand: "Offhand" };
export const EntitySwingSource = { Attack: "Attack", Build: "Build", DropItem: "DropItem", Event: "Event", Interact: "Interact",
                                   Mine: "Mine", None: "None", ThrowItem: "ThrowItem", UseItem: "UseItem" };

// ------------------------------------------------------------------ execution privilege
let readOnly = false;      // inside a before-event / custom command callback
let early = true;          // before the world has loaded
export function __setEarly(v) {
  early = v;
}
function mutating(what) {
  if (readOnly) issue(`${what} called in read-only mode (inside a before-event or command callback)`);
  if (early) issue(`${what} called during early execution (before worldLoad)`);
}
function reading(what) {
  if (early) issue(`${what} called during early execution (before worldLoad)`);
}

// ------------------------------------------------------------------ scheduler
let currentTick = 0;
let nextId = 1;
const timers = new Map();
function schedule(fn, delay, interval) {
  const id = nextId++;
  timers.set(id, { fn, due: currentTick + Math.max(1, delay), interval });
  return id;
}

class Signal {
  constructor(name, before = false) {
    this.name = name;
    this.before = before;
    this.handlers = [];
  }
  subscribe(fn, options) {
    if (typeof fn !== "function") issue(`${this.name}.subscribe needs a function`);
    this.handlers.push({ fn, options });
    return fn;
  }
  unsubscribe(fn) {
    this.handlers = this.handlers.filter((h) => h.fn !== fn);
  }
  fire(ev, match) {
    const was = readOnly;
    if (this.before) readOnly = true;
    try {
      for (const h of [...this.handlers]) {
        if (match && !match(h.options)) continue;
        try {
          h.fn(ev);
        } catch (e) {
          issue(`uncaught error in ${this.name} handler: ${e && e.stack ? e.stack : e}`);
        }
      }
    } finally {
      readOnly = was;
    }
    return ev;
  }
}

export const system = {
  get currentTick() {
    return currentTick;
  },
  run: (fn) => schedule(fn, 1),
  runTimeout: (fn, d = 1) => schedule(fn, d),
  runInterval: (fn, i = 1) => schedule(fn, i, Math.max(1, i)),
  clearRun: (id) => timers.delete(id),
  beforeEvents: { startup: new Signal("startup", true), shutdown: new Signal("shutdown", true) },
  afterEvents: { scriptEventReceive: new Signal("scriptEventReceive") },
};

/** Advance the simulation: entity physics, then scheduled script callbacks (like the real tick order). */
export function __tick(n = 1) {
  for (let k = 0; k < n; k++) {
    currentTick++;
    for (const e of [...world.__entities.values()]) e.__step();
    for (const [id, t] of [...timers.entries()]) {
      if (t.due > currentTick || !timers.has(id)) continue;
      if (t.interval) t.due = currentTick + t.interval;
      else timers.delete(id);
      try {
        t.fn();
      } catch (e) {
        issue(`uncaught error in scheduled callback: ${e && e.stack ? e.stack : e}`);
      }
    }
  }
}

// ------------------------------------------------------------------ data helpers
const EFFECTS = new Set(DATA.effects);
const PARTICLES = new Set(DATA.particles);
const SOUNDS = new Set(DATA.sounds);
const FOGS = new Set(DATA.fogs);
const ENTITY_DEFS = DATA.entities; // id -> {families, health, properties, projectile}
const ITEMS = new Set(DATA.items);
const BLOCKS = DATA.blocks ?? {}; // custom block id -> { components: [...] }

function finite(v, what) {
  if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
    issue(`non-finite vector for ${what}: ${JSON.stringify(v)}`);
    return false;
  }
  return true;
}
const stripNs = (id) => String(id).replace(/^minecraft:/, "");

export class MolangVariableMap {
  constructor() {
    this.values = {};
  }
  setFloat(name, v) {
    if (!/^variable\.[a-z_][a-z0-9_]*$/.test(name)) issue(`bad molang variable name ${name}`);
    if (!Number.isFinite(v)) issue(`non-finite molang value for ${name}`);
    this.values[name] = v;
  }
  setVector3(name, v) {
    if (!/^variable\.[a-z_][a-z0-9_]*$/.test(name)) issue(`bad molang variable name ${name}`);
    finite(v, name);
    this.values[name] = v;
  }
  setColorRGB(name, c) {
    this.values[name] = c;
  }
  setColorRGBA(name, c) {
    this.values[name] = c;
  }
}

// ------------------------------------------------------------------ items
export class ItemStack {
  constructor(typeId, amount = 1) {
    if (!String(typeId).includes(":")) typeId = "minecraft:" + typeId;
    if (!ITEMS.has(typeId) && !(typeId in BLOCKS) && !typeId.startsWith("minecraft:")) issue(`unknown item ${typeId}`);
    if (!Number.isInteger(amount) || amount < 1 || amount > 255) issue(`bad item amount ${amount}`);
    this.typeId = typeId;
    this.__amount = amount;
  }
  get amount() {
    return this.__amount;
  }
  set amount(v) {
    if (!Number.isInteger(v) || v < 1 || v > 255) throw new Error(`ItemStack.amount out of range: ${v}`);
    this.__amount = v;
  }
  clone() {
    return new ItemStack(this.typeId, this.__amount);
  }
}

// ------------------------------------------------------------------ blocks
const LIQUIDS = new Set(["minecraft:water", "minecraft:flowing_water", "minecraft:lava", "minecraft:flowing_lava"]);
function checkBlockId(id) {
  if (typeof id !== "string" || !id.includes(":")) issue(`bad block id ${id}`);
  else if (!id.startsWith("minecraft:") && !(id in BLOCKS)) issue(`unknown block ${id}`);
}
export class BlockPermutation {
  constructor(id, states = {}) {
    checkBlockId(id);
    this.type = { id };
    this.__states = states;
  }
  static resolve(id, states) {
    return new BlockPermutation(String(id).includes(":") ? id : "minecraft:" + id, states);
  }
  getAllStates() {
    return { ...this.__states };
  }
  matches(id) {
    return this.type.id === id;
  }
}
const AIR = new BlockPermutation("minecraft:air");
class Block {
  constructor(dimension, x, y, z) {
    this.dimension = dimension;
    this.location = { x, y, z };
    this.x = x;
    this.y = y;
    this.z = z;
  }
  get isValid() {
    return !(world.__unloaded && world.__unloaded(this.location));
  }
  get permutation() {
    return this.dimension.__blocks.get(`${this.x}|${this.y}|${this.z}`) ?? AIR;
  }
  get typeId() {
    return this.permutation.type.id;
  }
  get isAir() {
    return this.typeId === "minecraft:air";
  }
  get isLiquid() {
    return LIQUIDS.has(this.typeId);
  }
  setPermutation(perm) {
    mutating("Block.setPermutation");
    if (!(perm instanceof BlockPermutation)) issue("setPermutation needs a BlockPermutation");
    if (!this.isValid) throw new Error("LocationInUnloadedChunkError");
    this.dimension.__setBlock(this.x, this.y, this.z, perm);
  }
  getItemStack(amount = 1) {
    if (this.isAir || this.isLiquid) return undefined;
    return new ItemStack(this.typeId, amount);
  }
  setType(id) {
    mutating("Block.setType");
    if (!this.isValid) throw new Error("LocationInUnloadedChunkError");
    this.dimension.__setBlock(this.x, this.y, this.z, new BlockPermutation(typeof id === "string" ? id : id.id));
  }
}
const blockComponents = new Map();

class Container {
  constructor(size) {
    this.size = size;
    this.slots = new Array(size).fill(undefined);
  }
  get emptySlotsCount() {
    return this.slots.filter((s) => !s).length;
  }
  getItem(i) {
    return this.slots[i];
  }
  setItem(i, it) {
    mutating("Container.setItem");
    this.slots[i] = it;
  }
  addItem(it) {
    mutating("Container.addItem");
    const i = this.slots.findIndex((s) => !s);
    if (i < 0) return it;
    this.slots[i] = it;
    return undefined;
  }
}

// ------------------------------------------------------------------ entities
class HealthComponent {
  constructor(e, max) {
    this.entity = e;
    this.typeId = "minecraft:health";
    this.currentValue = max;
    this.defaultValue = max;
    this.effectiveMax = max;
    this.effectiveMin = 0;
  }
  setCurrentValue(v) {
    mutating("health.setCurrentValue");
    this.entity.__check("health.setCurrentValue");
    if (!Number.isFinite(v)) issue(`health set to ${v}`);
    this.currentValue = Math.max(0, Math.min(this.effectiveMax, v));
    if (this.currentValue <= 0) this.entity.__die(undefined);
    return true;
  }
}

export class Entity {
  constructor(typeId, dimension, location) {
    const def = ENTITY_DEFS[typeId];
    if (!def) issue(`created unknown entity ${typeId}`);
    this.id = "e" + nextId++;
    this.typeId = typeId;
    this.dimension = dimension;
    this.location = { x: location.x, y: location.y, z: location.z };
    this.__valid = true;
    this.__families = new Set(def ? def.families : []);
    this.__effects = new Map();
    this.__dyn = new Map();
    this.__props = new Map();
    this.__velocity = { x: 0, y: 0, z: 0 };
    this.__rotation = { x: 0, y: 0 };
    this.__hurtLog = [];
    this.__knockbacks = [];
    this.__invulnUntil = 0;
    this.__components = new Set(def && def.components ? def.components : []);
    this.__teleports = 0;
    this.__ignoreImpulse = false;
    this.__ai = undefined;
    this.__drag = 0.91;
    this.nameTag = "";
    this.isSneaking = false;
    if (def && def.health) this.__health = new HealthComponent(this, def.health);
    if (def && def.properties) for (const [k, p] of Object.entries(def.properties)) this.__props.set(k, p.default);
    if (def && def.projectile) this.__projectile = { owner: undefined };
    world.__entities.set(this.id, this);
  }
  get isValid() {
    return this.__valid;
  }
  __check(what) {
    if (!this.__valid) throw new Error(`InvalidActorError: ${what} on removed entity ${this.typeId}`);
  }
  __step() {
    if (!this.__valid) return;
    for (const [k, e] of [...this.__effects]) {
      e.duration--;
      if (e.duration <= 0) this.__effects.delete(k);
    }
    if (this.__ai) this.__ai(this);
    const v = this.__velocity;
    this.location = { x: this.location.x + v.x, y: this.location.y + v.y, z: this.location.z + v.z };
    this.__velocity = { x: v.x * this.__drag, y: v.y * this.__drag, z: v.z * this.__drag };
  }
  __die(source) {
    if (!this.__valid || this.__dead) return;
    this.__dead = true;
    world.afterEvents.entityDie.fire({ deadEntity: this, damageSource: source ?? { cause: "none" } });
    this.__killedBy = source?.damagingEntity;
    if (!(this instanceof Player)) {
      this.__valid = false;
      world.__entities.delete(this.id);
    }
  }
  getComponent(id) {
    this.__check("getComponent");
    const key = String(id).startsWith("minecraft:") ? id : "minecraft:" + id;
    if (key === "minecraft:health") return this.__health;
    if (key === "minecraft:type_family") {
      const fams = this.__families;
      return { getTypeFamilies: () => [...fams], hasTypeFamily: (f) => fams.has(f) };
    }
    if (key === "minecraft:projectile") return this.__projectile;
    if (key === "minecraft:item") return this.__item ? { typeId: key, itemStack: this.__item.clone() } : undefined;
    if (key === "minecraft:inventory") return this.__inv ? { container: this.__inv, inventorySize: this.__inv.size } : undefined;
    if (key === "minecraft:equippable") {
      if (!(this instanceof Player)) return undefined;
      const self = this;
      return {
        getEquipment(slot) {
          if (!(slot in EquipmentSlot)) issue(`bad equipment slot ${slot}`);
          return slot === EquipmentSlot.Mainhand ? self.__inv.getItem(self.selectedSlotIndex) : undefined;
        },
      };
    }
    return this.__components.has(key) ? { typeId: key } : undefined;
  }
  hasComponent(id) {
    this.__check("hasComponent");
    const key = String(id).startsWith("minecraft:") ? id : "minecraft:" + id;
    if (key === "minecraft:health") return !!this.__health;
    if (key === "minecraft:projectile") return !!this.__projectile;
    if (key === "minecraft:type_family") return true;
    return this.__components.has(key);
  }
  addEffect(type, duration, opts = {}) {
    mutating("addEffect");
    this.__check("addEffect");
    const id = stripNs(type);
    if (!EFFECTS.has(id)) issue(`unknown effect ${type}`);
    if (!Number.isInteger(duration) || duration < 1 || duration > 20000000) issue(`bad effect duration ${duration} for ${type}`);
    const amp = opts.amplifier ?? 0;
    if (!Number.isInteger(amp) || amp < 0 || amp > 255) issue(`bad amplifier ${amp}`);
    this.__effects.set(id, { typeId: id, duration, amplifier: amp });
    return this.__effects.get(id);
  }
  getEffect(type) {
    this.__check("getEffect");
    const id = stripNs(type);
    if (!EFFECTS.has(id)) issue(`unknown effect ${type}`);
    return this.__effects.get(id);
  }
  removeEffect(type) {
    mutating("removeEffect");
    this.__check("removeEffect");
    const id = stripNs(type);
    if (!EFFECTS.has(id)) issue(`unknown effect ${type}`);
    return this.__effects.delete(id);
  }
  applyDamage(amount, opts) {
    mutating("applyDamage");
    this.__check("applyDamage");
    if (!Number.isFinite(amount) || amount < 0) issue(`bad damage ${amount}`);
    const cause = opts?.cause ?? "none";
    if (!(cause in EntityDamageCause)) issue(`bad damage cause ${cause}`);
    if (opts?.damagingEntity && !opts.damagingEntity.isValid) issue("applyDamage with an invalid damagingEntity");
    return this.__hurt(amount, { cause, damagingEntity: opts?.damagingEntity, damagingProjectile: opts?.damagingProjectile });
  }
  /** Shared by script damage and simulated vanilla damage. */
  __hurt(amount, source) {
    if (!this.__valid || !this.__health || this.__dead) return false;
    if (this.__immune) return false;
    if (this instanceof Player && (this.__gameMode === GameMode.Creative || this.__gameMode === GameMode.Spectator)) return false;
    if (currentTick < this.__invulnUntil) return false; // vanilla hurt cooldown
    const ev = world.beforeEvents.entityHurt.fire({ hurtEntity: this, damage: amount, cancel: false, damageSource: source });
    if (ev.cancel) return false;
    if (!(ev.damage > 0)) return false;
    this.__invulnUntil = currentTick + 10;
    this.__hurtLog.push({ tick: currentTick, amount: ev.damage, cause: source.cause, by: source.damagingEntity?.id });
    this.__health.currentValue = Math.max(0, this.__health.currentValue - ev.damage);
    world.afterEvents.entityHurt.fire({ hurtEntity: this, damage: ev.damage, damageSource: source });
    if (this.__health.currentValue <= 0) this.__die(source);
    return true;
  }
  applyKnockback(h, vert) {
    mutating("applyKnockback");
    this.__check("applyKnockback");
    if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.z) || !Number.isFinite(vert)) issue(`bad knockback ${JSON.stringify(h)} ${vert}`);
    if (typeof h !== "object") issue("applyKnockback needs a VectorXZ (2.x signature)");
    this.__knockbacks.push({ tick: currentTick, x: h.x, z: h.z, y: vert });
    this.__velocity = { x: this.__velocity.x + h.x * 0.4, y: this.__velocity.y, z: this.__velocity.z + h.z * 0.4 };
  }
  applyImpulse(v) {
    mutating("applyImpulse");
    this.__check("applyImpulse");
    finite(v, "applyImpulse");
    if (this.__ignoreImpulse) return;
    this.__velocity = { x: this.__velocity.x + v.x, y: this.__velocity.y + v.y, z: this.__velocity.z + v.z };
  }
  clearVelocity() {
    mutating("clearVelocity");
    this.__check("clearVelocity");
    this.__velocity = { x: 0, y: 0, z: 0 };
  }
  getVelocity() {
    this.__check("getVelocity");
    return { ...this.__velocity };
  }
  teleport(loc, opts = {}) {
    mutating("teleport");
    this.__check("teleport");
    finite(loc, "teleport");
    if (opts.rotation) {
      if (!Number.isFinite(opts.rotation.x) || !Number.isFinite(opts.rotation.y)) issue("bad teleport rotation");
      else this.__rotation = { x: opts.rotation.x, y: opts.rotation.y };
    }
    if (world.__unloaded && world.__unloaded(loc)) throw new Error("LocationInUnloadedChunkError");
    this.location = { x: loc.x, y: loc.y, z: loc.z };
    if (opts.dimension) this.dimension = opts.dimension;
    if (!opts.keepVelocity) this.__velocity = { x: 0, y: 0, z: 0 };
    this.__teleports++;
  }
  setRotation(r) {
    mutating("setRotation");
    this.__check("setRotation");
    if (!r || !Number.isFinite(r.x) || !Number.isFinite(r.y)) issue(`bad rotation ${JSON.stringify(r)}`);
    this.__rotation = { x: r.x, y: r.y };
  }
  getRotation() {
    this.__check("getRotation");
    return { ...this.__rotation };
  }
  getViewDirection() {
    this.__check("getViewDirection");
    const yaw = (this.__rotation.y * Math.PI) / 180;
    const pitch = (this.__rotation.x * Math.PI) / 180;
    return { x: -Math.sin(yaw) * Math.cos(pitch), y: -Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
  }
  getHeadLocation() {
    this.__check("getHeadLocation");
    return { x: this.location.x, y: this.location.y + (this.__eye ?? 1.62), z: this.location.z };
  }
  getDynamicProperty(k) {
    this.__check("getDynamicProperty");
    return this.__dyn.get(k);
  }
  setDynamicProperty(k, v) {
    mutating("setDynamicProperty");
    this.__check("setDynamicProperty");
    if (v === undefined) this.__dyn.delete(k);
    else this.__dyn.set(k, v);
  }
  getProperty(k) {
    this.__check("getProperty");
    if (!this.__props.has(k)) throw new Error(`property ${k} is not defined on ${this.typeId}`);
    return this.__props.get(k);
  }
  setProperty(k, v) {
    mutating("setProperty");
    this.__check("setProperty");
    const def = ENTITY_DEFS[this.typeId]?.properties?.[k];
    if (!def) {
      issue(`property ${k} is not defined on ${this.typeId}`);
      throw new Error(`property ${k} is not defined on ${this.typeId}`);
    }
    if (def.type === "int" && (!Number.isInteger(v) || v < def.range[0] || v > def.range[1])) issue(`property ${k} out of range / not an int: ${v}`);
    if (def.type === "float" && (typeof v !== "number" || v < def.range[0] || v > def.range[1])) issue(`property ${k} out of range: ${v}`);
    if (def.type === "bool" && typeof v !== "boolean") issue(`property ${k} must be a boolean, got ${v}`);
    this.__props.set(k, v);
    (this.__propLog ??= []).push({ tick: currentTick, k, v });
  }
  triggerEvent(name) {
    mutating("triggerEvent");
    this.__check("triggerEvent");
    const def = ENTITY_DEFS[this.typeId];
    if (!def || !(def.events ?? []).includes(name)) issue(`entity ${this.typeId} has no event ${name}`);
  }
  matches(opts) {
    return matchesQuery(this, opts);
  }
  getEntitiesFromViewDirection(o = {}) {
    this.__check("getEntitiesFromViewDirection");
    const eye = this.getHeadLocation();
    const d = this.getViewDirection();
    const max = Math.trunc(o.maxDistance ?? 64); // int32 to the engine: the fraction is dropped
    const out = [];
    for (const e of this.dimension.__all()) {
      if (e === this) continue;
      const c = { x: e.location.x - eye.x, y: e.location.y + 0.9 - eye.y, z: e.location.z - eye.z };
      const dist = Math.hypot(c.x, c.y, c.z);
      const t = c.x * d.x + c.y * d.y + c.z * d.z;
      if (t <= 0 || dist > max) continue;
      const perp = Math.sqrt(Math.max(0, dist * dist - t * t));
      if (perp < (e.__hitRadius ?? 0.6)) out.push({ entity: e, distance: t });
    }
    return out.sort((a, b) => a.distance - b.distance);
  }
  extinguishFire(useEffects = true) {
    mutating("extinguishFire");
    this.__check("extinguishFire");
    if (typeof useEffects !== "boolean") issue("extinguishFire takes a boolean");
    const was = this.__components.delete("minecraft:onfire");
    return was;
  }
  getBlockFromViewDirection(o = {}) {
    this.__check("getBlockFromViewDirection");
    return this.dimension.getBlockFromRay(this.getHeadLocation(), this.getViewDirection(), o);
  }
  remove() {
    mutating("remove");
    this.__check("remove");
    if (this instanceof Player) throw new Error("players cannot be removed");
    this.__valid = false;
    world.__entities.delete(this.id);
    world.__removed.push(this.typeId);
  }
  kill() {
    mutating("kill");
    this.__hurt(99999, { cause: "override" });
    return true;
  }
}

function matchesQuery(e, o = {}) {
  if (o.type && e.typeId !== o.type) return false;
  if (o.excludeTypes && o.excludeTypes.includes(e.typeId)) return false;
  if (o.families && !o.families.every((f) => e.__families.has(f))) return false;
  if (o.excludeFamilies && o.excludeFamilies.some((f) => e.__families.has(f))) return false;
  return true;
}

class ScreenDisplay {
  constructor() {
    this.actionbar = undefined;
    this.count = 0;
  }
  setActionBar(t) {
    mutating("setActionBar");
    if (typeof t !== "string") issue("action bar text must be a string in this add-on");
    this.actionbar = t;
    this.count++;
  }
}

export class Player extends Entity {
  constructor(name, dimension, location) {
    super("minecraft:player", dimension, location);
    this.name = name;
    this.__inv = new Container(36);
    this.selectedSlotIndex = 0;
    this.isJumping = false;
    this.__gameMode = GameMode.Survival;
    this.__buttons = { Jump: ButtonState.Released, Sneak: ButtonState.Released };
    this.__permissions = new Map();
    this.__fog = [];
    this.__fades = 0;
    this.__commands = [];
    this.__drag = 0;      // players are moved by the test, not by momentum
    this.onScreenDisplay = new ScreenDisplay();
    this.messages = [];
    this.sounds = [];
    this.stopped = [];
    const self = this;
    this.inputInfo = {
      getButtonState(b) {
        if (!(b in InputButton)) issue(`bad input button ${b}`);
        return self.__buttons[b];
      },
    };
    this.inputPermissions = {
      setPermissionCategory(cat, enabled) {
        mutating("setPermissionCategory");
        if (!Object.values(InputPermissionCategory).includes(cat)) issue(`bad permission category ${cat}`);
        self.__permissions.set(cat, !!enabled);
      },
      isPermissionCategoryEnabled(cat) {
        return self.__permissions.get(cat) ?? true;
      },
    };
    this.camera = {
      fade(o) {
        mutating("camera.fade");
        const t = o?.fadeTime;
        if (t && !(t.fadeInTime >= 0 && t.holdTime >= 0 && t.fadeOutTime >= 0)) issue("bad camera fade times");
        self.__fades++;
      },
    };
  }
  getGameMode() {
    return this.__gameMode;
  }
  sendMessage(m) {
    mutating("sendMessage");
    this.messages.push(m);
  }
  playSound(id, o = {}) {
    mutating("Player.playSound");
    this.__check("playSound");
    if (!SOUNDS.has(id)) issue(`unknown sound ${id}`);
    if (o.volume !== undefined && !(o.volume >= 0)) issue(`bad volume ${o.volume}`);
    if (o.pitch !== undefined && !(o.pitch > 0)) issue(`bad pitch ${o.pitch}`);
    this.sounds.push({ tick: currentTick, id });
  }
  runCommand(cmd) {
    mutating("runCommand");
    this.__check("runCommand");
    this.__commands.push(cmd);
    let m;
    if ((m = /^fog @s push (\S+) (\S+)$/.exec(cmd))) {
      if (!FOGS.has(m[1])) issue(`unknown fog ${m[1]}`);
      this.__fog.push(m[2]);
      return { successCount: 1 };
    }
    if ((m = /^fog @s remove (\S+)$/.exec(cmd))) {
      const i = this.__fog.lastIndexOf(m[1]);
      if (i < 0) throw new Error("CommandError: no fog setting with that id"); // like the real command
      this.__fog.splice(i, 1);
      return { successCount: 1 };
    }
    if ((m = /^stopsound @s (\S+)$/.exec(cmd))) {
      if (!SOUNDS.has(m[1])) issue(`stopsound for unknown sound ${m[1]}`);
      this.stopped.push(m[1]);
      return { successCount: 1 };
    }
    issue(`unexpected command: ${cmd}`);
    return { successCount: 0 };
  }
  /** Test helper: make the player face a point. */
  __lookAt(p) {
    const eye = this.getHeadLocation();
    const d = { x: p.x - eye.x, y: p.y - eye.y, z: p.z - eye.z };
    const h = Math.hypot(d.x, d.z);
    this.__rotation = { x: (Math.atan2(-d.y, h) * 180) / Math.PI, y: (Math.atan2(-d.x, d.z) * 180) / Math.PI };
  }
}

// ------------------------------------------------------------------ dimension / world
class Dimension {
  constructor(id) {
    this.id = id;
    this.particles = [];
    this.soundLog = [];
    this.__walls = []; // {axis:'z', at: number} planes that stop rays
    this.__blocks = new Map(); // "x|y|z" -> BlockPermutation (everything else is air)
    this.__blockLog = [];
  }
  __setBlock(x, y, z, perm) {
    const key = `${x}|${y}|${z}`;
    const p = typeof perm === "string" ? new BlockPermutation(perm) : perm;
    if (p.type.id === "minecraft:air") this.__blocks.delete(key);
    else this.__blocks.set(key, p);
    this.__blockLog.push({ tick: currentTick, key, id: p.type.id });
  }
  __blockId(x, y, z) {
    return (this.__blocks.get(`${x}|${y}|${z}`) ?? AIR).type.id;
  }
  getBlock(loc) {
    reading("getBlock");
    finite(loc, "getBlock");
    if (world.__unloaded && world.__unloaded(loc)) return undefined;
    return new Block(this, Math.floor(loc.x), Math.floor(loc.y), Math.floor(loc.z));
  }
  __all() {
    return [...world.__entities.values()].filter((e) => e.__valid && e.dimension === this);
  }
  getEntities(o = {}) {
    reading("getEntities");
    let list = this.__all().filter((e) => matchesQuery(e, o));
    if (o.location && o.maxDistance !== undefined) {
      finite(o.location, "getEntities");
      list = list.filter((e) => Math.hypot(e.location.x - o.location.x, e.location.y - o.location.y, e.location.z - o.location.z) <= o.maxDistance);
    }
    if (o.closest !== undefined) {
      if (!o.location) issue("getEntities: closest without location");
      const c = o.location ?? { x: 0, y: 0, z: 0 };
      list.sort((a, b) => Math.hypot(a.location.x - c.x, a.location.y - c.y, a.location.z - c.z) - Math.hypot(b.location.x - c.x, b.location.y - c.y, b.location.z - c.z));
      list = list.slice(0, o.closest);
    }
    return list;
  }
  getPlayers(o = {}) {
    return this.getEntities(o).filter((e) => e instanceof Player);
  }
  spawnEntity(id, loc, opts = {}) {
    mutating("spawnEntity");
    finite(loc, "spawnEntity");
    if (!ENTITY_DEFS[id]) throw new Error(`unknown entity type ${id}`);
    if (world.__unloaded && world.__unloaded(loc)) throw new Error("LocationInUnloadedChunkError");
    const e = new Entity(id, this, loc);
    if (opts.initialRotation !== undefined) {
      if (!Number.isFinite(opts.initialRotation)) issue("bad initialRotation");
      e.__rotation = { x: 0, y: opts.initialRotation };
    }
    world.__spawned.push(id);
    world.afterEvents.entitySpawn.fire({ entity: e, cause: "Spawned" });
    return e;
  }
  spawnItem(item, loc) {
    mutating("spawnItem");
    finite(loc, "spawnItem");
    if (!(item instanceof ItemStack)) issue("spawnItem needs an ItemStack");
    if (world.__unloaded && world.__unloaded(loc)) throw new Error("LocationInUnloadedChunkError");
    const e = new Entity("minecraft:item", this, loc);
    e.__item = item;
    world.afterEvents.entitySpawn.fire({ entity: e, cause: "Spawned" });
    return e;
  }
  spawnParticle(id, loc, vars) {
    mutating("spawnParticle");
    if (!PARTICLES.has(id)) issue(`unknown particle ${id}`);
    finite(loc, "particle");
    if (vars !== undefined && !(vars instanceof MolangVariableMap)) issue("spawnParticle: variables must be a MolangVariableMap");
    if (world.__unloaded && world.__unloaded(loc)) throw new Error("LocationInUnloadedChunkError");
    this.particles.push({ tick: currentTick, id, loc, vars: vars?.values });
  }
  playSound(id, loc, o = {}) {
    mutating("Dimension.playSound");
    if (!SOUNDS.has(id)) issue(`unknown sound ${id}`);
    finite(loc, "sound");
    if (o.volume !== undefined && !(o.volume >= 0)) issue(`bad volume ${o.volume}`);
    if (o.pitch !== undefined && !(o.pitch > 0)) issue(`bad pitch ${o.pitch}`);
    this.soundLog.push({ tick: currentTick, id, loc, pitch: o.pitch ?? 1 });
  }
  getBlockFromRay(origin, dir, o = {}) {
    reading("getBlockFromRay");
    finite(origin, "ray origin");
    finite(dir, "ray direction");
    const max = Math.trunc(o.maxDistance ?? 64); // int32 to the engine: the fraction is dropped
    let best;
    for (const w of this.__walls) {
      const d = dir[w.axis];
      if (Math.abs(d) < 1e-6) continue;
      const t = (w.at - origin[w.axis]) / d;
      if (t > 0 && t <= max && (!best || t < best.t)) best = { t, w };
    }
    if (!best) return undefined;
    const p = { x: origin.x + dir.x * best.t, y: origin.y + dir.y * best.t, z: origin.z + dir.z * best.t };
    const b = { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) };
    return { block: { location: b }, face: "North", faceLocation: { x: p.x - b.x, y: p.y - b.y, z: p.z - b.z } };
  }
}

const afterNames = ["worldLoad", "itemUse", "entityHitEntity", "entityDie", "entityHurt", "playerSpawn", "playerButtonInput",
  "playerSwingStart", "projectileHitEntity", "playerBreakBlock", "blockExplode", "entitySpawn", "playerPlaceBlock"];
const beforeNames = ["entityHurt", "playerLeave", "explosion"];

export const world = {
  __entities: new Map(),
  __dyn: new Map(),
  __dims: {},
  __spawned: [],
  __removed: [],
  __unloaded: undefined,
  gameRules: { pvp: true },
  afterEvents: Object.fromEntries(afterNames.map((n) => [n, new Signal(n)])),
  beforeEvents: Object.fromEntries(beforeNames.map((n) => [n, new Signal(n, true)])),
  getDimension(id) {
    reading("getDimension");
    const key = stripNs(id);
    if (!["overworld", "nether", "the_end"].includes(key)) throw new Error(`unknown dimension ${id}`);
    if (!this.__dims[key]) this.__dims[key] = new Dimension("minecraft:" + key);
    return this.__dims[key];
  },
  getAllPlayers() {
    reading("getAllPlayers");
    return [...this.__entities.values()].filter((e) => e instanceof Player && e.__valid);
  },
  getPlayers() {
    return this.getAllPlayers();
  },
  getEntity(id) {
    const e = this.__entities.get(id);
    return e && e.__valid ? e : undefined;
  },
  sendMessage() {},
  __dyn: new Map(),
  getDynamicProperty(k) {
    reading("world.getDynamicProperty");
    return this.__dyn.get(k);
  },
  setDynamicProperty(k, v) {
    mutating("world.setDynamicProperty");
    if (v !== undefined && !["string", "number", "boolean"].includes(typeof v)) issue(`bad world dynamic property value for ${k}`);
    if (typeof v === "string" && v.length > 32767) throw new Error("dynamic property string too long");
    if (v === undefined) this.__dyn.delete(k);
    else this.__dyn.set(k, v);
  },
};

// ------------------------------------------------------------------ test drivers
export const __test = {
  /** Finish script load: run the startup event (custom command registration) and load the world. */
  boot() {
    const commands = [];
    system.beforeEvents.startup.fire({
      customCommandRegistry: {
        registerCommand(def, cb) {
          if (!/^[a-z0-9_]+:[a-z0-9_]+$/.test(def.name)) issue(`custom command name must be namespaced: ${def.name}`);
          if (typeof def.description !== "string" || !(def.permissionLevel in Object.fromEntries(Object.values(CommandPermissionLevel).map((v) => [v, 1])))) issue(`bad custom command definition ${def.name}`);
          for (const prm of [...(def.mandatoryParameters ?? []), ...(def.optionalParameters ?? [])]) {
            if (typeof prm.name !== "string" || !(prm.type in CustomCommandParamType)) issue(`bad parameter on custom command ${def.name}`);
          }
          if (commands.some((c) => c.def.name === def.name)) issue(`custom command ${def.name} registered twice`);
          commands.push({ def, cb });
        },
        registerEnum() {},
      },
      itemComponentRegistry: { registerCustomComponent() {} },
      blockComponentRegistry: {
        registerCustomComponent(name, comp) {
          if (!/^[a-z0-9_]+:[a-z0-9_]+$/.test(name)) issue(`block custom component name must be namespaced: ${name}`);
          if (blockComponents.has(name)) issue(`block custom component ${name} registered twice`);
          blockComponents.set(name, comp);
        },
      },
    });
    early = false;
    // like the game: a block that names a custom component nobody registered fails to load
    for (const [id, def] of Object.entries(BLOCKS)) {
      for (const c of def.components) if (!c.startsWith("minecraft:") && !blockComponents.has(c)) issue(`block ${id}: custom component ${c} is not registered`);
    }
    for (const name of blockComponents.keys()) {
      if (!Object.values(BLOCKS).some((d) => d.components.includes(name))) issue(`custom component ${name} is used by no block`);
    }
    world.afterEvents.worldLoad.fire({});
    return commands;
  },
  /** A player mines a block: it turns to air, its drops appear, the after-event fires. */
  breakBlock(player, loc, drops = [], itemsFirst = true) {
    const dim = player.dimension;
    const block = dim.getBlock(loc);
    const before = block.permutation;
    dim.__setBlock(block.x, block.y, block.z, AIR);
    const spawn = () => drops.map((d) => {
      const e = new Entity("minecraft:item", dim, { x: block.x + 0.5 + (d.dx ?? 0), y: block.y + 0.4, z: block.z + 0.5 + (d.dz ?? 0) });
      e.__item = new ItemStack(d.typeId, d.amount ?? 1);
      world.afterEvents.entitySpawn.fire({ entity: e, cause: "Spawned" });
      return e;
    });
    let items = [];
    if (itemsFirst) items = spawn();
    world.afterEvents.playerBreakBlock.fire({ block, dimension: dim, player, brokenBlockPermutation: before });
    if (!itemsFirst) items = spawn();
    return items;
  },
  /** A player puts a block down (the item leaves their hand elsewhere; the test accounts for it). */
  placeBlock(player, loc, typeId) {
    const dim = player.dimension;
    const block = dim.getBlock(loc);
    dim.__setBlock(block.x, block.y, block.z, typeId);
    world.afterEvents.playerPlaceBlock.fire({ block, dimension: dim, player });
    return block;
  },
  /** An explosion destroys blocks; each may leave a drop. */
  explodeBlocks(dim, locs, dropFor = () => undefined, source = undefined) {
    const items = [];
    for (const loc of locs) {
      const block = dim.getBlock(loc);
      const before = block.permutation;
      dim.__setBlock(block.x, block.y, block.z, AIR);
      world.afterEvents.blockExplode.fire({ block, dimension: dim, source, explodedBlockPermutation: before });
      const d = dropFor(before.type.id);
      if (d) {
        const e = new Entity("minecraft:item", dim, { x: block.x + 0.5, y: block.y + 0.5, z: block.z + 0.5 });
        e.__item = new ItemStack(d.typeId, d.amount ?? 1);
        world.afterEvents.entitySpawn.fire({ entity: e, cause: "Spawned" });
        items.push(e);
      }
    }
    return items;
  },
  /** The game ticks a block that has minecraft:tick: its custom components' onTick run. */
  blockTick(dim, loc) {
    const block = dim.getBlock(loc);
    const def = BLOCKS[block.typeId];
    if (!def) return false;
    for (const c of def.components) blockComponents.get(c)?.onTick?.({ block, dimension: dim }, { params: {} });
    return true;
  },
  /** Run a registered custom command as a player (callbacks run in read-only mode). */
  runCommand(commands, name, player, ...args) {
    const c = commands.find((x) => x.def.name === name);
    if (!c) throw new Error(`command ${name} is not registered`);
    const was = readOnly;
    readOnly = true;
    try {
      const max = (c.def.mandatoryParameters ?? []).length + (c.def.optionalParameters ?? []).length;
      if (args.length > max) throw new Error(`command ${name} takes at most ${max} argument(s)`);
      return c.cb({ sourceEntity: player, sourceType: "Entity" }, ...args);
    } finally {
      readOnly = was;
    }
  },
  join(name, dim, loc) {
    const p = new Player(name, dim, loc);
    world.afterEvents.playerSpawn.fire({ player: p, initialSpawn: true });
    return p;
  },
  leave(p) {
    world.beforeEvents.playerLeave.fire({ player: p });
    p.__valid = false;
    world.__entities.delete(p.id);
  },
  respawn(p) {
    p.__dead = false;
    p.__health.currentValue = p.__health.effectiveMax;
    world.afterEvents.playerSpawn.fire({ player: p, initialSpawn: false });
  },
  /** The player presses "use" with whatever is in the selected slot. */
  use(p) {
    const item = p.__inv.getItem(p.selectedSlotIndex);
    if (!item) return;
    world.afterEvents.itemUse.fire({ itemStack: item, source: p });
  },
  button(p, button, state) {
    p.__buttons[button] = state;
    if (button === InputButton.Sneak) p.isSneaking = state === ButtonState.Pressed;
    if (button === InputButton.Jump) p.isJumping = state === ButtonState.Pressed;
    world.afterEvents.playerButtonInput.fire({ player: p, button, newButtonState: state });
  },
  /** A vanilla melee hit: swing, damage, then the hit event. */
  melee(attacker, victim, damage) {
    if (attacker instanceof Player) {
      world.afterEvents.playerSwingStart.fire({ player: attacker, swingSource: EntitySwingSource.Attack },
        (opt) => !opt || !opt.swingSource || opt.swingSource === EntitySwingSource.Attack);
    }
    const ok = victim.__hurt(damage, { cause: "entityAttack", damagingEntity: attacker });
    world.afterEvents.entityHitEntity.fire({ damagingEntity: attacker, hitEntity: victim });
    return ok;
  },
  swingAir(p) {
    world.afterEvents.playerSwingStart.fire({ player: p, swingSource: EntitySwingSource.Attack },
      (opt) => !opt || !opt.swingSource || opt.swingSource === EntitySwingSource.Attack);
  },
  /** A projectile strikes its victim. */
  projectileHit(projectile, shooter, victim, damage) {
    return victim.__hurt(damage, { cause: "projectile", damagingEntity: shooter, damagingProjectile: projectile });
  },
  explode(source) {
    const ev = world.beforeEvents.explosion.fire({ source, dimension: source.dimension, cancel: false });
    return !ev.cancel;
  },
  scriptEvent(id, message, sourceEntity) {
    system.afterEvents.scriptEventReceive.fire({ id, message, sourceEntity, sourceType: "Entity" },
      (opt) => !opt || !opt.namespaces || opt.namespaces.includes(id.split(":")[0]));
  },
  setTick(t) {
    currentTick = t;
  },
  isReadOnly: () => readOnly,
};

export { Dimension, Container, Block };
