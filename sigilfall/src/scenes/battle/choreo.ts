/**
 * Choreography: how every normal attack and ultimate is staged. Each routine moves models,
 * drives the camera, spawns VFX/SFX and calls `land(i)` exactly when hit-group i connects.
 *
 * Staging language (shared by every routine):
 *  - an "action cam" leans in on the exchange, then settles home;
 *  - weapons leave ribbon trails, impacts freeze-frame (hit-stop) and kick the lens;
 *  - ultimates cut between over-the-shoulder, wide and low hero angles with dutch tilts,
 *    radial blur and chromatic split on the big beats.
 */
import * as THREE from 'three';
import { audio, type SfxName } from '../../audio/audio';
import { Ease } from '../../core/tween';
import type { AbilityDef, VfxId } from '../../data/types';
import type { ClipName } from '../../render/anim/animator';
import type { BattleView } from './battleView';
import type { UnitView } from './unitView';

export interface ActCtx {
  v: BattleView;
  actor: UnitView;
  ab: AbilityDef;
  ult: boolean;
  focus: UnitView | null;
  targets: UnitView[];
  /** units damaged by each hit group */
  groups: UnitView[][];
  hits: number;
  land(i: number): void;
  col: number;
  glow: number;
}

export const hex = (s: string): number => parseInt(s.replace('#', ''), 16);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function sfx(n: SfxName, volume?: number, pitch?: number): void {
  audio.sfx(n, { volume, pitch });
}

function wait(c: ActCtx, s: number): Promise<void> {
  return c.v.clock.wait(s);
}

type Expression = 'neutral' | 'determined' | 'shout' | 'hurt' | 'happy' | 'ko' | 'focus';
/** set a facial expression when the model supports it */
export function expr(u: UnitView | null | undefined, e: Expression): void {
  (u?.model as unknown as { setExpression?: (e: Expression) => void } | undefined)?.setExpression?.(e);
}

/** where projectiles leave the caster */
function muzzle(u: UnitView): THREE.Vector3 {
  if (u.model.kind === 'humanoid') return u.weaponWorld();
  const head = u.model.bones.head;
  const p = head ? head.getWorldPosition(V()) : u.chestWorld();
  return p;
}

function targetsOfGroup(c: ActCtx, i: number): UnitView[] {
  const g = c.groups[i];
  if (g && g.length) return g;
  return c.targets.length ? c.targets : c.focus ? [c.focus] : [];
}

function yawTo(from: THREE.Vector3, to: THREE.Vector3): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

function foeSide(c: ActCtx): 'hero' | 'enemy' {
  return c.targets[0]?.unit.side ?? (c.actor.unit.side === 'hero' ? 'enemy' : 'hero');
}

/** weapon ribbon for armed humanoids during a swing */
function trail(c: ActCtx, color = c.glow, dur = 0.34): void {
  const a = c.actor;
  if (a.model.kind !== 'humanoid' || !a.model.anchors.weapon) return;
  c.v.fx.swing(() => a.weaponBase(), () => a.weaponTip(), color, dur, 0.13);
}

/** the big beat of an ultimate: lens kick, flash, freeze, rumble */
function boom(c: ActCtx, at: THREE.Vector3 | null, o: { flash?: string; flashAmt?: number; shake?: number; stop?: number; radial?: number; chroma?: number; sound?: boolean } = {}): void {
  const v = c.v;
  v.flash(o.flash ?? '#ffffff', o.flashAmt ?? 0.7, 0.4);
  v.shake(o.shake ?? 0.5);
  v.hitStop(o.stop ?? 0.1);
  v.impulse(at, o.radial ?? 0.22, o.chroma ?? 5);
  v.punch(0.07);
  if (o.sound !== false) {
    sfx('ultimateBoom');
    if ((o.shake ?? 0.5) >= 0.5) sfx('explosion', 0.55);
  }
}

// ====================================================================== movement
async function approach(c: ActCtx, t: UnitView, gap = 0.35): Promise<void> {
  const a = c.actor;
  const fx = c.v.fx;
  const dir = V().subVectors(a.home, t.home).setY(0).normalize();
  const dist = t.model.baseRadius + a.model.baseRadius + gap + a.model.weaponReach * 0.25;
  const dest = V().copy(t.group.position).setY(0).addScaledVector(dir, dist);
  a.faceTowards(t.group.position);
  void a.anim.play('run', { fade: 0.08 });
  expr(a, 'determined');
  fx.dust(a.feet(), 0.45);
  sfx('whoosh', 0.5, 1.1);
  const from = a.group.position.clone();
  const off = c.v.clock.onFrame(() => {
    // speed streaks behind the dash
    fx.particles.emit(1, { pos: a.chestWorld(), spread: 0.35, vel: V().subVectors(from, dest).normalize().multiplyScalar(3), color: c.glow, life: [0.12, 0.2], size: [0.015, 0.03], shape: 'streak', stretch: 0.06, intensity: 1.6 });
  });
  await a.moveTo(dest, 0.28, Ease.inOutQuad);
  off();
}

async function goHome(c: ActCtx): Promise<void> {
  const a = c.actor;
  if (a.group.position.distanceTo(a.home) < 0.05) {
    await a.turnTo(a.homeYaw);
    expr(a, 'neutral');
    return;
  }
  void a.anim.play('run', { fade: 0.1 });
  const from = a.group.position.clone();
  const yaw0 = a.group.rotation.y;
  await c.v.clock.tween(0.34, (k) => {
    a.group.position.lerpVectors(from, a.home, k);
    a.group.position.y = Math.sin(k * Math.PI) * 0.5;
    a.group.rotation.y = yaw0 + (a.homeYaw - yaw0) * k;
  }, Ease.inOutQuad);
  a.group.position.copy(a.home);
  a.group.rotation.y = a.homeYaw;
  c.v.fx.dust(a.feet(), 0.3);
  void a.anim.play('idle', { fade: 0.15 });
  expr(a, 'neutral');
}

