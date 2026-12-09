// The dungeon itself: floor / wall / rock geometry with baked torch light, room decor,
// the core, entrance, doors, traps, torches, clutter, and the build-mode overlays.
import * as THREE from 'three';
import { CORE_LEVELS, ENTRANCE, H, ROOMS, W } from '../game/data';
import type { Game } from '../game/game';
import { boundsFor, corridorAxis, idx, inWorld, isCoreTile, isEntrance, roomMap } from '../game/grid';
import { rng } from '../game/rng';
import { Tile, type GameState, type RoomType } from '../game/types';
import type { Engine } from './engine';
import {
  createClutter, createCoreModel, createDoorModel, createEntranceModel, createRoomDecor, createTrapModel, createWallTorch,
} from './models/props';
import type { CoreModel, DoorModel, LightSpec, PropModel, TrapModel } from './models/types';
import { arrowTexture, floorTexture, ringTexture, rockTopTexture, wallTexture } from './textures';

export const WALL_H = 0.8;

interface WorldLight { x: number; y: number; z: number; color: THREE.Color; intensity: number; radius: number; flicker: number }

const hash = (x: number, y: number, k = 0) => {
  let h = (x * 374761393 + y * 668265263 + k * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** MeshStandardMaterial whose `aLight` vertex attribute adds baked light (as albedo-tinted emission). */
function bakedMaterial(map: THREE.Texture, rough = 0.92): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, roughness: rough, metalness: 0, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aLight;\nvarying vec3 vLight;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLight = aLight;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vLight;');
  };
  m.customProgramCacheKey = () => 'baked-light';
  return m;
}

