import { Entity, EntityHurtBeforeEvent, system } from "@minecraft/server";
import { BLUEPRINT_VARIANT, DAVINCI as A, PROP_VARIANT, SUMMON_STATE, TIMING } from "../generated/anims.js";
import { Act } from "../framework/action.js";
import { Ability, Boss, BossConfig } from "../framework/boss.js";
import { capsule, cylinder, damage, groundRing, health, hitArea, playersNear, sector, sphere, victimsNear } from "../framework/combat.js";
import { registerBoss } from "../framework/director.js";
import {
  COLOR, arcBolt, burst, flash, groundY, hint, onGround, particle, safeDest, shake, shockwave, sound, tgCircle, tgLine,
  tgSector, title,
} from "../framework/fx.js";
import {
  V3, add, clamp, dirOf, distXZ, easeIn, easeOut, lerp, mul, normXZ, perp, rand, rotY, sub, yawOf,
} from "../framework/math.js";
import { Prop, Summon } from "../framework/summon.js";

const CFG: BossConfig = {
  key: "davinci",
  anims: A,
  speed: { walk: 0.13, run: 0.25, strafe: 0.1, back: 0.11 },
  band: [2.6, 6.0],
  aggro: 40,
  phase2: 0.6,
  phase3: 0.3,
  gcd: [[16, 28], [12, 22], [8, 16]],
  dodgeCd: [140, 100, 80],
  dodgeChance: [0.35, 0.5, 0.6],
  color: COLOR.gold,
  titleKey: "epf.boss.davinci.title",
  subtitleKey: "epf.boss.davinci.subtitle",
  phaseKeys: ["epf.phase.davinci.2", "epf.phase.davinci.3"],
  defeatKey: "epf.defeat.davinci",
  introSound: "epf.davinci.intro",
  defeatSound: "epf.davinci.defeat",
};

const UP = (p: V3, h: number): V3 => ({ x: p.x, y: p.y + h, z: p.z });

export class DaVinci extends Boss {
  private readonly abilities: Ability[];

  constructor(e: Entity, fresh: boolean) {
    super(e, CFG, fresh);
    this.abilities = [
      { id: "compass_slash", cd: 36, range: [0, 3.6], weight: (_b, d) => (d < 3 ? 6 : 3), start: () => this.compassSlash() },
      { id: "gear_backhand", cd: 60, range: [0, 3.8], weight: (_b, d) => (d < 2.8 ? 5 : 2), start: () => this.gearBackhand() },
      { id: "mech_fist", cd: 170, range: [0, 10], weight: (_b, d) => (d < 4.5 ? 5 : 3.5), start: () => this.mechFist() },
      { id: "vitruvian", cd: 330, range: [0, 9], weight: () => 3, start: () => this.vitruvian() },
      { id: "aerial_screw", cd: 360, range: [4.5, 26], weight: (_b, d) => (d > 9 ? 6 : 2.5), start: () => this.aerialScrew() },
      {
        id: "mech_lion", cd: 600, phase: [2, 3], range: [0, 24], weight: () => 4, start: () => this.summonLion(),
        ready: () => ![...this.summons].some((s) => s instanceof Lion),
      },
      {
        id: "chariot", cd: 560, phase: [2, 3], range: [0, 24], weight: () => 3.5, start: () => this.callChariot(),
        ready: () => ![...this.summons].some((s) => s instanceof Chariot),
      },
      { id: "renaissance", cd: 1300, phase: [3, 3], range: [0, 30], weight: () => 2.5, start: () => this.renaissance(false) },
    ];
    if (!fresh && this.phase >= 3) this.cooldown("renaissance", 600);
  }

  kit(): Ability[] {
    return this.abilities;
  }

  private mk(name: keyof typeof A, length?: number): Act {
    return new Act(name, A[name], length);
  }

  // ================================================================== intro / phases / defeat

  introAct(): Act {
    const a = this.mk("intro").with({ invulnerable: true, track: false });
    a.every(0, 18, 3, () => {
      particle(this.dim, "epf:paper", UP(this.loc, 1.2), { count: 6, radius: 1.3, rise: 2.4 });
      particle(this.dim, "epf:gold", UP(this.loc, 1.0), { count: 6, radius: 1.0 });
    });
    a.at(0, () => sound(this.dim, "epf.davinci.paper", this.loc, 1.2));
    a.at("rise", () => {
      title(playersNear(this.dim, this.loc, 40), CFG.titleKey, CFG.subtitleKey, 60);
      sound(this.dim, CFG.introSound, this.loc, 2);
    });
    a.at("gears", () => sound(this.dim, "epf.davinci.gear_spin", this.loc));
    a.at("bow", () => particle(this.dim, "epf:gold", UP(this.loc, 1.6), { count: 14, radius: 0.8 }));
    return a;
  }

  phaseAct(phase: number): Act {
    const a = this.mk("phase_shift").with({ invulnerable: true, track: true });
    a.at("burst", () => {
      const c = this.loc;
      hitArea(this.entity, c, 5, sphere(UP(c, 1), 4.6), { dmg: 2, kb: 1.3, up: 0.45, once: a.hits });
      shockwave(this.dim, c, 5, COLOR.gold, 10);
      particle(this.dim, "epf:gears", UP(c, 1.4));
      particle(this.dim, "epf:steam", UP(c, 1.2));
      burst(this.dim, UP(c, 1.3), COLOR.amber, 22, 8);
      sound(this.dim, "epf.ui.phase", c, 2);
      sound(this.dim, "epf.davinci.piston", c);
      shake(playersNear(this.dim, c, 14), 0.4, 0.5);
    });
    if (phase >= 3) a.then(() => this.renaissance(true));
    return a;
  }

  dodgeAct(dir: V3): Act {
    const left = Math.sin(((yawOf(dir) - this.yawDeg) * Math.PI) / 180) > 0;
    const a = this.mk(left ? "dodge_l" : "dodge_r").with({ track: false });
    a.at(1, () => {
      particle(this.dim, "epf:paper", UP(this.loc, 1.1), { count: 5, radius: 0.5, rise: 0.4 });
      particle(this.dim, "epf:ink", UP(this.loc, 1.2));
      this.glide(add(this.loc, mul(dir, 4.5)), 9, { ease: easeOut });
    });
    return a;
  }

