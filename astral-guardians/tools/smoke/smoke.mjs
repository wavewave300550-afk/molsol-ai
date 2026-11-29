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
const blocks = {};
for (const f of walk(path.join(BP, "blocks"))) {
  const b = readJson(f)["minecraft:block"];
  blocks[b.description.identifier] = { components: Object.keys(b.components) };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "astral-smoke-"));
const dataPath = path.join(tmp, "data.json");
fs.writeFileSync(dataPath, JSON.stringify({ effects, particles, sounds: Object.keys(soundDefs), fogs, entities, items, blocks }));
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
const mender = await import(pathToFileURL(path.join(tmp, "scripts", "guardians", "dawn_mender", "index.js")).href);
const { Pose: MPose, TIME: MT } = await import(pathToFileURL(path.join(tmp, "scripts", "guardians", "dawn_mender", "poses.js")).href);
const { ledger, CAGE_BLOCK } = await import(pathToFileURL(path.join(tmp, "scripts", "framework", "ledger.js")).href);
const M = mender.TUNING;
const lamplighter = await import(pathToFileURL(path.join(tmp, "scripts", "guardians", "dusk_lamplighter", "index.js")).href);
const { Pose: LPose, TIME: LT } = await import(pathToFileURL(path.join(tmp, "scripts", "guardians", "dusk_lamplighter", "poses.js")).href);
const { rewind } = await import(pathToFileURL(path.join(tmp, "scripts", "framework", "rewind.js")).href);
const L = lamplighter.TUNING;
const warden = await import(pathToFileURL(path.join(tmp, "scripts", "guardians", "vernal_warden", "index.js")).href);
const { Pose: WPose, TIME: WT } = await import(pathToFileURL(path.join(tmp, "scripts", "guardians", "vernal_warden", "poses.js")).href);
const W = warden.TUNING;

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
const WARDEN = "astral:vernal_warden";
const wardens = (dim = ow) => dim.__all().filter((e) => e.typeId === WARDEN);
const sproutlings = () => ow.__all().filter((e) => e.typeId === "astral:sproutling");
const brambles = () => ow.__all().filter((e) => e.typeId === "astral:bramble");
const blooms = () => ow.__all().filter((e) => e.typeId === "astral:thornbloom");
const LAMP = "astral:dusk_lamplighter";
const lamps = (dim = ow) => dim.__all().filter((e) => e.typeId === LAMP);
const moths = () => ow.__all().filter((e) => e.typeId === "astral:cinder_moth");
const bubbles = () => ow.__all().filter((e) => e.typeId === "astral:haze_bubble");
const MENDER = "astral:dawn_mender";
const menders = (dim = ow) => dim.__all().filter((e) => e.typeId === MENDER);
const fragments = () => ow.__all().filter((e) => e.typeId === "astral:fragment");
const groundItems = (typeId) => ow.__all().filter((e) => e.typeId === "minecraft:item" && e.__item && e.__item.typeId === typeId);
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
  for (const e of ow.__all()) if (!(e instanceof Player) && !e.__families.has("astral_guardian")) {
    e.__valid = false;
    world.__entities.delete(e.id);
  }
}

// ================================================================== boot
begin("boot");
eq(__issues.length, 0, "no API use during early execution");
const commands = __test.boot();
check(commands.some((c) => c.def.name === "astral:sigil"), "custom command astral:sigil registered");
check(!commands.some((c) => c.def.name === "astral:guardian"), "guardians are chosen by their sigils, not by a command");
const SIGILS = ["astral:sigil", "astral:sigil_noon", "astral:sigil_dawn", "astral:sigil_dusk", "astral:sigil_vernal"];
eq(framework.list().map((d) => framework.itemOf(d)).join(","), SIGILS.join(","), "every guardian has its own controller item");
/** Put the sigil of guardian No.n into the player's hand (a fresh player holds them in slots 0-3). */
const equip = (p, n) => {
  p.selectedSlotIndex = n - 1;
  tick(2);
};
eq(framework.list().length, 5, "five guardians registered");
eq(framework.list()[4].id, WARDEN, "No.005 is the Vernal Warden");
for (const [name, id] of Object.entries(warden.VernalWarden.sounds)) check(id in soundDefs, `No.005 sound for ${name} exists`);
eq(framework.list()[3].id, LAMP, "No.004 is the Dusk Lamplighter");
for (const [name, id] of Object.entries(lamplighter.DuskLamplighter.sounds)) check(id in soundDefs, `No.004 sound for ${name} exists`);
eq(framework.list()[2].id, MENDER, "No.003 is the Dawn Mender");
for (const [name, id] of Object.entries(mender.DawnMender.sounds)) check(id in soundDefs, `No.003 sound for ${name} exists`);
eq(framework.list()[0].id, GUARDIAN, "No.001 is the Midnight Sentinel");
eq(framework.list()[1].id, SOVEREIGN, "No.002 is the Noon Sovereign");
for (const [name, id] of Object.entries(sentinel.MidnightSentinel.sounds)) check(id in soundDefs, `sound for ${name} exists`);
for (const [name, id] of Object.entries(sovereign.NoonSovereign.sounds)) check(id in soundDefs, `No.002 sound for ${name} exists`);

// ================================================================== first join
begin("join");
const alice = __test.join("Alice", ow, { x: 0, y: 64, z: 0 });
tick(2);
eq(alice.__inv.getItem(0)?.typeId, SIGIL, "new player receives the sigil");
eq([0, 1, 2, 3, 4].map((i) => alice.__inv.getItem(i)?.typeId).join(","), SIGILS.join(","), "one sigil for each guardian");
check(alice.messages.length === 1, "new player gets one explanatory message");
__test.respawn(alice);
tick(2);
eq(alice.__inv.slots.filter((s) => s && s.typeId === SIGIL).length, 1, "the sigil is only given once");

// ================================================================== HUD while dormant
begin("hud dormant");
alice.selectedSlotIndex = 8; // an empty slot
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
// while a guardian is out, another guardian's sigil is refused
alice.selectedSlotIndex = 1;
t0 = now();
__test.use(alice);
tick(5);
eq(session(alice).def.id, GUARDIAN, "no switching while a guardian is out");
eq(sovereigns().length, 0, "the other guardian is not summoned on top of it");
check((alice.onScreenDisplay.actionbar ?? "").includes("Dismiss MIDNIGHT SENTINEL first"), "and the player is told why");
eq(alice.sounds.filter((x) => x.tick >= t0 && x.id === "astral.deny").length, 1, "with the deny sound");
gesture(alice);
eq(session(alice).state, "desummoning", "sneak+jump dismisses whichever sigil is in hand");
tick(TIME.desummonLength + 2);
alice.selectedSlotIndex = 0;
tick(20);
gesture(alice);
eq(session(alice).def.id, GUARDIAN, "sneak+jump never switches guardians");
alice.selectedSlotIndex = alice.__inv.slots.findIndex((x) => !x); // an empty slot
tick(4);
eq(session(alice).def.id, GUARDIAN, "an empty hand changes nothing");
equip(alice, 2);
eq(session(alice).def.id, SOVEREIGN, "holding the Noon Sigil selects No.002");
eq(alice.getDynamicProperty("astral:guardian"), SOVEREIGN, "the choice is persisted on the player");
eq(guardians().length + sovereigns().length, 0, "selecting does not summon anything");
for (const ab of sovereign.NoonSovereign.abilities) eq(session(alice).cooldownLeft(ab.id, now()), 0, `No.002 ${ab.id} starts ready`);
equip(alice, 3);
eq(session(alice).def.id, MENDER, "the Dawn Sigil selects No.003");
equip(alice, 4);
eq(session(alice).def.id, LAMP, "the Dusk Sigil selects No.004");
equip(alice, 1);
eq(session(alice).def.id, GUARDIAN, "the Midnight Sigil selects No.001 again");
check(session(alice).cooldownLeft("lance", now()) > 0, "cooldowns survive switching away and back");
// /astral:sigil <number> hands out one sigil
const noonBefore = alice.__inv.slots.filter((x) => x && x.typeId === "astral:sigil_noon").length;
let res2 = __test.runCommand(commands, "astral:sigil", alice, 2);
tick(2);
eq(res2?.status, 0, "/astral:sigil 2 succeeds");
eq(alice.__inv.slots.filter((x) => x && x.typeId === "astral:sigil_noon").length, noonBefore + 1, "and hands out exactly the Noon Sigil");
check(lastMessage(alice).includes("NOON SOVEREIGN"), "naming its guardian");
res2 = __test.runCommand(commands, "astral:sigil", alice, 9);
eq(res2?.status, 1, "an unknown number is refused");
equip(alice, 2);
tick(60);
check((alice.onScreenDisplay.actionbar ?? "").includes("NOON SOVEREIGN"), "dormant HUD names the guardian of the sigil in hand");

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

