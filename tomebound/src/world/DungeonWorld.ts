import * as THREE from 'three';
import { World } from './World';
import type { Game } from '../core/Game';
import type { DimensionDef } from '../content/types';
import type { Enemy } from '../entities/Enemy';
import { Bosses, Dimensions, Enemies } from '../content/registries';
import { CollisionMap, TILE_GATE, TILE_WALL } from './CollisionMap';
import { FlowField } from './FlowField';
import { parseLevel, type ParsedLevel, type Room } from './LevelParser';
import { DungeonBuilder } from './DungeonBuilder';
import { Gate } from './props/Gate';
import { Portal } from './props/Portal';
import { Player } from '../entities/Player';
import { Archivist } from '../bosses/Archivist';
import { CORRUPTION } from '../models/EnemyModels';
import { Shape } from '../fx/Particles';

interface Encounter {
  room: Room;
  name: string;
  waves: { ch: string; tx: number; ty: number }[][];
  wave: number;
  state: 'idle' | 'active' | 'cleared';
  alive: Set<Enemy>;
  gates: Gate[];
  /** Enemies scheduled but not yet spawned. */
  pending: number;
}

const tmp = new THREE.Vector3();

/**
 * A dimension instance built from a DimensionDef: rooms seal when you enter
 * them and spawn waves; clearing every encounter breaks the boss seal; the
 * boss arena activates the boss; victory opens an exit portal home.
 */
export class DungeonWorld extends World {
  readonly kind = 'dungeon' as const;
  readonly displayName: string;
  readonly subtitle: string;
  readonly def: DimensionDef;
  level!: ParsedLevel;
  private builder!: DungeonBuilder;
  private encounters: Encounter[] = [];
  private gates: Gate[] = [];
  private seal: Gate | null = null;
  private boss: Archivist | null = null;
  private bossRoom: Room | null = null;
  private arenaCenter = new THREE.Vector3();
  private arenaRune: THREE.Mesh | null = null;
  private exitPortal: Portal | null = null;
  private active: Encounter | null = null;
  private bossStarted = false;
  private victory = false;
  private moteTimer = 0;
  private introTimer = -1;

  constructor(game: Game, dimensionId: string) {
    super(game);
    this.def = Dimensions.get(dimensionId);
    this.displayName = this.def.name;
    this.subtitle = this.def.subtitle;
  }

  build(): void {
    const def = this.def;
    const th = def.theme;
    this.level = parseLevel(def.layout, new Set(Object.keys(def.spawns)));
    const L = this.level;
    const T = 2;
    this.collision = new CollisionMap(L.width, L.height, T);
    for (let y = 0; y < L.height; y++) {
      for (let x = 0; x < L.width; x++) {
        const k = L.tiles[y * L.width + x];
        if (k === 'wall' || k === 'void' || k === 'shelf') this.collision.set(x, y, TILE_WALL);
        else if (k === 'seal') this.collision.set(x, y, TILE_GATE);
      }
    }

    this.scene.background = new THREE.Color(th.background);
    this.scene.fog = new THREE.FogExp2(th.fog, th.fogDensity);
    this.setupLighting({
      sky: th.ambientSky,
      ground: th.ambientGround,
      ambient: th.ambientIntensity,
      sunColor: th.moonColor,
      sunIntensity: th.moonIntensity,
      sunOffset: new THREE.Vector3(-10, 22, 8),
      staticLights: 5,
      fxLights: 3,
    });

    this.builder = new DungeonBuilder(this, L, th);
    this.builder.build();

    // encounters (rooms with enemy markers, except the boss arena)
    const names = def.roomNames ?? [];
    let n = 0;
    for (const room of L.rooms) {
      if (room.markers.some((m) => m.ch === 'B')) {
        this.bossRoom = room;
        continue;
      }
      const enemyMarkers = room.markers.filter((m) => def.spawns[m.ch]);
      if (!enemyMarkers.length) continue;
      const waves: Encounter['waves'] = [];
      for (const m of enemyMarkers) {
        const w = def.spawns[m.ch].wave - 1;
        (waves[w] ??= []).push(m);
      }
      this.encounters.push({
        room,
        name: names[n] ?? `Chamber ${n + 1}`,
        waves: waves.filter(Boolean),
        wave: 0,
        state: 'idle',
        alive: new Set(),
        gates: [],
        pending: 0,
      });
      n++;
    }

    // gates & seal
    for (const g of L.gates) {
      const isSeal = g.kind === 'seal';
      const gate = new Gate(this, g, L.width, isSeal ? CORRUPTION.glow : th.accent, isSeal ? this.encounters.length : 0);
      if (isSeal) {
        this.seal = gate;
        gate.setClosed(true, true);
        gate.setSigils(this.encounters.length);
      }
      this.gates.push(gate);
      for (const enc of this.encounters) if (g.rooms.includes(enc.room.id) && !isSeal) enc.gates.push(gate);
    }

    // boss
    const bossMarker = L.markers.find((m) => m.ch === 'B');
    if (bossMarker && this.bossRoom) {
      const r = this.bossRoom;
      this.arenaCenter.set(((r.minX + r.maxX + 1) / 2) * T, 0, ((r.minY + r.maxY + 1) / 2) * T);
      const radius = (Math.min(r.maxX - r.minX + 1, r.maxY - r.minY + 1) * T) / 2 - 1;
      const pos = new THREE.Vector3((bossMarker.tx + 0.5) * T, 0, (bossMarker.ty + 0.5) * T);
      const boss = Bosses.get(def.boss).create(this, pos) as Archivist;
      boss.setArena(this.arenaCenter, radius);
      boss.onDefeated = () => this.onBossDefeated();
      this.boss = this.add(boss);
      this.arenaRune = this.builder.addFloorRune(this.arenaCenter, Math.min(9, radius * 0.75), CORRUPTION.glow, 0.5);
    }

    // player
    const s = L.playerStart;
    this.player = this.add(new Player(this.game.equippedGrimoire));
    this.player.placeAt(new THREE.Vector3((s.tx + 0.5) * T, 0, (s.ty + 0.5) * T), Math.PI);
    this.flow = new FlowField(this.collision);
    this.flow.update(this.player.position.x, this.player.position.z, true);
  }

