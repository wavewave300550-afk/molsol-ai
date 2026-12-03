import * as THREE from 'three';
import { Entity } from './Entity';
import { MageModel } from '../models/MageModel';
import { GrimoireModel } from '../models/GrimoireModel';
import type { DamageInfo, GrimoireDef, SpellContext, SpellDef, SpellSlot } from '../content/types';
import { Grimoires, Spells } from '../content/registries';
import { angleDiff, clamp, dampAngle, dampFactor, easeOutCubic, yawFromDir } from '../core/math';
import { Shape } from '../fx/Particles';
import { disposeObject } from '../render/materials';

interface SpellState {
  def: SpellDef;
  cooldown: number;
}

interface CastState {
  slot: SpellSlot;
  def: SpellDef;
  phase: 'windup' | 'recovery';
  t: number;
  duration: number;
  ctx: SpellContext;
}

type Buffered = 'dodge' | 'skill1' | 'skill2';

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const anchor = new THREE.Vector3();
const red = new THREE.Color(1, 0.25, 0.3);
const ghost = new THREE.Color(0.5, 0.9, 1.4);

/**
 * The player mage. Movement, dodging, aim assist and spell casting live here;
 * the spells themselves come from the equipped grimoire definition.
 */
export class Player extends Entity {
  readonly model: MageModel;
  readonly book: GrimoireModel;
  private readonly marker: THREE.Group;
  readonly grimoire: GrimoireDef;
  readonly spells: Record<SpellSlot, SpellState>;

  moveSpeed = 6.8;
  readonly maxDodgeCharges = 2;
  dodgeCharges = 2;
  dodgeRecharge = 0;
  readonly dodgeRechargeTime = 1.25;
  private dodgeTime = 0;
  private readonly dodgeDuration = 0.24;
  private readonly dodgeDistance = 5.4;
  private dodgeDir = new THREE.Vector3();
  private dodgeCooldown = 0;

  private cast: CastState | null = null;
  private comboIndex = 0;
  private comboResetTimer = 0;
  private sinceRelease = 9;
  private buffered: { action: Buffered; t: number } | null = null;

  readonly aimDir = new THREE.Vector3(0, 0, 1);
  readonly aimPoint = new THREE.Vector3();
  target: Entity | null = null;
  private moveDir = new THREE.Vector3();
  private hurtAnim = 0;
  deathTime = 0;
  /** Gameplay can lock control (portal travel, cutscenes). */
  controllable = true;
  private footstepTimer = 0;
  private bookVel = new THREE.Vector3();

  constructor(grimoireId: string) {
    super();
    this.team = 'player';
    this.radius = 0.42;
    this.height = 1.9;
    this.mass = 1;
    this.maxHp = this.hp = 120;
    this.displayName = 'Mage';
    this.grimoire = Grimoires.get(grimoireId);
    const sp = this.grimoire.spells;
    this.spells = {
      primary: { def: Spells.get(sp.primary), cooldown: 0 },
      skill1: { def: Spells.get(sp.skill1), cooldown: 0 },
      skill2: { def: Spells.get(sp.skill2), cooldown: 0 },
    };
    this.model = new MageModel();
    this.object.add(this.model.root);
    this.book = new GrimoireModel(this.grimoire.theme, 1.3);
    this.marker = makeMarker(this.grimoire.theme.glow);
  }

  protected onAdded(): void {
    this.world.scene.add(this.book.root, this.marker);
    this.bookAnchor(anchor);
    this.book.root.position.copy(anchor);
  }

  get isDodging(): boolean {
    return this.dodgeTime > 0;
  }

  get isCasting(): boolean {
    return this.cast !== null;
  }

  /** 0..1 cooldown remaining fraction per slot (for HUD). */
  cooldownFraction(slot: SpellSlot): number {
    const s = this.spells[slot];
    return s.def.cooldown > 0 ? clamp(s.cooldown / s.def.cooldown, 0, 1) : 0;
  }

  /** Teleport (world load, respawn). */
  placeAt(p: THREE.Vector3, facing = 0): void {
    this.position.set(p.x, 0, p.z);
    this.facing = facing;
    this.object.rotation.y = facing;
    this.velocity.set(0, 0, 0);
    this.knock.set(0, 0, 0);
    this.bookAnchor(anchor);
    this.book.root.position.copy(anchor);
  }

  canBeHit(): boolean {
    return super.canBeHit() && !this.isDodging;
  }

