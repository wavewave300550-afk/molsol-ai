/**
 * RigBuilder: assembles a miniature from sculpted parts. Parts are painted with vertex
 * colours and tagged with a surface preset (roughness / metalness / emissive / class, packed
 * into a Uint8 `surf` attribute) so ONE PBR material per model covers cloth, skin, hair,
 * leather, metal and gems.
 *
 * Two assembly modes:
 *  - finalize():        static props (environments, menus) — parts merged per bone & kind and
 *                       parented to their bone (the original behaviour).
 *  - finalizeSkinned(): characters — every part becomes part of ONE SkinnedMesh per kind
 *                       (body / additive / ghost), rigidly or smoothly weighted to the bones.
 *                       That keeps a whole hero at a handful of draw calls and lets elbows,
 *                       knees, capes, hair locks and tails bend smoothly.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { glowMaterial, miniMaterial, SURF_CLASS, type MiniMaterial } from '../materials';

export type PartKind = 'body' | 'glow' | 'ghost' | 'add';

/** Surface presets: [roughness, metalness, class] */
export const MATS = {
  paint: [0.62, 0, SURF_CLASS.generic],
  cloth: [0.84, 0, SURF_CLASS.cloth],
  silk: [0.48, 0, SURF_CLASS.cloth],
  velvet: [0.92, 0, SURF_CLASS.cloth],
  leather: [0.55, 0, SURF_CLASS.generic],
  fur: [0.95, 0, SURF_CLASS.cloth],
  skin: [0.52, 0, SURF_CLASS.skin],
  hair: [0.42, 0, SURF_CLASS.hair],
  metal: [0.3, 1, SURF_CLASS.generic],
  steel: [0.24, 1, SURF_CLASS.generic],
  gold: [0.26, 1, SURF_CLASS.generic],
  darkmetal: [0.38, 0.92, SURF_CLASS.generic],
  dull: [0.5, 0.75, SURF_CLASS.generic],
  gem: [0.08, 0.1, SURF_CLASS.gem],
  glass: [0.05, 0, SURF_CLASS.gem],
  wood: [0.72, 0, SURF_CLASS.generic],
  bone: [0.58, 0, SURF_CLASS.generic],
  stone: [0.86, 0, SURF_CLASS.generic],
  lacquer: [0.2, 0, SURF_CLASS.generic],
  scale: [0.36, 0.15, SURF_CLASS.generic],
  feather: [0.75, 0, SURF_CLASS.cloth],
  paper: [0.9, 0, SURF_CLASS.cloth],
  eye: [0.12, 0, SURF_CLASS.gem],
} as const satisfies Record<string, readonly [number, number, number]>;
export type MatName = keyof typeof MATS;

export interface Chain {
  /** bones along the chain, root first */
  bones: string[];
  /** blend planes between consecutive bones (root space): origin, normal (pointing toward the child), half-width */
  planes: Array<{ o: THREE.Vector3; n: THREE.Vector3; r: number }>;
}

export interface PartOpts {
  pos?: [number, number, number];
  rot?: [number, number, number];
  scl?: [number, number, number] | number;
  kind?: PartKind;
  /** strength of the baked top-light (0 = flat) */
  shade?: number;
  /** vertical gradient: bottom darkened by this fraction */
  grad?: number;
  /** surface preset or explicit [roughness, metalness, class?] */
  mat?: MatName | readonly [number, number, number?];
  /** emissive strength 0..1 (body kind; 'glow' kind implies 1) */
  emit?: number;
  /** skinned mode: smooth weights along a bone chain (root-space planes) */
  chain?: Chain;
  /** skinned mode: arbitrary weights for a root-space position */
  weightFn?: (p: THREE.Vector3) => Array<[string, number]>;
  /** geometry is already in root (model) space instead of bone space */
  world?: boolean;
  /** per-vertex paint override in final (root) space; return a hex colour */
  paint?: (p: THREE.Vector3, n: THREE.Vector3) => number;
}

const tmpColor = new THREE.Color();
const tmpColor2 = new THREE.Color();
const tmpM = new THREE.Matrix4();
const tmpN = new THREE.Matrix3();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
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
  shape: (pts: Array<[number, number]>, depth: number, bevel = 0.01, curveSegments = 6) => {
    const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments });
    g.translate(0, 0, -depth / 2);
    return g;
  },
  /** tapered tube along a polyline (horns, tails, tentacles) */
  taper: (path: Array<[number, number, number]>, r0: number, r1: number, radial = 7) => {
    const pts = path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const segs = Math.max(4, path.length * 3);
    const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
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
    return g;
  },
};

