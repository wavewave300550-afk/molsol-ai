# Sprout Siege

An original, lane-based garden defense game in cartoon 3D, built in phases.
All art is original and generated in code (no imported models, textures or
branding).

- **Phase 1:** the backyard environment and the interactive 5×9 planting
  grid.
- **Phase 2:** the first plant, **Seed Blaster**, plus the seed card and
  planting.

There are still no enemies, combat, projectiles, resource costs or waves.

## Seed Blaster

A character inspired by the squirting cucumber (_Ecballium elaterium_), which
in nature flings its seeds out of a pressurised fruit.

- **Fruit:** a plump, ribbed, gently curved cucumber body angled down the lane
  towards the enemy gate. It has a puckered nozzle with seeds peeking out, a
  star-shaped calyx where the stem holds it, rosy cheeks, determined brows,
  and fine pale bristles swept back along the skin.
- **Eyes:** big, expressive cartoon eyes with glossy two-tone pupils and
  highlights, and upper lids that blink (sometimes twice), squint when happy
  and stay shut while it grows. Its gaze wanders between the lane, the player
  and the sky.
- **Stem:** a hairy, springy stem, skinned to a 4-bone chain, so it bends
  smoothly and carries the fruit as it sways. A small leaf and a yellow flower
  grow on it.
- **Leaves and flowers:** large heart-based leaves with wavy edges, a pale
  midrib, side veins and darker margins, plus small five-petal yellow flowers
  and a bud. They move in the wind on the GPU.
- **Soil:** a fresh soil mound with crumbs.

Animation:

- **Idle:** breathing in the fruit, a phase-shifted sway down the stem, blinks
  and glances.
- **Planting (1.25 s):** soil heaps up and clods and dust burst out, the leaves
  unfurl with a twist, the stem springs up, the fruit pops on with a
  squash-and-stretch, and the eyes open with a double blink and a happy squint.
- **Poke:** tapping a plant makes it wobble, blink and look at you.

Cost per plant: 6 draw calls and about 11k triangles. All plants share the
same geometry and materials; per plant there are only bones, pivots and a few
meshes.

### Planting

- **Pick a seed:** tap or click the **Seed Blaster** card, or press `1`. The
  card shows a rendered portrait of the plant. On desktop it sits in the top
  tray; on phones in landscape it sits in a column down the left edge, over
  the house, never over the lawn.
- **Preview:** a translucent, true-colour preview follows the pointer over
  empty tiles. The hover frame turns green ("Plant here") or red ("Taken").
- **Plant:** tap, click or press Enter on an empty tile. The plant always
  faces its lane's enemy entrance.
- **Taken tile:** you can't plant on a tile that already has a plant. The tile
  shakes, flashes and says so.
- **Cancel:** tap the card again, tap outside the lawn, or press Esc.
- **After planting:** the card goes back down, ready for the next pick.

## What's in the scene

- **Planting grid:** 5 rows × 9 columns of rounded turf tiles in two
  alternating greens. Fine grass detail is varied per tile, and each tile
  darkens towards its base for depth. The grid sits on a raised bed inside a
  stone curb.
- **Left, the player's base:** a suburban cottage, with:
  - lap siding, a shingled gable roof with white bargeboards, a brick chimney
    (with smoke) and gutters;
  - shuttered windows with flower boxes, a lantern, and a back door onto a
    white-railed deck;
  - a flagstone path with garden lights leading down to the mailbox;
  - flowerpots, a watering can, a birdbath and a blossom tree.
- **Right, the enemy entrance:** a dirt road with wheel ruts curves in through
  a white rose-arch garden gate. Inside the gate, a worn path joins a dirt walk
  along the lawn's edge, which passes each lane's opening in the curb.
- **All around:**
  - a wooden picket fence and hedge;
  - a tree line with blossom trees, and pines on the wild side;
  - hydrangea bushes, raised flower beds along the front, rocks, flowerpots,
    wild flowers and grass.
