"""Packages both packs into dist/Elemental_Arts_v<version>.mcaddon (a zip with
one folder per pack). Run after `npm run build`."""
import json
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACKS = {
    'Elemental Arts BP': os.path.join(ROOT, 'packs', 'behavior_packs', 'elemental_arts_bp'),
    'Elemental Arts RP': os.path.join(ROOT, 'packs', 'resource_packs', 'elemental_arts_rp'),
}


def main():
    version = json.load(open(os.path.join(PACKS['Elemental Arts BP'], 'manifest.json')))['header']['version']
    out = os.path.join(ROOT, 'dist', f'Elemental_Arts_v{".".join(map(str, version))}.mcaddon')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    count = 0
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for folder, path in PACKS.items():
            for base, dirs, files in os.walk(path):
                dirs.sort()
                for f in sorted(files):
                    full = os.path.join(base, f)
                    arc = os.path.join(folder, os.path.relpath(full, path)).replace(os.sep, '/')
                    info = zipfile.ZipInfo(arc, date_time=(2026, 12, 1, 0, 0, 0))
                    info.compress_type = zipfile.ZIP_DEFLATED
                    info.external_attr = 0o644 << 16
                    with open(full, 'rb') as fh:
                        z.writestr(info, fh.read())
                    count += 1
    print(f'packaged {count} files -> {os.path.relpath(out, ROOT)} ({os.path.getsize(out) / 1024:.0f} KiB)')


if __name__ == '__main__':
    main()
