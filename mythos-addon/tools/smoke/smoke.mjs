#!/usr/bin/env node
/*
 * Runtime smoke test for the behaviour-pack scripts.
 *
 * The compiled scripts run under Node against a strict mock of @minecraft/server and
 * @minecraft/server-ui (tools/smoke/mock-server*.mjs). The mock checks every identifier
 * against the built packs. The scenario plays a whole session:
 *  - joining, summoning and every ability (flight ended both ways);
 *  - refusals, the Codex and its settings, commands and crouch cycling;
 *  - death, dimension changes, a lost entity, and leaving and rejoining;
 *  - a second player, and dismissal.
 * It then checks that nothing was left behind.
 *
 *   npm run smoke          (after `npm run build`)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const BP = path.join(ROOT, "build/Mythos_BP");
const RP = path.join(ROOT, "build/Mythos_RP");
const WORK = path.join(ROOT, ".cache/smoke");
const out = (s) => process.stdout.write(`${s}\n`);

if (!fs.existsSync(path.join(BP, "scripts/main.js"))) {
  out("build/Mythos_BP/scripts/main.js not found: run `npm run build` first.");
  process.exit(2);
}

// ====================================================================== pack data

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
function walk(dir) {
  const files = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) files.push(...walk(p));
    else files.push(p);
  }
  return files;
}
function parseLang(file) {
  const kv = {};
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.replace(/\t##.*$/, "");
    if (!line || line.startsWith("##")) continue;
    const i = line.indexOf("=");
    if (i > 0) kv[line.slice(0, i)] = line.slice(i + 1);
  }
  return kv;
}

const entities = {};
for (const f of fs.readdirSync(path.join(BP, "entities"))) {
  const d = readJson(path.join(BP, "entities", f))["minecraft:entity"];
  const groups = d.component_groups ?? {};
  const rideable = d.components["minecraft:rideable"] ?? Object.values(groups).find((g) => g["minecraft:rideable"])?.["minecraft:rideable"];
  entities[d.description.identifier] = {
    families: d.components["minecraft:type_family"]?.family ?? [],
    properties: d.description.properties ?? {},
    events: d.events ?? {},
    rideableBase: !!d.components["minecraft:rideable"],
    rideableGroups: Object.keys(groups).filter((k) => groups[k]["minecraft:rideable"]),
    seats: rideable?.seat_count ?? 1,
  };
}

// Molang variables a particle reads but never sets must come from the script.
const BUILTIN = /^(particle|emitter)_(age|lifetime|random_[1-4])$/;
const particles = {};
for (const f of fs.readdirSync(path.join(RP, "particles"))) {
  const text = fs.readFileSync(path.join(RP, "particles", f), "utf8");
  const id = JSON.parse(text).particle_effect.description.identifier;
  const read = new Set([...text.matchAll(/\b(?:v|variable)\.([a-z_0-9]+)/g)].map((m) => m[1]));
  const set = new Set([...text.matchAll(/\b(?:v|variable)\.([a-z_0-9]+)\s*=(?!=)/g)].map((m) => m[1]));
  particles[id] = [...read].filter((v) => !BUILTIN.test(v) && !set.has(v));
}

const lang = parseLang(path.join(RP, "texts/en_US.lang"));
const langZh = parseLang(path.join(RP, "texts/zh_CN.lang"));
globalThis.__MYTHOS_DATA = {
  entities,
  particles,
  lang,
  sounds: Object.keys(readJson(path.join(RP, "sounds/sound_definitions.json")).sound_definitions),
  items: fs.readdirSync(path.join(BP, "items")).map((f) => readJson(path.join(BP, "items", f))["minecraft:item"].description.identifier),
  textures: walk(path.join(RP, "textures")).map((p) =>
    path.relative(RP, p).split(path.sep).join("/").replace(/\.(png|tga|jpg)$/, ""),
  ),
};

// ====================================================================== sandbox

// The scripts resolve "@minecraft/server" to the mock through a private node_modules.
fs.rmSync(WORK, { recursive: true, force: true });
fs.cpSync(path.join(BP, "scripts"), path.join(WORK, "scripts"), { recursive: true });
fs.writeFileSync(path.join(WORK, "package.json"), JSON.stringify({ private: true, type: "module" }));
for (const [name, file] of [["server", "mock-server.mjs"], ["server-ui", "mock-server-ui.mjs"]]) {
  const dir = path.join(WORK, "node_modules/@minecraft", name);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(HERE, file), path.join(dir, "index.mjs"));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: `@minecraft/${name}`, type: "module", exports: "./index.mjs" }));
}

// Deterministic randomness, so a failure can be replayed: SMOKE_SEED=<n> npm run smoke
const SEED = Number(process.env.SMOKE_SEED ?? 20261205) >>> 0;
let rng = SEED;
Math.random = () => {
  rng = (rng + 0x6d2b79f5) >>> 0;
  let t = rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const warnings = [];
for (const k of ["log", "info", "warn", "error"]) {
  console[k] = (...a) => warnings.push(`console.${k}: ${a.join(" ")}`);
}
const url = (rel) => pathToFileURL(path.join(WORK, rel)).href;
const S = await import(url("node_modules/@minecraft/server/index.mjs"));
const UI = await import(url("node_modules/@minecraft/server-ui/index.mjs"));
await import(url("scripts/main.js"));

// ====================================================================== helpers

const { __mock: M, __entities, __issues, __log, __flatten, __keys, __commands, world: W } = S;
const OW = M.dims["minecraft:overworld"];
const NETHER = M.dims["minecraft:nether"];
const SEAL = "mythos:jade_seal";
const SCEPTER = "mythos:ruyi_scepter";

const failures = [];
let passed = 0;
let seenIssues = 0;
let seenWarnings = 0;
function check(cond, msg) {
  if (cond) {
    passed++;
    return;
  }
  failures.push(msg);
  out(`  ✗ ${msg}`);
  // surface what the scripts or the mock reported so far, once
  for (; seenWarnings < warnings.length; seenWarnings++) out(`      ${warnings[seenWarnings]}`);
  for (; seenIssues < __issues.length; seenIssues++) out(`      API misuse: ${__issues[seenIssues]}`);
}
function section(name) {
  out(`▸ ${name}`);
}

const flush = () => new Promise((r) => setImmediate(r));
async function run(seconds) {
  const n = Math.max(1, Math.round(seconds * 20));
  for (let i = 0; i < n; i++) {
    M.step(1);
    await flush();
  }
}

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const angleDelta = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;

const alive = () => [...__entities.values()];
const mythos = () => alive().filter((e) => e.typeId.startsWith("mythos:"));
const vfx = () => mythos().filter((e) => e.typeId.startsWith("mythos:vfx_"));
const vfxOf = (kind) => vfx().filter((e) => e.typeId === `mythos:vfx_${kind}`);
const dragonOf = (p) => mythos().find((e) => e.typeId === "mythos:long" && e.dyn["mythos:owner"] === p.id);
const pdata = (p) => JSON.parse(p.dyn["mythos:data"] ?? "{}");
const pose = (e) => e?.props["mythos:pose"];
const POSE = entities["mythos:long"] ? { follow: 0, summon: 1, dismiss: 2, mount: 3, ride: 4, mountain: 5, mandate: 6, prosperity: 7, empire: 8 } : {};

const mark = (p) => p.actionbar.length;
let m0 = 0;
function barKeys(p, since) {
  const keys = new Set();
  for (const m of p.actionbar.slice(since)) __keys(m, keys);
  return keys;
}
const lastBar = (p) => __flatten(p.actionbar.at(-1));

function hold(p, id) {
  const i = id ? p.inventory.slots.findIndex((s) => s?.typeId === id) : p.inventory.slots.findIndex((s) => !s);
  if (i < 0) throw new Error(`${p.name} has no ${id}`);
  p.selectedSlotIndex = i;
  return p.inventory.slots[i];
}
/** Use an item, then wait out the input debounce. */
async function use(p, id, sneaking = false) {
  const item = hold(p, id);
  p.isSneaking = sneaking;
  W.afterEvents.itemUse.fire({ source: p, itemStack: item });
  p.isSneaking = false;
  await run(0.4);
}
async function crouch(p) {
  W.afterEvents.playerButtonInput.fire({ player: p, button: "Sneak", newButtonState: "Pressed" });
  W.afterEvents.playerButtonInput.fire({ player: p, button: "Sneak", newButtonState: "Released" });
  await run(0.1);
}
async function command(p, name, ...args) {
  const c = __commands.get(name);
  if (!c) return check(false, `command ${name} is registered`);
  const r = c.cb({ sourceEntity: p, sourceType: "Entity" }, ...args);
  check(r?.status === S.CustomCommandStatus.Success, `/${name} succeeds`);
  await run(0.1);
}
async function interact(p, target, item) {
  W.afterEvents.playerInteractWithEntity.fire({ player: p, target, beforeItemStack: item, itemStack: item });
  await run(0.4);
}
const answer = (...rs) => UI.__answers.push(...rs.map((r) => ({ canceled: false, ...r })));
const sel = (p) => pdata(p).sel?.long ?? 0;
const ground = (p, x = 0.5, z = 0.5) => {
  p.location = { x, y: 64, z };
  p.rot = { x: 0, y: 0 };
};

