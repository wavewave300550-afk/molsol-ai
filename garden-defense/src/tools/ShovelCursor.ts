import {
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  type Object3D,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from "three";
import type { System } from "../core/System.ts";
import { cartoon } from "../render/materials.ts";
import { damp } from "../utils/math.ts";

/** What the planting flow tells the shovel. */
export interface ShovelCursorLike {
  /** Hovers over a tile (`over` = a plant there can be dug up), or hides with null. */
  setTarget(at: Vector3 | null, over: boolean): void;
  setArmed(armed: boolean): void;
  /** Plays the dig: in, lever, out. */
  dig(at: Vector3): void;
}

/** Seconds of the dig motion: plunge, lever back, then away. */
const DIG = { plunge: 0.16, lever: 0.24, away: 0.3 } as const;
const DIG_TOTAL = DIG.plunge + DIG.lever + DIG.away;

/**
 * A garden spade that floats over the lawn while the shovel is in hand: it
 * hovers above the plant under the pointer, tipped and ready (a little
 * nervous jiggle over a plant it can dig up, slumped over bare soil), and
 * when the player digs it plunges in, levers the plant out and is put away.
 * It is a tool, not a character: chunky, cartoon-shaded, with a painted
 * handle so it reads at a glance at phone size.
 */
export class ShovelCursor implements System, ShovelCursorLike {
  readonly root = new Group();
  /** 0 holds it still (reduced motion). */
  motion = 1;
  private readonly tool = new Group();
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: ReturnType<typeof cartoon>[] = [];
  private armed = false;
  private target: Vector3 | null = null;
  private over = false;
  private readonly place = new Vector3();
  private placed = false;
  private size = 0;
  private eager = 0;
  private digTime = -1;
  private readonly digAt = new Vector3();
  private time = 0;

  constructor(scale = 1) {
    this.root.name = "shovel-cursor";
    this.root.visible = false;
    this.tool.scale.setScalar(scale);
    this.root.add(this.tool);
    this.build();
  }

  setArmed(armed: boolean): void {
    this.armed = armed;
    if (!armed && this.digTime < 0) this.target = null;
  }

  setTarget(at: Vector3 | null, over: boolean): void {
    this.over = over;
    if (!at) {
      this.target = null;
      return;
    }
    this.target = (this.target ?? new Vector3()).copy(at);
    if (!this.placed || this.size < 0.05) {
      this.place.copy(at);
      this.placed = true;
    }
  }

  dig(at: Vector3): void {
    this.digAt.copy(at);
    this.digTime = 0;
    // Digging with a tap (no hover first on touch screens): appear right there.
    if (this.size < 0.3) {
      this.place.copy(at);
      this.size = 0.7;
    }
  }

  /** True while the shovel is visible or digging. */
  get busy(): boolean {
    return this.root.visible;
  }

  update(dt: number): void {
    this.time += dt;
    const m = this.motion;
    let goal = 0;
    let lift = 0.95;
    let lean = 0.55;
    let roll = -0.35;
    if (this.digTime >= 0) {
      this.digTime += dt;
      const t = this.digTime;
      this.place.lerp(this.digAt, 1 - Math.exp(-dt * 30));
      if (t < DIG.plunge) {
        const k = easeIn(t / DIG.plunge);
        lift = 0.95 - k * 0.75;
        lean = 0.55 - k * 0.35;
        goal = 1;
      } else if (t < DIG.plunge + DIG.lever) {
        const k = easeOut((t - DIG.plunge) / DIG.lever);
        lift = 0.2 + k * 0.5;
        lean = 0.2 + k * 0.85;
        goal = 1;
      } else {
        lift = 0.7 + (t - DIG.plunge - DIG.lever) * 1.2;
        lean = 1.05;
        goal = 0;
      }
      if (t >= DIG_TOTAL) {
        this.digTime = -1;
        if (!this.armed) this.target = null;
      }
      this.size = damp(this.size, goal, goal > this.size ? 22 : 9, dt);
    } else {
      goal = this.armed && this.target ? 1 : 0;
      if (this.target) this.place.lerp(this.target, 1 - Math.exp(-dt * 18));
      this.size = damp(this.size, goal, goal > this.size ? 16 : 12, dt);
      this.eager = damp(this.eager, this.over ? 1 : 0, 10, dt);
      // Over a plant: up on its toes, wiggling to dig. Over bare soil: slumped.
      const bob = Math.sin(this.time * 5.2) * 0.06 * m;
      lift = 0.75 + this.eager * 0.25 + bob;
      lean = 0.75 - this.eager * 0.2 + Math.sin(this.time * 9) * 0.05 * this.eager * m;
      roll = -0.35 + Math.sin(this.time * 2.3) * 0.08 * m;
    }
    const visible = this.size > 0.02;
    this.root.visible = visible;
    if (!visible) {
      this.placed = false;
      return;
    }
    // Beside the plant (toward the camera and right), so the plant itself stays in view.
    this.root.position.set(this.place.x + 0.55, this.place.y + lift, this.place.z + 0.45);
    this.root.scale.setScalar(this.size);
    // The blade points down into the tile; the handle leans back up toward the camera.
    this.tool.rotation.set(-lean, 0.35, roll, "YXZ");
  }

  dispose(): void {
    this.root.removeFromParent();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }

  private build(): void {
    const wood = this.material(0xc9894a);
    const paint = this.material(0x3f9b4f);
    const steel = this.material(0x9fb2bf, 0.3);
    const dark = this.material(0x5f6f7a);
    const add = (geometry: BufferGeometry, material: ReturnType<typeof cartoon>, parent: Object3D = this.tool) => {
      this.geometries.push(geometry);
      const mesh = new Mesh(geometry, material);
      // No shadow: the lawn's shadows refresh only now and then, and a moving tool would leave one behind.
      mesh.castShadow = false;
      parent.add(mesh);
      return mesh;
    };
    // The blade: a rounded spade with a gentle point, slightly dished.
    const blade = new Shape();
    blade.moveTo(-0.2, 0);
    blade.lineTo(0.2, 0);
    blade.bezierCurveTo(0.24, -0.16, 0.2, -0.34, 0, -0.46);
    blade.bezierCurveTo(-0.2, -0.34, -0.24, -0.16, -0.2, 0);
    const bladeGeometry = new ExtrudeGeometry(blade, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2, curveSegments: 10 });
    bladeGeometry.translate(0, 0, -0.015);
    // Dish the blade a little so it looks pressed from steel.
    const pos = bladeGeometry.attributes.position!;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) + pos.getX(i) * pos.getX(i) * 0.9);
    bladeGeometry.computeVertexNormals();
    add(bladeGeometry, steel);
    // The step on top of the blade and the socket that grips the shaft.
    const step = add(new CylinderGeometry(0.03, 0.03, 0.44, 8), dark);
    step.rotation.z = Math.PI / 2;
    step.position.y = 0.01;
    const socket = add(new CylinderGeometry(0.05, 0.075, 0.2, 10), dark);
    socket.position.y = 0.11;
    // The shaft, painted at the top, bare wood below.
    const shaft = add(new CylinderGeometry(0.038, 0.042, 0.78, 10), wood);
    shaft.position.y = 0.58;
    const band = add(new CylinderGeometry(0.045, 0.045, 0.22, 10), paint);
    band.position.y = 0.86;
    // A D-grip handle.
    const grip = add(new TorusGeometry(0.11, 0.028, 8, 16, Math.PI), paint);
    grip.position.y = 1.0;
    const bar = add(new CylinderGeometry(0.03, 0.03, 0.24, 8), wood);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 1.1;
    const cap = add(new SphereGeometry(0.05, 10, 8), paint);
    cap.position.y = 0.98;
    // Pivot near the blade tip so it digs into the tile.
    this.tool.children.forEach((child) => (child.position.y += 0.46));
  }

  private material(color: number, rim = 0.32) {
    const m = cartoon({ color, rim });
    this.materials.push(m);
    return m;
  }
}

function easeIn(t: number): number {
  return t * t;
}

function easeOut(t: number): number {
  return 1 - (1 - t) * (1 - t);
}
