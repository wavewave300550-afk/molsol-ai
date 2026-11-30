import { Entity, EntityDamageCause, EntityHurtBeforeEvent, EntityRideableComponent, Player, system } from "@minecraft/server";
import { EDISON as A, PROP_VARIANT, SUMMON_STATE, TIMING } from "../generated/anims.js";
import { Act } from "../framework/action.js";
import { Ability, Boss, BossConfig } from "../framework/boss.js";
import { capsule, cylinder, damage, groundRing, health, hitArea, isFightingPlayer, playersNear, sphere, victimsNear } from "../framework/combat.js";
import { onJumpPressed, registerBoss } from "../framework/director.js";
import {
  COLOR, arcBolt, burst, fade, flash, groundY, hint, onGround, particle, safeDest, shake, shockwave, sound, tgCircle,
  tgLine, title,
} from "../framework/fx.js";
import {
  V3, add, angleDelta, chance, clamp, dirOf, distXZ, easeOut, lerp, mul, normXZ, perp, pick, rand, randInt, rotY,
  sub, yawOf,
} from "../framework/math.js";
import { Prop, Summon } from "../framework/summon.js";

const CFG: BossConfig = {
  key: "edison",
  anims: A,
  speed: { walk: 0.15, run: 0.33, strafe: 0.18, back: 0.14 },
  band: [3.5, 8],
  aggro: 40,
  phase2: 0.6,
  phase3: 0.3,
  gcd: [[12, 28], [8, 22], [5, 15]],
  dodgeCd: [90, 70, 55],
  dodgeChance: [0.55, 0.7, 0.8],
  color: COLOR.cyan,
  titleKey: "epf.boss.edison.title",
  subtitleKey: "epf.boss.edison.subtitle",
  phaseKeys: ["epf.phase.edison.2", "epf.phase.edison.3"],
  defeatKey: "epf.defeat.edison",
  introSound: "epf.edison.intro",
  defeatSound: "epf.edison.defeat",
};

const UP = (p: V3, h: number): V3 => ({ x: p.x, y: p.y + h, z: p.z });
const SPARK = COLOR.cyan;

export class Edison extends Boss {
  private readonly abilities: Ability[];
  private chair?: Chair;

  constructor(e: Entity, fresh: boolean) {
    super(e, CFG, fresh);
    this.abilities = [
      { id: "jab", cd: 30, range: [0, 3.2], weight: (_b, d) => (d < 2.6 ? 6 : 3), start: () => this.jab() },
      { id: "kick", cd: 70, range: [0, 3.4], weight: () => 4, start: () => this.kick() },
      { id: "blade", cd: 140, range: [3, 12], weight: (_b, d) => (d > 5 ? 6 : 3), start: () => this.blade("a", this.phase >= 2 ? 1 : 0) },
      { id: "blink", cd: 110, range: [0, 12], weight: () => 1.3, start: () => this.blink() },
      { id: "blackout", cd: 440, range: [0, 16], weight: () => 3, start: () => this.blackout() },
      { id: "short_circuit", cd: 240, range: [2, 14], weight: () => 4, start: () => this.shortCircuit() },
      {
        id: "chair", cd: 520, phase: [2, 3], range: [0, 14], weight: () => 3.5, start: () => this.electricChair(),
        ready: () => !this.chair && !!this.target && this.target.typeId === "minecraft:player",
      },
      { id: "overload", cd: 480, phase: [2, 3], range: [0, 18], weight: () => 3, start: () => this.overload() },
      { id: "last_light", cd: 1300, phase: [3, 3], range: [0, 30], weight: () => 2.5, start: () => this.lastLight(false) },
    ];
    if (!fresh && this.phase >= 3) this.cooldown("last_light", 600);
  }

  kit(): Ability[] {
    return this.abilities;
  }

  private mk(name: keyof typeof A, length?: number): Act {
    return new Act(name, A[name], length);
  }

  private hand(): V3 {
    return add(UP(this.loc, 1.3), mul(this.forward(), 0.5));
  }

  private invisible(on: boolean): void {
    try {
      if (on) this.entity.addEffect("invisibility", 400, { showParticles: false });
      else this.entity.removeEffect("invisibility");
    } catch {
      // ignore
    }
  }

  private afterimage(at: V3): void {
    particle(this.dim, "epf:afterimage", UP(at, 1.0), { color: SPARK });
    particle(this.dim, "epf:crackle", UP(at, 1.0), { color: SPARK });
  }

  // ================================================================== intro / phases / defeat

  introAct(): Act {
    const a = this.mk("intro").with({ invulnerable: true, track: false });
    a.every(0, 6, 2, () => particle(this.dim, "epf:crackle", UP(this.loc, 2.5), { color: SPARK }));
    a.at("land", () => {
      particle(this.dim, "epf:dust", onGround(this.dim, this.loc), { radius: 1.6 });
      shockwave(this.dim, onGround(this.dim, this.loc), 2.5, SPARK, 8);
      sound(this.dim, "epf.impact.light", this.loc, 1.2);
    });
    a.at("bulb_on", () => {
      flash(this.dim, add(UP(this.loc, 2.4), mul(this.forward(), 0.3)), COLOR.bulb, 1.6, 0.35);
      sound(this.dim, CFG.introSound, this.loc, 2);
      title(playersNear(this.dim, this.loc, 40), CFG.titleKey, CFG.subtitleKey, 60);
    });
    return a;
  }

