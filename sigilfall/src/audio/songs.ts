/**
 * Hand-composed soundtrack data for Sigilfall.
 *
 * Notation
 *  - chords: bars separated by `|`; several chords inside a bar split it evenly.
 *    Qualities: '', m, 7, maj7, m7, sus2, sus4, add9, madd9, dim, aug, 6, m6, 5, 9 and slash bass (A/C#).
 *  - mel parts (`notes`): `Pitch:steps` tokens (C#5:4, Bb4:2), `r:n` rest, `_:n` tie, `C5+E5:4` dyads,
 *    `!` suffix = accent, `|` = bar line (checked by validateSongs()).
 *  - grid parts (`grid`): one token per `rate` steps. Without spaces every character is a token,
 *    with spaces tokens are space separated and `tok*n` repeats. `.` rest, `-` holds the previous token.
 *      drum/chord: x normal, X accent, o ghost
 *      arp: index into the chord-tone ladder (0 = root nearest `oct`, 1 = next chord tone up, ...)
 *      bass: R root/slash bass, F fifth, O octave, T third, L fifth below, S seventh (lowercase = soft)
 *  - hold parts sustain a voice-led chord for as long as the harmony stays the same.
 *  - bars: optional on/off mask per bar (`x` on, `.` off, spaces ignored).
 */
import type { MusicTrack } from './audio';
import type { InstName } from './instruments';

export type PartMode = 'mel' | 'arp' | 'bass' | 'chord' | 'hold' | 'drum';

export interface PartDef {
  inst: InstName;
  mode: PartMode;
  vol: number;
  send?: number;
  notes?: string;
  at?: number;
  transpose?: number;
  grid?: string;
  fill?: string;
  fillEvery?: number;
  rate?: number;
  oct?: number;
  range?: [number, number];
  voices?: number;
  pitch?: number;
  bars?: string;
}

export interface SongDef {
  /** overall track trim (linear, default 1) */
  gain?: number;
  bpm: number;
  beatsPerBar: number;
  stepsPerBeat: number;
  chords: string;
  parts: PartDef[];
}

const on = (n: number): string => 'x'.repeat(n);
const off = (n: number): string => '.'.repeat(n);

// =============================================================================================
// TITLE — "Sigilfall" main theme. D major, majestic and hopeful. 24 bars (A, A', B).

const TITLE_A = `
D5:6 E5:2 F#5:8 | E5:6 D5:2 C#5:4 A4:4 | B4:6 C#5:2 D5:4 F#5:4 | D5:12 E5:2 F#5:2 |
A5:6 G5:2 F#5:8 | B5:6 A5:2 G5:8 | F#5:4 E5:4 D5:4 E5:4 | E5:12 r:4 |`;
const TITLE_A2 = `
D5:6 E5:2 F#5:8 | E5:6 D5:2 C#5:4 A4:4 | B4:6 C#5:2 D5:4 F#5:4 | B5:12 A5:4 |
A5:6 F#5:2 D5:8 | G5:6 B5:2 D6:8 | C#6:4 B5:4 A5:4 E5:4 | D5:12 r:4 |`;
const TITLE_B = `
D5:4 F#5:4 B5:8 | A5:4 G5:4 D5:8 | F#5:4 A5:4 D6:8 | C#6:6 B5:2 A5:8 |
B5:4 A5:4 F#5:8 | G5:4 A5:4 B5:8 | G5:6 F#5:2 E5:4 D5:4 | E5:8 C#5:4 A4:4 |`;

const title: SongDef = {
  bpm: 84,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  chords: `
    D | A/C# | Bm | G | D/F# | G | Em7 | Asus4 A |
    D | A/C# | Bm | G | D/A | G | A | D |
    Bm | G | D/F# | A | Bm | G | Em7 | A7`,
  parts: [
    { inst: 'pad', mode: 'hold', vol: 0.55, send: 0.5, range: [50, 69] },
    { inst: 'harp', mode: 'arp', vol: 0.75, send: 0.45, oct: 50, rate: 2, grid: '0 2 3 4 5 4 3 2', bars: on(16) + off(8) },
    { inst: 'harp', mode: 'arp', vol: 0.65, send: 0.45, oct: 50, grid: '0 2 3 4 5 4 3 2 0 2 3 4 6 5 4 3', bars: off(16) + on(8) },
    { inst: 'flute', mode: 'mel', vol: 0.9, send: 0.45, notes: TITLE_A + TITLE_A2 + TITLE_B },
    { inst: 'stringsLong', mode: 'mel', vol: 0.8, send: 0.5, at: 8, transpose: -12, notes: TITLE_A2 + TITLE_B },
    { inst: 'celesta', mode: 'mel', vol: 0.55, send: 0.55, at: 16, transpose: 12, notes: TITLE_B },
    { inst: 'bass', mode: 'bass', vol: 0.45, oct: 38, grid: 'R-------R---F---', bars: off(8) + on(16) },
    { inst: 'timpani', mode: 'bass', vol: 0.55, send: 0.3, oct: 38, grid: 'R...............', fill: 'R.......R.r.rrRR', fillEvery: 8, bars: off(8) + on(16) },
    { inst: 'crash', mode: 'drum', vol: 0.45, send: 0.4, grid: 'x...............', bars: 'x....... x....... x.......' },
    { inst: 'swell', mode: 'drum', vol: 0.7, grid: '........x-------', bars: '.......x .......x .......x' },
  ],
};

