# EPOCHFORGED — Minecraft Bedrock Add-on

History's geniuses reforged as anime-inspired, human-sized bosses. Each one fights with a
signature combat class, telegraphed multi-stage attacks, machines that visibly assemble,
phase transitions and a cinematic ultimate.

![EPOCHFORGED](docs/images/pack_icon.png)

**Install file:** [`dist/EPOCHFORGED.mcaddon`](dist/EPOCHFORGED.mcaddon). Open it on a device with Minecraft
and both packs (behavior + resource) are imported.

| | |
|---|---|
| Game version | Bedrock **1.26.60** or newer (`min_engine_version` 1.26.60) |
| Script API | `@minecraft/server` **2.11.0** (latest stable). No experimental toggles needed |
| Bosses | **001 Leonardo da Vinci** (Fighter / Inventor), **002 Thomas Edison** (Assassin / Electricity) |
| Size | about 1 MB (both packs, 78 original sound files included) |

![Bosses](docs/images/bosses.png)

---

## Playing

1. Import `EPOCHFORGED.mcaddon`, then turn on the **EPOCHFORGED** behavior pack for your world. The resource pack is
   added with it automatically.
2. Spawn a boss with its spawn egg (creative inventory, *Spawn Leonardo da Vinci* / *Spawn Thomas Edison*) or with
   `/summon epf:davinci` and `/summon epf:edison`.
