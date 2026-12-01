import { Dimension, MolangVariableMap, Player, Vector3 } from "@minecraft/server";
import { getData } from "./playerData.js";
import { clamp, V } from "./vec.js";

/** Particle effect identifiers (resource pack: particles/elemarts_*.particle.json). */
export const P = {
  dust: "elemarts:earth_dust",
  dustColumn: "elemarts:earth_dust_column",
  debris: "elemarts:earth_debris",
  pebbles: "elemarts:earth_pebbles",
  shards: "elemarts:earth_shards",
  magmaDebris: "elemarts:earth_magma_debris",
  rubbleRain: "elemarts:earth_rubble_rain",
  shockwave: "elemarts:earth_shockwave",
  dustRing: "elemarts:earth_dust_ring",
  crack: "elemarts:earth_crack",
  ember: "elemarts:earth_ember",
  hitSpark: "elemarts:earth_hit_spark",
  flash: "elemarts:earth_flash",
  sigil: "elemarts:earth_sigil",
  converge: "elemarts:earth_converge",
  convergeGlow: "elemarts:earth_converge_glow",
} as const;

/** Sound event identifiers (resource pack: sounds/sound_definitions.json). */
export const S = {
  boulderForm: "elemarts.earth.boulder.form",
  boulderLaunch: "elemarts.earth.boulder.launch",
  boulderImpact: "elemarts.earth.boulder.impact",
  ruptureCrack: "elemarts.earth.rupture.crack",
  ruptureSpike: "elemarts.earth.rupture.spike",
  ruptureRumble: "elemarts.earth.rupture.rumble",
  armorAssemble: "elemarts.earth.armor.assemble",
  armorHit: "elemarts.earth.armor.hit",
  armorShatter: "elemarts.earth.armor.shatter",
  graspEmerge: "elemarts.earth.grasp.emerge",
  graspClench: "elemarts.earth.grasp.clench",
  graspCrush: "elemarts.earth.grasp.crush",
  graspSlam: "elemarts.earth.grasp.slam",
  meteorFall: "elemarts.earth.meteor.fall",
  meteorImpact: "elemarts.earth.meteor.impact",
  ultCharge: "elemarts.earth.ult.charge",
  ultFault: "elemarts.earth.ult.fault",
  ultUplift: "elemarts.earth.ult.uplift",
  ultCollapse: "elemarts.earth.ult.collapse",
  ultAftershock: "elemarts.earth.ult.aftershock",
  uiOpen: "elemarts.ui.open",
  uiUnlock: "elemarts.ui.unlock",
  uiEvolve: "elemarts.ui.evolve",
  uiDeny: "elemarts.ui.deny",
  ultReady: "elemarts.ui.ult_ready",
} as const;

export interface ParticleVars {
  /** Generic size/amount multiplier. */
  scale?: number;
  /** Ring/sigil radius in blocks. */
  radius?: number;
  /** Lifetime in seconds for decals, rings and sigils. */
  life?: number;
  /** Decal radius in blocks. */
  size?: number;
  /** Sigil spin in degrees per second. */
  spin?: number;
}

/** Spawns a particle effect, silently skipping unloaded chunks. */
export function particle(dim: Dimension, id: string, at: Vector3, vars: ParticleVars = {}): void {
  const m = new MolangVariableMap();
  m.setFloat("variable.ea_scale", vars.scale ?? 1);
  m.setFloat("variable.ea_radius", vars.radius ?? 1);
  m.setFloat("variable.ea_life", vars.life ?? 1);
  m.setFloat("variable.ea_size", vars.size ?? 1);
  m.setFloat("variable.ea_spin", vars.spin ?? 0);
  try {
    dim.spawnParticle(id, at, m);
  } catch {
    /* outside loaded chunks */
  }
}

export function sound(dim: Dimension, id: string, at: Vector3, volume = 1, pitch = 1): void {
  try {
    dim.playSound(id, at, { volume, pitch });
  } catch {
    /* outside loaded chunks */
  }
}

export function playerSound(player: Player, id: string, volume = 1, pitch = 1): void {
  try {
    player.playSound(id, { volume, pitch });
  } catch {
    /* player left */
  }
}

/** Positional camera shake for nearby players who have shake enabled. */
export function shake(dim: Dimension, center: Vector3, radius: number, intensity: number, seconds: number): void {
  let players: Player[] = [];
  try {
    players = dim.getPlayers({ location: center, maxDistance: radius });
  } catch {
    return;
  }
  for (const p of players) {
    if (!getData(p).settings.shake) continue;
    const falloff = 1 - (V.dist(p.location, center) / radius) * 0.75;
    const i = clamp(intensity * falloff, 0.02, 4);
    try {
      p.runCommand(`camerashake add @s ${i.toFixed(2)} ${seconds.toFixed(2)} positional`);
    } catch {
      /* command unavailable */
    }
  }
}

/** Brief full-screen colour flash (respects the cinematic setting). */
export function flash(player: Player, r: number, g: number, b: number, hold = 0.05, out = 0.45): void {
  if (!getData(player).settings.cinematic) return;
  try {
    player.camera.fade({ fadeColor: { red: r, green: g, blue: b }, fadeTime: { fadeInTime: 0.04, holdTime: hold, fadeOutTime: out } });
  } catch {
    /* camera unavailable */
  }
}

export function title(player: Player, text: string, subtitle?: string, stay = 30): void {
  if (!getData(player).settings.cinematic) return;
  try {
    player.onScreenDisplay.setTitle(text, { fadeInDuration: 3, stayDuration: stay, fadeOutDuration: 10, subtitle });
  } catch {
    /* player left */
  }
}

/** Layered ground impact used by several Earth arts. */
export function impactBurst(dim: Dimension, at: Vector3, size: number, glow = true): void {
  particle(dim, P.debris, V.up(at, 0.3), { scale: size });
  particle(dim, P.pebbles, V.up(at, 0.3), { scale: size });
  particle(dim, P.dust, V.up(at, 0.4), { scale: size });
  particle(dim, P.dustRing, V.up(at, 0.06), { radius: 1.6 * size, life: 0.6 });
  particle(dim, P.crack, V.up(at, 0.04), { size: 1.1 * size, life: 3.0 });
  if (glow) {
    particle(dim, P.shockwave, V.up(at, 0.1), { radius: 2.2 * size, life: 0.45 });
    particle(dim, P.flash, V.up(at, 0.6), { scale: 1.1 * size });
    particle(dim, P.ember, V.up(at, 0.2), { scale: size });
  }
}
