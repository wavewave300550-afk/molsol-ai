import { ButtonState, Dimension, EasingType, Entity, EntityDamageCause, InputButton, ItemStack, Vector3 } from "@minecraft/server";
import { LONG } from "../generated/constants.js";
import { AbilityDef, AbilityRun, Companion, CompanionDef, Motion } from "../core/companion.js";
import { Timeline } from "../core/timeline.js";
import { ground, particle, shake, sound } from "../core/fx.js";
import { blast, enemies } from "../core/combat.js";
import { T } from "../core/lang.js";
import { data, save } from "../core/store.js";
import {
  add,
  angleDelta,
  clamp,
  flatDist,
  forward,
  left,
  lerp,
  lerpAngle,
  lerpV,
  mul,
  rand,
  randInt,
  ring,
  shuffle,
  sub,
  up,
  v3,
  yawOf,
} from "../core/math.js";

/*
 * 001 — THE LONG (龍), the Chinese imperial dragon.
 *
 * Rig facts the choreography relies on (see tools/long_model.py):
 *  - the coil/orbit pivot sits ORBIT*size blocks to the dragon's left of the entity origin,
 *  - the chest sits CHEST*size blocks above the origin,
 *  - a body curl of 19.8*size/R degrees per segment bends the body into a circle of radius R blocks
 *    whose centre is on the dragon's left.
 * Dragon sounds and breath particles are keyed in the client animations; the script adds the world
 * around it: scenery entities, weather, camera, damage and treasure.
 */

const SZ = LONG.sizes;
const DUR = LONG.dur;
const ORBIT = LONG.orbit;
const CHEST = LONG.chest;

// ====================================================================== helpers

/** An ability run built from a timeline, an optional per-tick hook and an idempotent cleanup. */
class Scripted implements AbilityRun {
  private done = false;

  constructor(
    private readonly tl: Timeline,
    private readonly cleanup: () => void,
    private readonly perTick?: (time: number) => boolean | void,
    private readonly onUse?: () => boolean,
  ) {}

  tick(): boolean {
    if (this.done) return false;
    let alive = true;
    if (this.perTick) {
      try {
        alive = this.perTick(this.tl.time) !== false;
      } catch (e) {
        console.warn(`[mythos] ability tick failed: ${e}`);
      }
    }
    alive = this.tl.update() && alive;
    if (!alive) this.finish();
    return alive;
  }

  cancel(): void {
    this.finish();
  }

  use(): boolean {
    return this.onUse ? this.onUse() : false;
  }

  private finish(): void {
    if (this.done) return;
    this.done = true;
    try {
      this.cleanup();
    } catch (e) {
      console.warn(`[mythos] ability cleanup failed: ${e}`);
    }
  }
}

/** Back to the companion pose: follow, normal size, straight body. */
function settle(c: Companion): void {
  c.pose("follow");
  c.size(SZ.follow);
  c.curl(0);
  c.follow();
}

/** Entity origin that puts the coil pivot (the dragon's left) at `pivot`, chest at pivot height + dy. */
function coilOrigin(pivot: Vector3, yaw: number, size: number, dy = 0): Vector3 {
  return up(sub(pivot, mul(left(yaw), ORBIT * size)), dy - CHEST * size);
}

/** Free blocks straight above a point (up to `need`). */
function headroom(dim: Dimension, at: Vector3, need: number): number {
  try {
    const hit = dim.getBlockFromRay(at, { x: 0, y: 1, z: 0 }, {
      maxDistance: need,
      includeLiquidBlocks: false,
      includePassableBlocks: false,
    });
    return hit ? hit.block.location.y - at.y : need;
  } catch {
    return need;
  }
}

/** A bolt of heavenly lightning from `skyY` down to `g`; damages enemies around the impact. */
function lightning(c: Companion, g: Vector3, skyY: number, damage: number, radius = 3): void {
  const dim = c.dim;
  const sc = clamp((skyY - g.y) / 26, 0.3, 1.3);
  c.vfx.spawn(dim, "lightning", g, { variant: randInt(0, 3), scale: sc });
  particle(dim, "mythos:flash_glow", up(g, 1.2), { scale: 1.6 });
  particle(dim, "mythos:lightning_flash", up(g, 0.3));
  particle(dim, "mythos:long_impact_dust", up(g, 0.1));
  sound(dim, "mythos.sfx.lightning", g, 1.0, rand(0.9, 1.1));
  sound(dim, "mythos.sfx.thunder", g, 1.0, rand(0.85, 1.05));
  shake(dim, g, 28, 0.45, 0.45);
  if (damage > 0) {
    blast(dim, up(g, 1), radius, c.owner, {
      damage,
      cause: EntityDamageCause.lightning,
      push: 0.3,
      lift: 0.45,
      fire: 3,
    });
  }
}

