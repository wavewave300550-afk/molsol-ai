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
- **Phase 6:** a second plant, the **Lantern Bloom**, which makes Bloom
  Energy; zombies now arrive by themselves in **waves**; and **five levels**
  with a level select screen, saved progress, pause, and victory and defeat
  screens.
- **Phase 7:** three earned plants (the **Thorn Bastion**, **Burst Balsam**
  and **Sticky Dew**), a second zombie (**The Diva**), a complete **sound
  system** (music, garden ambience, voices and effects, with volume
  settings), a **shovel**, and plants unlocked by winning levels.

**How to play:** pick a level. You get about half a minute to prepare before
the first zombie arrives. Tap the glowing buds that drift down for Bloom
Energy, plant Lantern Blooms at the back for more of it, and plant Seed
Blasters in front of them to stop the zombies. Survive every wave to save the
garden. If a single zombie reaches the house, the level is lost.

## Bloom Energy

| | |
|---|---|
| Starting energy | 150 on levels 1–2, 125 on levels 3–4, 100 on level 5 |
| A Bloom bud drifts down | every 6 s on level 1, slowing to every 8 s on level 5 |
| A Lantern Bloom makes | a 25-energy bud every 12 s |
| Each bud is worth | 25 |
| An uncollected bud fades after | 12 s |
| Seed Blaster | costs 100; its card regrows for 5 s after planting |
| Lantern Bloom | costs 50; its card regrows for 7 s after planting |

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
    regrow started.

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
  a couple of seconds. Each level also shows a few short tips while the
  player prepares.

## Combat

| | Health | Attack | Cadence |
|---|---|---|---|
| Seed Blaster | 100 | seed, 20 damage, flies 11 units/s | every 1.5 s |
| Lantern Bloom | 100 | none | |
| Thorn Bastion | 560 | none; each bite it takes pricks the biter for 7 | |
| Burst Balsam | 80 | one burst, 400 damage to every zombie in the 3×3 tiles around it | once, 0.9 s after a zombie comes close |
| Sticky Dew | 100 | sticky glob, 8 damage, slows the zombie for 4 s | every 1.7 s |
| The Wanderer | 200 | bite, 20 damage | every 1 s |
| The Diva | 360 | bite, 20 damage | every 1 s, every 0.7 s enraged |

So ten seeds defeat a Wanderer and eighteen a Diva; five bites defeat a Seed
Blaster or a Lantern Bloom, and a Thorn Bastion takes 28.

**The new rules** (`combat/CombatSystem.ts`, `enemies/EnemySystem.ts`):
- **Reflection:** every bite that lands on a Thorn Bastion pricks the zombie
  back for 7 (it can finish one off). A Wanderer eating a Bastion loses 140
  of its 200 health before the Bastion falls.
- **Burst:** a Burst Balsam lights its fuse when a zombie in its own lane
  comes within about a tile and a third of it, or one in a neighbouring lane
  is right beside it. 0.9 s later it bursts, hitting every zombie in the
  3×3 tiles around it (its own and the two neighbouring lanes, one tile
  column either side). It is used up either way; eaten before the fuse
  is lit, it wilts without bursting.
- **Sticky slow:** a dew glob makes a zombie walk at half speed and wait
  1.6× as long between bites, for 4 s. **It never stacks:** another glob
  only tops the time back up (and keeps the strongest effect), so a row of
  Sticky Dews can't freeze a zombie in place. Slowed zombies wear the goo:
  dripping strings and a glossy coat that dries off as the time runs out.
- **Rage:** at half health the Diva loses her wig, screams and stamps for
  1.6 s, then walks 2.5× faster and bites every 0.7 s for the rest of her
  life. She is never invulnerable and seeds, globs, thorns and bursts all
  hit her as usual (during the tantrum too). Sticky goo slows a raging Diva
  as well.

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

