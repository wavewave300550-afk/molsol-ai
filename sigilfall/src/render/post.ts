/**
 * PostFX: HDR post-processing tuned for phones.
 *
 *   scene → MSAA half-float target → bloom (dual-filter mip chain) → composite
 *
 * The composite pass does filmic tone mapping, colour grading (lift/gain, contrast,
 * saturation), a miniature tilt-shift blur, vignette, fine grain, plus transient
 * combat effects (screen flash, radial zoom blur, chromatic split) that views drive
 * per frame. Everything is a single full-screen triangle per pass; bloom and blur
 * run at half resolution and below, so the whole chain stays cheap on iPhone GPUs.
 */
import * as THREE from 'three';

/** Slow-moving look of a scene (lerped smoothly when views change). */
export interface Grade {
  exposure: number;
  /** 0 = Khronos neutral (hue-faithful), 1 = ACES filmic (punchier) */
  filmic: number;
  contrast: number;
  saturation: number;
  /** shadow tint (added) */
  lift: [number, number, number];
  /** highlight tint (multiplied) */
  gain: [number, number, number];
  bloom: number;
  bloomThreshold: number;
  bloomRadius: number;
  vignette: number;
  /** 0..1 strength of the miniature tilt-shift blur */
  tilt: number;
  /** focus band centre (0 = bottom, 1 = top of screen) and half-height */
  tiltCenter: number;
  tiltWidth: number;
  grain: number;
}

/** Fast transient effects (set by views every frame; they own the decay). */
export interface PostPulse {
  flash: number;
  flashColor: THREE.Color;
  /** radial zoom blur strength and centre in UV */
  radial: number;
  radialCenter: THREE.Vector2;
  /** chromatic split in pixels */
  chroma: number;
  /** darken everything but the brightest things (ultimate spotlight) */
  dim: number;
}

export const DEFAULT_GRADE: Grade = {
  exposure: 1.0,
  filmic: 0.55,
  contrast: 1.06,
  saturation: 1.08,
  lift: [0.0, 0.0, 0.0],
  gain: [1, 1, 1],
  bloom: 0.55,
  bloomThreshold: 0.92,
  bloomRadius: 0.75,
  vignette: 0.32,
  tilt: 0,
  tiltCenter: 0.42,
  tiltWidth: 0.24,
  grain: 0.012,
};

