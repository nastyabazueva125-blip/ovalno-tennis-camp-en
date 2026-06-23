// Public lead receiver from the landing page.
// POST /api/lead — accepts form-urlencoded or JSON.
// Stores the lead in the `leads` Blobs store and writes a lead event to `analytics` for conversion.
import { getStore } from "@netlify/blobs";
import { recordEvent } from "./_analytics-store.mjs";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

const STORE = "leads";
const KEY = "index.json";
const MAX_ITEMS = 5000;
const clip = (s, n) => String(s ?? "").slice(0, n);

function parseAttr(body) {
  // Attribution may arrive as a JSON string (form post) or as an object (json post).
  const raw = body.attribution;
  if (!raw) return null;
  if (typeof raw === "string") {
    try { return JSON.parse(raw); } catch { return null; }
  }
  if (typeof raw === "object") return raw;
  return null;
}

// Scoring 0-100 → hot/warm/cold. Strong signals: targeted UTM, long contact,
// message, non-standard channel, returning visitor (flag from the client).
function scoreLead({ attribution, name, contact, message, channel, returningVisitor, dwellMs }) {
  let s = 0;
  const reasons = [];

  // 1. Source
  if (attribution) {
    const src = (attribution.source || "").toLowerCase();
    const med = (attribution.medium || "").toLowerCase();
    if (["tg", "partner", "email"].includes(src)) { s += 20; reasons.push("targeted channel"); }
    else if (src) { s += 10; reasons.push("has UTM"); }
    if (["cpc", "personal", "newsletter", "referral", "barter"].includes(med)) { s += 5; }
  } else {
    s += 5; reasons.push("direct/organic");
  }

  // 2. Name
  if (name && name.trim().length >= 2) { s += 8; }

  // 3. Contact
  const c = (contact || "").trim();
  if (c.length >= 10) { s += 15; reasons.push("full contact"); }
  else if (c.length >= 5) { s += 8; }

  // 4. Message
  if (message && message.trim().length >= 10) { s += 12; reasons.push("has message"); }

  // 5. Channel explicitly selected
  if (channel && channel.length > 0) { s += 5; }

  // 6. Returning visitor (sid seen before) — flag from the client/lookups
  if (returningVisitor) { s += 15; reasons.push("returning"); }

  // 7. Time on site before the lead
  if (dwellMs && dwellMs > 60_000) { s += 10; reasons.push("stayed >1 min"); }

  s = Math.min(100, Math.max(0, s));
  const tier = s >= 60 ? "hot" : s >= 30 ? "warm" : "cold";
  return { score: s, tier, reasons };
}

export default async (req) => {
  if (req.method === "OPTIONS") return new Response("", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  let body = {};
  const ct = req.headers.get("content-type") || "";
  try {
    if (ct.includes("application/json")) {
      body = await req.json();
    } else {
      const fd = await req.formData();
      for (const [k, v] of fd.entries()) body[k] = typeof v === "string" ? v : "";
    }
  } catch {
    return json({ error: "bad body" }, 400);
  }

  if (body["bot-field"]) return json({ ok: true, honeypot: true });

  const attribution = parseAttr(body);
  const sid = clip(body.sid, 40);
  const dwellMs = Number(body.dwellMs) || 0;

  const store = getStore(STORE);
  const list = (await store.get(KEY, { type: "json" })) || [];

  // Returning visitor — if this sid has already submitted a lead or returned more than once
  const returningVisitor = !!(sid && list.some((x) => x.sid === sid));

  const name = clip(body.name, 200);
  const contact = clip(body.contact, 200);
  const channel = clip(body.channel, 40);
  const message = clip(body.message || body.note || body.comment, 2000);

  const scoring = scoreLead({ attribution, name, contact, message, channel, returningVisitor, dwellMs });

  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ts: Date.now(),
    name,
    contact,
    channel,
    message,
    source: clip(body.source, 60),
    ua: clip(req.headers.get("user-agent"), 300),
    ip: req.headers.get("x-nf-client-connection-ip") || "",
    status: "new",
    sid,
    attribution: attribution
      ? {
          source: clip(attribution.source, 80),
          medium: clip(attribution.medium, 80),
          campaign: clip(attribution.campaign, 100),
          content: clip(attribution.content, 100),
          term: clip(attribution.term, 100),
        }
      : null,
    score: scoring.score,
    tier: scoring.tier,
    scoreReasons: scoring.reasons,
    dwellMs,
  };

  list.unshift(item);
  await store.setJSON(KEY, list.slice(0, MAX_ITEMS));

  // In parallel: a lead event to analytics, with the type based on the form (hero/apply)
  const eventType = body.source === "apply-section" ? "lead-apply" : "lead-hero";
  await recordEvent({
    type: eventType,
    sid,
    attribution,
    extras: { leadId: item.id },
  });

  return json({ ok: true, id: item.id });
};
