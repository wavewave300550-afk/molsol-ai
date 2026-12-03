# Tomebound

A single-player, browser-based 3D isometric action dungeon crawler where **grimoires are the only weapons**. A mage fights with a spellbook that floats beside them: it turns its pages, flares when spells are cast and lights the way through dark places.

This folder holds the first playable foundation:

- **The Sanctum**: a floating hub platform above a cloud sea with a dimension portal, a grimoire altar and training dummies.
- **One playable mage** with smooth movement, procedural animation, a three-hit bolt combo, two skills and a dodge with invulnerability frames (two charges).
- **The Sunken Athenaeum**: a test dimension with three sealed encounter rooms (Gloomlings, Tomeguards and Inkwraiths, two waves each) and a three-phase boss, **The Archivist**.
- Real-time combat with hit-stop, knockback, stagger, telegraphed enemy attacks, health, heal drops, flow-field enemy pathing and collision.
- Keyboard and mouse, gamepad, and touch controls (floating joystick, drag-to-aim buttons).
- Procedural stylised models, textures, VFX, sound effects and adaptive music. There are no external art or audio assets.

## Running it

Requires Node 20.19+ or 22.12+.

```bash
cd tomebound
npm install
npm run dev        # http://localhost:5173 (also reachable from a phone on the same network)
```

Other scripts:

| Script              | What it does                                            |
| ------------------- | ------------------------------------------------------- |
| `npm run build`     | Type-checks, then builds a static site into `dist/`     |
| `npm run preview`   | Serves the production build                             |
| `npm test`          | Unit tests (level parsing, collision, path-finding)     |
| `npm run typecheck` | TypeScript only                                         |

`dist/` uses relative paths, so it can be uploaded to any static host (GitHub Pages, itch.io and so on).

URL flags for development: `?play` skips the title screen, `?dungeon` jumps straight into the test dimension, and `?fps` shows a frame counter.

## Controls

| Action          | Keyboard / mouse        | Gamepad   | Touch                                  |
| --------------- | ----------------------- | --------- | -------------------------------------- |
| Move            | WASD / arrow keys       | Left stick | Floating joystick (left half)          |
| Aim             | Mouse                   | Right stick | Drag the attack or skill button       |
| Arcane Bolt     | Left mouse / J (hold)   | X / RT    | Large button (hold)                    |
| Rune Lance      | Right mouse / Q / K     | Y / LB    | Lance button                           |
| Arcane Nova     | E / L                   | B / RB    | Nova button                            |
| Dodge           | Space / Shift           | A         | Swirl button                           |
| Pause           | Esc / P                 | Start     | Pause button (top right)               |

If you don't aim, the bolt targets the nearest enemy in front of you, so a simple tap works on touch screens.

To travel, stand inside a portal's rune circle until it fills.

## Architecture

```
src/
  core/        Game (state machine, main loop, transitions), EventBus, Registry, Quality, math
  content/     Content types + registries; index.ts registers every definition
  grimoires/   Grimoire definitions (data: theme + spell loadout)
  spells/      Spell definitions (data + begin/release/cancel behaviour)
  enemies/     Enemy classes + EnemyDef factories
  bosses/      Boss classes + BossDef factories
  dimensions/  Dimension definitions (ASCII layout, spawn legend, theme)
  entities/    Entity base, Player, Enemy base, HealOrb, TrainingDummy
  combat/      Damage pipeline (Combat) and pooled projectiles
  world/       World base, HubWorld, DungeonWorld, LevelParser, DungeonBuilder,
               CollisionMap, FlowField, props (Portal, Gate, Sky)
  models/      Procedural stylised models (mage, grimoire, enemies, boss)
  render/      Renderer + post-processing, camera rig, light pool, materials, textures
  fx/          Particles, ribbon trails, telegraphs, pooled effects
  input/       Unified keyboard, mouse, touch and gamepad input
  audio/       Synthesised SFX + generative music (Web Audio)
  ui/          HUD, menus, overhead bars, damage numbers, touch controls
```

Key ideas:

- **Data-driven content.** Grimoires, spells, enemies, bosses, dimensions and elements are plain definitions in registries (`content/registries.ts`). The engine only looks them up by id, and `content/index.ts` is the single place where they are registered.
- **Event bus.** Gameplay emits events (`damage`, `banner`, `boss:start`, `seals`, ...). UI, audio and stats listen, so the HUD never reaches into gameplay code.
- **Worlds.** `World` owns the scene and its systems: entities, collision, flow field, light pool, effects, telegraphs and projectiles. `HubWorld` and `DungeonWorld` add their own rules in `onUpdate`.
- **Stable shaders.** A fixed-size light pool, shared materials and a prewarm step (`World.prewarm`) compile every shader during the loading fade, so the first spell or enemy never stutters.
- **Mobile performance.** The quality preset is chosen per device, and render resolution adapts at runtime to frame time. Bloom renders at half resolution and particles are capped.

## Extending

### A new grimoire

1. Write its spells (see `spells/arcane.ts`). A spell is a `SpellDef` with timing data and `begin`, `release` and `cancel` callbacks that receive a `SpellContext` (world, caster, origin at the floating book, aim direction, target).
2. Create `grimoires/myGrimoire.ts` exporting a `GrimoireDef`: name, element id, a colour `theme` for the cover, trim, pages and glow, and a `spells` map for `primary`, `skill1` and `skill2`.
3. Register the spells and the grimoire in `content/index.ts`.
4. Set `game.equippedGrimoire` to the new id. A selection screen at the hub altar is the natural next step.

### A new element

Elements are ids on grimoires, spells and every `DamageInfo`. Register an `ElementDef` in `content/index.ts`. Element behaviour (resistances, reactions, status effects) belongs in a `DamageModifier` pushed into `Combat.modifiers`, which can rewrite damage before it is applied. Only the neutral `arcane` element exists for now.

### A new enemy

1. Build a model in `models/` (see `EnemyModels.ts`) or reuse one.
2. Subclass `Enemy` (`entities/Enemy.ts`). Implement `think(dt)` (AI) and `animate` (model) using the helpers `moveToward`, `faceToward`, `setState`, `stateTime`, `playerInCircle` and `world.telegraphs`. Spawn and death dissolves, stagger, knockback and heal drops are handled by the base class.
3. Export an `EnemyDef` (`{ id, name, create }`) and register it.

### A new boss

Subclass `Enemy` with `isBoss = true` (see `bosses/Archivist.ts`). Emit `boss:start` and `boss:end` for the HUD, then export and register a `BossDef`. A dimension uses the boss by its id.

### A new dimension

Create a `DimensionDef` (see `dimensions/sunkenAthenaeum.ts`):

- `layout`: ASCII rows. `#` is a wall, `.` is floor, `+` is a door that seals during encounters, `=` is the boss seal, `@` is the player start and `B` is the boss. `S` is a bookshelf, `o` a pillar, `c` a candelabra and `x` rubble.
- `spawns`: maps a letter to an enemy id and wave, for example `g: { enemy: 'gloomling', wave: 1 }`. Any room with enemy letters becomes a sealed encounter, and clearing every encounter breaks the boss seal.
- `theme`: fog, lights, floor and wall colours.

Register it, and the hub portal will lead to the first registered dimension. `tests/level.test.ts` shows how to validate a layout automatically.