  defeatAct(): Act {
    const a = this.mk("defeat");
    a.at(0, () => sound(this.dim, "epf.mech.clang", this.loc));
    a.at("plate", () => {
      particle(this.dim, "epf:gears", UP(this.loc, 1.2));
      particle(this.dim, "epf:steam", UP(this.loc, 1.1));
      sound(this.dim, "epf.mech.clang", this.loc);
    });
    a.every(40, 76, 6, (t) => {
      particle(this.dim, "epf:paper", UP(this.loc, 1.0), { count: 3 + Math.floor((t - 40) / 6), radius: 0.7, rise: 2.6 });
      particle(this.dim, "epf:gold", UP(this.loc, 1.2), { count: 6, radius: 0.8 });
    });
    a.at("dissolve", () => {
      particle(this.dim, "epf:paper", UP(this.loc, 1.1), { count: 26, radius: 1.0, rise: 3.2 });
      particle(this.dim, "epf:ember", UP(this.loc, 1.0), { count: 20, radius: 1.0 });
      sound(this.dim, CFG.defeatSound, this.loc, 2);
    });
    return a;
  }

  flourish(): Act {
    return this.mk("ponder");
  }

  // ================================================================== basic attacks

  private compassSlash(): Act {
    const a = this.mk("compass_slash").commit(4);
    a.at(4, () => tgSector(this.dim, onGround(this.dim, this.loc), this.yawDeg, 70, 3.4, COLOR.danger, 3));
    a.during(5, 8, () => this.nudge(0.12));
    a.at("hit1", () => {
      hitArea(this.entity, this.loc, 4, sector(this.loc, this.yawDeg, 75, 3.5), { dmg: 5, kb: 0.45, up: 0.25, once: a.hits, key: "s1" });
      burst(this.dim, UP(this.ahead(1.6), 1.2), COLOR.gold, 8, 5);
    });
    a.during(11, 14, () => this.nudge(0.2));
    a.at("hit2", () => {
      const from = UP(this.loc, 1.2);
      const to = UP(this.ahead(4.2), 1.0);
      hitArea(this.entity, this.loc, 5, capsule(from, to, 0.85), { dmg: 6, kb: 0.6, up: 0.25, once: a.hits, key: "s2" });
      burst(this.dim, to, COLOR.gold, 10, 6);
      sound(this.dim, "epf.impact.light", to);
    });
    return a;
  }

  private gearBackhand(): Act {
    const a = this.mk("gear_backhand").commit(3);
    a.at(3, () => tgSector(this.dim, onGround(this.dim, this.loc), this.yawDeg, 85, 3.7, COLOR.danger, 6));
    a.at("hit", () => {
      hitArea(this.entity, this.loc, 5, sector(this.loc, this.yawDeg, 85, 3.8), { dmg: 7, kb: 1.15, up: 0.35, once: a.hits });
      particle(this.dim, "epf:gears", UP(this.ahead(1.5), 1.3));
      sound(this.dim, "epf.mech.clang", this.loc);
    });
    return a.with({ damageTaken: 1.1 });
  }

  // ================================================================== 1. Mechanical Fist (adaptive combo)

  private mechFist(): Act {
    return this.distTo(this.target) > 5.2 ? this.fistLong() : this.fist1();
  }

  private fist1(): Act {
    const a = this.mk("mech_fist_1").commit(3);
    a.at(0, () => sound(this.dim, "epf.davinci.steam", this.loc, 0.8));
    a.at(3, () => tgLine(this.dim, this.loc, this.ahead(4.6), COLOR.danger, 5, 1.2));
    a.during(7, 9, () => this.nudge(0.22));
    a.at("hit", () => {
      const from = UP(this.loc, 1.3);
      const to = UP(this.ahead(4.6), 1.1);
      hitArea(this.entity, this.loc, 6, capsule(from, to, 0.9), { dmg: 6, kb: 0.55, up: 0.25, once: a.hits });
      burst(this.dim, to, COLOR.gold, 10, 6);
      sound(this.dim, "epf.davinci.piston", to);
    });
    a.then(() => {
      const d = this.distTo(this.target);
      if (d <= 4.6) return this.fist2();
      if (d <= 10) return this.fistLong();
      return undefined;
    });
    return a;
  }

  private fist2(): Act {
    const a = this.mk("mech_fist_2").commit(2);
    a.at(2, () => tgSector(this.dim, onGround(this.dim, this.loc), this.yawDeg, 60, 3.4, COLOR.danger, 4));
    a.at("hit", () => {
      hitArea(this.entity, this.loc, 5, sector(this.loc, this.yawDeg, 62, 3.5), { dmg: 6, kb: 0.9, up: 0.3, once: a.hits });
      burst(this.dim, UP(this.ahead(1.8), 1.3), COLOR.gold, 8, 6);
      sound(this.dim, "epf.mech.clang", this.loc, 0.8, 1.2);
    });
    a.then(() => (this.distTo(this.target) <= 5.5 ? this.fist3() : undefined));
    return a;
  }

  private fist3(): Act {
    const a = this.mk("mech_fist_3").commit(3).with({ damageTaken: 1.25 });
    let c: V3 = this.loc;
    a.at(3, () => {
      c = onGround(this.dim, this.ahead(2.4));
      tgCircle(this.dim, c, 3.2, COLOR.danger, a.ev("hit") - 3);
      sound(this.dim, "epf.davinci.gear_spin", this.loc);
    });
    a.at("hit", () => {
      hitArea(this.entity, c, 5, cylinder(c, 3.2, 1.2, 2.6), { dmg: 9, kb: 0.9, up: 0.6, from: c, once: a.hits, key: "slam" });
      shockwave(this.dim, c, 3.6, COLOR.gold, 8);
      particle(this.dim, "epf:dust", c, { radius: 3 });
      particle(this.dim, "epf:gears", UP(c, 0.6));
      flash(this.dim, UP(c, 0.5), COLOR.gold, 1.8);
      sound(this.dim, "epf.impact.heavy", c, 1.5);
      sound(this.dim, "epf.davinci.piston", c);
      shake(playersNear(this.dim, c, 10), 0.3, 0.35);
      if (this.phase >= 2) tgCircle(this.dim, c, 6.2, COLOR.danger, 8, false);
    });
    if (this.phase >= 2) {
      const h = a.ev("hit");
      a.during(h + 2, h + 10, (t) => {
        const r = 3.2 + (t - h - 2) * 0.38;
        if (t === h + 2) shockwave(this.dim, c, 6.4, COLOR.amber, 9);
        hitArea(this.entity, c, r + 1, groundRing(c, r - 0.7, r + 0.25, c.y), { dmg: 4, kb: 0.6, up: 0.4, from: c, once: a.hits, key: "after" });
      });
    }
    return a;
  }