// ================================================================== No.003 - bind and summon
begin("No.003 summon");
const setBlocks = (x0, x1, y0, y1, z0, z1, id) => {
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) ow.__setBlock(x, y, z, id);
};
const blockAt = (x, y, z) => ow.__blockId(x, y, z);
const cageCount = () => [...ow.__blocks.values()].filter((p) => p.type.id === CAGE_BLOCK).length;
const lay = (typeId, amount, x, y, z) => {
  const e = new Entity("minecraft:item", ow, { x, y, z });
  e.__item = new ItemStack(typeId, amount);
  return e;
};
const hud = (p) => p.onScreenDisplay.actionbar ?? "";
cleanupMobs();
gesture(carol);
tick(TIME.desummonLength + 30);
carol.location = { x: 0, y: 64, z: 0 };
carol.__rotation = { x: 0, y: 0 };
tick(2);
eq(session(carol).def.id, GUARDIAN, "Carol is still on No.001");
carol.selectedSlotIndex = 2; // she takes the Dawn Sigil and uses it in the same instant
t0 = now();
__test.use(carol);
eq(session(carol).def.id, MENDER, "using another guardian's sigil while nothing is out selects it ...");
eq(menders().length, 1, "... and summons it with the same press");
eq(guardians().length + sovereigns().length, 0, "and nothing else");
eq(menders()[0].getProperty("astral:pose"), MPose.Summon, "summon pose");
tick(MT.summonLength + 18);
eq(session(carol).state, "active", "No.003 becomes active");
eq(pose(carol), MPose.Idle, "and idles");
check(dist(menders()[0].location, { x: -0.75, y: 64.4, z: -1.0 }) < 0.1, "it hovers behind the owner's right shoulder");
check(particlesSince(t0, "astral:mnd_owner_aura") >= 1, "the owner wears the rose-gold aura");
eq(particlesSince(t0, "astral:owner_aura") + particlesSince(t0, "astral:sov_owner_aura"), 0, "and no other guardian's");
press(carol, InputButton.Sneak);
const names3 = [];
for (let i = 0; i < 5; i++) {
  __test.use(carol);
  tick(5);
  names3.push(session(carol).ability.name);
}
release(carol, InputButton.Sneak);
eq(names3.join(","), "Mending Touch,As It Was,Homecoming,KEYSTONE,Dawn Chorus", "sneak+use cycles the Mender's five abilities");
tick(6);

// ================================================================== No.003 - 1 Dawn Chorus
begin("No.003 chorus");
z1 = mob("minecraft:zombie", 0.5, 64, 3.2, 200);
t0 = now();
__test.use(carol);
eq(pose(carol), MPose.Barrage, "barrage pose");
eq(soundsSince(t0, "astral.mnd_barrage_voice"), 1, "the Mender's own barrage cry");
eq(soundsSince(t0, "astral.barrage_voice") + soundsSince(t0, "astral.sov_barrage_voice"), 0, "nobody else's");
tick(M.chorus.hits * MT.barrageBeat + 1);
eq(hp(z1), 200 - M.chorus.hits * M.chorus.damage, "every blow of the chorus counts");
eq(pose(carol), MPose.BarrageEnd, "finisher pose");
eq(soundsSince(t0, "astral.mnd_barrage_end_voice"), 1, "finisher shout");
tick(MT.barrageEndImpact + 1);
eq(hp(z1), 200 - M.chorus.hits * M.chorus.damage - M.chorus.finisher, "finisher damage");
check(particlesSince(t0, "astral:mnd_hit_spark") >= 20, "rose-gold sparks");
tick(MT.barrageEndLength);
eq(pose(carol), MPose.Idle, "idle after the chorus");
check(session(carol).cooldownLeft("chorus", now()) > 150, "Dawn Chorus has its own cooldown");
cleanupMobs();
tick(10);

// ================================================================== No.003 - 2 Mending Touch
begin("No.003 mend");
selectAbility(carol, 1);
carol.__health.currentValue = 8;
__test.use(carol);
tick(5);
check(!session(carol).action, "with nobody else around there is nothing to mend");
eq(hp(carol), 8, "the owner is not healed");
eq(session(carol).cooldownLeft("mend", now()), 0, "a refused cast costs no cooldown");
check(hud(carol).includes("cannot mend you"), "and the action bar says why");
tick(40);
const pet = mob("minecraft:wolf", 2, 64, -1);
pet.__health.currentValue = 3;
const stranger = mob("minecraft:zombie", -2, 64, -1, 20); // an enemy close by is not picked on its own
stranger.__health.currentValue = 2;
t0 = now();
__test.use(carol);
eq(pose(carol), MPose.Mend, "mending pose");
tick(MT.mendImpact - 1);
eq(hp(pet), 3, "nothing happens before the touch");
tick(2);
eq(hp(pet), 8, "a hurt pet nearby is healed (up to its maximum)");
check(!!pet.getEffect("regeneration"), "and keeps regenerating");
eq(hp(stranger), 2, "enemies are not healed unless the owner aims at them");
eq(hp(carol), 8, "the owner is never healed");
eq(soundsSince(t0, "astral.mnd_mend"), 1, "mending sound");
check(particlesSince(t0, "astral:mnd_mend") >= 1, "mending motes");
tick(MT.mendLength);
eq(pose(carol), MPose.Idle, "idle after mending");
check(session(carol).cooldownLeft("mend", now()) > 100, "Mending Touch has its own cooldown");
cleanupMobs();
resetCooldowns(carol);
tick(12);
// whoever the owner looks at is mended - even the undead, who are harmed by healing potions
z1 = mob("minecraft:zombie", 0, 64, 5, 20);
z1.__health.currentValue = 5;
carol.__lookAt({ x: 0, y: 64.9, z: 5 });
__test.use(carol);
tick(MT.mendImpact + 1);
eq(hp(z1), 5 + M.mend.heal, "the creature the owner aims at is healed by the full amount");
check(z1.__hurtLog.length === 0, "and not hurt in any way");
tick(MT.mendLength);
cleanupMobs();
resetCooldowns(carol);
tick(12);
// another player
const dave = __test.join("Dave", ow, { x: 0, y: 64, z: 4 });
tick(2);
dave.__health.currentValue = 6;
carol.__lookAt({ x: 0, y: 64.9, z: 4 });
__test.use(carol);
tick(MT.mendImpact + 1);
eq(hp(dave), 6 + M.mend.heal, "another player is healed");
eq(hp(carol), 8, "still not the owner");
tick(MT.mendLength);
carol.__health.currentValue = 20;
dave.location = { x: -8, y: 64, z: -8 };
carol.__rotation = { x: 0, y: 0 };
resetCooldowns(carol);
tick(12);

