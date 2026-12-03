import * as THREE from 'three';
import { World } from './World';
import type { Game } from '../core/Game';
import { CollisionMap } from './CollisionMap';
import { FlowField } from './FlowField';
import { Player } from '../entities/Player';
import { TrainingDummy } from '../entities/TrainingDummy';
import { Portal } from './props/Portal';
import { Sky } from './props/Sky';
import { applyCutout, glowMaterial, stylizedMaterial } from '../render/materials';
import { brickTextures, flagstoneTextures, glowTexture, glyphTexture, runeCircleTexture } from '../render/textures';
import { GrimoireModel } from '../models/GrimoireModel';
import { Grimoires, Dimensions } from '../content/registries';
import { mulberry32 } from '../core/math';
import { Shape } from '../fx/Particles';

const CENTER = new THREE.Vector3(30, 0, 30);
const RADIUS = 15;

/**
 * The Sanctum: a floating stone island at twilight above a sea of clouds.
 * Holds the dimension portal, a grimoire altar (future grimoire selection)
 * and training dummies for trying spells.
 */
export class HubWorld extends World {
  readonly kind = 'hub' as const;
  readonly displayName = 'The Sanctum';
  readonly subtitle = 'A refuge between dimensions';
  portal!: Portal;
  private sky!: Sky;
  private crystals: { mesh: THREE.Object3D; base: number; seed: number }[] = [];
  private islands: { obj: THREE.Object3D; base: number; seed: number }[] = [];
  private altarBook!: GrimoireModel;
  private centerRune!: THREE.Mesh;
  private moteTimer = 0;
  private pathGlyphs: THREE.MeshBasicMaterial[] = [];
  private rnd = mulberry32(2024);

  constructor(game: Game) {
    super(game);
  }

  get spawnPoint(): THREE.Vector3 {
    return new THREE.Vector3(CENTER.x, 0, CENTER.z + 4);
  }

  build(): void {
    this.collision = new CollisionMap(60, 60, 1);
    this.collision.boundary = { x: CENTER.x, z: CENTER.z, r: RADIUS - 0.9 };
    this.scene.background = new THREE.Color(0x1a1238);
    this.scene.fog = new THREE.FogExp2(0x2a1c4a, 0.0075);
    this.setupLighting({
      sky: 0x9a8cff,
      ground: 0x3a2440,
      ambient: 1.0,
      sunColor: 0xffc2a8,
      sunIntensity: 1.9,
      sunOffset: new THREE.Vector3(-14, 20, -4),
      staticLights: 4,
      fxLights: 3,
    });
    this.sky = new Sky();
    this.scene.add(this.sky.group);

    this.buildPlatform();
    this.buildBalustrade();
    this.buildLanterns();
    this.buildAltar();
    this.buildIslands();

    // portal to the dimension
    const dim = Dimensions.all()[0];
    this.portal = new Portal(this, new THREE.Vector3(CENTER.x, 0, CENTER.z - 11), 0, {
      deep: 0x12052a,
      bright: 0xb07cff,
      label: dim ? `Enter ${dim.name}` : 'Enter',
    });
    this.collision.addCircle(CENTER.x - 2.2, CENTER.z - 11, 0.75);
    this.collision.addCircle(CENTER.x + 2.2, CENTER.z - 11, 0.75);
    this.portal.onEnter = () => this.game.enterDimension(dim.id);

    // training dummies
    for (const [dx, dz, f] of [
      [9, -2, -1.6],
      [10.5, 1.5, -1.8],
      [8.5, 4.8, -2.2],
    ]) {
      this.add(new TrainingDummy(new THREE.Vector3(CENTER.x + dx, 0, CENTER.z + dz), f));
    }

    this.player = this.add(new Player(this.game.equippedGrimoire));
    this.player.placeAt(this.spawnPoint, Math.PI);
    this.flow = new FlowField(this.collision);
  }

