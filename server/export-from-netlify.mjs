// One-time data migration FROM Netlify Blobs TO a local directory (TSS_DATA_DIR).
// Run ONCE during the migration, while you still have access to Netlify:
//
//   NETLIFY_SITE_ID=... NETLIFY_API_TOKEN=... TSS_DATA_DIR=./data \
//     node server/export-from-netlify.mjs
//
// IMPORTANT: run WITHOUT the loader hook (we need the REAL @netlify/blobs to read).
// It reads the real stores and writes them in the same format the local shim expects,
// so after the export the data is immediately visible to the new server.

import { getStore as getRemote } from "@netlify/blobs";
import { getStore as getLocal } from "./blobs-local.mjs";

const SITE_ID = process.env.NETLIFY_SITE_ID;
const TOKEN = process.env.NETLIFY_API_TOKEN;

if (!SITE_ID || !TOKEN) {
  console.error("NETLIFY_SITE_ID and NETLIFY_API_TOKEN are required in the environment.");
  process.exit(1);
}

// All stores used by tss-camp.
const STORES = ["leads", "analytics", "site-content", "site-assets"];

let totalKeys = 0;

for (const name of STORES) {
  const remote = getRemote({ name, siteID: SITE_ID, token: TOKEN });
  const local = getLocal(name);

  let listed;
  try {
    listed = await remote.list();
  } catch (err) {
    console.error(`[${name}] list() error:`, err.message);
    continue;
  }
  const keys = (listed.blobs || []).map((b) => b.key);
  console.log(`[${name}] keys: ${keys.length}`);

  for (const key of keys) {
    // arrayBuffer + metadata — works for both JSON and images.
    const res = await remote.getWithMetadata(key, { type: "arrayBuffer" });
    if (!res || res.data == null) continue;
    const buf = Buffer.from(res.data);
    await local.set(key, buf, { metadata: res.metadata || {} });
    totalKeys++;
  }
  console.log(`[${name}] transferred: ${keys.length}`);
}

console.log(`\nDone. Total blobs transferred: ${totalKeys}`);
console.log(`Data in: ${process.env.TSS_DATA_DIR || "<project>/data"}`);