/** play a clip and resolve at its impact frame (and keep the clip running) */
function strikeAt(u: UnitView, clip: ClipName): Promise<void> {
  return new Promise((res) => { void u.anim.play(clip, { onImpact: res, restart: true, fade: 0.08 }); });
}

// ====================================================================== impact visuals (delivery-specific)
function meleeImpact(c: ActCtx, id: VfxId, t: UnitView): void {
  const fx = c.v.fx;
  const p = t.chestWorld();
  const yaw = yawTo(c.actor.group.position, t.group.position) + Math.PI / 2;
  switch (id) {
    case 'heavySlash':
      fx.slash(p, yaw, c.col, 1.9, -0.85, 0.36); fx.ring(t.feet(), c.col, 0.4, 2.4, 0.45); fx.debris(t.feet(), 0x5a4c40, 8, 4);
      c.v.shake(0.24); c.v.hitStop(0.08); sfx('heavyHit'); sfx('impact', 0.6); break;
    case 'twinSlash':
      fx.slash(p, yaw, c.col, 1.35, -0.55); fx.slash(p, yaw + 0.2, c.glow, 1.3, 0.6); sfx('slash', 0.8, 1.15); break;
    case 'scythe':
      fx.slash(p.clone().add(V(0, 0.2, 0)), yaw, c.col, 2, -1.15, 0.42); fx.burst(p, c.glow, 14, 3); sfx('slash', 0.9, 0.8); break;
    case 'riftSlash':
      fx.slash(p, yaw, 0xff58d2, 1.55, -0.65); fx.slash(p, yaw, 0x7ff3ff, 1.45, 0.4);
      fx.particles.emit(16, { pos: p, spread: 0.3, speed: 4, color: 0xff58d2, color2: 0x7ff3ff, life: [0.3, 0.6], size: [0.03, 0.05], shape: 'streak', stretch: 0.04, intensity: 2.2 });
      c.v.impulse(p, 0.06, 4); sfx('rift', 0.7); break;
    case 'claw':
      for (let k = -1; k <= 1; k++) fx.slash(p.clone().add(V(0, k * 0.16, 0)), yaw, c.col, 1.05, -1.3, 0.26);
      sfx('slash', 0.8, 0.9); break;
    case 'bite':
      fx.slash(p.clone().add(V(0, 0.15, 0)), yaw, 0xffffff, 0.9, 0.15, 0.2); fx.slash(p.clone().add(V(0, -0.15, 0)), yaw, 0xffffff, 0.9, Math.PI - 0.15, 0.2);
      fx.sparks(p, c.col, 10); sfx('heavyHit', 0.7, 1.2); break;
    case 'smash':
      fx.ring(t.feet(), c.col, 0.3, 2.8, 0.5); fx.dust(t.feet(), 1); fx.debris(t.feet(), 0x6a5a48, 10, 5);
      c.v.shake(0.26); c.v.hitStop(0.08); sfx('heavyHit'); sfx('impact', 0.6); break;
    case 'thrust': {
      const d = V().subVectors(p, c.actor.group.position).setY(0).normalize();
      fx.flare(p, c.glow, 1.4, 0.25);
      fx.beam(p.clone().addScaledVector(d, -0.9), p.clone().addScaledVector(d, 0.9), c.col, 0.07, 0.22);
      fx.particles.emit(10, { pos: p, vel: d.clone().multiplyScalar(7), speed: 1.5, color: c.glow, color2: 0xffffff, life: [0.12, 0.3], size: [0.02, 0.04], shape: 'streak', stretch: 0.05, drag: 3, intensity: 2.4 });
      sfx('slash', 0.8, 1.3); break;
    }
    default:
      fx.slash(p, yaw, c.col, 1.35, -0.5); sfx('slash');
  }
}

/** spell circle + glint at the caster when a ranged attack is released */
function castFlash(c: ActCtx, from: THREE.Vector3, magic: boolean): void {
  const fx = c.v.fx;
  fx.flare(from, c.glow, magic ? 1.1 : 0.7, 0.22);
  if (magic) {
    fx.circle(c.actor.feet(), c.col, Math.max(0.75, c.actor.model.baseRadius * 1.3), 0.45);
    fx.particles.emit(8, { pos: from, spread: 0.15, speed: 2, color: c.glow, color2: 0xffffff, life: [0.15, 0.35], size: [0.02, 0.04], shape: 'spark', intensity: 2.2 });
  }
}

// ====================================================================== normal attacks
async function normalAttack(c: ActCtx): Promise<void> {
  const a = c.actor;
  const id = c.ab.vfx;
  const clip = (c.ab.anim as ClipName) ?? 'slash';
  const focus = c.focus ?? c.targets[0];
  if (!focus) return;
  if (c.ab.melee) {
    void c.v.actionCam(a, focus, 0.8);
    await approach(c, focus);
    for (let i = 0; i < c.hits; i++) {
      trail(c);
      await strikeAt(a, clip);
      for (const t of targetsOfGroup(c, i)) meleeImpact(c, id, t);
      c.land(i);
      await wait(c, i < c.hits - 1 ? 0.16 : 0.3);
    }
    void c.v.cameraHome(0.55);
    await goHome(c);
    return;
  }
  // ranged
  void c.v.actionCam(a, focus, 0.9);
  a.faceTowards(focus.group.position);
  expr(a, 'focus');
  const magic = clip === 'cast' || id === 'bolt' || id === 'holyBolt' || id === 'shadowBolt' || id === 'prism' || id === 'talisman' || id === 'beam';
  for (let i = 0; i < c.hits; i++) {
    await strikeAt(a, clip);
    const from = muzzle(a);
    castFlash(c, from, magic);
    const ts = targetsOfGroup(c, i);
    await Promise.all(ts.map((t) => rangedDelivery(c, id, from, t)));
    c.land(i);
  }
  await wait(c, 0.25);
  void c.v.cameraHome(0.55);
  expr(a, 'neutral');
  await a.turnTo(a.homeYaw);
}

