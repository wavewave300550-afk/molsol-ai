# Elemental Arts — Minecraft Bedrock Add-on (v1.1.0)

Master the elements. Elemental Arts is built to hold **44 elements across eight ranks**
(Common → Uncommon → Rare → Super → Epic → Ultra → Legendary → Mystic). Each element has
**four arts and one ultimate**. Two elements are awakened so far: **Earth** and **Water**.
The other 42 are already in the Codex, along with their ranks, prices and fusion recipes,
but they stay sealed until they are implemented.

![Water models and icons](docs/showcase_water.png)
![Earth models and icons](docs/showcase.png)

**Download:** [`dist/Elemental_Arts_v1.1.0.mcaddon`](dist/Elemental_Arts_v1.1.0.mcaddon). Open the file on a device with Minecraft installed and it imports both packs. It replaces v1.0.0, and existing progress is kept.

## Requirements

| | |
|---|---|
| Minecraft Bedrock | **1.21.130 or newer** (works on current 1.26.x). Windows, mobile, consoles, dedicated servers |
| Experiments | **None.** Only stable Script API modules are used |
| Script API | `@minecraft/server` **2.4.0** · `@minecraft/server-ui` **2.0.0** |

Turn on the **Elemental Arts** behavior pack in your world. Its resource pack is linked as a dependency and turns on with it.

## How to play

1. **First join:** you receive the **Elemental Codex**. If you lose it, craft a new one from a Book and a Cobblestone, or type `/elemarts:codex`.
2. **Use the Codex** and choose your **free starter element**: **Earth** or **Water**. Wind, Fire and Plant are still sealed.
3. Your **five arts** appear on your hotbar. They can't be dropped or stored, and you keep them when you die. Arrange them however you like.
4. **Cast** by selecting an art and using it: tap or hold on touch screens, right-click on PC, left trigger on a controller. If you point at a block or a mob while casting, the art still fires, and chests, doors and villager trades don't open by accident.
5. **Cooldowns** appear in two places: a radial sweep on each hotbar icon, and a compact bar above the hotbar, for example `WATER II | 1 | 2 3.4s | 3 | 4 | ★ 72%`.
6. **Ultimate charge (★)** fills when your arts land, when you take hits, and slowly over time. At 100% you can unleash the ultimate. In Creative mode it stays full.
7. **More elements:** buy the other starter for 8 Diamonds in the **Diamond Exchange**. Then use **Switch Element** in the Codex to swap which element's arts are on your hotbar. Each element keeps its own stage and ultimate charge.

The Codex also has an **Arts** page where you can read every art and cast it straight from the menu. It's useful on small screens.

### Progression

| Action | Currency | Cost |
|---|---|---|
| Starter element | — | Free (once) |
| Buy an element | Diamonds | 8 · 16 · 24 · 32 · 40 · 48 · 56 · 64 (Common → Mystic) |
| Evolve Stage I→II→III→IV→V | Diamonds | Common: 3 · 6 · 10 · 16 (higher ranks ×1.5 … ×5) |
| Fuse two owned elements | Emeralds | 12 · 20 · 28 · 36 · 44 · 52 · 64 (Uncommon → Mystic) |

Each evolution stage adds **+12% damage and −6% cooldowns**, plus these unlocks:

| Stage | Earth | Water |
|---|---|---|
| III | Lithic Armor gains a 3rd ward and thicker plating | Flow Step lands harder; Aqua Prison pulls from farther away |
| IV | Boulder Cannon splinters into 3 shards; Rupture forks into three fault lines; Grasp crushes longer | Water Jet lasts longer and ends in a pressure burst; Tidal Push sends a second wave; Flow Step chains twice; Aqua Prison holds 4 s |
| V | Continental Collapse covers a wider area and drops 8 meteors; Lithic Armor lasts 15 s | Ocean Dominion covers a wider area and heals you more |

Fusion keeps both of the elements you combine.

**Slash commands** (no cheats needed): `/elemarts:codex` opens the Codex and replaces it if it's missing. `/elemarts:arts` puts your arts back on the hotbar.

**Settings** (in the Codex) let each player turn off the cooldown bar, camera shake, or the cinematic titles and screen flashes. The Settings page also has a confirmed **reset progress** option.

## Water — pressure, sweeping waves, fluid movement, control

Every Water model is translucent, and its texture keeps scrolling, so the surfaces visibly flow. Spray, foam, mist, bubbles, splash crowns and ripples are layered on top as particles. Every Water art also puts out fires.

