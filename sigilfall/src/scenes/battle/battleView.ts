/**
 * BattleView: the 3D battlefield. Owns environment, miniatures, camera rig and effects.
 * Pure presentation — the BattleController drives it from engine events.
 */
import * as THREE from 'three';
import type { BattleUnit } from '../../battle/types';
import type { EnvTheme } from '../../data/campaign';
import { Clock, Ease, lerp } from '../../core/tween';
import { buildEnvironment, type Environment } from '../../render/environment';
import { newPulse, type Grade } from '../../render/post';
import type { View } from '../../render/stage';
import { Fx, magicCircleTexture } from '../../render/vfx/effects';
import { UnitView } from './unitView';

const HERO_SLOTS: [number, number][] = [
  [-2.35, -1.2], [-2.35, 1.2],
  [-4.75, -2.3], [-4.75, 0], [-4.75, 2.3],
];
const HERO_YAW = Math.PI / 2 - 0.38;
const ZERO = new THREE.Vector3();
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export interface ShotOpts {
  /** keep dollying at this velocity (units/s) after arriving */
  drift?: THREE.Vector3;
  lookDrift?: THREE.Vector3;
  /** dutch angle (radians) */
  roll?: number;
  /** field-of-view multiplier */
  fov?: number;
}
const ENEMY_YAW = -Math.PI / 2 + 0.38;

