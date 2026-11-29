"""
Render the documentation images (docs/images/*.png) from the real model and animations.

    python3 tools/showcase.py
"""
from __future__ import annotations

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from animkit import combine  # noqa: E402
from modelkit import contact_sheet, render  # noqa: E402
import sentinel_anims as sa  # noqa: E402
import sentinel_model as sm  # noqa: E402
from preview import visible  # noqa: E402

OUT = os.path.join(os.path.dirname(HERE), "docs", "images")


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    model = sm.build()
    model.paint()
    anims = sa.build_all()
    amb = anims["ambient"]
    hide = lambda n: n in sm.FX_BONES  # noqa: E731

    # 1. turnaround of the bind pose
    views = [(0, 8, "front"), (35, 12, "three-quarter"), (180, 8, "back"), (215, 12, "back three-quarter")]
    ims = [render(model, yaw=y, pitch=p, size=400, hidden=hide) for y, p, _ in views]
    contact_sheet(ims, 4, [v[2] for v in views]).save(os.path.join(OUT, "sentinel_turnaround.png"))

    # 2. one key frame per ability
    shots = [("idle_pose", 0.0, 28, "idle (arms folded, hovering)"),
             ("barrage", 0.0, 55, "1 - Thousand Ticks"),
             ("lance", 0.3, 66, "2 - Long Hand"),
             ("heavy", 0.5, 62, "3 - Dead Center"),
             ("counter_stance", 0.3, 34, "4 - Counter-Clock"),
             ("timestop_cast", 0.8, 26, "U - ZERO HOUR")]
    frames = []
    for name, t, yaw, _ in shots:
        pose = combine(amb.sample(1.3 + t, {"life_time": 1.3 + t}), anims[name].sample(t))
        frames.append(render(model, pose=pose, yaw=yaw, pitch=12, size=360, hidden=visible(name), zoom=5.4, center=(0, 23)))
    contact_sheet(frames, 3, [s[3] for s in shots]).save(os.path.join(OUT, "sentinel_abilities.png"))

    # 3. summon sequence
    frames = []
    for t in (0.1, 0.2, 0.3, 0.45, 0.8):
        pose = combine(amb.sample(1.3 + t, {"life_time": 1.3 + t}), anims["summon"].sample(t))
        frames.append(render(model, pose=pose, yaw=28, pitch=10, size=280, hidden=hide, zoom=4.4, center=(0, 23)))
    contact_sheet(frames, 5, [f"summon {t:.2f}s" for t in (0.1, 0.2, 0.3, 0.45, 0.8)]).save(os.path.join(OUT, "sentinel_summon.png"))
    sovereign()
    mender()
    lamplighter()
    warden()
    print("wrote", sorted(os.listdir(OUT)))


def sovereign() -> None:
    """The same three sheets for No.002, plus its two helper models."""
    import sovereign_anims as sva
    import sovereign_model as svm

    model = svm.build()
    model.paint()
    anims = sva.build_all()
    amb = anims["ambient"]
    ghosts = set(svm.GHOST_BONES)

    def shown(name: str):
        # the same rules the render controller applies: ghost arms in the barrage, the dial in the cast
        keep = set()
        if name == "barrage":
            keep |= ghosts
        if name == "timestop_cast":
            keep.add("ts_ring")
        return lambda n: n in svm.FX_BONES and n not in keep

    hide = lambda n: n in svm.FX_BONES  # noqa: E731
    views = [(0, 8, "front"), (35, 12, "three-quarter"), (180, 8, "back"), (215, 12, "back three-quarter")]
    ims = [render(model, yaw=y, pitch=p, size=400, hidden=hide) for y, p, _ in views]
    contact_sheet(ims, 4, [v[2] for v in views]).save(os.path.join(OUT, "sovereign_turnaround.png"))

    shots = [("idle_pose", 0.0, 28, "idle (fists on hips, hovering)"),
             ("barrage", 0.0, 55, "1 - Sunstorm"),
             ("kick", 0.30, 62, "2 - Zenith Kick"),
             ("volley", 0.25, 40, "3 - Gnomon Volley"),
             ("decree", 0.90, 30, "4 - Obelisk Fall"),
             ("timestop_cast", 0.8, 26, "U - HIGH NOON")]
    frames = []
    for name, t, yaw, _ in shots:
        pose = combine(amb.sample(1.3 + t, {"life_time": 1.3 + t}), anims[name].sample(t))
        frames.append(render(model, pose=pose, yaw=yaw, pitch=12, size=360, hidden=shown(name), zoom=5.4, center=(0, 23)))
    contact_sheet(frames, 3, [s[3] for s in shots]).save(os.path.join(OUT, "sovereign_abilities.png"))

    shard = svm.build_shard()
    shard.paint()
    obelisk = svm.build_obelisk()
    obelisk.paint()
    props = [render(shard, yaw=35, pitch=55, size=320, zoom=22, center=(0, 2)),
             render(shard, yaw=90, pitch=10, size=320, zoom=22, center=(0, 2)),
             render(obelisk, yaw=30, pitch=12, size=320, zoom=3.2, center=(0, 40)),
             render(obelisk, yaw=0, pitch=5, size=320, zoom=3.2, center=(0, 40))]
    contact_sheet(props, 4, ["sun shard (above)", "sun shard (side)", "obelisk", "obelisk (front)"]).save(os.path.join(OUT, "sovereign_props.png"))


