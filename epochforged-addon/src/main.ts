import { startDirector } from "./framework/director.js";
import { registerDaVinci } from "./bosses/davinci.js";
import { registerEdison } from "./bosses/edison.js";
import { registerRedDragon } from "./bosses/dragon.js";
import { registerLindwyrm } from "./bosses/lindwyrm.js";

// EPOCHFORGED: legends reforged as bosses.
registerDaVinci();
registerEdison();
registerRedDragon();
registerLindwyrm();
startDirector();