3. Each boss plays an intro (it can't be hurt during it), shows its name card and a boss health bar, and then fights
   the nearest survival or adventure player within 40 blocks. Creative and spectator players are ignored.
4. Defeating a boss plays its defeat animation, then it drops loot and 300 XP.

**Accessibility:** `/scriptevent epf:settings reduced_fx on` turns off camera shake and bright white flashes for
everyone in the world (`off` turns them back on). The setting is saved with the world.

### Reading the attacks (telegraph language)

Every damaging attack has a wind-up animation, a sound cue and a ground marker before it lands:

* **A ring with a filling disc.** Damage lands on the whole circle when the fill reaches the edge.
* **A dotted lane.** A lunge, punch, charge, bolt or electric trail will go along that line.
* **A fan of dots.** A cone or arc attack, such as a slash, a roar or a volley.
* **Expanding ground rings** (aftershocks, Vitruvian pulse, generator pulses) only hit players on the ground.
  **Jump over them.**
* Colours: **red** = danger zone, **gold** = Leonardo's Vitruvian lances, **cyan** = Edison's electricity,
  **warm white** = Edison's bulb (blade lane, Blackout flickers).

Fairness rules built into the framework:
* **No single hit can take more than 55% of a player's maximum health**, so a full-health player is never killed in
  one hit.
* Damage scales with world difficulty (Easy ×0.65, Normal ×1, Hard ×1.3).
* In multiplayer the boss takes less damage from each hit, depending on how many players are fighting.
* Heavy attacks end in a **recovery window** where the boss takes extra damage (×1.15 to ×1.5).

---

## Boss 001 — Leonardo da Vinci (Fighter / Inventor)

An elegant close-to-mid-range duellist. His brass **mechanical left arm** telescopes, transforms and punches, and he
carries a drafting compass in his right hand. **450 HP.** Phase II starts at 60% health, Phase III (ultimate) at 30%.

| Ability | What happens | Counter |
|---|---|---|
| **Compass Slash** (basic) | Diagonal slash (5) then a lunging thrust (6) | Back off after the first slash |
| **Gear Backhand** (basic) | 170° mechanical sweep (7, heavy knockback) | Get behind him |
| **1. Mechanical Fist** | Adaptive combo. **Jab** with pistons extending (6) → **gear-crank hook** (6) → **telescoping overhead slam** (9). The forearm plates open, gears spin up, the fist grows ×1.8 and he vents steam. If you leave range he switches to a **telescoping long strike** (8, 8.5-block lane) and leads his aim at moving targets. From Phase II the slam sends out a jumpable aftershock ring (4). | Strafe out of the lanes; jump the aftershock; punish the slam's recovery |
| **2. Vitruvian Assault** | He rises into the Vitruvian pose. Four brass arms unfold from his back inside a glowing gold circle-and-square. Wave A lances along the 4 cardinal lines, wave B along the diagonals (7 each). From Phase II a third wave aims at players' positions. It ends with an expanding ring (5). | Stand between the gold lines; jump the ring |
| **3. Aerial Screw** | The mast and the helical linen sail unfold segment by segment and the rotor spins up. He lifts off, glides after you with a shadow marker under you, then locks a 4-block circle and dives fist-first (10 at the centre, 5 at the edge). From Phase II he drops spinning **gear bombs** while gliding (5). He kneels after landing (punish window). | Leave the big circle; dodge the marked gear-bomb landings |
| **4. Mechanical Lion** (Phase II+) | He sketches the lion in the air with glowing ink, then slams his palm down. The lion **assembles itself**: legs unfold, the gold mane fans out, its eyes light. It flanks you (pincer), **pounces** (marked lane and landing circle, 6), **swipes** (4) and once **roars**: its chest plates open to reveal golden lilies and it sprays petals (3 + Slowness II + Weakness). It has 60 HP, lasts 25 s, and falls apart into gears when destroyed. | Kill it (60 HP) or out-wait it; avoid the roar cone |
| **5. Armoured Chariot** (Phase II+) | His cone-shaped armoured tank assembles: 8 panels fold up, the turret rises, cannons slide out, scythes spin. It **charges** 3 times (4 in Phase III) along marked lanes (7). Then it fires a **radial cannon volley** of 8 arcing cannonballs, each with a marked landing circle (6). In Phase III it fires a second, offset volley. The chariot can't be damaged. | Sidestep the lanes; read the landing circles |
| **Ultimate — The Renaissance** (Phase III) | He leaps back, rises into the air and summons **floating blueprints** that fold up and turn into **two giant crossbows** (aimed bolts with marked lanes, 8) and **a 33-barrelled organ** (rotating triple rack firing 11-shot fan volleys, 4 each) while he conducts. Finale: a **Great Gear** five blocks wide drops from the sky onto a big marked circle (13), then he kneels exhausted. It repeats every 65 s in Phase III. | Move between lanes and fans; get out of the gear circle; punish the landing |

Also: a pirouette dodge (with brief invulnerability) when he is cornered or an arrow is about to hit him, an idle
"ponder" flourish when players keep their distance, a steam-burst **phase shift** at 60%, and a defeat in which his
mechanical plate falls off, he looks at his hand, smiles and dissolves into ink and paper.

## Boss 002 — Thomas Edison (Assassin / Electricity)

A playful, confident and very fast assassin who wields incandescent bulbs. **380 HP**, quicker cooldowns and more
dodges than Leonardo. Phase II starts at 60% health, Phase III (ultimate) at 30%.

| Ability | What happens | Counter |
|---|---|---|
| **Filament Jab** / **Spark Kick** (basic) | Double jab (3 + 5); spinning roundhouse with a spark ring (6) | Keep moving |
| **1. Incandescent Blade** | Low crouch with the bulb held like a dagger. A warm lane appears, aimed with a lead at moving targets. Then he **dashes 3–10 blocks in a few ticks** and stabs (7). The bulb **shatters** into glass and an electric burst (3 + Slowness). He shakes off the glass, **pulls a fresh bulb from his pouch** and flicks it on. That reload is your punish window. From Phase II: a feint pause, then a second strike from a new angle. | Sidestep the lane at the last moment; punish the reload |
| **2. Blackout** | He cups the bulb and snaps: the screen goes dark (Blindness) and he turns invisible. Then come **3, 4 or 5 strikes** (by phase). Each is announced by a **flickering bulb and buzz** where he will appear, often behind you. Then a flash, a stab (5) and darkness again. From Phase II he sometimes **feints** with a false flicker. It ends with the lights coming back and a theatrical bow. | Watch and listen for the flicker; step away from it |
| **3. Short Circuit** | 3 (Phase I) or 4 zig-zag **high-speed dashes** through your area (4 if he runs into you). Each dash leaves a crackling cyan trail. After a skid he **snaps his fingers** and the trails **discharge in the order they were drawn** (6 + Slowness). From Phase II the last dash closes the shape around you. | Get out of the drawn shape before the snap |
| **4. Electric Chair** (Phase II+) | He slaps the ground and cables race to your position. A **restraint rises from the ground** inside a marked circle (about 1.3 s to step out). If you stay, it clamps you in: 2 damage every 0.75 s for up to 4 s. **Mash JUMP to break free** (7 presses). Allies can also **smash it** (30 HP). Meanwhile Edison cranks a switch box and **takes 30% extra damage**. If the chair closes empty he shrugs. | Leave the circle, mash jump, or have allies punish him |
| **5. Overload** (Phase II+) | He flings 8 bulbs (10 in Phase III) into a ring overhead and conducts with finger snaps. The bulbs **strike one by one** onto marked circles (6). Then neighbouring bulbs **link into a web** of arcs that discharge along marked ground lines (5). Finally all the bulbs shatter. | Follow the strike order; leave the marked lines |
| **Ultimate — The Last Light** (Phase III) | His **generator assembles out of the ground**: the cabinet rises, panels and levers flip up, coils and cables uncoil, bulbs screw in. He backflips onto it and **sits casually with a glowing bulb raised**. The battlefield goes dark (Darkness) and the gauges climb through 3 charge stages for 7.5 s. Every 1.25 s the generator sends out a **jumpable pulse ring** (4). Edison is shielded while he sits, so **hit the generator**: every 25 damage (more in multiplayer) **breaks one of its 3 coils**. At the end he crushes the bulb for a **massive discharge** that hits everyone within 22 blocks: 15 × (coils left / 3), less with distance. **Break all 3 coils and it fizzles:** Edison is thrown off, **stunned and takes 50% extra damage**. It repeats every 65 s in Phase III. | Jump the pulses and break the coils |

Also: flicker sidesteps and a backflip dodge (both briefly invulnerable), blink repositioning, arrow evasion, a
bulb-toss taunt when you keep your distance, a "Eureka!" electric nova at 60%, and a defeat in which he sits down
cross-legged, watches his last bulb flicker out and vanishes in a final pop of glass and sparks.

![Machines](docs/images/arsenal.png)
![Key poses](docs/images/key_poses.png)
*(Pose previews come from the offline software renderer, which ignores root offsets, so seated and kneeling poses
look raised.)*

---

## Animation, effects and sound

* **Animation sets** for both bosses: idle (breathing, bounce), walk, run, two strafes and a backstep (driven by real
  ground speed), intro, basic attacks, dodges, every skill with **anticipation → execution → impact → recovery**,
  phase transitions, ultimates, defeat and idle flourishes. That is 26 actions for Leonardo and 31 for Edison, plus
  assembly, attack and disassembly animations for every machine.
* **Secondary motion runs all the time** on top of every action: cape halves in three segments, hair locks, the
  ponytail, tunic tails, the sash and the scroll case on Leonardo; the apron, chain, tools and pouch on Edison. It
  reacts to speed and falling. The gears spin faster during mechanical moves and in later phases.
* **Attachments unfold**, they never just appear: the four Vitruvian arms unfold one after another, the gold circle
  and square spring open with a small overshoot, the Aerial Screw sail extends, and the fist grows. Edison's bulbs,
  spare bulb and switch box show and hide in sync with each action.
* **24 custom particle effects** from one 128×128 atlas: flat ground telegraphs, electric arcs drawn as stretched
  segment quads (a whole bolt costs about 5 particles), glass shards with bounce, spinning gears, steam, ink, paper,
  embers, gold dust, lily petals, shockwaves, dust, smoke, afterimages.
* **48 original sound effects** (78 files with variations), all **synthesised from scratch** in `tools/sfx.py`:
  modal-synthesis metal clangs and glass shatter, Karplus-Strong lute motifs for Leonardo, arcs, discharges,
  filament pings, ratchets, rotors, the mechanical lion's roar, cannons, a crossbow twang and more. Every major
  ability has its own sound cue.

---

## Technical design

```
epochforged-addon/
├─ dist/EPOCHFORGED.mcaddon      <- importable add-on (BP + RP)
├─ src/                          <- TypeScript gameplay (Script API 2.11.0)
│  ├─ framework/                 <- reusable boss framework
│  │  ├─ boss.ts                 <- state machine, targeting, adaptive positioning, weighted ability choice,
│  │  │                             cooldowns, phases, dodges, invulnerability, predictive aim, defeat
│  │  ├─ action.ts               <- timelines keyed to animation events (hit frames match the visuals)
│  │  ├─ combat.ts               <- hit shapes (sphere, cylinder, capsule, sector, jumpable ring), damage caps
│  │  ├─ fx.ts                   <- telegraphs, arcs, particles, sounds, camera, titles, ground probes
│  │  ├─ summon.ts               <- owned machines/props, lifetime, chain binding, cleanup
│  │  └─ director.ts             <- registration, spawn/resume, ticking, hurt routing, orphan cleanup
│  ├─ bosses/davinci.ts, edison.ts  <- the two complete boss kits and their machines
│  └─ generated/anims.ts         <- animation ids and event ticks, generated from the animation sources
└─ tools/
   ├─ models/                    <- procedural models + textures (bosses, 9 machines/props)
   ├─ anim_dsl.py                <- pose-based keyframing with baked easing (in, out, snap, overshoot, cuts)
   ├─ anims_davinci.py, anims_edison.py, anims_summons.py
   ├─ vfx.py, sfx.py, icons.py   <- particles, synthesised sounds, pack icon and spawn eggs
   ├─ build.py                   <- generates both packs, compiles scripts, packages the .mcaddon
   ├─ validate.py                <- 55,000+ static cross-reference checks
   └─ smoke/                     <- strict mock of @minecraft/server and full-fight runtime test
```

* **Script-driven combat**: no vanilla melee AI. The boss brain moves with physics impulses (it keeps collision and
  gravity and auto-jumps over steps). Dashes, flights and leaps are scripted glides that stop at walls and follow
  the ground.
* **Animation sync**: synced entity properties (`epf:anim`, `epf:move`, `epf:phase`, `epf:state`...) drive the
  client animation controllers. Every action's hit frames come from event markers in the animation source, so the
  damage tick is the visual impact frame.
* **Adding a boss**: write a model plus an animation module, then subclass `Boss` with a `kit()` of abilities
  (range, phase, cooldown, weight, timeline) and `introAct / phaseAct / dodgeAct / defeatAct`. Call
  `registerBoss("ns:id", factory)` and the director does the rest. Machines extend `Summon` (or use `Prop`) and are
  cleaned up automatically.
* **Mobile performance**: one shared particle atlas; instant, short-lived particles; arcs and telegraphs as single
  quads; organ volleys and pellets simulated without entities; compact animation and geometry JSON (redundant
  keyframes pruned); textures 256 px or smaller; mono 22 kHz Vorbis audio.
* **Robustness**: bosses resume after a world reload without replaying the intro. Machines left over from an
  unloaded fight are removed. Chain-bound machines disassemble if their sequence ends early. Defeat clears
  Blindness and Darkness and frees captured players. If the engine refuses to seat a captured player, the Electric
  Chair pins them in place instead.

### Build and test

```bash
cd epochforged-addon
npm install    # @minecraft/server 2.11.0 typings, vanilla-data, TypeScript
npm test       # typecheck -> build -> validate -> smoke fight (about 15 s)
```
Requires Node 18+, Python 3 with Pillow and NumPy, and `ffmpeg` with libvorbis (for the sounds).

---

## Verification and limitations

**Passed automatically:**
1. **TypeScript `strict`** typecheck against the official `@minecraft/server` 2.11.0 typings.
2. **Minecraft Creator Tools 0.21.0 validation: 0 errors, 0 warnings.**
3. **`tools/validate.py`: 55,454 checks, 0 errors.** It covers manifests and dependencies; geometry (bones,
   parents, cycles, UV bounds, texture sizes); every client entity against its geometry, textures, animations,
   controllers, render controllers, part visibility, per-bone materials, locators, particles and sounds; every
   animated bone existing in its model; controller states and transitions; Molang sanity; sound files;
   behaviour-entity components against the vanilla component index; property ranges; loot tables; language keys;
   and every particle, sound, entity, effect, property and translate key that the compiled scripts use.
4. **Runtime smoke test** (seeded and reproducible; 16 different seeds all pass). It runs the compiled scripts
   against a strict API mock that fails on unknown IDs, out-of-range properties, writes during before-events, bad
   vectors or thrown errors. It plays full fights against both bosses: intros; 60-second free fights; **every
   ability in every phase**; the lion, chariot and invention life cycles; the phase transitions and ultimates
   triggered through damage; arrow dodging; Electric Chair capture, jump-mash escape and freeing by an ally;
   breaking generator coils (fizzle) versus the full discharge; the no-instant-kill cap; ignoring creative players;
   orphan cleanup; resume after reload; the reduced-effects switch; defeat, loot kill and summon cleanup.

**Not verified:** this environment has no Minecraft client, so the add-on has **not yet been played in the real
game**. A Bedrock Dedicated Server session could test it in-engine here, but that requires accepting the Minecraft
EULA first. Things worth checking in game:
* The exact feel of timings, knockback strength and damage numbers (all easy to tune in `src/bosses/*.ts`).
* How the `entity_emissive` material shows the glowing bulbs, the Vitruvian ring and the blueprints.
* Whether seating a captured player in the Electric Chair (`addRider`) works on every platform. The pin-in-place
  fallback covers it if not.