  private fistLong(): Act {
    const a = this.mk("mech_fist_long").commit(2).with({ damageTaken: 1.15 });
    a.at(1, () => {
      const p = this.predict(a.ev("hit"), 0.5);
      this.face(p, 60);
    });
    a.at(2, () => {
      tgLine(this.dim, this.loc, this.ahead(8.5), COLOR.danger, a.ev("hit") - 2, 1.6);
      sound(this.dim, "epf.ui.warn", this.loc, 0.8);
    });
    a.at("hit", () => {
      const from = UP(this.loc, 1.3);
      const to = UP(this.ahead(8.5), 1.1);
      hitArea(this.entity, this.loc, 10, capsule(from, to, 1.0), { dmg: 8, kb: 1.1, up: 0.3, once: a.hits });
      for (let k = 1; k <= 5; k++) burst(this.dim, add(from, mul(sub(to, from), k / 5)), COLOR.gold, 4, 4);
      particle(this.dim, "epf:steam", to);
      sound(this.dim, "epf.davinci.piston", this.loc, 1.2);
      sound(this.dim, "epf.mech.clang", to);
    });
    return a;
  }

  // ================================================================== 2. Vitruvian Assault

  private vitruvian(): Act {
    let center: V3 = this.loc;
    let yaw0 = this.yawDeg;
    const dirsA = (): V3[] => [0, 90, 180, 270].map((o) => dirOf(yaw0 + o));
    const dirsB = (): V3[] => [45, 135, 225, 315].map((o) => dirOf(yaw0 + o));
    let tracked: V3[] = [];
    const LEN = 7.5;
    const showLines = (dirs: V3[], ticks: number) => {
      for (const d of dirs) tgLine(this.dim, add(center, mul(d, 0.9)), add(center, mul(d, LEN)), COLOR.gold, ticks, 1.6);
      sound(this.dim, "epf.ui.warn", center, 0.9);
    };
    const strike = (act: Act, dirs: V3[], key: string) => {
      for (const d of dirs) {
        const p0 = UP(add(center, mul(d, 0.8)), 1.0);
        const p1 = UP(add(center, mul(d, LEN)), 0.6);
        hitArea(this.entity, center, LEN + 1, capsule(p0, p1, 0.95), { dmg: 7, kb: 0.8, up: 0.3, from: center, once: act.hits, key });
        arcBolt(this.dim, p0, p1, COLOR.gold, { jitter: 0.12, size: 0.22, life: 0.25 });
        flash(this.dim, p1, COLOR.gold, 0.9);
      }
      sound(this.dim, "epf.davinci.piston", center, 1.1);
      sound(this.dim, "epf.impact.light", center, 1.2);
    };
    const open = this.mk("vit_open").with({ track: false });
    open.at(0, () => {
      center = this.loc;
      yaw0 = this.yawDeg;
    });
    open.at("telegraph", () => showLines(dirsA(), A.vit_open.ticks - A.vit_open.ev.telegraph + A.vit_wave_a.ev.hit));
    const waveA = this.mk("vit_wave_a").with({ track: false });
    waveA.at(0, () => showLines(dirsB(), A.vit_wave_a.ticks + A.vit_wave_b.ev.hit));
    waveA.at("hit", () => strike(waveA, dirsA(), "a"));
    const waveB = this.mk("vit_wave_b").with({ track: false });
    waveB.at(0, () => {
      if (this.phase < 2) return;
      tracked = playersNear(this.dim, center, 10).slice(0, 4).map((p) => normXZ(sub(p.location, center)));
      if (tracked.length) showLines(tracked, A.vit_wave_b.ticks + A.vit_wave_a.ev.hit);
    });
    waveB.at("hit", () => strike(waveB, dirsB(), "b"));
    const close = this.mk("vit_close").with({ track: false, damageTaken: 1.2 });
    const sh = close.ev("shockwave");
    close.at(sh, () => {
      shockwave(this.dim, center, 6.5, COLOR.gold, 12);
      sound(this.dim, "epf.davinci.ring_hum", center);
    });
    close.during(sh, sh + 11, (t) => {
      const r = 1 + (t - sh) * 0.5;
      hitArea(this.entity, center, r + 1, groundRing(center, r - 0.7, r + 0.25, groundY(this.dim, center)),
        { dmg: 5, kb: 0.7, up: 0.35, from: center, once: close.hits });
    });
    open.then(() => waveA);
    waveA.then(() => waveB);
    waveB.then(() => {
      if (tracked.length) {
        const waveC = this.mk("vit_wave_a").with({ track: false });
        waveC.at("hit", () => strike(waveC, tracked, "c"));
        waveC.then(() => close);
        return waveC;
      }
      return close;
    });
    return open;
  }

  // ================================================================== 3. Aerial Screw

  private aerialScrew(): Act {
    const a = this.mk("screw_assemble").with({ track: true });
    a.at("lift", () => particle(this.dim, "epf:wind", onGround(this.dim, this.loc)));
    a.then(() => this.screwFly());
    return a;
  }

  private headroom(max: number): number {
    try {
      const hit = this.dim.getBlockFromRay(UP(this.loc, 2.2), { x: 0, y: 1, z: 0 }, {
        maxDistance: max, includePassableBlocks: false, includeLiquidBlocks: false,
      });
      if (hit) return Math.max(0, hit.block.location.y - this.loc.y - 2.4);
    } catch {
      return 0;
    }
    return max;
  }