**Sound:** see [Sound and music](#sound-and-music).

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
- **Reaching the house:** a zombie that walks off the house end of the lawn
  fires `enemy:reachedHouse`, and the level is lost (see Levels and
  progression). Outside a level it simply sinks into the ground and is
  removed.

Zombies are sent by the wave director (see Waves). The old manual spawn
buttons now live in the optional debug panel (see Debug mode).

## The Diva

A glamorous zombie who treats the lawn as her runway (360 health, a little
faster than the Wanderer). She first walks on in level 3, Garden Party.

- **Look:** a towering blonde bouffant wig (glossy flip curls, a swoop over
  the brow and two bouncing ringlets), a fluffy pink fur coat with a tufted
  shawl collar and cuffs, pointy rhinestone cat-eye sunglasses worn low so
  her heavy eyeshadowed lids and long lashes peek over them, bold berry lips
  with a beauty mark, a pearl necklace, a tiny gold handbag and berry
  stilettos with gold heels. Underneath: pale sage zombie skin, a heart
  plaster on one knee, and a stocking wig cap with bobby pins and a few
  scraggly real hairs.
- **Walk:** a catwalk strut: hips swaying, one heel crossing in front of the
  other, chin up, wrists limp. Now and then she flips her hair, pushes up her
  shades or blows a kiss. She eats daintily but greedily, pinky out and one
  foot popped up behind her, dabbing her lips between chomps.
- **Damage:** her coat sheds fluff, she loses her handbag, her shades go
  crooked, crack and lose a lens, her mascara runs, and finally a heel
  snaps off.
- **Rage at half health:** her wig flies off, tumbles through the air and
  lands on the lawn, showing a wig cap with bobby pins and a few scraggly
  hairs. Shock, then a huge operatic scream with fists shaking, then four
  furious stomps. From then on she power-marches for good: fists pumping,
  red in the face, an anger mark and steam from her ears, 2.5× faster and
  biting 30% faster.
- **Defeat:** a theatrical faint: the back of a hand to her brow, a swoon and
  a collapse with her legs in the air, with dizzy stars.
- One skinned mesh (one draw call); springs drive the wig, ringlets, coat
  hem, pearls and handbag.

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

- **Pick a seed:** tap or click a seed card, or press `1` (Seed Blaster) or
  `2` (Lantern Bloom). Each card shows a rendered portrait of its plant and
  its price. On desktop it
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
  regrows (5 s for a Seed Blaster, 7 s for a Lantern Bloom) before it can be
  picked up again.

## Lantern Bloom

An energy plant inspired by the Chinese lantern plant (_Alkekengi
officinarum_), whose orange calyces swell around the berry like paper
lanterns.

| Cost | Health | Makes | Card regrows | Attack |
|---|---|---|---|---|
| 50 | 100 | a 25-energy bud every 12 s | 7 s | none |

- **Look:** a slender, springy stem arches over like a garden lamp post. From
  its tip hangs the hero lantern: plump and five-angled, papery orange, with
  raised ribs, a fine net of veins and a dimple where the stalk goes in. A
  red-orange berry glows inside it. Two smaller lanterns hang from side
  shoots: a young green-gold one, and an old lace "skeleton" lantern whose
  berry glows through its veins. Broad, softly waved leaves fan out around
  the soil mound.
- **Personality:** a shy, gentle night-light. Its face is on the lantern:
  big eyes with blinking lids, rosy cheeks and a small smile that rounds into
  an "o". It sways and hums to itself, checks on its little lanterns,
  startles when a zombie comes near, and beams when it gives its light away.
- **Making energy:** the first bud comes 12 s after the plant has finished
  sprouting, then one every 12 s. For the last 3 s of each cycle the lanterns
  light up, brighter and brighter, with golden motes rising around them.
  Then the hero lantern's lobes pop open like a star: a burst of gold, a
  pulse of light, a bubbly "bloop" with a warm glassy chime, and a Bloom bud
  hops out onto the lawn beside the plant. It is collected like any other
  bud and fades if left. Production stops while the game is paused, and for
  good when the plant falls.
- **Animation:** planting (the soil heaps up, the leaves unfurl, the stem
  springs up and the lantern pops on), idle sway on springs, blinks and
  glances, the charge-up glow, the release, flinching when bitten, and
  defeat.
- **Damage:** shown on the plant only. The paper tears (light spills out of
  the holes), the glow weakens, the colour fades to dry tan and the stem
  sags. Each bite makes it flinch, squeeze its eyes shut and flash.
- **Defeat:** the light flickers out and the lantern crumples into the soil.
- **In battle:** it never attacks. Zombies stop at it and eat it like any
  other plant, so Lanterns need Seed Blasters in front of them.
- **Card:** its own seed card (key `2`), with a portrait rendered from the 3D
  model.

Cost per plant: 7 draw calls (six meshes and its glow sprite) and about 26k
triangles: it has three lanterns, and the hero lantern's surface is fine
enough to carry its painted vein network. Geometry is shared between all
Lantern Blooms; only the paper, glow and stem materials are per plant, so
each one glows on its own schedule.

## Thorn Bastion

A golden barrel cactus, and the garden's wall (75 energy, 20 s recharge,
earned by winning level 1).

