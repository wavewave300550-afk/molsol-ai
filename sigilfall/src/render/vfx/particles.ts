/**
 * Pooled GPU-instanced particle systems (one draw call each):
 *  - an additive system for light: glows, sparkles, velocity-stretched sparks/streaks, rings
 *  - an alpha system for matter: smoke, dust, petals, debris shards
 * Particles are camera-facing quads sized in world units; "streak" style particles are
 * stretched along their screen-space velocity, which gives crisp anime hit sparks.
 * Simulation is CPU (typed arrays, swap-remove), uploads are a single buffer per attribute.
 */
import * as THREE from 'three';
import { ATLAS_SHAPES, particleAtlas, type ParticleShape } from './textures';

export interface EmitOpts {
  pos: THREE.Vector3;
  /** random start offset radius */
  spread?: number;
  /** flatten spread vertically (0 = flat disc, 1 = sphere) */
  spreadY?: number;
  vel?: THREE.Vector3;
  /** random velocity magnitude added in a random direction */
  speed?: number;
  /** radial outward speed from `pos` */
  radial?: number;
  color: number;
  color2?: number;
  life?: [number, number];
  size?: [number, number];
  /** size multiplier reached at end of life */
  sizeEnd?: number;
  gravity?: number;
  drag?: number;
  /** upward bias for random velocity */
  up?: number;
  /** sprite shape (default 'glow') */
  shape?: ParticleShape;
  /** stretch along velocity: extra length in world units per (unit/s) of speed */
  stretch?: number;
  /** spin speed in rad/s (random sign) */
  spin?: number;
  /** 'alpha' for smoke/dust/debris; default additive light */
  blend?: 'add' | 'alpha';
  /** HDR brightness for additive particles (bloom picks up > 1) */
  intensity?: number;
  /** opacity multiplier */
  alpha?: number;
}

const tmp = new THREE.Vector3();
const c1 = new THREE.Color();
const c2 = new THREE.Color();
const SHAPE_IDX: Record<string, number> = Object.fromEntries(ATLAS_SHAPES.map((s, i) => [s, i]));

const VERT = /* glsl */ `
attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iCol; attribute vec4 iPar;
varying vec2 vUv; varying vec4 vCol;
void main() {
  // iPar: size, rotation, shape index, stretch
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float size = iPar.x;
  vec2 ax, ay;
  if (iPar.w > 0.0) {
    vec3 vv = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
    float len = length(vv.xy);
    vec2 d = len > 1e-4 ? vv.xy / len : vec2(1.0, 0.0);
    ax = d * (size + len * iPar.w);
    ay = vec2(-d.y, d.x) * size * 0.5;
  } else {
    float c = cos(iPar.y), s = sin(iPar.y);
    ax = vec2(c, s) * size;
    ay = vec2(-s, c) * size;
  }
  mv.xy += position.x * ax + position.y * ay;
  gl_Position = projectionMatrix * mv;
  float idx = iPar.z;
  vec2 cell = vec2(mod(idx, 4.0), floor(idx / 4.0));
  vUv = (cell + (position.xy + 0.5)) / vec2(4.0, 2.0);
  vUv.y = 1.0 - vUv.y;
  vCol = iCol;
}`;

const FRAG_ADD = /* glsl */ `
uniform sampler2D map; varying vec2 vUv; varying vec4 vCol;
void main() { float a = texture2D(map, vUv).a * vCol.a; gl_FragColor = vec4(vCol.rgb * a, 1.0); }`;

const FRAG_ALPHA = /* glsl */ `
uniform sampler2D map; varying vec2 vUv; varying vec4 vCol;
void main() { float a = texture2D(map, vUv).a * vCol.a; if (a < 0.004) discard; gl_FragColor = vec4(vCol.rgb, a); }`;

class System {
  readonly mesh: THREE.Mesh;
  count = 0;
  private iPos: Float32Array;
  private iVel: Float32Array;
  private iCol: Float32Array;
  private iPar: Float32Array;
  private vel: Float32Array;
  private cA: Float32Array;
  private cB: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private s0: Float32Array;
  private sEnd: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private spin: Float32Array;
  private amp: Float32Array;
  private geo: THREE.InstancedBufferGeometry;
  private attrs: THREE.InstancedBufferAttribute[];

