# Mythos Companions: a Minecraft Bedrock Add-on

![The Long, the imperial dragon](docs/images/long_hero.png)

Summon companions drawn from myth, legend and nature. This first release adds **001 · The Long (龍)**, the
Chinese imperial dragon. At your call it rises through golden clouds, then floats at your shoulder. You can ride it
across the sky, and it has five powers of its own.

**Install:** [`dist/Mythos_Companions.mcaddon`](dist/Mythos_Companions.mcaddon). Separate behaviour and
resource `.mcpack` files are in the same folder.

| | |
|---|---|
| Game version | Bedrock **1.26.60** or newer |
| Script API | `@minecraft/server` **2.11.0** and `@minecraft/server-ui` **2.3.0**, stable only |
| Experimental toggles | **None needed** |
| Languages | English, 简体中文 |

---

## Getting started

1. Open `Mythos_Companions.mcaddon` on a device with Minecraft. Both packs are imported.
2. In a new or existing world, activate the **Mythos Companions** behaviour pack. The resource pack is added
   with it.
3. When you first join, you receive two relics: the **Jade Seal of the Long** and the **Ruyi Scepter**.
   - Lost them? Use `/mythos:items`, or craft them.
   - Seal: gold, emerald, gold / emerald, diamond, emerald / gold, emerald, gold.
   - Scepter: a diagonal of gold, gold, emerald.
4. Use the Jade Seal. The Long answers.

## Controls

Every control works on touch screens, controllers and keyboards.

![Relics and power icons](docs/images/long_icons.png)

| Input | What it does |
|---|---|
| **Use the Jade Seal** | Summon The Long, or send it away |
| **Sneak + use the Jade Seal** | Open the **Celestial Codex** |
| **Use the Ruyi Scepter** | Unleash the selected power. During flight, it lands. |
| **Crouch** (each press) | Select the next power. This can be limited to "while holding the scepter", or turned off. |
| **Interact with your dragon** (the **Commune** button on touch) | Open the Codex. While holding the scepter, it unleashes the selected power instead. |
| **In flight** | Look to steer, move to fly, jump to climb. Sneak (dismount) or use the scepter to land. |

The status display above the hotbar shows:
- the selected power, as *n/5*;
- whether it is ready, or a cooldown bar with the seconds left;
- the readiness of all five powers;
- flight hints while riding.

A chime sounds when a power is ready again.

## The Long · 龍

- **Model:** a serpentine dragon with no wings. It has emerald-jade scales edged in gold, branching golden
  antlers, glowing golden eyes, long whiskers, a silver-white mane, a red spinal crest, and four five-clawed
  limbs. The tail is plumed and finned, and a luminous **Dragon Pearl** floats before its jaws.
- **Rig and animation:** 79 bones and 366 cubes in three render layers: lit scales, unlit glow, and blended
  aura. Eleven animations ride on a continuous serpentine undulation, and the whiskers, mane and limbs move
  independently.
- **Companion behaviour:** the dragon floats behind your right shoulder, trailing mist and gold motes. During
  a power it leaves you and moves on its own.
- **Cinematic summon:**
  - Golden auspicious clouds and a celestial sigil spread around you.
  - Five karst peaks erupt from the ground, rocks and ancient coins begin to orbit, and low clouds roll in.
  - The Pearl appears first. Then the dragon spirals up through the clouds, coils around you, settles behind
    you and roars.
  - The clouds, peaks, rocks and coins are real 3D models, not just particles.
  - The first summon is filmed with an eased cinematic camera. Later summons play the same arrival without
    taking the camera, which you can change in the settings.
- **Audio:** every sound is synthesised for this add-on: guzheng phrases, bronze bells and gongs, wind, rain,
  thunder, roars, magic, and the ring of metal treasure. That is 32 sound events.

## Five powers

![The five powers](docs/images/long_abilities.png)

Each power plays out in stages: anticipation, execution, impact and recovery. Cooldowns start when a power
ends.

| # | Power | Cooldown | What happens |
|---|---|---|---|
| 1 | **Celestial Flight** | 15 s | The Long grows to 1.6× its size and swoops under you. Fly where you look: speed builds from 12 to 20 blocks a second while flying straight, and jumping climbs. Landing in mid-air gives you a gentle slow fall. |
| 2 | **Mountain Ascension** | 18 s | The dragon rears up and slams the earth. A line of seven ever-larger karst spires erupts toward the nearest enemy, and up to two branches of four reach toward others within 20 blocks. Each spire deals about 9–14 damage and hurls enemies skyward. |
| 3 | **Mandate of Heaven** | 40 s | The dragon soars up and calls a thunderstorm, circling beneath it with its body curved into the ring. Ten bolts of heavenly lightning fall: each enemy within 20 blocks is targeted once, and the remaining bolts strike the ground around you. Each bolt deals 10 damage and sets enemies alight, and rain sweeps in. |
| 4 | **Infinite Prosperity** | 5 min | A ritual around the raised Pearl: ancient coins, gold ingots and imperial treasures orbit and are drawn in. The Pearl then bursts into a fountain of **real items**: 5–8 gold ingots, 3–6 emeralds, 1–3 diamonds and 8–14 gold nuggets. |
| 5 | **Celestial Empire** (ultimate) | 2 min | A 14-second spectacle in five stages; see below. |

The **Celestial Empire** stages:
1. The dragon becomes colossal (3.2×) while a ring of eight monumental peaks erupts and the heavens open.
2. It coils about a giant radiant Pearl, with orbiting boulders and golden beams rising from every peak.
3. Everything charges into the Pearl as lightning strikes the peaks.
4. The Pearl bursts: lightning hits up to six enemies, and a 22-block shockwave deals 24 damage. You receive
   the Emperor's blessing: Regeneration II, plus Strength I and Resistance II for 30 s.
