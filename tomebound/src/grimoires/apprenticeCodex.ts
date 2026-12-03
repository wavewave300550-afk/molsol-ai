import type { GrimoireDef } from '../content/types';

/**
 * The starter grimoire. To add another grimoire, copy this file, give it a
 * new id, theme and spell ids (reusing or adding SpellDefs), and register it
 * in content/index.ts. The floating book model and all spell VFX pick up the
 * theme colours automatically.
 */
export const ApprenticeCodex: GrimoireDef = {
  id: 'apprentice-codex',
  name: "Apprentice's Codex",
  epithet: 'Grimoire of the First Page',
  description: 'A patient, well-worn tome. Its pages remember every spell it has ever cast.',
  element: 'arcane',
  theme: {
    cover: 0x3b2470,
    trim: 0xe8c06a,
    pages: 0xf1e6cc,
    glow: 0x59c8ff,
    glowAlt: 0xc9f6ff,
  },
  spells: {
    primary: 'arcane-bolt',
    skill1: 'rune-lance',
    skill2: 'arcane-nova',
  },
};