  private screwFly(): Act {
    const fly = new Act("screw_fly", A.screw_fly, 50).with({ track: true });
    const rise = Math.min(7, this.headroom(9));
    let landing: V3 = this.loc;
    let air: V3 = this.loc;
    fly.at(0, () => {
      air = UP(this.loc, rise);
      this.glide(air, 14, { ease: easeOut, ground: false });
      particle(this.dim, "epf:wind", onGround(this.dim, this.loc));
      sound(this.dim, "epf.davinci.rotor", this.loc, 1.4);
    });
    fly.every(14, 33, 1, (t) => {
      const tg = this.target;
      if (!tg || !tg.isValid) return;
      const want = UP(onGround(this.dim, tg.location), rise);
      air = { x: lerp(air.x, want.x, 0.12), y: lerp(air.y, want.y, 0.2), z: lerp(air.z, want.z, 0.12) };
      this.holdAt(air);
      if (t % 5 === 0) tgCircle(this.dim, onGround(this.dim, tg.location), 1.1, COLOR.gold, 6, false);
      if (t % 4 === 0) particle(this.dim, "epf:wind", onGround(this.dim, air));
    });
    if (this.phase >= 2) for (const t of [18, 24, 30]) fly.at(t, () => this.dropGearBomb(air));
    fly.at(34, () => {
      landing = this.target && this.target.isValid ? onGround(this.dim, this.target.location) : onGround(this.dim, air);
      tgCircle(this.dim, landing, 4, COLOR.danger, 16 + A.screw_dive.ev.land);
      sound(this.dim, "epf.ui.warn", landing, 1.2);
    });
    fly.every(34, 49, 1, () => this.holdAt(air));
    fly.then(() => {
      const dive = this.mk("screw_dive").with({ track: false });
      dive.at(0, () => this.holdAt(air));
      dive.at("release", () => {
        this.glide(landing, A.screw_dive.ev.land - A.screw_dive.ev.release, { ease: easeIn, ground: false, face: landing });
        sound(this.dim, "epf.davinci.dive", air, 1.2);
      });
      dive.at("land", () => {
        const c = landing;
        for (const v of victimsNear(this.dim, c, 5)) {
          const d = distXZ(v.location, c);
          if (d <= 4.3 && v.location.y - c.y < 3) damage(this.entity, v, { dmg: clamp(10 - (d / 4) * 5, 5, 10), kb: 1.0, up: 0.7, from: c, once: dive.hits });
        }
        shockwave(this.dim, c, 5.2, COLOR.gold, 10);
        particle(this.dim, "epf:dust", c, { radius: 4 });
        particle(this.dim, "epf:gears", UP(c, 0.6));
        flash(this.dim, UP(c, 0.6), COLOR.gold, 2.4);
        sound(this.dim, "epf.impact.heavy", c, 2);
        sound(this.dim, "epf.mech.clang", c);
        shake(playersNear(this.dim, c, 14), 0.45, 0.45);
      });
      dive.then(() => this.mk("screw_land").with({ damageTaken: 1.3, track: false }));
      return dive;
    });
    return fly;
  }

  private dropGearBomb(from: V3): void {
    const gy = groundY(this.dim, from, 0, 14);
    const target: V3 = { x: from.x, y: gy, z: from.z };
    const fallTicks = Math.max(6, Math.round(Math.sqrt(Math.max(1, from.y - gy) / 0.04)));
    tgCircle(this.dim, target, 1.9, COLOR.danger, fallTicks);
    let y = from.y - 0.5;
    let vy = 0.12;
    new Prop(this, PROP_VARIANT.gear, { x: from.x, y, z: from.z }, fallTicks + 10, (p) => {
      vy += 0.08;
      y = Math.max(gy, y - vy);
      p.moveTo({ x: from.x, y, z: from.z });
      if (y <= gy) {
        hitArea(this.entity, target, 3, sphere(UP(target, 0.6), 1.9), { dmg: 5, kb: 0.5, up: 0.3, from: target });
        burst(this.dim, UP(target, 0.4), COLOR.gold, 12, 6);
        particle(this.dim, "epf:gears", UP(target, 0.4));
        sound(this.dim, "epf.mech.clang", target, 1, 1.2);
        p.remove();
      }
    });
  }

  // ================================================================== 4. Mechanical Lion

  private summonLion(): Act {
    const a = this.mk("lion_draw").with({ damageTaken: 1.2 });
    a.at("draw", () => particle(this.dim, "epf:gold", UP(this.ahead(1.2), 1.6), { count: 10, radius: 0.6 }));
    a.at("spawn", () => {
      const tg = this.target;
      const base = tg && tg.isValid ? tg.location : this.ahead(4);
      const away = normXZ(sub(base, this.loc), this.forward());
      let p = safeDest(this.dim, base, add(base, mul(away, 3.5)));
      if (distXZ(p, base) < 2) p = safeDest(this.dim, this.loc, add(this.loc, mul(perp(this.forward()), 3)));
      particle(this.dim, "epf:paper", UP(p, 1), { count: 14, radius: 1.2, rise: 1.5 });
      particle(this.dim, "epf:ember", UP(p, 0.8), { count: 10, radius: 1.0 });
      new Lion(this, onGround(this.dim, p, 0), base);
      shockwave(this.dim, onGround(this.dim, this.loc), 3, COLOR.gold, 8);
      sound(this.dim, "epf.impact.light", this.loc);
    });
    return a;
  }

  // ================================================================== 5. Armoured Chariot

  private callChariot(): Act {
    const a = this.mk("chariot_call");
    a.at("spawn", () => {
      const p = safeDest(this.dim, this.loc, this.ahead(4));
      particle(this.dim, "epf:dust", onGround(this.dim, p), { radius: 2.5 });
      new Chariot(this, onGround(this.dim, p, 0), this.phase >= 3 ? 4 : 3);
    });
    a.at("stomp", () => {
      shockwave(this.dim, onGround(this.dim, this.loc), 3, COLOR.gold, 8);
      sound(this.dim, "epf.impact.light", this.loc);
      shake(playersNear(this.dim, this.loc, 10), 0.15, 0.25);
    });
    return a;
  }

  // ================================================================== 6. Ultimate: The Renaissance