// ================================================================== No.003 - 3 As It Was
begin("No.003 rebuild");
selectAbility(carol, 2);
__test.use(carol);
tick(5);
check(!session(carol).action, "with nothing broken the ability does not start");
check(hud(carol).includes("Nothing broken"), "and says so");
eq(session(carol).cooldownLeft("rebuild", now()), 0, "no cooldown is spent");
tick(40);
const COBBLE = "minecraft:cobblestone";
setBlocks(-1, 0, 64, 65, 4, 4, "minecraft:stone");
ow.__setBlock(1, 64, 4, "minecraft:glass");
ow.__setBlock(3, 64, 4, "minecraft:chest");
const ledgerBefore = ledger.size;
const dropA = __test.breakBlock(carol, { x: -1, y: 64, z: 4 }, [{ typeId: COBBLE }], true); // drop seen before the block event
const dropB = __test.breakBlock(carol, { x: 0, y: 64, z: 4 }, [{ typeId: COBBLE }], false); // ... and after it
__test.breakBlock(carol, { x: 1, y: 64, z: 4 }, []); // glass leaves nothing
__test.breakBlock(carol, { x: 3, y: 64, z: 4 }, [{ typeId: "minecraft:chest" }]);
eq(ledger.size - ledgerBefore, 3, "three broken blocks are remembered; the chest is not");
tick(5);
// the owner pockets one of the two cobblestones
dropA[0].__valid = false;
world.__entities.delete(dropA[0].id);
carol.__inv.setItem(6, new ItemStack(COBBLE, 1));
t0 = now();
__test.use(carol);
eq(pose(carol), MPose.Rebuild, "rebuilding pose");
eq(soundsSince(t0, "astral.mnd_rebuild_cast"), 1, "gathering sound");
tick(MT.rebuildStart + 1);
check(ow.particles.some((p) => p.tick >= t0 && p.id === "astral:mnd_fragment" && p.vars?.["variable.speed"] > 0 && p.vars?.["variable.life"] > 0
  && Math.abs(Math.hypot(p.vars["variable.dx"], p.vars["variable.dy"], p.vars["variable.dz"]) - 1) < 1e-6),
  "debris flies towards the gaps (with a direction and a speed)");
eq(blockAt(0, 64, 4), "minecraft:air", "a block is not back before its pieces arrive");
tick(MT.rebuildLength);
eq(blockAt(-1, 64, 4), "minecraft:stone", "the first stone is back");
eq(blockAt(0, 64, 4), "minecraft:stone", "the second stone is back");
eq(blockAt(1, 64, 4), "minecraft:glass", "the glass is back");
eq(blockAt(3, 64, 4), "minecraft:air", "the chest is not rebuilt");
check(!dropB[0].isValid, "the cobblestone on the ground went back into its block");
eq(carol.__inv.getItem(6), undefined, "the cobblestone in the owner's pocket went back into its block");
eq(groundItems(COBBLE).length, 0, "no cobblestone is left over: nothing was duplicated");
check(particlesSince(t0, "astral:mnd_seam") >= 3, "each block seals with a flash");
check(soundsSince(t0, "astral.mnd_restore") >= 1, "restore sound");
check(hud(carol).includes("3 blocks restored"), "the action bar reports the result");
eq(pose(carol), MPose.Idle, "idle after rebuilding");
check(session(carol).cooldownLeft("rebuild", now()) > 200, "As It Was has its own cooldown");
eq(ledger.size, ledgerBefore, "restored blocks leave the ledger");
// a restored block that is broken again is not remembered a second time
__test.breakBlock(carol, { x: -1, y: 64, z: 4 }, [{ typeId: COBBLE }]);
eq(ledger.size, ledgerBefore, "a block can be restored only once per break");
for (const e of groundItems(COBBLE)) {
  e.__valid = false;
  world.__entities.delete(e.id);
}
// the pieces are gone: the block stays broken
const lost = __test.breakBlock(carol, { x: -1, y: 65, z: 4 }, [{ typeId: COBBLE }]);
lost[0].__valid = false;
world.__entities.delete(lost[0].id);
resetCooldowns(carol);
tick(45);
__test.use(carol);
tick(MT.rebuildLength + 2);
eq(blockAt(-1, 65, 4), "minecraft:air", "without its pieces a block cannot be restored");
check(hud(carol).includes("pieces are missing"), "and the owner is told");
// ... until the pieces are supplied: one is taken out of a larger stack
const pile = lay(COBBLE, 5, 3.5, 64.2, 2.5);
resetCooldowns(carol);
tick(45);
__test.use(carol);
tick(MT.rebuildLength + 2);
eq(blockAt(-1, 65, 4), "minecraft:stone", "with the pieces on the ground it is restored");
check(!pile.isValid, "the stack it took from is replaced");
eq(groundItems(COBBLE).reduce((n, e) => n + e.__item.amount, 0), 4, "by a stack with exactly one less");
for (const e of groundItems(COBBLE)) {
  e.__valid = false;
  world.__entities.delete(e.id);
}
// blocks destroyed by an explosion are remembered too
setBlocks(5, 7, 64, 64, 4, 4, "minecraft:dirt");
const blown = __test.explodeBlocks(ow, [{ x: 5, y: 64, z: 4 }, { x: 6, y: 64, z: 4 }, { x: 7, y: 64, z: 4 }], () => ({ typeId: "minecraft:dirt" }));
eq(blown.length, 3, "the explosion left three drops");
tick(4);
resetCooldowns(carol);
tick(45);
__test.use(carol);
tick(MT.rebuildLength + 2);
check([5, 6, 7].every((x) => blockAt(x, 64, 4) === "minecraft:dirt"), "exploded blocks are restored");
eq(groundItems("minecraft:dirt").length, 0, "and their drops are used up");
// a cell that has been built over is left alone
setBlocks(5, 5, 65, 65, 4, 4, "minecraft:stone");
const over = __test.breakBlock(carol, { x: 5, y: 65, z: 4 }, [{ typeId: COBBLE }]);
ow.__setBlock(5, 65, 4, "minecraft:oak_planks");
resetCooldowns(carol);
tick(45);
__test.use(carol);
tick(MT.rebuildLength + 2);
eq(blockAt(5, 65, 4), "minecraft:oak_planks", "a block placed in the gap is not overwritten");
check(over[0].isValid, "and the pieces stay on the ground");
over[0].__valid = false;
world.__entities.delete(over[0].id);
resetCooldowns(carol);
tick(45);

// ================================================================== No.003 - 4 Homecoming
begin("No.003 recall");
selectAbility(carol, 3);
ow.__setBlock(0, 65, 14, "minecraft:stone");
const piece = __test.breakBlock(carol, { x: 0, y: 65, z: 14 }, [{ typeId: COBBLE }]);
piece[0].location = { x: 0.5, y: 65.2, z: 1.5 }; // the piece ended up at the owner's feet
const foe = mob("minecraft:zombie", 0.5, 64, 7, 40);
spared = mob("minecraft:villager_v2", 0.5, 64, 10);
carol.__lookAt({ x: 0.5, y: 65.5, z: 14.5 });
t0 = now();
__test.use(carol);
eq(pose(carol), MPose.Recall, "recall pose");
tick(MT.recallRelease + 1);
eq(fragments().length, 1, "the piece takes flight");
check(!piece[0].isValid, "the item on the ground has become the fragment");
eq(soundsSince(t0, "astral.mnd_recall_throw"), 1, "recall sound");
eq(blockAt(0, 65, 14), "minecraft:air", "the block is not whole until the fragment arrives");
tick(14);
eq(hp(foe), 40 - M.recall.damage, "an enemy standing in the way is struck");
eq(hp(spared), 20, "a villager in the way is not");
check(soundsSince(t0, "astral.mnd_recall_hit") >= 1, "impact sound");
tick(4);
eq(blockAt(0, 65, 14), "minecraft:stone", "the fragment comes home and the block is whole");
eq(fragments().length, 0, "the fragment is gone");
eq(groundItems(COBBLE).length, 0, "nothing is left over");
tick(MT.recallLength);
eq(pose(carol), MPose.Idle, "idle after the recall");
check(session(carol).cooldownLeft("recall", now()) > 100, "Homecoming has its own cooldown");
cleanupMobs();
// the gap is filled while the fragment is in the air: the pieces drop instead of vanishing
ow.__setBlock(0, 65, 14, "minecraft:air");
ow.__setBlock(2, 65, 14, "minecraft:stone");
const piece2 = __test.breakBlock(carol, { x: 2, y: 65, z: 14 }, [{ typeId: COBBLE }]);
piece2[0].location = { x: 0.5, y: 65.2, z: 1.5 };
resetCooldowns(carol);
tick(12);
__test.use(carol);
tick(MT.recallRelease + 2);
eq(fragments().length, 1, "a second fragment flies");
ow.__setBlock(2, 65, 14, "minecraft:oak_planks");
tick(20);
eq(blockAt(2, 65, 14), "minecraft:oak_planks", "the new block is not overwritten");
eq(groundItems(COBBLE).reduce((n, e) => n + e.__item.amount, 0), 1, "the piece drops there: neither lost nor doubled");
for (const e of groundItems(COBBLE)) {
  e.__valid = false;
  world.__entities.delete(e.id);
}
ow.__blocks.clear();
carol.__rotation = { x: 0, y: 0 };
resetCooldowns(carol);
tick(20);

