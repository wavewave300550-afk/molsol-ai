import { Entity } from "@minecraft/server";
import { PROP_VARIANT, RED_DRAGON as A } from "../generated/anims.js";
import { Act } from "../framework/action.js";
import { Ability, Boss, BossConfig } from "../framework/boss.js";
import { bodyCenter, capsule, cylinder, damage, groundRing, hitArea, playersNear, sector, sphere, victimsNear } from "../framework/combat.js";
import { registerBoss } from "../framework/director.js";
import {
  COLOR, flash, groundY, hint, onGround, particle, safeDest, shake, shockwave, sound, tgCircle, tgLine, tgSector, title,
} from "../framework/fx.js";
import { V3, add, angleDelta, clamp, dirOf, distXZ, easeIn, easeOut, lerp, mul, normXZ, perp, rand, rotY, sub, yawOf } from "../framework/math.js";
import { Prop } from "../framework/summon.js";

const FIRE = { red: 1.0, green: 0.42, blue: 0.1 };
const EMBER = { red: 1.0, green: 0.72, blue: 0.26 };

const CFG: BossConfig = {
  key: "red_dragon",
  anims: A,
  speed: { walk: 0.16, run: 0.32, strafe: 0.16, back: 0.13 },
  band: [4, 9],
  aggro: 40,
  phase2: 0.6,
  phase3: 0.3,
  gcd: [[14, 26], [10, 20], [7, 15]],
  dodgeCd: [100, 80, 60],
  dodgeChance: [0.5, 0.6, 0.7],
  color: FIRE,
  titleKey: "epf.boss.red_dragon.title",
  subtitleKey: "epf.boss.red_dragon.subtitle",
  phaseKeys: ["epf.phase.red_dragon.2", "epf.phase.red_dragon.3"],
  defeatKey: "epf.defeat.red_dragon",
  introSound: "epf.dragon.intro",
  defeatSound: "epf.dragon.defeat",
  hover: 1.0,
};

const UP = (p: V3, h: number): V3 => ({ x: p.x, y: p.y + h, z: p.z });

export class RedDragon extends Boss {
  private readonly abilities: Ability[];

  constructor(e: Entity, fresh: boolean) {
    super(e, CFG, fresh);
    this.abilities = [
      { id: "claw_rake", cd: 40, range: [0, 3.6], weight: (_b, d) => (d < 3 ? 6 : 3), start: () => this.clawRake() },
      { id: "tail_lash", cd: 80, range: [0, 4.6], weight: () => 2 + (this.playerBehind(4.6) ? 6 : 0), start: () => this.tailLash() },
      { id: "ember_lance", cd: 150, range: [4, 22], weight: (_b, d) => (d > 6 ? 5 : 2.5), start: () => this.emberLance() },
      { id: "wingbeat", cd: 200, range: [0, 8], weight: (_b, d) => (d < 5 ? 5 : 3), start: () => this.wingbeat() },
      { id: "meteor", cd: 340, range: [0, 24], weight: () => 3.5, start: () => this.crimsonMeteor() },
      { id: "blazing_circle", cd: 300, range: [0, 12], weight: () => 3, start: () => this.blazingCircle() },
      { id: "breath", cd: 260, range: [0, 9], weight: (_b, d) => (d < 7 ? 4 : 2), start: () => this.dragonsBreath() },
      { id: "cataclysm", cd: 1300, phase: [3, 3], range: [0, 30], weight: () => 2.5, start: () => this.cataclysm(false) },
    ];
    if (!fresh && this.phase >= 3) this.cooldown("cataclysm", 600);
  }

  kit(): Ability[] {
    return this.abilities;
  }

  private mk(name: keyof typeof A, length?: number): Act {
    return new Act(name, A[name], length);
  }

  private playerBehind(r: number): boolean {
    for (const p of playersNear(this.dim, this.loc, r)) {
      if (Math.abs(angleDelta(this.yawDeg, yawOf(sub(p.location, this.loc)))) > 110) return true;
    }
    return false;
  }

  private mouth(): V3 {
    return add(UP(this.loc, 1.85), mul(this.forward(), 0.5));
  }

