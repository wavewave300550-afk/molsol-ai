"""
EPOCHFORGED build: generates the complete Behavior Pack + Resource Pack, compiles the
TypeScript combat scripts and packages the importable .mcaddon.

    python3 tools/build.py          -> build/EPOCHFORGED_BP, build/EPOCHFORGED_RP, dist/EPOCHFORGED.mcaddon
    python3 tools/build.py --no-sfx -> reuse previously rendered sounds (faster iteration)
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

import anims_davinci  # noqa: E402
import anims_dragon  # noqa: E402
import anims_edison  # noqa: E402
import anims_lindwyrm  # noqa: E402
import anims_summons  # noqa: E402
import icons  # noqa: E402
import sfx  # noqa: E402
import vfx  # noqa: E402
from models import electric, inventions, registry  # noqa: E402

BUILD = os.path.join(ROOT, "build")
BP = os.path.join(BUILD, "EPOCHFORGED_BP")
RP = os.path.join(BUILD, "EPOCHFORGED_RP")
DIST = os.path.join(ROOT, "dist")
SFX_CACHE = os.path.join(ROOT, ".cache", "sfx")

NAME = "EPOCHFORGED"
VERSION = [1, 1, 0]          # Boss Expansion 002 (UUIDs unchanged)
MIN_ENGINE = [1, 26, 60]
SERVER_VERSION = "2.11.0"
UUID = {
    "bp_header": "3e0c7a51-5b8f-4d2e-9a61-0f4c2b7d8e11",
    "bp_data": "3e0c7a51-5b8f-4d2e-9a61-0f4c2b7d8e12",
    "bp_script": "3e0c7a51-5b8f-4d2e-9a61-0f4c2b7d8e13",
    "rp_header": "9b4d2f60-7c1a-4e83-b5d2-6a8e1c3f4a21",
    "rp_res": "9b4d2f60-7c1a-4e83-b5d2-6a8e1c3f4a22",
}
AUTHORS = ["EPOCHFORGED"]

BOSSES = {
    # id: (anim module, display name, health, collision (w, h), knockback resistance, spawn egg)
    "davinci": (anims_davinci, "Leonardo da Vinci", 450, (0.75, 2.1), 0.9, "epf_spawn_davinci"),
    "edison": (anims_edison, "Thomas Edison", 380, (0.7, 2.05), 0.75, "epf_spawn_edison"),
    "red_dragon": (anims_dragon, "Red Dragon", 400, (0.8, 2.1), 0.7, "epf_spawn_red_dragon"),
    "lindwyrm": (anims_lindwyrm, "Lindwyrm", 520, (1.3, 2.3), 1.0, "epf_spawn_lindwyrm"),
}
SUMMON_NAMES = {
    "mech_lion": "Mechanical Lion", "armored_chariot": "Armoured Chariot", "giant_crossbow": "Giant Crossbow",
    "organ_gun": "33-Barrelled Organ", "blueprint": "Floating Blueprint", "great_gear": "The Great Gear",
    "generator": "Edison's Generator", "electric_chair": "Electric Restraint", "prop": "Invention",
    "sovereign_coil": "Sovereign Coil",
}
MOVE = {"idle": 0, "walk": 1, "run": 2, "strafe_l": 3, "strafe_r": 4, "back": 5}
HIDDEN_ANIM = 99            # boss rendered invisible (after the defeat dissolve)


# --------------------------------------------------------------------------- io helpers

COMPACT_DIRS = ("animations", "animation_controllers", "models")


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    compact = any(f"{os.sep}{d}{os.sep}" in path for d in COMPACT_DIRS)
    with open(path, "w", encoding="utf-8") as f:
        if compact:
            json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
        else:
            json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")


def write_text(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


# --------------------------------------------------------------------------- manifests

def manifests():
    bp = {
        "format_version": 2,
        "header": {"name": "pack.name", "description": "pack.description", "uuid": UUID["bp_header"],
                   "version": VERSION, "min_engine_version": MIN_ENGINE},
        "modules": [
            {"type": "data", "uuid": UUID["bp_data"], "version": VERSION},
            {"type": "script", "language": "javascript", "uuid": UUID["bp_script"], "version": VERSION,
             "entry": "scripts/main.js"},
        ],
        "dependencies": [
            {"module_name": "@minecraft/server", "version": SERVER_VERSION},
            {"uuid": UUID["rp_header"], "version": VERSION},
        ],
        "metadata": {"authors": AUTHORS, "product_type": "addon"},
    }
    rp = {
        "format_version": 2,
        "header": {"name": "pack.name", "description": "pack.description", "uuid": UUID["rp_header"],
                   "version": VERSION, "min_engine_version": MIN_ENGINE},
        "modules": [{"type": "resources", "uuid": UUID["rp_res"], "version": VERSION}],
        "dependencies": [{"uuid": UUID["bp_header"], "version": VERSION}],
        "metadata": {"authors": AUTHORS, "product_type": "addon"},
    }
    write_json(os.path.join(BP, "manifest.json"), bp)
    write_json(os.path.join(RP, "manifest.json"), rp)
    icon = icons.pack_icon(256)
    for p in (BP, RP):
        icon.save(os.path.join(p, "pack_icon.png"))
    os.makedirs(os.path.join(ROOT, "docs", "images"), exist_ok=True)
    icon.save(os.path.join(ROOT, "docs", "images", "pack_icon.png"))


# --------------------------------------------------------------------------- models & textures

BOUNDS = {  # visible bounds (width, height, y offset) in blocks
    "davinci": (5, 5, 1.5), "edison": (3.5, 3.5, 1.2), "mech_lion": (3, 3, 1), "armored_chariot": (4.5, 3, 1),
    "giant_crossbow": (4, 2.5, 0.5), "organ_gun": (3, 2.5, 0.75), "blueprint": (2, 2, 1), "great_gear": (7, 2, 0),
    "generator": (2.5, 3, 1), "electric_chair": (2, 3, 1), "prop_bulb": (1.5, 1.5, 0.5), "prop_gear": (1.2, 1, 0.3),
    "prop_cannonball": (1, 1, 0.25), "prop_bolt": (2, 1, 0.1),
    "red_dragon": (6, 5, 1.5), "lindwyrm": (11, 5, 1.5), "sovereign_coil": (18, 3, 0.5), "prop_spear": (2.5, 1, 0.1),
    "prop_meteor": (1.4, 1.4, 0.4),
}


def build_models():
    built = {}
    for name, (fn, _hidden, _pose) in registry.MODELS.items():
        m = fn()
        img = m.paint()
        bw, bh, oy = BOUNDS[name]
        write_json(os.path.join(RP, "models", "entity", "epf", f"{name}.geo.json"), m.geometry_json(bw, bh, oy))
        built[name] = m
        if name == "blueprint":
            continue            # the blueprint entity only uses its per-drawing variant textures
        tex = os.path.join(RP, "textures", "entity", "epf", f"{name}.png")
        os.makedirs(os.path.dirname(tex), exist_ok=True)
        img.save(tex)
    # blueprint variants share the blueprint geometry/UV layout
    ref = json.dumps(built["blueprint"].geometry_json()["minecraft:geometry"][0]["bones"])
    for kind in inventions.BLUEPRINT_VARIANTS:
        m = inventions.blueprint_texture(kind)
        img = m.paint()
        assert json.dumps(m.geometry_json()["minecraft:geometry"][0]["bones"]) == ref, "blueprint UV mismatch"
        img.save(os.path.join(RP, "textures", "entity", "epf", f"blueprint_{kind}.png"))
    return built


def build_item_textures():
    data = {}
    for key, fn in (("epf_spawn_davinci", icons.spawn_egg_davinci), ("epf_spawn_edison", icons.spawn_egg_edison),
                    ("epf_spawn_red_dragon", icons.spawn_egg_dragon), ("epf_spawn_lindwyrm", icons.spawn_egg_lindwyrm)):
        p = os.path.join(RP, "textures", "items", "epf", f"{key}.png")
        os.makedirs(os.path.dirname(p), exist_ok=True)
        fn().save(p)
        data[key] = {"textures": f"textures/items/epf/{key}"}
    write_json(os.path.join(RP, "textures", "item_texture.json"),
               {"resource_pack_name": "epochforged", "texture_name": "atlas.items", "texture_data": data})


# --------------------------------------------------------------------------- particles

def build_particles():
    p = os.path.join(RP, "textures", "particle", "epf_atlas.png")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    vfx.atlas().save(p)
    ids = []
    for ident, data in vfx.effects().items():
        write_json(os.path.join(RP, "particles", "epf", ident.split(":")[1] + ".json"), data)
        ids.append(ident)
    return ids


# --------------------------------------------------------------------------- sounds

def build_sounds(render=True):
    if render or not os.path.exists(os.path.join(SFX_CACHE, "defs.json")):
        if os.path.exists(SFX_CACHE):
            shutil.rmtree(SFX_CACHE)
        defs = sfx.render_all(SFX_CACHE)
        write_json(os.path.join(SFX_CACHE, "defs.json"), defs)
    with open(os.path.join(SFX_CACHE, "defs.json"), encoding="utf-8") as f:
        defs = json.load(f)
    shutil.copytree(os.path.join(SFX_CACHE, "sounds"), os.path.join(RP, "sounds"), dirs_exist_ok=True)
    write_json(os.path.join(RP, "sounds", "sound_definitions.json"),
               {"format_version": "1.20.20", "sound_definitions": defs})
    entity_sounds = {
        "epf:davinci": {"volume": 1.0, "pitch": [0.9, 1.1], "events": {"hurt": "epf.davinci.hurt"}},
        "epf:edison": {"volume": 1.0, "pitch": [0.95, 1.15], "events": {"hurt": "epf.edison.hurt"}},
        "epf:red_dragon": {"volume": 1.0, "pitch": [0.9, 1.1], "events": {"hurt": "epf.dragon.hurt"}},
        "epf:lindwyrm": {"volume": 1.0, "pitch": [0.85, 1.0], "events": {"hurt": "epf.lindwyrm.hurt"}},
        "epf:mech_lion": {"volume": 0.9, "pitch": [0.9, 1.1], "events": {"hurt": "epf.mech.clang"}},
        "epf:generator": {"volume": 0.8, "pitch": [1.0, 1.2], "events": {"hurt": "epf.edison.zap"}},
        "epf:electric_chair": {"volume": 0.8, "pitch": [0.9, 1.1], "events": {"hurt": "epf.mech.click"}},
    }
    write_json(os.path.join(RP, "sounds.json"), {"entity_sounds": {"entities": entity_sounds}})
    return defs


# --------------------------------------------------------------------------- animations + controllers

def anim_file(path, anims):
    write_json(path, {"format_version": "1.10.0", "animations": {a.name: a.to_json() for a in anims}})


def prop_is(name, value):
    return f"query.property('epf:{name}') == {value}"


def boss_controllers(key, mod):
    actions = mod.ACTIONS
    states = {"default": {"blend_transition": 0.15, "blend_via_shortest_path": True,
                          "transitions": [{a.name: prop_is("anim", a.id)} for a in actions]}}
    for a in actions:
        trans = [{"default": f"query.property('epf:anim') != {a.id} && (query.property('epf:anim') == 0 || "
                             f"query.property('epf:anim') >= {HIDDEN_ANIM})"}]
        trans += [{b.name: prop_is("anim", b.id)} for b in actions if b.id != a.id]
        states[a.name] = {"animations": [a.name], "transitions": trans, "blend_transition": 0.15,
                          "blend_via_shortest_path": True}
    action_ctrl = {"initial_state": "default", "states": states}
    busy = "query.property('epf:anim') != 0"
    mstates = {"busy": {"transitions": [{"idle": "query.property('epf:anim') == 0"}], "blend_transition": 0.15}}
    for m, v in MOVE.items():
        tr = [{"busy": busy}] + [{o: f"query.property('epf:move') == {ov}"} for o, ov in MOVE.items() if o != m]
        mstates[m] = {"animations": [m], "transitions": tr, "blend_transition": 0.2 if m != "idle" else 0.15,
                      "blend_via_shortest_path": True}
    # leaving busy goes to idle first; idle redirects to the active locomotion state next frame
    move_ctrl = {"initial_state": "idle", "states": mstates}
    return {f"controller.animation.epf.{key}.action": action_ctrl, f"controller.animation.epf.{key}.move": move_ctrl}


def summon_controller(entity, states):
    st = {}
    for v, anims in states.items():
        tr = [{f"s{o}": prop_is("state", o)} for o in states if o != v]
        st[f"s{v}"] = {"animations": anims, "transitions": tr, "blend_transition": 0.12,
                       "blend_via_shortest_path": True}
    return {f"controller.animation.epf.{entity}.state": {"initial_state": "s0", "states": st}}


def build_animations():
    ctrls = {}
    for key, (mod, *_rest) in BOSSES.items():
        anims = [a.anim for a in mod.ACTIONS] + list(mod.LOCO.values()) + [mod.SEC] + ([mod.RIG] if mod.RIG else [])
        anim_file(os.path.join(RP, "animations", "epf", f"{key}.animation.json"), anims)
        ctrls.update(boss_controllers(key, mod))
    for entity, anims in anims_summons.ANIMS.items():
        anim_file(os.path.join(RP, "animations", "epf", f"{entity}.animation.json"), list(anims.values()))
        if anims_summons.STATES.get(entity):
            ctrls.update(summon_controller(entity, anims_summons.STATES[entity]))
    # lion rig (lilies unfold during the roar)
    write_json(os.path.join(RP, "animation_controllers", "epf.animation_controllers.json"),
               {"format_version": "1.10.0", "animation_controllers": ctrls})
    rig = {"animation.epf.mech_lion.rig": {"loop": True, "bones": {"lilies": {"scale": "variable.lilies"}}}}
    write_json(os.path.join(RP, "animations", "epf", "mech_lion_rig.animation.json"),
               {"format_version": "1.10.0", "animations": rig})


# --------------------------------------------------------------------------- render controllers + client entities

def emissive_bones(model_name):
    m = registry.MODELS[model_name][0]()
    return [b.name for b in m.bones if b.material == "emissive"]


def render_controllers():
    rc = {}
    for key, (mod, *_r) in BOSSES.items():
        mats = [{"*": "Material.default"}] + [{b: "Material.emissive"} for b in emissive_bones(key)]
        vis = [{"*": True}] + [{b: cond} for b, cond in mod.PART_VISIBILITY.items()]
        rc[f"controller.render.epf.{key}"] = {"geometry": "Geometry.default", "materials": mats,
                                             "textures": ["Texture.default"], "part_visibility": vis}
    for ent in ("mech_lion", "armored_chariot", "giant_crossbow", "organ_gun", "great_gear", "generator",
                "electric_chair", "sovereign_coil"):
        mats = [{"*": "Material.default"}] + [{b: "Material.emissive"} for b in emissive_bones(ent)]
        rc[f"controller.render.epf.{ent}"] = {"geometry": "Geometry.default", "materials": mats,
                                             "textures": ["Texture.default"]}
    rc["controller.render.epf.blueprint"] = {
        "arrays": {"textures": {"Array.sheets": [f"Texture.{k}" for k in inventions.BLUEPRINT_VARIANTS]}},
        "geometry": "Geometry.default", "materials": [{"*": "Material.emissive"}],
        "textures": ["Array.sheets[query.property('epf:variant')]"]}
    rc["controller.render.epf.prop"] = {
        "arrays": {"geometries": {"Array.geo": [f"Geometry.{k}" for k in electric.PROP_VARIANTS]},
                   "textures": {"Array.tex": [f"Texture.{k}" for k in electric.PROP_VARIANTS]}},
        "geometry": "Array.geo[query.property('epf:variant')]",
        "materials": [{"*": "Material.default"}, {"bulb": "Material.emissive"}],
        "textures": ["Array.tex[query.property('epf:variant')]"]}
    write_json(os.path.join(RP, "render_controllers", "epf.render_controllers.json"),
               {"format_version": "1.8.0", "render_controllers": rc})
    return rc


STATE_TIME = ["variable.scur = query.property('epf:state');",
              "variable.sstart = (variable.scur != variable.sprev) ? query.life_time : variable.sstart;",
              "variable.sprev = variable.scur;", "variable.st = query.life_time - variable.sstart;"]
STATE_INIT = ["variable.sprev = -1;", "variable.sstart = 0;", "variable.st = 0;"]


def client_entity(identifier, desc_extra):
    d = {"identifier": identifier, "materials": {"default": "entity_alphatest", "emissive": "entity_emissive"}}
    d.update(desc_extra)
    # Bedrock rejects empty maps/lists here ("Node has too few children"), e.g. a machine without sounds
    for k in [k for k, v in d.items() if isinstance(v, (dict, list)) and not v]:
        del d[k]
    scripts = d.get("scripts", {})
    for k in [k for k, v in scripts.items() if isinstance(v, (dict, list)) and not v]:
        del scripts[k]
    if "scripts" in d and not scripts:
        del d["scripts"]
    return {"format_version": "1.10.0", "minecraft:client_entity": {"description": d}}


def build_client_entities():
    out = {}
    for key, (mod, name, _hp, _col, _kb, egg) in BOSSES.items():
        animations = {}
        for a in mod.ACTIONS:
            animations[a.name] = a.anim.name
        for k, an in mod.LOCO.items():
            animations[k] = an.name
        animations["secondary"] = mod.SEC.name
        if mod.RIG:
            animations["rig"] = mod.RIG.name
        animations["ctrl_action"] = f"controller.animation.epf.{key}.action"
        animations["ctrl_move"] = f"controller.animation.epf.{key}.move"
        desc = {
            "textures": {"default": f"textures/entity/epf/{key}"},
            "geometry": {"default": f"geometry.epf.{key}"},
            "animations": animations,
            "scripts": {"initialize": mod.INITIALIZE, "pre_animation": mod.PRE_ANIMATION,
                        "animate": ["secondary"] + (["rig"] if mod.RIG else []) + ["ctrl_move", "ctrl_action"],
                        "should_update_bones_and_effects_offscreen": True},
            "particle_effects": vfx.ANIM_PARTICLES,
            "sound_effects": sfx.ANIM_SOUNDS[key],
            "render_controllers": [{f"controller.render.epf.{key}": f"query.property('epf:anim') != {HIDDEN_ANIM}"}],
            "spawn_egg": {"texture": egg, "texture_index": 0},
        }
        out[key] = client_entity(f"epf:{key}", desc)
    pre = {
        "mech_lion": STATE_TIME + ["variable.lilies = (variable.scur == 5) ? math.clamp((variable.st - 0.55) / 0.25, "
                                   "0, 1) : 0;"],
        "armored_chariot": STATE_TIME + [
            "variable.spin = (variable.scur == 1 || variable.scur == 2) ? (query.property('epf:charge') > 0 ? 720 : "
            "200) : 0;", "variable.shell_ang = variable.shell_ang + query.delta_time * variable.spin;"],
        "great_gear": STATE_TIME + ["variable.wobble = 2.5;"],
    }
    init = {"armored_chariot": STATE_INIT + ["variable.shell_ang = 0;"]}
    for ent, anims in anims_summons.ANIMS.items():
        if ent == "prop":
            continue
        animations = {k: a.name for k, a in anims.items()}
        animations["ctrl"] = f"controller.animation.epf.{ent}.state"
        animate = ["ctrl"]
        if ent == "mech_lion":
            animations["rig"] = "animation.epf.mech_lion.rig"
            animate.append("rig")
        if "turn" in anims:
            animate.append("turn")
        textures = {"default": f"textures/entity/epf/{ent}"}
        if ent == "blueprint":
            textures = {k: f"textures/entity/epf/blueprint_{k}" for k in inventions.BLUEPRINT_VARIANTS}
        desc = {
            "textures": textures,
            "geometry": {"default": f"geometry.epf.{ent}"},
            "animations": animations,
            "scripts": {"initialize": init.get(ent, STATE_INIT), "pre_animation": pre.get(ent, STATE_TIME),
                        "animate": animate},
            "particle_effects": vfx.ANIM_PARTICLES,
            "sound_effects": sfx.ANIM_SOUNDS[ent],
            "render_controllers": [f"controller.render.epf.{ent}"],
        }
        out[ent] = client_entity(f"epf:{ent}", desc)
    # props: one entity, four variants
    panims = {k: a.name for k, a in anims_summons.ANIMS["prop"].items()}
    desc = {
        "textures": {k: f"textures/entity/epf/prop_{k}" for k in electric.PROP_VARIANTS},
        "geometry": {k: f"geometry.epf.prop_{k}" for k in electric.PROP_VARIANTS},
        "animations": panims,
        "scripts": {"animate": [{k: prop_is("variant", i)} for i, k in enumerate(electric.PROP_VARIANTS)]},
        "render_controllers": ["controller.render.epf.prop"],
    }
    out["prop"] = client_entity("epf:prop", desc)
    for k, data in out.items():
        write_json(os.path.join(RP, "entity", "epf", f"{k}.entity.json"), data)
    return out


# --------------------------------------------------------------------------- behaviour entities

def props_def(**kw):
    out = {}
    for k, (rng, default) in kw.items():
        out[f"epf:{k}"] = {"type": "int", "range": list(rng), "default": default, "client_sync": True}
    return out


def entity(identifier, components, properties=None, spawnable=False, groups=None, events=None):
    desc = {"identifier": identifier, "is_spawnable": spawnable, "is_summonable": True}
    if properties:
        desc["properties"] = properties
    e = {"description": desc, "components": components}
    groups = dict(groups or {})
    events = dict(events or {})
    groups["epf:despawn"] = {"minecraft:instant_despawn": {}}
    events["epf:despawn"] = {"add": {"component_groups": ["epf:despawn"]}}
    e["component_groups"] = groups
    e["events"] = events
    return {"format_version": "1.21.0", "minecraft:entity": e}


def immune(*extra_causes, all_damage=False):
    if all_damage:
        return {"minecraft:damage_sensor": {"triggers": [{"cause": "all", "deals_damage": "no"}]}}
    causes = ["fall", "suffocation", "drowning", "fly_into_wall"] + list(extra_causes)
    seen = []
    for c in causes:
        if c not in seen:
            seen.append(c)
    return {"minecraft:damage_sensor": {"triggers": [{"cause": c, "deals_damage": "no"} for c in seen]}}


def build_bp_entities():
    for key, (_mod, _name, hp, (w, h), kb, _egg) in BOSSES.items():
        extra = ["lightning"] if key == "edison" else []
        comps = {
            "minecraft:type_family": {"family": ["epf_boss", f"epf_{key}", "monster", "mob"]},
            "minecraft:health": {"value": hp, "max": hp},
            "minecraft:boss": {"should_darken_sky": False, "hud_range": 48},
            "minecraft:collision_box": {"width": w, "height": h},
            "minecraft:movement": {"value": 0.3},
            "minecraft:movement.basic": {},
            "minecraft:jump.static": {},
            "minecraft:physics": {},
            "minecraft:pushable": {"is_pushable": False, "is_pushable_by_piston": True},
            "minecraft:knockback_resistance": {"value": kb},
            "minecraft:persistent": {},
            "minecraft:fire_immune": {},
            "minecraft:nameable": {"always_show": False, "allow_name_tag_renaming": False},
            "minecraft:body_rotation_always_follows_head": {},
            "minecraft:behavior.float": {"priority": 0},
            "minecraft:experience_reward": {"on_death": "300"},
            "minecraft:loot": {"table": f"loot_tables/entities/epf_{key}.json"},
            "minecraft:breathable": {"total_supply": 15, "suffocate_time": 0, "breathes_water": True},
        }
        comps.update(immune(*extra))
        props = props_def(anim=((0, 127), 1), move=((0, 7), 0), phase=((1, 3), 1))
        write_json(os.path.join(BP, "entities", "epf", f"{key}.json"),
                   entity(f"epf:{key}", comps, props, spawnable=True))

    def construct(families, health, w, h, gravity=True, collide=True, pushable=False, invulnerable=False,
                  props=None, extra=None):
        comps = {
            "minecraft:type_family": {"family": ["epf_summon", "inanimate"] + families},
            "minecraft:health": {"value": health, "max": health},
            "minecraft:collision_box": {"width": w, "height": h},
            "minecraft:physics": {"has_gravity": gravity, "has_collision": collide},
            "minecraft:pushable": {"is_pushable": pushable, "is_pushable_by_piston": False},
            "minecraft:knockback_resistance": {"value": 1.0},
            "minecraft:fire_immune": {},
            "minecraft:conditional_bandwidth_optimization": {},
        }
        comps.update(immune(all_damage=invulnerable) if invulnerable else immune("lightning"))
        if extra:
            comps.update(extra)
        return comps, props_def(**(props or {"state": ((0, 9), 0)}))

    defs = {
        "mech_lion": construct(["epf_construct", "mob"], 60, 1.0, 1.4, extra={
            "minecraft:movement": {"value": 0.3}, "minecraft:movement.basic": {}, "minecraft:jump.static": {},
            "minecraft:body_rotation_always_follows_head": {}}),
        "armored_chariot": construct(["epf_construct"], 100, 2.2, 1.6, invulnerable=True,
                                     props={"state": ((0, 9), 0), "charge": ((0, 1), 0)}),
        "giant_crossbow": construct(["epf_construct"], 100, 1.6, 1.0, invulnerable=True),
        "organ_gun": construct(["epf_construct"], 100, 1.4, 1.4, invulnerable=True),
        "blueprint": construct([], 10, 0.4, 0.4, gravity=False, collide=False, invulnerable=True,
                               props={"state": ((0, 9), 0), "variant": ((0, 4), 0)}),
        "great_gear": construct([], 100, 0.5, 0.5, gravity=False, collide=False, invulnerable=True),
        "generator": construct(["epf_construct", "epf_generator"], 999, 1.1, 1.95, extra={},
                               props={"state": ((0, 9), 0), "charge": ((0, 3), 0), "coils": ((0, 3), 3)}),
        "electric_chair": construct(["epf_construct", "epf_chair"], 30, 1.0, 1.2, extra={
            "minecraft:rideable": {"seat_count": 1, "family_types": ["player"], "interact_text": "",
                                   "pull_in_entities": False, "rider_can_interact": False,
                                   "seats": [{"position": [0, 0.35, 0.05]}]}}),
        "prop": construct([], 10, 0.2, 0.2, gravity=False, collide=False, invulnerable=True,
                          props={"variant": ((0, 7), 0), "charge": ((0, 2), 0)}),
        "sovereign_coil": construct([], 100, 0.5, 0.5, gravity=False, collide=False, invulnerable=True),
    }
    for ent, (comps, props) in defs.items():
        write_json(os.path.join(BP, "entities", "epf", f"{ent}.json"), entity(f"epf:{ent}", comps, props))


def build_loot():
    def pool(item, lo, hi, weight=1):
        return {"rolls": 1, "entries": [{"type": "item", "name": item, "weight": weight,
                                         "functions": [{"function": "set_count", "count": {"min": lo, "max": hi}}]}]}
    davinci = {"pools": [pool("minecraft:gold_ingot", 4, 8), pool("minecraft:emerald", 2, 5),
                         pool("minecraft:diamond", 1, 3), pool("minecraft:copper_ingot", 3, 6),
                         {"rolls": 1, "entries": [{"type": "item", "name": "minecraft:book", "weight": 1,
                                                   "functions": [{"function": "enchant_randomly"}]}]}]}
    edison = {"pools": [pool("minecraft:copper_ingot", 6, 12), pool("minecraft:redstone", 8, 16),
                        pool("minecraft:glowstone_dust", 6, 12), pool("minecraft:diamond", 1, 3),
                        pool("minecraft:lightning_rod", 1, 2)]}
    dragon = {"pools": [pool("minecraft:blaze_rod", 3, 6), pool("minecraft:magma_cream", 2, 4),
                        pool("minecraft:gold_ingot", 4, 8), pool("minecraft:diamond", 1, 3),
                        pool("minecraft:fire_charge", 4, 8)]}
    lindwyrm = {"pools": [pool("minecraft:emerald", 4, 8), pool("minecraft:diamond", 1, 3),
                          pool("minecraft:gold_ingot", 4, 8), pool("minecraft:ender_pearl", 2, 4),
                          pool("minecraft:bone_block", 1, 3)]}
    write_json(os.path.join(BP, "loot_tables", "entities", "epf_red_dragon.json"), dragon)
    write_json(os.path.join(BP, "loot_tables", "entities", "epf_lindwyrm.json"), lindwyrm)
    write_json(os.path.join(BP, "loot_tables", "entities", "epf_davinci.json"), davinci)
    write_json(os.path.join(BP, "loot_tables", "entities", "epf_edison.json"), edison)


# --------------------------------------------------------------------------- language

LANG = {
    "pack.name": NAME,
    "pack.description": "EPOCHFORGED: legends reforged as bosses. Leonardo da Vinci, Thomas Edison, the Red Dragon and the Lindwyrm.",
    "entity.epf:davinci.name": "Leonardo da Vinci",
    "entity.epf:edison.name": "Thomas Edison",
    "item.spawn_egg.entity.epf:davinci.name": "Spawn Leonardo da Vinci",
    "item.spawn_egg.entity.epf:edison.name": "Spawn Thomas Edison",
    "entity.epf:red_dragon.name": "Red Dragon",
    "entity.epf:lindwyrm.name": "Lindwyrm",
    "item.spawn_egg.entity.epf:red_dragon.name": "Spawn Red Dragon",
    "item.spawn_egg.entity.epf:lindwyrm.name": "Spawn Lindwyrm",
    "epf.boss.red_dragon.title": "§cRed Dragon",
    "epf.boss.red_dragon.subtitle": "§7Boss 003 · Mage / Fire",
    "epf.boss.lindwyrm.title": "§fLindwyrm",
    "epf.boss.lindwyrm.subtitle": "§7Boss 004 · Fighter / Serpentine Bruiser",
    "epf.phase.red_dragon.2": "§cKindled",
    "epf.phase.red_dragon.3": "§cUltimate: Scarlet Cataclysm",
    "epf.phase.lindwyrm.2": "§fUnfurled",
    "epf.phase.lindwyrm.3": "§fUltimate: Sovereign Coil",
    "epf.hint.constrict": "§fMash JUMP to slip the coils!  §7(allies: strike the Lindwyrm to loosen him)",
    "epf.hint.constrict_free": "§aYou slipped free!",
    "epf.hint.guard": "§fYour guard is broken!",
    "epf.hint.cataclysm": "§cScarlet Cataclysm - watch the burning lanes and jump the rings!",
    "epf.hint.sovereign": "§fThe Sovereign Coil rises - stay inside, jump the tail sweeps!",
    "epf.hint.sovereign_final": "§fThe coil collapses inward - JUMP it!",
    "epf.defeat.red_dragon": "§cThe Red Dragon§7 laughs as his flames gutter into embers.",
    "epf.defeat.lindwyrm": "§fThe Lindwyrm§7 lowers his head: \"Well fought. Do not grow complacent.\"",
    # boss intro / phases / mechanics (used by the scripts through translate keys)
    "epf.boss.davinci.title": "§6Leonardo da Vinci",
    "epf.boss.davinci.subtitle": "§7Boss 001 · Fighter / Inventor",
    "epf.boss.edison.title": "§eThomas Edison",
    "epf.boss.edison.subtitle": "§7Boss 002 · Assassin / Electricity",
    "epf.phase.davinci.2": "§6The Inventor's Fury",
    "epf.phase.davinci.3": "§6Ultimate: The Renaissance",
    "epf.phase.edison.2": "§eEureka!",
    "epf.phase.edison.3": "§eUltimate: The Last Light",
    "epf.phase.label.2": "§7Phase II",
    "epf.phase.label.3": "§7Phase III",
    "epf.hint.chair": "§eMash JUMP to break free!  §7(allies can smash the restraint)",
    "epf.hint.chair_free": "§aYou broke free!",
    "epf.hint.lastlight": "§eBreak the generator's coils to weaken THE LAST LIGHT!",
    "epf.hint.coil": "§bA coil shatters! (%s left)",
    "epf.hint.fizzle": "§aThe generator overloads - Edison is stunned!",
    "epf.hint.blackout": "§7Lights out... watch for the flicker.",
    "epf.hint.renaissance": "§6Blueprints take shape - watch the inventions' aim!",
    "epf.hint.gear": "§6The Great Gear descends - get out of the circle!",
    "epf.settings.reduced_on": "§7EPOCHFORGED: reduced effects §aON§7 (no camera shake or bright flashes).",
    "epf.settings.reduced_off": "§7EPOCHFORGED: reduced effects §cOFF§7. Use §f/scriptevent epf:settings reduced_fx on§7 to enable.",
    "epf.defeat.davinci": "§6Leonardo da Vinci§7 smiles, and becomes ink and paper once more.",
    "epf.defeat.edison": "§eThomas Edison§7: \"I have not failed. I've just found the way that won't work.\"",
}


def build_lang():
    lines = [f"{k}={v}" for k, v in LANG.items()]
    for ent, nm in SUMMON_NAMES.items():
        lines.append(f"entity.epf:{ent}.name={nm}")
    for root in (BP, RP):
        write_text(os.path.join(root, "texts", "en_US.lang"), "\n".join(lines if root == RP else lines[:2]) + "\n")
        write_text(os.path.join(root, "texts", "languages.json"), json.dumps(["en_US"], indent=2) + "\n")


# --------------------------------------------------------------------------- generated TypeScript constants

def ts_constants():
    lines = ["// Generated by tools/build.py from the animation sources. Do not edit by hand.",
             "export interface AnimInfo {", "  readonly id: number;", "  readonly ticks: number;",
             "  readonly ev: { readonly [event: string]: number };", "}", ""]
    for key, (mod, *_r) in BOSSES.items():
        lines.append(f"export const {key.upper()} = {{")
        for a in mod.ACTIONS:
            ev = ", ".join(f"{k}: {v}" for k, v in sorted(a.ev_ticks().items()))
            lines.append(f"  {a.name}: {{ id: {a.id}, ticks: {a.ticks}, ev: {{ {ev} }} }},")
        lines.append("} as const;")
        lines.append("")
    lines.append("export const MOVE = { " + ", ".join(f"{k}: {v}" for k, v in MOVE.items()) + " } as const;")
    lines.append(f"export const HIDDEN_ANIM = {HIDDEN_ANIM};")
    lines.append("/** Summon animation timings in ticks. */")
    lines.append("export const TIMING = {")
    for k, v in sorted(anims_summons.TIMING.items()):
        lines.append(f"  {k}: {int(round(v * 20))},")
    lines.append("} as const;")
    lines.append("export const SUMMON_STATE = {")
    for ent, states in anims_summons.STATES.items():
        if states:
            lines.append(f"  {ent}: {{ " + ", ".join(f"{'_'.join(v)}: {k}" for k, v in states.items()) + " },")
    lines.append("} as const;")
    lines.append("export const BLUEPRINT_VARIANT = { " + ", ".join(
        f"{k}: {i}" for i, k in enumerate(inventions.BLUEPRINT_VARIANTS)) + " } as const;")
    lines.append("export const PROP_VARIANT = { " + ", ".join(
        f"{k}: {i}" for i, k in enumerate(electric.PROP_VARIANTS)) + " } as const;")
    write_text(os.path.join(ROOT, "src", "generated", "anims.ts"), "\n".join(lines) + "\n")


# --------------------------------------------------------------------------- scripts

def build_scripts():
    out = os.path.join(BP, "scripts")
    tsc = os.path.join(ROOT, "node_modules", ".bin", "tsc")
    if not os.path.exists(tsc):
        raise SystemExit("TypeScript not installed: run `npm install` in epochforged-addon/")
    res = subprocess.run([tsc, "-p", os.path.join(ROOT, "tsconfig.json"), "--outDir", out], capture_output=True,
                         text=True)
    if res.returncode != 0:
        print(res.stdout, res.stderr)
        raise SystemExit("TypeScript compilation failed")


# --------------------------------------------------------------------------- packaging

def zip_dir(zf, folder, arc_root):
    for dirpath, dirs, files in os.walk(folder):
        dirs.sort()
        for fn in sorted(files):
            full = os.path.join(dirpath, fn)
            info = zipfile.ZipInfo(os.path.join(arc_root, os.path.relpath(full, folder)).replace(os.sep, "/"),
                                   date_time=(2026, 11, 30, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            with open(full, "rb") as f:
                zf.writestr(info, f.read())


def package():
    os.makedirs(DIST, exist_ok=True)
    addon = os.path.join(DIST, f"{NAME}.mcaddon")
    with zipfile.ZipFile(addon, "w", zipfile.ZIP_DEFLATED) as zf:
        zip_dir(zf, BP, f"{NAME}_BP")
        zip_dir(zf, RP, f"{NAME}_RP")
    return addon


def main():
    render_sfx = "--no-sfx" not in sys.argv
    if os.path.exists(BUILD):
        shutil.rmtree(BUILD)
    manifests()
    build_models()
    build_item_textures()
    build_particles()
    build_sounds(render_sfx)
    build_animations()
    render_controllers()
    build_client_entities()
    build_bp_entities()
    build_loot()
    build_lang()
    ts_constants()
    if "--assets-only" not in sys.argv:
        build_scripts()
        addon = package()
        print("built", os.path.relpath(addon, ROOT))


if __name__ == "__main__":
    main()
