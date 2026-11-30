import {
  Dimension,
  Entity,
  EntityHurtAfterEvent,
  EntityHurtBeforeEvent,
  Player,
  RGB,
  system,
} from "@minecraft/server";
import { AnimInfo, HIDDEN_ANIM, MOVE } from "../generated/anims.js";
import { Act } from "./action.js";
import { damage, health, isAlive, isFightingPlayer, playersNear } from "./combat.js";
import { blockedAt, groundBelow, groundY, safeDest, title } from "./fx.js";
import {
  V3,
  add,
  angleDelta,
  chance,
  clamp,
  dirOf,
  dist,
  distXZ,
  easeOut,
  lerpV,
  mul,
  norm,
  normXZ,
  perp,
  pitchOf,
  rand,
  randInt,
  sub,
  yawOf,
} from "./math.js";
import type { Summon } from "./summon.js";

export interface BossConfig {
  key: string;
  anims: Record<string, AnimInfo>;
  speed: { walk: number; run: number; strafe: number; back: number };
  /** Preferred distance band to the target while not attacking. */
  band: [number, number];
  aggro: number;
  phase2: number;
  phase3: number;
  /** Global cooldown range (ticks) between actions, per phase 1..3. */
  gcd: [number, number][];
  /** Dodge cooldown (ticks) per phase 1..3. */
  dodgeCd: number[];
  /** Probability to dodge an incoming projectile, per phase. */
  dodgeChance: number[];
  color: RGB;
  titleKey: string;
  subtitleKey: string;
  phaseKeys: [string, string];
  defeatKey: string;
  introSound: string;
  defeatSound: string;
  /** Flying bosses hover this many blocks above the ground while moving freely. */
  hover?: number;
}

/** A lingering damaging area (burning pillar, scorched ground...). */
export interface Hazard {
  at: V3;
  r: number;
  ticks: number;
  dmg: number;
  every: number;
  fire?: number;
  fx?: (t: number) => void;
  t?: number;
  hits?: Map<string, number>;
}

export interface Ability {
  id: string;
  cd: number;
  phase?: [number, number];
  range: [number, number];
  weight: (b: Boss, d: number) => number;
  start: (b: Boss) => Act;
  /** Whether the ability may be chosen while another summon of the same kind lives. */
  ready?: (b: Boss) => boolean;
}

type BossState = "intro" | "fight" | "defeat" | "dead";

interface Glide {
  from: V3;
  to: V3;
  t: number;
  ticks: number;
  arc: number;
  ease: (k: number) => number;
  face?: V3;
}

/**
 * Reusable boss brain. Subclasses provide the ability kit and the special sequences
 * (intro, phase shifts, dodge, defeat); the base handles targeting, adaptive positioning,
 * action timelines, cooldowns, phases, invulnerability windows, summons and cleanup.
 */
export abstract class Boss {
  readonly entity: Entity;
  readonly dim: Dimension;
  readonly id: string;
  readonly cfg: BossConfig;
  phase = 1;
  state: BossState = "fight";
  act?: Act;
  target?: Entity;
  nearby: Player[] = [];
  home: V3;
  now = 0;
  readonly summons = new Set<Summon>();
  gone = false;
  allowDeath = false;
  invulnUntil = 0;

  private cds = new Map<string, number>();
  private gcdUntil = 0;
  private lastAbility = "";
  private pendingPhase = 0;
  private moveMode = -1;
  private animCache = -1;
  private strafeDir = 1;
  private strafeUntil = 0;
  private dodgeReady = 0;
  private pressure: number[] = [];
  private lastPos: V3;
  private stuckTicks = 0;
  private noTarget = 0;
  private glideState?: Glide;
  private hold?: V3;
  /** Automatic hold placed by start() for flyers: follows hover altitude instead of pinning height. */
  private softHold = false;
  private yaw = 0;
  private tPrev?: V3;
  private tVel: V3 = { x: 0, y: 0, z: 0 };
  lastAttacker?: Entity;

  constructor(entity: Entity, cfg: BossConfig, fresh: boolean) {
    this.entity = entity;
    this.dim = entity.dimension;
    this.id = entity.id;
    this.cfg = cfg;
    this.home = entity.location;
    this.lastPos = entity.location;
    this.yaw = entity.getRotation().y;
    const p = entity.getProperty("epf:phase");
    this.phase = typeof p === "number" ? p : 1;
    if (fresh) {
      this.state = "intro";
      this.home = entity.location;
      entity.setDynamicProperty("epf:home", this.home);
      this.start(this.introAct());
    } else {
      const h = entity.getDynamicProperty("epf:home");
      if (h && typeof h === "object") this.home = h as V3;
      this.setAnim(0);
      this.setMove(MOVE.idle);
    }
  }