  private headroom(max: number): number {
    try {
      const hit = this.dim.getBlockFromRay(UP(this.loc, 2.3), { x: 0, y: 1, z: 0 }, {
        maxDistance: max, includePassableBlocks: false, includeLiquidBlocks: false,
      });
      if (hit) return Math.max(0, hit.block.location.y - this.loc.y - 2.4);
    } catch {
      return 0;
    }
    return max;
  }

  /** Fire explosion at a point: flames, smoke, light. Pure visuals. */
  private boom(at: V3, size: number): void {
    particle(this.dim, "epf:fire_burst", UP(at, 0.4), { count: Math.round(8 + size * 4), speed: 3 + size * 1.5 });
    particle(this.dim, "epf:smoke", UP(at, 0.8), { count: Math.round(3 + size), radius: size * 0.4 });
    flash(this.dim, UP(at, 0.6), EMBER, 1 + size * 0.6, 0.2);
  }

  // ================================================================== intro / phases / defeat

  introAct(): Act {
    const a = this.mk("intro").with({ invulnerable: true, track: false });
    a.at(0, () => this.holdAt(onGround(this.dim, this.loc, 0)));
    a.every(0, 22, 4, () => particle(this.dim, "epf:wind", onGround(this.dim, this.loc)));
    a.at("land", () => {
      particle(this.dim, "epf:dust", onGround(this.dim, this.loc), { radius: 2 });
      shockwave(this.dim, onGround(this.dim, this.loc), 3, FIRE, 8);
    });
    a.at("ignite", () => particle(this.dim, "epf:flame", add(UP(this.loc, 1.6), mul(this.forward(), 0.6)), { count: 8, radius: 0.2 }));
    a.at("roar", () => {
      title(playersNear(this.dim, this.loc, 40), CFG.titleKey, CFG.subtitleKey, 60);
      sound(this.dim, "epf.dragon.roar", this.loc, 2.5);
      shake(playersNear(this.dim, this.loc, 16), 0.25, 0.6);
    });
    return a;
  }

  phaseAct(phase: number): Act {
    const a = this.mk("phase_shift").with({ invulnerable: true });
    a.at("nova", () => {
      const c = this.loc;
      hitArea(this.entity, c, 6, sphere(UP(c, 1), 5), { dmg: 3, kb: 1.3, up: 0.45, once: a.hits, fire: 2 });
      for (let k = 0; k < 10; k++) this.boom(onGround(this.dim, add(c, mul(dirOf(k * 36), 3.2))), 0.6);
      shockwave(this.dim, onGround(this.dim, c), 6, FIRE, 12);
      sound(this.dim, "epf.dragon.roar", c, 2.5);
      sound(this.dim, "epf.ui.phase", c, 2);
      shake(playersNear(this.dim, c, 16), 0.45, 0.6);
    });
    if (phase >= 3) a.then(() => this.cataclysm(true));
    return a;
  }

  dodgeAct(dir: V3): Act {
    const left = angleDelta(this.yawDeg, yawOf(dir)) < 0;
    const a = this.mk(left ? "dodge_l" : "dodge_r").with({ track: false });
    a.at(1, () => {
      particle(this.dim, "epf:afterimage", UP(this.loc, 1.0), { color: FIRE });
      particle(this.dim, "epf:flame", UP(this.loc, 1.0), { count: 6, radius: 0.5 });
      const dest = safeDest(this.dim, this.loc, add(this.loc, mul(dir, 5)));
      this.glide({ x: dest.x, y: groundY(this.dim, dest) + (CFG.hover ?? 0), z: dest.z }, 5, { ease: easeOut, ground: false });
      sound(this.dim, "epf.dragon.wing", this.loc);
    });
    return a;
  }

  defeatAct(): Act {
    const a = this.mk("defeat").with({ track: false });
    a.at(0, () => this.glide(onGround(this.dim, this.loc, 0), A.defeat.ev.land, { ease: easeIn, ground: false }));
    a.at("land", () => particle(this.dim, "epf:dust", onGround(this.dim, this.loc), { radius: 1.6 }));
    a.every(24, 62, 6, () => particle(this.dim, "epf:ember", UP(this.loc, 1.2), { count: 6, radius: 1.0 }));
    a.at("ash", () => {
      particle(this.dim, "epf:ember", UP(this.loc, 1.0), { count: 26, radius: 1.2 });
      particle(this.dim, "epf:smoke", UP(this.loc, 1.0), { count: 12, radius: 1.0 });
      sound(this.dim, CFG.defeatSound, this.loc, 2);
    });
    return a;
  }

