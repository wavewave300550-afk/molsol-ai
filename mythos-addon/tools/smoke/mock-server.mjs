// Strict, minimal emulation of the @minecraft/server API surface used by Mythos Companions.
// Identifiers (entities, properties, events, particles and their Molang variables, sounds,
// text keys, effects, camera presets, items) are checked against the built packs, so a
// wrong id or a missing translation fails the smoke test instead of failing in game.
// Like the real API, touching a removed entity throws.

const DATA = globalThis.__MYTHOS_DATA;
export const __issues = [];
function issue(msg) {
  if (!__issues.includes(msg)) __issues.push(msg);
}
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const vecOk = (v) => v && finite(v.x) && finite(v.y) && finite(v.z);

// ------------------------------------------------------------------ enums
export const EntityDamageCause = Object.fromEntries(
  ["anvil", "blockExplosion", "contact", "drowning", "entityAttack", "entityExplosion", "fall", "fire", "fireTick",
   "lightning", "magic", "none", "override", "projectile", "suffocation", "void"].map((k) => [k, k]),
);
export const CommandPermissionLevel = { Any: 0, GameDirectors: 1, Admin: 2, Host: 3, Owner: 4 };
export const CustomCommandParamType = { Boolean: "Boolean", Integer: "Integer", Float: "Float", String: "String" };
export const CustomCommandStatus = { Success: 0, Failure: 1 };
export const CameraShakeType = { Positional: "positional", Rotational: "rotational" };
export const EasingType = Object.fromEntries(
  ["InBack", "InBounce", "InCirc", "InCubic", "InElastic", "InExpo", "InOutBack", "InOutBounce", "InOutCirc",
   "InOutCubic", "InOutElastic", "InOutExpo", "InOutQuad", "InOutQuart", "InOutQuint", "InOutSine", "InQuad",
   "InQuart", "InQuint", "InSine", "Linear", "OutBack", "OutBounce", "OutCirc", "OutCubic", "OutElastic", "OutExpo",
   "OutQuad", "OutQuart", "OutQuint", "OutSine", "Spring"].map((k) => [k, k]),
);
export const ButtonState = { Pressed: "Pressed", Released: "Released" };
export const InputButton = { Jump: "Jump", Sneak: "Sneak" };
export const EquipmentSlot = { Mainhand: "Mainhand", Offhand: "Offhand" };
export const EntityComponentTypes = {
  Equippable: "minecraft:equippable",
  Inventory: "minecraft:inventory",
  Rideable: "minecraft:rideable",
  Riding: "minecraft:riding",
};
const EFFECTS = new Set(["slow_falling", "resistance", "regeneration", "strength", "speed", "absorption"]);

// ------------------------------------------------------------------ scheduler
let tick = 0;
let nextTimer = 1;
const timers = new Map();
function schedule(fn, delay, interval) {
  if (typeof fn !== "function") issue("system.run*: callback is not a function");
  if (!finite(delay) || delay < 0) issue(`system.run*: bad delay ${delay}`);
  const id = nextTimer++;
  timers.set(id, { fn, due: tick + Math.max(0, Math.floor(delay)), interval });
  return id;
}

class Signal {
  constructor(name, filter) {
    this.name = name;
    this.handlers = [];
    this.filter = filter;
  }
  subscribe(fn, options) {
    this.handlers.push({ fn, options });
    return fn;
  }
  unsubscribe(fn) {
    this.handlers = this.handlers.filter((h) => h.fn !== fn);
  }
  fire(ev) {
    for (const h of this.handlers) {
      if (this.filter && !this.filter(ev, h.options)) continue;
      h.fn(ev);
    }
    return ev;
  }
}

const startupSignal = new Signal("startup");
export const system = {
  get currentTick() {
    return tick;
  },
  run: (fn) => schedule(fn, 0),
  runTimeout: (fn, d = 1) => schedule(fn, d),
  runInterval: (fn, i = 1) => schedule(fn, i, Math.max(1, i)),
  clearRun: (id) => timers.delete(id),
  beforeEvents: { startup: startupSignal },
  afterEvents: {},
};

