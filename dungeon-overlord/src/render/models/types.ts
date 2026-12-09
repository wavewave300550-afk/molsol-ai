// Interfaces between the renderer and the procedural 3D models.
// World units: 1 unit = 1 dungeon tile. Y is up. Floor is y = 0.
// A model's forward direction is +Z; the game turns it with root.rotation.y = atan2(dx, dz).
import type * as THREE from 'three';

export type ActionKind = 'attack' | 'skill' | 'hit' | 'death' | 'revive';

export interface UnitModel {
  /** Add to the scene. The game sets root.position (x, 0, z) and root.rotation.y every frame. */
  root: THREE.Group;
  /** Height of the top of the model above the floor, in world units (HP bar sits above it). */
  height: number;
  /** Footprint radius in world units. */
  radius: number;
  /** Where projectiles / breath leave the model (mouth, hand, staff tip). */
  muzzle: THREE.Object3D;
  /** Drive procedural animation. t = seconds since start (game time, scaled by combat speed). */
  update(dt: number, t: number): void;
  /** 0 = standing; > 0 = moving at this many tiles per second (drives gait speed). */
  setMoving(speed: number): void;
  /** One-shot actions. 'death' ends in a lying / dissolved pose and stays there; 'revive' restores idle. */
  play(kind: ActionKind, speed?: number): void;
  setStunned(on: boolean): void;
  setFrozen(on: boolean): void;
  setStealth(on: boolean): void;
  /** Brief emissive flash (hit = white/red, heal = green, freeze = cyan...). */
  flash(color: number, strength?: number): void;
  dispose(): void;
}

/** A light the dungeon bakes into floor/wall vertex colours (and may promote to a real-time light). */
export interface LightSpec {
  /** position relative to the prop group's origin */
  x: number; y: number; z: number;
  color: number;
  /** 0.3 dim .. 2 very bright */
  intensity: number;
  /** reach in tiles */
  radius: number;
  /** 0 steady .. 1 strong torch flicker (real-time lights only) */
  flicker?: number;
}

export interface PropModel {
  group: THREE.Group;
  lights: LightSpec[];
  update(dt: number, t: number): void;
  dispose?(): void;
}

export interface CoreModel extends PropModel {
  /** 0..1 remaining HP: cracks / dimming as it drops */
  setHp(frac: number): void;
  /** short hit reaction */
  pulse(): void;
  /** height of the crystal top (for HP bar / effects) */
  height: number;
}

export interface TrapModel extends PropModel {
  /** play the trap's activation animation (spikes out, flame burst, rune flare...) */
  trigger(): void;
  /** disarmed by a Rogue: dull, sparks out */
  setDisabled(on: boolean): void;
  /** detected by a Rogue: shows a warning glint */
  setRevealed(on: boolean): void;
}

export interface DoorModel extends PropModel {
  setHp(frac: number): void;
  /** monsters passing: door swings open briefly */
  setOpen(open: boolean): void;
  /** destroyed: planks fly / door falls */
  break(): void;
  /** restored after the raid */
  repair(): void;
}