| # | Art | What happens | Damage (Stage I) | Cooldown |
|---|---|---|---|---|
| 1 | **Water Jet** | You channel a spiralling high-pressure stream for 1.4 s. It shoots out to 16 blocks, follows your aim, pulses with pressure waves, and sprays where it hits. Everything in the stream is battered and driven back | 1.5 per hit (every 0.15 s), pushback | 7 s |
| 2 | **Tidal Push** | A curling breaking wave rises in front of you and rolls 13 blocks forward. It carries every enemy in its path along with it, then crashes in a burst of spray. Walls break it early | 6 on contact + 4 crash splash | 10 s |
| 3 | **Flow Step** | A twisting riptide current carries you about 8 blocks, sweeping enemies aside and landing in a splash. You take no fall damage. **Use it again within 1.5 s** for a second dash | 2 pass-through + 3 landing | 8 s |
| 4 | **Aqua Prison** | The creature you aim at (with aim assist) is sealed inside a wobbling sphere of water, wrapped in three counter-rotating currents. The sphere lifts it, drowns it and drags nearby enemies in, then bursts | 2 + 1.6 every 0.5 s for 3 s, + 5 burst + 4 splash | 16 s |
| ★ | **Ocean Dominion** | A maelstrom opens and spirals every enemy inward. Four colossal tidal waves rise at the edge of the field and race to the centre, where they collide. A geyser erupts and launches everyone caught in it, turbulence spins them, and it all collapses into rain. Enemies are left waterlogged and you are healed | up to 1×4 + 7 + 12 + 1×3 + 5 | 30 s + full ★ |

## Earth — heavy attacks, defence, battlefield control

| # | Art | What happens | Damage (Stage I) | Cooldown |
|---|---|---|---|---|
| 1 | **Boulder Cannon** | Tears a magma-veined boulder out of the ground in front of you; it rises, then fires along your aim with a dust and pebble trail and explodes on contact | 10 direct + 6 splash, knockback, slow | 6 s |
| 2 | **Tectonic Rupture** | You stomp. A glowing fault line rips forward and 9 jagged spires burst up in sequence, launching enemies. For 1.5 s the spires shove enemies aside like a wall, then sink back into the ground | 7 + knock-up, Slowness II | 9 s |
| 3 | **Lithic Armor** | Stone plates fly up out of the ground and lock around you: chest plate, pauldrons, tassets, a glowing halo and orbiting wards. You get Resistance II and plating. Each hit you take knocks off a ward and lashes the attacker. **Use it again** to detonate | Reflect 3; shatter 5 + 2 per remaining ward | 22 s |
| 4 | **Earthen Grasp** | A giant articulated stone hand erupts under the creature you're looking at (with aim assist). It lifts the target, clenches its fist, crushes three times and slams it into the ground | 4 + 3×3 + 9 slam, + 5 splash | 14 s |
| ★ | **Continental Collapse** | Twin rune sigils, then six glowing faults. Two rings of tectonic plates thrust up and lift every enemy into the air. Molten meteors form overhead, then the plates and meteors all crash down at once in a huge shockwave, followed by aftershock spires | 6 + 14 + 8 per meteor, + 4 aftershocks | 30 s + full ★ |

**No terrain is ever modified, and no water blocks are ever placed.** Every rock, wave and sphere is a temporary effect entity. The world ends up exactly as it was.

## The 44-element roster

| Rank | Elements | Obtain |
|---|---|---|
| Common (5) | Earth, Water, Wind, Fire, Plant | Starters (one free; the rest can be bought later) |
| Uncommon (8) | Ice, Lightning, Metal, Sand, Magma, Steam, Poison, Crystal | Buy (Lightning, Metal, Crystal) or fuse (e.g. Earth + Fire = Magma) |
| Rare (8) | Light, Shadow, Sound, Magnetism, Storm, Blossom, Glacier, Mist | Buy / fuse |
| Super (7) | Plasma, Gravity, Spirit, Typhoon, Obsidian, Aurora, Quicksilver | Buy / fuse |
| Epic (6) | Solar, Lunar, Inferno, Phantom, Tempest, Abyss | Fuse |
| Ultra (5) | Void, Chaos, Starfall, Dragon, Eclipse | Buy (Chaos) / fuse |
| Legendary (3) | Time, Space, Genesis | Buy (Time) / fuse |
| Mystic (2) | Origin, Oblivion | Fuse |

The Codex lists every recipe. Elements other than Earth and Water show as *Sealed*, and the shop and Fusion Altar politely refuse them for now.

## Under the hood

- **Persistent player data:** owned elements, stage, ultimate charge (per element), settings and stats are stored as one versioned JSON dynamic property per player. It has migrations built in and is saved immediately after purchases and evolutions.
- **Modular architecture:** an element is one folder in `src/elements/<name>/` plus one `registerElement(...)` call. Water was added without changing how Earth works.
  - `core/`: coroutine scheduler, persistence, cooldowns, combat, targeting, ultimate charge, effects, effect entities, terrain queries, inventory economy.
  - `elements/`: the 44-element catalog, the element registry, and the Earth and Water modules.
  - `systems/`: casting input, progression, HUD, onboarding, art items, commands.
  - `ui/`: the Codex forms.
