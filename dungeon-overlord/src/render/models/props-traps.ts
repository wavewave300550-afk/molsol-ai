// Trap and door models. Traps sit on a tile centre, doors fill a 1-tile corridor.
import * as THREE from 'three';
import type { TrapType } from '../../game/types';
import { cachedGeo, glowMat, horn, lathe, mesh, pivot, rbox, rng, stdMat, torus } from './common';
import {
  C, M, Prop, bipyramidGeo, crystalGeo, emiMat, flame, gearGeo, glowSprite, glowSpriteMat, motes, rockGeo, runeDecal, runeTex, skull, tall,
} from './props-common';
import type { DoorModel, TrapModel } from './types';

type GlowRec = { m: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.SpriteMaterial; base: number };

interface TrapCtx {
  p: Prop;
  g: THREE.Group;
  lvl: number;
  glow: GlowRec[];
  /** progress of the current activation, 0..1, or -1 when idle */
  anim: (dt: number, t: number, trig: number, disabled: boolean) => void;
  dur: number;
  markerY: number;
  onDisable?: (on: boolean) => void;
}

function localEmi(p: Prop, glow: GlowRec[], color: number, intensity: number, opts: { transparent?: boolean; opacity?: number } = {}): THREE.MeshStandardMaterial {
  const m = p.local(emiMat(color, intensity, opts));
  glow.push({ m, base: intensity });
  return m;
}
function localGlow(p: Prop, glow: GlowRec[], color: number, opacity: number): THREE.MeshBasicMaterial {
  const m = p.local(glowMat(color, opacity, true));
  glow.push({ m, base: opacity });
  return m;
}
function localDecal(p: Prop, glow: GlowRec[], parent: THREE.Object3D, kind: Parameters<typeof runeTex>[0], color: number, size: number, y: number, opacity: number): THREE.Mesh {
  const d = runeDecal(parent, kind, color, size, y, opacity);
  const m = p.local(d.material as THREE.MeshBasicMaterial);
  d.material = m;
  glow.push({ m, base: opacity });
  p.dyn(d);
  return d;
}
function localSprite(p: Prop, glow: GlowRec[], parent: THREE.Object3D, color: number, size: number, opacity: number, pos: [number, number, number]): THREE.Sprite {
  const s = glowSprite(parent, color, size, opacity, pos);
  const m = p.local(glowSpriteMat(color, opacity));
  s.material = m;
  glow.push({ m, base: opacity });
  return s;
}

/** level dressing shared by floor traps: bronze frame (2+), corner gems (3+), glow ring (5) */
function levelTrim(p: Prop, g: THREE.Group, lvl: number, color: number, glow: GlowRec[], round: boolean): void {
  if (lvl >= 2) {
    if (round) mesh(torus(0.43, 0.022, 3, 20), M.bronze(), g, [0, 0.03, 0], [Math.PI / 2, 0, 0]);
    else for (let i = 0; i < 4; i++) mesh(cachedGeo('trimBar', () => new THREE.BoxGeometry(0.86, 0.035, 0.035)), M.bronze(), g, [0, 0.03, 0], [0, (i * Math.PI) / 2, 0]).translateZ(0.43);
  }
  if (lvl >= 3) {
    const gm = localEmi(p, glow, color, 1.2 + lvl * 0.2);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      mesh(bipyramidGeo(0.028, 0.07, 4), gm, g, [Math.cos(a) * 0.5, 0.05, Math.sin(a) * 0.5]);
    }
  }
  if (lvl >= 5) localDecal(p, glow, g, 'runes', color, 1.0, 0.006, 0.35);
}

