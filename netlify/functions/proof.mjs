// Public endpoint for the social-proof widget on the landing page.
// GET /api/proof → the latest 5 leads, anonymized (name + first letter).
// No contacts, no messages, no UTM. Cached on the CDN side for 60 sec.
import { getStore } from "@netlify/blobs";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,OPTIONS",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      ...CORS,
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=60, s-maxage=60",
    },
  });

const STORE = "leads";
const KEY = "index.json";
const MAX = 8;
const HIDE_OLDER_THAN_MS = 14 * 24 * 60 * 60 * 1000; // do not show entries older than 2 weeks

function obfuscate(name) {
  if (!name) return "Guest";
  const parts = String(name).trim().split(/\s+/).slice(0, 2);
  const first = parts[0];
  const second = parts[1];
  if (second && second.length > 0) {
    return `${first} ${second[0].toUpperCase()}.`;
  }
  return first;
}

export default async (req) => {
  if (req.method === "OPTIONS") return new Response("", { headers: CORS });
  if (req.method !== "GET") return json({ error: "method" }, 405);

  try {
    const store = getStore(STORE);
    const list = (await store.get(KEY, { type: "json" })) || [];
    const cutoff = Date.now() - HIDE_OLDER_THAN_MS;
    const items = list
      .filter((x) => x.status !== "trash" && x.ts >= cutoff)
      .slice(0, MAX)
      .map((x) => ({
        name: obfuscate(x.name),
        ts: x.ts,
        section: x.source === "apply-section" ? "apply" : "hero",
      }));
    return json({ items, total: items.length });
  } catch (err) {
    console.error("[proof] failed", err);
    return json({ items: [], total: 0 });
  }
};
