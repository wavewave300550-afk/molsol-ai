/**
 * Environment materials. All are MeshStandardMaterial underneath (so they share the scene's
 * prefiltered sky light, the sun's soft shadows and fog with the PBR characters), extended
 * through onBeforeCompile with cheap stylisation:
 *
 *  - propMaterial:    painterly world-space colour breakup, wind sway and per-vertex glow
 *                     (reads the Batch `aExtra` attribute).
 *  - terrainMaterial: macro tint patches, paving patterns (running-bond tiles, radial
 *                     arena rings, flagstones) and animated emissive cracks, masked per
 *                     vertex by `aMask` = (paving, cracks).
 *  - foliageMaterial: instanced leaf clusters — wind sway, soft bent normals, a dark-to-
 *                     light canopy gradient, dappled noise and a sunlit rim.
 *  - grassMaterial:   instanced tufts — tip-weighted wind, up-facing normals so tufts melt
 *                     into the ground colour, root-to-tip gradient.
 *
 * Uniform objects (time, noise texture) are shared by reference per environment so one
 * write per frame animates every material.
 */
import * as THREE from 'three';
import { envNoiseTexture, GLSL_COMMON } from './noiseTex';

export interface EnvUniforms {
  uTime: { value: number };
  tNoise: { value: THREE.Texture };
}

export function envUniforms(): EnvUniforms {
  return { uTime: { value: 0 }, tNoise: { value: envNoiseTexture() } };
}

const VERT_HEAD = /* glsl */ `
uniform float uTime;
varying vec3 vWPos;
varying vec3 vWNrm;
`;

// ------------------------------------------------------------------ props
export interface PropMatOpts {
  rough?: number;
  metal?: number;
  /** strength of the painterly colour breakup */
  breakup?: number;
  envIntensity?: number;
  side?: THREE.Side;
  /** sway amplitude for vertices with a wind weight */
  sway?: number;
  /** flat-shaded facets (crystals, cut stone) */
  flat?: boolean;
}

export function propMaterial(u: EnvUniforms, o: PropMatOpts = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: o.rough ?? 0.86,
    metalness: o.metal ?? 0,
    side: o.side ?? THREE.FrontSide,
    envMapIntensity: o.envIntensity ?? 1,
    flatShading: !!o.flat,
  });
  const loc = { uBreak: { value: o.breakup ?? 0.35 }, uSway: { value: o.sway ?? 0.12 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, loc);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}\nattribute vec2 aExtra;\nuniform float uSway;\nvarying float vGlow;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec4 wq = modelMatrix * vec4(transformed, 1.0);
          float sw = aExtra.x * uSway;
          if (sw > 0.0) {
            float ph = uTime * 1.7 + wq.x * 0.37 + wq.z * 0.23;
            transformed.x += (sin(ph) * 0.75 + sin(ph * 2.6 + 1.3) * 0.25) * sw;
            transformed.z += cos(ph * 0.83) * sw * 0.55;
            transformed.y += sin(ph * 1.9) * sw * 0.15;
          }
          vGlow = aExtra.y;
        }`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
      #ifdef USE_INSTANCING
        vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif
        vWNrm = inverseTransformDirection(transformedNormal, viewMatrix);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D tNoise; uniform float uBreak; varying vec3 vWPos; varying vec3 vWNrm; varying float vGlow;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 an = abs(normalize(vWNrm));
          float nTop = texture2D(tNoise, vWPos.xz * 0.19).g;
          float nSide = texture2D(tNoise, vec2(vWPos.x + vWPos.z, vWPos.y) * vec2(0.17, 0.29)).g;
          float n = mix(nSide, nTop, smoothstep(0.55, 0.85, an.y));
          float mac = texture2D(tNoise, vWPos.xz * 0.027 + vWPos.y * 0.013).r;
          diffuseColor.rgb *= (1.0 - uBreak) + uBreak * (0.6 + 0.55 * n) * (0.82 + 0.36 * mac);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vGlow;`);
  };
  m.customProgramCacheKey = () => 'env-prop';
  return m;
}

// ------------------------------------------------------------------ terrain
export interface TerrainMatOpts {
  /** 0 none, 1 running-bond tiles, 2 radial arena rings, 3 flagstones */
  pattern?: 0 | 1 | 2 | 3;
  tile?: number;
  grout?: number;
  groutDark?: number;
  /** colour bleeding into the joints (moss, sand); alpha via groutTintAmt */
  groutTint?: number;
  groutTintAmt?: number;
  /** macro tint pair multiplied over the vertex colours (patchy hue shifts) */
  tintA?: number;
  tintB?: number;
  cracks?: { color: number; intensity: number; scale?: number; width?: number };
  rough?: number;
  metal?: number;
  envIntensity?: number;
  /** strength of the fine painterly detail */
  detail?: number;
}