  private renaissance(fromPhase: boolean): Act {
    let anchor: V3 = this.loc;
    let hover: V3 = this.loc;
    const spots: { p: V3; kind: "crossbow" | "organ"; bp?: Blueprint }[] = [];
    const rise = this.mk("ult_rise").with({ invulnerable: true, track: false });
    rise.at(0, () => {
      const tg = this.target;
      const towards = tg && tg.isValid ? normXZ(sub(tg.location, this.loc)) : this.forward();
      anchor = safeDest(this.dim, this.loc, add(this.loc, mul(towards, -4)));
      hover = UP(anchor, Math.min(3.5, this.headroom(5)));
      for (const p of playersNear(this.dim, this.loc, 40)) hint(p, "epf.hint.renaissance");
      if (!fromPhase) title(playersNear(this.dim, this.loc, 40), CFG.phaseKeys[1], "epf.phase.label.3", 40);
      this.glide(anchor, 10, { arc: 2.2, ground: false, ease: easeOut });
      particle(this.dim, "epf:gold", UP(this.loc, 1), { count: 20, radius: 1.5 });
    });
    rise.at(12, () => this.glide(hover, 10, { ground: false, ease: easeOut }));
    rise.at("blueprints", () => {
      const tg = this.target;
      const towards = tg && tg.isValid ? normXZ(sub(tg.location, anchor)) : this.forward();
      const defs: [V3, "crossbow" | "organ"][] = [
        [add(anchor, mul(rotY(towards, -70), 6)), "crossbow"],
        [add(anchor, mul(rotY(towards, 70), 6)), "crossbow"],
        [add(anchor, mul(towards, -4.5)), "organ"],
      ];
      for (const [raw, kind] of defs) {
        const p = onGround(this.dim, safeDest(this.dim, anchor, raw), 0);
        const bp = new Blueprint(this, UP(p, 2.2), kind === "organ" ? BLUEPRINT_VARIANT.organ : BLUEPRINT_VARIANT.crossbow, anchor)
          .bind(["ult_rise", "ult_conduct"]);
        spots.push({ p, kind, bp });
        particle(this.dim, "epf:paper", UP(p, 2), { count: 8, radius: 0.8, rise: 0.5 });
      }
      sound(this.dim, "epf.davinci.paper", anchor, 1.5);
    });
    const conduct = new Act("ult_conduct", A.ult_conduct, 170).with({ track: true });
    const inventions: Summon[] = [];
    conduct.at(0, () => this.holdAt(hover));
    conduct.at(8, () => {
      for (const s of spots) s.bp?.fold();
    });
    conduct.at(8 + TIMING.blueprint_fold, () => {
      for (const s of spots) {
        s.bp?.remove();
        particle(this.dim, "epf:ember", UP(s.p, 1.6), { count: 16, radius: 0.8 });
        particle(this.dim, "epf:paper", UP(s.p, 1.6), { count: 8, radius: 0.6, rise: 1.2 });
        inventions.push((s.kind === "organ" ? new OrganGun(this, s.p) : new Crossbow(this, s.p)).bind(["ult_conduct", "ult_finale"]));
      }
      sound(this.dim, "epf.davinci.chime", anchor, 1.5);
    });
    conduct.every(0, 169, 30, () => particle(this.dim, "epf:gold", UP(hover, 1.2), { count: 12, radius: 1.6 }));
    const finale = this.mk("ult_finale").with({ track: false });
    let T: V3 = this.loc;
    let gear: GreatGear | undefined;
    const imp = finale.ev("impact");
    finale.at(0, () => {
      this.holdAt(hover);
      for (const inv of inventions) inv.dismiss();
    });
    finale.at(4, () => {
      const tg = this.target;
      T = onGround(this.dim, tg && tg.isValid ? tg.location : anchor, 0);
      tgCircle(this.dim, T, 5.5, COLOR.danger, imp - 4);
      for (const p of playersNear(this.dim, T, 40)) hint(p, "epf.hint.gear");
      gear = new GreatGear(this, UP(T, 16), T, imp - 4);
      sound(this.dim, "epf.davinci.great_gear", T, 2.5);
    });
    finale.at(imp - 4, () => this.glide(anchor, 4, { ground: false, ease: easeIn }));
    finale.at(imp, () => {
      hitArea(this.entity, T, 7, cylinder(T, 5.5, 1.5, 4), { dmg: 13, kb: 1.4, up: 0.7, from: T, once: finale.hits });
      shockwave(this.dim, T, 7.5, COLOR.gold, 12);
      particle(this.dim, "epf:dust", T, { radius: 5 });
      particle(this.dim, "epf:gears", UP(T, 0.8));
      particle(this.dim, "epf:gears", UP(T, 1.4));
      flash(this.dim, UP(T, 1), COLOR.gold, 4, 0.3);
      sound(this.dim, "epf.impact.heavy", T, 3);
      sound(this.dim, "epf.davinci.cannon", T, 2);
      shake(playersNear(this.dim, T, 24), 0.6, 0.7);
      gear?.impact();
    });
    finale.at(imp + 2, () => (finale.damageTaken = 1.5));
    rise.then(() => conduct);
    conduct.then(() => finale);
    return rise;
  }
}

// ====================================================================== machines

/** Shared helpers for ground machines moved by teleport. */
function stepTo(s: Summon, p: V3, face?: V3): void {
  try {
    s.entity.teleport(p, face ? { facingLocation: { x: face.x, y: p.y, z: face.z } } : undefined);
  } catch {
    s.remove();
  }
}

class Lion extends Summon {
  private mode: "assemble" | "prowl" | "wind" | "pounce" | "swipe" | "roar" = "assemble";
  private t = 0;
  private pounceReady = 50;
  private swipeReady = 0;
  private roared = false;
  private from: V3 = { x: 0, y: 0, z: 0 };
  private land: V3 = { x: 0, y: 0, z: 0 };
  private readonly hits = new Set<string>();
  private yaw = 0;

  constructor(owner: Boss, at: V3, face: V3) {
    super(owner, "epf:mech_lion", at, 25 * 20 + TIMING.lion_assemble, face);
    this.setState(SUMMON_STATE.mech_lion.assemble);
    this.yaw = yawOf(sub(face, at));
  }

  private go(mode: Lion["mode"], state: number): void {
    this.mode = mode;
    this.t = 0;
    this.setState(state);
    this.hits.clear();
  }

  private victim(): Entity | undefined {
    const t = this.owner.target;
    if (t && t.isValid) return t;
    return playersNear(this.dim, this.loc, 16)[0];
  }

  private walk(dest: V3, speed: number): void {
    const d = sub(dest, this.loc);
    const l = Math.hypot(d.x, d.z);
    try {
      const v = this.entity.getVelocity();
      const sp = l > 0.4 ? Math.min(speed, l) : 0;
      this.entity.applyImpulse({ x: (d.x / Math.max(l, 1e-3)) * sp - v.x, y: 0, z: (d.z / Math.max(l, 1e-3)) * sp - v.z });
    } catch {
      // ignore
    }
  }

