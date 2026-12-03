import * as THREE from 'three';
import type { World } from '../World';
import type { GateGroup } from '../LevelParser';
import { TILE_FREE, TILE_GATE } from '../CollisionMap';
import { glowMaterial, stylizedMaterial } from '../../render/materials';
import { glyphTexture } from '../../render/textures';
import { Shape } from '../../fx/Particles';

const BARRIER_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const BARRIER_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uOpacity;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
void main() {
  float lines = smoothstep(0.85, 1.0, sin((vUv.y * 14.0 - uTime * 2.0)) * 0.5 + 0.5);
  float hex = smoothstep(0.92, 1.0, sin(vUv.x * 40.0) * sin(vUv.y * 24.0 + uTime));
  float edge = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.7, 1.0, vUv.y));
  float sparkle = step(0.995, hash(floor(vUv * vec2(60.0, 40.0)) + floor(uTime * 6.0)));
  float a = (0.18 + lines * 0.35 + hex * 0.3 + sparkle) * edge * uOpacity;
  gl_FragColor = vec4(uColor, a);
}
`;

/**
 * Arcane portcullis across a doorway. Closed: iron bars rise and an energy
 * barrier shimmers; the tiles become solid. Seals (boss doors) additionally
 * show one sigil per encounter that must be cleared before they open.
 */
export class Gate {
  readonly root = new THREE.Group();
  closed = false;
  private bars = new THREE.Group();
  private barrier: THREE.Mesh;
  private barrierMat: THREE.ShaderMaterial;
  private barsY = -3;
  private barrierOpacity = 0;
  private time = 0;
  private sigils: THREE.Sprite[] = [];
  private center = new THREE.Vector3();
  private width: number;

  constructor(
    private world: World,
    readonly group: GateGroup,
    levelWidth: number,
    readonly color: number,
    sigilCount = 0,
  ) {
    const T = world.collision.tileSize;
    const xs = group.tiles.map((t) => t % levelWidth);
    const ys = group.tiles.map((t) => Math.floor(t / levelWidth));
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    this.center.set(((minX + maxX + 1) / 2) * T, 0, ((minY + maxY + 1) / 2) * T);
    this.width = (group.horizontal ? maxX - minX + 1 : maxY - minY + 1) * T;
    this.root.position.copy(this.center);
    if (!group.horizontal) this.root.rotation.y = Math.PI / 2;

    const iron = stylizedMaterial({ color: 0x2b2838, roughness: 0.45, metalness: 0.8, rim: 0x9b8cff, rimStrength: 0.25 });
    const gold = stylizedMaterial({ color: 0xc9a050, roughness: 0.3, metalness: 0.8 });
    const tipMat = glowMaterial(color, 2.4);
    const nBars = Math.round(this.width / 0.5);
    const barGeo = new THREE.CylinderGeometry(0.07, 0.07, 3.0, 8);
    const tipGeo = new THREE.ConeGeometry(0.11, 0.3, 6);
    for (let i = 0; i < nBars; i++) {
      const x = -this.width / 2 + (i + 0.5) * (this.width / nBars);
      const bar = new THREE.Mesh(barGeo, iron);
      bar.position.set(x, 1.5, 0);
      bar.castShadow = true;
      const tip = new THREE.Mesh(tipGeo, tipMat);
      tip.position.set(x, 3.1, 0);
      this.bars.add(bar, tip);
    }
    for (const y of [0.6, 2.2]) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(this.width, 0.12, 0.16), gold);
      cross.position.y = y;
      cross.castShadow = true;
      this.bars.add(cross);
    }
    const plate = new THREE.Mesh(new THREE.CircleGeometry(0.32, 6), tipMat);
    plate.position.set(0, 1.4, 0.1);
    const plateBack = plate.clone();
    plateBack.position.z = -0.1;
    plateBack.rotation.y = Math.PI;
    this.bars.add(plate, plateBack);
    this.bars.position.y = this.barsY;

    this.barrierMat = new THREE.ShaderMaterial({
      vertexShader: BARRIER_VERT,
      fragmentShader: BARRIER_FRAG,
      uniforms: { uColor: { value: new THREE.Color(color).multiplyScalar(1.8) }, uTime: { value: 0 }, uOpacity: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.barrier = new THREE.Mesh(new THREE.PlaneGeometry(this.width, 3.4), this.barrierMat);
    this.barrier.position.y = 1.7;
    this.barrier.visible = false;
    this.barrier.renderOrder = 6;

    for (let i = 0; i < sigilCount; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glyphTexture(400 + i), color: new THREE.Color(color).multiplyScalar(2.5), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
      );
      s.scale.setScalar(0.9);
      s.position.set((i - (sigilCount - 1) / 2) * 1.2, 4.0, 0.3);
      this.sigils.push(s);
      this.root.add(s);
    }

    this.root.add(this.bars, this.barrier);
    world.scene.add(this.root);
  }

  /** Light up `lit` of the seal sigils (cleared encounters dim theirs). */
  setSigils(remaining: number): void {
    this.sigils.forEach((s, i) => {
      const on = i < remaining;
      (s.material as THREE.SpriteMaterial).color.set(on ? this.color : 0x332a44).multiplyScalar(on ? 2.5 : 1);
    });
  }

  setClosed(closed: boolean, silent = false): void {
    if (this.closed === closed) return;
    this.closed = closed;
    const T = this.world.collision.tileSize;
    void T;
    const lw = this.world.collision.width;
    for (const t of this.group.tiles) this.world.collision.set(t % lw, Math.floor(t / lw), closed ? TILE_GATE : TILE_FREE);
    if (!silent) {
      this.world.game.audio.play(closed ? 'gateClose' : 'gateOpen');
      const fx = this.world.fx;
      fx.burst(new THREE.Vector3(this.center.x, 0.4, this.center.z), {
        count: 30,
        color: this.color,
        speed: 4,
        size: 0.3,
        life: 0.6,
        spread: this.width / 2,
        up: 0.8,
        shape: Shape.Sparkle,
      });
      fx.burst(new THREE.Vector3(this.center.x, 0.2, this.center.z), { count: 14, color: 0x6a6480, speed: 2, size: 0.8, sizeEnd: 1.4, life: 0.7, spread: this.width / 2, additive: false });
    }
    if (silent) {
      this.barsY = closed ? 0 : -3;
      this.bars.position.y = this.barsY;
    }
  }

  /** Push the player out if a gate closes on top of them. */
  private evictEntities(): void {
    for (const e of this.world.entities) {
      if (!e.alive) continue;
      this.world.collision.resolveCircle(e.position, e.radius);
    }
  }

  update(dt: number): void {
    this.time += dt;
    const target = this.closed ? 0 : -3.1;
    const speed = this.closed ? 9 : 4;
    const prev = this.barsY;
    this.barsY += Math.sign(target - this.barsY) * Math.min(Math.abs(target - this.barsY), speed * dt);
    if (prev !== this.barsY) this.bars.position.y = this.barsY;
    if (this.closed && prev < -0.5 && this.barsY >= -0.5) this.evictEntities();
    this.barrierOpacity += ((this.closed ? 1 : 0) - this.barrierOpacity) * Math.min(1, dt * 4);
    this.barrier.visible = this.barrierOpacity > 0.01;
    this.barrierMat.uniforms.uOpacity.value = this.barrierOpacity;
    this.barrierMat.uniforms.uTime.value = this.time;
    for (let i = 0; i < this.sigils.length; i++) {
      const s = this.sigils[i];
      s.position.y = 4.0 + Math.sin(this.time * 1.5 + i) * 0.15;
      (s.material as THREE.SpriteMaterial).opacity = this.barrierOpacity;
    }
  }
}