  phaseAct(phase: number): Act {
    const a = this.mk("phase_shift").with({ invulnerable: true });
    a.at("nova", () => {
      const c = this.loc;
      hitArea(this.entity, c, 5, sphere(UP(c, 1), 4.5), { dmg: 2, kb: 1.2, up: 0.4, once: a.hits });
      for (let k = 0; k < 6; k++) arcBolt(this.dim, UP(c, 1.2), UP(add(c, mul(dirOf(k * 60 + rand(-15, 15)), 4.5)), 0.2), SPARK);
      burst(this.dim, UP(c, 1.4), SPARK, 20, 8);
      flash(this.dim, UP(c, 2.2), COLOR.bulb, 2.2, 0.3);
      shockwave(this.dim, onGround(this.dim, c), 5, SPARK, 10);
      sound(this.dim, "epf.ui.phase", c, 2);
      sound(this.dim, "epf.edison.arc", c);
      shake(playersNear(this.dim, c, 14), 0.35, 0.45);
    });
    if (phase >= 3) a.then(() => this.lastLight(true));
    return a;
  }

  dodgeAct(dir: V3): Act {
    const rel = angleDelta(this.yawDeg, yawOf(dir));
    const back = Math.abs(rel) > 120;
    const a = back ? this.mk("dodge_flip") : this.mk(rel > 0 ? "dodge_r" : "dodge_l");
    a.with({ track: false });
    a.at(1, () => {
      this.afterimage(this.loc);
      sound(this.dim, "epf.edison.dash", this.loc, 0.8);
      if (back) this.glide(add(this.loc, mul(dir, 4.5)), 8, { arc: 1.2, ground: false });
      else this.glide(add(this.loc, mul(dir, 5)), 4, { ease: easeOut });
    });
    if (back) a.at(9, () => this.glide(onGround(this.dim, this.loc, 0), 2, { ground: false }));
    return a;
  }

  defeatAct(): Act {
    const a = this.mk("defeat");
    a.at(0, () => sound(this.dim, "epf.edison.flicker", this.loc));
    a.every(20, 60, 5, () => {
      if (chance(0.6)) particle(this.dim, "epf:anim_glow", add(UP(this.loc, 0.9), mul(this.forward(), 0.4)));
      if (chance(0.3)) sound(this.dim, "epf.edison.flicker", this.loc, 0.6);
    });
    a.at("pop", () => {
      const p = add(UP(this.loc, 0.9), mul(this.forward(), 0.4));
      particle(this.dim, "epf:glass", p);
      burst(this.dim, p, SPARK, 24, 7);
      flash(this.dim, p, COLOR.bulb, 2.6, 0.3);
      sound(this.dim, "epf.edison.glass", p, 1.2);
      sound(this.dim, CFG.defeatSound, p, 2);
    });
    return a;
  }

  protected onDefeatStart(): void {
    this.invisible(false);
    for (const p of playersNear(this.dim, this.loc, 40)) {
      try {
        p.removeEffect("blindness");
        p.removeEffect("darkness");
      } catch {
        // ignore
      }
    }
  }

  flourish(): Act {
    return this.mk("taunt");
  }

  // ================================================================== basic attacks

  private jab(): Act {
    const a = this.mk("filament_jab").commit(2);
    a.at("hit1", () => {
      hitArea(this.entity, this.loc, 4, capsule(UP(this.loc, 1.2), UP(this.ahead(3), 1.1), 0.8), { dmg: 3, kb: 0.2, once: a.hits, key: "j1" });
      burst(this.dim, UP(this.ahead(1.6), 1.3), SPARK, 4, 3);
    });
    a.during(6, 7, () => this.nudge(0.25));
    a.at("hit2", () => {
      hitArea(this.entity, this.loc, 4, capsule(UP(this.loc, 1.2), UP(this.ahead(3.2), 1.1), 0.8), { dmg: 5, kb: 0.5, up: 0.25, once: a.hits, key: "j2" });
      burst(this.dim, UP(this.ahead(1.8), 1.3), SPARK, 6, 4);
      sound(this.dim, "epf.edison.zap", this.loc, 0.6, 1.3);
    });
    return a;
  }

  private kick(): Act {
    const a = this.mk("spark_kick").commit(4);
    a.at("hit", () => {
      hitArea(this.entity, this.loc, 4, sphere(UP(this.loc, 1.0), 3.0), { dmg: 6, kb: 1.0, up: 0.35, once: a.hits });
      burst(this.dim, UP(this.loc, 1.0), SPARK, 14, 7);
      shockwave(this.dim, onGround(this.dim, this.loc), 3, SPARK, 6);
      sound(this.dim, "epf.edison.zap", this.loc);
    });
    return a;
  }

  private blink(): Act {
    const tg = this.target;
    const side = perp(this.dirTo(tg ? tg.location : this.ahead(2)));
    return this.dodgeAct(chance(0.5) ? side : mul(side, -1));
  }

  // ================================================================== 1. Incandescent Blade

