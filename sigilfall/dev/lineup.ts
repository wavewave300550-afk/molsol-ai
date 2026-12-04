/**
 * Character review page (dev only). Renders the miniatures through the real PostFX chain
 * with a studio light rig and a baked sky environment.
 *
 * URL params:
 *   set=heroes|enemies     roster (default heroes)
 *   only=id1,id2           filter
 *   zoom=N                 close-up framing (1 = lineup, 2 = full figure, 3 = bust, 5 = face)
 *   back=1 / rot=deg       turn the figures
 *   view=expr              expression sheet for `only` (one hero)
 *   view=portrait          face + bust portraits via the real Portraits class
 *   anim=clip&p=0.5        pose with the game animator (clip progress p)
 *   cols=N                 figures per row
 *   fx=off                 bypass post
 */
import * as THREE from 'three';
import { createMiniature, type MiniModel } from '../src/render/models';
import { EXPRESSIONS } from '../src/render/models/face';
import { HEROES } from '../src/data/heroes';
import { ENEMIES } from '../src/data/enemies';
import { PostFX } from '../src/render/post';
import { bakeSkyEnvironment, setSharedRenderer } from '../src/render/lighting';
import { Animator, type ClipName } from '../src/render/anim/animator';
import { Portraits } from '../src/render/portraits';
import type { Stage } from '../src/render/stage';
import type { UnitDef } from '../src/data/types';

const params = new URLSearchParams(location.search);
const which = params.get('set') ?? 'heroes';
const only = params.get('only')?.split(',').filter(Boolean) ?? null;
const view = params.get('view') ?? 'lineup';
const zoom = Number(params.get('zoom') ?? 1);
const W = window.innerWidth || 1600, H = window.innerHeight || 700;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
setSharedRenderer(renderer);
const post = new PostFX(renderer);
post.setSize(W, H, 1);
if (params.get('fx') === 'off') post.enabled = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a3040);
scene.environment = bakeSkyEnvironment({ top: 0x6f86b8, horizon: 0xd8d2c8, bottom: 0x4a4038, sunDir: [-0.5, 0.75, 0.45], sunStrength: 5, intensity: 0.9 });

// studio rig: soft hemisphere fill, warm key with soft shadows, cool rim from behind
scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x4a3a30, 0.75));
const key = new THREE.DirectionalLight(0xfff0dc, 2.6);
key.position.set(-5, 9, 7);
key.castShadow = true;
key.shadow.camera.left = -14; key.shadow.camera.right = 14; key.shadow.camera.top = 8; key.shadow.camera.bottom = -8;
key.shadow.mapSize.set(2048, 2048);
key.shadow.radius = 4;
key.shadow.bias = -0.0004;
scene.add(key);
const rim = new THREE.DirectionalLight(0x9fc4ff, 2.0);
rim.position.set(4, 5, -7);
scene.add(rim);
const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: 0x3a3c44, roughness: 0.92 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const roster: UnitDef[] = (which === 'heroes' ? HEROES : ENEMIES) as UnitDef[];
const list = only ? roster.filter((d) => only.includes(d.id)) : roster;
const side = which === 'heroes' ? 'hero' : 'enemy';
const models: Array<{ m: MiniModel; a: Animator | null; d: UnitDef }> = [];
const cam = new THREE.PerspectiveCamera(30, W / H, 0.05, 200);
const rotY = params.get('back') ? Math.PI : (Number(params.get('rot') ?? (view === 'expr' ? 0 : 20)) * Math.PI) / 180;

function stats(d: UnitDef, m: MiniModel, ms: number): void {
  let tris = 0, calls = 0;
  m.group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.visible) {
      calls++;
      const g = mesh.geometry;
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    }
  });
  console.log(`[lineup] ${d.id} tris=${Math.round(tris)} calls=${calls} build=${ms.toFixed(1)}ms h=${m.height.toFixed(2)} springs=${m.springs.length}`);
}

function build(d: UnitDef, scale: number): MiniModel {
  const t0 = performance.now();
  const m = createMiniature(d.model, { side, scale });
  stats(d, m, performance.now() - t0);
  return m;
}

const clip = params.get('anim') as ClipName | null;
const clipP = Number(params.get('p') ?? 0.5);