class GeoBuilder {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], uvs: number[][], color: number[]): void {
    const i = this.pos.length / 3;
    for (const [p, t] of [[a, uvs[0]], [b, uvs[1]], [c, uvs[2]], [d, uvs[3]]] as [number[], number[]][]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(n[0], n[1], n[2]);
      this.uv.push(t[0], t[1]);
      this.col.push(color[0], color[1], color[2]);
    }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  build(lights: WorldLight[], ambient: THREE.Color): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    const n = this.pos.length / 3;
    const L = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const px = this.pos[i * 3], py = this.pos[i * 3 + 1], pz = this.pos[i * 3 + 2];
      const nx = this.nrm[i * 3], ny = this.nrm[i * 3 + 1], nz = this.nrm[i * 3 + 2];
      let r = ambient.r, gg = ambient.g, b = ambient.b;
      for (const l of lights) {
        const dx = l.x - px, dy = l.y - py, dz = l.z - pz;
        const d2 = dx * dx + dy * dy + dz * dz;
        const rr = l.radius * l.radius;
        if (d2 >= rr) continue;
        const d = Math.sqrt(d2) || 1;
        const f = (1 - d2 / rr) ** 2;
        const ndl = (nx * dx + ny * dy + nz * dz) / d;
        const k = f * l.intensity * 0.85 * (0.3 + 0.7 * Math.max(0, ndl));
        r += l.color.r * k; gg += l.color.g * k; b += l.color.b * k;
      }
      L[i * 3] = Math.min(1.5, r); L[i * 3 + 1] = Math.min(1.5, gg); L[i * 3 + 2] = Math.min(1.5, b);
    }
    g.setAttribute('aLight', new THREE.BufferAttribute(L, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const FLOOR_TINT: Partial<Record<RoomType, [number, number, number]>> = {
  treasury: [1.08, 1.0, 0.82], manachamber: [0.85, 0.95, 1.1], crystalmine: [0.95, 0.88, 1.08], workshop: [1.05, 0.95, 0.85],
  summoning: [1.0, 0.85, 0.95], training: [1.05, 0.98, 0.9], evolution: [0.88, 1.05, 0.9], library: [0.92, 0.92, 1.06],
  guardian: [1.05, 0.9, 0.88], trapcorridor: [0.95, 0.9, 0.85], boss: [1.1, 0.82, 0.78], core: [0.95, 0.9, 1.08],
};

export class DungeonView {
  group = new THREE.Group();
  private engine: Engine;
  private game: Game;
  private floorMesh: THREE.Mesh | null = null;
  private wallMesh: THREE.Mesh | null = null;
  private rockMesh: THREE.Mesh | null = null;
  private outerMesh: THREE.Mesh;
  private decor = new THREE.Group();
  private props: PropModel[] = [];
  private roomProps = new Map<number, { key: string; prop: PropModel }>();
  core: CoreModel | null = null;
  private coreLevel = 0;
  traps = new Map<number, { key: string; model: TrapModel }>();
  doors = new Map<number, { key: string; model: DoorModel; axis: 'x' | 'z' }>();
  private entrance: PropModel | null = null;
  worldLights: WorldLight[] = [];
  private theme = -1;
  private mats: { floor: THREE.MeshStandardMaterial; wall: THREE.MeshStandardMaterial; rock: THREE.MeshStandardMaterial } | null = null;

  // overlays
  private boundsLine: THREE.LineLoop;
  private gridPlane: THREE.Mesh;
  private ghost: THREE.InstancedMesh;
  private ghostOutline: THREE.LineSegments;
  private selRing: THREE.Mesh;
  private rangeRing: THREE.Mesh;
  private pathMesh: THREE.Mesh | null = null;
  private pathMat: THREE.MeshBasicMaterial;
  private markers: THREE.InstancedMesh;
  buildMode = false;

  constructor(engine: Engine, game: Game) {
    this.engine = engine;
    this.game = game;
    engine.scene.add(this.group);
    this.group.add(this.decor);

    // the endless rock around the world (a frame outside the 33x33 map)
    const tex = rockTopTexture().clone();
    tex.repeat.set(1, 1);
    tex.needsUpdate = true;
    const frame: number[][] = [[-80, -80, W + 80, 0], [-80, H, W + 80, H + 80], [-80, 0, 0, H], [W, 0, W + 80, H]];
    const pos: number[] = [], uv: number[] = [], ind: number[] = [];
    for (const [x0, z0, x1, z1] of frame) {
      const i = pos.length / 3;
      pos.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x1, 0, z0);
      uv.push(x0 / 2, z0 / 2, x0 / 2, z1 / 2, x1 / 2, z1 / 2, x1 / 2, z0 / 2);
      ind.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    const outerGeo = new THREE.BufferGeometry();
    outerGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    outerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    outerGeo.setIndex(ind);
    outerGeo.computeVertexNormals();
    this.outerMesh = new THREE.Mesh(outerGeo, new THREE.MeshStandardMaterial({ map: tex, color: 0x3a3440, roughness: 1 }));
    this.outerMesh.position.set(0, WALL_H, 0);
    this.outerMesh.receiveShadow = true;
    this.group.add(this.outerMesh);

    this.boundsLine = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffb35c, transparent: true, opacity: 0.85 }));
    this.boundsLine.visible = false;
    this.group.add(this.boundsLine);

    const grid = document.createElement('canvas');
    grid.width = grid.height = 64;
    const gx = grid.getContext('2d')!;
    gx.strokeStyle = 'rgba(255,200,140,0.55)';
    gx.lineWidth = 2;
    gx.strokeRect(1, 1, 62, 62);
    const gtex = new THREE.CanvasTexture(grid);
    gtex.wrapS = gtex.wrapT = THREE.RepeatWrapping;
    this.gridPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: gtex, transparent: true, opacity: 0.22, depthWrite: false }));
    this.gridPlane.visible = false;
    this.gridPlane.renderOrder = 2;
    this.group.add(this.gridPlane);

    const gg = new THREE.PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2);
    this.ghost = new THREE.InstancedMesh(gg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false }), 64);
    this.ghost.count = 0;
    this.ghost.renderOrder = 3;
    this.ghost.frustumCulled = false;
    this.group.add(this.ghost);
    this.ghostOutline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, toneMapped: false }));
    this.ghostOutline.visible = false;
    this.group.add(this.ghostOutline);

    const ringGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.selRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: ringTexture(), color: 0xffd27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.selRing.visible = false;
    this.selRing.renderOrder = 4;
    this.group.add(this.selRing);
    this.rangeRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: ringTexture(), color: 0xff8a5a, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.rangeRing.visible = false;
    this.rangeRing.renderOrder = 4;
    this.group.add(this.rangeRing);

    this.pathMat = new THREE.MeshBasicMaterial({ map: arrowTexture(), color: 0xff5a3a, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });

    const mk = new THREE.RingGeometry(0.28, 0.36, 24).rotateX(-Math.PI / 2);
    this.markers = new THREE.InstancedMesh(mk, new THREE.MeshBasicMaterial({ color: 0x6dffcf, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }), 64);
    this.markers.count = 0;
    this.markers.frustumCulled = false;
    this.group.add(this.markers);

    this.rebuild();
  }

  // ---------- building ----------

  /** Switch to another game (load / new game): drop every model so rebuild() recreates them. */
  setGame(game: Game): void {
    this.game = game;
    for (const { prop } of this.roomProps.values()) this.disposeProp(prop);
    this.roomProps.clear();
    for (const v of this.traps.values()) this.disposeProp(v.model);
    this.traps.clear();
    for (const v of this.doors.values()) this.disposeProp(v.model);
    this.doors.clear();
    if (this.core) { this.disposeProp(this.core); this.core = null; }
    this.coreLevel = 0;
  }

  rebuild(): void {
    const s = this.game.s;
    const theme = Math.min(5, s.coreLevel - 1);
    if (theme !== this.theme || !this.mats) {
      this.theme = theme;
      this.mats?.floor.dispose(); this.mats?.wall.dispose(); this.mats?.rock.dispose();
      this.mats = { floor: bakedMaterial(floorTexture(theme), 0.88), wall: bakedMaterial(wallTexture(theme), 0.95), rock: bakedMaterial(rockTopTexture(), 1) };
      const hemi: [number, number][] = [[0x5a64a0, 0x1c1018], [0x5a7a70, 0x18140e], [0x6a58a8, 0x1a1024], [0x4a5ab8, 0x0e1020], [0x8a4a3a, 0x200a08], [0x7a3a9a, 0x180820]];
      this.engine.hemi.color.setHex(hemi[theme][0]);
      this.engine.hemi.groundColor.setHex(hemi[theme][1]);
    }
    this.syncProps();
    this.collectLights();
    this.buildTiles();
    this.updateBoundsOverlay();
  }

  private collectLights(): void {
    const lights: WorldLight[] = [];
    const add = (p: PropModel) => {
      p.group.updateMatrixWorld(true);
      for (const l of p.lights) {
        const v = new THREE.Vector3(l.x, l.y, l.z).applyMatrix4(p.group.matrixWorld);
        lights.push({ x: v.x, y: v.y, z: v.z, color: new THREE.Color(l.color), intensity: l.intensity, radius: l.radius, flicker: l.flicker ?? 0 });
      }
    };
    for (const p of this.props) add(p);
    for (const { prop } of this.roomProps.values()) add(prop);
    if (this.core) add(this.core);
    if (this.entrance) add(this.entrance);
    this.worldLights = lights;
  }

  private buildTiles(): void {
    const s = this.game.s;
    const rm = roomMap(s);
    const roomType = new Map(s.rooms.map((r) => [r.id, r.type]));
    const theme = this.theme;
    const jit = theme === 0 ? 0.12 : theme === 1 ? 0.08 : 0.04;
    const topH = (x: number, z: number) => WALL_H + (hash(x, z, 3) - 0.5) * jit;
    const mid = (x: number, z: number) => [(hash(x, z, 5) - 0.5) * jit * 0.6, (hash(x, z, 6) - 0.5) * jit * 0.6];
    const floor = new GeoBuilder();
    const wall = new GeoBuilder();
    const rock = new GeoBuilder();
    const b = boundsFor(s.coreLevel);
    // the entrance stairs climb into the rock behind the entrance tile: leave that slot open
    const stair = (x: number, y: number) => x === ENTRANCE.x && y === ENTRANCE.y - 1;
    const open = (x: number, y: number) => inWorld(x, y) && (s.tiles[idx(x, y)] === Tile.Floor || stair(x, y));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = s.tiles[idx(x, y)];
      const isStair = stair(x, y);
      if (t === Tile.Floor || isStair) {
        const rid = rm[idx(x, y)];
        const tint = rid >= 0 ? FLOOR_TINT[roomType.get(rid)!] ?? [1, 1, 1] : [0.92, 0.9, 0.88];
        const v = 0.92 + hash(x, y, 1) * 0.16;
        const c = [tint[0] * v, tint[1] * v, tint[2] * v];
        const rot = Math.floor(hash(x, y, 2) * 4);
        const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
        const ru = [0, 1, 2, 3].map((k) => uvs[(k + rot) % 4]);
        if (!isStair) floor.quad([x, 0, y], [x, 0, y + 1], [x + 1, 0, y + 1], [x + 1, 0, y], [0, 1, 0], [ru[0], ru[3], ru[2], ru[1]], c);
        // walls on edges toward rock
        const sides: [number, number, number[], number[], number[]][] = [
          [0, -1, [x, y], [x + 1, y], [0, 0, 1]],     // north wall (rock at y-1), faces +z
          [0, 1, [x + 1, y + 1], [x, y + 1], [0, 0, -1]],
          [-1, 0, [x, y + 1], [x, y], [1, 0, 0]],
          [1, 0, [x + 1, y], [x + 1, y + 1], [-1, 0, 0]],
        ];
        for (const [dx, dy, p0, p1, n] of sides) {
          if (open(x + dx, y + dy)) continue;
          const [ax, az] = p0, [bx, bz] = p1;
          if (isStair) {
            // tall flat walls flanking the stairway
            const top = WALL_H;
            wall.quad([ax, 0, az], [bx, 0, bz], [bx, top, bz], [ax, top, az], n, [[0, 0], [1, 0], [1, 1], [0, 1]], [0.8, 0.78, 0.76]);
            continue;
          }
          const ha = topH(ax, az), hb = topH(bx, bz);
          const ma = mid(ax, az), mb = mid(bx, bz);
          const shade = 0.85 + hash(ax + bx, az + bz, 9) * 0.2;
          const c2 = [shade, shade * 0.97, shade * 0.95];
          const u0 = (ax + az) % 2 === 0 ? 0 : 0.5;
          // lower half and upper half (mid-height vertices jittered for a rough face)
          const mh = WALL_H * 0.5;
          wall.quad([ax, 0, az], [bx, 0, bz], [bx + mb[0], mh, bz + mb[1]], [ax + ma[0], mh, az + ma[1]], n, [[u0, 0], [u0 + 0.5, 0], [u0 + 0.5, 0.5], [u0, 0.5]], c2);
          wall.quad([ax + ma[0], mh, az + ma[1]], [bx + mb[0], mh, bz + mb[1]], [bx, hb, bz], [ax, ha, az], n, [[u0, 0.5], [u0 + 0.5, 0.5], [u0 + 0.5, 1], [u0, 1]], c2);
        }
      } else {
        const inB = x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
        const edge = open(x + 1, y) || open(x - 1, y) || open(x, y + 1) || open(x, y - 1);
        const k = (t === Tile.Bedrock ? 0.42 : inB ? 0.72 : 0.5) * (edge ? 1.35 : 1);
        const v = (0.9 + hash(x, y, 4) * 0.2) * k;
        rock.quad([x, topH(x, y), y], [x, topH(x, y + 1), y + 1], [x + 1, topH(x + 1, y + 1), y + 1], [x + 1, topH(x + 1, y), y], [0, 1, 0],
          [[x / 3, y / 3], [x / 3, (y + 1) / 3], [(x + 1) / 3, (y + 1) / 3], [(x + 1) / 3, y / 3]], [v, v * 0.97, v * 1.02]);
      }
    }
    const amb = [new THREE.Color(0.13, 0.11, 0.15), new THREE.Color(0.11, 0.13, 0.11), new THREE.Color(0.13, 0.1, 0.16), new THREE.Color(0.1, 0.11, 0.17), new THREE.Color(0.16, 0.09, 0.08), new THREE.Color(0.14, 0.08, 0.16)][theme];
    const mats = this.mats!;
    for (const m of [this.floorMesh, this.wallMesh, this.rockMesh]) { if (m) { m.geometry.dispose(); this.group.remove(m); } }
    this.floorMesh = new THREE.Mesh(floor.build(this.worldLights, amb), mats.floor);
    this.floorMesh.receiveShadow = true;
    this.wallMesh = new THREE.Mesh(wall.build(this.worldLights, amb), mats.wall);
    this.wallMesh.receiveShadow = true;
    this.wallMesh.castShadow = true;
    const rockLights = this.worldLights.map((l) => ({ ...l, y: l.y + 0.4, intensity: l.intensity * 0.45 }));
    this.rockMesh = new THREE.Mesh(rock.build(rockLights, amb.clone().multiplyScalar(1.2)), mats.rock);
    this.rockMesh.receiveShadow = true;
    this.group.add(this.floorMesh, this.wallMesh, this.rockMesh);
  }

  private disposeProp(p: PropModel): void {
    p.group.removeFromParent();
    p.dispose?.();
  }

  /** Create / update / remove the decorative models to match the game state. */
  private syncProps(): void {
    const s = this.game.s;
    // static decor (torches, clutter, entrance) is regenerated on every layout change
    for (const p of this.props) this.disposeProp(p);
    this.props = [];
    if (!this.entrance) {
      this.entrance = createEntranceModel();
      this.entrance.group.position.set(ENTRANCE.x + 0.5, 0, ENTRANCE.y + 0.5);
      this.group.add(this.entrance.group);
    }
    const rm = roomMap(s);
    const open = (x: number, y: number) => inWorld(x, y) && s.tiles[idx(x, y)] === Tile.Floor;
    const occupied = new Set<string>();
    for (const t of s.traps) occupied.add(`${t.x},${t.y}`);
    for (const d of s.doors) occupied.add(`${d.x},${d.y}`);
    const torches: { x: number; y: number }[] = [];
    const dirs: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!open(x, y) || rm[idx(x, y)] >= 0 || isEntrance(x, y)) continue;
      for (let di = 0; di < 4; di++) {
        const [dx, dy] = dirs[di];
        if (open(x + dx, y + dy)) continue;
        if (hash(x, y, 20 + di) > 0.32) continue;
        if (torches.some((t) => Math.max(Math.abs(t.x - x), Math.abs(t.y - y)) < 3)) continue;
        torches.push({ x, y });
        const torch = createWallTorch();
        torch.group.position.set(x + 0.5 + dx * 0.5, 0, y + 0.5 + dy * 0.5);
        torch.group.scale.setScalar(0.72);
        torch.group.rotation.y = Math.atan2(-dx, -dy);
        this.decor.add(torch.group);
        this.props.push(torch);
        break;
      }
      // floor clutter hugging a wall
      if (!occupied.has(`${x},${y}`) && hash(x, y, 31) < 0.12) {
        const wallDir = dirs.find(([dx, dy]) => !open(x + dx, y + dy));
        if (wallDir) {
          const kinds = ['bones', 'rubble', 'mushrooms', 'stalagmite', 'crystals', 'candles'] as const;
          const kind = kinds[Math.floor(hash(x, y, 32) * kinds.length)];
          const c = createClutter(kind, x * 31 + y);
          c.group.position.set(x + 0.5 + wallDir[0] * 0.32, 0, y + 0.5 + wallDir[1] * 0.32);
          c.group.rotation.y = hash(x, y, 33) * Math.PI * 2;
          this.decor.add(c.group);
          this.props.push(c);
        }
      }
    }
    // rock-top decoration next to open space
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      if (open(x, y) || s.tiles[idx(x, y)] === Tile.Bedrock) continue;
      const nearOpen = dirs.some(([dx, dy]) => open(x + dx, y + dy));
      if (!nearOpen || hash(x, y, 40) > 0.1) continue;
      const kind = hash(x, y, 41) < 0.6 ? 'stalagmite' : hash(x, y, 42) < 0.5 ? 'crystals' : 'rubble';
      const c = createClutter(kind, x * 17 + y * 3);
      c.group.position.set(x + 0.5, WALL_H - 0.05, y + 0.5);
      c.group.scale.setScalar(1.3);
      this.decor.add(c.group);
      this.props.push(c);
    }

    // rooms
    const seen = new Set<number>();
    for (const r of s.rooms) {
      if (r.type === 'core') continue;
      seen.add(r.id);
      const key = `${r.type}|${r.level}|${r.x},${r.y},${r.w},${r.h}`;
      const ex = this.roomProps.get(r.id);
      if (ex && ex.key === key) continue;
      if (ex) this.disposeProp(ex.prop);
      const p = createRoomDecor(r.type, r.level, r.w, r.h, r.id * 7919);
      p.group.position.set(r.x + r.w / 2, 0, r.y + r.h / 2);
      this.group.add(p.group);
      this.roomProps.set(r.id, { key, prop: p });
    }
    for (const [id, v] of this.roomProps) if (!seen.has(id)) { this.disposeProp(v.prop); this.roomProps.delete(id); }

    // core
    if (!this.core || this.coreLevel !== s.coreLevel) {
      if (this.core) this.disposeProp(this.core);
      this.core = createCoreModel(s.coreLevel);
      this.coreLevel = s.coreLevel;
      const c = s.rooms.find((r) => r.type === 'core')!;
      this.core.group.position.set(c.x + 1.5, 0, c.y + 1.5);
      this.group.add(this.core.group);
    }

    // traps
    const tseen = new Set<number>();
    for (const t of s.traps) {
      tseen.add(t.id);
      const key = `${t.type}|${t.level}|${t.x},${t.y}`;
      const ex = this.traps.get(t.id);
      if (ex && ex.key === key) continue;
      if (ex) this.disposeProp(ex.model);
      const m = createTrapModel(t.type, t.level);
      m.group.position.set(t.x + 0.5, 0, t.y + 0.5);
      this.group.add(m.group);
      this.traps.set(t.id, { key, model: m });
    }
    for (const [id, v] of this.traps) if (!tseen.has(id)) { this.disposeProp(v.model); this.traps.delete(id); }

    // doors
    const dseen = new Set<number>();
    for (const d of s.doors) {
      dseen.add(d.id);
      const axis = corridorAxis(s, d.x, d.y) ?? 'x';
      const key = `${d.level}|${d.x},${d.y}|${axis}`;
      const ex = this.doors.get(d.id);
      if (ex && ex.key === key) continue;
      if (ex) this.disposeProp(ex.model);
      const m = createDoorModel(axis, d.level);
      m.group.position.set(d.x + 0.5, 0, d.y + 0.5);
      this.group.add(m.group);
      this.doors.set(d.id, { key, model: m, axis });
    }
    for (const [id, v] of this.doors) if (!dseen.has(id)) { this.disposeProp(v.model); this.doors.delete(id); }
  }

  /** After a raid: restore broken doors and disarmed traps. */
  resetCombatState(): void {
    for (const d of this.doors.values()) { d.model.repair(); d.model.setHp(1); }
    for (const t of this.traps.values()) { t.model.setDisabled(false); t.model.setRevealed(false); }
    this.core?.setHp(1);
  }

  // ---------- overlays ----------

  private updateBoundsOverlay(): void {
    const b = boundsFor(this.game.s.coreLevel);
    const y = WALL_H + 0.04;
    const pts = [new THREE.Vector3(b.x0, y, b.y0), new THREE.Vector3(b.x1 + 1, y, b.y0), new THREE.Vector3(b.x1 + 1, y, b.y1 + 1), new THREE.Vector3(b.x0, y, b.y1 + 1)];
    this.boundsLine.geometry.dispose();
    this.boundsLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
    this.gridPlane.scale.set(w, 1, h);
    this.gridPlane.position.set(b.x0 + w / 2, WALL_H + 0.03, b.y0 + h / 2);
    const tex = (this.gridPlane.material as THREE.MeshBasicMaterial).map!;
    tex.repeat.set(w, h);
    this.engine.iso.bounds = { x0: b.x0 - 1, x1: b.x1 + 2, z0: b.y0 - 1, z1: b.y1 + 2 };
  }

  setBuildMode(on: boolean): void {
    this.buildMode = on;
    this.boundsLine.visible = on;
    this.gridPlane.visible = on;
  }

  /** Highlight tiles (ok = green, bad = red). Rock tiles are drawn on top of the rock. */
  setGhost(tiles: { x: number; y: number }[], ok: boolean, color?: number): void {
    const s = this.game.s;
    const m = new THREE.Matrix4();
    const c = new THREE.Color(color ?? (ok ? 0x5dff9a : 0xff4a4a));
    this.ghost.count = Math.min(64, tiles.length);
    for (let i = 0; i < this.ghost.count; i++) {
      const t = tiles[i];
      const h = inWorld(t.x, t.y) && s.tiles[idx(t.x, t.y)] === Tile.Floor ? 0.03 : WALL_H + 0.06;
      m.makeTranslation(t.x + 0.5, h, t.y + 0.5);
      this.ghost.setMatrixAt(i, m);
      this.ghost.setColorAt(i, c);
    }
    this.ghost.instanceMatrix.needsUpdate = true;
    if (this.ghost.instanceColor) this.ghost.instanceColor.needsUpdate = true;
    // outline of the whole footprint
    if (tiles.length) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const t of tiles) { x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.y); x1 = Math.max(x1, t.x + 1); y1 = Math.max(y1, t.y + 1); }
      const hy = WALL_H + 0.08;
      const p = [x0, hy, y0, x1, hy, y0, x1, hy, y0, x1, hy, y1, x1, hy, y1, x0, hy, y1, x0, hy, y1, x0, hy, y0];
      const low = 0.05;
      p.push(x0, low, y0, x1, low, y0, x1, low, y0, x1, low, y1, x1, low, y1, x0, low, y1, x0, low, y1, x0, low, y0);
      this.ghostOutline.geometry.dispose();
      this.ghostOutline.geometry = new THREE.BufferGeometry();
      this.ghostOutline.geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      (this.ghostOutline.material as THREE.LineBasicMaterial).color.copy(c);
      this.ghostOutline.visible = true;
    } else this.ghostOutline.visible = false;
  }

  clearGhost(): void { this.ghost.count = 0; this.ghostOutline.visible = false; }

  setSelection(x: number | null, z = 0, radius = 0.6, color = 0xffd27a): void {
    if (x === null) { this.selRing.visible = false; return; }
    this.selRing.visible = true;
    this.selRing.position.set(x, 0.04, z);
    this.selRing.scale.setScalar(radius * 2);
    (this.selRing.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  setRange(x: number | null, z = 0, radius = 1, color = 0xff8a5a): void {
    if (x === null) { this.rangeRing.visible = false; return; }
    this.rangeRing.visible = true;
    this.rangeRing.position.set(x, 0.05, z);
    this.rangeRing.scale.setScalar(radius * 2);
    (this.rangeRing.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  /** Post markers for idle (deployable) spots or monster posts. */
  setMarkers(tiles: { x: number; y: number }[], color = 0x6dffcf): void {
    const m = new THREE.Matrix4();
    this.markers.count = Math.min(64, tiles.length);
    for (let i = 0; i < this.markers.count; i++) {
      m.makeTranslation(tiles[i].x + 0.5, 0.035, tiles[i].y + 0.5);
      this.markers.setMatrixAt(i, m);
    }
    this.markers.instanceMatrix.needsUpdate = true;
    (this.markers.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  /** Animated chevron ribbon along the adventurers' route. */
  setPath(points: { x: number; y: number }[] | null): void {
    if (this.pathMesh) { this.pathMesh.geometry.dispose(); this.group.remove(this.pathMesh); this.pathMesh = null; }
    if (!points || points.length < 2) return;
    const pts = points.map((p) => new THREE.Vector3(p.x + 0.5, 0.06, p.y + 0.5));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.2);
    const n = Math.max(8, points.length * 4);
    const len = curve.getLength();
    const pos: number[] = [], uv: number[] = [], ind: number[] = [];
    const w = 0.22;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const p = curve.getPointAt(u);
      const t = curve.getTangentAt(u);
      const side = new THREE.Vector3(-t.z, 0, t.x).normalize().multiplyScalar(w);
      pos.push(p.x - side.x, 0.06, p.z - side.z, p.x + side.x, 0.06, p.z + side.z);
      uv.push(0, u * len * 2, 1, u * len * 2);
      if (i < n) { const k = i * 2; ind.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ind);
    this.pathMesh = new THREE.Mesh(g, this.pathMat);
    this.pathMesh.renderOrder = 3;
    this.group.add(this.pathMesh);
  }

  // ---------- per frame ----------

  private lightTimer = 0;

  update(dt: number, t: number): void {
    for (const p of this.props) p.update(dt, t);
    for (const { prop } of this.roomProps.values()) prop.update(dt, t);
    this.core?.update(dt, t);
    this.entrance?.update(dt, t);
    for (const v of this.traps.values()) v.model.update(dt, t);
    for (const v of this.doors.values()) v.model.update(dt, t);
    if (this.pathMat.map) this.pathMat.map.offset.y = -t * 1.2;
    const pulse = 0.65 + Math.sin(t * 5) * 0.25;
    (this.selRing.material as THREE.MeshBasicMaterial).opacity = pulse;
    (this.ghostOutline.material as THREE.LineBasicMaterial).opacity = 0.6 + Math.sin(t * 6) * 0.3;

    // assign pooled real-time lights to the brightest lights near the view centre
    this.lightTimer -= dt;
    const pool = this.engine.points;
    const reserved = 1; // last light of the pool is kept for spell flashes
    if (this.lightTimer <= 0) {
      this.lightTimer = 0.3;
      const c = this.engine.iso.target;
      const ranked = this.worldLights
        .map((l) => ({ l, d: Math.hypot(l.x - c.x, l.z - c.z) - l.intensity * 2 }))
        .filter((e) => e.d < this.engine.iso.zoom * 0.9)
        .sort((a, b) => a.d - b.d);
      for (let i = 0; i < pool.length - reserved; i++) {
        const e = ranked[i];
        const p = pool[i];
        if (!e) { p.userData.base = 0; p.intensity = 0; continue; }
        p.position.set(e.l.x, e.l.y + 0.2, e.l.z);
        p.color.copy(e.l.color);
        p.distance = e.l.radius * 1.1;
        p.userData.base = e.l.intensity * 1.4;
        p.userData.flicker = e.l.flicker;
      }
    }
    for (let i = 0; i < pool.length - reserved; i++) {
      const p = pool[i];
      const base = (p.userData.base as number) ?? 0;
      const f = (p.userData.flicker as number) ?? 0;
      p.intensity = base * (1 - f * 0.25 + Math.sin(t * 13 + i * 2.1) * 0.08 * f + Math.sin(t * 23.7 + i) * 0.06 * f);
    }
  }

  coreTop(): number { return this.core?.height ?? 1.5; }

  coreWorld(): THREE.Vector3 {
    const c = this.game.s.rooms.find((r) => r.type === 'core')!;
    return new THREE.Vector3(c.x + 1.5, 0, c.y + 1.5);
  }

  /** Is tile (x, y) open floor (for picking heights)? */
  isFloor(x: number, y: number): boolean {
    return inWorld(x, y) && this.game.s.tiles[idx(x, y)] === Tile.Floor;
  }

  static roomColor(t: RoomType): number { return new THREE.Color(ROOMS[t].color).getHex(); }
  static coreColor(level: number): number { return CORE_LEVELS[level - 1].color; }
  static isCoreTile = isCoreTile;
  static stateOf(g: Game): GameState { return g.s; }
}
