# Sigilfall: Otherworld Saga

A 3D, turn-based isekai fantasy RPG built for landscape mobile browsers (iPhone first). It is single-player PvE with hand-built miniature heroes, cinematic ultimates and a five-chapter story.

> *Tokyo, 11:47 PM. Rain hammers the crosswalk.* Kaito Amane steps off the curb and wakes up at the Astral Altar of Elyndor, a world whose sky is cracking. Every hero the Altar answers is an SSR. Your account level is their level. Close the Rift.

## Play

```bash
npm install
npm run dev        # http://localhost:5173 (open on a phone over LAN, landscape)
npm run build      # typecheck + production build + single-file dist/index.html
```

Dev URL shortcuts: `?skiptitle` goes straight to the menus, and `?battle=1-1` (or `?battle=t5` for Tower floor 5) jumps straight into a battle.

### Controls

| Action | How |
| --- | --- |
| Normal attack | On your hero's turn (gold ring), **tap an enemy** |
| Ultimate | **Tap a hero portrait** when it glows **ULT**. It can be tapped at any moment and cuts in ahead of the turn order. |
| Passive | Triggers automatically |
| Auto / speed | **AUTO** and **×1/×2** buttons, available from the start and remembered |
| Pause / retreat | ❚❚ at the top left |

## Interface (v1.1)

The UI is a light anime-fantasy skin over the 3D world: ivory panels with gold filigree, Cinzel display type, Nunito body type and numerals, race-coloured icons, and soft animated feedback. The anime-style UI sounds are kept quiet.

- **Built for iPhone landscape**, from the 568×320 iPhone SE to the 932×430 Pro Max.
  - The layout respects notches and home-indicator safe areas, and type scales with screen height.
  - Every screen keeps its main action pinned in a panel footer that never scrolls away: **Battle**, **Challenge**, **Summon**, **Use** and **Awaken**.
  - Long lists scroll inside their panel, and the bottom navigation never covers content.
- **Navigation:** five sections (Summon · Characters · **Adventure** · Tower · Inventory). Adventure is the raised centre tab.
  - Screens cross-fade, and the top bar shows account level, EXP and currencies.
  - Settings opens as a tabbed dialog: Audio, Battle, Save Data and About.
- **Characters:** a compact roster on the left and tabbed details (Stats, Skills, Awaken, Profile) on the right. The selected 3D hero stands in the open centre stage, and you can drag to rotate them.
- **Battle HUD:**
  - portrait cards with HP and energy bars and an animated **ULT** state;
  - a **NEXT** turn-order rail and wave pips;
  - a pinned boss bar, status chips with turn counts, and damage numbers that mark race-advantage hits;
  - cut-ins and banners that follow ×2 speed and freeze while paused.

## Game systems

- **Combat:** two teams of five, with 2 in front and 3 in back. Heroes stand on the left and enemies on the right, seen through an angled 3D camera. Turn order uses an action-value timeline driven by **SPD**, and the rail at the top shows who acts next.
  - Each character has exactly **Normal, Passive and Ultimate** abilities.
  - Energy comes from attacking, being hit and scoring kills. At 100 energy the ultimate is ready.
- **Race wheel:** Human › Dragon › Beast › Ghost › Human.
  - **Light** and **Dark** beat all four primaries.
  - **Dimension** beats Light and Dark.
  - The four primaries beat Dimension.
  - An advantage deals **×1.25** damage; everything else is ×1.00. Damage is never reduced.
- **Progression:** every hero is **SSR**, and hero level always equals **account level** (max 60), including heroes summoned later.
  - Account EXP comes from battles and Tomes of Insight.
  - Duplicate summons give **shards**, which **awaken** a hero up to ★5 for +10% stats per star. This is the hook for future upgrade systems.
- **Summon (Astral Convergence):** ×1 costs 100 Starstones and ×10 costs 1000; Summon Scrolls are spent first.
  - Rates: SSR hero 8%; Prism Shard ×5 7%; Grand Tome 10%; Tome ×2 25%; Gold ×3000 30%; Starstone ×30 20%.
  - A hero is guaranteed within 40 pulls, and every ×10 contains at least one hero.
