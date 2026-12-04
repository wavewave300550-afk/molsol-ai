/**
 * Effect building blocks (slashes, rings, pillars, projectiles, beams, magic circles...)
 * composed by the battle view into normal attacks and cinematic ultimates.
 */
import * as THREE from 'three';
import { Ease, type Clock } from '../../core/tween';
import { glowTexture } from '../materials';
import { Particles } from './particles';

const v = () => new THREE.Vector3();

function gradientCyl(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, 24, 6, true);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const a = Math.pow(1 - y, 1.4) * Math.min(1, y * 8 + 0.3);
    col.set([a, a, a], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function arcGeo(): THREE.BufferGeometry {
  // a crescent swoosh: ring sector with brightness fading toward the tail and edges
  const segs = 28, rings = 4;
  const inner = 0.72, outer = 1.0, arc = Math.PI * 1.25;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = -arc / 2 + arc * t;
    for (let j = 0; j <= rings; j++) {
      const u = j / rings;
      const thick = 0.25 + 0.75 * Math.sin(t * Math.PI);
      const r = outer - (outer - inner) * u * thick;
      pos.push(Math.cos(ang) * r, 0, Math.sin(ang) * r);
      const a = Math.pow(t, 1.6) * (1 - u) * 1.2;
      col.push(a, a, a);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < rings; j++) {
    const a = i * (rings + 1) + j, b = a + rings + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

function ringGeo(): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0.82, 1, 48, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}

let circleTex: THREE.Texture | null = null;
/** Procedural anime-style magic circle. */
export function magicCircleTexture(): THREE.Texture {
  if (circleTex) return circleTex;
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.translate(S / 2, S / 2);
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  g.shadowColor = '#fff';
  g.shadowBlur = 8;
  const circle = (r: number, w: number) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); };
  circle(246, 5); circle(232, 2); circle(176, 3); circle(120, 2); circle(60, 3);
  const star = (r: number, n: number, step: number, w: number) => {
    g.lineWidth = w; g.beginPath();
    for (let i = 0; i <= n; i++) { const a = ((i * step) / n) * Math.PI * 2 - Math.PI / 2; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  };
  star(176, 6, 2, 2.5); star(176, 6, 1, 1.5); star(120, 5, 2, 2);
  // rune ticks between the outer rings
  for (let i = 0; i < 48; i++) {
    g.save(); g.rotate((i / 48) * Math.PI * 2);
    g.lineWidth = 2;
    const k = i % 4;
    g.beginPath();
    if (k === 0) { g.moveTo(0, -238); g.lineTo(0, -228); g.moveTo(-5, -233); g.lineTo(5, -233); }
    else if (k === 1) { g.arc(0, -233, 4, 0, Math.PI * 2); }
    else if (k === 2) { g.moveTo(-5, -228); g.lineTo(0, -238); g.lineTo(5, -228); }
    else { g.moveTo(-4, -237); g.lineTo(4, -229); g.moveTo(4, -237); g.lineTo(-4, -229); }
    g.stroke(); g.restore();
  }
  for (let i = 0; i < 12; i++) { g.save(); g.rotate((i / 12) * Math.PI * 2); g.beginPath(); g.arc(0, -205, 10, 0, Math.PI * 2); g.lineWidth = 2; g.stroke(); g.restore(); }
  circleTex = new THREE.CanvasTexture(c);
  return circleTex;
}

export interface OrbHandle {
  mesh: THREE.Object3D;
  remove(): void;
}

export class Fx {
  readonly particles = new Particles();
  readonly group = new THREE.Group();
  private geo = { cyl: gradientCyl(), arc: arcGeo(), ring: ringGeo(), sphere: new THREE.SphereGeometry(1, 20, 14), plane: new THREE.PlaneGeometry(1, 1) };
  private live = new Set<THREE.Object3D>();

  constructor(scene: THREE.Scene, private clock: Clock) {
    this.group.add(this.particles.points);
    scene.add(this.group);
  }

  update(dt: number): void {
    this.particles.update(dt);
  }

  clear(): void {
    for (const o of this.live) this.disposeObj(o);
    this.live.clear();
    this.particles.clear();
  }

  dispose(): void {
    this.clear();
    this.group.removeFromParent();
  }

  private mat(color: number, vertexColors = true, map?: THREE.Texture): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors, side: THREE.DoubleSide, map: map ?? null, toneMapped: false });
  }

  private addObj<T extends THREE.Object3D>(o: T): T {
    o.renderOrder = 8;
    this.group.add(o);
    this.live.add(o);
    return o;
  }

  private disposeObj(o: THREE.Object3D): void {
    o.removeFromParent();
    o.traverse((x) => {
      const m = (x as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.dispose();
    });
    this.live.delete(o);
  }

  // ------------------------------------------------------------------ primitives
  slash(pos: THREE.Vector3, yaw: number, color: number, scale = 1.2, tilt = 0.5, dur = 0.3): void {
    const m = this.addObj(new THREE.Mesh(this.geo.arc, this.mat(color)));
    m.position.copy(pos);
    m.rotation.set(tilt, yaw, 0, 'YXZ');
    m.scale.setScalar(scale);
    const mat = m.material as THREE.MeshBasicMaterial;
    void this.clock.tween(dur, (e) => {
      m.rotation.y = yaw - 1.2 + e * 1.6;
      m.scale.setScalar(scale * (0.85 + 0.3 * e));
      mat.opacity = 1 - e * e;
    }, Ease.outCubic).then(() => this.disposeObj(m));
    this.particles.emit(10, { pos, spread: 0.4 * scale, color, speed: 3, life: [0.2, 0.45], size: [0.06, 0.14] });
  }

  ring(pos: THREE.Vector3, color: number, r0: number, r1: number, dur = 0.5, y = 0.05): void {
    const m = this.addObj(new THREE.Mesh(this.geo.ring, this.mat(color, false)));
    m.position.set(pos.x, y, pos.z);
    const mat = m.material as THREE.MeshBasicMaterial;
    void this.clock.tween(dur, (e) => {
      m.scale.setScalar(r0 + (r1 - r0) * e);
      mat.opacity = 1 - e;
    }, Ease.outCubic).then(() => this.disposeObj(m));
  }

  /** rotating magic circle on the ground; returns a remover */
  circle(pos: THREE.Vector3, color: number, radius: number, dur = 1.2, hold = false): OrbHandle {
    const m = this.addObj(new THREE.Mesh(this.geo.plane, this.mat(color, false, magicCircleTexture())));
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos.x, pos.y + 0.06, pos.z);
    const mat = m.material as THREE.MeshBasicMaterial;
    let alive = true;
    const off = this.clock.onFrame((dt) => { m.rotation.z += dt * 0.9; });
    const remove = () => {
      if (!alive) return;
      alive = false;
      void this.clock.tween(0.3, (e) => { mat.opacity = 1 - e; }).then(() => { off(); this.disposeObj(m); });
    };
    void this.clock.tween(0.35, (e) => { m.scale.setScalar(radius * 2 * (0.3 + 0.7 * e)); mat.opacity = e; }, Ease.outBack);
    if (!hold) void this.clock.wait(dur).then(remove);
    return { mesh: m, remove };
  }

  pillar(pos: THREE.Vector3, color: number, radius = 0.6, height = 8, dur = 0.9): void {
    const m = this.addObj(new THREE.Mesh(this.geo.cyl, this.mat(color)));
    m.position.set(pos.x, 0, pos.z);
    const mat = m.material as THREE.MeshBasicMaterial;
    void this.clock.tween(dur, (e, raw) => {
      const grow = Math.min(1, raw * 5);
      m.scale.set(radius * (0.3 + 0.7 * grow) * (1 - raw * 0.5), height * grow, radius * (0.3 + 0.7 * grow) * (1 - raw * 0.5));
      mat.opacity = raw < 0.6 ? 1 : 1 - (raw - 0.6) / 0.4;
      m.rotation.y += 0.05;
      void e;
    }).then(() => this.disposeObj(m));
    this.ring(pos, color, radius * 0.5, radius * 2.6, dur * 0.7);
  }

  burst(pos: THREE.Vector3, color: number, n = 24, speed = 4, size = 0.25, color2?: number): void {
    this.particles.emit(n, { pos, spread: 0.15, radial: speed, speed: speed * 0.4, color, color2, life: [0.3, 0.7], size: [size * 0.6, size], sizeEnd: 0.2, drag: 3 });
  }

  sparks(pos: THREE.Vector3, color: number, n = 14): void {
    this.particles.emit(n, { pos, spread: 0.1, speed: 6, up: 0.6, color, color2: 0xffffff, life: [0.2, 0.45], size: [0.05, 0.1], gravity: 9, drag: 1 });
  }

  flare(pos: THREE.Vector3, color: number, size = 1.5, dur = 0.35): void {
    const s = this.addObj(new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false })));
    s.position.copy(pos);
    void this.clock.tween(dur, (e) => {
      s.scale.setScalar(size * (0.4 + 0.8 * e));
      s.material.opacity = 1 - e;
    }, Ease.outCubic).then(() => this.disposeObj(s));
  }

  /** glowing sphere (moons, singularities, shields). Caller animates / removes. */
  orb(pos: THREE.Vector3, color: number, radius: number, opts: { core?: number; opacity?: number } = {}): OrbHandle {
    const grp = this.addObj(new THREE.Group());
    grp.position.copy(pos);
    const outer = new THREE.Mesh(this.geo.sphere, this.mat(color, false));
    (outer.material as THREE.MeshBasicMaterial).opacity = opts.opacity ?? 0.55;
    outer.scale.setScalar(radius);
    grp.add(outer);
    if (opts.core !== undefined) {
      const core = new THREE.Mesh(this.geo.sphere, new THREE.MeshBasicMaterial({ color: opts.core, toneMapped: false }));
      core.scale.setScalar(radius * 0.7);
      grp.add(core);
    }
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
    spr.scale.setScalar(radius * 4);
    grp.add(spr);
    return { mesh: grp, remove: () => this.disposeObj(grp) };
  }

  dome(pos: THREE.Vector3, color: number, radius: number, dur = 1.0): void {
    const m = this.addObj(new THREE.Mesh(this.geo.sphere, this.mat(color, false)));
    m.position.set(pos.x, 0, pos.z);
    const mat = m.material as THREE.MeshBasicMaterial;
    void this.clock.tween(dur, (_e, raw) => {
      const g = Math.min(1, raw * 4);
      m.scale.set(radius * g, radius * 0.9 * g, radius * g);
      mat.opacity = 0.45 * (raw < 0.7 ? 1 : 1 - (raw - 0.7) / 0.3);
    }, Ease.outCubic).then(() => this.disposeObj(m));
  }

  beam(from: THREE.Vector3, to: THREE.Vector3, color: number, width = 0.25, dur = 0.4): void {
    const m = this.addObj(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 12, 1, true), this.mat(color, false)));
    const mid = v().addVectors(from, to).multiplyScalar(0.5);
    const len = from.distanceTo(to);
    m.position.copy(mid);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v().subVectors(to, from).normalize());
    const mat = m.material as THREE.MeshBasicMaterial;
    void this.clock.tween(dur, (_e, raw) => {
      const w = width * (raw < 0.2 ? raw / 0.2 : 1 - (raw - 0.2) / 0.8) * (0.85 + 0.3 * Math.random());
      m.scale.set(w, len, w);
      mat.opacity = 1;
    }).then(() => { m.geometry.dispose(); this.disposeObj(m); });
    this.flare(to, color, 1.6, dur);
  }

  lightning(from: THREE.Vector3, to: THREE.Vector3, color: number, dur = 0.35): void {
    const segs = 10;
    const pts = new Float32Array((segs + 1) * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const line = this.addObj(new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, toneMapped: false })));
    const jag = () => {
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const j = i === 0 || i === segs ? 0 : 0.45;
        pts[i * 3] = from.x + (to.x - from.x) * t + (Math.random() - 0.5) * j;
        pts[i * 3 + 1] = from.y + (to.y - from.y) * t + (Math.random() - 0.5) * j;
        pts[i * 3 + 2] = from.z + (to.z - from.z) * t + (Math.random() - 0.5) * j;
      }
      geo.attributes.position.needsUpdate = true;
    };
    jag();
    let acc = 0;
    void this.clock.tween(dur, (_e, raw) => {
      acc++;
      if (acc % 2 === 0) jag();
      (line.material as THREE.LineBasicMaterial).opacity = 1 - raw;
    }).then(() => { geo.dispose(); this.disposeObj(line); });
    this.beam(from, to, color, 0.12, dur * 0.8);
  }

  /** Fire a projectile; resolves on arrival. */
  projectile(from: THREE.Vector3, to: THREE.Vector3, color: number, o: { dur?: number; arc?: number; size?: number; kind?: 'orb' | 'arrow' | 'paper' | 'shard'; trail?: number } = {}): Promise<void> {
    const dur = o.dur ?? 0.35;
    const size = o.size ?? 0.35;
    let obj: THREE.Object3D;
    if (o.kind === 'arrow') {
      const grp = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 5), new THREE.MeshBasicMaterial({ color: 0x8a6a42 }));
      shaft.rotation.x = Math.PI / 2;
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 5), new THREE.MeshBasicMaterial({ color: 0xdfe6ee }));
      head.rotation.x = Math.PI / 2;
      head.position.z = 0.4;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      glow.scale.setScalar(0.6);
      glow.position.z = 0.35;
      grp.add(shaft, head, glow);
      obj = grp;
    } else if (o.kind === 'paper') {
      const grp = new THREE.Group();
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.42), new THREE.MeshBasicMaterial({ color: 0xf8f0d8, side: THREE.DoubleSide }));
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.3), new THREE.MeshBasicMaterial({ color: 0xc0303a, side: THREE.DoubleSide }));
      mark.position.z = 0.002;
      grp.add(p, mark);
      obj = grp;
    } else if (o.kind === 'shard') {
      obj = new THREE.Mesh(new THREE.OctahedronGeometry(size * 0.5), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
      obj.scale.set(0.6, 0.6, 1.8);
    } else {
      obj = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      obj.scale.setScalar(size * 2.2);
    }
    this.addObj(obj);
    obj.position.copy(from);
    const prev = from.clone();
    const arc = o.arc ?? 0;
    return this.clock.tween(dur, (_e, raw) => {
      const p = v().lerpVectors(from, to, raw);
      p.y += Math.sin(raw * Math.PI) * arc;
      obj.position.copy(p);
      if (o.kind === 'arrow' || o.kind === 'shard') obj.lookAt(v().copy(p).add(v().subVectors(p, prev).normalize()));
      if (o.kind === 'paper') { obj.rotation.z += 0.4; obj.rotation.y += 0.2; }
      this.particles.emit(o.trail ?? 2, { pos: p, spread: 0.06, color, life: [0.15, 0.35], size: [size * 0.35, size * 0.7], sizeEnd: 0.1 });
      prev.copy(p);
    }).then(() => {
      obj.traverse((x) => (x as THREE.Mesh).geometry?.dispose?.());
      this.disposeObj(obj);
    });
  }

  /** big falling object (meteor / moon / spear of light). */
  async meteor(from: THREE.Vector3, to: THREE.Vector3, color: number, size = 0.8, dur = 0.5): Promise<void> {
    const o = this.orb(from, color, size, { core: 0xffffff, opacity: 0.6 });
    await this.clock.tween(dur, (e) => {
      o.mesh.position.lerpVectors(from, to, e);
      this.particles.emit(4, { pos: o.mesh.position, spread: size * 0.6, color, life: [0.2, 0.5], size: [size * 0.5, size], sizeEnd: 0.2 });
    }, Ease.inQuad);
    o.remove();
    this.burst(to, color, 40, 7, 0.5, 0xffffff);
    this.ring(to, color, 0.5, 4, 0.6);
    this.flare(to, 0xffffff, 4, 0.4);
  }

  /** rising aura particles around a point (ultimate charge) */
  aura(pos: THREE.Vector3, color: number, radius = 0.8, n = 6): void {
    this.particles.emit(n, { pos, spread: radius, spreadY: 0.15, vel: new THREE.Vector3(0, 2.5, 0), color, color2: 0xffffff, life: [0.4, 0.9], size: [0.12, 0.3], sizeEnd: 0.1, drag: 0.5 });
  }
}