async function rangedDelivery(c: ActCtx, id: VfxId, from: THREE.Vector3, t: UnitView): Promise<void> {
  const fx = c.v.fx;
  const to = t.chestWorld();
  switch (id) {
    case 'arrow':
      sfx('arrow');
      await fx.projectile(from, to, c.glow, { kind: 'arrow', dur: 0.24, arc: 0.35, trail: 1 });
      fx.sparks(to, c.col, 10); break;
    case 'talisman':
      sfx('magicCast', 0.6, 1.3);
      await fx.projectile(from, to, 0x9ff8ff, { kind: 'paper', dur: 0.36, arc: 0.6, size: 0.3 });
      fx.burst(to, 0x59d6e0, 18, 3); fx.circle(t.feet(), 0x59d6e0, 0.8, 0.4); sfx('magicHit'); break;
    case 'holyBolt':
      sfx('holy', 0.6);
      await fx.projectile(from, to, 0xffe27a, { dur: 0.32, arc: 0.5, size: 0.4, trail: 3 });
      fx.flare(to, 0xfff6c0, 2, 0.3); fx.burst(to, 0xffe27a, 16, 3); break;
    case 'shadowBolt':
      sfx('dark', 0.6);
      await fx.projectile(from, to, 0xa46cf5, { dur: 0.36, arc: 0.3, size: 0.42, trail: 4 });
      fx.burst(to, 0x6a2ad0, 18, 3, 0.3, 0x1a0030);
      fx.particles.emit(6, { pos: to, spread: 0.3, speed: 0.8, color: 0x1a0830, life: [0.4, 0.8], size: [0.3, 0.5], sizeEnd: 1.8, shape: 'smoke', blend: 'alpha', alpha: 0.6 });
      break;
    case 'prism':
      sfx('magicCast', 0.6, 1.5);
      await fx.projectile(from, to, 0xff9af0, { kind: 'shard', dur: 0.24, size: 0.4, trail: 3 });
      fx.burst(to, 0x7ff3ff, 16, 4, 0.22, 0xff58d2); sfx('magicHit', 0.8, 1.2); break;
    case 'fireSpit':
      sfx('fire', 0.6);
      await fx.projectile(from, to, 0xff7a2a, { dur: 0.32, arc: 0.4, size: 0.45, trail: 5 });
      fx.burst(to, 0xff6a20, 22, 4, 0.3, 0xffd040);
      fx.particles.emit(5, { pos: to, spread: 0.3, speed: 0.6, up: 1, color: 0x2a2224, life: [0.5, 0.9], size: [0.25, 0.45], sizeEnd: 2, shape: 'smoke', blend: 'alpha', alpha: 0.5 });
      break;
    case 'beam':
      sfx('magicCast', 0.7, 0.8);
      fx.beam(from, to, c.col, 0.2, 0.45); sfx('beam', 0.5, 1.2); await wait(c, 0.12); fx.burst(to, c.glow, 14, 3); sfx('magicHit'); break;
    case 'bolt':
    default:
      sfx('magicCast', 0.5);
      await fx.projectile(from, to, c.col, { dur: 0.3, arc: 0.3, size: 0.36, trail: 3 });
      fx.burst(to, c.glow, 16, 3); sfx('magicHit');
  }
}

// ====================================================================== ultimates
/** Charge-up (called by the controller during the cut-in). */
export function chargeAura(c: ActCtx): () => void {
  const fx = c.v.fx;
  const a = c.actor;
  const r = Math.max(1.1, a.model.baseRadius * 1.9);
  const ring = fx.circle(a.feet(), c.col, r, 0, true);
  expr(a, 'shout');
  let acc = 0;
  const off = c.v.clock.onFrame((dt) => {
    fx.aura(a.feet().setY(0.2), c.col, a.model.baseRadius * 1.1, 2);
    acc += dt;
    if (acc > 0.12) {
      acc = 0;
      fx.converge(a.chestWorld(), c.glow, 1.6 + a.model.height * 0.4, 4, 0.4);
    }
  });
  fx.ring(a.feet(), c.glow, 0.3, r * 1.6, 0.5);
  fx.light(a.chestWorld().add(V(0, 0.6, 0.8)), c.glow, 7, 1.2);
  sfx('charge');
  return () => { off(); ring.remove(); };
}

