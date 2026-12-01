// Redirects @minecraft/* imports of the compiled scripts to the local mocks.
import { register } from "node:module";
register("./hooks.mjs", import.meta.url);
