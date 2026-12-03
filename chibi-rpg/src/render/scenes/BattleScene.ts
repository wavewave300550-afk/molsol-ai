import * as THREE from 'three';
import type { Sfx } from '../../core/audio';
import type { ArenaTheme, FormationSlot, Side } from '../../core/types';
import { ease, lerp, Tweens } from '../../core/tween';
import type { BattleUnit } from '../../battle/types';
import { BattleFx } from '../fx/BattleFx';
import { merge, outlinedMesh, outlineMaterial, paint, place, setOutlinesVisible, toonMaterial } from '../materials';
import { createUnitModel, type UnitModel } from '../models/modelFactory';
import { signatureMoves, type MoveStage, type SignatureMoves } from '../moves';
import type { SceneLike } from '../RenderSystem';
import { addLights, makeClouds, makeFarIslands, makeFlowers, makeTrees, setScreenShift, skyBackground, SKY_DAY, SKY_DUSK, Sparkles } from './sceneKit';

/** Formation layout on the ground (x: team axis, z: depth towards camera). */
const FRONT_X = 0.9;
const BACK_X = 2.0;
const FRONT_Z = [-1.35, 1.35];
const BACK_Z = [-2.7, 0, 2.7];

export function slotPosition(side: Side, slot: FormationSlot): THREE.Vector3 {
  const s = side === 'player' ? -1 : 1;
  if (slot.row === 'front') return new THREE.Vector3(s * FRONT_X, 0, FRONT_Z[slot.index] ?? 0);
  return new THREE.Vector3(s * BACK_X, 0, BACK_Z[slot.index] ?? 0);
}

/**
 * Oblique side camera: looks across the field from the side and above, so the
 * teams read left (player) vs right (enemy) while the formation depth (rows
 * spread towards the camera) uses the height of the portrait screen.
 */
const CAM_YAW = 0;
const CAM_PITCH = THREE.MathUtils.degToRad(40);

/** Units face the other team, turned three-quarters towards the camera so faces stay visible. */
const FACING_PLAYER = Math.PI / 2 - 0.75;
const FACING_ENEMY = -(Math.PI / 2 - 0.75);

/** Glassy gold bubble: bright rim (fresnel) with faint honeycomb, clear in the middle. */
function shieldBubbleMaterial(hex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: hex }, color: { value: new THREE.Color(0xf0b23e) }, opacity: { value: 1 } },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vUv = uv;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D map;
      uniform vec3 color;
      uniform float opacity;
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float hex = texture2D(map, vUv * vec2(4.0, 2.0)).a;
        float a = (rim * 0.8 + hex * 0.16 * (0.35 + rim)) * opacity;
        gl_FragColor = vec4(mix(color, vec3(1.0), rim * 0.35), a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
}

interface UnitView {
  uid: string;
  side: Side;
  model: UnitModel;
  home: THREE.Vector3;
  facing: number;
  proxy: THREE.Mesh;
  alive: boolean;
  /** Character-specific choreography (null = shared moves). */
  moves: SignatureMoves | null;
  /** Honeycomb bubble shown while the unit has a shield. */
  shield: THREE.Mesh | null;
}

/**
 * The 3D battlefield: arena, units, camera framing, picking and animation
 * primitives. Game rules live in BattleEngine; sequencing in BattleController.
 */
