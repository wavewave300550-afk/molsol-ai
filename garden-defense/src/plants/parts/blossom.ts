import {
  BufferAttribute,
  type BufferGeometry,
  Color,
  type ColorRepresentation,
  ConeGeometry,
  Matrix4,
  QuadraticBezierCurve3,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from "three";
import { PartBuilder } from "../../geometry/PartBuilder.ts";

export interface BlossomOptions {
  /** Radius of the open flower. */
  radius: number;
  petals?: number;
  petal: ColorRepresentation;
  petalTip: ColorRepresentation;
  heart: ColorRepresentation;
  sepal: ColorRepresentation;
  /** Optional stalk under the head: length and sideways bend. */
  stalk?: { length: number; bend: number; color: ColorRepresentation };
  /** Opens the petals: 0 = closed bud, 1 = flat open. */
  open?: number;
}

/** Paints a radial gradient (heart colour → tip colour) by distance from the origin in XZ. */
function radialPaint(g: BufferGeometry, inner: Color, outer: Color, reach: number): BufferGeometry {
  const pos = g.attributes.position!;
  const data = new Float32Array(pos.count * 3);
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const d = Math.min(1, Math.hypot(pos.getX(i), pos.getZ(i)) / reach);
    c.copy(inner).lerp(outer, Math.pow(d, 0.8));
    data.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(data, 3));
  return g;
}

/**
 * A small open flower with rounded, cupped petals, a domed heart and green
 * sepals, optionally on a curved stalk. The head sits at the top of the
 * stalk (or the origin) facing +Y. Carries vertex colours and a `sway`
 * attribute (0 at the stalk base, 1 at the head).
 */
export function blossomGeometry(o: BlossomOptions): BufferGeometry {
  const petals = o.petals ?? 5;
  const r = o.radius;
  const open = o.open ?? 0.8;
  const stalkLength = o.stalk?.length ?? 0;
  const head = new Vector3(o.stalk ? o.stalk.bend * 0.6 : 0, stalkLength, 0);
  const builder = new PartBuilder({ sway: true });
  const swayAt = (p: Vector3) => (stalkLength > 0 ? Math.min(1, Math.max(0, p.y / (stalkLength + r))) : 1);

  if (o.stalk) {
    const curve = new QuadraticBezierCurve3(
      new Vector3(0, 0, 0),
      new Vector3(o.stalk.bend, stalkLength * 0.55, 0),
      head.clone().add(new Vector3(0, -r * 0.1, 0)),
    );
    builder.add(new TubeGeometry(curve, 8, r * 0.12, 5), { color: o.stalk.color, sway: swayAt });
  }

  const petalColor = new Color(o.petal);
  const tipColor = new Color(o.petalTip);
  for (let k = 0; k < petals; k++) {
    const petal = new SphereGeometry(1, 7, 4);
    petal.scale(r * 0.52, r * 0.13, r * 0.36);
    petal.translate(r * 0.5, 0, 0);
    // Cup the petal upwards, then spin it into place.
    const m = new Matrix4()
      .makeTranslation(head.x, head.y, head.z)
      .multiply(new Matrix4().makeRotationY((k / petals) * Math.PI * 2))
      .multiply(new Matrix4().makeRotationZ((1 - open) * 1.2 + 0.25));
    radialPaint(petal, petalColor.clone().lerp(new Color(o.heart), 0.25), tipColor, r);
    builder.add(petal, { matrix: m, sway: swayAt });
  }
  for (let k = 0; k < petals; k++) {
    const sepal = new ConeGeometry(r * 0.12, r * 0.55, 4);
    sepal.translate(0, r * 0.27, 0);
    const m = new Matrix4()
      .makeTranslation(head.x, head.y - r * 0.06, head.z)
      .multiply(new Matrix4().makeRotationY(((k + 0.5) / petals) * Math.PI * 2))
      .multiply(new Matrix4().makeRotationZ(-1.9));
    builder.add(sepal, { matrix: m, color: o.sepal, sway: swayAt });
  }
  const heart = new SphereGeometry(r * 0.24, 10, 7);
  heart.scale(1, 0.7, 1);
  builder.add(heart, { matrix: new Matrix4().makeTranslation(head.x, head.y + r * 0.08, head.z), color: o.heart, sway: swayAt });
  return builder.build();
}

/** A closed flower bud on a stalk. */
export function budGeometry(o: { size: number; color: ColorRepresentation; sepal: ColorRepresentation; stalk: number; bend: number; stalkColor: ColorRepresentation }): BufferGeometry {
  const builder = new PartBuilder({ sway: true });
  const top = new Vector3(o.bend * 0.6, o.stalk, 0);
  const swayAt = (p: Vector3) => Math.min(1, Math.max(0, p.y / (o.stalk + o.size)));
  const curve = new QuadraticBezierCurve3(new Vector3(0, 0, 0), new Vector3(o.bend, o.stalk * 0.55, 0), top);
  builder.add(new TubeGeometry(curve, 6, o.size * 0.16, 5), { color: o.stalkColor, sway: swayAt });
  const bud = new SphereGeometry(o.size * 0.5, 10, 7);
  bud.scale(0.75, 1.25, 0.75);
  builder.add(bud, { matrix: new Matrix4().makeTranslation(top.x, top.y + o.size * 0.5, top.z), color: o.color, sway: swayAt });
  for (let k = 0; k < 4; k++) {
    const sepal = new ConeGeometry(o.size * 0.18, o.size * 0.6, 4);
    sepal.translate(0, o.size * 0.3, 0);
    const m = new Matrix4()
      .makeTranslation(top.x, top.y + o.size * 0.1, top.z)
      .multiply(new Matrix4().makeRotationY((k / 4) * Math.PI * 2))
      .multiply(new Matrix4().makeRotationZ(-0.35));
    builder.add(sepal, { matrix: m, color: o.sepal, sway: swayAt });
  }
  return builder.build();
}
