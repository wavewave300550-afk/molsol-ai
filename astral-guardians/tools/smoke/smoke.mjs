// Runtime smoke test: runs the compiled behaviour-pack scripts against a strict mock of
// @minecraft/server and plays through summoning, every ability, the controller scheme,
// multiplayer and clean-up.
//     node tools/smoke/smoke.mjs        (after `python3 tools/build.py`)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const BP = path.join(ROOT, "build", "behavior_packs", "AstralGuardians_BP");
const RP = path.join(ROOT, "build", "resource_packs", "AstralGuardians_RP");

// ------------------------------------------------------------------ test data from the real packs
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const effectsSrc = fs.readFileSync(path.join(ROOT, "node_modules", "@minecraft", "vanilla-data", "lib", "mojang-effect.d.ts"), "utf8");
const effects = [...effectsSrc.matchAll(/"minecraft:([a-z_]+)"/g)].map((m) => m[1]);
const particles = walk(path.join(RP, "particles")).map((f) => readJson(f).particle_effect.description.identifier);
const soundDefs = readJson(path.join(RP, "sounds", "sound_definitions.json")).sound_definitions;
const fogs = walk(path.join(RP, "fogs")).map((f) => readJson(f)["minecraft:fog_settings"].description.identifier);
const entities = {
  "minecraft:player": { families: ["player"], health: 20 },
  "minecraft:zombie": { families: ["zombie", "undead", "monster", "mob"], health: 20 },
  "minecraft:skeleton": { families: ["skeleton", "undead", "monster", "mob"], health: 20 },
  "minecraft:creeper": { families: ["creeper", "monster", "mob"], health: 20 },
  "minecraft:villager_v2": { families: ["villager", "mob"], health: 20 },
  "minecraft:wolf": { families: ["wolf", "mob"], health: 8, components: ["minecraft:is_tamed"] },
  "minecraft:arrow": { families: ["arrow"], projectile: true },
  "minecraft:item": { families: [] },
};
for (const f of walk(path.join(BP, "entities"))) {
  const e = readJson(f)["minecraft:entity"];
  entities[e.description.identifier] = {
    families: e.components["minecraft:type_family"].family,
    health: e.components["minecraft:health"]?.max,
    properties: e.description.properties,
    events: Object.keys(e.events ?? {}),
  };
}
const items = walk(path.join(BP, "items")).map((f) => readJson(f)["minecraft:item"].description.identifier);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "astral-smoke-"));
const dataPath = path.join(tmp, "data.json");
fs.writeFileSync(dataPath, JSON.stringify({ effects, particles, sounds: Object.keys(soundDefs), fogs, entities, items }));
process.env.ASTRAL_MOCK_DATA = dataPath;

// ------------------------------------------------------------------ stage the scripts next to the mock
fs.cpSync(path.join(BP, "scripts"), path.join(tmp, "scripts"), { recursive: true });
fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ type: "module" }));
const mockDir = path.join(tmp, "node_modules", "@minecraft", "server");
fs.mkdirSync(mockDir, { recursive: true });
fs.copyFileSync(path.join(HERE, "mock-server.mjs"), path.join(mockDir, "index.mjs"));
fs.writeFileSync(path.join(mockDir, "package.json"), JSON.stringify({ name: "@minecraft/server", type: "module", exports: "./index.mjs" }));
const mc = await import(pathToFileURL(path.join(mockDir, "index.mjs")).href);
const { world, Entity, Player, ItemStack, InputButton, ButtonState, InputPermissionCategory, GameMode, __tick, __issues, __test } = mc;

// Bedrock has no console.warn noise in a healthy run: collect it so it fails the test.
const warnings = [];
const realWarn = console.warn;
console.warn = (...a) => warnings.push(a.join(" "));

await import(pathToFileURL(path.join(tmp, "scripts", "main.js")).href); // script load = "early execution"
const { framework } = await import(pathToFileURL(path.join(tmp, "scripts", "framework", "framework.js")).href);
const { freeze } = await import(pathToFileURL(path.join(tmp, "scripts", "framework", "freeze.js")).href);
const { CONFIG } = await import(pathToFileURL(path.join(tmp, "scripts", "config.js")).href);
const sentinel = await import(pathToFileURL(path.join(tmp, "scripts", "guardians", "midnight_sentinel", "index.js")).href);
const { Pose, TIME } = await import(pathToFileURL(path.join(tmp, "scripts", "guardians", "midnight_sentinel", "poses.js")).href);
const T = sentinel.TUNING;
const sovereign = await import(pathToFileURL(path.join(tmp, "scripts", "guardians", "noon_sovereign", "index.js")).href);
const { Pose: SPose, TIME: ST } = await import(pathToFileURL(path.join(tmp, "scripts", "guardians", "noon_sovereign", "poses.js")).href);
const S = sovereign.TUNING;