  private buildPlatform(): void {
    const { map, bump } = flagstoneTextures('#5a5276', 17);
    const top = new THREE.Mesh(
      new THREE.CircleGeometry(RADIUS, 72),
      new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.4, roughness: 0.85, color: 0xd6d0ea }),
    );
    // world-scaled UVs
    const uv = top.geometry.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * RADIUS * 0.5, (uv.getY(i) - 0.5) * RADIUS * 0.5);
    top.rotation.x = -Math.PI / 2;
    top.position.copy(CENTER);
    top.receiveShadow = true;
    this.scene.add(top);

    const rimTex = brickTextures('#4a4466', 5);
    const rimMat = new THREE.MeshStandardMaterial({ map: rimTex.map, bumpMap: rimTex.bump, bumpScale: 1.5, roughness: 0.9, color: 0xb0a8cc });
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(RADIUS + 0.15, RADIUS - 0.6, 1.6, 72, 1, true), rimMat);
    rim.position.set(CENTER.x, -0.8, CENTER.z);
    rim.receiveShadow = true;
    this.scene.add(rim);

    // jagged rock underside
    const pts: THREE.Vector2[] = [];
    const rnd = this.rnd;
    for (let i = 0; i <= 12; i++) {
      const k = i / 12;
      const r = (RADIUS - 0.6) * (1 - Math.pow(k, 1.6)) + 0.2;
      pts.push(new THREE.Vector2(r * (0.92 + rnd() * 0.12), -1.6 - k * 16));
    }
    const under = new THREE.LatheGeometry(pts, 28);
    const pos = under.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < -2) {
        const n = 0.85 + rnd() * 0.3;
        pos.setX(i, pos.getX(i) * n);
        pos.setZ(i, pos.getZ(i) * n);
      }
    }
    under.computeVertexNormals();
    const rock = new THREE.Mesh(under, stylizedMaterial({ color: 0x3e3656, roughness: 0.95, flatShading: true, rim: 0xff9ac0, rimStrength: 0.3 }));
    rock.position.copy(CENTER);
    this.scene.add(rock);
    // glowing crystal veins hanging under the island
    for (let i = 0; i < 10; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 3 + rnd() * 9;
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.5 + rnd() * 0.8, 0), glowMaterial(rnd() < 0.5 ? 0x7fe9ff : 0xb07cff, 2));
      c.position.set(CENTER.x + Math.cos(a) * r, -3 - rnd() * 8, CENTER.z + Math.sin(a) * r);
      c.scale.y = 2.2;
      c.rotation.set(rnd(), rnd(), rnd() * 0.4);
      this.scene.add(c);
    }

    // central rune circle (spawn point) and a smaller one at the altar
    this.centerRune = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 9),
      new THREE.MeshBasicMaterial({ map: runeCircleTexture(5, 'ornate'), color: new THREE.Color(0x59c8ff).multiplyScalar(0.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
    );
    this.centerRune.rotation.x = -Math.PI / 2;
    this.centerRune.position.set(CENTER.x, 0.02, CENTER.z + 2);
    this.centerRune.renderOrder = 2;
    this.scene.add(this.centerRune);

    // inlaid path toward the portal: dark stone slabs with gold edging and
    // glyphs that pulse in sequence, leading the eye to the portal
    const pathMat = new THREE.MeshStandardMaterial({ color: 0x3a3358, roughness: 0.45, metalness: 0.35 });
    const edgeMat = stylizedMaterial({ color: 0xd9ac52, roughness: 0.3, metalness: 0.8 });
    const slabGeo = new THREE.BoxGeometry(2.4, 0.06, 1.1);
    const edgeGeo = new THREE.BoxGeometry(2.5, 0.07, 0.06);
    const glyphGeo = new THREE.PlaneGeometry(0.75, 0.75);
    for (let i = 0; i < 5; i++) {
      const z = CENTER.z - 3.2 - i * 1.4;
      const slab = new THREE.Mesh(slabGeo, pathMat);
      slab.position.set(CENTER.x, 0.03, z);
      slab.receiveShadow = true;
      for (const dz of [-0.56, 0.56]) {
        const edge = new THREE.Mesh(edgeGeo, edgeMat);
        edge.position.set(CENTER.x, 0.035, z + dz);
        edge.receiveShadow = true;
        this.scene.add(edge);
      }
      const gm = new THREE.MeshBasicMaterial({
        map: glyphTexture(i + 3),
        color: new THREE.Color(0xb07cff),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const glyph = new THREE.Mesh(glyphGeo, gm);
      glyph.rotation.x = -Math.PI / 2;
      glyph.position.set(CENTER.x, 0.075, z);
      this.pathGlyphs.push(gm);
      this.scene.add(slab, glyph);
    }
  }

  private buildBalustrade(): void {
    const stoneTex = brickTextures('#6a6290', 41);
    const stone = applyCutout(new THREE.MeshStandardMaterial({ map: stoneTex.map, roughness: 0.85, color: 0xc4bce0 }), 'cutout-balustrade');
    const n = 56;
    const postGeo = new THREE.CylinderGeometry(0.13, 0.16, 0.95, 8);
    const posts = new THREE.InstancedMesh(postGeo, stone, n);
    const m = new THREE.Matrix4();
    let k = 0;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      // leave the north side open behind the portal
      posts.setMatrixAt(k++, m.makeTranslation(CENTER.x + Math.cos(a) * (RADIUS - 0.35), 0.48, CENTER.z + Math.sin(a) * (RADIUS - 0.35)));
    }
    posts.count = k;
    posts.castShadow = true;
    posts.instanceMatrix.needsUpdate = true;
    const rail = new THREE.Mesh(new THREE.TorusGeometry(RADIUS - 0.35, 0.14, 6, 96), stone);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(CENTER.x, 1.0, CENTER.z);
    rail.castShadow = true;
    this.scene.add(posts, rail);
  }

  private buildLanterns(): void {
    const stone = applyCutout(new THREE.MeshStandardMaterial({ color: 0x7a72a0, roughness: 0.8 }), 'cutout-lantern');
    const gold = stylizedMaterial({ color: 0xd9ac52, roughness: 0.3, metalness: 0.8 });
    const spots = [
      [-8.5, -8.5, 0x7fe9ff],
      [8.5, -8.5, 0x7fe9ff],
      [-9.5, 7.5, 0xffb070],
      [9.5, 7.5, 0xffb070],
    ] as const;
    for (const [dx, dz, color] of spots) {
      const g = new THREE.Group();
      g.position.set(CENTER.x + dx, 0, CENTER.z + dz);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.5, 8), stone);
      base.position.y = 0.25;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 2.6, 8), stone);
      shaft.position.y = 1.8;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.25, 0.4, 8, 1, true), gold);
      cup.position.y = 3.25;
      (cup.material as THREE.Material).side = THREE.DoubleSide;
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), glowMaterial(color, 2.6));
      crystal.position.y = 3.9;
      crystal.scale.y = 1.6;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(color).multiplyScalar(1.4), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.7 }));
      halo.position.y = 3.9;
      halo.scale.setScalar(3);
      for (const mm of [base, shaft, cup]) mm.castShadow = true;
      g.add(base, shaft, cup, crystal, halo);
      this.scene.add(g);
      this.crystals.push({ mesh: crystal, base: 3.9, seed: this.rnd() * 10 });
      this.collision.addCircle(g.position.x, g.position.z, 0.7);
      this.lights.addSource(new THREE.Vector3(g.position.x, 3.8, g.position.z), color, 16, 13, 0.08);
    }
  }

  private buildAltar(): void {
    const g = new THREE.Group();
    g.position.set(CENTER.x - 9, 0, CENTER.z + 1);
    const stone = applyCutout(new THREE.MeshStandardMaterial({ color: 0x8a82b0, roughness: 0.7 }), 'cutout-altar');
    const gold = stylizedMaterial({ color: 0xd9ac52, roughness: 0.3, metalness: 0.8 });
    const step = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.8, 0.3, 10), stone);
    step.position.y = 0.15;
    const lectern = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 1.2, 8), stone);
    lectern.position.y = 0.9;
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.9), gold);
    top.position.y = 1.55;
    top.rotation.z = 0.25;
    for (const mm of [step, lectern, top]) {
      mm.castShadow = true;
      mm.receiveShadow = true;
    }
    g.add(step, lectern, top);
    g.rotation.y = Math.PI / 2;
    this.scene.add(g);
    // the equipped grimoire's twin floats above the altar
    const def = Grimoires.get(this.game.equippedGrimoire);
    this.altarBook = new GrimoireModel(def.theme, 1.6);
    this.altarBook.open = 0.85;
    this.altarBook.power = 0.6;
    this.altarBook.root.position.set(g.position.x, 2.7, g.position.z);
    this.altarBook.root.rotation.y = Math.PI / 2;
    this.scene.add(this.altarBook.root);
    this.collision.addCircle(g.position.x, g.position.z, 1.5);
    const rune = new THREE.Mesh(
      new THREE.PlaneGeometry(5, 5),
      new THREE.MeshBasicMaterial({ map: runeCircleTexture(9, 'simple'), color: new THREE.Color(0xe8c06a).multiplyScalar(0.7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    rune.rotation.x = -Math.PI / 2;
    rune.position.set(g.position.x, 0.32, g.position.z);
    this.scene.add(rune);
    this.lights.addSource(new THREE.Vector3(g.position.x, 3, g.position.z), 0xe8c06a, 10, 9, 0.1);
  }

  private buildIslands(): void {
    const rnd = this.rnd;
    const rockMat = stylizedMaterial({ color: 0x40385c, roughness: 0.95, flatShading: true, rim: 0xff9ac0, rimStrength: 0.35 });
    const grassMat = stylizedMaterial({ color: 0x3d5a6e, roughness: 0.9, flatShading: true });
    const crystalColors = [0x7fe9ff, 0xb07cff, 0xff9ae8];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rnd() * 0.4;
      const r = 34 + rnd() * 40;
      const s = 2 + rnd() * 5;
      const g = new THREE.Group();
      const top = new THREE.Mesh(new THREE.CylinderGeometry(s, s * 0.9, s * 0.25, 9), grassMat);
      const bottom = new THREE.Mesh(new THREE.ConeGeometry(s * 0.95, s * 2.4, 9), rockMat);
      bottom.rotation.x = Math.PI;
      bottom.position.y = -s * 1.3;
      g.add(top, bottom);
      if (rnd() < 0.7) {
        const c = new THREE.Mesh(new THREE.OctahedronGeometry(s * 0.25, 0), glowMaterial(crystalColors[i % 3], 2));
        c.position.set(s * 0.3, s * 0.4, 0);
        c.scale.y = 2;
        g.add(c);
      }
      if (rnd() < 0.5) {
        // a little ruined column
        const col = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.12, s * 0.14, s * 0.9, 7), rockMat);
        col.position.set(-s * 0.4, s * 0.5, s * 0.2);
        g.add(col);
      }
      const y = -6 + rnd() * 16;
      g.position.set(CENTER.x + Math.cos(a) * r, y, CENTER.z + Math.sin(a) * r);
      g.rotation.y = rnd() * Math.PI;
      this.scene.add(g);
      this.islands.push({ obj: g, base: y, seed: rnd() * 10 });
    }
  }

  pointsOfInterest(): { pos: THREE.Vector3; title: string; subtitle?: string }[] {
    const dim = Dimensions.all()[0];
    const grimoire = Grimoires.get(this.game.equippedGrimoire);
    return [
      { pos: new THREE.Vector3(CENTER.x, 6.4, CENTER.z - 11), title: dim?.name ?? 'Portal', subtitle: 'Step into the circle to travel' },
      { pos: new THREE.Vector3(CENTER.x - 9, 4.2, CENTER.z + 1), title: grimoire.name, subtitle: 'Equipped grimoire' },
      { pos: new THREE.Vector3(CENTER.x + 9.5, 3.2, CENTER.z + 1.5), title: 'Training Ground', subtitle: 'Practise your spells' },
    ];
  }

  protected onUpdate(dt: number): void {
    this.portal.update(dt);
    this.sky.update(dt, CENTER);
    this.altarBook.update(dt);
    this.altarBook.root.position.y = 2.7 + Math.sin(this.time * 1.2) * 0.15;
    this.altarBook.root.rotation.y += dt * 0.3;
    this.centerRune.rotation.z += dt * 0.05;
    // a wave of light runs up the path toward the portal
    for (let i = 0; i < this.pathGlyphs.length; i++) {
      const wave = Math.max(0, Math.sin(this.time * 2.2 - i * 0.7));
      this.pathGlyphs[i].color.setHex(0xb07cff).multiplyScalar(0.35 + wave * wave * 1.6);
    }
    for (const c of this.crystals) {
      c.mesh.position.y = c.base + Math.sin(this.time * 1.5 + c.seed) * 0.15;
      c.mesh.rotation.y += dt * 0.8;
    }
    for (const isl of this.islands) isl.obj.position.y = isl.base + Math.sin(this.time * 0.3 + isl.seed) * 0.8;
    // fireflies
    this.moteTimer -= dt;
    if (this.moteTimer <= 0) {
      this.moteTimer = 0.08;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * RADIUS;
      this.fx.emit(CENTER.x + Math.cos(a) * r, 0.4 + Math.random() * 3, CENTER.z + Math.sin(a) * r, Math.random() < 0.5 ? 0xffd27a : 0x9fe8ff, {
        vx: (Math.random() - 0.5) * 0.4,
        vy: 0.15 + Math.random() * 0.2,
        vz: (Math.random() - 0.5) * 0.4,
        life: 2.5 + Math.random() * 2,
        size: 0.12,
        intensity: 2.2,
        drag: 0,
        fadeIn: 0.3,
        shape: Shape.Sparkle,
      });
    }
  }

  dispose(): void {
    this.altarBook.dispose();
    super.dispose();
  }
}
