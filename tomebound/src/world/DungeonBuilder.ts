import * as THREE from 'three';
import type { ParsedLevel } from './LevelParser';
import type { DimensionTheme } from '../content/types';
import type { World } from './World';
import { applyCutout, glowMaterial, stylizedMaterial } from '../render/materials';
import { bookSpinesTexture, brickTextures, flagstoneTextures, glowTexture, pageTexture, runeCircleTexture, woodTexture } from '../render/textures';
import { mulberry32 } from '../core/math';

export const WALL_HEIGHT = 3.4;

/**
 * Turns a parsed layout into geometry: an ambient-occluded flagstone floor,
 * instanced stone walls (with the see-through cutout), bookshelves, pillars,
 * candelabras, rubble and drifting pages. Everything static is merged or
 * instanced to keep draw calls low on mobile.
 */
export class DungeonBuilder {
  private rnd = mulberry32(1337);
  readonly candles: THREE.Vector3[] = [];
  private flames: { sprite: THREE.Sprite; base: number; seed: number }[] = [];
  private pages: THREE.InstancedMesh | null = null;
  private pageData: { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; spin: number; seed: number }[] = [];
  private time = 0;

  constructor(
    private world: World,
    private level: ParsedLevel,
    private theme: DimensionTheme,
  ) {}

  private isWalkable(x: number, y: number): boolean {
    const L = this.level;
    if (x < 0 || y < 0 || x >= L.width || y >= L.height) return false;
    const k = L.tiles[y * L.width + x];
    return k === 'floor' || k === 'gate' || k === 'seal' || k === 'shelf';
  }

  private kind(x: number, y: number) {
    const L = this.level;
    if (x < 0 || y < 0 || x >= L.width || y >= L.height) return 'void';
    return L.tiles[y * L.width + x];
  }

  build(): void {
    this.buildFloor();
    this.buildWalls();
    this.buildShelves();
    this.buildProps();
    this.buildPages();
  }

  /* ---------------------------------------------------------------- floor --- */