// ------------------------------------------------------------------ tiny assertion kit
let passed = 0;
const failures = [];
let section = "";
function check(cond, msg) {
  if (cond) passed++;
  else failures.push(`[${section}] ${msg}`);
}
function eq(actual, expected, msg) {
  check(actual === expected, `${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function close(actual, expected, eps, msg) {
  check(Math.abs(actual - expected) <= eps, `${msg}: expected ${expected} +-${eps}, got ${actual}`);
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const tick = (n = 1) => __tick(n);
function begin(name) {
  section = name;
}

const SIGIL = "astral:sigil";
const GUARDIAN = "astral:midnight_sentinel";
const ow = (() => {
  mc.__setEarly(false);
  const d = world.getDimension("overworld");
  mc.__setEarly(true);
  return d;
})();
const SOVEREIGN = "astral:noon_sovereign";
const guardians = (dim = ow) => dim.__all().filter((e) => e.typeId === GUARDIAN);
const sovereigns = (dim = ow) => dim.__all().filter((e) => e.typeId === SOVEREIGN);
const shards = () => ow.__all().filter((e) => e.typeId === "astral:sun_shard");
const obelisks = () => ow.__all().filter((e) => e.typeId === "astral:obelisk");
const session = (p) => framework.sessionOf(p.id);
const pose = (p) => session(p).entity?.getProperty("astral:pose");
const mob = (type, x, y, z, hp) => {
  const e = new Entity(type, ow, { x, y, z });
  if (hp) {
    e.__health.currentValue = hp;
    e.__health.effectiveMax = hp;
  }
  return e;
};
const hp = (e) => e.__health.currentValue;
const press = (p, b) => __test.button(p, b, ButtonState.Pressed);
const release = (p, b) => __test.button(p, b, ButtonState.Released);
const soundsSince = (t0, id, dim = ow) => dim.soundLog.filter((s) => s.tick >= t0 && s.id === id).length;
const particlesSince = (t0, id, dim = ow) => dim.particles.filter((s) => s.tick >= t0 && s.id === id).length;
const now = () => mc.system.currentTick;
function selectAbility(p, index) {
  press(p, InputButton.Sneak);
  let guard = 0;
  while (session(p).abilityIndex !== index && guard++ < 10) {
    __test.use(p);
    tick(5);
  }
  release(p, InputButton.Sneak);
  tick(6);
}
function resetCooldowns(p) {
  __test.scriptEvent("astral:reset", "", p);
}
function summon(p) {
  __test.use(p);
  tick(TIME.summonLength + 8);
}
function stride(p, v) {
  p.__drag = 1;
  p.__velocity = { ...v };
}
function halt(p) {
  p.__drag = 0;
  p.__velocity = { x: 0, y: 0, z: 0 };
}
function cleanupMobs() {
  for (const e of ow.__all()) if (!(e instanceof Player) && e.typeId !== GUARDIAN && e.typeId !== SOVEREIGN) {
    e.__valid = false;
    world.__entities.delete(e.id);
  }
}

// ================================================================== boot
begin("boot");
eq(__issues.length, 0, "no API use during early execution");
const commands = __test.boot();
check(commands.some((c) => c.def.name === "astral:sigil"), "custom command astral:sigil registered");
check(commands.some((c) => c.def.name === "astral:guardian"), "custom command astral:guardian registered");
eq(framework.list().length, 2, "two guardians registered");
eq(framework.list()[0].id, GUARDIAN, "No.001 is the Midnight Sentinel");
eq(framework.list()[1].id, SOVEREIGN, "No.002 is the Noon Sovereign");
for (const [name, id] of Object.entries(sentinel.MidnightSentinel.sounds)) check(id in soundDefs, `sound for ${name} exists`);
for (const [name, id] of Object.entries(sovereign.NoonSovereign.sounds)) check(id in soundDefs, `No.002 sound for ${name} exists`);

// ================================================================== first join
begin("join");
const alice = __test.join("Alice", ow, { x: 0, y: 64, z: 0 });
tick(2);
eq(alice.__inv.getItem(0)?.typeId, SIGIL, "new player receives the sigil");
check(alice.messages.length === 1, "new player gets one explanatory message");
__test.respawn(alice);
tick(2);
eq(alice.__inv.slots.filter((s) => s && s.typeId === SIGIL).length, 1, "the sigil is only given once");

// ================================================================== HUD while dormant
begin("hud dormant");
alice.selectedSlotIndex = 1;
const hudCount = alice.onScreenDisplay.count;
tick(12);
eq(alice.onScreenDisplay.count, hudCount, "no action bar while dormant and not holding the sigil");
alice.selectedSlotIndex = 0;
tick(8);
check((alice.onScreenDisplay.actionbar ?? "").includes("MIDNIGHT SENTINEL"), "dormant HUD names the guardian");
check((alice.onScreenDisplay.actionbar ?? "").includes("summon"), "dormant HUD explains how to summon");

// ================================================================== summon
begin("summon");
let t0 = now();
__test.use(alice);
eq(guardians().length, 1, "use summons exactly one guardian");
const g1 = guardians()[0];
eq(g1.getProperty("astral:pose"), Pose.Summon, "fresh guardian is in its summon pose");
eq(soundsSince(t0, "astral.summon"), 1, "summon sound plays once");
eq(session(alice).state, "summoning", "session is summoning");
// holding the button down keeps firing itemUse: that must neither re-summon nor cast
for (let i = 0; i < 8; i++) {
  tick(4);
  __test.use(alice);
}
eq(guardians().length, 1, "holding use does not summon twice");
eq(session(alice).state, "active", "guardian becomes active after the summon animation");
eq(pose(alice), Pose.Idle, "holding use through the summon does not cast");
check(!session(alice).action, "no action started by the held button");
tick(10);
const followSpot = { x: -0.7, y: 64.45, z: -1.0 }; // behind (-Z), to the right (-X), above the feet
check(dist(g1.location, followSpot) < 0.1, `guardian hovers behind the owner's right shoulder (off by ${dist(g1.location, followSpot).toFixed(3)})`);
close(g1.getRotation().y, 0, 0.01, "guardian faces the way the owner faces");
check((alice.onScreenDisplay.actionbar ?? "").includes("READY"), "HUD shows READY");
check((alice.onScreenDisplay.actionbar ?? "").includes("Thousand Ticks"), "HUD shows the selected ability");

// ================================================================== following (smooth mode)
begin("follow");
const teleportsBefore = g1.__teleports;
stride(alice, { x: 0, y: 0, z: 0.22 });
tick(30);
eq(g1.getProperty("astral:moving"), true, "moving flag is synced while the owner walks");
let want = { x: alice.location.x - 0.7, y: 64.45, z: alice.location.z - 1.0 };
check(dist(g1.location, want) < 0.5, `guardian keeps up while walking (lag ${dist(g1.location, want).toFixed(2)} blocks)`);
eq(g1.__teleports, teleportsBefore, "smooth mode moves the guardian without teleporting");
halt(alice);
tick(12);
eq(g1.getProperty("astral:moving"), false, "moving flag clears when the owner stops");
// turning: the guardian orbits to stay behind
alice.__rotation = { x: 0, y: 90 }; // facing -X
tick(25);
want = { x: alice.location.x + 1.0, y: 64.45, z: alice.location.z - 0.7 };
check(dist(g1.location, want) < 0.15, "guardian swings round when the owner turns");
alice.__rotation = { x: 0, y: 0 };
alice.teleport({ x: 0, y: 64, z: 0 });
tick(20);

// ================================================================== ability selection
begin("select");
t0 = now();
press(alice, InputButton.Sneak);
const names = [];
for (let i = 0; i < 5; i++) {
  __test.use(alice);
  tick(5);
  names.push(session(alice).ability.name);
}
release(alice, InputButton.Sneak);
eq(names.join(","), "Long Hand,Dead Center,Counter-Clock,ZERO HOUR,Thousand Ticks", "sneak+use cycles through all five abilities");
eq(alice.sounds.filter((s) => s.tick >= t0 && s.id === "astral.switch").length, 5, "each change plays the switch sound to the owner");
check(!session(alice).action, "changing ability never casts");
eq(guardians().length, 1, "sneak+use never desummons");
eq(alice.getDynamicProperty("astral:ability"), 0, "selection is persisted on the player");
tick(6);

// ================================================================== follow-up attack
begin("basic attack");
let z1 = mob("minecraft:zombie", 0, 64, 2.5);
t0 = now();
__test.melee(alice, z1, 1);
eq(hp(z1), 19, "the owner's own hit lands");
eq(pose(alice), Pose.AttackR, "guardian throws a right jab");
tick(TIME.attackImpact + 1);
eq(hp(z1), 19 - T.basic.damage, "follow-up damage lands inside the hurt cooldown");
check(soundsSince(t0, "astral.hit") >= 1, "hit sound");
check(particlesSince(t0, "astral:hit_spark") >= 1, "hit particles");
tick(TIME.attackLength);
eq(pose(alice), Pose.Idle, "back to idle after the jab");
tick(4);
__test.melee(alice, z1, 1);
eq(pose(alice), Pose.AttackL, "the next jab is with the other fist");
tick(TIME.attackLength + 2);
// swinging at the air: the guardian picks the enemy in front by itself
const before = hp(z1);
__test.swingAir(alice);
tick(TIME.attackImpact + 3);
check(hp(z1) < before, "an air swing still makes the guardian strike the enemy in front");
tick(12);
cleanupMobs();

// ================================================================== 1 - Thousand Ticks
begin("flurry");
selectAbility(alice, 0);
z1 = mob("minecraft:zombie", 0.5, 64, 3.2, 200);
const villager = mob("minecraft:villager_v2", -0.3, 64, 3.0);
t0 = now();
__test.use(alice);
eq(pose(alice), Pose.Barrage, "barrage pose");
eq(soundsSince(t0, "astral.barrage_voice"), 1, "battle cry starts with the barrage");
tick(10);
check(dist(session(alice).entity.location, { x: -0.55, y: 64.05, z: 1.5 }) < 0.3, "guardian moves in front of the owner");
tick(T.flurry.hits * TIME.barrageBeat - 10 + 1);
eq(hp(z1), 200 - T.flurry.hits * T.flurry.damage, "every one of the thirty blows counts");
eq(pose(alice), Pose.BarrageEnd, "finisher pose");
eq(soundsSince(t0, "astral.barrage_end_voice"), 1, "finisher shout");
tick(TIME.barrageEndImpact + 1);
eq(hp(z1), 200 - T.flurry.hits * T.flurry.damage - T.flurry.finisher, "finisher damage");
check(z1.__knockbacks.some((k) => Math.hypot(k.x, k.z) > 1.2), "finisher knocks the target back");
eq(hp(villager), 20, "villagers are spared by area attacks");
check(soundsSince(t0, "astral.hit") >= 25, "an impact sound per beat");
tick(TIME.barrageEndLength);
eq(pose(alice), Pose.Idle, "idle after the barrage");
check(!session(alice).action, "action finished");
check((alice.onScreenDisplay.actionbar ?? "").includes("s"), "HUD shows the cooldown");
t0 = now();
__test.use(alice);
tick(2);
check(!session(alice).action, "cannot recast during cooldown");
eq(alice.sounds.filter((s) => s.tick >= t0 && s.id === "astral.deny").length, 1, "deny sound when not ready");
check(session(alice).cooldownLeft("flurry", now()) > 100, "cooldown is running");
resetCooldowns(alice);
cleanupMobs();
tick(10);

// ================================================================== 2 - Long Hand
begin("lance");
selectAbility(alice, 1);
const row = [mob("minecraft:zombie", 0, 64, 4), mob("minecraft:zombie", 0.3, 64, 7), mob("minecraft:zombie", -0.3, 64, 10)];
const behindWall = mob("minecraft:zombie", 0, 64, 14);
ow.__walls.push({ axis: "z", at: 12 });
alice.__lookAt({ x: 0, y: 64.9, z: 10 });
t0 = now();
__test.use(alice);
eq(pose(alice), Pose.Lance, "lance pose");
tick(TIME.lanceImpact + 1);
for (const z of row) eq(hp(z), 20 - T.lance.damage, "the lance pierces every enemy on the line");
eq(hp(behindWall), 20, "the lance stops at a wall");
check(particlesSince(t0, "astral:lance_point") >= 10, "the blade of light is drawn");
eq(soundsSince(t0, "astral.lance_fire"), 1, "lance sound");
tick(TIME.lanceLength);
eq(pose(alice), Pose.Idle, "idle after the lance");
ow.__walls.length = 0;
resetCooldowns(alice);
cleanupMobs();
alice.__rotation = { x: 0, y: 0 };
tick(10);

// ================================================================== 3 - Dead Center
begin("heavy");
selectAbility(alice, 2);
z1 = mob("minecraft:zombie", 0, 64, 10, 40);
alice.__lookAt({ x: 0, y: 64.9, z: 10 });
t0 = now();
__test.use(alice);
eq(pose(alice), Pose.Heavy, "wind-up pose");
eq(soundsSince(t0, "astral.heavy_charge"), 1, "charge sound");
tick(TIME.heavyImpact);
check(dist(session(alice).entity.location, z1.location) < 3.2, "guardian closes in on the marked target");
tick(1);
eq(hp(z1), 40 - T.heavy.damage, "one heavy, exact blow");
check(z1.__knockbacks.some((k) => Math.hypot(k.x, k.z) > 1.5), "heavy knockback");
check(!!z1.getEffect("slowness"), "the target is staggered");
eq(soundsSince(t0, "astral.heavy_hit"), 1, "impact sound");
check(particlesSince(t0, "astral:shock_ring") >= 1, "shock ring");
tick(TIME.heavyLength);
eq(pose(alice), Pose.Idle, "idle after the blow");
tick(30);
check(dist(session(alice).entity.location, { x: -0.7, y: 64.45, z: -1.0 }) < 0.3, "guardian returns to its owner");
resetCooldowns(alice);
cleanupMobs();
alice.__rotation = { x: 0, y: 0 };
tick(5);

// ================================================================== 4 - Counter-Clock
begin("counter");
selectAbility(alice, 3);
z1 = mob("minecraft:zombie", 0, 64, 1.6, 60);
t0 = now();
__test.use(alice);
eq(pose(alice), Pose.CounterStance, "guard pose");
check(!!session(alice).guard, "guard window open");
tick(5);
check(__test.melee(z1, alice, 5) === false, "the attack is absorbed");
eq(hp(alice), 20, "owner takes no damage");
tick(1);
eq(pose(alice), Pose.CounterHit, "riposte starts the next tick");
eq(soundsSince(t0, "astral.counter_trigger"), 1, "parry sound");
check(__test.melee(z1, alice, 5) === false, "nothing gets through during the riposte");
tick(TIME.counterHitImpact + 1);
eq(hp(z1), 60 - (T.counter.damage + 5), "the blow is returned with interest");
tick(TIME.counterHitLength);
eq(pose(alice), Pose.Idle, "idle after the riposte");
check(!session(alice).guard, "guard window closed");
tick(12);
check(__test.melee(z1, alice, 3) === true, "afterwards hits land normally");
eq(hp(alice), 17, "owner takes normal damage outside the window");
// a guard nobody attacks simply expires
resetCooldowns(alice);
tick(12);
__test.use(alice);
eq(pose(alice), Pose.CounterStance, "guard pose again");
tick(T.counter.window + 2);
eq(pose(alice), Pose.Idle, "an unused guard expires");
check(!session(alice).guard, "expired guard is cleared");
// projectiles are parried and sent back
resetCooldowns(alice);
cleanupMobs();
tick(12);
const skeleton = mob("minecraft:skeleton", 0, 64, 12, 60);
const arrow = mob("minecraft:arrow", 0, 65.5, 1);
arrow.__drag = 1;
arrow.__velocity = { x: 0, y: 0, z: -1.0 };
__test.use(alice);
tick(2);
check(__test.projectileHit(arrow, skeleton, alice, 4) === false, "arrow is parried");
tick(1);
check(arrow.__velocity.z > 1.0, "the arrow is sent back the way it came");
tick(TIME.counterHitImpact + 1);
check(hp(skeleton) < 60, "the shooter is punished even at range");
tick(TIME.counterHitLength + 5);
alice.__health.currentValue = 20;
resetCooldowns(alice);
cleanupMobs();
tick(10);

// ================================================================== U - ZERO HOUR
begin("time stop");
selectAbility(alice, 4);
const bob = __test.join("Bob", ow, { x: 6, y: 64, z: 6 });
tick(2);
world.gameRules.pvp = true;
const walker = mob("minecraft:zombie", 0, 64, 5);
walker.__ai = (e) => {
  e.__velocity = { x: 0, y: 0, z: -0.1 }; // keeps walking at the owner
};
const far = mob("minecraft:zombie", 0, 64, 40);
far.__ai = (e) => {
  e.__velocity = { x: 0, y: 0, z: -0.1 };
};
const flying = mob("minecraft:arrow", 3, 66, 3);
flying.__drag = 1;
flying.__velocity = { x: 0.5, y: 0, z: 0 };
const dropped = mob("minecraft:item", -2, 64, 2);
const creeper = mob("minecraft:creeper", 4, 64, -4);
t0 = now();
__test.use(alice);
eq(pose(alice), Pose.TimestopCast, "cast pose");
eq(soundsSince(t0, "astral.timestop_voice"), 1, "the announcement is spoken");
check(!freeze.zoneOf(alice.id), "time is not stopped during the cast");
tick(TIME.timestopCastImpact + 1);
check(!!freeze.zoneOf(alice.id), "time stops when the cast lands");
eq(session(alice).entity.getProperty("astral:ts_active"), true, "guardian shows the stopped-time state");
eq(soundsSince(t0, "astral.timestop_start"), 1, "time-stop sound");
check(ow.particles.some((p) => p.tick >= t0 && p.id === "astral:timestop_wave" && p.vars?.["variable.radius"] === T.timestop.radius), "shock wave carries the radius");
check(particlesSince(t0, "astral:timestop_motes") >= 1, "motes hang in the air");
check(alice.__fog.includes("astral_ts"), "caster sees the dusk fog");
check(bob.__fog.includes("astral_ts"), "players inside the zone see the dusk fog");
check(alice.sounds.some((s) => s.tick >= t0 && s.id === "astral.timestop_ambience"), "ambience plays for the caster");
tick(3);
eq(bob.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Movement), false, "other players cannot move (PvP on)");
eq(bob.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Camera), false, "other players cannot turn");
eq(alice.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Movement), true, "the caster moves freely");
const walkerAt = { ...walker.location };
const flyingAt = { ...flying.location };
const farAt = { ...far.location };
const bobAt = { ...bob.location };
stride(bob, { x: 0.2, y: 0, z: 0 });
tick(20);
check(dist(walker.location, walkerAt) < 0.11, "a walking mob is pinned in place");
check(dist(flying.location, flyingAt) < 0.51, "an arrow hangs in the air");
check(dist(far.location, farAt) > 1.5, "mobs outside the radius keep moving");
check(dist(bob.location, bobAt) < 0.21, "a frozen player cannot drift");
check(!!walker.getEffect("slowness"), "frozen mobs are slowed");
check(particlesSince(t0, "astral:frozen_mark") >= 1, "frozen mobs are marked");
check((alice.onScreenDisplay.actionbar ?? "").includes("TIME STOPPED"), "HUD counts the stopped time down");
// frozen attackers are harmless
check(__test.melee(walker, alice, 4) === false, "a frozen mob cannot hurt anyone");
eq(hp(alice), 20, "caster unharmed");
check(__test.explode(creeper) === false, "a frozen creeper cannot explode");
// damage dealt into stopped time is banked ...
check(__test.melee(alice, walker, 6) === false, "a hit on a frozen mob is banked, not applied");
tick(TIME.attackImpact + 2);
eq(hp(walker), 20, "banked damage does not show until time resumes");
check(particlesSince(t0, "astral:frozen_hit") >= 1, "banked hits leave a mark");
// a projectile fired into stopped time flies a little, then hangs
const thrown = mob("minecraft:arrow", 0, 65.5, 1);
thrown.__drag = 1;
thrown.__velocity = { x: 0, y: 0, z: 0.8 };
tick(12);
const thrownAt = { ...thrown.location };
check(thrownAt.z > 3 && thrownAt.z < 9, `a new projectile travels a few ticks first (z=${thrownAt.z.toFixed(1)})`);
tick(10);
check(dist(thrown.location, thrownAt) < 0.81, "then it hangs in the air too");
// the frozen player cannot use their own guardian
bob.selectedSlotIndex = 0;
__test.use(bob);
tick(2);
eq(guardians().length, 1, "a frozen player cannot summon");
// ... run the clock out
const endTick = freeze.zoneOf(alice.id).endTick;
tick(endTick - now() + 1);
check(!freeze.zoneOf(alice.id), "time resumes after the configured duration");
eq(endTick - (t0 + TIME.timestopCastImpact), T.timestop.duration, "the stop lasts exactly its duration");
eq(hp(walker), 20 - 6 - T.basic.damage, "all banked damage lands at once when time resumes");
check(walker.__hurtLog.some((h) => h.by === alice.id && h.amount === 6 + T.basic.damage), "banked damage is credited to the caster");
check(Math.abs(flying.__velocity.x - 0.5) < 1e-6 || flying.location.x > flyingAt.x + 0.4, "the arrow continues with its old velocity");
check(thrown.__velocity.z > 0.7 || thrown.location.z > thrownAt.z + 0.5, "the thrown projectile continues too");
eq(bob.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Movement), true, "frozen players get their movement back");
eq(bob.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Camera), true, "frozen players get their camera back");
check(!alice.__fog.includes("astral_ts") && !bob.__fog.includes("astral_ts"), "the fog is lifted");
eq(session(alice).entity.getProperty("astral:ts_active"), false, "stopped-time state cleared");
eq(soundsSince(t0, "astral.timestop_end"), 1, "time-resumes sound");
check(particlesSince(t0, "astral:timestop_resume") >= 1, "resume ring");
check(!walker.getEffect("slowness"), "the slowness used to pin mobs is removed");
eq(pose(alice), Pose.Resume, "guardian relaxes when time resumes");
tick(TIME.resumeLength + 2);
eq(pose(alice), Pose.Idle, "idle again");
halt(bob);
tick(40);
check(dist(walker.location, walkerAt) > 0.5, "mobs move again after the stop");
check(session(alice).cooldownLeft("timestop", now()) > 900, "the ultimate has a long cooldown");

