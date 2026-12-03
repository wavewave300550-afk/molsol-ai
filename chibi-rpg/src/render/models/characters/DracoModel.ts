import * as THREE from 'three';
import { blobShadow, outlineMaterial, paint, place, setOutlinesVisible, toonMaterial } from '../../materials';
import type { UnitModel } from '../PlaceholderModel';
import { Blinker, box, capsule, cone, cyl, disposeGeometries, faceDecal, glowTexture, hemArc, lathe, part, sphere, taperedTube, torus } from '../kit';

/**
 * Draco — chibi model built from the reference art:
 * spiky red hair, dark curved horns with gold bands, pointed ears with gold
 * earrings, amber eyes and a fanged grin, red bat-like dragon wings with an
 * orange membrane and gold claws, red scales on shoulders and legs, a long
 * scaled tail with a cream belly and spikes, clawed dragon feet, an open
 * black vest with gold trim, red sash with a gold ornament and tassel, baggy
 * black pants with red panels, fingerless gloves, and a flame in his hand.
 *
 * Rig controls (0..1 unless noted):
 *   spread   wings open wide
 *   flap     extra wing beat strength (0 = idle beat)
 *   claw     flame hand swipes forward
 *   cast     both arms raised
 *   flame    flame size boost (0 = idle, 1 = big)
 *   roar     head thrown back
 *   whip     tail lashes harder
 *   slump    head, wings and arms drop (defeat)
 */

const C = {
  skin: '#ffe1cf',
  hair: '#dc3a2e',
  hairDark: '#a8231f',
  hairLight: '#ff6a4c',
  horn: '#5c1d27',
  hornLight: '#7a2a33',
  gold: '#ecb84a',
  vest: '#2b2234',
  pants: '#2e2537',
  sash: '#c4262e',
  panel: '#ff8a3a',
  scale: '#d8392f',
  scaleDark: '#a8262a',
  belly: '#f6dcc0',
  claw: '#3a2229',
  wingBone: '#a32329',
  membraneIn: '#c92c2c',
  membraneOut: '#ff9c3e',
  spike: '#ff6d3a',
};

const HEAD_C = new THREE.Vector3(0, 0.86, 0);
const HEAD_R = 0.36;
const NECK = new THREE.Vector3(0, 0.6, 0);
const TAIL_SEGMENTS = 7;

function wingGeometry(): { bones: THREE.BufferGeometry[]; membrane: THREE.BufferGeometry } {
  // right wing in its local frame: root at origin, extends to +x, membrane in the z = -0.02 plane
  const W = new THREE.Vector3(0.3, 0.27, 0);
  const tips = [new THREE.Vector3(0.62, 0.38, -0.02), new THREE.Vector3(0.7, 0.1, -0.02), new THREE.Vector3(0.52, -0.17, -0.02), new THREE.Vector3(0.22, -0.2, -0.01)];
  const bones: THREE.BufferGeometry[] = [];
  bones.push(paint(taperedTube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.14, 0.17, 0.01), W], 0.034, 0.024, 10, 8), C.wingBone));
  for (const tip of tips) {
    const mid = W.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.025, 0));
    bones.push(paint(taperedTube([W, mid, tip], 0.02, 0.007, 8, 6), C.wingBone));
  }
  // gold claw on the wrist joint
  bones.push(paint(taperedTube([W.clone(), W.clone().add(new THREE.Vector3(-0.02, 0.07, 0.01)), W.clone().add(new THREE.Vector3(-0.07, 0.1, 0.02))], 0.022, 0.004, 8, 6), C.gold));

  // membrane: scalloped edges between finger tips
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.02);
  shape.lineTo(W.x, W.y);
  shape.lineTo(tips[0].x, tips[0].y);
  const scallop = (a: THREE.Vector3, b: THREE.Vector3) => {
    const m = a.clone().lerp(b, 0.5).lerp(W, 0.28);
    shape.quadraticCurveTo(m.x, m.y, b.x, b.y);
  };
  scallop(tips[0], tips[1]);
  scallop(tips[1], tips[2]);
  scallop(tips[2], tips[3]);
  const back = new THREE.Vector3(0.0, -0.05, 0);
  const m = tips[3].clone().lerp(back, 0.5).lerp(W, 0.2);
  shape.quadraticCurveTo(m.x, m.y, back.x, back.y);
  shape.lineTo(0, 0.02);
  const membrane = new THREE.ShapeGeometry(shape, 10);
  membrane.translate(0, 0, -0.012);
  // gradient: deep red near the arm, orange towards the edge
  const pos = membrane.getAttribute('position');
  const cols = new Float32Array(pos.count * 3);
  const cin = new THREE.Color(C.membraneIn);
  const cout = new THREE.Color(C.membraneOut);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const d = Math.hypot(pos.getX(i) - W.x * 0.6, pos.getY(i) - W.y * 0.9);
    tmp.copy(cin).lerp(cout, THREE.MathUtils.clamp((d - 0.08) / 0.4, 0, 1));
    cols.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  membrane.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  membrane.deleteAttribute('uv');
  return { bones, membrane };
}

