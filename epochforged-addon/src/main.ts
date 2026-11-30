import { startDirector } from "./framework/director.js";
import { registerDaVinci } from "./bosses/davinci.js";
import { registerEdison } from "./bosses/edison.js";

// EPOCHFORGED: history's geniuses reforged as bosses.
registerDaVinci();
registerEdison();
startDirector();
