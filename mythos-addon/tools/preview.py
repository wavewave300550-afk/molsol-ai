"""Render preview contact sheets of rigs (rest pose or evaluated animations)."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mythkit.render import Camera, Instance, render, contact_sheet   # noqa: E402

LAYERS = {"body": "lit", "glow": "unlit", "aura": "blend"}


def views(rig, pose=None, target=(0, 0.8, 3.0), dist=16, size=(480, 360), angles=None, fov=40, layers=None,
          labels=None, position=(0, 0, 0), yaw=0.0, scale=1.0):
    angles = angles or [(150, 20), (210, 25), (270, 10), (180, 85), (90, 15), (0, 15)]
    ims = []
    for (cy, cp) in angles:
        cam = Camera(target=target, yaw=cy, pitch=cp, distance=dist, fov=fov, width=size[0], height=size[1])
        inst = Instance(rig, pose, position=position, yaw=yaw, scale=scale, layers=layers or LAYERS)
        ims.append(render([inst], {}, cam))
    return ims


def sheet(ims, cols=3, labels=None, out=None):
    sh = contact_sheet(ims, cols, labels)
    if out:
        sh.save(out)
    return sh
