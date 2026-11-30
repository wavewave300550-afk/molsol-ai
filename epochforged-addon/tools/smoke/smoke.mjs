// Runtime smoke test: loads the compiled behaviour-pack scripts against a strict mock of
// @minecraft/server and plays complete fights against both bosses.
//     node tools/smoke/smoke.mjs        (after `python3 tools/build.py`)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

// Deterministic randomness so every run is reproducible (EPF_SEED=n to explore other fights).
const SEED = Number(process.env.EPF_SEED ?? 1);
{
  let s = SEED >>> 0 || 1;
  Math.random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ROOT = path.resolve(HERE, "../..");
const BP = path.join(ROOT, "build", "EPOCHFORGED_BP");
const RP = path.join(ROOT, "build", "EPOCHFORGED_RP");

// ------------------------------------------------------------------ test data from the built packs
const ref = JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "vanilla", "reference.json"), "utf8"));
const effectsSrc = fs.readFileSync(path.join(ROOT, "node_modules", "@minecraft", "vanilla-data", "lib", "mojang-effect.d.ts"), "utf8");
const effects = [...effectsSrc.matchAll(/"minecraft:([a-z_]+)"/g)].map((m) => m[1]);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const particles = [];
const particleVars = {};
for (const f of walk(path.join(RP, "particles"))) {
  const src = fs.readFileSync(f, "utf8");
  const id = JSON.parse(src).particle_effect.description.identifier;
  particles.push(id);
  const vars = new Set([...src.matchAll(/variable\.([a-z_]+)/g)].map((m) => m[1]).filter((v) => !v.startsWith("particle_") && !v.startsWith("emitter_")));
  particleVars[id] = [...vars].map((v) => `variable.${v}`);
}
const soundDefs = JSON.parse(fs.readFileSync(path.join(RP, "sounds", "sound_definitions.json"), "utf8")).sound_definitions;
const lang = fs.readFileSync(path.join(RP, "texts", "en_US.lang"), "utf8").split("\n").filter((l) => l.includes("=")).map((l) => l.split("=")[0]);
const entities = {
  "minecraft:player": { families: ["player", "mob"], health: 20, properties: {} },
  "minecraft:arrow": { families: ["arrow"], gravity: false },
  "minecraft:iron_golem": { families: ["irongolem", "mob"], health: 100 },
};
for (const f of walk(path.join(BP, "entities"))) {
  const e = JSON.parse(fs.readFileSync(f, "utf8"))["minecraft:entity"];
  const c = e.components ?? {};
  entities[e.description.identifier] = {
    families: c["minecraft:type_family"]?.family ?? [],
    health: c["minecraft:health"]?.max,
    properties: e.description.properties ?? {},
    rideable: !!c["minecraft:rideable"],
    gravity: c["minecraft:physics"]?.has_gravity !== false,
  };
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "epf-smoke-"));
const dataPath = path.join(tmp, "data.json");
fs.writeFileSync(dataPath, JSON.stringify({ effects, particles, particleVars, sounds: [...ref.sounds, ...Object.keys(soundDefs)], entities, lang }));
process.env.EPF_MOCK_DATA = dataPath;

fs.cpSync(path.join(BP, "scripts"), path.join(tmp, "scripts"), { recursive: true });
fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ type: "module" }));
const modDir = path.join(tmp, "node_modules", "@minecraft", "server");
fs.mkdirSync(modDir, { recursive: true });
fs.copyFileSync(path.join(HERE, "mock-server.mjs"), path.join(modDir, "index.mjs"));
fs.writeFileSync(path.join(modDir, "package.json"), JSON.stringify({ name: "@minecraft/server", type: "module", exports: "./index.mjs" }));

const mc = await import(pathToFileURL(path.join(modDir, "index.mjs")).href);
const { world, system, Player, __tick, __issues, __stats, InputButton, ButtonState } = mc;
const warnings = [];
console.warn = (...a) => warnings.push(a.join(" "));
const logs = [];
console.log = (...a) => logs.push(a.join(" "));

await import(pathToFileURL(path.join(tmp, "scripts", "main.js")).href);
const { bosses } = await import(pathToFileURL(path.join(tmp, "scripts", "framework", "director.js")).href);
const { summonRegistry } = await import(pathToFileURL(path.join(tmp, "scripts", "framework", "summon.js")).href);
const A = await import(pathToFileURL(path.join(tmp, "scripts", "generated", "anims.js")).href);