- **Look:** a big, glossy green globe with 22 deep rounded ribs on a fresh
  soil mound. Woolly areoles run down every rib, each with a star of golden
  radial spines and one to three stout curved central spines. A woolly
  golden crown on top wears a ring of small yellow flowers.
- **Personality:** brave, stubborn and a little grumpy-proud, with bushy
  brows and a woolly moustache. It breathes slowly, puffs its chest out and
  lifts its chin now and then, and braces and bristles when a zombie comes
  near.
- **Reflection:** every bite is answered with a sharp flare of spines, a
  golden glint, the zombie's "ow!" and a smug little smirk.
- **Damage:** spines snap off and fly away, bite-shaped chunks and cracks
  appear in the ribs, the globe shrivels and sags, the green fades to dull
  olive straw, the crown wool goes ragged, the flowers drop and the eyes grow
  tired.
- **Defeat:** it topples, deflates and crumbles into the soil.
- It is wider than a tile (it fills its square), so zombies stop a little
  earlier in front of it.

## Burst Balsam

A garden balsam (*Impatiens balsamina*) with a short fuse: single use,
125 energy, 30 s recharge, earned by winning level 2.

- **Look:** a juicy, see-through green stem with rosy-red joints,
  saw-toothed leaves spiralling up it, pink and white double flowers, and
  fuzzy seed pods on springy stalks. A curly, wick-like tip sits on top of
  its head pod.
- **Personality:** a cheeky, fizzy troublemaker with big glossy eyes, one
  raised brow and a lopsided toothy grin. It bounces, fidgets, glances
  around and breaks into fits of giggles; its pods jiggle.
- **Alert:** with a zombie near, its eyes go wide, its grin stretches ear to
  ear and its pods tremble.
- **Fuse (0.9 s):** it holds its breath, cheeks puffed, brows furrowed and
  eyes squeezed shut, while its pods swell to almost twice their size and
  ripen to a glowing gold-orange. It shakes harder and harder and squashes
  down like a coiled spring, with a rising fizz.
- **Burst:** every pod splits and its valves curl back like springs; seeds,
  petals, leaves and pod shells fly out spinning across the 3×3 area, the
  camera gives a short jolt and the mound scorches, smoulders and sinks away.
- **Damage:** leaves tear and droop, flowers drop off one by one, the colour
  fades to straw and its eyes grow tired.

## Sticky Dew

A Cape sundew (*Drosera capensis*) that glues zombies down (125 energy, 7 s
recharge, earned by winning level 3).

- **Look:** long reddish strap leaves covered in red tentacles, each tipped
  with a glistening, see-through drop of mucilage, around a sly little face
  with heavy-lidded eyes.
- **Attack:** one leaf rears back over its shoulder while a glob of dew beads
  up on its tip, then whips forward and flings it down the lane. The glob
  splats on the zombie and leaves it dripping.
- **Personality:** when a zombie shows up it lifts its leaves toward the
  lane, narrows its eyes and licks its lips; one curled leaf even beckons
  "come here". Poke it and it blows a raspberry.
- **Planting:** the bud wakes up, its leaves uncurl like fiddleheads and the
  dew beads up with a sparkle.
- **Damage:** the dew dries up drop by drop, the tentacles go bald, and the
  leaves droop, brown and curl.

## Waves

