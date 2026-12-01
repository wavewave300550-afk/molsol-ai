# Elemental Arts — Minecraft Bedrock Add-on (v1.0.0)

Master the elements. Elemental Arts is built to hold **44 elements across eight ranks**
(Common → Uncommon → Rare → Super → Epic → Ultra → Legendary → Mystic). Each element has
**four arts and one ultimate**. This first version awakens **Earth**. The other 43 are
already in the Codex, along with their ranks, prices and fusion recipes, but they stay
sealed until they are implemented.

![Earth models and icons](docs/showcase.png)

**Download:** [`dist/Elemental_Arts_v1.0.0.mcaddon`](dist/Elemental_Arts_v1.0.0.mcaddon). Open the file on a device with Minecraft installed and it imports both packs.

## Requirements

| | |
|---|---|
| Minecraft Bedrock | **1.21.130 or newer** (works on current 1.26.x). Windows, mobile, consoles, dedicated servers |
| Experiments | **None.** Only stable Script API modules are used |
| Script API | `@minecraft/server` **2.4.0** · `@minecraft/server-ui` **2.0.0** |

Turn on the **Elemental Arts** behavior pack in your world. Its resource pack is linked as a dependency and turns on with it.

## How to play

1. **First join:** you receive the **Elemental Codex**. If you lose it, craft a new one from a Book and a Cobblestone, or type `/elemarts:codex`.
2. **Use the Codex** and choose your **free starter element**. The five starters are Earth, Water, Wind, Fire and Plant; in this version only Earth can be chosen.
3. Your **five Earth arts** appear on your hotbar. They can't be dropped or stored, and you keep them when you die. Arrange them however you like.
4. **Cast** by selecting an art and using it: tap or hold on touch screens, right-click on PC, left trigger on a controller. If you point at a block or a mob while casting, the art still fires, and chests, doors and villager trades don't open by accident.
5. **Cooldowns** appear in two places: a radial sweep on each hotbar icon, and a compact bar above the hotbar, for example `EARTH II | 1 | 2 3.4s | 3 | 4 | ★ 72%`.
6. **Ultimate charge (★)** fills when your arts land, when you take hits, and slowly over time. At 100% you can unleash the ultimate. In Creative mode it stays full.

The Codex also has an **Arts** page where you can read every art and cast it straight from the menu. It's useful on small screens.

### Progression

| Action | Currency | Cost |
|---|---|---|
| Starter element | — | Free (once) |
| Buy an element | Diamonds | 8 · 16 · 24 · 32 · 40 · 48 · 56 · 64 (Common → Mystic) |
| Evolve Stage I→II→III→IV→V | Diamonds | Common: 3 · 6 · 10 · 16 (higher ranks ×1.5 … ×5) |
| Fuse two owned elements | Emeralds | 12 · 20 · 28 · 36 · 44 · 52 · 64 (Uncommon → Mystic) |

Each evolution stage adds **+12% damage and −6% cooldowns**, plus these unlocks:

| Stage | Unlock |
|---|---|
| III | Lithic Armor gains a 3rd ward and thicker plating |
| IV | Boulder Cannon splinters into 3 shards; Rupture forks into three fault lines; Grasp crushes longer |
| V | Continental Collapse covers a wider area and drops 8 meteors; Lithic Armor lasts 15 s |

Fusion keeps both of the elements you combine.

**Slash commands** (no cheats needed): `/elemarts:codex` opens the Codex and replaces it if it's missing. `/elemarts:arts` puts your arts back on the hotbar.

**Settings** (in the Codex) let each player turn off the cooldown bar, camera shake, or the cinematic titles and screen flashes. The Settings page also has a confirmed **reset progress** option.

## Earth — heavy attacks, defence, battlefield control

| # | Art | What happens | Damage (Stage I) | Cooldown |
|---|---|---|---|---|
| 1 | **Boulder Cannon** | Tears a magma-veined boulder out of the ground in front of you; it rises, then fires along your aim with a dust and pebble trail and explodes on contact | 10 direct + 6 splash, knockback, slow | 6 s |
| 2 | **Tectonic Rupture** | You stomp. A glowing fault line rips forward and 9 jagged spires burst up in sequence, launching enemies. For 1.5 s the spires shove enemies aside like a wall, then sink back into the ground | 7 + knock-up, Slowness II | 9 s |
| 3 | **Lithic Armor** | Stone plates fly up out of the ground and lock around you: chest plate, pauldrons, tassets, a glowing halo and orbiting wards. You get Resistance II and plating. Each hit you take knocks off a ward and lashes the attacker. **Use it again** to detonate | Reflect 3; shatter 5 + 2 per remaining ward | 22 s |
| 4 | **Earthen Grasp** | A giant articulated stone hand erupts under the creature you're looking at (with aim assist). It lifts the target, clenches its fist, crushes three times and slams it into the ground | 4 + 3×3 + 9 slam, + 5 splash | 14 s |
| ★ | **Continental Collapse** | Twin rune sigils, then six glowing faults. Two rings of tectonic plates thrust up and lift every enemy into the air. Molten meteors form overhead, then the plates and meteors all crash down at once in a huge shockwave, followed by aftershock spires | 6 + 14 + 8 per meteor, + 4 aftershocks | 30 s + full ★ |

