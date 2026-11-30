# Sprout Siege

An original, lane-based garden defense game in cartoon 3D, built in phases.
All art is original and generated in code (no imported models, textures or
branding).

- **Phase 1:** the backyard environment and the interactive 5×9 planting
  grid.
- **Phase 2:** the first plant, **Seed Blaster**, plus the seed card and
  planting.
- **Phase 3:** the first zombie, **The Wanderer**, walking down the lanes
  (spawned with temporary test buttons).

There is still no combat, damage, projectiles, resource costs or waves:
zombies walk past plants without interacting.

## The Wanderer

A lost, lopsided zombie, and the first enemy.

- **Head:** oversized, on a hunched body, with grey-green skin. One huge
  bulging yellow eye with a pin-prick pupil and a raised brow; one small,
  heavy-lidded eye under a sagging brow.
- **Face:** a big pink bulbous nose, a slack jaw with a buck tooth and crooked
  lower teeth, a stitched forehead scar, a sticking plaster, one floppy ear
  and one small ear, and three defiant hairs.
- **Clothes, in layers:**
  - a striped shirt with collar points, a missing button and one hanging by
    a thread, and torn shirt tails;
  - a moth-eaten cardigan vest with a jagged torn hem and a plaid patch;
  - a loosened red necktie and a belt;
  - one sleeve torn above the elbow with a flapping rag.
- **Trousers:** a torn knee and a ragged cuff; the other leg is rolled up over
  a striped sock.
- **Shoes:** mismatched: a scuffed work boot with a toe poking through, and a
  pink fuzzy slipper with a pompom.
- **Animation:**
  - **Walk:** an unbalanced, limping shamble. The heavy boot step lingers
    while the slipper step hurries and drags; the hips dip and roll and the
    hunched torso lists to one side.
  - **Arms and head:** long dangly arms swing against the legs with trailing
    elbows and wrists. The heavy head lolls a beat behind the body on a
    spring and glances around now and then.
  - **Face:** the big eye blinks and the small one follows a beat late; the
    pupils wander, and the jaw hangs slack with a mumbling chew every few
    seconds.
  - **Secondary motion:** the tie, floppy ear, hair, shirt tails and sleeve rag
    swing on springs.
  - **Transitions:** rising out of the ground (arms reaching up, eyes wide)
    eases into walking; reaching the house sinks him back into the ground.

The whole character is one skinned mesh on a 28-bone rig: one draw call
(plus its shadow) and about 20k triangles. Geometry is shared between every
Wanderer.

### Zombie movement

- **Spawning:** zombies climb out of the ground at the right end of a lane,
  between the lawn and the garden fence, with a burst of soil.
- **Walking:** they walk left towards the house, exactly on the lane's centre
  line. All sway is animation; the path never drifts. They step up onto the
  raised lawn and back down at the far curb.
- **Frame-rate independence:** movement is `speed × stride × dt`, and the gait
  is driven by distance walked, so feet keep pace with movement at any frame
  rate. In tests, positions after 24 s agree within 5 cm at 12, 30, 60 and
  144 fps.
- **Pace:** about 0.5 units per second (±8% per zombie), so a crossing takes
  about 45 s.
- **Removal:** past the left boundary they sink into the ground and are
  removed. The `enemy:reachedHouse` and `enemy:removed` events fire; a later
  phase can turn the first into "the zombies ate your brains".

**Temporary test tools:** the dashed **TEST** panel has *Spawn zombie* (a
random lane, avoiding crowded spawn points) and *All lanes*, plus a live
count. Keyboard: `Z`, or `Shift+Z` for all lanes. On phones in landscape the
panel sits in the left column with the seed card, clear of the lawn. Remove
`ui/DevSpawnPanel.ts` (and its lines in `main.ts`) once waves exist.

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
- **Zombies:**
  - one skinned draw call each, with shared geometry;
  - shadows refresh 15 times a second while zombies walk;
  - 15 zombies cost about 0.05 ms of JavaScript per frame;
  - 15 zombies plus 20 plants draw about 160 calls and 830k triangles per
    frame, measured in a desktop browser.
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
  enemies/
    types.ts             EnemySpecies / EnemyModel contracts
    EnemyRegistry.ts     Enemy catalogue (index.ts registers the Wanderer)
    EnemySystem.ts       Spawn, lane movement, step-up, removal, events, shadows
    EnemyModelBase.ts    Rise → walk → sink lifecycle with blended transitions
    species/wanderer.ts  The Wanderer's model, rig and animation
  characters/
    RigBuilder.ts        Builds a whole character as one skinned mesh
    SpringJoint.ts       Secondary motion for dangling parts
  effects/SoilBurst.ts   Instanced soil clods and dust puffs
  geometry/PartBuilder.ts  Merges coloured parts (with sway/skin data) into one mesh
  geometry/primitives.ts   Tapered capsules, ragged cuffs, ellipsoid placement
  render/portrait.ts     Offscreen renders for cards and art review
  debug/fieldClearance.ts  Proves decorations never cover a tile
  ui/                    HUD (event-driven), seed tray, safe-area probe
tests/                   Grid maths, tile records, baking, ribbons, clearance, events,
                         Seed Blaster model, plant system rules, Wanderer model,
                         enemy movement (centring, frame-rate independence, removal)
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
- **New zombie types:** subclass `EnemyModelBase` and build the body with
  `RigBuilder` (one skinned mesh) and `SpringJoint`. Then describe it with an
  `EnemySpecies` (speed, scale, hit volumes) and register it in
  `enemies/index.ts`. `EnemySystem` spawns, walks and removes it.
- **Combat:** `enemies.enemies` lists every walker with its lane (`row`) and
  `x`. Each species has `hitVolumes` for targeting. Plants already expose
  their muzzle.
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
registry, enemies, environment and `checkClearance()` for console debugging,
plus two close-up renderers for art review: `portrait(id, size, orbit)` and
`enemyPortrait(id, size, orbit, gait)`.
