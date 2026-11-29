/**
 * `astral:pose` values and the script <-> animation timing contract (ticks) of the Dusk Lamplighter.
 * Mirrors tools/lamplighter_anims.py (POSES / TIMING); `npm run validate` checks they agree.
 */
export const Pose = {
    Idle: 0,
    Summon: 1,
    Desummon: 2,
    AttackR: 3,
    AttackL: 4,
    Barrage: 5,
    BarrageEnd: 6,
    Plant: 7,
    Pinch: 8,
    Release: 9,
    Breath: 10,
    Hide: 11,
    Hidden: 12,
} as const;

export const TIME = {
    summonLength: 16,
    desummonLength: 10,
    attackImpact: 2,
    attackLength: 8,
    barrageBeat: 2,
    barrageEndImpact: 4,
    barrageEndLength: 14,
    /** The fingers touch what is to be primed. */
    plantImpact: 4,
    plantLength: 10,
    /** Thumb and forefinger close: the charge goes off. */
    pinchImpact: 3,
    pinchLength: 12,
    /** The cupped hands open and the moth flies. */
    releaseImpact: 6,
    releaseLength: 16,
    /** The breath leaves the palm as a bubble. */
    breathImpact: 5,
    breathLength: 14,
    /** The guardian has vanished into its host. */
    hideImpact: 12,
    hideLength: 16,
} as const;
