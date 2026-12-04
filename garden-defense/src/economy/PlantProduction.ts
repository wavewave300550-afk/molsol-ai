import {
  AdditiveBlending,
  type Camera,
  DoubleSide,
  Object3D,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  Vector3,
} from "three";
import type { SfxName } from "../audio/sfx.ts";
import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";
import type { System } from "../core/System.ts";
import { ParticlePool } from "../effects/ParticlePool.ts";
import type { PlacedPlant, PlantSystem } from "../plants/PlantSystem.ts";
import type { BloomBuds } from "./BloomBuds.ts";
import { glowMap } from "./budArt.ts";

export interface PlantProductionOptions {
  plants: PlantSystem;
  buds: BloomBuds;
  events: EventBus<GameEvents>;
  /** Scene group for the golden sparkles. */
  layer: Object3D;
  /** Faces the light pulses at the camera. */
  camera?: Camera;
  audio?: { play(name: SfxName, options?: { pitch?: number; volume?: number; pan?: number }): boolean };
  random?: () => number;
}

interface ProducerState {
  /** Seconds into the current production cycle. */
  clock: number;
  /** Seconds until a released bud emerges from the plant, or null. */
  emerging: number | null;
  /** Seconds since the last charging sparkle. */
  sparkle: number;
  produced: number;
}

interface Pulse {
  mesh: Mesh;
  material: MeshBasicMaterial;
  age: number;
  size: number;
}

const GOLD = [0xffd45a, 0xffbe3d, 0xfff0a8, 0xffa632] as const;
const PULSE_LIFE = 0.6;
const _origin = new Vector3();
const _v = new Vector3();
const _p = new Vector3();

/** A four-pointed twinkle. */
function glintGeometry(): ShapeGeometry {
  const s = new Shape();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = i % 2 === 0 ? 1 : 0.22;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new ShapeGeometry(s);
}

/**
 * Energy-producing plants (any species with `production`). Each one runs its
 * own cycle while it is grown and standing: for the last `charge` seconds of
 * every `interval` it glows brighter and brighter (golden motes rise around
 * it), then it releases its light and a Bloom bud worth `amount` hops out of
 * it to hover beside it, ready to be collected.
 *
 * Nothing here runs while the game is paused (the system simply isn't
 * updated), so a paused garden never loses or gains a beat. A plant that is
 * eaten mid-cycle loses its unfinished charge.
 */
export class PlantProduction implements System {
  private readonly o: PlantProductionOptions;
  private readonly states = new Map<number, ProducerState>();
  private readonly motes: ParticlePool;
  private readonly glints: ParticlePool;
  private readonly pulses: Pulse[] = [];
  private nextPulse = 0;
  private readonly random: () => number;
  /** Lower to thin the sparkles out (0..1). */
  density = 1;
  /** Running totals, for tests and diagnostics. */
  readonly stats = { releases: 0, energy: 0 };

