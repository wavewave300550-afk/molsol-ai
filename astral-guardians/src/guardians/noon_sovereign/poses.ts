/**
 * `astral:pose` values and the script <-> animation timing contract (ticks) of the Noon Sovereign.
 * Mirrors tools/sovereign_anims.py (POSES / TIMING); `npm run validate` checks they agree.
 */
export const Pose = {
    Idle: 0,
    Summon: 1,
    Desummon: 2,
    AttackR: 3,
    AttackL: 4,
    Barrage: 5,
    BarrageEnd: 6,
    Kick: 7,
    Volley: 8,
    Decree: 9,
    TimestopCast: 10,
    Resume: 11,
} as const;

export const TIME = {
    summonLength: 16,
    desummonLength: 10,
    attackImpact: 2,
    attackLength: 8,
    barrageBeat: 2,
    barrageEndImpact: 4,
    barrageEndLength: 14,
    kickImpact: 6,
    kickLength: 16,
    volleyRelease: 5,
    volleyLength: 16,
    /** The monument appears overhead ... */
    decreeDrop: 6,
    /** ... and lands this many ticks after the ability started. */
    decreeImpact: 18,
    decreeLength: 30,
    timestopCastImpact: 20,
    timestopCastLength: 22,
    resumeLength: 12,
} as const;
