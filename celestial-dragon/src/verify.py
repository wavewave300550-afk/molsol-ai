"""Check the finished film: container/streams, picture, sound, and sync.

  python3 verify.py [path/to/film.mp4]

* stream report (ffprobe): codecs, size, frame rate, frame count, durations
* per-frame mean luma of the decoded video (black frames, flashes)
* audio loudness (EBU R128 via ffmpeg) and true peak
* sync: every lightning strike in shots.STRIKES must show up as a luma
  spike in the picture at the scheduled frame, and its thunder
  (timeline.json) as an audio onset at the scheduled time
* contact sheet of 24 frames -> output/verify_sheet.jpg
"""
import os
import sys
import json
import subprocess
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
import shots as SH  # noqa

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
MP4 = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'output', 'awakening_of_the_celestial_dragon.mp4')


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True)


def main():
    ok = True
    info = json.loads(run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-count_frames', '-of', 'json', MP4]).stdout)
    v = [s for s in info['streams'] if s['codec_type'] == 'video'][0]
    a = [s for s in info['streams'] if s['codec_type'] == 'audio']
    print('file      %s  %.1f MB' % (os.path.basename(MP4), int(info['format']['size']) / 1e6))
    print('container duration %.3f s' % float(info['format']['duration']))
    print('video     %s %s %dx%d %s fps, %s frames, %.3f s, %s' % (v['codec_name'], v.get('profile'), v['width'], v['height'],
          v['r_frame_rate'], v['nb_read_frames'], float(v['duration']), v['pix_fmt']))
    if a:
        a = a[0]
        print('audio     %s %s Hz %d ch, %.3f s, %s b/s' % (a['codec_name'], a['sample_rate'], a['channels'], float(a['duration']), a.get('bit_rate')))
    else:
        print('audio     MISSING'); ok = False
    ok &= v['width'] == 1920 and v['height'] == 1080 and v['r_frame_rate'] == '24/1' and int(v['nb_read_frames']) == 1440

    # ---------------------------------------------------------------- picture
    W, H = 192, 108
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', MP4, '-vf', 'scale=%d:%d' % (W, H), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                         capture_output=True).stdout
    fr = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)
    luma = fr[:, 14:94].astype(np.float32).mean(axis=(1, 2, 3))   # inside the letterbox
    n = len(luma)
    print('decoded   %d frames; mean luma %.1f; min %.1f (frame %d), max %.1f (frame %d)' % (n, luma.mean(), luma.min(), luma.argmin(), luma.max(), luma.argmax()))
    black = [i for i in range(24, n - 24) if luma[i] < 2.0]
    print('black frames inside the film (excluding fades):', black[:20] if black else 'none')
    ok &= not black
    d = np.abs(np.diff(luma))
    cuts = [i + 1 for i in np.argsort(d)[-14:]]
    print('largest frame-to-frame luma changes at frames:', sorted(int(c) for c in cuts))

    # ---------------------------------------------------------------- sound
    r = run(['ffmpeg', '-v', 'info', '-nostats', '-i', MP4, '-af', 'ebur128=peak=true', '-f', 'null', '-'])
    tail = r.stderr[r.stderr.rfind('Summary:'):]
    def grab(key):
        for line in tail.splitlines():
            if line.strip().startswith(key):
                return line.strip()
        return key + ' ?'
    print('loudness  %s | %s | %s' % (grab('I:'), grab('LRA:'), grab('Peak:')))
    pcm = subprocess.run(['ffmpeg', '-v', 'error', '-i', MP4, '-ac', '1', '-ar', '8000', '-f', 'f32le', '-'], capture_output=True).stdout
    s = np.frombuffer(pcm, np.float32)
    hop = 80  # 10 ms
    env = np.sqrt(np.convolve(s[:len(s) // hop * hop] ** 2, np.ones(hop) / hop, 'same')[::hop] + 1e-12)
    env_db = 20 * np.log10(env)
    print('audio     %.2f s decoded, RMS %.1f dBFS, silent stretches > 0.5 s inside 0.5..59.5 s: %s' % (
        len(s) / 8000, 20 * np.log10(np.sqrt(np.mean(s ** 2)) + 1e-12),
        'none' if not any((env_db[i:i + 50] < -60).all() for i in range(50, len(env_db) - 100, 25)) else 'FOUND'))

    # ---------------------------------------------------------------- sync
    tl = json.load(open(os.path.join(ROOT, 'timeline.json')))
    thunder = {round(c['t'], 2): c.get('thunder_at', c['t']) for c in tl['cues'] if c['type'] == 'lightning'}
    # distant thunder has no crack and a 0.55 s attack (audio/sfx.py THUNDER['distant']): its steepest
    # rise comes up to ~0.7 s after the cue, so it gets a later window
    late = {round(c['t'], 2): (0.75 if 'distant' in c.get('thunder', '') else 0.35)
            for c in tl['cues'] if c['type'] == 'lightning'}
    print('sync      strike  | picture flash (frame, +luma) | thunder onset (scheduled -> found)')
    for ts, k, top, gnd, strength in SH.STRIKES:
        f0 = int(round(ts * 24))
        # picture: onset of the flash = first frame that rises above half of the peak (a strike has
        # a main stroke and re-strikes, so the brightest frame is often a re-strike ~0.2 s later)
        win = luma[max(0, f0 - 6):f0 + 7]
        base = np.median(luma[max(0, f0 - 30):max(1, f0 - 8)])
        pk = win.max()
        fpk = max(0, f0 - 6) + int(np.argmax(win - base > 0.5 * (pk - base)))
        th = thunder.get(round(ts, 2), ts)
        i0 = int(th * 100)
        seg = env_db[max(0, i0 - 30):i0 + 60]
        rise = np.diff(seg)
        on = (max(0, i0 - 30) + int(np.argmax(rise))) / 100.0
        good_pic = abs(fpk - f0) <= 3 and luma[fpk] - base > 3
        good_snd = -0.35 < on - th < late.get(round(ts, 2), 0.35)
        ok &= good_pic and good_snd
        print('          %5.2f s | frame %4d (sched %4d), +%5.1f %s | %.2f -> %.2f s %s' % (
            ts, fpk, f0, luma[fpk] - base, 'ok' if good_pic else '??', th, on, 'ok' if good_snd else '??'))

    # ---------------------------------------------------------------- contact sheet
    idx = np.linspace(12, n - 13, 24).astype(int)
    tw, th_ = 384, 216
    big = subprocess.run(['ffmpeg', '-v', 'error', '-i', MP4, '-vf', 'scale=%d:%d' % (tw, th_), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                         capture_output=True).stdout
    frs = np.frombuffer(big, np.uint8).reshape(-1, th_, tw, 3)
    sheet = Image.new('RGB', (tw * 4, (th_ + 14) * 6), (16, 16, 16))
    dr = ImageDraw.Draw(sheet)
    for j, i in enumerate(idx):
        x, y = (j % 4) * tw, (j // 4) * (th_ + 14)
        sheet.paste(Image.fromarray(frs[i]), (x, y + 14))
        dr.text((x + 4, y + 1), 'frame %d  %.2f s' % (i, i / 24), fill=(220, 220, 220))
    out = os.path.join(ROOT, 'output', 'verify_sheet.jpg')
    sheet.save(out, quality=86)
    print('sheet    ', out)
    print('RESULT   ', 'PASS' if ok else 'CHECK ABOVE')


if __name__ == '__main__':
    main()
