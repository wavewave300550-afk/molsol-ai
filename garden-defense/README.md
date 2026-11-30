# Sprout Siege: garden environment prototype

First playable slice of a lane-based garden defense game in colourful cartoon
3D. This milestone covers **only the environment and the tile grid**. There
are no plants, enemies or combat yet. All art is original and built in code
(no imported models or textures).

- 5 × 9 lawn grid. Each row is a lane.
- The player's cottage sits on the left. A dirt road on the right is where
  enemies will come from; each lane has an opening in the curb where they
  step onto the lawn.
- Scenery: wooden picket fence, tree line, bushes, flower beds, rocks, grass
  tufts and soft shadows under bright, warm daylight.
- Tile feedback:
  - **Hover:** the tile lifts and brightens, a white frame glides to it, and
    its lane gets a faint highlight.
  - **Select (click or tap):** the tile pops, and bobbing golden corner
    brackets mark it.

## Run it

```bash
cd garden-defense
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build into dist/
npm run check      # type-check + unit tests
```

Node 22.18+ is needed (the tests run TypeScript directly with `node --test`).

## Controls

| Action           | Mouse / touch                   | Keyboard          |
| ---------------- | ------------------------------- | ----------------- |
| Highlight a tile | Point at it                     | n/a               |
| Select a tile    | Click or tap it                 | Enter / Space     |
| Move selection   | n/a                             | Arrow keys / WASD |
| Clear selection  | Click or tap outside the lawn   | Esc               |

The camera re-frames itself for any screen size. In landscape it shows the
house front, the whole lawn and the near side of the road. In portrait it
frames just the lawn.

## Layout

```
src/
  config.ts            Grid size, camera, render and interaction tuning
  main.ts              Wires everything together
  core/
    Game.ts            Renderer, scene, frame loop, system registry, resize
    EventBus.ts        Typed pub/sub
    events.ts          Event catalogue (tile:hover, tile:select, ...)
    System.ts          Per-frame update interface
  grid/
    GridLayout.ts      Pure cell ↔ world maths (unit tested)
    GridModel.ts       Tile occupancy for future plants (unit tested)
    GridView.ts        Tile meshes and their hover/select animation
    FieldBed.ts        Raised bed and stone curb with lane openings
    TileMarkers.ts     Hover frame and selection brackets
    TilePicker.ts      Pointer/touch → cell (ray vs. tile plane)
    GridInteraction.ts Hover/selection state, keyboard, events
  render/
    CameraRig.ts       Angled top-down camera that auto-fits the scene
    Lighting.ts        Hemisphere fill + sun with a fitted shadow camera
    SceneLayers.ts     environment / field / defenders / enemies / projectiles / effects / overlay
    materials.ts       Shared cel-shaded (toon) materials
    bakeStatic.ts      Merges static scenery to cut draw calls
  world/
    Environment.ts     Builds all scenery; exposes lane routes and camera focus
    HouseZone.ts       Player base (left)
    EnemyPath.ts       Road and per-lane routes (right)
    Scenery.ts         Fence, trees, bushes, flowers, rocks, grass
    Ground.ts          Vertex-coloured meadow
    BlobShadows.ts     Soft contact shadows (one instanced draw)
    AmbientMotion.ts   Idle sway for flowers and tree crowns
    props/             House, fence, plants and other prop factories
  theme/palette.ts     Every colour in one place
  ui/Hud.ts            DOM overlay driven only by events
```

## Where the next features plug in

- **Plants / defenders:** listen for `tile:select`, check
  `GridModel.isEmpty(cell)`, then `model.place(cell, plant)`. Put the mesh in
  `game.layers.defenders`, positioned with `layout.cellCenter(cell)`. Give
  plants a `System` for their behaviour.
- **Enemies:** `environment.lanes[row]` gives each lane a `spawn` point (past
  the road), an `entry` (lawn edge) and a `goal` (house side). Add enemy
  meshes to `game.layers.enemies`.
- **Projectiles and effects:** use `game.layers.projectiles` and
  `game.layers.effects`. To find a lane from a world position, use
  `layout.worldToCell(x, z)`.
- **Waves:** a `System` that spawns enemies on `environment.lanes` over time
  and emits new events (add them to `core/events.ts`).
- **UI:** the HUD only listens to the event bus. The camera keeps a band free
  at the top (`CAMERA_CONFIG.marginPx.top`) for a seed tray and resource
  counters.

For console debugging, `window.sproutSiege` exposes the game, layout, model,
view and interaction objects.