Zombies arrive by themselves from the right-hand side of the lawn, sent by
the wave director (`levels/WaveDirector.ts`), following each level's
schedule.

- **Preparation:** nothing arrives for the first 24–32 s of a level (it
  depends on the level). The wave meter counts down ("Get ready · 12s").
- **Building up:** each level is a series of waves. Later waves bring more
  zombies with shorter gaps between them (on level 5, from about 9 s in the
  first wave to 1.2 s in the last), and within each wave the gaps close in
  towards its end, so the pressure grows steadily. Each gap varies by ±12%,
  so arrivals never tick like a metronome.
- **Lanes:** each zombie picks a random lane, weighted towards lanes that
  have been quiet recently and lanes that have had fewer zombies so far this
  level, and away from the lane the last one used. Every lane gets its share
  of the action.
- **Fairness:**
  - never two arrivals within 0.9 s of each other;
  - never two in the same lane within 4 s (2.6 s in a big wave);
  - an ordinary wave holds back while the lawn is crowded (a per-level
    limit of 4 to 10 zombies), so a struggling player gets a breather;
  - between waves there is always a calm spell of at least 8 s.
- **Big waves:** some waves are big: they arrive in a rush and ignore the
  crowd limit. Each is announced 4.5 s ahead with a banner ("A big wave is
  coming!"), a comic brass blare over a drum roll, and a warm glow pulsing
  along the right edge of the screen. The last wave of every level is the
  final wave: "Final wave! Hold the line!", with a three-blast fanfare.
- **Wave meter:** a compact bar in the top-right corner, next to the pause
  button. It fills as zombies arrive, with a flag for each big wave that
  pops up when the wave is reached, and a little zombie head riding the
  front of the bar. Its line reads "Get ready · 20s", "Wave 2 of 5", "Big
  wave!", "Final wave!", "Last ones!", then "Cleared!" or "Overrun!".
- **Sounds:** a rising whistle and pop as a level begins, a sly two-note
  "uh-oh" as the first zombies shamble in, and the big-wave and final-wave
  horns.

## Levels and progression

Five levels, each with its own schedule, starting energy, sky rate, crowd
limit and time of day (`levels/levels.ts`):

| # | Level | Waves (big) | Zombies | Divas | Start energy | Sky bud every | Preparation |
|---|---|---|---|---|---|---|---|
| 1 | First Sprouts | 4 (1) | 11 | 0 | 150 | 6 s | 32 s |
| 2 | Busy Borders | 5 (2) | 23 | 0 | 150 | 6.5 s | 28 s |
| 3 | Garden Party | 6 (2) | 35 | 4 | 125 | 7 s | 26 s |
| 4 | Golden Hour | 7 (3) | 49 | 6 | 125 | 7.5 s | 24 s |
| 5 | The Great Shamble | 8 (4) | 71 | 10 | 100 | 8 s | 26 s |

- **Divas** replace some of the Wanderers from level 3 on (the totals above
  include them). The first makes her entrance in level 3's fourth wave,
  after its first big wave; from then on they come in ones and twos, more in
  the big waves. A Diva never leads a
  wave and two never arrive back to back.

- **Unlocking:** only level 1 is open at first. Winning a level opens the
  next one.
- **Winning:** a level is won only once every scheduled zombie has arrived
  and every zombie on the lawn has been defeated. "Garden saved!" goes up
  with a bouncy fanfare, any buds still on the lawn fly to the counter, and
  the victory screen follows.
- **Losing:** the moment any zombie reaches the house. "They got to the
  house!" goes up with a droopy "wah-wah-waaah" on a muted horn and a red
  glow on the house side, and the defeat screen follows.
- **Flowers:** a win earns three flowers if no plant was lost, two if one or
  two were lost, and one otherwise. Each level keeps its best.
- **Saving:** unlocked levels, completion, best flowers, wins and plays are
  saved in `localStorage` (`sprout-siege:progress`). Damaged or missing save
  data falls back to a fresh start, and the game still works if storage is
  blocked (private browsing).
- **Level select:** the title screen. A card per level, each with its own
  painted scene (morning, noon, a garden party with bunting, a big setting
  sun, a moonlit dusk) and as many little zombies as its number. It shows
  the waves and zombie count, the best flowers, a padlock with "Win level
  N" while locked, a "New!" ribbon on a freshly opened level, and the level's
  one-line description on hover or focus. The next level to play is
  highlighted. The footer has the flower total, a two-tap "Reset progress"
  and the sound switch. Arrow keys move between cards.
- **Starting a level:** a banner introduces it ("Level 2 · Busy Borders"
  with its description), then a few tips appear during the preparation time,
  and "Here they come!" when the first zombie arrives.
- **Pause:** the pause button, `P` or `Esc`. The game also pauses by itself
  when the tab is hidden or the phone is locked. The pause menu has Resume,
  Restart, Levels and the sound switch.
- **Victory screen:** "Garden saved!" with the flowers popping in one by one
  (each with a rising "ding"), confetti, "First win!" or "New best!" badges,
  the number of zombies stopped, plants lost, energy gathered and time taken,
  a hint on how to earn more flowers, and the newly opened level. Buttons:
  Next level, Replay and Levels. After the last level it says "Every garden
  is safe!".
- **Defeat screen:** a wilted sprout, "The zombies got in!", how many were
  stopped, a tip, and Try again or Levels.
- **Resetting:** restarting, moving to the next level or going back to the
  menu clears everything: plants, zombies, seeds in flight, buds, energy,
  seed card regrow, Lantern cycles, the sky's bud timer, the wave schedule,
  the level clock and the totals.
- **Pausing really stops time:** every battle system (arrivals, plants,
  combat, seeds, buds, production, card regrow, effects) runs inside one
  `SystemGroup`. Pausing stops that group, so nothing in it can advance;
  wind, clouds and the HUD keep moving.

## Shovel

The last card in the seed tray is the shovel (`Q`). Pick it up and a gold
frame plus a little 3D garden spade hover over whichever plant it would dig
up (a red frame over bare soil). Tap a plant and the spade plunges in and
levers it out: the plant hops out of the soil with a spin and is gone, and
its tile is free straight away. Digging up refunds nothing; it is for
clearing a worn-out plant to plant a fresh one, or rearranging a row. One dig
per pick-up; tapping the shovel again, `Q`, `Esc` or tapping off the lawn
puts it back, and a seed card picked up in the meantime puts it back too.
A plant that is already wilting away, or a balsam that has gone off, can't be
dug up.

## Earned plants

Every garden starts with the **Seed Blaster** and the **Lantern Bloom**.
The new plants are earned by winning levels for the first time:

| Win | Earns |
|---|---|
| Level 1 · First Sprouts | Thorn Bastion |
| Level 2 · Busy Borders | Burst Balsam |
| Level 3 · Garden Party | Sticky Dew |

- The level select shows each level's prize on its card (with "Win" or
  "Earned") and in its description.