export class BattleScene implements SceneLike, MoveStage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  readonly tweens = new Tweens();
  readonly fx: BattleFx;
  private views = new Map<string, UnitView>();
  private raycaster = new THREE.Raycaster();
  private width = 1;
  private height = 1;
  private bandTop = 0.16;
  private bandBottom = 0.2;
  private sparkles: Sparkles;
  private activeRing: THREE.Mesh;
  private targetRings: THREE.Mesh[] = [];

  // camera
  private baseTarget = new THREE.Vector3(0, 0.55, 0);
  private baseDir = new THREE.Vector3();
  private baseDistance = 20;
  private baseShift = 0;
  private focus = new THREE.Vector3();
  private focusAmount = 0;
  private zoom = 1;
  private shakeAmp = 0;
  /** Textures created for this scene only (released in dispose). */
  private ownedTextures: THREE.Texture[] = [];
  /** Sound hook (the controller plugs in the audio system). */
  sfxHandler: (name: Sfx) => void = () => {};

  constructor(units: readonly BattleUnit[], theme: ArenaTheme, public outlines: boolean) {
    this.fx = new BattleFx(this.tweens);
    const sky = skyBackground(theme === 'tower' ? SKY_DUSK : SKY_DAY);
    this.scene.background = sky;
    this.ownedTextures.push(sky);
    addLights(this.scene, theme === 'tower' ? { sky: 0xf0e6ff, ground: 0xffd9ea, hemi: 1.85, key: 2.0, sun: 0xfff0f6 } : {});
    this.scene.add(theme === 'tower' ? this.buildTowerArena() : this.buildMeadowArena());
    this.sparkles = new Sparkles(theme === 'tower' ? 50 : 36, { x: 16, y: [0.2, 6], z: 10, cz: -2 }, theme === 'tower' ? 0xfff6c8 : 0xfffbe0, 0.18);
    this.scene.add(this.sparkles.points);
    this.scene.add(this.fx.group);

    this.activeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.56, 40),
      new THREE.MeshBasicMaterial({ color: 0x7fe0c0, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.activeRing.rotation.x = -Math.PI / 2;
    this.activeRing.position.y = 0.03;
    this.activeRing.visible = false;
    this.activeRing.renderOrder = 2;
    this.scene.add(this.activeRing);

    for (const u of units) this.addUnit(u);
    setOutlinesVisible(this.scene, outlines);

    // pitch / yaw of the camera, looking from the front-side and above
    this.baseDir.set(Math.sin(CAM_YAW) * Math.cos(CAM_PITCH), Math.sin(CAM_PITCH), Math.cos(CAM_YAW) * Math.cos(CAM_PITCH)).normalize();
  }

  // -------------------------------------------------------------------------
  // Arena
  // -------------------------------------------------------------------------

  private buildMeadowArena(): THREE.Object3D {
    const g = new THREE.Group();
    const parts: THREE.BufferGeometry[] = [];
    parts.push(paint(place(new THREE.CylinderGeometry(30, 30, 0.4, 48), [0, -0.2, -6]), '#c9f1d8'));
    parts.push(paint(place(new THREE.CylinderGeometry(4.6, 4.6, 0.04, 48), [0, 0.0, 0], [0, 0, 0], [1, 1, 0.82]), '#e6f9e8'));
    parts.push(paint(place(new THREE.TorusGeometry(4.6, 0.05, 6, 64), [0, 0.03, 0], [Math.PI / 2, 0, 0], [1, 0.82, 1]), '#fff3c4'));
    // pastel stepping stones around the edge
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      parts.push(paint(place(new THREE.CylinderGeometry(0.22, 0.24, 0.06, 10), [Math.cos(a) * 5.2, 0.02, Math.sin(a) * 5.2 * 0.82]), i % 2 ? '#ffe3ef' : '#fff6e2'));
    }
    // rocks & bushes
    for (const [x, z, s, c] of [
      [-6.5, -3.5, 0.6, '#efe4ff'],
      [6.8, -3.2, 0.5, '#efe4ff'],
      [-5.2, 3.6, 0.45, '#ffe9d6'],
      [5.6, 3.4, 0.55, '#ffe9d6'],
    ] as Array<[number, number, number, string]>) {
      parts.push(paint(place(new THREE.DodecahedronGeometry(s, 0), [x, s * 0.5, z], [x, z, 0], [1, 0.7, 1]), c));
      parts.push(paint(place(new THREE.SphereGeometry(s * 0.9, 10, 8), [x + s * 1.2, s * 0.5, z + 0.3], [0, 0, 0], [1, 0.8, 1]), '#b8ecc8'));
    }
    g.add(outlinedMesh(merge(parts), toonMaterial({ vertexColors: true }), outlineMaterial(0x8e6f9a, 0.03)));
    g.add(
      makeTrees([
        { x: -7.5, z: -7, s: 1.6 },
        { x: -4, z: -9, s: 1.9 },
        { x: 0.5, z: -10.5, s: 2.1 },
        { x: 4.6, z: -9.2, s: 1.8 },
        { x: 8, z: -6.8, s: 1.5 },
        { x: -9.5, z: -2, s: 1.3 },
        { x: 9.8, z: -1.5, s: 1.3 },
        { x: -8.2, z: 4.5, s: 1.0 },
        { x: 8.6, z: 4.8, s: 1.0 },
      ]),
    );
    g.add(makeFlowers(140, { inner: 5.4, outer: 11, avoid: [] }, 7));
    g.add(
      makeClouds([
        { x: -10, y: 7, z: -24, s: 2.2 },
        { x: 7, y: 9, z: -28, s: 2.6 },
        { x: 18, y: 6, z: -22, s: 1.8 },
        { x: -20, y: 9, z: -26, s: 2 },
      ]),
    );
    g.add(makeFarIslands([{ x: -14, y: 8, z: -30, s: 1.8 }, { x: 13, y: 11, z: -34, s: 2.2 }]));
    return g;
  }

  private buildTowerArena(): THREE.Object3D {
    const g = new THREE.Group();
    // tiled floor texture
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d')!;
    x.fillStyle = '#d8c8f4';
    x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        x.fillStyle = (i + j) % 2 ? '#f3ecff' : '#e2d4fb';
        x.beginPath();
        x.roundRect(i * 64 + 3, j * 64 + 3, 58, 58, 10);
        x.fill();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(5, 5);
    tex.anisotropy = 4;
    this.ownedTextures.push(tex);
    const floorMat = toonMaterial();
    floorMat.map = tex;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(9.5, 48), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.01; // sits just above the plinth top (avoids z-fighting)
    g.add(floor);

    const parts: THREE.BufferGeometry[] = [];
    parts.push(paint(place(new THREE.CylinderGeometry(9.6, 10, 1.2, 48), [0, -0.62, 0]), '#d9c6ff'));
    parts.push(paint(place(new THREE.TorusGeometry(4.6, 0.06, 6, 64), [0, 0.04, 0], [Math.PI / 2, 0, 0], [1, 0.82, 1]), '#ffd37a'));
    // crenellated wall behind
    for (let i = 0; i < 26; i++) {
      const a = Math.PI + 0.25 + (i / 25) * (Math.PI - 0.5);
      const px = Math.cos(a) * 9.2;
      const pz = Math.sin(a) * 9.2;
      parts.push(paint(place(new THREE.BoxGeometry(1.0, 0.9, 0.5), [px, 0.45, pz], [0, -a + Math.PI / 2, 0]), '#efe4ff'));
      if (i % 2 === 0) parts.push(paint(place(new THREE.BoxGeometry(0.6, 0.5, 0.5), [px, 1.15, pz], [0, -a + Math.PI / 2, 0]), '#efe4ff'));
    }
    // pillars with banners
    for (const s of [-1, 1]) {
      for (const pz of [-5.5, 2.5]) {
        const px = s * (pz < 0 ? 6.5 : 7.4);
        parts.push(paint(place(new THREE.CylinderGeometry(0.35, 0.42, 3.2, 12), [px, 1.6, pz]), '#fff6ea'));
        parts.push(paint(place(new THREE.CylinderGeometry(0.5, 0.5, 0.25, 12), [px, 3.25, pz]), '#ffe7a3'));
        parts.push(paint(place(new THREE.SphereGeometry(0.28, 12, 10), [px, 3.6, pz]), '#fff4c2'));
        parts.push(paint(place(new THREE.BoxGeometry(0.7, 1.4, 0.04), [px, 2.2, pz + 0.4]), s < 0 ? '#ffc8dd' : '#bfe3ff'));
        parts.push(paint(place(new THREE.ConeGeometry(0.35, 0.3, 3), [px, 1.36, pz + 0.4], [Math.PI, 0, 0], [1, 1, 0.12]), s < 0 ? '#ffc8dd' : '#bfe3ff'));
      }
    }
    g.add(outlinedMesh(merge(parts), toonMaterial({ vertexColors: true }), outlineMaterial(0x7a6390, 0.03)));
    g.add(
      makeClouds([
        { x: -12, y: -2, z: -20, s: 2.4 },
        { x: 10, y: -1, z: -22, s: 2.8 },
        { x: 0, y: -3, z: -26, s: 3 },
      ]),
    );
    g.add(makeFarIslands([{ x: -16, y: 4, z: -32, s: 2 }, { x: 15, y: 7, z: -36, s: 2.4 }]));
    return g;
  }

  // -------------------------------------------------------------------------
  // Units
  // -------------------------------------------------------------------------

  private addUnit(u: BattleUnit): void {
    const model = createUnitModel(u.model, u.race, { outlines: this.outlines, boss: u.boss });
    const home = slotPosition(u.side, u.slot);
    const facing = u.side === 'player' ? FACING_PLAYER : FACING_ENEMY;
    model.root.position.copy(home);
    model.root.rotation.y = facing;
    this.scene.add(model.root);
    const proxy = new THREE.Mesh(
      new THREE.CylinderGeometry(model.radius * 1.5, model.radius * 1.5, model.height * 1.15, 10),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    proxy.position.set(home.x, model.height * 0.55, home.z);
    proxy.userData.uid = u.uid;
    this.scene.add(proxy);
    this.views.set(u.uid, { uid: u.uid, side: u.side, model, home, facing, proxy, alive: true, moves: signatureMoves(model.charId), shield: null });
  }

  view(uid: string): UnitView {
    const v = this.views.get(uid);
    if (!v) throw new Error(`No view ${uid}`);
    return v;
  }

  /** Signature moves of a unit, if its character has them. */
  movesFor(uid: string): SignatureMoves | null {
    return this.view(uid).moves;
  }

  sfx(name: Sfx): void {
    this.sfxHandler(name);
  }

  /** Eases the camera focus towards a point (amount 0..1) with a zoom factor (1 = default). */
  cameraFocus(at: THREE.Vector3, amount: number, zoom: number, seconds: number): Promise<void> {
    const fa = this.focusAmount;
    const z = this.zoom;
    const t0 = this.baseTarget.clone().lerp(this.focus, fa);
    const t1 = this.baseTarget.clone().lerp(at, amount);
    return this.tweens.run(seconds, (k) => {
      // move the look-at point in a straight line while the focus target changes
      const a = lerp(fa, amount, k);
      this.focusAmount = a;
      if (a > 0.001) this.focus.copy(t0).lerp(t1, k).addScaledVector(this.baseTarget, -(1 - a)).divideScalar(a);
      this.zoom = lerp(z, zoom, k);
    }, ease.inOut);
  }

  /** Shows or hides the honeycomb shield bubble around a unit. */
  setShield(uid: string, on: boolean): void {
    const v = this.view(uid);
    if (on && !v.shield) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 14), shieldBubbleMaterial(this.fx.hexTexture));
      const scale = 1 / v.model.root.scale.x;
      m.scale.set(Math.max(0.52, v.model.radius * 1.45) * scale, v.model.height * 0.6 * scale, Math.max(0.52, v.model.radius * 1.45) * scale);
      m.position.y = v.model.height * 0.48 * scale;
      m.renderOrder = 3;
      v.model.action.add(m);
      v.shield = m;
    } else if (!on && v.shield) {
      v.shield.removeFromParent();
      v.shield.geometry.dispose();
      (v.shield.material as THREE.Material).dispose();
      v.shield = null;
    }
  }

  /** Shield applied: a honeycomb dome pops around the unit. */
  shieldFlash(uid: string): void {
    const v = this.view(uid);
    void this.fx.hexDome(v.model.root.position, 0xffd98a, Math.max(0.7, v.model.radius * 2.1), 0.7);
    this.fx.rise(this.anchor(uid, 0.3), 0xffe9a8, 5);
  }

  /** Taunt applied: a beam from the taunter to the unit and a flash over its head. */
  tauntLink(source: string, target: string): void {
    void this.fx.beam(this.anchor(source, 0.62), this.anchor(target, 0.62), 0xff9a4a, 0.045, 0.55);
    void this.fx.glow(this.anchor(target, 1.05), 0xffa14a, 0.7, 0.5);
    this.fx.burst(this.anchor(target, 0.95), 0xffc27a, 4, { speed: 1.2, size: 0.2 });
  }

  /** World position of a point on the unit (0 = feet, 1 = head top). */
  anchor(uid: string, k = 0.6): THREE.Vector3 {
    const v = this.view(uid);
    const p = v.model.root.position.clone();
    p.y += v.model.height * k;
    return p;
  }

  /** CSS pixel position (relative to the canvas) of a point on a unit. */
  toScreen(uid: string, k = 1.05): { x: number; y: number } {
    const p = this.anchor(uid, k).project(this.camera);
    return { x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height };
  }

  /** Raycast pick: returns the uid under a CSS pixel position. */
  pick(x: number, y: number, side: Side): string | null {
    const ndc = new THREE.Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const proxies = [...this.views.values()].filter((v) => v.alive && v.side === side).map((v) => v.proxy);
    const hits = this.raycaster.intersectObjects(proxies, false);
    return hits.length ? (hits[0].object.userData.uid as string) : null;
  }

  setActive(uid: string | null): void {
    if (!uid) {
      this.activeRing.visible = false;
      return;
    }
    const v = this.view(uid);
    this.activeRing.visible = true;
    this.activeRing.position.x = v.home.x;
    this.activeRing.position.z = v.home.z;
    this.activeRing.userData.base = v.model.radius / 0.36;
    this.activeRing.scale.setScalar(this.activeRing.userData.base as number);
    (this.activeRing.material as THREE.MeshBasicMaterial).color.set(v.side === 'player' ? 0x7fe0c0 : 0xff9ec4);
  }

  /** Pulsing rings under tappable enemies. */
  setTargetable(uids: string[]): void {
    for (const r of this.targetRings) {
      this.scene.remove(r);
      r.geometry.dispose();
      (r.material as THREE.Material).dispose();
    }
    this.targetRings = [];
    for (const uid of uids) {
      const v = this.view(uid);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.46, 0.52, 40),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(v.home.x, 0.035, v.home.z);
      ring.scale.setScalar(v.model.radius / 0.36);
      ring.userData.base = v.model.radius / 0.36;
      ring.renderOrder = 2;
      this.scene.add(ring);
      this.targetRings.push(ring);
    }
  }

  // -------------------------------------------------------------------------
  // Animation primitives (return promises; `onImpact` fires at the hit frame)
  // -------------------------------------------------------------------------

  /** Melee: hop to the target, swing, hop back. */
  async meleeAttack(uid: string, targetUid: string, color: THREE.ColorRepresentation, onImpact: () => void, big = false): Promise<void> {
    const v = this.view(uid);
    const t = this.view(targetUid);
    const dir = t.home.clone().sub(v.home).setY(0).normalize();
    const stop = t.home.clone().addScaledVector(dir, -(t.model.radius + v.model.radius + 0.15));
    const start = v.home.clone();
    const root = v.model.root;
    const face = Math.atan2(dir.x, dir.z);
    root.rotation.y = face;
    await this.tweens.run(0.26, (k) => {
      root.position.lerpVectors(start, stop, k);
      root.position.y = Math.sin(k * Math.PI) * 0.45;
      v.model.action.rotation.x = k * 0.25;
    }, ease.inOut);
    await this.tweens.run(0.12, (k) => {
      v.model.setSwing(k);
      v.model.action.rotation.x = 0.25 + k * 0.15;
    }, ease.out);
    this.fx.slash(this.anchor(targetUid, 0.5).addScaledVector(dir, -0.2), color, uid.startsWith('e'), big);
    onImpact();
    await this.tweens.run(0.16, (k) => {
      v.model.setSwing(1 - k);
      v.model.action.rotation.x = 0.4 * (1 - k);
    }, ease.out);
    await this.tweens.run(0.28, (k) => {
      root.position.lerpVectors(stop, start, k);
      root.position.y = Math.sin(k * Math.PI) * 0.35;
    }, ease.inOut);
    root.position.copy(start);
    root.rotation.y = v.facing;
    v.model.action.rotation.x = 0;
  }

  /** Ranged: lean back, fire a projectile. */
  async rangedAttack(uid: string, targetUid: string, color: THREE.ColorRepresentation, onImpact: () => void, big = false): Promise<void> {
    const v = this.view(uid);
    await this.tweens.run(0.16, (k) => {
      v.model.setSwing(k * 0.8);
      v.model.action.rotation.z = (v.side === 'player' ? 1 : -1) * k * 0.12;
    }, ease.out);
    const from = this.anchor(uid, 0.55);
    const to = this.anchor(targetUid, 0.5);
    await this.fx.projectile(from, to, color, big ? 0.4 : 0.3, big ? 0.24 : 0.14);
    this.fx.burst(to, color, big ? 16 : 9);
    onImpact();
    await this.tweens.run(0.2, (k) => {
      v.model.setSwing(0.8 * (1 - k));
      v.model.action.rotation.z = (v.side === 'player' ? 1 : -1) * (1 - k) * 0.12;
    }, ease.out);
  }

  /** Magic: raise the hand, circles appear under the targets, a burst falls. */
  async magicAttack(uid: string, targets: string[], color: THREE.ColorRepresentation, onImpact: () => void, big = false): Promise<void> {
    const v = this.view(uid);
    this.fx.circle(v.home, color, 0.7, 0.8);
    await this.tweens.run(0.24, (k) => {
      v.model.setSwing(k);
      v.model.root.position.y = Math.sin(k * Math.PI * 0.5) * 0.18;
    }, ease.out);
    for (const t of targets) this.fx.circle(this.view(t).home, color, big ? 0.95 : 0.7, 0.9);
    await this.tweens.wait(0.22);
    for (const t of targets) {
      const at = this.anchor(t, 0.5);
      this.fx.burst(at, color, big ? 14 : 8, { speed: 3 });
      this.fx.pillar(this.view(t).home, color, big ? 3.2 : 2.2, 0.6, 0.45);
    }
    onImpact();
    await this.tweens.run(0.25, (k) => {
      v.model.setSwing(1 - k);
      v.model.root.position.y = (1 - k) * 0.18;
    }, ease.inOut);
    v.model.root.position.y = 0;
  }

  /** Support: cheerful hop, sparkles on allies. */
  async supportCast(uid: string, targets: string[], color: THREE.ColorRepresentation, onImpact: () => void): Promise<void> {
    const v = this.view(uid);
    this.fx.circle(v.home, color, 0.8, 1);
    await this.tweens.run(0.3, (k) => {
      v.model.root.position.y = Math.sin(k * Math.PI) * 0.3;
      v.model.setSwing(Math.sin(k * Math.PI));
    }, ease.linear);
    for (const t of targets) {
      this.fx.pillar(this.view(t).home, color, 2.2, 0.8, 0.42);
      this.fx.rise(this.anchor(t, 0.4), color, 8);
    }
    onImpact();
    await this.tweens.wait(0.35);
  }

  /** Ultimate wind-up: camera pushes in, pillar of light on the caster. */
  async ultimateCharge(uid: string, color: THREE.ColorRepresentation): Promise<void> {
    const v = this.view(uid);
    this.focus.copy(v.home).setY(0.6);
    this.fx.pillar(v.home, color, 4, 1.0, 0.7);
    this.fx.circle(v.home, color, 1.1, 1.1);
    await this.tweens.run(0.45, (k) => {
      this.focusAmount = k * 0.35;
      this.zoom = 1 - k * 0.14;
      v.model.setFlash(Math.sin(k * Math.PI) * 0.6);
      v.model.root.position.y = Math.sin(k * Math.PI) * 0.35;
    }, ease.inOut);
    v.model.setFlash(0);
    v.model.root.position.y = 0;
  }

  async cameraReset(): Promise<void> {
    const fa = this.focusAmount;
    const z = this.zoom;
    if (fa === 0 && z === 1) return;
    await this.tweens.run(0.35, (k) => {
      this.focusAmount = lerp(fa, 0, k);
      this.zoom = lerp(z, 1, k);
    }, ease.inOut);
  }

  /** Hit reaction: flash + knock-back. */
  hit(uid: string, strong: boolean): void {
    const v = this.view(uid);
    v.moves?.hit(this, uid, strong);
    const dir = v.side === 'player' ? -1 : 1;
    const root = v.model.root;
    this.shake(strong ? 0.12 : 0.05);
    void this.tweens.run(0.32, (k) => {
      const a = Math.sin(k * Math.PI);
      v.model.setFlash(1 - k);
      root.position.x = v.home.x + dir * a * 0.18;
      v.model.action.rotation.z = dir * -a * 0.25;
      v.model.action.scale.set(1 + a * 0.08, 1 - a * 0.1, 1);
    }, ease.out).then(() => {
      if (!v.alive) return;
      root.position.x = v.home.x;
      v.model.action.rotation.z = 0;
      v.model.action.scale.set(1, 1, 1);
    });
  }

  heal(uid: string): void {
    this.fx.rise(this.anchor(uid, 0.3), 0x9ff0d0, 10);
    this.fx.ring(this.view(uid).home, 0x9ff0d0, 0.8);
  }

  buff(uid: string, color: THREE.ColorRepresentation): void {
    this.fx.rise(this.anchor(uid, 0.2), color, 6);
  }

  async die(uid: string): Promise<void> {
    const v = this.view(uid);
    v.alive = false;
    const root = v.model.root;
    this.setShield(uid, false);
    if (v.moves) {
      await v.moves.defeat(this, uid);
      this.fx.burst(this.anchor(uid, 0.5), 0xffffff, 10, { speed: 1.6, up: 1, size: 0.3 });
      await this.tweens.run(0.5, (k) => {
        v.model.setOpacity(1 - k);
        root.position.y = k * 0.15;
      }, ease.in);
      root.visible = false;
      return;
    }
    await this.tweens.wait(0.2);
    this.fx.burst(this.anchor(uid, 0.5), 0xffffff, 14, { speed: 2, up: 1 });
    await this.tweens.run(0.6, (k) => {
      v.model.setOpacity(1 - k);
      root.rotation.y = v.facing + k * 2.5;
      root.position.y = k * 0.3;
      v.model.action.scale.setScalar(1 - k * 0.4);
    }, ease.in);
    root.visible = false;
  }

  /** Victory pose for the survivors. */
  cheer(side: Side): void {
    for (const v of this.views.values()) {
      if (v.side !== side || !v.alive) continue;
      const delay = Math.random() * 0.3;
      const moves = v.moves;
      if (moves) {
        void this.tweens.wait(delay).then(() => moves.victory(this, v.uid));
        continue;
      }
      void this.tweens.wait(delay).then(() =>
        this.tweens.run(0.5, (k) => {
          v.model.root.position.y = Math.sin(k * Math.PI) * 0.4;
          v.model.setSwing(Math.sin(k * Math.PI));
        }, ease.linear),
      );
    }
  }

  shake(amount: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  setOutlines(on: boolean): void {
    this.outlines = on;
    setOutlinesVisible(this.scene, on);
  }

  // -------------------------------------------------------------------------
  // Camera framing
  // -------------------------------------------------------------------------

  /** Screen space kept free for the HUD (fractions of the height). */
  setHudBand(topFraction: number, bottomFraction: number): void {
    this.bandTop = topFraction;
    this.bandBottom = bottomFraction;
    this.fitCamera();
  }

  private fitCamera(): void {
    const cam = this.camera;
    cam.aspect = this.width / this.height;
    cam.fov = cam.aspect < 0.5 ? 34 + (0.5 - cam.aspect) * 30 : 34;
    cam.clearViewOffset();
    cam.updateProjectionMatrix();

    const pts: THREE.Vector3[] = [];
    for (const v of this.views.values()) {
      const r = v.model.radius;
      for (const dx of [-r, r]) {
        pts.push(new THREE.Vector3(v.home.x + dx, 0, v.home.z));
        pts.push(new THREE.Vector3(v.home.x + dx, v.model.height + 0.35, v.home.z));
      }
    }
    const yTop = 1 - 2 * this.bandTop;
    const yBottom = -1 + 2 * this.bandBottom;
    const bandH = yTop - yBottom;

    const measure = (d: number) => {
      cam.position.copy(this.baseTarget).addScaledVector(this.baseDir, d);
      cam.lookAt(this.baseTarget);
      cam.updateMatrixWorld(true);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        const q = p.clone().project(cam);
        minX = Math.min(minX, q.x);
        maxX = Math.max(maxX, q.x);
        minY = Math.min(minY, q.y);
        maxY = Math.max(maxY, q.y);
      }
      return { minX, maxX, minY, maxY };
    };

    let lo = 4;
    let hi = 60;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      const m = measure(mid);
      const fits = Math.max(Math.abs(m.minX), Math.abs(m.maxX)) <= 0.95 && m.maxY - m.minY <= bandH * 0.97;
      if (fits) hi = mid;
      else lo = mid;
    }
    this.baseDistance = hi;
    const m = measure(hi);
    this.baseShift = (yTop + yBottom) / 2 - (m.minY + m.maxY) / 2;
    this.applyCamera();
  }

  private applyCamera(): void {
    const cam = this.camera;
    const target = this.baseTarget.clone().lerp(this.focus, this.focusAmount);
    cam.position.copy(target).addScaledVector(this.baseDir, this.baseDistance * this.zoom);
    if (this.shakeAmp > 0.001) {
      cam.position.x += (Math.random() - 0.5) * this.shakeAmp;
      cam.position.y += (Math.random() - 0.5) * this.shakeAmp;
    }
    cam.lookAt(target);
    cam.updateProjectionMatrix();
    setScreenShift(cam, this.width, this.height, this.baseShift * (1 - this.focusAmount));
    cam.updateMatrixWorld(true);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.fitCamera();
  }

  update(dt: number, time: number): void {
    this.tweens.tick(dt);
    this.fx.update(dt);
    this.sparkles.update(time);
    this.shakeAmp *= Math.pow(0.0001, dt);
    for (const v of this.views.values()) {
      if (!v.model.root.visible) continue;
      v.model.update(time, dt);
      if (v.shield) {
        v.shield.rotation.y = time * 0.6;
        (v.shield.material as THREE.ShaderMaterial).uniforms.opacity.value = 0.85 + Math.sin(time * 3.2) * 0.15;
      }
    }
    if (this.activeRing.visible) {
      const s = 1 + Math.sin(time * 5) * 0.06;
      this.activeRing.rotation.z = time;
      this.activeRing.scale.setScalar(((this.activeRing.userData.base as number) ?? 1) * s);
    }
    for (const r of this.targetRings) {
      const s = (r.userData.base as number) * (1 + Math.sin(time * 6) * 0.08);
      r.scale.setScalar(s);
      (r.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(time * 6) * 0.3;
    }
    this.applyCamera();
  }

  dispose(): void {
    this.tweens.clear();
    for (const v of this.views.values()) this.setShield(v.uid, false);
    for (const v of this.views.values()) v.model.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Sprite) {
        o.geometry?.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m instanceof THREE.ShaderMaterial) continue; // shared outline materials
          (m as THREE.Material).dispose();
        }
      }
    });
    this.fx.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.ownedTextures.length = 0;
  }
}
