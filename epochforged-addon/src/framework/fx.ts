import { CameraShakeType, Dimension, Entity, MolangVariableMap, Player, RGB, RawMessage, world } from "@minecraft/server";
import { V3, add, dist, mul, norm, rand, sub, V, len } from "./math.js";

export const COLOR = {
  gold: { red: 1.0, green: 0.78, blue: 0.3 },
  amber: { red: 1.0, green: 0.62, blue: 0.2 },
  danger: { red: 1.0, green: 0.28, blue: 0.16 },
  cyan: { red: 0.45, green: 0.9, blue: 1.0 },
  white: { red: 1.0, green: 1.0, blue: 1.0 },
  bulb: { red: 1.0, green: 0.86, blue: 0.52 },
  violet: { red: 0.7, green: 0.55, blue: 1.0 },
  steam: { red: 0.95, green: 0.95, blue: 0.95 },
} as const;

export interface PVars {
  color?: RGB;
  radius?: number;
  life?: number;
  size?: number;
  count?: number;
  speed?: number;
  len?: number;
  dir?: V3;
  rise?: number;
}

/** Spawns a particle, silently skipping unloaded chunks / out-of-world positions. */
export function particle(dim: Dimension, id: string, at: V3, vars?: PVars): void {
  try {
    const m = new MolangVariableMap();
    if (vars) {
      if (vars.color) m.setColorRGB("variable.color", vars.color);
      if (vars.radius !== undefined) m.setFloat("variable.radius", vars.radius);
      if (vars.life !== undefined) m.setFloat("variable.life", vars.life);
      if (vars.size !== undefined) m.setFloat("variable.size", vars.size);
      if (vars.count !== undefined) m.setFloat("variable.count", vars.count);
      if (vars.speed !== undefined) m.setFloat("variable.speed", vars.speed);
      if (vars.len !== undefined) m.setFloat("variable.len", vars.len);
      if (vars.rise !== undefined) m.setFloat("variable.rise", vars.rise);
      if (vars.dir) m.setVector3("variable.dir", vars.dir);
    }
    dim.spawnParticle(id, at, m);
  } catch {
    // chunk not loaded or position outside the world: purely cosmetic, ignore
  }
}

export function sound(dim: Dimension, id: string, at: V3, volume = 1, pitch = 1): void {
  try {
    dim.playSound(id, at, { volume, pitch });
  } catch {
    // ignore unloaded positions
  }
}

// ------------------------------------------------------------------ ground helpers

/** Y of the walkable surface under (x, z), searching downward from `near.y + up`. */
export function groundY(dim: Dimension, near: V3, up = 2, depth = 10): number {
  try {
    const b = dim.getBlockBelow({ x: near.x, y: near.y + up, z: near.z }, {
      maxDistance: depth,
      includePassableBlocks: false,
      includeLiquidBlocks: true,
    });
    if (b) return b.location.y + 1;
  } catch {
    // unloaded
  }
  return near.y;
}

/** Top of the first solid block below, or undefined when none within depth (or unloaded). */
export function groundBelow(dim: Dimension, near: V3, up = 2, depth = 48): number | undefined {
  try {
    const b = dim.getBlockBelow({ x: near.x, y: near.y + up, z: near.z }, {
      maxDistance: depth,
      includePassableBlocks: false,
      includeLiquidBlocks: true,
    });
    if (b) return b.location.y + 1;
  } catch {
    // unloaded
  }
  return undefined;
}

export function onGround(dim: Dimension, p: V3, lift = 0.06): V3 {
  return { x: p.x, y: groundY(dim, p) + lift, z: p.z };
}

