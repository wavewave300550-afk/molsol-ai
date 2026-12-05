"""
Codex button icons: round lacquer medallions with a gold rim and a gold glyph.

Drawn as vectors at 4x and reduced to 64x64 so they stay smooth at any UI scale.
The companion medallion holds a rendered portrait of the dragon's head.
"""
from __future__ import annotations

import math

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

K = 4
N = 64
W = N * K
C = W / 2

GOLD = (255, 214, 96, 255)
GOLD_D = (176, 120, 30, 255)
IVORY = (255, 246, 220, 255)

TINTS = {
    "long": ((150, 22, 34), (52, 6, 12)),
    "flight": ((40, 120, 128), (8, 40, 52)),
    "mountain": ((36, 118, 78), (8, 42, 26)),
    "mandate": ((58, 58, 128), (14, 14, 46)),
    "prosperity": ((164, 40, 30), (60, 10, 8)),
    "empire": ((178, 112, 20), (70, 30, 6)),
    "abilities": ((120, 24, 40), (44, 6, 14)),
    "settings": ((70, 60, 56), (24, 20, 18)),
    "items": ((40, 110, 90), (10, 38, 30)),
    "back": ((70, 60, 56), (24, 20, 18)),
    "use": ((150, 22, 34), (52, 6, 12)),
}


def _medallion(tint) -> Image.Image:
    inner, outer = tint
    y, x = np.mgrid[0:W, 0:W]
    r = np.hypot(x + 0.5 - C, y + 0.5 - C * 0.92) / (C * 0.86)
    t = np.clip(r, 0, 1)[..., None]
    rgb = np.array(inner)[None, None, :] * (1 - t) + np.array(outer)[None, None, :] * t
    img = np.zeros((W, W, 4), dtype=np.float32)
    img[..., :3] = rgb
    rr = np.hypot(x + 0.5 - C, y + 0.5 - C)
    img[..., 3] = (rr < C * 0.94) * 255
    out = Image.fromarray(img.clip(0, 255).astype(np.uint8), "RGBA")
    d = ImageDraw.Draw(out)
    d.ellipse([C - C * 0.94, C - C * 0.94, C + C * 0.94, C + C * 0.94], outline=GOLD_D, width=int(W * 0.05))
    d.ellipse([C - C * 0.9, C - C * 0.9, C + C * 0.9, C + C * 0.9], outline=GOLD, width=int(W * 0.022))
    d.ellipse([C - C * 0.8, C - C * 0.8, C + C * 0.8, C + C * 0.8], outline=(0, 0, 0, 90), width=int(W * 0.012))
    return out


def _glyph_layer() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    g = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    return g, ImageDraw.Draw(g)


def _compose(base: Image.Image, glyph: Image.Image) -> Image.Image:
    a = np.asarray(glyph)[..., 3]
    shadow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    sh = np.zeros((W, W, 4), dtype=np.uint8)
    sh[..., 3] = (a * 0.6).astype(np.uint8)
    shadow = Image.fromarray(sh, "RGBA").filter(ImageFilter.GaussianBlur(W * 0.012))
    base.alpha_composite(shadow, (int(W * 0.012), int(W * 0.018)))
    base.alpha_composite(glyph)
    return base


def _pt(x, y):
    return (C + x * C, C + y * C)


def _circle(d, x, y, r, fill):
    cx, cy = _pt(x, y)
    d.ellipse([cx - r * C, cy - r * C, cx + r * C, cy + r * C], fill=fill)


def _cloud(d, x, y, s, fill):
    for dx, dy, r in ((-0.32, 0.05, 0.2), (-0.08, -0.1, 0.27), (0.22, -0.02, 0.22), (0.4, 0.1, 0.14),
                      (0.05, 0.12, 0.2), (-0.45, 0.14, 0.12)):
        _circle(d, x + dx * s, y + dy * s, r * s, fill)


