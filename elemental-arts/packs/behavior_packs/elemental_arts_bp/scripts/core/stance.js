import { V } from "./vec.js";
export function stanceOf(player) {
    const view = V.norm(player.getViewDirection());
    const forward = V.flat(view);
    return { feet: player.location, head: player.getHeadLocation(), view, forward, yaw: V.yawOf(forward) };
}
export function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const u = t - 1;
    return 1 + c3 * u * u * u + c1 * u * u;
}
export function easeInQuad(t) {
    return t * t;
}
