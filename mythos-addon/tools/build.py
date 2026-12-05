#!/usr/bin/env python3
"""
Build Mythos Companions.

    python3 tools/build.py            -> build/Mythos_BP, build/Mythos_RP, dist/Mythos_Companions.mcaddon

Everything in the packs is generated from the Python sources in tools/: the dragon's model,
textures and animations, the VFX scenery entities, particles, synthesized audio, icons and text.
The build also writes src/generated/constants.ts so the scripts share identifiers, pose ids,
durations and rig dimensions with the generated content, then compiles the TypeScript.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
import uuid
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import audio as AU          # noqa: E402
import icons as IC          # noqa: E402
import lang as LG           # noqa: E402
import long_anim as LA      # noqa: E402
import long_model as LM     # noqa: E402
import particles as PT      # noqa: E402
import ui_icons as UI       # noqa: E402
import vfx as VX            # noqa: E402

BUILD = ROOT / "build"
BP = BUILD / "Mythos_BP"
RP = BUILD / "Mythos_RP"
DIST = ROOT / "dist"
CACHE = ROOT / ".cache"
GENERATED = ROOT / "src" / "generated" / "constants.ts"

ADDON = "Mythos Companions"
BASE = "Mythos_Companions"
VERSION = [1, 0, 0]
MIN_ENGINE = [1, 26, 60]
SERVER_VERSION = "2.11.0"
SERVER_UI_VERSION = "2.3.0"


def _uuid(name: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"https://mythos-companions.addon/{name}"))


UUID = {k: _uuid(k) for k in ("bp", "bp_data", "bp_script", "rp", "rp_resources")}

ITEMS = {"seal": "mythos:jade_seal", "scepter": "mythos:ruyi_scepter"}
FAMILY = {"all": "mythos", "companion": "mythos_companion", "vfx": "mythos_vfx"}
LONG_ID = "mythos:long"
# dragon sizes (scale of the whole rig) used by the scripts
SIZES = {"follow": 0.85, "summon": 1.0, "mount": 1.6, "empire": 3.2}
# rider seat at mount size, entity space (+z forward): just behind the neck, on the back
SEAT = [0.0, 1.25, -0.8]
# seconds each scenery entity needs for its exit animation
RETREAT = {"sigil": 0.9, "cloud": 1.6, "xiangyun": 0.9, "pillar": 1.6, "spire": 1.0, "rock": 0.7, "coin": 0.5,
           "ingot": 0.5, "treasure": 0.6, "storm": 2.0, "lightning": 0.8, "pearl": 0.6, "ring": 1.0, "beam": 0.5}
# scenery entity properties: (type, range, default)
VFX_PROPS = {
    "variant": ("int", [0, 15], 0),
    "stage": ("int", [0, 3], 0),
    "scale": ("float", [0.0, 8.0], 1.0),
    "radius": ("float", [0.0, 32.0], 0.0),
    "phase": ("float", [-720.0, 720.0], 0.0),
    "spin": ("float", [-720.0, 720.0], 0.0),
    "lift": ("float", [-64.0, 64.0], 0.0),
}
LONG_PROPS = {
    "pose": ("int", [0, max(LA.POSES.values())], LA.POSES["summon"]),
    "size": ("float", [0.0, 6.0], 1.0),
    "curl": ("float", [-30.0, 30.0], 0.0),
}
LAYER_MATERIAL = {"body": "entity_alphatest", "glow": "entity_alphatest", "aura": "entity_alphablend"}
UI_DIR = "textures/mythos/ui"


# ============================================================================ io

def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def save_png(img, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, optimize=True)


def molang(e) -> str:
    return e.molang() if hasattr(e, "molang") else str(e)


def block(assigns) -> str:
    return "".join(f"{k}={molang(v)};" for k, v in assigns)


def props_json(props: dict) -> dict:
    out = {}
    for name, (kind, rng, default) in props.items():
        out[f"mythos:{name}"] = {"type": kind, "range": rng, "default": default, "client_sync": True}
    return out


# ============================================================================ manifests

def manifests() -> None:
    header = {"name": "pack.name", "description": "pack.description", "version": VERSION,
              "min_engine_version": MIN_ENGINE}
    write_json(BP / "manifest.json", {
        "format_version": 2,
        "header": {**header, "uuid": UUID["bp"]},
        "modules": [
            {"type": "data", "uuid": UUID["bp_data"], "version": VERSION},
            {"type": "script", "language": "javascript", "uuid": UUID["bp_script"], "version": VERSION,
             "entry": "scripts/main.js"},
        ],
        "dependencies": [
            {"uuid": UUID["rp"], "version": VERSION},
            {"module_name": "@minecraft/server", "version": SERVER_VERSION},
            {"module_name": "@minecraft/server-ui", "version": SERVER_UI_VERSION},
        ],
        "metadata": {"authors": ["Mythos Companions"], "product_type": "addon"},
    })
    write_json(RP / "manifest.json", {
        "format_version": 2,
        "header": {**header, "uuid": UUID["rp"]},
        "modules": [{"type": "resources", "uuid": UUID["rp_resources"], "version": VERSION}],
        "dependencies": [{"uuid": UUID["bp"], "version": VERSION}],
        "metadata": {"authors": ["Mythos Companions"], "product_type": "addon"},
    })


# ============================================================================ The Long

def long_pose(seconds=3.0, props=None):
    sim = LA.Sim(props={LA.PROP_POSE: 0, **(props or {})})
    for _ in range(int(seconds * 20)):
        sim.step()
    return sim.pose()


def build_long() -> dict:
    rig = LM.build()
    geos = {}
    for layer in rig.layers():
        out = rig.build_layer(layer)
        suffix = "" if layer == "body" else f"_{layer}"
        save_png(out["texture"], RP / "textures/mythos/entity" / f"long{suffix}.png")
        write_json(RP / "models/entity" / f"mythos_long{suffix}.geo.json", out["geometry"])
        geos[layer] = out["geometry"]["minecraft:geometry"][0]["description"]["identifier"]

    anims = LA.all_anims()
    write_json(RP / "animations/mythos_long.animation.json",
               {"format_version": "1.10.0", "animations": {a.name: a.json() for a in anims}})

    pose_ctrl = LA.controller()
    p = "q.property('mythos:pose')"
    calm = [{"effect": "gold_mote", "locator": "body_9"}, {"effect": "gold_mote", "locator": "head"},
            {"effect": "mist_trail", "locator": "body_14"}, {"effect": "mist_trail", "locator": "tail_tip"},
            {"effect": "pearl_glow", "locator": "pearl"}]
    ride = [{"effect": "flight_trail", "locator": "tail_tip"}, {"effect": "flight_trail", "locator": "body_9"},
            {"effect": "mist_trail", "locator": "body_14"}, {"effect": "gold_mote", "locator": "head"},
            {"effect": "pearl_glow", "locator": "pearl"}]
    veiled = [{"effect": "pearl_glow", "locator": "pearl"}]
    summon, dismiss, riding = LA.POSES["summon"], LA.POSES["dismiss"], LA.POSES["ride"]
    aura = {
        "initial_state": "veiled",
        "states": {
            "calm": {"particle_effects": calm,
                     "transitions": [{"riding": f"{p} == {riding}"},
                                     {"veiled": f"{p} == {summon} || {p} == {dismiss}"}]},
            "riding": {"particle_effects": ride, "transitions": [{"calm": f"{p} != {riding}"}]},
            "veiled": {"particle_effects": veiled,
                       "transitions": [{"calm": f"{p} != {summon} && {p} != {dismiss}"}]},
        },
    }
    write_json(RP / "animation_controllers/mythos_long.animation_controllers.json", {
        "format_version": "1.10.0",
        "animation_controllers": {pose_ctrl.name: pose_ctrl.json(), "controller.animation.mythos.long.aura": aura},
    })

    rcs = {}
    for layer in rig.layers():
        rc = {"geometry": f"Geometry.{layer}", "materials": [{"*": f"Material.{layer}"}],
              "textures": [f"Texture.{layer}"]}
        if layer != "body":
            rc["ignore_lighting"] = True
        rcs[f"controller.render.mythos.long.{layer}"] = rc

    effects = PT.effects()
    particle_map = {k.split(":", 1)[1][len("long_"):]: k for k in effects if k.startswith("mythos:long_")}
    sound_map = {ev.split(".")[-1]: ev for ev in AU.SOUNDS if ev.startswith("mythos.long.")}
    anim_map = {a.name.split(".")[-1]: a.name for a in anims}
    anim_map["pose"] = pose_ctrl.name
    anim_map["aura"] = "controller.animation.mythos.long.aura"
    for a in anims:
        d = a.json()
        for evs in d.get("sound_effects", {}).values():
            for ev in (evs if isinstance(evs, list) else [evs]):
                assert ev["effect"] in sound_map, f"animation sound {ev['effect']} has no sound event"
        for evs in d.get("particle_effects", {}).values():
            for ev in (evs if isinstance(evs, list) else [evs]):
                assert ev["effect"] in particle_map, f"animation particle {ev['effect']} has no effect"
    for st in aura["states"].values():
        for ev in st["particle_effects"]:
            assert ev["effect"] in particle_map, ev

    write_json(RP / "entity/mythos_long.entity.json", {
        "format_version": "1.10.0",
        "minecraft:client_entity": {"description": {
            "identifier": LONG_ID,
            "materials": {layer: LAYER_MATERIAL[layer] for layer in rig.layers()},
            "textures": {layer: f"textures/mythos/entity/long{'' if layer == 'body' else '_' + layer}"
                         for layer in rig.layers()},
            "geometry": {layer: geos[layer] for layer in rig.layers()},
            "render_controllers": [f"controller.render.mythos.long.{layer}" for layer in rig.layers()],
            "scripts": {
                "initialize": [block(LA.INIT.items())],
                "pre_animation": [block(LA.pre_animation())],
                "animate": ["swim", "limbs", "flow", "pose", "aura"],
                "should_update_bones_and_effects_offscreen": True,
            },
            "animations": anim_map,
            "particle_effects": particle_map,
            "sound_effects": sound_map,
            "enable_attachables": False,
            "hide_armor": True,
        }},
    })

    write_json(BP / "entities/mythos_long.json", {
        "format_version": "1.21.0",
        "minecraft:entity": {
            "description": {"identifier": LONG_ID, "is_spawnable": False, "is_summonable": True,
                            "properties": props_json(LONG_PROPS)},
            "component_groups": {
                "mythos:spirit": {
                    "minecraft:physics": {"has_gravity": False, "has_collision": False},
                    "minecraft:collision_box": {"width": 0.9, "height": 0.9},
                },
                "mythos:mount": {
                    "minecraft:physics": {"has_gravity": False, "has_collision": True},
                    "minecraft:collision_box": {"width": 1.6, "height": 1.4},
                    "minecraft:rideable": {
                        "seat_count": 1, "family_types": ["player"], "crouching_skip_interact": True,
                        "pull_in_entities": False, "dismount_mode": "on_top_center",
                        "interact_text": "action.interact.ride.horse",
                        "seats": [{"position": SEAT, "third_person_camera_radius": 8.0,
                                   "camera_relax_distance_smoothing": 6.0}],
                    },
                },
                "mythos:despawn": {"minecraft:instant_despawn": {}},
            },
            "components": {
                "minecraft:type_family": {"family": [FAMILY["all"], FAMILY["companion"], "mythos_long"]},
                "minecraft:health": {"value": 1000, "max": 1000},
                "minecraft:damage_sensor": {"triggers": [{"cause": "all", "deals_damage": "no"}]},
                "minecraft:pushable": {"is_pushable": False, "is_pushable_by_piston": False},
                "minecraft:knockback_resistance": {"value": 1.0},
                "minecraft:fire_immune": {},
                "minecraft:persistent": {},
                "minecraft:interact": {"interactions": [{
                    "on_interact": {"filters": {"test": "is_family", "subject": "other", "value": "player"},
                                    "event": "mythos:commune", "target": "self"},
                    "interact_text": "action.interact.mythos.commune",
                    "swing": True,
                }]},
                "minecraft:conditional_bandwidth_optimization": {"default_values": {
                    "max_optimized_distance": 0.0, "max_dropped_ticks": 0, "use_motion_prediction_hints": True}},
            },
            "events": {
                "minecraft:entity_spawned": {"add": {"component_groups": ["mythos:spirit"]}},
                "mythos:mount_on": {"remove": {"component_groups": ["mythos:spirit"]},
                                    "add": {"component_groups": ["mythos:mount"]}},
                "mythos:mount_off": {"remove": {"component_groups": ["mythos:mount"]},
                                     "add": {"component_groups": ["mythos:spirit"]}},
                "mythos:despawn": {"add": {"component_groups": ["mythos:despawn"]}},
                "mythos:commune": {"sequence": []},
            },
        },
    })
    return {"rig": rig, "rcs": rcs}


# ============================================================================ scenery entities

def build_vfx() -> dict:
    specs = VX.all_specs()
    rcs = {}
    anims = {}
    kinds = {}
    for sp in specs:
        assert sp.key in RETREAT, f"no retreat time for {sp.key}"
        n = len(sp.variants)
        textures, geometry = {}, {}
        for layer, L in sp.layers.items():
            for vi, rig in enumerate(sp.variants):
                key = f"{layer}_{vi}"
                tex_path = f"textures/mythos/vfx/{sp.key}_{vi}_{layer}"
                if sp.custom_geo and layer in sp.custom_geo:
                    geo, tile = sp.custom_geo[layer]
                    save_png(tile, RP / f"{tex_path}.png")
                    write_json(RP / "models/entity/vfx" / f"{sp.key}_{vi}_{layer}.geo.json", geo)
                    ident = geo["minecraft:geometry"][0]["description"]["identifier"]
                else:
                    assert layer in rig.layers(), f"{rig.name} lacks layer {layer}"
                    out = rig.build_layer(layer)
                    save_png(out["texture"], RP / f"{tex_path}.png")
                    write_json(RP / "models/entity/vfx" / f"{sp.key}_{vi}_{layer}.geo.json", out["geometry"])
                    ident = out["geometry"]["minecraft:geometry"][0]["description"]["identifier"]
                textures[key] = tex_path
                geometry[key] = ident
            rc: dict = {"materials": [{"*": f"Material.{layer}"}]}
            if n > 1:
                sel = f"math.mod(q.property('mythos:variant'), {n})"
                rc["arrays"] = {"geometries": {"Array.geo": [f"Geometry.{layer}_{i}" for i in range(n)]},
                                "textures": {"Array.tex": [f"Texture.{layer}_{i}" for i in range(n)]}}
                rc["geometry"] = f"Array.geo[{sel}]"
                rc["textures"] = [f"Array.tex[{sel}]"]
            else:
                rc["geometry"] = f"Geometry.{layer}_0"
                rc["textures"] = [f"Texture.{layer}_0"]
            if L.ignore_lighting:
                rc["ignore_lighting"] = True
            if L.light_mult:
                rc["light_color_multiplier"] = L.light_mult
            if L.uv_anim:
                rc["uv_anim"] = {"offset": L.uv_anim, "scale": [1.0, 1.0]}
            rcs[f"controller.render.mythos.vfx_{sp.key}.{layer}"] = rc
        for a in sp.anims:
            anims[a.name] = a.json()
        write_json(RP / "entity" / f"mythos_vfx_{sp.key}.entity.json", {
            "format_version": "1.10.0",
            "minecraft:client_entity": {"description": {
                "identifier": sp.ident,
                "materials": {layer: L.material for layer, L in sp.layers.items()},
                "textures": textures,
                "geometry": geometry,
                "render_controllers": [f"controller.render.mythos.vfx_{sp.key}.{layer}" for layer in sp.layers],
                "scripts": {"pre_animation": [block(sp.pre)], "animate": [f"a{i}" for i in range(len(sp.anims))]},
                "animations": {f"a{i}": a.name for i, a in enumerate(sp.anims)},
                "enable_attachables": False,
                "hide_armor": True,
            }},
        })
        write_json(BP / "entities" / f"mythos_vfx_{sp.key}.json", {
            "format_version": "1.21.0",
            "minecraft:entity": {
                "description": {"identifier": sp.ident, "is_spawnable": False, "is_summonable": True,
                                "properties": props_json(VFX_PROPS)},
                "component_groups": {"mythos:despawn": {"minecraft:instant_despawn": {}}},
                "components": {
                    "minecraft:type_family": {"family": [FAMILY["all"], FAMILY["vfx"], "inanimate"]},
                    "minecraft:collision_box": {"width": 0.1, "height": 0.1},
                    "minecraft:physics": {"has_gravity": False, "has_collision": False},
                    "minecraft:pushable": {"is_pushable": False, "is_pushable_by_piston": False},
                    "minecraft:damage_sensor": {"triggers": [{"cause": "all", "deals_damage": "no"}]},
                    "minecraft:health": {"value": 1, "max": 1},
                    "minecraft:fire_immune": {},
                    "minecraft:knockback_resistance": {"value": 1.0},
                    "minecraft:timer": {"time": sp.life, "looping": False, "randomInterval": False,
                                        "time_down_event": {"event": "mythos:despawn", "target": "self"}},
                },
                "events": {"mythos:despawn": {"add": {"component_groups": ["mythos:despawn"]}}},
            },
        })
        kinds[sp.key] = {"id": sp.ident, "variants": n, "retreat": RETREAT[sp.key]}
    write_json(RP / "animations/mythos_vfx.animation.json", {"format_version": "1.10.0", "animations": anims})
    return {"rcs": rcs, "kinds": kinds}


# ============================================================================ particles, audio

def build_particles() -> list:
    save_png(PT.build_atlas(), RP / f"{PT.ATLAS}.png")
    effects = PT.effects()
    for ident, doc in effects.items():
        write_json(RP / "particles" / f"{ident.split(':', 1)[1]}.json", doc)
    return sorted(effects)


def build_audio(log) -> list:
    write_json(RP / "sounds/sound_definitions.json", AU.sound_definitions())
    AU.render_all(str(RP), cache_dir=str(CACHE / "audio"), log=log)
    return sorted(AU.SOUNDS)


# ============================================================================ items, icons, text

def build_items(rig) -> None:
    icons = {"jade_seal": IC.jade_seal(), "ruyi_scepter": IC.ruyi_scepter()}
    for name, img in icons.items():
        save_png(img, RP / "textures/mythos/items" / f"{name}.png")
    write_json(RP / "textures/item_texture.json", {
        "resource_pack_name": "mythos", "texture_name": "atlas.items",
        "texture_data": {f"mythos_{n}": {"textures": f"textures/mythos/items/{n}"} for n in icons},
    })
    for key, name, equipped in (("seal", "jade_seal", False), ("scepter", "ruyi_scepter", True)):
        write_json(BP / "items" / f"{name}.json", {
            "format_version": "1.21.60",
            "minecraft:item": {
                "description": {"identifier": ITEMS[key], "menu_category": {"category": "equipment"}},
                "components": {
                    "minecraft:icon": {"textures": {"default": f"mythos_{name}"}},
                    "minecraft:display_name": {"value": f"item.{ITEMS[key]}.name"},
                    "minecraft:max_stack_size": 1,
                    "minecraft:hand_equipped": equipped,
                    "minecraft:glint": True,
                    "minecraft:interact_button": True,
                    "minecraft:tags": {"tags": ["mythos:relic"]},
                },
            },
        })
    recipes = {
        "jade_seal": (["GEG", "EDE", "GEG"],
                      {"G": "minecraft:gold_ingot", "E": "minecraft:emerald", "D": "minecraft:diamond"}),
        "ruyi_scepter": (["  E", " G ", "G  "], {"G": "minecraft:gold_ingot", "E": "minecraft:emerald"}),
    }
    for name, (pattern, keys) in recipes.items():
        write_json(BP / "recipes" / f"{name}.json", {
            "format_version": "1.20.10",
            "minecraft:recipe_shaped": {
                "description": {"identifier": f"mythos:{name}"},
                "tags": ["crafting_table"],
                "pattern": pattern,
                "key": {k: {"item": v} for k, v in keys.items()},
                "unlock": [{"item": "minecraft:emerald"}],
                "result": {"item": f"mythos:{name}"},
            },
        })
    # Codex icons
    for name in UI.NAMES:
        save_png(UI.icon(name), RP / UI_DIR / f"{name}.png")
    save_png(UI.item_icon(icons["jade_seal"]), RP / UI_DIR / "items.png")
    pose = long_pose()
    save_png(UI.portrait_icon(rig, pose), RP / UI_DIR / "long.png")
    pack = IC.pack_icon(rig, pose)
    save_png(pack, RP / "pack_icon.png")
    save_png(pack, BP / "pack_icon.png")


def build_lang() -> None:
    for pack in (BP, RP):
        for code, table in LG.LANGS.items():
            keys = table if pack == RP else {k: v for k, v in table.items() if k.startswith("pack.")}
            lines = [f"{k}={v}" for k, v in keys.items()]
            for k, v in keys.items():
                assert "\n" not in v and "\t" not in v, k
            write_text(pack / "texts" / f"{code}.lang", "\n".join(lines) + "\n")
        write_json(pack / "texts/languages.json", list(LG.LANGS))


# ============================================================================ constants for the scripts

def ts(obj) -> str:
    return json.dumps(obj, ensure_ascii=False)


def build_constants(kinds: dict, sounds: list, particles: list) -> None:
    long = {
        "id": LONG_ID,
        "poses": LA.POSES,
        "dur": LA.DUR,
        "sizes": SIZES,
        "orbit": LM.ORBIT_R / 16.0,
        "chest": LM.AXIS_Y / 16.0,
        "seat": SEAT,
    }
    prop = {k: f"mythos:{k}" for k in list(LONG_PROPS) + list(VFX_PROPS)}
    union = lambda xs: "\n  | ".join(ts(x) for x in xs)  # noqa: E731
    text = f"""// Generated by tools/build.py — do not edit by hand.

