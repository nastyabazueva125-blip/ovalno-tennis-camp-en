// Structural data for the tss-camp site: program (days + hourly schedule) and prices.
// Kept separate from the text overrides (content.mjs / overrides.json) because
// here we edit STRUCTURE (add/remove a day, tariff, price row), not just text.
// There is a single source of truth — both price sections (#included and #tariffs)
// and both program renderings come from this JSON.
//
// GET  /api/sitedata            → JSON (public; the page applies it on load)
// POST /api/sitedata (+ auth)    → save to Netlify Blobs
import { getStore } from "@netlify/blobs";

const PASSWORD = process.env.TSS_EDIT_PASSWORD || "tss-edit-2026";
const STORE = "site-content";
const KEY = "program-prices.json";

// Session cookie from admin Basic Auth (admin-auth.mjs sets tss_sess=TSS_SESSION_TOKEN).
const SESSION_TOKEN = process.env.TSS_SESSION_TOKEN || "";

function cookieSession(req) {
  const raw = req.headers.get("cookie") || "";
  const m = raw.match(/(?:^|;\s*)tss_sess=([^;]+)/i);
  return m ? m[1] : "";
}
function authorized(req) {
  if (SESSION_TOKEN && cookieSession(req) === SESSION_TOKEN) return true;
  return (req.headers.get("x-edit-password") || "") === PASSWORD;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Edit-Password",
};
const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", ...extra },
  });

export default async (req) => {
  if (req.method === "OPTIONS") return new Response("", { headers: CORS });
  const store = getStore(STORE);

  if (req.method === "GET") {
    const data = (await store.get(KEY, { type: "json" })) || {};
    return json(data, 200, { "Cache-Control": "no-store" });
  }

  if (req.method === "POST") {
    if (!authorized(req)) return json({ error: "forbidden" }, 403);
    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "bad json" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "bad body" }, 400);
    }
    body.__savedAt = Date.now();
    await store.setJSON(KEY, body);
    return json({ ok: true });
  }

  return json({ error: "method" }, 405);
};