  private blade(variant: "a" | "b", chain: number): Act {
    const a = this.mk(variant === "a" ? "blade_strike" : "blade_strike_b").commit(2);
    let start: V3 = this.loc;
    let end: V3 = this.loc;
    a.at(0, () => particle(this.dim, "epf:anim_glow", this.hand()));
    a.at(2, () => {
      start = this.loc;
      const aim = this.predict(a.ev("hit") - 2, this.phase >= 2 ? 0.8 : 0.6);
      const dir = normXZ(sub(aim, start), this.forward());
      const l = clamp(distXZ(start, aim) + 1.2, 3, 10);
      end = safeDest(this.dim, start, add(start, mul(dir, l)));
      tgLine(this.dim, start, end, COLOR.bulb, a.ev("hit") - 2, 1.1);
      sound(this.dim, "epf.edison.flicker", start, 0.7, 1.4);
    });
    a.at("dash", () => {
      this.afterimage(this.loc);
      this.glide(end, 3, { ease: easeOut, ground: false, face: add(end, sub(end, start)) });
      sound(this.dim, "epf.edison.dash", this.loc);
    });
    a.at("hit", () => {
      hitArea(this.entity, start, distXZ(start, end) + 2, capsule(UP(start, 1.1), UP(end, 1.1), 1.0), { dmg: 7, kb: 0.6, up: 0.3, once: a.hits, key: "pierce" });
      const pop = add(UP(end, 1.2), mul(this.forward(), 0.6));
      for (const v of hitArea(this.entity, pop, 3, sphere(pop, 2.2), { dmg: 3, kb: 0.5, up: 0.25, from: pop, once: a.hits, key: "pop" })) {
        try {
          v.addEffect("slowness", 30, { amplifier: 1 });
        } catch {
          // ignore
        }
      }
      particle(this.dim, "epf:glass", pop);
      burst(this.dim, pop, SPARK, 16, 7);
      for (let k = 0; k < 4; k++) arcBolt(this.dim, pop, add(pop, { x: rand(-2, 2), y: rand(-1, 1), z: rand(-2, 2) }), SPARK, { segs: 3 });
      flash(this.dim, pop, COLOR.bulb, 1.5);
      sound(this.dim, "epf.edison.glass", pop);
      sound(this.dim, "epf.edison.zap", pop, 0.9);
    });
    a.then(() => {
      if (chain > 0 && this.target && this.distTo(this.target) < 12) {
        const pause = new Act("feint", undefined, randInt(5, 12)).with({ track: true });
        pause.at(1, () => {
          particle(this.dim, "epf:anim_glow", this.hand());
          sound(this.dim, "epf.edison.tink", this.loc, 0.8, 1.2);
        });
        pause.then(() => this.blade(variant === "a" ? "b" : "a", chain - 1));
        return pause;
      }
      return this.mk("bulb_reload").with({ damageTaken: 1.3 });
    });
    return a;
  }

  // ================================================================== 2. Blackout

  private blackout(): Act {
    const cast = this.mk("blackout_cast");
    let victims: Player[] = [];
    cast.at("lights_out", () => {
      victims = playersNear(this.dim, this.loc, 28);
      fade(victims, { red: 0, green: 0, blue: 0 }, 0.15, 0.15, 0.7);
      for (const p of victims) {
        try {
          p.addEffect("blindness", 200, { amplifier: 0, showParticles: false });
        } catch {
          // ignore
        }
        hint(p, "epf.hint.blackout");
      }
      this.invisible(true);
      sound(this.dim, "epf.edison.blackout", this.loc, 2.5);
    });
    const strikes = this.phase >= 3 ? 5 : this.phase >= 2 ? 4 : 3;
    const tele = this.phase >= 3 ? 11 : 14;
    let i = 0;
    const nextStrike = (): Act => {
      i++;
      const feint = this.phase >= 2 && chance(0.3);
      const a = new Act("blackout_strike", undefined, tele + (feint ? 0 : 12)).with({ track: false });
      let P: V3 = this.loc;
      let victim: Entity | undefined;
      a.at(0, () => {
        const pool = playersNear(this.dim, this.loc, 28);
        victim = this.target && this.target.isValid && chance(0.6) ? this.target : pool.length ? pick(pool) : this.target;
        const base = victim && victim.isValid ? victim.location : this.loc;
        let back = mul(normXZ(sub(this.loc, base)), 1);
        try {
          if (victim && victim.typeId === "minecraft:player") back = mul((victim as Player).getViewDirection(), -1);
        } catch {
          // ignore
        }
        const ang = chance(0.5) ? rand(-60, 60) : rand(100, 260);
        P = onGround(this.dim, safeDest(this.dim, base, add(base, mul(normXZ(rotY(back, ang)), 1.8))), 0);
        tgCircle(this.dim, P, 1.9, COLOR.bulb, tele, false);
      });
      a.every(0, tele - 1, 3, () => {
        particle(this.dim, "epf:anim_glow", UP(P, 1.6));
        particle(this.dim, "epf:crackle", UP(P, 1.3), { color: COLOR.bulb });
        sound(this.dim, "epf.edison.flicker", P, 0.9, rand(0.9, 1.3));
      });
      if (!feint) {
        a.at(tele - 1, () => this.glide(P, 1, { ground: false, face: victim?.location }));
        a.at(tele, () => {
          this.invisible(false);
          this.setAnim(i % 2 ? A.blackout_strike_a.id : A.blackout_strike_b.id);
          flash(this.dim, UP(P, 1.4), COLOR.bulb, 2.6, 0.25);
          sound(this.dim, "epf.edison.zap", P, 1.2);
        });
        a.at(tele + 2, () => {
          const dir = victim && victim.isValid ? normXZ(sub(victim.location, P)) : this.forward();
          for (const v of hitArea(this.entity, P, 4, capsule(UP(P, 1), UP(add(P, mul(dir, 2.3)), 1), 1.0), { dmg: 5, kb: 0.5, up: 0.25, from: P, once: a.hits })) {
            try {
              v.addEffect("slowness", 20, { amplifier: 0 });
            } catch {
              // ignore
            }
          }
          particle(this.dim, "epf:glass", UP(add(P, dir), 1.2));
          arcBolt(this.dim, UP(P, 1.2), UP(add(P, mul(dir, 2.4)), 1), COLOR.bulb, { segs: 4 });
          sound(this.dim, "epf.edison.glass", P);
        });
        a.at(tele + 8, () => this.invisible(true));
      }
      a.then(() => (feint ? nextStrikeOrEnd(true) : nextStrikeOrEnd(false)));
      return a;
    };
    const nextStrikeOrEnd = (wasFeint: boolean): Act => {
      if (wasFeint || i < strikes) return nextStrike();
      const end = this.mk("blackout_end").with({ track: true, damageTaken: 1.2 });
      end.at(0, () => {
        const tg = this.target;
        if (tg && tg.isValid) {
          const away = normXZ(sub(this.loc, tg.location), this.forward());
          this.glide(safeDest(this.dim, tg.location, add(tg.location, mul(away, 6))), 1, { ground: false, face: tg.location });
        }
      });
      end.at("lights_on", () => {
        this.invisible(false);
        const ps = playersNear(this.dim, this.loc, 32);
        for (const p of ps) {
          try {
            p.removeEffect("blindness");
          } catch {
            // ignore
          }
        }
        fade(ps, { red: 1, green: 0.95, blue: 0.85 }, 0.05, 0.05, 0.35);
        particle(this.dim, "epf:flash", UP(this.loc, 3.2), { color: COLOR.bulb, size: 2.2, life: 0.4 });
        sound(this.dim, "epf.edison.bulb_on", this.loc, 1.5);
      });
      return end;
    };
    cast.then(() => nextStrike());
    return cast;
  }

