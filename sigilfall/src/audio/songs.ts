/**
 * Hand-composed soundtrack data for Sigilfall.
 *
 * Notation
 *  - chords: bars separated by `|`; several chords inside a bar split it evenly.
 *    Qualities: '', m, 7, maj7, m7, 7sus4, sus2, sus4, add9, madd9, dim, m7b5, aug, 6, m6, 5, 9, maj9,
 *    m9 and slash bass (A/C#).
 *  - mel parts (`notes`): `Pitch:steps` tokens (C#5:4, Bb4:2), `r:n` rest, `_:n` tie, `C5+E5:4` dyads,
 *    `!` suffix = accent, `|` = bar line (checked by validateSongs()).
 *  - grid parts (`grid`): one token per `rate` steps. Without spaces every character is a token,
 *    with spaces tokens are space separated and `tok*n` repeats. `.` rest, `-` holds the previous token.
 *      drum/chord: x normal, X accent, o ghost
 *      arp: index into the chord-tone ladder (0 = root nearest `oct`, 1 = next chord tone up, ...)
 *      bass: R root/slash bass, F fifth, O octave, T third, L fifth below, S seventh (lowercase = soft)
 *  - hold parts sustain a voice-led chord for as long as the harmony stays the same.
 *  - bars: optional on/off mask per bar (`x` on, `.` off, spaces ignored).
 *  - dyn: optional per-bar dynamics, digits 1-9 (9 = full, 5 ≈ mezzo, `.` = silent).
 *  - intro: bars played once; afterwards the loop returns to the end of the intro.
 *
 * Mix: `vol` is the part level, `send` / `room` the hall / room reverb sends, `pan` -1..1 and
 * `width` (0..1) a stereo ensemble chorus for pads and sections.
 */
import type { MusicTrack } from './audio';
import type { InstName } from './instruments';

export type PartMode = 'mel' | 'arp' | 'bass' | 'chord' | 'hold' | 'drum';

export interface PartDef {
  inst: InstName;
  mode: PartMode;
  vol: number;
  send?: number;
  room?: number;
  pan?: number;
  width?: number;
  notes?: string;
  at?: number;
  transpose?: number;
  grid?: string;
  fill?: string;
  fillEvery?: number;
  /** bar offset for the fill cycle (fills land on bars where (bar + 1 - fillOffset) % fillEvery == 0) */
  fillOffset?: number;
  rate?: number;
  oct?: number;
  range?: [number, number];
  voices?: number;
  pitch?: number;
  bars?: string;
  dyn?: string;
  /** seconds between the notes of a chord (harp roll) */
  strum?: number;
  /** velocity multiplier */
  vel?: number;
}

export interface SongDef {
  /** overall track trim (linear, default 1) */
  gain?: number;
  bpm: number;
  beatsPerBar: number;
  stepsPerBeat: number;
  /** bars played once before the loop body */
  intro?: number;
  chords: string;
  parts: PartDef[];
}

const on = (n: number): string => 'x'.repeat(n);
const off = (n: number): string => '.'.repeat(n);
/** mask with `x` exactly at the given bar indices */
const at = (bars: number, ...idx: number[]): string => {
  const a = new Array<string>(bars).fill('.');
  for (const i of idx) if (i >= 0 && i < bars) a[i] = 'x';
  return a.join('');
};

// =============================================================================================
// TITLE — "Sigilfall" main theme. D major, 80 bpm. Heroic and wistful.
//   Intro 4 (harp, strings, celesta, soft choir) · A 8 (flute theme over a descending bass)
//   · A' 8 (strings take the theme, horn counter-line, climbing ending) · B 8 (climax: choir,
//   timpani, Bb–C–D lift) · Coda 4 (flute + celesta echo, back to the intro).

const T_CEL = `r:8 D6:4 F#6:4 | G6:8 F#6:4 D6:4 | E6:4 D6:4 A5:8 | E6:8 C#6:8 |`;
const T_A_HEAD = `F#5:6 E5:2 D5:4 F#5:4 | E5:6 D5:2 C#5:4 E5:4 | D5:6 C#5:2 B4:4 D5:4 | C#5:8 A4:4 B4:2 C#5:2 |`;
const T_A_TAIL = `D5:6 E5:2 G5:4 B5:4 | A5:6 G5:2 F#5:4 D5:4 | G5:6 F#5:2 E5:4 B4:4 | D5:8 C#5:8 |`;
const T_A2_TAIL = `D5:4 G5:4 B5:6 A5:2 | A5:6 F#5:2 D6:8 | G5:6 F#5:2 E5:4 C#5:4 | D5:12 r:4 |`;
const T_B = `
B4:4 D5:4 F#5:8 | G5:6 F#5:2 E5:4 D5:4 | F#5:4 A5:4 D6:8 | C#6:6 B5:2 A5:8 |
B5:4 A5:4 F#5:8 | G5:4 A5:4 B5:8 | D6:8 E6:8 | F#6:12 r:4 |`;
const T_CODA = `B4:6 D5:2 G5:8 | F#5:6 E5:2 D5:8 | E5:6 G5:2 B4:8 | A4:16 |`;
const T_HORN = `
F#4:8 A4:8 | E4:8 A4:8 | D4:8 F#4:8 | C#4:8 A3:8 |
D4:8 G4:8 | F#4:8 A4:8 | B4:8 A4:4 G4:4 | F#4:16 |`;