- **Adventure:** 5 chapters × 6 stages with VN-style story scenes, recommended levels, boss stages and first-clear rewards, including new heroes.
  - If you already own a first-clear hero (for example, from a summon), it is converted into awakening shards.
  - Replays give reduced rewards. No energy or stamina gate is used.
- **Tower (Spire of Ascension):** 100 escalating floors that unlock after Adventure 1-3, with a warden boss (+1 level) every 10th floor.
  - Floors are climbed in order. Cleared floors can be inspected, and each floor's rewards are paid once.
- **Inventory:** currencies, tomes (usable) and prisms (awakening material).
- **Save:** autosaves to `localStorage`, with a backup slot and an in-memory fallback in sandboxed frames.
  - Settings can export and import a save code and reset progress.

## Architecture

```
src/
  core/       rng (seeded), tween/clock (time-scaled), emitter
  data/       races, heroes (14), enemies (22), campaign (30 stages + story), tower, items, balance
  battle/     pure deterministic engine (no DOM / three.js) + passives — unit-tested and simulatable
  game/       Game save/progression API, summon rolls
  render/     Stage (one WebGLRenderer, adaptive DPR), environments, procedural miniature
              models + animator, particle VFX library, portrait renderer (faces/busts from 3D)
  scenes/     MenuView (3D backdrop for every menu), battle/ (view, unit views, choreography,
              HUD, controller that turns engine events into animation)
  audio/      procedural Web Audio: synthesized SFX and BGM tracks (no audio files)
  ui/         App shell + screens (title, adventure, formation, results, summon, characters,
              inventory, tower, settings, dialogue)
```

- **Engine and presentation:** the engine emits typed `BattleEvent`s. The controller plays them back through `choreo.ts`, where each ability's `vfx` key maps to a melee, ranged or ultimate routine, so new heroes need data plus at most one choreography entry.
- **Character art is procedural:** `render/models` assembles each miniature from primitives on a bone rig, with painted toon materials and rim lighting. The temporary placeholder heroes can be swapped for reference-based models by replacing a builder in `render/models/` without touching gameplay.
- **Mobile performance:** one renderer, adaptive pixel ratio, pooled additive particles, model geometry merged per bone and material, and portraits rendered once and cached as data URLs.

## Tests

```bash
npm test           # vitest: engine, race matrix, progression, summon, save/load
npm run sim        # Monte-Carlo balance report for every stage and tower floor
npm run e2e        # Playwright playtest of the whole game (see scripts/e2e.mjs)
npm run e2e -- --dist --shots shots/   # same, against the single-file build, with screenshots
npm run audio-check  # renders every synthesized SFX/music track and tests unlock/suspend behaviour
npm run layout       # iPhone landscape layout audit (see below)
```

`npm run layout` (`scripts/layout.mjs`) opens every screen and dialog at five iPhone landscape sizes:

| Model | Viewport | Safe areas |
| --- | --- | --- |
| SE | 568×320 | none |
| 8 | 667×375 | none |
| 13 mini | 812×375 | notch |
| 14 | 844×390 | notch |
| 15 Pro Max | 932×430 | notch |

It checks every important control, including each Battle button:

- it lies inside the safe area;
- it is at least 32 px in each direction;
- it is not covered by another element, which the script tests with `elementFromPoint`;
- its label is not clipped.

The script also flags panels that collide with the top bar, the bottom navigation or each other, and dialogs that don't fit. Options:

- `--only 568x320` audits a single viewport;
- `--shots dir/` saves a screenshot per screen;
- `--url http://…` audits an already running server.

The E2E run covers the following, and fails on any runtime error:

- title
- adventure and story
- formation
- battle: tap attack, pause, ultimate cut-in, auto and ×2
- results with level-up and the new hero
- summon ×1 and ×10
- awakening
- tomes
- a Tower battle
- settings: export, reset and import
- reload persistence

`dev/lineup.html` is a model and animation lineup page for art review (`npm run dev`, then open `/dev/lineup.html`).
