"""
Static validation of the built packs:   python3 tools/validate.py

Minecraft Creator Tools validates each file's schema; this script checks what a schema cannot:
that every cross-reference in the add-on actually resolves - script <-> entity properties,
script <-> animation poses and timings, animations <-> bones and locators, client entity <->
geometry / textures / particles / controllers, sound definitions <-> audio files, compiled
script imports, manifests, and the layout of the .mcaddon itself.
"""
from __future__ import annotations

import glob
import json
import os
import re
import struct
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

import sentinel_anims as sa  # noqa: E402
import sovereign_anims as sva  # noqa: E402
import mender_anims as mva  # noqa: E402
import lamplighter_anims as lva  # noqa: E402
import warden_anims as wva  # noqa: E402

BP = os.path.join(ROOT, "build", "behavior_packs", "AstralGuardians_BP")
RP = os.path.join(ROOT, "build", "resource_packs", "AstralGuardians_RP")
SRC = os.path.join(ROOT, "src")
ADDON = os.path.join(ROOT, "dist", "AstralGuardians.mcaddon")
MIN_ENGINE = [1, 26, 10]

checks = 0
errors: list = []


def ok(cond: bool, msg: str) -> bool:
    global checks
    checks += 1
    if not cond:
        errors.append(msg)
    return bool(cond)


def load(path: str):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def rel(path: str) -> str:
    return os.path.relpath(path, ROOT)