// ================================================================== No.003 - U KEYSTONE
begin("No.003 keystone");
selectAbility(carol, 4);
__test.use(carol);
tick(5);
check(!session(carol).action, "without an enemy in sight the ultimate does not start");
check(hud(carol).includes("No enemy in sight"), "and says so");
tick(40);
setBlocks(-4, 6, 63, 63, 4, 13, "minecraft:stone"); // the ground
ow.__setBlock(-1, 64, 8, "minecraft:water");
const k1 = mob("minecraft:zombie", 0.3, 64, 8.7, 40);
dave.location = { x: 1.5, y: 64, z: 8.5 }; // a bystander right next to the target
world.gameRules.pvp = false;
carol.__lookAt({ x: 0.3, y: 64.9, z: 8.7 });
t0 = now();
__test.use(carol);
eq(pose(carol), MPose.Keystone, "ultimate pose");
eq(soundsSince(t0, "astral.mnd_cage_voice"), 1, "the announcement is spoken");
eq(cageCount(), 0, "no stone moves during the cast");
tick(MT.keystoneImpact + 3);
check(dist(k1.location, { x: 0.5, y: 64, z: 8.5 }) < 0.01, "the target is set squarely in its cell");
eq(soundsSince(t0, "astral.mnd_cage_build"), 1, "the stones start to close");
check(cageCount() > 0 && cageCount() < 20, `the cage rises layer by layer (${cageCount()} so far)`);
eq(hp(k1), 40, "the blow comes when it locks");
tick(M.keystone.closeTicks - 2);
eq(hp(k1), 40 - M.keystone.damage, "the cage locks and crushes");
check(!!k1.getEffect("slowness"), "the prisoner is slowed");
// 3x3x4 shell minus the two cells of the prisoner = 34; the floor layer (9) is solid ground, two cells hold the bystander
eq(cageCount(), 34 - 9 - 2, "the shell is complete, built only where there was air or water");
eq(blockAt(0, 64, 8), "minecraft:air", "the prisoner's cell stays open");
eq(blockAt(0, 65, 8), "minecraft:air", "so does the cell above it");
eq(blockAt(0, 66, 8), CAGE_BLOCK, "the lid is on");
eq(blockAt(-1, 64, 8), CAGE_BLOCK, "water is displaced by the cage");
eq(blockAt(0, 63, 8), "minecraft:stone", "existing blocks are not replaced");
eq(blockAt(1, 64, 8), "minecraft:air", "no stone closes inside a bystander");
eq(blockAt(1, 65, 8), "minecraft:air", "(neither at their head)");
check(particlesSince(t0, "astral:mnd_fragment") >= 8, "debris streams into the cage");
// cage blocks give nothing and are not remembered
const ledgerSize = ledger.size;
__test.breakBlock(carol, { x: 0, y: 66, z: 8 }, []);
eq(ledger.size, ledgerSize, "a broken cage block cannot be restored");
const contraband = ow.spawnItem(new ItemStack(CAGE_BLOCK, 1), { x: 0.5, y: 67, z: 8.5 });
check(!contraband.isValid, "a cage block can never exist as an item");
// the game ticks a cage block the script still tracks: it stays
__test.blockTick(ow, { x: 0, y: 64, z: 7 });
eq(blockAt(0, 64, 7), CAGE_BLOCK, "a tracked cage block ignores its own timer");
tick(MT.keystoneLength);
eq(pose(carol), MPose.Idle, "idle after the ultimate");
check(session(carol).cooldownLeft("keystone", now()) > 1000, "the ultimate has a long cooldown");
tick(t0 + MT.keystoneImpact + M.keystone.lifetime - now() - 2);
check(cageCount() > 15, "the cage stands for its whole lifetime");
tick(6);
eq(cageCount(), 0, "then every cage block is gone");
eq(blockAt(-1, 64, 8), "minecraft:water", "what was there before comes back");
eq(blockAt(0, 63, 8), "minecraft:stone", "the ground is untouched");
eq(soundsSince(t0, "astral.mnd_cage_break"), 1, "the cage crumbles audibly");
check(particlesSince(t0, "astral:mnd_dust") >= 5, "in a cloud of dust");
// a cage block the script has lost track of (world restart) removes itself
ow.__setBlock(9, 64, 9, CAGE_BLOCK);
__test.blockTick(ow, { x: 9, y: 64, z: 9 });
eq(blockAt(9, 64, 9), "minecraft:air", "an orphaned cage block removes itself");
// several enemies at once
cleanupMobs();
resetCooldowns(carol);
tick(12);
dave.location = { x: -8, y: 64, z: -8 };
const k2 = mob("minecraft:zombie", 0.5, 64, 8.5, 40);
const k3 = mob("minecraft:zombie", 3.5, 64, 9.5, 40);
const k4 = mob("minecraft:zombie", 12, 64, 8.5, 40); // out of reach of the spread
spared = mob("minecraft:villager_v2", -2.5, 64, 8.5);
carol.__lookAt({ x: 0.5, y: 64.9, z: 8.5 });
__test.use(carol);
tick(MT.keystoneImpact + M.keystone.closeTicks + 1);
eq(hp(k2), 40 - M.keystone.damage, "the aimed enemy is caged");
eq(hp(k3), 40 - M.keystone.damage, "and so is the one beside it");
eq(hp(k4), 40, "but not one far away");
eq(hp(spared), 20, "villagers are never caged");
eq(blockAt(3, 66, 9), CAGE_BLOCK, "the second cage has its own lid");
eq(blockAt(-3, 64, 8), "minecraft:air", "nothing is built around the villager");
tick(M.keystone.lifetime + 4);
eq(cageCount(), 0, "all cages are gone again");
world.gameRules.pvp = true;
cleanupMobs();
ow.__blocks.clear();
carol.__rotation = { x: 0, y: 0 };

// ================================================================== three guardians side by side
begin("three guardians");
const erin = __test.join("Erin", ow, { x: 6, y: 64, z: -6 });
const frank = __test.join("Frank", ow, { x: -6, y: 64, z: -6 });
tick(2);
equip(erin, 2);
summon(erin);
summon(frank);
tick(10);
eq(guardians().length, 1, "one Midnight Sentinel");
eq(sovereigns().length, 1, "one Noon Sovereign");
eq(menders().length, 1, "one Dawn Mender");
check(hud(frank).includes("MIDNIGHT SENTINEL") && hud(erin).includes("NOON SOVEREIGN") && hud(carol).includes("DAWN MENDER"), "each player sees their own guardian");
// the Sentinel still works exactly as before next to the others
selectAbility(frank, 1);
frank.__rotation = { x: 0, y: 0 };
z1 = mob("minecraft:zombie", -6, 64, 0);
frank.__lookAt({ x: -6, y: 64.9, z: 0 });
__test.use(frank);
tick(TIME.lanceImpact + 1);
eq(hp(z1), 20 - T.lance.damage, "No.001's lance is unchanged");
tick(TIME.lanceLength);
cleanupMobs();
__test.leave(erin);
__test.leave(frank);
__test.leave(dave);
tick(2);
eq(guardians().length + sovereigns().length, 0, "leaving players take their guardians with them");
eq(menders().length, 1, "Carol's Mender stays");
gesture(carol);
tick(MT.desummonLength + 30);
equip(carol, 1);
summon(carol);
eq(session(carol).def.id, GUARDIAN, "back on No.001 for the closing checks");
eq(session(carol).state, "active", "and active");