- **Life:** foliage, grass and flowers sway in the wind (on the GPU), plus
  butterflies and chimney smoke. All of it stops when the system asks for
  reduced motion.
- **Light:** bright sun with soft PCF shadows, a sky/ground fill, a cool
  back-fill light, soft contact shadows, a rim light on silhouettes, gentle
  distance haze and a vignette.

Decorations never cover a tile. `checkFieldClearance` casts 405 rays from the
camera across all 45 tiles against every decoration's bounding box. The dev
build runs it at startup and warns if anything is in the way.

## Grid interaction

| Action           | Mouse / touch                 | Keyboard          |
| ---------------- | ----------------------------- | ----------------- |
| Highlight a tile | Point at it, or press & hold  | n/a               |
| Select a tile    | Click or tap it               | Enter / Space     |
| Move selection   | n/a                           | Arrow keys / WASD |
| Clear selection  | Click or tap outside the lawn | Esc               |

Feedback:

- **Hover:** the tile lifts and brightens, a white frame glides to it, and its
  row gets a faint highlight.
- **Select:** the tile hops with a squash-and-stretch, a golden ring ripples
  out, and bobbing corner brackets sit over a warm glow.

Every tile has a record in `GridModel.tiles`, for example:

```ts
{ id: "r2c5", row: 2, col: 5, index: 23, center: { x: 2, y: 0.62, z: 0 }, plantable: true }
```

Both `tile:hover` and `tile:select` events carry this record. The current
selection is available as `interaction.selectedTile`.

## Run it

```bash
cd garden-defense
npm install
npm run dev        # http://localhost:5173 (add --host to try it on a phone on the same network)
npm run build      # type-check + production build into dist/
npm run check      # type-check + unit tests
```

Node 22.18+ is needed (the tests run TypeScript directly with `node --test`).

## Mobile and iPhone

- **Draw calls:** static scenery is baked into a few vertex-coloured batches,
  with a per-vertex `sway` weight so foliage can still move. The 45 tiles are
  a single instanced mesh. An idle frame costs about 21 draw calls.
- **Shadows:** the shadow map is redrawn only on frames where a shadow caster
  moves (a tile lifting or hopping, a plant growing or wobbling), not every
  frame. Idle plants refresh it 12 times a second. Plant leaves skip the
  shadow pass; the soil mound grounds them.
- **Plants:**
  - every Seed Blaster shares one set of geometry and materials;
  - the stem bends on the GPU through skinning;
  - leaves and flowers sway through the wind shader;
  - animating 45 plants costs about 0.08 ms of JavaScript per frame;
  - a full lawn (45 plants) draws about 290 calls and 815k triangles per
    frame, measured in a desktop browser.
  - If older iPhones struggle with a full lawn, the next step is instancing
    the plant parts.
- **Resolution:** the pixel ratio is capped at 2 (iPhones report 3). An
  adaptive governor lowers it in 0.25 steps if frames run slow, and raises it
  again when there is headroom.
- **Framing:** camera margins are measured from the live HUD panels and the
  device's safe areas (notch, home indicator), so no tile ends up under UI.
  On short landscape screens the HUD collapses into one top row and the seed
  cards move to a column on the left; side panels may cover scenery but the
  camera keeps the lawn clear of them. Portrait phones frame just the lawn
  and suggest rotating.
- **Input:** touch uses pointer events with a tap-vs-drag threshold.
  `touch-action: none` keeps the page from scrolling or zooming.

## Layout

