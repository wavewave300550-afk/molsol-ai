// Strict emulation of the @minecraft/server surface EPOCHFORGED uses.
// Every identifier (particles, sounds, effects, entity types, properties, translate keys)
// is checked against the built packs / vanilla data, and invalid values are reported.
import fs from "node:fs";

const DATA = JSON.parse(fs.readFileSync(process.env.EPF_MOCK_DATA, "utf8"));
export const __issues = [];
const issue = (m) => __issues.push(m);
const finite = (v, what) => {
  if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) issue(`non-finite vector for ${what}: ${JSON.stringify(v)}`);
};
export const __stats = { particles: {}, sounds: {}, titles: 0, actionbars: 0, shakes: 0, fades: 0, damageEvents: 0, teleports: 0, burns: 0, dmgBy: {} };
const bump = (o, k) => (o[k] = (o[k] ?? 0) + 1);

// ------------------------------------------------------------------ enums
const strEnum = (names) => Object.fromEntries(names.map((n) => [n, n]));
export const EntityDamageCause = strEnum(["anvil", "blockExplosion", "contact", "drowning", "entityAttack", "entityExplosion", "fall", "fire", "fireTick", "lightning", "magic", "none", "override", "projectile", "selfDestruct", "suffocation", "void"]);
export const CameraShakeType = { Positional: "Positional", Rotational: "Rotational" };
export const Difficulty = strEnum(["Easy", "Hard", "Normal", "Peaceful"]);
export const GameMode = strEnum(["Adventure", "Creative", "Spectator", "Survival"]);
export const InputButton = { Jump: "Jump", Sneak: "Sneak" };
export const ButtonState = { Pressed: "Pressed", Released: "Released" };
export class EntityHealthComponent { static componentId = "minecraft:health"; }
export class EntityRideableComponent { static componentId = "minecraft:rideable"; }

// ------------------------------------------------------------------ scheduler + events
let tick = 0;
let nextId = 1;
const timers = new Map();
const deferred = [];
function schedule(fn, delay, interval) {
  if (typeof fn !== "function") issue("scheduled non-function");
  const id = nextId++;
  timers.set(id, { fn, due: tick + Math.max(0, Math.floor(delay)), interval });
  return id;
}
class Signal {
  constructor(name, before = false) { this.name = name; this.handlers = []; this.before = before; }
  subscribe(fn, opts) { this.handlers.push({ fn, opts }); return fn; }
  unsubscribe(fn) { this.handlers = this.handlers.filter((h) => h.fn !== fn); }
  fire(ev) {
    for (const h of this.handlers) {
      if (h.opts && h.opts.buttons && !h.opts.buttons.includes(ev.button)) continue;
      if (h.opts && h.opts.state && h.opts.state !== ev.newButtonState) continue;
      try { h.fn(ev); } catch (e) { issue(`${this.name} handler threw: ${e && e.stack ? e.stack : e}`); }
    }
    return ev;
  }
}
let readOnly = false;
function writable(what) { if (readOnly) issue(`${what} called inside a before-event (read-only)`); }

export const system = {
  get currentTick() { return tick; },
  run: (fn) => schedule(fn, 0),
  runTimeout: (fn, d = 1) => schedule(fn, d),
  runInterval: (fn, i = 1) => schedule(fn, i, i),
  clearRun: (id) => timers.delete(id),
  afterEvents: {}, beforeEvents: {},
};
system.afterEvents.scriptEventReceive = new Signal("scriptEventReceive");

const after = (name) => new Signal(name);
export const world = {
  __entities: new Map(),
  __difficulty: Difficulty.Normal,
  afterEvents: Object.fromEntries(["entitySpawn", "entityLoad", "entityRemove", "entityHurt", "entityDie", "playerButtonInput"].map((n) => [n, after(n)])),
  beforeEvents: { entityHurt: new Signal("entityHurt", true) },
  getDimension(id) { if (!DIMS[id]) issue(`unknown dimension ${id}`); return DIMS[id] ?? DIMS["minecraft:overworld"]; },
  getDifficulty() { return this.__difficulty; },
  getAllPlayers() { return [...this.__entities.values()].filter((e) => e instanceof Player && e.__valid); },
  getPlayers(o) { return DIMS["minecraft:overworld"].getPlayers(o); },
  __dyn: new Map(),
  getDynamicProperty(k) { return this.__dyn.get(k); },
  setDynamicProperty(k, v) { writable("world.setDynamicProperty"); if (v === undefined) this.__dyn.delete(k); else this.__dyn.set(k, v); },
};
function defer(fn) { deferred.push(fn); }