/** First solid block hit moving from a to b (feet and head height), or undefined when clear. */
export function blockedAt(dim: Dimension, a: V3, b: V3, heights: number[] = [0.4, 1.6]): number | undefined {
  const d = sub(b, a);
  const l = len(d);
  if (l < 1e-3) return undefined;
  const dir = mul(d, 1 / l);
  let best: number | undefined;
  for (const h of heights) {
    try {
      const hit = dim.getBlockFromRay({ x: a.x, y: a.y + h, z: a.z }, dir, {
        maxDistance: l + 0.35,
        includePassableBlocks: false,
        includeLiquidBlocks: false,
      });
      if (hit) {
        const p = { x: hit.block.location.x + hit.faceLocation.x, y: 0, z: hit.block.location.z + hit.faceLocation.z };
        const t = Math.max(0, Math.hypot(p.x - a.x, p.z - a.z) - 0.45);
        best = best === undefined ? t : Math.min(best, t);
      }
    } catch {
      return 0;
    }
  }
  return best;
}

/** Clamp a horizontal move so the mover stops before walls; follows the ground height. */
export function safeDest(dim: Dimension, from: V3, to: V3): V3 {
  const block = blockedAt(dim, from, { x: to.x, y: from.y, z: to.z });
  let dest = to;
  if (block !== undefined) {
    const d = norm({ x: to.x - from.x, y: 0, z: to.z - from.z });
    dest = { x: from.x + d.x * block, y: from.y, z: from.z + d.z * block };
  }
  const gy = groundY(dim, { x: dest.x, y: from.y, z: dest.z }, 2.5, 8);
  return { x: dest.x, y: Math.abs(gy - from.y) <= 3 ? gy : from.y, z: dest.z };
}

// ------------------------------------------------------------------ telegraphs (readable, flat on the ground)

export function tgCircle(dim: Dimension, center: V3, radius: number, color: RGB, ticks: number, fill = true): void {
  const at = { x: center.x, y: center.y + 0.05, z: center.z };
  particle(dim, "epf:tg_ring", at, { radius, life: ticks / 20, color });
  if (fill) particle(dim, "epf:tg_fill", { x: at.x, y: at.y + 0.01, z: at.z }, { radius, life: ticks / 20, color });
}

export function tgLine(dim: Dimension, a: V3, b: V3, color: RGB, ticks: number, width = 1, spacing = 0.75): void {
  const d = sub(b, a);
  const l = len({ x: d.x, y: 0, z: d.z });
  const n = Math.max(1, Math.floor(l / spacing));
  const side = norm({ x: d.z, y: 0, z: -d.x });
  for (let i = 0; i <= n; i++) {
    const p = add(a, mul(d, i / n));
    const y = groundY(dim, p, 1.5, 4) + 0.06;
    particle(dim, "epf:tg_dot", { x: p.x, y, z: p.z }, { size: 0.13, life: ticks / 20, color });
    if (width > 1.2 && i % 2 === 0) {
      for (const s of [-1, 1]) {
        const q = add(p, mul(side, (width / 2) * s));
        particle(dim, "epf:tg_dot", { x: q.x, y, z: q.z }, { size: 0.08, life: ticks / 20, color });
      }
    }
  }
}

export function tgSector(dim: Dimension, origin: V3, yawDeg: number, halfAngle: number, range: number, color: RGB,
  ticks: number): void {
  const steps = Math.max(4, Math.round((halfAngle * 2) / 12));
  for (let i = 0; i <= steps; i++) {
    const a = yawDeg - halfAngle + (2 * halfAngle * i) / steps;
    const r = (a * Math.PI) / 180;
    for (const f of [0.55, 1]) {
      const p = { x: origin.x - Math.sin(r) * range * f, y: origin.y, z: origin.z + Math.cos(r) * range * f };
      particle(dim, "epf:tg_dot", { x: p.x, y: groundY(dim, p, 1.5, 4) + 0.06, z: p.z }, { size: 0.12, life: ticks / 20, color });
    }
  }
}

export function shockwave(dim: Dimension, center: V3, radius: number, color: RGB, ticks: number): void {
  particle(dim, "epf:shockwave", { x: center.x, y: center.y + 0.08, z: center.z }, { radius, life: ticks / 20, color });
}