// --- PvP off: other players are not frozen
begin("time stop (pvp off)");
world.gameRules.pvp = false;
resetCooldowns(alice);
tick(12);
t0 = now();
__test.use(alice);
tick(TIME.timestopCastImpact + 4);
check(!!freeze.zoneOf(alice.id), "time stopped");
eq(bob.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Movement), true, "with PvP off other players keep moving");
check(bob.__fog.includes("astral_ts"), "they still see the atmosphere");
// dismissing the guardian ends the stop early
press(alice, InputButton.Sneak);
press(alice, InputButton.Jump);
release(alice, InputButton.Jump);
release(alice, InputButton.Sneak);
check(!freeze.zoneOf(alice.id), "dismissing the guardian lets time run again");
check(alice.stopped.includes("astral.timestop_ambience"), "the ambience is cut when the stop ends early");
eq(pose(alice), Pose.Desummon, "desummon pose");
tick(TIME.desummonLength + 2);
eq(guardians().length, 0, "guardian is gone after the desummon animation");
eq(session(alice).state, "dormant", "session is dormant");
check(!alice.__fog.includes("astral_ts") && !bob.__fog.includes("astral_ts"), "fog lifted after the early end");
world.gameRules.pvp = true;
cleanupMobs();
resetCooldowns(alice);
tick(20);

