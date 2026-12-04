/**
 * Summon cinematic: a three-shot camera sequence at the Astral Altar.
 *
 *   1. Invocation  low dolly toward the altar; rune circles bloom, pylons fire beams into the
 *                  portal, the world dims and motes stream inward.
 *   2. Ascension   worm's-eye orbit under the portal; an energy core swells while lightning
 *                  arcs in from the pylons. A hero pull "cracks" from azure to gold here.
 *   3. Release     cut wide; the core detonates into a pillar of light with a white-out flash,
 *                  radial blur, FOV punch and shake.
 *
 * The cinematic owns the camera and the post pulse only while it plays: the host view calls
 * `apply(dt)` after placing its own camera each frame. Tapping calls `skip()`, which fast-forwards.
 */
import * as THREE from 'three';
import { Ease, type Clock } from '../core/tween';
import type { Fx, OrbHandle } from '../render/vfx/effects';
import type { PostPulse } from '../render/post';
import { audio } from '../audio/audio';

export interface SummonHost {
  readonly camera: THREE.PerspectiveCamera;
  readonly fx: Fx;
  readonly clock: Clock;
  readonly pulse: PostPulse;
  /** world position of the altar floor centre */
  readonly altar: THREE.Vector3;
  /** height of the portal ring centre above the altar floor */
  readonly portalY: number;
  /** pylon crystal tips the convergence beams start from (falls back to a ring) */
  pylons?(): THREE.Vector3[];
  /** portal ring spin speed */
  setPortalSpeed?(v: number): void;
}

export type SummonTier = 'none' | 'hero';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const AZURE = 0x7ff3ff, AZURE2 = 0x5cb4ff, GOLD = 0xffd36a, ROSE = 0xff58d2, WHITE = 0xffffff;
const PRISM = [0xff6fd0, 0xffd76a, 0x6fe6ff, 0xa46cf5];

export class SummonCinematic {
  active = false;
  private pos = V();
  private look = V();
  private roll = 0;
  private fov = 36;
  private fovKick = 0;
  private baseFov = 36;
  private trauma = 0;
  private t = 0;
  private skipped = false;

  constructor(private readonly h: SummonHost) {}

  /** fast-forward the rest of the sequence */
  skip(): void {
    if (this.active && !this.skipped) {
      this.skipped = true;
      this.h.clock.timeScale = 4;
    }
  }