export function createTrapModel(type: TrapType, level: number): TrapModel {
  const p = new Prop();
  const lvl = Math.max(1, Math.min(5, level));
  const glow: GlowRec[] = [];
  const ctx: TrapCtx = { p, g: p.group, lvl, glow, anim: () => {}, dur: 1, markerY: 0.55 };
  TRAP_BUILDERS[type](ctx);
  const lvlBoost = 1 + (lvl - 1) * 0.12;

  // warning marker shown when a Rogue detects the trap
  const markMat = p.local(new THREE.SpriteMaterial({ map: runeTex('warning'), color: 0xffc23a, transparent: true, depthTest: false, toneMapped: false }));
  const marker = new THREE.Sprite(markMat);
  marker.scale.setScalar(0.32);
  marker.position.y = ctx.markerY;
  marker.visible = false;
  marker.renderOrder = 20;
  p.group.add(marker);
  p.dyn(marker);

  const st = { trig: -1, disabled: false, revealed: false };
  p.anim((dt, t) => {
    if (st.trig >= 0) {
      st.trig += dt / ctx.dur;
      if (st.trig >= 1) st.trig = -1;
    }
    ctx.anim(dt, t, st.trig, st.disabled);
    const flare = st.trig >= 0 ? Math.sin(Math.min(1, st.trig * 1.5) * Math.PI) * 0.8 : 0;
    for (const gr of glow) {
      const k = st.disabled ? 0.08 : (gr.base * lvlBoost) * (1 + flare);
      if ((gr.m as THREE.MeshStandardMaterial).isMeshStandardMaterial) (gr.m as THREE.MeshStandardMaterial).emissiveIntensity = k;
      else (gr.m as THREE.MeshBasicMaterial).opacity = Math.min(1, st.disabled ? gr.base * 0.08 : gr.base * (1 + flare * 0.6));
    }
    if (marker.visible) {
      marker.position.y = ctx.markerY + Math.sin(t * 4) * 0.04;
      markMat.opacity = 0.65 + Math.sin(t * 8) * 0.35;
    }
  });
  const prop = p.finish();
  return Object.assign(prop, {
    trigger() { if (!st.disabled) st.trig = 0; },
    setDisabled(on: boolean) { st.disabled = on; if (on) st.trig = -1; ctx.onDisable?.(on); },
    setRevealed(on: boolean) { st.revealed = on; marker.visible = on; },
  });
}

