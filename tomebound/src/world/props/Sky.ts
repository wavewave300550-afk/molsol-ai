import * as THREE from 'three';
import { glowTexture } from '../../render/textures';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uBelow;
uniform float uTime;
varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col;
  if (h > 0.0) {
    col = mix(uHorizon, uMid, smoothstep(0.0, 0.25, h));
    col = mix(col, uTop, smoothstep(0.25, 0.85, h));
  } else {
    col = mix(uHorizon, uBelow, smoothstep(0.0, -0.35, h));
  }
  // nebula wisps
  float n = noise(d * 3.0 + vec3(uTime * 0.01, 0.0, 0.0)) * 0.6 + noise(d * 7.0) * 0.4;
  float neb = smoothstep(0.55, 0.85, n) * smoothstep(-0.05, 0.4, h);
  col += vec3(0.45, 0.2, 0.7) * neb * 0.35;
  // stars
  vec3 sp = d * 220.0;
  float star = step(0.9975, hash(floor(sp)));
  float tw = 0.6 + 0.4 * sin(uTime * 2.0 + hash(floor(sp) + 3.0) * 30.0);
  col += vec3(1.0, 0.95, 1.0) * star * tw * smoothstep(0.05, 0.4, h) * 1.6;
  gl_FragColor = vec4(col, 1.0);
}
`;

const CLOUD_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uShadow;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
void main() {
  vec2 p = (vUv - 0.5) * 18.0;
  float n = fbm(p + vec2(uTime * 0.03, uTime * 0.015));
  float n2 = fbm(p * 1.7 - vec2(uTime * 0.02, 0.0));
  float c = smoothstep(0.35, 0.75, n * 0.7 + n2 * 0.4);
  float r = length(vUv - 0.5) * 2.0;
  float fade = 1.0 - smoothstep(0.55, 1.0, r);
  vec3 col = mix(uShadow, uColor, c);
  gl_FragColor = vec4(col, (0.25 + c * 0.75) * fade);
}
`;

/** Twilight sky dome, moon and a sea of clouds below the floating hub. */
export class Sky {
  readonly group = new THREE.Group();
  private skyMat: THREE.ShaderMaterial;
  private cloudMat: THREE.ShaderMaterial;
  private puffs: THREE.Sprite[] = [];
  private time = 0;

  constructor() {
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uTop: { value: new THREE.Color(0x070722) },
        uMid: { value: new THREE.Color(0x2a1a5c) },
        uHorizon: { value: new THREE.Color(0xc0587a) },
        uBelow: { value: new THREE.Color(0x1a1238) },
        uTime: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), this.skyMat);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.group.add(dome);

    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(0xffe6f2).multiplyScalar(2.2), fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    moon.position.set(-90, 70, -110);
    moon.scale.setScalar(26);
    const moonDisc = new THREE.Mesh(new THREE.CircleGeometry(5.5, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff1f6).multiplyScalar(1.6), fog: false }));
    moonDisc.position.copy(moon.position);
    moonDisc.lookAt(0, 0, 0);
    this.group.add(moon, moonDisc);

    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: CLOUD_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xd99ac8) },
        uShadow: { value: new THREE.Color(0x3a2660) },
      },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), this.cloudMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -30;
    sea.renderOrder = -5;
    this.group.add(sea);

    // drifting cloud puffs around the platform
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(0xb48ad8).multiplyScalar(0.55), transparent: true, depthWrite: false, opacity: 0.55, fog: true }));
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
      const r = 45 + Math.random() * 40;
      s.position.set(Math.cos(a) * r, -18 + Math.random() * 14, Math.sin(a) * r);
      s.scale.set(40 + Math.random() * 30, 14 + Math.random() * 8, 1);
      this.puffs.push(s);
      this.group.add(s);
    }
  }

  update(dt: number, center: THREE.Vector3): void {
    this.time += dt;
    this.skyMat.uniforms.uTime.value = this.time;
    this.cloudMat.uniforms.uTime.value = this.time;
    this.group.position.set(center.x, 0, center.z);
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      const a = Math.atan2(p.position.z, p.position.x) + dt * 0.004 * (i % 2 ? 1 : -1);
      const r = Math.hypot(p.position.x, p.position.z);
      p.position.x = Math.cos(a) * r;
      p.position.z = Math.sin(a) * r;
    }
  }
}