export async function __tick(n = 1) {
  for (let k = 0; k < n; k++) {
    tick++;
    for (const e of [...world.__entities.values()]) e.__physics();
    for (const [id, t] of [...timers.entries()]) {
      if (t.due > tick || !timers.has(id)) continue;
      if (t.interval) t.due = tick + t.interval; else timers.delete(id);
      try { t.fn(); } catch (e) { issue(`uncaught error in scheduled callback: ${e && e.stack ? e.stack : e}`); }
    }
    while (deferred.length) deferred.shift()();
    await Promise.resolve();
  }
}

// ------------------------------------------------------------------ data
const PARTICLES = new Set(DATA.particles);
const SOUNDS = new Set(DATA.sounds);
const EFFECTS = new Set(DATA.effects);
const LANG = new Set(DATA.lang);
const ENTITY_DEFS = DATA.entities;
const GROUND = 64;

export class MolangVariableMap {
  constructor() { this.vars = {}; }
  __name(n) { if (!/^variable\.[a-z_]+$/.test(n)) issue(`bad molang variable name ${n}`); }
  setFloat(n, v) { this.__name(n); if (!Number.isFinite(v)) issue(`molang ${n} = ${v}`); this.vars[n] = v; }
  setColorRGB(n, c) { this.__name(n); if (!c || [c.red, c.green, c.blue].some((x) => !Number.isFinite(x) || x < 0 || x > 1)) issue(`bad color ${JSON.stringify(c)}`); this.vars[n] = c; }
  setVector3(n, v) { this.__name(n); finite(v, n); this.vars[n] = v; }
}

function checkRaw(msg, what) {
  if (typeof msg === "string") return;
  if (!msg || !msg.translate) { issue(`${what}: raw message without translate`); return; }
  if (!LANG.has(msg.translate)) issue(`${what}: unknown translate key ${msg.translate}`);
}

// ------------------------------------------------------------------ entities
class HealthComp {
  constructor(e, max) { this.entity = e; this.typeId = "minecraft:health"; this.currentValue = max; this.effectiveMax = max; this.defaultValue = max; }
  setCurrentValue(v) { if (!Number.isFinite(v)) issue(`health set to ${v}`); this.currentValue = Math.max(0, Math.min(this.effectiveMax, v)); return true; }
  resetToMaxValue() { this.currentValue = this.effectiveMax; }
}
class RideableComp {
  constructor(e) { this.entity = e; this.riders = []; }
  addRider(r) { writable("addRider"); if (!(r instanceof Entity) || !r.__valid) issue("addRider invalid"); if (!this.riders.includes(r)) this.riders.push(r); r.__riding = this.entity; return true; }
  ejectRiders() { for (const r of this.riders) r.__riding = undefined; this.riders = []; }
  ejectRider(r) { this.riders = this.riders.filter((x) => x !== r); r.__riding = undefined; }
  getRiders() { return this.riders.filter((r) => r.__valid); }
}

