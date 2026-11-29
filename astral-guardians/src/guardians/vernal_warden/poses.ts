/**
 * `astral:pose` values and the script <-> animation timing contract (ticks) of the Vernal Warden.
 * Mirrors tools/warden_anims.py (POSES / TIMING); `npm run validate` checks they agree.
 */
export const Pose = {
    Idle: 0,
    Summon: 1,
    Desummon: 2,
    AttackR: 3,
    AttackL: 4,
    Barrage: 5,
    BarrageEnd: 6,
    Sow: 7,
    Graft: 8,
    Bloom: 9,
    Overload: 10,
} as const;

export const TIME = {
    summonLength: 16,
    desummonLength: 10,
    attackImpact: 2,
    attackLength: 8,
    barrageBeat: 2,
    barrageEndImpact: 4,
    barrageEndLength: 14,
    /** The hand touches the block and life enters it. */
    sowImpact: 5,
    sowLength: 12,
    /** The graft takes. */
    graftImpact: 8,
    graftLength: 18,
    /** The palm presses down and the flower rises. */
    bloomImpact: 6,
    bloomLength: 14,
    /** The blow that pours life into the enemy lands. */
    overloadImpact: 10,
    overloadLength: 20,
} as const;
