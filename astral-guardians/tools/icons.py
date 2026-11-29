"""Item icon and pack icon for Astral Guardians (generated, no external art)."""
from __future__ import annotations

import math

from PIL import Image, ImageDraw

# The Astral Sigil: a brass pocket watch whose hands stand at twelve, wreathed in violet.
SIGIL = [
    "................",
    "......dBBd....v.",
    ".v...dB..Bd.....",
    "....oodBBdoo....",
    "...oBLLLLLLBo...",
    "..oBLnnncnnLBo..",
    "..BLnncncnnnLB..",
    "..BLnnnccnnnLB..",
    "..BLnnnnpnnnLB..",
    "..BLnnnnnnnnLB..",
    "..BLnnnnnnnnLB..",
    "..oBDnnnnnnDBo..",
    "...oBDDDDDDBo...",
    ".v..ooBBBBoo..v.",
    "......oooo......",
    "................",
]
PALETTE = {
    "B": (200, 160, 70, 255), "L": (248, 227, 146, 255), "D": (150, 112, 40, 255), "d": (119, 86, 29, 255),
    "o": (58, 40, 16, 255), "n": (24, 29, 62, 255), "c": (111, 243, 255, 255), "p": (238, 255, 255, 255),
    "v": (180, 107, 255, 255),
}


def item_icon() -> Image.Image:
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    px = img.load()
    for y, row in enumerate(SIGIL):
        for x, ch in enumerate(row):
            if ch in PALETTE:
                px[x, y] = PALETTE[ch]
    return img


def pack_icon(model=None, size: int = 256) -> Image.Image:
    """Bust of the Midnight Sentinel over a violet dial. Falls back to the sigil when no model is given."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 255))
    px = img.load()
    c = size / 2
    for y in range(size):
        for x in range(size):
            r = math.hypot(x + 0.5 - c, y + 0.5 - c * 0.92) / c
            t = max(0.0, 1 - r)
            px[x, y] = (int(22 + 86 * t ** 1.4), int(14 + 40 * t ** 1.6), int(46 + 150 * t ** 1.2), 255)
    dr = ImageDraw.Draw(img)
    for k in range(60):                                   # dial ticks
        a = math.radians(k * 6)
        r0 = size * (0.40 if k % 5 == 0 else 0.435)
        r1 = size * 0.46
        col = (238, 255, 255, 255) if k % 5 == 0 else (150, 110, 230, 255)
        dr.line([(c + math.sin(a) * r0, c * 0.92 - math.cos(a) * r0), (c + math.sin(a) * r1, c * 0.92 - math.cos(a) * r1)],
                fill=col, width=3 if k % 5 == 0 else 1)
    dr.ellipse([c - size * 0.47, c * 0.92 - size * 0.47, c + size * 0.47, c * 0.92 + size * 0.47],
               outline=(200, 160, 70, 255), width=3)
    if model is not None:
        from modelkit import render
        import sentinel_model as sm
        bust = render(model, yaw=24, pitch=6, size=size, zoom=size / 30.0, center=(0.5, 34.5),
                      hidden=lambda n: n in sm.FX_BONES, alpha=True)
        img.alpha_composite(bust)
    else:
        icon = item_icon().resize((size // 2, size // 2), Image.NEAREST)
        img.alpha_composite(icon, (size // 4, size // 4))
    dr = ImageDraw.Draw(img)
    dr.rectangle([0, 0, size - 1, size - 1], outline=(119, 86, 29, 255), width=4)
    return img.convert("RGB")


if __name__ == "__main__":
    import sys
    out = sys.argv[1] if len(sys.argv) > 1 else "."
    item_icon().resize((256, 256), Image.NEAREST).save(f"{out}/sigil_preview.png")
    import sentinel_model as sm
    m = sm.build()
    m.paint()
    pack_icon(m).save(f"{out}/pack_icon_preview.png")