// hostile mobs (to be struck) and a passive one (never to be touched)
const SPOTS = [[0.5, 9], [6, 6], [-7, 4], [3, -8], [12, 12], [-10, -10]];
const zombies = SPOTS.map(([x, z]) => M.mob("minecraft:zombie", { x, y: 64, z }, ["zombie", "undead", "monster", "mob"], 5000));
const cow = M.mob("minecraft:cow", { x: 4, y: 64, z: 8 }, ["cow", "mob"], 10);
function resetMobs() {
  zombies.forEach((z, i) => {
    z.location = { x: SPOTS[i][0], y: 64, z: SPOTS[i][1] };
    z.vel = { x: 0, y: 0, z: 0 };
  });
}
const snapshot = () => zombies.map((z) => z.damage.length);
const fresh = (snap, cause) => zombies.filter((z, i) => z.damage.slice(snap[i]).some((d) => !cause || d.cause === cause));

// ====================================================================== scenario

section("data");
for (const k of Object.keys(lang)) {
  const n = (s) => (s.match(/%s/g) || []).length;
  if (langZh[k] === undefined) check(false, `zh_CN has ${k}`);
  else if (n(lang[k]) !== n(langZh[k])) check(false, `${k}: same %s count in en_US and zh_CN`);
}
check(Object.keys(lang).length === Object.keys(langZh).length, "en_US and zh_CN have the same keys");