// ====================================================================== following

function followMotion(c: Companion): Motion {
  const o = c.owner;
  const yaw = o.getRotation().y;
  c.followYaw = lerpAngle(c.followYaw, yaw, 0.06);
  const fy = c.followYaw;
  const t = c.t / 20;
  const s = SZ.follow;
  const sway = Math.sin(t * 0.7) * 0.5;
  const bob = Math.sin(t * 1.3) * 0.25;
  // chest floats behind the owner's right shoulder; the long body trails away behind
  const chest = add(add(up(o.location, 1.1 + bob), mul(forward(fy), -2.4 * s)), mul(left(fy), -(1.4 + sway)));
  return { pos: up(chest, -CHEST * s), yaw: fy, gain: 0.18, maxSpeed: 2.2 };
}

function appear(c: Companion): void {
  const m = followMotion(c);
  c.spawn(m.pos, m.yaw, LONG.poses.follow, SZ.follow);
  c.follow();
  particle(c.dim, "mythos:long_mist_burst", up(m.pos, CHEST * SZ.follow));
  sound(c.dim, "mythos.long.whoosh", m.pos, 0.8);
}

// ====================================================================== summon

/**
 * Golden clouds and a celestial sigil spread around the master, karst peaks rise, rocks and ancient
 * coins begin to orbit; the Pearl appears first, then the dragon spirals up through the clouds,
 * circles its master twice, settles behind them and roars.
 */
function summonSeq(c: Companion): Timeline {
  const o = c.owner;
  const dim = c.dim;
  const yaw0 = o.getRotation().y;
  const base = o.location;
  const G = ground(dim, base, 1.5, 6);
  const tl = new Timeline(DUR.summon + 0.4);
  const origin = () => coilOrigin(o.location, yaw0, SZ.summon, CHEST * SZ.summon);
  const cine = c.cine.allowed("summon");

  tl.at(0, () => {
    const at = origin();
    c.spawn(at, yaw0, LONG.poses.summon, SZ.summon);
    c.hold(at, yaw0, 0.25, true);
    c.vfx.spawn(dim, "sigil", up(G, 0.05), { scale: 1.15, yaw: yaw0 });
    for (let i = 0; i < 5; i++) {
      c.vfx.spawn(dim, "xiangyun", up(G, rand(0.6, 2.6)), {
        radius: rand(3.6, 4.2),
        phase: i * 72 + rand(-12, 12),
        spin: 18,
        yaw: 0,
      });
    }
    particle(dim, "mythos:mist_ring", up(G, 0.2));
    particle(dim, "mythos:summon_vortex", up(G, 0.1));
    sound(dim, "mythos.sfx.guzheng", base, 1.0);
    sound(dim, "mythos.sfx.mist", base, 0.8);
    if (cine) {
      const d = data(o);
      d.seenSummon = true;
      save(o);
      // behind the right shoulder, looking down at the gathering clouds
      c.cine.shot(dim, add(up(base, 3.6), add(mul(forward(yaw0), -6.5), mul(left(yaw0), -3))), up(base, 1.0), 1.4);
    }
  });
  // the coil stays centred on the master if they move
  tl.every(0.05, 5.5, 0.05, () => c.hold(origin(), yaw0, 0.25));

  // karst peaks erupt around the master (never straight ahead, to keep the view open)
  [50, 110, 180, 250, 310].forEach((a, i) =>
    tl.at(0.3 + i * 0.12, () => {
      const p = ground(dim, ring(base, rand(7.5, 9.5), yaw0 + a + rand(-8, 8)), 4, 10);
      const sc = rand(0.42, 0.62);
      c.vfx.spawn(dim, "pillar", p, { variant: i, scale: sc });
      particle(dim, "mythos:dust_column", p, { scale: sc * 1.6 });
      shake(dim, p, 14, 0.25, 0.5);
    }),
  );
  tl.at(0.3, () => sound(dim, "mythos.sfx.earth", base, 1.0));
  tl.at(0.8, () => {
    for (let i = 0; i < 6; i++) {
      c.vfx.spawn(dim, "rock", up(base, rand(1.4, 3.8)), {
        variant: i,
        radius: rand(4.5, 6),
        phase: i * 60 + rand(-15, 15),
        spin: rand(16, 30) * (i % 2 ? -1 : 1),
        scale: rand(0.6, 1.0),
        yaw: 0,
      });
    }
  });
  tl.at(1.0, () => {
    for (let i = 0; i < 10; i++) {
      c.vfx.spawn(dim, "coin", up(base, rand(0.6, 2.4)), {
        radius: rand(2.2, 3.2),
        phase: i * 36,
        spin: rand(80, 130),
        scale: rand(0.8, 1.1),
        yaw: 0,
      });
    }
  });
  // low clouds the dragon rises through
  tl.at(1.15, () => {
    for (let i = 0; i < 3; i++) {
      c.vfx.spawn(dim, "cloud", up(G, rand(-0.2, 0.4)), {
        variant: 1,
        radius: rand(1.0, 2.5),
        phase: i * 120,
        spin: rand(10, 20),
        scale: rand(0.8, 1.1),
        yaw: 0,
      });
    }
  });
  if (cine) {
    // slow orbit while the dragon circles its master
    tl.every(1.4, 5.0, 0.5, (k) => {
      const a = yaw0 + 200 + k * 13;
      c.cine.shot(dim, ring(o.location, 7.5, a, 3.0 - k * 0.1), up(o.location, 1.4), 0.5, EasingType.Linear);
    });
    // face the roar
    tl.at(5.3, () =>
      c.cine.shot(dim, add(up(o.location, 2.2), mul(forward(yaw0), 6.5)), add(up(o.location, 1.6), mul(left(yaw0), -1)), 0.8),
    );
    tl.at(6.5, () => c.cine.release(1.0));
  }
  tl.at(5.0, () => sound(dim, "mythos.sfx.bell", o.location, 0.9));
  tl.at(5.6, () => {
    sound(dim, "mythos.sfx.gong", o.location, 1.0);
    shake(dim, o.location, 16, 0.6, 0.8);
  });
  // glide to the companion position while roaring
  tl.every(5.6, DUR.summon + 0.4, 0.05, () => {
    const m = followMotion(c);
    c.hold(m.pos, m.yaw, 0.07, false, 0.8);
  });
  tl.at(6.2, () => {
    c.vfx.retreat();
    sound(dim, "mythos.sfx.sink", base, 0.8);
  });
  tl.at(DUR.summon, () => {
    c.pose("follow");
    c.size(SZ.follow);
  });
  return tl;
}