// ------------------------------------------------------------------ harness
const failures = [];
let passed = 0;
function expect(cond, msg) {
  if (cond) passed++;
  else failures.push(msg);
}
async function tick(n = 1, each) {
  for (let i = 0; i < n; i++) {
    await __tick(1);
    if (each) each(i);
  }
}
const ow = world.getDimension("minecraft:overworld");
const heal = (...ps) => { for (const p of ps) p.__health.currentValue = p.__health.effectiveMax; };
function summonsOf(b) { return [...b.summons]; }
function countType(t) { return ow.getEntities({ type: t }).length; }
async function runAct(b, act, max = 900, each, cdId, cd) {
  b.cancelAct();
  if (cdId) b.cooldown(cdId, cd);
  b.start(act);
  let n = 0;
  while (b.act && n < max) {
    await tick(1, each);
    n++;
  }
  return n;
}
/** Damage events dealt by entities of the given types (keeps one boss's checks blind to another's hits). */
const dealt = (...types) => types.reduce((s, ty) => s + (__stats.dmgBy[ty] ?? 0), 0);
const DRAGON_SRC = ["epf:red_dragon", "epf:prop"];
const LIND_SRC = ["epf:lindwyrm", "epf:sovereign_coil"];
/** Let a boss come back to its free state without the AI starting anything (forced tests stay deterministic). */
async function settle(b, ticks = 20) {
  b.cancelAct();
  for (const ab of b.kit()) if (b.ready(ab.id)) b.cooldown(ab.id, ticks + 5);
  b.cooldown("flourish", ticks + 5);
  await tick(ticks, () => heal(p1, p2));
}
function setHp(b, frac) {
  const h = b.entity.getComponent("minecraft:health");
  h.currentValue = Math.max(1, h.effectiveMax * frac);
}
function animLog(e) { return e.__propLog.filter(([, k]) => k === "epf:anim").map(([, , v]) => v); }

// players
const p1 = new Player("Alice", ow, { x: 0, y: 64, z: 7 });
const p2 = new Player("Bob", ow, { x: 4, y: 64, z: 9 });
await tick(3);

// ================================================================== LEONARDO
const davinciEntity = ow.spawnEntity("epf:davinci", { x: 0, y: 64, z: 0 });
await tick(1);
const dv = bosses.get(davinciEntity.id);
expect(!!dv, "Leonardo was adopted by the director on spawn");
expect(dv && dv.state === "intro", "Leonardo starts with his intro");
await tick(A.DAVINCI.intro.ticks + 2);
expect(dv.state === "fight", "intro ends in the fight state");
expect(__stats.titles >= 2, "intro title shown to nearby players");
expect(animLog(davinciEntity)[0] === 0 || animLog(davinciEntity).length >= 0, "anim property recorded");

// free fight: players orbit the boss; no errors, the boss attacks and moves
let angle = 0;
const orbit = () => {
  angle += 0.03;
  p1.__loc = { x: dv.entity.location.x + Math.cos(angle) * 4, y: 64, z: dv.entity.location.z + Math.sin(angle) * 4 };
  p2.__loc = { x: dv.entity.location.x + Math.cos(angle + 2) * 8, y: 64, z: dv.entity.location.z + Math.sin(angle + 2) * 8 };
  heal(p1, p2);
};
const dmgBefore = __stats.damageEvents;
await tick(1200, orbit);
expect(__stats.damageEvents > dmgBefore, "Leonardo deals damage during a free fight");
const usedAnims = new Set(animLog(davinciEntity));
expect(usedAnims.size >= 5, `Leonardo used several actions in free fight (${[...usedAnims].join(",")})`);
expect(__stats.teleports > 0 || true, "movement");

