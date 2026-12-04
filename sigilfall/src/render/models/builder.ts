/**
 * RigBuilder: assembles a miniature from primitives. Parts are painted with vertex colours
 * (with a baked top-light gradient for a hand-painted look) and merged per bone and per
 * material so each character costs only a handful of draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { glowMaterial, miniMaterial } from '../materials';

export type PartKind = 'body' | 'glow' | 'ghost' | 'add';

export interface PartOpts {
  pos?: [number, number, number];
  rot?: [number, number, number];
  scl?: [number, number, number] | number;
  kind?: PartKind;
  /** strength of the baked top-light (0 = flat) */
  shade?: number;
  /** vertical gradient: bottom darkened by this fraction */
  grad?: number;
}

const tmpColor = new THREE.Color();
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpV = new THREE.Vector3();
const tmpS = new THREE.Vector3();

// ------------------------------------------------------------------ primitive helpers
export const G = {
  box: (w: number, h: number, d: number, r = 0.25) => {
    const rad = Math.min(w, h, d) * r;
    return rad > 0.004 ? new RoundedBoxGeometry(w, h, d, 2, rad) : new THREE.BoxGeometry(w, h, d);
  },
  sphere: (r: number, ws = 12, hs = 9) => new THREE.SphereGeometry(r, ws, hs),
  /** open-faced shell (helmets, hoods): `gap` radians left open at the front (+Z), covering from the top down to `down`*PI */
  shell: (r: number, gap: number, down = 0.6, ws = 16) => new THREE.SphereGeometry(r, ws, 10, Math.PI / 2 + gap / 2, Math.PI * 2 - gap, 0, Math.PI * down),
  hemi: (r: number, ws = 12) => new THREE.SphereGeometry(r, ws, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  capsule: (r: number, len: number, seg = 8) => new THREE.CapsuleGeometry(r, len, 3, seg),
  cyl: (rt: number, rb: number, h: number, seg = 10, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open),
  cone: (r: number, h: number, seg = 8) => new THREE.ConeGeometry(r, h, seg),
  torus: (R: number, r: number, rs = 6, ts = 16, arc = Math.PI * 2) => new THREE.TorusGeometry(R, r, rs, ts, arc),
  oct: (r: number) => new THREE.OctahedronGeometry(r, 0),
  ico: (r: number, d = 0) => new THREE.IcosahedronGeometry(r, d),
  lathe: (pts: Array<[number, number]>, seg = 12) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg),
  /** extrude a 2D outline (x,y) to thickness `depth`, centred on z */
  shape: (pts: Array<[number, number]>, depth: number, bevel = 0.01) => {
    const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 6 });
    g.translate(0, 0, -depth / 2);
    return g;
  },
  /** tapered tube along a polyline (horns, tails, tentacles) */
  taper: (path: Array<[number, number, number]>, r0: number, r1: number, radial = 7) => {
    const pts = path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const segs = Math.max(4, path.length * 3);
    const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
    // scale ring radii along the length
    const pos = g.attributes.position as THREE.BufferAttribute;
    const center = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      curve.getPointAt(t, center);
      const r = r0 + (r1 - r0) * t;
      for (let j = 0; j <= radial; j++) {
        const idx = i * (radial + 1) + j;
        tmpV.fromBufferAttribute(pos, idx).sub(center).multiplyScalar(r).add(center);
        pos.setXYZ(idx, tmpV.x, tmpV.y, tmpV.z);
      }
    }
    g.computeVertexNormals();
    // cap the thick end
    return g;
  },
};

interface Bucket {
  body: THREE.BufferGeometry[];
  glow: THREE.BufferGeometry[];
  ghost: THREE.BufferGeometry[];
  add: THREE.BufferGeometry[];
}

export class RigBuilder {
  readonly root = new THREE.Group();
  readonly bones: Record<string, THREE.Object3D> = {};
  private buckets = new Map<string, Bucket>();

  constructor() {
    this.bones.root = this.root;
  }

