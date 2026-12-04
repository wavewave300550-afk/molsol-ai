import type { LevelDefinition } from "../levels/types.ts";
import { LEVELS_ICON, PLAY_ICON, RESTART_ICON } from "./icons.ts";
import { menuButton, ModalScreen } from "./ModalScreen.ts";
import type { SoundSwitch } from "./SoundSwitch.ts";

export interface PauseMenuOptions {
  onResume: () => void;
  onRestart: () => void;
  onMenu: () => void;
  sound?: SoundSwitch;
  tap?: () => void;
}

/**
 * The pause menu. The whole battle is frozen behind it (spawning, energy,
 * cooldowns, every bite and seed in flight). Resume, restart the level from
 * scratch, or go back to the level select; plus the sound switch.
 */
export class PauseMenu extends ModalScreen {
  private readonly subtitle: HTMLElement;
  private readonly resume: HTMLButtonElement;

  constructor(parent: HTMLElement, o: PauseMenuOptions) {
    super(parent, "pause-screen", "Paused");
    this.sheet.classList.add("pause-sheet");
    this.sheet.innerHTML = `
      <h2 class="sheet-title">Paused</h2>
      <p class="sheet-sub"></p>
      <div class="sheet-actions"></div>
      <p class="sheet-keys">P or Esc to resume</p>`;
    this.subtitle = this.sheet.querySelector(".sheet-sub")!;
    const actions = this.sheet.querySelector(".sheet-actions")!;
    this.resume = menuButton("Resume", PLAY_ICON, "primary");
    const restart = menuButton("Restart", RESTART_ICON);
    const menu = menuButton("Levels", LEVELS_ICON);
    actions.append(this.resume, restart, menu);
    const act = (fn: () => void) => () => {
      o.tap?.();
      fn();
    };
    this.resume.addEventListener("click", act(o.onResume));
    restart.addEventListener("click", act(o.onRestart));
    menu.addEventListener("click", act(o.onMenu));
    if (o.sound) {
      const row = document.createElement("div");
      row.className = "sheet-sound";
      row.innerHTML = `<span>Sound</span>`;
      row.appendChild(o.sound.button("sound-toggle sheet-sound-toggle"));
      this.sheet.insertBefore(row, this.sheet.querySelector(".sheet-keys"));
    }
  }

  open(level: LevelDefinition | null): void {
    this.subtitle.textContent = level ? `Level ${level.number} · ${level.name}` : "";
    this.show(this.resume);
  }
}