// ================================================================== No.004 - bind and summon
begin("No.004 summon");
const vanish = (e) => {
  e.__valid = false;
  world.__entities.delete(e.id);
};
cleanupMobs();
gesture(carol);
tick(TIME.desummonLength + 30);
equip(carol, 4);
eq(session(carol).def.id, LAMP, "the Dusk Sigil selects No.004");
carol.location = { x: 0, y: 64, z: 0 };
carol.__rotation = { x: 0, y: 0 };
tick(2);
t0 = now();
__test.use(carol);
eq(lamps().length, 1, "use summons the Dusk Lamplighter");
eq(guardians().length + sovereigns().length + menders().length, 0, "and nothing else");
tick(LT.summonLength + 18);
eq(session(carol).state, "active", "No.004 becomes active");
eq(pose(carol), LPose.Idle, "and idles");
eq(soundsSince(t0, "astral.lmp_name_voice"), 1, "it speaks its name once on arrival");
check(dist(lamps()[0].location, { x: 0.75, y: 64.45, z: -1.1 }) < 0.1, "it stands behind the owner's left shoulder");
check(particlesSince(t0, "astral:lmp_owner_aura") >= 1, "the owner wears the ember aura");
press(carol, InputButton.Sneak);
const names4 = [];
for (let i = 0; i < 5; i++) {
  __test.use(carol);
  tick(5);
  names4.push(session(carol).ability.name);
}
release(carol, InputButton.Sneak);
eq(names4.join(","), "Slow Match,Cinder Moth,Haze,LAST LIGHT,Cinder Rain", "sneak+use cycles the Lamplighter's five abilities");
tick(6);

// ================================================================== No.004 - 1 Cinder Rain
begin("No.004 rain");
z1 = mob("minecraft:zombie", 0.5, 64, 3.2, 200);
t0 = now();
__test.use(carol);
eq(pose(carol), LPose.Barrage, "barrage pose");
eq(soundsSince(t0, "astral.lmp_barrage_voice"), 1, "the Lamplighter's own barrage sound");
tick(L.rain.hits * LT.barrageBeat + LT.barrageEndImpact + 2);
eq(hp(z1), 200 - L.rain.hits * L.rain.damage - L.rain.finisher, "thirty blows and a finisher");
eq(soundsSince(t0, "astral.lmp_barrage_end_voice"), 1, "finisher sound");
tick(LT.barrageEndLength);
eq(pose(carol), LPose.Idle, "idle after the rain");
check(session(carol).cooldownLeft("rain", now()) > 150, "Cinder Rain has its own cooldown");
cleanupMobs();
tick(10);

// ================================================================== No.004 - 2 Slow Match
begin("No.004 slow match");
selectAbility(carol, 1);
__test.use(carol);
tick(5);
check(!session(carol).action, "with nothing in reach nothing is primed");
check(hud(carol).includes("Nothing within reach"), "and the action bar says so");
tick(40);
z1 = mob("minecraft:zombie", 0, 64, 4, 60);
const near1 = mob("minecraft:zombie", 2.5, 64, 4, 60);
const near2 = mob("minecraft:zombie", 0, 64, 12, 60);
spared = mob("minecraft:villager_v2", 1, 64, 9);
carol.__lookAt({ x: 0, y: 64.9, z: 4 });
t0 = now();
__test.use(carol);
eq(pose(carol), LPose.Plant, "the touch");
tick(LT.plantImpact + 1);
eq(soundsSince(t0, "astral.lmp_plant"), 1, "priming sound");
check(session(carol).data.get("charge")?.entity === z1, "the creature it touched carries the charge");
eq(hp(z1), 60, "priming does no harm");
eq(session(carol).cooldownLeft("match", now()), 0, "priming costs no cooldown");
for (let i = 0; i < 6; i++) {
  tick(4);
  __test.use(carol);
}
eq(hp(z1), 60, "holding the button down does not light the charge");
check(!!session(carol).data.get("charge"), "the charge is still set");
tick(12);
check(hud(carol).includes("CHARGE SET"), "the action bar shows that a charge is set");
check(particlesSince(t0, "astral:lmp_mark") >= 2, "a faint ember marks the charge");
z1.location = { x: 0, y: 64, z: 9 }; // the carrier wanders off
carol.__rotation = { x: 0, y: 150 }; // and the owner need not even look
t0 = now();
__test.use(carol);
eq(pose(carol), LPose.Pinch, "the pinch");
eq(soundsSince(t0, "astral.lmp_charge_blast"), 0, "nothing goes off before the fingers close");
tick(LT.pinchImpact + 1);
eq(soundsSince(t0, "astral.lmp_pinch"), 1, "the pinch is heard");
eq(soundsSince(t0, "astral.lmp_charge_blast"), 1, "the charge goes off");
eq(hp(z1), 60 - L.match.direct, "the carrier takes the full blast, wherever it went");
check(hp(near2) < 60 && hp(near2) > 60 - L.match.damage, "a creature near the edge takes reduced damage");
eq(hp(near1), 60, "one outside the radius takes none");
eq(hp(spared), 20, "villagers are spared");
check(ow.particles.some((p) => p.tick >= t0 && p.id === "astral:lmp_blast" && p.vars?.["variable.radius"] === L.match.radius), "the blast is drawn at its real radius");
check(!session(carol).data.get("charge"), "the charge is spent");
check(session(carol).cooldownLeft("match", now()) > 100, "the cooldown starts when the charge is lit");
tick(LT.pinchLength);
eq(pose(carol), LPose.Idle, "idle after the pinch");
cleanupMobs();
resetCooldowns(carol);
carol.__rotation = { x: 0, y: 0 };
tick(12);
// a block can carry the charge too - and nothing is broken by the blast
ow.__walls.push({ axis: "z", at: 3 });
setBlocks(-1, 1, 64, 66, 3, 3, "minecraft:stone");
carol.__lookAt({ x: 0, y: 65, z: 3 });
__test.use(carol);
tick(LT.plantImpact + 1);
check(Math.abs((session(carol).data.get("charge")?.point?.z ?? 0) - 3) < 0.01, "a block face can be primed");
ow.__walls.length = 0;
z1 = mob("minecraft:zombie", 0.5, 64, 1.5, 40);
tick(12);
const blocksBefore = ow.__blocks.size;
const itemsBefore = ow.__all().filter((e) => e.typeId === "minecraft:item").length;
__test.use(carol);
tick(LT.pinchImpact + 1);
check(hp(z1) < 40, "whoever stands by the primed block is caught");
eq(hp(carol), 20, "the owner is never hurt by their own charge");
eq(ow.__blocks.size, blocksBefore, "the blast breaks no blocks");
eq(ow.__all().filter((e) => e.typeId === "minecraft:item").length, itemsBefore, "and throws up no items");
tick(LT.pinchLength);
cleanupMobs();
ow.__blocks.clear();
resetCooldowns(carol);
carol.__rotation = { x: 0, y: 0 };
tick(12);
// the carrier dies before the pinch: the charge is simply lost
z1 = mob("minecraft:zombie", 0, 64, 4, 20);
carol.__lookAt({ x: 0, y: 64.9, z: 4 });
__test.use(carol);
tick(LT.plantImpact + 8);
vanish(z1);
tick(12);
check(!session(carol).data.get("charge"), "a charge whose carrier is gone is dropped");
carol.__rotation = { x: 0, y: 0 };
tick(40);

// ================================================================== No.004 - 3 Cinder Moth
begin("No.004 moth");
selectAbility(carol, 2);
let prey = mob("minecraft:zombie", 0, 64, 10, 40);
t0 = now();
__test.use(carol);
eq(pose(carol), LPose.Release, "releasing pose");
eq(soundsSince(t0, "astral.lmp_moth_voice"), 1, "the moth's line");
eq(moths().length, 0, "nothing flies before the hands open");
tick(LT.releaseImpact + 1);
eq(moths().length, 1, "the moth is out");
eq(soundsSince(t0, "astral.lmp_moth_release"), 1, "release sound");
tick(20);
check(moths()[0].location.z > 3, "it makes for the warm body");
eq(hp(prey), 40, "and has not reached it yet");
let waited = 0;
while (hp(prey) === 40 && waited++ < 40) tick(1);
check(waited < 40, "it reaches its prey");
eq(hp(prey), 40 - L.moth.damage, "it bursts on contact");
eq(soundsSince(t0, "astral.lmp_moth_blast"), 1, "with its own bang");
eq(moths().length, 1, "and is still there, re-arming");
check(soundsSince(t0, "astral.lmp_moth_tick") >= 3, "ticking as it hunts");
check(particlesSince(t0, "astral:lmp_moth_trail") >= 5, "trailing embers");
tick(60);
eq(hp(prey), 40 - 3 * L.moth.damage, "three bursts in all");
eq(moths().length, 0, "then it is spent");
check(session(carol).cooldownLeft("moth", now()) > 200, "Cinder Moth has its own cooldown");
cleanupMobs();
resetCooldowns(carol);
tick(12);
// fire is warmer than flesh: the moth is lured away
prey = mob("minecraft:zombie", 0, 64, 10, 40);
ow.__setBlock(3, 64, 5, "minecraft:fire");
t0 = now();
__test.use(carol);
tick(LT.releaseImpact + 60);
eq(hp(prey), 40, "a fire nearby draws the moth off its prey");
check(soundsSince(t0, "astral.lmp_moth_blast") >= 1, "it bursts uselessly in the flames");
tick(80);
eq(moths().length, 0, "and wastes itself there");
eq(hp(prey), 40, "the prey is never touched");
eq(blockAt(3, 64, 5), "minecraft:fire", "the fire itself is left alone");
cleanupMobs();
ow.__blocks.clear();
resetCooldowns(carol);
tick(12);
// with nothing warm about it wanders, then goes out
__test.use(carol);
tick(LT.releaseImpact + 20);
eq(moths().length, 1, "a moth with nothing to hunt keeps flying");
tick(L.moth.lifetime);
eq(moths().length, 0, "until its time is up");
resetCooldowns(carol);
tick(12);

