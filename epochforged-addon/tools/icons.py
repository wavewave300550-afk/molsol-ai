"""EPOCHFORGED pack icon and spawn-egg item icons (original art, drawn procedurally)."""
from __future__ import annotations

import math

from PIL import Image, ImageDraw, ImageFilter, ImageFont

SERIF_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"


def _font(size):
    try:
        return ImageFont.truetype(SERIF_BOLD, size)
    except OSError:
        return ImageFont.load_default()


def pack_icon(size=256) -> Image.Image:
    """Golden Renaissance gear-and-compass ring split by an electric bolt over a glowing filament."""
    S = size * 4                                     # supersample
    img = Image.new("RGBA", (S, S), (0, 0, 0, 255))
    px = img.load()
    for y in range(S):
        for x in range(S):
            d = math.hypot(x - S / 2, y - S * 0.45) / (S * 0.75)
            k = max(0.0, 1 - d)
            px[x, y] = (int(14 + 40 * k), int(12 + 26 * k), int(22 + 30 * k), 255)
    dr = ImageDraw.Draw(img)
    cx, cy = S / 2, S * 0.44
    R = S * 0.34
    gold, gold_d, gold_l = (226, 176, 74, 255), (140, 96, 30, 255), (255, 232, 160, 255)
    # gear teeth
    teeth = 16
    for k in range(teeth):
        a = 2 * math.pi * k / teeth
        w = 0.11
        pts = []
        for (ang, rad) in ((a - w, R * 0.98), (a - w * 0.7, R * 1.13), (a + w * 0.7, R * 1.13), (a + w, R * 0.98)):
            pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
        dr.polygon(pts, fill=gold_d)
    dr.ellipse([cx - R, cy - R, cx + R, cy + R], fill=gold)
    dr.ellipse([cx - R * 0.86, cy - R * 0.86, cx + R * 0.86, cy + R * 0.86], fill=(36, 22, 26, 255))
    # Vitruvian square + circle drawn in fine gold
    lw = int(S * 0.008)
    dr.ellipse([cx - R * 0.72, cy - R * 0.72, cx + R * 0.72, cy + R * 0.72], outline=gold_l, width=lw)
    q = R * 0.62
    dr.rectangle([cx - q, cy - q * 0.95, cx + q, cy + q * 1.05], outline=gold_l, width=lw)
    # compass (dividers)
    top = (cx, cy - R * 0.62)
    dr.ellipse([top[0] - S * 0.02, top[1] - S * 0.02, top[0] + S * 0.02, top[1] + S * 0.02], fill=gold_l)
    for s in (-1, 1):
        dr.line([top, (cx + s * R * 0.42, cy + R * 0.6)], fill=gold, width=int(S * 0.018))
    # glowing bulb filament core
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gr = R * 0.36
    gd.ellipse([cx - gr, cy - gr * 1.1, cx + gr, cy + gr * 0.9], fill=(255, 214, 120, 200))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.035))
    img = Image.alpha_composite(img, glow)
    dr = ImageDraw.Draw(img)
    fil = [(cx - gr * 0.45, cy + gr * 0.2), (cx - gr * 0.2, cy - gr * 0.3), (cx, cy + gr * 0.1),
           (cx + gr * 0.2, cy - gr * 0.3), (cx + gr * 0.45, cy + gr * 0.2)]
    dr.line(fil, fill=(255, 250, 225, 255), width=int(S * 0.012), joint="curve")
    # electric bolt slicing through
    bolt = [(cx + R * 0.95, cy - R * 1.05), (cx + R * 0.12, cy - R * 0.05), (cx + R * 0.34, cy - R * 0.02),
            (cx - R * 0.55, cy + R * 0.95), (cx - R * 0.05, cy + R * 0.12), (cx - R * 0.28, cy + R * 0.1)]
    halo = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    hd.polygon(bolt, fill=(90, 220, 255, 220))
    halo = halo.filter(ImageFilter.GaussianBlur(S * 0.02))
    img = Image.alpha_composite(img, halo)
    dr = ImageDraw.Draw(img)
    dr.polygon(bolt, fill=(225, 250, 255, 255))
    # title
    font = _font(int(S * 0.105))
    text = "EPOCHFORGED"
    tw = dr.textlength(text, font=font)
    ty = S * 0.83
    for off in ((0, 6), (0, 3)):
        dr.text(((S - tw) / 2 + off[0], ty + off[1]), text, font=font, fill=(0, 0, 0, 200))
    dr.text(((S - tw) / 2, ty), text, font=font, fill=gold_l)
    return img.resize((size, size), Image.LANCZOS)