- The victory screen reveals a newly earned plant with its portrait, name and
  description and a fanfare.
- The seed tray only offers earned plants. A new one wears a "New!" ribbon
  until it is first picked up, and the next level introduces it in a tip.
  Number keys follow the tray's order (`1` to `5`).
- Earned plants come from the saved progress (so an older save that already
  won levels 1–3 has all five); the plants the player has met are saved with
  it (`seen` in `sprout-siege:progress`) for the ribbons. "Reset progress"
  forgets both. The debug "Unlock" opens every level and plant.

## Sound and music

Every sound and every note is synthesised live with Web Audio
(`src/audio/`): there are no audio files.

- **Music** (`audio/music/`): original pieces played by a small synthesised
  band (clarinet, kalimba, bassoon-like reed, glockenspiel, xylophone,
  brass, strings, bass and drum kit). Instrument tones are baked into short
  buffers once and replayed at pitch.
  - **Menu:** a lilting C-major waltz (47 s loop, two arrangements that
    alternate).
  - **Garden:** an F-major tune at 112 bpm: a 4-bar intro, then an 86 s loop
    with a sly D-minor "zombies tiptoe in" section and a sunny bridge, with
    small random variations each time round.
  - **Dynamic waves:** the garden theme has three layers on one bar clock.
    A big wave brings in a driving kit, brass stabs and a busier bass; the
    final wave adds a frantic xylophone line, tremolo strings and
    four-on-the-floor drums. They change on bar lines and fall back once the
    lawn is clear.
  - **Victory** (about 11 s, a brass and clarinet fanfare) and **defeat**
    (about 8 s, a mopey, sagging reed with a "wah" tuba) start the moment the
    level is decided.
  - **Pause** muffles the music and ambience (low-pass and quieter) instead
    of stopping them.