export class Entity {
  constructor(typeId, dim, loc) {
    const def = ENTITY_DEFS[typeId];
    if (!def) issue(`spawned unknown entity ${typeId}`);
    this.id = String(1000 + nextId++);
    this.typeId = typeId;
    this.dimension = dim;
    this.__loc = { ...loc };
    this.__vel = { x: 0, y: 0, z: 0 };
    this.__rot = { x: 0, y: 0 };
    this.__valid = true;
    this.__fam = new Set(def ? def.families : []);
    this.__props = new Map();
    this.__propLog = [];
    this.__dyn = new Map();
    this.__effects = new Map();
    this.__gravity = def ? def.gravity !== false : true;
    if (def && def.health) this.__health = new HealthComp(this, def.health);
    if (def && def.rideable) this.__ride = new RideableComp(this);
    if (def && def.properties) for (const [k, p] of Object.entries(def.properties)) this.__props.set(k, p.default);
    world.__entities.set(this.id, this);
    this.nameTag = "";
    this.isSneaking = false;
  }
  get isValid() { return this.__valid; }
  get location() { return { ...this.__loc }; }
  get isOnGround() { return this.__loc.y <= GROUND + 0.01; }
  __check(w) { if (!this.__valid) throw new Error(`InvalidActorError: ${w} on removed ${this.typeId}`); }
  __physics() {
    if (!this.__valid || this instanceof Player) return;
    if (this.__riding) return;
    this.__loc.x += this.__vel.x; this.__loc.y += this.__vel.y; this.__loc.z += this.__vel.z;
    if (this.__gravity) {
      if (this.__loc.y > GROUND) this.__vel.y -= 0.08; else { this.__loc.y = GROUND; this.__vel.y = Math.max(0, this.__vel.y); }
    } else { this.__vel.y *= 0.9; }
    const f = this.isOnGround ? 0.546 : 0.91;
    this.__vel.x *= f; this.__vel.z *= f;
    for (const [k, e] of [...this.__effects]) { if (--e.duration <= 0) this.__effects.delete(k); }
  }
  getComponent(id) {
    this.__check("getComponent");
    if (id === "minecraft:health") return this.__health;
    if (id === "minecraft:rideable") return this.__ride;
    return undefined;
  }
  getVelocity() { this.__check("getVelocity"); return { ...this.__vel }; }
  applyImpulse(v) { this.__check("applyImpulse"); writable("applyImpulse"); finite(v, "impulse"); this.__vel.x += v.x; this.__vel.y += v.y; this.__vel.z += v.z; }
  clearVelocity() { this.__check("clearVelocity"); this.__vel = { x: 0, y: 0, z: 0 }; }
  teleport(loc, opts = {}) {
    this.__check("teleport"); writable("teleport"); finite(loc, "teleport");
    if (opts.rotation && (!Number.isFinite(opts.rotation.x) || !Number.isFinite(opts.rotation.y))) issue("bad teleport rotation");
    if (opts.facingLocation) finite(opts.facingLocation, "facingLocation");
    if (opts.rotation && opts.facingLocation) issue("teleport with both rotation and facingLocation");
    this.__loc = { ...loc };
    if (opts.rotation) this.__rot = { ...opts.rotation };
    __stats.teleports++;
  }
  setRotation(r) { this.__check("setRotation"); if (!Number.isFinite(r.x) || !Number.isFinite(r.y)) issue(`bad rotation ${JSON.stringify(r)}`); this.__rot = { ...r }; }
  getRotation() { return { ...this.__rot }; }
  getViewDirection() { const y = (this.__rot.y * Math.PI) / 180; return { x: -Math.sin(y), y: 0, z: Math.cos(y) }; }
  matches(o) { return !o.families || o.families.every((f) => this.__fam.has(f)); }
  getProperty(k) { this.__check("getProperty"); if (!this.__props.has(k)) throw new Error(`property ${k} not defined on ${this.typeId}`); return this.__props.get(k); }
  setProperty(k, v) {
    this.__check("setProperty"); writable("setProperty");
    const def = ENTITY_DEFS[this.typeId]?.properties?.[k];
    if (!def) throw new Error(`property ${k} is not defined on ${this.typeId}`);
    if (def.type === "int" && (!Number.isInteger(v) || v < def.range[0] || v > def.range[1])) issue(`${this.typeId} property ${k} out of range: ${v}`);
    this.__props.set(k, v);
    this.__propLog.push([tick, k, v]);
  }
  getDynamicProperty(k) { return this.__dyn.get(k); }
  setDynamicProperty(k, v) { writable("setDynamicProperty"); if (v === undefined) this.__dyn.delete(k); else this.__dyn.set(k, v); }
  addEffect(t, d, o = {}) {
    this.__check("addEffect"); writable("addEffect");
    const id = String(t).replace(/^minecraft:/, "");
    if (!EFFECTS.has(id)) issue(`unknown effect ${t}`);
    if (!Number.isInteger(d) || d < 1) issue(`bad effect duration ${d}`);
    const amp = o.amplifier ?? 0;
    if (!Number.isInteger(amp) || amp < 0 || amp > 255) issue(`bad amplifier ${amp}`);
    this.__effects.set(id, { typeId: id, duration: d, amplifier: amp });
  }
  removeEffect(t) { this.__check("removeEffect"); const id = String(t).replace(/^minecraft:/, ""); if (!EFFECTS.has(id)) issue(`unknown effect ${t}`); return this.__effects.delete(id); }
  getEffect(t) { return this.__effects.get(String(t).replace(/^minecraft:/, "")); }
  applyDamage(amount, opts = {}) {
    this.__check("applyDamage"); writable("applyDamage");
    if (!Number.isFinite(amount) || amount < 0) issue(`bad damage ${amount}`);
    if (opts.cause && !(opts.cause in EntityDamageCause)) issue(`bad damage cause ${opts.cause}`);
    if (!this.__health) return false;
    const src = { cause: opts.cause ?? "none", damagingEntity: opts.damagingEntity };
    const ev = { hurtEntity: this, damage: amount, cancel: false, damageSource: src };
    readOnly = true;
    world.beforeEvents.entityHurt.fire(ev);
    readOnly = false;
    if (ev.cancel) return false;
    if (!Number.isFinite(ev.damage) || ev.damage < 0) issue(`before-event left bad damage ${ev.damage}`);
    this.__health.currentValue -= ev.damage;
    __stats.damageEvents++;
    { const t = src.damagingEntity?.typeId ?? "none"; __stats.dmgBy[t] = (__stats.dmgBy[t] ?? 0) + 1; }
    const dead = this.__health.currentValue <= 0;
    defer(() => world.afterEvents.entityHurt.fire({ hurtEntity: this, damage: ev.damage, damageSource: src }));
    if (dead) {
      if (this instanceof Player) { this.__health.currentValue = this.__health.effectiveMax; this.deaths = (this.deaths ?? 0) + 1; }
      else { defer(() => world.afterEvents.entityDie.fire({ deadEntity: this, damageSource: src })); this.remove(); }
    }
    return true;
  }
  applyKnockback(h, v) {
    this.__check("applyKnockback"); writable("applyKnockback");
    if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.z) || !Number.isFinite(v) || "y" in h) issue(`bad knockback ${JSON.stringify(h)} ${v}`);
  }
  kill() { this.__check("kill"); return this.applyDamage(1e6, { cause: "selfDestruct" }); }
  setOnFire(sec, useEffects = true) {
    this.__check("setOnFire"); writable("setOnFire");
    if (!Number.isFinite(sec) || sec < 0 || sec > 30) issue(`bad fire duration ${sec}`);
    if (typeof useEffects !== "boolean") issue("setOnFire useEffects must be boolean");
    this.__fire = sec * 20; __stats.burns++; return true;
  }
  remove() {
    this.__check("remove"); writable("remove");
    this.__valid = false;
    world.__entities.delete(this.id);
    if (this.__ride) this.__ride.ejectRiders();
    const id = this.id;
    defer(() => world.afterEvents.entityRemove.fire({ removedEntityId: id, typeId: this.typeId }));
  }
}

