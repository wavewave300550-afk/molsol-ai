// Sound names used by the game. The audio engine (audio.ts) synthesises all of them
// procedurally with the Web Audio API: no audio files are shipped.

export type SfxName =
  // UI
  | 'click' | 'open' | 'close' | 'error' | 'confirm' | 'coin' | 'tab'
  // construction & progression
  | 'dig' | 'fill' | 'build' | 'demolish' | 'upgrade' | 'summon' | 'evolve' | 'research' | 'coreUpgrade' | 'levelUp' | 'place'
  // raid flow
  | 'waveStart' | 'eliteHorn' | 'heroHorn' | 'victory' | 'defeat' | 'coreHit' | 'coreAlarm'
  // combat
  | 'slash' | 'bite' | 'smash' | 'arrow' | 'bolt' | 'hitPhys' | 'hitMagic' | 'crit' | 'block'
  | 'fireball' | 'explosion' | 'fire' | 'ice' | 'freeze' | 'lightning' | 'poison' | 'acid'
  | 'curse' | 'heal' | 'holy' | 'shield' | 'stealth' | 'teleport' | 'charge' | 'howl' | 'breath'
  | 'death' | 'advDeath' | 'revive' | 'summonMinion' | 'stone' | 'gravity' | 'combo'
  // creature voices (short roar/growl per race)
  | 'roar_undead' | 'roar_demon' | 'roar_construct' | 'roar_slime' | 'roar_beast' | 'roar_dragon'
  // traps & doors
  | 'trapSpike' | 'trapVent' | 'trapRune' | 'trapTower' | 'trapTotem' | 'disarm' | 'doorBash' | 'doorBreak';

export type MusicMode = 'none' | 'menu' | 'build' | 'combat' | 'hero';

export interface SfxOpts {
  /** playback-rate / pitch multiplier, 1 = normal */
  pitch?: number;
  /** 0..1 extra gain on top of the sfx volume */
  volume?: number;
  /** -1 left .. 1 right */
  pan?: number;
}

export interface AudioEngine {
  /** Create the AudioContext lazily; safe to call many times. Must be called from a user gesture on iOS. */
  unlock(): void;
  setMusicVolume(v: number): void; // 0..1
  setSfxVolume(v: number): void;   // 0..1
  playMusic(mode: MusicMode): void; // cross-fades between modes
  sfx(name: SfxName, opts?: SfxOpts): void;
  /** cave ambience bed (drips, wind, distant rumbles) */
  setAmbient(on: boolean): void;
  /** pause everything when the page is hidden */
  suspend(): void;
  resume(): void;
}
