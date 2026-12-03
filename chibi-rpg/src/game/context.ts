import type { AudioSystem } from '../core/audio';
import type { SaveStore } from '../core/save';
import type { StageDef } from '../core/types';
import type { HubScene } from '../render/scenes/HubScene';

/** What menu pages can use from the game. */
export interface GameContext {
  save: SaveStore;
  audio: AudioSystem;
  hub: HubScene;
  uiRoot: HTMLElement;
  /** Portrait image URL rendered from the unit's 3D model. */
  portrait(defId: string): string;
  toast(message: string): void;
  startBattle(stage: StageDef): void;
  openSettings(): void;
  openRaceChart(): void;
}

export type TabId = 'summon' | 'characters' | 'adventure' | 'tower' | 'inventory';

export interface PageView {
  el: HTMLElement;
  dispose?(): void;
}