// ================================================================== desummon / resummon
begin("desummon");
summon(alice);
eq(session(alice).state, "active", "summoned again");
t0 = now();
press(alice, InputButton.Sneak);
press(alice, InputButton.Jump);
eq(session(alice).state, "desummoning", "sneak+jump dismisses");
eq(soundsSince(t0, "astral.desummon"), 1, "desummon sound");
release(alice, InputButton.Jump);
release(alice, InputButton.Sneak);
__test.use(alice);
eq(guardians().length, 1, "cannot resummon while the guardian is still leaving");
tick(TIME.desummonLength + 12);
eq(guardians().length, 0, "guardian removed");
// jump first, then sneak works as well
summon(alice);
press(alice, InputButton.Jump);
press(alice, InputButton.Sneak);
eq(session(alice).state, "desummoning", "jump then sneak dismisses too");
release(alice, InputButton.Jump);
release(alice, InputButton.Sneak);
tick(TIME.desummonLength + 12);

// ================================================================== owner death / respawn
begin("death");
summon(alice);
eq(guardians().length, 1, "guardian out");
alice.__hurt(1000, { cause: "void" });
eq(guardians().length, 0, "guardian vanishes the moment its owner dies");
eq(session(alice).state, "dormant", "dormant after death");
__test.respawn(alice);
tick(5);
summon(alice);
eq(session(alice).state, "active", "can summon again after respawning");