  bone(name: string, parent: string, pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0]): THREE.Object3D {
    const b = new THREE.Group();
    b.name = name;
    b.position.set(...pos);
    b.rotation.set(...rot);
    (this.bones[parent] ?? this.root).add(b);
    this.bones[name] = b;
    return b;
  }

  has(name: string): boolean {
    return !!this.bones[name];
  }

  /** Add a primitive to `bone`, painted `color`. */
  add(bone: string, geom: THREE.BufferGeometry, color: number, o: PartOpts = {}): void {
    let g = geom.index ? geom.toNonIndexed() : geom;
    if (g !== geom) geom.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const s = o.scl === undefined ? [1, 1, 1] : typeof o.scl === 'number' ? [o.scl, o.scl, o.scl] : o.scl;
    tmpE.set(...(o.rot ?? [0, 0, 0]));
    tmpQ.setFromEuler(tmpE);
    tmpV.set(...(o.pos ?? [0, 0, 0]));
    tmpS.set(s[0], s[1], s[2]);
    tmpM.compose(tmpV, tmpQ, tmpS);
    g.applyMatrix4(tmpM);

    // paint
    const kind = o.kind ?? 'body';
    const shade = o.shade ?? (kind === 'body' || kind === 'ghost' ? 0.28 : 0);
    const grad = o.grad ?? (kind === 'body' ? 0.12 : 0);
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    const hgt = Math.max(1e-4, bb.max.y - bb.min.y);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nor = g.attributes.normal as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    tmpColor.setHex(color);
    if (kind === 'add') tmpColor.multiplyScalar(0.42);
    for (let i = 0; i < pos.count; i++) {
      const ny = nor.getY(i);
      const yt = (pos.getY(i) - bb.min.y) / hgt;
      const f = (1 - shade * 0.5 + shade * 0.5 * ny) * (1 - grad + grad * yt);
      cols[i * 3] = tmpColor.r * f;
      cols[i * 3 + 1] = tmpColor.g * f;
      cols[i * 3 + 2] = tmpColor.b * f;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    let b = this.buckets.get(bone);
    if (!b) {
      b = { body: [], glow: [], ghost: [], add: [] };
      this.buckets.set(bone, b);
    }
    b[kind].push(g);
  }

  /** Mirror helper: adds a part on both sides (x and -x, mirrored rotation). */
  addPair(boneL: string, boneR: string, geomFactory: () => THREE.BufferGeometry, color: number, o: PartOpts = {}): void {
    this.add(boneL, geomFactory(), color, o);
    const p = o.pos ?? [0, 0, 0];
    const r = o.rot ?? [0, 0, 0];
    this.add(boneR, geomFactory(), color, { ...o, pos: [-p[0], p[1], p[2]], rot: [r[0], -r[1], -r[2]] });
  }

  /** Merge all parts into meshes. Returns the materials so the owner can animate them. */
  finalize(opts: { rim?: number; ghostOpacity?: number } = {}): ModelMaterials {
    const mats: ModelMaterials = {
      body: miniMaterial({ rim: opts.rim }),
      ghost: miniMaterial({ rim: 0xb9f7ff, rimStr: 0.8, transparent: true, opacity: opts.ghostOpacity ?? 0.62 }),
      glow: glowMaterial(false),
      add: glowMaterial(true),
    };
    mats.ghost.depthWrite = false;
    for (const [bone, b] of this.buckets) {
      const parent = this.bones[bone] ?? this.root;
      for (const kind of ['body', 'ghost', 'glow', 'add'] as const) {
        if (!b[kind].length) continue;
        const merged = b[kind].length === 1 ? b[kind][0] : mergeGeometries(b[kind], false);
        b[kind].forEach((g) => g !== merged && g.dispose());
        if (!merged) continue;
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, mats[kind]);
        mesh.castShadow = kind === 'body';
        mesh.receiveShadow = false;
        mesh.renderOrder = kind === 'ghost' ? 2 : kind === 'add' ? 3 : 0;
        mesh.name = `${bone}:${kind}`;
        parent.add(mesh);
      }
    }
    this.buckets.clear();
    return mats;
  }
}

export interface ModelMaterials {
  body: ReturnType<typeof miniMaterial>;
  ghost: ReturnType<typeof miniMaterial>;
  glow: THREE.MeshBasicMaterial;
  add: THREE.MeshBasicMaterial;
}

/** Lighten/darken a hex colour. */
export function shadeHex(hex: number, f: number): number {
  tmpColor.setHex(hex);
  if (f >= 0) tmpColor.lerp(new THREE.Color(1, 1, 1), f);
  else tmpColor.multiplyScalar(1 + f);
  return tmpColor.getHex();
}