function dismissSeq(c: Companion): Timeline {
  const dim = c.dim;
  const tl = new Timeline(DUR.dismiss + 0.2);
  const pos = c.location;
  const yaw = c.entity?.getRotation().y ?? c.followYaw;
  tl.at(0, () => {
    c.pose("dismiss");
    c.curl(0);
    c.hold(pos, yaw, 0.2);
  });
  tl.at(0.2, () => particle(dim, "mythos:mist_ring", pos));
  tl.at(2.4, () => {
    particle(dim, "mythos:long_gold_burst", up(pos, 2.5));
    sound(dim, "mythos.sfx.bell", pos, 0.6, 1.2);
  });
  return tl;
}

// ====================================================================== 1. Celestial Flight

const FLY = { cruise: 0.62, top: 0.98, climb: 0.42, accel: 0.14 };

/**
 * The dragon swells, swoops under its master and carries them. Flight is driven from the rider's own
 * input so it works the same with keyboard, controller and touch: look to steer, move to fly,
 * jump to rise, sneak (or the scepter) to land. Speed builds while flying straight.
 */
function startFlight(c: Companion): AbilityRun | string {
  const o = c.owner;
  const dim = c.dim;
  if (o.getComponent("minecraft:riding")) return "msg.riding";
  let mounted = false;
  let ridePose = false;
  let landing = false;
  let tries = 0;
  let vel = v3(0, 0, 0);
  let boost = 0;
  let yaw = c.entity?.getRotation().y ?? o.getRotation().y;
  let lastYaw = NaN;
  let gust = -100;

  c.pose("mount");
  c.size(SZ.mount);
  c.curl(0);
  c.event("mythos:mount_on");
  particle(dim, "mythos:mist_ring", o.location);
  sound(dim, "mythos.sfx.ascend", o.location, 0.8);

  const tl = new Timeline(24 * 3600);
  const perTick = (time: number): boolean => {
    const e = c.entity;
    if (!e || !e.isValid || !o.isValid) return false;
    const t = Math.round(time * 20);
    if (landing) return false;
    if (!mounted) {
      // swoop under the master and present the back (seat sits behind the origin)
      const yo = o.getRotation().y;
      c.hold(up(add(o.location, mul(forward(yo), -LONG.seat[2])), 0.35), yo, 0.35);
      if (t >= 18) {
        const rc = e.getComponent("minecraft:rideable");
        const already = rc?.getRiders().some((r) => r.id === o.id) ?? false;
        if (rc && (already || rc.addRider(o))) {
          mounted = true;
          c.free();
          yaw = yo;
          vel = v3(0, 0.3, 0);
          sound(dim, "mythos.sfx.flight", e.location, 0.8);
        } else if (++tries > 40) {
          return false;
        }
      }
      return true;
    }
    // dismounted (sneak / dismount button): the flight is over
    const riding = o.getComponent("minecraft:riding")?.entityRidingOn;
    if (!riding || riding.id !== e.id) return false;
    // only the master may ride
    c.riddenAt = c.t;
    const rc = e.getComponent("minecraft:rideable");
    for (const r of rc?.getRiders() ?? []) if (r.id !== o.id) rc?.ejectRider(r);
    if (!ridePose && t >= 36) {
      c.pose("ride");
      ridePose = true;
    }

    const input = o.inputInfo;
    const mv = input.getMovementVector();
    const look = o.getViewDirection();
    const yo = o.getRotation().y;
    const jump = input.getButtonState(InputButton.Jump) === ButtonState.Pressed;
    const fwd = clamp(mv.y, -1, 1);
    const side = clamp(mv.x, -1, 1);
    boost = fwd > 0.5 ? Math.min(1, boost + 0.012) : Math.max(0, boost - 0.03);
    const speed = lerp(FLY.cruise, FLY.top, boost);
    let target = add(mul(look, fwd * speed * (fwd < 0 ? 0.5 : 1)), mul(left(yo), side * speed * 0.55));
    if (jump) target = add(target, v3(0, FLY.climb, 0));
    if (Math.abs(fwd) < 0.05 && Math.abs(side) < 0.05 && !jump) target = v3(0, Math.sin(time * 2.2) * 0.02, 0);
    if (e.location.y > dim.heightRange.max - 3 && target.y > 0) target = v3(target.x, 0, target.z);
    vel = lerpV(vel, target, FLY.accel);
    e.clearVelocity();
    e.applyImpulse(vel);
    const hs = Math.hypot(vel.x, vel.z);
    yaw = lerpAngle(yaw, hs > 0.08 ? yawOf(vel) : yo, hs > 0.08 ? 0.2 : 0.08);
    if (Number.isNaN(lastYaw) || Math.abs(angleDelta(lastYaw, yaw)) > 0.1) {
      e.setRotation({ x: 0, y: yaw });
      lastYaw = yaw;
    }
    if (hs > 0.35 && t - gust > 66) {
      gust = t;
      sound(dim, "mythos.sfx.flight", e.location, 0.7, rand(0.9, 1.1));
    }
    return true;
  };

  const cleanup = () => {
    const e = c.entity;
    try {
      e?.getComponent("minecraft:rideable")?.ejectRiders();
    } catch {
      // gone
    }
    c.event("mythos:mount_off");
    settle(c);
    if (e?.isValid) particle(dim, "mythos:long_mist_burst", up(e.location, 1));
    // a soft landing from any height
    try {
      if (o.isValid && !o.isOnGround) {
        const h = o.location.y - ground(dim, o.location, 0, 320).y;
        o.addEffect("minecraft:slow_falling", Math.round(clamp(h / 1.6 + 4, 6, 90) * 20), {
          amplifier: 0,
          showParticles: false,
        });
      }
    } catch {
      // effect not applicable
    }
  };
  // using the scepter again lands
  const use = () => {
    landing = true;
    return true;
  };
  return new Scripted(tl, cleanup, perTick, use);
}

