import { Dimension, EasingType, Player, Vector3, system } from "@minecraft/server";
import { add, mul, up } from "./math.js";
import { data } from "./store.js";

export type CineKind = "summon" | "ultimate";

/**
 * Cinematic camera for one player. Every shot is eased; the camera is always
 * handed back (released or cleared) when a sequence ends or is interrupted.
 */
export class Cinema {
  private active = false;
  private token = 0;

  constructor(private readonly p: Player) {}

  /** Whether this player wants a cinematic camera for this kind of moment. */
  allowed(kind: CineKind): boolean {
    const d = data(this.p);
    if (d.cine === 2) return false;
    if (d.cine === 1) return true;
    // smart: the ultimate, plus the very first summon
    return kind === "ultimate" || !d.seenSummon;
  }

  get isActive(): boolean {
    return this.active;
  }

  /** Move the camera to `location`, looking at `facing`. */
  shot(dim: Dimension, location: Vector3, facing: Vector3, ease = 0, type: EasingType = EasingType.InOutSine): void {
    if (!this.p.isValid) return;
    const loc = clearSpot(dim, location);
    try {
      this.p.camera.setCamera(
        "minecraft:free",
        ease > 0
          ? { location: loc, facingLocation: facing, easeOptions: { easeTime: ease, easeType: type } }
          : { location: loc, facingLocation: facing },
      );
      this.active = true;
      this.token++;
    } catch {
      // camera unavailable (e.g. player not fully loaded)
    }
  }

  /** Ease back to the player's eyes, then hand control back. */
  release(ease = 1.0): void {
    if (!this.active || !this.p.isValid) return;
    try {
      const eye = this.p.getHeadLocation();
      const look = this.p.getViewDirection();
      this.p.camera.setCamera("minecraft:free", {
        location: eye,
        facingLocation: add(eye, mul(look, 10)),
        easeOptions: { easeTime: ease, easeType: EasingType.InOutSine },
      });
    } catch {
      this.clear();
      return;
    }
    const token = ++this.token;
    system.runTimeout(() => {
      if (token === this.token) this.clear();
    }, Math.round(ease * 20) + 1);
  }

  /** Give the normal camera back immediately. */
  clear(): void {
    if (!this.active) return;
    this.active = false;
    this.token++;
    try {
      if (this.p.isValid) this.p.camera.clear();
    } catch {
      // player left
    }
  }
}

/** Nudge a camera position upward out of solid blocks. */
function clearSpot(dim: Dimension, at: Vector3): Vector3 {
  let p = at;
  for (let k = 0; k < 8; k++) {
    try {
      const b = dim.getBlock(p);
      if (!b || b.isAir || b.isLiquid) return p;
    } catch {
      return p;
    }
    p = up(p, 1);
  }
  return p;
}