section("boot and first join");
const stray = OW.spawnEntity("mythos:vfx_rock", { x: 5, y: 70, z: 5 });
const steve = M.player("Steve", { x: 0.5, y: 64, z: 0.5 });
M.startup();
const CMDS = ["codex", "summon", "dismiss", "items", "ability", "resetcooldowns"].map((n) => `mythos:${n}`);
check(CMDS.every((n) => __commands.has(n)), "all six commands are registered at startup");
check(CMDS.every((n) => __commands.get(n)?.def.cheatsRequired === false), "commands work without cheats");
check(__commands.get("mythos:resetcooldowns")?.def.permissionLevel === S.CommandPermissionLevel.GameDirectors, "/mythos:resetcooldowns is for operators");
W.afterEvents.worldLoad.fire({});
W.afterEvents.playerSpawn.fire({ player: steve, initialSpawn: true });
await run(1.2);
check(!stray.isValid, "scenery left over from a previous session is swept on load");
const relics = steve.inventory.slots.filter(Boolean).map((s) => s.typeId);
check(relics.includes(SEAL) && relics.includes(SCEPTER) && relics.length === 2, "first join gives the Jade Seal and the Ruyi Scepter, once");
check(steve.messages.some((m) => __keys(m).has("mythos.msg.welcome")), "first join shows the welcome message");

section("cinematic summon");
await use(steve, SEAL);
const d1 = dragonOf(steve);
check(!!d1, "the Jade Seal summons the dragon");
check(pose(d1) === POSE.summon, "summon pose while arriving");
check(steve.camera.active, "the first summon takes the cinematic camera");
await run(2.6);
const summonKinds = new Set(vfx().map((e) => e.typeId.replace("mythos:vfx_", "")));
check(["sigil", "xiangyun", "pillar", "rock", "coin", "cloud"].every((k) => summonKinds.has(k)), `summon scenery: ${[...summonKinds].join(", ")}`);
check(vfxOf("pillar").length === 5, "five karst peaks rise around the master");
check(vfx().every((e) => e.dimension === OW), "scenery appears in the master's dimension");
await run(5.4);
check(!steve.camera.active, "the camera is handed back after the summon");
check(vfx().length === 0, "summon scenery is cleaned up");
check(pose(d1) === POSE.follow && near(d1.props["mythos:size"], 0.85), "the dragon settles into its companion pose");
check(dist(d1.location, steve.location) < 5, "the dragon floats beside its master");
check(pdata(steve).seenSummon === true && pdata(steve).active === "long", "summon state is persisted");

