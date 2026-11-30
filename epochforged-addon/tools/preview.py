"""Render preview PNGs of every model (python3 tools/preview.py [outdir])."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from modelkit import render_preview  # noqa: E402
from models import registry  # noqa: E402


def main():
    out = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("-") else os.path.join(HERE, "..", "docs", "previews")
    only = [a for a in sys.argv[2:]]
    os.makedirs(out, exist_ok=True)
    for name, (fn, hidden, extra) in registry.MODELS.items():
        if only and name not in only:
            continue
        m = fn()
        m.paint()
        for tag, yaw, pitch in (("front", 0, 5), ("q", 35, 15), ("back", 180, 10), ("side", 90, 5)):
            rot = dict(extra or {})
            rot["__hide__"] = set(hidden or ())
            render_preview([m], os.path.join(out, f"{name}_{tag}.png"), yaw=yaw, pitch=pitch, size=480,
                           extra_rot=rot)
        print(name, m.stats())


if __name__ == "__main__":
    main()