// ================================================================== dimension change
begin("dimension");
const nether = world.getDimension("nether");
alice.dimension = nether;
alice.location = { x: 10, y: 70, z: 10 };
tick(2);
eq(guardians(ow).length, 0, "guardian leaves the old dimension");
eq(guardians(nether).length, 1, "and re-forms beside its owner in the new one");
tick(TIME.summonLength + 4);
eq(session(alice).state, "active", "active in the new dimension");
alice.dimension = ow;
alice.location = { x: 0, y: 64, z: 0 };
tick(TIME.summonLength + 6);
eq(guardians(ow).length, 1, "and back again");

// ================================================================== fallback when velocity steering has no effect
begin("teleport fallback");
const g2 = session(alice).entity;
g2.__ignoreImpulse = true;
stride(alice, { x: 0.25, y: 0, z: 0 });
tick(60);
halt(alice);
tick(5);
want = { x: alice.location.x - 0.7, y: 64.45, z: alice.location.z - 1.0 };
check(dist(g2.location, want) < 0.3, `guardian still follows when the server ignores impulses (off by ${dist(g2.location, want).toFixed(2)})`);
check(g2.__teleports > 20, "by switching to teleports");
alice.teleport({ x: 0, y: 64, z: 0 });
tick(5);

// ================================================================== multiplayer
begin("multiplayer");
bob.teleport({ x: 3, y: 64, z: 3 });
bob.__rotation = { x: 0, y: 0 };
bob.selectedSlotIndex = 0;
eq(bob.__inv.getItem(0)?.typeId, SIGIL, "second player has their own sigil");
summon(bob);
eq(guardians().length, 2, "each player has their own guardian");
check(session(bob).entity.id !== session(alice).entity.id, "sessions are independent");
check(session(bob) !== session(alice), "separate session objects");
// Bob's barrage with Alice standing in it
selectAbility(bob, 0);
alice.teleport({ x: 3.5, y: 64, z: 6.0 });
alice.__health.currentValue = 20;
tick(5);
world.gameRules.pvp = false;
__test.use(bob);
tick(30);
eq(hp(alice), 20, "with PvP off abilities never hurt other players");
tick(60);
resetCooldowns(bob);
world.gameRules.pvp = true;
tick(12);
__test.use(bob);
tick(30);
check(hp(alice) < 20, "with PvP on they do");
eq(session(alice).state, "active", "the other player's guardian is untouched by the barrage");
check(session(alice).entity.isValid, "guardians cannot be destroyed");
tick(60);
check((bob.onScreenDisplay.actionbar ?? "") !== (alice.onScreenDisplay.actionbar ?? ""), "each player has their own HUD state");
// tamed animals are never targets, even when the owner hits them
const wolf = mob("minecraft:wolf", 3, 64, 5);
__test.melee(bob, wolf, 1);
tick(TIME.attackImpact + 2);
eq(hp(wolf), 7, "the guardian does not follow up on a tamed animal");
alice.__health.currentValue = 20;
cleanupMobs();

// ================================================================== leaving
begin("leave");
const bobGuardian = session(bob).entity;
__test.leave(bob);
tick(2);
check(!bobGuardian.isValid, "a leaving player's guardian is removed");
check(!framework.sessionOf(bob.id), "and the session is dropped");
eq(guardians().length, 1, "other guardians stay");

// ================================================================== orphan sweep
begin("sweep");
new Entity(GUARDIAN, ow, { x: 20, y: 64, z: 20 });
eq(guardians().length, 2, "a stray guardian exists");
tick(CONFIG.sweepInterval + 1);
eq(guardians().length, 1, "stray guardians are swept away");
check(session(alice).entity.isValid, "owned guardians survive the sweep");

// ================================================================== commands
begin("commands");
const res = __test.runCommand(commands, "astral:sigil", alice);
eq(res?.status, 0, "/astral:sigil succeeds");
tick(2);
eq(alice.__inv.slots.filter((s) => s && s.typeId === SIGIL).length, 2, "/astral:sigil hands out a sigil");
const msgs = alice.messages.length;
__test.scriptEvent("astral:list", "", alice);
check(alice.messages.length === msgs + 1, "astral:list answers");
__test.scriptEvent("astral:bind", "astral:nope", alice);
check(String(alice.messages[alice.messages.length - 1]).includes("Unknown guardian"), "binding an unknown guardian is refused");
__test.scriptEvent("astral:bind", GUARDIAN, alice);
tick(2);
eq(guardians().length, 0, "rebinding dismisses the current guardian");
eq(session(alice).def.id, GUARDIAN, "bound to the requested guardian");

// ================================================================== hostile world conditions
begin("robustness");
world.__unloaded = (loc) => loc.x > 1000;
alice.location = { x: 2000, y: 64, z: 0 };
tick(2);
__test.use(alice);
tick(2);
eq(session(alice).state, "dormant", "summoning in an unloaded area fails cleanly");
alice.location = { x: 0, y: 64, z: 0 };
world.__unloaded = undefined;
tick(10);
summon(alice);
eq(session(alice).state, "active", "and works again afterwards");
// the target dies in the middle of a barrage
selectAbility(alice, 0);
resetCooldowns(alice);
tick(10);
z1 = mob("minecraft:zombie", 0.5, 64, 3.2, 6);
__test.use(alice);
tick(T.flurry.hits * TIME.barrageBeat + TIME.barrageEndLength + 4);
check(!z1.isValid, "a weak enemy dies during the barrage");
check(z1.__killedBy === alice || z1.__hurtLog.some((h) => h.by === alice.id), "the kill is credited to the owner");
eq(pose(alice), Pose.Idle, "the barrage still finishes cleanly");
// the guardian entity disappears underneath the session (e.g. /kill @e)
session(alice).entity.__valid = false;
world.__entities.delete(session(alice).entity.id);
tick(2);
eq(session(alice).state, "dormant", "a lost guardian leaves the session dormant, not broken");
resetCooldowns(alice);
tick(10);
summon(alice);
eq(session(alice).state, "active", "and can be summoned again");

