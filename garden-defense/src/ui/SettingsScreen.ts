import type { AudioSettings } from "./AudioSettings.ts";
import { PLAY_ICON } from "./icons.ts";
import { menuButton, ModalScreen } from "./ModalScreen.ts";

export interface SettingsScreenOptions {
  sound: AudioSettings;
  tap?: () => void;
  /** Panel open / close sounds. */
  opened?: () => void;
  closed?: () => void;
}

/**
 * Sound settings over the level select: music volume, effects volume (the
 * garden ambience follows it) and the mute switch. Changes apply at once and
 * are remembered. Done, Esc or a tap outside the card closes it.
 */
export class SettingsScreen extends ModalScreen {
  private readonly done: HTMLButtonElement;
  private readonly o: SettingsScreenOptions;
  private returnFocus: HTMLElement | null = null;

  constructor(parent: HTMLElement, o: SettingsScreenOptions) {
    super(parent, "settings-screen", "Sound settings");
    this.o = o;
    this.sheet.classList.add("settings-sheet");
    this.sheet.innerHTML = `<h2 class="sheet-title">Sound</h2><p class="sheet-sub">Music and sound effects</p>`;
    this.sheet.appendChild(o.sound.panel("settings-audio"));
    const actions = document.createElement("div");
    actions.className = "sheet-actions";
    this.done = menuButton("Done", PLAY_ICON, "primary");
    actions.appendChild(this.done);
    this.sheet.appendChild(actions);
    this.done.addEventListener("click", () => {
      o.tap?.();
      this.close();
    });
    this.root.addEventListener("pointerdown", (e) => {
      if (e.target === this.root) this.close();
    });
    this.root.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      this.close();
    });
  }

  open(): void {
    this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.o.opened?.();
    this.show(this.done);
  }

  override close(): void {
    if (!this.isOpen) return;
    this.o.closed?.();
    super.close();
    this.returnFocus?.focus({ preventScroll: true });
    this.returnFocus = null;
  }
}
