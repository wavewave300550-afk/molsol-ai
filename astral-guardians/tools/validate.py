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

# --------------------------------------------------------------------------- 4. behaviour pack content
ref = load(os.path.join(HERE, "vanilla", "reference.json"))
vanilla_entity_components = set(ref["entity_components"])
vanilla_item_components = set(ref["item_components"]) | {"minecraft:glint", "minecraft:can_destroy_in_creative"}
ent = load(os.path.join(BP, "entities", "midnight_sentinel.json"))["minecraft:entity"]
props = ent["description"]["properties"]
ok(ent["description"]["identifier"] == sa.ENTITY_ID, "BP entity identifier mismatch")
ok(ent["description"].get("is_summonable") is True, "guardian entity must be summonable (scripts spawn it)")
for c in ent["components"]:
    ok(c in vanilla_entity_components, f"entity component {c} is not a known vanilla component")
for need in ("minecraft:physics", "minecraft:damage_sensor", "minecraft:transient", "minecraft:type_family"):
    ok(need in ent["components"], f"guardian entity is missing {need}")
ok("astral_guardian" in ent["components"]["minecraft:type_family"]["family"], "guardian entity needs the astral_guardian family")
ok(ent["components"]["minecraft:physics"].get("has_gravity") is False, "guardian must not fall")
for p in props.values():
    ok(p.get("client_sync") is True, "entity properties must be client synced")
item = load(os.path.join(BP, "items", "sigil.json"))["minecraft:item"]
for c in item["components"]:
    ok(c in vanilla_item_components, f"item component {c} is not known")
ok(item["components"]["minecraft:max_stack_size"] == 1, "the controller must not stack")
recipe = load(os.path.join(BP, "recipes", "sigil.json"))["minecraft:recipe_shaped"]
ok(recipe["result"]["item"] == item["description"]["identifier"], "recipe result is not the controller item")
used_keys = set("".join(recipe["pattern"]).replace(" ", ""))
ok(used_keys == set(recipe["key"].keys()), "recipe pattern and key disagree")
ok(all(len(r) == 3 for r in recipe["pattern"]) and len(recipe["pattern"]) == 3, "recipe pattern must be 3x3")

# --------------------------------------------------------------------------- 5. geometry / texture
geo = load(os.path.join(RP, "models", "entity", "midnight_sentinel.geo.json"))["minecraft:geometry"][0]
gd = geo["description"]
tex_path = os.path.join(RP, sa.TEXTURE_PATH + ".png")
size = png_size(tex_path) if os.path.isfile(tex_path) else None
ok(size is not None, "guardian texture missing")
ok(size == (gd["texture_width"], gd["texture_height"]), f"geometry texture size {gd['texture_width']}x{gd['texture_height']} != png {size}")
bone_names = [b["name"] for b in geo["bones"]]
ok(len(bone_names) == len(set(bone_names)), "duplicate bone names")
bones = set(bone_names)
locators = set()
n_cubes = 0
for b in geo["bones"]:
    ok("parent" not in b or b["parent"] in bones, f"bone {b['name']}: unknown parent")
    ok("parent" not in b or bone_names.index(b["parent"]) < bone_names.index(b["name"]), f"bone {b['name']}: parent must come first")
    locators |= set(b.get("locators", {}).keys())
    for c in b.get("cubes", []):
        n_cubes += 1
        ok(all(s >= 0 for s in c["size"]), f"bone {b['name']}: negative cube size")
        for face, uv in c["uv"].items():
            u0, v0 = uv["uv"]
            u1, v1 = u0 + uv["uv_size"][0], v0 + uv["uv_size"][1]
            ok(0 <= min(u0, u1) and max(u0, u1) <= gd["texture_width"] and 0 <= min(v0, v1) and max(v0, v1) <= gd["texture_height"],
               f"bone {b['name']}: {face} UV leaves the texture")
ok(n_cubes > 100, "model lost its detail?")