// ------------------------------------------------------------------ text
function checkText(where, msg) {
  if (typeof msg === "string") return;
  if (Array.isArray(msg)) return msg.forEach((m) => checkText(where, m));
  if (!msg || typeof msg !== "object") return issue(`${where}: invalid RawMessage ${JSON.stringify(msg)}`);
  if (msg.translate !== undefined) {
    const v = DATA.lang[msg.translate];
    if (v === undefined) issue(`${where}: missing text key ${msg.translate}`);
    const want = v ? (v.match(/%s/g) || []).length : 0;
    const w = msg.with;
    const got = !w ? 0 : Array.isArray(w) ? w.length : (w.rawtext || []).length;
    if (v !== undefined && want !== got) issue(`${where}: ${msg.translate} wants ${want} args, got ${got}`);
    if (w && !Array.isArray(w)) checkText(where, w);
  }
  if (msg.rawtext) checkText(where, msg.rawtext);
}
export const __checkText = checkText;

export function __flatten(msg) {
  if (msg === undefined) return "";
  if (typeof msg === "string") return msg;
  if (Array.isArray(msg)) return msg.map(__flatten).join("");
  if (msg.text !== undefined) return msg.text;
  if (msg.translate !== undefined) {
    let v = DATA.lang[msg.translate] ?? msg.translate;
    const args = !msg.with ? [] : Array.isArray(msg.with) ? msg.with : msg.with.rawtext;
    for (const a of args) v = v.replace("%s", __flatten(a));
    return v;
  }
  if (msg.rawtext) return msg.rawtext.map(__flatten).join("");
  return "";
}

/** Every translation key used in a RawMessage tree. */
export function __keys(msg, out = new Set()) {
  if (!msg || typeof msg !== "object") return out;
  if (Array.isArray(msg)) {
    for (const m of msg) __keys(m, out);
    return out;
  }
  if (msg.translate) out.add(msg.translate);
  if (msg.with && !Array.isArray(msg.with)) __keys(msg.with, out);
  if (msg.rawtext) __keys(msg.rawtext, out);
  return out;
}

// ------------------------------------------------------------------ items
export class ItemStack {
  constructor(typeId, amount = 1) {
    if (!DATA.items.includes(typeId) && !/^minecraft:[a-z_]+$/.test(typeId)) issue(`ItemStack: unknown item ${typeId}`);
    if (!(amount >= 1 && amount <= 64 && Number.isInteger(amount))) issue(`ItemStack ${typeId}: bad amount ${amount}`);
    this.typeId = typeId;
    this.amount = amount;
  }
}

export class MolangVariableMap {
  constructor() {
    this.vars = {};
  }
  setFloat(name, value) {
    if (!/^variable\.[a-z_0-9]+$/.test(name)) issue(`MolangVariableMap: bad name ${name}`);
    if (!finite(value)) issue(`MolangVariableMap: ${name} is not finite`);
    this.vars[name] = value;
  }
}

// ------------------------------------------------------------------ blocks
export const GROUND = 64;
class Block {
  constructor(dim, loc) {
    this.dimension = dim;
    this.location = { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) };
    const y = this.location.y;
    this.isAir = y >= GROUND && !(dim.ceiling !== undefined && y === dim.ceiling);
    this.isLiquid = false;
  }
}

// ------------------------------------------------------------------ entities
let nextEntity = 1;
export const __entities = new Map();
export const __log = { particles: {}, sounds: {}, spawned: {} };
const count = (o, k) => (o[k] = (o[k] ?? 0) + 1);

