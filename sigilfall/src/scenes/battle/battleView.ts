/**
 * BattleView: the 3D battlefield. Owns environment, miniatures, camera rig and effects.
 * Pure presentation — the BattleController drives it from engine events.
 */
import * as THREE from 'three';
import type { BattleUnit } from '../../battle/types';
import type { EnvTheme } from '../../data/campaign';
import { Clock, Ease, lerp } from '../../core/tween';
import { buildEnvironment, type Environment } from '../../render/environment';
import type { View } from '../../render/stage';
import { Fx, magicCircleTexture } from '../../render/vfx/effects';
import { UnitView } from './unitView';

const HERO_SLOTS: [number, number][] = [
  [-2.35, -1.2], [-2.35, 1.2],
  [-4.75, -2.3], [-4.75, 0], [-4.75, 2.3],
];
const HERO_YAW = Math.PI / 2 - 0.38;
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
  private shakeAmt = 0;
  private dimLevel = 0;
  private raycaster = new THREE.Raycaster();
  private castLight: THREE.PointLight;
  private time = 0;

  constructor(theme: EnvTheme, private layer: HTMLElement, readonly flashEl: HTMLElement) {
    this.env = buildEnvironment(theme);
    this.scene.add(this.env.group);
    this.scene.fog = new THREE.Fog(0, 1, 2);
    this.applyFog();
    this.fx = new Fx(this.scene, this.clock);
    this.ringTex = selectionRingTexture();
    this.castLight = new THREE.PointLight(0xffffff, 0, 7, 1.5);
    this.scene.add(this.castLight);
    this.resize(window.innerWidth, window.innerHeight);
    this.camPos.copy(this.basePos);
    this.camLook.copy(this.baseLook);
  }

  private applyFog(): void {
    const fog = this.scene.fog as THREE.Fog;
    const theme = this.env.theme;
    const map: Record<string, [number, number, number]> = {
      verdant: [0xbcd8e8, 24, 70], cinder: [0x6a2a20, 20, 62], gloam: [0x2a4048, 15, 52], twilight: [0x8a6a8a, 22, 66],
      rift: [0x1a0a30, 18, 62], tower: [0x2a2f5a, 22, 70], altar: [0x241a40, 16, 60],
    };
    const f = map[theme] ?? map.verdant;
    fog.color.setHex(f[0]);
    fog.near = f[1];
    fog.far = f[2];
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
  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1.5 ? 40 : 34;
    this.camera.updateProjectionMatrix();
    // frame the battle so the full width (±7.4) fits regardless of aspect
    const halfW = 6.9;
    const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distW = halfW / (tanH * aspect);
    const dist = Math.max(11.6, distW);
    const pitch = 0.37;
    this.baseLook.set(0, 0.75, 0.55);
    this.basePos.set(0, this.baseLook.y + Math.sin(pitch) * dist, this.baseLook.z + Math.cos(pitch) * dist);
    this.fx.particles.setScale(h * Math.min(2, window.devicePixelRatio || 1), this.camera.fov);
  }

  /** Smoothly move the camera; resolves when done. */
  cameraTo(pos: THREE.Vector3, look: THREE.Vector3, dur: number, ease = Ease.inOutCubic): Promise<void> {
    this.camMode = 'free';
    const p0 = this.camPos.clone(), l0 = this.camLook.clone();
    return this.clock.tween(dur, (k) => {
      this.camPos.lerpVectors(p0, pos, k);
      this.camLook.lerpVectors(l0, look, k);
    }, ease);
  }

  async cameraHome(dur = 0.6): Promise<void> {
    await this.cameraTo(this.basePos, this.baseLook, dur);
    this.camMode = 'base';
  }

  /** Close-up framing for a unit (for ultimate charge). */
  closeUp(u: UnitView, dur = 0.45): Promise<void> {
    const chest = u.chestWorld();
    const side = u.unit.side === 'hero' ? 1 : -1;
    const dist = 2.6 + u.model.height * 0.9;
    const pos = chest.clone().add(new THREE.Vector3(side * dist * 0.55, 0.35 + u.model.height * 0.25, dist * 0.85));
    const look = chest.clone().add(new THREE.Vector3(side * 0.25, 0.1, 0));
    return this.cameraTo(pos, look, dur, Ease.outCubic);
  }

  /** Wide dramatic angle toward one side of the field. */
  wideOn(side: 'hero' | 'enemy', dur = 0.45): Promise<void> {
    const c = this.sideCenter(side);
    const s = side === 'enemy' ? -1 : 1;
    const pos = new THREE.Vector3(c.x + s * 4.2, 4.6, 8.6);
    const look = new THREE.Vector3(c.x - s * 0.2, 0.9, 0);
    return this.cameraTo(pos, look, dur, Ease.outCubic);
  }

  shake(amount: number): void {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  /** Full-screen colour flash (DOM). */
  flash(color = '#ffffff', strength = 0.8, dur = 0.35): void {
    const el = this.flashEl;
    el.style.transition = 'none';
    el.style.background = color;
    el.style.opacity = String(strength);
    void el.offsetWidth;
    el.style.transition = `opacity ${dur / Math.max(0.5, this.clock.timeScale)}s ease-out`;
    el.style.opacity = '0';
  }

  /** Darken the world (0..1) for ultimates. */
  dim(level: number, dur = 0.3): Promise<void> {
    const from = this.dimLevel;
    return this.clock.tween(dur, (k) => {
      this.dimLevel = lerp(from, level, k);
      const f = 1 - this.dimLevel * 0.72;
      this.env.sun.intensity = this.env.baseSun * f;
      this.env.hemi.intensity = this.env.baseHemi * (1 - this.dimLevel * 0.6);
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
    const dt = this.paused ? 0 : rawDt;
    this.clock.update(dt);
    const sdt = dt * this.clock.timeScale;
    this.time += sdt;
    if (this.camMode === 'base') {
      // idle breathing of the camera
      this.camPos.copy(this.basePos).add(new THREE.Vector3(Math.sin(this.time * 0.25) * 0.25, Math.sin(this.time * 0.33) * 0.08, 0));
      this.camLook.copy(this.baseLook);
    }
    this.camera.position.copy(this.camPos);
    if (this.shakeAmt > 0.001) {
      const s = this.shakeAmt;
      this.camera.position.add(new THREE.Vector3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s * 0.5));
      this.shakeAmt *= Math.pow(0.002, sdt);
      if (sdt === 0) this.shakeAmt = 0;
    }
    this.camera.lookAt(this.camLook);
    this.camera.updateMatrixWorld();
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
