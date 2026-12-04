import type { System } from "../core/System.ts";

export interface DebugPanelOptions {
  /** Spawns one zombie in a random lane (Z). */
  spawn: () => void;
  /** One zombie in every lane (Shift+Z). */
  spawnAll: () => void;
  /** Spawns a Diva in a random lane (D). */
  spawnDiva?: () => void;
  /** Spawns an Acrobat in a random lane (A). */
  spawnAcrobat?: () => void;
  /** Adds Bloom Energy (E). */
  energy: () => void;
  /** Ends the current calm spell or preparation (N). */
  skip: () => void;
  win: () => void;
  lose: () => void;
  unlockAll: () => void;
  /** A one-line status: what the waves are doing, how many zombies are out. */
  status: () => string;
}

/**
 * Testing tools, only shown in debug mode (`?debug` in the address): spawn
 * zombies by hand, add energy, skip ahead to the next wave, win or lose the
 * level on the spot, and open every level.
 */
export class DebugPanel implements System {
  readonly root: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly o: DebugPanelOptions;
  private readonly abort = new AbortController();
  private clock = 0;
  private text = "";

  constructor(o: DebugPanelOptions) {
    this.o = o;
    this.root = document.createElement("div");
    this.root.className = "dev-panel";
    this.root.setAttribute("role", "group");
    this.root.setAttribute("aria-label", "Debug tools");
    this.root.innerHTML = `
      <span class="dev-label" title="Debug mode (?debug)">Debug</span>
      <button type="button" class="dev-btn" data-act="spawn" title="Spawn a zombie in a random lane (Z)">Zombie</button>
      <button type="button" class="dev-btn dev-btn-alt" data-act="spawnAll" title="A zombie in every lane (Shift+Z)">All lanes</button>
      ${o.spawnDiva ? `<button type="button" class="dev-btn dev-btn-diva" data-act="spawnDiva" title="Spawn a Diva in a random lane (D)">Diva</button>` : ""}
      ${o.spawnAcrobat ? `<button type="button" class="dev-btn dev-btn-acrobat" data-act="spawnAcrobat" title="Spawn an Acrobat in a random lane (A)">Acrobat</button>` : ""}
      <button type="button" class="dev-btn" data-act="energy" title="Add 100 Bloom Energy (E)">+100</button>
      <button type="button" class="dev-btn dev-btn-alt" data-act="skip" title="Skip to the next wave (N)">Skip</button>
      <button type="button" class="dev-btn dev-btn-good" data-act="win" title="Win this level now">Win</button>
      <button type="button" class="dev-btn dev-btn-bad" data-act="lose" title="Lose this level now">Lose</button>
      <button type="button" class="dev-btn" data-act="unlockAll" title="Open every level">Unlock</button>
      <span class="dev-count" aria-live="off"></span>`;
    this.statusEl = this.root.querySelector(".dev-count")!;
    const actions: Record<string, () => void> = {
      spawn: o.spawn,
      spawnAll: o.spawnAll,
      spawnDiva: () => o.spawnDiva?.(),
      spawnAcrobat: () => o.spawnAcrobat?.(),
      energy: o.energy,
      skip: o.skip,
      win: o.win,
      lose: o.lose,
      unlockAll: o.unlockAll,
    };
    this.root.addEventListener("click", (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
      if (act) actions[act]?.();
    });
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        if (e.code === "KeyZ") {
          e.preventDefault();
          if (e.shiftKey) o.spawnAll();
          else o.spawn();
        } else if (e.code === "KeyD") o.spawnDiva?.();
        else if (e.code === "KeyA") o.spawnAcrobat?.();
        else if (e.code === "KeyE") o.energy();
        else if (e.code === "KeyN") o.skip();
      },
      { signal: this.abort.signal },
    );
  }

  update(dt: number): void {
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = 0.25;
    const text = this.o.status();
    if (text !== this.text) {
      this.text = text;
      this.statusEl.textContent = text;
    }
  }

  dispose(): void {
    this.abort.abort();
    this.root.remove();
  }
}
