"""Render key poses of actions into a contact sheet (python3 tools/posesheet.py boss out.png name@t ...)."""
import sys
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from PIL import Image, ImageDraw  # noqa: E402
from modelkit import render_preview  # noqa: E402
from models import registry  # noqa: E402


def main():
    boss, out, specs = sys.argv[1], sys.argv[2], sys.argv[3:]
    mod = __import__({"red_dragon": "anims_dragon"}.get(boss, f"anims_{boss}"))
    base = getattr(mod, "PREVIEW_BASE", {})
    acts = {a.name: a for a in mod.ACTIONS}
    fn, hidden, _ = registry.MODELS[boss]
    m = fn()
    m.paint()
    tiles = []
    for spec in specs:
        name, _, t = spec.partition("@")
        yaw = 30
        if ":" in t:
            t, yaw = t.split(":")
            yaw = float(yaw)
        an = acts[name].anim if name in acts else getattr(mod, "LOCO")[name]
        smp = an.sample(float(t))
        rot = {k: v for k, v in smp.items() if "." not in k}
        for k, v in base.items():
            r0 = rot.get(k, (0, 0, 0))
            rot[k] = tuple(r0[i] + v[i] for i in range(3))
        rot["__hide__"] = set(hidden)
        render_preview([m], "/tmp/_p.png", yaw=yaw, pitch=8, size=300, extra_rot=rot)
        im = Image.open("/tmp/_p.png")
        ImageDraw.Draw(im).text((6, 6), spec, fill=(255, 230, 80, 255))
        tiles.append(im)
    cols = 5
    rows = (len(tiles) + cols - 1) // cols
    sheet = Image.new("RGBA", (300 * cols, 300 * rows), (30, 34, 44, 255))
    for i, im in enumerate(tiles):
        sheet.paste(im, ((i % cols) * 300, (i // cols) * 300))
    sheet.save(out)


if __name__ == "__main__":
    main()
