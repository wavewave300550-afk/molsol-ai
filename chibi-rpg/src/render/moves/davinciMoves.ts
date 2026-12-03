import * as THREE from 'three';
import { ease } from '../../core/tween';
import { buildGuardian } from './clockworkGuardian';
import { centerOf, dirBetween, tweenRig, type SignatureMoves } from './types';

/**
 * Da Vinci: brass-and-clockwork choreography.
 * Normal  — gears spin up, dash, piston thrust of the mechanical arm (brass gear sparks).
 * Ultimate — raises the arm, a blueprint circle appears, a clockwork guardian
 *            rises and slams the ground; shockwaves hit every enemy.
 * The shield bubble and taunt beams come from the shared shield / taunt events.
 */

const BRASS = 0xffd27a;
const SPARK = 0xffe9a8;

export const DA_VINCI_MOVES: SignatureMoves = {
  async normal(st, uid, target, onImpact) {
    const v = st.view(uid);
    const t = st.view(target);
    const model = v.model;
    const root = model.root;
    const dir = dirBetween(st, uid, target);
    const start = v.home.clone();
    const stop = t.home.clone().addScaledVector(dir, -(t.model.radius + model.radius + 0.22));
    root.rotation.y = Math.atan2(dir.x, dir.z);

    // wind-up: gears spin up, arm cocks back
    st.sfx('gear');
    await Promise.all([
      tweenRig(st, model, { windup: 1, gearSpeed: 9 }, 0.22, ease.out),
      st.tweens.run(0.22, (k) => (model.action.rotation.x = -0.1 * k), ease.out),
    ]);
    // dash
    st.sfx('swing');
    await st.tweens.run(
      0.24,
      (k) => {
        root.position.lerpVectors(start, stop, k);
        root.position.y = Math.sin(k * Math.PI) * 0.28;
        model.action.rotation.x = -0.1 + k * 0.28;
      },
      ease.inOut,
    );
    // piston thrust
    await tweenRig(st, model, { windup: 0, thrust: 1 }, 0.08, ease.out);
    const at = st.anchor(target, 0.5).addScaledVector(dir, -0.25);
    st.sfx('clank');
    st.fx.gears(at, 5);
    st.fx.burst(at, 0xe8a63a, 8, { speed: 3, size: 0.22, up: 0.5, solid: true });
    st.fx.burst(at, SPARK, 6, { speed: 3.4, size: 0.2, up: 0.5 });
    void st.fx.glow(at, SPARK, 0.9, 0.35);
    st.fx.ring(t.home, BRASS, 0.7);
    st.shake(0.08);
    onImpact();
    await st.tweens.wait(0.14);
    await tweenRig(st, model, { thrust: 0, gearSpeed: 1 }, 0.16, ease.inOut);
    // hop back home
    await st.tweens.run(
      0.26,
      (k) => {
        root.position.lerpVectors(stop, start, k);
        root.position.y = Math.sin(k * Math.PI) * 0.3;
        model.action.rotation.x = 0.18 * (1 - k);
      },
      ease.inOut,
    );
    root.position.copy(start);
    root.rotation.y = v.facing;
    model.action.rotation.x = 0;
    // brace behind the fresh shield
    await tweenRig(st, model, { guard: 1 }, 0.14, ease.out);
    await tweenRig(st, model, { guard: 0 }, 0.2, ease.inOut);
  },

  async ultCharge(st, uid) {
    const v = st.view(uid);
    const model = v.model;
    st.sfx('gear');
    st.fx.circle(v.home, BRASS, 1.15, 1.4);
    void st.cameraFocus(v.home.clone().setY(0.7), 0.4, 0.84, 0.45);
    await Promise.all([
      tweenRig(st, model, { raise: 1, gearSpeed: 12, compass: 1 }, 0.45, ease.out),
      st.tweens.run(0.45, (k) => (model.root.position.y = Math.sin(k * Math.PI) * 0.22), ease.inOut),
    ]);
    model.root.position.y = 0;
    const hand = st.anchor(uid, 1.15);
    void st.fx.glow(hand, SPARK, 1.1, 0.6);
    st.fx.rise(st.anchor(uid, 0.2), BRASS, 8);
    st.sfx('gear');
    await st.tweens.wait(0.45);
  },

  async ultRelease(st, uid, targets, onImpact) {
    const v = st.view(uid);
    const model = v.model;
    const dir = targets.length ? centerOf(st, targets).sub(v.home).setY(0).normalize() : new THREE.Vector3(v.side === 'player' ? 1 : -1, 0, 0);
    const guardian = buildGuardian(st.outlines);
    const spot = v.home.clone().addScaledVector(dir, 0.95);
    guardian.root.position.copy(spot);
    guardian.root.rotation.y = Math.atan2(dir.x, dir.z);
    guardian.root.scale.setScalar(0.001);
    const scale = 1.1 * (model.height / 1.25);
    st.fx.attach(guardian.root);
    const stopTick = st.fx.addTicker((dt) => guardian.update(dt));

    // rise out of the ground
    st.sfx('construct');
    st.fx.ring(spot, BRASS, 1.3);
    st.fx.burst(spot.clone().setY(0.2), 0xc9b49a, 10, { speed: 2, up: 0.6, size: 0.35, solid: true });
    st.shake(0.1);
    await st.tweens.run(
      0.5,
      (k) => {
        guardian.root.scale.set(scale * (0.6 + 0.4 * k), scale * k, scale * (0.6 + 0.4 * k));
        guardian.root.position.y = -0.3 * (1 - k);
      },
      ease.back,
    );
    void st.cameraFocus(v.home.clone().lerp(centerOf(st, targets.length ? targets : [uid]), 0.45).setY(0.7), 0.35, 0.88, 0.6);
    // fist up, slam
    await tweenRig(st, model, { raise: 0.6 }, 0.1);
    await st.tweens.run(0.28, (k) => (guardian.raise = k), ease.out);
    st.sfx('swing');
    await st.tweens.run(0.12, (k) => (guardian.raise = 1 - k), ease.in);
    st.sfx('explosion');
    st.sfx('clank');
    st.shake(0.3);
    const slam = spot.clone().addScaledVector(dir, 0.35);
    st.fx.ring(slam, BRASS, 2.4);
    st.fx.gears(slam.clone().setY(0.2), 6);
    void st.fx.glow(slam.clone().setY(0.25), SPARK, 1.6, 0.45);
    // shockwave travels to every enemy
    let maxDelay = 0;
    for (const t of targets) {
      const delay = Math.min(0.3, st.view(t).home.distanceTo(slam) * 0.06);
      maxDelay = Math.max(maxDelay, delay);
      void st.tweens.wait(delay).then(() => {
        const p = st.anchor(t, 0.45);
        st.fx.ring(st.view(t).home, BRASS, 1.1);
        st.fx.gears(p, 3);
        st.fx.burst(p, 0xe8a63a, 6, { speed: 2.6, size: 0.24, solid: true });
        void st.fx.glow(p, SPARK, 1, 0.4);
      });
    }
    await st.tweens.wait(maxDelay + 0.02);
    onImpact();
    await tweenRig(st, model, { raise: 0, guard: 1, gearSpeed: 4 }, 0.25, ease.out);
    await st.tweens.wait(0.35);
    // the construct folds back into the ground
    await st.tweens.run(
      0.4,
      (k) => {
        guardian.opacity = 1 - k;
        guardian.root.position.y = -0.5 * k;
      },
      ease.in,
    );
    stopTick();
    st.fx.release(guardian.root);
    await tweenRig(st, model, { guard: 0, gearSpeed: 1, compass: 0 }, 0.2);
  },

  hit(st, uid, strong) {
    const model = st.view(uid).model;
    void st.tweens.run(0.36, (k) => {
      if (model.rig) model.rig.guard = Math.max(model.rig.guard, Math.sin(k * Math.PI));
    });
    if (strong) st.fx.gears(st.anchor(uid, 0.45), 2);
  },

  async defeat(st, uid) {
    const v = st.view(uid);
    const model = v.model;
    st.sfx('clank');
    st.fx.gears(st.anchor(uid, 0.5), 4);
    st.fx.burst(st.anchor(uid, 0.7), 0xffffff, 8, { speed: 1.2, up: 2, gravity: -1, size: 0.4, life: 0.9 });
    await Promise.all([
      tweenRig(st, model, { slump: 1, gearSpeed: 0, thrust: 0, raise: 0, guard: 0 }, 0.55, ease.out),
      st.tweens.run(0.55, (k) => {
        model.action.position.y = -0.08 * k;
        model.action.rotation.x = 0.25 * k;
      }, ease.out),
    ]);
    await st.tweens.wait(0.2);
  },

  async victory(st, uid) {
    const model = st.view(uid).model;
    st.sfx('gear');
    st.fx.rise(st.anchor(uid, 0.3), BRASS, 8);
    await Promise.all([
      tweenRig(st, model, { cheer: 1, gearSpeed: 10, compass: 1 }, 0.3, ease.out),
      st.tweens.run(0.5, (k) => (model.root.position.y = Math.sin(k * Math.PI) * 0.4), ease.linear),
    ]);
    model.root.position.y = 0;
    await st.tweens.wait(0.6);
    await tweenRig(st, model, { cheer: 0.6, gearSpeed: 3 }, 0.3);
  },
};