const ULTS: Partial<Record<VfxId, (c: ActCtx) => Promise<void>>> = {
  async worldSever(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    const center = v.sideCenter(side);
    void v.overShoulder(a, side, 0.3);
    const dest = V().lerpVectors(a.home, center, 0.45);
    void a.anim.play('run');
    trail(c, 0xff58d2, 0.7);
    await a.moveTo(dest, 0.25, Ease.inCubic);
    void v.wideOn(side, 0.25);
    await strikeAt(a, 'slash');
    sfx('rift', 1, 0.8);
    for (let k = 0; k < 3; k++) fx.slash(center.clone().add(V(0, 1.1 + k * 0.4, 0)), Math.PI / 2, k % 2 ? 0x7ff3ff : 0xff58d2, 4.6 - k * 0.6, -0.2 + 0.2 * k, 0.55);
    fx.beam(center.clone().add(V(-4.5, 1.3, 1.5)), center.clone().add(V(4.5, 1.3, -1.5)), 0xffd6f6, 0.22, 0.55);
    sfx('beam', 0.8);
    boom(c, center.clone().setY(1.2), { flash: '#ffd6f6', flashAmt: 0.85, shake: 0.55, stop: 0.14, radial: 0.3, chroma: 8, sound: false });
    await wait(c, 0.22);
    for (const t of c.targets) {
      fx.particles.emit(24, { pos: t.chestWorld(), spread: 0.4, speed: 6, color: 0xff58d2, color2: 0x7ff3ff, life: [0.4, 0.9], size: [0.03, 0.06], shape: 'streak', stretch: 0.05, gravity: 3, intensity: 2.4 });
      fx.scorch(t.feet(), 0.9, 0xff58d2, 2);
    }
    sfx('ultimateBoom');
    c.land(0);
    await wait(c, 0.5);
    await goHome(c);
  },

  async singularity(c) {
    const { v } = c;
    const fx = v.fx;
    const side = foeSide(c);
    const center = v.sideCenter(side).add(V(0, 2.6, 0));
    void v.overShoulder(c.actor, side, 0.4);
    await strikeAt(c.actor, 'cast');
    sfx('rift', 0.9, 0.6);
    const orb = fx.orb(center, 0x8a2aff, 0.2, { core: 0x050010, opacity: 0.7 });
    void v.wideOn(side, 0.9);
    await v.clock.tween(1.0, (k) => {
      orb.mesh.scale.setScalar(1 + k * 5);
      fx.converge(center, k > 0.5 ? 0x7ff3ff : 0xff58d2, 4.5, 3, 0.55);
      orb.mesh.rotation.y += 0.1;
      if (k > 0.6) v.shake(0.03);
    }, Ease.inQuad);
    v.impulse(center, 0.12, 3);
    await v.clock.tween(0.18, (k) => orb.mesh.scale.setScalar(6 * (1 - k) + 0.3));
    orb.remove();
    fx.nova(center.clone().setY(1.2), 0xff58d2, 3.2, 0x7ff3ff);
    fx.flare(center, 0xffffff, 9, 0.5);
    boom(c, center, { flash: '#e8c8ff', flashAmt: 0.85, shake: 0.6, stop: 0.14, radial: 0.32, chroma: 9 });
    c.land(0);
    await wait(c, 0.6);
  },

  async aegis(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    if (c.hits > 0 && c.targets.length) {
      const center = c.targets.reduce((s, t) => s.add(t.group.position), V()).multiplyScalar(1 / c.targets.length);
      void v.overShoulder(a, c.targets[0].unit.side, 0.3);
      a.faceTowards(center);
      void a.anim.play('run');
      await a.moveTo(V().lerpVectors(a.home, center, 0.55), 0.28);
      void v.wideOn(c.targets[0].unit.side, 0.25);
      trail(c, 0xffd36a, 0.4);
      await strikeAt(a, 'smash');
      fx.nova(center.clone().setY(0.5), 0xffd36a, 2.6, 0xfff6c0);
      fx.slash(center.clone().setY(1.2), Math.PI / 2, 0xffd36a, 3.2, -1.2, 0.45);
      boom(c, center.clone().setY(1), { flash: '#fff3c8', flashAmt: 0.6, shake: 0.5, stop: 0.12 });
      for (let i = 0; i < c.hits; i++) c.land(i);
      await wait(c, 0.3);
      await goHome(c);
    } else {
      await strikeAt(a, 'smash');
      fx.ring(a.feet(), 0xffd36a, 0.5, 6, 0.7);
      fx.pillar(a.feet(), 0xffd36a, 0.9, 5, 0.8);
      sfx('pillar', 0.5);
      v.impulse(a.chestWorld(), 0.1, 2);
      sfx('shield');
    }
    // the shield events in `post` spawn the domes
  },

  async petals(c) { await flurryCore(c, 0xff8ab0, 0xfff0f4, true); },
  async flurry(c) { await flurryCore(c, c.col, c.glow, false); },

  async breath(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    const center = v.sideCenter(side);
    void v.overShoulder(a, side, 0.35);
    a.faceTowards(center);
    await strikeAt(a, a.model.kind === 'humanoid' ? 'smash' : 'bite');
    sfx('fire', 1, 0.7);
    const from = muzzle(a);
    fx.flare(from, 0xffd040, 2.2, 0.4);
    void v.wideOn(side, 0.5);
    await v.clock.tween(0.8, (k) => {
      for (let n = 0; n < 5; n++) {
        const tgt = V(center.x + (Math.random() - 0.5) * 4, 0.6 + Math.random() * 1.4, (Math.random() - 0.5) * 5.5);
        const vel = V().subVectors(tgt, from).multiplyScalar(1.6);
        fx.particles.emit(1, { pos: from, spread: 0.15, vel, color: 0xffd040, color2: 0xff3010, life: [0.45, 0.7], size: [0.3, 0.55], sizeEnd: 3, drag: 0.5, shape: 'smoke', intensity: 1.5 });
      }
      if (Math.random() < 0.4) fx.particles.emit(1, { pos: from, spread: 0.2, vel: V().subVectors(center, from).multiplyScalar(1.2).add(V(0, 1.5, 0)), color: 0x2a2020, life: [0.8, 1.2], size: [0.4, 0.6], sizeEnd: 3.5, shape: 'smoke', blend: 'alpha', alpha: 0.4, drag: 0.6 });
      if (Math.random() < 0.3) fx.light(V().lerpVectors(from, center, 0.5 + Math.random() * 0.4).setY(1), 0xff7a20, 22, 0.25);
      if (k > 0.5) v.shake(0.06);
    });
    for (const t of c.targets) { fx.burst(t.chestWorld(), 0xff6a20, 26, 5, 0.4, 0xffd040); fx.pillar(t.feet(), 0xff5a20, 0.6, 3, 0.6); fx.scorch(t.feet(), 1, 0xff6a20); }
    boom(c, center.clone().setY(1), { flash: '#ffb070', flashAmt: 0.55, shake: 0.5 });
    c.land(0);
    await wait(c, 0.5);
    await a.turnTo(a.homeYaw);
  },

  async dive(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const t = c.focus ?? c.targets[0];
    if (!t) return;
    await strikeAt(a, 'leap');
    const up = a.group.position.clone().add(V(0, 9, 0));
    const from0 = a.group.position.clone();
    sfx('swing', 1, 0.6);
    fx.dust(a.feet(), 1);
    fx.ring(a.feet(), c.glow, 0.3, 2.4, 0.4);
    void v.cameraTo(V(from0.x + (a.unit.side === 'hero' ? 2 : -2), 1.2, from0.z + 5), V(from0.x, 4.5, from0.z), 0.3, Ease.outCubic, { roll: 0.08 });
    await v.clock.tween(0.25, (k) => a.group.position.lerpVectors(from0, up, k), Ease.inQuad);
    void v.wideOn(t.unit.side, 0.3);
    await wait(c, 0.25);
    const above = t.group.position.clone().add(V(0, 9, 0));
    const strikePos = V().copy(t.group.position).add(V(t.unit.side === 'enemy' ? -0.9 : 0.9, 0, 0.2));
    a.group.position.copy(above);
    a.faceTowards(t.group.position);
    fx.lightning(above, t.chestWorld(), 0x9fe8ff, 0.35);
    sfx('thunder');
    void a.anim.play('thrust', { restart: true });
    await v.clock.tween(0.18, (k) => a.group.position.lerpVectors(above, strikePos, k), Ease.inCubic);
    fx.nova(t.feet().setY(0.4), 0x9fe8ff, 2.6, 0xbff4ff);
    fx.pillar(t.feet(), 0x9fe8ff, 0.8, 9, 0.6);
    sfx('pillar', 0.7);
    fx.scorch(t.feet(), 1.3, 0x7fc8ff);
    boom(c, t.chestWorld(), { flash: '#d8f4ff', flashAmt: 0.85, shake: 0.65, stop: 0.15, radial: 0.3, chroma: 8 });
    c.land(0);
    await wait(c, 0.45);
    await goHome(c);
  },

  async roar(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    void v.closeUp(a, 0.3);
    a.faceTowards(v.sideCenter(side));
    await strikeAt(a, a.model.kind === 'humanoid' ? 'smash' : 'bite');
    expr(a, 'shout');
    sfx('heavyHit', 1, 0.5);
    v.impulse(a.chestWorld(), 0.25, 6);
    v.shake(0.4);
    for (let k = 0; k < 4; k++) {
      fx.ring(a.feet(), k % 2 ? c.glow : c.col, 0.6, 9 + k, 0.7);
      fx.shock(a.chestWorld(), c.col, 3 + k * 1.5, 0.35);
      await wait(c, 0.09);
    }
    void v.wideOn(side, 0.3);
    fx.particles.emit(40, { pos: a.chestWorld(), spread: 0.4, radial: 10, color: c.col, color2: 0xffffff, life: [0.4, 0.7], size: [0.03, 0.06], drag: 2, shape: 'streak', stretch: 0.05, intensity: 2.2 });
    fx.dust(a.feet(), 1.6);
    for (const t of c.targets) { fx.burst(t.chestWorld(), c.col, 18, 4); fx.dust(t.feet(), 0.8); }
    boom(c, null, { flashAmt: 0.35, shake: 0.55, stop: 0.08 });
    c.land(0);
    await wait(c, 0.55);
    await a.turnTo(a.homeYaw);
  },

  async arrowRain(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    void v.closeUp(a, 0.3);
    await strikeAt(a, 'shoot');
    sfx('arrow', 1, 0.8);
    const from = muzzle(a);
    fx.flare(from, 0xc8f59a, 1.4, 0.3);
    for (let k = 0; k < 5; k++) void fx.projectile(from, from.clone().add(V(side === 'enemy' ? 1.5 : -1.5, 9, (k - 2) * 0.6)), 0xc8f59a, { kind: 'arrow', dur: 0.3, trail: 1 });
    await wait(c, 0.15);
    void v.wideOn(side, 0.4);
    await wait(c, 0.2);
    for (let i = 0; i < c.hits; i++) {
      const ts = targetsOfGroup(c, i);
      const arrows: Promise<void>[] = [];
      for (const t of ts) {
        for (let n = 0; n < 3; n++) {
          const tp = t.chestWorld().add(V((Math.random() - 0.5) * 0.8, -0.3, (Math.random() - 0.5) * 0.8));
          arrows.push(fx.projectile(tp.clone().add(V(-1.2, 8, 0.5)), tp, 0xc8f59a, { kind: 'arrow', dur: 0.24 + Math.random() * 0.08, trail: 1 }));
        }
      }
      sfx('arrow', 0.8, 1 + i * 0.1);
      await Promise.all(arrows);
      for (const t of ts) { fx.sparks(t.chestWorld(), 0x72c84d, 10); fx.dust(t.feet(), 0.5); }
      v.shake(0.2);
      v.hitStop(0.04);
      c.land(i);
      await wait(c, 0.08);
    }
    v.impulse(v.sideCenter(side).setY(1), 0.1, 3);
    await wait(c, 0.35);
    await a.turnTo(a.homeYaw);
  },

  async lanterns(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    await strikeAt(a, 'spin');
    void v.wideOn(side, 0.4);
    sfx('dark', 0.8, 1.2);
    const orbs = c.targets.map((t) => ({ t, o: fx.orb(t.topWorld().add(V(0, 1.6, 0)), 0x59d6e0, 0.25, { core: 0xe0ffff, opacity: 0.7 }) }));
    await v.clock.tween(0.6, (k) => orbs.forEach(({ o }, i) => {
      o.mesh.scale.setScalar(0.3 + Ease.outBack(k) * 0.9);
      o.mesh.position.y += Math.sin(k * 12 + i) * 0.01;
      if (Math.random() < 0.3) fx.particles.emit(1, { pos: o.mesh.position, spread: 0.3, vel: V(0, -0.6, 0), color: 0x9ff8ff, life: [0.4, 0.7], size: [0.02, 0.04], shape: 'spark', intensity: 2 });
    }));
    await v.clock.tween(0.22, (k) => orbs.forEach(({ t, o }) => o.mesh.position.lerp(t.chestWorld(), k)), Ease.inQuad);
    for (const { t, o } of orbs) {
      o.remove();
      fx.burst(t.chestWorld(), 0x59d6e0, 30, 5, 0.35, 0xffffff);
      fx.pillar(t.feet(), 0x59d6e0, 0.5, 4, 0.5);
    }
    boom(c, v.sideCenter(side).setY(1), { flash: '#c8faff', flashAmt: 0.5, shake: 0.4, stop: 0.08 });
    c.land(0);
    await wait(c, 0.55);
  },

  async spirits(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    void v.overShoulder(a, side, 0.4);
    await strikeAt(a, 'cast');
    sfx('magicCast', 1, 0.7);
    const from = muzzle(a);
    fx.circle(a.feet(), 0xff9ad8, 1.4, 1.2);
    const shots: Promise<void>[] = [];
    for (let n = 0; n < 3; n++) {
      for (const t of c.targets) {
        shots.push(v.clock.wait(n * 0.14).then(() => fx.projectile(from.clone().add(V(0, Math.random(), (Math.random() - 0.5) * 2)), t.chestWorld(), n % 2 ? 0xb9f7ff : 0xff9ad8, { kind: n === 1 ? 'paper' : 'orb', dur: 0.45, arc: 1.4 + Math.random(), size: 0.35, trail: 3 })));
      }
    }
    void v.clock.wait(0.25).then(() => v.wideOn(side, 0.4));
    await Promise.all(shots);
    for (const t of c.targets) fx.burst(t.chestWorld(), 0x9ff8ff, 26, 5, 0.3, 0xff9ad8);
    boom(c, v.sideCenter(side).setY(1), { flash: '#ffe0f4', flashAmt: 0.4, shake: 0.35, stop: 0.08 });
    c.land(0);
    await wait(c, 0.5);
    await a.turnTo(a.homeYaw);
  },

  async sanctuary(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = a.unit.side;
    void v.wideOn(side, 0.4);
    await strikeAt(a, 'cast');
    sfx('holy', 1, 0.8);
    const center = v.sideCenter(side);
    const circ = fx.circle(center, 0xffe27a, 4.2, 0, true);
    for (const u of v.units.values()) {
      if (u.unit.side !== side || u.dead) continue;
      fx.pillar(u.feet(), 0xfff2b0, 0.75, 7, 1.0);
      sfx('pillar', 0.45);
      expr(u, 'happy');
    }
    fx.particles.emit(70, { pos: center.clone().setY(0.3), spread: 4, spreadY: 0.1, vel: V(0, 3, 0), speed: 0.6, color: 0xfff6c0, color2: 0xffd36a, life: [0.6, 1.2], size: [0.03, 0.06], drag: 0.6, shape: 'spark', intensity: 2.2 });
    fx.particles.emit(20, { pos: center.clone().setY(2), spread: 4, spreadY: 0.5, vel: V(0, -0.5, 0), speed: 0.3, color: 0xfff6c0, life: [1, 1.6], size: [0.06, 0.1], shape: 'petal', spin: 3, intensity: 1.6 });
    v.flash('#fff6d0', 0.5, 0.45);
    v.impulse(center.clone().setY(1), 0.08, 2);
    await wait(c, 0.6);
    for (let i = 0; i < c.hits; i++) c.land(i);
    circ.remove();
    await wait(c, 0.2);
    for (const u of v.units.values()) if (u.unit.side === side && !u.dead) expr(u, 'neutral');
  },

  async healWave(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    await strikeAt(a, 'cast');
    sfx('heal');
    fx.circle(a.feet(), 0x9df07a, 1.2, 0.8);
    for (const u of v.units.values()) {
      if (u.unit.side !== a.unit.side || u.dead) continue;
      fx.ring(u.feet(), 0x9df07a, 0.3, 1.8, 0.6);
      fx.particles.emit(18, { pos: u.feet().setY(0.2), spread: 0.6, spreadY: 0.1, vel: V(0, 2.4, 0), color: 0x9df07a, color2: 0xffffff, life: [0.5, 0.9], size: [0.03, 0.06], shape: 'spark', intensity: 2 });
      fx.particles.emit(4, { pos: u.chestWorld(), spread: 0.5, vel: V(0, 0.6, 0), color: 0xc8ffb0, life: [0.8, 1.2], size: [0.06, 0.1], shape: 'petal', spin: 2, intensity: 1.4 });
    }
    await wait(c, 0.4);
    for (let i = 0; i < c.hits; i++) c.land(i);
  },

  async judgment(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const t = c.focus ?? c.targets[0];
    if (!t) return;
    void v.overShoulder(a, t.unit.side, 0.35);
    a.faceTowards(t.group.position);
    await strikeAt(a, (c.ab.anim as ClipName) ?? 'thrust');
    sfx('holy', 1, 0.7);
    fx.circle(t.feet(), 0xffe27a, 1.6, 0.9);
    void v.wideOn(t.unit.side, 0.3);
    await wait(c, 0.25);
    const sky = t.feet().add(V(0, 12, 0));
    const spear = fx.orb(sky, 0xfff2b0, 0.35, { core: 0xffffff, opacity: 0.8 });
    spear.mesh.scale.set(0.6, 6, 0.6);
    await v.clock.tween(0.2, (k) => spear.mesh.position.lerpVectors(sky, t.chestWorld(), k), Ease.inCubic);
    spear.remove();
    fx.pillar(t.feet(), 0xffe27a, 1.1, 12, 0.8);
    sfx('pillar');
    fx.nova(t.chestWorld(), 0xffe27a, 2.4, 0xffffff);
    fx.scorch(t.feet(), 1.2, 0xffd36a);
    boom(c, t.chestWorld(), { flash: '#fff8d8', flashAmt: 0.9, shake: 0.6, stop: 0.15, radial: 0.3, chroma: 7 });
    c.land(0);
    await wait(c, 0.5);
    await a.turnTo(a.homeYaw);
  },

  async eclipse(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    void v.wideOn(side, 0.4);
    const sunPos = v.sideCenter(side).add(V(0, 5.2, -2.5));
    sfx('dark', 1, 0.6);
    const sun = fx.orb(sunPos, 0xffd36a, 1.6, { core: 0x08020f, opacity: 0.85 });
    void v.dim(1, 0.5);
    await v.clock.tween(0.5, (k) => sun.mesh.scale.setScalar(Ease.outBack(k)));
    trail(c, 0xa46cf5, 0.5);
    await strikeAt(a, 'spin');
    for (const t of c.targets) {
      const p = t.chestWorld();
      fx.slash(p, Math.PI / 2 + 0.4, 0xa46cf5, 1.8, -0.8, 0.35);
      fx.slash(p, Math.PI / 2 - 0.4, 0x6a2ad0, 1.8, 0.8, 0.35);
      fx.burst(p, 0x6a2ad0, 22, 5, 0.3, 0xffd36a);
      v.hitStop(0.04);
      await wait(c, 0.05);
    }
    boom(c, sunPos, { flash: '#2a0a4a', flashAmt: 0.6, shake: 0.5, stop: 0.1, chroma: 7 });
    c.land(0);
    void v.dim(0.35, 0.4);
    await v.clock.tween(0.35, (k) => sun.mesh.scale.setScalar(1 - k));
    sun.remove();
    await wait(c, 0.2);
    await a.turnTo(a.homeYaw);
  },

  async darkMoon(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    void v.overShoulder(a, side, 0.4);
    await strikeAt(a, 'cast');
    sfx('dark', 1, 0.5);
    const center = v.sideCenter(side);
    const top = center.clone().add(V(0, 9, -1));
    const moon = fx.orb(top, 0xa46cf5, 1.8, { core: 0x1a0830, opacity: 0.75 });
    void v.wideOn(side, 0.45);
    await v.clock.tween(0.55, (k) => {
      moon.mesh.position.lerpVectors(top, center.clone().add(V(0, 1.2, 0)), k);
      moon.mesh.rotation.y += 0.05;
      fx.particles.emit(3, { pos: moon.mesh.position, spread: 1.8, color: 0xa46cf5, color2: 0x30104a, life: [0.3, 0.6], size: [0.2, 0.4], shape: 'glow', intensity: 1.2 });
    }, Ease.inQuad);
    moon.remove();
    fx.nova(center.clone().setY(1), 0xa46cf5, 3.4, 0xdcc4ff);
    for (const t of c.targets) fx.scorch(t.feet(), 1, 0xa46cf5);
    boom(c, center.clone().setY(1), { flash: '#3a1060', flashAmt: 0.7, shake: 0.65, stop: 0.14, radial: 0.3, chroma: 8 });
    c.land(0);
    await wait(c, 0.55);
    await a.turnTo(a.homeYaw);
  },

  async meteor(c) {
    const { v, actor: a } = c;
    const t = c.focus ?? c.targets[0];
    if (!t) return;
    void v.overShoulder(a, t.unit.side, 0.35);
    await strikeAt(a, 'cast');
    sfx('fire', 1, 0.6);
    void v.wideOn(t.unit.side, 0.4);
    await v.fx.meteor(t.chestWorld().add(V(-3, 10, -2)), t.chestWorld(), 0xff6a20, 0.9, 0.55);
    boom(c, t.chestWorld(), { flash: '#ffb070', flashAmt: 0.6, shake: 0.6, stop: 0.14 });
    c.land(0);
    await wait(c, 0.45);
  },

  async quake(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    void v.wideOn(side, 0.35);
    trail(c, c.glow, 0.4);
    await strikeAt(a, 'smash');
    sfx('heavyHit', 1, 0.5);
    fx.ring(a.feet(), c.col, 0.5, 6, 0.6);
    fx.dust(a.feet(), 1.4);
    for (const t of c.targets) {
      fx.debris(t.feet(), 0x6a5a48, 14, 7);
      fx.dust(t.feet(), 1.2);
      fx.ring(t.feet(), c.col, 0.3, 2.5, 0.5);
      fx.scorch(t.feet(), 0.9, c.col, 2);
    }
    boom(c, v.sideCenter(side).setY(0.5), { flashAmt: 0.25, shake: 0.75, stop: 0.12 });
    c.land(0);
    await wait(c, 0.55);
  },

  async nova(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    void v.wideOn(side, 0.35);
    await strikeAt(a, 'cast');
    sfx('dark', 0.9, 0.9);
    const center = v.sideCenter(side).setY(1);
    fx.converge(center, c.glow, 3, 20, 0.3);
    await wait(c, 0.2);
    fx.nova(center, c.col, 3, c.glow);
    for (let k = 0; k < 3; k++) { fx.ring(center.clone().setY(0), k % 2 ? c.glow : c.col, 0.5, 7, 0.6); await wait(c, 0.08); }
    for (const t of c.targets) fx.burst(t.chestWorld(), c.col, 20, 4, 0.3, c.glow);
    boom(c, center, { flashAmt: 0.45, shake: 0.45 });
    c.land(0);
    await wait(c, 0.5);
  },

  async drain(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    void v.wideOn(side, 0.4);
    await strikeAt(a, 'cast');
    sfx('dark', 0.8, 1.4);
    const me = a.chestWorld();
    for (const t of c.targets) fx.beam(me, t.chestWorld(), c.col, 0.1, 0.7);
    sfx('beam', 0.7, 0.8);
    await v.clock.tween(0.6, () => {
      for (const t of c.targets) {
        const p = t.chestWorld();
        fx.particles.emit(1, { pos: p, spread: 0.2, vel: V().subVectors(me, p).multiplyScalar(1.6), color: c.glow, color2: c.col, life: [0.55, 0.65], size: [0.03, 0.05], drag: 0, shape: 'streak', stretch: 0.04, intensity: 2.2 });
      }
    });
    for (const t of c.targets) fx.burst(t.chestWorld(), c.col, 14, 3);
    v.shake(0.3);
    v.hitStop(0.06);
    sfx('magicHit', 1, 0.7);
    c.land(0);
    fx.flare(me, c.glow, 3, 0.4);
    fx.pillar(a.feet(), c.glow, 0.6, 4, 0.6);
    await wait(c, 0.45);
  },

  async tide(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    const side = foeSide(c);
    void v.wideOn(side, 0.4);
    await strikeAt(a, c.ab.anim === 'spin' ? 'spin' : 'cast');
    sfx('ice', 1, 0.6);
    const sgn = side === 'enemy' ? 1 : -1;
    for (let i = 0; i < c.hits; i++) {
      const ts = targetsOfGroup(c, i);
      await v.clock.tween(0.32, (k) => {
        const x = v.sideCenter(side).x - sgn * 3 + sgn * 6 * k;
        for (let n = 0; n < 5; n++) fx.particles.emit(1, { pos: V(x, Math.random() * 1.8, (Math.random() - 0.5) * 6), vel: V(sgn * 4, 1.5, 0), color: 0x59d6e0, color2: 0x1a4a8a, life: [0.4, 0.7], size: [0.3, 0.55], sizeEnd: 1.8, drag: 1, shape: 'smoke', intensity: 1.2 });
        for (let n = 0; n < 2; n++) fx.particles.emit(1, { pos: V(x, Math.random() * 1.2, (Math.random() - 0.5) * 6), vel: V(sgn * 5, 3, 0), color: 0xe0ffff, life: [0.4, 0.7], size: [0.08, 0.14], gravity: 9, shape: 'shard', spin: 6, intensity: 1.8 });
      });
      for (const t of ts) fx.burst(t.chestWorld(), 0x9ff8ff, 18, 4, 0.3, 0x2a6aaa);
      v.shake(0.3);
      v.hitStop(0.05);
      c.land(i);
    }
    v.impulse(v.sideCenter(side).setY(1), 0.12, 3);
    sfx('ultimateBoom', 0.8);
    sfx('shatter', 0.8);
    await wait(c, 0.45);
  },

  async sunburst(c) {
    const { v, actor: a } = c;
    const fx = v.fx;
    await strikeAt(a, 'cast');
    const center = v.sideCenter(foeSide(c)).setY(1.2);
    fx.converge(center, 0xffe27a, 3, 18, 0.25);
    await wait(c, 0.15);
    fx.flare(center, 0xffe27a, 10, 0.6);
    fx.nova(center, 0xffe27a, 3, 0xffffff);
    boom(c, center, { flash: '#fff3c8', flashAmt: 0.5, shake: 0.5 });
    for (let i = 0; i < c.hits; i++) c.land(i);
    await wait(c, 0.5);
  },
};

