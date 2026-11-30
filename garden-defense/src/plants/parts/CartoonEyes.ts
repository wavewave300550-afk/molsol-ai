import {
  BufferAttribute,
  type BufferGeometry,
  Color,
  type ColorRepresentation,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import { PartBuilder } from "../../geometry/PartBuilder.ts";
import { damp } from "../../utils/math.ts";

export interface CartoonEyesOptions {
  /** Eye centres in the parent's space. They must share X and Y (side by side along Z). */
  centers: readonly Vector3[];
  radius: number;
  /** Angle in the parent's XY plane (from +X towards +Y) that the open eyes face. */
  faceAngle: number;
  lid: ColorRepresentation;
  lash: ColorRepresentation;
  pupil?: ColorRepresentation;
  iris?: ColorRepresentation;
  sclera?: ColorRepresentation;
}

const CAP = 1.95; // lid cap half-angle (radians)
let pupilMaterial: MeshBasicMaterial | null = null;

interface EyeGeometries {
  sclera: BufferGeometry;
  pupils: BufferGeometry;
  lids: BufferGeometry;
}
const MAX_LOOK = 0.7; // radians the pupils may wander from rest

/**
 * Big expressive cartoon eyes for plant characters:
 * - white eyeballs (exposed as geometry to merge into the head mesh);
 * - glossy pupils that slide around the eyeball to look at things;
 * - upper lids that sweep over the eye to blink, squint or look sleepy.
 *
 * Because both eyes share one horizontal axis, a single lid mesh rotating
 * about that axis blinks both eyes, and a single pupil mesh moves both
 * pupils, so a pair of eyes costs two draw calls.
 */
export class CartoonEyes {
  readonly options: CartoonEyesOptions;
  readonly scleraGeometry: BufferGeometry;
  readonly pupils: Mesh;
  readonly lidPivot = new Group();
  private readonly lids: Mesh;
  private readonly radius: number;
  private readonly faceAngle: number;
  private readonly rest: Vector3;
  private readonly look = new Vector3();
  private readonly lookTarget = new Vector3();
  /** Resting openness for the current mood (1 wide open, 0 shut). */
  baseOpenness = 0.85;
  private openness = 0;
  private blinkT = -1;
  private secondBlink = false;
  private nextBlink = 2;
  /** Set false to stop automatic blinking (e.g. while asleep). */
  autoBlink = true;

  /** A new pair of eyes that shares the template's geometry (cheap per-plant instances). */
  static from(template: CartoonEyes, lidMaterial: Mesh["material"]): CartoonEyes {
    return new CartoonEyes(template.options, lidMaterial, {
      sclera: template.scleraGeometry,
      pupils: template.pupils.geometry,
      lids: template.lids.geometry,
    });
  }

  constructor(o: CartoonEyesOptions, lidMaterial: Mesh["material"], reuse?: EyeGeometries) {
    this.options = o;
    this.radius = o.radius;
    this.faceAngle = o.faceAngle;
    this.rest = new Vector3(Math.cos(o.faceAngle), Math.sin(o.faceAngle), 0);
    this.look.copy(this.rest);
    this.lookTarget.copy(this.rest);
    const pivot = new Vector3(o.centers[0]!.x, o.centers[0]!.y, 0);
    const geometries = reuse ?? CartoonEyes.build(o, this.rest);
    this.scleraGeometry = geometries.sclera;
    pupilMaterial ??= new MeshBasicMaterial({ vertexColors: true });
    this.pupils = new Mesh(geometries.pupils, pupilMaterial);
    this.pupils.name = "pupils";
    this.lids = new Mesh(geometries.lids, lidMaterial);
    this.lids.name = "lids";
    this.lidPivot.position.copy(pivot);
    this.lidPivot.add(this.lids);
    this.applyLid(0);
  }

  private static build(o: CartoonEyesOptions, rest: Vector3): EyeGeometries {
    const r = o.radius;
    // Eyeballs: slightly egg-shaped, with a faint shadow towards the bottom.
    const whites = new PartBuilder();
    const white = new Color(o.sclera ?? 0xfdfdf6);
    for (const c of o.centers) {
      const ball = new SphereGeometry(r, 18, 12);
      ball.scale(1, 1.06, 1);
      const pos = ball.attributes.position!;
      const col = new Float32Array(pos.count * 3);
      const shade = new Color();
      for (let i = 0; i < pos.count; i++) {
        shade.copy(white).lerp(new Color(0xc9d6e6), Math.max(0, -pos.getY(i) / r) * 0.35);
        col.set([shade.r, shade.g, shade.b], i * 3);
      }
      ball.setAttribute("color", new BufferAttribute(col, 3));
      whites.add(ball, { matrix: new Matrix4().makeTranslation(c.x, c.y, c.z) });
    }
    const scleraGeometry = whites.build();

    // Pupils: dark glossy lenses with an iris ring and two highlights.
    const pupils = new PartBuilder();
    const align = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), rest);
    const up = new Vector3(0, 0, 1).cross(rest).normalize(); // tangent "up" on the eye
    const side = rest.clone().cross(up).normalize();
    for (const c of o.centers) {
      const at = c.clone().addScaledVector(rest, r * 0.93);
      const iris = new SphereGeometry(r * 0.6, 14, 8);
      iris.scale(1, 1, 0.32);
      pupils.add(iris, {
        matrix: new Matrix4().compose(at.clone().addScaledVector(rest, -r * 0.03), align, new Vector3(1, 1, 1)),
        color: o.iris ?? 0x2f6b4f,
      });
      const pupil = new SphereGeometry(r * 0.42, 12, 8);
      pupil.scale(1, 1, 0.36);
      pupils.add(pupil, {
        matrix: new Matrix4().compose(at.clone().addScaledVector(rest, r * 0.03), align, new Vector3(1, 1, 1)),
        color: o.pupil ?? 0x17141f,
      });
      const glint = new SphereGeometry(r * 0.17, 8, 6);
      pupils.add(glint, {
        matrix: new Matrix4().makeTranslation(
          ...at.clone().addScaledVector(rest, r * 0.12).addScaledVector(up, r * 0.22).addScaledVector(side, -r * 0.2).toArray(),
        ),
        color: 0xffffff,
      });
      const glint2 = new SphereGeometry(r * 0.08, 6, 4);
      pupils.add(glint2, {
        matrix: new Matrix4().makeTranslation(
          ...at.clone().addScaledVector(rest, r * 0.1).addScaledVector(up, -r * 0.2).addScaledVector(side, r * 0.18).toArray(),
        ),
        color: 0xffffff,
      });
    }
    const pupilGeometry = pupils.build();

    // Lids: spherical caps around +Y, shaded with a dark lash line at the rim.
    const lids = new PartBuilder();
    const lidColor = new Color(o.lid);
    const lash = new Color(o.lash);
    for (const c of o.centers) {
      const cap = new SphereGeometry(r * 1.07, 18, 10, 0, Math.PI * 2, 0, CAP);
      const pos = cap.attributes.position!;
      const col = new Float32Array(pos.count * 3);
      const tone = new Color();
      for (let i = 0; i < pos.count; i++) {
        const theta = Math.acos(Math.min(1, Math.max(-1, pos.getY(i) / (r * 1.07))));
        tone.copy(lidColor).lerp(lash, Math.max(0, (theta - (CAP - 0.32)) / 0.32));
        col.set([tone.r, tone.g, tone.b], i * 3);
      }
      cap.setAttribute("color", new BufferAttribute(col, 3));
      lids.add(cap, { matrix: new Matrix4().makeTranslation(0, 0, c.z) });
    }
    return { sclera: scleraGeometry, pupils: pupilGeometry, lids: lids.build() };
  }

  /** Blink now (optionally twice). */
  blink(double = false): void {
    this.blinkT = 0;
    this.secondBlink = double;
  }

  /** Look towards a direction in the parent's space (clamped to what eyes can do). */
  lookAt(direction: Vector3): void {
    const d = direction.clone().normalize();
    const angle = d.angleTo(this.rest);
    if (angle > MAX_LOOK) d.lerp(this.rest, 1 - MAX_LOOK / angle).normalize();
    this.lookTarget.copy(d);
  }

  /** Snap to the current targets (for portraits and tests). */
  settle(): void {
    this.look.copy(this.lookTarget);
    this.openness = this.baseOpenness;
    this.blinkT = -1;
    this.apply();
  }

  /** Current lid openness after blinking (0 shut, 1 wide). */
  get currentOpenness(): number {
    return this.openness;
  }

  update(dt: number, motion = 1): void {
    if (this.autoBlink) {
      this.nextBlink -= dt;
      if (this.nextBlink <= 0) {
        this.blink(Math.random() < 0.2);
        this.nextBlink = 2.2 + Math.random() * 3.6;
      }
    }
    let closed = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt / 0.17;
      closed = Math.sin(Math.min(1, this.blinkT) * Math.PI);
      if (this.blinkT >= 1) {
        this.blinkT = this.secondBlink ? 0 : -1;
        this.secondBlink = false;
      }
    }
    const target = this.baseOpenness * (1 - closed);
    // Blinks are fast; mood changes ease.
    this.openness = closed > 0 ? target : damp(this.openness, target, 10, dt);
    const rate = 6 * Math.max(0.25, motion);
    this.look.set(damp(this.look.x, this.lookTarget.x, rate, dt), damp(this.look.y, this.lookTarget.y, rate, dt), damp(this.look.z, this.lookTarget.z, rate, dt)).normalize();
    this.apply();
  }

  private apply(): void {
    this.pupils.position.copy(this.look).sub(this.rest).multiplyScalar(this.radius * 0.93);
    this.applyLid(this.openness);
  }

  /** Rotates the shared lid so its leading edge sits between "shut" and "wide open". */
  private applyLid(openness: number): void {
    const shutEdge = this.faceAngle - 1.25;
    const openEdge = this.faceAngle + 1.15;
    const edge = shutEdge + (openEdge - shutEdge) * openness;
    this.lidPivot.rotation.z = edge + CAP - Math.PI / 2;
  }
}
