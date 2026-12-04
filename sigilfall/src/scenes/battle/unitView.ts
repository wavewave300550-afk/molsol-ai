/**
 * UnitView: one miniature on the battlefield + its DOM overlay (HP/energy bars, statuses).
 * Visual state (hp/shield/energy) is driven by battle events so bars move when hits land.
 */
import * as THREE from 'three';
import type { BattleUnit, Status } from '../../battle/types';
import { ENERGY_MAX } from '../../data/balance';
import { RACE_INFO } from '../../data/races';
import { RACE_ICON, STATUS_ICON } from '../../ui/icons';
import { Animator, type SpringDef } from '../../render/anim/animator';
import { createMiniature, type MiniModel } from '../../render/models';
import type { Clock } from '../../core/tween';
import { Ease } from '../../core/tween';

const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
const tmpV = new THREE.Vector3();

export class UnitView {
  readonly model: MiniModel;
  readonly anim: Animator;
  readonly home = new THREE.Vector3();
  homeYaw = 0;
  hp: number;
  shield = 0;
  energy: number;
  dead = false;
  /** raycast proxy */
  readonly proxy: THREE.Mesh;
  readonly el: HTMLDivElement;
  private hpFill: HTMLDivElement;
  private hpLag: HTMLDivElement;
  private shFill: HTMLDivElement;
  private enFill: HTMLDivElement | null = null;
  private stEl: HTMLDivElement;
  private stHtml = '';
  private pinned = false;
  private ring: THREE.Mesh;
  private targetRing: THREE.Mesh;
  private flashAmt = 0;
  private flashCol = new THREE.Color();
  private lagHp: number;
  private stunFx: THREE.Group | null = null;
  screen = { x: 0, y: 0, visible: false };

