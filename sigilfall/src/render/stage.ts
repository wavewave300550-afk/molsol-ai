/**
 * Stage: owns the single WebGLRenderer + animation loop and shows one View at a time.
 * Adapts the pixel ratio to keep frame times stable on phones.
 */
import * as THREE from 'three';
import { setSharedRenderer } from './lighting';
import { DEFAULT_GRADE, PostFX, type Grade, type PostPulse, type Quality } from './post';

export interface View {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** dt is real seconds (views apply their own time scale) */
  update(dt: number, t: number): void;
  resize?(w: number, h: number): void;
  dispose(): void;
  /** colour grade this view wants (the stage eases towards it) */
  grade?(): Partial<Grade>;
  /** transient screen effects owned and decayed by the view */
  pulse?: PostPulse;
  /** set by the stage each frame: false when post-processing is off (views fall back to DOM effects) */
  postActive?: boolean;
}

type PreRender = () => void;

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  view: View | null = null;
  w = 1;
  h = 1;
  t = 0;
  private last = -1;
  private maxDpr: number;
  private dpr: number;
  private ft: number[] = [];
  private pre: PreRender[] = [];
  private raf = 0;
  /** frames per second estimate (debug / tests) */
  fps = 60;
  readonly post: PostFX;
  private lastView: View | null = null;

  constructor(private container: HTMLElement) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.setClearColor(0x000000, 0);
    this.renderer = r;
    setSharedRenderer(r);
    this.canvas = r.domElement;
    this.canvas.className = 'gl';
    container.appendChild(this.canvas);
    this.post = new PostFX(r);
    const q = new URLSearchParams(location.search).get('fx');
    if (q === 'low' || q === 'medium' || q === 'high') this.setQuality(q);
    if (q === 'off') this.post.enabled = false;
    const dev = window.devicePixelRatio || 1;
    this.maxDpr = Math.min(dev, 2);
    this.dpr = this.maxDpr;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Show a view (the caller owns disposal of the previous one). */
  setView(v: View | null): void {
    this.view = v;
    if (v) v.resize?.(this.w, this.h);
  }

  /** run a callback right before the next render (e.g. portrait snapshots) */
  beforeRender(fn: PreRender): void {
    this.pre.push(fn);
  }

  resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.w = w;
    this.h = h;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.post.setSize(w, h, this.dpr);
    this.view?.resize?.(w, h);
  }

  setQuality(q: Quality): void {
    this.post.quality = q;
  }

  private adapt(dt: number): void {
    this.ft.push(dt);
    if (this.ft.length < 90) return;
    const avg = this.ft.reduce((a, b) => a + b, 0) / this.ft.length;
    this.ft.length = 0;
    this.fps = 1 / avg;
    let next = this.dpr;
    if (avg > 1 / 40 && this.dpr > 1) next = Math.max(1, this.dpr - 0.25);
    else if (avg < 1 / 57 && this.dpr < this.maxDpr) next = Math.min(this.maxDpr, this.dpr + 0.25);
    else if (avg > 1 / 34 && this.dpr <= 1 && this.post.quality !== 'low') this.post.quality = this.post.quality === 'high' ? 'medium' : 'low';
    if (next !== this.dpr) {
      this.dpr = next;
      this.resize();
    }
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = this.last < 0 ? 1 / 60 : Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.t += dt;
    if (this.pre.length) {
      const list = this.pre;
      this.pre = [];
      for (const fn of list) {
        try { fn(); } catch (e) { console.error(e); }
      }
    }
    const v = this.view;
    if (v) {
      v.postActive = this.post.enabled;
      v.update(dt, this.t);
      this.renderer.setViewport(0, 0, this.w, this.h);
      this.renderer.setScissorTest(false);
      const target = v.grade?.() ?? {};
      // snap on the very first view, then ease (keeps cross-scene transitions soft)
      const k = this.lastView ? 1 - Math.exp(-dt * 3.5) : 1;
      this.post.blendTo({ ...DEFAULT_GRADE, ...target }, k);
      this.lastView = v;
      const p = this.post.pulse;
      if (v.pulse) {
        p.flash = v.pulse.flash;
        p.flashColor.copy(v.pulse.flashColor);
        p.radial = v.pulse.radial;
        p.radialCenter.copy(v.pulse.radialCenter);
        p.chroma = v.pulse.chroma;
        p.dim = v.pulse.dim;
      } else {
        p.flash = 0; p.radial = 0; p.chroma = 0; p.dim = 0;
      }
      this.post.render(v.scene, v.camera, this.t);
    } else {
      this.renderer.clear();
    }
    if (document.visibilityState === 'visible') this.adapt(dt);
  };

  stop(): void {
    cancelAnimationFrame(this.raf);
  }
}