  private face(p: V3): void {
    const want = yawOf(sub(p, this.loc));
    let delta = want - this.yaw;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    this.yaw += clamp(delta, -24, 24);
    try {
      this.entity.setRotation({ x: 0, y: this.yaw });
    } catch {
      // ignore
    }
  }

  protected update(): void {
    this.t++;
    const v = this.victim();
    switch (this.mode) {
      case "assemble":
        if (this.t >= TIMING.lion_assemble) this.go("prowl", SUMMON_STATE.mech_lion.idle_walk);
        return;
      case "prowl": {
        if (!v) {
          this.walk(this.loc, 0);
          return;
        }
        const d = distXZ(this.loc, v.location);
        this.face(v.location);
        const flank = add(v.location, mul(normXZ(sub(v.location, this.owner.loc)), 2.4));
        this.walk(d > 3 ? flank : this.loc, d > 7 ? 0.24 : 0.17);
        if (!this.roared && this.age > 160 && d < 8) {
          this.go("roar", SUMMON_STATE.mech_lion.roar);
        } else if (d < 2.9 && this.age >= this.swipeReady) {
          this.go("swipe", SUMMON_STATE.mech_lion.swipe);
        } else if (d < 7 && d > 2.5 && this.age >= this.pounceReady) {
          this.go("wind", SUMMON_STATE.mech_lion.pounce_wind);
          const lead = v.id === this.owner.target?.id ? this.owner.predict(12, 0.55) : v.location;
          this.land = onGround(this.dim, safeDest(this.dim, this.loc, lead), 0);
          tgLine(this.dim, this.loc, this.land, COLOR.danger, 12 + TIMING.lion_pounce_land, 1.4);
          tgCircle(this.dim, this.land, 1.7, COLOR.danger, 12 + TIMING.lion_pounce_land);
        }
        return;
      }
      case "wind":
        this.walk(this.loc, 0);
        this.face(this.land);
        if (this.t >= 12) {
          this.from = this.loc;
          this.go("pounce", SUMMON_STATE.mech_lion.pounce);
        }
        return;
      case "pounce": {
        const k = Math.min(1, this.t / TIMING.lion_pounce_land);
        const p = { x: lerp(this.from.x, this.land.x, k), y: lerp(this.from.y, this.land.y, k) + Math.sin(Math.PI * k) * 1.6,
          z: lerp(this.from.z, this.land.z, k) };
        if (this.t <= TIMING.lion_pounce_land) stepTo(this, p, this.land);
        if (this.t === TIMING.lion_pounce_land) {
          hitArea(this.owner.entity, this.land, 3, sphere(UP(this.land, 0.6), 1.8), { dmg: 6, kb: 0.7, up: 0.35, from: this.land, once: this.hits });
          particle(this.dim, "epf:dust", this.land, { radius: 1.5 });
          sound(this.dim, "epf.impact.light", this.land);
        }
        if (this.t >= 14) {
          this.pounceReady = this.age + 100;
          this.go("prowl", SUMMON_STATE.mech_lion.idle_walk);
        }
        return;
      }
      case "swipe":
        this.walk(this.loc, 0);
        if (v && this.t < TIMING.lion_swipe_hit) this.face(v.location);
        if (this.t === TIMING.lion_swipe_hit) {
          hitArea(this.owner.entity, this.loc, 4, sector(this.loc, this.yaw, 60, 3.0), { dmg: 4, kb: 0.5, up: 0.25, once: this.hits });
          sound(this.dim, "epf.swish", this.loc);
        }
        if (this.t >= 16) {
          this.swipeReady = this.age + 50;
          this.go("prowl", SUMMON_STATE.mech_lion.idle_walk);
        }
        return;
      case "roar":
        this.walk(this.loc, 0);
        if (v && this.t < 10) this.face(v.location);
        if (this.t === 6) tgSector(this.dim, onGround(this.dim, this.loc), this.yaw, 35, 7, COLOR.gold, TIMING.lion_roar_burst - 6);
        if (this.t === TIMING.lion_roar_burst) {
          for (const e of hitArea(this.owner.entity, this.loc, 8, sector(this.loc, this.yaw, 35, 7.2), { dmg: 3, once: this.hits })) {
            try {
              e.addEffect("slowness", 80, { amplifier: 1, showParticles: true });
              e.addEffect("weakness", 80, { amplifier: 0, showParticles: true });
            } catch {
              // ignore
            }
          }
          for (let k = 1; k <= 4; k++) particle(this.dim, "epf:gold", UP(add(this.loc, mul(dirOf(this.yaw), k * 1.6)), 1), { count: 8, radius: 0.6 + k * 0.3 });
        }
        if (this.t >= 36) {
          this.roared = true;
          this.go("prowl", SUMMON_STATE.mech_lion.idle_walk);
        }
        return;
    }
  }

  protected disassemble(): number {
    this.setState(SUMMON_STATE.mech_lion.disassemble);
    particle(this.dim, "epf:gears", UP(this.loc, 0.8));
    return TIMING.lion_disassemble;
  }

  beforeHurt(ev: EntityHurtBeforeEvent): void {
    if (this.dying || this.mode === "assemble") {
      ev.cancel = true;
      return;
    }
    const h = health(this.entity);
    if (h && ev.damage >= h.currentValue) {
      ev.cancel = true;
      system.run(() => {
        sound(this.dim, "epf.mech.clang", this.loc);
        this.dismiss();
      });
    }
  }
}

class Chariot extends Summon {
  private t = 0;
  private phaseT = 0;
  private step: "assemble" | "aim" | "charge" | "rest" | "volley" = "assemble";
  private charges: number;
  private dir: V3 = { x: 0, y: 0, z: 1 };
  private travelled = 0;
  private readonly hits = new Set<string>();
  private volleys = 0;

  constructor(owner: Boss, at: V3, charges: number) {
    super(owner, "epf:armored_chariot", at, 1200);
    this.charges = charges;
    this.setState(SUMMON_STATE.armored_chariot.assemble);
    sound(this.dim, "epf.davinci.tank_roll", at);
  }

