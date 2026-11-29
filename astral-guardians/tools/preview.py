"""
Render preview sheets of the Midnight Sentinel model and every animation.

    python3 tools/preview.py [out_dir] [anim ...]

Frames are posed exactly like the client would layer them: the always-on ambient
animation plus the animation of the active controller state, with the same
part-visibility rules the render controller uses.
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

# animation -> (frame times, camera yaw, camera pitch)
SHEETS = {
    "idle_pose": ([0.0, 2.0], 28, 10),
    "move": ([0.0], 75, 8),
    "summon": ([0.0, 0.1, 0.2, 0.3, 0.45, 0.6, 0.8], 28, 10),
    "desummon": ([0.0, 0.12, 0.25, 0.35, 0.42], 28, 10),
    "attack_r": ([0.0, 0.05, 0.10, 0.2, 0.3, 0.4], 62, 10),
    "attack_l": ([0.0, 0.05, 0.10, 0.2, 0.3, 0.4], 62, 10),
    "barrage": ([0.0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35], 55, 10),
    "barrage_end": ([0.0, 0.11, 0.2, 0.3, 0.5, 0.7], 62, 10),
    "lance": ([0.0, 0.16, 0.25, 0.3, 0.5, 0.62, 0.75], 66, 10),
    "heavy": ([0.0, 0.2, 0.38, 0.5, 0.6, 0.8, 1.0], 62, 10),
    "counter_stance": ([0.0, 0.07, 0.14, 0.3], 34, 10),
    "counter_hit": ([0.0, 0.05, 0.1, 0.14, 0.3, 0.55], 62, 10),
    "timestop_cast": ([0.0, 0.2, 0.36, 0.5, 0.6, 0.8, 1.0, 1.1], 26, 16),
    "resume": ([0.0, 0.15, 0.3, 0.6], 28, 10),
}


def visible(anim: str):
    show = set()
    if anim == "barrage":
        show |= set(sm.GHOST_BONES)
    if anim == "lance":
        show.add("lance")
    if anim in ("counter_stance", "counter_hit"):
        show.add("shield")
    if anim == "timestop_cast":
        show.add("ts_ring")
    return lambda n: n in sm.FX_BONES and n not in show


def main() -> None:
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(HERE), "docs", "previews")
    only = sys.argv[2:]
    os.makedirs(out, exist_ok=True)
    model = sm.build()
    model.paint()
    anims = sa.build_all()
    amb = anims["ambient"]
    for name, (times, yaw, pitch) in SHEETS.items():
        if only and name not in only:
            continue
        a = anims[name]
        frames, labels = [], []
        for t in times:
            pose = combine(amb.sample(1.3 + t, {"life_time": 1.3 + t}), a.sample(t))
            if name == "move":
                pose = combine(pose, anims["idle_pose"].sample(0))
            frames.append(render(model, pose=pose, yaw=yaw, pitch=pitch, size=300, hidden=visible(name),
                                 zoom=4.6, center=(0, 23)))
            labels.append(f"{name} t={t:.2f}")
        contact_sheet(frames, min(len(frames), 4), labels).save(os.path.join(out, f"anim_{name}.png"))
        print("wrote", name)


if __name__ == "__main__":
    main()
