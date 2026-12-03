import * as THREE from 'three';
import type { CharacterDef } from '../../core/types';
import { ease, lerp, Tweens } from '../../core/tween';
import { merge, outlinedMesh, outlineMaterial, paint, place, setOutlinesVisible, toonMaterial } from '../materials';
import { createUnitModel, type UnitModel } from '../models/modelFactory';
import type { SceneLike } from '../RenderSystem';
import { addLights, makeClouds, makeFarIslands, makeFlowers, makeTrees, setScreenShift, skyBackground, SKY_DAY, Sparkles } from './sceneKit';

export type HubStation = 'adventure' | 'tower' | 'summon' | 'characters' | 'inventory';

interface CamPose {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  /** Where the target sits on screen (NDC y, + is up). */
  screenY: number;
  fov: number;
}

/** A framing: look at `target` from a direction and fit a sphere of `radius`. */
interface Framing {
  target: THREE.Vector3;
  yaw: number;
  pitch: number;
  radius: number;
}

const PLAZA = new THREE.Vector3(0, 0, 1.7);
const TOWER = new THREE.Vector3(2.7, 0, -2.5);
const PORTAL = new THREE.Vector3(-2.9, 0, -1.3);
const MARKET = new THREE.Vector3(3.2, 0, 1.4);

const deg = THREE.MathUtils.degToRad;
const STATIONS: Record<HubStation, Framing> = {
  adventure: { target: new THREE.Vector3(0, 1.4, -0.4), yaw: 0, pitch: deg(22), radius: 5.2 },
  tower: { target: new THREE.Vector3(TOWER.x, 3.4, TOWER.z), yaw: deg(-14), pitch: deg(10), radius: 3.9 },
  summon: { target: new THREE.Vector3(PORTAL.x, 1.35, PORTAL.z), yaw: deg(26), pitch: deg(12), radius: 2.1 },
  characters: { target: new THREE.Vector3(PLAZA.x, 0.75, PLAZA.z - 0.2), yaw: 0, pitch: deg(12), radius: 2.25 },
  inventory: { target: new THREE.Vector3(MARKET.x - 0.2, 0.75, MARKET.z - 0.2), yaw: deg(-24), pitch: deg(18), radius: 1.9 },
};

const FOV = 36;

/**
 * The home island shown behind the menu pages. Each bottom-nav tab has a
 * camera station on the island; changing tabs flies the camera between them.
 */
export class HubScene implements SceneLike {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  private tweens = new Tweens();
  private camTweens = new Tweens();
  private width = 1;
  private height = 1;

  private pose: CamPose = { pos: new THREE.Vector3(0, 6, 18), target: new THREE.Vector3(0, 1, 0), screenY: 0, fov: FOV };
  /** Screen fractions covered by UI at the top / bottom (the 3D subject is framed between). */
  private band = { top: 0.1, bottom: 0.5 };
  private heroes: Array<{ id: string; model: UnitModel; home: THREE.Vector3; hopT: number }> = [];
  private sparkles: Sparkles;
  private clouds: THREE.Group;
  private portalSwirl: THREE.Mesh;
  private portalCrystals: THREE.Group;
  private towerGem: THREE.Mesh;
  private flag: THREE.Mesh;
  private chestLid: THREE.Group;
  private station: HubStation = 'adventure';
  private focusHero: string | null = null;

