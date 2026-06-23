// Admin API for analytics. Gated by the admin-auth edge function (Basic Auth).
// GET /api/analytics?period=1d|7d|30d|90d|all
import { listEvents } from "./_analytics-store.mjs";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function periodToRange(period) {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  if (period === "1d") return { from: now - day, to: now };
  if (period === "7d") return { from: now - 7 * day, to: now };
  if (period === "30d") return { from: now - 30 * day, to: now };
  if (period === "90d") return { from: now - 90 * day, to: now };
  return { from: 0, to: now };
}

// Funnel steps in order: event-type key → human-readable label
const FUNNEL_STEPS = [
  { key: "funnel-hero-view", label: "Hero viewed" },
  { key: "funnel-quiz-view", label: "Scrolled to quiz" },
  { key: "funnel-booking-view", label: "Scrolled to booking" },
  { key: "funnel-apply-view", label: "Scrolled to Apply" },
  { key: "funnel-lead-click", label: "CTA click" },
  { key: "lead", label: "Lead submitted" }, // lead-hero + lead-apply
];

function aggregateFunnel(events) {
  const usersByStep = new Map(FUNNEL_STEPS.map((s) => [s.key, new Set()]));
  for (const ev of events) {
    if (!ev.sid) continue;
    if (typeof ev.type !== "string") continue;
    if (usersByStep.has(ev.type)) usersByStep.get(ev.type).add(ev.sid);
    if (ev.type === "lead-hero" || ev.type === "lead-apply") usersByStep.get("lead").add(ev.sid);
  }
  const steps = FUNNEL_STEPS.map((s) => ({
    key: s.key,
    label: s.label,
    users: usersByStep.get(s.key).size,
  }));
  const base = steps[0].users || 0;
  for (let i = 0; i < steps.length; i++) {
    const prev = i === 0 ? base : steps[i - 1].users;
    steps[i].fromPrev = prev > 0 ? +((steps[i].users / prev) * 100).toFixed(1) : null;
    steps[i].fromTop = base > 0 ? +((steps[i].users / base) * 100).toFixed(1) : null;
  }
  return steps;
}

function aggregate(events) {
  const groups = new Map();
  for (const ev of events) {
    const a = ev.attribution ?? {};
    const key = [a.source ?? "", a.medium ?? "", a.campaign ?? "", a.content ?? ""].join("|");
    let g = groups.get(key);
    if (!g) {
      g = {
        source: a.source ?? "(direct)",
        medium: a.medium ?? "",
        campaign: a.campaign ?? "",
        content: a.content ?? "",
        visits: 0,
        leads: 0,
        uniqueVisitors: new Set(),
        leadsBreakdown: {},
      };
      groups.set(key, g);
    }
    if (ev.type === "visit") {
      g.visits += 1;
      if (ev.sid) g.uniqueVisitors.add(ev.sid);
    } else if (typeof ev.type === "string" && ev.type.startsWith("lead")) {
      g.leads += 1;
      g.leadsBreakdown[ev.type] = (g.leadsBreakdown[ev.type] ?? 0) + 1;
    }
  }
  const rows = Array.from(groups.values()).map((g) => ({
    source: g.source,
    medium: g.medium,
    campaign: g.campaign,
    content: g.content,
    visits: g.visits,
    uniqueVisitors: g.uniqueVisitors.size,
    leads: g.leads,
    leadsBreakdown: g.leadsBreakdown,
    conversion: g.visits > 0 ? +((g.leads / g.visits) * 100).toFixed(1) : null,
  }));
  rows.sort((a, b) => b.visits - a.visits || b.leads - a.leads);

  const totals = rows.reduce(
    (acc, r) => ({
      visits: acc.visits + r.visits,
      leads: acc.leads + r.leads,
      uniqueVisitors: acc.uniqueVisitors + r.uniqueVisitors,
    }),
    { visits: 0, leads: 0, uniqueVisitors: 0 },
  );
  return {
    rows,
    totals: {
      ...totals,
      conversion: totals.visits > 0 ? +((totals.leads / totals.visits) * 100).toFixed(1) : null,
    },
  };
}

export default async (req) => {
  if (req.method === "OPTIONS") return new Response("", { headers: CORS });
  if (req.method !== "GET") return json({ error: "method" }, 405);

  const url = new URL(req.url);
  const period = url.searchParams.get("period") ?? "30d";
  const range = periodToRange(period);

  try {
    const events = await listEvents(range);
    const agg = aggregate(events);
    const funnel = aggregateFunnel(events);
    return json({
      ok: true,
      period,
      from: range.from,
      to: range.to,
      rows: agg.rows,
      totals: agg.totals,
      funnel,
      eventsCount: events.length,
    });
  } catch (err) {
    console.error("[analytics] failed", err);
    return json({ ok: false, error: "failed" }, 500);
  }
};
