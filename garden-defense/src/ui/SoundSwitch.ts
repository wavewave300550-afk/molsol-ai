import { SOUND_OFF, SOUND_ON } from "./icons.ts";

interface Muteable {
  readonly muted: boolean;
  setMuted(muted: boolean): void;
  unlock(): void;
}

/**
 * The game's one sound on/off setting, remembered between visits. Every
 * sound button on screen (the HUD badge, the level select, the pause menu)
 * is made here and stays in step with the others.
 */
export class SoundSwitch {
  private readonly audio: Muteable;
  private readonly key: string;
  private readonly storage: Storage | null;
  private readonly listeners = new Set<(muted: boolean) => void>();

  constructor(audio: Muteable, key: string, storage: Storage | null) {
    this.audio = audio;
    this.key = key;
    this.storage = storage;
    try {
      audio.setMuted(storage?.getItem(key) === "1");
    } catch {
      /* storage unavailable: sound stays on */
    }
  }

  get muted(): boolean {
    return this.audio.muted;
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
    if (!muted) this.audio.unlock();
    try {
      this.storage?.setItem(this.key, muted ? "1" : "0");
    } catch {
      /* not persisted */
    }
    for (const listener of this.listeners) listener(muted);
  }

  toggle(): void {
    this.setMuted(!this.muted);
  }

  onChange(listener: (muted: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A round sound button bound to this switch. */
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
}
