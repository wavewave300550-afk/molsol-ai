import { Entity, EntityHurtAfterEvent, Player } from "@minecraft/server";
import { LINDWYRM as A, SUMMON_STATE, TIMING } from "../generated/anims.js";
import { Act } from "../framework/action.js";
import { Ability, Boss, BossConfig } from "../framework/boss.js";
import { Capture } from "../framework/capture.js";
import { arcBand, capsule, cylinder, damage, groundRing, hitArea, isFightingPlayer, playersNear, sector } from "../framework/combat.js";
import { registerBoss } from "../framework/director.js";
import {
  COLOR, flash, groundY, hint, onGround, particle, safeDest, shake, shockwave, sound, tgCircle, tgLine, tgSector, title,
} from "../framework/fx.js";
import { V3, add, angleDelta, clamp, dirOf, distXZ, easeOut, lerp, mul, normXZ, sub, yawOf } from "../framework/math.js";
import { Summon } from "../framework/summon.js";

const IVORY = { red: 1.0, green: 0.9, blue: 0.62 };

const CFG: BossConfig = {
  key: "lindwyrm",
  anims: A,
  speed: { walk: 0.12, run: 0.24, strafe: 0.12, back: 0.1 },
  band: [2.2, 5],
  aggro: 40,
  phase2: 0.6,
  phase3: 0.3,
  gcd: [[16, 28], [12, 22], [9, 17]],
  dodgeCd: [200, 160, 120],
  dodgeChance: [0.15, 0.25, 0.3],
  color: IVORY,
  titleKey: "epf.boss.lindwyrm.title",
  subtitleKey: "epf.boss.lindwyrm.subtitle",
  phaseKeys: ["epf.phase.lindwyrm.2", "epf.phase.lindwyrm.3"],
  defeatKey: "epf.defeat.lindwyrm",
  introSound: "epf.lindwyrm.intro",
  defeatSound: "epf.lindwyrm.defeat",
};

const UP = (p: V3, h: number): V3 => ({ x: p.x, y: p.y + h, z: p.z });
/** Reach of the serpentine tail, measured from his body. */
const TAIL_IN = 1.6;
const TAIL_OUT = 6.0;

export class Lindwyrm extends Boss {
  private readonly abilities: Ability[];
  private capture?: Capture;