  constructor(options: PlantProductionOptions) {
    this.o = options;
    this.random = options.random ?? Math.random;
    const glow = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.motes = new ParticlePool(new IcosahedronGeometry(1, 1), glow, 140);
    this.motes.mesh.name = "production-motes";
    this.motes.mesh.renderOrder = 9;
    const glintMaterial = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: DoubleSide });
    this.glints = new ParticlePool(glintGeometry(), glintMaterial, 48);
    this.glints.mesh.name = "production-glints";
    this.glints.mesh.renderOrder = 9;
    options.layer.add(this.motes.mesh, this.glints.mesh);
    const plane = new PlaneGeometry(1, 1);
    for (let i = 0; i < 6; i++) {
      const material = new MeshBasicMaterial({
        map: glowMap(),
        color: 0xffc65a,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new Mesh(plane, material);
      mesh.name = "production-pulse";
      mesh.visible = false;
      mesh.renderOrder = 7;
      options.layer.add(mesh);
      this.pulses.push({ mesh, material, age: PULSE_LIFE, size: 1 });
    }
  }

  /** Seconds until a plant's next release (null for plants that don't produce). */
  timeToRelease(plant: PlacedPlant): number | null {
    const production = plant.species.production;
    if (!production) return null;
    const state = this.states.get(plant.id);
    return production.interval - (state?.clock ?? 0);
  }

  update(dt: number): void {
    for (const plant of this.o.plants.plants) {
      const production = plant.species.production;
      if (!production) continue;
      let state = this.states.get(plant.id);
      if (!state) {
        state = { clock: 0, emerging: null, sparkle: 0, produced: 0 };
        this.states.set(plant.id, state);
      }
      if (plant.health.dead || plant.model.dying) {
        state.emerging = null;
        continue;
      }
      // The cycle starts once the plant has finished sprouting.
      if (!plant.model.ready) {
        plant.model.setEnergy(0);
        continue;
      }
      // A release already under way finishes first...
      if (state.emerging !== null) {
        state.emerging -= dt;
        if (state.emerging <= 0) this.release(plant, state, production.amount);
      }
      // ...then the cycle advances. Overshoot carries, so the rhythm holds at any frame rate.
      state.clock += dt;
      if (state.clock >= production.interval) {
        state.clock -= production.interval;
        // The light bursts out after the plant's own wind-up (its lantern opening).
        state.emerging = plant.model.produce() - state.clock;
        if (state.emerging <= 0) this.release(plant, state, production.amount);
      }
      const charge = Math.max(0.001, production.charge);
      const level = Math.min(1, Math.max(0, (state.clock - (production.interval - charge)) / charge));
      plant.model.setEnergy(level);
      if (level > 0) this.chargeSparkles(plant, state, level, dt);
    }
    this.forgetGone();
    this.motes.update(dt);
    this.glints.update(dt);
    this.updatePulses(dt);
  }

  /** The plant lets its light go: a burst of gold, a pulse of light, a sound, and a bud hops out. */
  private release(plant: PlacedPlant, state: ProducerState, amount: number): void {
    state.emerging = null;
    state.produced++;
    if (!plant.model.getProduceOrigin(_origin)) _origin.copy(plant.tile.center).add(_v.set(0, 0.9, 0));
    const center = plant.tile.center;
    this.o.buds.release(_origin, { value: amount, near: { x: center.x, z: center.z } });
    this.stats.releases++;
    this.stats.energy += amount;
    this.burst(_origin);
    this.o.audio?.play("lanternRelease", { pan: Math.max(-0.7, Math.min(0.7, center.x / 12)) });
    this.o.events.emit("plant:produced", { plantId: plant.id, speciesId: plant.species.id, row: plant.tile.row, amount });
  }

  /** Golden motes drifting up around a plant as its light builds, more and more of them. */
  private chargeSparkles(plant: PlacedPlant, state: ProducerState, level: number, dt: number): void {
    state.sparkle += dt * this.density;
    const every = 0.28 - 0.2 * level;
    if (state.sparkle < every) return;
    state.sparkle = 0;
    if (!plant.model.getProduceOrigin(_origin)) return;
    const a = this.random() * Math.PI * 2;
    const r = 0.25 + this.random() * 0.3;
    this.motes.emit({
      position: _p.set(_origin.x + Math.cos(a) * r, _origin.y + 0.1 + this.random() * 0.5, _origin.z + Math.sin(a) * r),
      velocity: _v.set(-Math.sin(a) * 0.25, 0.45 + this.random() * 0.4, Math.cos(a) * 0.25),
      color: GOLD[Math.floor(this.random() * GOLD.length)]!,
      size: 0.018 + this.random() * 0.02 + level * 0.012,
      life: 0.9 + this.random() * 0.5,
      gravity: -0.15,
      drag: 0.6,
    });
  }

  private burst(at: Vector3): void {
    const n = Math.max(6, Math.round(22 * this.density));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.random() * 0.4;
      const out = 1.3 + this.random() * 1.5;
      this.motes.emit({
        position: at,
        velocity: _v.set(Math.cos(a) * out, 0.6 + this.random() * 1.8, Math.sin(a) * out),
        color: GOLD[i % GOLD.length]!,
        size: 0.03 + this.random() * 0.03,
        life: 0.55 + this.random() * 0.45,
        gravity: 1.6,
        drag: 2.2,
      });
    }
    const glints = Math.max(2, Math.round(6 * this.density));
    for (let i = 0; i < glints; i++) {
      const a = this.random() * Math.PI * 2;
      this.glints.emit({
        position: _p.set(at.x + Math.cos(a) * 0.2, at.y + 0.15 + this.random() * 0.35, at.z + Math.sin(a) * 0.2),
        velocity: _v.set(Math.cos(a) * 0.5, 0.5 + this.random() * 0.6, Math.sin(a) * 0.5),
        color: i % 2 === 0 ? 0xffffff : 0xfff0a8,
        size: 0.09 + this.random() * 0.06,
        life: 0.45 + this.random() * 0.3,
        drag: 1.5,
        spin: 5,
        endSize: 0,
      });
    }
    const pulse = this.pulses[this.nextPulse]!;
    this.nextPulse = (this.nextPulse + 1) % this.pulses.length;
    pulse.mesh.position.copy(at).add(_v.set(0, 0.25, 0));
    pulse.age = 0;
    pulse.size = 1.3;
    pulse.mesh.visible = true;
  }

  private updatePulses(dt: number): void {
    const camera = this.o.camera;
    for (const p of this.pulses) {
      if (!p.mesh.visible) continue;
      p.age += dt;
      const t = p.age / PULSE_LIFE;
      if (t >= 1) {
        p.mesh.visible = false;
        continue;
      }
      if (camera) p.mesh.quaternion.copy(camera.quaternion);
      p.mesh.scale.setScalar(p.size * (0.45 + 0.75 * Math.sqrt(t)));
      p.material.opacity = (1 - t) * (1 - t) * 0.6;
    }
  }

  private forgetGone(): void {
    if (this.states.size <= this.o.plants.plants.length) return;
    const ids = new Set(this.o.plants.plants.map((p) => p.id));
    for (const id of this.states.keys()) if (!ids.has(id)) this.states.delete(id);
  }

  /** Back to a fresh field: no cycles running, no sparkles. */
  reset(): void {
    this.states.clear();
    this.motes.clear();
    this.glints.clear();
    for (const p of this.pulses) p.mesh.visible = false;
    this.stats.releases = 0;
    this.stats.energy = 0;
  }

  dispose(): void {
    this.reset();
    for (const mesh of [this.motes.mesh, this.glints.mesh, ...this.pulses.map((p) => p.mesh)]) {
      mesh.removeFromParent();
    }
    this.motes.mesh.geometry.dispose();
    this.glints.mesh.geometry.dispose();
    this.pulses[0]?.mesh.geometry.dispose();
    for (const p of this.pulses) p.material.dispose();
  }
}