// ------------------------------------------------------------------ parts
interface Part {
  bone: string;
  kind: PartKind;
  /** root-space (skinned) or bone-space (static) positions etc. */
  pos: Float32Array;
  nor: Float32Array;
  col: Float32Array;
  surf: Uint8Array;
  skinI: Uint8Array | null;
  skinW: Uint8Array | null;
  index: Uint32Array;
}

export interface ModelMaterials {
  body: MiniMaterial;
  ghost: MiniMaterial;
  glow: THREE.MeshBasicMaterial;
  add: THREE.MeshBasicMaterial;
}

function smooth01(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export class RigBuilder {
  readonly root = new THREE.Group();
  readonly bones: Record<string, THREE.Object3D> = {};
  private parts: Part[] = [];
  /** set by finalizeSkinned() */
  skeleton: THREE.Skeleton | null = null;
  /** triangle count of the last finalize (stats) */
  triangles = 0;
  drawCalls = 0;
  /** colour multiplier applied to additive parts */
  addDim = 0.42;

  constructor() {
    this.bones.root = this.root;
  }

  bone(name: string, parent: string, pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0]): THREE.Object3D {
    const b = new THREE.Bone();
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

  /** rest-pose matrix: bone space → root space (root must be at identity while building) */
  rest(bone: string): THREE.Matrix4 {
    const b = this.bones[bone] ?? this.root;
    b.updateWorldMatrix(true, false);
    return b.matrixWorld;
  }

  /** root-space rest position of a point given in bone space */
  wpos(bone: string, local: [number, number, number] = [0, 0, 0], out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(...local).applyMatrix4(this.rest(bone));
  }

  /** root-space direction of a bone-space direction */
  wdir(bone: string, local: [number, number, number], out = new THREE.Vector3()): THREE.Vector3 {
    tmpN.setFromMatrix4(this.rest(bone));
    return out.set(...local).applyMatrix3(tmpN).normalize();
  }

  /** Add a geometry to `bone`, painted `color` (null = keep the geometry's own colours). */
  add(bone: string, geom: THREE.BufferGeometry, color: number | null, o: PartOpts = {}): void {
    const kind = o.kind ?? 'body';
    if (!geom.attributes.normal) geom.computeVertexNormals();
    // local transform (pos/rot/scl)
    const s = o.scl === undefined ? [1, 1, 1] : typeof o.scl === 'number' ? [o.scl, o.scl, o.scl] : o.scl;
    tmpE.set(...(o.rot ?? [0, 0, 0]));
    tmpQ.setFromEuler(tmpE);
    tmpV.set(...(o.pos ?? [0, 0, 0]));
    tmpS.set(s[0], s[1], s[2]);
    tmpM.compose(tmpV, tmpQ, tmpS);
    const posA = geom.attributes.position as THREE.BufferAttribute;
    const norA = geom.attributes.normal as THREE.BufferAttribute;
    const colA = geom.attributes.color as THREE.BufferAttribute | undefined;
    const emA = geom.attributes.emit as THREE.BufferAttribute | undefined;
    const n = posA.count;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    tmpN.getNormalMatrix(tmpM);
    for (let i = 0; i < n; i++) {
      tmpV.fromBufferAttribute(posA, i).applyMatrix4(tmpM);
      pos[i * 3] = tmpV.x; pos[i * 3 + 1] = tmpV.y; pos[i * 3 + 2] = tmpV.z;
      tmpV.fromBufferAttribute(norA, i).applyMatrix3(tmpN).normalize();
      nor[i * 3] = tmpV.x; nor[i * 3 + 1] = tmpV.y; nor[i * 3 + 2] = tmpV.z;
    }
    let index: Uint32Array;
    if (geom.index) index = Uint32Array.from(geom.index.array as ArrayLike<number>);
    else {
      index = new Uint32Array(n);
      for (let i = 0; i < n; i++) index[i] = i;
    }
    geom.dispose();
    const part: Part = { bone, kind, pos, nor, col: new Float32Array(n * 3), surf: new Uint8Array(n * 4), skinI: null, skinW: null, index };
    // paint (in bone space for static props, re-done in root space for skinned models)
    (part as Part & { _o: PartOpts; _c: number | null; _src: Float32Array | null })._o = o;
    (part as Part & { _c: number | null })._c = color;
    (part as Part & { _src: Float32Array | null })._src = colA ? Float32Array.from(colA.array as ArrayLike<number>) : null;
    (part as Part & { _emit: Float32Array | null })._emit = emA ? Float32Array.from(emA.array as ArrayLike<number>) : null;
    this.parts.push(part);
  }

  /** Mirror helper: adds a part on both sides (x and -x, mirrored rotation). */
  addPair(boneL: string, boneR: string, geomFactory: () => THREE.BufferGeometry, color: number, o: PartOpts = {}): void {
    this.add(boneL, geomFactory(), color, o);
    const p = o.pos ?? [0, 0, 0];
    const r = o.rot ?? [0, 0, 0];
    this.add(boneR, geomFactory(), color, { ...o, pos: [-p[0], p[1], p[2]], rot: [r[0], -r[1], -r[2]] });
  }

  // ---------------------------------------------------------------- painting
  private paint(part: Part, space: 'local' | 'root'): void {
    const ext = part as Part & { _o: PartOpts; _c: number | null; _src: Float32Array | null };
    const o = ext._o;
    const kind = part.kind;
    const shade = o.shade ?? (kind === 'body' || kind === 'ghost' ? (space === 'root' ? 0.1 : 0.28) : 0);
    const grad = o.grad ?? (kind === 'body' ? (space === 'root' ? 0.1 : 0.12) : 0);
    const n = part.pos.length / 3;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const y = part.pos[i * 3 + 1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const hgt = Math.max(1e-4, maxY - minY);
    const base = ext._c;
    if (base !== null) tmpColor.setHex(base);
    const dim = kind === 'add' ? this.addDim : 1;
    const src = ext._src;
    for (let i = 0; i < n; i++) {
      if (o.paint) {
        tmpV.set(part.pos[i * 3], part.pos[i * 3 + 1], part.pos[i * 3 + 2]);
        tmpV2.set(part.nor[i * 3], part.nor[i * 3 + 1], part.nor[i * 3 + 2]);
        tmpColor2.setHex(o.paint(tmpV, tmpV2));
      } else if (src) tmpColor2.setRGB(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]);
      else tmpColor2.copy(tmpColor);
      const ny = part.nor[i * 3 + 1];
      const yt = (part.pos[i * 3 + 1] - minY) / hgt;
      const f = (1 - shade * 0.5 + shade * 0.5 * ny) * (1 - grad + grad * yt) * dim;
      part.col[i * 3] = tmpColor2.r * f;
      part.col[i * 3 + 1] = tmpColor2.g * f;
      part.col[i * 3 + 2] = tmpColor2.b * f;
    }
    // surface
    const m = o.mat === undefined ? (kind === 'glow' ? MATS.gem : MATS.paint) : typeof o.mat === 'string' ? MATS[o.mat] : o.mat;
    const emit = kind === 'glow' ? 1 : o.emit ?? 0;
    const r = Math.round(Math.min(1, Math.max(0, m[0])) * 255);
    const me = Math.round(Math.min(1, Math.max(0, m[1])) * 255);
    const e = Math.round(Math.min(1, Math.max(0, emit)) * 255);
    const c = m[2] ?? 0;
    const ve = (part as Part & { _emit?: Float32Array | null })._emit;
    for (let i = 0; i < n; i++) {
      part.surf[i * 4] = r;
      part.surf[i * 4 + 1] = me;
      part.surf[i * 4 + 2] = ve ? Math.max(e, Math.round(Math.min(1, Math.max(0, ve[i])) * 255)) : e;
      part.surf[i * 4 + 3] = c;
    }
  }

  // ---------------------------------------------------------------- static assembly
  /** Merge all parts per bone & kind into meshes parented to their bones (props / scenery). */
  finalize(opts: { rim?: number; ghostOpacity?: number; glowBoost?: number } = {}): ModelMaterials {
    const mats = this.makeMats(opts.rim, opts.ghostOpacity, opts.glowBoost ?? 1);
    const groups = new Map<string, Part[]>();
    for (const p of this.parts) {
      this.paint(p, 'local');
      const key = p.bone + '|' + p.kind;
      let l = groups.get(key);
      if (!l) groups.set(key, (l = []));
      l.push(p);
    }
    this.triangles = 0;
    this.drawCalls = 0;
    for (const [key, list] of groups) {
      const [bone, kind] = key.split('|') as [string, PartKind];
      const geo = mergeParts(list, false);
      this.triangles += (geo.index?.count ?? 0) / 3;
      const mesh = new THREE.Mesh(geo, mats[kind]);
      mesh.castShadow = kind === 'body';
      mesh.receiveShadow = false;
      mesh.renderOrder = kind === 'ghost' ? 2 : kind === 'add' ? 3 : 0;
      mesh.name = `${bone}:${kind}`;
      (this.bones[bone] ?? this.root).add(mesh);
      this.drawCalls++;
    }
    this.parts = [];
    return mats;
  }

  private makeMats(rim?: number, ghostOpacity?: number, glowBoost = 1): ModelMaterials {
    const mats: ModelMaterials = {
      body: miniMaterial({ rim }),
      ghost: miniMaterial({ rim: 0xb9f7ff, rimStr: 0.8, ghost: true, opacity: ghostOpacity ?? 0.7 }),
      glow: glowMaterial(false, glowBoost),
      add: glowMaterial(true, glowBoost),
    };
    mats.ghost.depthWrite = false;
    return mats;
  }

  // ---------------------------------------------------------------- skinned assembly
  /**
   * Bake every part into root space, compute skin weights and build one SkinnedMesh per kind
   * (body+glow share the body mesh; glow parts are emissive). Root must be at identity.
   */
  finalizeSkinned(opts: { rim?: number; ghostOpacity?: number; glowBoost?: number; glow?: number } = {}): ModelMaterials {
    const mats = this.makeMats(opts.rim, opts.ghostOpacity, opts.glowBoost ?? 2.2);
    mats.body.userData.u.uGlow.value = opts.glow ?? 3.2;
    mats.ghost.userData.u.uGlow.value = opts.glow ?? 3.2;
    this.root.updateMatrixWorld(true);
    const names = Object.keys(this.bones);
    const boneList = names.map((nm) => this.bones[nm]);
    const idx: Record<string, number> = {};
    names.forEach((nm, i) => (idx[nm] = i));
    const nmat = new THREE.Matrix3();
    const groups: Record<'body' | 'ghost' | 'add', Part[]> = { body: [], ghost: [], add: [] };
    const wv = new THREE.Vector3();
    for (const p of this.parts) {
      const ext = p as Part & { _o: PartOpts };
      const o = ext._o;
      // to root space
      if (!o.world) {
        const M = (this.bones[p.bone] ?? this.root).matrixWorld;
        nmat.getNormalMatrix(M);
        const n = p.pos.length / 3;
        for (let i = 0; i < n; i++) {
          tmpV.set(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]).applyMatrix4(M);
          p.pos[i * 3] = tmpV.x; p.pos[i * 3 + 1] = tmpV.y; p.pos[i * 3 + 2] = tmpV.z;
          tmpV.set(p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2]).applyMatrix3(nmat).normalize();
          p.nor[i * 3] = tmpV.x; p.nor[i * 3 + 1] = tmpV.y; p.nor[i * 3 + 2] = tmpV.z;
        }
      }
      this.paint(p, 'root');
      // weights
      const n = p.pos.length / 3;
      const si = new Uint8Array(n * 4);
      const sw = new Uint8Array(n * 4);
      const own = idx[p.bone] ?? 0;
      if (o.chain) {
        const cb = o.chain.bones.map((b) => idx[b] ?? own);
        const cw = new Array<number>(cb.length).fill(0);
        for (let i = 0; i < n; i++) {
          wv.set(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]);
          let acc = 1;
          for (let k = 0; k < o.chain.planes.length; k++) {
            const pl = o.chain.planes[k];
            const s = smooth01(-pl.r, pl.r, tmpV2.copy(wv).sub(pl.o).dot(pl.n));
            cw[k] = acc * (1 - s);
            acc *= s;
          }
          cw[cb.length - 1] = acc;
          writeWeights(si, sw, i, cb, cw);
        }
      } else if (o.weightFn) {
        for (let i = 0; i < n; i++) {
          wv.set(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]);
          const ws = o.weightFn(wv);
          writeWeights(si, sw, i, ws.map(([b]) => idx[b] ?? own), ws.map(([, w]) => w));
        }
      } else {
        for (let i = 0; i < n; i++) {
          si[i * 4] = own;
          sw[i * 4] = 255;
        }
      }
      p.skinI = si;
      p.skinW = sw;
      const k = p.kind === 'glow' ? 'body' : p.kind;
      groups[k].push(p);
    }
    const skeleton = new THREE.Skeleton(boneList as THREE.Bone[]);
    this.skeleton = skeleton;
    this.triangles = 0;
    this.drawCalls = 0;
    for (const kind of ['body', 'ghost', 'add'] as const) {
      if (!groups[kind].length) continue;
      const geo = mergeParts(groups[kind], true);
      this.triangles += (geo.index?.count ?? 0) / 3;
      const mesh = new THREE.SkinnedMesh(geo, mats[kind]);
      mesh.name = `skin:${kind}`;
      mesh.frustumCulled = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = kind === 'ghost' ? 2 : kind === 'add' ? 3 : 0;
      this.root.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
      if (kind === 'body') mesh.castShadow = true;
      else lockNoShadow(mesh);
      this.drawCalls++;
    }
    this.parts = [];
    return mats;
  }
}

