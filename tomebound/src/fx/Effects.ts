import * as THREE from 'three';
import { ParticleSystem, Shape } from './Particles';
import { Trail } from './Trail';
import { glowTexture, runeCircleTexture } from '../render/textures';
import { rand, randUnitVec3, TAU } from '../core/math';
import type { LightPool } from '../render/LightPool';

const RING_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uProgress;
uniform float uThickness;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float r = length(vUv * 2.0 - 1.0);
  float R = uProgress;
  float d = abs(r - R);
  float band = exp(-pow(d / max(0.001, uThickness), 2.0));
  float inner = smoothstep(R, 0.0, r) * 0.18 * (1.0 - uProgress);
  float a = (band + inner) * uOpacity * (1.0 - uProgress * uProgress);
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const BEAM_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uCore;
uniform float uOpacity;
uniform float uTime;
uniform float uLength;
varying vec2 vUv;
void main() {
  float across = abs(vUv.y * 2.0 - 1.0);
  float core = exp(-across * across * 40.0);
  float glow = exp(-across * across * 5.0);
  float waves = 0.75 + 0.25 * sin(vUv.x * uLength * 3.0 - uTime * 40.0);
  float tip = smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
  vec3 col = uColor * glow * waves + uCore * core;
  float a = (glow * 0.8 + core) * uOpacity * tip;
  gl_FragColor = vec4(col, a);
}
`;

interface RingFx {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  t: number;
  dur: number;
  radius: number;
  active: boolean;
  ease: boolean;
}
interface FlashFx {
  sprite: THREE.Sprite;
  t: number;
  dur: number;
  size: number;
  active: boolean;
  grow: number;
}
interface BeamFx {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  t: number;
  dur: number;
  width: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  active: boolean;
}
interface CircleFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
  dur: number;
  size: number;
  spin: number;
  active: boolean;
  peak: number;
  base: THREE.Color;
}

export interface BurstOptions {
  count: number;
  color: THREE.ColorRepresentation;
  speed?: number;
  speedJitter?: number;
  size?: number;
  sizeEnd?: number;
  life?: number;
  lifeJitter?: number;
  intensity?: number;
  gravity?: number;
  drag?: number;
  up?: number;
  spread?: number; // radius of spawn volume
  shape?: Shape;
  /** Restrict to a horizontal spray (y velocity scaled by this). */
  flat?: number;
  /** Bias direction (normalised) and how strong the bias is (0..1). */
  dir?: THREE.Vector3;
  dirBias?: number;
  additive?: boolean;
}

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tmpColor = new THREE.Color();
const up = new THREE.Vector3(0, 1, 0);
const tmpSide = new THREE.Vector3();
const tmpNormal = new THREE.Vector3();
const tmpMtx = new THREE.Matrix4();

/**
 * High-level visual effects: particle bursts, shockwave rings, glow flashes,
 * beams, summoning circles and ribbon trails, all pooled.
 */
export class Effects {
  readonly group = new THREE.Group();
  readonly glow: ParticleSystem;
  readonly smoke: ParticleSystem;
  private rings: RingFx[] = [];
  private flashes: FlashFx[] = [];
  private beams: BeamFx[] = [];
  private circles: CircleFx[] = [];
  private trails: Trail[] = [];
  private ringGeom: THREE.PlaneGeometry;
  private beamGeom: THREE.PlaneGeometry;
  private circleGeom: THREE.PlaneGeometry;
  private time = 0;
  camera: THREE.Camera | null = null;
  lights: LightPool | null = null;
  /** Global particle budget multiplier set by quality settings. */
  density = 1;

  constructor(maxParticles = 2400) {
    this.glow = new ParticleSystem(maxParticles, THREE.AdditiveBlending);
    this.smoke = new ParticleSystem(Math.floor(maxParticles / 3), THREE.NormalBlending);
    this.smoke.points.renderOrder = 8;
    this.group.add(this.glow.points, this.smoke.points);
    this.ringGeom = new THREE.PlaneGeometry(2, 2);
    this.ringGeom.rotateX(-Math.PI / 2);
    this.circleGeom = new THREE.PlaneGeometry(2, 2);
    this.circleGeom.rotateX(-Math.PI / 2);
    this.beamGeom = new THREE.PlaneGeometry(1, 1);
    this.beamGeom.translate(0.5, 0, 0);
  }

  setParticleScale(s: number): void {
    this.glow.setScale(s);
    this.smoke.setScale(s);
  }

  /* --------------------------------- particles --------------------------- */

  burst(pos: THREE.Vector3, o: BurstOptions): void {
    const count = Math.max(1, Math.round(o.count * this.density));
    const sys = o.additive === false ? this.smoke : this.glow;
    tmpColor.set(o.color);
    for (let i = 0; i < count; i++) {
      randUnitVec3(tmp);
      if (o.flat !== undefined) tmp.y *= o.flat;
      if (o.up) tmp.y += o.up;
      if (o.dir && o.dirBias) tmp.lerp(o.dir, o.dirBias);
      tmp.normalize();
      const sp = (o.speed ?? 4) * (1 + (Math.random() - 0.5) * 2 * (o.speedJitter ?? 0.5));
      randUnitVec3(tmp2).multiplyScalar((o.spread ?? 0) * Math.random());
      const life = (o.life ?? 0.6) * (1 + (Math.random() - 0.5) * 2 * (o.lifeJitter ?? 0.3));
      sys.spawn({
        x: pos.x + tmp2.x,
        y: pos.y + tmp2.y,
        z: pos.z + tmp2.z,
        vx: tmp.x * sp,
        vy: tmp.y * sp,
        vz: tmp.z * sp,
        life,
        size: o.size ?? 0.35,
        sizeEnd: o.sizeEnd,
        color: tmpColor,
        intensity: o.intensity ?? 2,
        gravity: o.gravity ?? 0,
        drag: o.drag ?? 2.5,
        shape: o.shape ?? Shape.Soft,
      });
    }
  }

  /** One particle with explicit parameters (trails of sparkles, motes). */
  emit(x: number, y: number, z: number, color: THREE.ColorRepresentation, opts: { vx?: number; vy?: number; vz?: number; life?: number; size?: number; sizeEnd?: number; intensity?: number; shape?: Shape; drag?: number; gravity?: number; alpha?: number; fadeIn?: number; additive?: boolean } = {}): void {
    if (this.density < 1 && Math.random() > this.density) return;
    tmpColor.set(color);
    const sys = opts.additive === false ? this.smoke : this.glow;
    sys.spawn({
      x,
      y,
      z,
      vx: opts.vx,
      vy: opts.vy,
      vz: opts.vz,
      life: opts.life ?? 0.5,
      size: opts.size ?? 0.25,
      sizeEnd: opts.sizeEnd,
      color: tmpColor,
      intensity: opts.intensity ?? 2,
      shape: opts.shape ?? Shape.Soft,
      drag: opts.drag ?? 1.5,
      gravity: opts.gravity ?? 0,
      alpha: opts.alpha,
      fadeIn: opts.fadeIn,
    });
  }

  /** Particles rushing inward to a point (charging a spell). */
  implode(pos: THREE.Vector3, color: THREE.ColorRepresentation, radius: number, count: number, life = 0.35, size = 0.18): void {
    const n = Math.max(1, Math.round(count * this.density));
    tmpColor.set(color);
    for (let i = 0; i < n; i++) {
      randUnitVec3(tmp).multiplyScalar(radius);
      const sp = radius / life;
      this.glow.spawn({
        x: pos.x + tmp.x,
        y: pos.y + tmp.y,
        z: pos.z + tmp.z,
        vx: (-tmp.x / radius) * sp,
        vy: (-tmp.y / radius) * sp,
        vz: (-tmp.z / radius) * sp,
        life,
        size,
        sizeEnd: size * 1.6,
        color: tmpColor,
        intensity: 2.2,
        drag: 0,
        shape: Shape.Sparkle,
        fadeIn: 0.5,
      });
    }
  }

  /* --------------------------------- rings ------------------------------- */

  /** Expanding ground shockwave ring. */
  ring(pos: THREE.Vector3, color: THREE.ColorRepresentation, radius: number, duration = 0.5, thickness = 0.08, intensity = 2.5, y = 0.06): RingFx {
    let r = this.rings.find((x) => !x.active);
    if (!r) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color() },
          uProgress: { value: 0 },
          uThickness: { value: 0.08 },
          uOpacity: { value: 1 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.ringGeom, mat);
      mesh.renderOrder = 6;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      r = { mesh, mat, t: 0, dur: 1, radius: 1, active: false, ease: true };
      this.rings.push(r);
    }
    r.active = true;
    r.t = 0;
    r.dur = duration;
    r.radius = radius;
    r.mesh.visible = true;
    r.mesh.position.set(pos.x, y, pos.z);
    r.mesh.scale.setScalar(radius);
    r.mesh.rotation.set(0, 0, 0);
    (r.mat.uniforms.uColor.value as THREE.Color).set(color).multiplyScalar(intensity);
    r.mat.uniforms.uThickness.value = thickness;
    r.mat.uniforms.uProgress.value = 0;
    return r;
  }

  /** Vertical ring (e.g. dodge burst) facing a direction. */
  ringVertical(pos: THREE.Vector3, dir: THREE.Vector3, color: THREE.ColorRepresentation, radius: number, duration = 0.35): void {
    const r = this.ring(pos, color, radius, duration, 0.12, 2.2, pos.y);
    r.mesh.lookAt(tmp.copy(pos).add(dir));
    r.mesh.rotateX(Math.PI / 2);
  }

  /* --------------------------------- flashes ----------------------------- */

  flash(pos: THREE.Vector3, color: THREE.ColorRepresentation, size: number, duration = 0.2, intensity = 2.5, grow = 0.4): void {
    let f = this.flashes.find((x) => !x.active);
    if (!f) {
      const mat = new THREE.SpriteMaterial({
        map: glowTexture(),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 11;
      this.group.add(sprite);
      f = { sprite, t: 0, dur: 1, size: 1, active: false, grow };
      this.flashes.push(f);
    }
    f.active = true;
    f.t = 0;
    f.dur = duration;
    f.size = size;
    f.grow = grow;
    f.sprite.visible = true;
    f.sprite.position.copy(pos);
    (f.sprite.material as THREE.SpriteMaterial).color.set(color).multiplyScalar(intensity);
    f.sprite.scale.setScalar(size);
  }

  /* --------------------------------- beams ------------------------------- */

  beam(from: THREE.Vector3, to: THREE.Vector3, color: THREE.ColorRepresentation, width: number, duration = 0.3, core: THREE.ColorRepresentation = 0xffffff): void {
    let b = this.beams.find((x) => !x.active);
    if (!b) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color() },
          uCore: { value: new THREE.Color() },
          uOpacity: { value: 1 },
          uTime: { value: 0 },
          uLength: { value: 1 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.beamGeom, mat);
      mesh.renderOrder = 12;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      b = { mesh, mat, t: 0, dur: 1, width: 1, from: new THREE.Vector3(), to: new THREE.Vector3(), active: false };
      this.beams.push(b);
    }
    b.active = true;
    b.t = 0;
    b.dur = duration;
    b.width = width;
    b.from.copy(from);
    b.to.copy(to);
    b.mesh.visible = true;
    (b.mat.uniforms.uColor.value as THREE.Color).set(color).multiplyScalar(2.2);
    (b.mat.uniforms.uCore.value as THREE.Color).set(core).multiplyScalar(3);
    b.mat.uniforms.uLength.value = from.distanceTo(to);
    this.orientBeam(b);
  }

  private orientBeam(b: BeamFx): void {
    const cam = this.camera;
    const len = b.from.distanceTo(b.to);
    const dir = tmp.subVectors(b.to, b.from).normalize();
    const m = b.mesh;
    m.position.copy(b.from);
    // Build a basis: X along the beam, Y perpendicular facing the camera.
    const toCam = tmp2.copy(cam ? cam.position : up).sub(b.from).normalize();
    const side = tmpSide.crossVectors(dir, toCam).normalize();
    const normal = tmpNormal.crossVectors(dir, side).normalize();
    tmpMtx.makeBasis(dir, side, normal);
    m.quaternion.setFromRotationMatrix(tmpMtx);
    const k = b.t / b.dur;
    m.scale.set(len, b.width * (1 - k * 0.6), 1);
  }

  /* ----------------------------- rune circles ---------------------------- */

  /** Spinning rune circle on the ground (summons, spell casts). */
  runeCircle(pos: THREE.Vector3, color: THREE.ColorRepresentation, size: number, duration = 0.8, intensity = 2, spin = 1.5, y = 0.05): void {
    let c = this.circles.find((x) => !x.active);
    if (!c) {
      const mat = new THREE.MeshBasicMaterial({
        map: runeCircleTexture(5, 'ornate'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const mesh = new THREE.Mesh(this.circleGeom, mat);
      mesh.renderOrder = 5;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      c = { mesh, mat, t: 0, dur: 1, size: 1, spin: 1, active: false, peak: 2, base: new THREE.Color() };
      this.circles.push(c);
    }
    c.active = true;
    c.t = 0;
    c.dur = duration;
    c.size = size;
    c.spin = spin;
    c.peak = intensity;
    c.mesh.visible = true;
    c.mesh.position.set(pos.x, y, pos.z);
    c.mesh.rotation.set(0, Math.random() * TAU, 0);
    c.base.set(color);
    c.mat.color.set(0x000000);
    c.mesh.scale.setScalar(size);
  }

  /* -------------------------------- trails ------------------------------- */

  acquireTrail(segments: number, width: number, color: THREE.ColorRepresentation, intensity = 1.6, core: THREE.ColorRepresentation = 0xffffff): Trail {
    let t = this.trails.find((x) => !x.active && (x as unknown as { segs: number }).segs === segments);
    if (!t) {
      t = new Trail(segments, width, color, core);
      (t as unknown as { segs: number }).segs = segments;
      this.trails.push(t);
      this.group.add(t.mesh);
    }
    t.width = width;
    t.setColor(color, intensity, core);
    return t;
  }

  /* -------------------------------- lights ------------------------------- */

  light(pos: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, distance: number, duration: number): void {
    this.lights?.flash(pos, color, intensity, distance, duration);
  }

  /* -------------------------------- update ------------------------------- */

  update(dt: number): void {
    this.time += dt;
    this.glow.update(dt);
    this.smoke.update(dt);
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      r.mat.uniforms.uProgress.value = 1 - Math.pow(1 - k, 2.2);
      if (k >= 1) {
        r.active = false;
        r.mesh.visible = false;
      }
    }
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      f.sprite.scale.setScalar(f.size * (1 + k * f.grow));
      (f.sprite.material as THREE.SpriteMaterial).opacity = (1 - k) * (1 - k);
      if (k >= 1) {
        f.active = false;
        f.sprite.visible = false;
      }
    }
    for (const b of this.beams) {
      if (!b.active) continue;
      b.t += dt;
      const k = Math.min(1, b.t / b.dur);
      b.mat.uniforms.uTime.value = this.time;
      b.mat.uniforms.uOpacity.value = 1 - k * k;
      this.orientBeam(b);
      if (k >= 1) {
        b.active = false;
        b.mesh.visible = false;
      }
    }
    for (const c of this.circles) {
      if (!c.active) continue;
      c.t += dt;
      const k = Math.min(1, c.t / c.dur);
      c.mesh.rotation.y += c.spin * dt;
      const appear = Math.min(1, c.t / 0.15);
      const vanish = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      c.mesh.scale.setScalar(c.size * (0.6 + 0.4 * appear));
      c.mat.color.copy(c.base).multiplyScalar(c.peak * appear * vanish);
      if (k >= 1) {
        c.active = false;
        c.mesh.visible = false;
      }
    }
    if (this.camera) {
      for (const t of this.trails) if (t.active) t.update(dt, this.camera);
    }
  }

  clear(): void {
    this.glow.clear();
    this.smoke.clear();
    for (const r of this.rings) (r.active = false), (r.mesh.visible = false);
    for (const f of this.flashes) (f.active = false), (f.sprite.visible = false);
    for (const b of this.beams) (b.active = false), (b.mesh.visible = false);
    for (const c of this.circles) (c.active = false), (c.mesh.visible = false);
    for (const t of this.trails) t.hide();
  }

  dispose(): void {
    this.glow.dispose();
    this.smoke.dispose();
    for (const r of this.rings) r.mat.dispose();
    for (const f of this.flashes) (f.sprite.material as THREE.Material).dispose();
    for (const b of this.beams) b.mat.dispose();
    for (const c of this.circles) c.mat.dispose();
    for (const t of this.trails) t.dispose();
    this.ringGeom.dispose();
    this.beamGeom.dispose();
    this.circleGeom.dispose();
  }

  /** Random helper exposed for content code. */
  static jitter(v: THREE.Vector3, amount: number): THREE.Vector3 {
    v.x += rand(-amount, amount);
    v.z += rand(-amount, amount);
    return v;
  }
}
