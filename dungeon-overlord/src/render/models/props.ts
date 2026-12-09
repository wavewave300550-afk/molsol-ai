// Dungeon environment props: room decor, the six Dungeon Core levels, traps, doors,
// the entrance, wall torches and clutter. Everything is procedural (no asset files).
//
// Conventions (1 unit = 1 tile, floor at y = 0):
// - createRoomDecor: origin = centre of the room footprint; spans x in [-w/2, w/2], z in [-h/2, h/2].
// - createCoreModel: origin = centre of the 3x3 core room.
// - createTrapModel / createDoorModel / createEntranceModel: origin = tile centre.
// - createDoorModel(axis): axis = direction of travel ('x' -> panel in the YZ plane).
// - createEntranceModel: opening faces +Z, the stairs climb toward -Z (up to ~1.6 tiles behind).
// - createWallTorch: origin at the foot of a wall face, the torch sticks out toward +Z.
// Each returns `lights` (LightSpec, relative to the group) for baking / real-time promotion,
// and update(dt, t) that must be called every frame for animation.
export { createRoomDecor, ROOM_ACCENT } from './props-rooms';
export { createCoreModel, CORE_TOP } from './props-core';
export { createTrapModel, createDoorModel } from './props-traps';
export { createEntranceModel, createWallTorch, createClutter } from './props-misc';
export type { ClutterKind } from './props-misc';
