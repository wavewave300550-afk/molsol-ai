import { Bosses, Dimensions, Elements, Enemies, Grimoires, Spells } from './registries';
import { ArcaneBolt, ArcaneNova, RuneLance } from '../spells/arcane';
import { ApprenticeCodex } from '../grimoires/apprenticeCodex';
import { GloomlingDef } from '../enemies/Gloomling';
import { TomeguardDef } from '../enemies/Tomeguard';
import { InkwraithDef } from '../enemies/Inkwraith';
import { ArchivistDef } from '../bosses/Archivist';
import { SunkenAthenaeum } from '../dimensions/sunkenAthenaeum';

let registered = false;

/**
 * Single place where content is registered. Adding a grimoire, spell, enemy,
 * boss, dimension or element = write its definition file, then add one line
 * here. Nothing else in the engine needs to change.
 */
export function registerContent(): void {
  if (registered) return;
  registered = true;

  // Elements — only the neutral element exists until the elemental system ships.
  Elements.register({ id: 'arcane', name: 'Arcane', color: 0x59c8ff });

  // Spells
  Spells.register(ArcaneBolt);
  Spells.register(RuneLance);
  Spells.register(ArcaneNova);

  // Grimoires
  Grimoires.register(ApprenticeCodex);

  // Enemies & bosses
  Enemies.register(GloomlingDef);
  Enemies.register(TomeguardDef);
  Enemies.register(InkwraithDef);
  Bosses.register(ArchivistDef);

  // Dimensions
  Dimensions.register(SunkenAthenaeum);
}

export { Bosses, Dimensions, Elements, Enemies, Grimoires, Spells };