5. The empire sinks back into the earth.

Mandate of Heaven and Celestial Empire need about 8 blocks of open sky above you. Under a roof they decline
rather than break anything.

## Celestial Codex and settings

The Codex opens with sneak + Jade Seal, from your dragon's **Commune** button, or with `/mythos:codex`. It
holds:
- summon and dismiss;
- the abilities list, with each power's lore, cooldown and status, plus *Select* and *Use now* buttons;
- your relics;
- per-player settings:

| Setting | Options |
|---|---|
| Crouch to choose the next power | Always · Only while holding the Ruyi Scepter · Off |
| Status display | Smart (relics in hand, powers, changes) · Always · Off |
| Cinematic camera | Smart (first summon and the ultimate) · Always · Off |
| Camera shake | On · Off |

## Commands

None of these need cheats. Each also works by its short name (`/codex`, `/call`, `/power`…) unless another add-on uses that name.

| Command | |
|---|---|
| `/mythos:codex` | Open the Celestial Codex |
| `/mythos:call` · `/mythos:dismiss` | Call or dismiss your companion |
| `/mythos:power [1-5]` | Unleash the selected power, or power *n* |
| `/mythos:items` | Receive any relic you are missing |
| `/mythos:resetcooldowns` | Make every power ready (operators only) |

## In your world

- **Nothing is built or broken.** Every peak, spire, cloud, coin and storm is a temporary scenery entity, so
  no block is ever placed or removed. Scenery that a crash or an unloaded chunk leaves behind is removed as
  soon as it loads, and each piece also carries its own despawn timer.
- **Only hostile mobs are harmed.** Players, villagers, pets, animals and dropped items are never touched.
- **One companion per player**, owned by that player. Other players' dragons ignore you.
- **Persistent and tidy:**
  - Your selected power, cooldowns, settings and active companion survive leaving and rejoining. The dragon
    comes back quietly.
  - It follows you through dimensions and reappears if it is ever lost.
  - Dying interrupts a running power, and the cooldown still applies. The camera is always handed back.
- **Light on the server:** movement is velocity-driven, so clients interpolate smoothly. Orbiting scenery
  animates on the client, and work happens only while a companion is out.

---

## Building from source

Requirements:
- Node.js 22 or newer;
- Python 3.10 or newer, with `numpy` and `Pillow`;
- `ffmpeg` with libvorbis, needed only the first time sounds are synthesised (they are then cached in
  `.cache/audio`).

```bash
cd mythos-addon
npm install
npm test      # typecheck → build → validate → smoke test
```

| Step | Script | What it does |
|---|---|---|
| Typecheck | `npm run typecheck` | `tsc` against the official API typings |
| Build | `npm run build` | Generates the model, textures, animations, particles, audio, icons and language files. Compiles the scripts, writes `build/Mythos_BP` and `build/Mythos_RP`, and packages `dist/*.mcaddon` and `*.mcpack`. |
| Validate | `npm run validate` | Cross-checks every reference: geometry, bones, locators, textures, materials, render controllers, Molang properties, particles, sounds, items, recipes, translations, and the ids and text keys used by scripts |
| Smoke test | `npm run smoke` | Runs the compiled scripts under Node against a strict mock of the Script API, then plays a whole session (see below) |

The **smoke test** plays a full session:
- summoning, all five powers, and flight ended both ways;
- refusals, the Codex and its settings, every command, and crouch cycling;
- death, dimension changes, a lost entity, leaving and rejoining, and a second player.

It runs about 164 checks. The mock rejects anything the real API would refuse or that the packs don't define,
such as unknown sounds, particles, events or properties, out-of-range values, missing translations or Molang
variables, and touching removed entities. At the end, nothing may be left behind. Randomness is seeded:
`SMOKE_SEED=<n> npm run smoke` replays a run.

### Layout

```
src/
  main.ts                 wiring: events, ticking, registration
  core/                   the companion framework (shared by every future companion)
    companion.ts          lifecycle, ownership, motion, abilities, cooldowns
    manager.ts            one companion per player, sweeping, rejoin, dimensions
    controls.ts actions.ts commands.ts codex.ts hud.ts cinema.ts
    fx.ts combat.ts timeline.ts store.ts math.ts lang.ts
  companions/long.ts      001 · The Long: summon, follow, the five powers
  generated/constants.ts  ids shared with the packs (written by the build)
tools/
  build.py validate.py    pack generator and validator
  long_model.py long_anim.py vfx.py particles.py audio.py icons.py ui_icons.py lang.py
  mythkit/                geometry, animation, Molang and software-rendering toolkit
  smoke/                  strict Script API mock and the session scenario
```

### Adding a companion

A companion is a `CompanionDef` (`src/core/companion.ts`). It provides:
- an entity;
- named poses;
- a summon and a dismiss `Timeline`;
- `appear` (quiet re-creation) and `follow` (where to float);
- a list of `AbilityDef`s, each with an id, icon, cooldown and `start()` that returns a running ability.

The framework already handles ownership, input, the HUD, the Codex, commands, cooldowns, persistence, cleanup
and scenery. Register the new definition in `src/main.ts`, add its model and animations in `tools/`, and add
its text under `mythos.<id>.*` in `tools/lang.py`.

### Not verifiable outside the game

The packs pass the validator and Minecraft Creator Tools validation, and the scripts pass the smoke test. A
few things can only be judged on a device:
- how flight feels with each input method, including which way sideways input steers on touch;
- the cinematic camera framing in tight terrain;
- performance on low-end phones.