export function terrainMaterial(u: EnvUniforms, o: TerrainMatOpts = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: o.rough ?? 0.92,
    metalness: o.metal ?? 0,
    envMapIntensity: o.envIntensity ?? 1,
  });
  const pattern = o.pattern ?? 0;
  const cracks = !!o.cracks;
  const loc = {
    uTile: { value: o.tile ?? 1.6 },
    uGrout: { value: o.grout ?? 0.035 },
    uGroutDark: { value: o.groutDark ?? 0.55 },
    uGroutTint: { value: new THREE.Color(o.groutTint ?? 0x000000) },
    uGroutTintAmt: { value: o.groutTintAmt ?? 0 },
    uTintA: { value: new THREE.Color(o.tintA ?? 0xffffff) },
    uTintB: { value: new THREE.Color(o.tintB ?? 0xffffff) },
    uCrackColor: { value: new THREE.Color(o.cracks?.color ?? 0xff6020).multiplyScalar(o.cracks?.intensity ?? 2) },
    uCrackScale: { value: o.cracks?.scale ?? 0.06 },
    uCrackWidth: { value: o.cracks?.width ?? 0.05 },
    uDetail: { value: o.detail ?? 1 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, loc);
    sh.defines = { ...(sh.defines ?? {}), ENV_PATTERN: pattern, ENV_CRACKS: cracks ? 1 : 0 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}\nattribute vec2 aMask;\nvarying vec2 vMask;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vMask = aMask;
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWNrm = inverseTransformDirection(transformedNormal, viewMatrix);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        ${GLSL_COMMON}
        uniform sampler2D tNoise; uniform float uTime;
        uniform float uTile, uGrout, uGroutDark, uCrackScale, uCrackWidth, uDetail;
        uniform vec3 uTintA, uTintB, uCrackColor, uGroutTint; uniform float uGroutTintAmt;
        varying vec3 vWPos; varying vec3 vWNrm; varying vec2 vMask;
        vec3 envPattern(vec2 p) {
        #if ENV_PATTERN == 1
          vec2 q = p / uTile;
          q.x += step(1.0, mod(floor(q.y), 2.0)) * 0.5;
          vec2 id = floor(q); vec2 f = fract(q);
          vec2 e = min(f, 1.0 - f);
          float d = min(e.x, e.y);
          float g = 1.0 - smoothstep(uGrout * 0.35, uGrout + fwidth(d) * 1.5, d);
          float v = envHash12(id);
          float vein = texture2D(tNoise, p * 0.07 + v * 3.1).b;
          v -= (1.0 - smoothstep(0.0, 0.06, vein)) * 0.4;
          return vec3(g, v, 0.0);
        #elif ENV_PATTERN == 2
          float r = length(p);
          float a = atan(p.y, p.x) / 6.2831853 + 0.5;
          float ring = r / uTile; float ri = floor(ring);
          float segs = floor((ri + 0.5) * 4.6) + 3.0;
          float s = a * segs + ri * 0.37; float si = mod(floor(s), segs);
          float er = min(fract(ring), 1.0 - fract(ring));
          float es = min(fract(s), 1.0 - fract(s)) * (6.2831853 * max(r, 0.3) / segs) / uTile;
          float d = ri < 0.5 ? er : min(er, es);
          float g = 1.0 - smoothstep(uGrout * 0.35, uGrout + fwidth(d) * 1.5, d);
          return vec3(g, envHash12(vec2(ri, ri < 0.5 ? 0.0 : si)), ri);
        #elif ENV_PATTERN == 3
          vec4 t = texture2D(tNoise, p / uTile);
          float g = 1.0 - smoothstep(0.0, uGrout + fwidth(t.b) * 1.5, t.b);
          return vec3(g, t.a, 0.0);
        #else
          return vec3(0.0);
        #endif
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 envGlow = vec3(0.0);
        {
          vec2 wp = vWPos.xz;
          float nA = texture2D(tNoise, wp * 0.017).r;
          float nB = texture2D(tNoise, wp * 0.073 + 0.37).g;
          float nC = texture2D(tNoise, wp * vec2(0.31, 0.19) + 0.71).g;
          diffuseColor.rgb *= mix(uTintA, uTintB, smoothstep(0.3, 0.7, nA));
          diffuseColor.rgb *= 1.0 + uDetail * (0.24 * (nB - 0.5) + 0.12 * (nC - 0.5));
          // steep faces get a horizontal strata breakup (cliff layers)
          float steep = 1.0 - smoothstep(0.55, 0.8, abs(normalize(vWNrm).y));
          if (steep > 0.01) {
            float strata = texture2D(tNoise, vec2((vWPos.x + vWPos.z) * 0.05, vWPos.y * 0.55)).g;
            diffuseColor.rgb *= 1.0 - steep * (0.28 - 0.4 * strata * 0.5);
          }
        #if ENV_PATTERN > 0
          float pv = vMask.x;
          if (pv > 0.002) {
            vec3 pt = envPattern(wp);
            vec3 stone = diffuseColor.rgb * (0.84 + 0.32 * pt.y);
            vec3 grout = mix(diffuseColor.rgb * uGroutDark, uGroutTint, uGroutTintAmt);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(stone, grout, pt.x), pv);
          }
        #endif
        #if ENV_CRACKS == 1
          float cm = vMask.y;
          if (cm > 0.002) {
            float e = texture2D(tNoise, wp * uCrackScale + 0.13).b;
            // cracks appear in organic clusters, not as a uniform network
            float cluster = smoothstep(0.42, 0.68, texture2D(tNoise, wp * 0.021 + 0.5).g);
            cm *= mix(0.15, 1.0, cluster);
            float line = (1.0 - smoothstep(0.0, uCrackWidth + fwidth(e) * 1.5, e)) * cm;
            float halo = (1.0 - smoothstep(0.0, uCrackWidth * 4.0, e)) * cm;
            float pulse = 0.7 + 0.3 * sin(uTime * 1.4 + nA * 11.0 + wp.x * 0.17);
            envGlow = uCrackColor * (line + halo * 0.12) * pulse;
            diffuseColor.rgb *= 1.0 - line * 0.7;
          }
        #endif
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += envGlow;`);
  };
  m.customProgramCacheKey = () => `env-terrain-${pattern}-${cracks ? 1 : 0}`;
  return m;
}

// ------------------------------------------------------------------ foliage clusters
let leafTex: THREE.CanvasTexture | null = null;

/** Canvas leaf-clump texture: R = leaf shading (veins, overlap), A = cutout. Cached. */
export function leafTexture(): THREE.CanvasTexture {
  if (leafTex) return leafTex;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, S, S);
  let s = 1234;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 16; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * S * 0.3;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
    const len = S * (0.17 + rnd() * 0.08), wid = len * 0.48;
    const rot = a + (rnd() - 0.5) * 1.2;
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    const v = Math.floor(150 + rnd() * 105);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath();
    g.moveTo(-len / 2, 0);
    g.quadraticCurveTo(0, -wid, len / 2, 0);
    g.quadraticCurveTo(0, wid, -len / 2, 0);
    g.fill();
    g.strokeStyle = `rgba(60,60,60,0.5)`;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-len / 2, 0);
    g.lineTo(len / 2, 0);
    g.stroke();
    g.restore();
  }
  leafTex = new THREE.CanvasTexture(c);
  leafTex.colorSpace = THREE.NoColorSpace;
  leafTex.userData.shared = true;
  return leafTex;
}

export interface FoliageMatOpts {
  sway?: number;
  /** canopy gradient: bottom multiplier and top lift */
  bottom?: number;
  top?: number;
  rim?: number;
  rimStrength?: number;
  rough?: number;
  /** soften the lighting by bending normals upward (0..1) */
  soft?: number;
  dapple?: number;
}

export function foliageMaterial(u: EnvUniforms, o: FoliageMatOpts = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: o.rough ?? 0.8, metalness: 0, vertexColors: false });
  const loc = {
    uSway: { value: o.sway ?? 0.05 },
    uBottom: { value: o.bottom ?? 0.5 },
    uTop: { value: o.top ?? 0.18 },
    uRim: { value: new THREE.Color(o.rim ?? 0xfff2c0) },
    uRimStr: { value: o.rimStrength ?? 0.35 },
    uSoft: { value: o.soft ?? 0.55 },
    uDapple: { value: o.dapple ?? 0.35 },
    tLeaf: { value: leafTexture() },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, loc);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}\nuniform float uSway, uSoft;\nvarying float vLeafY;\nattribute vec2 aLeafUv;\nattribute float aCard;\nvarying vec2 vLeafUv;\nvarying float vCard;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        objectNormal = normalize(objectNormal + vec3(0.0, uSoft, 0.0));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
        #ifdef USE_INSTANCING
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          vec3 ip = vec3(0.0);
        #endif
          vec3 wi = (modelMatrix * vec4(ip, 1.0)).xyz;
          float ph = uTime * 1.3 + wi.x * 0.29 + wi.z * 0.31 + wi.y * 0.2;
          float sw = (0.55 + position.y * 0.45) * uSway;
          transformed.x += (sin(ph) + 0.35 * sin(ph * 2.9)) * sw;
          transformed.z += cos(ph * 0.77) * sw * 0.6;
          vLeafY = position.y;
          vLeafUv = aLeafUv;
          vCard = aCard;
        }`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #ifdef USE_INSTANCING
        vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #endif
        vWNrm = inverseTransformDirection(transformedNormal, viewMatrix);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tNoise; uniform sampler2D tLeaf; uniform float uBottom, uTop, uRimStr, uDapple; uniform vec3 uRim;
        varying vec3 vWPos; varying vec3 vWNrm; varying float vLeafY; varying vec2 vLeafUv; varying float vCard;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec4 lt = texture2D(tLeaf, vLeafUv);
          if (vCard > 0.5 && lt.a < 0.5) discard;
          diffuseColor.rgb *= mix(1.0, 0.7 + 0.45 * lt.r, vCard);
        }
        float leafG = smoothstep(-1.0, 1.0, vLeafY);
        diffuseColor.rgb *= mix(uBottom, 1.0 + uTop, leafG);
        {
          float n = texture2D(tNoise, vWPos.xz * 0.42 + vWPos.y * 0.31).g;
          float n2 = texture2D(tNoise, vec2(vWPos.x - vWPos.z, vWPos.y) * 0.7).r;
          diffuseColor.rgb *= 1.0 - uDapple * 0.5 + uDapple * (0.55 * n + 0.45 * n2);
        }`)
      .replace('#include <opaque_fragment>', `
        {
          float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.4);
          outgoingLight += uRim * rimF * uRimStr * (0.35 + 0.65 * leafG) * diffuseColor.rgb * 2.0;
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'env-foliage';
  return m;
}