def mender() -> None:
    """The sheets for No.003: turnaround, one key frame per ability, and its fragment + mended-stone block."""
    from PIL import Image

    import mender_anims as mda
    import mender_model as mdm

    os.makedirs(OUT, exist_ok=True)
    model = mdm.build()
    model.paint()
    anims = mda.build_all()
    amb = anims["ambient"]
    ghosts = set(mdm.GHOST_BONES)

    def shown(name: str):
        # the same rules the render controller applies: ghost arms in the barrage, the seal in the ultimate
        keep = set()
        if name == "barrage":
            keep |= ghosts
        if name == "keystone":
            keep.add("fx_ring")
        return lambda n: n in mdm.FX_BONES and n not in keep

    hide = lambda n: n in mdm.FX_BONES  # noqa: E731
    views = [(0, 8, "front"), (35, 12, "three-quarter"), (180, 8, "back"), (215, 12, "back three-quarter")]
    ims = [render(model, yaw=y, pitch=p, size=400, hidden=hide) for y, p, _ in views]
    contact_sheet(ims, 4, [v[2] for v in views]).save(os.path.join(OUT, "mender_turnaround.png"))

    shots = [("idle_pose", 0.0, 28, "idle"),
             ("barrage", 0.0, 55, "1 - Dawn Chorus"),
             ("mend", 0.40, 58, "2 - Mending Touch"),
             ("rebuild", 0.70, 40, "3 - As It Was"),
             ("recall", 0.16, 50, "4 - Homecoming"),
             ("keystone", 0.84, 24, "U - KEYSTONE")]
    frames = []
    for name, t, yaw, _ in shots:
        pose = combine(amb.sample(1.3 + t, {"life_time": 1.3 + t}), anims[name].sample(t))
        frames.append(render(model, pose=pose, yaw=yaw, pitch=12, size=360, hidden=shown(name), zoom=4.6, center=(0, 25)))
    contact_sheet(frames, 3, [s[3] for s in shots]).save(os.path.join(OUT, "mender_abilities.png"))

    frag = mdm.build_fragment()
    frag.paint()
    block = mdm.block_texture().resize((320, 320), Image.NEAREST).convert("RGB")
    props = [render(frag, yaw=35, pitch=30, size=320, zoom=26, center=(0, 4)),
             render(frag, yaw=200, pitch=-15, size=320, zoom=26, center=(0, 4)),
             block]
    contact_sheet(props, 3, ["fragment", "fragment (other side)", "mended stone (16 px block texture)"]).save(
        os.path.join(OUT, "mender_props.png"))


def lamplighter() -> None:
    """The sheets for No.004: turnaround, one key frame per ability (two for Slow Match), and its two props."""
    import lamplighter_anims as lpa
    import lamplighter_model as lpm

    os.makedirs(OUT, exist_ok=True)
    model = lpm.build()
    model.paint()
    anims = lpa.build_all()
    amb = anims["ambient"]
    ghosts = set(lpm.GHOST_BONES)

    def shown(name: str):
        # the same rules the render controller applies: ghost arms in the barrage, the ring of script in the cast
        keep = set()
        if name == "barrage":
            keep |= ghosts
        if name == "hide":
            keep.add("fx_ring")
        return lambda n: n in lpm.FX_BONES and n not in keep

    hide = lambda n: n in lpm.FX_BONES  # noqa: E731
    views = [(0, 8, "front"), (35, 12, "three-quarter"), (180, 8, "back"), (215, 12, "back three-quarter")]
    ims = [render(model, yaw=y, pitch=p, size=400, hidden=hide) for y, p, _ in views]
    contact_sheet(ims, 4, [v[2] for v in views]).save(os.path.join(OUT, "lamplighter_turnaround.png"))

    # (animation, time, camera yaw, zoom, camera centre, label)
    shots = [("idle_pose", 0.0, 28, 4.6, (0, 25), "idle"),
             ("barrage", 0.0, 55, 4.6, (0, 25), "1 - Cinder Rain"),
             ("plant", 0.20, 62, 4.6, (0, 25), "2 - Slow Match (touch)"),
             ("pinch", 0.16, 14, 6.4, (-2, 32), "2 - Slow Match (pinch)"),
             ("release", 0.32, 42, 4.6, (0, 25), "3 - Cinder Moth"),
             ("breath", 0.25, 64, 5.4, (0, 29), "4 - Haze"),
             ("hide", 0.42, 60, 3.6, (-4, 20), "U - LAST LIGHT")]
    frames = []
    for name, t, yaw, zoom, centre, _ in shots:
        pose = combine(amb.sample(1.3 + t, {"life_time": 1.3 + t}), anims[name].sample(t))
        frames.append(render(model, pose=pose, yaw=yaw, pitch=12, size=360, hidden=shown(name), zoom=zoom, center=centre))
    contact_sheet(frames, 4, [s[5] for s in shots]).save(os.path.join(OUT, "lamplighter_abilities.png"))

    moth = lpm.build_moth()
    moth.paint()
    bubble = lpm.build_bubble()
    bubble.paint()
    flap, wobble = lpa.prop_animations()
    grey = (128, 128, 128)                       # the bubble is all but invisible: show it against mid-grey
    props = [render(moth, pose=flap.sample(0.03), yaw=35, pitch=48, size=320, zoom=34, center=(0, 3)),
             render(moth, pose=flap.sample(0.11), yaw=115, pitch=8, size=320, zoom=34, center=(0, 3)),
             render(bubble, pose=wobble.sample(0.0), yaw=30, pitch=20, size=320, zoom=20, center=(0, 4.8), bg=grey),
             render(bubble, pose=wobble.sample(0.3), yaw=30, pitch=20, size=320, zoom=20, center=(0, 4.8), bg=grey)]
    contact_sheet(props, 4, ["cinder moth (wings up)", "cinder moth (wings down)", "haze bubble", "haze bubble (wobble)"]).save(
        os.path.join(OUT, "lamplighter_props.png"))


