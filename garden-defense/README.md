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
- **Phase 4:** combat. Seed Blasters shoot seeds down their lane; Wanderers
  stop at plants and eat them; both sides react, deteriorate and get defeated.
- **Phase 5:** **Bloom Energy**. Glowing buds drift down over the lawn; tap
  them to collect energy, and spend it on seeds, which regrow after planting.

There are still no enemy waves or levels (zombies come from the temporary
test buttons), and only one plant and one zombie type.

## Bloom Energy

| | |
|---|---|
| Starting energy | 200 |
| A Bloom bud appears | every 7 s (the first one 7 s in) |
| Each bud is worth | 25 |
| An uncollected bud fades after | 12 s |
| Seed Blaster costs | 100 |
| Seed card regrows for | 5 s after planting |

- **Bloom buds:**
  - **Look:** a plump bud, leaf green at the base and warm gold at the tips.
    Its petals are just parting to show a pale glowing tip. Curled sepals and
    a stem curl hang underneath.
  - **Motion:** loose petals circle it. It drifts down from the sky like a
    seed on the breeze, then hovers, bobbing and turning.
  - **Glow:** it pulses with a soft halo that shows through foliage in front
    of it. It casts a pool of warm light on the lawn and sheds rising pollen
    motes.
- **Collecting:**
  - **How:** tap or click a bud. Swiping across buds with a finger down also
    works. The tap target is generous, and buds are collected on press, not
    release, so moving targets are easy to catch. A bud over a plant or tile
    takes the tap first.
  - **Flight:** the bud pops with a ring of sparkles and swoops to the counter
    in about 0.7 s. The path is planned on screen (a hop up, then a curve into
    the icon), so it visibly heads for the counter the whole way. It shrinks to
    the icon's size and disappears into it.
  - **Banking:** the energy is added when the bud arrives. A bud that is
    already flying is never lost, even if its 12 s run out mid-flight.
  - **Keyboard:** Enter on a tile collects a bud hovering over it.
- **Expiring:** for its last 3 seconds a bud's glow blinks softly. Then its
  petals flutter down and it shrinks away.
- **Buying seeds:** picking a card and tapping a tile goes through the seed
  shop (`economy/SeedShop.ts`):
  - the card must be regrown and affordable, or it can't be picked up;
  - the plant system then tries to place the plant;
  - only once the plant is in the ground is the price taken and the card's
    5 s regrow started.

  So a taken tile, an unplantable tile or a refused pick costs nothing, and
  the bank can never go negative. A seed in hand that can no longer be paid
  for goes back to the tray.
- **Counter:**
  - **Look:** it sits at the head of the seed tray: a glowing bud icon above
    a chunky number. On phones in landscape it tops the left-hand column.
  - **Animation:** the number rolls to its new value. Gains make the icon pop
    with a green "+25", and spending shows an amber "−100".
  - **Feedback:** the icon brightens while a collected bud is on its way.
    Trying to buy something too expensive shakes the counter in red.
  - **Accessibility:** screen readers hear only the settled balance.
- **Seed cards:**
  - **Price:** each card shows its price next to a small bud icon.
  - **Not affordable:** the card is desaturated and its price turns red.
  - **Regrowing:** a dusky veil covers the card and drains away from the
    bottom up, with a bright edge, as it recharges. A shine sweeps across
    when it's ready.
  - **Refusals:** unavailable cards stay tappable, so the player is told why.
    The card shakes and a short message says "Not enough Bloom Energy ·
    Seed Blaster costs 100" or "Seed Blaster is still regrowing".
- **Sound:**
  - a sparkly rising chime when a bud is caught;
  - a soft "plink" as it lands in the counter;
  - a faint airy twinkle when a bud appears;
  - a soil "thup" with a leafy rustle when a seed is planted;
  - a gentle "bonk-bonk" when a card can't be used.

  These are synthesised like the combat sounds and respect the mute switch.
- **Battlefield:** nothing numeric ever appears on the battlefield. The
  "+25" / "−100" tags live on the HUD counter only.