def glyph(name: str) -> Image.Image:
    g, d = _glyph_layer()
    if name == "flight":
        _cloud(d, 0, 0.28, 1.0, IVORY)
        _cloud(d, 0, 0.3, 0.8, GOLD)
        # rising swoosh
        pts = [_pt(-0.5 + 0.82 * t, 0.06 - 0.52 * t ** 1.7) for t in np.linspace(0, 1, 32)]
        d.line(pts[:-3], fill=IVORY, width=int(W * 0.07), joint="curve")
        (x0, y0), (x1, y1) = pts[-6], pts[-1]
        ux, uy = (x1 - x0), (y1 - y0)
        ln = math.hypot(ux, uy)
        ux, uy = ux / ln, uy / ln
        tip = (x1 + ux * 0.1 * C, y1 + uy * 0.1 * C)
        wing = 0.17 * C
        d.polygon([tip, (x1 - uy * wing - ux * 0.06 * C, y1 + ux * wing - uy * 0.06 * C),
                   (x1 + uy * wing - ux * 0.06 * C, y1 - ux * wing - uy * 0.06 * C)], fill=IVORY)
    elif name == "mountain":
        for (x, h, w, col) in ((-0.36, 0.72, 0.36, GOLD_D), (0.36, 0.62, 0.34, GOLD_D), (0.0, 1.05, 0.42, GOLD)):
            d.polygon([_pt(x - w, 0.55), _pt(x - w * 0.25, 0.55 - h * 0.92), _pt(x, 0.55 - h),
                       _pt(x + w * 0.3, 0.55 - h * 0.85), _pt(x + w, 0.55)], fill=col)
        d.line([_pt(0.0, -0.42), _pt(-0.08, -0.1), _pt(0.06, 0.15), _pt(-0.04, 0.5)], fill=IVORY, width=int(W * 0.018))
        d.line([_pt(-0.7, 0.56), _pt(0.7, 0.56)], fill=GOLD, width=int(W * 0.03))
    elif name == "mandate":
        _cloud(d, 0, -0.3, 1.05, (120, 126, 170, 255))
        _cloud(d, 0, -0.33, 0.85, (200, 204, 230, 255))
        d.polygon([_pt(0.08, -0.2), _pt(-0.26, 0.24), _pt(-0.02, 0.24), _pt(-0.16, 0.7), _pt(0.3, 0.08),
                   _pt(0.05, 0.08), _pt(0.24, -0.2)], fill=GOLD)
    elif name == "prosperity":
        _circle(d, 0, 0, 0.62, GOLD_D)
        _circle(d, 0, 0, 0.54, GOLD)
        d.ellipse([C - 0.45 * C, C - 0.45 * C, C + 0.45 * C, C + 0.45 * C], outline=GOLD_D, width=int(W * 0.02))
        s = 0.17
        d.rectangle([C - s * C, C - s * C, C + s * C, C + s * C], fill=(0, 0, 0, 0))
        d.rectangle([C - s * C, C - s * C, C + s * C, C + s * C], outline=GOLD_D, width=int(W * 0.025))
        for ang in (0, 90, 180, 270):
            a = math.radians(ang)
            x, y = math.cos(a) * 0.31, math.sin(a) * 0.31
            d.rectangle([C + (x - 0.05) * C, C + (y - 0.05) * C, C + (x + 0.05) * C, C + (y + 0.05) * C], fill=GOLD_D)
    elif name == "empire":
        for k in range(16):
            a = math.radians(k * 22.5)
            r0, r1 = 0.36, (0.74 if k % 2 == 0 else 0.58)
            w = 0.07 if k % 2 == 0 else 0.05
            p = [_pt(math.cos(a - w) * r0, math.sin(a - w) * r0), _pt(math.cos(a) * r1, math.sin(a) * r1),
                 _pt(math.cos(a + w) * r0, math.sin(a + w) * r0)]
            d.polygon(p, fill=GOLD)
        _circle(d, 0, 0, 0.36, GOLD_D)
        _circle(d, 0, 0, 0.3, (255, 236, 170, 255))
        _circle(d, -0.08, -0.09, 0.12, IVORY)
    elif name == "abilities":
        for k in range(5):
            a = math.radians(-90 + k * 72)
            _circle(d, math.cos(a) * 0.48, math.sin(a) * 0.48, 0.13, GOLD)
        _circle(d, 0, 0, 0.22, GOLD_D)
        _circle(d, 0, 0, 0.17, (255, 236, 170, 255))
    elif name == "settings":
        for k in range(8):
            a = math.radians(k * 45)
            p = [_pt(math.cos(a - 0.2) * 0.42, math.sin(a - 0.2) * 0.42), _pt(math.cos(a - 0.12) * 0.64,
                                                                               math.sin(a - 0.12) * 0.64),
                 _pt(math.cos(a + 0.12) * 0.64, math.sin(a + 0.12) * 0.64), _pt(math.cos(a + 0.2) * 0.42,
                                                                               math.sin(a + 0.2) * 0.42)]
            d.polygon(p, fill=GOLD)
        _circle(d, 0, 0, 0.46, GOLD)
        _circle(d, 0, 0, 0.2, (0, 0, 0, 0))
        d.ellipse([C - 0.2 * C, C - 0.2 * C, C + 0.2 * C, C + 0.2 * C], outline=GOLD_D, width=int(W * 0.02))
    elif name == "back":
        d.line([_pt(0.28, -0.42), _pt(-0.2, 0.0), _pt(0.28, 0.42)], fill=GOLD, width=int(W * 0.1), joint="curve")
    elif name == "use":
        for k, r in ((0, 0.7), (45, 0.4), (90, 0.7), (135, 0.4), (180, 0.7), (225, 0.4), (270, 0.7), (315, 0.4)):
            a = math.radians(k)
            w = 0.42 if r > 0.5 else 0.5
            d.polygon([_pt(math.cos(a - w) * 0.16, math.sin(a - w) * 0.16), _pt(math.cos(a) * r, math.sin(a) * r),
                       _pt(math.cos(a + w) * 0.16, math.sin(a + w) * 0.16)], fill=GOLD)
        _circle(d, 0, 0, 0.17, IVORY)
    else:
        raise KeyError(name)
    return g