  // ------------------------------------------------------------------ to implement
  abstract kit(): Ability[];
  abstract introAct(): Act;
  abstract phaseAct(phase: number): Act;
  abstract dodgeAct(dir: V3): Act;
  abstract defeatAct(): Act;
  /** Optional idle flourish when the target keeps away. */
  flourish(): Act | undefined {
    return undefined;
  }

  // ------------------------------------------------------------------ basic accessors
  get loc(): V3 {
    return this.entity.location;
  }

  get valid(): boolean {
    return !this.gone && this.entity.isValid;
  }

  hpFraction(): number {
    const h = health(this.entity);
    return h ? h.currentValue / Math.max(1, h.effectiveMax) : 1;
  }

  ground(p: V3 = this.loc): number {
    return groundY(this.dim, p);
  }

  distTo(e: Entity | undefined): number {
    return e && e.isValid ? distXZ(this.loc, e.location) : 999;
  }

  dirTo(p: V3): V3 {
    return normXZ(sub(p, this.loc), dirOf(this.yaw));
  }

  forward(): V3 {
    return dirOf(this.yaw);
  }

  get yawDeg(): number {
    return this.yaw;
  }

  /** Short forward lunge during an attack (velocity for one tick). */
  nudge(speed: number, dir: V3 = this.forward()): void {
    this.setVel(dir.x * speed, dir.z * speed);
  }

  ready(id: string): boolean {
    return (this.cds.get(id) ?? 0) <= this.now;
  }

  cooldown(id: string, ticks: number): void {
    this.cds.set(id, this.now + ticks);
  }

  setAnim(id: number): void {
    if (id === this.animCache || !this.valid) return;
    this.animCache = id;
    this.entity.setProperty("epf:anim", id);
  }

  setMove(m: number): void {
    if (m === this.moveMode || !this.valid) return;
    this.moveMode = m;
    this.entity.setProperty("epf:move", m);
  }

  setPhaseProp(n: number): void {
    this.phase = n;
    if (this.valid) this.entity.setProperty("epf:phase", n);
  }

  // ------------------------------------------------------------------ facing / movement

  face(p: V3, maxTurn = 30): void {
    const d = sub(p, this.loc);
    if (Math.abs(d.x) + Math.abs(d.z) < 1e-3) return;
    const want = yawOf(d);
    const delta = clamp(angleDelta(this.yaw, want), -maxTurn, maxTurn);
    this.yaw += delta;
    const eye = add(this.loc, { x: 0, y: 1.7, z: 0 });
    const pitch = clamp(pitchOf(sub(p, eye)), -40, 40);
    try {
      this.entity.setRotation({ x: pitch, y: this.yaw });
    } catch {
      // entity unloading
    }
  }

  faceYaw(yaw: number): void {
    this.yaw = yaw;
    try {
      this.entity.setRotation({ x: 0, y: yaw });
    } catch {
      // ignore
    }
  }

  /** Velocity-driven locomotion (physics keeps collisions and gravity). */
  setVel(vx: number, vz: number): void {
    try {
      const v = this.entity.getVelocity();
      this.entity.applyImpulse({ x: vx - v.x, y: 0, z: vz - v.z });
    } catch {
      // ignore
    }
  }

  stop(): void {
    if (this.cfg.hover !== undefined) {
      if (!this.glideState && !this.hold) this.flyStep(this.loc, 0);
      this.setMove(MOVE.idle);
      return;
    }
    this.setVel(0, 0);
    this.setMove(MOVE.idle);
  }

  /** Cruising altitude above the ground under p; holds the current height when no ground is found (void, unloaded). */
  private hoverY(p: V3): number {
    const g = groundBelow(this.dim, p, 1.5, 48);
    return g === undefined ? p.y : g + (this.cfg.hover ?? 0);
  }

