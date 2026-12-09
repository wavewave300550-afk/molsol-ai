// Unit visuals: monsters standing at their posts during preparation, and every combat
// unit (monsters, summons, adventurers) during a raid, with smoothing, facing, animation
// state, status visuals and blob shadows.
import * as THREE from 'three';
import type { Sim, Unit } from '../combat/sim';
import { ENTRANCE, SPECIES } from '../game/data';
import type { Game } from '../game/game';
import type { MonsterInst, StatusType } from '../game/types';
import type { Engine } from './engine';
import { createAdventurerModel, createMonsterModel } from './models/factory';
import type { UnitModel } from './models/types';
import { discTexture } from './textures';
import type { UnitAnchor, Vfx } from './vfx';

export interface UnitVis {
  key: string;
  model: UnitModel;
  shadow: THREE.Mesh;
  u: Unit | null;
  inst: MonsterInst | null;
  x: number;
  z: number;
  facing: number;
  dead: boolean;
  goneT: number;
  statusT: number;
  stunned: boolean;
  frozen: boolean;
  stealth: boolean;
  modelSig: string;
  /** scaled height / radius (models are shown a bit larger than life for readability) */
  h: number;
  r: number;
}

export const UNIT_SCALE = 1.3;

const SHADOW_GEO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const STATUS_FX: StatusType[] = ['burn', 'poison', 'curse', 'slow', 'freeze', 'stun', 'armorbreak', 'silence', 'haste', 'rage', 'shield', 'fortify', 'taunt'];