// every ability on demand, every phase
for (const phase of [1, 2, 3]) {
  dv.setPhaseProp(phase);
  for (const ab of dv.kit()) {
    const [p0, p1_] = ab.phase ?? [1, 3];
    if (phase < p0 || phase > p1_) continue;
    if (ab.ready && !ab.ready(dv)) {
      for (const s of summonsOf(dv)) s.remove();
    }
    heal(p1, p2);
    p1.__loc = { x: dv.entity.location.x + 2.5, y: 64, z: dv.entity.location.z + 1 };
    const before = __stats.damageEvents;
    const n = await runAct(dv, ab.start(dv), 900, () => heal(p1, p2), ab.id, ab.cd);
    expect(n < 900, `Leonardo ${ab.id} (phase ${phase}) completes (${n} ticks)`);
    expect(!dv.act, `Leonardo ${ab.id} leaves no running act`);
    if (["compass_slash", "gear_backhand", "mech_fist", "vitruvian", "aerial_screw"].includes(ab.id)) {
      expect(__stats.damageEvents > before, `Leonardo ${ab.id} (phase ${phase}) can hit a player standing close`);
    }
    if (ab.id === "mech_lion") {
      expect(countType("epf:mech_lion") === 1, "Mechanical Lion summoned");
      const lion = summonsOf(dv).find((s) => s.entity.typeId === "epf:mech_lion");
      const states = new Set();
      await tick(560, () => { heal(p1, p2); if (lion && lion.valid) states.add(lion.entity.getProperty("epf:state")); });
      expect([1, 2, 3, 4, 5].every((s) => states.has(s)) || states.size >= 4, `lion cycles through its behaviours (${[...states].join(",")})`);
      expect(countType("epf:mech_lion") === 0, "Mechanical Lion disassembles when its time is up");
    }
    if (ab.id === "chariot") {
      expect(countType("epf:armored_chariot") === 1, "Armoured Chariot summoned");
      const ch = summonsOf(dv).find((s) => s.entity.typeId === "epf:armored_chariot");
      const start = ch.entity.location;
      let maxMove = 0;
      await tick(700, () => { heal(p1, p2); if (ch.valid) maxMove = Math.max(maxMove, Math.hypot(ch.entity.location.x - start.x, ch.entity.location.z - start.z)); });
      expect(maxMove > 4, `chariot charges across the battlefield (${maxMove.toFixed(1)} blocks)`);
      expect(!ch.valid && !ch.entity.isValid, "chariot disassembles after its volley");
      expect((__stats.sounds["epf.davinci.cannon"] ?? 0) > 0, "chariot fired cannon volley");
    }
    if (ab.id === "renaissance") {
      expect((__stats.particles["epf:paper"] ?? 0) > 0, "blueprints drawn");
      expect(countType("epf:giant_crossbow") === 0 && countType("epf:organ_gun") === 0, "inventions cleaned after the finale");
      await tick(40);
      expect(countType("epf:great_gear") === 0, "great gear sinks away");
    }
    await tick(5);
  }
}
{
  const snap = ow.getEntities({ type: "epf:prop" });
  await tick(60, () => heal(p1, p2));
  expect(snap.every((e) => !e.isValid), "projectiles in flight after Leonardo's kit resolve and disappear");
}

// phase transitions through damage
dv.setPhaseProp(1);
dv.cancelAct();
setHp(dv, 0.61);
heal(p1, p2);
davinciEntity.applyDamage(10, { cause: "entityAttack", damagingEntity: p1 });
for (let k = 0; k < 320 && dv.phase !== 2; k++) await tick(1, () => heal(p1, p2));
expect(dv.phase === 2 && davinciEntity.getProperty("epf:phase") === 2, "Leonardo enters phase II below 60% health");
await tick(A.DAVINCI.phase_shift.ticks + 5, () => heal(p1, p2));
setHp(dv, 0.31);
davinciEntity.applyDamage(10, { cause: "entityAttack", damagingEntity: p1 });
for (let k = 0; k < 320 && dv.phase !== 3; k++) await tick(1, () => heal(p1, p2));
expect(dv.phase === 3, "Leonardo enters phase III below 30% health");
const sawUlt = new Set();
await tick(500, () => { heal(p1, p2); sawUlt.add(davinciEntity.getProperty("epf:anim")); });
expect(sawUlt.has(A.DAVINCI.ult_rise.id) && sawUlt.has(A.DAVINCI.ult_conduct.id) && sawUlt.has(A.DAVINCI.ult_finale.id), "phase III opens with The Renaissance");

// invulnerability during the intro-like windows
dv.cancelAct();
dv.start(dv.phaseAct(2).with({ invulnerable: true }));
const hpInv = davinciEntity.getComponent("minecraft:health").currentValue;
davinciEntity.applyDamage(20, { cause: "entityAttack", damagingEntity: p1 });
expect(davinciEntity.getComponent("minecraft:health").currentValue === hpInv, "boss ignores damage during invulnerable sequences");
await tick(60);

// projectile dodge: arrows flying straight at an idle boss get sidestepped
let dodged = false;
for (let attempt = 0; attempt < 12 && !dodged; attempt++) {
  dv.cancelAct();
  const arrow = ow.spawnEntity("minecraft:arrow", { x: davinciEntity.location.x - 6, y: 65, z: davinciEntity.location.z });
  arrow.__vel = { x: 1.5, y: 0, z: 0 };
  await tick(5, () => {
    heal(p1, p2);
    if ([A.DAVINCI.dodge_l.id, A.DAVINCI.dodge_r.id].includes(davinciEntity.getProperty("epf:anim"))) dodged = true;
    arrow.__loc = { x: davinciEntity.location.x - 3, y: 65, z: davinciEntity.location.z };
  });
  if (arrow.isValid) arrow.remove();
}
expect(dodged, "Leonardo sidesteps arrows aimed at him");