  // ================================================================== 3. Short Circuit

  private shortCircuit(): Act {
    const ready = this.mk("sc_ready").with({ track: true });
    const trails: { a: V3; b: V3 }[] = [];
    const dashes = this.phase >= 2 ? 4 : 3;
    let n = 0;
    const draw = () => {
      for (const s of trails) tgLine(this.dim, s.a, s.b, SPARK, 7, 1, 0.9);
    };
    const dash = (): Act => {
      n++;
      const pause = randInt(2, 7);
      const a = this.mk(n % 2 ? "sc_dash_a" : "sc_dash_b", A.sc_dash_a.ticks + pause).with({ track: false });
      let from: V3 = this.loc;
      let to: V3 = this.loc;
      a.at(0, () => {
        from = this.loc;
        const base = this.predict(6, 0.6);
        const dir = normXZ(sub(base, from), this.forward());
        const closing = this.phase >= 2 && n === dashes && trails.length > 0;
        const raw = closing ? trails[0].a : add(base, mul(rotY(dir, (n % 2 ? 1 : -1) * rand(30, 55)), rand(3, 4.5)));
        const l = Math.min(10, distXZ(from, raw));
        to = safeDest(this.dim, from, add(from, mul(normXZ(sub(raw, from), dir), l)));
        this.afterimage(from);
        this.glide(to, 4, { ease: easeOut, ground: false, face: add(to, sub(to, from)) });
      });
      a.during(1, 4, () => {
        hitArea(this.entity, this.loc, 3, capsule(UP(from, 1), UP(this.loc, 1), 0.9), { dmg: 4, kb: 0.5, up: 0.25, once: a.hits });
        particle(this.dim, "epf:crackle", UP(this.loc, 0.6), { color: SPARK });
      });
      a.at(4, () => {
        trails.push({ a: onGround(this.dim, from, 0), b: onGround(this.dim, to, 0) });
        draw();
      });
      a.every(10, a.length, 6, draw);
      a.then(() => (n < dashes ? dash() : finish()));
      return a;
    };
    const finish = (): Act => {
      const end = this.mk("sc_end").with({ track: false, damageTaken: 1.2 });
      const snap = end.ev("snap");
      end.every(0, snap + trails.length * 3, 6, draw);
      trails.forEach((s, k) => {
        end.at(snap + k * 3, () => {
          const a1 = UP(s.a, 0.4);
          const b1 = UP(s.b, 0.4);
          arcBolt(this.dim, a1, b1, SPARK, { size: 0.26, life: 0.25 });
          arcBolt(this.dim, UP(s.a, 1.2), UP(s.b, 1.2), COLOR.white, { size: 0.12, jitter: 0.7 });
          flash(this.dim, a1, SPARK, 1.0);
          flash(this.dim, b1, SPARK, 1.0);
          for (const v of hitArea(this.entity, s.a, distXZ(s.a, s.b) + 2, capsule(a1, b1, 1.15), { dmg: 6, kb: 0.4, up: 0.35, once: end.hits, key: `t${k}` })) {
            try {
              v.addEffect("slowness", 20, { amplifier: 1 });
            } catch {
              // ignore
            }
          }
          sound(this.dim, "epf.edison.arc", a1, 1.1, rand(0.9, 1.1));
        });
      });
      return end;
    };
    ready.then(() => dash());
    return ready;
  }

