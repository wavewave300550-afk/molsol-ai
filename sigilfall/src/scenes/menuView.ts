/**
 * MenuView: the living 3D backdrops behind every menu — title lineup, adventure diorama
 * with stage nodes, character showcase turntable, summon altar, tower spire, team camp.
 */
import * as THREE from 'three';
import type { EnvTheme } from '../data/campaign';
import { getEnemy } from '../data/enemies';
import { getHero } from '../data/heroes';
import { RACE_INFO } from '../data/races';
import { Clock, Ease } from '../core/tween';
import { Animator } from '../render/anim/animator';
import { buildEnvironment, type Environment } from '../render/environment';
import { G, RigBuilder } from '../render/models/builder';
import { createMiniature, type MiniModel } from '../render/models';
import type { Grade } from '../render/post';
import type { View } from '../render/stage';
import { Fx } from '../render/vfx/effects';

export type MenuMode =
  | { kind: 'title' }
  | { kind: 'adventure'; theme: EnvTheme; nodes: { boss: boolean; cleared: boolean; unlocked: boolean }[]; current: number; leader: string | null; boss: string }
  | { kind: 'showcase'; heroId: string | null }
  | { kind: 'team'; heroIds: (string | null)[] }
  | { kind: 'summon' }
  | { kind: 'tower'; floor: number };

interface Actor { m: MiniModel; a: Animator; spin?: number }

export const NODE_POS: [number, number][] = [[-8.6, 2.2], [-5.2, -1.4], [-1.6, 1.8], [1.9, -1.8], [5.3, 1.4], [9.0, -0.9]];

const HERO_SLOTS: [number, number][] = [[-1.2, -1.1], [-1.2, 1.1], [-3.4, -2.1], [-3.4, 0], [-3.4, 2.1]];

