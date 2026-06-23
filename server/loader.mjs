// Registers the resolve hook before the server code loads.
// Run: node --import ./server/loader.mjs server/server.mjs
import { register } from "node:module";
register("./hooks.mjs", import.meta.url);
