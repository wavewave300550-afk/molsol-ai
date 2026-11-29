import { Entity, Player, Vector3 } from "@minecraft/server";
import { CONFIG } from "../config.js";
import { add, clamp, dot, horizontal, length, normalize, pitchOf, scale, sub, yawForward, yawOf, yawRight } from "./math.js";
import type { Anchor, FollowOffset } from "./types.js";

/**
 * Moves a guardian entity to wherever its anchor says it should be.
 *
 * "smooth" mode steers the entity with velocity, so every client interpolates the motion and the
 * guardian glides after its owner instead of stepping at 20 Hz. The mover watches whether the
 * server actually moves the entity as commanded and silently drops to per-tick teleports if not,
 * so the guardian can never be left behind.
 */

export interface MoverState {
    smooth: boolean;
    /** Force a teleport on the next update (fresh spawn, anchor jump). */
    snap: boolean;
    lastPos: Vector3 | undefined;
    lastCmd: Vector3 | undefined;
    lastOwnerPos: Vector3 | undefined;
    /** Yaw last forced onto the entity with a teleport. */
    lastYaw: number | undefined;
    badTicks: number;
}

export function newMoverState(): MoverState {
    return {
        smooth: CONFIG.followMode === "smooth",
        snap: true,
        lastPos: undefined,
        lastCmd: undefined,
        lastOwnerPos: undefined,
        lastYaw: undefined,
        badTicks: 0,
    };
}

export interface Placement {
    pos: Vector3;
    yaw: number;
    /** Body tilt in degrees (positive = leaning down), driven into the `astral:aim` property. */
    aim: number;
    /** Proportional gain of the velocity controller. */
    gain: number;
}

const SNAP_DISTANCE = 6;
const MAX_SPEED = 2.4;
/** Degrees the facing may drift before it is forced with an in-place teleport. */
const YAW_STEP = 2;

export function resolveAnchor(owner: Player, anchor: Anchor, follow: FollowOffset): Placement {
    const base = owner.location;
    const rot = owner.getRotation();
    const fwd = yawForward(rot.y);
    const right = yawRight(rot.y);
    switch (anchor.kind) {
        case "front": {
            const pos = add(base, add(scale(fwd, anchor.distance), scale(right, anchor.side ?? 0)));
            pos.y += anchor.up ?? 0.1;
            return { pos, yaw: rot.y, aim: anchor.aim ? clamp(rot.x, -50, 50) : 0, gain: 0.85 };
        }
        case "entity": {
            const t = anchor.target;
            if (t.isValid) {
                const tl = t.location;
                const dir = normalize(horizontal(sub(tl, base)), fwd);
                const pos = sub(tl, scale(dir, anchor.distance));
                pos.y = tl.y + (anchor.up ?? 0);
                // lean towards the middle of the target's body
                let mid = tl.y + 0.9;
                try {
                    mid = (tl.y + t.getHeadLocation().y) / 2;
                } catch {
                    /* keep the estimate */
                }
                const toMid = { x: dir.x * anchor.distance, y: mid - (pos.y + 1.85), z: dir.z * anchor.distance };
                return { pos, yaw: yawOf(dir, rot.y), aim: clamp(pitchOf(toMid), -50, 50), gain: 0.9 };
            }
            // target vanished: stay in front of the owner
            const pos = add(base, scale(fwd, 1.4));
            pos.y += 0.1;
            return { pos, yaw: rot.y, aim: 0, gain: 0.85 };
        }
        case "point":
            return { pos: { ...anchor.location }, yaw: anchor.yaw, aim: 0, gain: 0.85 };
        case "follow":
        default: {
            const o = anchor.kind === "follow" && anchor.offset ? { ...follow, ...anchor.offset } : follow;
            const pos = add(base, add(scale(fwd, -o.back), scale(right, o.side)));
            pos.y += o.up;
            return { pos, yaw: rot.y, aim: 0, gain: 0.5 };
        }
    }
}

/** Move the guardian one tick towards `want`. */
export function moveGuardian(g: Entity, owner: Player, st: MoverState, want: Placement): void {
    const cur = g.location;
    const ownerPos = owner.location;
    const ownerStep = st.lastOwnerPos ? sub(ownerPos, st.lastOwnerPos) : { x: 0, y: 0, z: 0 };
    st.lastOwnerPos = { x: ownerPos.x, y: ownerPos.y, z: ownerPos.z };
    const err = sub(want.pos, cur);
    const dist = length(err);

    if (st.smooth && st.lastCmd && st.lastPos) {
        // feedback: did last tick's velocity command actually move the entity?
        const cmdLen = length(st.lastCmd);
        if (cmdLen > 0.15) {
            const eff = dot(sub(cur, st.lastPos), st.lastCmd) / (cmdLen * cmdLen);
            st.badTicks = eff < 0.25 ? st.badTicks + 1 : Math.max(0, st.badTicks - 2);
            if (st.badTicks >= 10) {
                st.smooth = false;
                if (CONFIG.debug) console.warn("[astral] velocity steering had no effect - falling back to teleports");
            }
        }
    }
    st.lastPos = { x: cur.x, y: cur.y, z: cur.z };

    if (!st.smooth || st.snap || dist > SNAP_DISTANCE || length(ownerStep) > 3) {
        st.snap = false;
        st.lastCmd = undefined;
        try {
            g.teleport(want.pos, { rotation: { x: 0, y: want.yaw }, keepVelocity: false, checkForBlocks: false });
            st.lastYaw = want.yaw;
        } catch {
            /* destination not loaded this tick */
        }
        return;
    }
    let v = add(scale(err, want.gain), ownerStep);
    const speed = length(v);
    if (speed > MAX_SPEED) v = scale(v, MAX_SPEED / speed);
    try {
        // Facing: a teleport is the one call that is certain to turn a mob's body, so the yaw is
        // forced that way (in place, keeping the glide) whenever it has changed noticeably;
        // setRotation covers the small steps in between.
        if (st.lastYaw === undefined || Math.abs(angleDiff(want.yaw, st.lastYaw)) > YAW_STEP) {
            g.teleport(cur, { rotation: { x: 0, y: want.yaw }, keepVelocity: true, checkForBlocks: false });
            st.lastYaw = want.yaw;
        }
        g.setRotation({ x: 0, y: want.yaw });
        g.clearVelocity();
        g.applyImpulse(v);
        st.lastCmd = v;
    } catch {
        st.smooth = false;
        st.snap = true;
    }
}

/** Smallest signed difference a - b between two angles in degrees. */
function angleDiff(a: number, b: number): number {
    let d = (a - b) % 360;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
}
