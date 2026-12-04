/**
 * Adventure: the main isekai storyline. Five chapters, six stages each.
 */
import type { EnemyEntry } from '../battle/types';

export type EnvTheme = 'verdant' | 'cinder' | 'gloam' | 'twilight' | 'rift' | 'tower' | 'altar';

export interface DialogueLine {
  /** hero id, enemy id, 'system', 'narrator' */
  who: string;
  text: string;
}

export interface StageReward {
  starstone: number;
  scroll?: number;
  prism?: number;
  hero?: string;
}

export interface StageDef {
  id: string;
  chapter: number;
  index: number;
  name: string;
  recLevel: number;
  boss: boolean;
  /** waves of [enemyId | null] by slot (0-1 front, 2-4 back) */
  waves: (string | null)[][];
  mult: number;
  firstReward: StageReward;
  intro?: DialogueLine[];
  outro?: DialogueLine[];
}

export interface ChapterDef {
  id: number;
  name: string;
  region: string;
  theme: EnvTheme;
  blurb: string;
  stages: StageDef[];
}

type StageSeed = Omit<StageDef, 'id' | 'chapter' | 'index' | 'recLevel' | 'mult' | 'firstReward' | 'boss'> & {
  boss?: boolean;
  reward?: Partial<StageReward>;
};

const S = (name: string, waves: (string | null)[][], extra: Partial<StageSeed> = {}): StageSeed => ({ name, waves, ...extra });