  update(dt: number): void {
    super.update(dt);
    const input = this.world.game.input;
    const rig = this.world.game.cameraRig;
    for (const slot of ['primary', 'skill1', 'skill2'] as SpellSlot[]) {
      const s = this.spells[slot];
      if (s.cooldown > 0) s.cooldown = Math.max(0, s.cooldown - dt);
    }
    this.sinceRelease += dt;
    this.hurtAnim = Math.max(0, this.hurtAnim - dt * 4);
    if (this.dodgeCooldown > 0) this.dodgeCooldown -= dt;
    if (this.dodgeCharges < this.maxDodgeCharges) {
      this.dodgeRecharge += dt;
      if (this.dodgeRecharge >= this.dodgeRechargeTime) {
        this.dodgeRecharge = 0;
        this.dodgeCharges++;
      }
    }

    if (!this.alive) {
      this.deathTime += dt;
      this.velocity.set(0, 0, 0);
      this.integrate(dt);
      this.animate(dt);
      this.updateBook(dt);
      return;
    }

    // ------------------------------------------------------------ input ---
    const ctrl = this.controllable;
    if (ctrl) rig.screenToWorld(input.move.x, input.move.y, this.moveDir);
    else this.moveDir.set(0, 0, 0);
    const moveLen = Math.min(1, this.moveDir.length());
    if (moveLen > 1e-3) this.moveDir.multiplyScalar(1 / Math.max(1e-6, this.moveDir.length()));
    this.updateAim();

    if (ctrl) {
      if (input.wasPressed('dodge')) this.bufferAction('dodge');
      if (input.wasPressed('skill1')) this.bufferAction('skill1');
      if (input.wasPressed('skill2')) this.bufferAction('skill2');
    }
    if (this.buffered) {
      this.buffered.t -= dt;
      if (this.buffered.t <= 0) this.buffered = null;
    }
    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0) this.comboIndex = 0;
    }

    // dodge has priority and cancels wind-ups
    if (this.buffered?.action === 'dodge' && this.dodgeCharges > 0 && this.dodgeCooldown <= 0 && !this.isDodging) {
      this.buffered = null;
      this.startDodge();
    }

    if (!this.isDodging && ctrl) {
      if (!this.cast) {
        const b = this.buffered;
        if (b && (b.action === 'skill1' || b.action === 'skill2') && this.spells[b.action].cooldown <= 0) {
          this.buffered = null;
          this.beginCast(b.action);
        } else if (input.isDown('attack') && this.spells.primary.cooldown <= 0) {
          this.beginCast('primary');
        }
      }
    }

    this.updateCast(dt);

    // --------------------------------------------------------- movement ---
    if (this.isDodging) {
      this.dodgeTime -= dt;
      const k = 1 - this.dodgeTime / this.dodgeDuration;
      // fast start, smooth stop: derivative of easeOutCubic
      const speed = (this.dodgeDistance / this.dodgeDuration) * 3 * Math.pow(1 - clamp(k, 0, 1), 2);
      this.velocity.copy(this.dodgeDir).multiplyScalar(Math.max(speed, 2));
      this.emitDodgeTrail();
      if (this.dodgeTime <= 0) {
        this.dodgeTime = 0;
        this.invulnerable = Math.max(this.invulnerable, 0.06);
        this.velocity.multiplyScalar(0.4);
      }
    } else {
      const mult = this.cast ? this.cast.def.moveMultiplier : 1;
      const targetVx = this.moveDir.x * this.moveSpeed * mult * moveLen;
      const targetVz = this.moveDir.z * this.moveSpeed * mult * moveLen;
      const accel = moveLen > 0.05 ? 18 : 14;
      const f = dampFactor(accel, dt);
      this.velocity.x += (targetVx - this.velocity.x) * f;
      this.velocity.z += (targetVz - this.velocity.z) * f;
    }
    this.integrate(dt);

    // ------------------------------------------------------------ facing ---
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    let wantYaw = this.facing;
    if (this.cast || (input.isDown('attack') && ctrl)) wantYaw = yawFromDir(this.aimDir.x, this.aimDir.z);
    else if (this.isDodging) wantYaw = yawFromDir(this.dodgeDir.x, this.dodgeDir.z);
    else if (speed > 0.4) wantYaw = yawFromDir(this.velocity.x, this.velocity.z);
    this.facing = dampAngle(this.facing, wantYaw, this.cast ? 30 : 16, dt);
    this.object.rotation.y = this.facing;

    // footsteps dust
    if (speed > 3 && !this.isDodging) {
      this.footstepTimer -= dt;
      if (this.footstepTimer <= 0) {
        this.footstepTimer = 0.28;
        this.world.fx.emit(this.position.x + (Math.random() - 0.5) * 0.3, 0.08, this.position.z + (Math.random() - 0.5) * 0.3, 0x8a86a8, {
          vy: 0.6,
          vx: -this.velocity.x * 0.05,
          vz: -this.velocity.z * 0.05,
          life: 0.5,
          size: 0.45,
          sizeEnd: 0.9,
          alpha: 0.25,
          intensity: 0.6,
          additive: false,
        });
      }
    }

    this.animate(dt);
    this.updateBook(dt);
  }

  private bufferAction(action: Buffered): void {
    this.buffered = { action, t: 0.22 };
  }

  /* -------------------------------------------------------------- aiming --- */

  private updateAim(): void {
    const game = this.world.game;
    const input = game.input;
    const rig = game.cameraRig;
    const pos = this.position;
    const range = this.spells.primary.def.range;
    this.target = null;
    if (input.device === 'kbm' && input.pointerActive) {
      const hit = rig.groundPoint(input.pointer, 1.0, tmp);
      if (hit) {
        this.aimPoint.copy(hit);
        this.aimDir.set(hit.x - pos.x, 0, hit.z - pos.z);
        if (this.aimDir.lengthSq() < 0.01) this.aimDir.set(Math.sin(this.facing), 0, Math.cos(this.facing));
        this.aimDir.normalize();
        // soft lock: nearby target close to the cursor direction
        this.target = this.world.findTarget(this.team, pos, this.aimDir, range, 0.32);
        return;
      }
    }
    let preferred: THREE.Vector3 | null = null;
    if (input.aimStickActive) {
      rig.screenToWorld(input.aimStick.x, input.aimStick.y, tmp2).normalize();
      preferred = tmp2;
      this.target = this.world.findTarget(this.team, pos, preferred, range, 0.5);
      if (!this.target) {
        this.aimDir.copy(preferred);
        this.aimPoint.copy(pos).addScaledVector(preferred, 8);
        return;
      }
    } else {
      // assist: prefer what's in front (movement or facing)
      if (this.moveDir.lengthSq() > 0.01) preferred = tmp2.copy(this.moveDir);
      else preferred = tmp2.set(Math.sin(this.facing), 0, Math.cos(this.facing));
      this.target = this.world.findTarget(this.team, pos, preferred, range, Math.PI);
    }
    if (this.target) {
      this.aimPoint.copy(this.target.position);
      this.aimDir.set(this.target.position.x - pos.x, 0, this.target.position.z - pos.z).normalize();
    } else {
      this.aimDir.copy(preferred);
      this.aimPoint.copy(pos).addScaledVector(preferred, 8);
    }
  }

  /* ------------------------------------------------------------- casting --- */

  private makeContext(): SpellContext {
    return {
      world: this.world,
      caster: this,
      grimoire: this.grimoire,
      origin: this.book.root.position.clone(),
      direction: this.aimDir.clone(),
      target: this.target,
      aimPoint: this.aimPoint.clone(),
      comboIndex: this.comboIndex,
    };
  }

  private beginCast(slot: SpellSlot): void {
    const def = this.spells[slot].def;
    const ctx = this.makeContext();
    this.cast = { slot, def, phase: 'windup', t: 0, duration: def.windup, ctx };
    // snap facing toward the aim for responsiveness
    this.facing = yawFromDir(this.aimDir.x, this.aimDir.z);
    def.begin?.(ctx);
    if (def.windup <= 0) this.releaseCast();
  }

  private releaseCast(): void {
    const c = this.cast;
    if (!c) return;
    // refresh aim at release so wind-up spells track the target
    const ctx = this.makeContext();
    ctx.comboIndex = c.ctx.comboIndex;
    c.ctx = ctx;
    c.def.release(ctx);
    const st = this.spells[c.slot];
    st.cooldown = c.def.cooldown;
    let recovery = c.def.recovery;
    if (c.slot === 'primary' && c.def.combo) {
      recovery = c.def.comboRecovery?.[this.comboIndex] ?? recovery;
      this.comboIndex = (this.comboIndex + 1) % c.def.combo;
      this.comboResetTimer = recovery + 0.45;
    }
    this.sinceRelease = 0;
    c.phase = 'recovery';
    c.t = 0;
    c.duration = recovery;
    this.book.pulse(c.slot === 'primary' ? 0.5 : 1.2, c.slot === 'primary' ? 1 : 3);
    this.world.game.events.emit('spell:cast', { slot: c.slot, spell: c.def });
  }

  private updateCast(dt: number): void {
    const c = this.cast;
    if (!c) return;
    c.t += dt;
    if (c.phase === 'windup') {
      if (this.isDodging) {
        c.def.cancel?.(c.ctx);
        this.cast = null;
        return;
      }
      if (c.t >= c.duration) this.releaseCast();
    } else if (c.t >= c.duration || this.isDodging) {
      this.cast = null;
    }
  }

  /* --------------------------------------------------------------- dodge --- */

  private startDodge(): void {
    if (this.cast) {
      if (this.cast.phase === 'windup') this.cast.def.cancel?.(this.cast.ctx);
      this.cast = null;
    }
    this.dodgeCharges--;
    this.dodgeRecharge = Math.min(this.dodgeRecharge, this.dodgeRechargeTime * 0.5);
    this.dodgeCooldown = 0.12;
    if (this.moveDir.lengthSq() > 0.01) this.dodgeDir.copy(this.moveDir).normalize();
    else this.dodgeDir.set(Math.sin(this.facing), 0, Math.cos(this.facing));
    this.dodgeTime = this.dodgeDuration;
    this.facing = yawFromDir(this.dodgeDir.x, this.dodgeDir.z);
    const fx = this.world.fx;
    const color = this.grimoire.theme.glow;
    tmp.copy(this.position).setY(0.9);
    fx.burst(tmp, { count: 18, color, speed: 4, size: 0.3, life: 0.4, flat: 0.3, shape: Shape.Sparkle });
    fx.ring(this.position, color, 1.6, 0.35, 0.12, 2);
    fx.flash(tmp, color, 2.2, 0.18, 1.6);
    this.world.game.audio.play('dodge');
    this.world.game.events.emit('player:dodge', { charges: this.dodgeCharges });
  }

  private emitDodgeTrail(): void {
    const fx = this.world.fx;
    const color = this.grimoire.theme.glow;
    for (let i = 0; i < 3; i++) {
      fx.emit(
        this.position.x + (Math.random() - 0.5) * 0.5,
        0.3 + Math.random() * 1.4,
        this.position.z + (Math.random() - 0.5) * 0.5,
        color,
        { life: 0.35, size: 0.35, sizeEnd: 0.05, intensity: 2, shape: Math.random() < 0.5 ? Shape.Sparkle : Shape.Soft, drag: 4 },
      );
    }
  }

  /* -------------------------------------------------------------- damage --- */

  protected onDamaged(info: DamageInfo, amount: number): void {
    this.invulnerable = 0.65;
    this.hurtAnim = 1;
    this.flashColor.copy(red);
    const game = this.world.game;
    game.cameraRig.addTrauma(0.35 + Math.min(0.4, amount / 60));
    game.audio.play('playerHurt');
    tmp.copy(this.position).setY(1.1);
    this.world.fx.burst(tmp, { count: 14, color: 0xff3a5a, speed: 5, size: 0.3, life: 0.4 });
    // cancel wind-ups on heavy hits
    if (amount >= 18 && this.cast?.phase === 'windup') {
      this.cast.def.cancel?.(this.cast.ctx);
      this.cast = null;
    }
    void info;
  }

  protected onDeath(): void {
    this.deathTime = 0;
    this.cast = null;
    this.velocity.set(0, 0, 0);
    this.world.game.audio.play('playerDeath');
    this.world.game.events.emit('player:died', { entity: this });
  }

  /** Revive in place (used by debug / future checkpoints). */
  revive(): void {
    this.alive = true;
    this.hp = this.maxHp;
    this.deathTime = 0;
    this.invulnerable = 1.5;
  }

  /* ----------------------------------------------------------- animation --- */

  private animate(dt: number): void {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const c = this.cast;
    let cast = 0;
    if (c) cast = c.phase === 'windup' ? 0.6 + 0.4 * clamp(c.t / Math.max(0.01, c.duration), 0, 1) : 1 - clamp(c.t / Math.max(0.01, c.duration), 0, 1) * 0.5;
    if (!c && this.sinceRelease < 0.25 && this.world.game.input.isDown('attack')) cast = 0.8;
    const aimYaw = yawFromDir(this.aimDir.x, this.aimDir.z);
    this.model.update(dt, {
      speed,
      cast,
      sinceRelease: this.sinceRelease,
      dodging: this.isDodging,
      aimTwist: clamp(angleDiff(this.facing, aimYaw), -1, 1),
      hurt: this.hurtAnim,
      dead: this.alive ? 0 : easeOutCubic(clamp(this.deathTime / 0.9, 0, 1)),
    });
    // invulnerability shimmer / dodge ghosting
    if (this.isDodging) {
      this.flash = 0.8;
      this.flashColor.copy(ghost);
    } else if (this.invulnerable > 0 && this.hurtAnim <= 0 && this.alive) {
      this.model.root.visible = Math.floor(this.invulnerable * 20) % 2 === 0 || this.invulnerable < 0.1;
    } else this.model.root.visible = true;
  }

  /* -------------------------------------------------------- the grimoire --- */

  private bookAnchor(out: THREE.Vector3): THREE.Vector3 {
    // float beside the right shoulder; drift forward toward the aim when casting
    const c = this.cast;
    const yaw = this.facing;
    const side = 0.95;
    const fwd = c ? 0.55 : 0.05;
    const up = c ? 1.75 : 1.6 + Math.sin(this.world.time * 2.1) * 0.08;
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    // model +X axis rotated by yaw → the casting-arm side of the mage
    out.set(this.position.x + rx * side + fx * fwd, up, this.position.z + rz * side + fz * fwd);
    if (!this.alive) out.y = 0.25;
    return out;
  }

  private updateBook(dt: number): void {
    const b = this.book;
    this.bookAnchor(anchor);
    // springy follow: critically-damped-ish
    const p = b.root.position;
    const k = 60;
    const d = 2 * Math.sqrt(k) * 0.9;
    this.bookVel.x += ((anchor.x - p.x) * k - this.bookVel.x * d) * dt;
    this.bookVel.y += ((anchor.y - p.y) * k - this.bookVel.y * d) * dt;
    this.bookVel.z += ((anchor.z - p.z) * k - this.bookVel.z * d) * dt;
    p.addScaledVector(this.bookVel, dt);
    // keep it from lagging too far during dodges
    tmp.subVectors(p, anchor);
    if (tmp.length() > 2.2) p.copy(anchor).addScaledVector(tmp.normalize(), 2.2);

    const casting = !!this.cast;
    const attackHeld = this.world.game.input.isDown('attack') && this.controllable;
    const faceYaw = casting || attackHeld ? yawFromDir(this.aimDir.x, this.aimDir.z) : this.facing + 0.5;
    b.root.rotation.y = dampAngle(b.root.rotation.y, faceYaw, 10, dt);
    b.root.rotation.x = casting ? -0.25 : 0;
    b.open = !this.alive ? 0 : casting || attackHeld ? 0.75 : this.isDodging ? 0.1 : 0.42;
    b.power = !this.alive ? 0 : this.cast?.phase === 'windup' && this.cast.slot !== 'primary' ? 1 : casting ? 0.5 : 0.15;

    // ground ring + aim chevron
    const m = this.marker;
    m.position.set(this.position.x, 0.04, this.position.z);
    m.rotation.y = dampAngle(m.rotation.y, yawFromDir(this.aimDir.x, this.aimDir.z), 18, dt);
    m.visible = this.alive;
    const mm = (m.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
    const want = this.target || casting || attackHeld ? 0.9 : 0.45;
    mm.opacity += (want - mm.opacity) * dampFactor(10, dt);
    b.update(dt);

    // grimoire light: soft key light around the player
    const L = this.world.playerLight;
    if (L) {
      L.position.copy(p);
      L.color.setHex(this.grimoire.theme.glow);
      const target = this.alive ? 5 + b.power * 10 + (this.sinceRelease < 0.1 ? 8 : 0) : 0;
      L.intensity += (target - L.intensity) * dampFactor(12, dt);
    }
    // occasional page motes
    if (Math.random() < dt * 6 && this.alive) {
      this.world.fx.emit(p.x + (Math.random() - 0.5) * 0.4, p.y + (Math.random() - 0.5) * 0.3, p.z + (Math.random() - 0.5) * 0.4, this.grimoire.theme.glow, {
        vy: 0.4 + Math.random() * 0.3,
        life: 0.9,
        size: 0.12,
        sizeEnd: 0.02,
        intensity: 2,
        shape: Shape.Sparkle,
      });
    }
  }

  dispose(): void {
    super.dispose();
    this.book.root.removeFromParent();
    this.book.dispose();
    this.marker.removeFromParent();
    disposeObject(this.marker);
  }
}

/** Soft ring under the mage with a chevron pointing where spells will go. */
function makeMarker(color: number): THREE.Group {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(64, 64, 40, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.25)';
  g.lineWidth = 7;
  g.beginPath();
  g.arc(64, 64, 40, 0, Math.PI * 2);
  g.stroke();
  // chevron at the bottom of the canvas = +Z after the plane is laid flat
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath();
  g.moveTo(64, 124);
  g.lineTo(52, 108);
  g.lineTo(64, 113);
  g.lineTo(76, 108);
  g.closePath();
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: new THREE.Color(color).multiplyScalar(1.4),
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), mat);
  plane.rotation.x = -Math.PI / 2;
  plane.renderOrder = 2;
  const group = new THREE.Group();
  group.add(plane);
  return group;
}