  constructor(characters: readonly CharacterDef[], private outlines: boolean) {
    this.scene.background = skyBackground(SKY_DAY);
    addLights(this.scene);

    this.scene.add(this.buildIsland());
    this.scene.add(this.buildPlaza());
    const tower = this.buildTower();
    this.towerGem = tower.gem;
    this.flag = tower.flag;
    this.scene.add(tower.group);
    const portal = this.buildPortal();
    this.portalSwirl = portal.swirl;
    this.portalCrystals = portal.crystals;
    this.scene.add(portal.group);
    const market = this.buildMarket();
    this.chestLid = market.lid;
    this.scene.add(market.group);

    this.scene.add(
      makeTrees([
        { x: -4.6, z: 0.6, s: 1.1 },
        { x: -4.0, z: 2.9, s: 0.85 },
        { x: 4.9, z: -0.8, s: 1.0 },
        { x: 0.6, z: -4.6, s: 1.2 },
        { x: -1.6, z: -4.4, s: 0.9 },
        { x: 4.6, z: 3.4, s: 0.8 },
        { x: -2.4, z: 4.6, s: 0.75 },
        { x: 1.9, z: 4.9, s: 0.7 },
      ]),
    );
    this.scene.add(
      makeFlowers(170, {
        inner: 1.2,
        outer: 5.9,
        avoid: [
          { x: PLAZA.x, z: PLAZA.z, r: 2.2 },
          { x: TOWER.x, z: TOWER.z, r: 1.5 },
          { x: PORTAL.x, z: PORTAL.z, r: 1.4 },
          { x: MARKET.x, z: MARKET.z, r: 1.3 },
        ],
      }),
    );

    this.clouds = new THREE.Group();
    this.clouds.add(
      makeClouds([
        { x: -9, y: 2.5, z: -6, s: 1.4 },
        { x: 8, y: 4.2, z: -9, s: 1.7 },
        { x: -6, y: -2.2, z: 5, s: 1.2 },
        { x: 7, y: -3, z: 3, s: 1.5 },
        { x: 0, y: 6.5, z: -14, s: 2.2 },
        { x: -12, y: -1, z: -2, s: 1.6 },
        { x: 11, y: 1, z: -3, s: 1.3 },
      ]),
    );
    this.scene.add(this.clouds);
    this.scene.add(
      makeFarIslands([
        { x: -14, y: 3, z: -22, s: 1.6 },
        { x: 15, y: 6, z: -26, s: 2.1 },
        { x: 4, y: -6, z: -18, s: 1.2 },
      ]),
    );

    this.sparkles = new Sparkles(60, { x: 13, y: [-1, 7], z: 12 }, 0xfff1b8, 0.2);
    this.scene.add(this.sparkles.points);

    // heroes on the plaza, in a gentle arc
    const n = characters.length;
    characters.forEach((c, i) => {
      const model = createUnitModel(c.model, c.race, { outlines });
      const t = n === 1 ? 0.5 : i / (n - 1);
      // the arc widens with the roster so everyone keeps a little space
      const span = Math.min(1.4, Math.max(0.85, 0.23 * (n - 1)));
      const radius = n > 5 ? 1.55 : 1.35;
      const ang = lerp(-span, span, t);
      const home = new THREE.Vector3(PLAZA.x + Math.sin(ang) * radius, 0.12, PLAZA.z - 0.35 + (1 - Math.cos(ang)) * -0.9 + 0.2);
      model.root.position.copy(home);
      model.root.rotation.y = -ang * 0.6;
      this.scene.add(model.root);
      this.heroes.push({ id: c.id, model, home, hopT: 2 + i * 1.7 });
    });

    setOutlinesVisible(this.scene, outlines);
  }

  // -------------------------------------------------------------------------
  // Building
  // -------------------------------------------------------------------------

  private buildIsland(): THREE.Object3D {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(paint(place(new THREE.CylinderGeometry(6.3, 6.1, 0.5, 40), [0, -0.25, 0]), '#bff0d4'));
    parts.push(paint(place(new THREE.CylinderGeometry(6.1, 5.4, 0.7, 40), [0, -0.85, 0]), '#f6dcc0'));
    parts.push(paint(place(new THREE.CylinderGeometry(5.4, 4.0, 0.9, 36), [0, -1.65, 0]), '#efc6a6'));
    parts.push(paint(place(new THREE.ConeGeometry(4.0, 3.6, 32), [0, -3.9, 0], [Math.PI, 0, 0]), '#e3b39a'));
    // grass lip
    parts.push(paint(place(new THREE.TorusGeometry(6.2, 0.16, 8, 48), [0, -0.05, 0], [Math.PI / 2, 0, 0]), '#a9e6c4'));
    // floating rocks below
    for (const [x, y, z, s] of [
      [-3.5, -3.2, 2.5, 0.6],
      [3.8, -4.2, 1.2, 0.45],
      [1.5, -5.5, 3.0, 0.35],
      [-2.0, -5.0, -1.5, 0.4],
    ]) {
      parts.push(paint(place(new THREE.DodecahedronGeometry(s, 0), [x, y, z], [x, y, z]), '#efc6a6'));
    }
    // winding path stones
    const path = [
      [0.2, 3.6],
      [0.0, 4.4],
      [0.8, 0.0],
      [1.5, -0.8],
      [2.1, -1.4],
      [-1.0, 0.1],
      [-1.8, -0.5],
      [2.0, 1.3],
      [-0.6, 5.2],
    ];
    for (const [x, z] of path) {
      parts.push(paint(place(new THREE.CylinderGeometry(0.36, 0.38, 0.06, 12), [x, 0.02, z], [0, 0, 0], [1, 1, 0.75]), '#fff3dc'));
    }
    const mesh = outlinedMesh(merge(parts), toonMaterial({ vertexColors: true }), outlineMaterial(0x8e6f9a, 0.04));
    return mesh;
  }