section("following and HUD");
hold(steve, undefined);
steve.location = { x: 0.5, y: 64, z: 20.5 };
await run(3);
check(dist(dragonOf(steve).location, steve.location) < 5, "the dragon follows its master");
ground(steve);
await run(2);
m0 = mark(steve);
await run(1);
check(mark(steve) === m0, "the smart HUD stays out of the way while idle and empty-handed");
hold(steve, SCEPTER);
await run(0.3);
const hud = lastBar(steve);
check(hud.includes(lang["mythos.long.name"]), "holding a relic shows the companion's status");
check(hud.includes(lang["mythos.long.ability.flight"]) && hud.includes("(1/5)"), "the HUD shows the selected ability");
check(hud.includes(lang["mythos.hud.ready"]), "the HUD shows readiness");

section("crouch cycling");
await crouch(steve);
check(sel(steve) === 1, "each crouch selects the next ability");
hold(steve, SEAL);
await crouch(steve);
check(sel(steve) === 1, "crouching with the seal in hand does not cycle (seal + crouch opens the Codex)");
hold(steve, SCEPTER);
for (let k = 0; k < 4; k++) await crouch(steve);
check(sel(steve) === 0, "the selection wraps around after the fifth ability");
check(steve.sounds.includes("mythos.ui.select"), "selecting plays the selection chime");

section("1 · Celestial Flight (land with the scepter)");
await use(steve, SCEPTER);
const df = dragonOf(steve);
check(pose(df) === POSE.mount && near(df.props["mythos:size"], 1.6), "the dragon swells and swoops under its master");
check(df.rideable, "the dragon becomes rideable");
await run(1.0);
check(steve.ridingOn === df, "the master is carried");
await run(0.8);
check(pose(df) === POSE.ride, "riding pose");
steve.look = { x: 0, y: 0, z: 1 };
steve.input.move = { x: 0, y: 1 };
let p0 = df.location;
await run(3);
const flown = df.location.z - p0.z;
check(flown > 25, `moving forward flies along the look direction (${flown.toFixed(1)} blocks in 3 s)`);
check(Math.abs(angleDelta(df.getRotation().y, 0)) < 15, "the dragon faces its direction of travel");
steve.input.move = { x: 1, y: 0 };
p0 = df.location;
await run(1.5);
check(df.location.x - p0.x > 3, "strafing moves sideways");
steve.input.move = { x: 0, y: 0 };
steve.input.jump = true;
p0 = df.location;
await run(1.5);
check(df.location.y - p0.y > 5, "jump climbs");
steve.input.jump = false;
await run(1.0);
p0 = df.location;
await run(1.0);
check(dist(df.location, p0) < 1, "without input the dragon hovers");
m0 = mark(steve);
await use(steve, SCEPTER);
check(!steve.ridingOn, "using the scepter again lands");
check(pose(df) === POSE.follow && near(df.props["mythos:size"], 0.85) && !df.rideable, "the dragon returns to companion form");
check(steve.effects.some((e) => e.id === "slow_falling"), "a soft landing (slow falling) when leaving it mid-air");
check(pdata(steve).cd["long/flight"] > 0, "the cooldown starts when the flight ends");
check(!barKeys(steve, m0).has("mythos.msg.busy"), "landing is not reported as busy");
ground(steve);
await run(1.5);
check(dist(dragonOf(steve).location, steve.location) < 5, "after landing the dragon returns to its master");

section("cooldown refusal");
m0 = mark(steve);
await use(steve, SCEPTER);
check(barKeys(steve, m0).has("mythos.msg.cooldown"), "an ability on cooldown is refused with the seconds left");
check(!dragonOf(steve).rideable && pose(dragonOf(steve)) === POSE.follow, "a refused ability does nothing");
check(steve.sounds.includes("mythos.ui.denied"), "refusals play the denied sound");

