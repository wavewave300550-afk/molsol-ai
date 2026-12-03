import * as THREE from 'three';

export const Shape = { Soft: 0, Sparkle: 1, Ring: 2 } as const;
export type Shape = (typeof Shape)[keyof typeof Shape];

export interface ParticleSpawn {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  life: number;
  size: number;
  sizeEnd?: number;
  color: THREE.Color;
  /** HDR multiplier on colour (values > 1 bloom). */
  intensity?: number;
  alpha?: number;
  drag?: number;
  gravity?: number;
  shape?: Shape;
  /** 0..1: how much of the life is spent fading in. */
  fadeIn?: number;
}

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute float aShape;
attribute vec3 aColor;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
varying float vShape;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vShape = aShape;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(0.1, -mv.z), 0.0, 256.0);
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vShape;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a;
  if (vShape < 0.5) {
    a = exp(-d * d * 4.5);
  } else if (vShape < 1.5) {
    float cx = exp(-abs(c.x) * 34.0) * exp(-abs(c.y) * 5.0);
    float cy = exp(-abs(c.y) * 34.0) * exp(-abs(c.x) * 5.0);
    a = max(max(cx, cy), exp(-d * d * 14.0));
  } else {
    a = exp(-pow((d - 0.75) * 7.0, 2.0));
  }
  a *= vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor, a);
}
`;

/**
 * CPU-simulated, GPU-drawn particle system: one draw call for thousands of
 * soft points. Dead particles are swap-removed so the live set stays packed.
 */
export class ParticleSystem {
  readonly points: THREE.Points;
  private max: number;
  private count = 0;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private shape: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private size0: Float32Array;
  private size1: Float32Array;
  private alpha0: Float32Array;
  private drag: Float32Array;
  private grav: Float32Array;
  private fadeIn: Float32Array;
  private geom: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;

  constructor(max: number, blending: THREE.Blending = THREE.AdditiveBlending) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.shape = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.size1 = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.fadeIn = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    const mk = (arr: Float32Array, n: number) => {
      const a = new THREE.BufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    g.setAttribute('position', mk(this.pos, 3));
    g.setAttribute('aColor', mk(this.col, 3));
    g.setAttribute('aSize', mk(this.size, 1));
    g.setAttribute('aAlpha', mk(this.alpha, 1));
    g.setAttribute('aShape', mk(this.shape, 1));
    g.setDrawRange(0, 0);
    this.geom = g;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 600 } },
      transparent: true,
      depthWrite: false,
      blending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  /** Pixels per world unit at distance 1 (height / (2 tan(fov/2))). */
  setScale(s: number): void {
    this.material.uniforms.uScale.value = s;
  }

  get liveCount(): number {
    return this.count;
  }

  spawn(p: ParticleSpawn): void {
    let i: number;
    if (this.count < this.max) i = this.count++;
    else i = Math.floor(Math.random() * this.max); // recycle a random one when saturated
    const i3 = i * 3;
    this.pos[i3] = p.x;
    this.pos[i3 + 1] = p.y;
    this.pos[i3 + 2] = p.z;
    this.vel[i3] = p.vx ?? 0;
    this.vel[i3 + 1] = p.vy ?? 0;
    this.vel[i3 + 2] = p.vz ?? 0;
    const k = p.intensity ?? 1;
    this.col[i3] = p.color.r * k;
    this.col[i3 + 1] = p.color.g * k;
    this.col[i3 + 2] = p.color.b * k;
    this.life[i] = p.life;
    this.maxLife[i] = p.life;
    this.size0[i] = p.size;
    this.size1[i] = p.sizeEnd ?? p.size * 0.2;
    this.size[i] = p.size;
    this.alpha0[i] = p.alpha ?? 1;
    this.alpha[i] = 0;
    this.drag[i] = p.drag ?? 1.5;
    this.grav[i] = p.gravity ?? 0;
    this.shape[i] = p.shape ?? Shape.Soft;
    this.fadeIn[i] = p.fadeIn ?? 0.08;
  }

  update(dt: number): void {
    let n = this.count;
    let i = 0;
    while (i < n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        n--;
        if (i !== n) this.copy(n, i);
        continue;
      }
      const i3 = i * 3;
      const dr = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= dr;
      this.vel[i3 + 1] = this.vel[i3 + 1] * dr - this.grav[i] * dt;
      this.vel[i3 + 2] *= dr;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const t = 1 - this.life[i] / this.maxLife[i]; // 0 → 1
      this.size[i] = this.size0[i] + (this.size1[i] - this.size0[i]) * t;
      const fi = this.fadeIn[i];
      const fade = t < fi ? t / fi : 1 - (t - fi) / (1 - fi);
      this.alpha[i] = this.alpha0[i] * fade * fade * (3 - 2 * fade);
      i++;
    }
    this.count = n;
    this.geom.setDrawRange(0, n);
    const attrs = this.geom.attributes;
    for (const key of ['position', 'aColor', 'aSize', 'aAlpha', 'aShape']) {
      const a = attrs[key] as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  clear(): void {
    this.count = 0;
    this.geom.setDrawRange(0, 0);
  }

  private copy(from: number, to: number): void {
    const f3 = from * 3;
    const t3 = to * 3;
    for (let k = 0; k < 3; k++) {
      this.pos[t3 + k] = this.pos[f3 + k];
      this.vel[t3 + k] = this.vel[f3 + k];
      this.col[t3 + k] = this.col[f3 + k];
    }
    this.size[to] = this.size[from];
    this.alpha[to] = this.alpha[from];
    this.shape[to] = this.shape[from];
    this.life[to] = this.life[from];
    this.maxLife[to] = this.maxLife[from];
    this.size0[to] = this.size0[from];
    this.size1[to] = this.size1[from];
    this.alpha0[to] = this.alpha0[from];
    this.drag[to] = this.drag[from];
    this.grav[to] = this.grav[from];
    this.fadeIn[to] = this.fadeIn[from];
  }

  dispose(): void {
    this.geom.dispose();
    this.material.dispose();
  }
}