const title: SongDef = {
  gain: 1.07,
  bpm: 80,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  chords: `
    Bm | G | D/F# | Asus4 A |
    D | A/C# | Bm | F#m/A | G | D/F# | Em7 | Asus4 A |
    D | A/C# | Bm | F#m/A | G | D/F# | Em7 A7 | D |
    Bm | G | D | A | Bm | G | Bb C | D |
    G | D/F# | Em7 | Asus4 A`,
  parts: [
    { inst: 'strPad', mode: 'hold', vol: 1.0, send: 0.5, width: 0.7, range: [50, 69], dyn: '4455 44445556 55666677 77888899 6543' },
    { inst: 'pad', mode: 'hold', vol: 0.5, send: 0.5, width: 0.8, range: [54, 74], bars: off(20) + on(8) + off(4), dyn: off(20) + '66778899' + off(4) },
    { inst: 'harp', mode: 'arp', vol: 0.65, send: 0.4, pan: -0.25, oct: 50, rate: 2, grid: '0 2 3 4 5 4 3 2', bars: on(12) + off(16) + on(4), dyn: '4455 66666666 ................ 5544' },
    { inst: 'harp', mode: 'arp', vol: 0.55, send: 0.4, pan: -0.25, oct: 50, grid: '0 1 2 3 4 5 4 3 2 3 4 5 6 5 4 3', bars: off(12) + on(16) + off(4), dyn: off(12) + '5556667777788899' + off(4) },
    { inst: 'celesta', mode: 'mel', vol: 0.75, send: 0.55, pan: 0.3, notes: T_CEL + 'r:384 |' + T_CEL, dyn: '6666' + off(24) + '4444' },
    { inst: 'flute', mode: 'mel', vol: 1.0, send: 0.45, at: 4, notes: T_A_HEAD + T_A_TAIL + 'r:64 |' + T_A2_TAIL + 'r:96 | D6:8 E6:8 | F#6:12 r:4 |' + T_CODA },
    { inst: 'strings', mode: 'mel', vol: 1.1, send: 0.45, width: 0.4, at: 12, notes: T_A_HEAD + T_A2_TAIL + T_B, dyn: '66667777 77788899' },
    { inst: 'horn', mode: 'mel', vol: 0.9, send: 0.45, pan: 0.2, at: 12, notes: T_HORN, dyn: '55556666' },
    { inst: 'horn', mode: 'mel', vol: 0.8, send: 0.45, pan: 0.2, at: 20, transpose: -12, notes: T_B, dyn: '77788899' },
    { inst: 'glock', mode: 'mel', vol: 0.5, send: 0.5, pan: 0.35, at: 24, notes: 'B5:4 A5:4 F#5:8 | G5:4 A5:4 B5:8 | D6:8 E6:8 | F#6:12 r:4 |' },
    { inst: 'choir', mode: 'hold', vol: 0.7, send: 0.6, width: 0.5, range: [57, 72], bars: on(4) + off(16) + on(8) + off(4), dyn: '4556' + off(16) + '66778899' + off(4) },
    { inst: 'cbass', mode: 'bass', vol: 0.6, send: 0.2, oct: 38, grid: 'R-------R-------', bars: off(4) + on(28), dyn: '....' + '55555566 66666677 77788899 5544' },
    { inst: 'timpani', mode: 'bass', vol: 0.65, send: 0.35, room: 0.2, oct: 38, grid: 'R...............', bars: off(20) + on(8) + off(4), dyn: off(20) + '66778899' + off(4) },
    { inst: 'timpRoll', mode: 'drum', vol: 0.6, send: 0.35, pitch: 45, grid: '........x-------', bars: at(32, 11, 19) },
    { inst: 'timpRoll', mode: 'drum', vol: 0.7, send: 0.35, pitch: 48, grid: '........x-------', bars: at(32, 26) },
    { inst: 'crash', mode: 'drum', vol: 0.75, send: 0.45, grid: 'x...............', bars: at(32, 20, 27) },
    { inst: 'swell', mode: 'drum', vol: 0.8, send: 0.3, grid: '........x-------', bars: at(32, 11, 19, 26) },
    { inst: 'triangle', mode: 'drum', vol: 0.6, send: 0.5, grid: 'x...............', bars: at(32, 12, 16, 24) },
  ],
};

// =============================================================================================
// ADVENTURE — overworld / hub. G major, lilting 6/8 folk dance (62 bpm dotted-quarter).
//   Intro 4 (music box) · A 8 (flute) · A' 8 (glock sparkle) · B 8 (oboe, harp) · C 8 (minor
//   strings bridge) · A'' 8 (tutti). Loops back to A.