- **Garden ambience:** gusting wind that sweeps across the stereo field,
  rustling leaves on strong gusts, and five kinds of birds (two-note calls,
  trills, warbles, sparrow chirps and a distant dove). Fewer, calmer birds at
  dusk.
- **Effects:** planting, every plant's attack (the Blaster's wet "pthoo", the
  dew's sticky flick and splat), impacts, bites, thorn pricks, the balsam's
  rising fuse and its pop-and-scatter burst, Lantern energy, bud pickups,
  plant and zombie defeats, the shovel, wave warnings, and UI taps, panels,
  switches and sliders.
- **Zombie voices:** each zombie has its own voice and footsteps. The
  Wanderer groans and mumbles and shuffles a boot and a slipper; the Diva
  hums, sighs and scoffs, clicks along in heels, and stomps when she is
  furious.
- **The Diva's scream:** when her wig flies off she lets out an
  exceptionally dramatic operatic shriek (a rising, wavering, cracking wail
  with a breathy gasp), and the wig lands with a soft "flump" at the moment
  it actually touches the lawn.
- **No noise walls:** each sound comes in several variations with slight
  random pitch, repeats of the same sound are rate-limited, the total number
  of voices is capped, only one zombie mumbles at a time, and footsteps thin
  out in a crowd.
- **Volumes:** separate music and effects sliders and a mute switch, in the
  sound settings (level select and pause menu). The speaker button or `M`
  mutes everything. Settings are saved in `localStorage`
  (`sprout-siege:audio`), and an older saved mute carries over.
- **iPhone:** sound starts on the first touch, click or key, as mobile
  browsers require: the audio context is created and resumed inside that
  gesture, and a silent buffer is played to unlock iOS. If iOS suspends it
  (a call, the phone locked, the app in the background) it is resumed on the
  next touch. Only standard nodes are used (no ConvolverNode), with a
  fallback where stereo panning is missing.
- **Budget:** about -20 dBFS at calm with peaks under -6 dBFS; the music
  uses at most about 25 voices and under 100 new nodes a second.

## Controls

| Action | Touch / mouse | Keyboard |
|---|---|---|
| Collect a bud | Tap it, or swipe across buds | Enter on its tile |
| Pick a seed | Tap its card | `1`–`5` (in tray order) |
| Plant | Tap an empty tile | Arrows / WASD, then Enter |
| Put the seed back | Tap the card again, or outside the lawn | `Esc` |
| Dig up a plant | Shovel card, then tap the plant | `Q`, then Enter on its tile |
| Pause / resume | Pause button | `P` or `Esc` |
| Sound on / off | Speaker button | `M` |
| Volumes | Sound button on the level select, or the pause menu | |

## Debug mode

Add `?debug` to the address (for example `http://localhost:5173/?debug`) to
show a small **Debug** panel at the right edge of the screen, out of normal
play:

- **Zombie** (`Z`): one zombie in a random lane; **All lanes** (`Shift+Z`);
- **Diva** (`D`): a Diva in a random lane;
- **+100** (`E`): Bloom Energy;
- **Skip** (`N`): ends the preparation or the current calm spell;
- **Win** / **Lose**: ends the level on the spot;
- **Unlock**: opens every level;
- a live line with the wave state and the number of zombies out.

## Balance

`npm run balance` plays every level with simulated players and prints a
report (`--seeds=20`, `--level=level-3`, `--profiles=casual` to narrow it).
The players tap buds after a reaction delay (and miss some), guard any row
a zombie walks into, build Lanterns up to a target, then add Seed Blasters
row by row:

