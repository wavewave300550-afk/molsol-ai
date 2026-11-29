"""
Build script for "Astral Guardians".

    python3 tools/build.py            -> build/{behavior_packs,resource_packs}/... + dist/*.mcaddon

Layout of the result (the folder Minecraft Creator Tools expects):
    build/behavior_packs/AstralGuardians_BP   hand-written files from packs/BP + compiled scripts
    build/resource_packs/AstralGuardians_RP   hand-written files from packs/RP + generated model, texture,
                                               animations, controllers, particles, sounds and icons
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

import animkit  # noqa: E402
import icons  # noqa: E402
import lamplighter_anims as lpa  # noqa: E402
import lamplighter_model as lpm  # noqa: E402
import mender_anims as mda  # noqa: E402
import mender_model as mdm  # noqa: E402
import particles  # noqa: E402
import sentinel_anims as sa  # noqa: E402
import sentinel_model as sm  # noqa: E402
import sovereign_anims as sva  # noqa: E402
import sovereign_model as sv  # noqa: E402
import warden_anims as wda  # noqa: E402
import warden_model as wdm  # noqa: E402

BUILD = os.path.join(ROOT, "build")
BP_NAME, RP_NAME = "AstralGuardians_BP", "AstralGuardians_RP"
BP = os.path.join(BUILD, "behavior_packs", BP_NAME)
RP = os.path.join(BUILD, "resource_packs", RP_NAME)
DIST = os.path.join(ROOT, "dist")
ADDON_FILE = "AstralGuardians"
ZIP_DATE = (2026, 1, 1, 0, 0, 0)


def write_json(path: str, data) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")


def load_json(path: str):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def clean() -> None:
    for d in (os.path.join(BUILD, "behavior_packs"), os.path.join(BUILD, "resource_packs")):
        shutil.rmtree(d, ignore_errors=True)
    shutil.copytree(os.path.join(ROOT, "packs", "BP"), BP)
    shutil.copytree(os.path.join(ROOT, "packs", "RP"), RP)


def build_model():
    model = sm.build()
    model.paint()
    write_json(os.path.join(RP, "models", "entity", "midnight_sentinel.geo.json"),
               model.geometry_json(bounds_w=9, bounds_h=6, offset_y=1.5))
    tex = os.path.join(RP, sa.TEXTURE_PATH + ".png")
    os.makedirs(os.path.dirname(tex), exist_ok=True)
    model.texture.save(tex)
    return model


def build_animations(model) -> dict:
    anims = sa.build_all()
    bones = set(model.bone_names())
    locators = {loc for b in model.bones for loc in b.locators}
    for name, a in anims.items():
        missing = [b for b in a.bones() if b not in bones]
        if missing:
            raise SystemExit(f"animation {name} animates unknown bones: {missing}")
        for _, eff, loc in a.particles:
            if eff not in sa.PARTICLE_ALIASES:
                raise SystemExit(f"animation {name}: particle alias {eff} is not declared")
            if loc and loc not in locators:
                raise SystemExit(f"animation {name}: unknown locator {loc}")
    write_json(os.path.join(RP, "animations", "midnight_sentinel.animation.json"),
               animkit.animations_file(list(anims.values())))
    write_json(os.path.join(RP, "animation_controllers", "midnight_sentinel.animation_controllers.json"),
               sa.controllers_file())
    write_json(os.path.join(RP, "render_controllers", "midnight_sentinel.render_controllers.json"),
               sa.render_controllers_file(sm.GHOST_BONES))
    write_json(os.path.join(RP, "entity", "midnight_sentinel.entity.json"), sa.client_entity(anims))
    return anims


def _check_anims(label, anims, model, aliases) -> None:
    bones = set(model.bone_names())
    locators = {loc for b in model.bones for loc in b.locators}
    for name, a in anims.items():
        missing = [b for b in a.bones() if b not in bones]
        if missing:
            raise SystemExit(f"{label} animation {name} animates unknown bones: {missing}")
        for _, eff, loc in a.particles:
            if eff not in aliases:
                raise SystemExit(f"{label} animation {name}: particle alias {eff} is not declared")
            if loc and loc not in locators:
                raise SystemExit(f"{label} animation {name}: unknown locator {loc}")


def build_sovereign():
    """Guardian No.002 and its helper entities (sun shard, obelisk)."""
    model = sv.build()
    model.paint()
    write_json(os.path.join(RP, "models", "entity", "noon_sovereign.geo.json"),
               model.geometry_json(bounds_w=9, bounds_h=6, offset_y=1.5))
    tex = os.path.join(RP, sva.TEXTURE_PATH + ".png")
    model.texture.save(tex)
    anims = sva.build_all()
    _check_anims("sovereign", anims, model, sva.PARTICLE_ALIASES)
    write_json(os.path.join(RP, "animations", "noon_sovereign.animation.json"),
               animkit.animations_file(list(anims.values())))
    write_json(os.path.join(RP, "animation_controllers", "noon_sovereign.animation_controllers.json"),
               sva.controllers_file())
    write_json(os.path.join(RP, "render_controllers", "noon_sovereign.render_controllers.json"),
               sva.render_controllers_file(sv.GHOST_BONES))
    write_json(os.path.join(RP, "entity", "noon_sovereign.entity.json"), sva.client_entity(anims))

    props = sva.prop_animations()
    write_json(os.path.join(RP, "animations", "astral_props.animation.json"), animkit.animations_file(props))
    by_name = {a.name: a for a in props}
    for name, mdl, anim, bounds, particles in (
            ("sun_shard", sv.build_shard(), "animation.astral.sun_shard.spin", (2, 2, 0.2), {}),
            ("obelisk", sv.build_obelisk(), "animation.astral.obelisk.fall", (4, 44, 10.0), {"dust": "astral:obelisk_dust"})):
        mdl.paint()
        _check_anims(name, {anim: by_name[anim]}, mdl, particles)
        write_json(os.path.join(RP, "models", "entity", f"{name}.geo.json"),
                   mdl.geometry_json(bounds_w=bounds[0], bounds_h=bounds[1], offset_y=bounds[2]))
        mdl.texture.save(os.path.join(RP, "textures", "entity", "astral", f"{name}.png"))
        write_json(os.path.join(RP, "entity", f"{name}.entity.json"),
                   sva.prop_client_entity(f"astral:{name}", mdl.identifier, f"textures/entity/astral/{name}", anim, particles))
    return model, anims


def build_mender():
    """Guardian No.003, its helper entity (the fragment) and the texture of the block it mends things with."""
    model = mdm.build()
    model.paint()
    write_json(os.path.join(RP, "models", "entity", "dawn_mender.geo.json"),
               model.geometry_json(bounds_w=9, bounds_h=7, offset_y=1.75))
    tex = os.path.join(RP, mda.TEXTURE_PATH + ".png")
    os.makedirs(os.path.dirname(tex), exist_ok=True)
    model.texture.save(tex)
    anims = mda.build_all()
    _check_anims("mender", anims, model, mda.PARTICLE_ALIASES)
    write_json(os.path.join(RP, "animations", "dawn_mender.animation.json"),
               animkit.animations_file(list(anims.values())))
    write_json(os.path.join(RP, "animation_controllers", "dawn_mender.animation_controllers.json"),
               mda.controllers_file())
    write_json(os.path.join(RP, "render_controllers", "dawn_mender.render_controllers.json"),
               mda.render_controllers_file(mdm.GHOST_BONES))
    write_json(os.path.join(RP, "entity", "dawn_mender.entity.json"), mda.client_entity(anims))

    props = mda.prop_animations()
    write_json(os.path.join(RP, "animations", "dawn_mender_props.animation.json"), animkit.animations_file(props))
    by_name = {a.name: a for a in props}
    frag = mdm.build_fragment()
    frag.paint()
    _check_anims("fragment", {mda.FRAGMENT_ANIM: by_name[mda.FRAGMENT_ANIM]}, frag, {})
    write_json(os.path.join(RP, "models", "entity", "fragment.geo.json"),
               frag.geometry_json(bounds_w=2, bounds_h=2, offset_y=0.25))
    frag.texture.save(os.path.join(RP, "textures", "entity", "astral", "fragment.png"))
    write_json(os.path.join(RP, "entity", "fragment.entity.json"),
               mda.prop_client_entity(mda.FRAGMENT_ID, frag.identifier, "textures/entity/astral/fragment",
                                      mda.FRAGMENT_ANIM))

    os.makedirs(os.path.join(RP, "textures", "blocks"), exist_ok=True)
    mdm.block_texture().save(os.path.join(RP, "textures", "blocks", "astral_mended_stone.png"))
    return model, anims


def build_lamplighter():
    """Guardian No.004 and its helper entities (cinder moth, haze bubble)."""
    model = lpm.build()
    model.paint()
    write_json(os.path.join(RP, "models", "entity", "dusk_lamplighter.geo.json"),
               model.geometry_json(bounds_w=9, bounds_h=7, offset_y=1.75))
    tex = os.path.join(RP, lpa.TEXTURE_PATH + ".png")
    os.makedirs(os.path.dirname(tex), exist_ok=True)
    model.texture.save(tex)
    anims = lpa.build_all()
    _check_anims("lamplighter", anims, model, lpa.PARTICLE_ALIASES)
    write_json(os.path.join(RP, "animations", "dusk_lamplighter.animation.json"),
               animkit.animations_file(list(anims.values())))
    write_json(os.path.join(RP, "animation_controllers", "dusk_lamplighter.animation_controllers.json"),
               lpa.controllers_file())
    write_json(os.path.join(RP, "render_controllers", "dusk_lamplighter.render_controllers.json"),
               lpa.render_controllers_file(lpm.GHOST_BONES))
    write_json(os.path.join(RP, "entity", "dusk_lamplighter.entity.json"), lpa.client_entity(anims))

    props = lpa.prop_animations()
    write_json(os.path.join(RP, "animations", "dusk_lamplighter_props.animation.json"), animkit.animations_file(props))
    by_name = {a.name: a for a in props}
    for name, mdl, anim, entity in (("cinder_moth", lpm.build_moth(), lpa.MOTH_ANIM, lpa.moth_client_entity()),
                                    ("haze_bubble", lpm.build_bubble(), lpa.BUBBLE_ANIM, lpa.bubble_client_entity())):
        mdl.paint()
        _check_anims(name, {anim: by_name[anim]}, mdl, {})
        write_json(os.path.join(RP, "models", "entity", f"{name}.geo.json"),
                   mdl.geometry_json(bounds_w=2, bounds_h=2, offset_y=0.3))
        mdl.texture.save(os.path.join(RP, "textures", "entity", "astral", f"{name}.png"))
        write_json(os.path.join(RP, "entity", f"{name}.entity.json"), entity)
    return model, anims


def build_warden():
    """Guardian No.005 and the three living things it raises (sproutling, bramble, thornbloom)."""
    model = wdm.build()
    model.paint()
    write_json(os.path.join(RP, "models", "entity", "vernal_warden.geo.json"),
               model.geometry_json(bounds_w=9, bounds_h=7, offset_y=1.75))
    tex = os.path.join(RP, wda.TEXTURE_PATH + ".png")
    os.makedirs(os.path.dirname(tex), exist_ok=True)
    model.texture.save(tex)
    anims = wda.build_all()
    _check_anims("warden", anims, model, wda.PARTICLE_ALIASES)
    write_json(os.path.join(RP, "animations", "vernal_warden.animation.json"),
               animkit.animations_file(list(anims.values())))
    write_json(os.path.join(RP, "animation_controllers", "vernal_warden.animation_controllers.json"),
               wda.controllers_file())
    write_json(os.path.join(RP, "render_controllers", "vernal_warden.render_controllers.json"),
               wda.render_controllers_file(wdm.GHOST_BONES))
    write_json(os.path.join(RP, "entity", "vernal_warden.entity.json"), wda.client_entity(anims))

    # the props: each has a one-shot birth animation and a loop, joined by its own small animation controller
    props = wda.prop_animations()
    write_json(os.path.join(RP, "animations", "vernal_warden_props.animation.json"),
               animkit.animations_file([a for group in props.values() for a in group]))
    write_json(os.path.join(RP, "animation_controllers", "vernal_warden_props.animation_controllers.json"),
               wda.prop_controllers_file())
    for name, builder, bounds in (("sproutling", wdm.build_sproutling, (2, 2, 0.3)), ("bramble", wdm.build_bramble, (4, 3, 0.75)),
                                  ("thornbloom", wdm.build_thornbloom, (2, 3, 0.5))):
        mdl = builder()
        mdl.paint()
        _check_anims(name, {a.name: a for a in props[name]}, mdl, {})
        write_json(os.path.join(RP, "models", "entity", f"{name}.geo.json"),
                   mdl.geometry_json(bounds_w=bounds[0], bounds_h=bounds[1], offset_y=bounds[2]))
        mdl.texture.save(os.path.join(RP, "textures", "entity", "astral", f"{name}.png"))
        write_json(os.path.join(RP, "entity", f"{name}.entity.json"), wda.prop_client_entity(name))
    return model, anims


def build_icons(model) -> None:
    os.makedirs(os.path.join(RP, "textures", "items"), exist_ok=True)
    for variant in icons.VARIANTS:
        name = "astral_sigil" + ("_" + variant if variant else "")
        icons.item_icon(variant).save(os.path.join(RP, "textures", "items", name + ".png"))
    icon = icons.pack_icon(model)
    for pack in (BP, RP):
        icon.save(os.path.join(pack, "pack_icon.png"))
    os.makedirs(os.path.join(ROOT, "docs", "images"), exist_ok=True)
    icon.save(os.path.join(ROOT, "docs", "images", "pack_icon.png"))


def build_sounds() -> dict:
    import sounds  # generated audio lives next to this script (tools/sounds.py)
    out = os.path.join(RP, "sounds", "astral")
    os.makedirs(out, exist_ok=True)
    events = sounds.build(out)
    defs = {}
    for event, info in sorted(events.items()):
        for base in info["files"]:
            if not os.path.isfile(os.path.join(out, base + ".ogg")):
                raise SystemExit(f"sound file missing: {base}.ogg")
        defs[event] = {
            "category": info.get("category", "player"),
            "min_distance": 2.0,
            "max_distance": float(info.get("max_distance", 24)),
            "sounds": [{"name": f"sounds/astral/{base}", "volume": float(info.get("volume", 1.0)),
                        "load_on_low_memory": True} for base in info["files"]],
        }
    write_json(os.path.join(RP, "sounds", "sound_definitions.json"),
               {"format_version": "1.14.0", "sound_definitions": defs})
    return defs


def build_scripts() -> None:
    tsc = os.path.join(ROOT, "node_modules", ".bin", "tsc")
    if not os.path.exists(tsc):
        raise SystemExit("TypeScript is not installed - run `npm install` in astral-guardians/ first")
    shutil.rmtree(os.path.join(BP, "scripts"), ignore_errors=True)
    subprocess.run([tsc, "-p", os.path.join(ROOT, "tsconfig.json")], check=True, cwd=ROOT)
    if not os.path.isfile(os.path.join(BP, "scripts", "main.js")):
        raise SystemExit("script build produced no main.js")


def zip_dir(src: str, dst: str, prefix: str = "") -> None:
    """Deterministic zip (sorted entries, fixed timestamps, forward slashes)."""
    with zipfile.ZipFile(dst, "a" if os.path.exists(dst) else "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for base, dirs, files in os.walk(src):
            dirs.sort()
            for name in sorted(files):
                full = os.path.join(base, name)
                rel = os.path.relpath(full, src).replace(os.sep, "/")
                info = zipfile.ZipInfo((prefix + rel), date_time=ZIP_DATE)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                with open(full, "rb") as f:
                    z.writestr(info, f.read())


def package() -> str:
    os.makedirs(DIST, exist_ok=True)
    addon = os.path.join(DIST, ADDON_FILE + ".mcaddon")
    for p in (addon, os.path.join(DIST, ADDON_FILE + "_BP.mcpack"), os.path.join(DIST, ADDON_FILE + "_RP.mcpack")):
        if os.path.exists(p):
            os.remove(p)
    zip_dir(BP, addon, BP_NAME + "/")
    zip_dir(RP, addon, RP_NAME + "/")
    zip_dir(BP, os.path.join(DIST, ADDON_FILE + "_BP.mcpack"))
    zip_dir(RP, os.path.join(DIST, ADDON_FILE + "_RP.mcpack"))
    return addon


def main() -> None:
    clean()
    model = build_model()
    anims = build_animations(model)
    sov_model, sov_anims = build_sovereign()
    mnd_model, mnd_anims = build_mender()
    lmp_model, lmp_anims = build_lamplighter()
    wdn_model, wdn_anims = build_warden()
    particle_ids = particles.build(RP)
    build_icons(model)
    sound_defs = {} if "--no-sounds" in sys.argv else build_sounds()
    build_scripts()
    addon = package()
    n_files = sum(len(f) for _, _, f in os.walk(BUILD))
    print(f"No.001: {model.stats()} animations: {len(anims)}   No.002: {sov_model.stats()} animations: {len(sov_anims)}")
    print(f"No.003: {mnd_model.stats()} animations: {len(mnd_anims)}")
    print(f"No.004: {lmp_model.stats()} animations: {len(lmp_anims)}")
    print(f"No.005: {wdn_model.stats()} animations: {len(wdn_anims)}")
    print(f"particles: {len(particle_ids)}  sounds: {len(sound_defs)}")
    print(f"packs: {n_files} files -> {os.path.relpath(addon, ROOT)} ({os.path.getsize(addon) / 1024:.0f} KiB)")


if __name__ == "__main__":
    main()