  // ================================================================== 4. Electric Chair

  private electricChair(): Act {
    const cast = this.mk("chair_cast").commit("cables");
    let chair: Chair | undefined;
    cast.at("cables", () => {
      const tg = this.target;
      const P = onGround(this.dim, tg && tg.isValid ? tg.location : this.ahead(4), 0);
      tgCircle(this.dim, P, 1.6, SPARK, Chair.CLOSE);
      tgLine(this.dim, this.loc, P, SPARK, Chair.CLOSE, 1, 0.6);
      chair = new Chair(this, P, tg).bind(["chair_cast", "chair_crank"]);
      this.chair = chair;
    });
    cast.then(() => {
      const crank = new Act("chair_crank", A.chair_crank, Chair.CLOSE + Chair.HOLD + 10).with({ damageTaken: 1.3, track: true });
      crank.during(0, crank.length, () => {
        if (!chair || chair.resolved) crank.t = crank.length;
      });
      crank.then(() => {
        const caught = chair?.everCaught ?? false;
        this.chair = undefined;
        return caught ? undefined : this.mk("chair_fail").with({ damageTaken: 1.2 });
      });
      crank.cleanup(() => {
        chair?.dismiss();
        this.chair = undefined;
      });
      return crank;
    });
    return cast;
  }

  // ================================================================== 5. Overload

  private overload(): Act {
    const cast = this.mk("overload_cast");
    const bulbs: Prop[] = [];
    const slots: V3[] = [];
    const N = this.phase >= 3 ? 10 : 8;
    let center: V3 = this.loc;
    cast.at("fling", () => {
      const tg = this.target;
      center = onGround(this.dim, tg && tg.isValid ? tg.location : this.loc, 0);
      const start = UP(this.loc, 2);
      for (let k = 0; k < N; k++) {
        const ring = k < N - 2 ? 5.2 : 1.8;
        const ang = (k * 360) / (k < N - 2 ? N - 2 : 2) + (k < N - 2 ? 0 : 45);
        const g = onGround(this.dim, safeDest(this.dim, center, add(center, mul(dirOf(ang), ring))), 0);
        const slot = UP(g, 4.5);
        slots.push(slot);
        let t = 0;
        const b = new Prop(this, PROP_VARIANT.bulb, start, 400, (p) => {
          t++;
          if (t <= 14) {
            const k2 = easeOut(t / 14);
            p.moveTo({ x: lerp(start.x, slot.x, k2), y: lerp(start.y, slot.y, k2) + Math.sin(Math.PI * k2) * 2, z: lerp(start.z, slot.z, k2) });
          }
        });
        b.setProp("epf:charge", 1);
        b.bind(["overload_cast", "overload_conduct"]);
        bulbs.push(b);
      }
      sound(this.dim, "epf.edison.tink", start, 1.2);
    });
    const cascadeEnd = 24 + N * 5;
    const web = cascadeEnd + 6;
    const conduct = new Act("overload_conduct", A.overload_conduct, web + 34).with({ damageTaken: 1.2 });
    conduct.at(4, () => {
      for (const b of bulbs) b.setProp("epf:charge", 2);
      sound(this.dim, "epf.edison.charge", center, 1.2);
    });
    const order = [...Array(N).keys()];
    order.forEach((idx, k) => {
      conduct.at(10 + k * 5, () => {
        const s = slots[idx];
        if (s) tgCircle(this.dim, onGround(this.dim, s, 0), 1.6, SPARK, 14);
      });
      conduct.at(24 + k * 5, () => {
        const s = slots[idx];
        if (!s) return;
        const g = onGround(this.dim, s, 0);
        arcBolt(this.dim, s, g, SPARK, { size: 0.28, life: 0.25 });
        particle(this.dim, "epf:beam", UP(g, 2.2), { color: SPARK, size: 0.35, len: 4.5, life: 0.2 });
        flash(this.dim, UP(g, 0.3), SPARK, 1.4);
        hitArea(this.entity, g, 3, cylinder(g, 1.6, 1, 3), { dmg: 6, kb: 0.3, up: 0.3, from: g, once: conduct.hits, key: `b${idx}` });
        sound(this.dim, "epf.edison.zap", g, 1.1);
      });
    });
    const ringN = N - 2;
    conduct.at(cascadeEnd, () => {
      for (let k = 0; k < ringN; k++) {
        const a = onGround(this.dim, slots[k], 0);
        const b = onGround(this.dim, slots[(k + 1) % ringN], 0);
        if (k % 2 === 0) tgLine(this.dim, a, b, SPARK, 24, 1, 0.7);
      }
    });
    conduct.at(cascadeEnd + 24, () => {
      for (let k = 0; k < ringN; k += 2) {
        const a = slots[k];
        const b = slots[(k + 1) % ringN];
        if (!a || !b) continue;
        arcBolt(this.dim, a, b, SPARK, { size: 0.2 });
        const ga = onGround(this.dim, a, 0.4);
        const gb = onGround(this.dim, b, 0.4);
        arcBolt(this.dim, ga, gb, COLOR.white, { size: 0.22, jitter: 0.3 });
        hitArea(this.entity, ga, distXZ(ga, gb) + 2, capsule(ga, gb, 0.9), { dmg: 5, kb: 0.4, up: 0.3, once: conduct.hits, key: `w${k}` });
      }
      sound(this.dim, "epf.edison.arc", center, 1.5);
    });
    conduct.at(web + 30, () => {
      for (const b of bulbs) {
        if (!b.valid) continue;
        particle(this.dim, "epf:glass", b.loc);
        burst(this.dim, b.loc, COLOR.bulb, 6, 4);
        b.remove();
      }
      sound(this.dim, "epf.edison.glass", center, 1.4);
    });
    conduct.cleanup(() => {
      for (const b of bulbs) b.remove();
    });
    let handedOff = false;
    cast.then(() => {
      handedOff = true;
      return conduct;
    });
    cast.cleanup(() => {
      if (!handedOff) for (const b of bulbs) b.remove();
    });
    return cast;
  }