  /** Flight step for hovering bosses: horizontal move clamped at walls, altitude eased toward ground + hover. */
  private flyStep(dest: V3, speed: number, lookAt?: V3): void {
    const d = sub(dest, this.loc);
    const l = Math.hypot(d.x, d.z);
    const step = l > 1e-3 ? Math.min(speed, l) : 0;
    const raw = step > 0 ? { x: this.loc.x + (d.x / l) * step, y: this.loc.y, z: this.loc.z + (d.z / l) * step } : this.loc;
    const block = step > 0 ? blockedAt(this.dim, this.loc, raw, [0.4, 1.8]) : undefined;
    const nx = block !== undefined ? this.loc : raw;
    const want = this.hoverY({ x: nx.x, y: this.loc.y, z: nx.z });
    const y = this.loc.y + clamp(want - this.loc.y, -0.25, 0.3);
    if (lookAt) this.face(lookAt, 22);
    this.tp({ x: nx.x, y, z: nx.z });
  }

  private autoJump(dir: V3): void {
    const moved = distXZ(this.loc, this.lastPos);
    this.lastPos = this.loc;
    if (moved < 0.03) this.stuckTicks++;
    else this.stuckTicks = 0;
    if (this.stuckTicks >= 3 && this.entity.isOnGround) {
      const ahead = add(this.loc, mul(dir, 0.9));
      const step = groundY(this.dim, ahead, 1.6, 2.5);
      if (step - this.loc.y > 0.4 && step - this.loc.y <= 1.3) {
        try {
          this.entity.applyImpulse({ x: dir.x * 0.15, y: 0.5, z: dir.z * 0.15 });
        } catch {
          // ignore
        }
        this.stuckTicks = 0;
      }
    }
  }

  /** Move toward `dest` at `speed` blocks/tick; picks the locomotion animation from the direction. */
  moveToward(dest: V3, speed: number, lookAt?: V3): void {
    const d = sub(dest, this.loc);
    const l = Math.hypot(d.x, d.z);
    if (l < 0.3) {
      this.stop();
      return;
    }
    const dir = { x: d.x / l, y: 0, z: d.z / l };
    const sp = Math.min(speed, l);
    if (this.cfg.hover !== undefined) {
      this.flyStep(dest, sp, lookAt ?? dest);
      const relF = angleDelta(this.yaw, yawOf(dir));
      let modeF: number = speed >= this.cfg.speed.run * 0.9 ? MOVE.run : MOVE.walk;
      if (Math.abs(relF) > 125) modeF = MOVE.back;
      else if (relF > 55) modeF = MOVE.strafe_r;
      else if (relF < -55) modeF = MOVE.strafe_l;
      this.setMove(modeF);
      return;
    }
    this.setVel(dir.x * sp, dir.z * sp);
    if (lookAt) this.face(lookAt, 22);
    else this.face(dest, 22);
    const rel = angleDelta(this.yaw, yawOf(dir));
    let mode: number = speed >= this.cfg.speed.run * 0.9 ? MOVE.run : MOVE.walk;
    if (Math.abs(rel) > 125) mode = MOVE.back;
    else if (rel > 55) mode = MOVE.strafe_r;
    else if (rel < -55) mode = MOVE.strafe_l;
    this.setMove(mode);
    this.autoJump(dir);
  }

  /** Scripted glide (dash, dodge, leap, flight): teleports along a curve each tick. */
  glide(to: V3, ticks: number, opts: { arc?: number; ease?: (k: number) => number; face?: V3; ground?: boolean } = {}): V3 {
    let dest = to;
    if (opts.ground !== false && (opts.arc ?? 0) <= 0.01) dest = safeDest(this.dim, this.loc, to);
    this.glideState = { from: this.loc, to: dest, t: 0, ticks: Math.max(1, ticks), arc: opts.arc ?? 0,
      ease: opts.ease ?? easeOut, face: opts.face };
    this.hold = undefined;
    return dest;
  }

  /** Keeps the boss pinned in the air (flight, sitting on the generator). */
  holdAt(p: V3 | undefined): void {
    this.hold = p;
    this.softHold = false;
    this.glideState = undefined;
  }

  gliding(): boolean {
    return this.glideState !== undefined;
  }

  private stepGlide(): void {
    const g = this.glideState;
    if (!g) {
      if (this.hold && this.softHold && this.cfg.hover !== undefined) {
        const want = this.hoverY(this.hold);
        this.hold = { x: this.hold.x, y: this.hold.y + clamp(want - this.hold.y, -0.25, 0.3), z: this.hold.z };
      }
      if (this.hold) this.tp(this.hold);
      return;
    }
    g.t++;
    const k = g.ease(g.t / g.ticks);
    const p = lerpV(g.from, g.to, k);
    p.y += g.arc * Math.sin(Math.PI * Math.min(1, g.t / g.ticks));
    this.tp(p, g.face);
    if (g.t >= g.ticks) {
      this.glideState = undefined;
      try {
        this.entity.clearVelocity();
      } catch {
        // ignore
      }
    }
  }