  /** Objects to compile shaders for before play starts. */
  prewarmModels(): THREE.Object3D[] {
    const ids = new Set(Object.values(this.def.spawns).map((s) => s.enemy));
    const out: THREE.Object3D[] = [];
    for (const id of ids) out.push(Enemies.get(id).create(this, new THREE.Vector3()).object);
    return out;
  }

  private roomAt(x: number, z: number): number {
    const L = this.level;
    const tx = Math.floor(x / 2);
    const ty = Math.floor(z / 2);
    if (tx < 0 || ty < 0 || tx >= L.width || ty >= L.height) return -1;
    return L.roomOf[ty * L.width + tx];
  }

  /** Distance from a point to the nearest tile of a gate group. */
  private distToGates(room: Room, x: number, z: number): number {
    let best = Infinity;
    const L = this.level;
    for (const gid of room.gates) {
      for (const t of L.gates[gid].tiles) {
        const gx = ((t % L.width) + 0.5) * 2;
        const gz = (Math.floor(t / L.width) + 0.5) * 2;
        best = Math.min(best, Math.hypot(gx - x, gz - z));
      }
    }
    return best;
  }

  protected onUpdate(dt: number): void {
    this.builder.update(dt);
    for (const g of this.gates) g.update(dt);
    this.exitPortal?.update(dt);
    const p = this.player;
    const room = this.roomAt(p.position.x, p.position.z);

    // start encounters once the player is properly inside the room
    if (!this.active && p.alive) {
      for (const enc of this.encounters) {
        if (enc.state !== 'idle' || enc.room.id !== room) continue;
        if (this.distToGates(enc.room, p.position.x, p.position.z) < 3.4) continue;
        this.startEncounter(enc);
        break;
      }
    }
    if (this.active) this.updateEncounter(this.active);

    // boss arena
    if (this.boss && this.bossRoom && !this.bossStarted && room === this.bossRoom.id && p.alive) {
      if (this.distToGates(this.bossRoom, p.position.x, p.position.z) > 4) this.startBoss();
    }
    if (this.introTimer >= 0) {
      this.introTimer += dt;
      if (this.introTimer > 2.3) {
        this.introTimer = -1;
        this.game.cameraRig.override = null;
        p.controllable = true;
      }
    }
    if (this.arenaRune && this.boss) {
      const m = this.arenaRune.material as THREE.MeshBasicMaterial;
      const k = this.bossStarted && this.boss.alive ? 1.2 + this.boss.phase * 0.5 + Math.sin(this.time * 3) * 0.2 : 0.45;
      m.color.set(CORRUPTION.glow).multiplyScalar(k);
      this.arenaRune.rotation.z += dt * (this.bossStarted ? 0.15 : 0.03);
    }

    // ambient dust motes around the player
    this.moteTimer -= dt;
    if (this.moteTimer <= 0) {
      this.moteTimer = 0.06;
      const a = Math.random() * Math.PI * 2;
      const r = 3 + Math.random() * 12;
      this.fx.emit(p.position.x + Math.cos(a) * r, 0.5 + Math.random() * 4, p.position.z + Math.sin(a) * r, this.def.theme.motes, {
        vx: (Math.random() - 0.5) * 0.3,
        vy: 0.1 + Math.random() * 0.2,
        vz: (Math.random() - 0.5) * 0.3,
        life: 3 + Math.random() * 2,
        size: 0.08 + Math.random() * 0.08,
        intensity: 1.6,
        alpha: 0.7,
        drag: 0,
        fadeIn: 0.3,
        shape: Shape.Soft,
      });
    }
  }