  flourish(): Act {
    return this.mk("taunt");
  }

  // ================================================================== basic attacks

  private clawRake(): Act {
    const a = this.mk("claw_rake").commit(4);
    a.at(4, () => tgSector(this.dim, onGround(this.dim, this.loc), this.yawDeg, 70, 3.4, COLOR.danger, 2));
    const rake = (key: string, rot: number) => {
      hitArea(this.entity, this.loc, 4, sector(this.loc, this.yawDeg, 72, 3.5), { dmg: 5, kb: 0.5, up: 0.25, once: a.hits, key, fire: 1 });
      particle(this.dim, "epf:slash", UP(this.ahead(1.6), 1.1), { color: EMBER, radius: 1.6, life: 0.2, speed: this.yawDeg + rot });
      particle(this.dim, "epf:flame", UP(this.ahead(1.6), 1.2), { count: 4, radius: 0.5 });
    };
    a.at("hit1", () => rake("c1", 30));
    a.at("hit2", () => rake("c2", -30));
    return a;
  }

  private tailLash(): Act {
    const a = this.mk("tail_lash").commit(2);
    let c: V3 = this.loc;
    a.at(2, () => {
      c = onGround(this.dim, this.loc, 0);
      tgCircle(this.dim, c, 4.4, COLOR.danger, a.ev("hit") - 2);
    });
    a.at("hit", () => {
      hitArea(this.entity, c, 5, cylinder(c, 4.4, 1, 3.2), { dmg: 6, kb: 1.15, up: 0.35, from: c, once: a.hits });
      particle(this.dim, "epf:sweep", UP(c, 0.15), { color: FIRE, radius: 4.4, life: 0.3, speed: this.yawDeg });
      particle(this.dim, "epf:dust", c, { radius: 3 });
      sound(this.dim, "epf.lindwyrm.whoosh", c, 1, 1.25);
    });
    return a;
  }

  // ================================================================== 1. Ember Lance

  private emberLance(): Act {
    const n = this.phase >= 3 ? 7 : this.phase >= 2 ? 5 : 3;
    const spears: { prop: Prop; off: V3 }[] = [];
    const conj = this.mk("lance_conjure").with({ track: true });
    const chainNames = ["lance_conjure", "lance_throw_r", "lance_throw_l", "lance_end"];
    conj.at("spawn", () => {
      for (let k = 0; k < n; k++) {
        const ang = -75 + (150 * k) / Math.max(1, n - 1);
        const off = add(mul(rotY(this.forward(), ang + 180), 1.8), { x: 0, y: 2.2 + Math.abs(ang) / 60, z: 0 });
        const at = add(this.loc, off);
        const p = new Prop(this, PROP_VARIANT.spear, at, 400, (pp) => {
          if (pp.data.flying) return;
          const tg = this.target;
          const here = add(this.loc, off);
          pp.moveTo(here, tg && tg.isValid ? bodyCenter(tg) : add(here, this.forward()));
        }).bind(chainNames);
        spears.push({ prop: p, off });
        particle(this.dim, "epf:flame", at, { count: 6, radius: 0.4 });
      }
      sound(this.dim, "epf.dragon.ignite", this.loc, 1.3);
    });
    let i = 0;
    const throwOne = (): Act => {
      const s = spears[i];
      i++;
      const a = this.mk(i % 2 ? "lance_throw_r" : "lance_throw_l").with({ track: true });
      let from: V3 = this.loc;
      let to: V3 = this.loc;
      a.at(0, () => {
        if (!s || !s.prop.valid) return;
        from = s.prop.loc;
        const aim = this.target && this.target.isValid ? UP(this.predict(10, 0.6), 0.9) : add(from, mul(this.forward(), 10));
        const dir = sub(aim, from);
        const l = Math.hypot(dir.x, dir.y, dir.z) || 1;
        const reach = Math.min(26, l + 6);
        to = add(from, mul(dir, reach / l));
        try {
          const hit = this.dim.getBlockFromRay(from, mul(dir, 1 / l), { maxDistance: reach, includePassableBlocks: false });
          if (hit) to = { x: hit.block.location.x + hit.faceLocation.x, y: hit.block.location.y + hit.faceLocation.y, z: hit.block.location.z + hit.faceLocation.z };
        } catch {
          // keep the unclamped flight
        }
        tgLine(this.dim, onGround(this.dim, from), onGround(this.dim, to), FIRE, a.ev("release") + 6, 1.1);
        sound(this.dim, "epf.ui.warn", from, 0.6, 1.3);
      });
      a.at("release", () => {
        if (!s || !s.prop.valid) return;
        this.launchSpear(s.prop, from, to);
      });
      a.then(() => (i < spears.length ? throwOne() : this.mk("lance_end")));
      return a;
    };
    conj.then(() => throwOne());
    return conj;
  }