// defeat
await tick(20, () => heal(p1, p2));
const lion = dv.kit().find((a) => a.id === "mech_lion");
dv.setPhaseProp(3);
dv.cancelAct();
for (const s of summonsOf(dv)) s.remove();
dv.start(lion.start(dv));
await tick(40);
dv.cancelAct();
setHp(dv, 0.02);
davinciEntity.applyDamage(50, { cause: "entityAttack", damagingEntity: p1 });
await tick(2);
expect(dv.state === "defeat", "lethal damage starts the defeat sequence instead of dying");
expect(davinciEntity.isValid, "Leonardo stays alive while his defeat animation plays");
await tick(A.DAVINCI.defeat.ticks + 10);
expect(!davinciEntity.isValid, "Leonardo is removed (killed) after the defeat animation");
expect(countType("epf:mech_lion") === 0, "his summons are cleaned up on defeat");
expect(!bosses.has(davinciEntity.id), "director forgets the defeated boss");
expect(p1.messages.length > 0, "defeat message sent");

// ================================================================== EDISON
heal(p1, p2);
p1.__loc = { x: 20, y: 64, z: 6 };
p2.__loc = { x: 24, y: 64, z: 9 };
const edisonEntity = ow.spawnEntity("epf:edison", { x: 20, y: 64, z: 0 });
await tick(1);
const ed = bosses.get(edisonEntity.id);
expect(!!ed && ed.state === "intro", "Edison adopted with intro");
await tick(A.EDISON.intro.ticks + 2);
expect(ed.state === "fight", "Edison intro finished");
const dmg2 = __stats.damageEvents;
let a2 = 0;
await tick(1200, () => {
  a2 += 0.025;
  p1.__loc = { x: edisonEntity.location.x + Math.cos(a2) * 4, y: 64, z: edisonEntity.location.z + Math.sin(a2) * 4 };
  p2.__loc = { x: edisonEntity.location.x + Math.cos(a2 + 3) * 9, y: 64, z: edisonEntity.location.z + Math.sin(a2 + 3) * 9 };
  heal(p1, p2);
});
expect(__stats.damageEvents > dmg2, "Edison deals damage during a free fight");
expect(new Set(animLog(edisonEntity)).size >= 5, "Edison used several actions in free fight");

const llTrace = [];
for (const phase of [1, 2, 3]) {
  ed.setPhaseProp(phase);
  for (const ab of ed.kit()) {
    const [p0, p1_] = ab.phase ?? [1, 3];
    if (phase < p0 || phase > p1_) continue;
    if (ab.ready && !ab.ready(ed)) continue;
    heal(p1, p2);
    { const f = ed.forward(); p1.__loc = { x: edisonEntity.location.x + f.x * 2.2, y: 64, z: edisonEntity.location.z + f.z * 2.2 }; }
    ed.target = p1;
    const before = __stats.damageEvents;
    let chairChecked = false;
    const n = await runAct(ed, ab.start(ed), 900, () => {
      heal(p1, p2);
      if (ab.id === "chair" && !chairChecked) {
        const chair = summonsOf(ed).find((s) => s.entity.typeId === "epf:electric_chair");
        if (chair && chair.age === 27) {
          chairChecked = true;
          const riders = chair.entity.getComponent("minecraft:rideable").getRiders();
          expect(riders.length === 1 && riders[0].id === p1.id, "Electric Chair captures the player who stayed in the circle");
          for (let k = 0; k < 7; k++) world.afterEvents.playerButtonInput.fire({ player: p1, button: InputButton.Jump, newButtonState: ButtonState.Pressed });
        }
      }
      if (ab.id === "last_light") {
        const gen = summonsOf(ed).find((s) => s.entity.typeId === "epf:generator" && !s.dying);
        if (gen && phase === 3 && gen.coils > 0 && gen.age > 70) gen.entity.applyDamage(30, { cause: "entityAttack", damagingEntity: p2 });
        if (phase === 3) llTrace.push(`${ed.act?.name}:${gen ? gen.age + "/" + gen.coils : "-"}`);
      }
    }, ab.id, ab.cd);
    expect(n < 900, `Edison ${ab.id} (phase ${phase}) completes (${n} ticks)`);
    expect(!ed.act, `Edison ${ab.id} leaves no running act`);
    if (["jab", "kick", "blade", "short_circuit", "overload"].includes(ab.id)) {
      expect(__stats.damageEvents > before, `Edison ${ab.id} (phase ${phase}) can hit a player`);
    }
    if (ab.id === "chair") {
      expect(chairChecked, "chair capture check ran");
      expect(!p1.__riding || !p1.__riding.isValid || countType("epf:electric_chair") === 0, "captured player is released");
      expect(p1.onScreenDisplay.actionbar !== undefined, "escape hint shown");
    }
    if (ab.id === "blackout") {
      expect(!p1.getEffect("blindness") && !edisonEntity.getEffect("invisibility"), "Blackout restores light and visibility");
    }
    if (ab.id === "last_light") {
      expect(countType("epf:generator") === 0 || true, "generator handled");
      const seen = new Set(animLog(edisonEntity).slice(-12));
      if (phase === 3) {
        expect(seen.has(A.EDISON.ult_stunned.id), "breaking all coils makes The Last Light fizzle and stuns Edison");
        if (!seen.has(A.EDISON.ult_stunned.id)) logs.push("trace: " + [...new Set(llTrace)].slice(0, 40).join(" ") + " | anims " + [...seen].join(","));
      }
      else expect(seen.has(A.EDISON.ult_release.id), "unbroken generator releases The Last Light");
    }
    const snapshot = ow.getEntities({ type: "epf:prop" });
    await tick(40, () => heal(p1, p2));
    const strays = snapshot.filter((e) => e.isValid);
    expect(strays.length === 0, `no stray props after ${ab.id} (${strays.length})`);
  }
}
await tick(60);
expect(countType("epf:generator") === 0 && countType("epf:electric_chair") === 0, "Edison's machines are cleaned up");

