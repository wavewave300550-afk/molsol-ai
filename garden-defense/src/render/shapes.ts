import { Shape } from "three";

/** Rounded rectangle centred on the origin, in the shape's XY plane. */
export function roundedRectShape(width: number, height: number, radius: number): Shape {
  const shape = new Shape();
  traceRoundedRect(shape, width, height, radius);
  return shape;
}

/** Rounded rectangle outline with a rounded rectangular hole: a flat frame. */
export function roundedFrameShape(width: number, height: number, radius: number, thickness: number): Shape {
  const outer = roundedRectShape(width, height, radius);
  const hole = new Shape();
  traceRoundedRect(hole, width - thickness * 2, height - thickness * 2, Math.max(0.01, radius - thickness));
  outer.holes.push(hole);
  return outer;
}

function traceRoundedRect(shape: Shape, width: number, height: number, radius: number): void {
  const x = -width / 2;
  const y = -height / 2;
  const r = Math.min(radius, width / 2, height / 2);
  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + r);
  shape.lineTo(x + width, y + height - r);
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  shape.lineTo(x + r, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
}
