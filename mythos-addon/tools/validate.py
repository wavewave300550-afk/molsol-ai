#!/usr/bin/env python3
"""
Cross-check the built packs (run tools/build.py first).

Every reference is resolved: manifests, client entities (geometry, textures, materials,
render controllers, animations, particle and sound maps), render controller variables,
animation controller states, animation bones and locators, Molang properties against the
behaviour entities, particles and their texture, sound files, item icons, recipes, and every
identifier and text key the scripts use. Exits non-zero on any error.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BP = ROOT / "build" / "Mythos_BP"
RP = ROOT / "build" / "Mythos_RP"
SRC = ROOT / "src"

errors: list[str] = []
warnings: list[str] = []


def err(msg: str) -> None:
    errors.append(msg)


def warn(msg: str) -> None:
    warnings.append(msg)


def load(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as e:  # noqa: BLE001
        err(f"{path.relative_to(ROOT)}: invalid JSON ({e})")
        return None


def all_json(folder: Path):
    for p in sorted(folder.rglob("*.json")):
        d = load(p)
        if d is not None:
            yield p, d


def texture_exists(ref: str) -> bool:
    return (RP / f"{ref}.png").exists() or (RP / f"{ref}.tga").exists()


VANILLA_MATERIALS = {"entity", "entity_alphatest", "entity_alphablend", "entity_emissive", "entity_emissive_alpha",
                     "entity_beam_additive", "entity_alphatest_change_color", "entity_change_color"}
VANILLA_PARTICLE_MATERIALS = {"particles_alpha", "particles_blend", "particles_add", "particles_opaque"}


def main() -> int:
    if not BP.exists() or not RP.exists():
        print("build/ not found: run python3 tools/build.py first")
        return 2

    # ------------------------------------------------------------------ parse everything
    for pack in (BP, RP):
        for _ in all_json(pack):
            pass

    # ------------------------------------------------------------------ manifests
    bpm, rpm = load(BP / "manifest.json"), load(RP / "manifest.json")
    uuids = [bpm["header"]["uuid"], rpm["header"]["uuid"]] + [m["uuid"] for m in bpm["modules"] + rpm["modules"]]
    if len(set(uuids)) != len(uuids):
        err("manifest UUIDs are not unique")
    if not any(d.get("uuid") == rpm["header"]["uuid"] for d in bpm["dependencies"]):
        err("behaviour pack does not depend on the resource pack")
    script = next((m for m in bpm["modules"] if m["type"] == "script"), None)
    if not script or not (BP / script["entry"]).exists():
        err("script entry missing")
    for pack in (BP, RP):
        if not (pack / "pack_icon.png").exists():
            err(f"{pack.name}: pack_icon.png missing")

    # ------------------------------------------------------------------ resource definitions
    geometries: dict[str, dict] = {}
    for p, d in all_json(RP / "models"):
        for g in d.get("minecraft:geometry", []):
            gid = g["description"]["identifier"]
            if gid in geometries:
                err(f"duplicate geometry {gid}")
            geometries[gid] = g
            tw, th = g["description"]["texture_width"], g["description"]["texture_height"]
            for b in g.get("bones", []):
                for c in b.get("cubes", []):
                    for face, f in (c.get("uv") or {}).items():
                        u, v = f["uv"]
                        w, h = f["uv_size"]
                        lo_u, hi_u = min(u, u + w), max(u, u + w)
                        lo_v, hi_v = min(v, v + h), max(v, v + h)
                        if lo_u < -0.01 or lo_v < -0.01 or hi_u > tw + 0.01 or hi_v > th + 0.01:
                            err(f"{gid}: bone {b['name']} {face} UV outside the texture")
    animations: dict[str, dict] = {}
    for p, d in all_json(RP / "animations"):
        animations.update(d.get("animations", {}))
    controllers: dict[str, dict] = {}
    for p, d in all_json(RP / "animation_controllers"):
        controllers.update(d.get("animation_controllers", {}))
    rcs: dict[str, dict] = {}
    for p, d in all_json(RP / "render_controllers"):
        rcs.update(d.get("render_controllers", {}))
    particles: dict[str, dict] = {}
    for p, d in all_json(RP / "particles"):
        pe = d["particle_effect"]
        particles[pe["description"]["identifier"]] = pe
        brp = pe["description"]["basic_render_parameters"]
        if brp["material"] not in VANILLA_PARTICLE_MATERIALS:
            err(f"particle {p.name}: unknown material {brp['material']}")
        if not texture_exists(brp["texture"]):
            err(f"particle {p.name}: texture {brp['texture']} missing")
        # particle Molang has no entity context: queries fail to resolve in game
        for q in sorted(set(re.findall(r"\b(?:q|query)\.[a-z_]+", json.dumps(pe)))):
            err(f"particle {p.name}: {q} is not available in particle Molang")
    sounds = load(RP / "sounds/sound_definitions.json")["sound_definitions"]
    for ev, sd in sounds.items():
        for s in sd["sounds"]:
            name = s["name"] if isinstance(s, dict) else s
            if not (RP / f"{name}.ogg").exists():
                err(f"sound {ev}: file {name}.ogg missing")

    # ------------------------------------------------------------------ behaviour entities
    bp_entities: dict[str, dict] = {}
    for p, d in all_json(BP / "entities"):
        e = d["minecraft:entity"]
        ident = e["description"]["identifier"]
        bp_entities[ident] = e
        groups = set(e.get("component_groups", {}))
        for ev_name, ev in e.get("events", {}).items():
            for op in ("add", "remove"):
                for g in ev.get(op, {}).get("component_groups", []):
                    if g not in groups:
                        err(f"{ident}: event {ev_name} uses unknown group {g}")
        def walk(o):
            if isinstance(o, dict):
                if "event" in o and isinstance(o["event"], str) and o.get("target", "self") == "self":
                    if o["event"] not in e.get("events", {}):
                        err(f"{ident}: event {o['event']} is not defined")
                for v in o.values():
                    walk(v)
            elif isinstance(o, list):
                for v in o:
                    walk(v)
        walk(e.get("components", {}))
        walk(e.get("component_groups", {}))

    # ------------------------------------------------------------------ client entities
    prop_re = re.compile(r"q(?:uery)?\.property\('([^']+)'\)")
    client_ids = set()
    for p, d in all_json(RP / "entity"):
        desc = d["minecraft:client_entity"]["description"]
        ident = desc["identifier"]
        client_ids.add(ident)
        where = f"client {ident}"
        if ident not in bp_entities:
            err(f"{where}: no behaviour entity")
        for k, t in desc.get("textures", {}).items():
            if not texture_exists(t):
                err(f"{where}: texture {k} -> {t} missing")
        for k, g in desc.get("geometry", {}).items():
            if g not in geometries:
                err(f"{where}: geometry {k} -> {g} undefined")
        for k, m in desc.get("materials", {}).items():
            if m not in VANILLA_MATERIALS:
                warn(f"{where}: material {m} is not a known vanilla entity material")
        anim_map = desc.get("animations", {})
        for short, full in anim_map.items():
            if full not in animations and full not in controllers:
                err(f"{where}: animation {short} -> {full} undefined")
        for short in desc.get("scripts", {}).get("animate", []):
            name = short if isinstance(short, str) else next(iter(short))
            if name not in anim_map:
                err(f"{where}: animate {name} not in animations")
        pmap = desc.get("particle_effects", {})
        for short, pid in pmap.items():
            if pid not in particles:
                err(f"{where}: particle {short} -> {pid} undefined")
        smap = desc.get("sound_effects", {})
        for short, sid in smap.items():
            if sid not in sounds:
                err(f"{where}: sound {short} -> {sid} undefined")
        # properties used by this entity's Molang must exist on the behaviour entity, client-synced
        bprops = bp_entities.get(ident, {}).get("description", {}).get("properties", {})
        molang_blobs = [json.dumps(desc.get("scripts", {}))]
        for short, full in anim_map.items():
            molang_blobs.append(json.dumps(animations.get(full) or controllers.get(full) or {}))
        for rc_name in desc.get("render_controllers", []):
            name = rc_name if isinstance(rc_name, str) else next(iter(rc_name))
            rc = rcs.get(name)
            if rc is None:
                err(f"{where}: render controller {name} undefined")
                continue
            molang_blobs.append(json.dumps(rc))
            arrays = {}
            for kind in ("geometries", "textures", "materials"):
                arrays.update(rc.get("arrays", {}).get(kind, {}))
            blob = json.dumps(rc)
            for kind, table in (("Geometry", desc.get("geometry", {})), ("Texture", desc.get("textures", {})),
                                ("Material", desc.get("materials", {}))):
                for ref in re.findall(rf"{kind}\.([A-Za-z0-9_]+)", blob):
                    if ref not in table:
                        err(f"{where}: {name} references {kind}.{ref}")
            for ref in re.findall(r"Array\.([A-Za-z0-9_]+)", blob):
                if f"Array.{ref}" not in arrays:
                    err(f"{where}: {name} references undefined Array.{ref}")
        for blob in molang_blobs:
            for prop in prop_re.findall(blob):
                if prop not in bprops:
                    err(f"{where}: Molang reads {prop}, not defined on the behaviour entity")
                elif not bprops[prop].get("client_sync"):
                    err(f"{where}: property {prop} is not client_sync")
        # bones and locators used by animations exist in some geometry of the entity
        bones, locators = set(), set()
        for g in desc.get("geometry", {}).values():
            for b in geometries.get(g, {}).get("bones", []):
                bones.add(b["name"])
                locators.update(b.get("locators", {}))
        for short, full in anim_map.items():
            a = animations.get(full)
            if a:
                for b in a.get("bones", {}):
                    if b not in bones:
                        warn(f"{where}: animation {short} animates missing bone {b}")
                for evs in a.get("particle_effects", {}).values():
                    for ev in evs if isinstance(evs, list) else [evs]:
                        if ev["effect"] not in pmap:
                            err(f"{where}: animation {short} particle {ev['effect']} not in particle map")
                        if ev.get("locator") and ev["locator"] not in locators:
                            err(f"{where}: animation {short} locator {ev['locator']} missing")
                for evs in a.get("sound_effects", {}).values():
                    for ev in evs if isinstance(evs, list) else [evs]:
                        if ev["effect"] not in smap:
                            err(f"{where}: animation {short} sound {ev['effect']} not in sound map")
            c = controllers.get(full)
            if c:
                states = c["states"]
                if c.get("initial_state", "default") not in states:
                    err(f"{where}: controller {full} initial state missing")
                for sname, st in states.items():
                    for an in st.get("animations", []):
                        an = an if isinstance(an, str) else next(iter(an))
                        if an not in anim_map:
                            err(f"{where}: controller {full}/{sname} plays unknown {an}")
                    for tr in st.get("transitions", []):
                        for target in tr:
                            if target not in states:
                                err(f"{where}: controller {full}/{sname} -> unknown state {target}")
                    for ev in st.get("particle_effects", []):
                        if ev["effect"] not in pmap:
                            err(f"{where}: controller {full}/{sname} particle {ev['effect']} not in map")
                        if ev.get("locator") and ev["locator"] not in locators:
                            err(f"{where}: controller {full}/{sname} locator {ev['locator']} missing")
    for ident in bp_entities:
        if ident not in client_ids:
            err(f"behaviour entity {ident} has no client entity")

    # ------------------------------------------------------------------ textures sanity
    for png in RP.rglob("*.png"):
        with Image.open(png) as im:
            w, h = im.size
            if w > 4096 or h > 4096:
                err(f"{png.relative_to(RP)} is {w}x{h} (too large)")

    # ------------------------------------------------------------------ items and recipes
    item_tex = load(RP / "textures/item_texture.json")["texture_data"]
    items = {}
    for p, d in all_json(BP / "items"):
        it = d["minecraft:item"]
        ident = it["description"]["identifier"]
        items[ident] = it
        icon = it["components"].get("minecraft:icon", {}).get("textures", {}).get("default")
        if icon not in item_tex:
            err(f"item {ident}: icon {icon} not in item_texture.json")
        elif not texture_exists(item_tex[icon]["textures"]):
            err(f"item {ident}: icon texture missing")
    for p, d in all_json(BP / "recipes"):
        r = d.get("minecraft:recipe_shaped") or d.get("minecraft:recipe_shapeless")
        res = r["result"]["item"]
        if res.startswith("mythos:") and res not in items:
            err(f"recipe {p.name}: result {res} undefined")
        if "pattern" in r:
            letters = set("".join(r["pattern"])) - {" "}
            if letters - set(r["key"]):
                err(f"recipe {p.name}: pattern letters without key")

    # ------------------------------------------------------------------ text
    langs = {}
    for pack in (BP, RP):
        codes = load(pack / "texts/languages.json")
        for code in codes:
            f = pack / "texts" / f"{code}.lang"
            if not f.exists():
                err(f"{pack.name}: {code}.lang missing")
                continue
            table = {}
            for ln in f.read_text(encoding="utf-8").splitlines():
                if ln and not ln.startswith("##"):
                    k, _, v = ln.partition("=")
                    table[k] = v
            langs[(pack.name, code)] = table
    rp_tables = {code: t for (pack, code), t in langs.items() if pack == RP.name}
    base = rp_tables.get("en_US", {})
    for code, t in rp_tables.items():
        if set(t) != set(base):
            err(f"{code}.lang keys differ from en_US: {sorted(set(t) ^ set(base))[:6]}")
    for ident in items:
        if f"item.{ident}.name" not in base:
            err(f"item {ident} has no name")
    for ident in bp_entities:
        if f"entity.{ident}.name" not in base:
            err(f"entity {ident} has no name")

    # ------------------------------------------------------------------ script references
    ts = {p: p.read_text(encoding="utf-8") for p in SRC.rglob("*.ts")}
    code = "\n".join(ts.values())
    keys = set(re.findall(r'\bT\(\s*"([a-z0-9_.]+)"', code))
    keys |= set(re.findall(r'"((?:msg|hud|codex|settings)\.[a-z0-9_.]+)"', code))
    # templated keys built from companion and ability ids
    ab_ids = re.findall(r'\{\s*id:\s*"([a-z_]+)",\s*icon:', code)
    comp_ids = re.findall(r'export const \w+: CompanionDef = \{\s*id:\s*"([a-z_]+)"', code)
    for cid in comp_ids:
        keys |= {f"{cid}.name", f"{cid}.lore"}
        for aid in ab_ids:
            keys |= {f"{cid}.ability.{aid}", f"{cid}.ability.{aid}.desc"}
    for k in sorted(keys):
        if f"mythos.{k}" not in base:
            err(f"text key mythos.{k} used by the scripts is missing")
    for sid in set(re.findall(r'"(mythos\.(?:long|sfx|ui)\.[a-z0-9_]+)"', code)):
        if sid not in sounds:
            err(f"script sound {sid} undefined")
    for pid in set(re.findall(r'"(mythos:[a-z0-9_]+)"', code)):
        known = pid in particles or pid in bp_entities or pid in items or pid in {"mythos:data", "mythos:owner"} \
            or pid.split(":", 1)[1] in {"pose", "size", "curl", "variant", "stage", "scale", "radius", "phase",
                                       "spin", "lift"} or pid.startswith(("mythos:mount", "mythos:despawn",
                                                                           "mythos:codex", "mythos:call",
                                                                           "mythos:dismiss", "mythos:items",
                                                                           "mythos:power",
                                                                           "mythos:resetcooldowns"))
        if not known:
            err(f"script identifier {pid} is unknown")
    for ev in set(re.findall(r'event\("(mythos:[a-z_]+)"\)', code)):
        if ev not in bp_entities["mythos:long"]["events"]:
            err(f"script triggers undefined entity event {ev}")
    for icon in set(re.findall(r'"(textures/[a-z0-9_/]*[a-z0-9_])"', code)):
        if not texture_exists(icon):
            err(f"script icon {icon} missing")
    for icon in set(re.findall(r'`\$\{UI\}([a-z]+)`', code)):
        if not texture_exists(f"textures/mythos/ui/{icon}"):
            err(f"codex icon {icon} missing")

    # ------------------------------------------------------------------ report
    for w in warnings:
        print(f"warning: {w}")
    for e in errors:
        print(f"ERROR: {e}")
    n_files = sum(1 for _ in BP.rglob("*") if _.is_file()) + sum(1 for _ in RP.rglob("*") if _.is_file())
    print(f"checked {n_files} files: {len(errors)} errors, {len(warnings)} warnings "
          f"({len(geometries)} geometries, {len(animations)} animations, {len(particles)} particles, "
          f"{len(sounds)} sound events, {len(bp_entities)} entities)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