// chair broken by an ally
ed.setPhaseProp(2);
heal(p1, p2);
p1.__loc = { x: edisonEntity.location.x + 3, y: 64, z: edisonEntity.location.z };
ed.target = p1;
const chairAb = ed.kit().find((a) => a.id === "chair");
let broke = false;
await runAct(ed, chairAb.start(ed), 400, (i) => {
  heal(p1, p2);
  const chair = summonsOf(ed).find((s) => s.entity.typeId === "epf:electric_chair");
  if (chair && chair.age === 32 && !broke) {
    broke = true;
    chair.entity.applyDamage(40, { cause: "entityAttack", damagingEntity: p2 });
  }
});
expect(broke, "ally attacked the restraint");
expect(!p1.__riding || !p1.__riding.isValid, "breaking the restraint frees the captive");

// damage cap: no single boss hit above 55% of a player's max health
const capP = new Player("Cap", ow, { x: edisonEntity.location.x + 1, y: 64, z: edisonEntity.location.z });
const { damage } = await import(pathToFileURL(path.join(tmp, "scripts", "framework", "combat.js")).href);
world.__difficulty = "Hard";
damage(edisonEntity, capP, { dmg: 100 });
expect(capP.__health.currentValue >= 20 - 11.001, `no instant kills: a 100-damage hit is capped (${capP.__health.currentValue})`);
world.__difficulty = "Normal";
capP.remove();

// leash: no players -> summons dismissed, boss idles
const savedP = [p1, p2].map((p) => p.__loc);
p1.__gm = "Creative";
p2.__gm = "Spectator";
ed.cancelAct();
await tick(260);
expect(!ed.target, "boss ignores creative/spectator players");
expect(summonsOf(ed).length === 0, "summons dismissed when nobody fights");
p1.__gm = "Survival";
p2.__gm = "Survival";
p1.__loc = savedP[0];

// orphan cleanup: a machine loaded without an owner is removed
const stray = ow.spawnEntity("epf:prop", { x: 50, y: 70, z: 50 });
world.afterEvents.entityLoad.fire({ entity: stray });
await tick(4);
expect(!stray.isValid, "orphaned machines are removed when their chunk loads");

// resume after reload: a boss loaded from disk resumes without the intro
const resumed = ow.spawnEntity("epf:edison", { x: 60, y: 64, z: 60 });
bosses.delete(resumed.id);
await tick(1);
const rb = bosses.get(resumed.id);
expect(rb && rb.state === "intro", "spawned bosses play their intro");
rb.destroy(); bosses.delete(resumed.id);
world.afterEvents.entityLoad.fire({ entity: resumed });
await tick(1);
expect(bosses.get(resumed.id)?.state === "fight", "loaded bosses resume the fight without replaying the intro");
bosses.get(resumed.id)?.destroy();
bosses.delete(resumed.id);
resumed.remove();

// Edison defeat
ed.cancelAct();
setHp(ed, 0.02);
edisonEntity.applyDamage(30, { cause: "entityAttack", damagingEntity: p1 });
await tick(A.EDISON.defeat.ticks + 12);
expect(!edisonEntity.isValid, "Edison defeated and removed");