const ADV_INTRO = `D6:4 B5:2 G5:6 | E6:4 C6:2 G5:6 | D6:4 B5:2 G5:4 B5:2 | A5:6 F#5:6 |`;
const ADV_A = `
B4:4 D5:2 G5:4 A5:2 | B5:6 G5:4 E5:2 | E5:4 G5:2 C6:4 B5:2 | A5:6 F#5:4 D5:2 |
B4:4 D5:2 G5:4 A5:2 | B5:4 C6:2 B5:4 G5:2 | A5:4 E5:2 F#5:4 A5:2 | G5:6 r:4 D5:2 |`;
const ADV_A2_TAIL = `G5:4 A5:2 B5:4 E6:2 | D6:4 C6:2 B5:4 A5:2 | C6:4 B5:2 A5:4 F#5:2 | G5:12 |`;
const ADV_A2 = `
B4:4 D5:2 G5:4 A5:2 | B5:6 G5:4 E5:2 | E5:4 G5:2 C6:4 B5:2 | A5:6 F#5:4 D5:2 |` + ADV_A2_TAIL;
const ADV_A_TAIL = `B4:4 D5:2 G5:4 A5:2 | B5:4 C6:2 B5:4 G5:2 | A5:4 E5:2 F#5:4 A5:2 | G5:6 r:6 |`;
const ADV_B = `
G5:4 E5:2 G5:4 C6:2 | A5:4 F#5:2 D5:6 | F#5:4 D5:2 F#5:4 B5:2 | G5:6 E5:6 |
E5:4 G5:2 C6:4 E6:2 | D6:6 A5:6 | B5:4 G5:2 A5:4 C#6:2 | D6:8 r:4 |`;
const ADV_C = `
E5:4 F#5:2 G5:4 B5:2 | F#5:6 D5:6 | G5:6 E5:4 C5:2 | D5:12 |
C5:4 D5:2 E5:4 A5:2 | G5:4 F#5:2 E5:6 | E5:4 G5:2 C6:6 | A5:4 F#5:2 C6:4 A5:2 |`;

const ADV_N = 44;
const adventure: SongDef = {
  gain: 1.17,
  bpm: 62,
  beatsPerBar: 2,
  stepsPerBeat: 6,
  intro: 4,
  chords: `
    G | C/G | G | D/F# |
    G | Em | C | D | G | Em | Am7 D7 | G |
    G | Em | C | D | Em | C | Am7 D | G |
    C | D | Bm | Em | C | D | Em A7 | D |
    Em | Bm | C | G | Am | Em | C | D7 |
    G | Em | C | D | G | Em | Am7 D7 | G`,
  parts: [
    { inst: 'musicbox', mode: 'mel', vol: 1.2, send: 0.55, pan: 0.2, notes: ADV_INTRO + `r:${40 * 12} |` },
    { inst: 'pizz', mode: 'arp', vol: 0.85, send: 0.25, room: 0.25, pan: -0.3, oct: 55, rate: 2, grid: '0 2 3 4 3 2', bars: on(20) + off(16) + on(8), dyn: '4455 66666666 77777777 ................ 88888888' },
    { inst: 'harp', mode: 'arp', vol: 0.7, send: 0.4, pan: -0.3, oct: 55, rate: 2, grid: '0 2 4 5 4 2', bars: off(20) + on(16) + off(8), dyn: off(20) + '66666666 55566677' + off(8) },
    { inst: 'warmPad', mode: 'hold', vol: 0.85, send: 0.45, width: 0.8, range: [52, 71], bars: off(4) + on(40), dyn: '.... 55555555 66666666 55555555 66667777 77777777' },
    { inst: 'flute', mode: 'mel', vol: 1.0, send: 0.4, at: 4, notes: ADV_A + ADV_A2 + `r:${16 * 12} |` + ADV_A },
    { inst: 'glock', mode: 'mel', vol: 0.45, send: 0.45, pan: 0.35, at: 16, transpose: 12, notes: ADV_A2_TAIL + `r:${20 * 12} |` + ADV_A_TAIL },
    { inst: 'oboe', mode: 'mel', vol: 0.95, send: 0.4, pan: 0.1, at: 20, notes: ADV_B },
    { inst: 'strings', mode: 'mel', vol: 1.15, send: 0.45, width: 0.4, at: 28, notes: ADV_C, dyn: '66677788' },
    { inst: 'strings', mode: 'mel', vol: 0.7, send: 0.45, width: 0.4, at: 36, transpose: -12, notes: ADV_A },
    { inst: 'pizz', mode: 'bass', vol: 0.7, room: 0.2, oct: 40, grid: 'R.....F.....', bars: off(4) + on(24) + off(8) + on(8) },
    { inst: 'cbass', mode: 'bass', vol: 0.45, send: 0.2, oct: 40, grid: 'R-----R-----', bars: off(28) + on(8) + off(8) },
    { inst: 'frame', mode: 'drum', vol: 0.9, room: 0.3, grid: 'x.....x..x..', fill: 'x..x..x.xx.x', fillEvery: 4, fillOffset: 4, bars: off(4) + on(40), dyn: '.... 55555555 66666666 55555555 44444455 77777777' },
    { inst: 'softKick', mode: 'drum', vol: 0.8, grid: 'x.....x.....', bars: off(4) + on(16) + off(16) + on(8) },
    { inst: 'shaker', mode: 'drum', vol: 1.5, room: 0.2, grid: 'x.o.o.x.o.o.', bars: off(4) + on(40), dyn: '.... 55555555 66666666 55555555 44444444 77777777' },
    { inst: 'tamb', mode: 'drum', vol: 0.8, room: 0.2, grid: '......x.....', bars: off(36) + on(8) },
    { inst: 'triangle', mode: 'drum', vol: 0.8, send: 0.5, grid: 'x...........', bars: 'x...'.repeat(ADV_N / 4) },
    { inst: 'crash', mode: 'drum', vol: 0.55, send: 0.4, grid: 'x...........', bars: at(ADV_N, 36) },
    { inst: 'swell', mode: 'drum', vol: 0.6, send: 0.3, grid: '......x-----', bars: at(ADV_N, 35) },
  ],
};