// ====================================================================== 2. Mountain Ascension

/**
 * The dragon rears up and slams the earth: a line of ever larger karst spires erupts toward the
 * nearest enemy (or where the master looks), branching toward others, launching foes skyward.
 */
function startMountain(c: Companion): AbilityRun | string {
  const o = c.owner;
  const dim = c.dim;
  const O = o.location;
  const foes = enemies(dim, O, 20, o);
  const dirs: number[] = [foes.length ? yawOf(sub(foes[0].location, O)) : o.getRotation().y];
  for (const f of foes.slice(1)) {
    if (dirs.length >= 3) break;
    const a = yawOf(sub(f.location, O));
    if (dirs.every((d) => Math.abs(angleDelta(d, a)) > 35)) dirs.push(a);
  }
  const main = dirs[0];
  c.pose("mountain");
  c.size(1.1);
  c.curl(0);

  const spire = (yaw: number, d: number, sc: number, k: number) => {
    const p = ground(dim, add(add(O, mul(forward(yaw), d)), mul(left(yaw), rand(-0.5, 0.5))), 4, 12);
    c.vfx.spawn(dim, "spire", p, { variant: k, scale: sc });
    particle(dim, "mythos:dust_column", p, { scale: sc });
    particle(dim, "mythos:debris", up(p, 0.5));
    sound(dim, "mythos.sfx.rock", p, 1.0, rand(0.85, 1.1));
    shake(dim, p, 12 + sc * 6, 0.25 + sc * 0.2, 0.35);
    blast(dim, up(p, 1), 1.8 + sc, o, { damage: 7 + 4 * sc, push: 0.5, lift: 0.9 + 0.3 * sc });
  };

  const tl = new Timeline(DUR.mountain + 0.3);
  // hover beside the master, facing the target
  const perTick = () => {
    c.hold(add(up(o.location, 0.9), mul(left(main), -2.0)), main, 0.25);
  };
  tl.at(1.45, () => {
    const hit = ground(dim, add(O, mul(forward(main), 1.5)), 3, 8);
    c.vfx.spawn(dim, "ring", up(hit, 0.15), { variant: 1, scale: 1.3 });
    particle(dim, "mythos:long_impact_dust", hit);
    sound(dim, "mythos.sfx.earth", hit, 1.0);
    shake(dim, hit, 20, 0.8, 0.6);
  });
  for (let k = 0; k < 7; k++) {
    tl.at(1.5 + k * 0.13, () => spire(main, 3 + k * 2.3, 0.7 + 0.09 * k + (k === 6 ? 0.6 : 0), k));
  }
  dirs.slice(1).forEach((d, j) => {
    for (let k = 0; k < 4; k++) tl.at(1.62 + k * 0.15 + j * 0.05, () => spire(d, 3.5 + k * 2.4, 0.6 + 0.1 * k, k + j));
  });
  tl.at(3.2, () => {
    c.vfx.retreat(["spire", "ring"]);
    sound(dim, "mythos.sfx.sink", O, 0.9);
  });
  return new Scripted(
    tl,
    () => {
      c.vfx.retreat();
      settle(c);
    },
    perTick,
  );
}