export function buildDracoModel(opts: { outlines: boolean; scale?: number }): UnitModel {
  const mat = toonMaterial({ vertexColors: true });
  const membraneMat = toonMaterial({ vertexColors: true });
  membraneMat.side = THREE.DoubleSide;
  const outline = outlineMaterial(0x4a2a3a, 0.016);
  const thin = outlineMaterial(0x4a2a3a, 0.009);

  const root = new THREE.Group();
  const action = new THREE.Group();
  const idle = new THREE.Group();
  root.add(action);
  action.add(idle);

  // ---------------------------------------------------------------- body
  const body: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const x = s * 0.1;
    // clawed dragon foot
    body.push(paint(place(sphere(0.088, 12, 8), [x, 0.048, 0.03], [0, 0, 0], [1, 0.66, 1.38]), C.scale));
    for (const dx of [-0.04, 0, 0.04]) body.push(paint(place(cone(0.017, 0.07, 6), [x + dx, 0.03, 0.15], [Math.PI / 2, 0, 0]), C.claw));
    body.push(paint(place(cone(0.016, 0.05, 6), [x, 0.05, -0.08], [-Math.PI / 2 - 0.4, 0, 0]), C.claw));
    // scaled shin + black wrap + gold band
    body.push(paint(place(capsule(0.058, 0.06), [x, 0.13, 0]), C.scale));
    for (let i = 0; i < 3; i++) body.push(paint(place(sphere(0.026, 6, 4), [x + s * 0.02, 0.1 + i * 0.035, 0.05], [0, 0, 0], [1, 0.7, 0.5]), C.scaleDark));
    body.push(paint(place(torus(0.062, 0.016, 6, 14), [x, 0.165, 0], [Math.PI / 2, 0, 0]), C.vest));
    body.push(paint(place(torus(0.064, 0.007, 6, 14), [x, 0.183, 0], [Math.PI / 2, 0, 0]), C.gold));
    // baggy pants leg
    body.push(paint(place(sphere(0.118, 14, 10), [x, 0.25, 0], [0, 0, 0], [0.95, 1.08, 1]), C.pants));
  }
  // hips
  body.push(paint(lathe([[0, 0.26], [0.19, 0.26], [0.212, 0.31], [0.2, 0.36], [0, 0.37]], 18), C.pants));
  // bare torso
  body.push(paint(lathe([[0, 0.34], [0.188, 0.34], [0.18, 0.42], [0.152, 0.51], [0.11, 0.56], [0, 0.57]], 18), C.skin));
  // open vest (front gap) + gold trim on the edges
  const vestStart = 0.5;
  const vestLen = Math.PI * 2 - 1.0;
  body.push(paint(lathe([[0.2, 0.35], [0.205, 0.42], [0.175, 0.5], [0.135, 0.555], [0.125, 0.575]], 20, vestStart, vestLen), C.vest));
  body.push(paint(hemArc(0.2, 0.011, 0.352, vestStart, vestLen), C.gold));
  for (const s of [-1, 1]) {
    body.push(paint(place(capsule(0.011, 0.19), [s * 0.093, 0.46, 0.165], [-0.28, 0, s * -0.12]), C.gold));
  }
  // high collar behind the neck
  const colStart = Math.PI - 1.35;
  body.push(paint(lathe([[0.12, 0.555], [0.125, 0.6], [0.14, 0.655]], 16, colStart, 2.7), C.vest));
  body.push(paint(hemArc(0.14, 0.01, 0.655, colStart, 2.7, 16), C.gold));
  // sash with gold ornament and tassel
  body.push(paint(place(torus(0.2, 0.04, 8, 22), [0, 0.34, 0], [Math.PI / 2, 0, 0]), C.sash));
  body.push(paint(place(new THREE.OctahedronGeometry(0.04, 0), [0, 0.34, 0.235], [0, 0, 0], [1, 1.2, 0.5]), C.gold));
  body.push(paint(place(cyl(0.008, 0.008, 0.1, 6), [0, 0.27, 0.235]), C.sash));
  body.push(paint(place(cone(0.024, 0.06, 8), [0, 0.2, 0.235]), C.sash));
  // red / orange panels hanging from the sash
  body.push(paint(place(box(0.1, 0.17, 0.016), [0.07, 0.23, 0.2], [-0.12, -0.25, 0]), C.sash));
  body.push(paint(place(box(0.08, 0.13, 0.018), [0.07, 0.235, 0.205], [-0.12, -0.25, 0]), C.panel));
  body.push(paint(place(box(0.1, 0.018, 0.02), [0.07, 0.15, 0.21], [-0.12, -0.25, 0]), C.gold));
  body.push(paint(place(box(0.08, 0.15, 0.016), [-0.16, 0.24, 0.12], [-0.1, 0.9, 0.1]), C.panel));
  // neck + wing root on the back
  body.push(paint(place(cyl(0.06, 0.07, 0.1, 10), [0, 0.575, 0]), C.skin));
  body.push(paint(place(sphere(0.07, 10, 8), [0, 0.5, -0.16], [0, 0, 0], [1.6, 1, 0.7]), C.scale));
  const bodyMesh = part(body, mat, outline);

  // ---------------------------------------------------------------- head
  const head = new THREE.Group();
  head.position.copy(NECK);
  const c = HEAD_C.clone().sub(NECK);
  const hg: THREE.BufferGeometry[] = [];
  hg.push(paint(place(sphere(HEAD_R, 22, 18), c.toArray(), [0, 0, 0], [1.04, 0.95, 1]), C.skin));
  hg.push(paint(place(new THREE.SphereGeometry(HEAD_R * 1.08, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.56), [c.x, c.y + 0.012, c.z - 0.035], [-0.42, 0, 0]), C.hair));
  hg.push(paint(place(sphere(HEAD_R * 0.95, 18, 12), [c.x, c.y - 0.06, c.z - 0.1], [0, 0, 0], [1.08, 0.9, 0.85]), C.hair));
  // spiky locks all around, swept up and back: [yaw from front (deg), elevation (deg), length, colour]
  const spikes: Array<[number, number, number, string]> = [
    [180, 18, 0.27, C.hair],
    [150, 34, 0.3, C.hairDark],
    [-150, 34, 0.3, C.hair],
    [115, 48, 0.27, C.hair],
    [-115, 48, 0.27, C.hairDark],
    [180, 52, 0.3, C.hair],
    [80, 28, 0.22, C.hairLight],
    [-80, 28, 0.22, C.hair],
    [55, 62, 0.25, C.hairLight],
    [-55, 62, 0.25, C.hair],
    [0, 78, 0.27, C.hairLight],
    [130, 2, 0.23, C.hairDark],
    [-130, 2, 0.23, C.hairDark],
    [165, -12, 0.2, C.hair],
    [-165, -12, 0.2, C.hair],
    [25, 52, 0.22, C.hair],
    [-25, 52, 0.22, C.hairLight],
  ];
  const up = new THREE.Vector3(0, 1, 0);
  const sweep = new THREE.Vector3(0, 0.35, -0.45);
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  for (const [yaw, elev, len, col] of spikes) {
    const ya = THREE.MathUtils.degToRad(yaw);
    const el = THREE.MathUtils.degToRad(elev);
    const d = new THREE.Vector3(Math.sin(ya) * Math.cos(el), Math.sin(el), Math.cos(ya) * Math.cos(el));
    const tip = d.clone().add(sweep).normalize();
    quat.setFromUnitVectors(up, tip);
    euler.setFromQuaternion(quat);
    const at = c.clone().addScaledVector(d, HEAD_R * 0.98).addScaledVector(tip, len * 0.32);
    hg.push(paint(place(cone(0.085, len, 6), at.toArray(), [euler.x, euler.y, euler.z], [1, 1, 0.7]), col));
  }
  // messy spiky bangs hanging over the forehead: [x, y, z, tilt x, tilt z, length]
  const bangs: Array<[number, number, number, number, number, number]> = [
    [-0.24, 0.1, 0.22, 2.55, -0.65, 0.22],
    [-0.15, 0.13, 0.28, 2.7, -0.35, 0.25],
    [-0.05, 0.15, 0.3, 2.85, -0.05, 0.28],
    [0.04, 0.16, 0.3, 2.8, 0.2, 0.22],
    [0.13, 0.14, 0.29, 2.72, 0.42, 0.26],
    [0.23, 0.1, 0.23, 2.55, 0.7, 0.22],
  ];
  for (const [x, y, , rx, rz, len] of bangs) {
    // sit on the head surface (head is scaled 1.04 x 0.95 x 1) so the locks stand out from the forehead
    const z = Math.sqrt(Math.max(0, HEAD_R * HEAD_R - (x / 1.04) ** 2 - (y / 0.95) ** 2)) + 0.012;
    hg.push(paint(place(cone(0.064, len, 5), [c.x + x, c.y + y, c.z + z], [rx, 0, rz], [1, 1, 0.55]), x < 0 ? C.hair : C.hairLight));
  }
  // a couple of locks flicking up at the hairline
  hg.push(paint(place(cone(0.05, 0.16, 5), [c.x - 0.09, c.y + 0.3, c.z + 0.2], [0.55, 0, 0.35], [1, 1, 0.6]), C.hairLight));
  hg.push(paint(place(cone(0.05, 0.14, 5), [c.x + 0.1, c.y + 0.31, c.z + 0.19], [0.6, 0, -0.45], [1, 1, 0.6]), C.hair));
  for (const s of [-1, 1]) {
    // side locks
    hg.push(paint(place(cone(0.06, 0.2, 6), [c.x + s * 0.3, c.y - 0.12, c.z + 0.07], [Math.PI + 0.1, 0, s * -0.15], [1, 1, 0.7]), C.hairDark));
    // pointed ears + gold earrings
    hg.push(paint(place(cone(0.05, 0.17, 6), [c.x + s * 0.37, c.y - 0.01, c.z - 0.01], [0, 0, s * -(Math.PI / 2 - 0.45)], [1, 1, 0.45]), C.skin));
    hg.push(paint(place(torus(0.02, 0.006, 6, 10), [c.x + s * 0.355, c.y - 0.095, c.z + 0.03], [0, Math.PI / 2, 0]), C.gold));
    hg.push(paint(place(sphere(0.014, 6, 4), [c.x + s * 0.355, c.y - 0.125, c.z + 0.03]), C.gold));
    // curved horns with gold bands
    const b = new THREE.Vector3(c.x + s * 0.17, c.y + 0.25, c.z - 0.02);
    hg.push(
      paint(
        taperedTube(
          [b, b.clone().add(new THREE.Vector3(s * 0.06, 0.12, -0.03)), b.clone().add(new THREE.Vector3(s * 0.12, 0.2, -0.13)), b.clone().add(new THREE.Vector3(s * 0.13, 0.2, -0.26)), b.clone().add(new THREE.Vector3(s * 0.1, 0.15, -0.33))],
          0.058,
          0.008,
          16,
          8,
        ),
        C.horn,
      ),
    );
    hg.push(paint(place(torus(0.053, 0.012, 6, 14), b.clone().add(new THREE.Vector3(s * 0.025, 0.05, -0.01)).toArray(), [Math.PI / 2 - 0.3, 0, s * -0.35]), C.gold));
    hg.push(paint(place(torus(0.043, 0.01, 6, 14), b.clone().add(new THREE.Vector3(s * 0.065, 0.12, -0.04)).toArray(), [Math.PI / 2 - 0.7, 0, s * -0.5]), C.gold));
  }
  head.add(part(hg, mat, outline));
  const face = faceDecal(c, HEAD_R, '#f2a11c', 'sharp', { mouth: 'fang', brows: C.hairDark, browShape: 'bold' });
  head.add(face.mesh);

  // ---------------------------------------------------------------- arms
  const makeArm = (s: number) => {
    const g = new THREE.Group();
    g.position.set(s * 0.2, 0.49, 0.02);
    const ag: THREE.BufferGeometry[] = [];
    ag.push(paint(place(capsule(0.056, 0.1), [s * 0.02, -0.08, 0], [0, 0, s * 0.18]), C.skin));
    // red scales on the shoulder
    for (let row = 0; row < 3; row++) {
      for (let k = 0; k < 3 - (row === 2 ? 1 : 0); k++) {
        const z = (k - (row === 2 ? 0.5 : 1)) * 0.034;
        ag.push(paint(place(sphere(0.03, 8, 6), [s * (0.058 - row * 0.004), 0.005 - row * 0.036, z], [0, 0, s * 0.18], [0.42, 1.15, 0.95]), row === 0 ? C.scale : row === 1 ? C.scale : C.scaleDark));
      }
    }
    // gold arm ring under the scales
    ag.push(paint(place(torus(0.058, 0.008, 6, 14), [s * 0.026, -0.105, 0.003], [Math.PI / 2, 0, s * 0.18]), C.gold));
    // black bracer with gold cuffs, skin hand with dark claws
    ag.push(paint(place(cyl(0.056, 0.05, 0.09, 12), [s * 0.04, -0.175, 0.005], [0, 0, s * 0.18]), C.vest));
    ag.push(paint(place(torus(0.057, 0.01, 6, 14), [s * 0.033, -0.135, 0.005], [Math.PI / 2, 0, s * 0.18]), C.gold));
    ag.push(paint(place(torus(0.05, 0.01, 6, 14), [s * 0.05, -0.215, 0.005], [Math.PI / 2, 0, s * 0.18]), C.gold));
    ag.push(paint(place(sphere(0.052, 12, 8), [s * 0.055, -0.25, 0.01]), C.skin));
    for (const dx of [-0.025, 0, 0.025]) ag.push(paint(place(cone(0.008, 0.03, 5), [s * 0.055 + dx, -0.29, 0.03], [Math.PI - 0.5, 0, 0]), C.claw));
    g.add(part(ag, mat, outline));
    return g;
  };
  const armFlame = makeArm(-1); // near side in battle
  const armFree = makeArm(1);

  // flame in the near hand: layered additive sprites
  const flame = new THREE.Group();
  flame.position.set(-0.07, -0.24, 0.12);
  const flameMats = [
    new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff5a2a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffa83a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff0b0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  ];
  const flameSprites = flameMats.map((m, i) => {
    const sp = new THREE.Sprite(m);
    sp.scale.setScalar([0.24, 0.17, 0.09][i]);
    sp.renderOrder = 3;
    flame.add(sp);
    return sp;
  });
  armFlame.add(flame);

  // ---------------------------------------------------------------- wings
  const wg = wingGeometry();
  const wings: Array<{ pivot: THREE.Group; s: number }> = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.09, 0.52, -0.17);
    const inner = new THREE.Group();
    inner.scale.x = s;
    inner.add(part(wg.bones.map((g) => g.clone()), mat, thin));
    const mem = new THREE.Mesh(wg.membrane.clone(), membraneMat);
    inner.add(mem);
    pivot.add(inner);
    wings.push({ pivot, s });
  }
  for (const g of wg.bones) g.dispose();
  wg.membrane.dispose();

  // ---------------------------------------------------------------- tail (chain of joints)
  const tailRoot = new THREE.Group();
  tailRoot.position.set(0, 0.27, -0.17);
  const joints: THREE.Group[] = [];
  let parent: THREE.Group = tailRoot;
  for (let i = 0; i < TAIL_SEGMENTS; i++) {
    const k = i / (TAIL_SEGMENTS - 1);
    const r = THREE.MathUtils.lerp(0.085, 0.035, k);
    const len = THREE.MathUtils.lerp(0.13, 0.09, k);
    const j = new THREE.Group();
    if (i > 0) j.position.set(0, 0, -joints[i - 1].userData.len);
    j.userData.len = len;
    const sg: THREE.BufferGeometry[] = [];
    sg.push(paint(place(sphere(r, 12, 8), [0, 0, -len * 0.5], [0, 0, 0], [1, 0.92, (len / r) * 0.85]), i % 2 ? C.scaleDark : C.scale));
    sg.push(paint(place(sphere(r * 0.8, 10, 6), [0, -r * 0.35, -len * 0.5], [0, 0, 0], [1, 0.7, (len / r) * 0.85]), C.belly));
    sg.push(paint(place(cone(r * 0.45, r * 1.3, 4), [0, r * 0.95, -len * 0.45], [-0.6, 0, 0], [0.4, 1, 1]), C.spike));
    if (i === TAIL_SEGMENTS - 1) {
      // spade tip with spikes
      sg.push(paint(place(new THREE.OctahedronGeometry(0.075, 0), [0, 0.01, -len - 0.05], [0, 0, 0], [1, 0.45, 1.3]), C.spike));
      for (const s of [-1, 1]) sg.push(paint(place(cone(0.02, 0.08, 5), [s * 0.06, 0.01, -len - 0.02], [-Math.PI / 2, 0, 0], [1, 1, 0.6]), C.scale));
    }
    j.add(part(sg, mat, thin));
    parent.add(j);
    joints.push(j);
    parent = j;
  }
  // base curl: out and down, then curling up at the tip
  const baseCurl = [-0.55, -0.15, 0.2, 0.35, 0.45, 0.45, 0.35];

  idle.add(bodyMesh, head, armFlame, armFree, tailRoot, ...wings.map((w) => w.pivot));
  const shadow = blobShadow(0.42 * 1.25);
  root.add(shadow);
  const scale = opts.scale ?? 1;
  root.scale.setScalar(scale);
  setOutlinesVisible(root, opts.outlines);

  const blinker = new Blinker();
  const phase = Math.random() * Math.PI * 2;
  const rig: Record<string, number> = { spread: 0, flap: 0, claw: 0, cast: 0, flame: 0, roar: 0, whip: 0, slump: 0 };
  let flapPhase = 0;
  const allMats: THREE.Material[] = [mat, membraneMat, face.material, ...flameMats];

  return {
    root,
    action,
    height: 1.3 * scale,
    radius: 0.4 * scale,
    charId: 'draco',
    rig,
    update(time: number, dt: number) {
      const t = time + phase;
      const k = Math.sin(t * 2.6);
      const slump = rig.slump;
      idle.position.y = Math.max(0, k) * 0.012 * (1 - slump);
      head.rotation.z = Math.sin(t * 1.3) * 0.04;
      head.rotation.x = slump * 0.5 - rig.roar * 0.4;
      head.position.y = NECK.y + k * 0.008;

      // arms
      const rest = 0.18 + Math.sin(t * 2.6) * 0.04;
      armFlame.rotation.x = -0.55 * (1 - rig.claw) * (1 - rig.cast) * (1 - slump) - 1.7 * rig.claw - 0.3 * rig.cast + slump * 0.2;
      armFlame.rotation.z = -rest - 2.3 * rig.cast + 0.4 * rig.claw - 0.25 * (1 - rig.claw) * (1 - slump);
      armFree.rotation.x = 0.4 * rig.claw + slump * 0.2;
      armFree.rotation.z = rest + 2.3 * rig.cast + 0.3 * rig.claw;

      // flame flicker
      const boost = 1 + rig.flame * 1.6;
      flameSprites.forEach((sp, i) => {
        const base = [0.24, 0.17, 0.09][i];
        const f = 1 + Math.sin(t * (9 + i * 3)) * 0.08 + Math.sin(t * 23 + i) * 0.05;
        sp.scale.set(base * boost * f, base * boost * f * 1.25, 1);
        sp.position.y = 0.03 + i * 0.012 + Math.sin(t * 7 + i) * 0.006;
      });
      flame.visible = slump < 0.5;

      // wings: idle beat + spread + flapping
      const speed = 2.2 + rig.flap * 7;
      flapPhase += dt * speed;
      const beat = Math.sin(flapPhase) * (0.1 + rig.flap * 0.55);
      for (const w of wings) {
        const yaw = THREE.MathUtils.lerp(0.75, 0.05, rig.spread) - slump * 0.2;
        w.pivot.rotation.set(-0.15 + rig.spread * 0.15 + slump * 0.5, w.s * yaw, w.s * (0.12 + beat + rig.spread * 0.25 - slump * 0.6));
      }

      // tail sway (travelling wave down the chain)
      const amp = 0.16 + rig.whip * 0.35;
      joints.forEach((j, i) => {
        j.rotation.y = Math.sin(t * 1.7 - i * 0.55) * amp * (0.4 + i * 0.12);
        j.rotation.x = baseCurl[i] * (1 - slump * 0.6) + Math.sin(t * 1.3 - i * 0.4) * 0.04;
      });

      blinker.closed = slump > 0.6;
      blinker.update(dt, face.texture);
    },
    setFlash(k: number) {
      mat.emissive.setRGB(k * 0.9, k * 0.85, k * 0.9);
      membraneMat.emissive.setRGB(k * 0.9, k * 0.85, k * 0.9);
    },
    setOpacity(k: number) {
      const transparent = k < 1;
      for (const m of [mat, membraneMat]) {
        if (m.transparent !== transparent) {
          m.transparent = transparent;
          m.needsUpdate = true;
        }
      }
      for (const m of allMats) m.opacity = k;
      (shadow.material as THREE.MeshBasicMaterial).opacity = k;
      root.traverse((o) => {
        if (o.userData.outline) o.visible = k > 0.95 && opts.outlines;
      });
    },
    setSwing(k: number) {
      rig.claw = k;
    },
    dispose() {
      disposeGeometries(root);
      for (const m of [mat, membraneMat, face.material, ...flameMats]) m.dispose();
      face.texture.dispose();
      (shadow.material as THREE.Material).dispose();
    },
  };
}