section("1 · Celestial Flight (dismount by crouching)");
await command(steve, "mythos:resetcooldowns");
check(Object.keys(pdata(steve).cd).length === 0, "/mythos:resetcooldowns makes every ability ready");
await use(steve, SCEPTER);
await run(1.0);
const df2 = dragonOf(steve);
check(steve.ridingOn === df2, "mounted again");
const other = M.mob("minecraft:zombie", { x: 0, y: 64, z: 0 }, ["zombie", "monster", "mob"], 20);
df2.riders.push(other);
other.ridingOn = df2;
await run(0.1);
check(!df2.riders.includes(other), "only the master may ride the dragon");
other.remove();
df2.getComponent("minecraft:rideable").ejectRider(steve); // the game dismounts on crouch...
await crouch(steve); // ...and the same crouch reaches the script afterwards
await run(0.2);
check(pose(df2) === POSE.follow && !df2.rideable, "dismounting ends the flight");
check(sel(steve) === 0, "the crouch that dismounts does not change the selected ability");
ground(steve);
await run(1);

section("2 · Mountain Ascension");
resetMobs();
await crouch(steve);
check(sel(steve) === 1, "Mountain Ascension selected");
let snap = snapshot();
await use(steve, SCEPTER);
const dm = dragonOf(steve);
check(pose(dm) === POSE.mountain, "the dragon rears up");
await run(2.6);
check(vfxOf("spire").length >= 11, `spires erupt toward the enemies (${vfxOf("spire").length})`);
check(vfxOf("ring").length === 1, "a shockwave ring marks the slam");
const struckM = fresh(snap);
check(struckM.length >= 3, `the spires strike enemies along their lines (${struckM.length})`);
check(struckM.every((z) => z.vel.y > 0.1 || z.location.y > 64.5), "struck enemies are launched skyward");
await run(1.6);
check(vfx().length === 0, "the spires sink back into the earth");
check(pose(dm) === POSE.follow && near(dm.props["mythos:size"], 0.85), "back to companion form");

section("3 · Mandate of Heaven");
resetMobs();
await crouch(steve);
OW.ceiling = 70;
m0 = mark(steve);
await use(steve, SCEPTER);
check(barKeys(steve, m0).has("mythos.msg.need_sky"), "refused under a low roof (no terrain is touched)");
check(pose(dragonOf(steve)) === POSE.follow, "nothing starts under the roof");
OW.ceiling = undefined;
snap = snapshot();
await use(steve, SCEPTER);
const dd = dragonOf(steve);
check(pose(dd) === POSE.mandate, "the dragon soars skyward");
m0 = mark(steve);
await command(steve, "mythos:ability", 2);
check(barKeys(steve, m0).has("mythos.msg.busy"), "a second ability while one runs is refused as busy");
await run(2.5);
check(vfxOf("storm").length === 1, "a thunderstorm gathers");
check(dd.location.y > 70, "the dragon circles high above");
check(dd.props["mythos:curl"] > 1, "its body curls into the circle");
await run(2.4);
const struckL = fresh(snap, "lightning");
check(struckL.length === zombies.length, `heavenly lightning strikes every enemy around the master (${struckL.length}/${zombies.length})`);
check(struckL.every((z) => z.fire > 0), "lightning sets enemies alight");
check((__log.spawned["mythos:vfx_lightning"] ?? 0) >= 6, "lightning bolts are drawn");
await run(5.0);
check(vfx().length === 0, "the storm clears");
check(pose(dd) === POSE.follow && dd.props["mythos:curl"] === 0, "the dragon descends and settles");

section("4 · Infinite Prosperity");
await crouch(steve);
const items0 = alive().filter((e) => e.typeId === "minecraft:item").length;
await use(steve, SCEPTER);
const dp = dragonOf(steve);
check(pose(dp) === POSE.prosperity, "the ritual begins");
await run(3.2);
check(vfxOf("coin").length > 5 && vfxOf("ingot").length > 2 && vfxOf("treasure").length === 3, "coins, ingots and treasures orbit the Pearl");
check(vfxOf("sigil").length === 1, "a sigil glows beneath the ritual");
await run(5.0);
const loot = alive().filter((e) => e.typeId === "minecraft:item").slice(items0).map((e) => e.stack);
const total = (id) => loot.filter((s) => s.typeId === id).reduce((n, s) => n + s.amount, 0);
check(total("minecraft:gold_ingot") >= 5 && total("minecraft:gold_ingot") <= 8, `real gold ingots (${total("minecraft:gold_ingot")})`);
check(total("minecraft:emerald") >= 3 && total("minecraft:emerald") <= 6, `real emeralds (${total("minecraft:emerald")})`);
check(total("minecraft:diamond") >= 1 && total("minecraft:diamond") <= 3, `real diamonds (${total("minecraft:diamond")})`);
check(total("minecraft:gold_nugget") >= 8 && total("minecraft:gold_nugget") <= 14, `gold nuggets (${total("minecraft:gold_nugget")})`);
check(loot.length >= 8 && loot.every((s) => s.amount <= 4), `treasure fountains out in small stacks (${loot.length})`);
await run(0.5);
check(vfx().length === 0 && pose(dp) === POSE.follow, "the ritual clears");

