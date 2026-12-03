import * as THREE from 'three';
import { ease } from '../../core/tween';
import { centerOf, dirBetween, tweenRig, type MoveStage, type SignatureMoves } from './types';

/**
 * Draco: fire-and-wings choreography.
 * Normal  — the flame flares in his hand, he lunges and swipes; three blazing
 *           claw marks fly at the target and burst into fire.
 * Ultimate — wings spread, he rises with a roar, a serpentine dragon of fire
 *            bursts from above him, arcs over the field and dives onto the
 *            enemy line, exploding on every enemy.
 */

const FIRE = 0xff7a2a;
const FIRE_HOT = 0xffd36b;
const HOVER = 1.0;

/** Head-to-tail colours of the fire dragon. */
const DRAGON_COLS = [0xfff2c0, 0xffd36b, 0xffb347, 0xff8a3a, 0xff6a2a, 0xff4a2a, 0xe8352a];

function dragonColor(k: number): THREE.Color {
  const f = k * (DRAGON_COLS.length - 1);
  const i = Math.min(DRAGON_COLS.length - 2, Math.floor(f));
  return new THREE.Color(DRAGON_COLS[i]).lerp(new THREE.Color(DRAGON_COLS[i + 1]), f - i);
}

/** Sprite-built fire dragon: layered flame segments (solid so they read on the pastel field), a head with horns and eyes. */
function buildFireDragon(st: MoveStage, segments: number) {
  const group = new THREE.Group();
  const glow = st.fx.glowTexture;
  const parts: Array<{ sp: THREE.Sprite; core: THREE.Sprite; size: number }> = [];
  for (let i = 0; i < segments; i++) {
    const k = i / (segments - 1);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: dragonColor(0.35 + k * 0.65), transparent: true, depthWrite: false }));
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: dragonColor(k * 0.5), transparent: true, depthWrite: false }));
    const size = THREE.MathUtils.lerp(1.15, 0.28, Math.pow(k, 0.75));
    sp.renderOrder = 5;
    core.renderOrder = 6;
    sp.visible = core.visible = false;
    group.add(sp, core);
    parts.push({ sp, core, size });
  }
  // head details (follow the first segment)
  const head = new THREE.Group();
  const hornMat = new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, depthWrite: false });
  for (const s of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.55, 6), hornMat);
    horn.position.set(s * 0.22, 0.3, -0.18);
    horn.rotation.set(-0.9, 0, s * -0.35);
    head.add(horn);
    const eye = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffffff, transparent: true, depthWrite: false }));
    eye.scale.setScalar(0.24);
    eye.position.set(s * 0.17, 0.14, 0.28);
    eye.renderOrder = 7;
    head.add(eye);
  }
  const jaw = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.65, 8), new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.9, depthWrite: false }));
  jaw.rotation.x = Math.PI / 2;
  jaw.position.z = 0.38;
  head.add(jaw);
  head.visible = false;
  group.add(head);
  return { group, parts, head };
}

