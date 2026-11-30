import type { EventBus } from "../core/EventBus.ts";
import type { GameEvents } from "../core/events.ts";

export interface DevSpawnPanelOptions {
  onSpawn: () => void;
  onSpawnAll: () => void;
  events: EventBus<GameEvents>;
}

/**
 * TEMPORARY testing tools: buttons that spawn zombies on demand, plus a live
 * count. Remove (or hide behind a debug flag) once enemy waves exist.
 * Keyboard: Z spawns one zombie, Shift+Z spawns one in every lane.
 */
export class DevSpawnPanel {
  readonly root: HTMLElement;
  private readonly count: HTMLElement;
  private live = 0;
  private readonly off: (() => void)[] = [];
  private readonly abort = new AbortController();

  constructor(o: DevSpawnPanelOptions) {
    this.root = document.createElement("div");
    this.root.className = "dev-panel";
    this.root.setAttribute("role", "group");
    this.root.setAttribute("aria-label", "Temporary test tools");
    this.root.innerHTML = `
      <span class="dev-label" title="Temporary testing tools">Test</span>
      <button type="button" class="dev-btn" id="dev-spawn" title="Spawn a zombie in a random lane (Z)">Spawn zombie</button>
      <button type="button" class="dev-btn dev-btn-alt" id="dev-spawn-all" title="Spawn a zombie in every lane (Shift+Z)">All lanes</button>
      <span class="dev-count" aria-live="polite" title="Zombies on the lawn">0</span>`;
    this.count = this.root.querySelector(".dev-count")!;
    this.root.querySelector("#dev-spawn")!.addEventListener("click", o.onSpawn);
    this.root.querySelector("#dev-spawn-all")!.addEventListener("click", o.onSpawnAll);
    this.off.push(
      o.events.on("enemy:spawned", () => this.setCount(this.live + 1)),
      o.events.on("enemy:removed", () => this.setCount(this.live - 1)),
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.code !== "KeyZ" || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        e.preventDefault();
        if (e.shiftKey) o.onSpawnAll();
        else o.onSpawn();
      },
      { signal: this.abort.signal },
    );
  }

  dispose(): void {
    this.off.forEach((f) => f());
    this.abort.abort();
    this.root.remove();
  }

  private setCount(n: number): void {
    this.live = Math.max(0, n);
    this.count.textContent = String(this.live);
  }
}
