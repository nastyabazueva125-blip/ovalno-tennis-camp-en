// Storage for uploaded images for tss-camp (mini-CMS, media).
// GET  /api/asset?id=ID   → image binary (public, long-cached)
// POST /api/asset (+auth)  → upload a file, return { url, id }
//
// POST authorization is the same as content.mjs: the tss_sess session cookie
// (set by admin-auth.mjs after /admin Basic Auth) OR the legacy password.
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";

const STORE = "site-assets";
const PASSWORD = process.env.TSS_EDIT_PASSWORD || "tss-edit-2026";
const SESSION_TOKEN = process.env.TSS_SESSION_TOKEN || "";
const MAX_BYTES = 8 * 1024 * 1024; // 8 MB — per-file ceiling
const ALLOWED = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Edit-Password, X-Filename",
};
const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", ...extra },
  });

function cookieSession(req) {
  const raw = req.headers.get("cookie") || "";
  const m = raw.match(/(?:^|;\s*)tss_sess=([^;]+)/i);
  return m ? m[1] : "";
}
function authorized(req) {
  if (SESSION_TOKEN && cookieSession(req) === SESSION_TOKEN) return true;
  return (req.headers.get("x-edit-password") || "") === PASSWORD;
}

export default async (req) => {
  if (req.method === "OPTIONS") return new Response("", { headers: CORS });
  const store = getStore(STORE);
  const url = new URL(req.url);

  if (req.method === "GET") {
    const id = url.searchParams.get("id") || "";
    if (!/^[a-f0-9]{8,64}\.(jpg|png|webp|gif|avif)$/.test(id)) return json({ error: "bad id" }, 400);
    const res = await store.getWithMetadata(id, { type: "arrayBuffer" });
    if (!res || !res.data) return json({ error: "not found" }, 404);
    const ct = (res.metadata && res.metadata.contentType) || "application/octet-stream";
    return new Response(res.data, {
      status: 200,
      headers: {
        "Content-Type": ct,
        "Cache-Control": "public, max-age=31536000, immutable",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  if (req.method === "POST") {
    if (!authorized(req)) return json({ error: "forbidden" }, 403);
    const ct = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const ext = ALLOWED[ct];
    if (!ext) return json({ error: "unsupported type" }, 415);

    const buf = await req.arrayBuffer();
    if (!buf || buf.byteLength === 0) return json({ error: "empty" }, 400);
    if (buf.byteLength > MAX_BYTES) return json({ error: "too large" }, 413);

    const hashHex = createHash("sha256").update(Buffer.from(buf)).digest("hex").slice(0, 32);
    const id = hashHex + "." + ext;
    await store.set(id, buf, { metadata: { contentType: ct } });
    return json({ ok: true, id, url: "/api/asset?id=" + id });
  }

  return json({ error: "method" }, 405);
};
