/**
 * Ribbon trails.
 *
 * - SwingTrail: a sheet between two moving points (weapon base → tip). Each frame the
 *   pair is sampled; older samples fade out, giving the classic anime sword arc.
 * - PathRibbon: a camera-facing strip through a polyline (projectile tails, lightning).
 * Both are additive, HDR-bright, and fade along age and across width.
 */
import * as THREE from 'three';
import { noiseTexture } from './textures';

const SWING_VERT = /* glsl */ `
attribute float aAge; attribute float aSide;
varying float vAge; varying float vSide; varying vec2 vN;
uniform float uTime;
void main() {
  vAge = aAge; vSide = aSide;
  vN = vec2(aAge * 2.0 - uTime * 3.0, aSide);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SWING_FRAG = /* glsl */ `
uniform vec3 uColor; uniform vec3 uCore; uniform float uOpacity; uniform sampler2D uNoise;
varying float vAge; varying float vSide; varying vec2 vN;
void main() {
  float fresh = 1.0 - vAge;
  float edge = pow(vSide, 2.2);              // brightest at the blade tip edge
  float n = texture2D(uNoise, vN * vec2(0.8, 1.6)).r;
  float a = fresh * fresh * (0.25 + 0.75 * edge) * (0.55 + 0.7 * n) * uOpacity;
  vec3 col = mix(uColor, uCore, smoothstep(0.55, 1.0, edge * fresh));
  gl_FragColor = vec4(col * a, 1.0);
}`;

export class SwingTrail {
  readonly mesh: THREE.Mesh;
  private a: THREE.Vector3[] = [];
  private b: THREE.Vector3[] = [];
  private ages: number[] = [];
  private pos: Float32Array;
  private age: Float32Array;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  alive = true;
  sampling = true;

  constructor(color: number, private readonly life = 0.16, private readonly max = 26, intensity = 2.4) {
    this.pos = new Float32Array(max * 2 * 3);
    this.age = new Float32Array(max * 2);
    const side = new Float32Array(max * 2);
    for (let i = 0; i < max; i++) { side[i * 2] = 0; side[i * 2 + 1] = 1; }
    const idx: number[] = [];
    for (let i = 0; i < max - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAge', new THREE.BufferAttribute(this.age, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    this.geo = g;
    const c = new THREE.Color(color).multiplyScalar(intensity);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: c }, uCore: { value: new THREE.Color(1, 1, 1).multiplyScalar(intensity * 1.3) }, uOpacity: { value: 1 }, uTime: { value: 0 }, uNoise: { value: noiseTexture() } },
      vertexShader: SWING_VERT,
      fragmentShader: SWING_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
  }

  /** add the current base/tip pair */
  push(base: THREE.Vector3, tip: THREE.Vector3): void {
    if (!this.sampling) return;
    const last = this.b[this.b.length - 1];
    if (last && last.distanceToSquared(tip) < 1e-5) return;
    this.a.push(base.clone());
    this.b.push(tip.clone());
    this.ages.push(0);
    if (this.a.length > this.max) { this.a.shift(); this.b.shift(); this.ages.shift(); }
  }

  update(dt: number, t: number): void {
    this.mat.uniforms.uTime.value = t;
    for (let i = 0; i < this.ages.length; i++) this.ages[i] += dt;
    while (this.ages.length && this.ages[0] > this.life) { this.a.shift(); this.b.shift(); this.ages.shift(); }
    const n = this.a.length;
    for (let i = 0; i < n; i++) {
      // newest sample last: smooth the strip by writing samples in order
      const ai = this.a[i], bi = this.b[i];
      this.pos.set([ai.x, ai.y, ai.z, bi.x, bi.y, bi.z], i * 6);
      const ag = Math.min(1, this.ages[i] / this.life);
      this.age[i * 2] = ag;
      this.age[i * 2 + 1] = ag;
    }
    this.geo.setDrawRange(0, Math.max(0, (n - 1) * 6));
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAge.needsUpdate = true;
    if (!this.sampling && n === 0) this.alive = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}

const RIB_VERT = /* glsl */ `
attribute float aU; attribute float aV;
varying float vU; varying float vV;
void main() { vU = aU; vV = aV; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const RIB_FRAG = /* glsl */ `
uniform vec3 uColor; uniform vec3 uCore; uniform float uOpacity; uniform float uHead;
varying float vU; varying float vV;
void main() {
  float across = 1.0 - abs(vV * 2.0 - 1.0);
  float core = pow(across, 6.0);
  float along = mix(1.0, smoothstep(0.0, 1.0, vU), uHead);
  float a = (pow(across, 1.6) * 0.75 + core) * along * uOpacity;
  vec3 col = mix(uColor, uCore, core);
  gl_FragColor = vec4(col * a, 1.0);
}`;

/** Camera-facing strip through points (u: 0 tail → 1 head). */
export class PathRibbon {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private geo: THREE.BufferGeometry;
  readonly mat: THREE.ShaderMaterial;
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private tmpC = new THREE.Vector3();

  constructor(private readonly max: number, color: number, intensity = 2.2, headFade = 1) {
    this.pos = new Float32Array(max * 2 * 3);
    const u = new Float32Array(max * 2);
    const vv = new Float32Array(max * 2);
    for (let i = 0; i < max; i++) { vv[i * 2] = 0; vv[i * 2 + 1] = 1; }
    const idx: number[] = [];
    for (let i = 0; i < max - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aU', new THREE.BufferAttribute(u, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aV', new THREE.BufferAttribute(vv, 1));
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color).multiplyScalar(intensity) }, uCore: { value: new THREE.Color(1, 1, 1).multiplyScalar(intensity * 1.2) }, uOpacity: { value: 1 }, uHead: { value: headFade } },
      vertexShader: RIB_VERT,
      fragmentShader: RIB_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
  }

  /** Rebuild through `pts` (tail first) with half-width `w` (or per-point widths). */
  set(pts: THREE.Vector3[], w: number | ((u: number) => number), camPos: THREE.Vector3): void {
    const n = Math.min(this.max, pts.length);
    const uAttr = this.geo.attributes.aU as THREE.BufferAttribute;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(n - 1, i + 1)];
      const dir = this.tmpA.subVectors(next, prev);
      if (dir.lengthSq() < 1e-8) dir.set(1, 0, 0);
      const view = this.tmpB.subVectors(camPos, p);
      const side = this.tmpC.crossVectors(dir, view).normalize();
      const u = n > 1 ? i / (n - 1) : 1;
      const ww = typeof w === 'number' ? w : w(u);
      this.pos.set([p.x - side.x * ww, p.y - side.y * ww, p.z - side.z * ww, p.x + side.x * ww, p.y + side.y * ww, p.z + side.z * ww], i * 6);
      uAttr.setX(i * 2, u);
      uAttr.setX(i * 2 + 1, u);
    }
    this.geo.setDrawRange(0, Math.max(0, (n - 1) * 6));
    this.geo.attributes.position.needsUpdate = true;
    uAttr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