  // ================================================================== 6. Ultimate: The Last Light

  private lastLight(fromPhase: boolean): Act {
    const C = onGround(this.dim, this.loc, 0);
    const seat = UP(C, 1.8);
    let gen: Generator | undefined;
    const leap = this.mk("ult_leap").with({ invulnerable: true, track: false });
    leap.at(0, () => {
      gen = new Generator(this, C, this.forward()).bind(["ult_leap", "ult_sit", "ult_release", "ult_hop_off", "ult_stunned"]);
      const ps = playersNear(this.dim, C, 40);
      if (!fromPhase) title(ps, CFG.phaseKeys[1], "epf.phase.label.3", 40);
      for (const p of ps) hint(p, "epf.hint.lastlight");
    });
    leap.at("jump", () => this.glide(seat, A.ult_leap.ev.seat - A.ult_leap.ev.jump, { arc: 2.5, ground: false }));
    leap.at("seat", () => this.holdAt(seat));
    const sit = new Act("ult_sit", A.ult_sit, 150).with({ invulnerable: true, track: true });
    sit.at(0, () => {
      this.holdAt(seat);
      const ps = playersNear(this.dim, C, 32);
      fade(ps, { red: 0, green: 0, blue: 0 }, 0.3, 0.2, 1.0);
      for (const p of ps) {
        try {
          p.addEffect("darkness", 240, { amplifier: 0, showParticles: false });
        } catch {
          // ignore
        }
      }
      sound(this.dim, "epf.edison.blackout", C, 2.5);
      gen?.beginCharge();
    });
    sit.every(50, 149, 50, () => gen?.raiseCharge());
    sit.every(0, 149, 6, () => particle(this.dim, "epf:crackle", UP(seat, 1.2), { color: SPARK }));
    sit.every(15, 140, 25, (t) => {
      const key = `p${t}`;
      const gy = groundY(this.dim, C);
      sound(this.dim, "epf.ui.warn", C, 1.2);
      shockwave(this.dim, C, 12, SPARK, 20);
      const hits = sit.hits;
      for (let k = 0; k < 20; k++) {
        const r = 1.5 + k * 0.55;
        system.runTimeout(() => {
          if (!this.valid || this.act !== sit) return;
          hitArea(this.entity, C, r + 1, groundRing(C, r - 0.6, r + 0.2, gy), { dmg: 4, kb: 0.5, up: 0.35, from: C, once: hits, key });
        }, k);
      }
    });
    sit.during(0, 149, () => {
      if (gen && gen.coils <= 0) sit.t = sit.length;
    });
    sit.then(() => (gen && gen.coils <= 0 ? this.fizzle(C, gen) : this.release(C, gen)));
    leap.then(() => sit);
    const clear = () => {
      for (const p of playersNear(this.dim, C, 40)) {
        try {
          p.removeEffect("darkness");
        } catch {
          // ignore
        }
      }
    };
    sit.cleanup(() => system.runTimeout(clear, 30));
    return leap;
  }

  private release(C: V3, gen: Generator | undefined): Act {
    const a = this.mk("ult_release").with({ invulnerable: true, track: false });
    a.at(0, () => this.holdAt(UP(C, 1.8)));
    a.at("discharge", () => {
      const coils = gen ? gen.coils : 3;
      const base = 15 * (coils / 3);
      const top = UP(C, 2.2);
      const ps = playersNear(this.dim, C, 40);
      fade(ps, { red: 1, green: 1, blue: 1 }, 0.05, 0.15, 0.9);
      for (const v of victimsNear(this.dim, C, 22)) {
        const d = distXZ(v.location, C);
        damage(this.entity, v, { dmg: base * clamp(1 - d / 30, 0.45, 1), kb: 0.8, up: 0.5, from: C, cause: EntityDamageCause.lightning });
      }
      for (let k = 0; k < 12; k++) {
        const g = onGround(this.dim, add(C, mul(dirOf(k * 30 + rand(-10, 10)), rand(4, 14))), 0.2);
        arcBolt(this.dim, top, g, k % 3 === 0 ? COLOR.white : SPARK, { size: 0.3, life: 0.35, jitter: 0.9 });
        if (k % 2 === 0) particle(this.dim, "epf:beam", UP(g, 8), { color: SPARK, size: 0.5, len: 16, life: 0.3 });
      }
      flash(this.dim, top, COLOR.white, 6, 0.4);
      burst(this.dim, top, SPARK, 30, 10);
      shockwave(this.dim, C, 20, SPARK, 14);
      sound(this.dim, "epf.edison.discharge", C, 3);
      shake(ps, 0.8, 1.0);
      gen?.discharge();
    });
    a.then(() => {
      const hop = this.mk("ult_hop_off").with({ track: false });
      hop.at("hop", () => {
        const dest = safeDest(this.dim, C, add(C, mul(this.forward(), 2.8)));
        this.glide(onGround(this.dim, dest, 0), A.ult_hop_off.ev.land - A.ult_hop_off.ev.hop, { arc: 1.4, ground: false });
        gen?.dismiss();
      });
      hop.at("land", () => particle(this.dim, "epf:dust", onGround(this.dim, this.loc), { radius: 1.2 }));
      return hop;
    });
    return a;
  }