// ------------------------------------------------------------------ electricity

/** Jagged electric arc from a to b built from a few stretched quads. */
export function arcBolt(dim: Dimension, a: V3, b: V3, color: RGB, opts: { segs?: number; jitter?: number; life?: number; size?: number } = {}): void {
  const segs = opts.segs ?? Math.max(3, Math.min(10, Math.round(dist(a, b) / 1.2)));
  const jitter = opts.jitter ?? 0.45;
  const pts: V3[] = [a];
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    const p = add(a, mul(sub(b, a), t));
    const j = jitter * Math.sin(t * Math.PI);
    pts.push({ x: p.x + rand(-j, j), y: p.y + rand(-j, j), z: p.z + rand(-j, j) });
  }
  pts.push(b);
  for (let i = 0; i < pts.length - 1; i++) {
    const d = sub(pts[i + 1], pts[i]);
    const l = len(d);
    if (l < 0.05) continue;
    particle(dim, "epf:arc", mul(add(pts[i], pts[i + 1]), 0.5), {
      dir: mul(d, 1 / l), len: l, size: opts.size ?? 0.16, life: opts.life ?? 0.18, color,
    });
  }
}

export function burst(dim: Dimension, at: V3, color: RGB, count = 14, speed = 6): void {
  particle(dim, "epf:sparks", at, { color, count, speed });
}

export function flash(dim: Dimension, at: V3, color: RGB, size = 1.4, life = 0.18): void {
  particle(dim, "epf:flash", at, { color, size, life });
}

// ------------------------------------------------------------------ camera / HUD

/** Accessibility: `/scriptevent epf:settings reduced_fx on` disables camera shake and bright flashes. */
export const settings = { reducedFx: false };

export function loadSettings(): void {
  try {
    settings.reducedFx = world.getDynamicProperty("epf:reduced_fx") === true;
  } catch {
    settings.reducedFx = false;
  }
}

export function setReducedFx(on: boolean): void {
  settings.reducedFx = on;
  world.setDynamicProperty("epf:reduced_fx", on);
}

export function shake(players: Player[], intensity: number, seconds: number): void {
  if (settings.reducedFx) return;
  for (const p of players) {
    try {
      p.camera.addShake({ intensity, duration: seconds, type: CameraShakeType.Positional });
    } catch {
      // camera unavailable (e.g. player leaving)
    }
  }
}

export function fade(players: Player[], color: RGB, fadeIn: number, hold: number, fadeOut: number): void {
  // bright flashes are skipped in reduced mode; fades to black (lights out) stay but are gentler
  if (settings.reducedFx && color.red + color.green + color.blue > 0.5) return;
  if (settings.reducedFx) {
    fadeIn = Math.max(fadeIn, 0.4);
    fadeOut = Math.max(fadeOut, 0.8);
  }
  for (const p of players) {
    try {
      p.camera.fade({ fadeColor: color, fadeTime: { fadeInTime: fadeIn, holdTime: hold, fadeOutTime: fadeOut } });
    } catch {
      // ignore
    }
  }
}

export function title(players: Player[], titleKey: string, subtitleKey?: string, stay = 50): void {
  for (const p of players) {
    try {
      p.onScreenDisplay.setTitle({ translate: titleKey }, {
        subtitle: subtitleKey ? { translate: subtitleKey } : undefined,
        fadeInDuration: 8,
        stayDuration: stay,
        fadeOutDuration: 18,
      });
    } catch {
      // ignore
    }
  }
}

export function hint(p: Player, key: string, args?: string[]): void {
  try {
    const msg: RawMessage = args ? { translate: key, with: args } : { translate: key };
    p.onScreenDisplay.setActionBar(msg);
  } catch {
    // ignore
  }
}

export function center(e: Entity, h = 0.9): V3 {
  const l = e.location;
  return V(l.x, l.y + h, l.z);
}
