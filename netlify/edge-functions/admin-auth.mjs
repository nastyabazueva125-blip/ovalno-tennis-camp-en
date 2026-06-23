// Basic Auth gate for /admin and /api/leads.
// Password: env vars TSS_ADMIN_USER / TSS_ADMIN_PASSWORD.
//
// After successful authorization, the /admin* page receives an HttpOnly
// session cookie (tss_sess = TSS_SESSION_TOKEN). This cookie lets the text
// editor save edits (POST /api/content, /api/asset) WITHOUT re-entering
// the password — the browser has already passed Basic Auth. See content.mjs / assets.mjs.
export default async (req, context) => {
  const expectedUser = Netlify.env.get("TSS_ADMIN_USER") || "admin";
  const expectedPass = Netlify.env.get("TSS_ADMIN_PASSWORD") || "";

  if (!expectedPass) {
    return new Response("Admin password not configured", { status: 503 });
  }

  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Basic ")) {
    let decoded = "";
    try { decoded = atob(auth.slice(6)); } catch {}
    const idx = decoded.indexOf(":");
    const user = idx >= 0 ? decoded.slice(0, idx) : "";
    const pass = idx >= 0 ? decoded.slice(idx + 1) : "";
    if (user === expectedUser && pass === expectedPass) {
      const res = await context.next();
      // The session cookie lives for one day; HttpOnly — not accessible from JS,
      // but the browser sends it itself with fetch to /api/content (same-origin).
      try {
        const token = Netlify.env.get("TSS_SESSION_TOKEN") || "";
        if (token) {
          res.headers.append(
            "Set-Cookie",
            `tss_sess=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400`
          );
        }
      } catch {}
      return res;
    }
  }

  return new Response("Authorization required", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="TSS Camp Admin", charset="UTF-8"',
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
};

export const config = {
  path: ["/admin", "/admin/*", "/api/leads", "/api/leads/*", "/api/analytics", "/api/analytics/*"],
};
