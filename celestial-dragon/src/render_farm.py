"""Keep N render.py workers busy until every frame of the film exists.

Workers share the frame range through claim files (see render.py --claim).
Blender processes are recycled every --batch frames, restarted if they crash
(the software-GL build occasionally segfaults on long runs), and claims left
behind by dead workers are released so those frames get rendered again.

  python3 render_farm.py [--workers 2] [--batch 50] [-- extra render.py args]
"""
import os
import sys
import glob
import time
import argparse
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..'))


def alive(pid):
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    try:
        with open('/proc/%d/stat' % pid) as f:
            return f.read().split()[2] != 'Z'
    except OSError:
        return False


def main():
    argv = sys.argv[1:]
    extra = []
    if '--' in argv:
        extra = argv[argv.index('--') + 1:]
        argv = argv[:argv.index('--')]
    ap = argparse.ArgumentParser()
    ap.add_argument('--workers', type=int, default=2)
    ap.add_argument('--batch', type=int, default=50)
    ap.add_argument('--frames', type=int, default=1440)
    ap.add_argument('--out', default=os.path.join(ROOT, 'render', 'exr'))
    a = ap.parse_args(argv)
    os.makedirs(a.out, exist_ok=True)
    logs = os.path.join(ROOT, 'render', 'logs')
    os.makedirs(logs, exist_ok=True)
    base = [sys.executable, os.path.join(HERE, 'render.py'), '--', '--out', a.out, '--skip-existing', '--claim',
            '--max-frames', str(a.batch)] + (extra or ['--scale', '0.6667', '--samples', '2'])
    slots = [None] * a.workers
    runs = 0

    def missing():
        return [f for f in range(a.frames) if not os.path.exists(os.path.join(a.out, 'f%04d.exr' % f))]

    def release_dead_claims():
        live = {p.pid for p in slots if p is not None and p.poll() is None}
        for c in glob.glob(os.path.join(a.out, '*.claim')):
            try:
                txt = open(c).read().strip()
            except OSError:
                continue
            if not txt:
                if time.time() - os.path.getmtime(c) > 30:     # claimed by nobody we know
                    os.remove(c)
                continue
            pid = int(txt)
            if pid not in live and not alive(pid):
                os.remove(c)
                print('released', os.path.basename(c), 'of dead worker', pid, flush=True)

    release_dead_claims()
    while True:
        todo = missing()
        if not todo:
            break
        for i, p in enumerate(slots):
            if p is not None and p.poll() is not None:
                print('worker %d (pid %d) exited with %s' % (i, p.pid, p.returncode), flush=True)
                slots[i] = None
                release_dead_claims()
            if slots[i] is None and len(missing()) > sum(q is not None for q in slots):
                runs += 1
                log = open(os.path.join(logs, 'farm_%02d_%03d.txt' % (i, runs)), 'w')
                slots[i] = subprocess.Popen(base, stdout=log, stderr=subprocess.STDOUT, cwd=HERE)
                print('worker %d started pid %d (%d frames left)' % (i, slots[i].pid, len(todo)), flush=True)
                time.sleep(20)          # stagger start-up (shader compilation is memory hungry)
        time.sleep(10)
    for p in slots:
        if p is not None:
            p.wait()
    print('all %d frames rendered' % a.frames, flush=True)


if __name__ == '__main__':
    main()