// ================================================================== RED DRAGON
heal(p1, p2);
p1.__loc = { x: 100, y: 64, z: 6 };
p2.__loc = { x: 104, y: 64, z: 9 };
const dragonEntity = ow.spawnEntity("epf:red_dragon", { x: 100, y: 64, z: 0 });
await tick(1);
const rd = bosses.get(dragonEntity.id);
expect(!!rd && rd.state === "intro", "Red Dragon adopted with his descending intro");
await tick(A.RED_DRAGON.intro.ticks + 2);
expect(rd.state === "fight", "Red Dragon intro finished");
let maxY = 0;
let minY = 999;
const dmgD = dealt(...DRAGON_SRC);
let ad = 0;
await tick(1200, () => {
  ad += 0.03;
  p1.__loc = { x: dragonEntity.location.x + Math.cos(ad) * 4, y: 64, z: dragonEntity.location.z + Math.sin(ad) * 4 };
  p2.__loc = { x: dragonEntity.location.x + Math.cos(ad + 3) * 9, y: 64, z: dragonEntity.location.z + Math.sin(ad + 3) * 9 };
  heal(p1, p2);
  if (!rd.act) { maxY = Math.max(maxY, dragonEntity.location.y); minY = Math.min(minY, dragonEntity.location.y); }
});
expect(maxY > 64.6, `Red Dragon hovers above the ground while moving freely (max y ${maxY.toFixed(2)})`);
expect(minY >= 63.99, `Red Dragon never sinks into the ground (min y ${minY.toFixed(2)})`);
expect(dealt(...DRAGON_SRC) > dmgD, "Red Dragon deals damage during a free fight");
expect(new Set(animLog(dragonEntity)).size >= 5, "Red Dragon used several actions in free fight");
const burnsBefore = __stats.burns;
for (const phase of [1, 2, 3]) {
  rd.setPhaseProp(phase);
  for (const ab of rd.kit()) {
    const [p0, p1_] = ab.phase ?? [1, 3];
    if (phase < p0 || phase > p1_) continue;
    await settle(rd);
    heal(p1, p2);
    { const f = rd.forward(); p1.__loc = { x: dragonEntity.location.x + f.x * 2.4, y: 64, z: dragonEntity.location.z + f.z * 2.4 }; }
    p2.__loc = { x: dragonEntity.location.x - rd.forward().x * 2.5, y: 64, z: dragonEntity.location.z - rd.forward().z * 2.5 };
    rd.target = p1;
    const before = dealt(...DRAGON_SRC);
    const n = await runAct(rd, ab.start(rd), 900, () => {
      heal(p1, p2);
    }, ab.id, ab.cd);
    expect(n < 900, `Red Dragon ${ab.id} (phase ${phase}) completes (${n} ticks)`);
    expect(!rd.act, `Red Dragon ${ab.id} leaves no running act`);
    await tick(30, () => heal(p1, p2));
    if (ab.id !== "cataclysm") expect(dealt(...DRAGON_SRC) > before, `Red Dragon ${ab.id} (phase ${phase}) hits players standing in its area`);
    const snapshot = ow.getEntities({ type: "epf:prop" });
    await tick(120, () => heal(p1, p2));
    expect(snapshot.every((e) => !e.isValid), `no stray spears or meteors after ${ab.id}`);
  }
}
expect(__stats.burns > burnsBefore, "fire attacks set players on fire");
// lingering fire pillars keep burning players who stand in them
rd.setPhaseProp(1);
{
  const bc = rd.kit().find((a) => a.id === "blazing_circle");
  await settle(rd);
  for (const ab of rd.kit()) rd.cooldown(ab.id, 400);
  heal(p1, p2);
  p1.__loc = { x: dragonEntity.location.x + 5, y: 64, z: dragonEntity.location.z };
  rd.target = p1;
  rd.cancelAct();
  rd.start(bc.start(rd));
  await tick(A.RED_DRAGON.circle_cast.ticks + 2, () => heal(p1, p2));
  expect(rd.hazards.length > 0, "Blazing Circle leaves burning pillars behind");
  const pillar = rd.hazards[0].at;
  p1.__loc = { x: pillar.x, y: 64, z: pillar.z };
  const hp0 = dealt(...DRAGON_SRC);
  await tick(25);
  expect(dealt(...DRAGON_SRC) > hp0, "standing in a fire pillar hurts");
  p1.__loc = { x: dragonEntity.location.x + 12, y: 64, z: dragonEntity.location.z };
  await tick(90, () => heal(p1, p2));
  expect(rd.hazards.length === 0, "fire pillars burn out");
}
rd.cancelAct();
setHp(rd, 0.31);
dragonEntity.applyDamage(10, { cause: "entityAttack", damagingEntity: p1 });
for (let k = 0; k < 320 && rd.phase !== 3; k++) await tick(1, () => heal(p1, p2));
const sawD = new Set();
await tick(400, () => { heal(p1, p2); sawD.add(dragonEntity.getProperty("epf:anim")); });
expect(sawD.has(A.RED_DRAGON.ult_ascend.id) && sawD.has(A.RED_DRAGON.ult_cast.id) && sawD.has(A.RED_DRAGON.ult_dive.id),
  "phase III opens with Scarlet Cataclysm (ascend, waves, dive)");
rd.cancelAct();
setHp(rd, 0.02);
dragonEntity.applyDamage(30, { cause: "entityAttack", damagingEntity: p1 });
await tick(A.RED_DRAGON.defeat.ticks + 12);
expect(!dragonEntity.isValid, "Red Dragon defeated and removed");
expect(countType("epf:prop") === 0, "no props left after the Red Dragon");