export class Entity {
  constructor(dim, typeId, loc, rotY = 0) {
    this.id = String(nextEntity++);
    this.typeId = typeId;
    this.dimension = dim;
    this._loc = { ...loc };
    this.rot = { x: 0, y: rotY };
    this.vel = { x: 0, y: 0, z: 0 };
    this.props = {};
    this.dyn = {};
    this.groups = new Set();
    this.alive = true;
    this.health = 20;
    this.damage = [];
    this.fire = 0;
    this.riders = [];
    this.ridingOn = undefined;
    const def = DATA.entities[typeId];
    this.families = def ? def.families : [];
    if (def) for (const [k, p] of Object.entries(def.properties)) this.props[k] = p.default;
    __entities.set(this.id, this);
  }
  ensure(what) {
    if (!this.alive) throw new Error(`InvalidEntityError: ${this.typeId}.${what} on a removed entity`);
  }
  get isValid() {
    return this.alive;
  }
  get location() {
    this.ensure("location");
    return { ...this._loc };
  }
  set location(v) {
    this._loc = { ...v };
  }
  get isOnGround() {
    this.ensure("isOnGround");
    return this._loc.y <= GROUND + 0.01;
  }
  getRotation() {
    this.ensure("getRotation");
    return { ...this.rot };
  }
  setRotation(r) {
    this.ensure("setRotation");
    if (!finite(r.x) || !finite(r.y)) issue(`${this.typeId}.setRotation: not finite`);
    this.rot = { x: r.x, y: r.y };
  }
  teleport(loc, opts) {
    this.ensure("teleport");
    if (!vecOk(loc)) issue(`${this.typeId}.teleport: bad location ${JSON.stringify(loc)}`);
    const r = this.dimension.heightRange;
    if (loc.y < r.min || loc.y >= r.max) issue(`${this.typeId}.teleport: outside the world (y=${loc.y})`);
    this._loc = { ...loc };
    if (opts?.rotation) this.setRotation(opts.rotation);
  }
  applyImpulse(v) {
    this.ensure("applyImpulse");
    if (!vecOk(v)) return issue(`${this.typeId}.applyImpulse: bad vector`);
    this.vel = { x: this.vel.x + v.x, y: this.vel.y + v.y, z: this.vel.z + v.z };
  }
  clearVelocity() {
    this.ensure("clearVelocity");
    this.vel = { x: 0, y: 0, z: 0 };
  }
  applyKnockback(h, vertical) {
    this.ensure("applyKnockback");
    if (!h || !finite(h.x) || !finite(h.z) || !finite(vertical)) issue(`${this.typeId}.applyKnockback: not finite`);
    this.vel = { x: this.vel.x + h.x, y: this.vel.y + vertical, z: this.vel.z + h.z };
  }
  applyDamage(amount, opts) {
    this.ensure("applyDamage");
    if (!finite(amount) || amount < 0) issue(`applyDamage: bad amount ${amount}`);
    if (opts?.cause && !(opts.cause in EntityDamageCause)) issue(`applyDamage: bad cause ${opts.cause}`);
    if (this.typeId.startsWith("mythos:")) return false;
    this.damage.push({ amount, cause: opts?.cause, by: opts?.damagingEntity?.id });
    this.health -= amount;
    if (this.health <= 0) this.remove();
    return true;
  }
  setOnFire(seconds, useEffects) {
    this.ensure("setOnFire");
    if (!finite(seconds) || seconds < 0) issue("setOnFire: bad seconds");
    if (useEffects !== undefined && typeof useEffects !== "boolean") issue("setOnFire: useEffects must be boolean");
    this.fire = seconds;
    return true;
  }
  setProperty(name, value) {
    this.ensure("setProperty");
    const def = DATA.entities[this.typeId]?.properties?.[name];
    if (!def) return issue(`${this.typeId}.setProperty: unknown property ${name}`);
    if (def.type === "int" && !Number.isInteger(value)) issue(`${this.typeId}.${name}: int expected, got ${value}`);
    if (!finite(value)) issue(`${this.typeId}.${name}: not finite`);
    if (value < def.range[0] || value > def.range[1]) issue(`${this.typeId}.${name}=${value} out of ${def.range}`);
    this.props[name] = value;
  }
  getProperty(name) {
    this.ensure("getProperty");
    return this.props[name];
  }
  setDynamicProperty(k, v) {
    this.ensure("setDynamicProperty");
    if (typeof v === "string" && v.length > 32767) issue(`dynamic property ${k} too long`);
    this.dyn[k] = v;
  }
  getDynamicProperty(k) {
    this.ensure("getDynamicProperty");
    return this.dyn[k];
  }
  get rideable() {
    const d = DATA.entities[this.typeId];
    return !!d && (d.rideableBase || d.rideableGroups.some((g) => this.groups.has(g)));
  }
  triggerEvent(name) {
    this.ensure("triggerEvent");
    const ev = DATA.entities[this.typeId]?.events?.[name];
    if (!ev) return issue(`${this.typeId}: undefined event ${name}`);
    for (const g of ev.remove?.component_groups ?? []) this.groups.delete(g);
    for (const g of ev.add?.component_groups ?? []) this.groups.add(g);
    // losing minecraft:rideable throws the riders off
    if (!this.rideable) this.ejectAll();
  }
  ejectAll() {
    for (const r of this.riders) if (r.ridingOn === this) r.ridingOn = undefined;
    this.riders = [];
  }
  getComponent(id) {
    this.ensure("getComponent");
    if (id === EntityComponentTypes.Rideable) {
      if (!this.rideable) return undefined;
      const self = this;
      return {
        getRiders: () => self.riders.filter((r) => r.alive),
        addRider(r) {
          self.ensure("addRider");
          if (self.riders.length >= (DATA.entities[self.typeId].seats ?? 1)) return false;
          if (r.ridingOn) return false;
          self.riders.push(r);
          r.ridingOn = self;
          return true;
        },
        ejectRider(r) {
          self.riders = self.riders.filter((x) => x !== r);
          if (r.ridingOn === self) r.ridingOn = undefined;
        },
        ejectRiders: () => self.ejectAll(),
      };
    }
    return undefined;
  }
  remove() {
    if (!this.alive) throw new Error(`InvalidEntityError: ${this.typeId}.remove on a removed entity`);
    this.alive = false;
    this.ejectAll();
    if (this.ridingOn) {
      this.ridingOn.riders = this.ridingOn.riders.filter((x) => x !== this);
      this.ridingOn = undefined;
    }
    __entities.delete(this.id);
  }
}