async function flurryCore(c: ActCtx, col: number, col2: number, petals: boolean): Promise<void> {
  const { v, actor: a } = c;
  const fx = v.fx;
  const side = foeSide(c);
  void v.wideOn(side, 0.35);
  const home = a.group.position.clone();
  expr(a, 'shout');
  if (petals) {
    fx.particles.emit(40, { pos: a.chestWorld(), spread: 0.6, speed: 4, color: 0xff8ab0, color2: 0xffffff, life: [0.6, 1.2], size: [0.07, 0.12], shape: 'petal', spin: 6, gravity: 0.6, intensity: 1.3 });
  }
  trail(c, col, 0.2 + c.hits * 0.3);
  for (let i = 0; i < c.hits; i++) {
    const t = targetsOfGroup(c, i)[0] ?? c.focus;
    if (!t) { c.land(i); continue; }
    const dir = V().subVectors(home, t.home).setY(0).normalize();
    const dest = t.group.position.clone().setY(0).addScaledVector(dir.applyAxisAngle(V(0, 1, 0), (i % 2 ? 0.6 : -0.6)), t.model.baseRadius + 0.7);
    const from = a.group.position.clone();
    await v.clock.tween(0.1, (k) => a.group.position.lerpVectors(from, dest, k), Ease.outQuad);
    a.faceTowards(t.group.position);
    // afterimage streak along the dash
    fx.particles.emit(10, { pos: V().lerpVectors(from, dest, 0.5).setY(1), spread: 0.6, vel: V().subVectors(dest, from).normalize().multiplyScalar(4), color: col, color2: col2, life: [0.15, 0.3], size: [0.02, 0.04], shape: 'streak', stretch: 0.06, intensity: 2.2 });
    void a.anim.play(i % 2 ? 'slash' : 'thrust', { restart: true, fade: 0.05 });
    await wait(c, 0.08);
    const p = t.chestWorld();
    fx.slash(p, yawTo(a.group.position, t.group.position) + Math.PI / 2, col, 1.5, (i % 3 - 1) * 0.9 + 0.3, 0.25);
    if (petals) fx.particles.emit(12, { pos: p, spread: 0.3, speed: 3.5, color: 0xff8ab0, color2: 0xfff0f4, life: [0.6, 1.1], size: [0.06, 0.1], gravity: 1, shape: 'petal', spin: 8, intensity: 1.3 });
    sfx('slash', 0.7, 1 + i * 0.06);
    v.shake(0.12);
    v.hitStop(0.035);
    c.land(i);
    await wait(c, 0.07);
  }
  fx.flare(a.chestWorld(), col, 2.5, 0.3);
  boom(c, a.chestWorld(), { flash: petals ? '#ffe0ea' : '#ffffff', flashAmt: 0.4, shake: 0.3, stop: 0.06, sound: false });
  sfx('ultimateBoom', 0.7);
  await wait(c, 0.3);
  await goHome(c);
}

/** Entry point: stage an action; guarantees every hit group lands. */
export async function performAction(c: ActCtx): Promise<void> {
  const landed = new Set<number>();
  const inner = c.land;
  c.land = (i: number) => {
    if (landed.has(i) || i >= c.hits) return;
    landed.add(i);
    inner(i);
  };
  try {
    if (c.ult) {
      const fn = ULTS[c.ab.vfx];
      if (fn) await fn(c);
      else await normalAttack(c);
    } else {
      await normalAttack(c);
    }
  } catch (e) {
    console.error('choreo', e);
  }
  for (let i = 0; i < c.hits; i++) c.land(i);
  // make sure the actor is home
  const a = c.actor;
  if (!a.dead && a.group.position.distanceTo(a.home) > 0.05) await goHome(c);
}