```
src/
  config.ts              Grid, camera, render and interaction tuning
  main.ts                Wires everything together
  core/                  Game loop (on-demand shadows, adaptive DPR), event bus, events, System
  grid/
    GridLayout.ts        Pure cell ↔ world maths
    GridModel.ts         Tile records (row/col/centre/flags) + occupancy
    GridView.ts          Instanced turf tiles and their animation
    FieldBed.ts          Raised bed and stone curb with lane openings
    TileMarkers.ts       Hover frame, selection brackets and glow
    TileRipple.ts        Tap ripple
    TilePicker.ts        Pointer/touch → cell (ray vs. tile plane)
    GridInteraction.ts   Hover/selection state, keyboard, events
  render/
    materials.ts         Cartoon shader: toon ramp + rim light + GPU wind
    bakeStatic.ts        Static batching with sway weights
    textures.ts          Procedural grass, siding and brick textures
    CameraRig.ts         Angled top-down camera that auto-fits the scene
    Lighting.ts          Hemisphere + sun (fitted shadow camera) + fill
  geometry/              Organic blobs, faceted rocks, lathes, ground ribbons
  world/
    Environment.ts       Assembles the backyard; lanes, focus points, obstacles
    HouseZone.ts         Cottage, deck, path, mailbox, pots, birdbath
    EnemyEntrance.ts     Road, garden gate, edge walk, per-lane routes
    Scenery.ts           Fences, hedge, trees, beds, wild side, grass
    Wind.ts / Butterflies.ts / ChimneySmoke.ts   Ambient life
    props/               House, gate, fence, foliage, flowers, grass, garden objects
  plants/
    types.ts             PlantSpecies / PlantModel contracts
    PlantRegistry.ts     Species catalogue (index.ts registers Seed Blaster)
    PlantSystem.ts       One plant per tile, facing, picking, poking, shadows, events
    PlantPlacement.ts    Arm a seed → ghost preview → tap to plant / refuse
    PlantModelBase.ts    Shared growth timeline, poke springs, moods
    portrait.ts          Renders a species to a PNG for its seed card
    parts/               Reusable: leaf generator, blossom, FlexStem (skinned), CartoonEyes
    species/seedBlaster.ts  The Seed Blaster model, rig and animation
  effects/SoilBurst.ts   Instanced soil clods and dust puffs
  geometry/PartBuilder.ts  Merges coloured parts (with sway/skin data) into one mesh
  debug/fieldClearance.ts  Proves decorations never cover a tile
  ui/                    HUD (event-driven), seed tray, safe-area probe
tests/                   Grid maths, tile records, baking, ribbons, clearance, events,
                         Seed Blaster model, plant system rules
```

## Where the next phases plug in

- **New plant species:** subclass `PlantModelBase`, build it from the parts
  in `plants/parts`, describe it with a `PlantSpecies` (name, `createModel`,
  hit volumes, portrait framing), then register it in `plants/index.ts`. It
  automatically gets a seed card, portrait, ghost preview, planting, facing,
  picking and poking.
- **Shooting:** `plant.model.getMuzzle(position, direction)` gives the world
  position and aim of the nozzle. `plants.plants` lists every plant with its
  tile.
- **Costs and cooldowns:** gate `PlantPlacement.arm()` and decorate the cards
  in `ui/SeedTray.ts`. `plant:placed` / `plant:rejected` events already carry
  the tile and species.
- **Enemies:** each lane has a route in `environment.lanes[row]`. Its `path`
  runs from the road, through the gate, along the edge walk, into the lane
  and on to the house. Add enemy meshes to `game.layers.enemies`.
- **Projectiles and effects:** use `game.layers.projectiles` and
  `game.layers.effects`. To find a lane from a world position, use
  `layout.worldToCell(x, z)`.
- **Moving objects:** anything new that casts a shadow should call
  `game.requestShadowUpdate()` on frames where it moves.
- **UI:** the HUD only listens to events. Its panels are measured
  automatically, so a seed tray added to it will push the camera framing
  clear of itself.

`window.sproutSiege` exposes the game, layout, model, plants, placement,
registry, environment, `checkClearance()` and `portrait(id, size, orbit)`
(renders a species close-up for art review) for console debugging.
