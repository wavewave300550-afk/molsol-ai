import * as THREE from 'three';
import type { Sfx } from '../../core/audio';
import type { Side } from '../../core/types';
import { ease, lerp, type Ease, type Tweens } from '../../core/tween';
import type { BattleFx } from '../fx/BattleFx';
import type { UnitModel } from '../models/PlaceholderModel';

/** A unit on the battlefield as the move scripts see it. */
export interface MoveUnit {
  model: UnitModel;
  home: THREE.Vector3;
  facing: number;
  side: Side;
}

/** What a character's signature moves may use from the battle scene. */
export interface MoveStage {
  readonly tweens: Tweens;
  /** Outline (quality) setting for props built during a move. */
  readonly outlines: boolean;
  readonly fx: BattleFx;
  view(uid: string): MoveUnit;
  anchor(uid: string, k?: number): THREE.Vector3;
  shake(amount: number): void;
  /** Moves the camera focus towards a point (amount 0..1) and zooms (1 = default). */
  cameraFocus(at: THREE.Vector3, amount: number, zoom: number, seconds: number): Promise<void>;
  sfx(name: Sfx): void;
}

/**
 * Character-specific battle choreography. Every step runs on the scene's
 * tweens (so pausing works); `onImpact` must be called exactly once, at the
 * frame the hit lands, so damage numbers sync with the visuals.
 */
export interface SignatureMoves {
  normal(st: MoveStage, uid: string, target: string, onImpact: () => void): Promise<void>;
  /** Wind-up, played together with the Ultimate cut-in banner. */
  ultCharge(st: MoveStage, uid: string): Promise<void>;
  ultRelease(st: MoveStage, uid: string, targets: string[], onImpact: () => void): Promise<void>;
  /** Extra reaction layered on the shared hit flash / knock-back. */
  hit(st: MoveStage, uid: string, strong: boolean): void;
  /** Collapse animation before the shared fade-out. */
  defeat(st: MoveStage, uid: string): Promise<void>;
  victory(st: MoveStage, uid: string): Promise<void>;
}

/** Tweens rig controls of a model towards target values. */
export function tweenRig(st: MoveStage, model: UnitModel, to: Record<string, number>, seconds: number, easing: Ease = ease.inOut): Promise<void> {
  const rig = model.rig;
  if (!rig) return st.tweens.wait(seconds);
  const from: Record<string, number> = {};
  for (const k of Object.keys(to)) from[k] = rig[k] ?? 0;
  return st.tweens.run(
    seconds,
    (t) => {
      for (const k of Object.keys(to)) rig[k] = lerp(from[k], to[k], t);
    },
    easing,
  );
}

/** Horizontal unit direction from one unit's home to another's. */
export function dirBetween(st: MoveStage, from: string, to: string): THREE.Vector3 {
  return st.view(to).home.clone().sub(st.view(from).home).setY(0).normalize();
}

/** Average home position of several units. */
export function centerOf(st: MoveStage, uids: string[]): THREE.Vector3 {
  const c = new THREE.Vector3();
  for (const u of uids) c.add(st.view(u).home);
  return uids.length ? c.divideScalar(uids.length) : c;
}