  private tp(p: V3, faceAt?: V3): void {
    try {
      this.entity.clearVelocity();
      if (faceAt) {
        const want = yawOf(sub(faceAt, p));
        this.yaw = want;
      }
      this.entity.teleport(p, { rotation: { x: 0, y: this.yaw }, keepVelocity: false });
    } catch {
      this.glideState = undefined;
    }
  }

  // ------------------------------------------------------------------ actions

  start(a: Act): void {
    if (this.act) {
      const old = this.act;
      this.act = undefined;
      old.finish();
    }
    this.act = a;
    this.setMove(MOVE.idle);
    this.setAnim(a.anim ? a.anim.id : 0);
    if (this.cfg.hover !== undefined) {
      if (!this.glideState) {
        this.hold = this.loc;                         // flyers stay airborne unless the act moves them
        this.softHold = true;
      }
    } else {
      this.setVel(0, 0);
    }
    this.runAct();
  }

  cancelAct(): void {
    const a = this.act;
    if (!a) return;
    this.act = undefined;
    this.glideState = undefined;
    this.hold = undefined;
    a.finish();
    this.setAnim(0);
  }

  private runAct(): void {
    const a = this.act;
    if (!a) return;
    if (a.track && a.t <= a.trackUntil && this.target && this.target.isValid && !this.glideState) {
      this.face(this.target.location, 40);
    }
    let done = false;
    try {
      done = a.step();
    } catch (e) {
      console.warn(`[EPOCHFORGED] ${this.cfg.key}/${a.name} step failed: ${e}`);
      done = true;
    }
    if (this.act !== a) return;            // the step started something else (defeat, chain)
    if (done) {
      let nxt: Act | undefined;
      try {
        nxt = this.state !== "dead" ? a.next() : undefined;
      } catch (e) {
        console.warn(`[EPOCHFORGED] ${this.cfg.key}/${a.name} chain failed: ${e}`);
      }
      a.finish();
      this.act = undefined;
      if (this.cfg.hover !== undefined && !nxt) {
        this.hold = undefined;
        this.glideState = undefined;
      }
      if (this.state === "intro") this.state = "fight";
      if (nxt) {
        this.start(nxt);
      } else if (this.state === "fight") {
        this.setAnim(0);
        const [lo, hi] = this.cfg.gcd[this.phase - 1];
        this.gcdUntil = this.now + randInt(lo, hi);
      }
    }
  }

  // ------------------------------------------------------------------ main loop

  tick(now: number): void {
    this.now = now;
    if (!this.entity.isValid) {
      this.destroy();
      return;
    }
    if (this.state === "dead") return;
    if (now % 10 === 0 || (this.target && !isAlive(this.target))) this.refreshTargets();
    this.trackTargetMotion();
    this.stepGlide();
    if (this.state === "fight") this.checkPhase();
    if (this.act) {
      this.runAct();
    } else if (this.state === "fight") {
      if (this.pendingPhase) {
        const p = this.pendingPhase;
        this.pendingPhase = 0;
        this.beginPhase(p);
      } else if (this.target) {
        this.noTarget = 0;
        this.think();
      } else {
        this.idle();
      }
    }
    for (const s of [...this.summons]) s.tick();
    this.stepHazards();
    this.stepTasks();
  }

  refreshTargets(): void {
    this.nearby = playersNear(this.dim, this.loc, this.cfg.aggro);
    const cur = this.target;
    const curOk = cur && cur.isValid && cur.typeId === "minecraft:player" && isFightingPlayer(cur as Player) &&
      this.distTo(cur) <= this.cfg.aggro + 8;
    let best: Player | undefined;
    let bestD = 1e9;
    for (const p of this.nearby) {
      const d = this.distTo(p);
      if (d < bestD) {
        best = p;
        bestD = d;
      }
    }
    const atk = this.lastAttacker;
    if (atk && atk.isValid && atk.typeId === "minecraft:player" && isFightingPlayer(atk as Player) &&
      this.distTo(atk) < this.cfg.aggro && (!curOk || chance(0.35))) {
      this.target = atk;
      this.lastAttacker = undefined;
      return;
    }
    if (curOk && (!best || this.distTo(cur) < bestD + 8)) return;
    this.target = best;
  }

