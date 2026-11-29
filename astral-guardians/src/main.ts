/**
 * Astral Guardians - entry point.
 *
 * Guardians are self-contained modules; registering one here is all it takes to make it
 * available. See docs/ADDING_A_GUARDIAN.md.
 */
import { framework } from "./framework/index.js";
import { MidnightSentinel } from "./guardians/midnight_sentinel/index.js";
import { NoonSovereign } from "./guardians/noon_sovereign/index.js";
import { DawnMender } from "./guardians/dawn_mender/index.js";
import { DuskLamplighter } from "./guardians/dusk_lamplighter/index.js";
import { VernalWarden } from "./guardians/vernal_warden/index.js";

framework.register(MidnightSentinel); // No.001
framework.register(NoonSovereign); // No.002
framework.register(DawnMender); // No.003
framework.register(DuskLamplighter); // No.004
framework.register(VernalWarden); // No.005

framework.start();
