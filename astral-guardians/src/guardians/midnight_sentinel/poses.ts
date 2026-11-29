/**
 * Values of the synced `astral:pose` property for the Midnight Sentinel, and the timing contract
 * (in ticks) between the gameplay script and the client animations.
 *
 * Both tables mirror tools/sentinel_anims.py (POSES / TIMING); `npm run validate` fails the build
 * if they drift apart.
 */
export const Pose = {
    Idle: 0,
    Summon: 1,
    Desummon: 2,
    AttackR: 3,
    AttackL: 4,
    Barrage: 5,
    BarrageEnd: 6,
    Lance: 7,
    Heavy: 8,
    CounterStance: 9,
    CounterHit: 10,
    TimestopCast: 11,
    Resume: 12,
} as const;

export const TIME = {
    summonLength: 16,
    desummonLength: 10,
    attackImpact: 2,
    attackLength: 8,
    /** Ticks between two barrage punches (the animation and the voice clip share this beat). */
    barrageBeat: 2,
    barrageEndImpact: 4,
    barrageEndLength: 14,
    lanceImpact: 5,
    lanceLength: 15,
    heavyImpact: 10,
    heavyLength: 20,
    counterHitImpact: 2,
    counterHitLength: 11,
    timestopCastImpact: 20,
    timestopCastLength: 22,
    resumeLength: 12,
} as const;
