// Admin API for leads. Access is gated by Basic Auth at the edge (admin-auth.mjs).
// GET    /api/leads        — list
// PATCH  /api/leads?id=X   — update status (body: {status})
// DELETE /api/leads?id=X   — delete
import { getStore } from "@netlify/blobs";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,PATCH,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const STORE = "leads";
const KEY = "index.json";

export default async (req) => {
  if (req.method === "OPTIONS") return new Response("", { headers: CORS });

  const store = getStore(STORE);
  const list = (await store.get(KEY, { type: "json" })) || [];

  if (req.method === "GET") {
    return json({ items: list, total: list.length });
  }

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return json({ error: "no id" }, 400);

  if (req.method === "DELETE") {
    const next = list.filter((x) => x.id !== id);
    await store.setJSON(KEY, next);
    return json({ ok: true, total: next.length });
  }

  if (req.method === "PATCH") {
    let body = {};
    try { body = await req.json(); } catch {}
    const allowed = ["new", "read", "done", "trash"];
    const status = allowed.includes(body.status) ? body.status : null;
    if (!status) return json({ error: "bad status" }, 400);
    const next = list.map((x) => (x.id === id ? { ...x, status } : x));
    await store.setJSON(KEY, next);
    return json({ ok: true });
  }

  return json({ error: "method" }, 405);
};