// =============================================================================================
// BATTLE — D minor, 152 bpm. Driving spiccato strings, taiko, brass stabs, heroic lead.
//   Intro 4 (taiko + stabs) · A 8 (brass theme) · A' 8 (strings join) · B 8 (tension: Neapolitan
//   Eb, horn, choir, building) · C 8 / C' 8 (release: soaring strings over brass) · Break 4.

const BAT_A = `
D5:3 E5:1 F5:4 A5:8 | Bb5:6 A5:2 G5:4 F5:4 | G5:3 A5:1 Bb5:4 C6:8 | A5:12 r:4 |
D5:3 E5:1 F5:4 A5:6 D6:2 | D6:6 C6:2 Bb5:4 F5:4 | G5:4 Bb5:4 D6:4 C6:2 Bb5:2 | A5:8 E5:4 C#5:4 |`;
const BAT_A2 = `
D5:3 E5:1 F5:4 A5:8 | Bb5:6 A5:2 G5:4 F5:4 | G5:3 A5:1 Bb5:4 C6:8 | E6:8 C6:4 A5:4 |
D6:6 C6:2 Bb5:4 G5:4 | F5:4 G5:4 Bb5:4 D6:4 | D6:12 E6:4 | C#6:12 r:4 |`;
const BAT_B_HEAD = `D5:6 C5:2 Bb4:4 G4:4 | Bb4:6 C5:2 Eb5:4 G5:4 | F5:6 Eb5:2 D5:4 Bb4:4 | C5:6 D5:2 F5:4 A5:4 |`;
const BAT_B = BAT_B_HEAD + `Bb5:6 A5:2 G5:4 D5:4 | Eb5:4 G5:4 Bb5:4 Eb6:4 | D6:8 E6:4 D6:4 | C#6:12 r:4 |`;
const BAT_C = `
F5:4 Bb5:4 D6:8 | E6:6 D6:2 C6:4 G5:4 | A5:4 C6:4 F6:8 | E6:6 D6:2 A5:8 |
D6:4 F6:4 D6:4 Bb5:4 | C6:6 D6:2 E6:4 G6:4 | F6:8 E6:4 D6:4 | C#6:8 A5:8 |`;
const BAT_C2 = `
F5:4 Bb5:4 D6:8 | E6:6 D6:2 C6:4 G5:4 | A5:4 C6:4 F6:8 | F6:6 E6:2 D6:8 |
Bb5:4 D6:4 G6:8 | E6:6 D6:2 C#6:8 | D6:16 | r:16 |`;