  private buildPlaza(): THREE.Object3D {
    const parts: THREE.BufferGeometry[] = [];
    parts.push(paint(place(new THREE.CylinderGeometry(2.0, 2.1, 0.16, 40), [PLAZA.x, 0.06, PLAZA.z - 0.4]), '#fff6e8'));
    parts.push(paint(place(new THREE.TorusGeometry(2.02, 0.07, 6, 48), [PLAZA.x, 0.14, PLAZA.z - 0.4], [Math.PI / 2, 0, 0]), '#ffc8dd'));
    parts.push(paint(place(new THREE.CylinderGeometry(1.2, 1.2, 0.02, 32), [PLAZA.x, 0.15, PLAZA.z - 0.4]), '#ffe7a3'));
    parts.push(paint(place(new THREE.CylinderGeometry(1.08, 1.08, 0.025, 32), [PLAZA.x, 0.152, PLAZA.z - 0.4]), '#fff6e8'));
    // lantern posts
    for (const s of [-1, 1]) {
      parts.push(paint(place(new THREE.CylinderGeometry(0.05, 0.06, 1.2, 8), [PLAZA.x + s * 2.35, 0.6, PLAZA.z + 0.2]), '#b9a4e8'));
      parts.push(paint(place(new THREE.SphereGeometry(0.16, 12, 10), [PLAZA.x + s * 2.35, 1.3, PLAZA.z + 0.2]), '#fff4c2'));
      parts.push(paint(place(new THREE.ConeGeometry(0.2, 0.16, 8), [PLAZA.x + s * 2.35, 1.48, PLAZA.z + 0.2]), '#d9c6ff'));
    }
    return outlinedMesh(merge(parts), toonMaterial({ vertexColors: true }), outlineMaterial(0x8e6f9a, 0.025));
  }