export const ITEM = {ts(ITEMS)} as const;

export const FAMILY = {ts(FAMILY)} as const;

export const PROP = {ts(prop)} as const;

export type VfxKind =
  | {union(sorted(kinds))};

export const VFX: Readonly<Record<VfxKind, {{ id: string; variants: number; retreat: number }}>> = {ts(kinds)};

export type SoundId =
  | {union(sounds)};

export type ParticleId =
  | {union(particles)};

export const LONG = {ts(long)} as const;
"""
    write_text(GENERATED, text)


# ============================================================================ scripts

def build_scripts() -> None:
    tsc = ROOT / "node_modules" / ".bin" / "tsc"
    if not tsc.exists():
        raise SystemExit("TypeScript is not installed: run `npm install` in mythos-addon/")
    out = BP / "scripts"
    res = subprocess.run([str(tsc), "-p", str(ROOT / "tsconfig.json"), "--outDir", str(out)],
                         capture_output=True, text=True)
    if res.returncode != 0:
        print(res.stdout, res.stderr)
        raise SystemExit("TypeScript compilation failed")
    # every relative import must name its .js file for the game's module loader
    for js in out.rglob("*.js"):
        for spec in re.findall(r'from\s+"(\.{1,2}/[^"]+)"', js.read_text(encoding="utf-8")):
            assert spec.endswith(".js"), f"{js.name}: import {spec} lacks .js"
            assert (js.parent / spec).resolve().exists(), f"{js.name}: {spec} not found"


# ============================================================================ packaging

def zip_dir(zf: zipfile.ZipFile, folder: Path, arc_root: str) -> None:
    for path in sorted(folder.rglob("*")):
        if path.is_file():
            arc = path.relative_to(folder).as_posix()
            zf.write(path, f"{arc_root}/{arc}" if arc_root else arc)


def package() -> Path:
    DIST.mkdir(parents=True, exist_ok=True)
    addon = DIST / f"{BASE}.mcaddon"
    with zipfile.ZipFile(addon, "w", zipfile.ZIP_DEFLATED) as zf:
        zip_dir(zf, BP, "Mythos_BP")
        zip_dir(zf, RP, "Mythos_RP")
    for folder, suffix in ((BP, "BP"), (RP, "RP")):
        with zipfile.ZipFile(DIST / f"{BASE}_{suffix}.mcpack", "w", zipfile.ZIP_DEFLATED) as zf:
            zip_dir(zf, folder, "")
    return addon


# ============================================================================ main

def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--no-package", action="store_true", help="build the packs but skip dist/")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args()
    log = (lambda *a, **k: None) if args.quiet else print
    t0 = time.time()
    if BUILD.exists():
        shutil.rmtree(BUILD)

    def step(name, fn, *a):
        t = time.time()
        r = fn(*a)
        log(f"  {name:<12} {time.time() - t:5.1f}s")
        return r

    log(f"Building {ADDON} {'.'.join(map(str, VERSION))}")
    step("manifests", manifests)
    long = step("the long", build_long)
    vfx = step("scenery", build_vfx)
    write_json(RP / "render_controllers/mythos.render_controllers.json",
               {"format_version": "1.8.0", "render_controllers": {**long["rcs"], **vfx["rcs"]}})
    particles = step("particles", build_particles)
    sounds = step("audio", build_audio, lambda *a, **k: None)
    step("items/icons", build_items, long["rig"])
    step("text", build_lang)
    step("constants", build_constants, vfx["kinds"], sounds, particles)
    step("scripts", build_scripts)
    if not args.no_package:
        addon = step("package", package)
        log(f"-> {addon.relative_to(ROOT)} ({addon.stat().st_size / 1e6:.1f} MB)")
    log(f"done in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