  private fizzle(C: V3, gen: Generator): Act {
    const a = this.mk("ult_stunned").with({ damageTaken: 1.5, track: false });
    a.at(0, () => {
      gen.overload();
      for (const p of playersNear(this.dim, C, 40)) hint(p, "epf.hint.fizzle");
      sound(this.dim, "epf.edison.flicker", C, 1.5);
    });
    a.at("fall", () => {
      const dest = safeDest(this.dim, C, add(C, mul(this.forward(), 2.2)));
      this.glide(onGround(this.dim, dest, 0), 8, { arc: 0.6, ground: false });
      gen.dismiss();
    });
    return a;
  }
}

// ====================================================================== machines

class Chair extends Summon {
  static readonly CLOSE = 26;
  static readonly HOLD = 80;
  private captive?: Player;
  private mash = 0;
  private heldFor = 0;
  private rideOk = false;
  resolved = false;
  everCaught = false;
  private readonly P: V3;
  private readonly prefer?: Entity;
  private unsub?: () => void;

  constructor(owner: Boss, P: V3, prefer?: Entity) {
    super(owner, "epf:electric_chair", P, Chair.CLOSE + Chair.HOLD + 40, owner.loc);
    this.P = P;
    this.prefer = prefer;
    this.setState(SUMMON_STATE.electric_chair.assemble);
    sound(this.dim, "epf.mech.assemble", P);
  }

  protected update(): void {
    if (this.resolved) return;
    if (this.age < Chair.CLOSE) {
      if (this.age % 4 === 0) particle(this.dim, "epf:crackle", UP(this.P, 0.4), { color: SPARK });
      return;
    }
    if (this.age === Chair.CLOSE) {
      const inside = playersNear(this.dim, this.P, 3).filter((p) => distXZ(p.location, this.P) <= 1.6 && p.location.y - this.P.y < 1.2);
      const pick1 = inside.find((p) => p.id === this.prefer?.id) ?? inside[0];
      if (!pick1) {
        this.setState(SUMMON_STATE.electric_chair.empty);
        burst(this.dim, UP(this.P, 1), SPARK, 10, 5);
        sound(this.dim, "epf.edison.zap", this.P);
        this.resolved = true;
        this.life = this.age + 14;
        return;
      }
      this.capture(pick1);
      return;
    }
    const c = this.captive;
    if (!c || !isFightingPlayer(c)) {
      this.free(false);
      return;
    }
    this.heldFor++;
    try {
      const ride = this.entity.getComponent(EntityRideableComponent.componentId) as EntityRideableComponent | undefined;
      const seated = !!ride && ride.getRiders().some((r) => r.id === c.id);
      if (seated) {
        this.rideOk = true;
      } else if (this.rideOk && ride) {
        // dismounted (sneak): counts as a struggle, the clamps pull them back in
        this.mash++;
        ride.addRider(c);
      } else {
        // seating unavailable: pin the captive in the restraint instead
        c.teleport(UP(this.P, 0.35), { keepVelocity: false });
        c.addEffect("slowness", 10, { amplifier: 6, showParticles: false });
      }
    } catch {
      // ignore
    }
    if (this.heldFor % 15 === 0) {
      damage(this.owner.entity, c, { dmg: 2, cause: EntityDamageCause.lightning });
      arcBolt(this.dim, UP(this.P, 2.0), UP(c.location, 1.2), SPARK, { segs: 3 });
      sound(this.dim, "epf.edison.zap", this.P, 0.9);
    }
    if (this.heldFor % 10 === 0) hint(c, "epf.hint.chair");
    if (this.heldFor % 3 === 0) particle(this.dim, "epf:crackle", UP(this.P, 1.2), { color: SPARK });
    if (this.mash >= 7 || this.heldFor >= Chair.HOLD) this.free(this.mash >= 7);
  }

  private capture(p: Player): void {
    this.captive = p;
    this.everCaught = true;
    this.setState(SUMMON_STATE.electric_chair.clamp_active);
    try {
      p.teleport(UP(this.P, 0.35));
      const ride = this.entity.getComponent(EntityRideableComponent.componentId) as EntityRideableComponent | undefined;
      if (ride) {
        ride.addRider(p);
        this.rideOk = ride.getRiders().some((r) => r.id === p.id);
      }
    } catch {
      this.rideOk = false;
    }
    this.unsub = onJumpPressed((pl) => {
      if (this.captive && pl.id === this.captive.id) {
        this.mash++;
        particle(this.dim, "epf:crackle", UP(this.P, 1), { color: COLOR.white });
        sound(this.dim, "epf.mech.click", this.P, 0.6, 1 + this.mash * 0.05);
      }
    });
    hint(p, "epf.hint.chair");
    flash(this.dim, UP(this.P, 1.4), SPARK, 1.8);
    sound(this.dim, "epf.edison.clamp", this.P, 1.4);
  }

