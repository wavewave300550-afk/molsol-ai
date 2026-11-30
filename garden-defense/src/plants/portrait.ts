import { Vector3 } from "three";
import { type PortraitOptions, renderObjectPortrait } from "../render/portrait.ts";
import type { PlantSpecies } from "./types.ts";

export type { PortraitOptions };

/** Renders a species' model at rest, looking at the viewer, for its seed card. */
export function renderPortrait(species: PlantSpecies, options: PortraitOptions = {}): string {
  const model = species.createModel();
  model.setMood("idle");
  const f = species.portrait;
  // Look at where the portrait camera will be.
  const eye = f.camera.clone().sub(f.target).applyAxisAngle(new Vector3(0, 1, 0), options.orbit ?? 0);
  model.lookAt(eye.normalize());
  model.settle();
  try {
    return renderObjectPortrait(model.root, f, options);
  } finally {
    model.dispose();
  }
}