# --------------------------------------------------------------------------- 6. animations / controllers / client entity
anims = load(os.path.join(RP, "animations", "midnight_sentinel.animation.json"))["animations"]
ctrls = load(os.path.join(RP, "animation_controllers", "midnight_sentinel.animation_controllers.json"))["animation_controllers"]
rcs = load(os.path.join(RP, "render_controllers", "midnight_sentinel.render_controllers.json"))["render_controllers"]
ce = load(os.path.join(RP, "entity", "midnight_sentinel.entity.json"))["minecraft:client_entity"]["description"]
ok(ce["identifier"] == sa.ENTITY_ID, "client entity identifier mismatch")
ok(ce["geometry"]["default"] == gd["identifier"], "client entity geometry does not match the .geo.json identifier")
ok(os.path.isfile(os.path.join(RP, ce["textures"]["default"] + ".png")), "client entity texture missing")
for alias, full in ce["animations"].items():
    ok(full in anims or full in ctrls, f"client entity animation {alias} -> {full} does not exist")
for alias in ce["scripts"]["animate"]:
    ok(alias in ce["animations"], f"scripts.animate entry {alias} is not declared")
for rc in ce["render_controllers"]:
    ok(rc in rcs, f"render controller {rc} missing")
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
for alias, pid in ce["particle_effects"].items():
    ok(pid in particle_ids, f"client entity particle {alias} -> {pid} does not exist")
for name, a in anims.items():
    for b in a.get("bones", {}):
        ok(b in bones, f"{name}: animates unknown bone {b}")
    for _, entry in a.get("particle_effects", {}).items():
        for e in (entry if isinstance(entry, list) else [entry]):
            ok(e["effect"] in ce["particle_effects"], f"{name}: particle alias {e['effect']} not declared")
            ok("locator" not in e or e["locator"] in locators, f"{name}: unknown locator {e.get('locator')}")
    ok(a.get("animation_length", 0) > 0, f"{name}: no length")
for cname, c in ctrls.items():
    states = c["states"]
    ok(c["initial_state"] in states, f"{cname}: initial state missing")
    for sname, st in states.items():
        for an in st.get("animations", []):
            ok(an in ce["animations"], f"{cname}.{sname}: animation alias {an} not declared")
        for tr in st.get("transitions", []):
            for target, cond in tr.items():
                ok(target in states, f"{cname}.{sname}: transition to unknown state {target}")
                for prop in re.findall(r"q\.property\('([^']+)'\)", cond):
                    ok(prop in props, f"{cname}.{sname}: unknown property {prop}")
        for pe in st.get("particle_effects", []):
            ok(pe["effect"] in ce["particle_effects"], f"{cname}.{sname}: particle alias {pe['effect']} not declared")
            ok(pe.get("locator") in locators, f"{cname}.{sname}: unknown locator {pe.get('locator')}")
for expr_owner, text in (("animations", json.dumps(anims)), ("render controllers", json.dumps(rcs))):
    for prop in re.findall(r"q\.property\('([^']+)'\)", text):
        ok(prop in props, f"{expr_owner}: unknown property {prop}")
for rc in rcs.values():
    for entry in rc["materials"]:
        for bone, mat in entry.items():
            ok(bone == "*" or bone in bones, f"render controller material for unknown bone {bone}")
            ok(mat.split(".")[1] in ce["materials"], f"render controller uses undeclared material {mat}")
    for entry in rc.get("part_visibility", []):
        for bone in entry:
            ok(bone == "*" or bone in bones, f"render controller visibility for unknown bone {bone}")
ok(os.path.isfile(os.path.join(RP, "fogs", "astral_timestop.fog.json")), "time-stop fog missing")

# --------------------------------------------------------------------------- 7. sounds
sd_path = os.path.join(RP, "sounds", "sound_definitions.json")
sound_ids = set()
if ok(os.path.isfile(sd_path), "sounds/sound_definitions.json missing (build without --no-sounds)"):
    sdefs = load(sd_path)["sound_definitions"]
    sound_ids = set(sdefs)
    referenced = set()
    for sid, d in sdefs.items():
        ok(len(d["sounds"]) >= 1, f"sound {sid} has no files")
        for s in d["sounds"]:
            path = os.path.join(RP, s["name"] + ".ogg")
            referenced.add(os.path.normpath(path))
            if ok(os.path.isfile(path), f"sound {sid}: {s['name']}.ogg missing"):
                with open(path, "rb") as fh:
                    ok(fh.read(4) == b"OggS", f"sound {sid}: {s['name']}.ogg is not an Ogg file")
                ok(os.path.getsize(path) > 500, f"sound {sid}: {s['name']}.ogg is empty")
    for f in glob.glob(os.path.join(RP, "sounds", "**", "*.ogg"), recursive=True):
        ok(os.path.normpath(f) in referenced, f"{rel(f)} is not referenced by any sound definition")