// ================================================================== switching guardians
begin("switch guardian");
function gesture(p) {
  press(p, InputButton.Sneak);
  press(p, InputButton.Jump);
  release(p, InputButton.Jump);
  release(p, InputButton.Sneak);
}
const lastMessage = (p) => String(p.messages[p.messages.length - 1] ?? "");
cleanupMobs();
resetCooldowns(alice);
alice.__rotation = { x: 0, y: 0 };
tick(10);
selectAbility(alice, 1);
__test.use(alice); // put the lance on cooldown, to see what happens to it across a switch
tick(TIME.lanceLength + 4);
check(session(alice).cooldownLeft("lance", now()) > 0, "the lance is cooling down");
let res2 = __test.runCommand(commands, "astral:guardian", alice, 2);
tick(2);
eq(res2?.status, 0, "/astral:guardian runs");
eq(session(alice).def.id, GUARDIAN, "no switching while a guardian is out");
check(lastMessage(alice).includes("Could not switch"), "and the player is told why");
gesture(alice);
eq(session(alice).state, "desummoning", "sneak+jump still dismisses No.001");
tick(TIME.desummonLength + 2);
eq(session(alice).def.id, GUARDIAN, "the gesture that dismisses does not also switch");
tick(20);
alice.selectedSlotIndex = 5; // an empty slot
gesture(alice);
eq(session(alice).def.id, GUARDIAN, "without the sigil in hand the gesture does nothing");
alice.selectedSlotIndex = 0;
tick(2);
t0 = now();
gesture(alice);
eq(session(alice).def.id, SOVEREIGN, "sneak+jump while dormant binds the next guardian");
eq(alice.getDynamicProperty("astral:guardian"), SOVEREIGN, "the choice is persisted on the player");
eq(alice.sounds.filter((x) => x.tick >= t0 && x.id === "astral.switch").length, 1, "switch sound");
eq(guardians().length + sovereigns().length, 0, "switching does not summon anything");
gesture(alice);
eq(session(alice).def.id, SOVEREIGN, "a bouncing button does not skip a guardian");
tick(4);
check((alice.onScreenDisplay.actionbar ?? "").includes("No.002"), "the action bar confirms the new bond");
for (const ab of sovereign.NoonSovereign.abilities) eq(session(alice).cooldownLeft(ab.id, now()), 0, `No.002 ${ab.id} starts ready`);
tick(16);
gesture(alice);
eq(session(alice).def.id, GUARDIAN, "the catalogue wraps around");
check(session(alice).cooldownLeft("lance", now()) > 0, "cooldowns survive switching away and back");
tick(20);
__test.runCommand(commands, "astral:guardian", alice, 2);
tick(2);
eq(session(alice).def.id, SOVEREIGN, "/astral:guardian 2 binds No.002");
check(lastMessage(alice).includes("NOON SOVEREIGN"), "and says so");
__test.runCommand(commands, "astral:guardian", alice, 7);
tick(2);
eq(session(alice).def.id, SOVEREIGN, "an unknown number changes nothing");
check(lastMessage(alice).includes("Could not switch"), "and is reported");
__test.runCommand(commands, "astral:guardian", alice);
tick(2);
eq(session(alice).def.id, GUARDIAN, "/astral:guardian without a number picks the next one");
__test.runCommand(commands, "astral:guardian", alice);
tick(2);
eq(session(alice).def.id, SOVEREIGN, "and the next");
tick(60);
check((alice.onScreenDisplay.actionbar ?? "").includes("NOON SOVEREIGN"), "dormant HUD names the new guardian");

// ================================================================== No.002 - summon
begin("No.002 summon");
t0 = now();
__test.use(alice);
eq(sovereigns().length, 1, "use summons the Noon Sovereign");
eq(guardians().length, 0, "and not the Sentinel");
const sov2 = sovereigns()[0];
eq(sov2.getProperty("astral:pose"), SPose.Summon, "it appears in its summon pose");
eq(soundsSince(t0, "astral.summon"), 1, "summon sound");
tick(ST.summonLength + 18);
eq(session(alice).state, "active", "No.002 becomes active");
eq(pose(alice), SPose.Idle, "and idles");
check(dist(sov2.location, { x: 0.7, y: 64.5, z: -1.0 }) < 0.1, `it hovers behind the owner's left shoulder (off by ${dist(sov2.location, { x: 0.7, y: 64.5, z: -1.0 }).toFixed(3)})`);
check(particlesSince(t0, "astral:sov_owner_aura") >= 1, "the owner wears the golden aura");
eq(particlesSince(t0, "astral:owner_aura"), 0, "not the Sentinel's violet one");
press(alice, InputButton.Sneak);
const names2 = [];
for (let i = 0; i < 5; i++) {
  __test.use(alice);
  tick(5);
  names2.push(session(alice).ability.name);
}
release(alice, InputButton.Sneak);
eq(names2.join(","), "Zenith Kick,Gnomon Volley,Obelisk Fall,HIGH NOON,Sunstorm", "sneak+use cycles the Sovereign's five abilities");
tick(6);

// ================================================================== No.002 - follow-up attack
begin("No.002 basic attack");
z1 = mob("minecraft:zombie", 0, 64, 2.5);
t0 = now();
__test.melee(alice, z1, 1);
eq(pose(alice), SPose.AttackR, "the Sovereign strikes along");
tick(ST.attackImpact + 1);
eq(hp(z1), 19 - S.basic.damage, "follow-up damage");
check(particlesSince(t0, "astral:sov_hit_spark") >= 1, "golden hit sparks");
tick(ST.attackLength + 4);
eq(pose(alice), SPose.Idle, "idle after the blow");
cleanupMobs();

// ================================================================== No.002 - 1 Sunstorm
begin("No.002 sunstorm");
selectAbility(alice, 0);
z1 = mob("minecraft:zombie", 0.5, 64, 3.2, 200);
let spared = mob("minecraft:villager_v2", -0.3, 64, 3.0);
t0 = now();
__test.use(alice);
eq(pose(alice), SPose.Barrage, "barrage pose");
eq(soundsSince(t0, "astral.sov_barrage_voice"), 1, "the Sovereign's own barrage cry");
eq(soundsSince(t0, "astral.barrage_voice"), 0, "not the Sentinel's");
tick(S.sunstorm.hits * ST.barrageBeat + 1);
eq(hp(z1), 200 - S.sunstorm.hits * S.sunstorm.damage, "every blow of the storm counts");
eq(pose(alice), SPose.BarrageEnd, "finisher pose");
eq(soundsSince(t0, "astral.sov_barrage_end_voice"), 1, "finisher shout");
tick(ST.barrageEndImpact + 1);
eq(hp(z1), 200 - S.sunstorm.hits * S.sunstorm.damage - S.sunstorm.finisher, "finisher damage");
check(z1.__knockbacks.some((k) => k.y > 0.5), "the finisher launches the target");
eq(hp(spared), 20, "villagers are spared");
tick(ST.barrageEndLength);
eq(pose(alice), SPose.Idle, "idle after the storm");
check(session(alice).cooldownLeft("sunstorm", now()) > 150, "Sunstorm has its own cooldown");
eq(session(alice).cooldownLeft("kick", now()), 0, "which does not touch the other abilities");
cleanupMobs();
tick(10);

