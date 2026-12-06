#!/usr/bin/env bash
# Full pipeline: every model, texture, animation, effect and sound is generated here.
# Requires: python3 with bpy (Blender 5.x as a module), numpy, scipy, scikit-image,
# OpenEXR, Pillow; ffmpeg; Mesa EGL for headless Eevee.
set -euo pipefail
cd "$(dirname "$0")/src"

# --- models -------------------------------------------------------------
python3 dragon_model.py          # SDF sculpt + skeleton + wings + hard parts   -> assets/dragon_raw.npz, dragon_parts.pkl
python3 build_dragon.py          # decimate, skin, rig, materials               -> assets/dragon.blend
python3 cathedral.py             # procedural gothic cathedral + breakable parts -> assets/cathedral.pkl
python3 build_cathedral.py       # objects + stone/glass/slate/timber shaders    -> assets/cathedral.blend
python3 terrain.py               # mountains, storm ceiling, sea of clouds       -> assets/terrain.npz

# --- animation, simulation, assembly -----------------------------------
python3 build_film.py            # dragon performance, cameras, lights, props    -> assets/film.blend, performance.pkl
python3 debris_sim.py            # rigid-body destruction of the nave            -> assets/debris.pc2
python3 crust.py                 # stone crust breaking off the dragon           -> assets/crust.pc2
python3 build_film.py            # re-assemble with both point caches attached

# --- picture -------------------------------------------------------------
# two Eevee workers sharing one frame queue, recycled every 50 frames and restarted
# on crashes (resumable: finished frames are skipped)
python3 render_farm.py --workers 2 --batch 50 -- --scale 0.6667 --samples 2
python3 post.py                  # grade, bloom, aerial fog, titles, grain       -> render/frames/*.png

# --- sound ----------------------------------------------------------------
(cd ../audio && python3 make_soundtrack.py)                                     # -> output/soundtrack.wav

python3 encode.py                # -> output/awakening_of_the_celestial_dragon.mp4
python3 verify.py                # streams, loudness, lightning flash/thunder sync, contact sheet
