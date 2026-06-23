// ESM resolve hook: redirects the "@netlify/blobs" import to the local shim.
// This keeps the original functions in netlify/functions/*.mjs UNTOUCHED
// (they keep working on Netlify too), while locally/on Timeweb the same import
// resolves to server/blobs-local.mjs.
import { pathToFileURL } from "node:url";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHIM_URL = pathToFileURL(path.join(__dirname, "blobs-local.mjs")).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@netlify/blobs") {
    return { url: SHIM_URL, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