async function main(): Promise<void> {
  if (view === 'portrait') {
    // real Portraits class with a minimal stage shim
    const queue: Array<() => void> = [];
    const stageShim = { renderer, beforeRender: (fn: () => void) => queue.push(fn) } as unknown as Stage;
    const portraits = new Portraits(stageShim);
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;display:flex;flex-wrap:wrap;gap:6px;padding:6px;background:#1c2030;align-content:flex-start';
    document.body.appendChild(wrap);
    renderer.setSize(1024, 1024);
    renderer.domElement.style.display = 'none';
    const kind = (params.get('kind') ?? 'face') as 'face' | 'bust';
    const jobs = list.map((d) => portraits.get(d, kind, side));
    while (queue.length) queue.shift()!();
    const urls = await Promise.all(jobs);
    for (const u of urls) {
      const img = document.createElement('img');
      img.src = u;
      img.style.cssText = `width:${kind === 'face' ? 192 : 300}px;height:${kind === 'face' ? 192 : 300}px;background:radial-gradient(#3a4060,#20243a);border-radius:10px`;
      wrap.appendChild(img);
    }
    await new Promise((r) => setTimeout(r, 300));
    (window as unknown as { done: boolean }).done = true;
    return;
  }

  if (view === 'expr') {
    const d = list[0];
    const n = EXPRESSIONS.length;
    EXPRESSIONS.forEach((e, i) => {
      const m = build(d, 1);
      m.setExpression(e);
      m.group.position.set((i - (n - 1) / 2) * 0.62, 0, 0);
      m.group.rotation.y = rotY;
      for (const b of ['weaponR', 'weaponL', 'shield', 'orbit']) if (m.bones[b]) m.bones[b].visible = false;
      scene.add(m.group);
      models.push({ m, a: null, d });
    });
    const head = new THREE.Vector3();
    scene.updateMatrixWorld(true);
    models[0].m.bones.head.getWorldPosition(head);
    cam.fov = 18;
    cam.position.set(0, head.y + 0.25, 6.2);
    cam.lookAt(0, head.y + 0.12, 0);
  } else {
    const cols = Number(params.get('cols') ?? (list.length > 8 ? Math.ceil(list.length / 2) : list.length));
    const rows = Math.ceil(list.length / cols);
    const spacing = which === 'heroes' ? 1.75 : 2.3;
    list.forEach((d, i) => {
      const scale = which === 'heroes' ? 1 : (d.scale ?? 1) * 0.8;
      const m = build(d, scale);
      const row = Math.floor(i / cols), col = i % cols;
      const inRow = Math.min(cols, list.length - row * cols);
      m.group.position.set((col - (inRow - 1) / 2) * spacing, 0, (row - (rows - 1) / 2) * 2.6);
      m.group.rotation.y = rotY;
      scene.add(m.group);
      let a: Animator | null = null;
      if (clip) {
        a = new Animator(m.bones, m.kind, { root: m.group, springs: m.springs as never });
        void a.play(clip);
      }
      models.push({ m, a, d });
    });
    if (list.length === 1 && zoom > 1) {
      const m = models[0].m;
      scene.updateMatrixWorld(true);
      const head = new THREE.Vector3();
      (m.bones.head ?? m.anchors.chest).getWorldPosition(head);
      const h = m.height;
      let look: THREE.Vector3, dist: number;
      if (zoom >= 5) { look = head.clone().add(new THREE.Vector3(0, 0.15 * m.scale, 0)); dist = 1.6 * m.scale; }
      else if (zoom >= 3) { look = head.clone().add(new THREE.Vector3(0, -0.15 * m.scale, 0)); dist = 3.2 * m.scale; }
      else { look = new THREE.Vector3(0, h * 0.5, 0); dist = h * 3.4 + 1; }
      cam.fov = 28;
      cam.position.copy(look).add(new THREE.Vector3(0, dist * 0.18, dist));
      cam.lookAt(look);
    } else {
      const width = (Math.min(cols, list.length) - 1) * spacing + 2.5;
      const dist = Math.max(6, width * 1.12) / zoom;
      cam.position.set(0, dist * 0.28 + 1.0, dist);
      cam.lookAt(0, 1.05, rows > 1 ? 0.3 : 0);
    }
  }
  cam.aspect = W / H;
  cam.updateProjectionMatrix();

  // advance animation & springs a little so poses settle, then render through post
  const steps = clip ? 40 : 2;
  for (let i = 0; i < steps; i++) {
    const t = i / 60;
    for (const { m, a } of models) {
      if (a) {
        if (i === steps - 1 && clip) {
          // jump to the requested progress
          const dt = 1 / 60;
          void dt;
        }
        a.update(1 / 60);
      }
      m.update(1 / 60, 1 + t);
    }
  }
  if (clip) {
    // re-play and seek to p: step the clip forward in small increments
    for (const { m, a } of models) {
      if (!a) continue;
      void a.play(clip, { restart: true, fade: 0 });
      const dur = (a as unknown as { cur: { clip: { dur: number } } }).cur.clip.dur;
      const steps2 = Math.max(1, Math.round((dur * clipP) / (1 / 60)));
      for (let i = 0; i < steps2; i++) { a.update(1 / 60); m.update(1 / 60, 2 + i / 60); }
    }
  }
  post.render(scene, cam, 1.5);
  post.render(scene, cam, 1.5);
  (window as unknown as { done: boolean }).done = true;
}

main().catch((e) => {
  console.error(e);
  (window as unknown as { done: boolean }).done = true;
});
