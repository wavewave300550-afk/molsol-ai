import { Group, type Scene } from "three";

/**
 * Named top-level groups. Later systems add their objects to the matching
 * layer, which keeps the scene graph tidy and makes it easy to hide, clear or
 * raycast one category at a time.
 */
export class SceneLayers {
  /** Ground, house, fences, trees: static scenery. */
  readonly environment = new Group();
  /** The lawn grid tiles. */
  readonly field = new Group();
  /** Future plants/defenders standing on tiles. */
  readonly defenders = new Group();
  /** Future enemies walking down the lanes. */
  readonly enemies = new Group();
  /** Future projectiles. */
  readonly projectiles = new Group();
  /** Particles and one-shot visual effects. */
  readonly effects = new Group();
  /** Cursor, selection and placement markers. */
  readonly overlay = new Group();

  constructor(scene: Scene) {
    const entries = Object.entries(this) as [string, Group][];
    for (const [name, group] of entries) {
      group.name = name;
      scene.add(group);
    }
  }
}