class Camera {
  constructor(p) { this.p = p; }
  addShake(o) {
    if (world.__dyn.get("epf:reduced_fx") === true) issue("camera shake while reduced_fx is on"); if (!(o.intensity > 0 && o.intensity <= 4) || !(o.duration > 0) || !CameraShakeType[o.type]) issue(`bad shake ${JSON.stringify(o)}`); __stats.shakes++; }
  fade(o) {
    const t = o.fadeTime;
    if (!t || [t.fadeInTime, t.holdTime, t.fadeOutTime].some((x) => !Number.isFinite(x) || x < 0 || x > 10)) issue(`bad fade ${JSON.stringify(o)}`);
    __stats.fades++;
  }
}
class Screen {
  constructor(p) { this.p = p; this.actionbar = undefined; }
  setTitle(t, o = {}) { checkRaw(t, "title"); if (o.subtitle) checkRaw(o.subtitle, "subtitle"); __stats.titles++; }
  setActionBar(t) { checkRaw(t, "actionbar"); this.actionbar = t; __stats.actionbars++; }
}
export class Player extends Entity {
  constructor(name, dim, loc) {
    super("minecraft:player", dim, loc);
    this.name = name;
    this.camera = new Camera(this);
    this.onScreenDisplay = new Screen(this);
    this.__gm = GameMode.Survival;
    this.messages = [];
  }
  getGameMode() { return this.__gm; }
  sendMessage(m) { checkRaw(m, "sendMessage"); this.messages.push(m); }
  applyImpulse() { throw new Error("applyImpulse is not supported on players"); }
}