export class MenuView implements View {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.1, 220);
  readonly clock = new Clock();
  readonly fx: Fx;
  mode: MenuMode = { kind: 'title' };
  private envs = new Map<EnvTheme, Environment>();
  private env: Environment | null = null;
  private content = new THREE.Group();
  private actors: Actor[] = [];
  private camPos = new THREE.Vector3(0, 6, 14);
  private camLook = new THREE.Vector3(0, 1, 0);
  private camGoalPos = new THREE.Vector3(0, 6, 14);
  private camGoalLook = new THREE.Vector3(0, 1, 0);
  private orbit = 0;
  private time = 0;
  private w = 1;
  private h = 1;
  private nodeObjs: THREE.Object3D[] = [];
  private spinTarget: THREE.Object3D | null = null;
  private spinVel = 0;
  private portal: THREE.Group | null = null;
  private portalSpeed = 0.4;
  private frameHooks = new Set<() => void>();
  /** horizontal look offset (to keep content clear of side panels) */
  panelShift = 0;

  constructor() {
    this.fx = new Fx(this.scene, this.clock);
    this.scene.add(this.content);
    this.scene.fog = new THREE.Fog(0x000000, 20, 70);
  }

  onFrame(fn: () => void): () => void {
    this.frameHooks.add(fn);
    return () => this.frameHooks.delete(fn);
  }

  private useEnv(theme: EnvTheme): void {
    if (this.env?.theme === theme) return;
    if (this.env) this.env.group.removeFromParent();
    let e = this.envs.get(theme);
    if (!e) {
      e = buildEnvironment(theme);
      this.envs.set(theme, e);
    }
    this.env = e;
    this.scene.add(e.group);
    const fog = this.scene.fog as THREE.Fog;
    const f = e.fog;
    fog.color.setHex(f.color);
    fog.near = f.menuNear ?? f.near;
    fog.far = f.menuFar ?? f.far;
    this.scene.environment = e.envMap;
    this.scene.environmentIntensity = e.envIntensity;
  }

  private clearContent(): void {
    for (const a of this.actors) a.m.dispose();
    this.actors = [];
    this.content.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[];
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      }
    });
    this.content.clear();
    this.nodeObjs = [];
    this.spinTarget = null;
    this.portal = null;
    this.fx.clear();
  }

  private addActor(id: string, side: 'hero' | 'enemy', pos: THREE.Vector3, yaw: number, scale = 1): Actor {
    const def = side === 'hero' ? getHero(id) : getEnemy(id);
    const m = createMiniature(def.model, { side, scale: (def.scale ?? 1) * scale });
    m.group.position.copy(pos);
    m.group.rotation.y = yaw;
    m.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.content.add(m.group);
    const a: Actor = { m, a: new Animator(m.bones, m.kind) };
    this.actors.push(a);
    return a;
  }

  setMode(mode: MenuMode, instant = false): void {
    this.mode = mode;
    this.clearContent();
    this.panelShift = 0;
    switch (mode.kind) {
      case 'title': {
        this.useEnv('altar');
        const ids = ['kaito', 'lucien', 'aldric'];
        ids.forEach((id, i) => this.addActor(id, 'hero', new THREE.Vector3((i - 1) * 2.15, 0, i === 1 ? -0.5 : 0.3), (1 - i) * 0.35 - 0.2));
        // frame the trio on the right so the logo owns the left half of the screen
        this.goal(new THREE.Vector3(-2.5, 3.1, 9.4), new THREE.Vector3(-2.5, 2.6, 0));
        break;
      }
      case 'adventure': this.buildAdventure(mode); break;
      case 'showcase': {
        this.useEnv('twilight');
        if (mode.heroId) {
          const a = this.addActor(mode.heroId, 'hero', new THREE.Vector3(0, 0, 0), 0.25, 1.35);
          this.spinTarget = a.m.group;
          const c = this.fx.circle(new THREE.Vector3(0, 0, 0), parseInt(RACE_INFO[getHero(mode.heroId).race].color.slice(1), 16), 1.4, 0, true);
          c.mesh.userData.keep = true;
        }
        this.goal(new THREE.Vector3(0, 2.2, 7.2), new THREE.Vector3(0, 1.35, 0));
        break;
      }
      case 'team': {
        this.useEnv('verdant');
        mode.heroIds.forEach((id, i) => {
          if (!id) return;
          const [x, z] = HERO_SLOTS[i];
          this.addActor(id, 'hero', new THREE.Vector3(x, 0, z), Math.PI / 2 - 0.5);
        });
        this.campfire(new THREE.Vector3(1.6, 0, 0.2));
        this.goal(new THREE.Vector3(1.0, 4.2, 9.5), new THREE.Vector3(-1.4, 0.9, 0));
        break;
      }
      case 'summon': {
        this.useEnv('rift');
        this.buildPortal();
        this.goal(new THREE.Vector3(-1.6, 3.2, 10.5), new THREE.Vector3(-2.4, 2.0, 0));
        break;
      }
      case 'tower': {
        this.useEnv('tower');
        this.buildSpire();
        this.goal(new THREE.Vector3(-1.5, 2.2, 12.5), new THREE.Vector3(-3.2, 5.5, -4));
        break;
      }
    }
    if (instant) {
      this.camPos.copy(this.camGoalPos);
      this.camLook.copy(this.camGoalLook);
    }
  }

  private goal(pos: THREE.Vector3, look: THREE.Vector3): void {
    this.camGoalPos.copy(pos);
    this.camGoalLook.copy(look);
  }

  // ------------------------------------------------------------------ adventure diorama
  private buildAdventure(mode: Extract<MenuMode, { kind: 'adventure' }>): void {
    this.useEnv(mode.theme);
    const pts = NODE_POS.slice(0, mode.nodes.length).map(([x, z]) => new THREE.Vector3(x, 0.03, z));
    // dirt path ribbon
    if (pts.length > 1) {
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.4);
      const N = 120;
      const pos: number[] = [];
      const col: number[] = [];
      const path = new THREE.Color(mode.theme === 'rift' ? 0x5a3a7a : mode.theme === 'cinder' ? 0x3a2622 : mode.theme === 'twilight' ? 0xc8b8a0 : 0x8a6a48);
      for (let i = 0; i <= N; i++) {
        const p = curve.getPoint(i / N);
        const t = curve.getTangent(i / N);
        const nx = -t.z, nz = t.x;
        const w = 0.42;
        pos.push(p.x + nx * w, 0.04, p.z + nz * w, p.x - nx * w, 0.04, p.z - nz * w);
        const unlockedUpTo = (mode.nodes.findIndex((n) => !n.unlocked) + mode.nodes.length) % (mode.nodes.length + 1) || mode.nodes.length;
        const lit = i / N <= (Math.max(0, unlockedUpTo - 1)) / (pts.length - 1);
        const c = path.clone().multiplyScalar(lit ? 1 : 0.55);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
      const idx: number[] = [];
      for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      m.receiveShadow = true;
      this.content.add(m);
      // stepping stones
      const rb = new RigBuilder();
      for (let i = 4; i < N; i += 7) {
        const p = curve.getPoint(i / N);
        rb.add('root', G.cyl(0.16, 0.18, 0.05, 7), 0xb0a898, { pos: [p.x + Math.sin(i) * 0.15, 0.06, p.z + Math.cos(i) * 0.15] });
      }
      rb.finalize();
      this.content.add(rb.root);
    }
    // pedestals
    mode.nodes.forEach((n, i) => {
      const p = pts[i];
      const rb = new RigBuilder();
      const stone = n.unlocked ? 0x8a8298 : 0x4a4652;
      const r = n.boss ? 0.95 : 0.7;
      rb.add('root', G.cyl(r, r * 1.12, 0.32, 18), stone, { pos: [0, 0.16, 0] });
      rb.add('root', G.torus(r * 1.02, 0.04, 5, 24), n.cleared ? 0xf2c14e : n.boss ? 0xd04a3a : 0x6a6a7a, { pos: [0, 0.3, 0], rot: [Math.PI / 2, 0, 0] });
      const crystal = n.boss ? 0xff4a3a : n.cleared ? 0xffd36a : n.unlocked ? 0x7ff3ff : 0x3a3a4a;
      rb.add('root', G.oct(n.boss ? 0.32 : 0.22), crystal, { pos: [0, n.boss ? 2.4 : 1.4, 0], scl: [0.7, 1.5, 0.7], kind: n.unlocked ? 'glow' : 'body' });
      if (n.cleared && !n.boss) {
        rb.add('root', G.cyl(0.03, 0.03, 1.3, 5), 0x6a4a2a, { pos: [0.45, 0.9, 0] });
        rb.add('root', G.box(0.45, 0.3, 0.02, 0), 0xc83a3a, { pos: [0.68, 1.35, 0] });
      }
      rb.finalize({ rim: 0xffffff });
      rb.root.position.copy(p);
      rb.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.content.add(rb.root);
      const anchor = new THREE.Object3D();
      anchor.position.set(p.x, 0.35, p.z);
      this.content.add(anchor);
      this.nodeObjs.push(anchor);
    });
    // chapter boss lurking at the final node
    const last = pts[pts.length - 1];
    if (last && !mode.nodes[mode.nodes.length - 1].cleared) {
      const b = this.addActor(mode.boss, 'enemy', new THREE.Vector3(last.x + 0.4, 0.32, last.z - 1.3), -0.6, 0.55);
      b.m.group.scale.setScalar(1);
    }
    // party leader at the current node
    if (mode.leader) {
      const p = pts[Math.min(mode.current, pts.length - 1)];
      this.addActor(mode.leader, 'hero', new THREE.Vector3(p.x - 0.95, 0.02, p.z + 0.85), 0.9, 0.8);
    }
    this.goal(new THREE.Vector3(0.4, 11, 13.2), new THREE.Vector3(0.4, 0, 0.2));
  }

  /** Screen position for adventure node i (CSS px). */
  nodeScreen(i: number): { x: number; y: number } | null {
    const o = this.nodeObjs[i];
    if (!o) return null;
    const v = o.getWorldPosition(new THREE.Vector3()).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h };
  }

  focusNode(i: number | null): void {
    if (this.mode.kind !== 'adventure') return;
    if (i == null) { this.goal(new THREE.Vector3(0.4, 11, 13.2), new THREE.Vector3(0.4, 0, 0.2)); return; }
    const [x, z] = NODE_POS[i];
    const look = new THREE.Vector3(x + 2.9, 0, z * 0.35);
    this.goal(new THREE.Vector3(look.x, 9.8, look.z + 12.4), look);
  }

  // ------------------------------------------------------------------ props
  private campfire(p: THREE.Vector3): void {
    const rb = new RigBuilder();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      rb.add('root', G.ico(0.16, 0), 0x7a7a80, { pos: [Math.cos(a) * 0.45, 0.08, Math.sin(a) * 0.45] });
      rb.add('root', G.cyl(0.05, 0.06, 0.7, 5), 0x6a4a2a, { pos: [Math.cos(a) * 0.15, 0.18, Math.sin(a) * 0.15], rot: [Math.sin(a) * 0.9, 0, Math.cos(a) * 0.9] });
    }
    rb.finalize();
    rb.root.position.copy(p);
    this.content.add(rb.root);
    const light = new THREE.PointLight(0xff9a40, 6, 6, 1.6);
    light.position.copy(p).setY(0.8);
    this.content.add(light);
    const off = this.clock.onFrame(() => {
      if (!light.parent) { off(); return; }
      light.intensity = 5 + Math.random() * 2;
      this.fx.particles.emit(1, { pos: p.clone().setY(0.25), spread: 0.15, vel: new THREE.Vector3(0, 1.4, 0), speed: 0.3, color: 0xffd040, color2: 0xff3010, life: [0.4, 0.8], size: [0.15, 0.3], sizeEnd: 0.2, drag: 0.3 });
    });
  }

  private buildPortal(): void {
    const g = new THREE.Group();
    g.position.set(-2.4, 0, 0);
    const rb = new RigBuilder();
    rb.add('root', G.cyl(2.4, 2.7, 0.35, 32), 0x3a3050, { pos: [0, 0.17, 0] });
    rb.add('root', G.cyl(1.9, 1.9, 0.06, 32), 0x5a4a7a, { pos: [0, 0.37, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      rb.add('root', G.box(0.35, 2.2, 0.35, 0.05), 0x6a6088, { pos: [Math.cos(a) * 2.5, 1.2, Math.sin(a) * 2.5] });
      rb.add('root', G.oct(0.22), i % 2 ? 0xff58d2 : 0x7ff3ff, { pos: [Math.cos(a) * 2.5, 2.6, Math.sin(a) * 2.5], kind: 'glow', scl: [0.7, 1.5, 0.7] });
    }
    rb.finalize({ rim: 0xffffff });
    g.add(rb.root);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.09, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffe27a, toneMapped: false }));
    ring.position.y = 2.4;
    ring.name = 'ring';
    g.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.04, 6, 48), new THREE.MeshBasicMaterial({ color: 0xff58d2, toneMapped: false }));
    ring2.position.y = 2.4;
    ring2.name = 'ring2';
    g.add(ring2);
    this.content.add(g);
    const c = this.fx.circle(new THREE.Vector3(-2.4, 0.33, 0), 0xffe27a, 1.85, 0, true);
    c.mesh.userData.keep = true;
    this.portal = g;
    this.portalSpeed = 0.5;
  }

  private buildSpire(): void {
    const rb = new RigBuilder();
    const x = -4, z = -6;
    let y = 0;
    for (let i = 0; i < 9; i++) {
      const r = 2.6 - i * 0.22;
      const h = 2.2;
      rb.add('root', G.cyl(r * 0.92, r, h, 12), i % 2 ? 0x8a88a8 : 0x9a98b8, { pos: [x, y + h / 2, z] });
      rb.add('root', G.cyl(r * 1.06, r * 1.06, 0.18, 12), 0xd8c890, { pos: [x, y + h, z] });
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + i * 0.4;
        rb.add('root', G.box(0.28, 0.5, 0.05, 0), 0x9fd8ff, { pos: [x + Math.cos(a) * r * 0.93, y + h * 0.55, z + Math.sin(a) * r * 0.93], rot: [0, -a + Math.PI / 2, 0], kind: 'glow' });
      }
      y += h;
    }
    rb.add('root', G.cone(0.9, 2.6, 12), 0x6a6aa0, { pos: [x, y + 1.3, z] });
    rb.add('root', G.oct(0.5), 0x9fd8ff, { pos: [x, y + 3.2, z], kind: 'glow', scl: [0.7, 1.6, 0.7] });
    rb.finalize({ rim: 0xffffff });
    rb.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.content.add(rb.root);
  }

  // ------------------------------------------------------------------ summon animation
  async summonSequence(best: 'hero' | 'none'): Promise<void> {
    const center = new THREE.Vector3(-2.4, 2.4, 0);
    this.portalSpeed = 3;
    const col = best === 'hero' ? 0xffe27a : 0x7ff3ff;
    await this.clock.tween(1.3, (k) => {
      this.portalSpeed = 0.5 + k * 9;
      this.fx.particles.emit(4, { pos: center, spread: 3.2, spreadY: 0.6, radial: -4, color: col, color2: 0xff58d2, life: [0.6, 0.8], size: [0.1, 0.25], drag: 0 });
    }, Ease.inQuad);
    this.fx.pillar(new THREE.Vector3(-2.4, 0, 0), col, 1.8, 16, 1.2);
    this.fx.flare(center, 0xffffff, 12, 0.6);
    this.fx.burst(center, col, 90, 10, 0.4, 0xffffff);
    this.portalSpeed = 0.5;
  }

  /** stand a hero on the altar after a summon */
  showOnAltar(id: string | null): void {
    for (const a of this.actors) a.m.dispose();
    for (const a of this.actors) a.m.group.removeFromParent();
    this.actors = [];
    if (!id) return;
    const a = this.addActor(id, 'hero', new THREE.Vector3(-2.4, 0.4, 0), 0.2, 1.15);
    void a.a.play('victory');
  }

  // ------------------------------------------------------------------ input (drag to rotate showcase)
  drag(dx: number): void {
    if (this.spinTarget) this.spinVel = dx * 0.012;
  }

  // ------------------------------------------------------------------ frame
  /** menus read as a tabletop diorama: gentle tilt-shift outside the focus band */
  grade(): Partial<Grade> {
    const tilt = this.mode.kind === 'adventure' ? 0.75 : this.mode.kind === 'title' ? 0.45 : this.mode.kind === 'showcase' ? 0.5 : 0.55;
    return { ...(this.env?.grade ?? {}), tilt, tiltCenter: this.mode.kind === 'adventure' ? 0.45 : 0.5, tiltWidth: this.mode.kind === 'adventure' ? 0.26 : 0.3 };
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 1.5 ? 46 : 36;
    this.camera.updateProjectionMatrix();
    this.fx.particles.setScale(h * Math.min(2, window.devicePixelRatio || 1), this.camera.fov);
  }

  update(dt: number, t: number): void {
    this.clock.update(dt);
    this.time += dt;
    const k = 1 - Math.pow(0.02, dt);
    this.camPos.lerp(this.camGoalPos, k);
    this.camLook.lerp(this.camGoalLook, k);
    this.orbit = Math.sin(this.time * 0.15) * 0.35;
    // narrower screens (iPhone SE / 8 at 16:9) pull the camera back so wide dioramas stay framed
    const fit = Math.max(1, 2.1 / Math.max(0.5, this.w / Math.max(1, this.h)));
    const base = fit > 1 ? this.camLook.clone().add(this.camPos.clone().sub(this.camLook).multiplyScalar(fit)) : this.camPos.clone();
    const p = base.add(new THREE.Vector3(Math.sin(this.time * 0.2) * 0.3, Math.sin(this.time * 0.27) * 0.1, 0));
    if (this.mode.kind === 'title') p.x += this.orbit * 2;
    this.camera.position.copy(p);
    this.camera.lookAt(this.camLook.clone().add(new THREE.Vector3(this.panelShift, 0, 0)));
    for (const a of this.actors) a.a.update(dt);
    if (this.spinTarget) {
      this.spinTarget.rotation.y += this.spinVel + dt * 0.25 * (Math.abs(this.spinVel) < 0.002 ? 1 : 0);
      this.spinVel *= Math.pow(0.05, dt);
    }
    if (this.portal) {
      const r = this.portal.getObjectByName('ring');
      const r2 = this.portal.getObjectByName('ring2');
      if (r) { r.rotation.y += dt * this.portalSpeed; r.rotation.x = Math.sin(this.time) * 0.3; }
      if (r2) { r2.rotation.x += dt * this.portalSpeed * 0.8; }
      this.fx.aura(new THREE.Vector3(-2.4, 0.4, 0), 0xff58d2, 1.6, 1);
    }
    this.env?.update(dt, t, this.fx);
    this.fx.update(dt);
    for (const fn of this.frameHooks) fn();
  }

  dispose(): void {
    this.clearContent();
    for (const e of this.envs.values()) e.dispose();
    this.envs.clear();
    this.fx.dispose();
  }
}
