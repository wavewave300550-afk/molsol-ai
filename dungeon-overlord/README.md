# Dungeon Overlord

Isometric 3D dark-fantasy dungeon management + defense game, designed for iPhone in landscape
(also plays on desktop with mouse). Thai UI. Single-player, endless waves, real-time auto combat.

## Run

```bash
npm install
npm run dev        # http://localhost:5173 (use --host to open it on a phone on the same network)
npm run build      # dist/index.html — one self-contained file (no external assets)
npm run balance    # headless balance bot: plays 40 waves greedily and prints a table
```

## Controls

- 1 finger drag: pan · pinch: zoom · 2-finger twist or rotate buttons: rotate (snaps to 45°)
- Tap: select / place. Rooms, doors and traps show a preview first; tap again or press confirm.
- Dig tool has a brush mode: 1 finger paints digging, 2 fingers move the camera.
- Mouse: left drag pan, right drag rotate, wheel zoom.

## Code map

- `src/game` – data (18 monsters, 8 classes + 8 heroes, 8 traps, 12 rooms, 6 core levels, 30 research nodes), rules, economy, waves, raid results.
- `src/combat` – deterministic real-time simulation (30 Hz), skills, statuses, combos, AI and path-finding. Runs headless.
- `src/render` – Three.js engine (iso camera, bloom, pooled lights), dungeon geometry with baked torch light, procedural models (`models/`), VFX, overlay (HP bars, damage numbers), portraits.
- `src/app` – app controller (modes, tools, selection, saves incl. optional claude.ai cloud saves), combat presenter.
- `src/ui` – DOM UI: menu, HUD, all panels, results, settings.
- `src/audio` – procedural Web Audio music, ambience and sound effects (no audio files).
- `preview/` – dev pages for models, props, audio and the renderer without UI.
