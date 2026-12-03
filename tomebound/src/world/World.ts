import * as THREE from 'three';
import type { Game } from '../core/Game';
import type { Entity } from '../entities/Entity';
import type { Player } from '../entities/Player';
import type { Team } from '../content/types';
import { Effects } from '../fx/Effects';
import { TelegraphSystem } from '../fx/Telegraphs';
import { ProjectileSystem } from '../combat/Projectiles';
import { Combat } from '../combat/Combat';
import { CollisionMap } from './CollisionMap';
import { FlowField } from './FlowField';
import { LightPool } from '../render/LightPool';
import { disposeObject } from '../render/materials';

interface ScheduledTask {
  t: number;
  fn: () => void;
  owner: Entity | null;
}

const tmp = new THREE.Vector3();

/**
 * A playable space (the hub or a dungeon). Owns the scene graph, entities and
 * every gameplay system that runs inside it. Subclasses build the level and
 * add their own rules (encounters, portals) in `onUpdate`.
 */
export abstract class World {
  readonly scene = new THREE.Scene();
  readonly entities: Entity[] = [];
  player!: Player;
  collision!: CollisionMap;
  flow!: FlowField;
  lights!: LightPool;
  readonly fx: Effects;
  readonly telegraphs = new TelegraphSystem();
  readonly projectiles: ProjectileSystem;
  readonly combat: Combat;
  sun!: THREE.DirectionalLight;
  /** Soft light carried by the player's grimoire. */
  playerLight!: THREE.PointLight;
  time = 0;
  /** Camera zoom multiplier requested by the world (boss arenas zoom out). */
  cameraZoom = 1;
  private tasks: ScheduledTask[] = [];
  private sunOffset = new THREE.Vector3(-8, 18, 6);
  abstract readonly kind: 'hub' | 'dungeon';
  abstract readonly displayName: string;
  readonly subtitle: string = '';

  constructor(readonly game: Game) {
    this.fx = new Effects(game.quality.settings.maxParticles);
    this.fx.density = game.quality.settings.particleDensity;
    this.projectiles = new ProjectileSystem(this);
    this.combat = new Combat(this);
    this.scene.add(this.fx.group, this.telegraphs.group, this.projectiles.group);
  }

  /** Create level geometry, lighting, collision and the player. */
  abstract build(): void;

  /** Floating name plates the UI shows above points of interest. */
  pointsOfInterest(): { pos: THREE.Vector3; title: string; subtitle?: string }[] {
    return [];
  }

  /** Per-world rules (portals, encounters, bosses). */
  protected onUpdate(_dt: number): void {}

  /** Standard lighting rig: hemisphere fill, shadow-casting key light, pools. */
  protected setupLighting(opts: {
    sky: number;
    ground: number;
    ambient: number;
    sunColor: number;
    sunIntensity: number;
    sunOffset?: THREE.Vector3;
    staticLights: number;
    fxLights: number;
  }): void {
    const q = this.game.quality.settings;
    const hemi = new THREE.HemisphereLight(opts.sky, opts.ground, opts.ambient);
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight(opts.sunColor, opts.sunIntensity);
    if (opts.sunOffset) this.sunOffset.copy(opts.sunOffset);
    this.sun.castShadow = q.shadows;
    this.sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
    const s = this.sun.shadow.camera;
    s.left = -20;
    s.right = 20;
    s.top = 20;
    s.bottom = -20;
    s.near = 1;
    s.far = 70;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    this.lights = new LightPool(this.scene, Math.min(opts.staticLights, q.maxPoolLights), opts.fxLights);
    this.fx.lights = this.lights;
    this.playerLight = new THREE.PointLight(0x9fd8ff, 0, 9, 2);
    this.scene.add(this.playerLight);
  }

  add<T extends Entity>(e: T): T {
    this.entities.push(e);
    e.init(this);
    return e;
  }

  /** Run `fn` after `delay` seconds of world time (cancelled if owner dies). */
  schedule(delay: number, fn: () => void, owner: Entity | null = null): void {
    this.tasks.push({ t: this.time + delay, fn, owner });
  }