  constructor(e: Entity, fresh: boolean) {
    super(e, CFG, fresh);
    this.abilities = [
      { id: "palm", cd: 36, range: [0, 3.2], weight: () => 5, start: () => this.palmStrike() },
      { id: "flick", cd: 70, range: [0, 6], weight: () => 1 + (this.playerBehind(5.5) ? 7 : 0), start: () => this.tailFlick() },
      { id: "rush", cd: 200, range: [4, 16], weight: (_b, d) => (d > 6 ? 5 : 2), start: () => this.coilingRush() },
      { id: "scythe", cd: 220, range: [0, 7], weight: () => 4, start: () => this.tailScythe() },
      {
        id: "constrict", cd: 420, range: [0, 7], weight: () => 3, start: () => this.constriction(),
        ready: () => !this.capture && !!this.target && this.target.typeId === "minecraft:player",
      },
      { id: "fang", cd: 160, range: [3, 9], weight: (_b, d) => (d > 4 ? 4.5 : 2), start: () => this.serpentFang() },
      {
        id: "guard_breaker", cd: 300, range: [0, 5.5],
        weight: () => 2 + (this.someoneGuarding(4.5) ? 4 : 0) + (this.playerBehind(5) ? 3 : 0), start: () => this.guardBreaker(),
      },
      { id: "sovereign", cd: 1300, phase: [3, 3], range: [0, 30], weight: () => 2.5, start: () => this.sovereignCoil(false) },
    ];
    if (!fresh && this.phase >= 3) this.cooldown("sovereign", 600);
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

  /** Bedrock players raise their shields by sneaking: that is "defensive positioning". */
  private someoneGuarding(r: number): boolean {
    return playersNear(this.dim, this.loc, r).some((p) => p.isSneaking);
  }

  private scales(at: V3, count = 6, radius = 0.6): void {
    particle(this.dim, "epf:scales", at, { count, radius });
  }

  // ================================================================== intro / phases / defeat

  introAct(): Act {
    const a = this.mk("intro").with({ invulnerable: true, track: false });
    a.at(10, () => {
      this.scales(UP(this.loc, 0.5), 10, 1.5);
      particle(this.dim, "epf:dust", onGround(this.dim, this.loc), { radius: 2.5 });
    });
    a.at("hiss", () => {
      title(playersNear(this.dim, this.loc, 40), CFG.titleKey, CFG.subtitleKey, 60);
      sound(this.dim, CFG.introSound, this.loc, 2);
    });
    return a;
  }

  phaseAct(phase: number): Act {
    const a = this.mk("phase_shift").with({ invulnerable: true });
    let c: V3 = this.loc;
    const s = a.ev("slam");
    a.at(s, () => {
      c = onGround(this.dim, this.loc, 0);
      shockwave(this.dim, c, 7, IVORY, 12);
      particle(this.dim, "epf:dust", c, { radius: 4 });
      sound(this.dim, "epf.lindwyrm.slam", c, 2);
      sound(this.dim, "epf.ui.phase", c, 2);
      shake(playersNear(this.dim, c, 16), 0.4, 0.5);
    });
    a.during(s, s + 12, (t) => {
      const r = 1 + (t - s) * 0.5;
      hitArea(this.entity, c, r + 1, groundRing(c, r - 0.7, r + 0.25, c.y), { dmg: 5, kb: 0.9, up: 0.4, from: c, once: a.hits });
    });
    if (phase >= 3) a.then(() => this.sovereignCoil(true));
    return a;
  }

  dodgeAct(dir: V3): Act {
    const left = angleDelta(this.yawDeg, yawOf(dir)) < 0;
    const a = this.mk(left ? "dodge_l" : "dodge_r").with({ track: false });
    a.at(1, () => {
      this.scales(UP(this.loc, 0.4), 6, 1);
      this.glide(add(this.loc, mul(dir, 3.5)), 8, { ease: easeOut });
      sound(this.dim, "epf.lindwyrm.scales", this.loc);
    });
    return a;
  }

  defeatAct(): Act {
    const a = this.mk("defeat");
    a.every(20, 60, 8, () => this.scales(UP(this.loc, 0.6), 4, 1.5));
    a.at("fade", () => {
      this.scales(UP(this.loc, 1.0), 26, 2);
      particle(this.dim, "epf:gold", UP(this.loc, 1.4), { count: 18, radius: 1.4 });
      sound(this.dim, CFG.defeatSound, this.loc, 2);
    });
    return a;
  }

  protected onDefeatStart(): void {
    this.capture?.release(false);
    this.capture = undefined;
  }

  flourish(): Act {
    return this.mk("taunt");
  }

  afterHurt(ev: EntityHurtAfterEvent): void {
    super.afterHurt(ev);
    this.capture?.allyHit(ev.damageSource.damagingEntity, ev.damage);
  }

  // ================================================================== basics

  private guardBreak(v: Entity): void {
    if (v.typeId !== "minecraft:player" || !(v as Player).isSneaking) return;
    try {
      v.addEffect("slowness", 60, { amplifier: 2 });
      v.addEffect("weakness", 60, { amplifier: 0 });
      v.applyKnockback({ x: this.forward().x * 1.6, z: this.forward().z * 1.6 }, 0.4);
      hint(v as Player, "epf.hint.guard");
    } catch {
      // ignore
    }
    sound(this.dim, "epf.mech.clang", v.location, 1, 0.8);
    flash(this.dim, UP(v.location, 1), IVORY, 1.2);
  }

  private palmStrike(): Act {
    const a = this.mk("palm_strike").commit(4);
    a.at(4, () => tgLine(this.dim, this.loc, this.ahead(3.2), COLOR.danger, 3, 1.2));
    a.at("hit", () => {
      for (const v of hitArea(this.entity, this.loc, 5, capsule(UP(this.loc, 1.4), UP(this.ahead(3.2), 1.2), 0.95), { dmg: 6, kb: 0.8, up: 0.3, once: a.hits })) {
        this.guardBreak(v);
      }
      flash(this.dim, UP(this.ahead(1.8), 1.4), IVORY, 0.9);
      sound(this.dim, "epf.lindwyrm.palm", this.loc);
    });
    return a;
  }

  private tailFlick(): Act {
    const a = this.mk("tail_flick").commit(3);
    a.at(3, () => tgSector(this.dim, onGround(this.dim, this.loc), this.yawDeg + 180, 55, 5.5, COLOR.danger, a.ev("hit") - 3));
    a.at("hit", () => {
      hitArea(this.entity, this.loc, 7, sector(this.loc, this.yawDeg + 180, 58, 5.6), { dmg: 6, kb: 1.0, up: 0.35, once: a.hits });
      particle(this.dim, "epf:sweep", UP(onGround(this.dim, this.loc), 0.15), { color: IVORY, radius: 5, life: 0.25, speed: this.yawDeg + 90 });
      this.scales(UP(add(this.loc, mul(this.forward(), -3)), 0.6));
      sound(this.dim, "epf.lindwyrm.whoosh", this.loc);
    });
    return a;
  }

  // ================================================================== 1. Coiling Rush

  private coilingRush(): Act {
    const coil = this.mk("rush_coil").commit(1);
    let from: V3 = this.loc;
    let to: V3 = this.loc;
    coil.at(1, () => {
      from = this.loc;
      const aim = this.predict(14, 0.55);
      const dir = normXZ(sub(aim, from), this.forward());
      const l = clamp(distXZ(from, aim) + 1.5, 4, 11);
      to = safeDest(this.dim, from, add(from, mul(dir, l)));
      tgLine(this.dim, from, to, COLOR.danger, coil.length + Math.ceil(distXZ(from, to) / 0.8), 2.6);
      tgCircle(this.dim, onGround(this.dim, add(to, mul(dir, 1.8)), 0), 2.8, COLOR.danger,
        coil.length + Math.ceil(distXZ(from, to) / 0.8) + A.rush_slam.ev.hit);
      sound(this.dim, "epf.lindwyrm.hiss", from, 1.2);
    });
    coil.then(() => {
      const ticks = Math.max(4, Math.ceil(distXZ(from, to) / 0.8));
      const charge = new Act("rush_charge", A.rush_charge, ticks).with({ track: false });
      let prev = from;
      charge.at(0, () => this.glide(to, ticks, { ease: (k) => k, face: add(to, sub(to, from)) }));
      charge.during(0, ticks, () => {
        const cur = this.loc;
        const back = add(cur, mul(normXZ(sub(from, to)), 2.6));
        hitArea(this.entity, cur, 5, capsule(UP(back, 0.6), UP(cur, 0.8), 1.25), { dmg: 6, kb: 1.0, up: 0.35, from: prev, once: charge.hits });
        if (charge.t % 2 === 0) this.scales(UP(back, 0.3), 3, 0.8);
        prev = cur;
      });
      charge.at(0, () => sound(this.dim, "epf.lindwyrm.scales", from, 1.4));
      charge.then(() => {
        const slam = this.mk("rush_slam").with({ track: false, damageTaken: 1.25 });
        slam.at("hit", () => {
          const c = onGround(this.dim, this.ahead(1.8), 0);
          hitArea(this.entity, c, 4, cylinder(c, 2.8, 1, 3), { dmg: 9, kb: 0.9, up: 0.6, from: c, once: slam.hits });
          shockwave(this.dim, c, 3.4, IVORY, 8);
          particle(this.dim, "epf:dust", c, { radius: 2.5 });
          this.scales(UP(c, 0.5), 10, 1.2);
          sound(this.dim, "epf.lindwyrm.slam", c, 1.6);
          shake(playersNear(this.dim, c, 10), 0.35, 0.35);
        });
        return slam;
      });
      return charge;
    });
    return coil;
  }

  // ================================================================== 2. Tail Scythe

  /** A sweep of the tail around his back between relative angles rel0 -> rel1 (0 = facing, +90 = his right). */
  private sweep(name: "scythe_r" | "scythe_l" | "scythe_spin", rel0: number, rel1: number): Act {
    const a = this.mk(name).with({ track: false });
    let c: V3 = this.loc;
    let y0 = 0;
    const t0 = a.ev("sweep");
    const t1 = a.ev("sweep_end");
    a.at(0, () => {
      c = onGround(this.dim, this.loc, 0);
      y0 = this.yawDeg;
      const mid = y0 + (rel0 + rel1) / 2;
      const half = Math.min(180, Math.abs(rel1 - rel0) / 2);
      tgSector(this.dim, c, mid, half, TAIL_OUT, COLOR.danger, t1);
      tgSector(this.dim, c, mid, half, TAIL_IN + 0.4, IVORY, t1);
      sound(this.dim, "epf.ui.warn", c, 0.9);
    });
    let prevA = 0;
    a.during(t0, t1, (t) => {
      const k = (t - t0) / Math.max(1, t1 - t0);
      const ang = y0 + lerp(rel0, rel1, k);
      if (t === t0) prevA = ang;
      hitArea(this.entity, c, TAIL_OUT + 1, arcBand(c, prevA, ang, TAIL_IN, TAIL_OUT, groundY(this.dim, c)),
        { dmg: 8, kb: 1.4, up: 0.4, from: c, once: a.hits });
      const tip = add(c, mul(dirOf(ang), TAIL_OUT - 0.5));
      this.scales(UP(tip, 0.4), 2, 0.4);
      if ((t - t0) % 2 === 0) particle(this.dim, "epf:dust", tip, { radius: 0.8 });
      prevA = ang;
    });
    a.at(t0, () => {
      particle(this.dim, "epf:sweep", UP(c, 0.15), { color: IVORY, radius: TAIL_OUT, life: (t1 - t0) / 20 + 0.1, speed: y0 + rel0 });
      sound(this.dim, "epf.lindwyrm.whoosh", c, 1.4);
    });
    return a;
  }

  private tailScythe(): Act {
    const first = Math.random() < 0.5 ? "r" : "l";
    const mk = (side: string) => (side === "r" ? this.sweep("scythe_r", 70, 290) : this.sweep("scythe_l", -70, -290));
    const s1 = mk(first);
    if (this.phase >= 2) {
      s1.then(() => {
        const s2 = mk(first === "r" ? "l" : "r");
        if (this.phase >= 3) s2.then(() => this.sweep("scythe_spin", 180, 540).with({ damageTaken: 1.2 }));
        return s2;
      });
    }
    return s1;
  }

  // ================================================================== 3. Constriction

  private constriction(): Act {
    const lunge = this.mk("constrict_lunge").commit(2);
    let P: V3 = this.loc;
    let victim: Player | undefined;
    lunge.at(0, () => {
      const tg = this.target;
      P = onGround(this.dim, tg && tg.isValid ? tg.location : this.ahead(3), 0);
      tgCircle(this.dim, P, 1.7, IVORY, lunge.ev("close"));
      particle(this.dim, "epf:sweep", UP(P, 0.12), { color: IVORY, radius: 2.2, life: lunge.ev("close") / 20, speed: this.yawDeg });
      if (tg && tg.typeId === "minecraft:player") victim = tg as Player;
    });
    lunge.at(6, () => {
      const dir = normXZ(sub(P, this.loc), this.forward());
      const stop = add(P, mul(dir, -1.6));
      if (distXZ(this.loc, stop) > 0.3) this.glide(stop, lunge.ev("close") - 6, { ease: easeOut, face: P });
    });
    let caught = false;
    lunge.at("close", () => {
      const inside = playersNear(this.dim, P, 3).filter((p) => distXZ(p.location, P) <= 1.7 && p.location.y - P.y < 2);
      const pick = inside.find((p) => p.id === victim?.id) ?? inside[0];
      if (!pick || !isFightingPlayer(pick)) {
        this.scales(UP(P, 0.5), 8, 1);
        sound(this.dim, "epf.lindwyrm.scales", P);
        return;
      }
      caught = true;
      const hold = () => onGround(this.dim, add(this.loc, mul(this.forward(), 1.6)), 0.05);
      this.capture = new Capture(pick, {
        mashNeeded: 8, allyDamage: 30, maxTicks: 70, hintKey: "epf.hint.constrict", freeKey: "epf.hint.constrict_free",
        pin: hold, onPress: (n) => {
          this.scales(UP(hold(), 1), 2, 0.4);
          sound(this.dim, "epf.mech.click", hold(), 0.5, 1 + n * 0.05);
        },
      });
      flash(this.dim, UP(P, 1), IVORY, 1.4);
      sound(this.dim, "epf.lindwyrm.squeeze", P, 1.4);
    });
    lunge.then(() => {
      if (!caught || !this.capture) return this.mk("constrict_release").with({ damageTaken: 1.25 });
      const cap = this.capture;
      const hold = new Act("constrict_hold", A.constrict_hold, 72).with({ damageTaken: 1.25, track: false });
      hold.during(0, 71, (t) => {
        if (!cap.step()) {
          hold.t = hold.length;
          return;
        }
        if (t % 12 === 11) {
          damage(this.entity, cap.victim, { dmg: 2.5, kb: 0, up: 0 });
          this.scales(UP(cap.victim.location, 1), 4, 0.6);
          sound(this.dim, "epf.lindwyrm.squeeze", cap.victim.location, 0.9);
        }
      });
      hold.cleanup(() => {
        cap.release(false);
        if (this.capture === cap) this.capture = undefined;
        try {
          if (cap.victim.isValid) cap.victim.applyKnockback({ x: this.forward().x * 0.6, z: this.forward().z * 0.6 }, 0.45);
        } catch {
          // ignore
        }
      });
      hold.then(() => this.mk("constrict_release").with({ damageTaken: 1.2 }));
      return hold;
    });
    return lunge;
  }

  // ================================================================== 4. Serpent Fang

  private serpentFang(): Act {
    const l = this.mk("fang_lunge").commit(1);
    let from: V3 = this.loc;
    let to: V3 = this.loc;
    l.at(1, () => {
      from = this.loc;
      const aim = this.predict(8, 0.6);
      const dir = normXZ(sub(aim, from), this.forward());
      const len = clamp(distXZ(from, aim) - 1.2, 2, 7);
      to = safeDest(this.dim, from, add(from, mul(dir, len)));
      tgLine(this.dim, from, to, COLOR.danger, l.ev("dash") + 3, 1.6);
      sound(this.dim, "epf.lindwyrm.hiss", from, 0.9, 1.3);
    });
    l.at("dash", () => {
      this.glide(to, 3, { ease: easeOut, face: add(to, sub(to, from)) });
      this.scales(UP(from, 0.4), 5, 0.8);
    });
    l.during(l.ev("dash") + 1, l.ev("dash") + 3, () => {
      hitArea(this.entity, this.loc, 4, capsule(UP(from, 1), UP(this.loc, 1), 1.0), { dmg: 5, kb: 0.5, up: 0.2, once: l.hits });
    });
    l.then(() => {
      const c = this.mk("fang_combo").with({ track: true });
      const claw = (key: string, rot: number) => {
        hitArea(this.entity, this.loc, 4, sector(this.loc, this.yawDeg, 62, 2.9), { dmg: 3.5, kb: 0.3, once: c.hits, key });
        particle(this.dim, "epf:slash", UP(this.ahead(1.5), 1.2), { color: IVORY, radius: 1.4, life: 0.18, speed: this.yawDeg + rot });
      };
      c.at("hit1", () => claw("c1", 35));
      c.at("hit2", () => claw("c2", -35));
      c.at("hit3", () => {
        for (const v of hitArea(this.entity, this.loc, 4, capsule(UP(this.loc, 1.5), UP(this.ahead(2.5), 1.3), 0.85), { dmg: 7, kb: 0.6, up: 0.25, once: c.hits, key: "bite" })) {
          try {
            v.addEffect("poison", 60, { amplifier: 0 });
          } catch {
            // ignore
          }
        }
        flash(this.dim, UP(this.ahead(1.6), 1.6), IVORY, 0.8);
      });
      c.at(c.ev("hit3") + 1, () => (c.damageTaken = 1.2));
      return c;
    });
    return l;
  }

  // ================================================================== 5. Royal Guard Breaker

  private guardBreaker(): Act {
    const palms = this.mk("guard_palms").commit(4);
    palms.at(4, () => tgLine(this.dim, this.loc, this.ahead(3.4), COLOR.danger, palms.ev("hit2") - 4, 1.4));
    const palm = (key: string, dmg: number) => {
      for (const v of hitArea(this.entity, this.loc, 5, capsule(UP(this.loc, 1.4), UP(this.ahead(3.4), 1.2), 1.0), { dmg, kb: 1.0, up: 0.3, once: palms.hits, key })) {
        this.guardBreak(v);
      }
      flash(this.dim, UP(this.ahead(1.9), 1.4), IVORY, 1.0);
      sound(this.dim, "epf.lindwyrm.palm", this.loc, 1.3);
    };
    palms.at("hit1", () => palm("p1", 6));
    palms.at("hit2", () => palm("p2", 7));
    palms.then(() => {
      const slam = this.mk("guard_slam").with({ track: false });
      let c: V3 = this.loc;
      slam.at(0, () => {
        c = onGround(this.dim, this.loc, 0);
        tgCircle(this.dim, c, 3.4, COLOR.danger, slam.ev("hit"));
      });
      slam.at("hit", () => {
        hitArea(this.entity, c, 5, cylinder(c, 3.4, 1, 3), { dmg: 8, kb: 1.2, up: 0.5, from: c, once: slam.hits });
        shockwave(this.dim, c, 4, IVORY, 8);
        particle(this.dim, "epf:dust", c, { radius: 3 });
        sound(this.dim, "epf.lindwyrm.slam", c, 1.6);
        shake(playersNear(this.dim, c, 10), 0.3, 0.3);
      });
      slam.then(() => {
        const tail = this.mk("guard_tail").with({ track: false, damageTaken: 1.25 });
        tail.at(0, () => tgSector(this.dim, onGround(this.dim, this.loc), this.yawDeg + 180, 50, 6, COLOR.danger, tail.ev("hit")));
        tail.at("hit", () => {
          const back = this.yawDeg + 180;
          hitArea(this.entity, this.loc, 7, sector(this.loc, back, 52, 6.2), { dmg: 9, kb: 1.3, up: 0.6, once: tail.hits });
          const p = onGround(this.dim, add(this.loc, mul(dirOf(back), 4)), 0);
          shockwave(this.dim, p, 3, IVORY, 8);
          particle(this.dim, "epf:dust", p, { radius: 2.5 });
          this.scales(UP(p, 0.5), 8, 1);
          sound(this.dim, "epf.lindwyrm.slam", p, 1.6);
        });
        return tail;
      });
      return slam;
    });
    return palms;
  }

  // ================================================================== 6. Ultimate: Sovereign Coil

  private sovereignCoil(fromPhase: boolean): Act {
    let C: V3 = this.loc;
    let coil: SovereignCoil | undefined;
    const rise = this.mk("ult_rise").with({ invulnerable: true, track: true });
    rise.at(0, () => {
      C = onGround(this.dim, this.loc, 0);
      const ps = playersNear(this.dim, C, 40);
      if (!fromPhase) title(ps, CFG.phaseKeys[1], "epf.phase.label.3", 40);
      for (const p of ps) hint(p, "epf.hint.sovereign");
      sound(this.dim, "epf.lindwyrm.hiss", C, 2);
    });
    rise.at("coil", () => {
      coil = new SovereignCoil(this, C).bind(["ult_rise", "ult_command", "scythe_r", "scythe_l", "ult_crush", "ult_crush_b", "ult_final"]);
      shake(playersNear(this.dim, C, 20), 0.35, 1.0);
    });
    const command = (ticks: number, tighten: boolean): Act => {
      const a = new Act("ult_command", A.ult_command, ticks).with({ track: true });
      if (tighten) a.at(0, () => coil?.tighten());
      return a;
    };
    const crush = (name: "ult_crush" | "ult_crush_b"): Act => {
      const a = this.mk(name).with({ track: true });
      let P: V3 = this.loc;
      a.at(0, () => {
        P = onGround(this.dim, this.predict(10, 0.5), 0);
        if (coil) {
          const d = distXZ(P, C);
          const max = coil.radius() - 1.5;
          if (d > max) P = onGround(this.dim, add(C, mul(normXZ(sub(P, C)), max)), 0);
        }
        tgCircle(this.dim, P, 2.6, COLOR.danger, a.ev("hit"));
      });
      a.at(4, () => this.glide(add(P, mul(normXZ(sub(this.loc, P)), 2.2)), 5, { ease: easeOut, face: P }));
      a.at("hit", () => {
        hitArea(this.entity, P, 4, cylinder(P, 2.6, 1, 3), { dmg: 9, kb: 1.0, up: 0.6, from: P, once: a.hits });
        shockwave(this.dim, P, 3.2, IVORY, 8);
        particle(this.dim, "epf:dust", P, { radius: 2.4 });
        this.scales(UP(P, 0.5), 8, 1);
        sound(this.dim, "epf.lindwyrm.slam", P, 1.6);
        shake(playersNear(this.dim, P, 10), 0.3, 0.3);
      });
      return a;
    };
    const final = this.mk("ult_final").with({ track: false });
    const sq = final.ev("squeeze");
    final.at(sq, () => {
      coil?.collapse();
      sound(this.dim, "epf.lindwyrm.squeeze", C, 2);
      for (const p of playersNear(this.dim, C, 12)) hint(p, "epf.hint.sovereign_final");
    });
    final.during(sq, sq + TIMING.coil_collapse, (t) => {
      const r0 = coil ? coil.radius() : 4;
      const k = (t - sq) / TIMING.coil_collapse;
      const r = lerp(r0, 0.5, k);
      for (const v of hitArea(this.entity, C, r + 1.5, groundRing(C, r - 0.5, r + 0.6, C.y), { dmg: 10, kb: 0.4, up: 0.3, from: C, once: final.hits })) {
        try {
          v.addEffect("slowness", 60, { amplifier: 2 });
        } catch {
          // ignore
        }
      }
    });
    final.at(sq + TIMING.coil_collapse + 2, () => {
      coil?.dismiss();
      final.damageTaken = 1.5;
    });
    rise.then(() => {
      const c1 = command(20, false);
      c1.then(() => {
        const s1 = this.sweep("scythe_r", 70, 290);
        s1.then(() => {
          const s2 = this.sweep("scythe_l", -70, -290);
          s2.then(() => {
            const c2 = command(16, true);
            c2.then(() => {
              const k1 = crush("ult_crush");
              k1.then(() => {
                const k2 = crush("ult_crush_b");
                k2.then(() => {
                  const k3 = crush("ult_crush");
                  k3.then(() => final);
                  return k3;
                });
                return k2;
              });
              return k1;
            });
            return c2;
          });
          return s2;
        });
        return s1;
      });
      return c1;
    });
    return rise;
  }
}

/** The ring of serpentine coils that encircles the arena during Sovereign Coil. */
class SovereignCoil extends Summon {
  static readonly R = 7.5;
  private readonly C: V3;
  private tightenAt = -1;
  private collapsing = false;
  private readonly hits = new Map<string, number>();