// =============================================================================================
// ADVENTURE — overworld / hub. G major, lilting 6/8 folk dance. 32 bars (A, A', B, A).

const ADV_A = `
G4:1 B4:1 D5:1 G5:2 F#5:1 | E5:2 D5:1 B4:3 | C5:1 E5:1 G5:1 A5:2 G5:1 | F#5:3 D5:3 |
G4:1 B4:1 D5:1 G5:2 A5:1 | B5:2 A5:1 G5:2 E5:1 | A5:2 G5:1 F#5:2 E5:1 | G5:4 r:2 |`;
const ADV_A2 = `
G4:1 B4:1 D5:1 G5:2 F#5:1 | E5:2 D5:1 B4:3 | C5:1 E5:1 G5:1 A5:2 G5:1 | F#5:3 D5:3 |
G4:1 B4:1 D5:1 G5:2 A5:1 | B5:2 A5:1 G5:2 E5:1 | A5:2 B5:1 C6:2 A5:1 | B5:2 A5:1 G5:3 |`;
const ADV_B = `
G5:2 E5:1 C6:3 | A5:2 F#5:1 D5:3 | D5:1 F#5:1 B5:1 A5:2 F#5:1 | G5:3 E5:3 |
E5:1 G5:1 C6:1 B5:2 G5:1 | A5:3 F#5:2 A5:1 | B5:2 G5:1 E5:2 G5:1 | A5:3 F#5:2 D5:1 |`;

const ADV_BAND = off(8) + on(24);

const adventure: SongDef = {
  bpm: 66,
  beatsPerBar: 2,
  stepsPerBeat: 3,
  chords: `
    G | Em | C | D | G | Em | Am D | G |
    G | Em | C | D | G | Em | Am D | G |
    C | D | Bm | Em | C | D | Em C | D |
    G | Em | C | D | G | Em | Am D | G`,
  parts: [
    { inst: 'harp', mode: 'arp', vol: 0.8, send: 0.4, oct: 57, grid: '0 2 3 4 3 2' },
    { inst: 'pad', mode: 'hold', vol: 0.4, send: 0.5, range: [52, 71], bars: ADV_BAND },
    { inst: 'flute', mode: 'mel', vol: 0.9, send: 0.4, notes: ADV_A + ADV_A2 + 'r:48 |' + ADV_A },
    { inst: 'ocarina', mode: 'mel', vol: 0.95, send: 0.45, at: 16, notes: ADV_B },
    { inst: 'stringsLong', mode: 'mel', vol: 0.6, send: 0.5, at: 16, transpose: -12, notes: ADV_B },
    { inst: 'celesta', mode: 'mel', vol: 0.45, send: 0.5, at: 24, transpose: 12, notes: ADV_A },
    { inst: 'bass', mode: 'bass', vol: 0.45, oct: 40, grid: 'R-.F-.', bars: ADV_BAND },
    { inst: 'softKick', mode: 'drum', vol: 0.6, grid: 'x.....', fill: 'x..x.x', fillEvery: 8, bars: ADV_BAND },
    { inst: 'brush', mode: 'drum', vol: 1.5, send: 0.2, grid: '...x.o', bars: ADV_BAND },
    { inst: 'shaker', mode: 'drum', vol: 1.3, grid: 'xooxoo', bars: ADV_BAND },
    { inst: 'triangle', mode: 'drum', vol: 0.6, send: 0.4, grid: 'x.....', bars: 'x....... x....... x....... x.......' },
  ],
};