function angleLerp(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

export class UnitsView {
  group = new THREE.Group();
  vis = new Map<string, UnitVis>();
  byUnit = new Map<number, UnitVis>();
  private engine: Engine;
  private vfx: Vfx;
  private sim: Sim | null = null;
  private shadowMat: THREE.MeshBasicMaterial;

  constructor(engine: Engine, vfx: Vfx) {
    this.engine = engine;
    this.vfx = vfx;
    engine.scene.add(this.group);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: discTexture(), color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false });
    vfx.heightAt = (x, y, target) => this.heightAt(x, y, target);
  }

  // ---------------------------------------------------------------- creation

  private monsterSig(inst: MonsterInst): string { return `${inst.species}|${inst.tier}|${inst.boss !== null ? 1 : 0}`; }

  private makeVis(key: string, model: UnitModel, x: number, z: number, facing: number): UnitVis {
    model.root.scale.multiplyScalar(UNIT_SCALE);
    const shadow = new THREE.Mesh(SHADOW_GEO, this.shadowMat);
    shadow.scale.setScalar(model.radius * UNIT_SCALE * 2.6);
    shadow.renderOrder = 1;
    shadow.position.set(x, 0.02, z);
    this.group.add(model.root, shadow);
    model.root.position.set(x, 0, z);
    model.root.rotation.y = facing;
    const v: UnitVis = { key, model, shadow, u: null, inst: null, x, z, facing, dead: false, goneT: 0, statusT: Math.random() * 0.2, stunned: false, frozen: false, stealth: false, modelSig: '', h: model.height * UNIT_SCALE, r: model.radius * UNIT_SCALE };
    this.vis.set(key, v);
    return v;
  }

  private remove(v: UnitVis): void {
    v.model.root.removeFromParent();
    v.shadow.removeFromParent();
    v.model.dispose();
    this.vis.delete(v.key);
    if (v.u) this.byUnit.delete(v.u.id);
  }

  clear(): void {
    for (const v of [...this.vis.values()]) this.remove(v);
    this.byUnit.clear();
  }

  /** Preparation: show deployed monsters and bosses at their posts. */
  showPrep(game: Game): void {
    this.sim = null;
    this.byUnit.clear();
    const keep = new Set<string>();
    for (const m of game.s.monsters) {
      if (!m.post) continue;
      const key = 'm' + m.id;
      keep.add(key);
      const x = m.post.x + 0.5, z = m.post.y + 0.5;
      const sig = this.monsterSig(m);
      let v = this.vis.get(key);
      if (v && v.modelSig !== sig) { this.remove(v); v = undefined; }
      const facing = Math.atan2(ENTRANCE.x + 0.5 - x, ENTRANCE.y + 0.5 - z);
      if (!v) {
        v = this.makeVis(key, createMonsterModel(m.species, { tier: m.tier, boss: m.boss !== null }), x, z, facing);
        v.modelSig = sig;
      }
      v.inst = m;
      v.u = null;
      if (v.dead) { v.model.play('revive'); v.dead = false; }
      v.x = x; v.z = z; v.facing = facing;
      v.model.root.position.set(x, 0, z);
      v.model.root.rotation.y = facing;
      v.model.setMoving(0);
      v.model.setStunned(false); v.model.setFrozen(false); v.model.setStealth(false);
      v.stunned = v.frozen = v.stealth = false;
      v.model.root.visible = true;
      v.shadow.visible = true;
    }
    for (const v of [...this.vis.values()]) if (!keep.has(v.key)) this.remove(v);
  }

  /** Combat: re-use the prep models for posted monsters, create the rest as they spawn. */
  showCombat(sim: Sim): void {
    this.sim = sim;
    this.byUnit.clear();
    const used = new Set<string>();
    for (const u of sim.units) {
      if (u.kind === 'monster' && u.inst) {
        const key = 'm' + u.inst.id;
        const v = this.vis.get(key);
        if (v) { v.u = u; this.byUnit.set(u.id, v); used.add(key); continue; }
      }
      used.add(this.ensure(u).key);
    }
    for (const v of [...this.vis.values()]) if (!used.has(v.key)) this.remove(v);
  }

  /** Visual for a sim unit (created on demand). */
  ensure(u: Unit): UnitVis {
    const ex = this.byUnit.get(u.id);
    if (ex) return ex;
    let model: UnitModel;
    if (u.kind === 'adv') model = createAdventurerModel(u.key as never, u.variant, Math.max(0, u.heroIndex));
    else model = createMonsterModel(u.key as never, { tier: u.tier, boss: u.boss });
    const v = this.makeVis('u' + u.id, model, u.x, u.y, u.facing);
    v.u = u;
    this.byUnit.set(u.id, v);
    return v;
  }

  get(u: Unit | null | undefined): UnitVis | undefined { return u ? this.byUnit.get(u.id) : undefined; }

  anchor(u: Unit | null | undefined): (() => UnitAnchor | null) {
    return () => {
      const v = this.get(u);
      if (!v || v.dead) return null;
      return { x: v.x, y: 0, z: v.z };
    };
  }

  /** World position of a unit's muzzle (projectile / breath origin). */
  muzzle(u: Unit): THREE.Vector3 {
    const v = this.get(u);
    if (!v) return new THREE.Vector3(u.x, 0.8, u.y);
    v.model.root.updateMatrixWorld(true);
    return v.model.muzzle.getWorldPosition(new THREE.Vector3());
  }

  /** Height used for projectile endpoints near (x, y). */
  heightAt(x: number, y: number, target: boolean): number {
    let best: UnitVis | null = null;
    let bd = 0.6;
    for (const v of this.byUnit.values()) {
      const u = v.u!;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d < bd) { bd = d; best = v; }
    }
    if (!best) return target ? 0.5 : 0.8;
    if (target) return best.h * 0.55;
    best.model.root.updateMatrixWorld(true);
    return best.model.muzzle.getWorldPosition(new THREE.Vector3()).y;
  }

  // ---------------------------------------------------------------- frame

  update(gdt: number, t: number, dt: number): void {
    const sim = this.sim;
    if (sim) {
      for (const u of sim.units) if (!this.byUnit.has(u.id) && !u.gone) this.ensure(u);
    }
    const k = 1 - Math.exp(-gdt * 18);
    for (const v of [...this.vis.values()]) {
      const u = v.u;
      if (u && sim) {
        // position smoothing (snap on teleports)
        const dx = u.x - v.x, dz = u.y - v.z;
        if (dx * dx + dz * dz > 4) { v.x = u.x; v.z = u.y; } else { v.x += dx * k; v.z += dz * k; }
        if (u.alive) v.facing = angleLerp(v.facing, u.facing, 1 - Math.exp(-gdt * 12));
        v.model.root.position.set(v.x, 0, v.z);
        v.model.root.rotation.y = v.facing;
        v.shadow.position.set(v.x, 0.02, v.z);
        if (u.alive) {
          v.model.setMoving(u.speedNow);
          const has = (s: StatusType) => u.statuses.some((q) => q.type === s);
          const stun = has('stun');
          const frozen = has('freeze') || has('stone');
          const stealth = has('stealth');
          if (stun !== v.stunned) { v.stunned = stun; v.model.setStunned(stun); }
          if (frozen !== v.frozen) { v.frozen = frozen; v.model.setFrozen(frozen); }
          if (stealth !== v.stealth) { v.stealth = stealth; v.model.setStealth(stealth); }
          // status particles
          v.statusT -= gdt;
          if (v.statusT <= 0 && u.statuses.length) {
            v.statusT = 0.12;
            const h = v.h, r = v.r;
            for (const s of u.statuses) if (STATUS_FX.includes(s.type)) this.vfx.statusTick(s.type, v.x, 0, v.z, h, r);
          }
        } else {
          v.model.setMoving(0);
          if (!v.dead) { v.dead = true; v.model.play('death'); v.goneT = 0; }
        }
        if (v.dead) {
          if (u.alive) { v.dead = false; v.model.play('revive'); }
          else {
            v.goneT += gdt;
            v.shadow.visible = v.goneT < 1.2;
            // corpses linger a moment then sink away (combat units only)
            if (u.gone || v.goneT > 3) {
              v.model.root.position.y = -Math.min(1.5, (v.goneT - 3) * 0.6);
              if (v.goneT > 5.5 || u.gone) {
                if (u.kind !== 'monster') this.remove(v);
                else { v.model.root.visible = false; v.shadow.visible = false; }
              }
            }
          }
        }
      }
      v.model.update(gdt, t);
    }
    void dt;
  }

  /** Units whose overlay should be drawn. */
  list(): UnitVis[] { return [...this.vis.values()]; }

  speciesSize(inst: MonsterInst): number { return SPECIES[inst.species].size; }
}