export class BattleView implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 220);
  readonly clock = new Clock();
  readonly fx: Fx;
  readonly env: Environment;
  readonly units = new Map<number, UnitView>();
  w = 1;
  h = 1;
  paused = false;
  private ringTex: THREE.Texture;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private basePos = new THREE.Vector3();
  private baseLook = new THREE.Vector3();
  private camMode: 'base' | 'free' = 'base';
  private dimLevel = 0;
  private raycaster = new THREE.Raycaster();
  private castLight: THREE.PointLight;
  private time = 0;

  constructor(theme: EnvTheme, private layer: HTMLElement, readonly flashEl: HTMLElement) {
    this.env = buildEnvironment(theme);
    this.scene.add(this.env.group);
    this.scene.fog = new THREE.Fog(0, 1, 2);
    this.applyFog();
    this.fx = new Fx(this.scene, this.clock, this.camera);
    this.ringTex = selectionRingTexture();
    this.castLight = new THREE.PointLight(0xffffff, 0, 7, 1.5);
    this.scene.add(this.castLight);
    this.resize(window.innerWidth, window.innerHeight);
    this.camPos.copy(this.basePos);
    this.camLook.copy(this.baseLook);
  }

  private applyFog(): void {
    const fog = this.scene.fog as THREE.Fog;
    const f = this.env.fog;
    fog.color.setHex(f.color);
    fog.near = f.near;
    fog.far = f.far;
    this.scene.environment = this.env.envMap;
    this.scene.environmentIntensity = this.env.envIntensity;
  }

  // ------------------------------------------------------------------ layout
  slotPos(side: 'hero' | 'enemy', slot: number, isBoss = false): THREE.Vector3 {
    if (isBoss && side === 'enemy') return new THREE.Vector3(2.85, 0, 0);
    const [x, z] = HERO_SLOTS[slot] ?? [0, 0];
    return new THREE.Vector3(side === 'hero' ? x : -x, 0, z);
  }

  sideCenter(side: 'hero' | 'enemy'): THREE.Vector3 {
    return new THREE.Vector3(side === 'hero' ? -3.4 : 3.4, 0, 0);
  }

  addUnit(u: BattleUnit): UnitView {
    const v = new UnitView(u, this.clock, this.layer, this.ringTex);
    v.place(this.slotPos(u.side, u.slot, u.isBoss), u.side === 'hero' ? HERO_YAW : ENEMY_YAW);
    this.scene.add(v.group);
    this.units.set(u.uid, v);
    return v;
  }

  removeUnit(uid: number): void {
    const v = this.units.get(uid);
    if (!v) return;
    v.dispose();
    this.units.delete(uid);
  }

  view(uid: number): UnitView | undefined {
    return this.units.get(uid);
  }

  // ------------------------------------------------------------------ camera
  readonly pulse = newPulse();
  postActive?: boolean;
  /** camera roll (dutch angle) in radians, eased by cameraTo */
  private roll = 0;
  /** multiplier on the base field of view (zoom shots), eased by cameraTo */
  private fovMul = 1;
  private baseFov = 34;
  private fovKick = 0;
  private trauma = 0;
  private stopT = 0;
  private drift = new THREE.Vector3();
  private driftLook = new THREE.Vector3();
  private flashAmt = 0;
  private flashDur = 0.3;
  private camTween = 0;

  grade(): Partial<Grade> {
    return { ...this.env.grade, tilt: 0.3, tiltCenter: 0.42, tiltWidth: 0.3 };
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.baseFov = aspect < 1.5 ? 40 : 34;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    // frame the battle so the full width (±7.4) fits regardless of aspect
    const halfW = 6.9;
    const tanH = Math.tan(THREE.MathUtils.degToRad(this.baseFov / 2));
    const distW = halfW / (tanH * aspect);
    const dist = Math.max(11.6, distW);
    const pitch = 0.37;
    this.baseLook.set(0, 0.75, 0.55);
    this.basePos.set(0, this.baseLook.y + Math.sin(pitch) * dist, this.baseLook.z + Math.cos(pitch) * dist);
  }

  /**
   * Smoothly move the camera; resolves when done. `o.drift` keeps the camera slowly dollying
   * (units/s) once it arrives so holds never look frozen; `o.roll` / `o.fov` ease a dutch angle
   * and zoom multiplier.
   */
  cameraTo(pos: THREE.Vector3, look: THREE.Vector3, dur: number, ease: (t: number) => number = Ease.inOutCubic, o: ShotOpts = {}): Promise<void> {
    this.camMode = 'free';
    const id = ++this.camTween;
    const p0 = this.camPos.clone().add(this.drift), l0 = this.camLook.clone().add(this.driftLook);
    this.drift.set(0, 0, 0);
    this.driftLook.set(0, 0, 0);
    const r0 = this.roll, r1 = o.roll ?? 0;
    const f0 = this.fovMul, f1 = o.fov ?? 1;
    const driftV = o.drift?.clone() ?? null;
    const lookDrift = o.lookDrift?.clone() ?? null;
    return this.clock.tween(dur, (k) => {
      if (id !== this.camTween) return;
      this.camPos.lerpVectors(p0, pos, k);
      this.camLook.lerpVectors(l0, look, k);
      this.roll = r0 + (r1 - r0) * k;
      this.fovMul = f0 + (f1 - f0) * k;
    }, ease).then(() => {
      if (id !== this.camTween) return;
      this.driftVel.copy(driftV ?? ZERO);
      this.driftLookVel.copy(lookDrift ?? ZERO);
    });
  }
  private driftVel = new THREE.Vector3();
  private driftLookVel = new THREE.Vector3();

  async cameraHome(dur = 0.6): Promise<void> {
    await this.cameraTo(this.basePos, this.baseLook, dur, Ease.inOutCubic);
    this.camMode = 'base';
  }

  /** Heroic low-angle close-up on a unit (ultimate charge), slowly pushing in. */
  closeUp(u: UnitView, dur = 0.45): Promise<void> {
    const chest = u.chestWorld();
    const head = u.topWorld();
    const side = u.unit.side === 'hero' ? 1 : -1;
    const h = u.model.height;
    const dist = 1.9 + h * 0.85;
    const pos = chest.clone().add(new THREE.Vector3(side * dist * 0.62, -0.1 + h * 0.08, dist * 0.8));
    const look = V3().lerpVectors(chest, head, 0.45).add(new THREE.Vector3(side * 0.15, 0, 0));
    const push = V3().subVectors(look, pos).normalize().multiplyScalar(0.22);
    return this.cameraTo(pos, look, dur, Ease.outCubic, { roll: side * -0.05, drift: push });
  }

  /** Swing around a unit from the front to a 3/4 angle (cinematic reveal). */
  orbit(u: UnitView, dur = 0.8, from = -0.5, to = 0.55): Promise<void> {
    this.camMode = 'free';
    const id = ++this.camTween;
    this.drift.set(0, 0, 0); this.driftLook.set(0, 0, 0); this.driftVel.set(0, 0, 0); this.driftLookVel.set(0, 0, 0);
    const side = u.unit.side === 'hero' ? 1 : -1;
    const c = u.chestWorld();
    const h = u.model.height;
    const r = 2.2 + h * 0.9;
    const look0 = this.camLook.clone();
    const facing = u.group.rotation.y;
    return this.clock.tween(dur, (k) => {
      if (id !== this.camTween) return;
      const a = facing + (from + (to - from) * k) * side;
      this.camPos.set(c.x + Math.sin(a) * r, c.y + 0.1 + h * 0.1 - k * 0.1, c.z + Math.cos(a) * r);
      this.camLook.lerpVectors(look0, V3().copy(c).setY(c.y + h * 0.12), Math.min(1, k * 3));
    }, Ease.inOutSine);
  }

  /** Wide dramatic angle toward one side of the field. */
  wideOn(side: 'hero' | 'enemy', dur = 0.45): Promise<void> {
    const c = this.sideCenter(side);
    const s = side === 'enemy' ? -1 : 1;
    const pos = new THREE.Vector3(c.x + s * 4.4, 3.6, 8.4);
    const look = new THREE.Vector3(c.x - s * 0.3, 1.0, 0);
    return this.cameraTo(pos, look, dur, Ease.outCubic, { roll: s * 0.035, drift: new THREE.Vector3(-s * 0.35, 0.05, -0.25) });
  }

  /** Over-the-shoulder shot from behind an attacker toward the target side. */
  overShoulder(u: UnitView, side: 'hero' | 'enemy', dur = 0.4): Promise<void> {
    const c = this.sideCenter(side);
    const a = u.group.position;
    const dir = V3().subVectors(c, a).setY(0).normalize();
    const right = new THREE.Vector3(dir.z, 0, -dir.x);
    const pos = V3().copy(a).addScaledVector(dir, -2.6).addScaledVector(right, -1.3 * (u.unit.side === 'hero' ? -1 : 1)).setY(u.model.height * 0.9 + 0.7);
    pos.z += 2.2;
    const look = V3().lerpVectors(a, c, 0.75).setY(1.0);
    return this.cameraTo(pos, look, dur, Ease.outCubic, { drift: dir.clone().multiplyScalar(0.5) });
  }

  /**
   * Lean the camera in on an exchange between two units (normal attacks). `k` scales the
   * framing distance relative to the home shot (0.8 = 20% closer).
   */
  actionCam(a: UnitView, t: UnitView, k = 0.82, dur = 0.45): Promise<void> {
    const mid = V3().addVectors(a.group.position, t.group.position).multiplyScalar(0.5);
    // keep most of the home composition; slide toward the action and come a bit lower
    const look = V3(mid.x * 0.75, 0.95, mid.z * 0.5 + this.baseLook.z * 0.5);
    const off = V3().subVectors(this.basePos, this.baseLook).multiplyScalar(k);
    off.y *= 0.9;
    const pos = V3().addVectors(look, off);
    const s = a.unit.side === 'hero' ? 1 : -1;
    return this.cameraTo(pos, look, dur, Ease.outCubic, { roll: s * 0.015, drift: V3(s * 0.12, 0, -0.08) });
  }

  /** Trauma-based camera shake (positional + roll, smooth noise). */
  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount * 1.25);
    if (amount >= 0.3) this.punch(Math.min(0.09, amount * 0.12));
  }

  /** Brief zoom-in kick (fraction of the field of view). */
  punch(k = 0.05): void {
    this.fovKick = Math.max(this.fovKick, k);
  }

  /** Freeze-frame on impact (real seconds). */
  hitStop(dur = 0.06): void {
    this.stopT = Math.max(this.stopT, dur);
  }

  /** Radial zoom blur + chromatic split centred on a world point. */
  impulse(at: THREE.Vector3 | null, radial = 0.12, chroma = 2.5): void {
    if (at) {
      const p = this.project(at);
      this.pulse.radialCenter.set(p.x / Math.max(1, this.w), 1 - p.y / Math.max(1, this.h));
    } else this.pulse.radialCenter.set(0.5, 0.5);
    this.pulse.radial = Math.max(this.pulse.radial, radial);
    this.pulse.chroma = Math.max(this.pulse.chroma, chroma);
  }

  /** Full-screen colour flash (post-processed; DOM fallback when post is off). */
  flash(color: string | number = '#ffffff', strength = 0.8, dur = 0.35): void {
    if (this.postActive === false) {
      const el = this.flashEl;
      el.style.transition = 'none';
      el.style.background = typeof color === 'number' ? `#${color.toString(16).padStart(6, '0')}` : color;
      el.style.opacity = String(strength);
      void el.offsetWidth;
      el.style.transition = `opacity ${dur / Math.max(0.5, this.clock.timeScale)}s ease-out`;
      el.style.opacity = '0';
      return;
    }
    this.pulse.flashColor.set(color as THREE.ColorRepresentation);
    this.flashAmt = Math.min(1, strength * 0.85);
    this.flashDur = Math.max(0.08, dur);
  }

  /** Darken the world (0..1) for ultimates: lights dim and the grade crushes all but the brights. */
  dim(level: number, dur = 0.3): Promise<void> {
    const from = this.dimLevel;
    return this.clock.tween(dur, (k) => {
      this.dimLevel = lerp(from, level, k);
      const f = 1 - this.dimLevel * 0.55;
      this.env.sun.intensity = this.env.baseSun * f;
      this.env.hemi.intensity = this.env.baseHemi * (1 - this.dimLevel * 0.45);
    });
  }

  /** Coloured key light on a caster during ultimates. */
  spotlight(u: UnitView | null, color = 0xffffff, intensity = 30): void {
    if (!u) { this.castLight.intensity = 0; return; }
    const p = u.chestWorld();
    this.castLight.position.set(p.x + (u.unit.side === 'hero' ? 1.2 : -1.2), p.y + 1.2, p.z + 1.6);
    this.castLight.color.setHex(color);
    this.castLight.intensity = intensity;
  }

  // ------------------------------------------------------------------ input
  pick(clientX: number, clientY: number, rect: DOMRect, side: 'enemy' | 'hero' = 'enemy'): number | null {
    const x = ((clientX - rect.left) / rect.width) * 2 - 1;
    const y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const proxies: THREE.Object3D[] = [];
    for (const v of this.units.values()) if (!v.dead && v.unit.side === side) proxies.push(v.proxy);
    const hit = this.raycaster.intersectObjects(proxies, false)[0];
    if (hit) return hit.object.userData.uid as number;
    // generous fallback: nearest unit on screen within 70px
    let best: number | null = null, bestD = 70;
    const px = clientX - rect.left, py = clientY - rect.top;
    for (const v of this.units.values()) {
      if (v.dead || v.unit.side !== side) continue;
      const c = UnitView.project(v.chestWorld(), this.camera, rect.width, rect.height);
      const d = Math.hypot(c.x - px, c.y - py);
      if (d < bestD) { bestD = d; best = v.uid; }
    }
    return best;
  }

  project(p: THREE.Vector3): { x: number; y: number } {
    return UnitView.project(p, this.camera, this.w, this.h);
  }

  // ------------------------------------------------------------------ frame
  update(rawDt: number, t: number): void {
    const real = this.paused ? 0 : rawDt;
    let dt = real;
    if (this.stopT > 0) {
      this.stopT -= real;
      dt = real * 0.05;
    }
    this.clock.update(dt);
    const sdt = dt * this.clock.timeScale;
    const fxDt = real * Math.max(0.5, this.clock.timeScale);
    this.time += sdt;
    if (this.camMode === 'base') {
      // idle breathing of the camera (eased in, so arriving home never pops)
      const kk = 1 - Math.exp(-real * 5);
      this.camPos.lerp(V3().copy(this.basePos).add(V3(Math.sin(this.time * 0.25) * 0.25, Math.sin(this.time * 0.33) * 0.08, 0)), kk);
      this.camLook.lerp(this.baseLook, kk);
      this.drift.multiplyScalar(1 - kk);
      this.driftLook.multiplyScalar(1 - kk);
      this.roll *= Math.exp(-real * 4);
      this.fovMul += (1 - this.fovMul) * (1 - Math.exp(-real * 4));
    } else {
      this.drift.addScaledVector(this.driftVel, sdt);
      this.driftLook.addScaledVector(this.driftLookVel, sdt);
    }
    // trauma shake: smooth layered noise, squared for a punchy falloff
    this.trauma = Math.max(0, this.trauma - real * 1.5);
    const s = this.trauma * this.trauma;
    const n = (f: number, o: number) => Math.sin(this.time * f + o) * 0.6 + Math.sin(this.time * f * 2.13 + o * 1.7) * 0.4;
    const ox = n(31, 0.3) * s * 0.42, oy = n(27, 1.9) * s * 0.32, oz = n(23, 4.1) * s * 0.2;
    this.camera.position.copy(this.camPos).add(this.drift).add(V3(ox, oy, oz));
    this.camera.lookAt(V3().copy(this.camLook).add(this.driftLook).add(V3(ox * 0.4, oy * 0.4, 0)));
    this.camera.rotateZ(this.roll + n(19, 2.7) * s * 0.045);
    // fov: shot zoom × impact kick
    this.fovKick *= Math.exp(-real * 7);
    const fov = this.baseFov * this.fovMul * (1 - this.fovKick);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    // post pulses
    this.flashAmt = Math.max(0, this.flashAmt - fxDt / this.flashDur);
    this.pulse.flash = this.flashAmt * this.flashAmt;
    this.pulse.radial *= Math.exp(-fxDt * 7);
    this.pulse.chroma *= Math.exp(-fxDt * 6);
    this.pulse.dim = this.dimLevel * 0.6;
    this.env.update(sdt, t, this.paused ? null : this.fx);
    for (const v of this.units.values()) v.update(sdt, this.time, this.camera, this.w, this.h);
    this.fx.update(sdt);
  }

  dispose(): void {
    this.clock.clear();
    for (const v of this.units.values()) v.dispose();
    this.units.clear();
    this.fx.dispose();
    this.env.dispose();
    this.ringTex.dispose();
  }
}

/** A soft glowing ring with rune ticks for the active/target markers. */
function selectionRingTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.translate(64, 64);
  const grd = g.createRadialGradient(0, 0, 36, 0, 0, 62);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.7, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.beginPath();
  g.arc(0, 0, 62, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.beginPath();
    g.arc(0, 0, 54, a, a + 0.42);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export { magicCircleTexture };