const TRAP_BUILDERS: Record<TrapType, (c: TrapCtx) => void> = {
  spike(c) {
    const { p, g, lvl } = c;
    const plate = M.iron();
    mesh(rbox(0.84, 0.05, 0.84, 0.015), plate, g, [0, 0.025, 0]).receiveShadow = true;
    mesh(rbox(0.7, 0.052, 0.7, 0.01), M.ironDark(), g, [0, 0.026, 0]);
    const hole = localEmi(p, c.glow, 0x5a0a0a, 0.55);
    const n = lvl >= 3 ? 4 : 3;
    const step = 0.62 / (n - 1);
    const spikes = p.dyn(pivot(g, 0, -0.29, 0));
    const steel = stdMat(0xb8b4ac, { rough: 0.3, metal: 0.85 });
    const sg = cachedGeo('spikeCone', () => new THREE.ConeGeometry(0.045, 0.34, 5));
    for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
      const x = -0.31 + i * step, z = -0.31 + k * step;
      mesh(cachedGeo('spikeHole', () => new THREE.BoxGeometry(0.1, 0.01, 0.1)), hole, g, [x, 0.052, z]);
      mesh(sg, steel, spikes, [x, 0.17, z]);
    }
    // rivets
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh(cachedGeo('rivet', () => new THREE.SphereGeometry(0.022, 5, 3)), M.iron(), g, [sx * 0.38, 0.05, sz * 0.38]);
    levelTrim(p, g, lvl, 0xff4a3a, c.glow, false);
    const bent = p.dyn(pivot(g, 0, 0, 0));
    bent.visible = false;
    mesh(sg, steel, bent, [0.12, 0.07, 0.05], [Math.PI / 2, 0.4, 0]);
    mesh(sg, steel, bent, [-0.1, 0.07, -0.12], [Math.PI / 2, -1.2, 0]);
    c.onDisable = (on) => { bent.visible = on; };
    c.dur = 0.9;
    c.anim = (_dt, _t, tr, dis) => {
      let y = -0.29;
      if (!dis && tr >= 0) {
        if (tr < 0.12) y = -0.29 + 0.29 * (tr / 0.12);
        else if (tr < 0.55) y = 0;
        else y = -0.29 * Math.min(1, (tr - 0.55) / 0.35);
      }
      spikes.position.y = dis ? -0.4 : y;
    };
  },

  poison(c) {
    const { p, g, lvl } = c;
    const iron = M.ironDark();
    mesh(cyl3(0.4, 0.42, 0.05, 14), iron, g, [0, 0.025, 0]).receiveShadow = true;
    const gl = localGlow(p, c.glow, 0x5aff3a, 0.85);
    mesh(cachedGeo('pvGlow', () => new THREE.CircleGeometry(0.3, 14)), gl, g, [0, 0.052, 0], [-Math.PI / 2, 0, 0]);
    for (let i = -2; i <= 2; i++) mesh(cachedGeo('pvBar', () => new THREE.BoxGeometry(0.62, 0.03, 0.035)), M.iron(), g, [0, 0.065, i * 0.11]);
    mesh(torus(0.34, 0.025, 4, 18), M.iron(), g, [0, 0.06, 0], [Math.PI / 2, 0, 0]);
    const ringGl = localEmi(p, c.glow, 0x7cff4a, 1.4);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const x = Math.cos(a) * 0.36, z = Math.sin(a) * 0.36;
      mesh(cyl3(0.055, 0.065, 0.16, 7), M.bronze(), g, [x, 0.08, z]);
      mesh(torus(0.045, 0.012, 3, 8), ringGl, g, [x, 0.165, z], [Math.PI / 2, 0, 0]);
    }
    levelTrim(p, g, lvl, 0x7cff4a, c.glow, true);
    const wisps = p.dyn(pivot(g, 0, 0, 0));
    motes(p, wisps, 0x8aff5a, 5, 0.25, 0.55, 0.15, 0.09, 0.05, 21);
    const puff = p.dyn(pivot(g, 0, 0.15, 0));
    const puffMat = p.local(new THREE.MeshBasicMaterial({ color: 0x6aff3a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    const clouds: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      clouds.push(mesh(cachedGeo('puff', () => new THREE.IcosahedronGeometry(0.3, 1)), puffMat, puff, [Math.cos(a) * 0.15, 0.1 + i * 0.05, Math.sin(a) * 0.15]));
    }
    puff.visible = false;
    c.dur = 1.3;
    c.anim = (_dt, t, tr, dis) => {
      wisps.visible = !dis;
      puff.visible = tr >= 0;
      if (tr >= 0) {
        const e = 1 - Math.pow(1 - tr, 2);
        clouds.forEach((cl, i) => { cl.scale.setScalar(0.3 + e * (1.6 + i * 0.2)); cl.rotation.y = t + i; });
        puff.position.y = 0.15 + e * 0.35;
        puffMat.opacity = 0.35 * (1 - tr);
      }
    };
  },

  flame(c) {
    const { p, g, lvl } = c;
    mesh(rbox(0.84, 0.06, 0.84, 0.02), M.ironDark(), g, [0, 0.03, 0]).receiveShadow = true;
    const coal = localEmi(p, c.glow, 0xff4a10, 1.3);
    for (let i = 0; i < 7; i++) mesh(rockGeo(0.06, 50 + i), coal, g, [Math.cos(i * 0.9) * 0.15 * (i % 3), 0.06, Math.sin(i * 0.9) * 0.15 * (i % 3)]);
    for (let i = -2; i <= 2; i++) {
      mesh(cachedGeo('fgBar', () => new THREE.BoxGeometry(0.7, 0.03, 0.035)), M.iron(), g, [0, 0.085, i * 0.13]);
      mesh(cachedGeo('fgBar', () => new THREE.BoxGeometry(0.7, 0.03, 0.035)), M.iron(), g, [i * 0.13, 0.085, 0], [0, Math.PI / 2, 0]);
    }
    const jets: THREE.Group[] = [];
    const pilots: THREE.Group[] = [];
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const x = Math.cos(a) * 0.34, z = Math.sin(a) * 0.34;
      const nz = pivot(g, x, 0.06, z);
      nz.rotation.set(Math.sin(a) * -0.35, 0, Math.cos(a) * 0.35);
      mesh(cyl3(0.04, 0.06, 0.14, 7), M.bronze(), nz, [0, 0.07, 0]);
      mesh(torus(0.042, 0.01, 3, 8), M.iron(), nz, [0, 0.14, 0], [Math.PI / 2, 0, 0]);
      pilots.push(flame(p, nz, 0, 0.14, 0, 0.22, 'blue', i, false));
      const jet = p.dyn(pivot(nz, 0, 0.14, 0));
      flame(p, jet, 0, 0, 0, 1, 'fire', i + 3, true);
      jet.scale.setScalar(0.001);
      jets.push(jet);
    }
    levelTrim(p, g, lvl, 0xff6a1a, c.glow, false);
    const burst = p.dyn(pivot(g, 0, 0.1, 0));
    flame(p, burst, 0, 0, 0, 1, 'fire', 9, true);
    burst.scale.setScalar(0.001);
    c.dur = 0.95;
    c.anim = (_dt, _t, tr, dis) => {
      for (const pl of pilots) pl.visible = !dis;
      const k = tr >= 0 ? Math.sin(Math.min(1, tr * 1.25) * Math.PI) : 0;
      for (const j of jets) j.scale.set(1.4 * k + 0.001, 3.2 * k + 0.001, 1.4 * k + 0.001);
      burst.scale.set(3.5 * k + 0.001, 4.5 * k + 0.001, 3.5 * k + 0.001);
    };
  },

  frost(c) {
    const { p, g, lvl } = c;
    mesh(cyl3(0.41, 0.43, 0.04, 16), stdMat(0x5a7280, { rough: 0.5 }), g, [0, 0.02, 0]).receiveShadow = true;
    mesh(cyl3(0.33, 0.33, 0.045, 16), stdMat(0x9ec8d8, { rough: 0.2, metal: 0.1 }), g, [0, 0.023, 0]).receiveShadow = true;
    const dec = localDecal(p, c.glow, g, 'frost', 0x8fe8ff, 0.8, 0.05, 0.95);
    const ice = localEmi(p, c.glow, 0x9fe8ff, 0.6, { transparent: true, opacity: 0.9 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      mesh(crystalGeo(0.04, 0.16 + (i % 2) * 0.08), ice, g, [Math.cos(a) * 0.39, 0.02, Math.sin(a) * 0.39], [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3]);
    }
    levelTrim(p, g, lvl, 0x8fe8ff, c.glow, true);
    const burst = p.dyn(pivot(g, 0, 0.03, 0));
    const shardMat = p.local(emiMat(0xc8f4ff, 1.2, { transparent: true, opacity: 0.85 }));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      mesh(crystalGeo(0.06, 0.45), shardMat, burst, [Math.cos(a) * 0.16, 0, Math.sin(a) * 0.16], [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5]);
    }
    mesh(crystalGeo(0.08, 0.6), shardMat, burst);
    burst.scale.setScalar(0.001);
    const ringMat = p.local(glowMat(0xbff0ff, 0.8, true));
    const ring = p.dyn(mesh(torus(0.4, 0.025, 3, 24), ringMat, g, [0, 0.08, 0], [Math.PI / 2, 0, 0]));
    ring.visible = false;
    c.dur = 1.0;
    c.anim = (_dt, t, tr, _dis) => {
      dec.rotation.z = t * 0.3;
      const k = tr >= 0 ? Math.sin(Math.min(1, tr * 1.4) * Math.PI) : 0;
      burst.scale.set(k + 0.001, k * 1.1 + 0.001, k + 0.001);
      ring.visible = tr >= 0;
      if (tr >= 0) { ring.scale.setScalar(0.5 + tr * 3.2); ringMat.opacity = 0.8 * (1 - tr); }
    };
  },

  lightning(c) {
    const { p, g, lvl } = c;
    c.markerY = 1.5;
    mesh(rbox(0.5, 0.18, 0.5, 0.04), M.stone(), g, [0, 0.09, 0]).castShadow = true;
    mesh(rbox(0.38, 0.08, 0.38, 0.02), M.stoneLight(), g, [0, 0.22, 0]);
    tall(mesh(cyl3(0.045, 0.07, 0.95, 7), M.iron(), g, [0, 0.7, 0]));
    const coils = 3 + Math.min(3, lvl - 1);
    for (let i = 0; i < coils; i++) mesh(torus(0.085 - i * 0.004, 0.018, 4, 12), M.bronze(), g, [0, 0.38 + i * 0.12, 0], [Math.PI / 2, 0, 0]);
    const prongs = lvl >= 3 ? 4 : 3;
    const tips: THREE.Vector3[] = [];
    for (let i = 0; i < prongs; i++) {
      const a = (i / prongs) * Math.PI * 2;
      const pr = pivot(g, Math.cos(a) * 0.05, 1.12, Math.sin(a) * 0.05);
      pr.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
      mesh(cachedGeo('prong', () => new THREE.ConeGeometry(0.018, 0.2, 4)), M.bronze(), pr, [0, 0.1, 0]);
      tips.push(new THREE.Vector3(Math.cos(a) * 0.17, 1.28, Math.sin(a) * 0.17));
    }
    const orbG = p.dyn(pivot(g, 0, 1.25, 0));
    mesh(cachedGeo('ltOrb', () => new THREE.IcosahedronGeometry(0.085, 1)), localEmi(p, c.glow, 0x7f9cff, 1.3), orbG);
    const halo = localSprite(p, c.glow, orbG, 0x6f90ff, 0.6, 0.55, [0, 0, 0]);
    // crackling arcs
    const arcMat = p.local(new THREE.LineBasicMaterial({ color: 0xd8e4ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, toneMapped: false }));
    c.glow.push({ m: arcMat as unknown as THREE.MeshBasicMaterial, base: 0.9 });
    const arcs: THREE.Line[] = [];
    const segs = 6;
    for (let i = 0; i < 3; i++) {
      const geo = p.own(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((segs + 1) * 3), 3));
      const ln = new THREE.Line(geo, arcMat);
      ln.frustumCulled = false;
      g.add(ln);
      p.dyn(ln);
      arcs.push(ln);
    }
    let regen = 0;
    const rr = rng(5);
    const centre = new THREE.Vector3(0, 1.25, 0);
    c.dur = 0.55;
    c.anim = (dt, t, tr, dis) => {
      const k = tr >= 0 ? Math.sin(tr * Math.PI) : 0;
      orbG.scale.setScalar(1 + k * 0.8 + Math.sin(t * 20) * 0.05);
      halo.scale.setScalar(0.6 + k * 1.4);
      regen -= dt;
      if (regen <= 0) {
        regen = 0.06;
        arcs.forEach((ln, i) => {
          ln.visible = !dis && (k > 0 || rr() < 0.55);
          const pos = ln.geometry.attributes.position as THREE.BufferAttribute;
          const to = k > 0 ? new THREE.Vector3((rr() - 0.5) * 1.6, 0.05 + rr() * 0.4, (rr() - 0.5) * 1.6) : tips[(i + Math.floor(rr() * 3)) % tips.length];
          for (let s = 0; s <= segs; s++) {
            const u = s / segs;
            const j = s === 0 || s === segs ? 0 : (k > 0 ? 0.12 : 0.04);
            pos.setXYZ(s, centre.x + (to.x - centre.x) * u + (rr() - 0.5) * j, centre.y + (to.y - centre.y) * u + (rr() - 0.5) * j, centre.z + (to.z - centre.z) * u + (rr() - 0.5) * j);
          }
          pos.needsUpdate = true;
        });
      }
    };
  },

  gravity(c) {
    const { p, g, lvl } = c;
    mesh(cyl3(0.42, 0.44, 0.04, 16), stdMat(0x24182e, { rough: 0.6 }), g, [0, 0.02, 0]).receiveShadow = true;
    const dec = localDecal(p, c.glow, g, 'spiral', 0xb46cff, 0.82, 0.045, 0.95);
    mesh(torus(0.18, 0.015, 3, 16), localEmi(p, c.glow, 0xb46cff, 1.4), g, [0, 0.05, 0], [Math.PI / 2, 0, 0]);
    levelTrim(p, g, lvl, 0xb46cff, c.glow, true);
    const orbit = p.dyn(pivot(g, 0, 0, 0));
    const stones: THREE.Mesh[] = [];
    for (let i = 0; i < 5; i++) stones.push(mesh(rockGeo(0.04 + (i % 2) * 0.015, 100 + i), M.stoneLight(), orbit));
    const core = localSprite(p, c.glow, g, 0xb46cff, 0.35, 0.6, [0, 0.12, 0]);
    let ang = 0;
    c.dur = 1.2;
    c.anim = (dt, t, tr, dis) => {
      const k = tr >= 0 ? Math.sin(tr * Math.PI) : 0;
      const spd = dis ? 0 : 0.6 + k * 6;
      ang += dt * spd;
      dec.rotation.z = -ang * 1.3;
      dec.scale.set(0.82 * (1 + k * 0.5), 0.82 * (1 + k * 0.5), 1);
      core.scale.setScalar(0.35 + k * 0.6);
      stones.forEach((s, i) => {
        const a = ang * 1.5 + (i / 5) * Math.PI * 2;
        const rad = (0.3 - k * 0.22) * (dis ? 1.1 : 1);
        s.position.set(Math.cos(a) * rad, dis ? 0.04 : 0.15 + Math.sin(t * 2 + i) * 0.05 + k * 0.2, Math.sin(a) * rad);
      });
    };
  },

  curse(c) {
    const { p, g, lvl } = c;
    c.markerY = 1.15;
    localDecal(p, c.glow, g, 'curse', 0xd04cff, 0.95, 0.012, 0.5);
    for (let i = 0; i < 6; i++) mesh(rockGeo(0.07, 120 + i), M.stoneDark(), g, [Math.cos(i) * 0.16, 0.04, Math.sin(i) * 0.16]);
    tall(mesh(cyl3(0.045, 0.06, 0.85, 6), M.woodDark(), g, [0, 0.42, 0]));
    const eyes = localEmi(p, c.glow, 0xd04cff, 2.2);
    const bone = M.bone();
    skull(g, bone, [0, 0.3, 0.03], 1.4, 0, eyes);
    skull(g, bone, [0, 0.5, 0.02], 1.2, 0.4, eyes);
    skull(g, bone, [0, 0.7, 0.02], 1.55, -0.2, eyes);
    for (const sx of [-1, 1]) mesh(horn(0.25, 0.03, 0.7), M.boneDark(), g, [sx * 0.07, 0.86, 0], [0, sx * Math.PI / 2, sx * -0.5]);
    // feathers and charms
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const ch = pivot(g, Math.cos(a) * 0.08, 0.62, Math.sin(a) * 0.08);
      mesh(cyl3(0.003, 0.003, 0.12, 3), M.leather(), ch, [0, -0.06, 0]);
      mesh(cachedGeo('feather', () => new THREE.ConeGeometry(0.02, 0.13, 3)), stdMat(i % 2 ? 0x2a1a3a : 0x5a1a2a, { rough: 1 }), ch, [0, -0.15, 0], [Math.PI, 0, 0]);
    }
    if (lvl >= 3) mesh(torus(0.09, 0.012, 3, 10), localEmi(p, c.glow, 0xd04cff, 1.4), g, [0, 0.96, 0], [Math.PI / 2, 0, 0]);
    const aura = localSprite(p, c.glow, g, 0xb040ff, 0.9, 0.35, [0, 0.55, 0]);
    const ringMat = p.local(glowMat(0xd04cff, 0.8, true));
    const ring = p.dyn(mesh(torus(0.4, 0.02, 3, 24), ringMat, g, [0, 0.06, 0], [Math.PI / 2, 0, 0]));
    ring.visible = false;
    c.dur = 0.85;
    c.anim = (_dt, t, tr, _dis) => {
      aura.scale.setScalar(0.85 + Math.sin(t * 3) * 0.1);
      ring.visible = tr >= 0;
      if (tr >= 0) { ring.scale.setScalar(0.4 + tr * 6); ringMat.opacity = 0.8 * (1 - tr); }
    };
  },

  healing(c) {
    const { p, g, lvl } = c;
    c.markerY = 0.8;
    mesh(cyl3(0.41, 0.43, 0.035, 16), stdMat(0x8a9a88, { rough: 0.8 }), g, [0, 0.018, 0]).receiveShadow = true;
    const dec = localDecal(p, c.glow, g, 'seal', 0x6dffb0, 0.8, 0.04, 0.95);
    const ob = pivot(g, 0, 0, -0.3);
    tall(mesh(cachedGeo('obelisk', () => new THREE.CylinderGeometry(0.035, 0.07, 0.5, 4)), M.stoneLight(), ob, [0, 0.25, 0], [0, Math.PI / 4, 0]));
    mesh(cachedGeo('obeliskTop', () => new THREE.ConeGeometry(0.05, 0.1, 4)), M.stoneLight(), ob, [0, 0.55, 0], [0, Math.PI / 4, 0]);
    const gem = localEmi(p, c.glow, 0x6dffb0, 1.8);
    mesh(bipyramidGeo(0.035, 0.1, 4), gem, ob, [0, 0.66, 0]);
    mesh(cachedGeo('obStrip', () => new THREE.BoxGeometry(0.012, 0.3, 0.012)), gem, ob, [0, 0.27, 0.045]);
    levelTrim(p, g, lvl, 0x6dffb0, c.glow, true);
    const wisps = p.dyn(pivot(g, 0, 0, 0));
    motes(p, wisps, 0x9dffc0, 6, 0.3, 0.7, 0.2, 0.06, 0.04, 33);
    const ringMat = p.local(glowMat(0x8dffc0, 0.8, true));
    const ring = p.dyn(mesh(torus(0.36, 0.02, 3, 24), ringMat, g, [0, 0.05, 0], [Math.PI / 2, 0, 0]));
    ring.visible = false;
    c.dur = 0.9;
    c.anim = (_dt, t, tr, dis) => {
      dec.rotation.z = t * 0.25;
      wisps.visible = !dis;
      ring.visible = tr >= 0;
      if (tr >= 0) { ring.position.y = 0.05 + tr * 0.6; ring.scale.setScalar(1 - tr * 0.3); ringMat.opacity = 0.8 * (1 - tr); }
    };
  },
};

