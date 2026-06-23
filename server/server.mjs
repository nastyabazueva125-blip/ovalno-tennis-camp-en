// Node server for tss-camp outside Netlify (Timeweb Cloud / any VPS).
//
// Does the same things Netlify did:
//   • serves static files from final/
//   • routes /api/* to the existing functions in netlify/functions/*.mjs
//     (via a Web Request → Web Response adapter; the functions are unchanged)
//   • Basic Auth on /admin, /api/leads, /api/analytics — like the edge admin-auth.mjs
//
// The storage (@netlify/blobs) is swapped for a local shim via the loader hook,
// so you MUST run it like this:
//   node --import ./server/loader.mjs server/server.mjs
//
// ENV:
//   PORT                 (default 8080)
//   TSS_ADMIN_USER       (default "admin")
//   TSS_ADMIN_PASSWORD   — /admin login password (required for the admin panel)
//   TSS_SESSION_TOKEN    — session cookie value (set after Basic Auth)
//   TSS_EDIT_PASSWORD    — inline editor password (see content.mjs/assets.mjs)
//   TSS_DATA_DIR         — where to store data (default <project>/data)

import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const STATIC_DIR = path.join(ROOT, "final");
const FUNCTIONS_DIR = path.join(ROOT, "netlify", "functions");

const PORT = Number(process.env.PORT) || 8080;
const ADMIN_USER = process.env.TSS_ADMIN_USER || "admin";
const ADMIN_PASS = process.env.TSS_ADMIN_PASSWORD || "";
const SESSION_TOKEN = process.env.TSS_SESSION_TOKEN || "";

// /api/<path> → function filename in netlify/functions
const ROUTES = {
  "/api/content": "content",
  "/api/sitedata": "sitedata",
  "/api/asset": "assets",
  "/api/lead": "lead",
  "/api/leads": "leads",
  "/api/track": "track",
  "/api/analytics": "analytics",
  "/api/proof": "proof",
};

// Paths behind Basic Auth (like config.path in admin-auth.mjs)
function isProtected(pathname) {
  return (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/api/leads" ||
    pathname.startsWith("/api/leads/") ||
    pathname === "/api/analytics" ||
    pathname.startsWith("/api/analytics/")
  );
}

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

// ---- Basic Auth ----------------------------------------------------------
function checkBasicAuth(req) {
  const auth = req.headers["authorization"] || "";
  if (!auth.startsWith("Basic ")) return false;
  let decoded = "";
  try {
    decoded = Buffer.from(auth.slice(6), "base64").toString("utf8");
  } catch {
    return false;
  }
  const idx = decoded.indexOf(":");
  if (idx < 0) return false;
  const user = decoded.slice(0, idx);
  const pass = decoded.slice(idx + 1);
  return user === ADMIN_USER && pass === ADMIN_PASS;
}

function send401(res) {
  res.writeHead(401, {
    "WWW-Authenticate": 'Basic realm="TSS Camp Admin", charset="UTF-8"',
    "Content-Type": "text/plain; charset=utf-8",
  });
  res.end("Authorization required");
}

// ---- Read request body ---------------------------------------------------
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

// ---- Node req → Web Request ----------------------------------------------
async function toWebRequest(req) {
  const proto = (req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  const host = req.headers["host"] || `localhost:${PORT}`;
  const url = `${proto}://${host}${req.url}`;

  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) v.forEach((vv) => headers.append(k, vv));
    else if (v != null) headers.set(k, v);
  }
  // Emulate the client IP header that the functions read on Netlify.
  const ip =
    (req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.socket.remoteAddress ||
    "";
  if (ip) headers.set("x-nf-client-connection-ip", ip);

  const init = { method: req.method, headers };
  if (req.method !== "GET" && req.method !== "HEAD") {
    const body = await readBody(req);
    if (body.length) init.body = body;
  }
  return new Request(url, init);
}

// ---- Web Response → Node res ---------------------------------------------
async function sendWebResponse(res, webRes, extraSetCookie) {
  const headers = {};
  for (const [k, v] of webRes.headers.entries()) {
    if (k.toLowerCase() === "set-cookie") continue; // handle separately
    headers[k] = v;
  }
  res.writeHead(webRes.status, headers);

  // Set-Cookie (multiple values) + our session cookie if needed
  const cookies = [];
  if (typeof webRes.headers.getSetCookie === "function") {
    cookies.push(...webRes.headers.getSetCookie());
  }
  if (extraSetCookie) cookies.push(extraSetCookie);
  if (cookies.length) res.setHeader("Set-Cookie", cookies);

  const ab = await webRes.arrayBuffer();
  res.end(Buffer.from(ab));
}

// ---- Static files --------------------------------------------------------
async function serveStatic(res, pathname, setCookie) {
  // normalization + protection against escaping the directory
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith("/")) rel += "index.html";
  let filePath = path.normalize(path.join(STATIC_DIR, rel));
  if (!filePath.startsWith(STATIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch {
    stat = null;
  }
  if (stat && stat.isDirectory()) {
    filePath = path.join(filePath, "index.html");
    try {
      stat = await fs.stat(filePath);
    } catch {
      stat = null;
    }
  }
  if (!stat) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const ct = CONTENT_TYPES[ext] || "application/octet-stream";
  const buf = await fs.readFile(filePath);
  const headers = { "Content-Type": ct };
  if (setCookie) headers["Set-Cookie"] = setCookie;
  // don't cache index.html / api data aggressively; assets — yes
  if (ext === ".html") headers["Cache-Control"] = "no-cache";
  res.writeHead(200, headers);
  res.end(buf);
}

// ---- Main handler ---------------------------------------------------------
const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, "http://localhost").pathname;

    // Basic Auth for protected paths
    let sessionCookie = null;
    if (isProtected(pathname)) {
      if (!ADMIN_PASS) {
        res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Admin password not configured");
        return;
      }
      if (!checkBasicAuth(req)) {
        send401(res);
        return;
      }
      // Like the edge: after a successful /admin login we set the session cookie,
      // so the inline editor can save edits without a second password.
      if (SESSION_TOKEN && (pathname === "/admin" || pathname.startsWith("/admin/"))) {
        sessionCookie = `tss_sess=${SESSION_TOKEN}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400`;
      }
    }

    // API → function
    const fnName = ROUTES[pathname];
    if (fnName) {
      const mod = await import(path.join(FUNCTIONS_DIR, `${fnName}.mjs`));
      const handler = mod.default;
      const webReq = await toWebRequest(req);
      const webRes = await handler(webReq, {});
      await sendWebResponse(res, webRes, sessionCookie);
      return;
    }

    if (pathname.startsWith("/api/")) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "unknown endpoint" }));
      return;
    }

    // Static files
    await serveStatic(res, pathname, sessionCookie);
  } catch (err) {
    console.error("[server] error", err);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    }
    res.end("Internal error");
  }
});

server.listen(PORT, () => {
  console.log(`tss-camp server on http://0.0.0.0:${PORT}`);
  console.log(`  static: ${STATIC_DIR}`);
  console.log(`  data:   ${process.env.TSS_DATA_DIR || path.join(ROOT, "data")}`);
  if (!ADMIN_PASS) console.log("  ⚠ TSS_ADMIN_PASSWORD is not set — /admin returns 503");
});