  constructor(readonly unit: BattleUnit, private clock: Clock, layer: HTMLElement, ringTex: THREE.Texture) {
    const def = unit.def;
    this.model = createMiniature(def.model, { side: unit.side, scale: (def.scale ?? 1) * (unit.side === 'enemy' && !unit.isBoss ? 0.95 : 1) });
    this.anim = new Animator(this.model.bones, this.model.kind, { root: this.model.group, springs: (this.model as { springs?: SpringDef[] }).springs });
    this.hp = unit.hp;
    this.lagHp = unit.hp;
    this.energy = unit.energy;
    this.model.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });

    const h = Math.max(1.6, this.model.height);
    const r = this.model.baseRadius * 1.1;
    this.proxy = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 8), proxyMat);
    this.proxy.position.y = h / 2;
    this.proxy.userData.uid = unit.uid;
    this.model.group.add(this.proxy);

    const ringGeo = new THREE.PlaneGeometry(1, 1);
    ringGeo.rotateX(-Math.PI / 2);
    const mkRing = (color: number) => {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: ringTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      m.scale.setScalar(this.model.baseRadius * 3.1);
      m.position.y = 0.02;
      m.visible = false;
      m.renderOrder = 2;
      this.model.group.add(m);
      return m;
    };
    this.ring = mkRing(unit.side === 'hero' ? 0xffd36a : 0xff6a4a);
    this.targetRing = mkRing(0xff3b3b);

    // ---- overlay
    const el = document.createElement('div');
    // bosses get a wide bar pinned to the top of the screen instead of a floating one
    this.pinned = !!unit.isBoss;
    el.className = `ubar ${unit.side}${unit.isBoss ? ' boss' : ''}`;
    const race = RACE_INFO[def.race];
    el.innerHTML = `
      <div class="ub-top"><span class="race-ic" style="--rc:${race.color}">${RACE_ICON[def.race]}</span>${unit.isBoss ? `<span class="ub-name">${def.name}</span>` : ''}<span class="ub-lv">Lv${unit.level}</span></div>
      <div class="ub-hp"><div class="ub-lag"></div><div class="ub-fill"></div><div class="ub-sh"></div></div>
      <div class="ub-en"><div class="ub-enf"></div></div>
      <div class="ub-st"></div>`;
    this.hpFill = el.querySelector('.ub-fill')!;
    this.hpLag = el.querySelector('.ub-lag')!;
    this.shFill = el.querySelector('.ub-sh')!;
    this.enFill = el.querySelector('.ub-enf');
    this.stEl = el.querySelector('.ub-st')!;
    layer.appendChild(el);
    this.el = el;
    this.refreshBars();
  }

  get group(): THREE.Group { return this.model.group; }
  get uid(): number { return this.unit.uid; }

  place(pos: THREE.Vector3, yaw: number): void {
    this.home.copy(pos);
    this.homeYaw = yaw;
    this.group.position.copy(pos);
    this.group.rotation.y = yaw;
  }

  chestWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.model.anchors.chest.getWorldPosition(out);
  }
  topWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.model.anchors.top.getWorldPosition(out);
  }
  weaponWorld(out = new THREE.Vector3()): THREE.Vector3 {
    const w = this.model.anchors.weapon;
    if (!w) return this.chestWorld(out);
    w.getWorldPosition(out);
    // push along weapon reach
    const q = new THREE.Quaternion();
    w.getWorldQuaternion(q);
    tmpV.set(0, this.model.weaponReach * 0.75 * this.model.scale, 0).applyQuaternion(q);
    return out.add(tmpV);
  }
  /** weapon grip in world space (null-safe: falls back to the chest) */
  weaponBase(out = new THREE.Vector3()): THREE.Vector3 {
    const w = this.model.anchors.weapon;
    return w ? w.getWorldPosition(out) : this.chestWorld(out);
  }
  /** weapon tip in world space (grip pushed along the weapon's length) */
  weaponTip(out = new THREE.Vector3()): THREE.Vector3 {
    const w = this.model.anchors.weapon;
    if (!w) return this.chestWorld(out);
    w.getWorldPosition(out);
    const q = new THREE.Quaternion();
    w.getWorldQuaternion(q);
    tmpV.set(0, this.model.weaponReach * 1.05 * this.model.scale, 0).applyQuaternion(q);
    return out.add(tmpV);
  }
  feet(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.group.position).setY(0.05);
  }

  setActive(on: boolean): void { this.ring.visible = on && !this.dead; }
  setTargetable(on: boolean): void { this.targetRing.visible = on && !this.dead; }

  flash(color: number, amt = 1): void {
    this.flashCol.setHex(color);
    this.flashAmt = Math.max(this.flashAmt, amt);
  }

  // ------------------------------------------------------------------ bars
  setHp(hp: number, shield?: number): void {
    this.hp = hp;
    if (shield !== undefined) this.shield = shield;
    this.refreshBars();
  }
  setEnergy(e: number): void {
    this.energy = e;
    this.refreshBars();
  }
  refreshBars(): void {
    const max = this.unit.maxHp;
    const p = Math.max(0, this.hp / max);
    this.hpFill.style.transform = `scaleX(${p})`;
    this.hpFill.classList.toggle('low', p < 0.3);
    const sp = Math.min(1, this.shield / max);
    this.shFill.style.transform = `scaleX(${sp})`;
    if (this.enFill) {
      const e = Math.min(1, this.energy / ENERGY_MAX);
      this.enFill.style.transform = `scaleX(${e})`;
      this.enFill.parentElement!.classList.toggle('full', e >= 1);
    }
  }
  setStatuses(st: Status[]): void {
    const chips: string[] = [];
    for (const s of st) {
      if (s.kind === 'shield') continue;
      const turns = s.kind === 'stun' ? '' : `<i>${Math.max(1, s.turns)}</i>`;
      if (s.kind === 'buff' || s.kind === 'debuff') {
        chips.push(`<span class="st-chip txt ${s.kind}">${(s.stat ?? '').toUpperCase()}${s.kind === 'buff' ? '▲' : '▼'}${turns}</span>`);
      } else chips.push(`<span class="st-chip ${s.kind}">${STATUS_ICON[s.kind] ?? ''}${turns}</span>`);
    }
    const html = chips.slice(0, 5).join('');
    if (html !== this.stHtml) { this.stHtml = html; this.stEl.innerHTML = html; }
    const stunned = st.some((s) => s.kind === 'stun');
    if (stunned && !this.stunFx) this.addStunFx();
    if (!stunned && this.stunFx) { this.stunFx.removeFromParent(); this.stunFx = null; }
  }

  private addStunFx(): void {
    const g = new THREE.Group();
    const m = new THREE.MeshBasicMaterial({ color: 0xffe14a, toneMapped: false });
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), m);
      const a = (i / 3) * Math.PI * 2;
      s.position.set(Math.cos(a) * 0.32, 0, Math.sin(a) * 0.32);
      g.add(s);
    }
    g.position.y = this.model.height / this.group.scale.y + 0.05;
    this.group.add(g);
    this.stunFx = g;
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number, t: number, camera: THREE.Camera, w: number, h: number): void {
    this.anim.update(dt);
    if (this.flashAmt > 0) {
      this.flashAmt = Math.max(0, this.flashAmt - dt * 4);
      for (const m of [this.model.mats.body, this.model.mats.ghost]) {
        m.userData.u.uFlash.value.copy(this.flashCol);
        m.userData.u.uFlashAmt.value = this.flashAmt;
      }
    }
    if (this.ring.visible) this.ring.rotation.y += dt * 1.2;
    if (this.targetRing.visible) {
      const s = this.model.baseRadius * (2.9 + Math.sin(t * 6) * 0.25);
      this.targetRing.scale.setScalar(s);
    }
    if (this.stunFx) this.stunFx.rotation.y += dt * 3;
    // lagging damage bar
    if (this.lagHp > this.hp) {
      this.lagHp = Math.max(this.hp, this.lagHp - this.unit.maxHp * dt * 0.8);
      this.hpLag.style.transform = `scaleX(${Math.max(0, this.lagHp / this.unit.maxHp)})`;
    } else if (this.lagHp !== this.hp) {
      this.lagHp = this.hp;
      this.hpLag.style.transform = `scaleX(${Math.max(0, this.hp / this.unit.maxHp)})`;
    }
    // project the overlay
    if (this.pinned) {
      this.el.style.opacity = this.dead ? '0' : '';
      this.topWorld(tmpV).project(camera);
      this.screen.visible = !this.dead && this.group.visible;
      this.screen.x = (tmpV.x * 0.5 + 0.5) * w;
      this.screen.y = (-tmpV.y * 0.5 + 0.5) * h;
      return;
    }
    this.topWorld(tmpV);
    tmpV.project(camera);
    const vis = !this.dead && tmpV.z < 1 && this.group.visible;
    this.screen.visible = vis;
    this.screen.x = (tmpV.x * 0.5 + 0.5) * w;
    this.screen.y = (-tmpV.y * 0.5 + 0.5) * h;
    if (vis) {
      this.el.style.transform = `translate3d(${this.screen.x.toFixed(1)}px, ${this.screen.y.toFixed(1)}px, 0)`;
      this.el.style.opacity = '';
    } else this.el.style.opacity = '0';
  }

  /** Screen position of an arbitrary world point (for damage numbers). */
  static project(p: THREE.Vector3, camera: THREE.Camera, w: number, h: number): { x: number; y: number } {
    tmpV.copy(p).project(camera);
    return { x: (tmpV.x * 0.5 + 0.5) * w, y: (-tmpV.y * 0.5 + 0.5) * h };
  }

  // ------------------------------------------------------------------ movement helpers
  moveTo(pos: THREE.Vector3, dur: number, ease = Ease.inOutQuad): Promise<void> {
    const from = this.group.position.clone();
    return this.clock.tween(dur, (k) => this.group.position.lerpVectors(from, pos, k), ease);
  }
  faceTowards(p: THREE.Vector3): void {
    const d = tmpV.copy(p).sub(this.group.position);
    this.group.rotation.y = Math.atan2(d.x, d.z);
  }
  turnTo(yaw: number, dur = 0.15): Promise<void> {
    const from = this.group.rotation.y;
    let d = yaw - from;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return this.clock.tween(dur, (k) => (this.group.rotation.y = from + d * k));
  }

  async die(): Promise<void> {
    if (this.dead) return;
    this.dead = true;
    this.setActive(false);
    this.setTargetable(false);
    this.el.classList.add('dead');
    await this.anim.play('death', { fade: 0.08 });
    const g = this.group;
    const s0 = g.scale.x;
    const y0 = g.position.y;
    await this.clock.tween(0.55, (k) => {
      g.scale.setScalar(s0 * (1 - k * 0.85));
      g.position.y = y0 - k * 0.4;
      g.rotation.y += 0.12 * k;
    }, Ease.inCubic);
    g.visible = false;
  }

  async spawnIn(delay = 0): Promise<void> {
    const g = this.group;
    g.visible = false;
    if (delay) await this.clock.wait(delay);
    g.visible = true;
    const target = this.home.clone();
    const from = target.clone().add(new THREE.Vector3(0, 4.5, 0));
    g.position.copy(from);
    await this.clock.tween(0.42, (k) => g.position.lerpVectors(from, target, k), Ease.inQuad);
    // squash on landing
    await this.clock.tween(0.22, (k) => {
      const sq = Math.sin(k * Math.PI) * 0.14;
      g.scale.set(1 + sq, 1 - sq, 1 + sq);
    });
    g.scale.setScalar(1);
  }

  dispose(): void {
    this.el.remove();
    this.proxy.geometry.dispose();
    this.model.dispose();
    this.group.removeFromParent();
  }
}