// ================================================================== No.004 - 4 Haze
begin("No.004 haze");
selectAbility(carol, 3);
z1 = mob("minecraft:zombie", 0, 64, 8, 40);
const beside = mob("minecraft:zombie", 1.5, 64, 8.5, 40);
t0 = now();
__test.use(carol);
eq(pose(carol), LPose.Breath, "breathing pose");
tick(LT.breathImpact + 1);
eq(bubbles().length, 1, "a bubble drifts off");
eq(soundsSince(t0, "astral.lmp_bubble_fire"), 1, "with a soft breath");
close(Math.hypot(bubbles()[0].__velocity.x, bubbles()[0].__velocity.y, bubbles()[0].__velocity.z), L.haze.speed, 1e-6, "slowly");
tick(8);
eq(hp(z1), 40, "it takes its time");
tick(12);
eq(hp(z1), 40 - L.haze.damage, "it bursts on the first enemy it touches");
check(hp(beside) < 40 && hp(beside) > 40 - L.haze.damage, "and catches the one beside it");
eq(soundsSince(t0, "astral.lmp_bubble_blast"), 1, "with a hollow pop");
eq(bubbles().length, 0, "the bubble is gone");
check(session(carol).cooldownLeft("haze", now()) > 30, "Haze has its own cooldown");
cleanupMobs();
for (let i = 0; i < 3; i++) {
  resetCooldowns(carol);
  tick(12);
  __test.use(carol);
  tick(LT.breathLength + 2);
}
eq(bubbles().length, 3, "three bubbles can be adrift at once");
check(particlesSince(t0, "astral:lmp_haze") >= 1, "each betrays itself only by a faint shimmer");
resetCooldowns(carol);
tick(12);
__test.use(carol);
tick(5);
eq(bubbles().length, 3, "but not a fourth");
check(hud(carol).includes("already adrift"), "and the action bar says so");
t0 = now();
tick(L.haze.lifetime + 10);
eq(bubbles().length, 0, "bubbles that meet nothing thin out");
eq(soundsSince(t0, "astral.lmp_bubble_blast"), 0, "without a sound");
resetCooldowns(carol);
tick(40);

// ================================================================== No.004 - U LAST LIGHT
begin("No.004 last light");
selectAbility(carol, 4);
__test.use(carol);
tick(5);
check(!session(carol).action, "with nobody in reach the flame is not hidden");
check(hud(carol).includes("No one within reach"), "and the action bar says so");
// the scene that will be returned to
const host = mob("minecraft:villager_v2", 0, 64, 3);
const ogre = mob("minecraft:zombie", 4, 64, 6, 40);
const doomed = mob("minecraft:zombie", -5, 64, 6, 20);
ow.__setBlock(-2, 64, 2, "minecraft:stone");
carol.__inv.setItem(7, new ItemStack("minecraft:diamond", 1));
tick(640); // more than thirty seconds pass: this is the state LAST LIGHT will reach back to
carol.__lookAt({ x: 0, y: 64.9, z: 3 });
t0 = now();
__test.use(carol);
eq(pose(carol), LPose.Hide, "the guardian bows and goes in");
eq(soundsSince(t0, "astral.lmp_hide"), 1, "hiding sound");
tick(LT.hideImpact + 1);
eq(pose(carol), LPose.Hidden, "it is hidden inside the host");
check(!!session(carol).sealed, "the session is sealed");
tick(LT.hideLength);
check(hud(carol).includes("HIDDEN"), "the action bar counts the hiding down");
check(session(carol).cooldownLeft("lastlight", now()) > 2000, "the ultimate has the longest cooldown of all");
// while hidden the guardian cannot fight
carol.__rotation = { x: 0, y: 0 };
selectAbility(carol, 0);
__test.use(carol);
tick(3);
check(!session(carol).action, "abilities are refused while the flame is hidden");
check(hud(carol).includes("flame is hidden"), "with the reason on the action bar");
__test.melee(carol, ogre, 1);
tick(LT.attackImpact + 2);
eq(hp(ogre), 39, "and there are no follow-up attacks");
eq(pose(carol), LPose.Hidden, "it stays hidden");
// the fight goes on for a while ...
carol.location = { x: 3, y: 64, z: -2 };
carol.__health.currentValue = 9;
ogre.location = { x: 1, y: 64, z: 3.5 };
vanish(doomed); // something dies
carol.__inv.setItem(7, undefined); // something is used up
__test.placeBlock(carol, { x: 2, y: 64, z: 2 }, "minecraft:oak_planks");
__test.breakBlock(carol, { x: -2, y: 64, z: 2 }, [{ typeId: "minecraft:cobblestone" }]);
__test.placeBlock(carol, { x: 5, y: 64, z: 5 }, "minecraft:dirt");
tick(3);
__test.breakBlock(carol, { x: 5, y: 64, z: 5 }, [{ typeId: "minecraft:dirt" }]); // placed and broken inside the window
tick(60);
// ... until the host is attacked
const fadesBefore = carol.__fades;
t0 = now();
check(__test.melee(ogre, host, 6) === false, "the blow that falls on the host is swallowed");
eq(hp(host), 20, "the host is unharmed");
tick(1);
eq(soundsSince(t0, "astral.lmp_trigger_voice"), 1, "the announcement");
eq(soundsSince(t0, "astral.lmp_trigger_blast"), 1, "the blast");
eq(soundsSince(t0, "astral.lmp_rewind"), 1, "and the clock running backwards");
check(particlesSince(t0, "astral:lmp_rewind") >= 1, "the world visibly winds back");
check(carol.__fades > fadesBefore, "with a flash across the screen");
check(dist(carol.location, { x: 3, y: 64, z: -2 }) < 0.01, "nothing has moved yet");
tick(L.lastLight.delay + 1);
check(dist(carol.location, { x: 0, y: 64, z: 0 }) < 0.01, "the owner is back where they stood thirty seconds ago");
eq(hp(carol), 20, "with the health they had then");
check(dist(ogre.location, { x: 4, y: 64, z: 6 }) < 0.3 || ogre.__knockbacks.length > 0, "the attacker is put back too");
eq(hp(ogre), 40 - L.lastLight.damage, "its health is restored - and then the blast goes with it into the past");
check(!doomed.isValid, "what died stays dead");
eq(carol.__inv.getItem(7), undefined, "what was used up stays used: inventories are never rewound");
eq(blockAt(2, 64, 2), "minecraft:air", "a block placed since is taken up again");
eq(groundItems("minecraft:oak_planks").reduce((n, e) => n + e.__item.amount, 0), 1, "and handed back as an item");
eq(blockAt(-2, 64, 2), "minecraft:stone", "a block broken since is whole again");
eq(groundItems("minecraft:cobblestone").length, 0, "paid for with its own drop");
eq(blockAt(5, 64, 5), "minecraft:air", "a block both placed and broken since is left alone");
eq(groundItems("minecraft:dirt").reduce((n, e) => n + e.__item.amount, 0), 1, "with its item where it fell: nothing doubled, nothing lost");
check(particlesSince(t0, "astral:lmp_rewind_mark") >= 2, "everything that was put back flashes");
check(!session(carol).sealed, "the guardian is free again");
eq(pose(carol), LPose.Summon, "and steps back out");
tick(4);
check(hud(carol).includes("Turned back 30s") || hud(carol).includes("Turned back 29s"), `the action bar says how far time was turned (${hud(carol).replace(/\n/g, " / ")})`);
eq(rewind.reach(carol.id, 600, now()), 0, "the history is spent: no second rewind into the same past");
tick(LT.summonLength + 4);
eq(pose(carol), LPose.Idle, "idle again");
for (const e of ow.__all().filter((x) => x.typeId === "minecraft:item")) vanish(e);
cleanupMobs();
ow.__blocks.clear();
// called back before anything happens
resetCooldowns(carol);
selectAbility(carol, 4);
const host2 = mob("minecraft:villager_v2", 0, 64, 3);
const bully = mob("minecraft:zombie", 3, 64, 3, 40);
tick(45);
carol.__lookAt({ x: 0, y: 64.9, z: 3 });
__test.use(carol);
tick(LT.hideLength + 2);
check(!!session(carol).sealed, "hidden again");
gesture(carol);
check(!session(carol).sealed, "sneak+jump calls the flame back");
tick(LT.desummonLength + 30);
t0 = now();
check(__test.melee(bully, host2, 4) === true, "after that an attack on the former host is an ordinary attack");
eq(soundsSince(t0, "astral.lmp_trigger_blast"), 0, "and nothing goes off");
// left alone, the flame returns by itself
summon(carol);
resetCooldowns(carol);
tick(45);
carol.__lookAt({ x: 0, y: 64.9, z: 3 });
__test.use(carol);
tick(LT.hideLength + 2);
check(!!session(carol).sealed, "hidden a third time");
// a short history: it turns back as far as it can
carol.location = { x: 2, y: 64, z: -1 };
tick(20);
t0 = now();
__test.melee(bully, host2, 4);
tick(L.lastLight.delay + 2);
check(dist(carol.location, { x: 0, y: 64, z: 0 }) < 0.01, "with less than thirty seconds of history it turns back as far as it remembers");
tick(4);
check(/Turned back \d+s/.test(hud(carol)) && !hud(carol).includes("Turned back 30s"), `and says how far that was (${hud(carol).replace(/\n/g, " / ")})`);
tick(LT.summonLength + 4);
resetCooldowns(carol);
tick(45);
carol.__lookAt({ x: 0, y: 64.9, z: 3 });
__test.use(carol);
tick(LT.hideLength + 2);
tick(L.lastLight.duration + 5);
check(!session(carol).sealed, "after a minute the flame returns by itself");
eq(session(carol).state, "active", "and the guardian is simply back");
cleanupMobs();
carol.__rotation = { x: 0, y: 0 };
gesture(carol);
tick(LT.desummonLength + 30);
equip(carol, 1);
summon(carol);
eq(session(carol).def.id, GUARDIAN, "back on No.001 for the closing checks");
eq(session(carol).state, "active", "and active");