  /** Override the host camera; call after the view placed its own camera this frame. */
  apply(dt: number): void {
    if (!this.active) return;
    const cam = this.h.camera;
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - dt * 0.8);
    const s = this.trauma * this.trauma;
    const t = this.t;
    cam.position.set(
      this.pos.x + (Math.sin(t * 31.7) * 0.6 + Math.sin(t * 17.3) * 0.4) * s * 0.22,
      this.pos.y + (Math.sin(t * 27.1 + 1.3) * 0.6 + Math.sin(t * 13.9) * 0.4) * s * 0.18,
      this.pos.z,
    );
    cam.lookAt(this.look);
    cam.rotateZ(this.roll + Math.sin(t * 23.3 + 0.7) * s * 0.05);
    this.fovKick *= Math.exp(-dt * 5);
    const fov = this.fov + this.fovKick;
    if (Math.abs(cam.fov - fov) > 1e-3) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    const p = this.h.pulse;
    p.flash *= Math.exp(-dt * 3.2);
    p.radial *= Math.exp(-dt * 4);
    p.chroma *= Math.exp(-dt * 4);
  }

  private shot(dur: number, from: [THREE.Vector3, THREE.Vector3], to: [THREE.Vector3, THREE.Vector3], o: { roll?: [number, number]; fov?: [number, number]; ease?: (t: number) => number } = {}): Promise<void> {
    const [p0, l0] = from, [p1, l1] = to;
    const r = o.roll ?? [0, 0], f = o.fov ?? [this.fov, this.fov];
    return this.h.clock.tween(dur, (k) => {
      this.pos.lerpVectors(p0, p1, k);
      this.look.lerpVectors(l0, l1, k);
      this.roll = r[0] + (r[1] - r[0]) * k;
      this.fov = f[0] + (f[1] - f[0]) * k;
    }, o.ease ?? Ease.inOutSine);
  }

  private ramp(dur: number, fn: (k: number) => void, ease = Ease.linear): Promise<void> {
    return this.h.clock.tween(dur, fn, ease);
  }

  /** Play the full sequence; `onBurst` fires at the detonation (for the sound cue). */
  async play(tier: SummonTier, onBurst?: () => void): Promise<void> {
    const { fx, clock, pulse, altar } = this.h;
    const cam = this.h.camera;
    this.active = true;
    this.skipped = false;
    this.t = 0;
    this.trauma = 0;
    this.fovKick = 0;
    this.baseFov = cam.fov;
    this.fov = cam.fov;
    this.pos.copy(cam.position);
    this.look.copy(cam.getWorldDirection(V()).multiplyScalar(10).add(cam.position));
    const hero = tier === 'hero';
    const A = altar.clone();
    const P = A.clone().add(V(0, this.h.portalY, 0));
    const floor = A.clone().add(V(0, 0.02, 0));
    const pylons = this.h.pylons?.() ?? Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2;
      return A.clone().add(V(Math.cos(a) * 2.5, 2.6, Math.sin(a) * 2.5));
    });
    const live: OrbHandle[] = [];
    const offs: (() => void)[] = [];
    let col = AZURE;
    try {
      // ---------------------------------------------------------------- 1. invocation
      const c1 = fx.circle(floor, col, 2.3, 0, true);
      live.push(c1);
      audio.sfx('portal');
      offs.push(clock.onFrame((dt) => {
        if (Math.random() < dt * 40) fx.converge(P, col, 3.6, 2, 0.6);
      }));
      this.h.setPortalSpeed?.(2);
      const beams = (async () => {
        for (let i = 0; i < pylons.length; i++) {
          await clock.wait(0.14);
          fx.beam(pylons[i], P, i % 2 ? ROSE : col, 0.12, 0.5);
          fx.sparks(pylons[i], col, 6);
        }
      })();
      const dim = this.ramp(1.3, (k) => { pulse.dim = 0.55 * k; this.h.setPortalSpeed?.(2 + k * 6); });
      await this.shot(1.35,
        [A.clone().add(V(2.4, 1.2, 7.6)), A.clone().add(V(0, 1.5, 0))],
        [A.clone().add(V(1.1, 0.85, 5.4)), A.clone().add(V(0, 1.9, 0))],
        { roll: [-0.02, -0.05], fov: [40, 36] });
      await Promise.all([beams, dim]);

      // ---------------------------------------------------------------- 2. ascension
      const core = fx.orb(P, col, 0.25, { core: 0xffffff, opacity: 0.7 });
      live.push(core);
      const c2 = fx.circle(P.clone().add(V(0, -0.02, 0)), ROSE, 1.2, 0, true);
      live.push(c2);
      let arcT = 0;
      const arcs = clock.onFrame((dt) => {
        arcT -= dt;
        if (arcT <= 0) {
          arcT = 0.12 + Math.random() * 0.08;
          const src = pylons[(Math.random() * pylons.length) | 0];
          fx.lightning(src, P, Math.random() < 0.5 ? col : WHITE, 0.22);
        }
      });
      fx.ring(floor, col, 0.4, 3.2, 0.6);
      const grow = this.ramp(1.05, (k) => {
        core.mesh.scale.setScalar(1 + k * 2.6);
        this.trauma = Math.max(this.trauma, 0.12 + k * 0.3);
        this.h.setPortalSpeed?.(8 + k * 10);
      }, Ease.inQuad);
      const orbit = this.shot(1.05,
        [A.clone().add(V(-2.0, 0.45, 3.8)), P.clone().add(V(0, -0.3, 0))],
        [A.clone().add(V(1.8, 0.6, 3.9)), P.clone().add(V(0, 0.1, 0))],
        { roll: [0.06, -0.04], fov: [44, 40] });
      // a hero pull cracks the azure core open into gold mid-orbit
      await clock.wait(0.5);
      if (hero) {
        audio.sfx('rarityUp');
        col = GOLD;
        pulse.flash = 0.55;
        pulse.flashColor.set(GOLD);
        pulse.chroma = 3;
        this.fovKick = 4;
        this.trauma = 0.55;
        fx.shock(P, GOLD, 2.4, 0.35);
        fx.ring(floor, GOLD, 0.3, 3.6, 0.55);
        fx.burst(P, GOLD, 40, 6, 0.3, ROSE);
        fx.light(P, GOLD, 26, 0.6);
        const goldCore = fx.orb(P, GOLD, 0.25, { core: 0xffffff, opacity: 0.8 });
        goldCore.mesh.scale.copy(core.mesh.scale);
        live.push(goldCore);
        core.mesh.visible = false;
        void this.ramp(0.55, (k) => goldCore.mesh.scale.setScalar(core.mesh.scale.x * (1 + 0.15 * k)));
        PRISM.forEach((c, i) => void clock.wait(i * 0.07).then(() => fx.ring(floor, c, 0.5, 2.4 + i * 0.5, 0.5)));
      }
      offs.push(arcs);
      await Promise.all([grow, orbit]);
      for (const off of offs.splice(0)) off();

      // ---------------------------------------------------------------- 3. release
      this.pos.copy(A.clone().add(V(0.9, 2.4, 9.8)));
      this.look.copy(A.clone().add(V(0, 2.3, 0)));
      this.roll = 0;
      this.fov = 38;
      for (const l of live) l.remove();
      live.length = 0;
      onBurst?.();
      audio.sfx('summonBurst');
      audio.sfx('pillar', { volume: 0.8 });
      pulse.flash = 1;
      pulse.flashColor.set(hero ? 0xfff2d0 : 0xe8fbff);
      pulse.radial = 0.3;
      pulse.chroma = 4;
      this.fovKick = 9;
      this.trauma = 0.95;
      fx.pillar(A, col, 1.9, 18, 1.3);
      fx.nova(P, col, 3.2, WHITE);
      fx.flare(P, WHITE, 14, 0.6);
      fx.burst(P, col, 90, 11, 0.4, hero ? ROSE : AZURE2);
      if (hero) PRISM.forEach((c, i) => fx.ring(floor, c, 0.4, 4 + i * 0.8, 0.7 + i * 0.08));
      this.h.setPortalSpeed?.(0.5);
      void this.ramp(0.8, (k) => { pulse.dim = 0.55 * (1 - k); });
      await this.shot(0.75,
        [this.pos.clone(), this.look.clone()],
        [A.clone().add(V(0.6, 2.9, 10.6)), A.clone().add(V(0, 2.0, 0))],
        { fov: [38, 36], ease: Ease.outCubic });
    } finally {
      for (const off of offs) off();
      for (const l of live) l.remove();
      this.active = false;
      clock.timeScale = 1;
      pulse.dim = 0;
      pulse.chroma = 0;
      pulse.radial = 0;
      // let any remaining flash fade out instead of freezing once apply() stops decaying it
      const f0 = pulse.flash;
      if (f0 > 0.01) void clock.tween(0.35, (k) => { pulse.flash = f0 * (1 - k); }, Ease.linear, false);
      else pulse.flash = 0;
      cam.fov = this.baseFov;
      cam.updateProjectionMatrix();
    }
  }
}
