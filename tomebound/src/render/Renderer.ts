import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { Quality } from '../core/Quality';
import { cutoutResolution } from './materials';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignette: { value: 0.32 },
    uDamage: { value: 0 },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFadeColor: { value: new THREE.Color(0x05030a) },
    uSaturation: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uDamage;
    uniform float uTime;
    uniform float uFade;
    uniform vec3 uFadeColor;
    uniform float uSaturation;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      float r = dot(d, d);
      // gentle cool shadows / warm highlights split-tone
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, uSaturation * 1.06);
      c.rgb += mix(vec3(-0.008, -0.004, 0.018), vec3(0.012, 0.006, -0.01), smoothstep(0.2, 0.8, l));
      c.rgb *= 1.0 - uVignette * smoothstep(0.08, 0.55, r) * 1.4;
      // damage pulse: red at the edges
      c.rgb = mix(c.rgb, vec3(0.7, 0.04, 0.08), uDamage * smoothstep(0.05, 0.45, r));
      c.rgb += (hash(vUv * 731.0) - 0.5) * 0.018;
      c.rgb = mix(c.rgb, uFadeColor, uFade);
      gl_FragColor = c;
    }
  `,
};

/**
 * WebGL renderer + post stack: scene → bloom (HDR) → ACES tone map / sRGB →
 * colour grade, vignette, damage tint and fades.
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloom: UnrealBloomPass;
  readonly grade: ShaderPass;
  private width = 1;
  private height = 1;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private quality: Quality,
  ) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.05;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    const q = quality.settings;
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: q.msaa });
    this.composer = new EffectComposer(this.gl, rt);
    this.renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.55, 0.82);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.grade);
    this.applyQuality();
  }

  applyQuality(): void {
    const q = this.quality.settings;
    this.gl.shadowMap.enabled = q.shadows;
    this.bloom.enabled = q.bloom;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples !== q.msaa) {
        rt.samples = q.msaa;
        rt.dispose();
      }
    }
    this.resize(this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const pr = this.quality.pixelRatio();
    this.gl.setPixelRatio(pr);
    this.gl.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.width, this.height);
    // bloom at reduced resolution is visually identical and much cheaper
    this.bloom.setSize(Math.ceil((this.width * pr) / 2), Math.ceil((this.height * pr) / 2));
    cutoutResolution.value.set(this.width * pr, this.height * pr);
  }

  get drawingBufferHeight(): number {
    return this.height * this.quality.pixelRatio();
  }

  render(scene: THREE.Scene, camera: THREE.Camera, dt: number): void {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.grade.uniforms.uTime.value = (this.grade.uniforms.uTime.value + dt) % 100;
    this.composer.render(dt);
  }
}