export function newPulse(): PostPulse {
  return { flash: 0, flashColor: new THREE.Color(1, 1, 1), radial: 0, radialCenter: new THREE.Vector2(0.5, 0.5), chroma: 0, dim: 0 };
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const PREFILTER = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 texel; uniform float threshold; uniform float knee; uniform float useThreshold;
varying vec2 vUv;
vec3 tap(vec2 o) { return texture2D(tSrc, vUv + o * texel).rgb; }
void main() {
  // 4-tap box with a Karis-style average to tame fireflies
  vec3 a = tap(vec2(-1.0, -1.0)), b = tap(vec2(1.0, -1.0)), c = tap(vec2(-1.0, 1.0)), d = tap(vec2(1.0, 1.0));
  float wa = 1.0 / (1.0 + max(a.r, max(a.g, a.b)));
  float wb = 1.0 / (1.0 + max(b.r, max(b.g, b.b)));
  float wc = 1.0 / (1.0 + max(c.r, max(c.g, c.b)));
  float wd = 1.0 / (1.0 + max(d.r, max(d.g, d.b)));
  vec3 col = (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);
  if (useThreshold > 0.5) {
    float br = max(col.r, max(col.g, col.b));
    float soft = clamp(br - threshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    float contrib = max(soft, br - threshold) / max(br, 1e-4);
    col *= max(contrib, 0.0);
  }
  gl_FragColor = vec4(min(col, vec3(64.0)), 1.0);
}`;

const DOWN = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 texel; varying vec2 vUv;
void main() {
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += texture2D(tSrc, vUv + vec2(-1.0, -1.0) * texel).rgb;
  s += texture2D(tSrc, vUv + vec2( 1.0, -1.0) * texel).rgb;
  s += texture2D(tSrc, vUv + vec2(-1.0,  1.0) * texel).rgb;
  s += texture2D(tSrc, vUv + vec2( 1.0,  1.0) * texel).rgb;
  gl_FragColor = vec4(s / 8.0, 1.0);
}`;

const UP = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 texel; uniform float weight; varying vec2 vUv;
void main() {
  vec3 s = vec3(0.0);
  s += texture2D(tSrc, vUv + vec2(-2.0, 0.0) * texel).rgb;
  s += texture2D(tSrc, vUv + vec2( 2.0, 0.0) * texel).rgb;
  s += texture2D(tSrc, vUv + vec2(0.0, -2.0) * texel).rgb;
  s += texture2D(tSrc, vUv + vec2(0.0,  2.0) * texel).rgb;
  s += texture2D(tSrc, vUv + vec2(-1.0, -1.0) * texel).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2( 1.0, -1.0) * texel).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(-1.0,  1.0) * texel).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2( 1.0,  1.0) * texel).rgb * 2.0;
  gl_FragColor = vec4(s / 12.0 * weight, 1.0);
}`;

const COMPOSITE = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tBlur;
uniform vec2 res; uniform float time;
uniform float exposure, filmic, contrast, saturation, bloom, vignette, grain;
uniform vec3 lift, gain;
uniform float tilt, tiltCenter, tiltWidth, useBlur;
uniform float flash; uniform vec3 flashColor;
uniform float radial; uniform vec2 radialCenter; uniform float chroma; uniform float dim;
varying vec2 vUv;

vec3 neutralTM(vec3 color) {
  const float startCompression = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}
vec3 rrtOdt(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 acesTM(vec3 color) {
  const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color = inM * (color / 0.6);
  color = rrtOdt(color);
  return clamp(outM * color, 0.0, 1.0);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

vec3 sceneAt(vec2 uv) {
  if (chroma > 0.01) {
    vec2 dir = (uv - 0.5) * chroma / res * 2.0;
    return vec3(texture2D(tScene, uv + dir).r, texture2D(tScene, uv).g, texture2D(tScene, uv - dir).b);
  }
  return texture2D(tScene, uv).rgb;
}

void main() {
  vec2 uv = vUv;
  vec3 col;
  if (radial > 0.002) {
    vec2 d = (uv - radialCenter) * radial;
    col = vec3(0.0);
    for (int i = 0; i < 8; i++) col += sceneAt(uv - d * (float(i) / 7.0));
    col /= 8.0;
  } else col = sceneAt(uv);

  if (useBlur > 0.5) {
    float band = abs(uv.y - tiltCenter) - tiltWidth;
    float m = smoothstep(0.0, 0.32, band) * tilt;
    // edges of the frame also soften a touch (lens feel)
    m = max(m, smoothstep(0.42, 0.62, abs(uv.x - 0.5)) * tilt * 0.55);
    col = mix(col, texture2D(tBlur, uv).rgb, clamp(m, 0.0, 1.0));
  }

  vec3 bl = texture2D(tBloom, uv).rgb;
  if (dim > 0.0) {
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col *= mix(1.0, smoothstep(0.0, 1.6, l) * 0.6 + 0.22, dim);
  }
  col += bl * bloom;
  col *= exposure;
  col = mix(neutralTM(col), acesTM(col), filmic);

  // grade (in display-ish space, before encoding)
  col = col * gain + lift * (1.0 - col);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lum), col, saturation);
  col = clamp((col - 0.5) * contrast + 0.5, 0.0, 1.0);

  // vignette
  vec2 q = uv - 0.5; q.x *= res.x / res.y * 0.75;
  col *= 1.0 - vignette * smoothstep(0.25, 0.95, length(q) * 1.25);

  col = mix(col, flashColor, clamp(flash, 0.0, 1.0));
  col += (hash(uv * res + fract(time) * 91.7) - 0.5) * grain;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  #include <colorspace_fragment>
}`;

function rt(w: number, h: number, type: THREE.TextureDataType, samples = 0, depth = false): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    type, format: THREE.RGBAFormat, depthBuffer: depth, stencilBuffer: false, samples,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
  });
  t.texture.colorSpace = THREE.LinearSRGBColorSpace;
  return t;
}

export type Quality = 'high' | 'medium' | 'low';

