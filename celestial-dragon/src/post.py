"""Photographic finishing of the rendered EXR frames (numpy) -> 1920x1080 PNG.

exposure -> aerial perspective from the depth pass -> cloud white-out
transitions -> multi-scale bloom + anamorphic streak -> filmic tone curve ->
shot-dependent grade (split toning) -> vignette, chromatic fringe ->
2.35:1 letterbox -> title cards -> film grain.

  python3 post.py --exr ../render/exr --out ../render/frames [--start 0 --end 1440]
"""
import os
import sys
import math
import argparse
import numpy as np
import OpenEXR
import Imath
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy.ndimage import gaussian_filter, zoom, map_coordinates

sys.path.insert(0, os.path.dirname(__file__))
import shots as SH  # noqa
import choreo  # noqa

W, H = 1920, 1080
IMG_H = 816
FPS = 24
FONT_PATHS = ['/usr/share/fonts/truetype/freefont/FreeSerif.ttf', '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf',
              '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf']

# per-shot grade: (shadow tint, highlight tint, saturation, contrast)
GRADES = {
    'storm': ((0.92, 1.0, 1.12), (1.0, 1.0, 1.02), 0.85, 1.08),
    'interior': ((0.9, 1.0, 1.12), (1.06, 1.0, 0.92), 0.95, 1.1),
    'sky': ((0.95, 0.92, 1.12), (1.08, 0.98, 0.86), 1.05, 1.05),
}


def read_exr(path):
    f = OpenEXR.InputFile(path)
    hdr = f.header()
    dw = hdr['dataWindow']
    w = dw.max.x - dw.min.x + 1; h = dw.max.y - dw.min.y + 1
    chans = list(hdr['channels'].keys())
    pt = Imath.PixelType(Imath.PixelType.FLOAT)

    def get(name):
        return np.frombuffer(f.channel(name, pt), np.float32).reshape(h, w)
    cname = [c for c in chans if c.endswith('Combined.R')][0][:-2]
    rgb = np.stack([get(cname + '.R'), get(cname + '.G'), get(cname + '.B')], -1)
    zc = [c for c in chans if c.endswith('Depth.Z')]
    z = get(zc[0]) if zc else np.full((h, w), 1e4, np.float32)
    return rgb, z


def blur(img, sigma):
    """fast large gaussian via downsampling"""
    if sigma < 6:
        return gaussian_filter(img, (sigma, sigma, 0))
    k = int(sigma // 4)
    small = img[::k, ::k]
    sb = gaussian_filter(small, (sigma / k, sigma / k, 0))
    out = zoom(sb, (img.shape[0] / sb.shape[0], img.shape[1] / sb.shape[1], 1), order=1)
    return out[:img.shape[0], :img.shape[1]]


def tonemap(x):
    """filmic curve (Hable-like shoulder, soft toe) with highlight desaturation"""
    A, B, C, D, E, F = 0.22, 0.30, 0.10, 0.20, 0.01, 0.30
    def h(v):
        return ((v * (A * v + C * B) + D * E) / (v * (A * v + B) + D * F)) - E / F
    wp = 11.2
    y = h(x * 2.0) / h(np.array(wp))
    lum = (y * np.array([0.2126, 0.7152, 0.0722])).sum(-1, keepdims=True)
    hl = np.clip((lum - 0.75) / 0.25, 0, 1)
    y = y * (1 - hl * 0.6) + lum * hl * 0.6
    return np.clip(y, 0, 1)


def srgb(x):
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.power(np.clip(x, 0.0031308, None), 1 / 2.4) - 0.055)