def _shrink(img: Image.Image) -> Image.Image:
    return img.resize((N, N), Image.LANCZOS)


def icon(name: str) -> Image.Image:
    return _shrink(_compose(_medallion(TINTS[name]), glyph(name)))


def item_icon(item: Image.Image, name="items") -> Image.Image:
    """Medallion holding a pixel-art item icon."""
    base = _medallion(TINTS[name])
    big = item.resize((int(W * 0.62), int(W * 0.62)), Image.NEAREST)
    g = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    g.alpha_composite(big, (int(C - big.width / 2), int(C - big.height / 2)))
    return _shrink(_compose(base, g))


def portrait_icon(rig, pose=None) -> Image.Image:
    """Medallion holding a rendered close-up of the dragon's head."""
    from mythkit.render import Camera, Instance, render
    cam = Camera(target=(0.0, 0.85, -2.1), yaw=205, pitch=6, distance=2.6, fov=40, width=W, height=W)
    inst = Instance(rig, pose, layers={"body": "lit", "glow": "unlit", "aura": "blend"})
    shot = render([inst], {}, cam, bg_top=TINTS["long"][0], bg_bottom=TINTS["long"][1]).convert("RGBA")
    base = _medallion(TINTS["long"])
    y, x = np.mgrid[0:W, 0:W]
    mask = (np.hypot(x + 0.5 - C, y + 0.5 - C) < C * 0.86).astype(np.uint8) * 255
    shot.putalpha(Image.fromarray(mask, "L"))
    base.alpha_composite(shot)
    d = ImageDraw.Draw(base)
    d.ellipse([C - C * 0.9, C - C * 0.9, C + C * 0.9, C + C * 0.9], outline=GOLD, width=int(W * 0.03))
    d.ellipse([C - C * 0.94, C - C * 0.94, C + C * 0.94, C + C * 0.94], outline=GOLD_D, width=int(W * 0.03))
    return _shrink(base)


NAMES = ("flight", "mountain", "mandate", "prosperity", "empire", "abilities", "settings", "back", "use")


if __name__ == "__main__":
    import sys
    sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parent))
    import icons as IC
    out = "/tmp/claude-0/s/367061066821/scratchpad/"
    ims = [icon(n) for n in NAMES] + [item_icon(IC.jade_seal())]
    sheet = Image.new("RGBA", (len(ims) * (N * 2 + 8) + 8, N * 2 + 16), (40, 40, 46, 255))
    for i, im in enumerate(ims):
        sheet.alpha_composite(im.resize((N * 2, N * 2), Image.LANCZOS), (8 + i * (N * 2 + 8), 8))
    sheet.save(out + "ui_icons.png")
