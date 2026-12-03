import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Shapes: 0 = filled circle, 1 = cone (sector, opening toward +Y of the plane), 2 = ring band
const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uProgress;
uniform float uShape;
uniform float uAngle;
uniform float uInner;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = 0.0;
  if (uShape > 1.5) {
    if (r < uInner) discard;
    float band = smoothstep(uInner, uInner + 0.03, r) * (1.0 - smoothstep(0.97, 1.0, r));
    a = band * (0.35 + 0.35 * uProgress);
  } else {
    float sectorEdge = 0.0;
    if (uShape > 0.5) {
      float ang = abs(atan(p.x, p.y));
      if (ang > uAngle) discard;
      sectorEdge = 1.0 - smoothstep(0.0, 0.04, (uAngle - ang) * r);
    }
    float rim = smoothstep(0.92, 0.985, r) * (1.0 - smoothstep(0.985, 1.0, r));
    float fill = step(r, uProgress) * 0.32;
    float front = smoothstep(uProgress - 0.05, uProgress, r) * step(r, uProgress) * 0.55;
    float stripes = (sin((p.x + p.y) * 18.0 - uTime * 6.0) * 0.5 + 0.5) * 0.06;
    a = 0.1 + stripes + fill + front + rim * 0.9 + sectorEdge * 0.7;
  }
  gl_FragColor = vec4(uColor, a * uOpacity);
}
`;

export interface TelegraphHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  time: number;
  duration: number;
  /** Seconds of fade-out after expiring. */
  fadeOut: number;
  active: boolean;
  follow: THREE.Object3D | null;
  dispose(): void;
}

/**
 * Ground-decal warnings for enemy attacks. They fill up over their duration so
 * the player can read exactly when a hit lands — the core of fair combat.
 */
export class TelegraphSystem {
  readonly group = new THREE.Group();
  private items: TelegraphHandle[] = [];
  private geom = new THREE.PlaneGeometry(2, 2);
  private time = 0;

  constructor() {
    this.geom.rotateX(-Math.PI / 2);
  }

  private make(shape: number, color: THREE.ColorRepresentation, duration: number): TelegraphHandle {
    let h = this.items.find((i) => !i.active);
    if (!h) {
      const material = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          uColor: { value: new THREE.Color() },
          uProgress: { value: 0 },
          uShape: { value: 0 },
          uAngle: { value: 0.5 },
          uInner: { value: 0.8 },
          uOpacity: { value: 1 },
          uTime: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(this.geom, material);
      mesh.renderOrder = 4;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const handle: TelegraphHandle = {
        mesh,
        material,
        time: 0,
        duration: 1,
        fadeOut: 0.15,
        active: false,
        follow: null,
        dispose: () => {
          handle.time = Math.max(handle.time, handle.duration);
        },
      };
      h = handle;
      this.items.push(h);
    }
    h.active = true;
    h.time = 0;
    h.duration = duration;
    h.follow = null;
    h.mesh.visible = true;
    h.mesh.rotation.set(0, 0, 0);
    const u = h.material.uniforms;
    (u.uColor.value as THREE.Color).set(color).multiplyScalar(1.6);
    u.uShape.value = shape;
    u.uProgress.value = 0;
    u.uOpacity.value = 1;
    return h;
  }

  circle(pos: THREE.Vector3, radius: number, duration: number, color: THREE.ColorRepresentation = 0xff3355): TelegraphHandle {
    const h = this.make(0, color, duration);
    h.mesh.position.set(pos.x, 0.04, pos.z);
    h.mesh.scale.set(radius, 1, radius);
    return h;
  }

  /** Cone opening along `yaw` (model forward convention: +Z rotated by yaw). */
  cone(pos: THREE.Vector3, yaw: number, radius: number, halfAngle: number, duration: number, color: THREE.ColorRepresentation = 0xff3355): TelegraphHandle {
    const h = this.make(1, color, duration);
    h.mesh.position.set(pos.x, 0.04, pos.z);
    h.mesh.scale.set(radius, 1, radius);
    // plane +Y (uv up) maps to world -Z after the -90° X rotation; rotate so it faces yaw
    h.mesh.rotation.y = yaw + Math.PI;
    h.material.uniforms.uAngle.value = halfAngle;
    return h;
  }

  ring(pos: THREE.Vector3, radius: number, inner: number, duration: number, color: THREE.ColorRepresentation = 0xff3355): TelegraphHandle {
    const h = this.make(2, color, duration);
    h.mesh.position.set(pos.x, 0.04, pos.z);
    h.mesh.scale.set(radius, 1, radius);
    h.material.uniforms.uInner.value = inner / radius;
    return h;
  }

  update(dt: number): void {
    this.time += dt;
    for (const h of this.items) {
      if (!h.active) continue;
      h.time += dt;
      const u = h.material.uniforms;
      u.uTime.value = this.time;
      if (h.follow) h.mesh.position.set(h.follow.position.x, 0.04, h.follow.position.z);
      if (h.time <= h.duration) {
        const t = h.time / h.duration;
        u.uProgress.value = t;
        u.uOpacity.value = Math.min(1, h.time / 0.08);
      } else {
        const f = 1 - (h.time - h.duration) / h.fadeOut;
        u.uProgress.value = 1;
        u.uOpacity.value = Math.max(0, f) * 1.6;
        if (f <= 0) {
          h.active = false;
          h.mesh.visible = false;
        }
      }
    }
  }

  clear(): void {
    for (const h of this.items) {
      h.active = false;
      h.mesh.visible = false;
    }
  }

  dispose(): void {
    for (const h of this.items) h.material.dispose();
    this.geom.dispose();
  }
}