// ====================================================================== 3. Mandate of Heaven

/**
 * The dragon soars skyward and calls a thunderstorm, circling beneath it while heavenly lightning
 * strikes the enemies around its master, then descends.
 */
function startMandate(c: Companion): AbilityRun | string {
  const o = c.owner;
  const dim = c.dim;
  const G = o.location;
  if (headroom(dim, o.getHeadLocation(), 8) < 8) return "msg.need_sky";
  const H = Math.max(6, Math.min(10, dim.heightRange.max - G.y - 6));
  const C = up(G, H + 3);
  const R = 9;
  const size = 1.5;
  const W = 75;
  const start = c.location;
  const a0 = flatDist(start, G) > 0.5 ? yawOf(sub(start, G)) : o.getRotation().y + 180;
  let yaw = c.entity?.getRotation().y ?? a0 - 90;
  c.pose("mandate");
  c.size(size);
  c.curl(0);

  const tl = new Timeline(DUR.mandate + 0.4);
  const perTick = (time: number) => {
    if (time < 2.0) {
      // ascend to the circle, already turning into its direction
      yaw = lerpAngle(yaw, a0 - 90, 0.12);
      c.hold(ring(G, R, a0, H), yaw, 0.09, false, 1.2);
    } else if (time < 7.4) {
      const a = a0 - W * (time - 2.0);
      c.curl((19.8 * size) / R);
      c.hold(ring(G, R, a, H), a - 90, 0.5, false, 2.0);
    } else {
      c.curl(0);
      const m = followMotion(c);
      c.hold(m.pos, m.yaw, 0.08, false, 1.0);
    }
  };
  tl.at(0.8, () => {
    c.vfx.spawn(dim, "storm", C, { scale: 0.8 });
    particle(dim, "mythos:storm_mist", C);
    sound(dim, "mythos.sfx.storm", C, 1.0);
    sound(dim, "mythos.sfx.wind", G, 0.8);
  });
  tl.at(2.0, () => sound(dim, "mythos.sfx.rain", G, 0.9));
  tl.every(1.6, 8.0, 0.15, () => {
    for (let i = 0; i < 4; i++) particle(dim, "mythos:rain", add(C, v3(rand(-12, 12), -1.5, rand(-12, 12))));
  });
  const struck = new Set<string>();
  for (const at of [2.7, 3.25, 3.9, 4.35, 4.75, 5.1, 5.6, 6.3, 6.75, 7.15]) {
    tl.at(at, () => {
      const f = enemies(dim, G, 20, o).find((x) => !struck.has(x.id));
      let target: Vector3;
      if (f) {
        struck.add(f.id);
        target = f.location;
      } else {
        target = ring(G, rand(4, 13), rand(0, 360));
      }
      lightning(c, ground(dim, target, 3, 16), C.y, 10);
    });
  }
  tl.at(8.0, () => c.vfx.retreat(["storm"]));
  tl.at(DUR.mandate, () => settle(c));
  return new Scripted(
    tl,
    () => {
      c.vfx.retreat();
      settle(c);
    },
    perTick,
  );
}

// ====================================================================== 4. Infinite Prosperity

interface Loot {
  id: string;
  n: number;
}

function prosperityLoot(): Loot[] {
  const out: Loot[] = [];
  const split = (id: string, total: number, per: [number, number]) => {
    while (total > 0) {
      const n = Math.min(total, randInt(per[0], per[1]));
      out.push({ id, n });
      total -= n;
    }
  };
  split("minecraft:gold_ingot", randInt(5, 8), [1, 2]);
  split("minecraft:emerald", randInt(3, 6), [1, 2]);
  split("minecraft:diamond", randInt(1, 3), [1, 1]);
  split("minecraft:gold_nugget", randInt(8, 14), [3, 4]);
  return shuffle(out);
}