  update(dt: number): void {
    this.time += dt;
    if (this.tasks.length) {
      const due = this.tasks.filter((t) => t.t <= this.time);
      if (due.length) {
        this.tasks = this.tasks.filter((t) => t.t > this.time);
        for (const t of due) if (!t.owner || (t.owner.alive && !t.owner.removed)) t.fn();
      }
    }
    if (this.player) this.flow.update(this.player.position.x, this.player.position.z);
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (!e.removed) e.update(dt);
    }
    this.separate();
    this.projectiles.update(dt);
    this.telegraphs.update(dt);
    this.onUpdate(dt);
    this.fx.camera = this.game.cameraRig.camera;
    this.fx.update(dt);
    if (this.player) {
      this.lights.update(dt, this.player.position);
      this.updateSun();
    }
    // sweep removed entities
    let w = 0;
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (e.removed) e.dispose();
      else this.entities[w++] = e;
    }
    this.entities.length = w;
  }

  /** Keep the shadow frustum centred on the player, snapped to texels. */
  private updateSun(): void {
    const p = this.player.position;
    const q = this.game.quality.settings;
    const texel = 40 / q.shadowMapSize;
    const cx = Math.round(p.x / texel) * texel;
    const cz = Math.round(p.z / texel) * texel;
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(cx + this.sunOffset.x, this.sunOffset.y, cz + this.sunOffset.z);
  }

  /** Soft circle separation between solid entities, weighted by mass. */
  private separate(): void {
    const list = this.entities;
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const a = list[i];
      if (!a.solid || !a.alive) continue;
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        if (!b.solid || !b.alive) continue;
        if (a.team === b.team && a.team === 'player') continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const r = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r || d2 < 1e-8) continue;
        if (!this.canCollide(a, b)) continue;
        const d = Math.sqrt(d2);
        const overlap = r - d;
        const nx = dx / d;
        const nz = dz / d;
        const wa = b.mass / (a.mass + b.mass);
        const wb = a.mass / (a.mass + b.mass);
        tmp.set(a.position.x - nx * overlap * wa, 0, a.position.z - nz * overlap * wa);
        a.position.x = tmp.x;
        a.position.z = tmp.z;
        b.position.x += nx * overlap * wb;
        b.position.z += nz * overlap * wb;
        this.collision.resolveCircle(a.position, a.radius);
        this.collision.resolveCircle(b.position, b.radius);
      }
    }
  }

  /** Hook for pass-through rules (e.g. the dodging player ghosts through enemies). */
  protected canCollide(a: Entity, b: Entity): boolean {
    const p = this.player as Entity;
    if ((a === p || b === p) && this.player.isDodging) return false;
    return true;
  }

  /**
   * Pick the best target for auto-aim: hostiles in range, scored by distance
   * and by how close they are to the preferred direction.
   */
  findTarget(team: Team, from: THREE.Vector3, dir: THREE.Vector3 | null, range: number, maxAngle = Math.PI): Entity | null {
    let best: Entity | null = null;
    let bestScore = Infinity;
    for (const e of this.entities) {
      if (!e.alive || !e.targetable || e.team === team || e.team === 'neutral') continue;
      const dx = e.position.x - from.x;
      const dz = e.position.z - from.z;
      const d = Math.hypot(dx, dz);
      if (d > range + e.radius) continue;
      let angle = 0;
      if (dir && d > 1e-3) {
        const c = (dx * dir.x + dz * dir.z) / d;
        angle = Math.acos(Math.max(-1, Math.min(1, c)));
        if (angle > maxAngle) continue;
      }
      if (!this.collision.lineOfSight(from.x, from.z, e.position.x, e.position.z)) continue;
      const score = d * (1 + angle * 1.4);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  countAlive(team: Team): number {
    let n = 0;
    for (const e of this.entities) if (e.alive && e.team === team && !e.removed) n++;
    return n;
  }

  /** Spawn one of every pooled effect so their shaders get compiled too. */
  private warmPools(): void {
    const p = new THREE.Vector3(0, -40, 0);
    const q = new THREE.Vector3(1, -40, 0);
    this.fx.burst(p, { count: 2, color: 0xffffff });
    this.fx.burst(p, { count: 2, color: 0xffffff, additive: false });
    this.fx.ring(p, 0xffffff, 1);
    this.fx.flash(p, 0xffffff, 1);
    this.fx.beam(p, q, 0xffffff, 0.3);
    this.fx.runeCircle(p, 0xffffff, 1);
    this.telegraphs.circle(p, 1, 0.5);
    this.projectiles.spawn({
      team: 'neutral',
      source: null,
      position: p,
      direction: new THREE.Vector3(1, 0, 0),
      speed: 0,
      damage: 0,
      radius: 0.1,
      life: 0.5,
      element: 'arcane',
      style: { color: 0xffffff, core: 0xffffff, size: 0.2, glowSize: 1, trailWidth: 0.2, trailSegments: 8, sparkleRate: 0, impact: 0 },
    });
  }

  /**
   * Compile every shader that will be used (level, pooled effects and the
   * given extra models) so the first spell or enemy never hitches. Uses
   * parallel compilation where the browser supports it.
   */
  async prewarm(renderer: THREE.WebGLRenderer, camera: THREE.Camera, extra: THREE.Object3D[] = []): Promise<void> {
    const holder = new THREE.Group();
    for (const o of extra) holder.add(o);
    this.scene.add(holder);
    this.warmPools();
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    try {
      if (typeof renderer.compileAsync === 'function') await renderer.compileAsync(this.scene, camera);
      else renderer.compile(this.scene, camera);
    } catch {
      renderer.compile(this.scene, camera);
    } finally {
      for (const o of hidden) o.visible = false;
      holder.removeFromParent();
      for (const o of extra) disposeObject(o);
      this.projectiles.clear();
      this.telegraphs.clear();
      this.fx.clear();
    }
  }

  dispose(): void {
    for (const e of this.entities) e.dispose();
    this.entities.length = 0;
    this.tasks = [];
    this.projectiles.dispose();
    this.fx.dispose();
    this.telegraphs.dispose();
    this.lights?.dispose();
    disposeObject(this.scene);
    this.scene.clear();
  }
}