  private free(escaped: boolean): void {
    if (this.resolved) return;
    this.resolved = true;
    const c = this.captive;
    this.release();
    if (c && c.isValid) {
      if (escaped) hint(c, "epf.hint.chair_free");
      try {
        c.applyKnockback({ x: 0, z: 0 }, 0.5);
      } catch {
        // ignore
      }
    }
    this.setState(SUMMON_STATE.electric_chair.release);
    burst(this.dim, UP(this.P, 1), SPARK, 12, 6);
    this.life = this.age + TIMING.chair_release;
  }

  private release(): void {
    this.unsub?.();
    this.unsub = undefined;
    try {
      const ride = this.entity.getComponent(EntityRideableComponent.componentId) as EntityRideableComponent | undefined;
      ride?.ejectRiders();
    } catch {
      // ignore
    }
    this.captive = undefined;
  }

  protected onDismiss(): void {
    this.release();
    this.resolved = true;
  }

  protected disassemble(): number {
    this.setState(SUMMON_STATE.electric_chair.release);
    return TIMING.chair_release;
  }

  beforeHurt(ev: EntityHurtBeforeEvent): void {
    const src = ev.damageSource.damagingEntity;
    if (!src || src.typeId !== "minecraft:player" || this.resolved || this.age < Chair.CLOSE) {
      ev.cancel = true;
      return;
    }
    const h = health(this.entity);
    if (h && ev.damage >= h.currentValue) {
      ev.cancel = true;
      system.run(() => {
        this.setState(SUMMON_STATE.electric_chair.break);
        sound(this.dim, "epf.mech.clang", this.P, 1.2);
        particle(this.dim, "epf:gears", UP(this.P, 1));
        this.free(true);
      });
    }
  }
}

class Generator extends Summon {
  coils = 3;
  private acc = 0;
  private charge = 0;
  private readonly perCoil: number;
  private charging = false;

  constructor(owner: Boss, at: V3, facing: V3) {
    super(owner, "epf:generator", at, 600, add(at, facing));
    this.setState(SUMMON_STATE.generator.assemble);
    this.perCoil = 25 * (1 + 0.5 * Math.max(0, owner.nearby.length - 1));
    this.setProp("epf:coils", 3);
  }

  protected update(): void {
    if (this.age === TIMING.generator_assemble && !this.charging) this.setState(SUMMON_STATE.generator.charge);
    if (this.charging && this.age % 8 === 0) {
      particle(this.dim, "epf:anim_glow", UP(this.loc, 1.9));
      if (this.coils > 0) arcBolt(this.dim, UP(this.loc, 1.2), UP(this.loc, 2.3), SPARK, { segs: 3, size: 0.1 });
    }
    if (this.charging && this.age % 40 === 0) sound(this.dim, "epf.edison.hum", this.loc, 1.2);
  }

  beginCharge(): void {
    this.charging = true;
    this.setState(SUMMON_STATE.generator.charge);
    this.raiseCharge();
  }

  raiseCharge(): void {
    this.charge = Math.min(3, this.charge + 1);
    this.setProp("epf:charge", this.charge);
    sound(this.dim, "epf.edison.charge", this.loc, 1.3);
  }

  discharge(): void {
    this.setState(SUMMON_STATE.generator.charge_discharge);
  }

  overload(): void {
    particle(this.dim, "epf:smoke", UP(this.loc, 1.5), { count: 16, radius: 1 });
    particle(this.dim, "epf:glass", UP(this.loc, 1.8));
    burst(this.dim, UP(this.loc, 1.8), SPARK, 20, 8);
    sound(this.dim, "epf.edison.glass", this.loc, 1.5);
  }

  protected disassemble(): number {
    this.setState(SUMMON_STATE.generator.disassemble);
    this.setProp("epf:charge", 0);
    return TIMING.generator_disassemble;
  }

  beforeHurt(ev: EntityHurtBeforeEvent): void {
    ev.cancel = true;
    const src = ev.damageSource.damagingEntity;
    if (!this.charging || this.coils <= 0 || !src || src.typeId !== "minecraft:player") return;
    this.acc += ev.damage;
    let broke = 0;
    while (this.acc >= this.perCoil && this.coils > 0) {
      this.acc -= this.perCoil;
      this.coils--;
      broke++;
    }
    const left = this.coils;
    system.run(() => {
      if (!this.valid) return;
      burst(this.dim, UP(this.loc, 1.2), SPARK, 6, 4);
      sound(this.dim, "epf.edison.zap", this.loc, 0.7, 1.4);
      if (broke > 0) {
        this.setProp("epf:coils", left);
        particle(this.dim, "epf:glass", UP(this.loc, 1.5));
        flash(this.dim, UP(this.loc, 1.5), SPARK, 1.8);
        sound(this.dim, "epf.edison.glass", this.loc, 1.2);
        for (const p of playersNear(this.dim, this.loc, 32)) hint(p, "epf.hint.coil", [String(left)]);
      }
    });
  }
}

export function registerEdison(): void {
  registerBoss("epf:edison", (e, fresh) => new Edison(e, fresh));
}