  /** Damage multiplier for multiplayer fights (more players -> each hit counts a bit less). */
  mpScale(): number {
    return 1 / (1 + 0.3 * Math.max(0, this.nearby.length - 1));
  }

  private checkPhase(): void {
    const f = this.hpFraction();
    let want = 0;
    if (this.phase < 3 && f <= this.cfg.phase3) want = 3;
    else if (this.phase < 2 && f <= this.cfg.phase2) want = 2;
    if (want && want > this.pendingPhase) {
      this.pendingPhase = want;
      if (this.act && this.act.interruptible) this.cancelAct();
    }
  }

  private beginPhase(p: number): void {
    // skipping straight to phase 3 still plays the phase-2 beat first for readability
    const target = p;
    this.setPhaseProp(target);
    const players = playersNear(this.dim, this.loc, 48);
    title(players, this.cfg.phaseKeys[target - 2], target === 2 ? "epf.phase.label.2" : "epf.phase.label.3", 45);
    this.start(this.phaseAct(target).with({ invulnerable: true }));
  }

  private idle(): void {
    this.noTarget++;
    this.stop();
    if (this.noTarget === 200) {
      for (const s of [...this.summons]) s.dismiss();
    }
    if (this.noTarget > 600 && this.noTarget % 20 === 0) {
      // leashed reset: slowly recover when nobody is fighting
      const h = health(this.entity);
      if (h && h.currentValue < h.effectiveMax) h.setCurrentValue(Math.min(h.effectiveMax, h.currentValue + h.effectiveMax * 0.02));
      if (distXZ(this.loc, this.home) > 6) this.moveToward(this.home, this.cfg.speed.walk);
    }
  }

  // ------------------------------------------------------------------ decision making

  private think(): void {
    const tgt = this.target;
    if (!tgt) return;
    const d = this.distTo(tgt);
    this.face(tgt.location, 26);

    if (this.now % 3 === 0 && this.projectileThreat()) return;

    if (this.now >= this.gcdUntil) {
      const ab = this.chooseAbility(d);
      if (ab) {
        this.lastAbility = ab.id;
        this.cooldown(ab.id, ab.cd);
        this.start(ab.start(this));
        return;
      }
      if (d > this.cfg.band[1] + 6 && this.ready("flourish") && chance(0.02)) {
        const f = this.flourish();
        if (f) {
          this.cooldown("flourish", 400);
          this.start(f);
          return;
        }
      }
    }
    this.position(tgt, d);
  }

  private chooseAbility(d: number): Ability | undefined {
    const options: { a: Ability; w: number }[] = [];
    let total = 0;
    for (const a of this.kit()) {
      if (!this.ready(a.id)) continue;
      const [p0, p1] = a.phase ?? [1, 3];
      if (this.phase < p0 || this.phase > p1) continue;
      if (d < a.range[0] || d > a.range[1]) continue;
      if (a.ready && !a.ready(this)) continue;
      let w = a.weight(this, d);
      if (a.id === this.lastAbility) w *= 0.25;
      if (w <= 0) continue;
      options.push({ a, w });
      total += w;
    }
    if (!options.length) return undefined;
    let r = Math.random() * total;
    for (const o of options) {
      r -= o.w;
      if (r <= 0) return o.a;
    }
    return options[options.length - 1].a;
  }

  /** Adaptive positioning: close in, back off or circle the target inside the preferred band. */
  private position(tgt: Entity, d: number): void {
    const [near, far] = this.cfg.band;
    const tl = tgt.location;
    const s = this.cfg.speed;
    if (d > far + 4) {
      this.moveToward(tl, s.run, tl);
    } else if (d > far) {
      this.moveToward(tl, s.walk, tl);
    } else if (d < near) {
      const away = add(this.loc, mul(normXZ(sub(this.loc, tl)), 3));
      this.moveToward(away, s.back, tl);
    } else {
      if (this.now >= this.strafeUntil) {
        this.strafeDir = chance(0.5) ? 1 : -1;
        this.strafeUntil = this.now + randInt(20, 50);
      }
      const radial = normXZ(sub(this.loc, tl));
      const side = mul(perp(radial), this.strafeDir * 2.5);
      const dest = add(this.loc, side);
      const before = this.loc;
      this.moveToward(dest, s.strafe, tl);
      if (this.stuckTicks > 6 || distXZ(before, dest) < 0.2) this.strafeDir *= -1;
    }
  }