  private buildFloor(): void {
    const L = this.level;
    const T = this.world.collision.tileSize;
    const { map, bump } = flagstoneTextures(this.theme.floor, 7);
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const isOcc = (x: number, y: number) => {
      const k = this.kind(x, y);
      return k === 'wall' || k === 'void' || k === 'shelf';
    };
    let v = 0;
    for (let y = 0; y < L.height; y++) {
      for (let x = 0; x < L.width; x++) {
        if (!this.isWalkable(x, y)) continue;
        const tint = 0.9 + this.rnd() * 0.14;
        // corners: (0,0) (1,0) (0,1) (1,1)
        for (const [cx, cy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const wx = (x + cx) * T;
          const wz = (y + cy) * T;
          positions.push(wx, 0, wz);
          normals.push(0, 1, 0);
          uvs.push(wx / 4, wz / 4);
          // corner AO: count occluding tiles among the 4 sharing this corner
          let occ = 0;
          for (const [ox, oy] of [
            [cx - 1, cy - 1],
            [cx, cy - 1],
            [cx - 1, cy],
            [cx, cy],
          ])
            if (isOcc(x + ox, y + oy)) occ++;
          const ao = 1 - occ * 0.22;
          const c = tint * ao;
          colors.push(c, c * 0.98, c * 1.03);
        }
        indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
        v += 4;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(indices);
    const mat = new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.5, roughness: 0.82, metalness: 0.05, vertexColors: true, color: 0xd8d2ea });
    const floor = new THREE.Mesh(g, mat);
    floor.receiveShadow = true;
    this.world.scene.add(floor);

    // abyss under everything so gaps read as darkness, not sky
    const abyss = new THREE.Mesh(new THREE.PlaneGeometry(L.width * T * 3, L.height * T * 3), new THREE.MeshBasicMaterial({ color: this.theme.background }));
    abyss.rotation.x = -Math.PI / 2;
    abyss.position.set((L.width * T) / 2, -0.05, (L.height * T) / 2);
    this.world.scene.add(abyss);
  }

  /* ---------------------------------------------------------------- walls --- */

  private buildWalls(): void {
    const L = this.level;
    const T = this.world.collision.tileSize;
    const wallTiles: [number, number][] = [];
    for (let y = 0; y < L.height; y++) {
      for (let x = 0; x < L.width; x++) {
        if (this.kind(x, y) !== 'wall') continue;
        let near = false;
        for (let oy = -1; oy <= 1 && !near; oy++) for (let ox = -1; ox <= 1; ox++) if (this.isWalkable(x + ox, y + oy) && this.kind(x + ox, y + oy) !== 'shelf') near = true;
        if (near) wallTiles.push([x, y]);
      }
    }
    const { map, bump } = brickTextures(this.theme.wall, 11);
    const wallMat = applyCutout(new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 2.2, roughness: 0.9, color: 0xc8c2dc }));
    const capMat = applyCutout(new THREE.MeshStandardMaterial({ color: 0x17131f, roughness: 0.9 }), 'cutout-cap');
    const trimMat = applyCutout(new THREE.MeshStandardMaterial({ color: 0x5b5478, roughness: 0.7, metalness: 0.1 }), 'cutout-trim');
    const wallGeo = new THREE.BoxGeometry(T, WALL_HEIGHT, T);
    // scale UVs on side faces so bricks keep their aspect (texture spans 2x2 units)
    const uv = wallGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * (WALL_HEIGHT / T));
    const capGeo = new THREE.BoxGeometry(T + 0.12, 0.22, T + 0.12);
    const baseGeo = new THREE.BoxGeometry(T + 0.16, 0.3, T + 0.16);
    const walls = new THREE.InstancedMesh(wallGeo, wallMat, wallTiles.length);
    const caps = new THREE.InstancedMesh(capGeo, capMat, wallTiles.length);
    const bases = new THREE.InstancedMesh(baseGeo, trimMat, wallTiles.length);
    const m = new THREE.Matrix4();
    const color = new THREE.Color();
    wallTiles.forEach(([x, y], i) => {
      const cx = (x + 0.5) * T;
      const cz = (y + 0.5) * T;
      m.makeTranslation(cx, WALL_HEIGHT / 2, cz);
      walls.setMatrixAt(i, m);
      const shade = 0.85 + this.rnd() * 0.2;
      walls.setColorAt(i, color.setRGB(shade, shade, shade * 1.04));
      m.makeTranslation(cx, WALL_HEIGHT + 0.11, cz);
      caps.setMatrixAt(i, m);
      const cs = 0.75 + this.rnd() * 0.5;
      caps.setColorAt(i, color.setRGB(cs, cs, cs));
      m.makeTranslation(cx, 0.15, cz);
      bases.setMatrixAt(i, m);
    });
    for (const im of [walls, caps, bases]) {
      im.castShadow = im !== bases;
      im.receiveShadow = true;
      im.instanceMatrix.needsUpdate = true;
      this.world.scene.add(im);
    }
    if (walls.instanceColor) walls.instanceColor.needsUpdate = true;
    if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
  }

  /* -------------------------------------------------------------- shelves --- */

  private buildShelves(): void {
    const L = this.level;
    const T = this.world.collision.tileSize;
    const shelves = L.props.filter((p) => p.ch === 'S');
    if (!shelves.length) return;
    const wood = applyCutout(new THREE.MeshStandardMaterial({ map: woodTexture('#4a2e1c', 3), roughness: 0.8 }), 'cutout-wood');
    const booksTex = bookSpinesTexture(21).clone();
    booksTex.needsUpdate = true;
    booksTex.repeat.set(1, 2);
    const books = applyCutout(new THREE.MeshStandardMaterial({ map: booksTex, roughness: 0.75 }), 'cutout-books');
    const H = 3.0;
    const frameGeo = new THREE.BoxGeometry(T, H, T * 0.8);
    const faceGeo = new THREE.PlaneGeometry(T * 0.9, H * 0.9);
    for (const s of shelves) {
      const rowX = this.kind(s.tx - 1, s.ty) === 'shelf' || this.kind(s.tx + 1, s.ty) === 'shelf';
      const g = new THREE.Group();
      g.position.set((s.tx + 0.5) * T, 0, (s.ty + 0.5) * T);
      if (!rowX) g.rotation.y = Math.PI / 2;
      const frame = new THREE.Mesh(frameGeo, wood);
      frame.position.y = H / 2;
      frame.castShadow = true;
      frame.receiveShadow = true;
      g.add(frame);
      for (const side of [1, -1]) {
        const face = new THREE.Mesh(faceGeo, books);
        face.position.set(0, H / 2, side * (T * 0.4 + 0.01));
        if (side < 0) face.rotation.y = Math.PI;
        g.add(face);
      }
      // a few books toppled on top
      if (this.rnd() < 0.6) {
        const tome = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.36), stylizedMaterial({ color: [0x6b2335, 0x283e6b, 0x2f5a45][Math.floor(this.rnd() * 3)], roughness: 0.7 }));
        tome.position.set((this.rnd() - 0.5) * 1.2, H + 0.06, 0);
        tome.rotation.y = this.rnd() * Math.PI;
        g.add(tome);
      }
      this.world.scene.add(g);
    }
  }

  /* --------------------------------------------------------------- props ---- */

  private buildProps(): void {
    const L = this.level;
    const T = this.world.collision.tileSize;
    const stoneTex = brickTextures('#59537a', 19);
    const stone = applyCutout(new THREE.MeshStandardMaterial({ map: stoneTex.map, bumpMap: stoneTex.bump, bumpScale: 1.5, roughness: 0.88, color: 0xbab3d6 }), 'cutout-pillar');
    const brass = stylizedMaterial({ color: 0xb08a48, roughness: 0.35, metalness: 0.8 });
    const wax = stylizedMaterial({ color: 0xece2cc, roughness: 0.6, emissive: 0xffb070, emissiveIntensity: 0.15 });
    const rock = stylizedMaterial({ color: 0x4e4866, roughness: 0.95, flatShading: true });
    const flameColor = new THREE.Color(this.theme.candle);

    for (const p of L.props) {
      const cx = (p.tx + 0.5) * T;
      const cz = (p.ty + 0.5) * T;
      if (p.ch === 'o') {
        const g = new THREE.Group();
        g.position.set(cx, 0, cz);
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.4, 12), stone);
        base.position.y = 0.2;
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.66, 4.4, 14), stone);
        shaft.position.y = 2.6;
        const capital = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.62, 0.5, 12), stone);
        capital.position.y = 5.0;
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.06, 6, 20), brass);
        band.rotation.x = Math.PI / 2;
        band.position.y = 1.2;
        for (const mm of [base, shaft, capital, band]) {
          mm.castShadow = true;
          mm.receiveShadow = true;
          g.add(mm);
        }
        this.world.scene.add(g);
        this.world.collision.addCircle(cx, cz, 0.78);
      } else if (p.ch === 'c') {
        const g = new THREE.Group();
        g.position.set(cx, 0, cz);
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 0.12, 10), brass);
        foot.position.y = 0.06;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.5, 8), brass);
        stem.position.y = 0.8;
        const arms = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.03, 6, 16, Math.PI), brass);
        arms.position.y = 1.45;
        arms.rotation.z = Math.PI;
        g.add(foot, stem, arms);
        foot.castShadow = stem.castShadow = true;
        for (const [ox, h] of [
          [-0.32, 0.28],
          [0, 0.42],
          [0.32, 0.3],
        ]) {
          const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, h, 8), wax);
          const y = ox === 0 ? 1.55 : 1.45;
          candle.position.set(ox, y + h / 2, 0);
          const flame = new THREE.Sprite(
            new THREE.SpriteMaterial({ map: glowTexture(), color: flameColor.clone().multiplyScalar(3), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }),
          );
          flame.position.set(ox, y + h + 0.1, 0);
          flame.scale.set(0.22, 0.36, 1);
          const core = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), glowMaterial(0xfff0c0, 4));
          core.position.copy(flame.position);
          core.scale.set(1, 1.8, 1);
          g.add(candle, flame, core);
          this.flames.push({ sprite: flame, base: 1, seed: this.rnd() * 100 });
        }
        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: glowTexture(), color: flameColor.clone().multiplyScalar(0.6), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.6 }),
        );
        halo.position.y = 1.9;
        halo.scale.setScalar(2.6);
        g.add(halo);
        this.world.scene.add(g);
        this.world.collision.addCircle(cx, cz, 0.3);
        const lp = new THREE.Vector3(cx, 2.2, cz);
        this.candles.push(lp);
        this.world.lights.addSource(lp, this.theme.candle, 16, 11, 0.22);
      } else if (p.ch === 'x') {
        const g = new THREE.Group();
        g.position.set(cx + (this.rnd() - 0.5) * 0.6, 0, cz + (this.rnd() - 0.5) * 0.6);
        const n = 3 + Math.floor(this.rnd() * 4);
        for (let i = 0; i < n; i++) {
          const r = 0.15 + this.rnd() * 0.3;
          const s = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), rock);
          s.position.set((this.rnd() - 0.5) * 1.3, r * 0.6, (this.rnd() - 0.5) * 1.3);
          s.rotation.set(this.rnd() * 3, this.rnd() * 3, this.rnd() * 3);
          s.castShadow = true;
          g.add(s);
        }
        // fallen book with open pages
        const book = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.4), stylizedMaterial({ color: 0x5a2a3a, roughness: 0.7 }));
        book.position.set((this.rnd() - 0.5) * 0.6, 0.04, (this.rnd() - 0.5) * 0.6);
        book.rotation.y = this.rnd() * Math.PI;
        g.add(book);
        this.world.scene.add(g);
      }
    }
  }

  /** A glowing rune circle inlaid in the floor (arena, atrium). */
  addFloorRune(center: THREE.Vector3, radius: number, color: number, intensity = 0.9): THREE.Mesh {
    const mat = new THREE.MeshBasicMaterial({
      map: runeCircleTexture(77, 'ornate'),
      color: new THREE.Color(color).multiplyScalar(intensity),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(center.x, 0.02, center.z);
    m.renderOrder = 2;
    this.world.scene.add(m);
    return m;
  }

  /* --------------------------------------------------------- drifting pages --- */

  private buildPages(): void {
    const L = this.level;
    const T = this.world.collision.tileSize;
    const count = Math.min(90, Math.floor(this.world.game.quality.settings.particleDensity * 90));
    if (count <= 0) return;
    const geo = new THREE.PlaneGeometry(0.32, 0.42);
    const mat = new THREE.MeshStandardMaterial({ map: pageTexture(), side: THREE.DoubleSide, roughness: 0.9, emissive: 0x2a2440, emissiveIntensity: 0.5 });
    this.pages = new THREE.InstancedMesh(geo, mat, count);
    this.pages.frustumCulled = false;
    const floorTiles: number[] = [];
    for (let i = 0; i < L.tiles.length; i++) if (L.tiles[i] === 'floor') floorTiles.push(i);
    for (let i = 0; i < count; i++) {
      const t = floorTiles[Math.floor(this.rnd() * floorTiles.length)];
      this.pageData.push({
        x: ((t % L.width) + this.rnd()) * T,
        y: 0.5 + this.rnd() * 4.5,
        z: (Math.floor(t / L.width) + this.rnd()) * T,
        vx: (this.rnd() - 0.5) * 0.3,
        vy: -0.08 - this.rnd() * 0.12,
        vz: (this.rnd() - 0.5) * 0.3,
        rx: this.rnd() * 6,
        ry: this.rnd() * 6,
        spin: 0.4 + this.rnd(),
        seed: this.rnd() * 100,
      });
    }
    this.world.scene.add(this.pages);
  }

  update(dt: number): void {
    this.time += dt;
    const t = this.time;
    for (const f of this.flames) {
      const k = 1 + Math.sin(t * 11 + f.seed) * 0.12 + Math.sin(t * 27 + f.seed * 2) * 0.07;
      f.sprite.scale.set(0.22 * k, 0.36 * k * (1 + Math.sin(t * 7 + f.seed) * 0.08), 1);
    }
    if (this.pages) {
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const s = new THREE.Vector3(1, 1, 1);
      const p = new THREE.Vector3();
      for (let i = 0; i < this.pageData.length; i++) {
        const d = this.pageData[i];
        d.x += (d.vx + Math.sin(t * 0.7 + d.seed) * 0.25) * dt;
        d.z += (d.vz + Math.cos(t * 0.6 + d.seed) * 0.25) * dt;
        d.y += (d.vy + Math.sin(t * 1.3 + d.seed) * 0.15) * dt;
        if (d.y < 0.15) d.y = 4.5 + Math.random();
        d.rx += dt * d.spin;
        d.ry += dt * d.spin * 0.7;
        e.set(Math.sin(d.rx) * 0.9, d.ry, Math.cos(d.rx * 0.8) * 0.6);
        q.setFromEuler(e);
        m.compose(p.set(d.x, d.y, d.z), q, s);
        this.pages.setMatrixAt(i, m);
      }
      this.pages.instanceMatrix.needsUpdate = true;
    }
  }
}
