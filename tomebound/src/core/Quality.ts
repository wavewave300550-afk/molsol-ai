export type QualityLevel = 'auto' | 'high' | 'medium' | 'low';

export interface QualitySettings {
  level: Exclude<QualityLevel, 'auto'>;
  maxPixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  bloom: boolean;
  msaa: number;
  maxParticles: number;
  particleDensity: number;
  maxPoolLights: number;
}

const PRESETS: Record<Exclude<QualityLevel, 'auto'>, QualitySettings> = {
  high: { level: 'high', maxPixelRatio: 2, shadows: true, shadowMapSize: 2048, bloom: true, msaa: 4, maxParticles: 3000, particleDensity: 1, maxPoolLights: 5 },
  medium: { level: 'medium', maxPixelRatio: 1.5, shadows: true, shadowMapSize: 1024, bloom: true, msaa: 2, maxParticles: 2000, particleDensity: 0.75, maxPoolLights: 4 },
  low: { level: 'low', maxPixelRatio: 1, shadows: false, shadowMapSize: 512, bloom: true, msaa: 0, maxParticles: 1200, particleDensity: 0.5, maxPoolLights: 3 },
};

export function isMobileDevice(): boolean {
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return coarse || /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}

/**
 * Picks a preset for the device and adapts render resolution at runtime:
 * if frame times stay high, the pixel ratio is lowered (and raised again when
 * there is headroom), keeping combat responsive on phones.
 */
export class Quality {
  choice: QualityLevel;
  settings: QualitySettings;
  /** Live resolution scale applied on top of the preset's pixel ratio cap. */
  resolutionScale = 1;
  private samples: number[] = [];
  private timer = 0;
  onResolutionChange: (() => void) | null = null;

  constructor(choice: QualityLevel = 'auto') {
    this.choice = choice;
    this.settings = this.resolve(choice);
  }

  private resolve(choice: QualityLevel): QualitySettings {
    if (choice !== 'auto') return { ...PRESETS[choice] };
    return { ...(isMobileDevice() ? PRESETS.medium : PRESETS.high) };
  }

  set(choice: QualityLevel): void {
    this.choice = choice;
    this.settings = this.resolve(choice);
    this.resolutionScale = 1;
  }

  pixelRatio(): number {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.max(0.6, Math.min(dpr, this.settings.maxPixelRatio) * this.resolutionScale);
  }

  /** Feed frame times (seconds); adjusts resolution every 2 seconds in auto mode. */
  sample(dt: number): void {
    if (this.choice !== 'auto') return;
    this.samples.push(dt);
    this.timer += dt;
    if (this.timer < 2) return;
    this.timer = 0;
    const sorted = [...this.samples].sort((a, b) => a - b);
    this.samples.length = 0;
    const p75 = sorted[Math.floor(sorted.length * 0.75)] ?? 0.016;
    let changed = false;
    if (p75 > 1 / 45 && this.resolutionScale > 0.55) {
      this.resolutionScale = Math.max(0.55, this.resolutionScale - 0.12);
      changed = true;
    } else if (p75 < 1 / 58 && this.resolutionScale < 1) {
      this.resolutionScale = Math.min(1, this.resolutionScale + 0.06);
      changed = true;
    }
    if (changed) this.onResolutionChange?.();
  }
}