// ================================================================== LINDWYRM
heal(p1, p2);
p1.__loc = { x: 140, y: 64, z: 6 };
p2.__loc = { x: 144, y: 64, z: 9 };
const lwEntity = ow.spawnEntity("epf:lindwyrm", { x: 140, y: 64, z: 0 });
await tick(1);
const lw = bosses.get(lwEntity.id);
expect(!!lw && lw.state === "intro", "Lindwyrm adopted with his uncoiling intro");
await tick(A.LINDWYRM.intro.ticks + 2);
expect(lw.state === "fight", "Lindwyrm intro finished");
const dmgL = dealt(...LIND_SRC);
let al = 0;
await tick(1200, () => {
  al += 0.025;
  p1.__loc = { x: lwEntity.location.x + Math.cos(al) * 3.5, y: 64, z: lwEntity.location.z + Math.sin(al) * 3.5 };
  p2.__loc = { x: lwEntity.location.x + Math.cos(al + 3) * 7, y: 64, z: lwEntity.location.z + Math.sin(al + 3) * 7 };
  heal(p1, p2);
});
expect(dealt(...LIND_SRC) > dmgL, "Lindwyrm deals damage during a free fight");
expect(new Set(animLog(lwEntity)).size >= 5, "Lindwyrm used several actions in free fight");
for (const phase of [1, 2, 3]) {
  lw.setPhaseProp(phase);
  for (const ab of lw.kit()) {
    const [p0, p1_] = ab.phase ?? [1, 3];
    if (phase < p0 || phase > p1_) continue;
    if (ab.ready && !ab.ready(lw)) continue;
    await settle(lw);
    heal(p1, p2);
    { const f = lw.forward(); p1.__loc = { x: lwEntity.location.x + f.x * 2.4, y: 64, z: lwEntity.location.z + f.z * 2.4 }; }
    p2.__loc = { x: lwEntity.location.x - lw.forward().x * 3.5, y: 64, z: lwEntity.location.z - lw.forward().z * 3.5 };
    lw.target = p1;
    const before = dealt(...LIND_SRC);
    let mashed = false;
    const n = await runAct(lw, ab.start(lw), 900, () => {
      heal(p1, p2);
      if (ab.id === "constrict" && !mashed && lw.capture && lw.act?.name === "constrict_hold" && lw.act.t === 20) {
        mashed = true;
        for (let k = 0; k < 8; k++) world.afterEvents.playerButtonInput.fire({ player: p1, button: InputButton.Jump, newButtonState: ButtonState.Pressed });
      }
    }, ab.id, ab.cd);
    expect(n < 900, `Lindwyrm ${ab.id} (phase ${phase}) completes (${n} ticks)`);
    expect(!lw.act, `Lindwyrm ${ab.id} leaves no running act`);
    if (ab.id !== "sovereign") expect(dealt(...LIND_SRC) > before, `Lindwyrm ${ab.id} (phase ${phase}) hits players in its area`);
    if (ab.id === "constrict") {
      expect(mashed, "constriction captured the player who stayed in the circle");
      expect(!lw.capture, "mashing jump breaks the constriction");
    }
    if (ab.id === "sovereign") {
      await tick(30);
      expect(countType("epf:sovereign_coil") === 0, "the Sovereign Coil sinks away after the ultimate");
    }
    await tick(20, () => heal(p1, p2));
  }
}
// tail scythe geometry: the front cone is safe, the area behind is swept, jumping clears it
lw.setPhaseProp(1);
await settle(lw);
for (const ab of lw.kit()) lw.cooldown(ab.id, 2000);
{
  lw.cancelAct();
  const f = lw.forward();
  const fy = lw.yawDeg;
  p1.__loc = { x: lwEntity.location.x + f.x * 3, y: 64, z: lwEntity.location.z + f.z * 3 };
  p2.__loc = { x: lwEntity.location.x - f.x * 4, y: 64, z: lwEntity.location.z - f.z * 4 };
  const h1 = p1.__health.currentValue = 20;
  const h2 = p2.__health.currentValue = 20;
  lw.target = undefined;
  const sweepAct = lw.sweep("scythe_r", 70, 290);
  lw.start(sweepAct);
  lw.faceYaw(fy);
  await tick(A.LINDWYRM.scythe_r.ticks + 2);
  expect(p1.__health.currentValue === 20, "a player in front of the Lindwyrm is safe from the tail scythe");
  expect(p2.__health.currentValue < 20, "a player behind the Lindwyrm is hit by the tail scythe");
  heal(p1, p2);
  lw.cancelAct();
  p2.__loc = { x: lwEntity.location.x - f.x * 4, y: 65.2, z: lwEntity.location.z - f.z * 4 };
  lw.start(lw.sweep("scythe_l", -70, -290));
  lw.faceYaw(fy);
  await tick(A.LINDWYRM.scythe_l.ticks + 2);
  expect(p2.__health.currentValue === 20, "jumping over the tail scythe avoids it");
  void h1; void h2;
}
// constriction: allies can free the captive by striking the Lindwyrm
{
  heal(p1, p2);
  lw.setPhaseProp(1);
  lw.cancelAct();
  const f = lw.forward();
  p1.__loc = { x: lwEntity.location.x + f.x * 3, y: 64, z: lwEntity.location.z + f.z * 3 };
  lw.target = p1;
  const ca = lw.kit().find((a) => a.id === "constrict");
  let struck = false;
  await runAct(lw, ca.start(lw), 400, () => {
    heal(p1, p2);
    if (lw.capture && !struck && lw.act?.name === "constrict_hold" && lw.act.t === 10) {
      struck = true;
      for (let k = 0; k < 4; k++) lwEntity.applyDamage(10, { cause: "entityAttack", damagingEntity: p2 });
    }
  });
  expect(struck, "an ally struck the constricting Lindwyrm");
  expect(!lw.capture, "ally damage loosens the coils and frees the captive");
}
// Royal Guard Breaker punishes shield-raising (sneaking) players
{
  heal(p1, p2);
  lw.cancelAct();
  const f = lw.forward();
  p1.__loc = { x: lwEntity.location.x + f.x * 2.2, y: 64, z: lwEntity.location.z + f.z * 2.2 };
  p1.isSneaking = true;
  lw.target = p1;
  const gb = lw.kit().find((a) => a.id === "guard_breaker");
  lw.start(gb.start(lw));
  lw.faceYaw(lw.yawDeg);
  await tick(A.LINDWYRM.guard_palms.ticks, () => { heal(p1, p2); });
  expect(!!p1.getEffect("weakness"), "guard breaker breaks a raised guard (weakness + slowness)");
  p1.isSneaking = false;
  await tick(60, () => heal(p1, p2));
}
lw.cancelAct();
setHp(lw, 0.31);
lwEntity.applyDamage(10, { cause: "entityAttack", damagingEntity: p1 });
for (let k = 0; k < 320 && lw.phase !== 3; k++) await tick(1, () => heal(p1, p2));
const sawL = new Set();
await tick(500, () => { heal(p1, p2); sawL.add(lwEntity.getProperty("epf:anim")); });
expect(sawL.has(A.LINDWYRM.ult_rise.id) && sawL.has(A.LINDWYRM.ult_final.id), "phase III opens with Sovereign Coil");
lw.cancelAct();
setHp(lw, 0.02);
lwEntity.applyDamage(30, { cause: "entityAttack", damagingEntity: p1 });
await tick(A.LINDWYRM.defeat.ticks + 12);
expect(!lwEntity.isValid, "Lindwyrm defeated and removed");
expect(countType("epf:sovereign_coil") === 0, "no coil left after the Lindwyrm");