// ================================================================== No.005 - select and summon
begin("No.005 summon");
const allItems = () => ow.__all().filter((e) => e.typeId === "minecraft:item");
const aimAtBlock = (id) => {
  ow.__blocks.clear();
  if (id) ow.__setBlock(0, 65, 4, id);
  ow.__walls.length = 0;
  ow.__walls.push({ axis: "z", at: 4 });
  carol.__lookAt({ x: 0.5, y: 65.5, z: 4 });
};
cleanupMobs();
gesture(carol);
tick(TIME.desummonLength + 30);
carol.location = { x: 0, y: 64, z: 0 };
carol.__rotation = { x: 0, y: 0 };
equip(carol, 5);
eq(session(carol).def.id, WARDEN, "the Vernal Sigil selects No.005");
t0 = now();
__test.use(carol);
eq(wardens().length, 1, "use summons the Vernal Warden");
tick(WT.summonLength + 18);
eq(session(carol).state, "active", "No.005 becomes active");
eq(soundsSince(t0, "astral.vrn_name_voice"), 1, "it speaks its name once on arrival");
check(particlesSince(t0, "astral:vrn_owner_aura") >= 1, "the owner wears the golden-green aura");
press(carol, InputButton.Sneak);
const names5 = [];
for (let i = 0; i < 5; i++) {
  __test.use(carol);
  tick(5);
  names5.push(session(carol).ability.name);
}
release(carol, InputButton.Sneak);
eq(names5.join(","), "Wild Seed,Graft,Thornbloom,QUICKENING,Budburst", "sneak+use cycles the Warden's five abilities");
tick(6);

// ================================================================== No.005 - 1 Budburst
begin("No.005 budburst");
z1 = mob("minecraft:zombie", 0.5, 64, 3.2, 200);
t0 = now();
__test.use(carol);
eq(pose(carol), WPose.Barrage, "barrage pose");
eq(soundsSince(t0, "astral.vrn_barrage_voice"), 1, "the Warden's own barrage cry");
tick(W.budburst.hits * WT.barrageBeat + WT.barrageEndImpact + 2);
eq(hp(z1), 200 - W.budburst.hits * W.budburst.damage - W.budburst.finisher, "thirty blows and a finisher");
tick(WT.barrageEndLength);
eq(pose(carol), WPose.Idle, "idle after the barrage");
cleanupMobs();
tick(10);

// ================================================================== No.005 - 2 Wild Seed
begin("No.005 wild seed");
selectAbility(carol, 1);
__test.use(carol);
tick(5);
check(!session(carol).action, "without a block in reach nothing is woken");
check(hud(carol).includes("Look at a block"), "and the action bar says so");
tick(40);
aimAtBlock("minecraft:stone");
prey = mob("minecraft:zombie", 6, 64, 10, 40); // too far from the block for a bramble: an animal is needed
t0 = now();
__test.use(carol);
eq(pose(carol), WPose.Sow, "sowing pose");
eq(blockAt(0, 65, 4), "minecraft:stone", "the block is itself until the hand touches it");
tick(WT.sowImpact + 1);
eq(blockAt(0, 65, 4), "minecraft:air", "the block has become a creature");
eq(sproutlings().length, 1, "a sproutling is born");
eq(soundsSince(t0, "astral.vrn_life"), 1, "with the sound of something coming alive");
check(particlesSince(t0, "astral:vrn_life") >= 1, "and a burst of leaves");
eq(JSON.parse(world.getDynamicProperty("astral:loans")).length, 1, "the borrowed block is written down in the world's data");
ow.__walls.length = 0;
tick(70);
check(hp(prey) < 40, "the sproutling hunts the enemy down");
check(soundsSince(t0, "astral.vrn_bite") >= 1, "and bites");
eq(allItems().length, 0, "no item exists while the block is a creature");
tick(W.seed.sproutLife);
eq(sproutlings().length, 0, "its time runs out");
eq(blockAt(0, 65, 4), "minecraft:stone", "and it is the same block again, in the same place");
eq(soundsSince(t0, "astral.vrn_revert"), 1, "with a sound");
eq(allItems().length, 0, "nothing was created along the way");
eq(world.getDynamicProperty("astral:loans"), undefined, "the loan is struck from the world's data");
cleanupMobs();
// its place is built over meanwhile: it comes back as its own item
resetCooldowns(carol);
tick(12);
aimAtBlock("minecraft:stone");
__test.use(carol);
tick(WT.sowLength + 2);
eq(sproutlings().length, 1, "a second sproutling");
ow.__setBlock(0, 65, 4, "minecraft:oak_planks");
gesture(carol); // the Warden is dismissed: what it woke goes back to sleep at once
tick(8);
eq(sproutlings().length, 0, "dismissing the Warden ends its creatures");
eq(blockAt(0, 65, 4), "minecraft:oak_planks", "what was built in its place is not overwritten");
eq(groundItems("minecraft:stone").reduce((n, e) => n + e.__item.amount, 0), 1, "the block returns as its own item: neither lost nor doubled");
for (const e of allItems()) vanish(e);
tick(TIME.desummonLength + 30);
summon(carol);
tick(WT.summonLength + 4);
// things with contents cannot be brought to life
resetCooldowns(carol);
tick(12);
aimAtBlock("minecraft:chest");
__test.use(carol);
tick(WT.sowImpact + 3);
eq(blockAt(0, 65, 4), "minecraft:chest", "a chest is left alone");
eq(sproutlings().length, 0, "and no creature is made of it");
tick(4);
check(hud(carol).includes("cannot be brought to life"), "the action bar says so");
tick(WT.sowLength);
// no more than three at a time
for (let i = 0; i < 4; i++) {
  resetCooldowns(carol);
  tick(12);
  aimAtBlock("minecraft:stone");
  __test.use(carol);
  tick(WT.sowLength + 2);
}
eq(sproutlings().length, W.seed.perOwner, "at most three sproutlings per player");
eq(blockAt(0, 65, 4), "minecraft:stone", "the fourth block stays a block");
check(hud(carol).includes("3 sproutlings") || hud(carol).includes("No more sproutlings"), "the action bar keeps count");
ow.__walls.length = 0;
__test.leave(carol);
tick(8);
eq(sproutlings().length, 0, "when their maker leaves the game they are gone");
eq(blockAt(0, 65, 4), "minecraft:stone", "the first block is back in its place");
eq(groundItems("minecraft:stone").reduce((n, e) => n + e.__item.amount, 0), 3, "and the three borrowed from the same spot come back as items: four stones went in, four came out");
eq(world.getDynamicProperty("astral:loans"), undefined, "no loan is left open");
for (const e of allItems()) vanish(e);
ow.__blocks.clear();
const hana = __test.join("Hana", ow, { x: 0, y: 64, z: 0 });
tick(2);
equip(hana, 5);
summon(hana);
tick(WT.summonLength + 10);
const aimHana = (id) => {
  ow.__blocks.clear();
  if (id) ow.__setBlock(0, 65, 4, id);
  ow.__walls.length = 0;
  ow.__walls.push({ axis: "z", at: 4 });
  hana.__lookAt({ x: 0.5, y: 65.5, z: 4 });
};
// with an enemy at hand, a bramble grows from the block instead - and the block stays
selectAbility(hana, 1);
z1 = mob("minecraft:zombie", 0.5, 64, 5.5, 40);
aimHana("minecraft:stone");
t0 = now();
__test.use(hana);
tick(WT.sowImpact + 1);
eq(brambles().length, 1, "a bramble grows");
eq(sproutlings().length, 0, "not a sproutling");
eq(blockAt(0, 65, 4), "minecraft:stone", "the block it grows from stays where it is");
eq(soundsSince(t0, "astral.vrn_grow"), 1, "growing sound");
ow.__walls.length = 0;
tick(30);
check(hp(z1) < 40, "the bramble tears at the enemy beside it");
check(!!z1.getEffect("slowness"), "and holds it fast");
check(soundsSince(t0, "astral.vrn_snare") >= 1, "snaring sound");
tick(W.seed.brambleLife);
eq(brambles().length, 0, "then it withers");
cleanupMobs();
ow.__blocks.clear();
hana.__rotation = { x: 0, y: 0 };
resetCooldowns(hana);
tick(12);

