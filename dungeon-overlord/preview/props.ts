// Dev preview of the dungeon props. Open /preview/props.html#rooms | #cores | #traps | #misc | #room-<type>
import * as THREE from 'three';
import {
  createClutter, createCoreModel, createDoorModel, createEntranceModel, createRoomDecor, createTrapModel, createWallTorch,
} from '../src/render/models/props';
import type { PropModel, TrapModel, DoorModel, CoreModel } from '../src/render/models/types';
import type { RoomType, TrapType } from '../src/game/types';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07060a);
scene.fog = new THREE.Fog(0x07060a, 18, 40);
scene.add(new THREE.HemisphereLight(0x5a6aa8, 0x1a1420, 1.5));
const dir = new THREE.DirectionalLight(0x8090c0, 0.6);
dir.position.set(-6, 12, 8);
dir.castShadow = true;
dir.shadow.mapSize.set(2048, 2048);
Object.assign(dir.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, far: 40 });
scene.add(dir);

// floor with tile grid
const cv = document.createElement('canvas');
cv.width = cv.height = 128;
const g2 = cv.getContext('2d')!;
g2.fillStyle = '#2a2530'; g2.fillRect(0, 0, 128, 128);
g2.strokeStyle = '#17131b'; g2.lineWidth = 4; g2.strokeRect(0, 0, 128, 128);
const ftex = new THREE.CanvasTexture(cv);
ftex.wrapS = ftex.wrapT = THREE.RepeatWrapping;
ftex.repeat.set(60, 60);
ftex.colorSpace = THREE.SRGBColorSpace;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ map: ftex, roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 200);
const props: PropModel[] = [];
let realLights = 0;
function add(pm: PropModel, x: number, z: number, rotY = 0): PropModel {
  pm.group.position.set(x, 0, z);
  pm.group.rotation.y = rotY;
  scene.add(pm.group);
  props.push(pm);
  const best = [...pm.lights].sort((a, b) => b.intensity - a.intensity)[0];
  if (best && realLights < 24) {
    const l = new THREE.PointLight(best.color, best.intensity * 3, best.radius * 1.6, 1.6);
    l.position.set(best.x, best.y, best.z).applyEuler(pm.group.rotation).add(pm.group.position);
    scene.add(l);
    realLights++;
  }
  return pm;
}
function wallBlock(x: number, z: number, w = 1, d = 1) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.3, d), new THREE.MeshStandardMaterial({ color: 0x3a3440, roughness: 0.95, flatShading: true }));
  m.position.set(x, 0.65, z);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
}

const hash = location.hash.slice(1) || 'rooms';
let look = new THREE.Vector3(0, 0, 0);
let dist = 22;
const triggered: TrapModel[] = [];
const ROOMS: RoomType[] = ['treasury', 'manachamber', 'crystalmine', 'workshop', 'summoning', 'training', 'evolution', 'library', 'guardian', 'trapcorridor', 'boss'];
const TRAPS: TrapType[] = ['spike', 'poison', 'flame', 'frost', 'lightning', 'gravity', 'curse', 'healing'];