def png_size(path: str):
    with open(path, "rb") as f:
        head = f.read(24)
    if head[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    return struct.unpack(">II", head[16:24])


def src_text() -> str:
    out = []
    for f in sorted(glob.glob(os.path.join(SRC, "**", "*.ts"), recursive=True)):
        with open(f, encoding="utf-8") as fh:
            out.append(fh.read())
    return "\n".join(out)


def ts_table(text: str, name: str) -> dict:
    m = re.search(r"export const %s = \{(.*?)\} as const;" % re.escape(name), text, re.S)
    if not m:
        return {}
    body = re.sub(r"/\*\*.*?\*/", "", m.group(1), flags=re.S)
    return {k: int(v) for k, v in re.findall(r"(\w+):\s*(-?\d+)", body)}


def snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


# --------------------------------------------------------------------------- 1. every JSON parses
json_files = sorted(glob.glob(os.path.join(ROOT, "build", "**", "*.json"), recursive=True))
parsed = {}
for f in json_files:
    try:
        parsed[f] = load(f)
        ok(True, "")
    except Exception as e:  # noqa: BLE001
        ok(False, f"{rel(f)}: invalid JSON ({e})")
for f in glob.glob(os.path.join(ROOT, "build", "**", "*"), recursive=True):
    if os.path.isfile(f):
        name = os.path.relpath(f, os.path.join(ROOT, "build"))
        inner = name.split(os.sep, 2)[2] if name.count(os.sep) >= 2 else name
        ok(inner == inner.lower() or inner.startswith("texts" + os.sep), f"{name}: file names inside a pack must be lower-case")
        ok(all(ord(c) < 128 for c in name), f"{name}: non-ASCII file name")

# --------------------------------------------------------------------------- 2. manifests
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
bpm, rpm = load(os.path.join(BP, "manifest.json")), load(os.path.join(RP, "manifest.json"))
uuids = []
for man, kind in ((bpm, "BP"), (rpm, "RP")):
    ok(man.get("format_version") == 2, f"{kind} manifest: format_version must be 2")
    h = man["header"]
    ok(bool(UUID_RE.match(h["uuid"])), f"{kind} manifest: bad header uuid")
    ok(h["min_engine_version"] == MIN_ENGINE, f"{kind} manifest: min_engine_version should be {MIN_ENGINE}")
    ok(len(h["version"]) == 3, f"{kind} manifest: version must have three parts")
    uuids.append(h["uuid"])
    for mod in man["modules"]:
        ok(bool(UUID_RE.match(mod["uuid"])), f"{kind} manifest: bad module uuid")
        uuids.append(mod["uuid"])
    ok(os.path.isfile(os.path.join(BP if kind == "BP" else RP, "pack_icon.png")), f"{kind}: pack_icon.png missing")
ok(len(set(uuids)) == len(uuids), "manifest UUIDs must all be different")
ok(any(d.get("uuid") == rpm["header"]["uuid"] for d in bpm["dependencies"]), "BP must depend on the RP")
ok(any(d.get("uuid") == bpm["header"]["uuid"] for d in rpm["dependencies"]), "RP must depend on the BP")
ok(bpm["header"]["version"] == rpm["header"]["version"], "BP and RP versions differ")
script_mod = [m for m in bpm["modules"] if m["type"] == "script"]
ok(len(script_mod) == 1 and os.path.isfile(os.path.join(BP, script_mod[0]["entry"])), "script module entry file missing")
server_dep = [d for d in bpm["dependencies"] if d.get("module_name") == "@minecraft/server"]
pkg = load(os.path.join(ROOT, "package.json"))
ok(len(server_dep) == 1 and server_dep[0]["version"] == pkg["devDependencies"]["@minecraft/server"],
   "manifest @minecraft/server version must equal the typings the scripts were checked against")
ok(not any("beta" in str(d.get("version")) for d in bpm["dependencies"]), "no beta script modules (would need an experiment toggle)")

# --------------------------------------------------------------------------- 3. compiled scripts
scripts = sorted(glob.glob(os.path.join(BP, "scripts", "**", "*.js"), recursive=True))
ok(len(scripts) >= 10, "compiled scripts missing")
for f in scripts:
    text = open(f, encoding="utf-8").read()
    for spec in re.findall(r"""(?:import|export)[^;]*?from\s+["']([^"']+)["']""", text):
        if spec.startswith("."):
            ok(spec.endswith(".js"), f"{rel(f)}: relative import '{spec}' needs a .js extension (Bedrock requires it)")
            ok(os.path.isfile(os.path.normpath(os.path.join(os.path.dirname(f), spec))), f"{rel(f)}: import '{spec}' does not resolve")
        else:
            ok(spec == "@minecraft/server", f"{rel(f)}: unexpected module '{spec}'")
    ok("require(" not in text, f"{rel(f)}: CommonJS require is not available in Bedrock")

# --------------------------------------------------------------------------- 4. shared pack content
ref = load(os.path.join(HERE, "vanilla", "reference.json"))
vanilla_entity_components = set(ref["entity_components"])
vanilla_item_components = set(ref["item_components"]) | {"minecraft:glint", "minecraft:can_destroy_in_creative"}
items = {}
for f in sorted(glob.glob(os.path.join(BP, "items", "*.json"))):
    it = load(f)["minecraft:item"]
    items[it["description"]["identifier"]] = it
    for c in it["components"]:
        ok(c in vanilla_item_components, f"{rel(f)}: item component {c} is not known")
    ok(it["components"]["minecraft:max_stack_size"] == 1, f"{rel(f)}: a controller must not stack")
item = items["astral:sigil"]
recipe_results = set()
for f in sorted(glob.glob(os.path.join(BP, "recipes", "*.json"))):
    recipe = load(f)["minecraft:recipe_shaped"]
    ok(recipe["result"]["item"] in items, f"{rel(f)}: recipe result is not a controller item")
    recipe_results.add(recipe["result"]["item"])
    used_keys = set("".join(recipe["pattern"]).replace(" ", ""))
    ok(used_keys == set(recipe["key"].keys()), f"{rel(f)}: recipe pattern and key disagree")
    ok(all(len(r) == 3 for r in recipe["pattern"]) and len(recipe["pattern"]) == 3, f"{rel(f)}: recipe pattern must be 3x3")
ok(recipe_results == set(items), "every controller item needs exactly one recipe")

all_anims, all_ctrls, all_rcs = {}, {}, {}
for f in glob.glob(os.path.join(RP, "animations", "*.json")):
    all_anims.update(load(f)["animations"])
for f in glob.glob(os.path.join(RP, "animation_controllers", "*.json")):
    all_ctrls.update(load(f)["animation_controllers"])
for f in glob.glob(os.path.join(RP, "render_controllers", "*.json")):
    all_rcs.update(load(f)["render_controllers"])

particle_ids = set()
for f in glob.glob(os.path.join(RP, "particles", "*.json")):
    pe = load(f)["particle_effect"]
    pid = pe["description"]["identifier"]
    ok(pid not in particle_ids, f"duplicate particle {pid}")
    ok(pid.startswith("astral:"), f"particle {pid} must be namespaced")
    particle_ids.add(pid)
    tex = pe["description"]["basic_render_parameters"]["texture"]
    ok(os.path.isfile(os.path.join(RP, tex + ".png")), f"particle {pid}: texture {tex} missing")
    ok(pe["description"]["basic_render_parameters"]["material"] in ("particles_alpha", "particles_blend", "particles_add"),
       f"particle {pid}: unknown material")
    comps = pe["components"]
    ok(any(k.startswith("minecraft:emitter_rate") for k in comps), f"particle {pid}: no emitter rate")
    ok(any(k.startswith("minecraft:emitter_lifetime") for k in comps), f"particle {pid}: no emitter lifetime")
    ok(any(k.startswith("minecraft:emitter_shape") for k in comps), f"particle {pid}: no emitter shape")
    ok("minecraft:particle_appearance_billboard" in comps and "minecraft:particle_lifetime_expression" in comps,
       f"particle {pid}: missing billboard / lifetime")
    uv = comps["minecraft:particle_appearance_billboard"]["uv"]
    tsize = png_size(os.path.join(RP, tex + ".png"))
    ok(tsize == (uv["texture_width"], uv["texture_height"]), f"particle {pid}: uv texture size != png size")
fog_ids = {load(f)["minecraft:fog_settings"]["description"]["identifier"] for f in glob.glob(os.path.join(RP, "fogs", "*.json"))}
ok({"astral:timestop_fog", "astral:noon_fog"} <= fog_ids, "time-stop fogs missing")


def check_entity(name: str, guardian: bool) -> dict:
    """Behaviour entity <-> client entity <-> geometry <-> texture <-> animations of one entity."""
    ent = load(os.path.join(BP, "entities", f"{name}.json"))["minecraft:entity"]
    ident = ent["description"]["identifier"]
    props = ent["description"].get("properties", {})
    ok(ent["description"].get("is_summonable") is True, f"{ident} must be summonable (scripts spawn it)")
    for c in ent["components"]:
        ok(c in vanilla_entity_components, f"{ident}: component {c} is not a known vanilla component")
    for need in ("minecraft:physics", "minecraft:damage_sensor", "minecraft:transient", "minecraft:type_family"):
        ok(need in ent["components"], f"{ident} is missing {need}")
    fam = ent["components"]["minecraft:type_family"]["family"]
    ok(("astral_guardian" in fam) if guardian else ("astral_prop" in fam), f"{ident}: wrong family {fam}")
    ok(ent["components"]["minecraft:physics"].get("has_gravity") is False, f"{ident} must not fall")
    for p in props.values():
        ok(p.get("client_sync") is True, f"{ident}: entity properties must be client synced")

    ce = load(os.path.join(RP, "entity", f"{name}.entity.json"))["minecraft:client_entity"]["description"]
    ok(ce["identifier"] == ident, f"{name}: client entity identifier mismatch")
    for key, value in ce.items():
        # seen in the game's content log: "particle_effects | Node has too few children (0 < 1)"
        ok(not (isinstance(value, (dict, list)) and len(value) == 0), f"{name}: client entity has an empty '{key}' (the game rejects empty nodes)")
    geo = load(os.path.join(RP, "models", "entity", f"{name}.geo.json"))["minecraft:geometry"][0]
    gd = geo["description"]
    ok(ce["geometry"]["default"] == gd["identifier"], f"{name}: client entity geometry does not match the .geo.json")
    tex_path = os.path.join(RP, ce["textures"]["default"] + ".png")
    size = png_size(tex_path) if os.path.isfile(tex_path) else None
    ok(size == (gd["texture_width"], gd["texture_height"]), f"{name}: geometry texture size != png {size}")
    bone_names = [b["name"] for b in geo["bones"]]
    ok(len(bone_names) == len(set(bone_names)), f"{name}: duplicate bone names")
    bones, locators, n_cubes = set(bone_names), set(), 0
    for b in geo["bones"]:
        ok("parent" not in b or (b["parent"] in bones and bone_names.index(b["parent"]) < bone_names.index(b["name"])),
           f"{name}: bone {b['name']} has a bad parent")
        locators |= set(b.get("locators", {}).keys())
        for c in b.get("cubes", []):
            n_cubes += 1
            ok(all(sz >= 0 for sz in c["size"]), f"{name}: bone {b['name']} has a negative cube size")
            for face, uv in c["uv"].items():
                u0, v0 = uv["uv"]
                u1, v1 = u0 + uv["uv_size"][0], v0 + uv["uv_size"][1]
                ok(0 <= min(u0, u1) and max(u0, u1) <= gd["texture_width"] and 0 <= min(v0, v1) and max(v0, v1) <= gd["texture_height"],
                   f"{name}: bone {b['name']} {face} UV leaves the texture")
    ok(n_cubes > (100 if guardian else 4), f"{name}: model lost its detail?")

    for alias, full in ce["animations"].items():
        ok(full in all_anims or full in all_ctrls, f"{name}: animation {alias} -> {full} does not exist")
    for alias in ce["scripts"]["animate"]:
        ok(alias in ce["animations"], f"{name}: scripts.animate entry {alias} is not declared")
    for rc in ce["render_controllers"]:
        ok(rc in all_rcs, f"{name}: render controller {rc} missing")
        for entry in all_rcs.get(rc, {}).get("materials", []):
            for bone, mat in entry.items():
                ok(bone == "*" or bone in bones, f"{name}: render controller material for unknown bone {bone}")
                ok(mat.split(".")[1] in ce["materials"], f"{name}: render controller uses undeclared material {mat}")
        for entry in all_rcs.get(rc, {}).get("part_visibility", []):
            for bone, cond in entry.items():
                ok(bone == "*" or bone in bones, f"{name}: render controller visibility for unknown bone {bone}")
                for prop in re.findall(r"q\.property\('([^']+)'\)", str(cond)):
                    ok(prop in props, f"{name}: render controller uses unknown property {prop}")
    for alias, pid in ce.get("particle_effects", {}).items():
        ok(pid in particle_ids, f"{name}: particle {alias} -> {pid} does not exist")
    for alias, full in ce["animations"].items():
        if full in all_anims:
            a = all_anims[full]
            ok(a.get("animation_length", 0) > 0, f"{full}: no length")
            for b in a.get("bones", {}):
                ok(b in bones, f"{full}: animates unknown bone {b}")
            for prop in re.findall(r"q\.property\('([^']+)'\)", json.dumps(a)):
                ok(prop in props, f"{full}: unknown property {prop}")
            for _, entry in a.get("particle_effects", {}).items():
                for e in (entry if isinstance(entry, list) else [entry]):
                    ok(e["effect"] in ce.get("particle_effects", {}), f"{full}: particle alias {e['effect']} not declared")
                    ok("locator" not in e or e["locator"] in locators, f"{full}: unknown locator {e.get('locator')}")
        else:
            c = all_ctrls[full]
            states = c["states"]
            ok(c["initial_state"] in states, f"{full}: initial state missing")
            for sname, st in states.items():
                for an in st.get("animations", []):
                    ok(an in ce["animations"], f"{full}.{sname}: animation alias {an} not declared")
                for tr in st.get("transitions", []):
                    for target, cond in tr.items():
                        ok(target in states, f"{full}.{sname}: transition to unknown state {target}")
                        for prop in re.findall(r"q\.property\('([^']+)'\)", cond):
                            ok(prop in props, f"{full}.{sname}: unknown property {prop}")
                for pe in st.get("particle_effects", []):
                    ok(pe["effect"] in ce.get("particle_effects", {}), f"{full}.{sname}: particle alias {pe['effect']} not declared")
                    ok(pe.get("locator") in locators, f"{full}.{sname}: unknown locator {pe.get('locator')}")
    return {"ident": ident, "props": props, "anims": {a: f for a, f in ce["animations"].items() if f in all_anims}}


def read_ts(path: str) -> str:
    with open(os.path.join(SRC, path), encoding="utf-8") as fh:
        return fh.read()


def check_guardian(name: str, mod, ts_dir: str) -> dict:
    """Everything check_entity does, plus the pose / timing contract with the guardian's script."""
    info = check_entity(name, True)
    props = info["props"]
    for need in ("astral:pose", "astral:moving", "astral:aim", "astral:ts_active"):
        ok(need in props, f"{name}: property {need} missing")
    ts = read_ts(os.path.join("guardians", ts_dir, "poses.ts"))
    pose = ts_table(ts, "Pose")
    ok(len(pose) == len(mod.POSES), f"{name}: Pose table has {len(pose)} entries, animations define {len(mod.POSES)}")
    for key, pid in pose.items():
        ok(mod.POSE_ID.get(snake(key)) == pid, f"{name}: Pose.{key} = {pid} but the controller uses {mod.POSE_ID.get(snake(key))}")
    ok(props["astral:pose"]["default"] == pose.get("Summon"), f"{name}: astral:pose must default to the summon pose")
    ok(props["astral:pose"]["range"][1] >= max(pose.values() or [0]), f"{name}: astral:pose range too small")
    time = ts_table(ts, "TIME")
    ok(len(time) >= 10, f"{name}: TIME table missing")
    for key, ticks in time.items():
        parts = snake(key).split("_")
        anim, field = "_".join(parts[:-1]), parts[-1]
        seconds = mod.TIMING.get(anim, {}).get(field)
        ok(seconds is not None and ticks == round(seconds * 20), f"{name}: TIME.{key} = {ticks} ticks but the animation says {seconds}s")
    for anim, t in mod.TIMING.items():
        if "length" not in t or "loop" in t:
            continue
        for short in ((anim + "_r", anim + "_l") if anim == "attack" else (anim,)):
            a = all_anims.get(mod.NS + short)
            ok(a is not None and abs(a["animation_length"] - t["length"]) < 1e-6, f"{name}: animation {short} length differs from TIMING")
    return info


sentinel = check_guardian("midnight_sentinel", sa, "midnight_sentinel")
sovereign = check_guardian("noon_sovereign", sva, "noon_sovereign")
shard = check_entity("sun_shard", False)
obelisk = check_entity("obelisk", False)
t = sva.TIMING["decree"]
ok(abs((t["impact"] - t["drop"]) - sva.OBELISK_FALL) < 1e-6, "the obelisk must land exactly when the decree strikes")
mender = check_guardian("dawn_mender", mva, "dawn_mender")
fragment = check_entity("fragment", False)
lamplighter = check_guardian("dusk_lamplighter", lva, "dusk_lamplighter")
moth = check_entity("cinder_moth", False)
bubble = check_entity("haze_bubble", False)
warden = check_guardian("vernal_warden", wva, "vernal_warden")
warden_props = [check_entity(n, False) for n in ("sproutling", "bramble", "thornbloom")]

# --------------------------------------------------------------------------- 6. custom blocks
BLOCK_COMPONENTS = {"minecraft:destructible_by_mining", "minecraft:destructible_by_explosion", "minecraft:loot", "minecraft:geometry",
                    "minecraft:material_instances", "minecraft:light_emission", "minecraft:map_color", "minecraft:tick"}
terrain = load(os.path.join(RP, "textures", "terrain_texture.json"))["texture_data"]
rp_blocks = load(os.path.join(RP, "blocks.json"))
block_ids = set()
script_text = src_text()
for f in glob.glob(os.path.join(BP, "blocks", "*.json")):
    blk = load(f)["minecraft:block"]
    bid = blk["description"]["identifier"]
    block_ids.add(bid)
    ok(bid.startswith("astral:"), f"block {bid} must be namespaced")
    comps = blk["components"]
    for c in comps:
        if c.startswith("minecraft:"):
            ok(c in BLOCK_COMPONENTS, f"block {bid}: component {c} is not one this validator knows")
        else:
            # a custom component: the script must register it, or the block fails to load
            ok(re.search(r'CAGE_COMPONENT\s*=\s*"%s"' % re.escape(c), script_text) is not None or f'registerCustomComponent("{c}"' in script_text,
               f"block {bid}: custom component {c} is not registered by the scripts")
            ok("minecraft:tick" in comps, f"block {bid}: {c} relies on onTick but the block has no minecraft:tick")
    loot = comps.get("minecraft:loot")
    if ok(loot is not None, f"block {bid} has no loot table and would drop itself"):
        lp = os.path.join(BP, loot)
        ok(os.path.isfile(lp) and load(lp).get("pools") == [], f"block {bid}: loot table must exist and be empty (it must never yield items)")
    ok(blk["description"].get("menu_category", {}).get("category") == "none", f"block {bid} must not be in the creative menu")
    for inst in comps["minecraft:material_instances"].values():
        tex = inst["texture"]
        if ok(tex in terrain, f"block {bid}: texture key {tex} missing from terrain_texture.json"):
            tp = os.path.join(RP, terrain[tex]["textures"] + ".png")
            ok(os.path.isfile(tp) and png_size(tp) == (16, 16), f"block {bid}: texture {terrain[tex]['textures']}.png missing or not 16x16")
    ok(bid in rp_blocks, f"block {bid} missing from the resource pack's blocks.json")
ok("astral:mended_stone" in block_ids, "the cage block is missing")

# --------------------------------------------------------------------------- 7. sounds
sd_path = os.path.join(RP, "sounds", "sound_definitions.json")
sound_ids = set()
if ok(os.path.isfile(sd_path), "sounds/sound_definitions.json missing (build without --no-sounds)"):
    sdefs = load(sd_path)["sound_definitions"]
    sound_ids = set(sdefs)
    referenced = set()
    for sid, d in sdefs.items():
        ok(len(d["sounds"]) >= 1, f"sound {sid} has no files")
        for snd in d["sounds"]:
            path = os.path.join(RP, snd["name"] + ".ogg")
            referenced.add(os.path.normpath(path))
            if ok(os.path.isfile(path), f"sound {sid}: {snd['name']}.ogg missing"):
                with open(path, "rb") as fh:
                    ok(fh.read(4) == b"OggS", f"sound {sid}: {snd['name']}.ogg is not an Ogg file")
                ok(os.path.getsize(path) > 500, f"sound {sid}: {snd['name']}.ogg is empty")
    for f in glob.glob(os.path.join(RP, "sounds", "**", "*.ogg"), recursive=True):
        ok(os.path.normpath(f) in referenced, f"{rel(f)} is not referenced by any sound definition")

# --------------------------------------------------------------------------- 8. script <-> packs
ts = src_text()
entity_ids = {sentinel["ident"], sovereign["ident"], shard["ident"], obelisk["ident"], mender["ident"], fragment["ident"],
              lamplighter["ident"], moth["ident"], bubble["ident"], warden["ident"]} | {w["ident"] for w in warden_props}
for sid in sorted(set(re.findall(r'"(astral\.[a-z_0-9]+)"', ts))):
    ok(sid in sound_ids, f"script plays unknown sound {sid}")
known = (particle_ids | fog_ids | entity_ids | block_ids | set(items) | set(sentinel["props"]) | {
    "astral:decay", "astral:loans",
    item["description"]["identifier"], "astral:owner", "astral:got_sigil", "astral:guardian", "astral:ability",
    "astral:locked", "astral:sigil", "astral:reset", "astral:bind", "astral:list", "astral:debug"})
for pid in sorted(set(re.findall(r'"(astral:[a-z_0-9]+)"', ts))):
    ok(pid in known, f"script references unknown identifier {pid}")
for name in ("midnight_sentinel", "noon_sovereign", "dawn_mender", "dusk_lamplighter", "vernal_warden"):
    gts = read_ts(os.path.join("guardians", name, "index.ts"))
    m = re.search(r'entityType:\s*"([^"]+)"', gts)
    ok(bool(m) and m.group(1) in entity_ids, f"{name}: entityType is not a pack entity")

# --------------------------------------------------------------------------- 9. names and icons
lang = {}
for line in open(os.path.join(RP, "texts", "en_US.lang"), encoding="utf-8"):
    if "=" in line:
        k, v = line.rstrip("\n").split("=", 1)
        lang[k] = v
for key in ["pack.name", "pack.description"] + [i["components"]["minecraft:display_name"]["value"] for i in items.values()] + [f"entity.{i}.name" for i in sorted(entity_ids)] + [f"tile.{b}.name" for b in sorted(block_ids)]:
    ok(key in lang, f"lang key {key} missing")
itex = load(os.path.join(RP, "textures", "item_texture.json"))["texture_data"]
for ident, it in items.items():
    icon_key = it["components"]["minecraft:icon"]["textures"]["default"]
    ok(icon_key in itex and os.path.isfile(os.path.join(RP, itex[icon_key]["textures"] + ".png")), f"{ident}: item icon missing")
config_ts = read_ts("config.ts")
for gid, iid in re.findall(r'"(astral:[a-z_]+)":\s*"(astral:sigil[a-z_]*)"', config_ts):
    ok(iid in items, f"config maps {gid} to an item that does not exist: {iid}")
    ok(gid in entity_ids, f"config maps an unknown guardian {gid} to an item")
ok(len(re.findall(r'"(astral:[a-z_]+)":\s*"(astral:sigil[a-z_]*)"', config_ts)) == len(items), "every controller item must belong to exactly one guardian")

# --------------------------------------------------------------------------- 10. the package
if ok(os.path.isfile(ADDON), "dist/AstralGuardians.mcaddon missing"):
    with zipfile.ZipFile(ADDON) as z:
        names = z.namelist()
        ok(z.testzip() is None, "mcaddon is corrupt")
        tops = sorted({n.split("/")[0] for n in names})
        ok(tops == ["AstralGuardians_BP", "AstralGuardians_RP"], f"mcaddon top-level folders: {tops}")
        for top in tops:
            ok(f"{top}/manifest.json" in names, f"{top}/manifest.json missing from the mcaddon")
            ok(f"{top}/pack_icon.png" in names, f"{top}/pack_icon.png missing from the mcaddon")
        ok(all("\\" not in n and not n.startswith("/") and ".." not in n for n in names), "mcaddon contains unsafe paths")
        disk = sum(len(f) for _, _, f in os.walk(BP)) + sum(len(f) for _, _, f in os.walk(RP))
        ok(len(names) == disk, f"mcaddon has {len(names)} files but the build has {disk}")
        ok("AstralGuardians_BP/scripts/main.js" in names, "scripts missing from the mcaddon")
        ok(any(n.endswith(".ogg") for n in names), "audio missing from the mcaddon")

if errors:
    print(f"VALIDATION FAILED: {len(errors)} error(s) in {checks} checks")
    for e in errors[:80]:
        print("  - " + e)
    sys.exit(1)
print(f"validation passed: {checks} checks, 0 errors")