- **lazy:** slow, misses 40% of buds, 3 Lanterns, one Blaster per row;
- **casual:** a first-time player, 5 Lanterns, two Blasters per row;
- **good:** quick, 8 Lanterns, three Blasters per row, and it uses the
  earned plants: a Thorn Bastion in front of a busy row, a Sticky Dew in
  every row, and a Burst Balsam in front of a cluster (or a raging Diva). It
  counts a Diva as a double threat.

Each level is played with only the plants earned before it (level 4 has all
five). Wins over 10 runs each:

| Level | Lazy | Casual | Good |
|---|---|---|---|
| 1 First Sprouts | 5 | 10 | 10 |
| 2 Busy Borders | 2 | 10 | 10 |
| 3 Garden Party | 0 | 9 | 10 |
| 4 Golden Hour | 0 | 6 | 10 |
| 5 The Great Shamble | 0 | 6 | 10 |

The tests check the key points of this curve on fixed seeds, and that
arrivals in real play keep the fairness rules above.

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
npm run balance    # simulated players on every level (see Balance)
```

Add `?debug` to the address for the debug tools (see Debug mode).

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
- **Lantern Blooms:** shared geometry, like every plant. The glow is
  material values per plant (no extra lights), and the charge-up motes and
  release sparkles come from two shared instanced particle pools.
- **A late-game lawn** (10 Lantern Blooms, 20 Seed Blasters, zombies
  fighting, buds in the air) takes about 0.6 ms of game logic per frame and
  draws about 250 calls and 1M triangles per frame. Frames that refresh the
  shadow map add about 80 calls. Measured in a desktop browser.
- **Screens, banners and the wave meter** are plain HTML and CSS over the
  canvas, and touch the DOM only when what they show changes.
- **Backgrounding:** the game pauses by itself when the tab is hidden or the
  phone is locked.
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
  core/                  Game loop (on-demand shadows, adaptive DPR), event bus, events, System,
                         SystemGroup (systems that pause together)
  game/
    createBattlefield.ts Builds every battle system into one pausable group; full reset per level
    LevelSession.ts      Menu → playing ⇄ paused → won / lost; start, restart, next, menu, saving
  levels/
    types.ts             LevelDefinition / WaveDefinition contracts
    levels.ts            The five levels: waves, energy, sky rate, crowd limit, scene, tips
    WaveDirector.ts      Preparation, waves, fair lanes and gaps, big-wave warnings
    ProgressStore.ts     Unlocks, best flowers, wins and plays, saved in localStorage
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
    PlantProduction.ts   Plants that make energy: charge-up glow, golden motes, release, timing
    budArt.ts            Bud body, floating petal and glow texture geometry
  audio/
    AudioEngine.ts       Web Audio: unlock on first gesture, rate limits, mute
    sfx.ts               Synthesised combat, energy, planting, wave, level and result sounds
  plants/
    types.ts             PlantSpecies / PlantModel contracts (incl. combat stats and hooks)
    PlantRegistry.ts     Species catalogue (index.ts registers Seed Blaster and Lantern Bloom)
    PlantSystem.ts       One plant per tile, facing, picking, poking, shadows, events
    PlantPlacement.ts    Arm a seed → ghost preview → tap to plant / refuse
    PlantModelBase.ts    Growth, pokes, moods, alert → wind-up → recoil, flinch, wilt, defeat
    portrait.ts          Renders a species to a PNG for its seed card
    parts/               Reusable: leaf generator, blossom, FlexStem (skinned), CartoonEyes, soil mound
    species/seedBlaster.ts  The Seed Blaster model, rig, animation, bite patches, wilting
    species/lanternBloom.ts The Lantern Bloom model, rig, glow, release, paper tears, wilting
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
  geometry/Mesher.ts     Builds an indexed geometry vertex by vertex (colours, morph targets)
  geometry/primitives.ts   Tapered capsules, ragged cuffs, ellipsoid placement
  render/portrait.ts     Offscreen renders for cards and art review
  render/screenTarget.ts Finds the 3D point behind a HUD element (where buds fly to)
  debug/fieldClearance.ts  Proves decorations never cover a tile
  ui/
    Hud.ts / EnergyCounter.ts / SeedTray.ts   Event-driven HUD, energy counter, seed cards
    WaveMeter.ts         Compact wave progress bar with big-wave flags, and the pause button
    Banner.ts            Centre-screen announcements and edge glows
    LevelAnnouncer.ts    Which banner, tip and sound goes with each level and wave event
    LevelSelect.ts       The title screen: level cards, flowers, unlocks, reset
    levelArt.ts          The painted scene on each level card (SVG)
    PauseMenu.ts, ResultScreen.ts, ModalScreen.ts   Pause, victory and defeat screens
    SoundSwitch.ts       The mute switch (remembered)
    DebugPanel.ts        The ?debug tools
    icons.ts, screens.css  Flat SVG icons; styles for the screens, banners and wave meter
scripts/balance.ts       Balance report with simulated players
tests/support/autoplay.ts  The whole game minus renderer and DOM, plus the simulated players
tests/                   Grid maths, tile records, baking, ribbons, clearance, events,
                         Seed Blaster model, plant system rules, Wanderer model,
                         enemy movement (centring, frame-rate independence, removal),
                         combat (hit counts, lanes, sweeps, bite timing, tile freeing,
                         no double damage, five lanes, 12–144 fps, defeat cleanup),
                         economy (bank, pay-after-planting, refusals, regrow timing,
                         bud schedule, expiry, collection, flight, picking),
                         levels and the wave director (timing, fairness, warnings,
                         crowd limit, pausing), the level flow (pause freezes everything,
                         win and loss rules, full resets, unlocking, saving), the
                         Lantern Bloom (model, animation, production timing), balance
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
- **Energy plants:** a species with `production: { amount, interval, charge }`
  gets the whole cycle from `PlantProduction` (timing, charge-up, motes,
  release, sound, pausing). Its model only has to show `setEnergy(level)`,
  play `produce()` and mark a release point.
- **Other energy sources:** `buds.release(origin, { value, near })` pops a
  bud out of a point (as Lantern Blooms do), `buds.spawn({ x, z })` drops one
  from the sky, and `bank.earn(n)` adds energy directly.
- **Economy events:**
  - `energy:changed` (balance, delta, reason);
  - `bloom:spawned`, `bloom:collected`, `bloom:banked`, `bloom:expired`;
  - `seed:purchased`, `seed:refused`, `seed:ready`, `plant:produced`.

  The default tuning numbers live in `ECONOMY_CONFIG` in `config.ts`; each
  level sets its own starting energy and sky rate.
- **New levels:** add a `LevelDefinition` to `levels/levels.ts`: its waves
  (`delay`, `enemies` as species and counts, `spacing`, `big`), starting
  energy, sky rate, preparation time, crowd limit, scene, colours and tips.
  The level select, wave meter, unlocking and saving pick it up by
  themselves, and the tests check every level against the fairness rules.
- **Mixed waves and bosses:** a wave's `enemies` lists species in order, so
  new zombie types mix into waves by id, and a boss is a tough species at the
  end of a final wave. The win rule already waits for every enemy to be
  defeated.
- **New environments:** the battle doesn't know about the scenery:
  `createBattlefield` only takes the grid layout, the lanes and the layers.
  Each level also names a `scene` and `theme` colours (used by its card), so
  levels can pick their own backyard the same way.
- **Level and wave events:** `session:state`, `level:started`,
  `level:ending`, `level:won`, `level:lost`; `wave:incoming` (a big wave's
  warning), `wave:started`, `wave:allArrived`. The screens and the announcer
  only listen to these.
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

`window.sproutSiege` exposes the game, layout, model, the battlefield
(`field`) and its systems (plants, placement, enemies, combat, projectiles,
effects, bank, shop, buds, production), the level `session`, `progress`,
`director`, `levels`, the screens (`levelSelect`, `pauseMenu`, `results`,
`banner`, `waveMeter`), audio, counter, environment and `checkClearance()`
for console debugging, plus two close-up renderers for art review:
`portrait(id, size, orbit)` and `enemyPortrait(id, size, orbit, gait)`.