  private buildTower(): { group: THREE.Group; gem: THREE.Mesh; flag: THREE.Mesh } {
    const g = new THREE.Group();
    g.position.copy(TOWER);
    const parts: THREE.BufferGeometry[] = [];
    parts.push(paint(place(new THREE.CylinderGeometry(1.15, 1.3, 0.5, 20), [0, 0.25, 0]), '#e8dcff'));
    parts.push(paint(place(new THREE.CylinderGeometry(0.92, 1.05, 3.4, 20), [0, 2.2, 0]), '#fff3e4'));
    parts.push(paint(place(new THREE.CylinderGeometry(0.98, 0.98, 0.18, 20), [0, 1.4, 0]), '#d9c6ff'));
    parts.push(paint(place(new THREE.CylinderGeometry(0.95, 0.95, 0.16, 20), [0, 2.9, 0]), '#d9c6ff'));
    parts.push(paint(place(new THREE.CylinderGeometry(1.15, 0.95, 0.4, 20), [0, 4.05, 0]), '#ffe7a3'));
    parts.push(paint(place(new THREE.CylinderGeometry(0.85, 0.85, 0.7, 20), [0, 4.55, 0]), '#fff3e4'));
    parts.push(paint(place(new THREE.ConeGeometry(1.1, 1.6, 20), [0, 5.7, 0]), '#b79cf5'));
    parts.push(paint(place(new THREE.TorusGeometry(1.06, 0.06, 6, 24), [0, 4.95, 0], [Math.PI / 2, 0, 0]), '#ffe7a3'));
    // door + windows
    parts.push(paint(place(new THREE.CylinderGeometry(0.32, 0.32, 0.1, 16, 1, false, 0, Math.PI), [0, 0.95, 1.02], [Math.PI / 2, 0, Math.PI / 2]), '#c79a6a'));
    parts.push(paint(place(new THREE.BoxGeometry(0.64, 0.6, 0.1), [0, 0.65, 1.0]), '#c79a6a'));
    for (const [y, a] of [
      [2.2, 0],
      [3.4, 0.5],
      [3.4, -0.5],
      [2.2, 0.9],
      [4.55, 0.3],
    ]) {
      const x = Math.sin(a) * 0.95;
      const z = Math.cos(a) * 0.95;
      parts.push(paint(place(new THREE.CapsuleGeometry(0.11, 0.2, 4, 8), [x, y, z], [0, a, 0], [1, 1, 0.4]), '#8fc9ff'));
    }
    // crenellations
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      parts.push(paint(place(new THREE.BoxGeometry(0.22, 0.22, 0.22), [Math.sin(a) * 1.05, 4.36, Math.cos(a) * 1.05], [0, a, 0]), '#ffe7a3'));
    }
    g.add(outlinedMesh(merge(parts), toonMaterial({ vertexColors: true }), outlineMaterial(0x7a6390, 0.03)));

    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: 0xfff0a0 }));
    gem.position.set(0, 6.85, 0);
    gem.scale.set(1, 1.5, 1);
    g.add(gem);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 6), toonMaterial({ color: '#c79a6a' }));
    pole.position.set(0.55, 6.0, 0.35);
    pole.rotation.z = -0.25;
    g.add(pole);
    const flagGeo = new THREE.PlaneGeometry(0.5, 0.3, 6, 1);
    flagGeo.translate(0.25, 0, 0);
    const flag = new THREE.Mesh(flagGeo, toonMaterial({ color: '#ff9ec4' }));
    (flag.material as THREE.Material).side = THREE.DoubleSide;
    flag.position.set(0.68, 6.3, 0.35);
    g.add(flag);
    return { group: g, gem, flag };
  }

  private buildPortal(): { group: THREE.Group; swirl: THREE.Mesh; crystals: THREE.Group } {
    const g = new THREE.Group();
    g.position.copy(PORTAL);
    g.rotation.y = 0.55;
    const parts: THREE.BufferGeometry[] = [];
    parts.push(paint(place(new THREE.CylinderGeometry(1.25, 1.35, 0.2, 24), [0, 0.1, 0]), '#e8dcff'));
    parts.push(paint(place(new THREE.TorusGeometry(1.05, 0.16, 10, 32), [0, 1.45, 0]), '#d9c6ff'));
    parts.push(paint(place(new THREE.TorusGeometry(1.05, 0.06, 6, 32), [0, 1.45, 0.12]), '#ffe7a3'));
    for (const s of [-1, 1]) {
      parts.push(paint(place(new THREE.CylinderGeometry(0.16, 0.2, 0.5, 10), [s * 0.95, 0.4, 0]), '#e8dcff'));
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      parts.push(paint(place(new THREE.OctahedronGeometry(0.1, 0), [Math.cos(a) * 1.05, 1.45 + Math.sin(a) * 1.05, 0.16]), '#ffc8dd'));
    }
    g.add(outlinedMesh(merge(parts), toonMaterial({ vertexColors: true }), outlineMaterial(0x7a6390, 0.03)));

    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    const grad = x.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.3, '#ffd6f0');
    grad.addColorStop(0.7, '#b9a4ff');
    grad.addColorStop(1, '#8fd8ff');
    x.fillStyle = grad;
    x.fillRect(0, 0, 128, 128);
    x.strokeStyle = 'rgba(255,255,255,0.7)';
    x.lineWidth = 5;
    for (let i = 0; i < 4; i++) {
      x.beginPath();
      for (let t = 0; t < 1; t += 0.02) {
        const ang = t * Math.PI * 2.2 + (i * Math.PI) / 2;
        const r = t * 60;
        const px = 64 + Math.cos(ang) * r;
        const py = 64 + Math.sin(ang) * r;
        if (t === 0) x.moveTo(px, py);
        else x.lineTo(px, py);
      }
      x.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const swirl = new THREE.Mesh(new THREE.CircleGeometry(0.92, 32), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92 }));
    swirl.position.set(0, 1.45, 0.02);
    g.add(swirl);

    const crystals = new THREE.Group();
    crystals.position.set(0, 1.45, 0);
    const cm = new THREE.MeshBasicMaterial({ color: 0xbff4ff });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), cm);
      m.scale.set(1, 1.6, 1);
      const a = (i / 3) * Math.PI * 2;
      m.position.set(Math.cos(a) * 1.55, Math.sin(a) * 0.4, Math.sin(a) * 0.6);
      crystals.add(m);
    }
    g.add(crystals);
    return { group: g, swirl, crystals };
  }

  private buildMarket(): { group: THREE.Group; lid: THREE.Group } {
    const g = new THREE.Group();
    g.position.copy(MARKET);
    g.rotation.y = -0.5;
    const parts: THREE.BufferGeometry[] = [];
    // stall
    for (const [x, z] of [
      [-0.9, -0.5],
      [0.9, -0.5],
      [-0.9, 0.5],
      [0.9, 0.5],
    ]) {
      parts.push(paint(place(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6), [x, 0.75, z - 0.6]), '#c9a27e'));
    }
    for (let i = 0; i < 6; i++) {
      parts.push(paint(place(new THREE.BoxGeometry(0.34, 0.06, 1.3), [-0.85 + i * 0.34, 1.55, -0.6], [0.0, 0, 0]), i % 2 ? '#fff3e4' : '#ff9ec4'));
    }
    parts.push(paint(place(new THREE.BoxGeometry(1.9, 0.5, 0.7), [0, 0.25, -0.9]), '#f3d7b8'));
    // crates & sacks
    parts.push(paint(place(new THREE.BoxGeometry(0.42, 0.42, 0.42), [-1.1, 0.21, 0.4], [0, 0.4, 0]), '#e9c79c'));
    parts.push(paint(place(new THREE.BoxGeometry(0.32, 0.32, 0.32), [-1.0, 0.58, 0.35], [0, 0.1, 0]), '#e9c79c'));
    parts.push(paint(place(new THREE.SphereGeometry(0.24, 10, 8), [1.15, 0.2, 0.45], [0, 0, 0], [1, 0.95, 1]), '#d9f0c8'));
    parts.push(paint(place(new THREE.SphereGeometry(0.2, 10, 8), [1.35, 0.17, 0.0], [0, 0, 0], [1, 0.9, 1]), '#bfe3ff'));
    // chest base
    parts.push(paint(place(new THREE.BoxGeometry(0.8, 0.42, 0.52), [0, 0.21, 0.35]), '#c8925f'));
    parts.push(paint(place(new THREE.BoxGeometry(0.84, 0.08, 0.56), [0, 0.38, 0.35]), '#ffd76e'));
    parts.push(paint(place(new THREE.BoxGeometry(0.1, 0.44, 0.56), [-0.3, 0.21, 0.35]), '#ffd76e'));
    parts.push(paint(place(new THREE.BoxGeometry(0.1, 0.44, 0.56), [0.3, 0.21, 0.35]), '#ffd76e'));
    g.add(outlinedMesh(merge(parts), toonMaterial({ vertexColors: true }), outlineMaterial(0x7a6390, 0.025)));

    const lid = new THREE.Group();
    lid.position.set(0, 0.42, 0.09);
    const lidParts = [
      paint(place(new THREE.CylinderGeometry(0.26, 0.26, 0.8, 16, 1, false, 0, Math.PI), [0, 0, 0.26], [0, 0, Math.PI / 2]), '#c8925f'),
      paint(place(new THREE.BoxGeometry(0.1, 0.03, 0.3), [-0.3, 0.255, 0.26]), '#ffd76e'),
      paint(place(new THREE.BoxGeometry(0.1, 0.03, 0.3), [0.3, 0.255, 0.26]), '#ffd76e'),
      paint(place(new THREE.SphereGeometry(0.06, 8, 6), [0, 0.05, 0.53]), '#ffd76e'),
    ];
    lid.add(outlinedMesh(merge(lidParts), toonMaterial({ vertexColors: true }), outlineMaterial(0x7a6390, 0.025)));
    g.add(lid);
    return { group: g, lid };
  }

  // -------------------------------------------------------------------------
  // Camera
  // -------------------------------------------------------------------------

  private framingFor(station: HubStation): Framing {
    if (station === 'characters' && this.focusHero) {
      const hero = this.heroes.find((h) => h.id === this.focusHero);
      if (hero) {
        const t = new THREE.Vector3(hero.home.x, hero.model.height * 0.5 + 0.12, hero.home.z);
        return { target: t, yaw: hero.home.x * 0.12, pitch: deg(8), radius: 0.95 };
      }
    }
    return STATIONS[station];
  }

  /** Converts a framing into a camera pose for the current screen and UI band. */
  private poseFor(f: Framing): CamPose {
    const aspect = this.width / this.height;
    const bandH = Math.max(0.15, 1 - this.band.top - this.band.bottom);
    const tanHalf = Math.tan(deg(FOV / 2));
    const halfV = Math.atan(tanHalf * bandH);
    const halfH = Math.atan(tanHalf * aspect);
    const half = Math.min(halfV, halfH) * 0.96;
    const dist = f.radius / Math.sin(half);
    const dir = new THREE.Vector3(Math.sin(f.yaw) * Math.cos(f.pitch), Math.sin(f.pitch), Math.cos(f.yaw) * Math.cos(f.pitch));
    const screenY = 1 - 2 * (this.band.top + bandH / 2);
    return { pos: f.target.clone().addScaledVector(dir, dist), target: f.target.clone(), screenY, fov: FOV };
  }

  /** Tell the hub which part of the screen is free for the 3D view. */
  setBand(top: number, bottom: number, animate = true): void {
    const changed = Math.abs(top - this.band.top) > 0.005 || Math.abs(bottom - this.band.bottom) > 0.005;
    this.band = { top, bottom };
    if (changed) void this.flyTo(this.poseFor(this.framingFor(this.station)), !animate);
  }

  goTo(station: HubStation, instant = false, band?: { top: number; bottom: number }): Promise<void> {
    this.station = station;
    if (band) this.band = band;
    if (station !== 'characters') this.focusHero = null;
    return this.flyTo(this.poseFor(this.framingFor(station)), instant);
  }

  focusCharacter(id: string | null): void {
    this.focusHero = id;
    if (this.station !== 'characters') return;
    void this.flyTo(this.poseFor(this.framingFor('characters')), false);
    const hero = this.heroes.find((h) => h.id === id);
    if (hero) hero.hopT = 0.01;
  }

  /** Little chest pop when the inventory opens. */
  bounceChest(): void {
    void this.tweens.run(0.7, (k) => {
      this.chestLid.rotation.x = -Math.sin(k * Math.PI) * 0.7;
    }, ease.linear);
  }

  private flyTo(target: CamPose, instant: boolean): Promise<void> {
    const from = { pos: this.pose.pos.clone(), target: this.pose.target.clone(), screenY: this.pose.screenY, fov: this.pose.fov };
    if (instant) {
      this.pose = { pos: target.pos.clone(), target: target.target.clone(), screenY: target.screenY, fov: target.fov };
      return Promise.resolve();
    }
    this.camTweens.clear();
    return this.camTweens.run(
      0.85,
      (k) => {
        this.pose.pos.lerpVectors(from.pos, target.pos, k);
        // a little lift mid-flight feels nicer than a straight line
        this.pose.pos.y += Math.sin(k * Math.PI) * 0.6;
        this.pose.target.lerpVectors(from.target, target.target, k);
        this.pose.screenY = lerp(from.screenY, target.screenY, k);
        this.pose.fov = lerp(from.fov, target.fov, k);
      },
      ease.inOut,
    );
  }

  setOutlines(on: boolean): void {
    this.outlines = on;
    setOutlinesVisible(this.scene, on);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
    this.pose = this.poseFor(this.framingFor(this.station));
    this.applyCamera(0);
  }

  private applyCamera(time: number): void {
    const p = this.pose;
    const sway = 0.05;
    this.camera.position.set(p.pos.x + Math.sin(time * 0.35) * sway, p.pos.y + Math.sin(time * 0.5) * sway * 0.5, p.pos.z);
    this.camera.fov = p.fov;
    this.camera.lookAt(p.target);
    this.camera.updateProjectionMatrix();
    setScreenShift(this.camera, this.width, this.height, p.screenY);
  }

  update(dt: number, time: number): void {
    this.tweens.tick(dt);
    this.camTweens.tick(dt);
    this.applyCamera(time);
    this.sparkles.update(time);
    this.clouds.rotation.y = time * 0.01;
    this.portalSwirl.rotation.z = -time * 0.8;
    this.portalCrystals.rotation.z = time * 0.6;
    this.towerGem.rotation.y = time * 1.2;
    this.towerGem.position.y = 6.85 + Math.sin(time * 2) * 0.08;
    this.flag.rotation.y = Math.sin(time * 3) * 0.25;

    for (const h of this.heroes) {
      h.model.update(time, dt);
      h.hopT -= dt;
      if (h.hopT <= 0 && h.hopT > -0.5) {
        const k = -h.hopT / 0.5;
        h.model.root.position.y = h.home.y + Math.sin(k * Math.PI) * 0.25;
        h.model.action.scale.set(1 + Math.sin(k * Math.PI) * -0.05, 1 + Math.sin(k * Math.PI) * 0.07, 1);
      } else if (h.hopT <= -0.5) {
        h.model.root.position.y = h.home.y;
        h.model.action.scale.set(1, 1, 1);
        h.hopT = 4 + Math.random() * 6;
      }
    }
  }

  /** The outlines flag is stored for future rebuilds. */
  get outlinesOn(): boolean {
    return this.outlines;
  }
}