// ------------------------------------------------------------------ players
class Camera {
  constructor(p) {
    this.p = p;
    this.active = false;
    this.shots = 0;
    this.shakes = 0;
  }
  setCamera(preset, opts) {
    this.p.ensure("camera.setCamera");
    if (preset !== "minecraft:free") issue(`setCamera: unexpected preset ${preset}`);
    if (opts) {
      if (opts.location && !vecOk(opts.location)) issue("setCamera: bad location");
      if (opts.facingLocation && !vecOk(opts.facingLocation)) issue("setCamera: bad facingLocation");
      const e = opts.easeOptions;
      if (e && (!(e.easeType in EasingType) || !(e.easeTime > 0))) issue(`setCamera: bad ease ${JSON.stringify(e)}`);
    }
    this.active = true;
    this.shots++;
  }
  clear() {
    this.p.ensure("camera.clear");
    this.active = false;
  }
  addShake(o) {
    this.p.ensure("camera.addShake");
    if (!(o.intensity > 0 && o.intensity <= 4) || !(o.duration > 0)) issue(`addShake: bad ${JSON.stringify(o)}`);
    if (o.type && !Object.values(CameraShakeType).includes(o.type)) issue(`addShake: bad type ${o.type}`);
    this.shakes++;
  }
}

class Container {
  constructor(size) {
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
}

export class Player extends Entity {
  constructor(dim, name, loc) {
    super(dim, "minecraft:player", loc);
    this.name = name;
    this.families = ["player"];
    this.camera = new Camera(this);
    this.inventory = new Container(36);
    this.selectedSlotIndex = 0;
    this.isSneaking = false;
    this.messages = [];
    this.actionbar = [];
    this.titles = [];
    this.sounds = [];
    this.effects = [];
    this.input = { move: { x: 0, y: 0 }, jump: false };
    this.look = { x: 0, y: 0, z: 1 };
    const self = this;
    this.inputInfo = {
      getMovementVector: () => ({ ...self.input.move }),
      getButtonState: (b) => (b === "Jump" && self.input.jump ? "Pressed" : "Released"),
    };
    this.onScreenDisplay = {
      setActionBar(m) {
        self.ensure("setActionBar");
        checkText("actionbar", m);
        self.actionbar.push(m);
      },
      setTitle(m, o) {
        self.ensure("setTitle");
        checkText("title", m);
        if (o?.subtitle) checkText("subtitle", o.subtitle);
        for (const k of ["fadeInDuration", "stayDuration", "fadeOutDuration"]) {
          if (o && !Number.isInteger(o[k])) issue(`setTitle: ${k} must be an integer`);
        }
        self.titles.push(m);
      },
    };
  }
  applyImpulse() {
    issue("applyImpulse is not supported on players");
  }
  clearVelocity() {
    issue("clearVelocity is not supported on players");
  }
  getHeadLocation() {
    this.ensure("getHeadLocation");
    return { x: this._loc.x, y: this._loc.y + 1.62, z: this._loc.z };
  }
  getViewDirection() {
    this.ensure("getViewDirection");
    return { ...this.look };
  }
  getComponent(id) {
    this.ensure("getComponent");
    if (id === "minecraft:inventory") return { container: this.inventory };
    if (id === EntityComponentTypes.Equippable) {
      return { getEquipment: (slot) => (slot === "Mainhand" ? this.inventory.getItem(this.selectedSlotIndex) : undefined) };
    }
    if (id === EntityComponentTypes.Riding) return this.ridingOn?.alive ? { entityRidingOn: this.ridingOn } : undefined;
    return undefined;
  }
  addEffect(type, duration, opts) {
    this.ensure("addEffect");
    const id = String(type).replace(/^minecraft:/, "");
    if (!EFFECTS.has(id)) issue(`addEffect: unknown effect ${type}`);
    if (!Number.isInteger(duration) || duration <= 0 || duration > 20000000) issue(`addEffect ${type}: bad duration ${duration}`);
    if (opts?.amplifier !== undefined && !(Number.isInteger(opts.amplifier) && opts.amplifier >= 0 && opts.amplifier <= 255)) {
      issue(`addEffect ${type}: bad amplifier ${opts.amplifier}`);
    }
    this.effects.push({ id, duration, amp: opts?.amplifier ?? 0, at: tick });
  }
  playSound(id, opts) {
    this.ensure("playSound");
    if (!DATA.sounds.includes(id)) issue(`player.playSound: unknown sound ${id}`);
    if (opts?.pitch !== undefined && !(finite(opts.pitch) && opts.pitch > 0)) issue(`playSound ${id}: bad pitch`);
    if (opts?.volume !== undefined && !(finite(opts.volume) && opts.volume > 0)) issue(`playSound ${id}: bad volume`);
    this.sounds.push(id);
  }
  sendMessage(m) {
    this.ensure("sendMessage");
    checkText("message", m);
    this.messages.push(m);
  }
}

// ------------------------------------------------------------------ dimensions
class Dimension {
  constructor(id) {
    this.id = id;
    this.heightRange = { min: -64, max: 320 };
    this.ceiling = undefined;
  }
  getBlock(loc) {
    if (!vecOk(loc)) issue("getBlock: bad location");
    return new Block(this, loc);
  }
  getBlockFromRay(start, dir, opts) {
    if (!vecOk(start) || !vecOk(dir)) issue("getBlockFromRay: bad vectors");
    const max = opts?.maxDistance ?? 1e9;
    if (dir.y < 0 && start.y >= GROUND) {
      if (start.y - GROUND > max) return undefined;
      return { block: new Block(this, { x: start.x, y: GROUND - 1, z: start.z }), faceLocation: { x: 0.5, y: 1, z: 0.5 } };
    }
    if (dir.y > 0 && this.ceiling !== undefined && this.ceiling > start.y && this.ceiling - start.y <= max) {
      return { block: new Block(this, { x: start.x, y: this.ceiling, z: start.z }), faceLocation: { x: 0.5, y: 0, z: 0.5 } };
    }
    return undefined;
  }
  spawnEntity(typeId, loc, opts) {
    if (!DATA.entities[typeId]) issue(`spawnEntity: unknown entity ${typeId}`);
    if (!vecOk(loc)) issue(`spawnEntity ${typeId}: bad location ${JSON.stringify(loc)}`);
    if (loc.y < this.heightRange.min || loc.y >= this.heightRange.max) issue(`spawnEntity ${typeId}: outside the world`);
    const e = new Entity(this, typeId, loc, opts?.initialRotation ?? 0);
    for (const g of DATA.entities[typeId]?.events?.["minecraft:entity_spawned"]?.add?.component_groups ?? []) e.groups.add(g);
    count(__log.spawned, typeId);
    return e;
  }
  spawnItem(stack, loc) {
    if (!(stack instanceof ItemStack)) issue("spawnItem: not an ItemStack");
    if (!vecOk(loc)) issue("spawnItem: bad location");
    const e = new Entity(this, "minecraft:item", loc);
    e.stack = stack;
    count(__log.spawned, "minecraft:item");
    return e;
  }
  spawnParticle(id, loc, vars) {
    const need = DATA.particles[id];
    if (!need) return issue(`spawnParticle: unknown particle ${id}`);
    if (!vecOk(loc)) issue(`spawnParticle ${id}: bad location`);
    if (vars !== undefined && !(vars instanceof MolangVariableMap)) issue(`spawnParticle ${id}: vars is not a MolangVariableMap`);
    const have = new Set(Object.keys(vars?.vars ?? {}).map((k) => k.replace(/^variable\./, "")));
    for (const v of need) if (!have.has(v)) issue(`spawnParticle ${id}: Molang variable v.${v} not provided`);
    for (const v of have) if (!need.includes(v)) issue(`spawnParticle ${id}: v.${v} is provided but never read`);
    count(__log.particles, id);
  }
  playSound(id, loc, opts) {
    if (!DATA.sounds.includes(id)) issue(`playSound: unknown sound ${id}`);
    if (!vecOk(loc)) issue(`playSound ${id}: bad location`);
    if (opts?.volume !== undefined && !(opts.volume > 0)) issue(`playSound ${id}: bad volume`);
    if (opts?.pitch !== undefined && !(opts.pitch > 0)) issue(`playSound ${id}: bad pitch`);
    count(__log.sounds, id);
  }
  getEntities(o = {}) {
    let list = [...__entities.values()].filter((e) => e.alive && e.dimension === this);
    if (o.location && o.maxDistance !== undefined) {
      list = list.filter(
        (e) => Math.hypot(e._loc.x - o.location.x, e._loc.y - o.location.y, e._loc.z - o.location.z) <= o.maxDistance,
      );
    }
    if (o.families) list = list.filter((e) => o.families.every((f) => e.families.includes(f)));
    if (o.excludeFamilies) list = list.filter((e) => !o.excludeFamilies.some((f) => e.families.includes(f)));
    if (o.type) list = list.filter((e) => e.typeId === o.type);
    return list;
  }
  getPlayers(o = {}) {
    return this.getEntities(o).filter((e) => e instanceof Player);
  }
}

const dims = {
  "minecraft:overworld": new Dimension("minecraft:overworld"),
  "minecraft:nether": new Dimension("minecraft:nether"),
  "minecraft:the_end": new Dimension("minecraft:the_end"),
};

// ------------------------------------------------------------------ world
const optionsFilter = (ev, o) => {
  if (!o) return true;
  if (o.buttons && !o.buttons.includes(ev.button)) return false;
  if (o.state && o.state !== ev.newButtonState) return false;
  if (o.entityTypes && !o.entityTypes.includes(ev.deadEntity?.typeId)) return false;
  return true;
};
const afterNames = ["worldLoad", "entityLoad", "playerSpawn", "playerLeave", "playerDimensionChange", "entityDie",
  "itemUse", "playerInteractWithBlock", "playerInteractWithEntity", "playerButtonInput"];
export const world = {
  afterEvents: Object.fromEntries(afterNames.map((n) => [n, new Signal(n, optionsFilter)])),
  beforeEvents: {},
  getDimension(id) {
    const d = dims[id.startsWith("minecraft:") ? id : `minecraft:${id}`];
    if (!d) throw new Error(`unknown dimension ${id}`);
    return d;
  },
  getAllPlayers: () => [...__entities.values()].filter((e) => e instanceof Player && e.alive),
  getAbsoluteTime: () => 6000 + tick,
};

// ------------------------------------------------------------------ test driver
// Vanilla command names (including Education Edition ones): a custom command with the same short
// name loses its alias ("Custom Command alias [summon] already in use").
const VANILLA_COMMANDS = new Set(
  ("ability aimassist allowlist alwaysday camera camerashake changesetting clear clearspawnpoint clone "
   + "code connect controlscheme damage daylock dedicatedwsserver deop dialogue difficulty effect enchant "
   + "event execute fill fog function gamemode gamerule gametest give help hud immutableworld "
   + "inputpermission kick kill list locate loot me mobevent msg music op ops particle permission place "
   + "playanimation playsound project recipe reload reloadconfig reloadpacketlimitconfig replaceitem ride "
   + "save say schedule scoreboard script scriptevent sendshowstoreoffer setblock setmaxplayers "
   + "setworldspawn spawnpoint spreadplayers stop stopsound structure summon tag teleport tell tellraw "
   + "testfor testforblock testforblocks tickingarea time title titleraw toggledownfall tp transfer w wb "
   + "weather whitelist worldbuilder wsserver xp").split(" "),
);
export const __commands = new Map();
export const __mock = {
  dims,
  get tick() {
    return tick;
  },
  startup() {
    startupSignal.fire({
      customCommandRegistry: {
        registerCommand(def, cb) {
          if (!/^[a-z0-9_]+:[a-z0-9_]+$/.test(def.name)) issue(`command name ${def.name}`);
          const alias = def.name.split(":")[1];
          if (VANILLA_COMMANDS.has(alias)) issue(`command ${def.name}: alias [${alias}] is a vanilla command`);
          if (!def.description) issue(`command ${def.name} has no description`);
          if (__commands.has(def.name)) issue(`command ${def.name} registered twice`);
          for (const p of [...(def.mandatoryParameters ?? []), ...(def.optionalParameters ?? [])]) {
            if (!Object.values(CustomCommandParamType).includes(p.type)) issue(`command ${def.name}: bad param type`);
          }
          __commands.set(def.name, { def, cb });
        },
        registerEnum() {},
      },
    });
  },
  player(name, loc) {
    return new Player(dims["minecraft:overworld"], name, loc);
  },
  /** A vanilla mob (not validated against the packs). */
  mob(typeId, loc, families, health = 20) {
    const e = new Entity(dims["minecraft:overworld"], typeId, loc);
    e.families = families;
    e.health = health;
    return e;
  },
  /** The player leaves the world (entity becomes invalid) or comes back. */
  leave(p) {
    p.alive = false;
    if (p.ridingOn) p.ridingOn.riders = p.ridingOn.riders.filter((x) => x !== p);
    p.ridingOn = undefined;
    __entities.delete(p.id);
  },
  rejoin(p) {
    p.alive = true;
    __entities.set(p.id, p);
  },
  step(n = 1) {
    for (let k = 0; k < n; k++) {
      const due = [...timers.entries()].filter(([, t]) => t.due <= tick).sort((a, b) => a[0] - b[0]);
      for (const [id, t] of due) {
        if (!timers.has(id)) continue;
        if (t.interval) t.due = tick + t.interval;
        else timers.delete(id);
        t.fn();
      }
      // physics: velocity integration with drag; riders follow their mount
      for (const e of __entities.values()) {
        if (e.ridingOn) {
          const m = e.ridingOn;
          e._loc = { x: m._loc.x, y: m._loc.y + 1.25, z: m._loc.z };
          continue;
        }
        e._loc = { x: e._loc.x + e.vel.x, y: e._loc.y + e.vel.y, z: e._loc.z + e.vel.z };
        e.vel = { x: e.vel.x * 0.91, y: e.vel.y * 0.91, z: e.vel.z * 0.91 };
      }
      tick++;
    }
  },
};