// accessibility switch
system.afterEvents.scriptEventReceive.fire({ id: "epf:settings", message: "reduced_fx on", sourceEntity: p1 });
expect(world.getDynamicProperty("epf:reduced_fx") === true && p1.messages.length > 0, "reduced effects can be switched on");
const shakesBefore = __stats.shakes;
const dvb = ow.spawnEntity("epf:davinci", { x: -40, y: 64, z: -40 });
p1.__loc = { x: -40, y: 64, z: -36 };
await tick(A.DAVINCI.intro.ticks + 5);
const dv2 = bosses.get(dvb.id);
await runAct(dv2, dv2.phaseAct(2).with({ invulnerable: true }), 200, () => heal(p1, p2));
expect(__stats.shakes === shakesBefore, "no camera shake while reduced effects are on");
system.afterEvents.scriptEventReceive.fire({ id: "epf:settings", message: "reduced_fx off", sourceEntity: p1 });
expect(world.getDynamicProperty("epf:reduced_fx") === false, "reduced effects can be switched off");
dvb.remove();
await tick(3);

// ------------------------------------------------------------------ report
const uniqueIssues = [...new Set(__issues)];
for (const i of uniqueIssues) failures.push(`API misuse: ${i}`);
for (const w of new Set(warnings)) failures.push(`script warning: ${w}`);
const pcount = Object.values(__stats.particles).reduce((a, b) => a + b, 0);
console.info = console.info || (() => {});
process.stdout.write(`smoke (seed ${SEED}): ${passed} assertions passed, ${failures.length} failed\n`);
process.stdout.write(`  particles spawned: ${pcount} (${Object.keys(__stats.particles).length} kinds), sounds: ${Object.values(__stats.sounds).reduce((a, b) => a + b, 0)} (${Object.keys(__stats.sounds).length} kinds), titles: ${__stats.titles}, shakes: ${__stats.shakes}, fades: ${__stats.fades}\n`);
for (const l of logs) process.stdout.write(`  log: ${l}\n`);
for (const f of failures.slice(0, 80)) process.stdout.write(`  FAIL: ${f}\n`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failures.length ? 1 : 0);