// =============================================================================================
// BATTLE — D minor, 150 bpm, driving strings + taiko, heroic brass lead. 32 bars.

const BAT_A = `
D5:3 E5:3 F5:2 A5:8 | G5:3 F5:3 D5:2 F5:8 | E5:3 F5:3 G5:2 C6:6 Bb5:2 | A5:12 r:4 |
D5:3 E5:3 F5:2 A5:6 D6:2 | D6:4 C6:4 Bb5:4 C6:4 | Bb5:3 A5:3 G5:2 D5:8 | A5:8 G5:2 F5:2 E5:2 C#5:2 |`;
const BAT_A2 = `
D5:3 E5:3 F5:2 A5:8 | G5:3 F5:3 D5:2 Bb5:8 | C6:3 Bb5:3 A5:2 G5:8 | A5:6 F5:2 D5:8 |
G5:3 A5:3 Bb5:2 D6:8 | D6:3 C6:3 Bb5:2 F5:8 | E5:3 F5:3 G5:2 C6:4 Bb5:4 | A5:16 |`;
const BAT_B = `
D6:8 C6:4 Bb5:4 | C6:12 G5:4 | A5:8 C6:4 E6:4 | D6:12 r:4 |
D6:6 C6:2 Bb5:4 D6:4 | E6:8 D6:4 C6:4 | B5:8 G#5:4 E5:4 | A5:4 C#6:4 E6:8 |`;

const battle: SongDef = {
  bpm: 150,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  chords: `
    Dm | Bb | C | A |
    Dm | Bb | C | Dm | Dm | Bb | Gm | A |
    Dm | Bb | C | Dm | Gm | Bb | C | A |
    Bb | C | Am | Dm | Bb | C | E | A |
    Dm | Bb | C | A`,
  parts: [
    { inst: 'strings', mode: 'arp', vol: 1.5, send: 0.15, oct: 50, grid: '0 3 2 3 0 3 2 3 0 3 2 3 0 4 3 2' },
    { inst: 'synthBass', mode: 'bass', vol: 0.6, oct: 38, grid: 'R.R.R.R.R.R.F.O.' },
    { inst: 'pad', mode: 'hold', vol: 0.32, send: 0.4, range: [55, 72] },
    { inst: 'brass', mode: 'mel', vol: 1.6, send: 0.3, notes: 'r:64 |' + BAT_A + BAT_A2 + BAT_B + 'r:64 |' },
    { inst: 'stringsLong', mode: 'mel', vol: 0.9, send: 0.35, at: 12, transpose: -12, notes: BAT_A2 + BAT_B },
    { inst: 'brassChord', mode: 'chord', vol: 0.7, send: 0.25, range: [55, 70], grid: 'X-.X-.X-....X-.X', bars: on(4) + off(24) + on(4) },
    { inst: 'taiko', mode: 'drum', vol: 0.65, send: 0.2, grid: 'X.....x.X.......', bars: on(4) + off(24) + on(4) },
    { inst: 'taikoHi', mode: 'drum', vol: 0.6, grid: '....x..x....x.xx', bars: on(4) + off(24) + on(4) },
    { inst: 'taiko', mode: 'drum', vol: 0.55, send: 0.2, grid: 'X...............', bars: '....x...x...x...x...x...x...x...' },
    { inst: 'kick', mode: 'drum', vol: 0.8, grid: 'x.....x...x.....', bars: off(4) + on(24) + off(4) },
    { inst: 'snare', mode: 'drum', vol: 1.0, send: 0.15, grid: '....x.......x...', fill: '....x...x.xxXXXX', fillEvery: 8, bars: off(4) + on(24) + off(4) },
    { inst: 'hat', mode: 'drum', vol: 1.0, grid: 'x.o.x.o.x.o.x.oo', bars: off(4) + on(28) },
    { inst: 'crash', mode: 'drum', vol: 0.55, send: 0.3, grid: 'x...............', bars: 'x...x.......x.......x.......x...' },
  ],
};

// =============================================================================================
// BOSS — C minor, 140 bpm, urgent ostinato, choir, heavy taiko. 24 bars.

