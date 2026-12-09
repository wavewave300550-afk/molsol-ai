// Save / load: autosave + 3 manual slots in localStorage, plus portable save codes.
// localStorage can throw (private mode, sandboxed frames), so every access is guarded and
// an in-memory fallback keeps the session working.
import { migrate } from '../game/game';
import type { GameState, Settings } from '../game/types';
import { Cloud } from './cloud';

export const cloud = new Cloud();

const PREFIX = 'dungeon-overlord:';
const mem = new Map<string, string>();

function get(key: string): string | null {
  try {
    const v = localStorage.getItem(PREFIX + key);
    if (v !== null) return v;
  } catch { /* ignore */ }
  return mem.get(key) ?? null;
}

function set(key: string, value: string): boolean {
  mem.set(key, value);
  try { localStorage.setItem(PREFIX + key, value); return true; } catch { return false; }
}

function del(key: string): void {
  mem.delete(key);
  try { localStorage.removeItem(PREFIX + key); } catch { /* ignore */ }
}

export type SlotId = 'auto' | '1' | '2' | '3';
export const SLOTS: SlotId[] = ['auto', '1', '2', '3'];

export interface SlotInfo { slot: SlotId; wave: number; coreLevel: number; savedAt: number; monsters: number; bestWave: number }

export function saveSlot(slot: SlotId, s: GameState): boolean {
  s.savedAt = Date.now();
  const ok = set('save:' + slot, JSON.stringify(s));
  if (cloud.available) cloud.save(slot, s, exportCode(s));
  return ok || cloud.available;
}

/** Pull cloud saves that are newer than the local copies. Returns true if anything changed. */
export async function syncFromCloud(): Promise<boolean> {
  if (!(await cloud.init())) return false;
  const remote = await cloud.list();
  let changed = false;
  for (const r of remote) {
    if (!SLOTS.includes(r.slot as SlotId)) continue;
    const local = slotInfo(r.slot as SlotId);
    if (local && local.savedAt >= r.savedAt) {
      if (local.savedAt > r.savedAt + 1000) { const st = loadSlot(r.slot as SlotId); if (st) cloud.save(r.slot, st, exportCode(st)); }
      continue;
    }
    const st = importCode(r.code);
    if (!st) continue;
    st.savedAt = r.savedAt;
    set('save:' + r.slot, JSON.stringify(st));
    changed = true;
  }
  // upload local-only slots
  for (const sl of SLOTS) {
    if (remote.some((r) => r.slot === sl)) continue;
    const st = loadSlot(sl);
    if (st) cloud.save(sl, st, exportCode(st));
  }
  return changed;
}

export function loadSlot(slot: SlotId): GameState | null {
  const raw = get('save:' + slot);
  if (!raw) return null;
  try { return migrate(JSON.parse(raw)); } catch { return null; }
}

export function slotInfo(slot: SlotId): SlotInfo | null {
  const s = loadSlot(slot);
  if (!s) return null;
  return { slot, wave: s.wave, coreLevel: s.coreLevel, savedAt: s.savedAt, monsters: s.monsters.length, bestWave: s.bestWave };
}

export function deleteSlot(slot: SlotId): void { del('save:' + slot); void cloud.remove(slot); }

/** Most recent save of any slot (for "Continue"). */
export function latestSlot(): SlotInfo | null {
  let best: SlotInfo | null = null;
  for (const sl of SLOTS) {
    const i = slotInfo(sl);
    if (i && (!best || i.savedAt > best.savedAt)) best = i;
  }
  return best;
}

// ---- save codes (portable text) ----

function b64encode(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64decode(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** Tiles compress well as a run-length string. */
function packTiles(t: number[]): string {
  let out = '';
  let i = 0;
  while (i < t.length) {
    let n = 1;
    while (i + n < t.length && t[i + n] === t[i] && n < 999) n++;
    out += t[i] + (n > 1 ? 'x' + n : '') + ',';
    i += n;
  }
  return out;
}

function unpackTiles(s: string): number[] {
  const out: number[] = [];
  for (const part of s.split(',')) {
    if (!part) continue;
    const [v, n] = part.split('x');
    for (let k = 0; k < (n ? +n : 1); k++) out.push(+v);
  }
  return out;
}

export function exportCode(s: GameState): string {
  const o = { ...s, tiles: packTiles(s.tiles) };
  return 'DOV1:' + b64encode(JSON.stringify(o));
}

export function importCode(code: string): GameState | null {
  try {
    const c = code.trim().replace(/\s+/g, '');
    if (!c.startsWith('DOV1:')) return null;
    const o = JSON.parse(b64decode(c.slice(5)));
    if (typeof o.tiles === 'string') o.tiles = unpackTiles(o.tiles);
    return migrate(o);
  } catch {
    return null;
  }
}

// ---- settings ----

export function defaultSettings(): Settings {
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
  return { music: 0.55, sfx: 0.8, quality: mobile ? 'medium' : 'high', damageNumbers: true, showPath: true, shake: true };
}

export function loadSettings(): Settings {
  const d = defaultSettings();
  const raw = get('settings');
  if (!raw) return d;
  try { return { ...d, ...JSON.parse(raw) }; } catch { return d; }
}

export function saveSettings(s: Settings): void { set('settings', JSON.stringify(s)); }