/**
 * A ritual about the raised Pearl: ancient coins, ingots and treasures orbit and are drawn in,
 * the Pearl bursts and showers its master with real gold, emeralds and diamonds.
 */
function startProsperity(c: Companion): AbilityRun | string {
  const o = c.owner;
  const dim = c.dim;
  const yawO = o.getRotation().y;
  const R = ground(dim, add(o.location, mul(forward(yawO), 3.6)), 2, 8);
  const dYaw = yawO + 180;
  const size = 1.0;
  const pearl = up(R, 0.6 + 3.9);
  c.pose("prosperity");
  c.size(size);
  c.curl(0);
  c.hold(up(sub(R, mul(left(dYaw), ORBIT * size)), 0.6), dYaw, 0.2);

  const tl = new Timeline(DUR.prosperity + 0.4);
  tl.at(0, () => {
    c.vfx.spawn(dim, "sigil", up(R, 0.05), { scale: 0.9, yaw: dYaw });
    particle(dim, "mythos:summon_vortex", up(R, 0.1));
    sound(dim, "mythos.sfx.guzheng", R, 0.9, 1.06);
    for (let i = 0; i < 4; i++) {
      c.vfx.spawn(dim, "xiangyun", up(R, rand(0.8, 2.4)), { radius: rand(3.0, 3.6), phase: i * 90, spin: 24, yaw: 0 });
    }
  });
  const orbiting = (kind: "coin" | "ingot" | "treasure", k: number, r: [number, number], spin: [number, number]) => {
    const p = up(R, rand(0.8, 3.2));
    c.vfx.spawn(dim, kind, p, {
      variant: k,
      radius: rand(r[0], r[1]),
      phase: k * 47 + rand(0, 30),
      spin: rand(spin[0], spin[1]),
      lift: pearl.y - p.y,
      scale: rand(0.85, 1.1),
      yaw: 0,
    });
    if (kind !== "treasure") sound(dim, "mythos.sfx.coin", p, 0.45, rand(0.9, 1.25));
  };
  tl.every(0.6, 3.4, 0.28, (k) => orbiting("coin", k, [2.2, 3.4], [90, 140]));
  tl.every(1.0, 3.2, 0.36, (k) => orbiting("ingot", k, [2.6, 3.4], [50, 80]));
  [1.6, 2.3, 3.0].forEach((at, k) =>
    tl.at(at, () => {
      orbiting("treasure", k, [2.4, 2.8], [40, 60]);
      sound(dim, "mythos.sfx.bell", pearl, 0.5, 1.0 + k * 0.12);
    }),
  );
  tl.at(3.6, () => particle(dim, "mythos:energy_converge", pearl, { scale: 0.8, duration: 1.0 }));
  tl.at(3.9, () => c.vfx.charge(["coin", "ingot", "treasure"]));
  tl.at(4.6, () => {
    particle(dim, "mythos:flash_glow", pearl, { scale: 2.4 });
    particle(dim, "mythos:coin_rain", pearl, { scale: 1.0 });
    c.vfx.spawn(dim, "ring", up(R, 0.2), { variant: 0, scale: 1.6 });
    sound(dim, "mythos.sfx.treasure", pearl, 1.0);
    shake(dim, R, 12, 0.3, 0.4);
  });
  // real treasure fountains from the Pearl
  const loot = prosperityLoot();
  const gap = 2.4 / loot.length;
  loot.forEach((l, i) =>
    tl.at(4.8 + i * gap, () => {
      try {
        const item = dim.spawnItem(new ItemStack(l.id, l.n), pearl);
        const a = rand(0, Math.PI * 2);
        const s = rand(0.1, 0.2);
        item.applyImpulse({ x: Math.cos(a) * s, y: rand(0.18, 0.32), z: Math.sin(a) * s });
      } catch {
        // chunk unloaded
      }
      particle(dim, "mythos:coin_sparkle", pearl);
      sound(dim, "mythos.sfx.coin", pearl, 0.6, rand(0.95, 1.3));
    }),
  );
  tl.at(6.6, () => c.vfx.retreat());
  tl.at(DUR.prosperity, () => settle(c));
  return new Scripted(tl, () => {
    c.vfx.retreat();
    settle(c);
  });
}

// ====================================================================== 5. Celestial Empire