  /* ------------------------------------------------------------ encounters --- */

  private startEncounter(enc: Encounter): void {
    this.active = enc;
    enc.state = 'active';
    enc.wave = 0;
    for (const g of enc.gates) g.setClosed(true);
    this.game.events.emit('banner', { title: enc.name, subtitle: 'The doors seal behind you', tone: 'danger', duration: 2.2 });
    this.game.audio.setMusicIntensity(1);
    this.spawnWave(enc, 0, 0.5);
  }

  private spawnWave(enc: Encounter, wave: number, delay: number): void {
    const markers = enc.waves[wave];
    markers.forEach((m, i) => {
      this.schedule(delay + i * 0.14, () => {
        const id = this.def.spawns[m.ch].enemy;
        const e = this.add(Enemies.get(id).create(this, new THREE.Vector3((m.tx + 0.5) * 2, 0, (m.ty + 0.5) * 2)));
        enc.alive.add(e);
        e.onKilled = () => enc.alive.delete(e);
        this.game.audio.play('summon', { volume: 0.5, pitch: 1 + Math.random() * 0.3 });
      });
    });
    enc.wave = wave;
    enc.pending = markers.length;
    this.schedule(delay + markers.length * 0.14 + 0.05, () => (enc.pending = 0));
  }

  private updateEncounter(enc: Encounter): void {
    if (enc.pending > 0 || enc.alive.size > 0) return;
    if (enc.wave + 1 < enc.waves.length) {
      this.game.events.emit('banner', { title: 'Another wave stirs', tone: 'danger', duration: 1.4 });
      this.spawnWave(enc, enc.wave + 1, 0.9);
      return;
    }
    // cleared
    enc.state = 'cleared';
    this.active = null;
    for (const g of enc.gates) g.setClosed(false);
    const healed = this.player.heal(this.player.maxHp * 0.25);
    if (healed > 0) this.game.events.emit('heal', { target: this.player, amount: healed });
    this.game.audio.setMusicIntensity(0);
    this.game.audio.play('roomClear');
    const remaining = this.encounters.filter((e) => e.state !== 'cleared').length;
    this.game.events.emit('seals', { remaining, total: this.encounters.length });
    this.seal?.setSigils(remaining);
    if (remaining === 0 && this.seal) {
      this.schedule(1.2, () => {
        this.seal!.setClosed(false);
        this.game.audio.play('sealBreak');
        this.game.events.emit('banner', { title: 'The Seal Breaks', subtitle: 'The Grand Index awaits', tone: 'boss', duration: 2.8 });
      });
      this.game.events.emit('banner', { title: 'Chamber Cleared', subtitle: 'The last seal weakens…', tone: 'success', duration: 1.6 });
    } else {
      this.game.events.emit('banner', {
        title: 'Chamber Cleared',
        subtitle: `${remaining} seal${remaining === 1 ? '' : 's'} remain on the Grand Index`,
        tone: 'success',
        duration: 2.2,
      });
    }
  }

  /* ------------------------------------------------------------------ boss --- */

  private startBoss(): void {
    if (!this.boss) return;
    this.bossStarted = true;
    this.seal?.setClosed(true);
    this.seal?.setSigils(0);
    this.boss.activate();
    this.cameraZoom = 1.22;
    this.game.cameraRig.zoom = 1.22;
    this.game.cameraRig.override = this.boss.position.clone().setY(2);
    this.game.cameraRig.overrideZoom = 1.05;
    this.player.controllable = false;
    this.introTimer = 0;
    this.game.audio.setMusicIntensity(2);
  }

  private onBossDefeated(): void {
    if (this.victory) return;
    this.victory = true;
    this.cameraZoom = 1;
    this.game.cameraRig.zoom = 1;
    this.game.audio.setMusicIntensity(0);
    this.game.audio.play('victory');
    this.seal?.setClosed(false);
    const elapsed = this.time;
    this.game.events.emit('banner', { title: 'Dimension Cleared', subtitle: 'A portal home unfurls', tone: 'success', duration: 3.5 });
    const at = this.arenaCenter.clone();
    at.z -= 3;
    this.schedule(1.2, () => {
      this.exitPortal = new Portal(this, at, 0, { deep: 0x0a1a3a, bright: 0x6fe0ff, label: 'Return to the Sanctum', freestanding: true, attuneTime: 0.9 });
      this.fx.burst(tmp.copy(at).setY(2.5), { count: 60, color: 0x6fe0ff, speed: 8, size: 0.35, life: 0.8, shape: Shape.Sparkle });
      this.fx.flash(tmp, 0x6fe0ff, 8, 0.5, 2.4);
      this.exitPortal.onEnter = () => this.game.completeDimension(this.def.id, this.def.name, elapsed);
    });
  }

  get sealsRemaining(): number {
    return this.encounters.filter((e) => e.state !== 'cleared').length;
  }

  get sealsTotal(): number {
    return this.encounters.length;
  }
}