// ------------------------------------------------------------------ dimension
class Dimension {
  constructor(id) { this.id = id; }
  __all() { return [...world.__entities.values()].filter((e) => e.__valid && e.dimension === this); }
  getEntities(o = {}) {
    let l = this.__all();
    if (o.type) l = l.filter((e) => e.typeId === o.type);
    if (o.families) l = l.filter((e) => o.families.every((f) => e.__fam.has(f)));
    if (o.location) {
      finite(o.location, "getEntities");
      if (o.maxDistance !== undefined) l = l.filter((e) => Math.hypot(e.__loc.x - o.location.x, e.__loc.y - o.location.y, e.__loc.z - o.location.z) <= o.maxDistance);
    }
    return l;
  }
  getPlayers(o = {}) { return this.getEntities(o).filter((e) => e instanceof Player); }
  spawnEntity(id, loc) {
    writable("spawnEntity"); finite(loc, `spawnEntity ${id}`);
    if (!ENTITY_DEFS[id]) throw new Error(`unknown entity type ${id}`);
    const e = new Entity(id, this, loc);
    defer(() => world.afterEvents.entitySpawn.fire({ entity: e, cause: "Spawned" }));
    return e;
  }
  spawnParticle(id, loc, m) {
    if (!PARTICLES.has(id)) issue(`unknown particle ${id}`);
    finite(loc, `particle ${id}`);
    if (m && !(m instanceof MolangVariableMap)) issue("particle molang is not a MolangVariableMap");
    const need = DATA.particleVars[id] ?? [];
    for (const v of need) if (!m || !(v in m.vars)) issue(`particle ${id} needs ${v}`);
    bump(__stats.particles, id);
  }
  playSound(id, loc, o = {}) {
    if (!SOUNDS.has(id)) issue(`unknown sound ${id}`);
    finite(loc, `sound ${id}`);
    if (o.volume !== undefined && !(o.volume > 0)) issue(`bad volume ${o.volume}`);
    if (o.pitch !== undefined && !(o.pitch > 0)) issue(`bad pitch ${o.pitch}`);
    bump(__stats.sounds, id);
  }
  getBlockBelow(loc, o = {}) {
    finite(loc, "getBlockBelow");
    if (loc.y < GROUND) return undefined;
    if (o.maxDistance !== undefined && loc.y - GROUND > o.maxDistance) return undefined;
    return { location: { x: Math.floor(loc.x), y: GROUND - 1, z: Math.floor(loc.z) }, typeId: "minecraft:grass_block", isAir: false };
  }
  getBlockFromRay(loc, dir, o = {}) {
    finite(loc, "ray"); finite(dir, "ray dir");
    const wall = world.__wallX;
    if (wall !== undefined && dir.x > 1e-3) {
      const t = (wall - loc.x) / dir.x;
      if (t >= 0 && t <= (o.maxDistance ?? 64)) {
        const p = { x: wall, y: loc.y + dir.y * t, z: loc.z + dir.z * t };
        return { block: { location: { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) } }, faceLocation: { x: 0, y: p.y % 1, z: p.z % 1 } };
      }
    }
    if (dir.y < -1e-3) {
      const t = (loc.y - GROUND) / -dir.y;
      if (t <= (o.maxDistance ?? 64)) {
        const p = { x: loc.x + dir.x * t, y: GROUND - 0.5, z: loc.z + dir.z * t };
        return { block: { location: { x: Math.floor(p.x), y: GROUND - 1, z: Math.floor(p.z) } }, faceLocation: { x: p.x % 1, y: 1, z: p.z % 1 } };
      }
    }
    return undefined;
  }
  getBlock(loc) {
    finite(loc, "getBlock");
    const solid = loc.y < GROUND || (world.__wallX !== undefined && loc.x >= world.__wallX);
    return { isAir: !solid, isLiquid: false, typeId: solid ? "minecraft:stone" : "minecraft:air" };
  }
}
const DIMS = { "minecraft:overworld": new Dimension("minecraft:overworld"), "minecraft:nether": new Dimension("minecraft:nether"), "minecraft:the_end": new Dimension("minecraft:the_end") };
export { Dimension };