  // ------------------------------------------------------------------ dodging

  canDodge(): boolean {
    return this.state === "fight" && !this.act && this.now >= this.dodgeReady;
  }

  dodge(awayFrom?: V3, sideways?: V3): boolean {
    if (!this.canDodge()) return false;
    let dir: V3;
    if (sideways) dir = sideways;
    else if (awayFrom) dir = normXZ(sub(this.loc, awayFrom));
    else dir = mul(this.forward(), -1);
    // prefer a direction with room to land
    const cands = [dir, mul(dir, -1), perp(dir), mul(perp(dir), -1)];
    for (const c of cands) {
      const dest = safeDest(this.dim, this.loc, add(this.loc, mul(c, 4.5)));
      if (distXZ(dest, this.loc) > 2.5) {
        this.dodgeReady = this.now + this.cfg.dodgeCd[this.phase - 1];
        this.start(this.dodgeAct(c).with({ invulnerable: true }));
        return true;
      }
    }
    return false;
  }

  private projectileThreat(): boolean {
    if (!this.canDodge() || !chance(this.cfg.dodgeChance[this.phase - 1])) return false;
    for (const p of this.dim.getEntities({ location: this.loc, maxDistance: 9, families: ["arrow"] })) {
      let v: V3;
      try {
        v = p.getVelocity();
      } catch {
        continue;
      }
      const sp = Math.hypot(v.x, v.y, v.z);
      if (sp < 0.4) continue;
      const toMe = sub(add(this.loc, { x: 0, y: 1, z: 0 }), p.location);
      const ahead = (toMe.x * v.x + toMe.y * v.y + toMe.z * v.z) / sp;
      if (ahead <= 0) continue;
      const closest = Math.hypot(toMe.x - (v.x / sp) * ahead, toMe.y - (v.y / sp) * ahead, toMe.z - (v.z / sp) * ahead);
      if (closest < 1.4) {
        const side = perp(norm({ x: v.x, y: 0, z: v.z }));
        return this.dodge(undefined, chance(0.5) ? side : mul(side, -1));
      }
    }
    return false;
  }

  // ------------------------------------------------------------------ damage hooks (from the director)

  beforeHurt(ev: EntityHurtBeforeEvent): void {
    if (this.allowDeath) return;
    if (this.state !== "fight" || (this.act && this.act.invulnerable) || this.now < this.invulnUntil) {
      ev.cancel = true;
      return;
    }
    ev.damage = ev.damage * this.mpScale() * (this.act ? this.act.damageTaken : 1);
    const h = health(this.entity);
    if (h && ev.damage >= h.currentValue) {
      ev.cancel = true;
      system.run(() => this.beginDefeat());
    }
  }

  afterHurt(ev: EntityHurtAfterEvent): void {
    const src = ev.damageSource.damagingEntity;
    if (src && src.typeId === "minecraft:player") this.lastAttacker = src;
    this.pressure.push(this.now);
    this.pressure = this.pressure.filter((t) => this.now - t < 50);
    // reactive evasion when cornered by a melee flurry
    const threshold = this.phase >= 2 ? 3 : 4;
    if (this.pressure.length >= threshold && this.canDodge() && chance(0.75)) {
      this.pressure = [];
      this.dodge(src ? src.location : undefined);
    }
  }

  // ------------------------------------------------------------------ defeat / cleanup

  beginDefeat(): void {
    if (this.state === "defeat" || this.state === "dead" || !this.valid) return;
    this.cancelAct();
    this.state = "defeat";
    this.hazards = [];
    for (const s of [...this.summons]) s.dismiss();
    this.onDefeatStart();
    const a = this.defeatAct().with({ invulnerable: true, track: false });
    a.then(() => {
      this.finishDefeat();
      return undefined;
    });
    this.act = a;
    this.setAnim(a.anim ? a.anim.id : 0);
    this.stop();
  }

  /** Hook for bosses to clear lingering effects (darkness, captured players...). */
  protected onDefeatStart(): void {
    // optional
  }

