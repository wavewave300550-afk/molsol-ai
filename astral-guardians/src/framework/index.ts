/**
 * Public surface of the Astral Guardian framework - everything a guardian module needs.
 * See docs/ADDING_A_GUARDIAN.md for a walkthrough.
 */
export { framework, Framework } from "./framework.js";
export { GuardianSession } from "./session.js";
export type { GuardWindow, SessionState } from "./session.js";
export { Action } from "./action.js";
export type { EndReason } from "./action.js";
export { freeze, pvpEnabled } from "./freeze.js";
export type { FreezeEffects, FreezeOptions, FreezeZone } from "./freeze.js";
export { aimTarget, dealDamage, isValidTarget, knockback, targetsInCone, targetsInRadius, targetsOnLine, tryEffect } from "./combat.js";
export type { HitOptions } from "./combat.js";
export { launchShot, spawnProp } from "./props.js";
export type { ShotOptions } from "./props.js";
export { ledger, CAGE_BLOCK } from "./ledger.js";
export type { BlockRecord } from "./ledger.js";
export { borrowBlock, returnBlock, startLoans, loansOut } from "./borrow.js";
export type { Loan } from "./borrow.js";
export { rewind } from "./rewind.js";
export type { RewindResult } from "./rewind.js";
export { launchDrone, removeProp } from "./props.js";
export type { DroneOptions } from "./props.js";
import * as fx from "./fx.js";
import * as vec from "./math.js";
export { fx, vec };
export type {
    AbilityContext,
    AbilityDefinition,
    Anchor,
    BasicAttackDefinition,
    FollowOffset,
    GuardianDefinition,
    GuardianSounds,
} from "./types.js";