/** Keep a mesh out of shadow maps even if callers traverse and set castShadow = true. */
export function lockNoShadow(o: THREE.Object3D): void {
  Object.defineProperty(o, 'castShadow', { get: () => false, set: () => {}, configurable: true });
}

function writeWeights(si: Uint8Array, sw: Uint8Array, i: number, bones: number[], ws: number[]): void {
  // pick the 4 largest, merge duplicates, normalise to bytes
  const acc = new Map<number, number>();
  for (let k = 0; k < bones.length; k++) if (ws[k] > 1e-4) acc.set(bones[k], (acc.get(bones[k]) ?? 0) + ws[k]);
  const list = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  let tot = 0;
  for (const [, w] of list) tot += w;
  if (tot <= 0) { si[i * 4] = bones[0]; sw[i * 4] = 255; return; }
  let used = 0;
  list.forEach(([b, w], k) => {
    si[i * 4 + k] = b;
    const v = k === list.length - 1 ? 255 - used : Math.round((w / tot) * 255);
    sw[i * 4 + k] = v;
    used += v;
  });
}

function mergeParts(list: Part[], skinned: boolean): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const p of list) { nv += p.pos.length / 3; ni += p.index.length; }
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const col = new Float32Array(nv * 3);
  const surf = new Uint8Array(nv * 4);
  const si = skinned ? new Uint8Array(nv * 4) : null;
  const sw = skinned ? new Uint8Array(nv * 4) : null;
  const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const p of list) {
    const n = p.pos.length / 3;
    pos.set(p.pos, vo * 3);
    nor.set(p.nor, vo * 3);
    col.set(p.col, vo * 3);
    surf.set(p.surf, vo * 4);
    if (si && p.skinI) si.set(p.skinI, vo * 4);
    if (sw && p.skinW) sw.set(p.skinW, vo * 4);
    for (let i = 0; i < p.index.length; i++) index[io + i] = p.index[i] + vo;
    vo += n;
    io += p.index.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('surf', new THREE.BufferAttribute(surf, 4, true));
  if (si && sw) {
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true));
  }
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

/** Lighten/darken a hex colour. */
export function shadeHex(hex: number, f: number): number {
  tmpColor.setHex(hex);
  if (f >= 0) tmpColor.lerp(new THREE.Color(1, 1, 1), f);
  else tmpColor.multiplyScalar(1 + f);
  return tmpColor.getHex();
}

/** Blend two hex colours. */
export function mixHex(a: number, b: number, t: number): number {
  tmpColor.setHex(a);
  tmpColor2.setHex(b);
  return tmpColor.lerp(tmpColor2, t).getHex();
}

/** Shift hue / saturation / lightness of a hex colour. */
export function hslHex(hex: number, dh: number, ds = 0, dl = 0): number {
  tmpColor.setHex(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  tmpColor.getHSL(hsl);
  tmpColor.setHSL((hsl.h + dh + 1) % 1, Math.min(1, Math.max(0, hsl.s + ds)), Math.min(1, Math.max(0, hsl.l + dl)));
  return tmpColor.getHex();
}