**No terrain is ever modified.** Every rock, spire, hand and plate is a temporary effect entity. The world ends up exactly as it was.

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

The Codex lists every recipe. Elements other than Earth show as *Sealed*, and the shop and Fusion Altar politely refuse them for now.

## Under the hood

- **Persistent player data:** owned elements, stage, ultimate charge, settings and stats are stored as one versioned JSON dynamic property per player. It has migrations built in and is saved immediately after purchases and evolutions.
- **Modular architecture:** adding an element means adding one folder in `src/elements/<name>/` and one `registerElement(...)` call.
  - `core/`: coroutine scheduler, persistence, cooldowns, combat, ultimate charge, effects, effect entities, terrain queries, inventory economy.
  - `elements/`: the 44-element catalog, the element registry, and the Earth module.
  - `systems/`: casting input, progression, HUD, onboarding, art items, commands.
  - `ui/`: the Codex forms.
- **Choreography:** each art is a generator routine that runs on a shared scheduler. Its `finally` block always removes the art's effect entities, whether the art finishes normally, its caster leaves, or it errors. A sweeper also removes any stray effect entity, for example one left over after a world closed mid-cast.
- **Visuals:** about 420 rotated cubes across 7 custom models, all using one 256×256 atlas. Glowing magma veins and runes use `entity_emissive_alpha`. There are 26 keyframed animations, with property-driven controllers and per-instance Molang variation. 22 layered particle effects cover debris with collision and bounce, dust, embers, shockwaves, ground cracks and rune sigils.
- **Sound:** 25 sound events (30 OGG files) are synthesized procedurally: layered sub thumps, rock crackle, resonant stone knocks and convolution reverb. They're EQ'd so the impacts still land on phone speakers.
- **Mobile performance:** effect entities never collide or tick AI. Peak load is about 26 entities, during the ultimate. Particle bursts are capped, and textures are small.

## Validation performed

| Check | Result |
|---|---|
| TypeScript strict type-check against the official `@minecraft/server` 2.4.0 / `server-ui` 2.0.0 typings | ✅ 0 errors |
| Minecraft Creator Tools `validate` (folder and the packaged `.mcaddon`) | ✅ 0 errors, 0 warnings |
| Cross-reference check (`tools/check_refs.py`): every particle, sound, entity, animation, bone, icon and lang key the scripts use exists | ✅ |
| Headless smoke test (`npm test`): the compiled scripts run against a strict engine mock that checks every ID against the pack files; 20 end-to-end checks (onboarding, starter pick, all five arts, cooldowns, armor wards and recast, the grasp lift and slam, the full ultimate, evolution, 44-element browsing, commands, cleanup when a player leaves) | ✅ 20/20 |

**Not yet verified in a running game.** Running the add-on in Minecraft from this environment would require accepting the Minecraft EULA, which is your call. To do it yourself, run `npx -y @minecraft/creator-tools@latest eula`, or just import the `.mcaddon`. Things worth checking in game:

- How the emissive glow looks.
- Whether a single tap casts an art on touch screens (holding always works, and the Codex **Arts** page is a fallback).
- How closely the Lithic Armor shell follows a player who's sprinting.

## Building from source

```bash
npm install                 # TypeScript + official typings
npm run build               # regenerate textures, models, particles, animations, sounds, data + compile scripts
npm run check               # type-check + cross-reference check
npm test                    # headless smoke test
npm run package             # dist/Elemental_Arts_v1.0.0.mcaddon
```

The asset generators (`tools/gen_*.py`) need Python 3 with numpy and Pillow, plus ffmpeg with libvorbis. `tools/preview.py` and `tools/render_showcase.py` render models and posed animation frames without the game.

```
elemental-arts/
├─ src/                      TypeScript sources (compiled into the behavior pack)
├─ packs/behavior_packs/     entities, items, recipe, compiled scripts
├─ packs/resource_packs/     models, textures, animations, particles, sounds, UI icons
├─ tools/                    procedural asset generators, checks, packager
├─ test/                     engine mocks + smoke test
├─ docs/showcase.png
└─ dist/Elemental_Arts_v1.0.0.mcaddon
```