  constructor(owner: Boss, C: V3) {
    super(owner, "epf:sovereign_coil", C, 900);
    this.C = C;
    this.setState(SUMMON_STATE.sovereign_coil.rise);
  }

  radius(): number {
    if (this.tightenAt < 0) return SovereignCoil.R;
    const k = clamp((this.age - this.tightenAt) / TIMING.coil_tighten, 0, 1);
    return SovereignCoil.R * (1 - 0.45 * k);
  }

  tighten(): void {
    this.tightenAt = this.age;
    this.setState(SUMMON_STATE.sovereign_coil.tighten);
    sound(this.dim, "epf.lindwyrm.scales", this.C, 1.6);
  }

  collapse(): void {
    this.collapsing = true;
    this.setState(SUMMON_STATE.sovereign_coil.collapse);
  }

  protected update(): void {
    if (this.age === TIMING.coil_rise && this.tightenAt < 0) this.setState(SUMMON_STATE.sovereign_coil.hold);
    if (this.collapsing || this.age < TIMING.coil_rise) return;
    // the coil wall: touching it hurts and shoves players back inside the ring
    const r = this.radius();
    for (const p of playersNear(this.dim, this.C, r + 3)) {
      const d = distXZ(p.location, this.C);
      if (d < r - 0.9 || d > r + 0.9) continue;
      const last = this.hits.get(p.id) ?? -99;
      if (this.age - last < 10) continue;
      this.hits.set(p.id, this.age);
      damage(this.owner.entity, p, { dmg: 3, kb: 0, up: 0 });
      const inward = normXZ(sub(this.C, p.location));
      try {
        p.applyKnockback({ x: inward.x * 0.9, z: inward.z * 0.9 }, 0.3);
      } catch {
        // ignore
      }
      particle(this.dim, "epf:scales", UP(p.location, 0.8), { count: 4, radius: 0.4 });
    }
    if (this.age % 10 === 0) {
      const a = this.age * 13;
      particle(this.dim, "epf:dust", add(this.C, mul(dirOf(a), r)), { radius: 0.8 });
    }
  }

  protected disassemble(): number {
    this.setState(SUMMON_STATE.sovereign_coil.sink);
    return TIMING.coil_sink;
  }
}

export function registerLindwyrm(): void {
  registerBoss("epf:lindwyrm", (e, fresh) => new Lindwyrm(e, fresh));
}