const BOSS_A = `
C5:6 D5:2 Eb5:8 | C5:6 Bb4:2 Ab4:8 | F4:4 Ab4:4 C5:4 F5:4 | D5:4 Eb5:4 D5:4 B4:4 |
G5:6 F5:2 Eb5:8 | Eb5:6 F5:2 C5:8 | Db5:4 F5:4 Ab5:8 | G5:4 F5:4 D5:4 B4:4 |`;
const BOSS_B = `
Eb5:8 C5:8 | D5:8 F5:8 | G5:8 Bb5:4 G5:4 | Eb5:4 G5:4 C6:8 |
Ab5:8 C6:8 | Bb5:8 F5:8 | G5:4 B5:4 D6:8 | D6:4 C6:4 B5:4 G5:4 |`;
const BOSS_C = `
C6:6 Ab5:2 F5:8 | Eb5:6 G5:2 C6:8 | Db6:4 Bb5:4 Ab5:8 | B5:8 G5:4 D5:4 |`;

const boss: SongDef = {
  gain: 0.85,
  bpm: 140,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  chords: `
    Cm | Cm | Ab | G |
    Cm | Ab | Fm | G | Cm | Ab | Db | G |
    Ab | Bb | Gm | Cm | Ab | Bb | G | G |
    Fm | Cm | Db | G`,
  parts: [
    { inst: 'strings', mode: 'arp', vol: 1.5, send: 0.15, oct: 48, grid: '0 3 0 2 0 3 0 1 0 3 0 2 4 3 2 1' },
    { inst: 'synthBass', mode: 'bass', vol: 0.6, oct: 36, grid: 'R.RR.RR.RR.RR.R.' },
    { inst: 'choir', mode: 'hold', vol: 0.35, send: 0.5, range: [55, 72], bars: off(2) + on(22) },
    { inst: 'brass', mode: 'mel', vol: 1.7, send: 0.3, notes: 'r:64 |' + BOSS_A + 'r:128 |' + BOSS_C },
    { inst: 'choirNote', mode: 'mel', vol: 0.75, send: 0.5, at: 12, transpose: -12, notes: BOSS_B },
    { inst: 'stringsLong', mode: 'mel', vol: 0.8, send: 0.4, at: 12, notes: BOSS_B },
    { inst: 'taiko', mode: 'drum', vol: 0.7, send: 0.2, grid: 'X.....x.X.x.....', fill: 'X.....x.X.x.XXXX', fillEvery: 4 },
    { inst: 'taikoLo', mode: 'drum', vol: 0.8, send: 0.3, grid: 'X...............', bars: 'x...x...x...x...x...x...' },
    { inst: 'snare', mode: 'drum', vol: 0.9, send: 0.15, grid: '....x.......x...', fill: '....x...x.xxXXXX', fillEvery: 4, bars: off(4) + on(20) },
    { inst: 'hat', mode: 'drum', vol: 1.2, grid: '..x...x...x...x.', bars: off(4) + on(20) },
    { inst: 'timpani', mode: 'bass', vol: 0.55, send: 0.3, oct: 38, grid: 'R.......R.......', bars: off(4) + on(20) },
    { inst: 'tubular', mode: 'bass', vol: 0.6, send: 0.5, oct: 48, grid: 'R...............', bars: 'x...........x.......x...' },
    { inst: 'crash', mode: 'drum', vol: 0.55, send: 0.3, grid: 'x...............', bars: '....x.......x.......x...' },
    { inst: 'swell', mode: 'drum', vol: 0.7, grid: '........x-------', bars: '...x.......x.......x...x' },
  ],
};

// =============================================================================================
// TOWER — A dorian, mysterious and ascending: chords climb over an A pedal. 24 bars.

const TOWER_A = `
r:4 E4:4 A4:4 B4:4 | D5:12 B4:4 | C5:4 E5:4 G5:8 | F#5:12 D5:4 |
E5:8 C5:4 A4:4 | B4:4 D5:4 F#5:8 | G5:6 E5:2 C5:8 | D5:4 F#5:4 A5:8 |`;
const TOWER_B = `
A5:8 C6:4 A5:4 | B5:8 D6:4 B5:4 | C6:12 B5:2 A5:2 | G5:8 E5:8 |
F5:4 A5:4 C6:8 | D6:4 B5:4 G5:8 | A5:4 C6:4 E6:8 | B5:8 G#5:4 E5:4 |`;
const TOWER_C = `
F5:8 A5:8 | G5:8 B5:8 | A5:8 C6:8 | B5:8 D6:8 |
C6:8 E6:8 | D6:16 | E6:8 D6:4 C6:4 | B5:16 |`;