export class PostFX {
  readonly grade: Grade = { ...DEFAULT_GRADE, lift: [...DEFAULT_GRADE.lift], gain: [...DEFAULT_GRADE.gain] };
  readonly pulse: PostPulse = newPulse();
  quality: Quality = 'high';
  enabled = true;
  private sceneRT: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private blurA: THREE.WebGLRenderTarget;
  private blurB: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private qScene = new THREE.Scene();
  private mPre: THREE.ShaderMaterial;
  private mDown: THREE.ShaderMaterial;
  private mUp: THREE.ShaderMaterial;
  private mComp: THREE.ShaderMaterial;
  private w = 1;
  private h = 1;
  private float: THREE.TextureDataType;

  constructor(private renderer: THREE.WebGLRenderer) {
    const gl = renderer.getContext();
    const webgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    const canHalf = webgl2 || !!renderer.extensions.get('OES_texture_half_float');
    this.float = canHalf ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.sceneRT = rt(1, 1, this.float, webgl2 ? 4 : 0, true);
    this.blurA = rt(1, 1, this.float);
    this.blurB = rt(1, 1, this.float);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mk = (fs: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
    this.mPre = mk(PREFILTER, { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 1 }, knee: { value: 0.5 }, useThreshold: { value: 1 } });
    this.mDown = mk(DOWN, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } });
    this.mUp = mk(UP, { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, weight: { value: 1 } });
    this.mUp.blending = THREE.AdditiveBlending;
    this.mUp.transparent = true;
    this.mComp = mk(COMPOSITE, {
      tScene: { value: null }, tBloom: { value: null }, tBlur: { value: null },
      res: { value: new THREE.Vector2(1, 1) }, time: { value: 0 },
      exposure: { value: 1 }, filmic: { value: 0.5 }, contrast: { value: 1 }, saturation: { value: 1 }, bloom: { value: 0.5 },
      vignette: { value: 0.3 }, grain: { value: 0.02 }, lift: { value: new THREE.Vector3() }, gain: { value: new THREE.Vector3(1, 1, 1) },
      tilt: { value: 0 }, tiltCenter: { value: 0.45 }, tiltWidth: { value: 0.2 }, useBlur: { value: 0 },
      flash: { value: 0 }, flashColor: { value: new THREE.Color(1, 1, 1) }, radial: { value: 0 }, radialCenter: { value: new THREE.Vector2(0.5, 0.5) },
      chroma: { value: 0 }, dim: { value: 0 },
    });
    this.quad = new THREE.Mesh(geo, this.mComp);
    this.quad.frustumCulled = false;
    this.qScene.add(this.quad);
  }

  setSize(w: number, h: number, dpr: number): void {
    const W = Math.max(1, Math.round(w * dpr));
    const H = Math.max(1, Math.round(h * dpr));
    if (W === this.w && H === this.h && this.mips.length) return;
    this.w = W;
    this.h = H;
    this.sceneRT.setSize(W, H);
    for (const m of this.mips) m.dispose();
    this.mips = [];
    let mw = W >> 1, mh = H >> 1;
    for (let i = 0; i < 6 && mw > 4 && mh > 4; i++) {
      this.mips.push(rt(mw, mh, this.float));
      mw >>= 1;
      mh >>= 1;
    }
    this.blurA.setSize(Math.max(1, W >> 2), Math.max(1, H >> 2));
    this.blurB.setSize(Math.max(1, W >> 3), Math.max(1, H >> 3));
    (this.mComp.uniforms.res.value as THREE.Vector2).set(W, H);
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null, clear = true): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    if (clear) this.renderer.clear(true, false, false);
    this.renderer.render(this.qScene, this.cam);
  }

  /** Blend the current grade toward `target` (k = 0..1 per call). */
  blendTo(target: Partial<Grade>, k: number): void {
    const g = this.grade as unknown as Record<string, number | number[]>;
    for (const [key, v] of Object.entries(target)) {
      if (Array.isArray(v)) {
        const cur = g[key] as number[];
        for (let i = 0; i < 3; i++) cur[i] += ((v as number[])[i] - cur[i]) * k;
      } else if (typeof v === 'number') g[key] = (g[key] as number) + (v - (g[key] as number)) * k;
    }
  }

  render(scene: THREE.Scene, camera: THREE.Camera, t: number): void {
    const r = this.renderer;
    if (!this.enabled) {
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }
    const g = this.grade;
    const p = this.pulse;
    const prevAuto = r.autoClear;
    r.autoClear = false;

    // 1) scene into the HDR buffer
    r.setRenderTarget(this.sceneRT);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, false);
    r.render(scene, camera);

    // 2) bloom
    const doBloom = this.quality !== 'low' && g.bloom > 0.01 && this.mips.length > 2;
    if (doBloom) {
      const levels = this.quality === 'high' ? this.mips.length : Math.min(4, this.mips.length);
      const pu = this.mPre.uniforms;
      pu.tSrc.value = this.sceneRT.texture;
      (pu.texel.value as THREE.Vector2).set(1 / this.w, 1 / this.h);
      pu.threshold.value = g.bloomThreshold;
      pu.knee.value = Math.max(0.05, g.bloomThreshold * 0.5);
      pu.useThreshold.value = 1;
      this.pass(this.mPre, this.mips[0]);
      for (let i = 1; i < levels; i++) {
        const src = this.mips[i - 1];
        this.mDown.uniforms.tSrc.value = src.texture;
        (this.mDown.uniforms.texel.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
        this.pass(this.mDown, this.mips[i]);
      }
      for (let i = levels - 1; i > 0; i--) {
        const src = this.mips[i];
        this.mUp.uniforms.tSrc.value = src.texture;
        (this.mUp.uniforms.texel.value as THREE.Vector2).set(0.5 / src.width, 0.5 / src.height);
        // larger radius = keep more of the wide, soft levels
        this.mUp.uniforms.weight.value = 0.55 + g.bloomRadius * 0.45;
        this.pass(this.mUp, this.mips[i - 1], false);
      }
    }

    // 3) tilt-shift blur source (quarter → eighth → quarter, unthresholded)
    const doBlur = g.tilt > 0.01 && this.quality !== 'low';
    if (doBlur) {
      const pu = this.mPre.uniforms;
      pu.tSrc.value = this.sceneRT.texture;
      (pu.texel.value as THREE.Vector2).set(1.5 / this.w, 1.5 / this.h);
      pu.useThreshold.value = 0;
      this.pass(this.mPre, this.blurA);
      this.mDown.uniforms.tSrc.value = this.blurA.texture;
      (this.mDown.uniforms.texel.value as THREE.Vector2).set(1 / this.blurA.width, 1 / this.blurA.height);
      this.pass(this.mDown, this.blurB);
      this.mUp.uniforms.tSrc.value = this.blurB.texture;
      (this.mUp.uniforms.texel.value as THREE.Vector2).set(1 / this.blurB.width, 1 / this.blurB.height);
      this.mUp.uniforms.weight.value = 1;
      this.mUp.blending = THREE.NoBlending;
      this.pass(this.mUp, this.blurA);
      this.mUp.blending = THREE.AdditiveBlending;
    }

    // 4) composite to screen
    const u = this.mComp.uniforms;
    u.tScene.value = this.sceneRT.texture;
    u.tBloom.value = doBloom ? this.mips[0].texture : null;
    u.bloom.value = doBloom ? g.bloom : 0;
    u.tBlur.value = this.blurA.texture;
    u.useBlur.value = doBlur ? 1 : 0;
    u.time.value = t;
    u.exposure.value = g.exposure;
    u.filmic.value = g.filmic;
    u.contrast.value = g.contrast;
    u.saturation.value = g.saturation;
    u.vignette.value = g.vignette;
    u.grain.value = this.quality === 'low' ? 0 : g.grain;
    (u.lift.value as THREE.Vector3).set(...g.lift);
    (u.gain.value as THREE.Vector3).set(...g.gain);
    u.tilt.value = g.tilt;
    u.tiltCenter.value = g.tiltCenter;
    u.tiltWidth.value = g.tiltWidth;
    u.flash.value = p.flash;
    (u.flashColor.value as THREE.Color).copy(p.flashColor);
    u.radial.value = this.quality === 'low' ? 0 : p.radial;
    (u.radialCenter.value as THREE.Vector2).copy(p.radialCenter);
    u.chroma.value = p.chroma;
    u.dim.value = p.dim;
    this.pass(this.mComp, null);
    r.autoClear = prevAuto;
  }

  dispose(): void {
    this.sceneRT.dispose();
    this.blurA.dispose();
    this.blurB.dispose();
    for (const m of this.mips) m.dispose();
    for (const m of [this.mPre, this.mDown, this.mUp, this.mComp]) m.dispose();
    this.quad.geometry.dispose();
  }
}