// ================================================================== No.002 - 2 Zenith Kick
begin("No.002 kick");
selectAbility(alice, 1);
z1 = mob("minecraft:zombie", 0, 64, 3, 40);
spared = mob("minecraft:villager_v2", 0.6, 64, 3.2);
t0 = now();
__test.use(alice);
eq(pose(alice), SPose.Kick, "kick pose");
eq(soundsSince(t0, "astral.sov_kick_swing"), 1, "kick whoosh");
tick(ST.kickImpact - 1);
eq(hp(z1), 40, "nothing lands before the impact frame");
tick(2);
eq(hp(z1), 40 - S.kick.damage, "the kick lands on its impact frame");
check(z1.__knockbacks.some((k) => Math.hypot(k.x, k.z) > 2 && k.z > 0 && k.y > 0.5), "and sends the target flying away from the owner");
eq(soundsSince(t0, "astral.sov_kick_hit"), 1, "impact sound");
check(particlesSince(t0, "astral:sov_shock_ring") >= 1, "shock ring");
eq(hp(spared), 20, "villagers are spared");
tick(10);
check(z1.location.z > 4, "the target really moves");
tick(ST.kickLength);
eq(pose(alice), SPose.Idle, "idle after the kick");
check(session(alice).cooldownLeft("kick", now()) > 60, "Zenith Kick has its own cooldown");
cleanupMobs();
tick(10);

// ================================================================== No.002 - 3 Gnomon Volley
begin("No.002 volley");
selectAbility(alice, 2);
let v1 = mob("minecraft:zombie", 0, 64, 8);
const v2 = mob("minecraft:zombie", -1.66, 64, 7.83); // on the path of the shard thrown 12 degrees to the side
spared = mob("minecraft:villager_v2", 1.66, 64, 7.83);
ow.__walls.push({ axis: "z", at: 14 });
t0 = now();
__test.use(alice);
eq(pose(alice), SPose.Volley, "throwing pose");
eq(soundsSince(t0, "astral.sov_blade_throw"), 1, "throw sound");
eq(shards().length, 0, "nothing leaves the hand before the release frame");
tick(ST.volleyRelease + 1);
eq(shards().length, S.volley.shards, "seven shards fly");
eq(new Set(shards().map((x) => x.__velocity.x.toFixed(3))).size, S.volley.shards, "in a fan");
for (const x of shards()) close(Math.hypot(x.__velocity.x, x.__velocity.y, x.__velocity.z), S.volley.speed, 1e-6, "shard speed");
tick(7);
eq(hp(v1), 20 - S.volley.damage, "the centre shard strikes the enemy ahead");
eq(hp(v2), 20 - S.volley.damage, "a side shard strikes the enemy beside it");
eq(hp(spared), 20, "a volley never harms a villager");
check(soundsSince(t0, "astral.sov_blade_hit") >= 2, "blade impacts");
tick(8);
eq(shards().length, 0, "shards that reach a wall are gone");
check(soundsSince(t0, "astral.sov_blade_hit") >= 5, "and clatter against it");
tick(ST.volleyLength);
eq(pose(alice), SPose.Idle, "idle after the throw");
check(session(alice).cooldownLeft("volley", now()) > 60, "Gnomon Volley has its own cooldown");
ow.__walls.length = 0;
cleanupMobs();
// nothing in the way: constant speed, then they expire
resetCooldowns(alice);
tick(12);
__test.use(alice);
tick(ST.volleyRelease + 1);
const centre = shards().find((x) => Math.abs(x.__velocity.x) < 1e-6);
const startZ = centre.location.z;
tick(20);
close(centre.location.z - startZ, 20 * S.volley.speed, 0.01, "shards keep a constant speed (drag is cancelled)");
tick(S.volley.lifetime);
eq(shards().length, 0, "shards expire after their lifetime");
// a server that ignores scripted impulses: the shards are moved by hand instead
resetCooldowns(alice);
tick(12);
v1 = mob("minecraft:zombie", 0, 64, 16);
__test.use(alice);
tick(ST.volleyRelease + 1);
for (const x of shards()) {
  x.__ignoreImpulse = true;
  x.__velocity = { x: 0, y: 0, z: 0 };
}
tick(16);
eq(hp(v1), 20 - S.volley.damage, "shards still arrive when the engine will not carry them");
tick(S.volley.lifetime);
eq(shards().length, 0, "and still expire");
cleanupMobs();
resetCooldowns(alice);
tick(12);

// ================================================================== No.002 - 4 Obelisk Fall
begin("No.002 obelisk");
selectAbility(alice, 3);
const o1 = mob("minecraft:zombie", 0, 64, 10, 40);
const o2 = mob("minecraft:zombie", 2.5, 64, 10, 40);
const o3 = mob("minecraft:zombie", 6, 64, 10, 40);
spared = mob("minecraft:villager_v2", -1, 64, 10);
alice.__lookAt({ x: 0, y: 64.9, z: 10 });
t0 = now();
__test.use(alice);
eq(pose(alice), SPose.Decree, "decree pose");
eq(soundsSince(t0, "astral.sov_obelisk_voice"), 1, "the decree is spoken");
eq(obelisks().length, 0, "the sky is still empty");
tick(ST.decreeDrop + 1);
eq(obelisks().length, 1, "an obelisk appears");
check(dist(obelisks()[0].location, { x: 0, y: 64, z: 10 }) < 0.01, "above the enemy the owner looks at");
eq(soundsSince(t0, "astral.sov_obelisk_fall"), 1, "falling sound");
eq(hp(o1), 40, "nobody is hurt while it falls");
tick(ST.decreeImpact - ST.decreeDrop);
eq(hp(o1), 40 - S.obelisk.damage, "full damage under the obelisk");
eq(hp(o2), 40 - S.obelisk.edgeDamage, "reduced damage at the edge");
eq(hp(o3), 40, "nothing outside the radius");
eq(hp(spared), 20, "villagers are spared");
check(o2.__knockbacks.some((k) => k.x > 1), "bystanders are thrown outwards");
check(!!o1.getEffect("slowness"), "survivors are staggered");
eq(soundsSince(t0, "astral.sov_obelisk_impact"), 1, "impact sound");
check(particlesSince(t0, "astral:obelisk_dust") >= 1, "dust cloud");
tick(ST.decreeLength - ST.decreeImpact + 1);
eq(pose(alice), SPose.Idle, "idle after the decree");
eq(obelisks().length, 1, "the monument stands for a moment");
tick(70);
eq(obelisks().length, 0, "then it is gone");
check(session(alice).cooldownLeft("obelisk", now()) > 300, "Obelisk Fall has its own cooldown");
cleanupMobs();
// no enemy in sight: it lands where the owner's gaze meets the ground
resetCooldowns(alice);
tick(12);
ow.__walls.push({ axis: "y", at: 64 });
alice.__lookAt({ x: 0, y: 64, z: 8 });
__test.use(alice);
tick(ST.decreeDrop + 1);
check(obelisks().length === 1 && dist(obelisks()[0].location, { x: 0, y: 64, z: 8 }) < 0.05, "aimed at the ground, the obelisk lands on that spot");
tick(100);
ow.__walls.length = 0;
alice.__rotation = { x: 0, y: 0 };
resetCooldowns(alice);
tick(12);