- **Onboarding:** the first bud of a game gets a one-time tip ("Tap the
  glowing Bloom bud to collect energy") if the player hasn't caught it within
  a couple of seconds.

## Combat

| | Health | Attack | Cadence |
|---|---|---|---|
| Seed Blaster | 100 | seed, 20 damage, flies 11 units/s | every 1.5 s |
| The Wanderer | 200 | bite, 20 damage | every 1 s |

So ten seeds defeat a Wanderer, and five bites defeat a Seed Blaster.

**Health is never shown.** There are no health bars, numbers or damage
pop-ups anywhere. All health and damage are computed internally
(`combat/Health.ts`). Damage shows on the characters:

- **Seed Blaster:**
  - bitten patches (pale flesh with tooth marks) appear on the fruit, one per
    fifth of health lost;
  - leaves flatten and turn straw-yellow; the stem sags;
  - the fruit droops and loses its colour; the eyes get tired and look down;
  - every bite makes it flinch: a pale flash, squeezed eyes, the fruit
    pulling away, leaves shaking and leaf confetti.
- **The Wanderer:**
  - clothing comes off in stages, tumbling to the lawn: the tie at 75%
    health, the hair and sleeve rag at 50%, the fuzzy slipper at 25%;
  - it slumps and fades; its lids grow heavy and its jaw sags;
  - every seed hit makes it flinch: a flash, a knock back, its head snapping
    back and its tie and ear flapping.

**Seed Blaster:**
- Targets only zombies ahead of it, in its own lane, once they are out of
  the ground. Its eyes lock on to the nearest one.
- To fire, it swells (cheeks puffing, nozzle pulled back) for 0.2 s, then
  spits a glossy seed with a juice streak behind it.
- The shot comes with a springy recoil down the stem, juice spray and a puff
  at the nozzle.
- With nothing in its lane it relaxes back to idle.
- It doesn't fight until it has finished sprouting.

**The Wanderer:**
- When it reaches a plant it squares up, crouches on bent knees and reaches
  out.
- Each bite: it rears back with its jaw dropping, lunges, and its jaws clamp
  onto the nozzle. Damage lands at exactly that instant (0.32 s into the
  bite), and only if the same plant is still standing there. Then it chews
  and tugs.
- When the plant falls, it walks on.

**Defeat:**
- The Seed Blaster shudders, deflates, flops over its stem and sinks into its
  soil in a shower of leaves (1.4 s). Then its tile is free to plant again.
- The Wanderer gets dizzy stars, topples backwards with its legs kicking up,
  lands in a puff of dust, and sinks into the lawn (2.2 s).
- No blood or gore anywhere: only juice, seeds, leaves, dust, cartoon stars
  and loose clothing.

**Sound:**
- Every sound is synthesised with Web Audio (no audio files): a wet "pthoo"
  shot, a "thwock" impact, a crunchy double-chomp bite, a sad wobbly
  plant-defeat whistle, and a groan-and-flop for a defeated zombie.
- Sound wakes on the first tap, as mobile browsers require.
- Repeats are rate-limited and voices capped, so a five-lane volley doesn't
  turn to noise.
- The speaker button in the title badge (or **M**) mutes it; the choice is
  remembered.

**Rules and robustness** (`combat/CombatSystem.ts`, `combat/ProjectileSystem.ts`):
- **Lanes:** seeds only consider enemies in their own lane.
- **Collision is swept:** each step tests the whole stretch a seed travelled,
  so seeds never tunnel through a target, even at 4 fps. Each seed sweeps
  from the plant itself, so an enemy right on top of the plant is still hit.
- **No double counting:** a seed is spent on its first hit. A defeated enemy
  or plant takes no more damage. A bite that was in progress when its plant
  fell (or its zombie was defeated) does nothing.
- **Cleanup:** seeds that miss are removed before they reach the fence. After
  its defeat animation a character is removed, and so is any clothing it
  dropped.
- **Frame-rate independence:** every cooldown carries its overshoot between
  frames. Movement is clamped at the eating spot, so no zombie can step
  through a plant during a long frame. Tests check that a duel plays out the
  same at 12, 30, 60 and 144 fps.
- **Five lanes at once:** all five lanes fight simultaneously and
  independently; tests run a full five-lane brawl.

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
  card shows a rendered portrait of the plant and its price. On desktop it
  sits in the top tray, next to the energy counter; on phones in landscape
  both sit in a column down the left edge, over the house, never over the
  lawn. A card you can't afford, or one still regrowing, can't be picked up
  (see Bloom Energy).
- **Preview:** a translucent, true-colour preview follows the pointer over
  empty tiles. The hover frame turns green ("Plant here") or red ("Taken").
- **Plant:** tap, click or press Enter on an empty tile. The plant always
  faces its lane's enemy entrance.
- **Taken tile:** you can't plant on a tile that already has a plant. The tile
  shakes, flashes and says so.
- **Cancel:** tap the card again, tap outside the lawn, or press Esc.
- **After planting:** the price is paid, and the card goes back down and
  regrows for 5 seconds before it can be picked up again.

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
- **Combat:**
  - all seeds in flight are one instanced mesh, plus one for their juice
    streaks and one for their ground shadows;
  - particles (juice, shell chips, stars, leaf confetti, dust) are four
    instanced pools plus a few puffs;
  - characters get their own material copy only when they need to flash or
    fade (same shader program, no extra draw calls);
  - plants refresh shadows at most 30 times a second while recoiling.
  - In a worst-case brawl (45 plants, 15 zombies, 40 seeds in the air), all
    game logic takes about 0.5 ms per frame; the combat rules themselves take
    about 0.11 ms.
- **Bloom buds:**
  - every bud shares five instanced meshes: bodies, orbiting petals, halos,
    light pools and pollen motes, plus a petal-confetti pool used only when
    one pops or fades;
  - four buds on the lawn add 5 draw calls;
  - buds cast no shadows, so they never trigger shadow-map redraws;
  - the bud system takes about 0.05 ms per frame, measured with a full lawn
    and 15 zombies fighting;
  - the HUD touches the DOM only when a value it shows changes. The
    cooldown veil is one CSS variable on one card.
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
  combat/
    Health.ts            Hidden hit points (clamped, never negative, no damage after defeat)
    CombatSystem.ts      Targeting, firing cadence, blocking, bite timing, hit resolution
    ProjectileSystem.ts  Instanced seeds, swept lane-only collision, removal
  economy/
    BloomBank.ts         The player's Bloom Energy (whole numbers, never negative, events)
    SeedShop.ts          Prices, regrow timers, pay-only-after-planting purchases
    BloomBuds.ts         Bud spawning, hovering, tap/swipe picking, flight to the counter, expiry
    budArt.ts            Bud body, floating petal and glow texture geometry
  audio/
    AudioEngine.ts       Web Audio: unlock on first gesture, rate limits, mute
    sfx.ts               Synthesised combat, collect, planting and refusal sounds
  plants/
    types.ts             PlantSpecies / PlantModel contracts (incl. combat stats and hooks)
    PlantRegistry.ts     Species catalogue (index.ts registers Seed Blaster)
    PlantSystem.ts       One plant per tile, facing, picking, poking, shadows, events
    PlantPlacement.ts    Arm a seed → ghost preview → tap to plant / refuse
    PlantModelBase.ts    Growth, pokes, moods, alert → wind-up → recoil, flinch, wilt, defeat
    portrait.ts          Renders a species to a PNG for its seed card
    parts/               Reusable: leaf generator, blossom, FlexStem (skinned), CartoonEyes
    species/seedBlaster.ts  The Seed Blaster model, rig, animation, bite patches, wilting
  enemies/
    types.ts             EnemySpecies / EnemyModel contracts
    EnemyRegistry.ts     Enemy catalogue (index.ts registers the Wanderer)
    EnemySystem.ts       Spawn, lane movement, stopping at plants, damage, defeat, removal
    EnemyModelBase.ts    Rise → walk ⇄ eat → sink / defeat, bites, flinches, wear
    species/wanderer.ts  The Wanderer's model, rig, animation, shed clothing, dizzy stars
  characters/
    RigBuilder.ts        Builds a whole character as one skinned mesh
    SpringJoint.ts       Secondary motion for dangling parts
  effects/SoilBurst.ts   Instanced soil clods and dust puffs
  effects/ParticlePool.ts  Fixed-size instanced particle pool (one draw call)
  effects/CombatEffects.ts Muzzle spray, seed trails, impacts, leaf confetti, dust poofs
  geometry/PartBuilder.ts  Merges coloured parts (with sway/skin data) into one mesh
  geometry/primitives.ts   Tapered capsules, ragged cuffs, ellipsoid placement
  render/portrait.ts     Offscreen renders for cards and art review
  render/screenTarget.ts Finds the 3D point behind a HUD element (where buds fly to)
  debug/fieldClearance.ts  Proves decorations never cover a tile
  ui/                    HUD (event-driven), energy counter, seed tray (prices, regrow veil),
                         Bloom icon, safe-area probe
tests/                   Grid maths, tile records, baking, ribbons, clearance, events,
                         Seed Blaster model, plant system rules, Wanderer model,
                         enemy movement (centring, frame-rate independence, removal),
                         combat (hit counts, lanes, sweeps, bite timing, tile freeing,
                         no double damage, five lanes, 12–144 fps, defeat cleanup),
                         economy (bank, pay-after-planting, refusals, regrow timing,
                         bud schedule, expiry, collection, flight, picking)
```

## Where the next phases plug in

- **New plant species:** subclass `PlantModelBase`, build it from the parts
  in `plants/parts`, describe it with a `PlantSpecies` (name, `createModel`,
  hit volumes, portrait framing, `combat` stats), then register it in
  `plants/index.ts`. It automatically gets a seed card, portrait, ghost
  preview, planting, facing, picking and poking. It also gets combat:
  targeting and firing if it has an `attack`, and being eaten, flinching,
  wilting and defeat through the base class hooks (`onRelease`, `onHurt`,
  `onDie`, and the `charge`, `recoil`, `flinch`, `wilt` and `death` frame
  values).
- **New zombie types:** subclass `EnemyModelBase` and build the body with
  `RigBuilder` (one skinned mesh) and `SpringJoint`. Then describe it with an
  `EnemySpecies` (speed, scale, hit volumes, and `combat`: health, bite, reach
  and body extent) and register it in `enemies/index.ts`. `EnemySystem`
  spawns, walks, stops, damages and removes it. The base class blends the
  eating stance, times bites and flinches, and runs the defeat timeline.
- **Combat events:**
  - `plant:attack`, `plant:damaged`, `plant:died`;
  - `enemy:bite`, `enemy:damaged`, `enemy:died`;
  - `projectile:hit`.

  They carry lanes and ids, never anything meant for display. `combat.stats`
  keeps running totals for debugging.
- **Prices for new plants:** a species' `seed: { cost, cooldown }` is all the
  shop and the cards need.
- **Other energy sources** (say, a plant that grows buds): call
  `buds.spawn({ x, z })` for a bud at a spot, or `bank.earn(n)` directly.
- **Economy events:**
  - `energy:changed` (balance, delta, reason);
  - `bloom:spawned`, `bloom:collected`, `bloom:banked`, `bloom:expired`;
  - `seed:purchased`, `seed:refused`, `seed:ready`.

  The tuning numbers live in `ECONOMY_CONFIG` in `config.ts`.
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
registry, enemies, combat, projectiles, effects, audio, bank, shop, buds,
counter, environment and `checkClearance()` for console debugging,
plus two close-up renderers for art review: `portrait(id, size, orbit)` and
`enemyPortrait(id, size, orbit, gait)`.