  private launchSpear(p: Prop, from: V3, to: V3): void {
    p.unbind();
    p.data.flying = 1;
    const total = Math.max(2, Math.round(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / 1.5));
    const hits = new Set<string>();
    let k = 0;
    let prev = from;
    p.life = p.age + total + 4;
    sound(this.dim, "epf.dragon.flick", from, 1.2);
    const origFn = (pp: Prop) => {
      k++;
      const cur = add(from, mul(sub(to, from), Math.min(1, k / total)));
      pp.moveTo(cur, add(cur, sub(to, from)));
      hitArea(this.entity, cur, 3, capsule(prev, cur, 0.7), { dmg: 6, kb: 0.6, up: 0.2, from: prev, once: hits, fire: 2 });
      if (k % 2 === 0) particle(this.dim, "epf:flame", cur, { count: 3, radius: 0.15 });
      prev = cur;
      if (k >= total) {
        hitArea(this.entity, cur, 3, sphere(cur, 1.7), { dmg: 3, kb: 0.4, up: 0.3, from: cur, once: hits, key: "x", fire: 2 });
        this.boom(onGround(this.dim, cur), 1);
        sound(this.dim, "epf.dragon.combust", cur, 1.1);
        pp.remove();
      }
    };
    p.setUpdate(origFn);
  }

  // ================================================================== 2. Infernal Wingbeat

  private wingbeat(): Act {
    const charge = this.mk("wingbeat_charge").commit(2);
    charge.at(2, () => {
      tgSector(this.dim, onGround(this.dim, this.loc), this.yawDeg, 58, 8, COLOR.danger, A.wingbeat_charge.ticks - 2 + A.wingbeat_strike.ev.hit);
      sound(this.dim, "epf.dragon.charge", this.loc, 1);
    });
    charge.every(4, 16, 3, () => {
      for (const s of [-1, 1]) particle(this.dim, "epf:flame", add(UP(this.loc, 2.6), mul(perp(this.forward()), 1.6 * s)), { count: 5, radius: 0.3 });
    });
    const strike = (name: "wingbeat_strike" | "wingbeat_strike2"): Act => {
      const a = this.mk(name).with({ track: false, damageTaken: 1.15 });
      const yaw = () => this.yawDeg;
      a.at("hit", () => {
        // the heat wave rolls along the ground, so it is tested from the ground beneath him
        const g = onGround(this.dim, this.loc, 0);
        hitArea(this.entity, g, 9, sector(g, yaw(), 60, 8.5), { dmg: 7, kb: 1.7, up: 0.5, once: a.hits, fire: 3 });
        sound(this.dim, "epf.dragon.wingbeat", this.loc, 1.6);
        sound(this.dim, "epf.dragon.combust", this.loc, 1.0);
        shake(playersNear(this.dim, this.loc, 12), 0.3, 0.4);
      });
      a.during(a.ev("hit"), a.ev("hit") + 6, (t) => {
        const r = 1.5 + (t - a.ev("hit")) * 1.2;
        for (let k = -2; k <= 2; k++) this.boom(onGround(this.dim, add(this.loc, mul(dirOf(yaw() + k * 24), r))), 0.4);
        particle(this.dim, "epf:wind", onGround(this.dim, this.ahead(r * 0.5)));
      });
      return a;
    };
    charge.then(() => {
      const s1 = strike("wingbeat_strike");
      if (this.phase >= 3) {
        s1.then(() => {
          const c2 = this.mk("wingbeat_charge").commit(1);
          c2.at(1, () => tgSector(this.dim, onGround(this.dim, this.loc), this.yawDeg, 58, 8, COLOR.danger,
            A.wingbeat_charge.ticks - 1 + A.wingbeat_strike2.ev.hit));
          c2.then(() => strike("wingbeat_strike2"));
          return c2;
        });
      }
      return s1;
    });
    return charge;
  }