if (hash === 'rooms' || hash === 'rooms5') {
  const lvls = hash === 'rooms5' ? [5] : [1, 5];
  lvls.forEach((lvl, row) => {
    ROOMS.forEach((t, i) => {
      const w = t === 'boss' ? 4 : t === 'trapcorridor' ? 1 : 3;
      const h = t === 'boss' ? 4 : 3;
      add(createRoomDecor(t, lvl, w, h, i + 1), (i % 6) * 4.5 - 11, Math.floor(i / 6) * 5 + row * 10 - 7);
    });
  });
  dist = 34;
} else if (hash.startsWith('room-')) {
  const [, t, l] = hash.split('-');
  const type = t as RoomType;
  const lvl = Number(l || 3);
  const w = type === 'boss' ? 4 : type === 'trapcorridor' ? 3 : 3;
  const h = type === 'boss' ? 4 : type === 'trapcorridor' ? 1 : 3;
  add(createRoomDecor(type, lvl, w, h, 7), 0, 0);
  for (let x = -w / 2 - 0.5; x <= w / 2 + 0.5; x++) wallBlock(x, -h / 2 - 0.5);
  for (let z = -h / 2 + 0.5; z <= h / 2 - 0.5; z++) { wallBlock(-w / 2 - 0.5, z); }
  dist = type === 'boss' ? 9 : 7;
} else if (hash === 'cores' || hash.startsWith('core-')) {
  if (hash.startsWith('core-')) {
    const l = Number(hash.split('-')[1]);
    add(createCoreModel(l), 0, 0);
    dist = 8; look.set(0, 0.8, 0);
  } else {
    for (let l = 1; l <= 6; l++) add(createCoreModel(l), (l - 1) * 4 - 10, l % 2 ? 0 : 0.5);
    const dmg = add(createCoreModel(3), 0, 5) as CoreModel; dmg.setHp(0.2);
    const half = add(createCoreModel(5), 4.5, 5) as CoreModel; half.setHp(0.5);
    dist = 26; look.set(0, 0.8, 1.5);
  }
} else if (hash === 'traps') {
  TRAPS.forEach((t, i) => {
    for (let row = 0; row < 3; row++) {
      const tm = add(createTrapModel(t, row === 0 ? 1 : row === 1 ? 3 : 5), i * 1.6 - 5.6, row * 1.8 - 1.8) as TrapModel;
      if (row === 1) triggered.push(tm);
      if (row === 2 && i % 2 === 0) { tm.setDisabled(true); }
      if (row === 2 && i % 2 === 1) { tm.setRevealed(true); }
    }
  });
  dist = 15;
} else if (hash === 'entrance') {
  add(createEntranceModel(), 0, 0);
  for (const sx of [-1, 1]) for (let z = -2; z <= -1; z++) wallBlock(sx * 1.0, z);
  dist = 7; look.set(0, 0.6, -0.4);
} else if (hash === 'doors') {
  const ds = [createDoorModel('x', 1), createDoorModel('x', 2), createDoorModel('z', 4), createDoorModel('x', 1), createDoorModel('x', 2)];
  ds.forEach((d, i) => add(d, i * 1.6 - 3.2, 0));
  (ds[2] as DoorModel).setHp(0.25);
  (ds[1] as DoorModel).setHp(0.5);
  setTimeout(() => (ds[3] as DoorModel).break(), 200);
  setTimeout(() => (ds[4] as DoorModel).break(), 200);
  dist = 9; look.set(0, 0.5, 0);
} else if (hash.startsWith('trap-')) {
  const t = hash.split('-')[1] as TrapType;
  [1, 3, 5].forEach((l, i) => { const tm = add(createTrapModel(t, l), i * 1.3 - 1.3, 0) as TrapModel; if (i === 1) triggered.push(tm); });
  dist = 5.5; look.set(0, 0.3, 0);
} else if (hash === 'misc') {
  add(createEntranceModel(), -6, -1);
  for (const sx of [-1, 1]) for (let z = -3; z <= -1; z++) wallBlock(-6 + sx * 1.0, z);
  const d1 = add(createDoorModel('x', 1), -2.5, -1) as DoorModel;
  const d2 = add(createDoorModel('z', 2), -0.5, -1) as DoorModel;
  const d3 = add(createDoorModel('x', 4), 1.5, -1) as DoorModel; d3.setHp(0.25);
  const d4 = add(createDoorModel('x', 1), 3.5, -1) as DoorModel;
  setTimeout(() => d4.break(), 300);
  setTimeout(() => d1.setOpen(true), 100);
  void d2;
  for (let i = 0; i < 4; i++) { wallBlock(-2 + i * 1.5, -4); add(createWallTorch(), -2 + i * 1.5, -3.5); }
  const kinds = ['bones', 'rubble', 'mushrooms', 'stalagmite', 'crystals', 'candles'] as const;
  kinds.forEach((k, i) => { add(createClutter(k, i + 1), -5 + i * 1.6, 2.5); add(createClutter(k, i + 11), -5 + i * 1.6, 3.6); });
  dist = 16; look.set(-1, 0.4, 0);
}

scene.fog = new THREE.Fog(0x07060a, dist * 1.2, dist * 2.6);
const az = Math.PI / 4, el = (50 * Math.PI) / 180;
camera.position.set(look.x + Math.sin(az) * Math.cos(el) * dist, look.y + Math.sin(el) * dist, look.z + Math.cos(az) * Math.cos(el) * dist);
camera.lookAt(look);
document.getElementById('info')!.textContent = `${hash} — ${props.length} props, ${renderer.info.render.calls} calls`;

const clock = new THREE.Clock();
let trigT = 0;
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;
  trigT -= dt;
  if (trigT <= 0) { trigT = 1.6; for (const tm of triggered) tm.trigger(); }
  for (const pm of props) pm.update(dt, t);
  renderer.render(scene, camera);
  document.getElementById('info')!.textContent = `${hash} — ${props.length} props, ${renderer.info.render.calls} draw calls, ${renderer.info.render.triangles} tris`;
  requestAnimationFrame(frame);
}
frame();
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
(window as unknown as { __trigger: () => void }).__trigger = () => { for (const tm of triggered) tm.trigger(); };