# --------------------------------------------------------------------------- 8. script <-> packs
ts = src_text()
pose = ts_table(ts, "Pose")
ok(len(pose) == len(sa.POSES), f"Pose table has {len(pose)} entries, animations define {len(sa.POSES)}")
for name, pid in pose.items():
    ok(sa.POSE_ID.get(snake(name)) == pid, f"Pose.{name} = {pid} but the animation controller uses {sa.POSE_ID.get(snake(name))}")
ok(props["astral:pose"]["default"] == pose.get("Summon"), "astral:pose must default to the summon pose")
ok(props["astral:pose"]["range"][1] >= max(pose.values() or [0]), "astral:pose range too small")
time = ts_table(ts, "TIME")
expect = {
    "summonLength": sa.TIMING["summon"]["length"], "desummonLength": sa.TIMING["desummon"]["length"],
    "attackImpact": sa.TIMING["attack"]["impact"], "attackLength": sa.TIMING["attack"]["length"],
    "barrageBeat": sa.TIMING["barrage"]["beat"], "barrageEndImpact": sa.TIMING["barrage_end"]["impact"],
    "barrageEndLength": sa.TIMING["barrage_end"]["length"], "lanceImpact": sa.TIMING["lance"]["impact"],
    "lanceLength": sa.TIMING["lance"]["length"], "heavyImpact": sa.TIMING["heavy"]["impact"],
    "heavyLength": sa.TIMING["heavy"]["length"], "counterHitImpact": sa.TIMING["counter_hit"]["impact"],
    "counterHitLength": sa.TIMING["counter_hit"]["length"], "timestopCastImpact": sa.TIMING["timestop_cast"]["impact"],
    "timestopCastLength": sa.TIMING["timestop_cast"]["length"], "resumeLength": sa.TIMING["resume"]["length"],
}
for key, seconds in expect.items():
    ok(time.get(key) == round(seconds * 20), f"TIME.{key} = {time.get(key)} ticks but the animation says {seconds}s")
for name in ("summon", "desummon", "attack_r", "attack_l", "barrage_end", "lance", "heavy", "counter_hit", "timestop_cast", "resume"):
    a = anims[sa.NS + name]
    key = "attack" if name.startswith("attack") else name
    ok(abs(a["animation_length"] - sa.TIMING[key]["length"]) < 1e-6, f"animation {name} length differs from TIMING")
for sid in sorted(set(re.findall(r'"(astral\.[a-z_0-9]+)"', ts))):
    ok(sid in sound_ids, f"script plays unknown sound {sid}")
for pid in sorted(set(re.findall(r'"(astral:[a-z_0-9]+)"', ts))):
    known = (particle_ids | set(props) | {sa.ENTITY_ID, item["description"]["identifier"], "astral:timestop_fog",
             "astral:owner", "astral:got_sigil", "astral:guardian", "astral:ability", "astral:locked",
             "astral:sigil", "astral:reset", "astral:bind", "astral:list", "astral:debug"})
    ok(pid in known, f"script references unknown identifier {pid}")
fog = load(os.path.join(RP, "fogs", "astral_timestop.fog.json"))["minecraft:fog_settings"]["description"]["identifier"]
ok(fog == "astral:timestop_fog", "fog identifier mismatch")
for prop in re.findall(r'"(astral:(?:pose|moving|aim|ts_active))"', ts):
    ok(prop in props, f"script sets unknown property {prop}")

# --------------------------------------------------------------------------- 9. names and icons
lang = {}
for line in open(os.path.join(RP, "texts", "en_US.lang"), encoding="utf-8"):
    if "=" in line:
        k, v = line.rstrip("\n").split("=", 1)
        lang[k] = v
for key in ("pack.name", "pack.description", item["components"]["minecraft:display_name"]["value"], f"entity.{sa.ENTITY_ID}.name"):
    ok(key in lang, f"lang key {key} missing")
itex = load(os.path.join(RP, "textures", "item_texture.json"))["texture_data"]
icon_key = item["components"]["minecraft:icon"]["textures"]["default"]
ok(icon_key in itex and os.path.isfile(os.path.join(RP, itex[icon_key]["textures"] + ".png")), "item icon missing")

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