// ------------------------------------------------------------------ grass tufts
export function grassMaterial(u: EnvUniforms, o: { sway?: number; root?: number; tip?: number } = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.8 });
  const loc = { uSway: { value: o.sway ?? 0.14 }, uRoot: { value: o.root ?? 0.5 }, uTip: { value: o.tip ?? 1.2 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, loc);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}\nuniform float uSway;\nvarying float vBlade;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        objectNormal = vec3(0.0, 1.0, 0.0);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
        #ifdef USE_INSTANCING
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          vec3 ip = vec3(0.0);
        #endif
          vec3 wi = (modelMatrix * vec4(ip, 1.0)).xyz;
          float h = position.y;
          float ph = uTime * 2.1 + wi.x * 0.45 + wi.z * 0.33;
          float gust = 0.6 + 0.4 * sin(uTime * 0.37 + wi.x * 0.05);
          float b = h * h * uSway * gust;
          transformed.x += (sin(ph) * 0.8 + 0.6) * b;
          transformed.z += cos(ph * 0.7) * b * 0.5;
          vBlade = h;
        }`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
      #ifdef USE_INSTANCING
        vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif
        vWNrm = vec3(0.0, 1.0, 0.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tNoise; uniform float uRoot, uTip; varying vec3 vWPos; varying float vBlade;`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal = normalize(vNormal);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(uRoot, uTip, smoothstep(0.0, 1.0, vBlade));
        diffuseColor.rgb *= 0.85 + 0.3 * texture2D(tNoise, vWPos.xz * 0.05).r;`);
  };
  m.customProgramCacheKey = () => 'env-grass';
  return m;
}

// ------------------------------------------------------------------ unlit helpers
/** Unlit vertex-coloured material for far silhouettes (no fog: colours are pre-hazed). */
export function backdropMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: true });
}

// ------------------------------------------------------------------ cloud puffs
/**
 * Instanced cloud puffs: soft up-bent normals, a bright crown fading to a cool belly and a
 * translucent lift so the shadow side never goes grey. Fogged like everything else.
 */
export function cloudMaterial(o: { belly?: number; lift?: number } = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.6 });
  const loc = { uBelly: { value: new THREE.Color(o.belly ?? 0x9aaad0) }, uLift: { value: o.lift ?? 0.35 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, loc);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vCY;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal = normalize(objectNormal + vec3(0.0, 0.7, 0.0));')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vCY = position.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uBelly; uniform float uLift; varying float vCY;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float cy = smoothstep(-0.9, 0.8, vCY);
        diffuseColor.rgb *= mix(uBelly, vec3(1.08), cy);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * uLift * (0.6 + 0.4 * cy);`);
  };
  m.customProgramCacheKey = () => 'env-cloud';
  return m;
}