section("5 · Celestial Empire");
resetMobs();
await crouch(steve);
snap = snapshot();
const shots0 = steve.camera.shots;
const fx0 = steve.effects.length;
await use(steve, SCEPTER);
const de = dragonOf(steve);
check(pose(de) === POSE.empire && near(de.props["mythos:size"], 3.2), "the colossal transformation");
check(steve.camera.active, "the ultimate takes the cinematic camera");
check(steve.titles.some((t) => __keys(t).has("mythos.long.ability.empire")), "the title card");
await run(4.0);
check(vfxOf("pillar").length === 8, "a ring of eight monumental peaks");
check(vfxOf("pearl").length === 1 && vfxOf("rock").length === 10 && vfxOf("beam").length === 8, "the giant Pearl, orbiting rocks and golden beams");
check(vfxOf("xiangyun").length === 8 && vfxOf("cloud").length === 1, "the heavens open");
await run(5.0);
check(steve.camera.active, "the cinematic holds through the charge");
await run(1.0);
const magic = fresh(snap, "magic");
check(magic.length >= 5, `the finale blast strikes the enemies (${magic.length})`);
check(fresh(snap, "lightning").length === zombies.length, "lightning strikes every enemy at the finale");
const fx = steve.effects.slice(fx0).map((e) => e.id);
check(["regeneration", "strength", "resistance"].every((id) => fx.includes(id)), "the Emperor's blessing");
await run(4.8);
check(!steve.camera.active, "the camera is handed back");
check(vfx().length === 0, "the empire sinks back into the earth");
check(pose(de) === POSE.follow && near(de.props["mythos:size"], 0.85), "back to companion form");
check(steve.camera.shots - shots0 >= 10, `a multi-shot cinematic (${steve.camera.shots - shots0} shots)`);
m0 = mark(steve);
await use(steve, SCEPTER);
check(barKeys(steve, m0).has("mythos.msg.cooldown"), "the ultimate has a long cooldown");

section("Codex");
answer({ selection: 1 }, { selection: 2 }, { selection: 0 });
let shown0 = UI.__shown.length;
m0 = mark(steve);
await use(steve, SEAL, true);
check(UI.__shown.length - shown0 === 3, "seal + crouch opens the Codex: main → abilities → ability");
check(sel(steve) === 2, "selecting an ability from the Codex");
check(barKeys(steve, m0).has("mythos.msg.selected"), "the selection is confirmed");
check(!!dragonOf(steve) && pose(dragonOf(steve)) === POSE.follow, "opening the Codex with the seal does not dismiss");
check(UI.__shown.slice(shown0).every((f) => f.items.every((i) => !i.icon || globalThis.__MYTHOS_DATA.textures.includes(i.icon))), "every Codex button has its icon");
answer({ selection: 2 }, { formValues: [1, 1, 2, false] });
await interact(steve, dragonOf(steve), undefined);
let pd = pdata(steve);
check(pd.cycle === 1 && pd.hud === 1 && pd.cine === 2 && pd.shake === false, "touching the dragon opens the Codex; settings are saved");
hold(steve, undefined);
await crouch(steve);
check(sel(steve) === 2, "cycling 'only while holding the scepter': empty hand does not cycle");
hold(steve, SCEPTER);
await crouch(steve);
check(sel(steve) === 3, "...the scepter does");
hold(steve, undefined);
await run(2.2);
check(lastBar(steve).includes(lang["mythos.long.name"]), "HUD 'always' shows the status empty-handed");
await command(steve, "mythos:resetcooldowns");
const shots1 = steve.camera.shots;
const shakes1 = steve.camera.shakes;
await command(steve, "mythos:ability", 5);
check(pose(dragonOf(steve)) === POSE.empire, "/mythos:ability 5 unleashes the ultimate");
await run(15);
check(steve.camera.shots === shots1 && !steve.camera.active, "cinematic camera 'off' is respected");
check(steve.camera.shakes === shakes1, "camera shake 'off' is respected");
answer({ canceled: true, cancelationReason: "UserBusy" }, { selection: 2 }, { formValues: [0, 0, 0, true] });
await command(steve, "mythos:codex");
await run(0.8);
pd = pdata(steve);
check(pd.cycle === 0 && pd.hud === 0 && pd.cine === 0 && pd.shake === true, "/mythos:codex opens the Codex; a busy player is asked again");
answer({ selection: 3 });
m0 = mark(steve);
await command(steve, "mythos:codex");
check(barKeys(steve, m0).has("mythos.msg.items_have"), "relics are never duplicated");
steve.inventory.slots[steve.inventory.slots.findIndex((s) => s?.typeId === SCEPTER)] = undefined;
await command(steve, "mythos:items");
check(steve.inventory.slots.filter((s) => s?.typeId === SCEPTER).length === 1, "/mythos:items restores a lost relic");
await command(steve, "mythos:resetcooldowns");
answer({ selection: 1 }, { selection: 5 }, { selection: 1 }, { selection: 1 }, { selection: 1 });
await command(steve, "mythos:codex");
await run(0.3);
check(pose(dragonOf(steve)) === POSE.mountain, "Codex back navigation, then 'use now'");
check(UI.__answers.length === 0, "every Codex answer was consumed");
await run(4);