const BAT_N = 48;
const SECT = (intro: string, a: string, a2: string, b: string, c: string, c2: string, brk: string): string => intro + a + a2 + b + c + c2 + brk;
const battle: SongDef = {
  gain: 1.0,
  bpm: 152,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  intro: 4,
  chords: `
    Dm | Dm | Bb | A |
    Dm | Bb | C | Dm | Dm | Bb | Gm | A |
    Dm | Bb | C | Am | Gm | Bb | Asus4 | A |
    Gm | Eb | Bb | F | Gm | Eb | Asus4 | A |
    Bb | C | F | Dm | Bb | C | Dm | A |
    Bb | C | F | Dm | Gm | A | Dm | Dm |
    Dm | Dm | Bb | A`,
  parts: [
    { inst: 'stacc', mode: 'arp', vol: 0.85, room: 0.25, send: 0.12, width: 0.5, oct: 50, grid: '0 3 2 3 0 3 2 3 0 3 2 3 0 4 3 2', dyn: SECT('5678', '77777777', '88888888', '55666778', '99999999', '99999999', '6666') },
    { inst: 'synthBass', mode: 'bass', vol: 0.75, oct: 38, grid: 'R.R.R.R.R.R.F.O.', dyn: SECT('6788', '88888888', '88888888', '66677788', '99999999', '99999999', '7777') },
    { inst: 'pad', mode: 'hold', vol: 0.65, send: 0.4, width: 0.8, range: [55, 72], dyn: SECT('5555', '55555555', '66666666', '66778899', '77777777', '77777777', '6666') },
    { inst: 'brass', mode: 'mel', vol: 1.0, send: 0.3, room: 0.15, at: 4, notes: BAT_A + BAT_A2 },
    { inst: 'brass', mode: 'mel', vol: 0.75, send: 0.3, room: 0.15, pan: -0.15, at: 28, transpose: -12, notes: BAT_C + BAT_C2 },
    { inst: 'strings', mode: 'mel', vol: 0.9, send: 0.35, width: 0.5, at: 12, transpose: -12, notes: BAT_A2 },
    { inst: 'strings', mode: 'mel', vol: 1.0, send: 0.35, width: 0.5, at: 20, notes: BAT_B + BAT_C + BAT_C2, dyn: '66777889 99999999 99999999' },
    { inst: 'horn', mode: 'mel', vol: 0.95, send: 0.35, pan: 0.2, at: 20, transpose: -12, notes: BAT_B_HEAD },
    { inst: 'brassChord', mode: 'chord', vol: 0.65, send: 0.3, room: 0.2, range: [55, 70], grid: 'X-.X-.X-....X-.X', bars: on(4) + off(23) + 'x' + off(16) + on(4) },
    { inst: 'choir', mode: 'hold', vol: 0.65, send: 0.5, width: 0.5, range: [55, 72], bars: off(20) + on(8) + off(16) + on(4), dyn: off(20) + '55667788' + off(16) + '6789' },
    { inst: 'taiko', mode: 'drum', vol: 0.75, send: 0.15, room: 0.3, grid: 'X.....x.X.......', bars: on(4) + off(40) + on(4), dyn: '6789' + off(40) + '7789' },
    { inst: 'taiko', mode: 'drum', vol: 0.65, send: 0.15, room: 0.3, grid: 'X.......X.......', bars: off(20) + on(8) + off(20), dyn: off(20) + '55667788' + off(20) },
    { inst: 'taikoHi', mode: 'drum', vol: 0.8, room: 0.3, grid: '....x..x....x.xx', bars: on(4) + off(40) + on(4) },
    { inst: 'kick', mode: 'drum', vol: 0.6, room: 0.1, grid: 'x.....x...x.....', bars: off(4) + on(40) + off(4) },
    { inst: 'snare', mode: 'drum', vol: 0.65, room: 0.35, grid: '....x.......x...', fill: '....x...x.xxXXXX', fillEvery: 8, fillOffset: 4, bars: off(4) + on(40) + off(4), dyn: '.... 77777777 88888888 66667788 99999999 99999999 ....' },
    { inst: 'hat', mode: 'drum', vol: 1.1, room: 0.2, pan: 0.25, grid: 'x.o.x.o.x.o.x.oo', bars: off(4) + on(40) + off(4), dyn: '.... 66666666 77777777 55556677 88888888 88888888 ....' },
    { inst: 'tomLo', mode: 'drum', vol: 0.6, room: 0.3, grid: '........x...x.xx', bars: at(BAT_N, 19, 27, 43) },
    { inst: 'tomMid', mode: 'drum', vol: 0.75, room: 0.3, pan: -0.2, grid: '..........x.x...', bars: at(BAT_N, 19, 27, 43) },
    { inst: 'timpani', mode: 'bass', vol: 0.7, send: 0.3, room: 0.2, oct: 38, grid: 'R.......R.......', bars: off(28) + on(16) + off(4) },
    { inst: 'crash', mode: 'drum', vol: 0.65, send: 0.35, grid: 'x...............', bars: at(BAT_N, 4, 12, 20, 28, 36, 44) },
    { inst: 'swell', mode: 'drum', vol: 0.65, send: 0.3, grid: '........x-------', bars: at(BAT_N, 3, 11, 19, 27, 35, 43) },
  ],
};

// =============================================================================================
// BOSS — C minor / phrygian, 138 bpm. Low brass, choir, heavy drums, bells.
//   Intro 4 · A 8 (phrygian brass motif) · B 8 (strings + choir answer) · C 8 (epic choir climax)
//   · D 8 (breakdown: toms + bells building to a snare roll) · A' 8. Loops back to A.

const BOSS_A = `
G4:2 C5:2 Db5:4 C5:8 | F5:6 Eb5:2 Db5:4 C5:4 | G4:2 C5:2 Eb5:4 G5:8 | Ab5:6 G5:2 F5:4 Db5:4 |
C6:6 Bb5:2 Ab5:4 Eb5:4 | F5:4 Ab5:4 C6:4 Db6:4 | B5:8 G5:4 D5:4 | F5:6 Eb5:2 D5:4 B4:4 |`;
const BOSS_B = `
C5:8 F5:8 | Ab5:8 F5:4 Db5:4 | Eb5:8 Ab5:8 | G5:8 Bb5:8 |
C6:8 Ab5:4 F5:4 | F5:8 Ab5:4 Db6:4 | B5:12 D6:4 | D6:4 C6:4 B5:4 G5:4 |`;
const BOSS_C = `
G5:6 Ab5:2 G5:4 Eb5:4 | C6:12 Bb5:2 Ab5:2 | Bb5:6 G5:2 Eb5:8 | F5:4 Bb5:4 D6:8 |
Eb6:6 D6:2 C6:4 G5:4 | Ab5:4 C6:4 Eb6:8 | F6:6 Eb6:2 Db6:8 | D6:8 B5:8 |`;