  // ================================================================== 3. Crimson Meteor

  /** One meteor: warning circle, falling flaming rock, explosion. */
  private meteor(P: V3, warn: number, radius = 2.3, dmg = 8): void {
    tgCircle(this.dim, P, radius, FIRE, warn);
    const fall = 8;
    const sky = add(UP(P, 14), mul(normXZ(sub(this.loc, P)), 3));
    let t = 0;
    let spawned: Prop | undefined;
    const tick = () => {
      t++;
      if (t === warn - fall) {
        spawned = new Prop(this, PROP_VARIANT.meteor, sky, fall + 4, (pp) => {
          const k = easeIn(Math.min(1, pp.age / fall));
          pp.moveTo({ x: lerp(sky.x, P.x, k), y: lerp(sky.y, P.y, k), z: lerp(sky.z, P.z, k) });
          if (pp.age % 2 === 0) particle(this.dim, "epf:flame", pp.loc, { count: 4, radius: 0.5 });
        });
        sound(this.dim, "epf.dragon.meteor_fall", P, 1.2);
      }
      if (t === warn) {
        hitArea(this.entity, P, radius + 1, cylinder(P, radius, 1, 3), { dmg, kb: 0.8, up: 0.5, from: P, fire: 3 });
        this.boom(P, 1.6);
        shockwave(this.dim, P, radius + 0.8, FIRE, 8);
        sound(this.dim, "epf.dragon.meteor_impact", P, 1.4);
        shake(playersNear(this.dim, P, 8), 0.2, 0.25);
        spawned?.remove();
        return;
      }
      this.after(1, tick);
    };
    this.after(1, tick);
  }

  private crimsonMeteor(): Act {
    const rise = this.mk("meteor_rise").with({ track: true });
    let air: V3 = this.loc;
    rise.at("lift", () => {
      air = UP(this.loc, Math.min(7, this.headroom(9)));
      this.glide(air, 12, { ground: false, ease: easeOut });
      particle(this.dim, "epf:wind", onGround(this.dim, this.loc));
    });
    const pts: V3[] = [];
    const order: number[] = [];
    let len = 60;
    const call = (): Act => {
      const tg = this.target;
      const base = onGround(this.dim, tg && tg.isValid ? tg.location : this.ahead(6), 0);
      const dir = normXZ(sub(base, this.loc), this.forward());
      if (this.phase <= 1) {
        for (let k = 0; k < 6; k++) pts.push(onGround(this.dim, add(base, mul(dir, (k - 2) * 2.6)), 0));
        pts.forEach((_, k) => order.push(k * 6));
      } else if (this.phase === 2) {
        for (let k = 0; k < 6; k++) pts.push(onGround(this.dim, add(base, mul(dirOf(k * 60), 3.4)), 0));
        pts.push(base);
        pts.forEach((_, k) => order.push(k < 6 ? 0 : 14));
      } else {
        for (let k = 0; k < 10; k++) {
          const r = 7 - k * 0.65;
          pts.push(onGround(this.dim, add(base, mul(dirOf(k * 64), r)), 0));
          order.push(k * 4);
        }
      }
      len = Math.max(...order) + 26 + 8;
      const a = new Act("meteor_call", A.meteor_call, len).with({ track: true });
      a.at(0, () => {
        this.holdAt(air);
        particle(this.dim, "epf:rune", UP(air, 3.2), { color: FIRE, radius: 3.5, life: len / 20, speed: 60 });
        sound(this.dim, "epf.dragon.charge", air, 1.4);
      });
      pts.forEach((p, k) => a.at(order[k], () => this.meteor(p, 26)));
      return a;
    };
    rise.then(() => {
      const c = call();
      c.then(() => {
        const dive = this.mk("meteor_dive").with({ track: false, damageTaken: 1.25 });
        let land: V3 = this.loc;
        dive.at(0, () => {
          land = onGround(this.dim, this.loc, 0);
          this.glide(land, A.meteor_dive.ev.land, { ease: easeIn, ground: false });
        });
        dive.at("land", () => {
          hitArea(this.entity, land, 3, groundRing(land, 0, 2.6, land.y), { dmg: 4, kb: 0.8, up: 0.4, from: land, once: dive.hits });
          particle(this.dim, "epf:dust", land, { radius: 2 });
          this.boom(land, 0.8);
        });
        return dive;
      });
      return c;
    });
    return rise;
  }

