import type { Entity } from '../entities/Entity';
import type { DamageInfo, SpellDef, SpellSlot } from '../content/types';

export type BannerTone = 'info' | 'danger' | 'success' | 'boss';

export interface GameEvents extends Record<string, unknown> {
  damage: { target: Entity; info: DamageInfo; amount: number };
  heal: { target: Entity; amount: number };
  death: { entity: Entity };
  banner: { title: string; subtitle?: string; tone?: BannerTone; duration?: number };
  'boss:start': { boss: Entity; name: string; title: string };
  'boss:end': { boss: Entity };
  seals: { remaining: number; total: number };
  'spell:cast': { slot: SpellSlot; spell: SpellDef };
  'player:dodge': { charges: number };
  'player:died': { entity: Entity };
  'world:enter': { kind: 'hub' | 'dungeon'; name: string; subtitle?: string };
  'dimension:cleared': { id: string; name: string; time: number };
  'portal:progress': { progress: number; label: string } | null;
}