const CHAPTER_SEEDS: Array<Omit<ChapterDef, 'stages'> & { stages: StageSeed[] }> = [
  {
    id: 1, name: 'The Summoned Stranger', region: 'Verdant Hollow', theme: 'verdant',
    blurb: 'Torn from a rainy Tokyo night, Kaito wakes in an ancient forest where rift-touched goblins prowl.',
    stages: [
      S('Where the Rain Fell', [['goblin_raider', 'goblin_raider', null, 'goblin_shaman', null]], {
        intro: [
          { who: 'narrator', text: 'Tokyo. 11:47 PM. Rain hammers the crosswalk.' },
          { who: 'kaito', text: '...Missed the last train. Perfect. Just perfect.' },
          { who: 'narrator', text: 'A crack of violet light splits the asphalt. The city folds like paper — and Kaito Amane falls through it.' },
          { who: 'system', text: '[SYSTEM] Anomalous soul detected. Sigil compatibility: 100%. Class assigned — SIGILBEARER.' },
          { who: 'kaito', text: 'A... status window? Floating in the air? Okay. I hit my head. That\'s it.' },
          { who: 'lucien', text: 'You\'re awake — thank the dawn! Please stay calm. You are in Elderwyn, in the Verdant Hollow.' },
          { who: 'kaito', text: 'Are you... an angel? Those are actual wings.' },
          { who: 'lucien', text: 'Lucien Solaire, priest of the Astral Order. And I\'m a man, by the way. Everyone asks.' },
          { who: 'aldric', text: 'Introductions can wait. Rift-goblins — they followed the light of your arrival. Swords up!' },
          { who: 'system', text: '[SYSTEM] Combat guide: on your hero\'s turn, TAP AN ENEMY to attack. When a portrait glows, TAP IT to unleash an ULTIMATE at any moment.' },
        ],
        outro: [
          { who: 'fenrik', text: 'Not bad, otherworlder. You swing that blade like you\'ve nothing left to lose.' },
          { who: 'kaito', text: 'I literally arrived ten minutes ago. Who are you?' },
          { who: 'fenrik', text: 'Fenrik. The moonwolves smelled rift-rot on the wind. Looks like we hunt the same prey.' },
          { who: 'system', text: '[SYSTEM] Fenrik Swiftfang has joined your party!' },
        ],
        reward: { hero: 'fenrik' },
      }),
      S('The Astral Altar', [['goblin_raider', 'thornback_wolf', 'goblin_raider', null, 'goblin_shaman']], {
        intro: [
          { who: 'lucien', text: 'Seven Sigils bind the races of Elderwyn: Human, Dragon, Beast, Ghost, Light, Dark... and Dimension.' },
          { who: 'lucien', text: 'Someone is devouring them. Malzareth, the Hollow King. Each sigil he swallows tears another rift in our sky.' },
          { who: 'kaito', text: 'And this burning mark on my hand?' },
          { who: 'lucien', text: 'The Sigilbearer\'s mark. With it you can call heroes across the realms through the Astral Altar.' },
          { who: 'aldric', text: 'Then let\'s reach the altar alive. Wolves on the ridge!' },
        ],
        outro: [
          { who: 'yuren', text: 'Such a commotion. The spirits of the Hollow are weeping, you know.' },
          { who: 'kaito', text: 'A shrine maiden?' },
          { who: 'yuren', text: 'Onmyoji. And a man — though I\'ll take the compliment. Yuren Mistveil, at your service, Sigilbearer.' },
          { who: 'system', text: '[SYSTEM] Yuren Mistveil has joined your party! SUMMON unlocked — 10 Summon Scrolls received. Visit the Astral Altar!' },
        ],
        reward: { hero: 'yuren', scroll: 10 },
      }),
      S('Goblin Thicket', [['goblin_raider', 'goblin_raider', null, 'goblin_shaman', null], ['thornback_wolf', 'goblin_raider', 'goblin_shaman', null, 'goblin_shaman']]),
      S('Thornback Trail', [['thornback_wolf', 'thornback_wolf', 'goblin_raider', 'thornback_wolf', 'goblin_shaman']], {
        intro: [
          { who: 'fenrik', text: 'These wolves were my kin once. The rift has hollowed out their eyes.' },
          { who: 'kaito', text: 'Then we free them. Quickly.' },
        ],
      }),
      S('Bandit\'s Toll', [['bandit_cutthroat', 'goblin_raider', 'bandit_cutthroat', 'goblin_shaman', 'bandit_cutthroat']], {
        intro: [
          { who: 'aldric', text: 'Human bandits, working with goblins. The rifts make strange allies.' },
          { who: 'system', text: '[SYSTEM] Tip: Race advantage deals x1.25 damage. Human > Dragon > Beast > Ghost > Human. Light & Dark > the four. Dimension > Light & Dark. The four > Dimension.' },
        ],
      }),
      S('Den of the Alpha', [['goblin_raider', 'thornback_wolf', null, 'goblin_shaman', null], ['grimmaw', null, 'thornback_wolf', null, 'thornback_wolf']], {
        boss: true,
        intro: [
          { who: 'aldric', text: 'There — the alpha. The rift has twisted him into a monster.' },
          { who: 'grimmaw', text: 'GRRRRAAAAAHHH—!!' },
          { who: 'fenrik', text: 'Grimmaw... he led the moonwolf pack. The Hollow King\'s rift drove him mad.' },
          { who: 'kaito', text: 'Then we put him to rest. Together!' },
        ],
        outro: [
          { who: 'narrator', text: 'As the alpha falls, a shard of green light rises from his body — the Sigil of the Wild, cracked but whole.' },
          { who: 'system', text: '[SYSTEM] Sigil of the Wild reclaimed (1/7). New region: CINDERFANG PEAKS.' },
          { who: 'lucien', text: 'The next sigil burns in the dragon peaks. Pyraxis the Ashen Tyrant has claimed it.' },
        ],
      }),
    ],
  },
  {
    id: 2, name: 'Embers of the Wyrm', region: 'Cinderfang Peaks', theme: 'cinder',
    blurb: 'Volcanic peaks where the dragon clans once ruled — until one of their own sold the Sigil of Flame.',
    stages: [
      S('Ashfall Pass', [['magma_brute', 'ember_wyrmling', null, 'kobold_flamecaller', null]], {
        intro: [
          { who: 'kaito', text: 'It\'s like walking into a furnace...' },
          { who: 'aldric', text: 'Cinderfang Peaks. The dragon clans ruled here — until Pyraxis burned his own kin for the Hollow King\'s favor.' },
        ],
      }),
      S('Kobold Kilns', [['magma_brute', 'kobold_flamecaller', 'kobold_flamecaller', 'ember_wyrmling', 'kobold_flamecaller']]),
      S('Wyrmling Nests', [['ember_wyrmling', 'ember_wyrmling', null, 'kobold_flamecaller', null], ['magma_brute', 'ember_wyrmling', 'ember_wyrmling', null, 'ember_wyrmling']], {
        intro: [
          { who: 'yuren', text: 'Hatchlings... poor things. Born into smoke, raised on rage.' },
        ],
      }),
      S('Magma Steps', [['magma_brute', 'magma_brute', 'kobold_flamecaller', 'ember_wyrmling', 'kobold_flamecaller']]),
      S('Throne Approach', [['magma_brute', 'ember_wyrmling', 'kobold_flamecaller', null, 'kobold_flamecaller'], ['magma_brute', 'magma_brute', 'ember_wyrmling', 'kobold_flamecaller', 'ember_wyrmling']]),
      S('Ashen Throne', [['magma_brute', 'ember_wyrmling', null, 'kobold_flamecaller', null], ['pyraxis', null, 'kobold_flamecaller', null, 'ember_wyrmling']], {
        boss: true,
        intro: [
          { who: 'pyraxis', text: 'Little Sigilbearer. The Hollow King promised me every sigil\'s fire. Yours will taste of another world.' },
          { who: 'kaito', text: 'Sorry — my world\'s fire doesn\'t come with free samples!' },
        ],
        outro: [
          { who: 'system', text: '[SYSTEM] Sigil of Flame reclaimed (2/7). New region: GLOAMFEN MARSH.' },
          { who: 'lucien', text: 'Two sigils restored. Can you feel it? The sky over the Hollow is already healing.' },
        ],
      }),
    ],
  },
  {
    id: 3, name: 'The Lantern Marsh', region: 'Gloamfen Marsh', theme: 'gloam',
    blurb: 'A drowned marsh of drifting lanterns, where the dead do not rest and a sunken bell still tolls.',
    stages: [
      S('Lantern Shallows', [['drowned_sailor', 'drowned_sailor', null, 'marsh_wisp', null]], {
        intro: [
          { who: 'yuren', text: 'Gloamfen. Where the drowned lantern-folk wander. Mind your footing — the water remembers.' },
          { who: 'kaito', text: 'Why do I feel like something is watching us?' },
          { who: 'yuren', text: 'Because something is.' },
        ],
      }),
      S('Drowned Docks', [['drowned_sailor', 'drowned_sailor', 'marsh_wisp', 'bog_shade', 'marsh_wisp']]),
      S('Weeping Reeds', [['drowned_sailor', 'bog_shade', null, 'marsh_wisp', null], ['drowned_sailor', 'drowned_sailor', 'bog_shade', 'marsh_wisp', 'bog_shade']]),
      S('Fen of Bells', [['drowned_sailor', 'drowned_sailor', 'marsh_wisp', 'marsh_wisp', 'marsh_wisp']], {
        intro: [
          { who: 'lucien', text: 'That bell... it\'s the old chapel bell of my order. It sank a hundred years ago.' },
        ],
      }),
      S('Sunken Chapel', [['drowned_sailor', 'bog_shade', 'marsh_wisp', null, 'bog_shade'], ['drowned_sailor', 'drowned_sailor', 'bog_shade', 'bog_shade', 'marsh_wisp']]),
      S('The Bishop\'s Bell', [['drowned_sailor', 'drowned_sailor', null, 'marsh_wisp', null], ['drowned_bishop', null, 'bog_shade', null, 'marsh_wisp']], {
        boss: true,
        intro: [
          { who: 'drowned_bishop', text: 'Ring, sunken bell... ring for the faithless...' },
          { who: 'lucien', text: 'He was a bishop of my order. The Hollow King promised him resurrection — and drowned him in it.' },
          { who: 'kaito', text: 'Then let\'s give him the rest he was promised.' },
        ],
        outro: [
          { who: 'system', text: '[SYSTEM] Sigil of Echoes reclaimed (3/7). New region: TWILIGHT CATHEDRAL.' },
          { who: 'lucien', text: '...Rest well, Your Grace. The bell is silent now.' },
        ],
      }),
    ],
  },
  {
    id: 4, name: 'Cathedral of Two Suns', region: 'Twilight Cathedral', theme: 'twilight',
    blurb: 'A cathedral where dawn and dusk once kept a sacred truce — now ruled by an archon who betrayed both.',
    stages: [
      S('Gate of Two Suns', [['radiant_sentinel', 'zealot_templar', null, 'shadow_cultist', null]], {
        intro: [
          { who: 'aldric', text: 'The Twilight Cathedral, where Light and Dark kept their truce. Two sigils lie within.' },
          { who: 'lucien', text: 'And one archon who betrayed both of them.' },
          { who: 'system', text: '[SYSTEM] Tip: Light and Dark foes overpower the four mortal races. Dimension heroes strike them with advantage.' },
        ],
      }),
      S('Gilded Nave', [['radiant_sentinel', 'radiant_sentinel', 'zealot_templar', null, 'zealot_templar']]),
      S('Shadow Cloister', [['gargoyle', 'shadow_cultist', 'shadow_cultist', null, 'shadow_cultist'], ['gargoyle', 'gargoyle', 'shadow_cultist', 'zealot_templar', null]]),
      S('Gargoyle Spires', [['gargoyle', 'gargoyle', 'shadow_cultist', 'gargoyle', 'shadow_cultist']], {
        intro: [
          { who: 'kaito', text: 'Did that statue just blink?' },
          { who: 'aldric', text: 'Blades out. They all blink here.' },
        ],
      }),
      S('Choir of Ash', [['radiant_sentinel', 'gargoyle', 'zealot_templar', 'shadow_cultist', null], ['radiant_sentinel', 'zealot_templar', 'shadow_cultist', 'zealot_templar', 'shadow_cultist']]),
      S('Altar of Twilight', [['radiant_sentinel', 'gargoyle', null, 'shadow_cultist', null], ['archon_luxmorte', null, 'zealot_templar', null, 'shadow_cultist']], {
        boss: true,
        intro: [
          { who: 'archon_luxmorte', text: 'Dawn or dusk, Sigilbearer — every light ends in night. Kneel, and perhaps I let you keep your eyes.' },
          { who: 'kaito', text: 'I did enough kneeling at my part-time job. Not today!' },
        ],
        outro: [
          { who: 'system', text: '[SYSTEM] Sigil of Dawn & Sigil of Dusk reclaimed (5/7). New region: THE HOLLOW RIFT.' },
          { who: 'lucien', text: 'Only the Sigil of the Rift remains in his grasp. And the seventh... no one has seen the Sigil of Resolve in an age.' },
        ],
      }),
    ],
  },
  {
    id: 5, name: 'Beyond the Rift', region: 'The Hollow Rift', theme: 'rift',
    blurb: 'Past the last horizon the sky is torn open. Fragments of devoured worlds drift around the Hollow Throne.',
    stages: [
      S('Edge of Nothing', [['rift_stalker', 'shardling_golem', null, 'void_eye', null]], {
        intro: [
          { who: 'narrator', text: 'Beyond the last horizon, the sky is torn open. Islands of broken worlds drift through the void.' },
          { who: 'kaito', text: '...Is that a Tokyo street sign? Floating out there?' },
          { who: 'aster', text: 'Fragments of every world he has devoured. Yours included, otherworlder.' },
        ],
      }),
      S('Drifting Isles', [['rift_stalker', 'rift_stalker', 'void_eye', null, 'void_eye']]),
      S('Shard Gardens', [['shardling_golem', 'rift_stalker', 'void_eye', null, 'rift_stalker'], ['shardling_golem', 'shardling_golem', 'void_eye', 'rift_stalker', 'void_eye']]),
      S('Eye of the Void', [['rift_stalker', 'shardling_golem', 'void_eye', 'void_eye', 'void_eye']]),
      S('Hollow Gate', [['shardling_golem', 'rift_stalker', 'void_eye', 'rift_stalker', null], ['shardling_golem', 'shardling_golem', 'rift_stalker', 'void_eye', 'rift_stalker']]),
      S('The Hollow Throne', [['shardling_golem', 'rift_stalker', null, 'void_eye', null], ['malzareth', null, 'rift_stalker', null, 'void_eye']], {
        boss: true,
        intro: [
          { who: 'malzareth', text: 'So. The stray soul my rift dragged in. Do you know why you were chosen, Kaito Amane?' },
          { who: 'kaito', text: 'Because I missed the last train?' },
          { who: 'malzareth', text: 'Because you belong to no world. Like me. Join me — devour them all — and never be lost again.' },
          { who: 'kaito', text: 'I was lost. Then these people found me. That\'s the one thing you\'ll never understand!' },
        ],
        outro: [
          { who: 'narrator', text: 'The Hollow King shatters like a mirror. Seven lights rise and circle the Sigilbearer\'s hand.' },
          { who: 'system', text: '[SYSTEM] All Seven Sigils reclaimed (7/7). The Sigil of Resolve has awakened.' },
          { who: 'lucien', text: 'The Sigil of Resolve... it was never lost. It was in you all along.' },
          { who: 'kaito', text: 'So... can I go home now?' },
          { who: 'lucien', text: 'Do you want to?' },
          { who: 'kaito', text: '...Ask me again after the Spire of Ascension. I hear that tower never ends.' },
          { who: 'system', text: '[SYSTEM] Main story complete! The Spire of Ascension awaits. How high can you climb?' },
        ],
      }),
    ],
  },
];

