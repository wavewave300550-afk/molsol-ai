import * as THREE from 'three';
import { Enemy } from '../entities/Enemy';
import { ArchivistModel } from '../models/ArchivistModel';
import { CORRUPTION } from '../models/EnemyModels';
import type { BossDef, DamageInfo } from '../content/types';
import type { TelegraphHandle } from '../fx/Telegraphs';
import { Enemies } from '../content/registries';
import { dir2D, pick, rand } from '../core/math';
import { Shape } from '../fx/Particles';
import { ENEMY_ORB_STYLE } from '../enemies/Inkwraith';

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

type Attack = 'volley' | 'grasp' | 'shockwave' | 'storm' | 'summon' | 'blink';

const SHOCK_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const SHOCK_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uRadius;
uniform float uMax;
uniform float uWidth;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float d = length(vUv * 2.0 - 1.0) * uMax;
  float band = 1.0 - smoothstep(0.0, uWidth, abs(d - uRadius));
  float trail = smoothstep(uRadius - uWidth * 4.0, uRadius, d) * step(d, uRadius) * 0.25;
  float a = (band + trail) * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor * (1.0 + band), a);
}
`;

/** Expanding ground ring that must be dodged through (i-frames) or outrun. */
class Shockwave {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  radius = 0.5;
  hit = false;
  done = false;

  constructor(
    readonly center: THREE.Vector3,
    readonly maxRadius: number,
    readonly speed: number,
    readonly width: number,
  ) {
    const g = new THREE.PlaneGeometry(maxRadius * 2, maxRadius * 2);
    g.rotateX(-Math.PI / 2);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: SHOCK_VERT,
      fragmentShader: SHOCK_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(CORRUPTION.glow).multiplyScalar(2.2) },
        uRadius: { value: 0.5 },
        uMax: { value: maxRadius },
        uWidth: { value: width },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.position.set(center.x, 0.07, center.z);
    this.mesh.renderOrder = 6;
  }

  update(dt: number): void {
    this.radius += this.speed * dt;
    this.mat.uniforms.uRadius.value = this.radius;
    this.mat.uniforms.uOpacity.value = Math.min(1, (this.maxRadius - this.radius) / 2);
    if (this.radius >= this.maxRadius) this.done = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/**
 * THE ARCHIVIST — boss of the Sunken Athenaeum.
 * Three phases (100–66–33%). Each phase adds attacks and speeds up:
 *  • Tome Volley — fans of homing-free tomes fired in waves
 *  • Grasp — a giant hand tracks you, then slams (telegraphed circle)
 *  • Index Shockwave — expanding rings you dodge through
 *  • Page Storm — rotating spiral bullet pattern (phase 2+)
 *  • Summon — calls Gloomlings / Inkwraiths (phase transitions)
 */
export class Archivist extends Enemy {
  readonly isBoss = true;
  readonly model = new ArchivistModel();
  readonly title = 'Keeper of the Drowned Index';
  phase = 0;
  activated = false;
  private home = new THREE.Vector3();
  private arenaRadius = 9;
  private idleTimer = 2;
  private lastAttack: Attack | null = null;
  private waves = 0;
  private waveTimer = 0;
  private stormAngle = 0;
  private graspHand = 0;
  private graspTele: TelegraphHandle | null = null;
  private graspTarget = new THREE.Vector3();
  private shockwaves: Shockwave[] = [];
  private rise = 0;
  private adds = new Set<Enemy>();
  private phaseShiftPending = -1;
  private deathFxTimer = 0;
  onDefeated: ((b: Archivist) => void) | null = null;

  constructor(at: THREE.Vector3) {
    super();
    this.displayName = 'The Archivist';
    this.position.set(at.x, 0, at.z);
    this.home.copy(this.position);
    this.maxHp = this.hp = 1800;
    this.radius = 1.5;
    this.height = 4.8;
    this.mass = 80;
    this.speed = 2.2;
    this.poise = Infinity;
    this.superArmor = true;
    this.spawnDuration = 0;
    this.deathDuration = 3.2;
    this.dropChance = 0;
    this.showHealthBar = false;
    this.targetable = false;
    this.object.add(this.model.root);
    this.setState('dormant');
  }

  setArena(center: THREE.Vector3, radius: number): void {
    this.home.copy(center);
    this.arenaRadius = radius;
  }

  protected onAdded(): void {
    super.onAdded();
    this.targetable = false;
    this.facing = 0;
  }

  /** Called when the player steps into the arena. */
  activate(): void {
    if (this.activated) return;
    this.activated = true;
    this.setState('intro');
    const p = this.player.position;
    this.facing = Math.atan2(p.x - this.position.x, p.z - this.position.z);
    this.world.game.audio.play('bossRoar');
    this.world.game.events.emit('boss:start', { boss: this, name: this.displayName, title: this.title });
  }

  get headHeight(): number {
    return 5.6;
  }

  protected think(dt: number): void {
    const p = this.player.position;
    this.updateShockwaves(dt);
    switch (this.state) {
      case 'dormant':
        this.stop(dt);
        return;
      case 'intro': {
        this.stop(dt);
        this.rise = Math.min(1, this.stateTime / 1.2) * (this.stateTime < 1.6 ? 1 : Math.max(0, 1 - (this.stateTime - 1.6) / 0.4));
        if (this.stateTime > 0.9 && this.stateTime - (1 / 60) <= 0.9) {
          this.world.game.cameraRig.addTrauma(0.6);
          this.world.fx.ring(this.position, CORRUPTION.glow, 12, 0.9, 0.05, 3);
        }
        if (this.stateTime >= 2.0) {
          this.targetable = true;
          this.rise = 0;
          this.idleTimer = 0.8;
          this.setState('idle');
        }
        return;
      }
      case 'idle': {
        this.idleTimer -= dt;
        // hover to keep a comfortable distance, staying inside the arena
        const d = this.distToPlayer();
        const want = 7;
        dir2D(this.position, p, tmp);
        let gx = this.position.x + tmp.x * (d - want);
        let gz = this.position.z + tmp.z * (d - want);
        const hx = gx - this.home.x;
        const hz = gz - this.home.z;
        const hd = Math.hypot(hx, hz);
        if (hd > this.arenaRadius - 2) {
          gx = this.home.x + (hx / hd) * (this.arenaRadius - 2);
          gz = this.home.z + (hz / hd) * (this.arenaRadius - 2);
        }
        if (Math.abs(d - want) > 1.5) this.moveToward(gx, gz, this.speed * (1 + this.phase * 0.2), dt, 3);
        else this.stop(dt, 3);
        this.faceToward(p.x, p.z, 4, dt);
        this.restHands();
        if (this.phaseShiftPending >= 0) {
          this.beginPhaseShift(this.phaseShiftPending);
          this.phaseShiftPending = -1;
        } else if (this.idleTimer <= 0) this.chooseAttack();
        return;
      }
      case 'volley':
        return this.updateVolley(dt);
      case 'grasp':
        return this.updateGrasp(dt);
      case 'shockwave':
        return this.updateShockwave(dt);
      case 'storm':
        return this.updateStorm(dt);
      case 'summon':
        return this.updateSummon(dt);
      case 'blink':
        return this.updateBlink(dt);
      case 'phase':
        return this.updatePhaseShift(dt);
    }
  }

  private restHands(): void {
    this.model.handGoals[0].set(-2.1, 2.2, 0.9);
    this.model.handGoals[1].set(2.1, 2.2, 0.9);
    this.model.handClench[0] = 0;
    this.model.handClench[1] = 0;
  }

  private endAttack(rest = 1.25): void {
    this.idleTimer = rest * (this.phase === 0 ? 1 : this.phase === 1 ? 0.75 : 0.55);
    this.rise = 0;
    this.setState('idle');
  }

  private chooseAttack(): void {
    const options: [Attack, number][] = [
      ['volley', 3],
      ['grasp', 3],
      ['shockwave', 2],
    ];
    if (this.phase >= 1) options.push(['storm', 3], ['blink', 1.2]);
    const liveAdds = [...this.adds].filter((a) => a.alive).length;
    if (this.phase >= 1 && liveAdds < 2) options.push(['summon', 1]);
    const filtered = options.filter(([a]) => a !== this.lastAttack);
    const total = filtered.reduce((s, [, w]) => s + w, 0);
    let r = Math.random() * total;
    let choice: Attack = filtered[0][0];
    for (const [a, w] of filtered) {
      r -= w;
      if (r <= 0) {
        choice = a;
        break;
      }
    }
    this.lastAttack = choice;
    this.setState(choice);
    this.waves = 0;
    this.waveTimer = 0;
    if (choice === 'volley') this.world.game.audio.play('bossCharge');
    if (choice === 'storm') {
      this.stormAngle = Math.random() * Math.PI * 2;
      this.world.game.audio.play('bossCharge');
    }
    if (choice === 'grasp') this.beginGrasp();
    if (choice === 'shockwave') this.world.game.audio.play('bossRise');
  }

  /* ------------------------------------------------------------- volley --- */

  private updateVolley(dt: number): void {
    const p = this.player.position;
    this.stop(dt, 6);
    this.faceToward(p.x, p.z, 6, dt);
    const totalWaves = this.phase === 0 ? 3 : 4;
    const gather = 0.65;
    this.model.handGoals[0].set(-1.2, 3.0, 1.6);
    this.model.handGoals[1].set(1.2, 3.0, 1.6);
    if (this.stateTime < gather) {
      if (Math.random() < dt * 30) this.world.fx.implode(this.chestPoint(tmp), CORRUPTION.glow, 1.8, 1, 0.3, 0.2);
      return;
    }
    this.waveTimer -= dt;
    if (this.waveTimer <= 0 && this.waves < totalWaves) {
      this.waveTimer = 0.42;
      const count = this.phase === 2 ? 7 : 5;
      const spread = 0.2;
      const from = this.chestPoint(new THREE.Vector3());
      from.y = 1.3;
      const base = Math.atan2(p.x - from.x, p.z - from.z) + (this.waves % 2 ? spread / 2 : 0);
      for (let i = 0; i < count; i++) {
        const a = base + (i - (count - 1) / 2) * spread;
        this.fireOrb(from, a, 11, 12, 'tome');
      }
      this.world.fx.flash(from, CORRUPTION.glow, 3, 0.2, 2.4);
      this.world.game.audio.play('bossVolley');
      this.waves++;
    }
    if (this.waves >= totalWaves && this.waveTimer <= 0) this.endAttack(1.3);
  }

  private fireOrb(from: THREE.Vector3, angle: number, speed: number, damage: number, form: 'orb' | 'tome' | 'shard' = 'orb', radius = 0.4): void {
    this.world.projectiles.spawn({
      team: 'enemy',
      source: this,
      position: from.clone(),
      direction: new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)),
      speed,
      damage,
      radius,
      life: 3.2,
      element: 'arcane',
      knockback: 5,
      shake: 0.15,
      style:
        form === 'tome'
          ? { ...ENEMY_ORB_STYLE, form: 'tome', size: 0.32, glowSize: 1.4, core: 0xb06aff, trailWidth: 0.26 }
          : { ...ENEMY_ORB_STYLE, form, size: 0.18, glowSize: 1.1 },
    });
  }

  private chestPoint(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x + Math.sin(this.facing) * 1.6, 2.6 + this.rise, this.position.z + Math.cos(this.facing) * 1.6);
  }

  /* -------------------------------------------------------------- grasp --- */

  private beginGrasp(): void {
    this.graspHand = Math.random() < 0.5 ? 0 : 1;
    this.waves = 0;
    this.startGraspWave();
  }

  private startGraspWave(): void {
    const p = this.player.position;
    this.graspTarget.set(p.x, 0, p.z);
    this.graspTele = this.world.telegraphs.circle(this.graspTarget, 2.7, 1.05, 0xff3a6a);
    this.world.game.audio.play('bossGrasp');
    this.waveTimer = 0;
  }

  private updateGrasp(dt: number): void {
    const p = this.player.position;
    this.stop(dt, 6);
    this.faceToward(p.x, p.z, 5, dt);
    this.waveTimer += dt;
    const t = this.waveTimer;
    const hand = this.graspHand;
    const other = 1 - hand;
    this.model.handGoals[other].set(other === 0 ? -2.1 : 2.1, 2.2, 0.9);
    // track the player for the first 0.6s, then lock
    if (t < 0.6) {
      this.graspTarget.x += (p.x - this.graspTarget.x) * Math.min(1, dt * 6);
      this.graspTarget.z += (p.z - this.graspTarget.z) * Math.min(1, dt * 6);
      if (this.graspTele) this.graspTele.mesh.position.set(this.graspTarget.x, 0.04, this.graspTarget.z);
    }
    // hand hovers high above the target, then slams
    const local = this.model.root.worldToLocal(tmp.set(this.graspTarget.x, 0, this.graspTarget.z));
    const slamT = 1.05;
    if (t < slamT - 0.12) {
      this.model.handGoals[hand].set(local.x, 5.2, local.z);
      this.model.handClench[hand] = Math.min(1, t / slamT);
    } else {
      this.model.handGoals[hand].set(local.x, 0.35, local.z);
      this.model.handClench[hand] = 1;
      // snap the hand down for a punchy slam
      const h = this.model.hands[hand];
      h.position.y += (0.35 - h.position.y) * Math.min(1, dt * 30);
    }
    if (t >= slamT && this.graspTele) {
      this.graspTele = null;
      const c = this.graspTarget;
      if (this.player.canBeHit() && this.playerInCircle(c.x, c.z, 2.7)) {
        this.world.combat.deal(this.player, {
          amount: 26,
          source: this,
          element: 'arcane',
          knockback: 14,
          direction: dir2D(c, this.player.position, new THREE.Vector3()),
          hitStop: 0.08,
          shake: 0.35,
        });
      }
      const fx = this.world.fx;
      fx.ring(c, CORRUPTION.glow, 3.6, 0.45, 0.1, 2.6);
      fx.burst(tmp2.set(c.x, 0.2, c.z), { count: 26, color: 0x8b86a6, speed: 6, size: 0.6, sizeEnd: 1.1, life: 0.7, flat: 0.3, up: 0.3, additive: false, drag: 3 });
      fx.burst(tmp2.set(c.x, 0.4, c.z), { count: 24, color: CORRUPTION.glow, speed: 7, size: 0.3, life: 0.5, flat: 0.3, up: 0.4, shape: Shape.Sparkle });
      fx.light(tmp2.set(c.x, 1, c.z), CORRUPTION.glow, 30, 10, 0.4);
      this.world.game.cameraRig.addTrauma(0.4);
      this.world.game.audio.play('slam', { pitch: 0.8 });
      if (this.phase >= 2) {
        // aftershock ring
        this.spawnShockwave(c, 6, 7, 0.55);
      }
    }
    if (t >= slamT + 0.45) {
      this.waves++;
      const total = this.phase === 0 ? 1 : 2;
      if (this.waves < total) {
        this.graspHand = 1 - this.graspHand;
        this.startGraspWave();
      } else this.endAttack(1.1);
    }
  }

  /* ---------------------------------------------------------- shockwave --- */

  private updateShockwave(dt: number): void {
    this.stop(dt, 6);
    const riseTime = 0.85;
    const rings = this.phase === 2 ? 3 : this.phase === 1 ? 2 : 1;
    this.model.handGoals[0].set(-2.4, 4.2, 0.3);
    this.model.handGoals[1].set(2.4, 4.2, 0.3);
    this.model.handClench[0] = this.model.handClench[1] = 1;
    if (this.stateTime < riseTime) {
      this.rise = this.stateTime / riseTime;
      if (this.waves === 0 && this.stateTime < dt * 1.5) this.world.telegraphs.ring(this.position, 14, 0.2, riseTime, 0xff3a6a);
      return;
    }
    this.waveTimer -= dt;
    if (this.waves < rings && this.waveTimer <= 0) {
      this.rise = 0.1;
      this.spawnShockwave(this.position, this.arenaRadius + 6, 8.5 + this.phase, 0.7);
      this.world.fx.flash(tmp.copy(this.position).setY(1), CORRUPTION.glow, 7, 0.3, 2.4);
      this.world.fx.burst(tmp.copy(this.position).setY(0.3), { count: 40, color: CORRUPTION.glow, speed: 10, size: 0.35, life: 0.6, flat: 0.15, shape: Shape.Sparkle });
      this.world.game.cameraRig.addTrauma(0.5);
      this.world.game.audio.play('bossSlam');
      this.waves++;
      this.waveTimer = 0.75;
      if (this.waves < rings) this.rise = 0.6;
    }
    if (this.waves >= rings && this.waveTimer <= 0) this.endAttack(1.0);
  }

  private spawnShockwave(center: THREE.Vector3, maxRadius: number, speed: number, width: number): void {
    const s = new Shockwave(center.clone(), maxRadius, speed, width);
    this.world.scene.add(s.mesh);
    this.shockwaves.push(s);
  }

  private updateShockwaves(dt: number): void {
    if (!this.shockwaves.length) return;
    const pl = this.player;
    for (const s of this.shockwaves) {
      s.update(dt);
      const d = Math.hypot(pl.position.x - s.center.x, pl.position.z - s.center.z);
      if (!s.hit && Math.abs(d - s.radius) < s.width + pl.radius * 0.6 && pl.canBeHit()) {
        s.hit = true;
        this.world.combat.deal(pl, {
          amount: 18,
          source: this,
          element: 'arcane',
          knockback: 10,
          direction: dir2D(s.center, pl.position, new THREE.Vector3()),
          shake: 0.3,
        });
      }
      // sparks along the front
      if (Math.random() < dt * 40) {
        const a = Math.random() * Math.PI * 2;
        this.world.fx.emit(s.center.x + Math.cos(a) * s.radius, 0.2, s.center.z + Math.sin(a) * s.radius, CORRUPTION.glow, {
          vy: 2.5,
          life: 0.45,
          size: 0.3,
          intensity: 2.5,
          shape: Shape.Sparkle,
        });
      }
    }
    for (const s of this.shockwaves) if (s.done) s.dispose();
    this.shockwaves = this.shockwaves.filter((s) => !s.done);
  }

  /* -------------------------------------------------------------- storm --- */

  private updateStorm(dt: number): void {
    this.stop(dt, 6);
    const dur = 3.4;
    const arms = this.phase === 2 ? 4 : 3;
    this.rise = Math.min(0.5, this.stateTime);
    this.model.handGoals[0].set(-2.6, 3.4, 0);
    this.model.handGoals[1].set(2.6, 3.4, 0);
    this.model.tomeOrbitSpeed = 2.4;
    if (this.stateTime < 0.5) return;
    this.waveTimer -= dt;
    if (this.waveTimer <= 0 && this.stateTime < dur) {
      this.waveTimer = this.phase === 2 ? 0.11 : 0.14;
      const from = tmp.copy(this.position).setY(1.3);
      for (let i = 0; i < arms; i++) {
        const a = this.stormAngle + (i / arms) * Math.PI * 2;
        const o = tmp2.set(from.x + Math.sin(a) * 1.6, 1.3, from.z + Math.cos(a) * 1.6);
        this.fireOrb(o, a, 6.8, 9, 'orb', 0.3);
      }
      this.stormAngle += this.phase === 2 ? 0.29 : 0.34;
      if (Math.random() < 0.3) this.world.game.audio.play('enemyCast', { pitch: 1.4, volume: 0.4 });
    }
    if (this.stateTime >= dur + 0.4) {
      this.model.tomeOrbitSpeed = 0.6;
      this.endAttack(1.1);
    }
  }

  /* ------------------------------------------------------------- summon --- */

  private updateSummon(dt: number): void {
    this.stop(dt, 6);
    this.rise = Math.min(0.6, this.stateTime);
    this.model.handGoals[0].set(-2.2, 4.0, 1.2);
    this.model.handGoals[1].set(2.2, 4.0, 1.2);
    if (this.waves === 0 && this.stateTime >= 0.5) {
      this.waves = 1;
      this.summonAdds(this.phase === 2 ? 4 : 3, this.phase === 2);
    }
    if (this.stateTime >= 1.4) this.endAttack(1.2);
  }

  private summonAdds(count: number, includeWraith: boolean): void {
    const world = this.world;
    world.game.audio.play('summon');
    for (let i = 0; i < count; i++) {
      const id = includeWraith && i === 0 ? 'inkwraith' : 'gloomling';
      for (let tries = 0; tries < 10; tries++) {
        const a = Math.random() * Math.PI * 2;
        const r = rand(3, this.arenaRadius - 2);
        const x = this.home.x + Math.cos(a) * r;
        const z = this.home.z + Math.sin(a) * r;
        if (world.collision.isBlocked(x, z, 0.8)) continue;
        if (Math.hypot(x - this.player.position.x, z - this.player.position.z) < 3.5) continue;
        const e = world.add(Enemies.get(id).create(world, new THREE.Vector3(x, 0, z)));
        e.onKilled = () => this.adds.delete(e);
        this.adds.add(e);
        break;
      }
    }
  }

  /* -------------------------------------------------------------- blink --- */

  private updateBlink(dt: number): void {
    this.stop(dt, 10);
    if (this.waves === 0) {
      this.waves = 1;
      this.inkBurst();
      this.model.root.visible = false;
      this.targetable = false;
    }
    if (this.waves === 1 && this.stateTime >= 0.55) {
      this.waves = 2;
      const p = this.player.position;
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = rand(2, this.arenaRadius - 2.5);
        const x = this.home.x + Math.cos(a) * r;
        const z = this.home.z + Math.sin(a) * r;
        if (this.world.collision.isBlocked(x, z, this.radius + 0.3)) continue;
        if (Math.hypot(x - p.x, z - p.z) < 6) continue;
        this.position.set(x, 0, z);
        break;
      }
      this.facing = Math.atan2(p.x - this.position.x, p.z - this.position.z);
      this.model.root.visible = true;
      this.targetable = true;
      this.inkBurst();
    }
    if (this.stateTime >= 0.9) {
      // follow up immediately with an attack
      this.idleTimer = 0.1;
      this.setState('idle');
    }
  }

  private inkBurst(): void {
    const c = tmp.copy(this.position).setY(2);
    this.world.fx.burst(c, { count: 40, color: 0x120822, speed: 4, size: 1.4, sizeEnd: 2.2, life: 0.8, spread: 1.2, additive: false });
    this.world.fx.burst(c, { count: 30, color: CORRUPTION.glow, speed: 6, size: 0.3, life: 0.5, spread: 1, shape: Shape.Sparkle });
    this.world.fx.flash(c, CORRUPTION.glow, 6, 0.3, 2);
    this.world.game.audio.play('blink', { pitch: 0.6 });
  }

  /* -------------------------------------------------------------- phase --- */

  private beginPhaseShift(newPhase: number): void {
    this.phase = newPhase;
    this.setState('phase');
    this.invulnerable = 2.2;
    this.graspTele?.dispose();
    this.graspTele = null;
    this.model.tomeOrbitSpeed = 0.6;
    this.world.game.audio.play('bossRoar', { pitch: 1 + newPhase * 0.1 });
    this.world.game.events.emit('banner', {
      title: newPhase === 1 ? 'The Index Awakens' : 'The Final Chapter',
      subtitle: newPhase === 1 ? 'The Archivist calls upon its servants' : 'Its pages burn with fury',
      tone: 'boss',
      duration: 2.4,
    });
  }

  private updatePhaseShift(dt: number): void {
    this.stop(dt, 6);
    this.rise = Math.min(1, this.stateTime * 1.5);
    this.model.handGoals[0].set(-3, 4.6, 0.4);
    this.model.handGoals[1].set(3, 4.6, 0.4);
    this.model.handClench[0] = this.model.handClench[1] = 0;
    if (this.waves === 0 && this.stateTime >= 0.7) {
      this.waves = 1;
      const c = tmp.copy(this.position).setY(2.5);
      this.world.fx.flash(c, CORRUPTION.glowHot, 12, 0.5, 2.6, 1);
      this.world.fx.ring(this.position, CORRUPTION.glow, 10, 0.7, 0.06, 3);
      this.world.fx.burst(c, { count: 80, color: CORRUPTION.glow, speed: 14, size: 0.4, life: 0.8, shape: Shape.Sparkle });
      this.world.fx.light(c, CORRUPTION.glow, 60, 20, 0.6);
      this.world.game.cameraRig.addTrauma(0.7);
      // shove the player back (no damage)
      const pl = this.player;
      const d = dir2D(this.position, pl.position, tmp2);
      const dist = this.distToPlayer();
      if (dist < 9) pl.knock.addScaledVector(d, 16 * (1 - dist / 12));
      this.world.projectiles.clear('enemy');
      this.summonAdds(this.phase === 2 ? 3 : 3, this.phase === 2);
    }
    if (this.stateTime >= 2.0) this.endAttack(0.8);
  }

  /* -------------------------------------------------------------- hooks --- */

  protected onDamaged(info: DamageInfo, amount: number): void {
    super.onDamaged(info, amount);
    const frac = this.hp / this.maxHp;
    const want = frac <= 0.33 ? 2 : frac <= 0.66 ? 1 : 0;
    if (want > this.phase && this.alive) {
      if (this.state === 'idle') this.beginPhaseShift(want);
      else this.phaseShiftPending = want;
      this.phase = want;
    }
  }

  protected onDeath(info: DamageInfo): void {
    this.graspTele?.dispose();
    for (const s of this.shockwaves) s.dispose();
    this.shockwaves = [];
    for (const a of this.adds) if (a.alive) a.receiveDamage({ amount: 99999, source: null, element: 'arcane' });
    this.world.projectiles.clear('enemy');
    super.onDeath(info);
    this.world.game.slowMotion(0.25, 1.4);
    this.world.game.cameraRig.addTrauma(0.9);
    this.world.game.audio.play('bossDeath');
    this.model.tomeActive.fill(false);
    this.deathFxTimer = 0;
    this.world.game.events.emit('boss:end', { boss: this });
  }

  protected animateDeath(dt: number, k: number): void {
    this.deathFxTimer -= dt;
    if (this.deathFxTimer <= 0 && k < 0.85) {
      this.deathFxTimer = 0.18;
      const c = tmp.set(this.position.x + rand(-1.5, 1.5), rand(0.5, 4.5), this.position.z + rand(-1.5, 1.5));
      this.world.fx.flash(c, pick([CORRUPTION.glow, CORRUPTION.glowHot, 0xffffff]), rand(2, 4), 0.3, 2.4);
      this.world.fx.burst(c, { count: 18, color: CORRUPTION.glow, speed: 6, size: 0.3, life: 0.6, shape: Shape.Sparkle });
      this.world.game.audio.play('enemyHit', { pitch: rand(0.5, 0.8) });
    }
    this.rise = Math.max(0, 0.5 - k);
    this.model.handGoals[0].set(-2.4, 0.2, 1.2);
    this.model.handGoals[1].set(2.4, 0.2, 1.2);
    this.animate(dt);
    if (k >= 0.99 && this.onDefeated) {
      const cb = this.onDefeated;
      this.onDefeated = null;
      cb(this);
    }
  }

  protected animate(dt: number): void {
    this.model.update(dt, {
      rise: this.rise,
      hurt: this.flash,
      phase: this.phase,
      speed: Math.hypot(this.velocity.x, this.velocity.z),
    });
  }

  dispose(): void {
    for (const s of this.shockwaves) s.dispose();
    this.graspTele?.dispose();
    super.dispose();
  }
}

export const ArchivistDef: BossDef = {
  id: 'archivist',
  name: 'The Archivist',
  title: 'Keeper of the Drowned Index',
  create: (_world, pos) => new Archivist(pos),
};
