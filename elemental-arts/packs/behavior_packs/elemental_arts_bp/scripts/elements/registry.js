/** Implemented elements. Adding an element = adding one module here. */
const modules = new Map();
const byItem = new Map();
export function registerElement(module) {
    modules.set(module.info.id, module);
    for (const ability of module.abilities)
        byItem.set(ability.itemId, { module, ability });
    module.init?.();
}
export function getElement(id) {
    return id ? modules.get(id) : undefined;
}
export function isImplemented(id) {
    return modules.has(id);
}
export function abilityForItem(itemId) {
    return byItem.get(itemId);
}
export function isArtItem(itemId) {
    return byItem.has(itemId);
}
export function implementedElements() {
    return [...modules.values()];
}