def warden() -> None:
    """The sheets for No.005: turnaround, one key frame per ability, and the growth of its three props."""
    import warden_anims as wda
    import warden_model as wdm

    os.makedirs(OUT, exist_ok=True)
    model = wdm.build()
    model.paint()
    anims = wda.build_all()
    amb = anims["ambient"]
    ghosts = set(wdm.GHOST_BONES)

    def shown(name: str):
        # the same rules the render controller applies: ghost arms in the barrage, the ring in the ultimate,
        # the seedling in its palm only while idle
        keep = set()
        if name == "barrage":
            keep |= ghosts
        if name == "overload":
            keep.add("fx_ring")
        if name == "idle_pose":
            keep.add("seedling")
        return lambda n: n in wdm.FX_BONES and n not in keep

    hide = lambda n: n in wdm.FX_BONES  # noqa: E731
    views = [(0, 8, "front"), (35, 12, "three-quarter"), (180, 8, "back"), (215, 12, "back three-quarter")]
    ims = [render(model, yaw=y, pitch=p, size=400, hidden=hide) for y, p, _ in views]
    contact_sheet(ims, 4, [v[2] for v in views]).save(os.path.join(OUT, "warden_turnaround.png"))

    # (animation, time, camera yaw, zoom, camera centre, label)
    shots = [("idle_pose", 0.0, 30, 4.8, (0, 25), "idle"),
             ("barrage", 0.0, 55, 4.6, (0, 25), "1 - Budburst"),
             ("sow", 0.27, 62, 4.6, (-3, 21), "2 - Wild Seed"),
             ("graft", 0.42, 60, 4.6, (-3, 25), "3 - Graft"),
             ("bloom", 0.34, -42, 4.6, (0, 21), "4 - Thornbloom"),
             ("overload", 0.52, 62, 4.2, (-6, 22), "U - QUICKENING")]
    frames = []
    for name, t, yaw, zoom, centre, _ in shots:
        pose = combine(amb.sample(1.3 + t, {"life_time": 1.3 + t}), anims[name].sample(t))
        frames.append(render(model, pose=pose, yaw=yaw, pitch=12, size=360, hidden=shown(name), zoom=zoom, center=centre))
    contact_sheet(frames, 3, [s[5] for s in shots]).save(os.path.join(OUT, "warden_abilities.png"))

    props = wda.prop_animations()
    sprout, bramble, flower = wdm.build_sproutling(), wdm.build_bramble(), wdm.build_thornbloom()
    for mdl in (sprout, bramble, flower):
        mdl.paint()
    (born, run), (b_grow, _), (f_grow, pulse) = props["sproutling"], props["bramble"], props["thornbloom"]
    sp = dict(yaw=35, pitch=20, size=320, zoom=28, center=(0, 4))
    br = dict(yaw=35, pitch=18, size=320, zoom=11.5, center=(0, 9))
    fl = dict(yaw=35, pitch=20, size=320, zoom=18, center=(0, 7))
    sheet = [render(sprout, pose=born.sample(0.1), **sp), render(sprout, pose=born.sample(0.5), **sp),
             render(sprout, pose=run.sample(0.08, {"life_time": 0.08}), **{**sp, "yaw": 70}),
             render(bramble, pose=b_grow.sample(0.3), **br), render(bramble, pose=b_grow.sample(0.6), **br),
             render(flower, pose=f_grow.sample(0.3), **fl), render(flower, pose=pulse.sample(0.4, {"life_time": 0.4}), **fl)]
    labels = ["sproutling: born 0.1 s", "sproutling: born 0.5 s", "sproutling: run", "bramble: half grown (0.3 s)",
              "bramble: full", "thornbloom: half grown (0.3 s)", "thornbloom: open"]
    contact_sheet(sheet, 4, labels).save(os.path.join(OUT, "warden_props.png"))


if __name__ == "__main__":
    main()