export const DRACO_MOVES: SignatureMoves = {
  async normal(st, uid, target, onImpact) {
    const v = st.view(uid);
    const model = v.model;
    const root = model.root;
    const dir = dirBetween(st, uid, target);
    const start = v.home.clone();
    const lunge = start.clone().addScaledVector(dir, 0.45);
    root.rotation.y = Math.atan2(dir.x, dir.z) - (v.side === 'player' ? 0.35 : -0.35);

    // flame flares up, claw draws back
    st.sfx('fire');
    st.fx.embers(st.anchor(uid, 0.4), 4);
    await tweenRig(st, model, { flame: 1, claw: -0.35, whip: 0.6 }, 0.2, ease.out);
    // lunge + swipe
    await st.tweens.run(
      0.14,
      (k) => {
        root.position.lerpVectors(start, lunge, k);
        root.position.y = Math.sin(k * Math.PI) * 0.15;
      },
      ease.out,
    );
    st.sfx('swing');
    await tweenRig(st, model, { claw: 1 }, 0.1, ease.out);

    // three blazing claw marks fly to the target
    const from = st.anchor(uid, 0.5).addScaledVector(dir, 0.3);
    const to = st.anchor(target, 0.5);
    const marks: Promise<void>[] = [];
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: st.fx.slashTexture, color: i === 1 ? 0xff9a2a : 0xff4a1e, transparent: true, depthWrite: false }));
      sp.renderOrder = 5;
      const off = (i - 1) * 0.16;
      sp.material.rotation = v.side === 'player' ? -0.5 : 0.5 + Math.PI;
      marks.push(
        st.fx.spawn(
          sp,
          0.22,
          (k) => {
            sp.position.copy(from).lerp(to, k);
            sp.position.y += off + Math.sin(k * Math.PI) * 0.15;
            sp.scale.set(0.7 + k * 0.4, 0.55 + k * 0.3, 1);
            sp.material.opacity = k < 0.85 ? 1 : 1 - (k - 0.85) / 0.15;
            if (Math.random() < 0.3) st.fx.embers(sp.position, 1);
          },
          ease.in,
        ),
      );
    }
    await Promise.all(marks);
    st.sfx('fire');
    st.fx.fireBurst(to, 0.8);
    for (let i = 0; i < 3; i++) st.fx.slash(to.clone().add(new THREE.Vector3(0, (i - 1) * 0.16, 0.1)), i === 1 ? FIRE_HOT : FIRE, v.side !== 'player');
    void st.fx.glow(to, 0xff5a24, 1.1, 0.4, 1.2, true);
    st.shake(0.06);
    onImpact();
    // settle back
    await Promise.all([
      tweenRig(st, model, { claw: 0, flame: 0, whip: 0 }, 0.3, ease.inOut),
      st.tweens.run(0.3, (k) => root.position.lerpVectors(lunge, start, k), ease.inOut),
    ]);
    root.position.copy(start);
    root.rotation.y = v.facing;
  },

  async ultCharge(st, uid) {
    const v = st.view(uid);
    const model = v.model;
    st.sfx('wing');
    st.fx.circle(v.home, FIRE, 1.1, 1.4);
    void st.cameraFocus(v.home.clone().setY(1.15), 0.42, 0.86, 0.5);
    void tweenRig(st, model, { spread: 1, flap: 1, cast: 0.6 }, 0.3, ease.out);
    await st.tweens.run(
      0.55,
      (k) => {
        model.action.position.y = HOVER * k;
        if (Math.random() < 0.35) st.fx.embers(v.home.clone().setY(0.2 + HOVER * k), 1);
      },
      ease.out,
    );
    st.sfx('roar');
    const chest = v.home.clone().setY(HOVER + model.height * 0.55);
    void st.fx.glow(chest, 0xff6a2a, 1.6, 0.6, 1.4, true);
    void st.fx.glow(chest, FIRE_HOT, 1.6, 0.5);
    st.fx.burst(chest, 0xff8a2a, 10, { speed: 2.4, up: 0.4, gravity: -1, size: 0.3, solid: true });
    st.shake(0.08);
    await Promise.all([
      tweenRig(st, model, { roar: 1, flame: 1, cast: 1, whip: 1 }, 0.18, ease.out),
      st.tweens.wait(0.42),
    ]);
  },

  async ultRelease(st, uid, targets, onImpact) {
    const v = st.view(uid);
    const model = v.model;
    const center = targets.length ? centerOf(st, targets) : v.home.clone().add(new THREE.Vector3(v.side === 'player' ? 2 : -2, 0, 0));
    const dir = center.clone().sub(v.home).setY(0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const top = v.home.clone().setY(HOVER + model.height);

    // the dragon of fire bursts out above him and arcs over the field
    const curve = new THREE.CatmullRomCurve3([
      top,
      top.clone().addScaledVector(dir, 0.6).add(new THREE.Vector3(0, 0.9, 0)).addScaledVector(side, 1.0),
      v.home.clone().lerp(center, 0.5).add(new THREE.Vector3(0, 2.2, 0)).addScaledVector(side, -0.4),
      center.clone().addScaledVector(dir, -0.5).add(new THREE.Vector3(0, 1.5, 0)).addScaledVector(side, 0.6),
      center.clone().setY(0.35),
    ]);
    const segments = 20;
    const dragon = buildFireDragon(st, segments);
    st.fx.attach(dragon.group);
    st.sfx('fire');
    st.sfx('roar');
    void tweenRig(st, model, { roar: 0, cast: 0.4, claw: 1 }, 0.25, ease.out);
    void st.cameraFocus(v.home.clone().lerp(center, 0.6).setY(0.9), 0.35, 0.9, 0.9);
    const lag = 0.035;
    const look = new THREE.Vector3();
    await st.tweens.run(
      1.05,
      (k) => {
        const head = Math.min(1, k * (1 + lag * segments * 0.5));
        dragon.parts.forEach(({ sp, core, size }, i) => {
          const u = head - i * lag;
          if (u <= 0) {
            sp.visible = core.visible = false;
            return;
          }
          sp.visible = core.visible = true;
          curve.getPointAt(Math.min(1, u), sp.position);
          sp.position.y += Math.sin(u * 14 + i * 0.6) * 0.06;
          core.position.copy(sp.position);
          const f = 1 + Math.sin(k * 40 + i * 1.7) * 0.08;
          sp.scale.setScalar(size * f * Math.min(1, u * 8));
          core.scale.setScalar(size * 0.55 * f * Math.min(1, u * 8));
        });
        dragon.head.visible = true;
        curve.getPointAt(Math.min(1, head), dragon.head.position);
        curve.getPointAt(Math.min(1, head + 0.02), look);
        if (look.distanceToSquared(dragon.head.position) > 1e-6) dragon.head.lookAt(look);
        if (Math.random() < 0.5) st.fx.embers(dragon.parts[Math.floor(Math.random() * segments)].sp.position, 1);
      },
      ease.in,
    );

    // explosion on every enemy
    st.sfx('explosion');
    st.shake(0.38);
    void st.fx.glow(center.clone().setY(0.6), 0xff7a2a, 3.2, 0.6, 1.2, true);
    void st.fx.glow(center.clone().setY(0.6), FIRE_HOT, 3.6, 0.5, 1.2);
    st.fx.ring(center, FIRE, 3);
    for (const t of targets) {
      st.fx.fireBurst(st.anchor(t, 0.4), 1.3);
      st.fx.pillar(st.view(t).home, FIRE, 2.8, 0.7, 0.5);
    }
    onImpact();
    // the dragon dissolves into embers
    await st.tweens.run(0.35, (k) => {
      dragon.parts.forEach(({ sp, core, size }) => {
        sp.scale.setScalar(size * (1 + k * 1.2));
        core.scale.setScalar(size * 0.55 * (1 + k));
        sp.material.opacity = core.material.opacity = 1 - k;
      });
      dragon.head.scale.setScalar(1 - k);
    });
    st.fx.release(dragon.group);

    // glide back down
    st.sfx('wing');
    await Promise.all([
      tweenRig(st, model, { spread: 0, flap: 0, cast: 0, claw: 0, flame: 0, whip: 0 }, 0.45, ease.inOut),
      st.tweens.run(0.45, (k) => (model.action.position.y = HOVER * (1 - k)), ease.inOut),
    ]);
    model.action.position.y = 0;
  },

  hit(st, uid) {
    const model = st.view(uid).model;
    void st.tweens.run(0.5, (k) => {
      if (!model.rig) return;
      const a = Math.sin(k * Math.PI);
      model.rig.whip = Math.max(model.rig.whip, a);
      model.rig.spread = Math.max(model.rig.spread, a * 0.35);
    });
    st.fx.embers(st.anchor(uid, 0.5), 3);
  },

  async defeat(st, uid) {
    const model = st.view(uid).model;
    st.fx.burst(st.anchor(uid, 0.45), 0x8d8296, 7, { speed: 0.8, up: 2.4, gravity: -1, size: 0.36, life: 0.9 });
    await Promise.all([
      tweenRig(st, model, { slump: 1, flap: 0, spread: 0, flame: 0, cast: 0, claw: 0, whip: 0 }, 0.6, ease.out),
      st.tweens.run(0.6, (k) => {
        model.action.position.y = -0.06 * k;
        model.action.rotation.x = 0.22 * k;
      }, ease.out),
    ]);
    await st.tweens.wait(0.2);
  },

  async victory(st, uid) {
    const v = st.view(uid);
    const model = v.model;
    st.sfx('wing');
    void tweenRig(st, model, { spread: 1, flap: 0.8, flame: 1, cast: 0.5 }, 0.3, ease.out);
    await st.tweens.run(0.8, (k) => {
      model.action.position.y = Math.sin(k * Math.PI) * 0.55;
      if (Math.random() < 0.3) st.fx.embers(st.anchor(uid, 0.5), 1);
    }, ease.linear);
    model.action.position.y = 0;
    st.sfx('roar');
    st.fx.burst(st.anchor(uid, 0.6), 0xff8a2a, 8, { speed: 1.8, up: 1.4, gravity: -1.5, size: 0.26, solid: true });
    await tweenRig(st, model, { roar: 1 }, 0.2);
    await st.tweens.wait(0.4);
    await tweenRig(st, model, { roar: 0, spread: 0.4, flap: 0.3, cast: 0 }, 0.35);
  },
};