  private finishDefeat(): void {
    this.state = "dead";
    this.setAnim(HIDDEN_ANIM);
    const players = playersNear(this.dim, this.loc, 48);
    for (const p of players) {
      try {
        p.sendMessage({ translate: this.cfg.defeatKey });
      } catch {
        // ignore
      }
    }
    this.allowDeath = true;
    system.runTimeout(() => {
      try {
        if (this.entity.isValid) this.entity.kill();
      } catch {
        // ignore
      }
      this.destroy();
    }, 3);
  }

  destroy(): void {
    if (this.gone) return;
    this.gone = true;
    this.hazards = [];
    for (const s of [...this.summons]) s.remove();
  }

  // ------------------------------------------------------------------ hazards

  hazards: Hazard[] = [];
  private tasks: { at: number; fn: () => void }[] = [];

  /** Run `fn` after `ticks` game ticks, unless the boss is gone or defeated first. */
  after(ticks: number, fn: () => void): void {
    this.tasks.push({ at: this.now + Math.max(1, Math.round(ticks)), fn });
  }

  private stepTasks(): void {
    if (!this.tasks.length || this.state === "defeat" || this.state === "dead") {
      if (this.state === "defeat" || this.state === "dead") this.tasks = [];
      return;
    }
    const due = this.tasks.filter((t) => t.at <= this.now);
    if (!due.length) return;
    this.tasks = this.tasks.filter((t) => t.at > this.now);
    for (const t of due) {
      try {
        t.fn();
      } catch (e) {
        console.warn(`[EPOCHFORGED] ${this.cfg.key} task failed: ${e}`);
      }
    }
  }

  addHazard(h: Hazard): void {
    h.t = 0;
    h.hits = new Map();
    this.hazards.push(h);
  }

  private stepHazards(): void {
    if (!this.hazards.length) return;
    const keep: Hazard[] = [];
    for (const h of this.hazards) {
      h.t = (h.t ?? 0) + 1;
      try {
        h.fx?.(h.t);
      } catch {
        // cosmetic only
      }
      if (this.state === "fight" || this.state === "intro") {
        for (const v of playersNear(this.dim, h.at, h.r + 1.5)) {
          if (distXZ(v.location, h.at) > h.r + 0.3 || Math.abs(v.location.y - h.at.y) > 2.5) continue;
          const last = h.hits!.get(v.id) ?? -999;
          if (h.t - last < h.every) continue;
          h.hits!.set(v.id, h.t);
          damage(this.entity, v, { dmg: h.dmg, kb: 0.35, up: 0.2, from: h.at, fire: h.fire });
        }
      }
      if (h.t < h.ticks) keep.push(h);
    }
    this.hazards = keep;
  }

  // ------------------------------------------------------------------ helpers for kits

  private trackTargetMotion(): void {
    const t = this.target;
    if (!t || !t.isValid) {
      this.tPrev = undefined;
      this.tVel = { x: 0, y: 0, z: 0 };
      return;
    }
    const l = t.location;
    if (this.tPrev) {
      const v = sub(l, this.tPrev);
      if (Math.hypot(v.x, v.z) < 2) this.tVel = lerpV(this.tVel, { x: v.x, y: 0, z: v.z }, 0.35);
    }
    this.tPrev = l;
  }

  /**
   * Where the target will probably be in `ticks` (lead factor < 1 keeps jukes viable).
   * Telegraphs always show the predicted spot, so attacks stay readable.
   */
  predict(ticks: number, lead = 0.7): V3 {
    const t = this.target;
    if (!t || !t.isValid) return this.ahead(4);
    const off = mul(this.tVel, ticks * lead);
    const l = Math.hypot(off.x, off.z);
    const capped = l > 6 ? mul(off, 6 / l) : off;
    return add(t.location, capped);
  }

  /** Point `d` blocks in front of the boss (or along `dir`). */
  ahead(d: number, dir: V3 = this.forward()): V3 {
    return add(this.loc, mul(dir, d));
  }

  fx(): Player[] {
    return playersNear(this.dim, this.loc, 40);
  }

  /** Short protective window, e.g. after a scripted landing. */
  shield(ticks: number): void {
    this.invulnUntil = Math.max(this.invulnUntil, this.now + ticks);
  }

  randomAround(p: V3, rMin: number, rMax: number): V3 {
    const a = rand(0, Math.PI * 2);
    const r = rand(rMin, rMax);
    return { x: p.x + Math.cos(a) * r, y: p.y, z: p.z + Math.sin(a) * r };
  }

  near(p: V3, r: number): boolean {
    return dist(this.loc, p) <= r;
  }
}
