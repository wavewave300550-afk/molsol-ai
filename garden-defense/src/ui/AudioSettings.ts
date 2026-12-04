import { MUSIC_ICON, SOUND_OFF, SOUND_ON } from "./icons.ts";

/** What the settings control (the audio engine, or a stand-in in tests). */
export interface AudioControls {
  readonly muted: boolean;
  readonly musicVolume: number;
  readonly sfxVolume: number;
  setMuted(muted: boolean): void;
  setMusicVolume(level: number): void;
  setSfxVolume(level: number): void;
  unlock(): void;
}

/** The bits of `Storage` the settings need. */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AudioSettingsOptions {
  /** Where the settings are kept. */
  key?: string;
  /** The older on/off-only setting, read once if there is nothing newer. */
  legacyMuteKey?: string;
  /** Feedback while dragging a slider (0..1), and a sample sound when an effects slider is let go. */
  tick?: (level: number) => void;
  sample?: () => void;
  /** A click when the mute switch is flipped. */
  toggled?: (muted: boolean) => void;
}

export const AUDIO_SETTINGS_KEY = "sprout-siege:audio";
export const DEFAULTS = { music: 0.7, sfx: 0.85, muted: false } as const;

type Change = { muted: boolean; music: number; sfx: number };

/**
 * The player's sound settings: music volume, sound-effects volume (the garden
 * ambience follows it) and a master mute, remembered between visits. Every
 * control on screen (the HUD speaker, the menu and pause panels) is made here
 * and stays in step with the others.
 */
export class AudioSettings {
  private readonly audio: AudioControls;
  private readonly storage: SettingsStorage | null;
  private readonly key: string;
  private readonly o: AudioSettingsOptions;
  private readonly listeners = new Set<(change: Change) => void>();

  constructor(audio: AudioControls, storage: SettingsStorage | null, options: AudioSettingsOptions = {}) {
    this.audio = audio;
    this.storage = storage;
    this.o = options;
    this.key = options.key ?? AUDIO_SETTINGS_KEY;
    const saved = this.load();
    audio.setMusicVolume(saved.music);
    audio.setSfxVolume(saved.sfx);
    audio.setMuted(saved.muted);
  }

  get muted(): boolean {
    return this.audio.muted;
  }

  get music(): number {
    return this.audio.musicVolume;
  }

  get sfx(): number {
    return this.audio.sfxVolume;
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
    if (!muted) this.audio.unlock();
    this.changed();
  }

  toggle(): void {
    this.setMuted(!this.muted);
    this.o.toggled?.(this.muted);
  }

  setMusic(level: number): void {
    this.audio.setMusicVolume(level);
    this.changed();
  }

  setSfx(level: number): void {
    this.audio.setSfxVolume(level);
    this.changed();
  }

  onChange(listener: (change: Change) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A round speaker button: sound on / off. */
  button(className = "sound-toggle"): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    const render = () => {
      const muted = this.muted;
      button.innerHTML = muted ? SOUND_OFF : SOUND_ON;
      button.setAttribute("aria-pressed", String(!muted));
      button.setAttribute("aria-label", muted ? "Sound off (M)" : "Sound on (M)");
      button.title = muted ? "Sound off · M to toggle" : "Sound on · M to toggle";
      button.dataset.muted = String(muted);
    };
    button.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggle();
    });
    this.onChange(render);
    render();
    return button;
  }

  /** Music and effects sliders with the mute switch, for the menu and pause screens. */
  panel(className = ""): HTMLElement {
    const panel = document.createElement("div");
    panel.className = `audio-panel ${className}`.trim();
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", "Sound settings");
    const music = this.slider("Music", MUSIC_ICON, () => this.music, (v) => this.setMusic(v), false);
    const sfx = this.slider("Effects", SOUND_ON, () => this.sfx, (v) => this.setSfx(v), true);
    const mute = document.createElement("div");
    mute.className = "audio-row audio-mute";
    mute.innerHTML = `<span class="audio-label">Sound</span>`;
    mute.appendChild(this.button("sound-toggle audio-mute-toggle"));
    panel.append(music, sfx, mute);
    const render = () => panel.classList.toggle("audio-panel-muted", this.muted);
    this.onChange(render);
    render();
    return panel;
  }

  private slider(label: string, icon: string, get: () => number, set: (v: number) => void, sample: boolean): HTMLElement {
    const row = document.createElement("label");
    row.className = "audio-row";
    row.innerHTML = `<span class="audio-icon" aria-hidden="true">${icon}</span><span class="audio-label">${label}</span>`;
    const input = document.createElement("input");
    input.type = "range";
    input.className = "audio-slider";
    input.min = "0";
    input.max = "100";
    input.step = "5";
    input.setAttribute("aria-label", `${label} volume`);
    const render = () => {
      const v = Math.round(get() * 100);
      if (document.activeElement !== input || input.value !== String(v)) input.value = String(v);
      input.style.setProperty("--v", `${v}%`);
      input.setAttribute("aria-valuetext", v === 0 ? "off" : `${v} percent`);
    };
    input.addEventListener("input", () => {
      const v = Number(input.value) / 100;
      set(v);
      this.o.tick?.(v);
    });
    input.addEventListener("change", () => {
      if (sample) this.o.sample?.();
    });
    // Sliders sit on screens above the lawn: keep their keys and taps to themselves.
    input.addEventListener("keydown", (e) => e.stopPropagation());
    this.onChange(render);
    render();
    row.appendChild(input);
    return row;
  }

  private changed(): void {
    const change = { muted: this.muted, music: this.music, sfx: this.sfx };
    try {
      this.storage?.setItem(this.key, JSON.stringify({ version: 1, ...change }));
    } catch {
      /* not persisted (private mode): settings last for this visit */
    }
    for (const listener of this.listeners) listener(change);
  }

  private load(): Change {
    const level = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback);
    try {
      const raw = this.storage?.getItem(this.key);
      if (raw) {
        const data = JSON.parse(raw) as Partial<Change> | null;
        if (data && typeof data === "object") {
          return { muted: data.muted === true, music: level(data.music, DEFAULTS.music), sfx: level(data.sfx, DEFAULTS.sfx) };
        }
      }
      const legacy = this.o.legacyMuteKey ? this.storage?.getItem(this.o.legacyMuteKey) : null;
      return { ...DEFAULTS, muted: legacy === "1" };
    } catch {
      return { ...DEFAULTS };
    }
  }
}
