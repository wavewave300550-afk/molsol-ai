# The Awakening of the Celestial Dragon

A 60-second animated short, generated entirely from code: every model, texture,
environment, animation, simulation, effect, note of music and sound effect.
No external assets, no scanned or downloaded textures, no AI image/video/audio
generation.

**Film:** `output/awakening_of_the_celestial_dragon.mp4`, H.264 High, 1920×1080,
24 fps, 1440 frames, 2.39:1 letterboxed, AAC 320 kb/s 48 kHz stereo.

| time | shot | |
|---|---|---|
| 0–7 s | A storm vista | an aerial push through rain over a mountain valley; lightning reveals the cathedral on its mesa; title |
| 7–11 s | B approach | past the buttresses toward the broken roof |
| 11–15 s | C descent | down through the roof hole, light shafts, heartbeats; the petrified dragon in the nave |
| 15–19.5 s | D the eye | extreme close-up: the stone crust cracks and the eye opens |
| 19.5–24 s | E cracking | energy surges along the body, stone shell sheds, head lifts |
| 24–30 s | F rising | low angle: the dragon rises on planted legs and looks up |
| 30–35 s | G wings | wings unfurl, piers and vaults are smashed, the roar |
| 35–38 s | H exterior | a wing bursts through the wall, debris, lightning |
| 38–41 s | I1 launch | crouch and launch through the roof |
| 41–45 s | I2 ascent | climbing through the storm beside a lightning strike, into the clouds |
| 45–52 s | J above the clouds | break-through into a celestial twilight above a sea of clouds |
| 52–57 s | K eclipse | flying toward the eclipse; diamond-ring flare |
| 57–60 s | L end | end title over the corona |

## Pipeline

```
run_all.sh                          # whole film from scratch
```

| stage | file | what it does |
|---|---|---|
| sculpt | `src/sdf.py`, `src/dragon_model.py` | vectorised signed-distance sculpt of the dragon (hundreds of smooth-blended primitives: skull, jaw, brow ridges, neck, ribcage, limbs, digits), marching cubes into a body and a separately sculpted, finer head (1.66 M triangles, decimated to 0.64 M in the rig); horns, dorsal blades, claws, teeth, eyelids and eyes as hard parts; wings as bone tubes with Coons-patch membranes; 92-bone skeleton |
| rig | `src/build_dragon.py`, `src/anim_rig.py` | decimation, region-aware skin weights, Blender armature, attributes for shading (rest position, along-body coordinate, belly, membrane UV) |
| shading | `src/materials_dragon.py` | Voronoi scale tiling whose density follows the body, belly plates, a stone crust that sheds by a noise-ordered front, cracks of light, energy veins that travel with a wave front, emissive slit-pupil eyes, violet translucent membranes with pulsing veins |
| architecture | `src/cathedral.py`, `src/build_cathedral.py` | gothic cathedral from architectural parameters: ashlar courses, compound piers, pointed arcades, ribbed vaults, clerestory, tracery and stained glass, flying buttresses, twin-tower west front with rose window and spires, ruined crossing; 2106 breakable pieces |
| environment | `src/noise.py`, `src/terrain.py`, `src/environment.py` | Perlin/ridged-fBm mesa and mountain range, storm ceiling, cloud sea and cumulus towers; fractal branching lightning; rain via geometry nodes; storm and celestial worlds (eclipse corona with streamers, chromosphere, prominences, diamond ring, stars, nebula band); stylised light shafts |
| performance | `src/dragon_pose.py`, `src/choreo.py` | numpy pose solver (neck/tail curves, head aim, foot IK, wing-bone aims); key poses blended with eased timing, asymmetric wing tracks with delayed right wing, wing-beat cycles with downstroke/recover, breathing, heartbeats, tail follow-through, eyelid flutter and blinks, jaw tremble during the roar, foot plants with lift arcs |
| cameras | `src/shots.py` | 13 shots with spline camera paths, handheld noise, impact shakes, lens animation, DOF on the eye; lightning strike schedule shared with lights, materials and the soundtrack |
| destruction | `src/debris_sim.py`, `src/crust.py` | custom rigid-body simulation (numpy): pieces are released by wing-membrane and bone proximity using the wing's velocity, then by support cascade; collisions with the dragon (capsules), floor and aisle roofs, sleeping. The stone crust breaks off the deforming body in chunks. Both are baked to point caches |
| assembly | `src/build_film.py` | combines everything, bakes the performance to bone keys (with sub-frame keys at cuts), keys the camera, lights and 21 animated scene parameters that drive the materials |
| render | `src/render.py`, `src/render_farm.py` | Blender Eevee, per-frame shot configuration (sets, world, rain, shadows, bolts, moon direction), a beauty pass and a depth pass; the farm runs workers that share the frame range through claim files and are recycled every 50 frames |
| post | `src/post.py` | exposure, depth-based aerial perspective, cloud white-out transitions, multi-scale bloom and anamorphic streak, filmic tone curve, split-tone grade, vignette, letterbox, titles, film grain, fades |
| sound | `audio/` | see `audio/README.md`: procedural score, storm ambience, thunder synced to each bolt, heartbeats, stone cracks, debris, wings, the roar; mixed to −15 LUFS with all sync points read from `timeline.json` |
| encode | `src/encode.py` | ffmpeg mux |
| checks | `src/exposure_stats.py`, `src/verify.py` | luminance statistics per shot (exposure calibration); final check of streams, black frames, loudness, picture/sound sync of every lightning strike, contact sheet |