const BOSS_N = 44;
const boss: SongDef = {
  gain: 0.95,
  bpm: 138,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  intro: 4,
  chords: `
    Cm | Cm | Db | Cm |
    Cm | Db/C | Cm | Db/C | Ab | Fm | G | G7 |
    Fm | Db | Ab | Eb | Fm | Db | G | G |
    Cm | Ab | Eb | Bb | Cm | Ab | Db | G |
    Cm | Cm | Db | Db | Ab | Ab | G | G |
    Cm | Db/C | Cm | Db/C | Ab | Fm | G | G7`,
  parts: [
    { inst: 'stacc', mode: 'arp', vol: 1.0, room: 0.25, send: 0.12, width: 0.4, oct: 48, grid: '0 3 0 2 0 3 0 1 0 3 0 2 4 3 2 1', dyn: '6789 88888888 77777777 99999999 55667788 99999999' },
    { inst: 'synthBass', mode: 'bass', vol: 0.62, oct: 36, grid: 'R.RR.RR.RR.RR.R.', dyn: '6789 88888888 77777777 99999999 66667788 99999999' },
    { inst: 'pad', mode: 'hold', vol: 0.7, send: 0.45, width: 0.8, range: [48, 65], dyn: '5566 66666666 66666666 77777777 77778899 77777777' },
    { inst: 'choir', mode: 'hold', vol: 1.0, send: 0.55, width: 0.5, range: [55, 72], bars: on(4) + off(16) + on(24), dyn: '4567' + off(16) + '88888899 66778899 88888888' },
    { inst: 'lowBrass', mode: 'mel', vol: 0.9, send: 0.3, room: 0.2, pan: -0.15, at: 4, transpose: -12, notes: BOSS_A + `r:${24 * 16} |` + BOSS_A },
    { inst: 'brass', mode: 'mel', vol: 1.1, send: 0.3, room: 0.15, pan: 0.1, at: 4, notes: BOSS_A + 'r:128 |' + BOSS_C + 'r:128 |' + BOSS_A },
    { inst: 'strings', mode: 'mel', vol: 1.0, send: 0.4, width: 0.5, at: 12, notes: BOSS_B + BOSS_C, dyn: '77777788 99999999' },
    { inst: 'choirNote', mode: 'mel', vol: 0.75, send: 0.55, at: 12, transpose: -12, notes: BOSS_B },
    { inst: 'taiko', mode: 'drum', vol: 0.5, send: 0.12, room: 0.3, grid: 'X.....x.X.x.....', fill: 'X.....x.X.x.XXXX', fillEvery: 4, fillOffset: 4, dyn: '6789 88888888 77777777 99999999 66778899 99999999' },
    { inst: 'taikoLo', mode: 'drum', vol: 0.55, send: 0.2, room: 0.3, grid: 'X...............', bars: off(20) + on(16) + off(8) },
    { inst: 'snare', mode: 'drum', vol: 0.55, room: 0.35, grid: '....x.......x...', fill: '....x...x.xxXXXX', fillEvery: 8, fillOffset: 4, bars: off(4) + on(24) + off(8) + on(8) },
    { inst: 'snareRoll', mode: 'drum', vol: 0.8, room: 0.3, grid: 'x---------------', bars: at(BOSS_N, 35) },
    { inst: 'hat', mode: 'drum', vol: 0.85, room: 0.2, pan: 0.25, grid: '..x...x...x...x.', bars: off(4) + on(24) + off(8) + on(8) },
    { inst: 'tomLo', mode: 'drum', vol: 0.85, room: 0.35, grid: 'x..x..x...x..x..', bars: off(28) + on(8) + off(8), dyn: off(28) + '55667788' + off(8) },
    { inst: 'tomMid', mode: 'drum', vol: 0.75, room: 0.35, pan: -0.2, grid: '....x.......x.x.', bars: off(28) + on(8) + off(8), dyn: off(28) + '55667788' + off(8) },
    { inst: 'timpani', mode: 'bass', vol: 0.7, send: 0.3, room: 0.2, oct: 36, grid: 'R.......R.......', bars: off(4) + on(8) + off(8) + on(8) + off(8) + on(8) },
    { inst: 'bell', mode: 'bass', vol: 0.65, send: 0.55, oct: 48, grid: 'R...............', bars: at(BOSS_N, 4, 20, 28, 32) },
    { inst: 'gong', mode: 'drum', vol: 0.6, send: 0.45, grid: 'x...............', bars: at(BOSS_N, 20, 36) },
    { inst: 'boom', mode: 'drum', vol: 0.75, send: 0.25, grid: 'x...............', bars: at(BOSS_N, 4, 20, 36) },
    { inst: 'crash', mode: 'drum', vol: 0.65, send: 0.35, grid: 'x...............', bars: at(BOSS_N, 4, 12, 20, 36) },
    { inst: 'swell', mode: 'drum', vol: 0.7, send: 0.3, grid: '........x-------', bars: at(BOSS_N, 3, 11, 19, 35) },
  ],
};

// =============================================================================================
// TOWER — A minor / dorian, 84 bpm. Mysterious and ascending: chords climb over an A pedal.
//   A 8 (music box + flute) · B 8 (celesta arps, choir) · C 8 (glock + choir in rising thirds)
//   · D 8 (low flute reflection, string pad).

