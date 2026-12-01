import { AbilityDef, ElementModule } from "./types.js";

/** Implemented elements. Adding an element = adding one module here. */
const modules = new Map<string, ElementModule>();
const byItem = new Map<string, { module: ElementModule; ability: AbilityDef }>();

export function registerElement(module: ElementModule): void {
  modules.set(module.info.id, module);
  for (const ability of module.abilities) byItem.set(ability.itemId, { module, ability });
  module.init?.();
}

export function getElement(id: string | undefined): ElementModule | undefined {
  return id ? modules.get(id) : undefined;
}

export function isImplemented(id: string): boolean {
  return modules.has(id);
}

export function abilityForItem(itemId: string): { module: ElementModule; ability: AbilityDef } | undefined {
  return byItem.get(itemId);
}

export function isArtItem(itemId: string): boolean {
  return byItem.has(itemId);
}

export function implementedElements(): ElementModule[] {
  return [...modules.values()];
}
