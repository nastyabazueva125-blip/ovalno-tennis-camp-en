// Public visit tracker. Sends a `visit` event to the analytics store.
// POST /api/track body: {sid, attribution: {source,medium,campaign,content,term}, referrer, landing, userAgent}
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

export default async (req) => {
  if (req.method === "OPTIONS") return new Response("", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  let body = {};
  try { body = await req.json(); } catch { return json({ error: "bad body" }, 400); }

  // Type: visit (default) or funnel-<step>. Only the allowed prefix.
  let type = String(body.type ?? "").trim() || "visit";
  if (!/^(visit|funnel-[a-z0-9-]{1,40})$/.test(type)) type = "visit";

  await recordEvent({
    type,
    sid: body.sid,
    attribution: body.attribution,
    extras: {
      referrer: String(body.referrer ?? "").slice(0, 400),
      landing: String(body.landing ?? "").slice(0, 200),
      ua: String(body.userAgent ?? req.headers.get("user-agent") ?? "").slice(0, 300),
      ip: req.headers.get("x-nf-client-connection-ip") || "",
    },
  });
  return json({ ok: true });
};