  private next(step: Chariot["step"]): void {
    this.step = step;
    this.phaseT = 0;
  }

  protected update(): void {
    this.t++;
    this.phaseT++;
    switch (this.step) {
      case "assemble":
        if (this.phaseT >= TIMING.chariot_assemble) {
          this.setState(SUMMON_STATE.armored_chariot.roll);
          this.next("aim");
        }
        return;
      case "aim": {
        if (this.phaseT === 1) {
          const tg = this.owner.target;
          const toward = tg && tg.isValid ? tg.location : add(this.loc, mul(this.dir, 5));
          this.dir = normXZ(sub(toward, this.loc), this.dir);
          this.faceDir(this.dir);
          tgLine(this.dim, this.loc, add(this.loc, mul(this.dir, 14)), COLOR.danger, 20, 2.8);
          this.setProp("epf:charge", 1);
          sound(this.dim, "epf.davinci.tank_roll", this.loc, 1.3);
        }
        if (this.phaseT >= 20) {
          this.travelled = 0;
          this.hits.clear();
          this.next("charge");
        }
        return;
      }
      case "charge": {
        const from = this.loc;
        const want = add(from, mul(this.dir, 0.55));
        const p = safeDest(this.dim, from, want);
        const moved = distXZ(p, from);
        stepTo(this, p, add(p, this.dir));
        this.travelled += moved;
        hitArea(this.owner.entity, p, 3, cylinder(p, 1.9, 0.8, 2.2), { dmg: 7, kb: 1.3, up: 0.4, from: p, once: this.hits });
        if (this.phaseT % 3 === 0) particle(this.dim, "epf:dust", p, { radius: 1.2 });
        if (moved < 0.2 || this.travelled >= 14) {
          if (moved < 0.2) {
            particle(this.dim, "epf:dust", p, { radius: 2 });
            sound(this.dim, "epf.mech.clang", p);
          }
          this.setProp("epf:charge", 0);
          this.charges--;
          this.next(this.charges > 0 ? "rest" : "volley");
        }
        return;
      }
      case "rest":
        if (this.phaseT >= 10) this.next("aim");
        return;
      case "volley":
        if (this.phaseT === 1 || (this.owner.phase >= 3 && this.phaseT === 17)) {
          this.fireVolley(this.volleys * 22.5);
          this.volleys++;
        }
        if (this.phaseT >= (this.owner.phase >= 3 ? 46 : 30)) this.dismiss();
        return;
    }
  }

  private fireVolley(offset: number): void {
    this.setState(SUMMON_STATE.armored_chariot.roll_fire);
    const c = this.loc;
    sound(this.dim, "epf.davinci.cannon", c, 1.8);
    particle(this.dim, "epf:smoke", UP(c, 0.6), { count: 12, radius: 1.6 });
    for (let k = 0; k < 8; k++) {
      const d = dirOf(k * 45 + 22.5 + offset);
      const muzzle = UP(add(c, mul(d, 1.7)), 0.45);
      const land = onGround(this.dim, safeDest(this.dim, c, add(c, mul(d, rand(6, 9)))));
      const flight = 18;
      tgCircle(this.dim, land, 1.8, COLOR.danger, flight);
      let tt = 0;
      new Prop(this.owner, PROP_VARIANT.cannonball, muzzle, flight + 4, (p) => {
        tt++;
        const k2 = Math.min(1, tt / flight);
        p.moveTo({ x: lerp(muzzle.x, land.x, k2), y: lerp(muzzle.y, land.y, k2) + Math.sin(Math.PI * k2) * 3.2, z: lerp(muzzle.z, land.z, k2) });
        if (tt === flight) {
          hitArea(this.owner.entity, land, 3, sphere(UP(land, 0.6), 1.9), { dmg: 6, kb: 0.6, up: 0.35, from: land });
          particle(this.dim, "epf:dust", land, { radius: 1.6 });
          particle(this.dim, "epf:smoke", UP(land, 0.4), { count: 5, radius: 0.6 });
          flash(this.dim, UP(land, 0.5), COLOR.amber, 1.2);
          sound(this.dim, "epf.impact.light", land, 1.2);
          p.remove();
        }
      });
    }
  }

  protected disassemble(): number {
    this.setState(SUMMON_STATE.armored_chariot.disassemble);
    return TIMING.chariot_disassemble;
  }
}

class Blueprint extends Summon {
  constructor(owner: Boss, at: V3, variant: number, face: V3) {
    super(owner, "epf:blueprint", at, 400, face);
    this.entity.setProperty("epf:variant", variant);
    this.setState(SUMMON_STATE.blueprint.appear);
  }

  protected update(): void {
    if (this.age === TIMING.blueprint_appear) this.setState(SUMMON_STATE.blueprint.float);
    if (this.age % 10 === 0) particle(this.dim, "epf:ink", UP(this.loc, 1.1));
  }

  fold(): void {
    this.setState(SUMMON_STATE.blueprint.fold);
  }
}

class Crossbow extends Summon {
  private aim: V3 = { x: 0, y: 0, z: 1 };
  private end: V3 = { x: 0, y: 0, z: 0 };
  private next = TIMING.crossbow_assemble + 6;

  constructor(owner: Boss, at: V3) {
    super(owner, "epf:giant_crossbow", at, 600, owner.target?.location);
    this.setState(SUMMON_STATE.giant_crossbow.assemble);
  }

  private muzzle(): V3 {
    return UP(add(this.loc, mul(this.aim, 1.2)), 0.6);
  }