const tower: SongDef = {
  bpm: 88,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  chords: `
    Am | Bm/A | C/A | Bm/A | Am | Bm/A | C/A | D/A |
    F | G | Am | Em | F | G | Am | E |
    Dm | Em | F | G | Am | Bm | C | E`,
  parts: [
    { inst: 'pulseBass', mode: 'bass', vol: 0.6, oct: 40, grid: 'R-R-R-R-R-R-R-R-' },
    { inst: 'pad', mode: 'hold', vol: 0.4, send: 0.6, range: [52, 69] },
    { inst: 'celesta', mode: 'arp', vol: 0.7, send: 0.6, oct: 69, grid: '0 . 2 . 4 . 3 . 5 . 4 . 2 . 3 .' },
    { inst: 'flute', mode: 'mel', vol: 0.85, send: 0.55, notes: TOWER_A + TOWER_B + 'r:128 |' },
    { inst: 'choirNote', mode: 'mel', vol: 0.55, send: 0.6, at: 16, transpose: -12, notes: TOWER_C },
    { inst: 'glock', mode: 'mel', vol: 0.7, send: 0.6, at: 16, notes: TOWER_C },
    { inst: 'choir', mode: 'hold', vol: 0.3, send: 0.6, range: [52, 67], bars: off(8) + on(16) },
    { inst: 'softKick', mode: 'drum', vol: 0.55, grid: 'x.......x.......', bars: off(8) + on(16) },
    { inst: 'tick', mode: 'drum', vol: 1.2, grid: '..x...x...x...x.', bars: off(8) + on(16) },
    { inst: 'tubular', mode: 'bass', vol: 0.55, send: 0.6, oct: 45, grid: 'R...............', bars: 'x....... x....... x.......' },
    { inst: 'swell', mode: 'drum', vol: 0.6, grid: '........x-------', bars: '.......x .......x .......x' },
  ],
};

// =============================================================================================
// SUMMON — C lydian, shimmering anticipation: harp glissandi, bells, soft pad. 16 bars.

const SUMMON_M = `
G5:4 B5:4 E6:8 | F#6:8 D6:4 A5:4 | B5:4 G5:4 E5:8 | F#5:4 A5:4 D6:8 |
E6:8 C6:4 A5:4 | A5:8 C6:4 E6:4 | D6:8 C6:8 | B5:8 D6:8 |
G5:4 B5:4 E6:8 | F#6:8 D6:4 A5:4 | G6:8 E6:4 B5:4 | A6:8 E6:4 C6:4 |
F6:8 D6:4 A5:4 | E6:8 C6:4 A5:4 | D6:4 G5:4 C6:8 | B5:8 G5:4 D6:4 |`;

const summon: SongDef = {
  gain: 1.6,
  bpm: 96,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  chords: `
    Cmaj7 | D/C | Cmaj7 | D/C |
    Am7 | Fmaj7 | Gsus4 | G |
    Cmaj7 | D/C | Em7 | Fmaj7 |
    Dm7 | Fmaj7 | Gsus4 | G`,
  parts: [
    { inst: 'pad', mode: 'hold', vol: 0.4, send: 0.6, range: [52, 72] },
    { inst: 'harp', mode: 'arp', vol: 0.45, send: 0.65, oct: 60, rate: 0.25, grid: '0 1 2 3 4 5 6 7 8 9 10 11 .*52 .*64' },
    { inst: 'harp', mode: 'arp', vol: 0.5, send: 0.5, oct: 57, rate: 2, grid: '.*8 0 2 4 2 3 5 4 3' },
    { inst: 'celesta', mode: 'mel', vol: 1.6, send: 0.6, notes: SUMMON_M },
    { inst: 'strPad', mode: 'hold', vol: 0.4, send: 0.6, range: [55, 74], bars: off(8) + on(8) },
    { inst: 'pulseBass', mode: 'bass', vol: 0.45, oct: 36, grid: 'R-------R-------', bars: off(4) + on(12) },
    { inst: 'shaker', mode: 'drum', vol: 0.8, grid: 'x.o.x.o.x.o.x.o.', bars: off(8) + on(8) },
    { inst: 'tick', mode: 'drum', vol: 0.8, grid: 'x...x...x...x...', bars: off(4) + on(12) },
    { inst: 'swell', mode: 'drum', vol: 0.65, grid: '........x-------', bars: '...x...x...x...x' },
    { inst: 'triangle', mode: 'drum', vol: 0.6, send: 0.5, grid: 'x...............', bars: 'x...x...x...x...' },
  ],
};

export const SONGS: Record<MusicTrack, SongDef> = { title, adventure, battle, boss, tower, summon };
