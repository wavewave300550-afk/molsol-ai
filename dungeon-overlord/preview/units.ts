// Dev-only lineup of every unit model. Hash options (all optional):
//   set=monsters|tiers|adv|heroes|summons|all   which models
//   anim=idle|walk|attack|skill|hit|death|stun   animation to show
//   at=0.4      render a still frame this many seconds after the action starts (deterministic)
//   zoom=1.5    camera zoom, az=45 azimuth degrees, el=50 elevation degrees
//   only=lich   show one species / class (tiers 0,1,2 for monsters, all variants for classes)
import * as THREE from 'three';
import { createMonsterModel, createAdventurerModel } from '../src/render/models/factory';
import type { UnitModel } from '../src/render/models/types';
import type { AdvClass, SpeciesId, SummonId } from '../src/game/types';
import { SPECIES_LIST, ADV_LIST, HEROES } from '../src/game/data';

const q = new URLSearchParams(location.hash.slice(1));
const set = q.get('set') ?? 'monsters';
const anim = q.get('anim') ?? 'idle';
const at = q.has('at') ? Number(q.get('at')) : -1;
const zoom = Number(q.get('zoom') ?? 1);
const az = (Number(q.get('az') ?? 45) * Math.PI) / 180;
const el = (Number(q.get('el') ?? 50) * Math.PI) / 180;
const only = q.get('only');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d0a12);
scene.add(new THREE.HemisphereLight(0x8a7aba, 0x2a2020, 1.6));
const key = new THREE.DirectionalLight(0xffc890, 3.2);
key.position.set(-6, 10, 8);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
const sc = key.shadow.camera as THREE.OrthographicCamera;
sc.left = -14; sc.right = 14; sc.top = 14; sc.bottom = -14;
scene.add(key);
const rim = new THREE.DirectionalLight(0x6a8cff, 1.4);
rim.position.set(6, 6, -8);
scene.add(rim);

const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x2a2630, roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const grid = new THREE.GridHelper(60, 60, 0x3a3444, 0x302a38);
(grid.material as THREE.Material).opacity = 0.5;
(grid.material as THREE.Material).transparent = true;
grid.position.y = 0.002;
scene.add(grid);

interface Entry { label: string; make: () => UnitModel }
const entries: Entry[] = [];
const mons = only ? SPECIES_LIST.filter((s) => s === only) : SPECIES_LIST;
const advs = only ? ADV_LIST.filter((c) => c === only) : ADV_LIST;
if (set === 'monsters' || set === 'all') for (const s of mons) entries.push({ label: s, make: () => createMonsterModel(s) });
if (set === 'tiers' || (only && mons.length)) for (const s of mons) for (const t of [0, 1, 2]) if (only || t > 0 || set === 'tiers') entries.push({ label: `${s} T${t}`, make: () => createMonsterModel(s, { tier: t }) });
if (set === 'summons' || set === 'all') for (const s of ['thrall', 'slimeling', 'royalslime'] as SummonId[]) entries.push({ label: s, make: () => createMonsterModel(s) });
if (set === 'boss') for (const s of mons) entries.push({ label: s + ' boss', make: () => createMonsterModel(s, { boss: true }) });
if (set === 'adv' || set === 'all' || (only && advs.length)) for (const c of advs) for (const v of ['normal', 'elite'] as const) entries.push({ label: `${c} ${v}`, make: () => createAdventurerModel(c as AdvClass, v) });
if (set === 'heroes' || set === 'all') HEROES.forEach((h, i) => entries.push({ label: h.name, make: () => createAdventurerModel(h.cls, 'hero', i) }));
// de-duplicate tier 0 when only= is used
const seen = new Set<string>();
const list = entries.filter((e) => (seen.has(e.label) ? false : (seen.add(e.label), true)));

const cols = Math.ceil(Math.sqrt(list.length * 1.6));
const spacing = list.length > 12 ? 2.1 : 1.8;
const models: UnitModel[] = [];
const labels: { el: HTMLDivElement; p: THREE.Vector3 }[] = [];
list.forEach((e, i) => {
  const m = e.make();
  const x = (i % cols) - (cols - 1) / 2;
  const z = Math.floor(i / cols) - (Math.ceil(list.length / cols) - 1) / 2;
  m.root.position.set(x * spacing, 0, z * spacing);
  scene.add(m.root);
  models.push(m);
  const d = document.createElement('div');
  d.textContent = e.label;
  d.style.cssText = 'position:fixed;color:#d8d0e8;font:11px sans-serif;transform:translate(-50%,0);text-shadow:0 1px 2px #000;pointer-events:none';
  document.body.appendChild(d);
  labels.push({ el: d, p: new THREE.Vector3(x * spacing, 0, z * spacing + 0.55) });
});

const rows = Math.ceil(list.length / cols);
const span = (Math.max(cols, rows * 1.25) * spacing * 0.42 + 0.3) / zoom;
const aspect = innerWidth / innerHeight;
const cam = new THREE.OrthographicCamera(-span * aspect, span * aspect, span, -span, 0.1, 200);
const dist = 40;
cam.position.set(Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist);
cam.lookAt(0, 0.4, 0);

function trigger(): void {
  for (const m of models) {
    if (anim === 'walk') m.setMoving(1.6);
    else if (anim === 'stun') m.setStunned(true);
    else if (anim === 'attack' || anim === 'skill' || anim === 'hit' || anim === 'death') m.play(anim);
  }
}

trigger();
let last = performance.now();
let clock = 0;
let since = 0;
if (at >= 0) {
  const dt = 1 / 60;
  for (let t = 0; t < at; t += dt) for (const m of models) m.update(dt, t);
}

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (at < 0) {
    clock += dt;
    since += dt;
    if ((anim === 'attack' || anim === 'skill' || anim === 'hit') && since > 1.4) { since = 0; trigger(); }
    if (anim === 'death' && since > 2.5) { since = 0; for (const m of models) m.play('revive'); setTimeout(trigger, 900); }
    for (const m of models) m.update(dt, clock);
  }
  renderer.render(scene, cam);
  for (const l of labels) {
    const v = l.p.clone().project(cam);
    l.el.style.left = `${((v.x + 1) / 2) * innerWidth}px`;
    l.el.style.top = `${((1 - v.y) / 2) * innerHeight}px`;
  }
  (window as unknown as { __ready: boolean }).__ready = true;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
(window as unknown as { __info: unknown }).__info = { count: list.length, tris: renderer.info };