Development viewers: `src/lookdev.py`, `src/preview_*.py`, `src/pose_test.py`.

## Requirements

Python 3.11 with `bpy` 5.x (Blender as a Python module), numpy, scipy,
scikit-image, OpenEXR, Pillow; ffmpeg. On a headless Linux machine Eevee runs on
Mesa (EGL, llvmpipe).

## Render settings and honest limitations

This film was rendered on a 4-core CPU-only container with no GPU; Eevee ran
on Mesa's software rasteriser. Everything below follows from that.

* **Resolution.** Frames were rendered at **1280×544** (2.39:1) with 2
  anti-aliasing samples, upscaled to 1920×816 (Lanczos + unsharp mask) in
  post and letterboxed into a 1920×1080 frame. The MP4 is 1920×1080, but the
  native detail is that of a 1280-wide render.
* **No motion blur.** In this Blender build, Eevee's motion blur (and the
  vector pass) crashes on deforming meshes (the dragon) and on geometry-node
  instancing (the rain).
* **No true volumetrics.** Eevee's volumes at feasible sample counts render
  as a visible grid of dots on llvmpipe. Light shafts are stylised additive
  geometry, fog and aerial perspective are applied in post from a depth pass,
  and the clouds are displaced meshes with translucent shading.
* **Depth pass.** Render passes (Z, mist, position) are not written in this
  build, so depth is a second, cheap render with a material override.
* **Two render workers.** A render process needs about 4 GB; the container's
  16 GB limit allowed two at a time (a third triggered the OOM killer), and
  long-running Blender processes occasionally crashed, so `render_farm.py`
  recycles workers every 50 frames and re-queues frames whose worker died.
  Frame times (beauty + depth) were roughly 10–15 s for the sky shots and
  the eye close-up, 35–40 s for the interior and exterior cathedral shots and
  about 55 s for the launch through the roof.

## What still falls short

Things I know are weaker than the rest, so they are not mistaken for intent:

* **Fast motion strobes.** Without motion blur, wing beats and the tail's
  sweep as the dragon rises (24.6–26 s) step visibly from frame to frame.
* **Masonry reads blocky up close.** The ashlar courses are individual
  blocks with random relief; at the low angles of the wing and burst shots
  they look like a coarse brick pattern rather than dressed stone.
* **Debris shapes are simple.** The simulated pieces are the cathedral's own
  blocks, ribs and slabs, but in the roof collapse many read as plain boxes.
* **Exterior burst (35–38 s).** The wing tearing out between the
  buttresses is legible but small and dark; it is the least clear story beat.
* **Spline-IK tail.** One pose transition crammed a 40 m sweep of the tail tip
  into a few frames; it is retimed (`choreo.TAIL_RETIME`) rather than fixed in
  the solver.

## Review passes

Every shot was reviewed from contact sheets of the graded frames before the
final encode, and these were corrected and re-rendered:

* a spline-IK fold-back that flipped the head (21.5 s) and tail (25.2 s);
* the stone crust re-simulated to match, so no chunk teleports;
* exposure that tracks the energy surge (E) and the roar's mouth light (G);
* the exterior burst (H) reframed so the wing is seen face-on, with the
  lightning moved behind it and the camera-rain toned down in the flash;
* the launch (I1) camera moved off a fallen rib that filled half the frame;
* the ascent (I2) reframed from a featureless cloud base to a flank tracking
  shot over the mountain range;
* the fly-through whiteout (44–46 s) given a fractal cloud texture instead
  of a flat fade;
* the sea of clouds lowered 80 m, because the camera in the first shot above
  the clouds (J) skimmed under its tops and saw a flat orange void.

## Verification

`python3 src/verify.py` decodes the finished MP4 and checks it. Its output for
the delivered file:

```
video     h264 High 1920x1080 24/1 fps, 1440 frames, 60.000 s, yuv420p
audio     aac 48000 Hz 2 ch, 60.000 s, 323665 b/s
black frames inside the film (excluding fades): none
loudness  I: -15.1 LUFS | LRA: 6.8 LU | Peak: -1.2 dBFS
audio     silent stretches > 0.5 s inside 0.5..59.5 s: none
sync      strike  | picture flash (frame, +luma) | thunder onset (scheduled -> found)
           1.60 s | frame   38 (sched   38), +112.8 ok | 3.00 -> 3.43 s ok
           4.20 s | frame  100 (sched  101), + 85.4 ok | 4.90 -> 5.15 s ok
           8.40 s | frame  201 (sched  202), +115.0 ok | 8.50 -> 8.75 s ok
          36.50 s | frame  875 (sched  876), + 33.5 ok | 36.60 -> 36.60 s ok
          42.60 s | frame 1022 (sched 1022), +145.9 ok | 42.70 -> 42.95 s ok
RESULT    PASS
```

Picture sync is measured at the flash onset (the first frame that reaches half
of the flash peak), because the bolts re-strike. Thunder is measured at the
steepest rise of the loudness envelope. The first strike is distant thunder,
which by design rolls in with a slow 0.55 s swell and no crack, so it is
allowed a later onset than the close strikes. The script also writes
`output/verify_sheet.jpg`, a contact sheet of 24 frames across the film.