// ================================================================== No.002 - U HIGH NOON
begin("No.002 time stop");
selectAbility(alice, 4);
const marcher = mob("minecraft:zombie", 0, 64, 6, 40);
marcher.__ai = (e) => {
  e.__velocity = { x: 0, y: 0, z: -0.05 };
};
t0 = now();
__test.use(alice);
eq(pose(alice), SPose.TimestopCast, "cast pose");
eq(soundsSince(t0, "astral.sov_timestop_voice"), 1, "the announcement is spoken");
tick(ST.timestopCastImpact + 1);
const noon = freeze.zoneOf(alice.id);
check(!!noon, "time stops when the cast lands");
eq(noon.endTick - (t0 + ST.timestopCastImpact), 180, "HIGH NOON lasts nine seconds");
eq(S.timestop.duration, 180, "as configured");
eq(soundsSince(t0, "astral.sov_timestop_start"), 1, "time-stop sound");
eq(soundsSince(t0, "astral.timestop_start"), 0, "not the Sentinel's");
check(alice.__commands.some((c) => c === "fog @s push astral:noon_fog astral_ts"), "the world turns to gilded haze");
check(alice.__fades > 0, "with a flash");
check(ow.particles.some((p) => p.tick >= t0 && p.id === "astral:sov_timestop_wave" && p.vars?.["variable.radius"] === S.timestop.radius), "golden shock wave carries the radius");
eq(session(alice).entity.getProperty("astral:ts_active"), true, "the Sovereign shows the stopped-time state");
tick(ST.timestopCastLength - ST.timestopCastImpact + 4);
check((alice.onScreenDisplay.actionbar ?? "").includes("TIME STOPPED"), "HUD counts the stopped time down");
const marcherAt = { ...marcher.location };
// blades thrown into stopped time
selectAbility(alice, 2);
__test.use(alice);
tick(ST.volleyRelease + 1);
eq(shards().length, S.volley.shards, "shards are thrown in stopped time");
tick(14);
eq(shards().length, S.volley.shards, "none of them is lost");
const hung = shards().map((x) => ({ x, at: { ...x.location } }));
tick(30);
check(hung.every((h) => h.x.isValid && dist(h.x.location, h.at) < 0.01), "every shard hangs motionless in the air");
const waiting = hung.find((h) => Math.abs(h.at.x) < 0.05);
check(!!waiting && waiting.at.z > 2.5 && waiting.at.z < marcher.location.z, `the centre shard waits just short of the frozen enemy (z=${waiting?.at.z.toFixed(2)})`);
check(hung.filter((h) => h.at.z > 6).length >= 4, "the others fly on a little before time catches them");
eq(hp(marcher), 40, "the frozen enemy is not struck yet");
check(dist(marcher.location, marcherAt) < 0.06, "and does not move");
eq(alice.sounds.filter((x) => x.tick >= t0 && x.id === "astral.sov_timestop_ambience").length, 1, "the nine-second ambience plays exactly once");
tick(noon.endTick - now() + 1);
check(!freeze.zoneOf(alice.id), "time moves again after nine seconds");
eq(soundsSince(t0, "astral.sov_timestop_end"), 1, "time-resumes sound");
eq(soundsSince(t0, "astral.sov_timestop_end_voice"), 1, "the Sovereign announces it");
check(alice.stopped.includes("astral.sov_timestop_ambience"), "the ambience is cut");
check(!alice.__fog.includes("astral_ts"), "the haze lifts");
eq(session(alice).entity.getProperty("astral:ts_active"), false, "stopped-time state cleared");
eq(pose(alice), SPose.Resume, "the Sovereign relaxes");
tick(4);
eq(hp(marcher), 40 - S.volley.damage, "the waiting shard strikes the moment time moves");
tick(S.volley.lifetime + 4);
eq(shards().length, 0, "and the rest fly on and expire");
eq(pose(alice), SPose.Idle, "idle again");
check(session(alice).cooldownLeft("timestop", now()) > 1500, "the ultimate has the longest cooldown");
check(session(alice).cooldownLeft("timestop", now()) > T.timestop.cooldown, "longer than No.001's");
cleanupMobs();
resetCooldowns(alice);
tick(12);

// ================================================================== both guardians at once
begin("two guardians");
const carol = __test.join("Carol", ow, { x: 5, y: 64, z: 0 });
tick(2);
eq(carol.__inv.getItem(0)?.typeId, SIGIL, "a new player still receives the sigil");
eq(session(carol)?.def.id ?? framework.list()[0].id, GUARDIAN, "and starts with No.001");
summon(carol);
eq(guardians().length, 1, "Carol's Sentinel is out");
eq(sovereigns().length, 1, "next to Alice's Sovereign");
tick(8);
check((carol.onScreenDisplay.actionbar ?? "").includes("Thousand Ticks"), "Carol's HUD shows the Sentinel's abilities");
check((alice.onScreenDisplay.actionbar ?? "").includes("Gnomon Volley"), "Alice's HUD shows the Sovereign's");
// each time stop keeps its own length
world.gameRules.pvp = false;
selectAbility(alice, 4);
selectAbility(carol, 4);
__test.use(alice);
__test.use(carol);
tick(Math.max(ST.timestopCastImpact, TIME.timestopCastImpact) + 2);
const zoneA = freeze.zoneOf(alice.id);
const zoneC = freeze.zoneOf(carol.id);
check(!!zoneA && !!zoneC, "both stop time at once");
eq(zoneA.endTick - zoneA.startTick, S.timestop.duration, "No.002's stop lasts 180 ticks");
eq(zoneC.endTick - zoneC.startTick, T.timestop.duration, "No.001's stop still lasts 100 ticks");
tick(zoneC.endTick - now() + 2);
check(!freeze.zoneOf(carol.id) && !!freeze.zoneOf(alice.id), "the shorter stop ends first, the longer one carries on");
check(alice.__fog.includes("astral_ts"), "Alice's haze stays while her stop lasts");
tick(zoneA.endTick - now() + 2);
check(!alice.__fog.includes("astral_ts") && !carol.__fog.includes("astral_ts"), "all fog is lifted in the end");
eq(alice.__fog.length + carol.__fog.length, 0, "no fog setting is left behind");
world.gameRules.pvp = true;
tick(ST.resumeLength + 4);
// stray helper entities are swept; tracked ones are not
new Entity("astral:sun_shard", ow, { x: 30, y: 64, z: 30 });
resetCooldowns(alice);
tick(12);
selectAbility(alice, 3);
alice.__lookAt({ x: 0, y: 64, z: 8 });
ow.__walls.push({ axis: "y", at: 64 });
const sweepAt = Math.ceil((now() + 1) / CONFIG.sweepInterval) * CONFIG.sweepInterval;
tick(sweepAt - now() - ST.decreeDrop - 3);
__test.use(alice);
tick(ST.decreeDrop + 5);
eq(shards().length, 0, "a stray helper entity is swept away");
eq(obelisks().length, 1, "a tracked one is left alone");
ow.__walls.length = 0;
alice.__rotation = { x: 0, y: 0 };
tick(100);
// leaving with blades in the air
resetCooldowns(alice);
tick(12);
selectAbility(alice, 2);
__test.use(alice);
tick(ST.volleyRelease + 2);
eq(shards().length, S.volley.shards, "blades in the air");
__test.leave(alice);
tick(2);
eq(shards().length, 0, "a leaving player's blades vanish");
eq(sovereigns().length, 0, "and so does their guardian");
eq(guardians().length, 1, "the other player's guardian is unaffected");
eq(session(carol).state, "active", "and still active");

// ================================================================== report
console.warn = realWarn;
fs.rmSync(tmp, { recursive: true, force: true });
const problems = [...failures, ...__issues.map((i) => `[mock] ${i}`), ...warnings.map((w) => `[console.warn] ${w}`)];
if (problems.length) {
  console.error(`SMOKE TEST FAILED: ${problems.length} problem(s), ${passed} assertion(s) passed`);
  for (const p of problems.slice(0, 60)) console.error("  - " + p);
  process.exit(1);
}
console.log(`smoke test passed: ${passed} assertions, 0 API issues, 0 script warnings`);