// ================================================================== No.005 - 3 Graft
begin("No.005 graft");
selectAbility(hana, 2);
hana.__health.currentValue = 8;
t0 = now();
__test.use(hana);
eq(pose(hana), WPose.Graft, "grafting pose");
tick(WT.graftImpact + 1);
eq(hp(hana), 8 + W.graft.selfHeal, "with nobody in sight the Warden tends its own master");
eq(soundsSince(t0, "astral.vrn_heal"), 1, "healing sound");
check(particlesSince(t0, "astral:vrn_heal") >= 1, "healing motes");
tick(WT.graftLength);
resetCooldowns(hana);
tick(12);
z1 = mob("minecraft:zombie", 0, 64, 5, 20);
z1.__health.currentValue = 5;
hana.__lookAt({ x: 0, y: 64.9, z: 5 });
__test.use(hana);
tick(WT.graftImpact + 1);
eq(hp(z1), 5 + W.graft.heal, "the creature in sight is healed by the full amount");
eq(hp(hana), 8 + W.graft.selfHeal, "and the owner is not, this time");
tick(WT.graftLength);
check(session(hana).cooldownLeft("graft", now()) > 200, "Graft has its own cooldown");
cleanupMobs();
hana.__health.currentValue = 20;
hana.__rotation = { x: 0, y: 0 };
tick(12);

// ================================================================== No.005 - 4 Thornbloom
begin("No.005 thornbloom");
selectAbility(hana, 3);
t0 = now();
__test.use(hana);
eq(pose(hana), WPose.Bloom, "planting pose");
tick(WT.bloomImpact + 1);
eq(blooms().length, 1, "a thornbloom opens");
eq(soundsSince(t0, "astral.vrn_bloom"), 1, "with its own sound");
tick(WT.bloomLength);
const thug = mob("minecraft:zombie", 1, 64, 1, 40);
check(__test.melee(thug, hana, 6) === true, "a blow still lands on the owner");
eq(hp(hana), 14, "and hurts");
eq(hp(thug), 40 - 6, "but the one who struck receives the same blow back");
eq(soundsSince(t0, "astral.vrn_reflect"), 1, "with a crack of thorns");
check(particlesSince(t0, "astral:vrn_reflect") >= 1, "drawn from the flower to the attacker");
tick(12);
hana.location = { x: 12, y: 64, z: 0 }; // out of the flower's reach
thug.location = { x: 13, y: 64, z: 1 };
__test.melee(thug, hana, 4);
eq(hp(thug), 34, "away from the flower nothing is returned");
hana.location = { x: 0, y: 64, z: 0 };
thug.location = { x: 1, y: 64, z: 1 };
tick(W.bloom.life);
eq(blooms().length, 0, "the flower fades");
__test.melee(thug, hana, 2);
eq(hp(thug), 34, "and with it the protection");
check(session(hana).cooldownLeft("bloom", now()) > 100, "Thornbloom has its own cooldown");
cleanupMobs();
hana.__health.currentValue = 20;
resetCooldowns(hana);
tick(12);

// ================================================================== No.005 - U QUICKENING
begin("No.005 quickening");
selectAbility(hana, 4);
__test.use(hana);
tick(5);
check(!session(hana).action, "without an enemy in sight the ultimate does not start");
tick(40);
const q1 = mob("minecraft:zombie", 0, 64, 5, 40);
const q2 = mob("minecraft:zombie", 2, 64, 6, 40);
spared = mob("minecraft:villager_v2", -2, 64, 5);
hana.__lookAt({ x: 0, y: 64.9, z: 5 });
t0 = now();
__test.use(hana);
eq(pose(hana), WPose.Overload, "ultimate pose");
eq(soundsSince(t0, "astral.vrn_overload_voice"), 1, "the announcement");
tick(WT.overloadImpact + 1);
eq(hp(q1), 40 - W.quickening.damage, "life is driven into the enemy");
eq(hp(q2), 40 - W.quickening.damage, "and into the one beside it");
eq(hp(spared), 20, "villagers are spared");
check(!!q1.getEffect("slowness") && !!q1.getEffect("weakness"), "its body can no longer keep up");
eq(soundsSince(t0, "astral.vrn_overload_hit"), 1, "impact sound");
tick(WT.overloadLength);
check(hud(hana).includes("QUICKENED"), "the action bar counts the quickening down");
check(__test.melee(q1, hana, 4) === false, "its first blow goes astray");
tick(12);
check(__test.melee(q1, hana, 4) === true, "its second lands");
tick(12);
check(__test.melee(q1, hana, 4) === false, "its third goes astray again: only every second blow connects");
eq(hp(hana), 16, "so it does half the harm it meant to");
tick(40);
check(soundsSince(t0, "astral.vrn_heartbeat") >= 4, "its heart is heard hammering");
check(particlesSince(t0, "astral:vrn_overload") >= 4, "and seen");
tick(W.quickening.duration);
check(__test.melee(q1, hana, 1) === true, "when it wears off its blows land again");
tick(12);
check(__test.melee(q1, hana, 1) === true, "every time");
check(!hud(hana).includes("QUICKENED"), "and the countdown is gone");
check(session(hana).cooldownLeft("quickening", now()) > 900, "the ultimate has a long cooldown");
cleanupMobs();
__test.leave(hana);
tick(4);
eq(wardens().length, 0, "the Warden leaves with its owner");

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
