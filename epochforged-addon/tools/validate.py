"""
Static validation of the built EPOCHFORGED packs (run after build.py):

    python3 tools/validate.py

Complements Minecraft Creator Tools validation with add-on specific checks:
manifests and dependencies, geometry integrity (bones, parents, cycles, UV bounds,
texture sizes), client entities <-> geometry/textures/animations/controllers/render
controllers/locators/particles/sounds, animated bones exist in the right geometry,
controller states and transitions, Molang syntax sanity, sound files, BP entity
components (against the vanilla component index), properties and their ranges, loot
tables, language keys, and every identifier the compiled scripts reference
(particles, sounds, entities, effects, properties, translate keys, animation ids).
"""
from __future__ import annotations

import glob
import json
import os
import re
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
BP = os.path.join(ROOT, "build", "EPOCHFORGED_BP")
RP = os.path.join(ROOT, "build", "EPOCHFORGED_RP")
REF = json.load(open(os.path.join(HERE, "vanilla", "reference.json")))

errors: list = []
checks = {"n": 0}


def check(cond, msg):
    checks["n"] += 1
    if not cond:
        errors.append(msg)
    return cond


def rel(p):
    return os.path.relpath(p, ROOT)


def load_all(root):
    out = {}
    for p in glob.glob(os.path.join(root, "**", "*.json"), recursive=True):
        try:
            with open(p, encoding="utf-8") as f:
                out[p] = json.load(f)
            check(True, "")
        except Exception as e:  # noqa: BLE001
            check(False, f"invalid JSON {rel(p)}: {e}")
    return out


bp_json = {k: v for k, v in load_all(BP).items() if isinstance(v, dict)}
rp_json = {k: v for k, v in load_all(RP).items() if isinstance(v, dict)}


def molang_ok(expr):
    if not isinstance(expr, str):
        return True
    depth = 0
    for ch in expr:
        depth += ch == "("
        depth -= ch == ")"
        if depth < 0:
            return False
    if depth != 0:
        return False
    if re.search(r"[^=!<>]=[^=]", expr) and ";" not in expr:
        return False          # assignment outside a statement list
    return "query.property(" not in expr or re.search(r"query\.property\('epf:[a-z_]+'\)", expr) is not None


