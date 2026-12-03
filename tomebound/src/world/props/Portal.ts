import * as THREE from 'three';
import { applyCutout, glowMaterial } from '../../render/materials';
import { brickTextures, glyphTexture, runeCircleTexture } from '../../render/textures';
import type { World } from '../World';
import { Shape } from '../../fx/Particles';

const VORTEX_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const VORTEX_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uBright;
uniform float uIntensity;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float swirl = a * 2.0 + r * 7.0 - uTime * 2.2;
  float n = noise(vec2(swirl * 1.2, r * 5.0 - uTime * 1.5)) * 0.6 + noise(vec2(a * 4.0 + uTime, r * 12.0)) * 0.4;
  float bands = smoothstep(0.25, 0.9, sin(swirl * 2.0 + n * 4.0) * 0.5 + 0.5);
  float rim = smoothstep(0.7, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r));
  float core = 1.0 - smoothstep(0.0, 0.35, r);
  vec3 col = mix(uDeep, uBright, bands * (0.4 + r * 0.8));
  col += uBright * (rim * 1.8 + core * 1.2);
  float alpha = (1.0 - smoothstep(0.92, 1.0, r)) * (0.82 + bands * 0.18);
  gl_FragColor = vec4(col * uIntensity, alpha);
}
`;

const PROGRESS_FRAG = /* glsl */ `
uniform float uProgress;
uniform vec3 uColor;
uniform float uTime;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float band = smoothstep(0.82, 0.86, r) * (1.0 - smoothstep(0.94, 0.98, r));
  float a = atan(p.x, -p.y) / 6.2831853 + 0.5;
  float filled = step(a, uProgress);
  float base = 0.12 + 0.05 * sin(uTime * 3.0);
  float alpha = band * (base + filled * 0.9);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uColor * (1.0 + filled * 1.5), alpha);
}
`;

export interface PortalOptions {
  deep: number;
  bright: number;
  label: string;
  /** Seconds the player must stand in the circle. */
  attuneTime?: number;
  /** Simple floating ring (dungeon exit) instead of a stone archway. */
  freestanding?: boolean;
  stone?: string;
}

/**
 * Dimension portal: a stone archway framing a swirling vortex, with an
 * attunement circle in front. Standing in the circle fills it; when full, the
 * portal fires `onEnter`. Walking away drains it, so it can't trigger by accident.
 */
export class Portal {
  readonly root = new THREE.Group();
  readonly entry = new THREE.Vector3();
  progress = 0;
  enabled = true;
  onEnter: (() => void) | null = null;
  private vortexMat: THREE.ShaderMaterial;
  private ringMat: THREE.ShaderMaterial;
  private runeDisc: THREE.Mesh;
  private keystoneMat: THREE.MeshBasicMaterial;
  private time = 0;
  private fired = false;
  private promptShown = false;
  private glyphs: THREE.Sprite[] = [];
  readonly attuneTime: number;
  readonly label: string;
  private bright: THREE.Color;
  /** Radius of the attunement circle. */
  readonly radius = 1.7;

  constructor(
    private world: World,
    position: THREE.Vector3,
    facing: number,
    opts: PortalOptions,
  ) {
    this.attuneTime = opts.attuneTime ?? 1.1;
    this.label = opts.label;
    this.bright = new THREE.Color(opts.bright);
    this.root.position.copy(position);
    this.root.rotation.y = facing;
    const stoneTex = brickTextures(opts.stone ?? '#6a6488', 31);
    const stone = applyCutout(new THREE.MeshStandardMaterial({ color: 0xb8b2d0, map: stoneTex.map, bumpMap: stoneTex.bump, bumpScale: 2, roughness: 0.85 }));
    this.keystoneMat = glowMaterial(opts.bright, 2.5);

    if (!opts.freestanding) {
      const pillarGeo = new THREE.BoxGeometry(0.8, 4.4, 0.9);
      for (const s of [-1, 1]) {
        const pillar = new THREE.Mesh(pillarGeo, stone);
        pillar.position.set(s * 2.2, 2.2, 0);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.35, 1.15), stone);
        cap.position.set(s * 2.2, 4.5, 0);
        cap.castShadow = true;
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.4, 1.2), stone);
        base.position.set(s * 2.2, 0.2, 0);
        const runeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.2, 0.05), this.keystoneMat);
        runeStrip.position.set(s * 2.2, 2.2, 0.47);
        this.root.add(pillar, cap, base, runeStrip);
      }
      const arch = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.42, 10, 32, Math.PI), stone);
      arch.position.set(0, 4.5, 0);
      arch.castShadow = true;
      const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 1.0), stone);
      keystone.position.set(0, 6.75, 0);
      const keyGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), this.keystoneMat);
      keyGem.position.set(0, 6.75, 0.55);
      keyGem.scale.set(1, 1.3, 0.5);
      const step1 = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.25, 2.2), stone);
      step1.position.set(0, 0.12, 0.2);
      step1.receiveShadow = true;
      this.root.add(arch, keystone, keyGem, step1);
    } else {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.12, 10, 48), this.keystoneMat);
      ring.position.set(0, 2.6, 0);
      this.root.add(ring);
    }

    this.vortexMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: VORTEX_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color(opts.deep) },
        uBright: { value: new THREE.Color(opts.bright) },
        uIntensity: { value: 1.6 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const vortex = new THREE.Mesh(new THREE.CircleGeometry(1, 48), this.vortexMat);
    if (opts.freestanding) {
      vortex.position.set(0, 2.6, 0);
      vortex.scale.set(1.95, 1.95, 1);
    } else {
      vortex.position.set(0, 3.1, 0.02);
      vortex.scale.set(1.85, 3.0, 1);
    }
    vortex.renderOrder = 3;
    this.root.add(vortex);

    // attunement circle in front of the portal
    const discMat = new THREE.MeshBasicMaterial({
      map: runeCircleTexture(13, 'simple'),
      color: new THREE.Color(opts.bright).multiplyScalar(0.9),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.runeDisc = new THREE.Mesh(new THREE.PlaneGeometry(this.radius * 2, this.radius * 2), discMat);
    this.runeDisc.rotation.x = -Math.PI / 2;
    this.runeDisc.position.set(0, 0.29, 2.4);
    this.runeDisc.renderOrder = 4;
    this.ringMat = new THREE.ShaderMaterial({
      vertexShader: VORTEX_VERT,
      fragmentShader: PROGRESS_FRAG,
      uniforms: { uProgress: { value: 0 }, uColor: { value: new THREE.Color(opts.bright).multiplyScalar(1.5) }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(this.radius * 2.3, this.radius * 2.3), this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.3, 2.4);
    ring.renderOrder = 4;
    this.root.add(this.runeDisc, ring);

    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glyphTexture(300 + i), color: new THREE.Color(opts.bright).multiplyScalar(2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
      );
      s.scale.setScalar(0.4);
      this.glyphs.push(s);
      this.root.add(s);
    }

    this.root.updateMatrixWorld(true);
    this.entry.copy(ring.getWorldPosition(new THREE.Vector3())).setY(0);
    world.scene.add(this.root);
    world.lights?.addSource(new THREE.Vector3(position.x, 3, position.z).addScaledVector(new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing)), 1.2), opts.bright, 14, 12, 0.15);
  }

  update(dt: number): void {
    this.time += dt;
    const t = this.time;
    this.vortexMat.uniforms.uTime.value = t;
    this.ringMat.uniforms.uTime.value = t;
    this.runeDisc.rotation.z += dt * 0.3;
    const p = this.world.player;
    let inside = false;
    if (this.enabled && p && p.alive && p.controllable) {
      const dx = p.position.x - this.entry.x;
      const dz = p.position.z - this.entry.z;
      inside = dx * dx + dz * dz < this.radius * this.radius;
    }
    if (inside) this.progress = Math.min(1, this.progress + dt / this.attuneTime);
    else this.progress = Math.max(0, this.progress - dt * 2);
    this.ringMat.uniforms.uProgress.value = this.progress;
    this.vortexMat.uniforms.uIntensity.value = 1.5 + this.progress * 1.5 + Math.sin(t * 2) * 0.1;
    (this.runeDisc.material as THREE.MeshBasicMaterial).color.copy(this.bright).multiplyScalar(0.7 + this.progress * 2);
    this.keystoneMat.color.copy(this.bright).multiplyScalar(2.2 + Math.sin(t * 2.5) * 0.4 + this.progress * 2);
    for (let i = 0; i < this.glyphs.length; i++) {
      const a = t * 0.6 + (i / this.glyphs.length) * Math.PI * 2;
      this.glyphs[i].position.set(Math.cos(a) * 2.9, 3.1 + Math.sin(a * 2) * 0.4 + Math.sin(a) * 2.2, Math.sin(a) * 0.3 + 0.4);
      (this.glyphs[i].material as THREE.SpriteMaterial).opacity = 0.5 + 0.5 * Math.sin(t * 3 + i);
    }
    // particles drawn into the vortex
    const fx = this.world.fx;
    if (Math.random() < dt * (10 + this.progress * 40)) {
      const local = new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 5.5, 1.5 + Math.random() * 2);
      const w = this.root.localToWorld(local);
      const center = this.root.localToWorld(new THREE.Vector3(0, 3, 0));
      const v = center.sub(w).multiplyScalar(0.9);
      fx.emit(w.x, w.y, w.z, this.bright, { vx: v.x, vy: v.y, vz: v.z, life: 1.0, size: 0.18, sizeEnd: 0.02, intensity: 2.4, drag: 0, shape: Shape.Sparkle, fadeIn: 0.3 });
    }
    if (inside && Math.random() < dt * 30) {
      const a = Math.random() * Math.PI * 2;
      fx.emit(this.entry.x + Math.cos(a) * this.radius, 0.3, this.entry.z + Math.sin(a) * this.radius, this.bright, {
        vy: 2 + Math.random() * 2,
        life: 0.7,
        size: 0.22,
        intensity: 2.6,
        shape: Shape.Sparkle,
      });
    }
    const showing = this.progress > 0.01 && this.progress < 1 && !this.fired;
    if (showing) this.world.game.events.emit('portal:progress', { progress: this.progress, label: this.label });
    else if (this.promptShown) this.world.game.events.emit('portal:progress', null);
    this.promptShown = showing;
    if (this.progress >= 1 && !this.fired) {
      this.fired = true;
      this.onEnter?.();
    }
  }

  /** Re-arm after use (e.g. returning to the hub). */
  reset(): void {
    this.fired = false;
    this.progress = 0;
  }
}
