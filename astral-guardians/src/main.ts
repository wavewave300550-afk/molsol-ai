/**
 * Astral Guardians - entry point.
 *
 * Guardians are self-contained modules; registering one here is all it takes to make it
 * available. See docs/ADDING_A_GUARDIAN.md.
 */
import { framework } from "./framework/index.js";
import { MidnightSentinel } from "./guardians/midnight_sentinel/index.js";

framework.register(MidnightSentinel); // No.001

framework.start();