  constructor(readonly max: number, additive: boolean) {
    this.iPos = new Float32Array(max * 3);
    this.iVel = new Float32Array(max * 3);
    this.iCol = new Float32Array(max * 4);
    this.iPar = new Float32Array(max * 4);
    this.vel = new Float32Array(max * 3);
    this.cA = new Float32Array(max * 3);
    this.cB = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.sEnd = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.amp = new Float32Array(max);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (arr: Float32Array, n: number, name: string) => {
      const a = new THREE.InstancedBufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.attrs = [mk(this.iPos, 3, 'iPos'), mk(this.iVel, 3, 'iVel'), mk(this.iCol, 4, 'iCol'), mk(this.iPar, 4, 'iPar')];
    g.instanceCount = 0;
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: particleAtlas() } },
      vertexShader: VERT,
      fragmentShader: additive ? FRAG_ADD : FRAG_ALPHA,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 12 : 9;
  }

  emit(n: number, o: EmitOpts, intensity: number): void {
    c1.setHex(o.color);
    c2.setHex(o.color2 ?? o.color);
    const [l0, l1] = o.life ?? [0.4, 0.9];
    const [s0, s1] = o.size ?? [0.12, 0.3];
    const shape = SHAPE_IDX[o.shape ?? 'glow'] ?? 0;
    const alpha = o.alpha ?? 1;
    for (let k = 0; k < n; k++) {
      if (this.count >= this.max) return;
      const i = this.count++;
      tmp.set(Math.random() * 2 - 1, (Math.random() * 2 - 1) * (o.spreadY ?? 1), Math.random() * 2 - 1);
      if (tmp.lengthSq() > 1) tmp.normalize();
      const sp = o.spread ?? 0;
      this.iPos[i * 3] = o.pos.x + tmp.x * sp;
      this.iPos[i * 3 + 1] = o.pos.y + tmp.y * sp;
      this.iPos[i * 3 + 2] = o.pos.z + tmp.z * sp;
      let vx = o.vel?.x ?? 0, vy = o.vel?.y ?? 0, vz = o.vel?.z ?? 0;
      if (o.radial) {
        const d = Math.hypot(tmp.x, tmp.y, tmp.z) || 1;
        vx += (tmp.x / d) * o.radial; vy += (tmp.y / d) * o.radial; vz += (tmp.z / d) * o.radial;
      }
      if (o.speed) {
        tmp.set(Math.random() * 2 - 1, Math.random() * 2 - 1 + (o.up ?? 0), Math.random() * 2 - 1).normalize().multiplyScalar(o.speed * (0.4 + Math.random() * 0.6));
        vx += tmp.x; vy += tmp.y; vz += tmp.z;
      }
      this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
      this.cA[i * 3] = c1.r * intensity; this.cA[i * 3 + 1] = c1.g * intensity; this.cA[i * 3 + 2] = c1.b * intensity;
      this.cB[i * 3] = c2.r * intensity; this.cB[i * 3 + 1] = c2.g * intensity; this.cB[i * 3 + 2] = c2.b * intensity;
      const life = l0 + Math.random() * (l1 - l0);
      this.life[i] = life;
      this.maxLife[i] = life;
      this.s0[i] = s0 + Math.random() * (s1 - s0);
      this.sEnd[i] = o.sizeEnd ?? 0.3;
      this.grav[i] = o.gravity ?? 0;
      this.drag[i] = o.drag ?? 1.5;
      this.spin[i] = (o.spin ?? 0) * (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.8);
      this.amp[i] = alpha;
      this.iPar[i * 4] = this.s0[i];
      this.iPar[i * 4 + 1] = Math.random() * Math.PI * 2;
      this.iPar[i * 4 + 2] = shape;
      this.iPar[i * 4 + 3] = o.stretch ?? 0;
      this.iCol[i * 4 + 3] = 0;
    }
  }

  update(dt: number): void {
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.kill(i); continue; }
      const t = 1 - this.life[i] / this.maxLife[i];
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      const i3 = i * 3, i4 = i * 4;
      this.vel[i3] *= dr;
      this.vel[i3 + 1] = this.vel[i3 + 1] * dr - this.grav[i] * dt;
      this.vel[i3 + 2] *= dr;
      this.iPos[i3] += this.vel[i3] * dt;
      this.iPos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.iPos[i3 + 2] += this.vel[i3 + 2] * dt;
      this.iVel[i3] = this.vel[i3]; this.iVel[i3 + 1] = this.vel[i3 + 1]; this.iVel[i3 + 2] = this.vel[i3 + 2];
      const a = Math.min(1, t * 12) * (1 - t * t) * this.amp[i];
      this.iCol[i4] = this.cA[i3] + (this.cB[i3] - this.cA[i3]) * t;
      this.iCol[i4 + 1] = this.cA[i3 + 1] + (this.cB[i3 + 1] - this.cA[i3 + 1]) * t;
      this.iCol[i4 + 2] = this.cA[i3 + 2] + (this.cB[i3 + 2] - this.cA[i3 + 2]) * t;
      this.iCol[i4 + 3] = a;
      this.iPar[i4] = this.s0[i] * (1 + (this.sEnd[i] - 1) * t);
      this.iPar[i4 + 1] += this.spin[i] * dt;
      i++;
    }
    this.geo.instanceCount = this.count;
    if (this.count) for (const a of this.attrs) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  clear(): void {
    this.count = 0;
    this.geo.instanceCount = 0;
  }

  private kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    const cp = (arr: Float32Array, n: number) => { for (let k = 0; k < n; k++) arr[i * n + k] = arr[last * n + k]; };
    cp(this.iPos, 3); cp(this.iVel, 3); cp(this.iCol, 4); cp(this.iPar, 4); cp(this.vel, 3); cp(this.cA, 3); cp(this.cB, 3);
    cp(this.life, 1); cp(this.maxLife, 1); cp(this.s0, 1); cp(this.sEnd, 1); cp(this.grav, 1); cp(this.drag, 1); cp(this.spin, 1); cp(this.amp, 1);
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

export class Particles {
  /** group holding both systems (add this to the scene) */
  readonly points = new THREE.Group();
  private add = new System(3200, true);
  private alpha = new System(900, false);
  /** default HDR intensity for additive particles */
  intensity = 1.6;

  constructor() {
    this.points.add(this.alpha.mesh, this.add.mesh);
  }

  /** kept for API compatibility (particles are sized in world units now) */
  setScale(_viewportHeightPx: number, _fovDeg: number): void { /* no-op */ }

  emit(n: number, o: EmitOpts): void {
    if (o.blend === 'alpha') this.alpha.emit(n, o, 1);
    else this.add.emit(n, o, o.intensity ?? this.intensity);
  }

  get count(): number {
    return this.add.count + this.alpha.count;
  }

  update(dt: number): void {
    this.add.update(dt);
    this.alpha.update(dt);
  }

  clear(): void {
    this.add.clear();
    this.alpha.clear();
  }

  dispose(): void {
    this.add.dispose();
    this.alpha.dispose();
  }
}
