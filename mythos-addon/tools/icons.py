"""
Item icons and pack icon for Mythos Companions.

Icons are drawn as vector shapes at 8x resolution, reduced to crisp 32x32 pixel
art (hard alpha, averaged colour) and given a shaded outline for readability.
"""
from __future__ import annotations

import math

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 8          # supersampling factor
N = 32         # icon size


def _hex(h, a=255):
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def _canvas():
    return Image.new("RGBA", (N * S, N * S), (0, 0, 0, 0))


def _p(pts):
    return [(x * S, y * S) for x, y in pts]


def _reduce(img: Image.Image, outline=True) -> Image.Image:
    a = np.asarray(img, dtype=np.float32) / 255.0
    a = a.reshape(N, S, N, S, 4)
    alpha = a[..., 3].mean(axis=(1, 3))
    rgb = (a[..., :3] * a[..., 3:4]).sum(axis=(1, 3)) / np.maximum(a[..., 3].sum(axis=(1, 3)), 1e-6)[..., None]
    solid = alpha > 0.45
    out = np.zeros((N, N, 4), dtype=np.float32)
    out[solid, :3] = rgb[solid]
    out[solid, 3] = 1
    if outline:
        sh = np.zeros((N, N, 3), dtype=np.float32)
        cnt = np.zeros((N, N), dtype=np.float32)
        def shift(arr, dy, dx):
            res = np.zeros_like(arr)
            ys, yd = (slice(0, N - dy), slice(dy, N)) if dy >= 0 else (slice(-dy, N), slice(0, N + dy))
            xs, xd = (slice(0, N - dx), slice(dx, N)) if dx >= 0 else (slice(-dx, N), slice(0, N + dx))
            res[yd, xd] = arr[ys, xs]
            return res

        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            m = shift(solid, dy, dx)
            c = shift(out[..., :3], dy, dx)
            sh += c * m[..., None]
            cnt += m
        edge = (~solid) & (cnt > 0)
        out[edge, :3] = sh[edge] / cnt[edge][..., None] * 0.28
        out[edge, 3] = 1
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