section("death interrupts");
hold(steve, SCEPTER);
const items1 = alive().filter((e) => e.typeId === "minecraft:item").length;
await interact(steve, dragonOf(steve), hold(steve, SCEPTER));
await run(1.6);
check(pose(dragonOf(steve)) === POSE.prosperity, "touching the dragon with the scepter unleashes the selected ability");
W.afterEvents.entityDie.fire({ deadEntity: zombies[0], damageSource: { cause: "none" } });
check(pose(dragonOf(steve)) === POSE.prosperity, "another entity's death changes nothing");
W.afterEvents.entityDie.fire({ deadEntity: steve, damageSource: { cause: "entityAttack" } });
await run(0.1);
check(pose(dragonOf(steve)) === POSE.follow, "the master's death interrupts the ability");
check(pdata(steve).cd["long/prosperity"] > 0, "an interrupted ability still goes on cooldown");
await run(1.5);
check(vfx().length === 0, "interrupted scenery is cleaned up");
check(alive().filter((e) => e.typeId === "minecraft:item").length === items1, "an interrupted ritual pays out nothing");
W.afterEvents.playerSpawn.fire({ player: steve, initialSpawn: false });
await run(0.2);

section("second player");
const alex = M.player("Alex", { x: 30.5, y: 64, z: 30.5 });
W.afterEvents.playerSpawn.fire({ player: alex, initialSpawn: true });
await run(0.3);
await use(alex, SEAL);
check(!!dragonOf(alex) && dragonOf(alex) !== dragonOf(steve), "each player has their own dragon");
check(alex.camera.active && !steve.camera.active, "only the summoner's camera moves");
m0 = mark(steve);
await interact(steve, dragonOf(alex), undefined);
check(barKeys(steve, m0).has("mythos.msg.not_yours"), "another player's dragon answers only to its master");
m0 = mark(alex);
await use(alex, SEAL);
check(barKeys(alex, m0).has("mythos.msg.busy_arriving"), "the seal cannot dismiss mid-arrival");
await run(7.5);
check(!alex.camera.active && pose(dragonOf(alex)) === POSE.follow, "the second summon completes");