  // ================================================================== 4. Blazing Circle

  private blazingCircle(): Act {
    const a = this.mk("circle_cast").commit(10);
    let c: V3 = this.loc;
    let cage: V3[] = [];
    a.at(0, () => this.glide(onGround(this.dim, this.loc, 0), 8, { ground: false, ease: easeOut }));
    a.at(4, () => {
      const tg = this.target;
      const centre = onGround(this.dim, tg && tg.isValid ? tg.location : this.ahead(5), 0);
      const n = this.phase >= 2 ? 10 : 8;
      cage = [];
      for (let k = 0; k < n; k++) cage.push(onGround(this.dim, add(centre, mul(dirOf((360 * k) / n + rand(-8, 8)), 4.6)), 0));
      for (const p of cage) tgCircle(this.dim, p, 1.1, FIRE, a.ev("slam") + 8 - 4);
      sound(this.dim, "epf.ui.warn", centre, 1);
    });
    const ringAt = (start: number, key: string) => {
      a.at(start, () => shockwave(this.dim, c, 9, FIRE, 15));
      a.during(start, start + 15, (t) => {
        const r = 1.5 + (t - start) * 0.5;
        if ((t - start) % 2 === 0) {
          for (let k = 0; k < 10; k++) particle(this.dim, "epf:fire_burst", UP(add(c, mul(dirOf(k * 36 + t * 7), r)), 0.2), { count: 3, speed: 2 });
        }
        hitArea(this.entity, c, r + 1, groundRing(c, r - 0.7, r + 0.25, c.y), { dmg: 6, kb: 0.8, up: 0.4, from: c, once: a.hits, key, fire: 2 });
      });
    };
    a.at("slam", () => {
      c = onGround(this.dim, this.loc, 0);
      sound(this.dim, "epf.dragon.combust", c, 1.6);
      shake(playersNear(this.dim, c, 12), 0.25, 0.3);
    });
    ringAt(a.ev("slam"), "ring1");
    a.at(a.ev("slam") + 8, () => {
      for (const p of cage) {
        hitArea(this.entity, p, 2, cylinder(p, 1.2, 0.5, 3), { dmg: 6, kb: 0.6, up: 0.9, from: p, fire: 3 });
        particle(this.dim, "epf:pillar", p, { radius: 0.6 });
        this.addHazard({
          at: p, r: 1.0, ticks: 80, dmg: 2, every: 10, fire: 2,
          fx: (t) => {
            if (t % 3 === 0) particle(this.dim, "epf:pillar", p, { radius: 0.5 });
          },
        });
      }
      sound(this.dim, "epf.dragon.ignite", c, 1.6);
    });
    if (this.phase >= 3) {
      a.then(() => {
        const echo = new Act("circle_echo", undefined, 20).with({ track: true });
        echo.at(2, () => {
          c = onGround(this.dim, this.loc, 0);
          sound(this.dim, "epf.dragon.combust", c, 1.2);
        });
        echo.at(2, () => shockwave(this.dim, c, 9, FIRE, 15));
        echo.during(2, 17, (t) => {
          const r = 1.5 + (t - 2) * 0.5;
          hitArea(this.entity, c, r + 1, groundRing(c, r - 0.7, r + 0.25, c.y), { dmg: 6, kb: 0.8, up: 0.4, from: c, once: echo.hits, fire: 2 });
          if (t % 2 === 0) for (let k = 0; k < 10; k++) particle(this.dim, "epf:fire_burst", UP(add(c, mul(dirOf(k * 36 + t * 7), r)), 0.2), { count: 3, speed: 2 });
        });
        return echo;
      });
    }
    return a;
  }

  // ================================================================== 5. Dragon's Breath