def jade_seal() -> Image.Image:
    """Imperial jade seal: square jade block with gold band, coiled-dragon knob and red silk cord."""
    im = _canvas()
    d = ImageDraw.Draw(im)
    jd, jm, jl, jh = _hex("1d6b48"), _hex("2e9a66"), _hex("63cf98"), _hex("c4f5da")
    gd, gm, gl = _hex("9a6a1c"), _hex("e9b443"), _hex("fff0b0")
    red, redd = _hex("d01c34"), _hex("8e0c1e")
    # block: front face + top face (3/4 view)
    d.polygon(_p([(6, 19), (26, 19), (26, 29), (6, 29)]), fill=jm)
    d.polygon(_p([(6, 19), (10, 15.5), (30, 15.5), (26, 19)]), fill=jl)
    d.polygon(_p([(26, 19), (30, 15.5), (30, 25.5), (26, 29)]), fill=jd)
    d.polygon(_p([(7, 20), (25, 20), (25, 21), (7, 21)]), fill=jh)
    # gold band around the block
    d.polygon(_p([(6, 25), (26, 25), (26, 26.6), (6, 26.6)]), fill=gm)
    d.polygon(_p([(26, 25), (30, 21.5), (30, 23.1), (26, 26.6)]), fill=gd)
    d.line(_p([(6, 25), (26, 25)]), fill=gl, width=S // 2)
    # arched dragon knob standing on the top face (the classic "bridge" knob the cord passes through)
    arch = [(11.5 + 12 * k / 20, 15.5 - math.sin(math.pi * k / 20) * 7.5) for k in range(21)]
    d.line(_p(arch), fill=jd, width=int(4.6 * S), joint="curve")
    d.line(_p(arch), fill=jm, width=int(3.4 * S), joint="curve")
    d.line(_p([(x - 0.3, y - 1.1) for x, y in arch[3:-3]]), fill=jh, width=int(0.9 * S), joint="curve")
    for x0 in (11.0, 22.5):                                            # sturdy legs with gold claws
        d.polygon(_p([(x0, 13), (x0 + 2.6, 13), (x0 + 2.8, 17.2), (x0 - 0.2, 17.2)]), fill=jm)
        d.line(_p([(x0 - 0.2, 17.0), (x0 + 2.8, 17.0)]), fill=gm, width=S)
    for k in range(4):                                                 # dorsal spines in gold
        x = 14.0 + k * 2.4
        y = 15.5 - math.sin(math.pi * (x - 11.5) / 12) * 7.5 - 2.0
        d.polygon(_p([(x - 0.8, y + 0.6), (x + 0.8, y + 0.6), (x + 0.3, y - 1.4)]), fill=gm)
    # head raised at the front (left) with jade snout, gold horns and a glowing eye
    d.polygon(_p([(9.0, 13.5), (7.2, 8.6), (9.6, 5.8), (13.4, 7.6), (13.6, 11.5)]), fill=jm)
    d.polygon(_p([(7.2, 8.6), (4.4, 9.4), (4.6, 11.4), (8.2, 11.2)]), fill=jl)
    d.line(_p([(10.0, 6.0), (11.2, 2.6), (13.2, 1.8)]), fill=gm, width=S)
    d.line(_p([(11.6, 6.6), (13.8, 3.8)]), fill=gm, width=S)
    d.rectangle(_p([(8.6, 7.6), (9.8, 8.7)]), fill=gl)
    d.line(_p([(5.0, 11.0), (2.8, 13.4)]), fill=gl, width=S // 2)    # whisker
    # tail flicking up at the back (right) with a gold tuft
    d.line(_p([(23.4, 12.4), (26.2, 9.0), (26.4, 6.2)]), fill=jm, width=int(2.0 * S), joint="curve")
    d.ellipse(_p([(25.0, 4.2), (28.0, 7.2)]), fill=gm)
    # red silk cord threaded under the arch, ending in a tassel
    d.line(_p([(13.5, 15.0), (21.0, 15.0)]), fill=red, width=int(1.2 * S))
    d.line(_p([(13.5, 15.0), (8.0, 18.0), (5.5, 21.0)]), fill=red, width=int(1.2 * S))
    d.polygon(_p([(4.4, 21), (6.8, 21), (7.6, 27.5), (3.4, 27.5)]), fill=red)
    d.line(_p([(4.6, 22.5), (6.6, 22.5)]), fill=gm, width=S)
    d.line(_p([(4.2, 26.5), (7.0, 26.5)]), fill=redd, width=S // 2)
    return _reduce(im)


def ruyi_scepter() -> Image.Image:
    """Golden ruyi sceptre with a lingzhi-cloud jade head, jade inlays and a red tassel."""
    im = _canvas()
    d = ImageDraw.Draw(im)
    gd, gm, gl = _hex("8f5f16"), _hex("e7b13e"), _hex("fff1b3")
    jd, jm, jl = _hex("1d6b48"), _hex("2fa06b"), _hex("8fe3b6")
    red, redd = _hex("d01c34"), _hex("8e0c1e")
    # gently S-curved handle from lower-left to upper-right
    pts = []
    for k in range(25):
        t = k / 24
        x = 5 + 17 * t + math.sin(t * math.pi * 2) * 1.6
        y = 27 - 17 * t + math.sin(t * math.pi * 2) * 1.0
        pts.append((x, y))
    d.line(_p(pts), fill=gd, width=int(3.4 * S), joint="curve")
    d.line(_p(pts), fill=gm, width=int(2.4 * S), joint="curve")
    d.line(_p([(x - 0.5, y - 0.5) for x, y in pts[2:-3]]), fill=gl, width=int(0.8 * S), joint="curve")
    # lingzhi cloud head: three lobes
    hx, hy = 23.5, 8.5
    for (ox, oy, r) in ((-3.2, 0.8, 3.3), (0.6, -2.6, 3.4), (3.2, 1.4, 3.1)):
        d.ellipse(_p([(hx + ox - r - 0.5, hy + oy - r - 0.5), (hx + ox + r + 0.5, hy + oy + r + 0.5)]), fill=jd)
    for (ox, oy, r) in ((-3.2, 0.8, 3.3), (0.6, -2.6, 3.4), (3.2, 1.4, 3.1)):
        d.ellipse(_p([(hx + ox - r, hy + oy - r), (hx + ox + r, hy + oy + r)]), fill=jm)
    d.ellipse(_p([(hx - 2.4, hy - 1.6), (hx + 2.6, hy + 3.2)]), fill=jd)
    d.ellipse(_p([(hx - 1.4, hy - 0.8), (hx + 1.6, hy + 2.2)]), fill=gm)
    d.arc(_p([(hx - 6, hy - 5.5), (hx + 1.5, hy + 3)]), 200, 300, fill=jl, width=S)
    d.arc(_p([(hx - 2.2, hy - 6.2), (hx + 3.6, hy - 0.5)]), 200, 320, fill=jl, width=S)
    # jade inlays on the handle and the butt
    for (x, y, r) in ((13.4, 18.6, 1.6), (6.0, 25.6, 2.0)):
        d.ellipse(_p([(x - r - 0.4, y - r - 0.4), (x + r + 0.4, y + r + 0.4)]), fill=gd)
        d.ellipse(_p([(x - r, y - r), (x + r, y + r)]), fill=jm)
        d.ellipse(_p([(x - r * 0.5, y - r * 0.6), (x, y - r * 0.1)]), fill=jl)
    # red tassel from the butt
    d.line(_p([(5.2, 27.2), (4.2, 29.0)]), fill=red, width=S)
    d.polygon(_p([(2.6, 28.6), (5.6, 28.6), (6.2, 31.4), (2.0, 31.4)]), fill=red)
    d.line(_p([(2.4, 30.6), (6.0, 30.6)]), fill=redd, width=S // 2)
    return _reduce(im)


def pack_icon(rig, pose=None, size=256) -> Image.Image:
    """Portrait of The Long on an imperial crimson-to-gold backdrop."""
    from mythkit.render import Camera, Instance, render
    cam = Camera(target=(0.25, 1.15, -1.6), yaw=212, pitch=10, distance=4.6, fov=40, width=size * 2,
                 height=size * 2)
    inst = Instance(rig, pose, layers={"body": "lit", "glow": "unlit", "aura": "blend"})
    img = render([inst], {}, cam, bg_top=(120, 14, 26), bg_bottom=(236, 170, 52))
    img = img.resize((size, size), Image.LANCZOS)
    # soft vignette and golden frame
    arr = np.asarray(img, dtype=np.float32) / 255
    y, x = np.mgrid[0:size, 0:size]
    r = np.sqrt(((x + 0.5) / size - 0.5) ** 2 + ((y + 0.5) / size - 0.5) ** 2) / 0.7071
    arr *= (1 - 0.45 * np.clip(r - 0.45, 0, 1) ** 1.5)[..., None]
    out = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB").convert("RGBA")
    d = ImageDraw.Draw(out)
    w = max(2, size // 64)
    d.rectangle([w // 2, w // 2, size - 1 - w // 2, size - 1 - w // 2], outline=(255, 214, 102, 255), width=w)
    d.rectangle([w * 2, w * 2, size - 1 - w * 2, size - 1 - w * 2], outline=(140, 20, 30, 200), width=max(1, w // 2))
    return out


if __name__ == "__main__":
    out = "/tmp/claude-0/s/367061066821/scratchpad/"
    a, b = jade_seal(), ruyi_scepter()
    a.save(out + "icon_seal.png")
    b.save(out + "icon_ruyi.png")
    sheet = Image.new("RGBA", (N * 20 + 30, N * 10 + 20), (60, 60, 70, 255))
    sheet.alpha_composite(a.resize((N * 10, N * 10), Image.NEAREST), (10, 10))
    sheet.alpha_composite(b.resize((N * 10, N * 10), Image.NEAREST), (N * 10 + 20, 10))
    sheet.save(out + "icons_view.png")