function cyl3(rt: number, rb: number, h: number, seg: number): THREE.BufferGeometry {
  return cachedGeo(`tc${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
}

// ---------- doors ----------

export function createDoorModel(axis: 'x' | 'z', level: number): DoorModel {
  const p = new Prop();
  const lvl = Math.max(1, Math.min(5, level));
  // built with travel along X (panel in the YZ plane); rotate for corridors along Z
  const inner = pivot(p.group, 0, 0, 0);
  if (axis === 'z') inner.rotation.y = Math.PI / 2;
  const stone = M.stoneLight(), stoneD = M.stone();
  for (const sz of [-1, 1]) {
    tall(mesh(rbox(0.3, 1.3, 0.16, 0.03), stone, inner, [0, 0.65, sz * 0.47]));
    mesh(rbox(0.36, 0.12, 0.22, 0.03), stoneD, inner, [0, 0.06, sz * 0.47]);
  }
  tall(mesh(rbox(0.34, 0.2, 1.12, 0.04), stone, inner, [0, 1.33, 0]));
  const eyeMat = p.local(emiMat(lvl >= 2 ? 0xff3a1a : 0xffa040, 1.6));
  skull(inner, M.bone(), [0.17, 1.26, 0], 1.1, Math.PI / 2, eyeMat);
  if (lvl >= 3) for (const sz of [-1, 1]) mesh(horn(0.35, 0.04, 0.6), M.boneDark(), inner, [0, 1.42, sz * 0.42], [sz * 0.5, 0, 0]);
  if (lvl >= 4) for (const sx of [-1, 1]) runeDecal(inner, 'runes', 0xff5a2a, 0.25, 0, 0.8).position.set(sx * 0.16, 0.75, 0);

  // hinge at z = -0.39, leaf extends toward +z
  const hinge = p.dyn(pivot(inner, 0, 0, -0.39));
  const fall = pivot(hinge, 0, 0, 0);
  const leaf = pivot(fall, 0, 0, 0.39);
  const pieces: THREE.Object3D[] = [];
  const iron = M.iron();
  if (lvl === 1) {
    for (let i = 0; i < 6; i++) {
      const z = -0.325 + i * 0.13;
      const pl = mesh(rbox(0.08, 1.1 - (i % 2) * 0.03, 0.125, 0.01), i % 3 === 1 ? M.woodLight() : M.wood(), leaf, [0, 0.58, z]);
      pl.castShadow = true;
      pieces.push(pl);
    }
    for (const y of [0.25, 0.88]) {
      const band = mesh(box4(0.1, 0.06, 0.8), iron, leaf, [0, y, 0]);
      pieces.push(band);
      for (let k = 0; k < 4; k++) for (const sx of [-1, 1]) mesh(cachedGeo('drivet', () => new THREE.SphereGeometry(0.016, 4, 3)), M.ironDark(), band, [sx * 0.05, 0, -0.3 + k * 0.2]);
    }
    mesh(torus(0.05, 0.01, 4, 10), iron, leaf, [0.06, 0.55, 0.25], [0, Math.PI / 2, 0]);
  } else {
    const plate = stdMat(0x2c2c33, { rough: 0.45, metal: 0.8 });
    for (let i = 0; i < 2; i++) {
      const pl = mesh(rbox(0.09, 1.1, 0.39, 0.015), plate, leaf, [0, 0.58, -0.195 + i * 0.39]);
      pl.castShadow = true;
      pieces.push(pl);
    }
    for (const y of [0.15, 0.58, 1.0]) pieces.push(mesh(box4(0.11, 0.05, 0.8), M.ironDark(), leaf, [0, y, 0]));
    const sg = cachedGeo('doorSpike', () => { const c = new THREE.ConeGeometry(0.03, 0.14, 4); c.rotateZ(-Math.PI / 2); return c; });
    for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) for (const y of [0.35, 0.8]) {
      mesh(sg, iron, leaf, [sx * 0.1, y, -0.25 + k * 0.25], sx < 0 ? [0, Math.PI, 0] : undefined);
    }
    const slit = p.local(emiMat(0xff2a10, 1.8));
    for (const sx of [-1, 1]) mesh(box4(0.02, 0.04, 0.3), slit, leaf, [sx * 0.05, 0.98, 0]);
  }
  // damage cracks
  const crackMat = stdMat(0x0a0608, { rough: 1 });
  const cracks1 = pivot(leaf, 0, 0, 0);
  const cracks2 = pivot(leaf, 0, 0, 0);
  for (const sx of [-1, 1]) {
    mesh(box4(0.012, 0.35, 0.02), crackMat, cracks1, [sx * 0.052, 0.7, 0.08], [0.5, 0, 0]);
    mesh(box4(0.012, 0.25, 0.02), crackMat, cracks1, [sx * 0.052, 0.4, -0.15], [-0.7, 0, 0]);
    mesh(box4(0.012, 0.4, 0.02), crackMat, cracks2, [sx * 0.052, 0.55, 0.2], [-0.3, 0, 0]);
    mesh(box4(0.012, 0.3, 0.025), crackMat, cracks2, [sx * 0.052, 0.95, -0.05], [1.1, 0, 0]);
  }
  cracks1.visible = cracks2.visible = false;

  const st = { hp: 1, open: 0, openTarget: 0, broken: -1 };
  // collapse: each piece is re-parented to `inner` and eased to a lying pose on the floor
  const home = pieces.map((o) => ({ p: o.position.clone(), r: o.rotation.clone() }));
  const from = pieces.map(() => ({ p: new THREE.Vector3(), q: new THREE.Quaternion() }));
  const to = pieces.map(() => ({ p: new THREE.Vector3(), q: new THREE.Quaternion() }));
  const rr = rng(lvl * 13 + 1);
  const tmpQ = new THREE.Quaternion();
  p.anim((dt, _t) => {
    st.open += (st.openTarget - st.open) * Math.min(1, dt * 6);
    hinge.rotation.y = -st.open * 1.45;
    if (st.broken >= 0) {
      st.broken = Math.min(1, st.broken + dt / 0.6);
      const u = st.broken;
      const e = u < 0.75 ? (u / 0.75) ** 2 : 1 - Math.sin(((u - 0.75) / 0.25) * Math.PI) * 0.06;
      pieces.forEach((o, i) => {
        o.position.lerpVectors(from[i].p, to[i].p, Math.min(1, e));
        o.position.y += Math.sin(Math.min(1, u * 1.3) * Math.PI) * 0.15;
        tmpQ.slerpQuaternions(from[i].q, to[i].q, Math.min(1, e));
        o.quaternion.copy(tmpQ);
      });
    } else {
      const sag = (1 - st.hp) * 0.12;
      fall.rotation.x = sag * 0.6;
      fall.position.y = -sag * 0.15;
    }
  });
  const prop = p.finish();
  return Object.assign(prop, {
    setHp(frac: number) {
      st.hp = Math.max(0, Math.min(1, frac));
      cracks1.visible = st.hp < 0.66;
      cracks2.visible = st.hp < 0.33;
    },
    setOpen(open: boolean) { st.openTarget = open ? 1 : 0; },
    break() {
      if (st.broken >= 0) return;
      st.broken = 0;
      st.openTarget = 0;
      hinge.rotation.y = 0;
      st.open = 0;
      cracks1.visible = cracks2.visible = false;
      const dirX = rr() < 0.5 ? -1 : 1;
      pieces.forEach((o, i) => {
        inner.attach(o);
        from[i].p.copy(o.position);
        from[i].q.copy(o.quaternion);
        const lying = new THREE.Euler((rr() - 0.5) * 0.3, (rr() - 0.5) * 0.8, dirX * (Math.PI / 2) + (rr() - 0.5) * 0.2);
        to[i].q.setFromEuler(lying);
        to[i].p.set(dirX * (0.35 + rr() * 0.35), 0.05 + i * 0.012, o.position.z * (1.1 + rr() * 0.4) + (rr() - 0.5) * 0.15);
      });
    },
    repair() {
      st.broken = -1;
      st.hp = 1;
      fall.rotation.set(0, 0, 0);
      fall.position.set(0, 0, 0);
      pieces.forEach((o, i) => { leaf.add(o); o.position.copy(home[i].p); o.rotation.copy(home[i].r); });
      cracks1.visible = cracks2.visible = false;
    },
  });
}

function box4(w: number, h: number, d: number): THREE.BufferGeometry {
  return cachedGeo(`dbx${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
}

void C; void gearGeo; void lathe;
