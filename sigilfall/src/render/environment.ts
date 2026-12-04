/**
 * Diorama environments: painterly sky, sculpted terrain, themed architecture and
 * vegetation, animated liquids and GPU-driven atmosphere for each region of Elderwyn.
 *
 * Each theme lives in ./env/themes/* and builds into a handful of merged / instanced
 * meshes through the Kit (≈15–30 draw calls). Everything animated (wind, water, lava,
 * particles, light shafts, clouds) runs in shaders off one shared time uniform, so
 * `update()` is a single uniform write per frame.
 */
import * as THREE from 'three';
import type { EnvTheme } from '../data/campaign';
import { bakeSkyEnvironment } from './lighting';
import type { Grade } from './post';
import type { Fx } from './vfx/effects';
import { Kit } from './env/kit';
import { buildSky } from './env/sky';
import type { ThemeOut } from './env/theme';
import { disposeTree } from './env/util';
import { verdant } from './env/themes/verdant';
import { cinder } from './env/themes/cinder';
import { gloam } from './env/themes/gloam';
import { twilight } from './env/themes/twilight';
import { rift } from './env/themes/rift';
import { tower } from './env/themes/tower';
import { altar } from './env/themes/altar';

export interface Environment {
  group: THREE.Group;
  theme: EnvTheme;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  baseSun: number;
  baseHemi: number;
  /** colour grade for this theme (post-processing) */
  grade: Partial<Grade>;
  /** prefiltered image-based lighting for PBR materials (views assign it to scene.environment) */
  envMap: THREE.Texture | null;
  envIntensity: number;
  /** distance fog for battle and menu cameras */
  fog: { color: number; near: number; far: number; menuNear?: number; menuFar?: number };
  update(dt: number, t: number, fx: Fx | null): void;
  dispose(): void;
}

const BUILDERS: Record<EnvTheme, (k: Kit) => ThemeOut> = { verdant, cinder, gloam, twilight, rift, tower, altar };
const SEEDS: Record<EnvTheme, number> = { verdant: 101, cinder: 202, gloam: 303, twilight: 404, rift: 505, tower: 606, altar: 707 };

export function buildEnvironment(theme: EnvTheme): Environment {
  const kit = new Kit(SEEDS[theme]);
  const def = BUILDERS[theme](kit);
  kit.finish();

  const group = new THREE.Group();
  group.name = `env-${theme}`;
  group.add(buildSky(def.sky, kit.u).group);
  group.add(kit.group);

  const hemi = new THREE.HemisphereLight(def.hemi.sky, def.hemi.ground, def.hemi.intensity);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(def.sun.color, def.sun.intensity);
  sun.position.set(...def.sun.pos);
  sun.castShadow = true;
  const [ex, ey] = def.shadowExtent ?? [11.5, 9];
  const sc = sun.shadow.camera;
  sc.left = -ex; sc.right = ex; sc.top = ey; sc.bottom = -ey; sc.near = 1; sc.far = 50;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  group.add(sun);
  group.add(sun.target);
  for (const l of (def.lights ?? []).slice(0, 2)) {
    const p = new THREE.PointLight(l.color, l.intensity, l.distance, l.decay ?? 1.6);
    p.position.set(...l.pos);
    group.add(p);
  }

  const envMap = bakeSkyEnvironment(def.ibl);
  return {
    group, theme, sun, hemi,
    baseSun: def.sun.intensity,
    baseHemi: def.hemi.intensity,
    grade: def.grade,
    envMap,
    envIntensity: def.envIntensity,
    fog: def.fog,
    update(dt, t) {
      kit.u.uTime.value = t;
      kit.update(dt, t);
    },
    dispose() {
      disposeTree(group);
      group.removeFromParent();
    },
  };
}