/** Recommended level for global stage index g (0-based). */
export function stageRecLevel(g: number, boss: boolean): number {
  return Math.round(1 + g * 1.45) + (boss ? 1 : 0);
}

let globalIndex = 0;
export const CHAPTERS: ChapterDef[] = CHAPTER_SEEDS.map((c) => ({
  ...c,
  stages: c.stages.map((s, i) => {
    const g = globalIndex++;
    const boss = !!s.boss;
    const firstReward: StageReward = { starstone: boss ? 300 : 60, ...(boss ? { scroll: 2, prism: 10 } : {}), ...s.reward };
    return {
      id: `${c.id}-${i + 1}`,
      chapter: c.id,
      index: i,
      name: s.name,
      waves: s.waves,
      intro: s.intro,
      outro: s.outro,
      boss,
      recLevel: stageRecLevel(g, boss),
      mult: 1 + g * Number((globalThis as any).process?.env?.SGF_GROW ?? 0.006),
      firstReward,
    };
  }),
}));

export const ALL_STAGES: StageDef[] = CHAPTERS.flatMap((c) => c.stages);
export const STAGE_MAP: Record<string, StageDef> = Object.fromEntries(ALL_STAGES.map((s) => [s.id, s]));

export function getStage(id: string): StageDef {
  const s = STAGE_MAP[id];
  if (!s) throw new Error(`Unknown stage ${id}`);
  return s;
}

export function nextStageId(id: string): string | null {
  const i = ALL_STAGES.findIndex((s) => s.id === id);
  return i >= 0 && i + 1 < ALL_STAGES.length ? ALL_STAGES[i + 1].id : null;
}

/** Enemy level for a stage (bosses fight one level higher). */
export function stageEnemies(stage: StageDef): EnemyEntry[][] {
  return stage.waves.map((wave) =>
    wave.flatMap((id, slot) => (id ? [{ enemyId: id, slot, level: stage.recLevel, mult: stage.mult }] : [])),
  );
}

export const SPEAKER_SYSTEM = 'system';
export const SPEAKER_NARRATOR = 'narrator';