def font(size):
    for p in FONT_PATHS:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def draw_title(img, t):
    """img: uint8 PIL RGB 1920x1080"""
    def fade(t, a, b, c, d):
        if t < a or t > d:
            return 0.0
        if t < b:
            return (t - a) / (b - a)
        if t > c:
            return (d - t) / (d - c)
        return 1.0
    layers = []
    o1 = fade(t, 1.0, 2.2, 4.6, 5.8)
    if o1 > 0:
        layers.append(('THE AWAKENING', 64, 0.43, o1, 0.0))
        layers.append(('OF THE CELESTIAL DRAGON', 34, 0.515, fade(t, 1.5, 2.7, 4.6, 5.8), 0.0))
    o2 = fade(t, 57.5, 58.4, 60.5, 61)
    if o2 > 0:
        layers.append(('THE AWAKENING', 72, 0.44, o2, 0.0))
        layers.append(('OF THE CELESTIAL DRAGON', 38, 0.53, fade(t, 57.9, 58.8, 60.5, 61), 0.0))
    if not layers:
        return img
    over = Image.new('RGBA', img.size, (0, 0, 0, 0))
    glow = Image.new('RGBA', img.size, (0, 0, 0, 0))
    shade = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(over); dg = ImageDraw.Draw(glow); ds = ImageDraw.Draw(shade)
    for text, size, yrel, op, _ in layers:
        f = font(size)
        spacing = int(size * 0.32)
        # manual letter spacing
        widths = [d.textlength(ch, font=f) for ch in text]
        total = sum(widths) + spacing * (len(text) - 1)
        x = (W - total) / 2; y = int(H * yrel) - size // 2
        for ch, wch in zip(text, widths):
            d.text((x, y), ch, font=f, fill=(236, 222, 196, int(255 * op)))
            dg.text((x, y), ch, font=f, fill=(255, 190, 120, int(200 * op)))
            ds.text((x, y + 2), ch, font=f, fill=(10, 6, 14, int(150 * op)))
            x += wch + spacing
    glow = glow.filter(ImageFilter.GaussianBlur(9))
    shade = shade.filter(ImageFilter.GaussianBlur(5))
    base = img.convert('RGBA')
    base = Image.alpha_composite(base, shade)
    base = Image.alpha_composite(base, glow)
    base = Image.alpha_composite(base, over)
    return base.convert('RGB')


_CLOUD = None


def cloud_field(h, w, t):
    """wispy cloud density in [0, 1] for the fly-through transitions: a fixed fractal noise texture
    sampled with a zoom that grows with time, so the cloud streams outward past the lens"""
    global _CLOUD
    if _CLOUD is None:
        r = np.random.default_rng(77)
        N = 1024
        acc = np.zeros((N, N), np.float32)
        for sig, amp in ((64, 1.0), (32, 0.6), (16, 0.35), (8, 0.2), (4, 0.1)):
            acc += gaussian_filter(r.normal(0, 1, (N, N)).astype(np.float32), sig, mode='wrap') * (amp * sig)
        _CLOUD = (acc - acc.mean()) / acc.std()
    zoom = math.exp(0.9 * (t - 44.0))
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    span = 900.0 / zoom
    cx = 512 + 40.0 * math.sin(t * 0.7); cy = 512 + 30.0 * math.cos(t * 0.5)
    u = cx + (xx - w / 2) / w * span
    v = cy + (yy - h / 2) / w * span
    n = map_coordinates(_CLOUD, [v.ravel(), u.ravel()], order=1, mode='wrap').reshape(h, w)
    return (0.5 + 0.5 * np.tanh(n * 0.9)).astype(np.float32)


