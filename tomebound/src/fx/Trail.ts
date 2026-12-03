import * as THREE from 'three';

const VERT = /* glsl */ `
attribute float aT;
varying float vT;
varying float vSide;
attribute float aSide;
void main() {
  vT = aT;
  vSide = aSide;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uCore;
uniform float uOpacity;
varying float vT;
varying float vSide;
void main() {
  float fade = pow(1.0 - vT, 1.6);
  float edge = 1.0 - abs(vSide);
  float core = smoothstep(0.55, 1.0, edge);
  vec3 col = mix(uColor, uCore, core * (1.0 - vT));
  float a = fade * smoothstep(0.0, 0.6, edge) * uOpacity;
  gl_FragColor = vec4(col, a);
}
`;

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

/**
 * Camera-facing ribbon that follows a moving point (projectile tails, dodge
 * streaks). Geometry is rebuilt each frame from a short history buffer.
 */
export class Trail {
  readonly mesh: THREE.Mesh;
  private history: THREE.Vector3[];
  private n: number;
  private filled = 0;
  private geom: THREE.BufferGeometry;
  private posAttr: THREE.BufferAttribute;
  readonly material: THREE.ShaderMaterial;
  width: number;
  /** Fading out after the owner died (seconds left). */
  fading = -1;
  private fadeDuration = 0.25;
  active = false;

  constructor(segments = 14, width = 0.3, color: THREE.ColorRepresentation = 0x66ccff, core: THREE.ColorRepresentation = 0xffffff) {
    this.n = segments;
    this.width = width;
    this.history = Array.from({ length: segments }, () => new THREE.Vector3());
    const verts = segments * 2;
    const pos = new Float32Array(verts * 3);
    const t = new Float32Array(verts);
    const side = new Float32Array(verts);
    for (let i = 0; i < segments; i++) {
      t[i * 2] = t[i * 2 + 1] = i / (segments - 1);
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
    }
    const idx: number[] = [];
    for (let i = 0; i < segments - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geom = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(pos, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geom.setAttribute('position', this.posAttr);
    this.geom.setAttribute('aT', new THREE.BufferAttribute(t, 1));
    this.geom.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    this.geom.setIndex(idx);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uCore: { value: new THREE.Color(core) },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geom, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.visible = false;
  }

  setColor(color: THREE.ColorRepresentation, intensity = 1.5, core: THREE.ColorRepresentation = 0xffffff): void {
    (this.material.uniforms.uColor.value as THREE.Color).set(color).multiplyScalar(intensity);
    (this.material.uniforms.uCore.value as THREE.Color).set(core).multiplyScalar(intensity);
  }

  reset(p: THREE.Vector3): void {
    for (const h of this.history) h.copy(p);
    this.filled = 1;
    this.fading = -1;
    this.material.uniforms.uOpacity.value = 1;
    this.active = true;
    this.mesh.visible = true;
  }

  push(p: THREE.Vector3): void {
    for (let i = this.n - 1; i > 0; i--) this.history[i].copy(this.history[i - 1]);
    this.history[0].copy(p);
    this.filled = Math.min(this.n, this.filled + 1);
  }

  /** Begin fading; the trail keeps collapsing toward its head. */
  release(duration = 0.25): void {
    if (this.fading < 0) {
      this.fading = duration;
      this.fadeDuration = duration;
    }
  }

  /** Returns false once fully faded (owner may recycle it). */
  update(dt: number, camera: THREE.Camera): boolean {
    if (!this.active) return false;
    if (this.fading >= 0) {
      this.fading -= dt;
      // collapse the tail toward the head
      this.push(this.history[0]);
      this.material.uniforms.uOpacity.value = Math.max(0, this.fading / this.fadeDuration);
      if (this.fading <= 0) {
        this.active = false;
        this.mesh.visible = false;
        return false;
      }
    }
    const camPos = camera.position;
    const arr = this.posAttr.array as Float32Array;
    for (let i = 0; i < this.n; i++) {
      const p = this.history[Math.min(i, this.filled - 1)];
      const prev = this.history[Math.max(0, Math.min(i - 1, this.filled - 1))];
      const next = this.history[Math.min(i + 1, this.filled - 1)];
      tmpA.subVectors(prev, next);
      if (tmpA.lengthSq() < 1e-8) tmpA.set(1, 0, 0);
      tmpB.subVectors(camPos, p);
      tmpC.crossVectors(tmpA, tmpB).normalize();
      const w = this.width * (1 - (i / (this.n - 1)) * 0.85);
      arr[i * 6] = p.x - tmpC.x * w;
      arr[i * 6 + 1] = p.y - tmpC.y * w;
      arr[i * 6 + 2] = p.z - tmpC.z * w;
      arr[i * 6 + 3] = p.x + tmpC.x * w;
      arr[i * 6 + 4] = p.y + tmpC.y * w;
      arr[i * 6 + 5] = p.z + tmpC.z * w;
    }
    this.posAttr.needsUpdate = true;
    return true;
  }

  hide(): void {
    this.active = false;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.geom.dispose();
    this.material.dispose();
  }
}
