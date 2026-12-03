/**
 * Parses an ASCII dimension layout into tiles, markers, rooms and gates.
 * Pure data (no three.js) so it can be unit-tested and validated.
 *
 * Rooms are flood-filled regions of walkable tiles separated by walls and
 * gates. A room that contains enemy markers becomes an encounter; the room
 * containing the boss marker becomes the boss arena.
 */

export type TileKind = 'void' | 'floor' | 'wall' | 'gate' | 'seal' | 'shelf';

export interface Marker {
  ch: string;
  tx: number;
  ty: number;
}

export interface Room {
  id: number;
  tiles: number[];
  /** Gate groups touching this room. */
  gates: number[];
  markers: Marker[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface GateGroup {
  id: number;
  kind: 'gate' | 'seal';
  tiles: number[];
  rooms: number[];
  /** True if the gate's tiles run horizontally (wall along X). */
  horizontal: boolean;
}

export interface ParsedLevel {
  width: number;
  height: number;
  tiles: TileKind[];
  roomOf: Int32Array;
  rooms: Room[];
  gates: GateGroup[];
  markers: Marker[];
  playerStart: Marker;
  props: Marker[];
}

const FLOOR_CHARS = new Set(['.', '@', 'o', 'c', 'x', 'B']);
const PROP_CHARS = new Set(['o', 'c', 'x', 'S']);

export function parseLevel(layout: string[], enemyMarkers: Set<string>): ParsedLevel {
  const height = layout.length;
  const width = Math.max(...layout.map((r) => r.length));
  const tiles: TileKind[] = new Array(width * height).fill('void');
  const markers: Marker[] = [];
  const props: Marker[] = [];
  let playerStart: Marker | null = null;

  for (let y = 0; y < height; y++) {
    const row = layout[y];
    for (let x = 0; x < width; x++) {
      const ch = row[x] ?? ' ';
      const i = y * width + x;
      if (ch === '#') tiles[i] = 'wall';
      else if (ch === '+') tiles[i] = 'gate';
      else if (ch === '=') tiles[i] = 'seal';
      else if (ch === 'S') {
        tiles[i] = 'shelf';
        props.push({ ch, tx: x, ty: y });
      } else if (FLOOR_CHARS.has(ch) || enemyMarkers.has(ch)) {
        tiles[i] = 'floor';
        if (ch === '@') playerStart = { ch, tx: x, ty: y };
        else if (ch === 'B' || enemyMarkers.has(ch)) markers.push({ ch, tx: x, ty: y });
        if (PROP_CHARS.has(ch)) props.push({ ch, tx: x, ty: y });
      } else if (ch !== ' ') {
        throw new Error(`Unknown layout character "${ch}" at ${x},${y}`);
      }
    }
  }
  if (!playerStart) throw new Error('Layout has no player start (@)');

  // flood-fill rooms over floor tiles
  const roomOf = new Int32Array(width * height).fill(-1);
  const rooms: Room[] = [];
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] !== 'floor' || roomOf[i] >= 0) continue;
    const id = rooms.length;
    const room: Room = { id, tiles: [], gates: [], markers: [], minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const stack = [i];
    roomOf[i] = id;
    while (stack.length) {
      const cur = stack.pop()!;
      room.tiles.push(cur);
      const cx = cur % width;
      const cy = (cur / width) | 0;
      room.minX = Math.min(room.minX, cx);
      room.maxX = Math.max(room.maxX, cx);
      room.minY = Math.min(room.minY, cy);
      room.maxY = Math.max(room.maxY, cy);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = ny * width + nx;
        if (tiles[ni] === 'floor' && roomOf[ni] < 0) {
          roomOf[ni] = id;
          stack.push(ni);
        }
      }
    }
    rooms.push(room);
  }
  for (const m of markers) rooms[roomOf[m.ty * width + m.tx]].markers.push(m);

  // gate groups: connected runs of gate / seal tiles
  const gateOf = new Int32Array(width * height).fill(-1);
  const gates: GateGroup[] = [];
  for (let i = 0; i < tiles.length; i++) {
    const k = tiles[i];
    if ((k !== 'gate' && k !== 'seal') || gateOf[i] >= 0) continue;
    const g: GateGroup = { id: gates.length, kind: k, tiles: [], rooms: [], horizontal: true };
    const stack = [i];
    gateOf[i] = g.id;
    while (stack.length) {
      const cur = stack.pop()!;
      g.tiles.push(cur);
      const cx = cur % width;
      const cy = (cur / width) | 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = ny * width + nx;
        if (tiles[ni] === k && gateOf[ni] < 0) {
          gateOf[ni] = g.id;
          stack.push(ni);
        }
        const r = roomOf[ni];
        if (r >= 0 && !g.rooms.includes(r)) g.rooms.push(r);
      }
    }
    const xs = g.tiles.map((t) => t % width);
    g.horizontal = Math.max(...xs) !== Math.min(...xs) || (g.tiles.length === 1 && isHorizontalSingle(tiles, g.tiles[0]));
    for (const r of g.rooms) rooms[r].gates.push(g.id);
    gates.push(g);
  }

  return { width, height, tiles, roomOf, rooms, gates, markers, playerStart, props };
}

function isHorizontalSingle(tiles: TileKind[], i: number): boolean {
  // a single gate tile in a horizontal wall has walls to its left/right
  const l = tiles[i - 1];
  const r = tiles[i + 1];
  return l === 'wall' || r === 'wall';
}

/** Breadth-first reachability check used by tests and dev validation. */
export function reachable(level: ParsedLevel, fromRoom: number, passGates: boolean): Set<number> {
  const seen = new Set<number>([fromRoom]);
  const queue = [fromRoom];
  while (queue.length) {
    const r = queue.shift()!;
    for (const gid of level.rooms[r].gates) {
      const g = level.gates[gid];
      if (!passGates && g.kind === 'seal') continue;
      for (const other of g.rooms) {
        if (!seen.has(other)) {
          seen.add(other);
          queue.push(other);
        }
      }
    }
  }
  return seen;
}
