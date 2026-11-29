/**
 * `astral:pose` values and the script <-> animation timing contract (ticks) of the Dawn Mender.
 * Mirrors tools/mender_anims.py (POSES / TIMING); `npm run validate` checks they agree.
 */
export const Pose = {
    Idle: 0,
    Summon: 1,
    Desummon: 2,
    AttackR: 3,
    AttackL: 4,
    Barrage: 5,
    BarrageEnd: 6,
    Mend: 7,
    Rebuild: 8,
    Recall: 9,
    Keystone: 10,
} as const;

export const TIME = {
    summonLength: 16,
    desummonLength: 10,
    attackImpact: 2,
    attackLength: 8,
    barrageBeat: 2,
    barrageEndImpact: 4,
    barrageEndLength: 14,
    /** The open hand touches the patient. */
    mendImpact: 8,
    mendLength: 20,
    /** The palm meets the ground; blocks start coming back. */
    rebuildStart: 6,
    rebuildLength: 30,
    /** The hand clenches and the fragments are pulled. */
    recallRelease: 6,
    recallLength: 18,
    /** The hands lock together; the cage starts to close. */
    keystoneImpact: 16,
    keystoneLength: 30,
} as const;