- **Choreography:** each art is a generator routine that runs on a shared scheduler. Its `finally` block always removes the art's effect entities, whether the art finishes normally, its caster leaves, or it errors. A sweeper also removes any stray effect entity.
- **Visuals:** about 1,030 rotated cubes across 13 custom models, 43 keyframed animations, and 43 layered particle effects.
  - Earth uses `entity_emissive_alpha` for glowing magma veins and runes.
  - Water uses `entity_alphablend`. Its render controller scrolls a vertically tileable atlas with `uv_anim`, which is how the surfaces flow.
  - The Water Jet reads its length and aim pitch from synced entity properties, so it bends to follow your aim smoothly.
- **Sound:** 41 sound events (47 OGG files) are synthesized procedurally. Earth uses thumps, rock crackle and stone knocks; Water uses Minnaert bubbles, turbulent hiss, splash bursts and rolling roars. Everything is EQ'd for phone speakers.
- **Mobile performance:** effect entities never collide or tick AI. The Water ultimate uses only 6 entities. Particle bursts are capped, and textures are small (128–256 px).

## Validation performed

| Check | Result |
|---|---|
| TypeScript strict type-check against the official `@minecraft/server` 2.4.0 / `server-ui` 2.0.0 typings | ✅ 0 errors |
| Minecraft Creator Tools `validate` (folder and the extracted `.mcaddon`) | ✅ 0 errors, 0 warnings |
| Cross-reference check (`tools/check_refs.py`): every particle, sound, entity, property, animation, bone, controller, render controller, icon and lang key resolves. Every animation vector is a `[x, y, z]` array. The manifest's script versions match the typings | ✅ |
| Headless smoke test (`npm test`): the compiled scripts run against a strict engine mock that checks every ID, property range and effect against the pack files; 28 deterministic end-to-end checks covering both elements, buying and switching elements, and cleanup | ✅ 28/28 |

**Not verified in a running game from this environment.** That would require accepting the Minecraft EULA, which is your call. Things worth checking in game:

- How the translucent, flowing water looks on your device.
- Whether a single tap casts an art on touch screens (holding always works, and the Codex **Arts** page is a fallback).
- How closely the Lithic Armor and the Water Jet keep up with a player who's sprinting.

## Changelog

**1.1.0**
- New element: **Water**, with Water Jet, Tidal Push, Flow Step, Aqua Prison and the Ocean Dominion ultimate. It can be chosen as a starter, or bought with Diamonds by Earth players.
- **Fixed** Content Log errors: `animation.elemarts.* | scale | unknown child schema option type`. Every scale, position and rotation keyframe is now an `[x, y, z]` array, and the build checks this.
- **Fixed** the v1.0.0 manifest. A packaging tool had silently raised the required Script API to 2.11.0 / 2.3.0, which needs Minecraft 1.26.60+. It is back to 2.4.0 / 2.0.0 (Minecraft 1.21.130+), and the build now refuses any mismatch.
- **Fixed:** in Continental Collapse, enemies that stopped being valid targets mid-ultimate could keep levitating. Every lifted enemy is now brought down.
- Earthen Grasp's aim assist moved into a shared targeting module, which Aqua Prison also uses.

**1.0.0** — First release: the core system and Earth.

## Building from source

```bash
npm install                 # TypeScript + official typings
npm run build               # regenerate textures, models, particles, animations, sounds, data + compile scripts
npm run check               # type-check + cross-reference check
npm test                    # headless smoke test
npm run package             # dist/Elemental_Arts_v1.1.0.mcaddon
```

The asset generators (`tools/gen_*.py`) need Python 3 with numpy and Pillow, plus ffmpeg with libvorbis. `tools/preview.py` and `tools/render_showcase.py` render models (including translucent water) and posed animation frames without the game.

Package with `npm run package`, not with Creator Tools' `exportaddon`. In Creator Tools 0.21, `exportaddon` rewrites the source manifests in place and raises the script module versions.

```
elemental-arts/
├─ src/                      TypeScript sources (compiled into the behavior pack)
├─ packs/behavior_packs/     entities, items, recipe, compiled scripts
├─ packs/resource_packs/     models, textures, animations, particles, sounds, UI icons
├─ tools/                    procedural asset generators, checks, packager
├─ test/                     engine mocks + smoke test
├─ docs/showcase*.png
└─ dist/Elemental_Arts_v1.1.0.mcaddon
```