# ---------------------------------------------------------------- manifests
bpm = bp_json[os.path.join(BP, "manifest.json")]
rpm = rp_json[os.path.join(RP, "manifest.json")]
uuids = [bpm["header"]["uuid"], rpm["header"]["uuid"]] + [m["uuid"] for m in bpm["modules"] + rpm["modules"]]
check(len(set(uuids)) == len(uuids), "manifest UUIDs are not unique")
for u in uuids:
    check(re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", u), f"bad uuid {u}")
deps = {d.get("uuid") or d.get("module_name"): d["version"] for d in bpm["dependencies"]}
check(deps.get(rpm["header"]["uuid"]) == rpm["header"]["version"], "BP must depend on RP")
check(any(d.get("uuid") == bpm["header"]["uuid"] for d in rpm["dependencies"]), "RP must depend on BP")
script_mod = [m for m in bpm["modules"] if m["type"] == "script"]
check(len(script_mod) == 1 and os.path.exists(os.path.join(BP, script_mod[0]["entry"])), "script entry missing")
pkg_server = json.load(open(os.path.join(ROOT, "node_modules", "@minecraft", "server", "package.json")))["version"]
check(deps.get("@minecraft/server") == pkg_server, f"manifest @minecraft/server {deps.get('@minecraft/server')} != typings {pkg_server}")
check(bpm["header"]["min_engine_version"] == rpm["header"]["min_engine_version"], "min_engine_version differs")
for p in (BP, RP):
    ic = os.path.join(p, "pack_icon.png")
    if check(os.path.exists(ic), f"pack_icon missing in {rel(p)}"):
        w, h = Image.open(ic).size
        check(w == h and w >= 128, f"pack icon should be square and >= 128px: {w}x{h}")

# ---------------------------------------------------------------- geometry
geos = {}
for p, d in rp_json.items():
    if "minecraft:geometry" in d:
        for g in d["minecraft:geometry"]:
            geos[g["description"]["identifier"]] = g
for gid, g in geos.items():
    W, H = g["description"]["texture_width"], g["description"]["texture_height"]
    names = [b["name"] for b in g["bones"]]
    check(len(names) == len(set(names)), f"{gid}: duplicate bone names")
    parents = {b["name"]: b.get("parent") for b in g["bones"]}
    for b in g["bones"]:
        if b.get("parent"):
            check(b["parent"] in names, f"{gid}: bone {b['name']} has unknown parent {b['parent']}")
        for c in b.get("cubes", []):
            check(all(s >= 0 for s in c["size"]), f"{gid}: negative cube size in {b['name']}")
            for face, uv in c["uv"].items():
                u, v = uv["uv"]
                w, h = uv["uv_size"]
                u0, u1 = sorted((u, u + w))
                v0, v1 = sorted((v, v + h))
                check(0 <= u0 and u1 <= W and 0 <= v0 and v1 <= H, f"{gid}: {face} uv out of bounds in {b['name']}")
    for n in names:
        seen, cur = set(), n
        while cur:
            if not check(cur not in seen, f"{gid}: bone cycle at {n}"):
                break
            seen.add(cur)
            cur = parents.get(cur)


def geo_bones(gid):
    return {b["name"] for b in geos[gid]["bones"]} if gid in geos else set()


def geo_locators(gid):
    out = set()
    for b in geos.get(gid, {}).get("bones", []):
        out |= set(b.get("locators", {}).keys())
    return out


# ---------------------------------------------------------------- animations, controllers, render controllers
anims, ctrls, rcs = {}, {}, {}
for p, d in rp_json.items():
    if p.endswith(".animation.json"):
        anims.update(d.get("animations", {}))
    if "animation_controllers" in d:
        ctrls.update(d["animation_controllers"])
    if "render_controllers" in d:
        rcs.update(d["render_controllers"])

for name, a in anims.items():
    length = a.get("animation_length", 0)
    for bone, chans in a.get("bones", {}).items():
        for ch, vals in chans.items():
            check(ch in ("rotation", "position", "scale"), f"{name}: unknown channel {ch}")
            if isinstance(vals, list):
                check(len(vals) == 3, f"{name}/{bone}: {ch} array must have 3 components")
            if isinstance(vals, dict):
                for t, kv in vals.items():
                    check(0 <= float(t) <= length + 1e-6, f"{name}/{bone}: keyframe {t} outside length {length}")
                    vs = kv if isinstance(kv, list) else kv.get("pre", []) + kv.get("post", [])
                    for x in vs:
                        check(molang_ok(x), f"{name}/{bone}: bad molang {x}")
            else:
                for x in (vals if isinstance(vals, list) else [vals]):
                    check(molang_ok(x), f"{name}/{bone}: bad molang {x}")

sound_defs = rp_json[os.path.join(RP, "sounds", "sound_definitions.json")]["sound_definitions"]
for sid, sd in sound_defs.items():
    for s in sd["sounds"]:
        nm = s["name"] if isinstance(s, dict) else s
        check(os.path.exists(os.path.join(RP, nm + ".ogg")), f"sound file {nm}.ogg missing for {sid}")
particle_ids = {}
for p, d in rp_json.items():
    if "particle_effect" in d:
        desc = d["particle_effect"]["description"]
        particle_ids[desc["identifier"]] = d
        check(os.path.exists(os.path.join(RP, desc["basic_render_parameters"]["texture"] + ".png")),
              f"particle texture missing for {desc['identifier']}")
        for comp in d["particle_effect"]["components"].values():
            for x in json.dumps(comp).split('"'):
                if "variable." in x or "math." in x:
                    check(molang_ok(x), f"{desc['identifier']}: bad molang {x}")
item_tex = rp_json[os.path.join(RP, "textures", "item_texture.json")]["texture_data"]
for k, v in item_tex.items():
    check(os.path.exists(os.path.join(RP, v["textures"] + ".png")), f"item texture {v['textures']} missing")

client = {}
for p, d in rp_json.items():
    ce = d.get("minecraft:client_entity")
    if not ce:
        continue
    desc = ce["description"]
    ident = desc["identifier"]
    client[ident] = desc
    # nodes the client-entity schema requires to have at least one child when present
    for k in ("animations", "animation_controllers", "geometry", "particle_effects", "particle_emitters",
              "sound_effects", "render_controllers", "textures", "materials"):
        if k in desc:
            check(len(desc[k]) > 0, f"{ident}: description.{k} is empty (Node has too few children)")
    for k in ("animate", "initialize", "pre_animation", "variables"):
        if k in desc.get("scripts", {}):
            check(len(desc["scripts"][k]) > 0, f"{ident}: scripts.{k} is empty (Node has too few children)")
    gids = list(desc.get("geometry", {}).values())
    bones, locs = set(), set()
    for gid in gids:
        check(gid in geos, f"{ident}: geometry {gid} not defined")
        bones |= geo_bones(gid)
        locs |= geo_locators(gid)
    for key, tex in desc.get("textures", {}).items():
        check(os.path.exists(os.path.join(RP, tex + ".png")), f"{ident}: texture {tex}.png missing")
    amap = desc.get("animations", {})
    for key, aname in amap.items():
        if aname.startswith("controller."):
            check(aname in ctrls, f"{ident}: controller {aname} missing")
            continue
        if not check(aname in anims, f"{ident}: animation {aname} missing"):
            continue
        for bone in anims[aname].get("bones", {}):
            check(bone in bones, f"{ident}: animation {aname} animates unknown bone '{bone}'")
        for t, eff in anims[aname].get("particle_effects", {}).items():
            for e in (eff if isinstance(eff, list) else [eff]):
                check(e["effect"] in desc.get("particle_effects", {}), f"{ident}: {aname} uses unmapped particle {e['effect']}")
                check(e.get("locator", "") in locs, f"{ident}: {aname} uses unknown locator {e.get('locator')}")
        for t, eff in anims[aname].get("sound_effects", {}).items():
            for e in (eff if isinstance(eff, list) else [eff]):
                check(e["effect"] in desc.get("sound_effects", {}), f"{ident}: {aname} uses unmapped sound {e['effect']}")
    for e in desc.get("scripts", {}).get("animate", []):
        k = e if isinstance(e, str) else list(e)[0]
        check(k in amap, f"{ident}: animate refers to unknown key {k}")
        if isinstance(e, dict):
            check(molang_ok(list(e.values())[0]), f"{ident}: bad animate condition")
    for line in desc.get("scripts", {}).get("pre_animation", []) + desc.get("scripts", {}).get("initialize", []):
        check(molang_ok(line), f"{ident}: bad script line {line[:60]}")
    for short, pid in desc.get("particle_effects", {}).items():
        check(pid in particle_ids, f"{ident}: particle {pid} not defined")
    for short, sid in desc.get("sound_effects", {}).items():
        check(sid in sound_defs, f"{ident}: sound {sid} not defined")
    egg = desc.get("spawn_egg", {}).get("texture")
    if egg:
        check(egg in item_tex, f"{ident}: spawn egg texture {egg} not in item_texture.json")
    for entry in desc.get("render_controllers", []):
        rc_name = entry if isinstance(entry, str) else list(entry)[0]
        if not check(rc_name in rcs, f"{ident}: render controller {rc_name} missing"):
            continue
        rc = rcs[rc_name]
        arrays = rc.get("arrays", {})
        for kind, arrs in arrays.items():
            for arr_name, items in arrs.items():
                sect = {"textures": "textures", "geometries": "geometry", "materials": "materials"}[kind]
                for it in items:
                    check(it.split(".", 1)[1] in desc.get(sect, {}), f"{ident}: rc array item {it} missing")
        geo_ref = rc["geometry"]
        if geo_ref.startswith("Geometry."):
            check(geo_ref.split(".", 1)[1] in desc["geometry"], f"{ident}: rc geometry {geo_ref} missing")
        for t in rc["textures"]:
            if t.startswith("Texture."):
                check(t.split(".", 1)[1] in desc["textures"], f"{ident}: rc texture {t} missing")
        for m in rc["materials"]:
            for bone_pat, mv in m.items():
                check(mv.split(".", 1)[1] in desc["materials"], f"{ident}: rc material {mv} missing")
                if bone_pat != "*":
                    check(bone_pat in bones, f"{ident}: material bone pattern {bone_pat} matches no bone")
        for pv in rc.get("part_visibility", []):
            for bone_name, cond in pv.items():
                if bone_name != "*":
                    check(bone_name in bones, f"{ident}: part_visibility bone {bone_name} missing")
                check(molang_ok(cond), f"{ident}: bad part_visibility {cond}")
    # controllers used by this entity
    for key, aname in amap.items():
        if not aname.startswith("controller.") or aname not in ctrls:
            continue
        c = ctrls[aname]
        states = c["states"]
        check(c.get("initial_state", "default") in states, f"{aname}: initial state missing")
        for sname, st in states.items():
            for an in st.get("animations", []):
                k = an if isinstance(an, str) else list(an)[0]
                check(k in amap, f"{aname}/{sname}: animation key {k} not in {ident}")
            for tr in st.get("transitions", []):
                (to, cond), = tr.items()
                check(to in states, f"{aname}/{sname}: transition to unknown state {to}")
                check(molang_ok(cond), f"{aname}/{sname}: bad transition {cond}")

# ---------------------------------------------------------------- behaviour entities
bp_entities = {}
allowed = set(REF["entity_components"])
for p, d in bp_json.items():
    e = d.get("minecraft:entity")
    if not e:
        continue
    ident = e["description"]["identifier"]
    bp_entities[ident] = e
    for g in [e.get("components", {})] + list(e.get("component_groups", {}).values()):
        for comp in g:
            check(comp in allowed, f"{ident}: component {comp} not found in any vanilla entity")
    for ev_name, ev in e.get("events", {}).items():
        for gname in ev.get("add", {}).get("component_groups", []):
            check(gname in e.get("component_groups", {}), f"{ident}: event {ev_name} adds unknown group {gname}")
    check(ident in client, f"{ident}: no client entity")
    loot = e.get("components", {}).get("minecraft:loot")
    if loot:
        check(os.path.exists(os.path.join(BP, loot["table"])), f"{ident}: loot table {loot['table']} missing")
    for pname, pdef in e["description"].get("properties", {}).items():
        check(pdef.get("client_sync") is True, f"{ident}: property {pname} must sync to the client")
        check(pdef["range"][0] <= pdef["default"] <= pdef["range"][1], f"{ident}: property {pname} default out of range")
for ident in client:
    check(ident in bp_entities, f"client entity {ident} has no behaviour entity")

# ---------------------------------------------------------------- language
lang = {}
for line in open(os.path.join(RP, "texts", "en_US.lang"), encoding="utf-8"):
    if "=" in line:
        k, v = line.rstrip("\n").split("=", 1)
        lang[k] = v
for ident in bp_entities:
    check(f"entity.{ident}.name" in lang, f"lang key entity.{ident}.name missing")
    if bp_entities[ident]["description"].get("is_spawnable"):
        check(f"item.spawn_egg.entity.{ident}.name" in lang, f"spawn egg name for {ident} missing")
check("pack.name" in lang and "pack.description" in lang, "pack name/description missing from lang")

# ---------------------------------------------------------------- scripts
js = {}
for p in glob.glob(os.path.join(BP, "scripts", "**", "*.js"), recursive=True):
    src = open(p, encoding="utf-8").read()
    js[p] = src
    for imp in re.findall(r'from "(\.[^"]+)"', src):
        check(os.path.exists(os.path.normpath(os.path.join(os.path.dirname(p), imp))), f"{rel(p)}: import {imp} not found")
    check("debugger" not in src, f"{rel(p)}: debugger statement")
    check("console.log(" not in src, f"{rel(p)}: console.log debug spam left in scripts")
alljs = "\n".join(js.values())
used_particles = set(re.findall(r'"(epf:[a-z_]+)"', alljs)) & set(particle_ids) | set(
    re.findall(r'particle\([^,]+,\s*"([a-z_]+:[a-z_]+)"', alljs))
for pid in set(re.findall(r'particle\(\s*[\w.]+,\s*"([a-z_]+:[a-z_]+)"', alljs)):
    check(pid in particle_ids, f"script particle {pid} not defined")
for sid in set(re.findall(r'sound\(\s*[\w.]+,\s*"([a-z0-9_.]+)"', alljs)) | set(re.findall(r'"(epf\.[a-z0-9_.]+)"', alljs)) - set(lang):
    if sid.startswith("epf.") and sid not in lang and not sid.startswith("epf.hint") and not sid.startswith("epf.boss") \
            and not sid.startswith("epf.phase") and not sid.startswith("epf.defeat") and not sid.startswith("epf.settings"):
        check(sid in sound_defs, f"script sound {sid} not defined")
for key in set(re.findall(r'"(epf\.(?:hint|boss|phase|defeat|settings)\.[a-z0-9_.]+)"', alljs)):
    check(key in lang, f"script translate key {key} missing from en_US.lang")
for ent in set(re.findall(r'"(epf:[a-z_]+)"', alljs)) - set(particle_ids):
    if ent.startswith("epf:") and ent not in ("epf:anim", "epf:move", "epf:phase", "epf:state", "epf:charge", "epf:coils",
                                               "epf:variant", "epf:home", "epf:settings", "epf:reduced_fx"):
        check(ent in bp_entities, f"script entity/identifier {ent} not defined")
props_all = {pn for e in bp_entities.values() for pn in e["description"].get("properties", {})}
for prop in set(re.findall(r'(?:setProperty|getProperty|setProp)\(\s*"([a-z_]+:[a-z_]+)"', alljs)):
    check(prop in props_all, f"script property {prop} not declared on any entity")
effects = set(re.findall(r'"minecraft:([a-z_]+)"', open(os.path.join(ROOT, "node_modules", "@minecraft", "vanilla-data",
                                                                    "lib", "mojang-effect.d.ts")).read()))
for eff in set(re.findall(r'(?:addEffect|removeEffect)\(\s*"([a-z_]+)"', alljs)):
    check(eff in effects, f"effect {eff} is not a Minecraft effect")
fams = set()
for e in bp_entities.values():
    fams |= set(e["components"].get("minecraft:type_family", {}).get("family", []))
for fam in set(re.findall(r'families: \[([^\]]+)\]', alljs)):
    for f in re.findall(r'"([a-z_]+)"', fam):
        check(f in fams or f in ("arrow", "irongolem", "snowgolem", "wolf"), f"script family {f} unknown")

# animation ids the scripts use must match the controllers
gen = open(os.path.join(ROOT, "src", "generated", "anims.ts")).read()
for boss in ("davinci", "edison"):
    block = re.search(rf"export const {boss.upper()} = \{{(.*?)\}} as const;", gen, re.S).group(1)
    ids = {n: int(i) for n, i in re.findall(r"(\w+): \{ id: (\d+)", block)}
    ctrl = ctrls[f"controller.animation.epf.{boss}.action"]["states"]
    for n, i in ids.items():
        check(n in ctrl and any(f"== {i}" in list(t.values())[0] for t in ctrls[f"controller.animation.epf.{boss}.action"]
                                ["states"]["default"]["transitions"] if list(t)[0] == n), f"{boss}: action {n} id {i} not wired")
        check(i < 99, f"{boss}: action id {i} collides with the hidden id")
    rng = bp_entities[f"epf:{boss}"]["description"]["properties"]["epf:anim"]["range"]
    check(max(ids.values()) <= rng[1], f"{boss}: action ids exceed epf:anim range")

# ---------------------------------------------------------------- textures
for p in glob.glob(os.path.join(RP, "textures", "**", "*.png"), recursive=True):
    im = Image.open(p)
    check(im.mode == "RGBA", f"{rel(p)} is not RGBA")
    w, h = im.size
    check(w & (w - 1) == 0 and h & (h - 1) == 0, f"{rel(p)} size {im.size} is not a power of two")
for gid, g in geos.items():
    key = gid.split(".")[-1]
    tex = os.path.join(RP, "textures", "entity", "epf", f"{key}.png")
    if os.path.exists(tex):
        check(Image.open(tex).size == (g["description"]["texture_width"], g["description"]["texture_height"]),
              f"{gid}: texture size does not match geometry")

# no leftovers
for root in (BP, RP):
    for p in glob.glob(os.path.join(root, "**", "*"), recursive=True):
        base = os.path.basename(p)
        check(not (base.endswith((".tmp", ".bak", ".wav", ".ts", ".map")) or base.startswith(".")), f"temporary file left: {rel(p)}")

# generator sources: a repeated key in a dict literal silently overwrites the earlier entry
import ast  # noqa: E402
for src in sorted(glob.glob(os.path.join(HERE, "*.py")) + glob.glob(os.path.join(HERE, "models", "*.py"))):
    for node in ast.walk(ast.parse(open(src, encoding="utf-8").read())):
        if isinstance(node, ast.Dict):
            seen = set()
            for k in node.keys:
                if isinstance(k, ast.Constant) and isinstance(k.value, (str, int)):
                    check(k.value not in seen, f"{rel(src)}:{k.lineno}: duplicate dict key {k.value!r}")
                    seen.add(k.value)

print(f"{checks['n']} checks, {len(errors)} errors")
for e in errors[:200]:
    print("  ERROR:", e)
sys.exit(1 if errors else 0)