section("robustness");
const stray2 = OW.spawnEntity("mythos:vfx_coin", { x: 2, y: 66, z: 2 });
W.afterEvents.entityLoad.fire({ entity: stray2 });
check(!stray2.isValid, "untracked scenery is removed when its chunk loads");
const tracked = dragonOf(steve);
W.afterEvents.entityLoad.fire({ entity: tracked });
check(tracked.isValid, "a live companion is never swept");
tracked.remove();
await run(1.5);
check(!!dragonOf(steve) && dragonOf(steve) !== tracked, "a lost dragon quietly reappears beside its master");
const beforeDim = dragonOf(steve);
steve.dimension = NETHER;
W.afterEvents.playerDimensionChange.fire({ player: steve, fromDimension: OW, toDimension: NETHER });
await run(0.2);
check(!beforeDim.isValid, "changing dimension: the dragon leaves with its master...");
await run(2);
check(dragonOf(steve)?.dimension === NETHER, "...and reappears in the new dimension");
steve.dimension = OW;
W.afterEvents.playerDimensionChange.fire({ player: steve, fromDimension: NETHER, toDimension: OW });
await run(2);
check(dragonOf(steve)?.dimension === OW, "...and comes back with them");

section("leave and rejoin");
const dl = dragonOf(steve);
M.leave(steve);
W.afterEvents.playerLeave.fire({ playerId: steve.id, playerName: steve.name });
await run(0.3);
check(!dl.isValid, "leaving removes the dragon");
await run(1);
M.rejoin(steve);
const shots2 = steve.camera.shots;
W.afterEvents.playerSpawn.fire({ player: steve, initialSpawn: true });
await run(0.5);
check(!!dragonOf(steve), "rejoining brings the dragon back");
check(steve.camera.shots === shots2, "...quietly, without a cinematic");
check(steve.inventory.slots.filter((s) => s?.typeId === SEAL).length === 1, "...and without duplicate relics");

section("dismissal and commands");
await use(steve, SEAL);
check(pose(dragonOf(steve)) === POSE.dismiss, "the seal dismisses: farewell");
await run(4.0);
check(!dragonOf(steve), "the dragon departs");
check(pdata(steve).active === "", "no companion is remembered after dismissal");
const shots3 = steve.camera.shots;
await use(steve, SEAL);
await run(8);
check(steve.camera.shots === shots3, "later summons skip the cinematic (smart setting)");
check(pose(dragonOf(steve)) === POSE.follow, "...but still play the full arrival");
m0 = mark(steve);
await command(steve, "mythos:summon");
check(barKeys(steve, m0).has("mythos.msg.already"), "one companion per player");
await command(steve, "mythos:dismiss");
await run(4.0);
check(!dragonOf(steve), "/mythos:dismiss");
m0 = mark(steve);
await command(steve, "mythos:dismiss");
check(barKeys(steve, m0).has("mythos.msg.none"), "dismissing with no companion is refused");
m0 = mark(steve);
await command(steve, "mythos:ability");
check(barKeys(steve, m0).has("mythos.msg.none"), "abilities need a companion");
await command(steve, "mythos:summon");
check(!!dragonOf(steve), "/mythos:summon");
await run(8);
M.leave(alex);
W.afterEvents.playerLeave.fire({ playerId: alex.id, playerName: alex.name });
await command(steve, "mythos:dismiss");
await run(4.5);

section("aftermath");
const left = mythos().map((e) => e.typeId);
check(left.length === 0, `nothing is left behind${left.length ? `: ${left.join(", ")}` : ""}`);
check(!steve.camera.active, "the camera is the player's own again");
check(cow.damage.length === 0 && steve.damage.length === 0 && alex.damage.length === 0, "abilities never harm players or passive mobs");
const VFX_KINDS = Object.keys(entities).filter((id) => id.startsWith("mythos:vfx_"));
const unused = VFX_KINDS.filter((id) => !__log.spawned[id]);
check(unused.length === 0, `every scenery entity is used${unused.length ? ` (unused: ${unused.join(", ")})` : ""}`);
check(steve.sounds.filter((s) => s === "mythos.ui.ready").length >= 2, "the HUD chimes when an ability is ready again");
check(Object.keys(__log.sounds).length >= 20, `world sounds played: ${Object.keys(__log.sounds).length}`);
check(Object.keys(__log.particles).length >= 14, `particle effects spawned: ${Object.keys(__log.particles).length}`);

// ====================================================================== report

for (const i of __issues) check(false, `API misuse: ${i}`);
for (const w of warnings) check(false, w);
out("");
out(`seed ${SEED} · simulated ${(M.tick / 20).toFixed(1)} s · ${Object.values(__log.spawned).reduce((a, b) => a + b, 0)} entities spawned`);
if (failures.length) {
  out(`✗ ${failures.length} of ${passed + failures.length} checks failed`);
  process.exit(1);
}
out(`✓ all ${passed} checks passed`);