  private dragonsBreath(): Act {
    const charge = this.mk("breath_charge").commit(8);
    let a0 = 0;
    let a1 = 0;
    let pitch = -0.2;
    charge.at(8, () => {
      const tg = this.target;
      if (tg && tg.isValid) {
        const m = this.mouth();
        const dist = Math.max(2, distXZ(m, tg.location));
        pitch = clamp((tg.location.y + 0.9 - m.y) / dist, -0.6, 0.05);
      }
      const span = this.phase >= 2 ? 120 : 100;
      const s = Math.random() < 0.5 ? 1 : -1;
      a0 = this.yawDeg - (span / 2) * s;
      a1 = this.yawDeg + (span / 2) * s;
      tgSector(this.dim, onGround(this.dim, this.loc), this.yawDeg, span / 2, 9, COLOR.danger, A.breath_charge.ticks - 8 + 40);
      tgLine(this.dim, this.loc, add(this.loc, mul(dirOf(a0), 9)), FIRE, A.breath_charge.ticks - 8, 1.2);
    });
    charge.every(2, 22, 3, () => {
      const m = this.mouth();
      particle(this.dim, "epf:flame", m, { count: 4, radius: 0.35 });
      particle(this.dim, "epf:gold", m, { count: 3, radius: 0.8 });
    });
    charge.at(2, () => sound(this.dim, "epf.dragon.charge", this.loc, 1.2));
    const DUR = this.phase >= 3 ? 48 : 40;
    const loop = new Act("breath_loop", A.breath_loop, DUR).with({ track: false });
    const lastHit = new Map<string, number>();
    loop.at(0, () => sound(this.dim, "epf.dragon.stream", this.loc, 1.6));
    loop.at(20, () => sound(this.dim, "epf.dragon.stream", this.loc, 1.6));
    loop.during(0, DUR - 1, (t) => {
      const yaw = lerp(a0, a1, t / (DUR - 1));
      this.faceYaw(yaw);
      const m = this.mouth();
      const flatDir = dirOf(yaw);
      const n = Math.hypot(1, pitch);
      const dir = { x: flatDir.x / n, y: pitch / n, z: flatDir.z / n };
      particle(this.dim, "epf:breath", m, { dir, speed: 16 });
      const end = add(m, mul(dir, 9));
      if (t % 2 === 0) {
        for (const v of victimsNear(this.dim, m, 11)) {
          if (!capsule(m, end, 1.3)(v)) continue;
          const last = lastHit.get(v.id) ?? -99;
          if (t - last < 8) continue;
          lastHit.set(v.id, t);
          damage(this.entity, v, { dmg: 3, kb: 0.35, up: 0.1, from: m, fire: 2 });
        }
      }
      if (t % 4 === 0) this.boom(onGround(this.dim, end), 0.3);
    });
    charge.then(() => {
      loop.then(() => this.mk("breath_recoil").with({ damageTaken: 1.3, track: false }));
      return loop;
    });
    return charge;
  }

  // ================================================================== 6. Ultimate: Scarlet Cataclysm

