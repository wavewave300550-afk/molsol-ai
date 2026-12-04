/**
 * One pooled, additive point-sprite particle system for all effects (cheap on mobile:
 * a single draw call, CPU-updated typed arrays).
 */
import * as THREE from 'three';
import { glowTexture } from '../materials';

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
  sizeEnd?: number;
  gravity?: number;
  drag?: number;
  /** upward bias for random velocity */
  up?: number;
}

const MAX = 2600;
const tmp = new THREE.Vector3();
const c1 = new THREE.Color();
const c2 = new THREE.Color();

export class Particles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4);
  private size = new Float32Array(MAX);
  private vel = new Float32Array(MAX * 3);
  private cA = new Float32Array(MAX * 3);
  private cB = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private maxLife = new Float32Array(MAX);
  private s0 = new Float32Array(MAX);
  private sEnd = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private drag = new Float32Array(MAX);
  private count = 0;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;

  constructor() {
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowTexture() }, uScale: { value: 400 } },
      vertexShader: `attribute vec4 pcolor; attribute float psize; varying vec4 vC; uniform float uScale;
        void main(){ vC = pcolor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = psize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC;
        void main(){ float a = texture2D(map, gl_PointCoord).a; gl_FragColor = vec4(vC.rgb * a * vC.a, 1.0); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  /** world-size scale for gl_PointSize: viewportHeight / (2 tan(fov/2)) */
  setScale(viewportHeightPx: number, fovDeg: number): void {
    this.mat.uniforms.uScale.value = viewportHeightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  emit(n: number, o: EmitOpts): void {
    c1.setHex(o.color);
    c2.setHex(o.color2 ?? o.color);
    const [l0, l1] = o.life ?? [0.4, 0.9];
    const [s0, s1] = o.size ?? [0.12, 0.3];
    for (let k = 0; k < n; k++) {
      if (this.count >= MAX) return;
      const i = this.count++;
      // start position
      tmp.set(Math.random() * 2 - 1, (Math.random() * 2 - 1) * (o.spreadY ?? 1), Math.random() * 2 - 1);
      if (tmp.lengthSq() > 1) tmp.normalize();
      const sp = o.spread ?? 0;
      this.pos[i * 3] = o.pos.x + tmp.x * sp;
      this.pos[i * 3 + 1] = o.pos.y + tmp.y * sp;
      this.pos[i * 3 + 2] = o.pos.z + tmp.z * sp;
      // velocity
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
      this.cA[i * 3] = c1.r; this.cA[i * 3 + 1] = c1.g; this.cA[i * 3 + 2] = c1.b;
      this.cB[i * 3] = c2.r; this.cB[i * 3 + 1] = c2.g; this.cB[i * 3 + 2] = c2.b;
      const life = l0 + Math.random() * (l1 - l0);
      this.life[i] = life;
      this.maxLife[i] = life;
      this.s0[i] = s0 + Math.random() * (s1 - s0);
      this.sEnd[i] = o.sizeEnd ?? 0.3;
      this.grav[i] = o.gravity ?? 0;
      this.drag[i] = o.drag ?? 1.5;
    }
  }

  update(dt: number): void {
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.kill(i);
        continue;
      }
      const t = 1 - this.life[i] / this.maxLife[i];
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= dr;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr - this.grav[i] * dt;
      this.vel[i * 3 + 2] *= dr;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const a = Math.min(1, t * 10) * (1 - t * t);
      this.col[i * 4] = this.cA[i * 3] + (this.cB[i * 3] - this.cA[i * 3]) * t;
      this.col[i * 4 + 1] = this.cA[i * 3 + 1] + (this.cB[i * 3 + 1] - this.cA[i * 3 + 1]) * t;
      this.col[i * 4 + 2] = this.cA[i * 3 + 2] + (this.cB[i * 3 + 2] - this.cA[i * 3 + 2]) * t;
      this.col[i * 4 + 3] = a;
      this.size[i] = this.s0[i] * (1 + (this.sEnd[i] - 1) * t);
      i++;
    }
    this.geo.setDrawRange(0, this.count);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.pcolor as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.psize as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.count = 0;
    this.geo.setDrawRange(0, 0);
  }

  private kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    const copy = (arr: Float32Array, n: number) => { for (let k = 0; k < n; k++) arr[i * n + k] = arr[last * n + k]; };
    copy(this.pos, 3); copy(this.vel, 3); copy(this.col, 4); copy(this.cA, 3); copy(this.cB, 3);
    copy(this.size, 1); copy(this.life, 1); copy(this.maxLife, 1); copy(this.s0, 1); copy(this.sEnd, 1); copy(this.grav, 1); copy(this.drag, 1);
  }
}