const TOWER_A = `
r:4 E4:4 A4:4 B4:4 | D5:12 B4:4 | C5:4 E5:4 G5:8 | F#5:12 D5:4 |
E5:8 C5:4 A4:4 | B4:4 D5:4 F#5:8 | G5:6 E5:2 C5:8 | D5:4 F#5:4 A5:8 |`;
const TOWER_B = `
A5:8 C6:4 A5:4 | B5:8 D6:4 B5:4 | C6:12 B5:2 A5:2 | G5:8 E5:8 |
F5:4 A5:4 C6:8 | D6:4 B5:4 G5:8 | A5:4 C6:4 E6:8 | B5:8 G#5:4 E5:4 |`;
const TOWER_C = `
F5:8 A5:8 | G5:8 B5:8 | A5:8 C6:8 | B5:8 D6:8 |
C6:8 E6:8 | D6:8 F#6:8 | E6:8 G6:8 | B5:8 G#5:8 |`;
const TOWER_D = `
A4:6 B4:2 C5:8 | A4:6 G4:2 F4:8 | E4:6 G4:2 C5:8 | B4:6 A4:2 G4:4 D5:4 |
C5:6 D5:2 E5:8 | F5:6 E5:2 C5:8 | D5:6 E5:2 F5:8 | E5:8 D5:4 B4:4 |`;

const TOWER_N = 32;
const tower: SongDef = {
  gain: 0.95,
  bpm: 84,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  chords: `
    Am | Bm/A | C/A | Bm/A | Am | Bm/A | C/A | D/A |
    Fmaj7 | G | Am | Em | Fmaj7 | G | Am | E |
    Dm7 | Em7 | Fmaj7 | G | Am | Bm | C | E |
    Am | F | C | G | Am | F | Dm | E`,
  parts: [
    { inst: 'pulseBass', mode: 'bass', vol: 0.75, oct: 40, grid: 'R-R-R-R-R-R-R-R-', dyn: '44445555 55556666 66667777 55554444' },
    { inst: 'pad', mode: 'hold', vol: 0.85, send: 0.6, width: 0.9, range: [52, 69], dyn: '44445555 55556666 66667777 55555544' },
    { inst: 'musicbox', mode: 'arp', vol: 1.0, send: 0.6, pan: 0.3, oct: 69, grid: '0 . 2 . 4 . 3 . 5 . 4 . 2 . 3 .', bars: on(8) + off(16) + on(8), dyn: '44555555' + off(16) + '55554444' },
    { inst: 'celesta', mode: 'arp', vol: 0.6, send: 0.6, pan: 0.3, oct: 64, grid: '0 1 2 3 4 5 6 5 4 3 2 1 2 3 4 5', bars: off(8) + on(16) + off(8), dyn: off(8) + '44455556 66667777' + off(8) },
    { inst: 'flute', mode: 'mel', vol: 1.0, send: 0.55, notes: TOWER_A + TOWER_B + 'r:128 |' + TOWER_D },
    { inst: 'glock', mode: 'mel', vol: 1.0, send: 0.6, pan: -0.2, at: 16, notes: TOWER_C },
    { inst: 'choirNote', mode: 'mel', vol: 0.5, send: 0.6, at: 16, transpose: -12, notes: TOWER_C },
    { inst: 'choir', mode: 'hold', vol: 0.7, send: 0.65, width: 0.6, range: [52, 67], bars: off(8) + on(16) + off(8), dyn: off(8) + '44455566 66677788' + off(8) },
    { inst: 'strPad', mode: 'hold', vol: 0.7, send: 0.55, width: 0.7, range: [50, 67], bars: off(24) + on(8), dyn: off(24) + '55555544' },
    { inst: 'harp', mode: 'arp', vol: 0.6, send: 0.6, pan: -0.3, oct: 57, rate: 0.5, grid: '.*16 0 1 2 3 4 5 6 7 8 9 10 11 .*4', bars: at(TOWER_N, 7, 15, 23, 31) },
    { inst: 'softKick', mode: 'drum', vol: 0.7, grid: 'x.......x.......', bars: off(8) + on(16) + off(8) },
    { inst: 'tick', mode: 'drum', vol: 1.8, room: 0.3, pan: 0.2, grid: '..x...x...x...x.', dyn: '44444444 55555555 55555555 44443333' },
    { inst: 'bell', mode: 'bass', vol: 0.55, send: 0.65, oct: 45, grid: 'R...............', bars: at(TOWER_N, 0, 8, 16, 20, 24) },
    { inst: 'swell', mode: 'drum', vol: 0.6, send: 0.35, grid: '........x-------', bars: at(TOWER_N, 7, 15, 23, 31) },
    { inst: 'triangle', mode: 'drum', vol: 0.8, send: 0.6, grid: 'x...............', bars: 'x...'.repeat(TOWER_N / 4) },
  ],
};

// =============================================================================================
// SUMMON — C lydian, 92 bpm. Shimmering anticipation: harp glissandi, celesta, choir, swells.
//   A 16 (celesta theme, flute joins) · B 8 (choir + strings) · C 8 (bVI–bVII lift, timpani).