  private cataclysm(fromPhase: boolean): Act {
    let air: V3 = this.loc;
    let C: V3 = this.loc;
    const asc = this.mk("ult_ascend").with({ invulnerable: true, track: false });
    asc.at(0, () => {
      C = onGround(this.dim, this.loc, 0);
      air = UP(C, Math.min(8, this.headroom(10)));
      const ps = playersNear(this.dim, this.loc, 40);
      if (!fromPhase) title(ps, CFG.phaseKeys[1], "epf.phase.label.3", 40);
      for (const p of ps) hint(p, "epf.hint.cataclysm");
      this.glide(air, 30, { ground: false, ease: easeOut });
    });
    asc.at("burst", () => {
      for (let k = 0; k < 8; k++) this.boom(onGround(this.dim, add(C, mul(dirOf(k * 45), 2.5))), 0.7);
      sound(this.dim, "epf.dragon.wingbeat", C, 2);
    });
    asc.at("roar", () => {
      particle(this.dim, "epf:rune", UP(C, 0.1), { color: FIRE, radius: 9, life: 12, speed: 25 });
      sound(this.dim, "epf.dragon.roar", air, 3);
      shake(playersNear(this.dim, C, 30), 0.5, 0.8);
    });
    const L = 200;
    const cast = new Act("ult_cast", A.ult_cast, L).with({ track: true });
    cast.at(0, () => this.holdAt(air));
    // wave 1: ember rain around every player
    cast.at(4, () => {
      const ps = playersNear(this.dim, C, 30);
      let k = 0;
      for (let n = 0; n < 12; n++) {
        const p = ps.length ? ps[n % ps.length] : undefined;
        const base = p ? p.location : C;
        const P = onGround(this.dim, add(base, mul(dirOf(rand(0, 360)), n < ps.length ? 0 : rand(1.5, 5))), 0);
        const delay = k * 5;
        k++;
        this.after(Math.max(1, delay), () => this.meteor(P, 24, 1.9, 7));
      }
      sound(this.dim, "epf.dragon.charge", air, 1.5);
    });
    // wave 2: rotating inferno cross
    const cross = (at: number, yaw: number) => {
      cast.at(at, () => {
        for (let k = 0; k < 4; k++) {
          const d = dirOf(yaw + k * 90);
          tgLine(this.dim, add(C, mul(d, 1.5)), add(C, mul(d, 14)), FIRE, 22, 2.6);
        }
        sound(this.dim, "epf.ui.warn", C, 1.3);
      });
      cast.at(at + 22, () => {
        for (let k = 0; k < 4; k++) {
          const d = dirOf(yaw + k * 90);
          const a1 = UP(add(C, mul(d, 1.5)), 0.6);
          const b1 = UP(add(C, mul(d, 14)), 0.6);
          hitArea(this.entity, C, 16, capsule(a1, b1, 1.4), { dmg: 8, kb: 0.9, up: 0.6, once: cast.hits, key: `x${at}`, fire: 3 });
          for (let s = 1; s <= 6; s++) particle(this.dim, "epf:pillar", onGround(this.dim, add(C, mul(d, 1.5 + s * 2.1)), 0), { radius: 0.7 });
        }
        sound(this.dim, "epf.dragon.combust", C, 2);
        shake(playersNear(this.dim, C, 18), 0.3, 0.4);
      });
    };
    cross(72, rand(0, 90));
    cross(106, rand(0, 90) + 45);
    // wave 3: two expanding cataclysm rings (jump them)
    const ring = (at: number, key: string) => {
      cast.at(at, () => {
        shockwave(this.dim, C, 14, FIRE, 20);
        sound(this.dim, "epf.dragon.combust", C, 1.8);
      });
      cast.during(at, at + 20, (t) => {
        const r = 1 + (t - at) * 0.65;
        if ((t - at) % 2 === 0) for (let k = 0; k < 12; k++) particle(this.dim, "epf:fire_burst", UP(add(C, mul(dirOf(k * 30 + t * 9), r)), 0.2), { count: 2, speed: 2 });
        hitArea(this.entity, C, r + 1, groundRing(C, r - 0.7, r + 0.3, C.y), { dmg: 7, kb: 0.9, up: 0.5, from: C, once: cast.hits, key, fire: 2 });
      });
    };
    ring(150, "r1");
    ring(172, "r2");
    const dive = this.mk("ult_dive").with({ track: false });
    let T: V3 = this.loc;
    dive.at(0, () => {
      this.holdAt(air);
      const tg = this.target;
      T = onGround(this.dim, tg && tg.isValid ? tg.location : C, 0);
      tgCircle(this.dim, T, 5.5, COLOR.danger, dive.ev("impact"));
      sound(this.dim, "epf.dragon.charge", air, 2);
    });
    dive.at("dive", () => this.glide(T, dive.ev("impact") - dive.ev("dive"), { ground: false, ease: easeIn, face: T }));
    dive.at("impact", () => {
      hitArea(this.entity, T, 7, cylinder(T, 5.5, 1.5, 4), { dmg: 12, kb: 1.4, up: 0.8, from: T, once: dive.hits, fire: 4 });
      for (let k = 0; k < 12; k++) this.boom(onGround(this.dim, add(T, mul(dirOf(k * 30), rand(1, 5))), 0), 1.2);
      shockwave(this.dim, T, 7, FIRE, 12);
      flash(this.dim, UP(T, 1), EMBER, 5, 0.35);
      sound(this.dim, "epf.dragon.magic_impact", T, 3);
      sound(this.dim, "epf.dragon.meteor_impact", T, 2);
      shake(playersNear(this.dim, T, 28), 0.7, 0.8);
    });
    dive.at(dive.ev("impact") + 2, () => (dive.damageTaken = 1.5));
    asc.then(() => cast);
    cast.then(() => dive);
    return asc;
  }
}

export function registerRedDragon(): void {
  registerBoss("epf:red_dragon", (e, fresh) => new RedDragon(e, fresh));
}
