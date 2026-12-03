import { describe, expect, it } from 'vitest';
import { parseLevel, reachable } from '../src/world/LevelParser';
import { SunkenAthenaeum } from '../src/dimensions/sunkenAthenaeum';

const level = parseLevel(SunkenAthenaeum.layout, new Set(Object.keys(SunkenAthenaeum.spawns)));

describe('Sunken Athenaeum layout', () => {
  it('pads ragged rows with void', () => {
    expect(level.width).toBe(Math.max(...SunkenAthenaeum.layout.map((r) => r.length)));
    expect(level.tiles).toHaveLength(level.width * level.height);
    expect(level.tiles[level.width * 1 - 1]).toBe('void');
  });

  it('has exactly one player start on a floor tile', () => {
    const starts = SunkenAthenaeum.layout.join('').split('@').length - 1;
    expect(starts).toBe(1);
    const s = level.playerStart;
    expect(level.tiles[s.ty * level.width + s.tx]).toBe('floor');
  });

  it('has one boss room behind a seal', () => {
    const bossRooms = level.rooms.filter((r) => r.markers.some((m) => m.ch === 'B'));
    expect(bossRooms).toHaveLength(1);
    const seals = level.gates.filter((g) => g.kind === 'seal');
    expect(seals).toHaveLength(1);
    expect(seals[0].rooms).toContain(bossRooms[0].id);
  });

  it('has the expected encounter rooms, each with first-wave enemies', () => {
    const encounters = level.rooms.filter(
      (r) => !r.markers.some((m) => m.ch === 'B') && r.markers.some((m) => SunkenAthenaeum.spawns[m.ch]),
    );
    expect(encounters.length).toBe(SunkenAthenaeum.roomNames?.length ?? 3);
    for (const room of encounters) {
      expect(room.markers.some((m) => SunkenAthenaeum.spawns[m.ch]?.wave === 1)).toBe(true);
      // every encounter room can be sealed by at least one gate
      expect(room.gates.length).toBeGreaterThan(0);
    }
  });

  it('every room is reachable from the start, and the boss only through the seal', () => {
    const start = level.roomOf[level.playerStart.ty * level.width + level.playerStart.tx];
    expect(start).toBeGreaterThanOrEqual(0);
    const all = reachable(level, start, true);
    expect(all.size).toBe(level.rooms.length);
    const withoutSeal = reachable(level, start, false);
    const boss = level.rooms.find((r) => r.markers.some((m) => m.ch === 'B'))!;
    expect(withoutSeal.has(boss.id)).toBe(false);
  });

  it('every enemy marker sits inside a room', () => {
    for (const m of level.markers) {
      if (!SunkenAthenaeum.spawns[m.ch]) continue;
      expect(level.roomOf[m.ty * level.width + m.tx]).toBeGreaterThanOrEqual(0);
    }
  });
});