/**
 * The ultimate. Stage I: the dragon swells to colossal size and rises as monumental peaks erupt in a
 * ring and the heavens open. Stage II: it coils about a giant radiant Pearl while rocks orbit and
 * golden beams rise from every peak. Stage III: everything is drawn into the Pearl, lightning strikes
 * the peaks. Stage IV: the Pearl bursts — shockwaves, lightning on every foe, a vast blast and the
 * Emperor's blessing. Stage V: the empire sinks back into the earth.
 */
function startEmpire(c: Companion): AbilityRun | string {
  const o = c.owner;
  const dim = c.dim;
  if (headroom(dim, o.getHeadLocation(), 8) < 8) return "msg.need_sky";
  const yaw0 = o.getRotation().y;
  const O = o.location;
  const ahead = add(O, mul(forward(yaw0), 10));
  const G = v3(ahead.x, Math.max(ground(dim, ahead, 4, 14).y, O.y - 6), ahead.z);
  const lift = Math.max(5, Math.min(9.5, dim.heightRange.max - G.y - 10));
  const P = up(G, lift);
  const size = SZ.empire;
  const coilYaw = yaw0 + 90;
  const coil = coilOrigin(P, coilYaw, size);
  const rise = up(sub(G, mul(forward(yaw0), 4)), 6);
  const cine = c.cine.allowed("ultimate");
  let yaw = c.entity?.getRotation().y ?? yaw0;
  let pearlE: Entity | undefined;
  const tops: Vector3[] = [];
  const PEAK = [11.47, 12.96, 14.71];

  c.pose("empire");
  c.size(size);
  c.curl(0);

  const tl = new Timeline(DUR.empire + 0.4);
  const perTick = (time: number) => {
    if (time < 2.4) {
      yaw = lerpAngle(yaw, yaw0, 0.1);
      c.hold(rise, yaw, 0.06, false, 1.0);
    } else if (time < 3.2) {
      yaw = lerpAngle(yaw, coilYaw, 0.15);
      c.hold(coil, yaw, 0.15, false, 1.6);
    } else if (time < 12.6) {
      c.hold(coil, coilYaw, 0.5, false, 1.6);
    } else {
      const m = followMotion(c);
      c.hold(m.pos, m.yaw, 0.08, false, 1.2);
    }
  };

  // ---- stage I: transformation, peaks, the heavens open
  tl.at(0, () => {
    c.vfx.spawn(dim, "sigil", up(G, 0.05), { scale: 2.0, yaw: yaw0 });
    particle(dim, "mythos:mist_ring", up(G, 0.2));
    sound(dim, "mythos.sfx.earth", O, 1.0);
    try {
      o.onScreenDisplay.setTitle(T("long.ability.empire"), {
        subtitle: T("long.empire.subtitle"),
        fadeInDuration: 10,
        stayDuration: 50,
        fadeOutDuration: 20,
      });
      o.addEffect("minecraft:resistance", 260, { amplifier: 3, showParticles: false });
    } catch {
      // player unavailable
    }
    if (cine) c.cine.shot(dim, add(up(O, 5.5), mul(forward(yaw0), -8)), up(G, 6), 1.6);
  });
  for (let i = 0; i < 8; i++) {
    tl.at(0.4 + i * 0.2, () => {
      const a = yaw0 + 22.5 + i * 45;
      const p = ground(dim, up(ring(G, 18, a), 6), 4, 24);
      const v = i % 3;
      const sc = rand(0.95, 1.25);
      c.vfx.spawn(dim, "pillar", p, { variant: v, scale: sc });
      particle(dim, "mythos:dust_column", p, { scale: sc * 2.4 });
      sound(dim, "mythos.sfx.rock", p, 1.0, rand(0.7, 0.85));
      shake(dim, p, 30, 0.45, 0.6);
      tops.push(up(p, PEAK[v] * sc));
    });
  }
  tl.at(0.7, () => sound(dim, "mythos.sfx.gong", O, 1.0, 0.9));
  tl.at(1.0, () => {
    for (let i = 0; i < 8; i++) {
      c.vfx.spawn(dim, "xiangyun", up(G, rand(2, 5)), { radius: 9.5, phase: i * 45, spin: 14, scale: 1.4, yaw: 0 });
    }
    c.vfx.spawn(dim, "cloud", up(G, 17), { variant: 0, scale: 3.0 });
  });

  // ---- stage II: the giant Pearl, the coil, orbiting rocks, golden beams
  tl.at(2.4, () => {
    pearlE = c.vfx.spawn(dim, "pearl", up(P, -3.0 * 1.3), { scale: 1.3 });
    sound(dim, "mythos.long.pearl", P, 1.0);
    sound(dim, "mythos.sfx.bell", P, 1.0, 0.9);
  });
  tl.at(3.2, () => {
    for (let i = 0; i < 10; i++) {
      const p = up(P, rand(-3, 3));
      c.vfx.spawn(dim, "rock", p, {
        variant: i,
        radius: rand(7, 9),
        phase: i * 36,
        spin: rand(14, 24),
        lift: P.y - p.y,
        scale: rand(1.2, 1.8),
        yaw: 0,
      });
    }
  });
  tl.at(4.0, () => {
    for (const t of tops) c.vfx.spawn(dim, "beam", up(t, -0.5), { scale: 1.2 });
    sound(dim, "mythos.sfx.ascend", P, 1.0);
  });
  if (cine) {
    // slow orbit inside the ring of peaks, looking up at the coil
    const orbitShot = (k: number, ease: number, type: EasingType) =>
      c.cine.shot(dim, ring(G, 13, yaw0 + 180 + k * 6, lift - 3.5), P, ease, type);
    tl.at(3.2, () => orbitShot(0, 1.0, EasingType.InOutSine));
    tl.every(4.2, 9.0, 0.5, (k) => orbitShot(k + 2, 0.5, EasingType.Linear));
  }

  // ---- stage III: the charge
  tl.at(5.0, () => {
    sound(dim, "mythos.sfx.empire_charge", P, 1.0);
    particle(dim, "mythos:energy_converge", P, { scale: 1.4, duration: 5.0 });
  });
  for (const [i, at] of [5.0, 6.0, 7.0, 8.0, 8.6, 9.2].entries()) {
    tl.at(at, () => {
      if (!tops.length) return;
      const t = tops[(i * 3) % tops.length];
      lightning(c, t, G.y + 24, 0);
    });
  }
  tl.at(6.5, () => {
    c.vfx.charge(["rock"]);
    c.vfx.stage(pearlE, 3);
  });
  if (cine) tl.at(9.3, () => c.cine.shot(dim, ring(G, 9, yaw0 + 180 + 36, lift + 1), P, 0.6));

  // ---- stage IV: the finale
  tl.at(10.0, () => {
    c.vfx.retreatEntity(pearlE);
    sound(dim, "mythos.sfx.empire_finale", P, 1.0);
    sound(dim, "mythos.sfx.empire_finale", o.location, 0.6);
    particle(dim, "mythos:flash_glow", P, { scale: 4 });
    particle(dim, "mythos:finale_sparks", P);
    c.vfx.spawn(dim, "ring", up(G, 0.3), { variant: 0, scale: 5 });
    c.vfx.spawn(dim, "ring", up(G, 0.2), { variant: 1, scale: 4 });
    const foes = enemies(dim, G, 24, o).slice(0, 6);
    for (const f of foes) lightning(c, ground(dim, f.location, 2, 10), P.y + 8, 8, 2.5);
    for (let i = foes.length; i < 4; i++) lightning(c, ground(dim, ring(G, rand(6, 16), rand(0, 360)), 4, 16), P.y + 8, 0);
    blast(dim, G, 22, o, { damage: 24, cause: EntityDamageCause.magic, push: 2.2, lift: 0.9 });
    shake(dim, G, 40, 1.2, 1.2);
    try {
      o.addEffect("minecraft:regeneration", 200, { amplifier: 1 });
      o.addEffect("minecraft:strength", 600, { amplifier: 0 });
      o.addEffect("minecraft:resistance", 600, { amplifier: 1 });
    } catch {
      // player unavailable
    }
  });
  if (cine) {
    tl.at(10.6, () => c.cine.shot(dim, ring(G, 20, yaw0 + 180 + 40, lift + 3), up(G, lift * 0.6), 1.0));
    tl.at(11.8, () => c.cine.release(1.2));
  }

  // ---- stage V: the empire sinks back into the earth
  tl.at(11.4, () => {
    c.size(SZ.follow);
    c.vfx.retreat();
    sound(dim, "mythos.sfx.sink", G, 1.0);
  });
  tl.at(DUR.empire, () => settle(c));
  return new Scripted(
    tl,
    () => {
      c.vfx.retreat();
      c.cine.release(0.8);
      settle(c);
    },
    perTick,
  );
}

// ====================================================================== definition

const abilities: AbilityDef[] = [
  { id: "flight", icon: "textures/mythos/ui/flight", cooldown: 15, start: startFlight },
  { id: "mountain", icon: "textures/mythos/ui/mountain", cooldown: 18, start: startMountain },
  { id: "mandate", icon: "textures/mythos/ui/mandate", cooldown: 40, start: startMandate },
  { id: "prosperity", icon: "textures/mythos/ui/prosperity", cooldown: 300, start: startProsperity },
  { id: "empire", icon: "textures/mythos/ui/empire", cooldown: 120, start: startEmpire },
];

export const TheLong: CompanionDef = {
  id: "long",
  entity: LONG.id,
  icon: "textures/mythos/ui/long",
  poses: LONG.poses,
  abilities,
  summon: summonSeq,
  dismiss: dismissSeq,
  appear,
  follow: followMotion,
};