const SUMMON_M1 = `
G5:4 B5:4 E6:8 | F#6:8 D6:4 A5:4 | B5:4 G5:4 E5:8 | F#5:4 A5:4 D6:8 |
E6:8 C6:4 A5:4 | A5:8 C6:4 E6:4 | D6:8 C6:8 | B5:8 D6:8 |`;
const SUMMON_M2 = `
G5:4 B5:4 E6:8 | F#6:8 D6:4 A5:4 | G6:8 E6:4 B5:4 | A6:8 E6:4 C6:4 |
F6:8 D6:4 A5:4 | E6:8 C6:4 A5:4 | D6:4 G5:4 C6:8 | B5:8 G5:4 D6:4 |`;
const SUM_B = `
A5:8 C6:4 E6:4 | D6:8 B5:4 G5:4 | G5:4 B5:4 D6:8 | C6:12 B5:4 |
F5:4 A5:4 C6:8 | B5:8 D6:8 | E6:8 C6:4 A5:4 | G5:8 B5:8 |`;
const SUM_C = `
Eb5:4 G5:4 C6:8 | D6:4 F5:4 Bb5:8 | C6:4 Eb6:4 G6:8 | F6:8 D6:8 |
E6:8 C6:4 A5:4 | B5:4 D6:4 G6:8 | E6:8 C6:8 | D6:8 B5:8 |`;

const SUM_N = 32;
const summon: SongDef = {
  gain: 1.08,
  bpm: 92,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  chords: `
    Cmaj7 | D/C | Cmaj7 | D/C | Am7 | Fmaj7 | Gsus4 | G |
    Cmaj7 | D/C | Em7 | Fmaj7 | Dm7 | Fmaj7 | Gsus4 | G |
    Fmaj7 | G/F | Em7 | Am7 | Dm7 | G/D | Fmaj7 | Gsus4 G |
    Abmaj7 | Bb | Abmaj7 | Bb | Fmaj7 | G | Am F | Gsus4 G`,
  parts: [
    { inst: 'pad', mode: 'hold', vol: 0.9, send: 0.6, width: 0.9, range: [52, 72], dyn: '44555555 55556666 66666677 77778899' },
    { inst: 'harp', mode: 'arp', vol: 0.45, send: 0.6, pan: -0.3, oct: 60, rate: 0.5, grid: '0 1 2 3 4 5 6 7 8 9 10 11 .*20', bars: on(8) + 'x.'.repeat(12), dyn: '55556666 66666666 66666666 77778888' },
    { inst: 'harp', mode: 'arp', vol: 0.65, send: 0.5, pan: -0.3, oct: 57, rate: 2, grid: '0 2 4 2 3 5 4 3', bars: off(4) + on(28), dyn: '....4455 55555555 55556666 66667777' },
    { inst: 'celesta', mode: 'mel', vol: 1.3, send: 0.6, pan: 0.25, notes: SUMMON_M1 + SUMMON_M2 + 'r:128 |' + SUM_C },
    { inst: 'flute', mode: 'mel', vol: 0.8, send: 0.55, at: 8, transpose: -12, notes: SUMMON_M2 },
    { inst: 'strings', mode: 'mel', vol: 0.85, send: 0.55, width: 0.5, at: 16, notes: SUM_B + SUM_C, dyn: '55556666 77778899' },
    { inst: 'choirNote', mode: 'mel', vol: 0.7, send: 0.6, at: 16, transpose: -12, notes: SUM_B },
    { inst: 'choir', mode: 'hold', vol: 0.85, send: 0.65, width: 0.6, range: [55, 72], bars: off(16) + on(16), dyn: off(16) + '55556666 77778899' },
    { inst: 'strPad', mode: 'hold', vol: 0.8, send: 0.55, width: 0.7, range: [50, 67], bars: off(24) + on(8), dyn: off(24) + '66778899' },
    { inst: 'pulseBass', mode: 'bass', vol: 0.35, oct: 36, grid: 'R-------R-------', bars: off(4) + on(28) },
    { inst: 'shaker', mode: 'drum', vol: 1.3, room: 0.2, pan: 0.3, grid: 'x.o.x.o.x.o.x.o.', bars: off(16) + on(16), dyn: off(16) + '44445555 66667777' },
    { inst: 'tick', mode: 'drum', vol: 1.3, room: 0.3, pan: -0.2, grid: 'x...x...x...x...', bars: off(4) + on(28) },
    { inst: 'timpani', mode: 'bass', vol: 0.8, send: 0.35, oct: 36, grid: 'R.......R.......', bars: off(24) + on(8), dyn: off(24) + '66778899' },
    { inst: 'timpRoll', mode: 'drum', vol: 0.6, send: 0.35, pitch: 43, grid: '........x-------', bars: at(SUM_N, 15, 23, 31) },
    { inst: 'swell', mode: 'drum', vol: 0.6, send: 0.35, grid: '........x-------', bars: '...x'.repeat(SUM_N / 4) },
    { inst: 'triangle', mode: 'drum', vol: 0.8, send: 0.6, grid: 'x...............', bars: 'x...'.repeat(SUM_N / 4) },
  ],
};

export const SONGS: Record<MusicTrack, SongDef> = { title, adventure, battle, boss, tower, summon };
