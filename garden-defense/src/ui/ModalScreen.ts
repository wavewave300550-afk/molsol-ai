/**
 * A full-screen overlay (level select, pause, results) that fades in over the
 * garden. While one is open it owns the screen: it covers the lawn and the
 * keyboard focus moves onto its first action.
 */
export class ModalScreen {
  readonly root: HTMLElement;
  protected readonly sheet: HTMLElement;
  private openState = false;
  private hideTimer = 0;

  constructor(parent: HTMLElement, className: string, label: string) {
    this.root = document.createElement("div");
    this.root.className = `screen ${className}`;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", label);
    this.root.hidden = true;
    this.sheet = document.createElement("div");
    this.sheet.className = "sheet";
    this.root.appendChild(this.sheet);
    // It sits above the canvas, so taps on it never reach the lawn (and the
    // window still sees them, which is what unlocks audio on phones).
    parent.appendChild(this.root);
  }

  get isOpen(): boolean {
    return this.openState;
  }

  /** Shows the screen and focuses `focus` (or its first button). */
  protected show(focus?: HTMLElement | null): void {
    window.clearTimeout(this.hideTimer);
    this.openState = true;
    this.root.hidden = false;
    this.root.classList.remove("screen-open");
    void this.root.offsetWidth; // restart the entrance animation
    this.root.classList.add("screen-open");
    const target = focus ?? this.sheet.querySelector<HTMLElement>("button:not([disabled])");
    // preventScroll: the page never scrolls, but iOS likes to try.
    target?.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.root.classList.remove("screen-open");
    if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      if (!this.openState) this.root.hidden = true;
    }, 260);
  }

  dispose(): void {
    window.clearTimeout(this.hideTimer);
    this.root.remove();
  }
}

/** A chunky menu button with an icon. */
export function menuButton(label: string, icon: string, kind: "primary" | "secondary" | "quiet" = "secondary"): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `menu-btn menu-btn-${kind}`;
  button.innerHTML = `<span class="menu-btn-icon">${icon}</span><span class="menu-btn-label"></span>`;
  button.querySelector(".menu-btn-label")!.textContent = label;
  return button;
}

/** "3:07" */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