def process(rgb, z, t, shot, rng):
    cfg = shot.cfg
    expo = cfg.get('exposure', 1.0)
    expo = float(expo(t)) if callable(expo) else float(expo)
    img = rgb * expo
    h, w = img.shape[:2]
    # aerial perspective (depth fog), sky pixels get only a horizon wash
    pf = cfg.get('post_fog')
    if pf:
        dens, fcol, skyw = pf
        zz = np.where(z > 3.0e4, 0.0, z)
        T = np.exp(-dens * zz)[..., None]
        fc = np.array(fcol, np.float32) * expo
        if shot.cfg.get('world') == 'storm':
            fc = fc * (1.0 + 5.0 * float(SH.flash_curve(t)[0]))
        img = img * T + fc * (1 - T)
    # white-out into the storm clouds / reveal above them
    wo = cfg.get('whiteout')
    wi = cfg.get('whitein')
    k = 0.0
    if wo and t >= wo[0]:
        k = choreo.smooth((t - wo[0]) / (wo[1] - wo[0]))
    if wi and t < wi[1]:
        k = 1.0 - choreo.smooth((t - wi[0]) / (wi[1] - wi[0]))
    if k > 0:
        n = cloud_field(h, w, t)
        cloud = np.array([0.62, 0.64, 0.7], np.float32) if wo and t >= (wo[0] if wo else 1e9) else np.array([0.9, 0.82, 0.8], np.float32)
        a = np.clip(k * 1.45 - (1 - n[..., None]) * 0.75 * (1 - k), 0, 1)
        img = img * (1 - a) + cloud * a * (0.8 + 0.4 * n[..., None])
    # bloom (multi-scale) + anamorphic horizontal streak
    lum = img.mean(-1, keepdims=True)
    bright = img * np.clip((lum - 0.6) / 1.5, 0, 1)
    s = w / 1920.0
    bloom = blur(img, 4 * s) * 0.05 + blur(img, 18 * s) * 0.05 + blur(img, 60 * s) * 0.06 + blur(bright, 120 * s) * 0.1
    streak = gaussian_filter(bright, (1.2 * s, 140 * s, 0)) * np.array([0.5, 0.65, 1.0], np.float32) * 0.11
    img = img * 0.9 + bloom + streak
    # tone + grade
    g = 'sky' if cfg.get('world') == 'celestial' else ('interior' if cfg.get('interior') else 'storm')
    sh_t, hi_t, sat, con = GRADES[g]
    y = tonemap(np.maximum(img, 0))
    lum = (y * np.array([0.2126, 0.7152, 0.0722])).sum(-1, keepdims=True)
    tint = np.array(sh_t) * (1 - lum) + np.array(hi_t) * lum
    y = y * tint
    y = lum + (y - lum) * sat
    y = np.clip(0.5 + (y - 0.5) * con, 0, 1)
    # vignette
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r2 = ((xx / w - 0.5) * 1.6) ** 2 + ((yy / h - 0.5) * 1.1) ** 2
    y = y * (1 - 0.32 * np.clip(r2, 0, 1.5) ** 1.3)[..., None]
    out = srgb(np.clip(y, 0, 1))
    return out


def finish(out, t, rng):
    """letterbox + resize to 1920x816 + titles + grain -> uint8 1920x1080"""
    im = Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))
    if im.size != (W, IMG_H):
        im = im.resize((W, IMG_H), Image.LANCZOS)
        im = im.filter(ImageFilter.UnsharpMask(radius=1.6, percent=55, threshold=2))
    frame = Image.new('RGB', (W, H), (0, 0, 0))
    frame.paste(im, (0, (H - IMG_H) // 2))
    frame = draw_title(frame, t)
    a = np.asarray(frame).astype(np.float32)
    grain = gaussian_filter(rng.normal(0, 1, (H, W)).astype(np.float32), 0.7) * 5.5
    mask = np.zeros((H, W, 1), np.float32); mask[(H - IMG_H) // 2:(H + IMG_H) // 2] = 1
    lumw = 1.0 - np.abs(a.mean(-1, keepdims=True) / 255.0 - 0.4)
    a = a + grain[..., None] * lumw * mask
    # final fade from black at the start and to black at the end
    fade = min(1.0, t / 0.9) * min(1.0, max(0.0, (60.0 - t) / 0.8))
    a = a * fade
    return np.clip(a, 0, 255).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--exr', default=os.path.join(os.path.dirname(__file__), '..', 'render', 'exr'))
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'render', 'frames'))
    ap.add_argument('--start', type=int, default=0)
    ap.add_argument('--end', type=int, default=choreo.NFRAMES)
    ap.add_argument('--frames', type=str, default='')
    ap.add_argument('--skip-existing', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    shots = SH.build_shots(None)
    frames = [int(x) for x in a.frames.split(',')] if a.frames else range(a.start, a.end)
    for f in frames:
        src = os.path.join(a.exr, 'f%04d.exr' % f)
        dst = os.path.join(a.out, 'f%04d.png' % f)
        if not os.path.exists(src) or (a.skip_existing and os.path.exists(dst)):
            continue
        t = f / FPS
        rgb, z = read_exr(src)
        zp = os.path.join(a.exr, 'z%04d.exr' % f)
        if os.path.exists(zp):
            z = read_exr(zp)[0][..., 0]
        s = SH.shot_at(shots, t)
        rng = np.random.default_rng(f)
        out = process(rgb, z, t, s, rng)
        Image.fromarray(finish(out, t, rng)).save(dst)
        print('post', f, s.name, flush=True)


if __name__ == '__main__':
    main()