def _icon(draw_fn) -> Image.Image:
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    draw_fn(img.load())
    return img


def spawn_egg_davinci() -> Image.Image:
    """Burgundy egg wrapped by a brass gear band with a gold compass mark."""
    def f(px):
        for y in range(16):
            for x in range(16):
                dx, dy = (x + 0.5 - 8) / 5.6, (y + 0.5 - 8.6) / 7.0
                if dx * dx + dy * dy <= 1:
                    col = (125, 31, 45, 255)
                    if dx * dx + dy * dy > 0.7:
                        col = (86, 20, 32, 255)
                    if x + y < 10 and dx * dx + dy * dy < 0.6:
                        col = (160, 52, 66, 255)
                    px[x, y] = col
        for x in range(3, 13):
            px[x, 9] = (217, 171, 74, 255)
            px[x, 10] = (150, 104, 34, 255)
        for x in (4, 7, 10):
            px[x, 8] = (240, 208, 128, 255)
        px[8, 4], px[7, 5], px[9, 5], px[6, 6], px[10, 6] = [(255, 224, 140, 255)] * 5
    return _icon(f)


def spawn_egg_edison() -> Image.Image:
    """Olive egg with a glowing incandescent bulb."""
    def f(px):
        for y in range(16):
            for x in range(16):
                dx, dy = (x + 0.5 - 8) / 5.6, (y + 0.5 - 8.6) / 7.0
                if dx * dx + dy * dy <= 1:
                    col = (86, 98, 56, 255)
                    if dx * dx + dy * dy > 0.7:
                        col = (58, 66, 36, 255)
                    px[x, y] = col
        for y in range(3, 10):
            for x in range(5, 11):
                if (x - 7.5) ** 2 / 7 + (y - 6) ** 2 / 9 < 1:
                    px[x, y] = (255, 236, 170, 255)
        for x in (6, 7, 8, 9):
            px[x, 6] = (255, 170, 60, 255)
        for y in (10, 11):
            for x in (6, 7, 8, 9):
                px[x, y] = (200, 150, 60, 255) if (x + y) % 2 else (140, 98, 34, 255)
        px[11, 3], px[12, 2], px[4, 3], px[3, 2] = [(140, 230, 255, 255)] * 4
    return _icon(f)


def spawn_egg_dragon() -> Image.Image:
    """Crimson scaled egg with a gold horn crest and a flame."""
    def f(px):
        for y in range(16):
            for x in range(16):
                dx, dy = (x + 0.5 - 8) / 5.6, (y + 0.5 - 8.6) / 7.0
                if dx * dx + dy * dy <= 1:
                    col = (176, 34, 26, 255) if (x + y // 2) % 3 else (120, 20, 16, 255)
                    if dx * dx + dy * dy > 0.72:
                        col = (96, 14, 12, 255)
                    px[x, y] = col
        for (x, y) in ((5, 3), (4, 2), (10, 3), (11, 2)):
            px[x, y] = (217, 171, 74, 255)
        for y, xs in ((7, (7, 8)), (8, (6, 7, 8, 9)), (9, (6, 7, 8, 9)), (10, (7, 8))):
            for x in xs:
                px[x, y] = (255, 214, 90, 255) if y > 8 else (255, 150, 40, 255)
        px[8, 6] = (255, 110, 30, 255)
    return _icon(f)


def spawn_egg_lindwyrm() -> Image.Image:
    """Ivory egg banded in black and gold."""
    def f(px):
        for y in range(16):
            for x in range(16):
                dx, dy = (x + 0.5 - 8) / 5.6, (y + 0.5 - 8.6) / 7.0
                if dx * dx + dy * dy <= 1:
                    k = (x + y) % 7
                    col = (238, 230, 212, 255)
                    if k in (0, 1):
                        col = (43, 41, 43, 255)
                    elif k == 2:
                        col = (201, 162, 74, 255)
                    if dx * dx + dy * dy > 0.75:
                        col = (190, 180, 158, 255) if k > 2 else col
                    px[x, y] = col
        for (x, y) in ((5, 3), (4, 2), (10, 3), (11, 2)):
            px[x, y] = (239, 230, 210, 255)
    return _icon(f)
