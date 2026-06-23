// Shared layer for the analytics store. Used by track.mjs / analytics.mjs / lead.mjs.
import { getStore } from "@netlify/blobs";

const STORE_NAME = "analytics";
const pad = (n) => (n < 10 ? "0" + n : String(n));
const rand = () => Math.random().toString(36).slice(2, 8);

export function getAnalyticsStore() {
  return getStore({ name: STORE_NAME, consistency: "strong" });
}

export function dateKey(ts) {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function normAttr(a) {
  if (!a || typeof a !== "object") return null;
  const out = {
    source: String(a.source ?? "").slice(0, 80),
    medium: String(a.medium ?? "").slice(0, 80),
    campaign: String(a.campaign ?? "").slice(0, 100),
    content: String(a.content ?? "").slice(0, 100),
    term: String(a.term ?? "").slice(0, 100),
  };
  if (!out.source && !out.medium && !out.campaign && !out.content && !out.term) {
    return null;
  }
  return out;
}

export async function recordEvent({ type, sid, attribution, extras }) {
  try {
    const store = getAnalyticsStore();
    const ts = Date.now();
    const key = `events/${dateKey(ts)}/${ts}-${rand()}`;
    const value = {
      type,
      ts,
      sid: String(sid ?? "").slice(0, 40),
      attribution: normAttr(attribution),
      ...(extras ?? {}),
    };
    await store.setJSON(key, value);
    return { ok: true, key };
  } catch (err) {
    console.error("[analytics] recordEvent failed", err);
    return { ok: false };
  }
}

export async function listEvents({ from, to } = {}) {
  const store = getAnalyticsStore();
  const result = await store.list({ prefix: "events/" });
  const items = result.blobs ?? [];
  const events = [];
  await Promise.all(
    items.map(async (b) => {
      try {
        const v = await store.get(b.key, { type: "json" });
        if (!v) return;
        if (from && v.ts < from) return;
        if (to && v.ts > to) return;
        events.push(v);
      } catch {}
    }),
  );
  events.sort((a, b) => a.ts - b.ts);
  return events;
}