  protected update(): void {
    const tg = this.owner.target;
    if (this.age === TIMING.crossbow_assemble) this.setState(SUMMON_STATE.giant_crossbow.aim);
    if (this.age < this.next && tg && tg.isValid && this.age > TIMING.crossbow_assemble) this.faceDir(sub(tg.location, this.loc));
    if (this.age === this.next) {
      const at = tg && tg.isValid ? UP(this.owner.predict(22, 0.5), 0.9) : add(this.loc, mul(this.aim, 10));
      this.aim = normXZ(sub(at, this.loc), this.aim);
      this.faceDir(this.aim);
      const from = this.muzzle();
      let l = 22;
      try {
        const blocked = this.dim.getBlockFromRay(from, this.aim, { maxDistance: 22, includePassableBlocks: false });
        if (blocked) l = Math.max(1, Math.hypot(blocked.block.location.x + 0.5 - from.x, blocked.block.location.z + 0.5 - from.z));
      } catch {
        l = 10;
      }
      this.end = add(from, mul(this.aim, l));
      tgLine(this.dim, onGround(this.dim, from), onGround(this.dim, this.end), COLOR.danger, 20, 0.9);
      sound(this.dim, "epf.davinci.creak", this.loc);
    }
    if (this.age === this.next + 20) {
      this.setState(SUMMON_STATE.giant_crossbow.aim_fire);
      sound(this.dim, "epf.davinci.twang", this.loc, 1.5);
      this.fireBolt(this.muzzle(), this.end);
    }
    if (this.age === this.next + 20 + TIMING.crossbow_reload) {
      this.setState(SUMMON_STATE.giant_crossbow.aim);
      this.next = this.age + 16;
    }
  }

  private fireBolt(from: V3, to: V3): void {
    const total = Math.max(1, Math.round(distXZ(from, to) / 1.4));
    const hits = new Set<string>();
    let i = 0;
    let prev = from;
    new Prop(this.owner, PROP_VARIANT.bolt, from, total + 2, (p) => {
      i++;
      const cur = add(from, mul(sub(to, from), Math.min(1, i / total)));
      p.moveTo(cur, add(cur, sub(to, from)));
      hitArea(this.owner.entity, cur, 3, capsule(prev, cur, 0.7), { dmg: 8, kb: 0.8, up: 0.25, from: prev, once: hits });
      if (i % 2 === 0) particle(this.dim, "epf:gold", cur, { count: 2, radius: 0.1 });
      prev = cur;
      if (i >= total) {
        burst(this.dim, cur, COLOR.amber, 8, 5);
        sound(this.dim, "epf.impact.light", cur);
        p.remove();
      }
    });
  }

  protected disassemble(): number {
    this.setState(SUMMON_STATE.giant_crossbow.disassemble);
    particle(this.dim, "epf:paper", UP(this.loc, 1), { count: 8, radius: 0.8, rise: 2 });
    return TIMING.crossbow_disassemble;
  }
}

class OrganGun extends Summon {
  private rack = 0;
  private next = TIMING.organ_assemble + 10;
  private yaw = 0;
  private pellets: { p: V3; d: V3; left: number; hits: Set<string> }[] = [];

  constructor(owner: Boss, at: V3) {
    super(owner, "epf:organ_gun", at, 600, owner.target?.location);
    this.setState(SUMMON_STATE.organ_gun.assemble);
  }

  protected update(): void {
    const tg = this.owner.target;
    if (this.age === TIMING.organ_assemble) this.setState(SUMMON_STATE.organ_gun.idle);
    if (this.age === this.next) {
      const at = tg && tg.isValid ? tg.location : add(this.loc, dirOf(this.yaw));
      this.yaw = yawOf(sub(at, this.loc));
      this.faceDir(sub(at, this.loc));
      tgSector(this.dim, onGround(this.dim, this.loc), this.yaw, 32, 13, COLOR.danger, 16);
      sound(this.dim, "epf.mech.click", this.loc);
    }
    if (this.age === this.next + 16) {
      const states = [SUMMON_STATE.organ_gun.fire_a, SUMMON_STATE.organ_gun.fire_b, SUMMON_STATE.organ_gun.fire_c];
      this.setState(states[this.rack % 3]);
      this.rack++;
      sound(this.dim, "epf.davinci.volley", this.loc, 1.5);
      for (let k = 0; k < 11; k++) {
        const d = dirOf(this.yaw - 30 + (60 * k) / 10);
        this.pellets.push({ p: UP(add(this.loc, mul(d, 1.2)), 1.0), d, left: 12, hits: new Set() });
      }
      particle(this.dim, "epf:smoke", UP(add(this.loc, dirOf(this.yaw)), 1), { count: 10, radius: 0.8 });
    }
    if (this.age === this.next + 16 + TIMING.organ_cycle) {
      this.setState(SUMMON_STATE.organ_gun.idle);
      this.next = this.age + 12;
    }
    // simulated pellets (no entities): fast, cheap, readable trails
    for (const pl of this.pellets) {
      const nxt = add(pl.p, mul(pl.d, 1.15));
      try {
        const b = this.dim.getBlock(nxt);
        if (b && !b.isAir && !b.isLiquid) pl.left = 0;
      } catch {
        pl.left = 0;
      }
      hitArea(this.owner.entity, nxt, 2, capsule(pl.p, nxt, 0.55), { dmg: 4, kb: 0.4, up: 0.2, from: pl.p, once: pl.hits });
      if (pl.left % 2 === 0) burst(this.dim, nxt, COLOR.amber, 2, 1.5);
      pl.p = nxt;
      pl.left--;
    }
    this.pellets = this.pellets.filter((pl) => pl.left > 0);
  }

  protected disassemble(): number {
    this.setState(SUMMON_STATE.organ_gun.disassemble);
    particle(this.dim, "epf:paper", UP(this.loc, 1), { count: 8, radius: 0.8, rise: 2 });
    return TIMING.organ_disassemble;
  }
}

class GreatGear extends Summon {
  private readonly from: V3;
  private readonly to: V3;
  private readonly fall: number;
  private landed = false;

  constructor(owner: Boss, at: V3, to: V3, fallTicks: number) {
    super(owner, "epf:great_gear", at, fallTicks + TIMING.gear_sink + 10);
    this.from = at;
    this.to = UP(to, 0.2);
    this.fall = fallTicks;
    this.setState(SUMMON_STATE.great_gear.spin);
  }

  protected update(): void {
    if (this.landed) {
      if (this.age > this.fall + TIMING.gear_sink) this.remove();
      return;
    }
    const k = easeIn(Math.min(1, this.age / this.fall));
    stepTo(this, { x: this.to.x, y: lerp(this.from.y, this.to.y, k), z: this.to.z });
    if (this.age % 4 === 0) particle(this.dim, "epf:gold", this.loc, { count: 6, radius: 2.5 });
  }

  impact(): void {
    this.landed = true;
    stepTo(this, this.to);
    this.setState(SUMMON_STATE.great_gear.impact);
  }
}

export function registerDaVinci(): void {
  registerBoss("epf:davinci", (e, fresh) => new DaVinci(e, fresh));
}
