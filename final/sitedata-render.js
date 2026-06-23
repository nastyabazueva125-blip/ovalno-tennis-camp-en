/* ============================================================
   TSS Camp · structured-data renderer (program + pricing)
   ------------------------------------------------------------
   Backend: netlify/functions/sitedata.mjs
     GET /api/sitedata -> { prices, tariffs, days, hours }

   Why: pricing and the program change often, so they are extracted into data.
   The client edits them in the "Program & pricing" tab in /admin.

   Single source of truth:
     - prices  -> #included section (.price-breakdown)
     - tariffs -> #tariffs section (.tf-grid)
     - days    -> #days section (.day-stack)  — day cards
     - hours   -> #days section (.full-prog-body) — "by the hour"

   If Blobs is empty, DEFAULTS are applied and the page looks like the
   original markup (nothing breaks). Cached in localStorage so a returning
   visitor sees the edits instantly.

   Render security: everything goes through textContent, except the hourly
   items where only <b> and <br> are allowed (sanitizeInline).
   ============================================================ */
(function () {
  "use strict";

  var API = "/api/sitedata";
  var LS = "tss_sitedata_cache";

  // Defaults (= the original markup) live in the shared file sitedata-defaults.js,
  // which both the page and the admin load. A fallback in case it didn't load —
  // an empty object (then the hardcoded HTML stays in place).
  var DEFAULTS = window.TSS_SITEDATA_DEFAULTS || {};

  /* ---------- utilities ---------- */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  // Allow only <b>, </b>, <br> (for hourly items with times).
  function sanitizeInline(s) {
    return esc(s)
      .replace(/&lt;b&gt;/g, "<b>")
      .replace(/&lt;\/b&gt;/g, "</b>")
      .replace(/&lt;br\s*\/?&gt;/g, "<br>");
  }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function el(html) {
    var t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }
  function set(parent, sel, html) {
    var node = parent.querySelector(sel);
    if (node) node.innerHTML = html;
  }

  /* ---------- render: prices (#included .price-breakdown) ---------- */
  function renderPrices(p) {
    if (!p) return;
    var box = document.querySelector("#included .price-breakdown");
    if (!box) return;
    var rows = arr(p.breakdown).map(function (r) {
      var sub = r.sub ? "<small>" + esc(r.sub) + "</small>" : "";
      return '<div class="pb-row' + (r.soft ? " pb-soft" : "") + '">' +
        '<span class="pb-label">' + esc(r.label) + sub + "</span>" +
        '<span class="pb-val">' + esc(r.val) + "</span></div>";
    }).join("");
    box.innerHTML =
      '<div class="pb-list">' + rows + "</div>" +
      '<div class="pb-total"><div>' +
        '<span class="pb-total-label">' + esc(p.totalLabel) + "</span>" +
        '<span class="pb-total-note">' + esc(p.totalNote) + "</span>" +
      "</div>" +
      '<span class="pb-total-val">' + esc(p.totalVal) + "</span></div>";
  }

  /* ---------- render: tariffs (#tariffs .tf-grid) ---------- */
  function renderTariffs(list) {
    var grid = document.querySelector("#tariffs .tf-grid");
    if (!grid || !arr(list).length) return;
    grid.innerHTML = list.map(function (t) {
      var li = arr(t.list).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("");
      return '<article class="tf-card">' +
        '<div class="tf-type">' + esc(t.type) + "</div>" +
        '<div class="tf-price">' + esc(t.price) + "<span>" + esc(t.cur) + "</span></div>" +
        '<div class="tf-note">' + esc(t.note) + "</div>" +
        '<div class="tf-inc-label">' + esc(t.incLabel) + "</div>" +
        '<ul class="tf-list">' + li + "</ul></article>";
    }).join("");
  }

  /* ---------- render: days (#days .day-stack) ---------- */
  function renderDays(list) {
    var stack = document.querySelector("#days .day-stack");
    if (!stack || !arr(list).length) return;
    stack.innerHTML = list.map(function (d) {
      var tags = arr(d.tags).map(function (x) { return "<span>" + esc(x) + "</span>"; }).join("");
      var photo = d.photo ? " style=\"background-image: url('" + esc(d.photo).replace(/'/g, "%27") + "');\"" : "";
      return '<article class="ds-day">' +
        '<div class="ds-photo"' + photo + "></div>" +
        '<div class="ds-meta"><span>' + esc(d.date) + "</span></div>" +
        '<div class="ds-center">' +
          '<h3 class="ds-title">' + esc(d.title).replace(/ /g, " ") + '<span class="ds-sub">' + esc(d.sub) + "</span></h3>" +
          '<p class="ds-desc">' + esc(d.desc) + "</p>" +
        "</div>" +
        '<div class="ds-foot"><div class="ds-tags">' + tags + "</div>" +
          "<span>The Social Set</span></div>" +
        "</article>";
    }).join("");
  }

  /* ---------- render: hourly schedule (#days .full-prog-body) ---------- */
  function renderHours(list) {
    var body = document.querySelector("#days .full-prog-body");
    if (!body || !arr(list).length) return;
    body.innerHTML = list.map(function (h) {
      var items = arr(h.items).map(function (x) { return "<li>" + sanitizeInline(x) + "</li>"; }).join("");
      return '<div class="fp-day">' +
        '<div class="fp-head"><span>' + esc(h.head) + "</span><span>" + esc(h.sub) + "</span></div>" +
        "<ul>" + items + "</ul></div>";
    }).join("");
  }

  function applyAll(data) {
    if (!data || typeof data !== "object") return;
    try { renderPrices(data.prices); } catch (e) {}
    try { renderTariffs(data.tariffs); } catch (e) {}
    try { renderDays(data.days); } catch (e) {}
    try { renderHours(data.hours); } catch (e) {}
  }

  // Whether there are any saved edits at all (and not an empty {} from Blobs).
  function hasContent(j) {
    return !!j && typeof j === "object" &&
      (j.prices || arr(j.tariffs).length || arr(j.days).length || arr(j.hours).length);
  }
  // Merge saved data over the defaults (for sections missing from the saved data).
  function merge(saved) {
    var d = DEFAULTS || {};
    return {
      prices: (saved && saved.prices) || d.prices,
      tariffs: (saved && arr(saved.tariffs).length) ? saved.tariffs : d.tariffs,
      days: (saved && arr(saved.days).length) ? saved.days : d.days,
      hours: (saved && arr(saved.hours).length) ? saved.hours : d.hours,
    };
  }

  /* ---------- startup ----------
     IMPORTANT: if there are no edits (Blobs empty), DON'T touch the DOM — the
     original markup with its own animations stays (a GSAP scrub-parallax hangs
     on #days). We re-render ONLY when the client actually saved something. And we
     do it BEFORE the animations init: boot in index.html waits for
     window.__sitedataReady, so GSAP attaches to the new #days nodes. */

  // 1) instantly from cache (a returning visitor sees their edits right away,
  //    even before DOMContentLoaded and before animations are set up)
  try {
    var cached = JSON.parse(localStorage.getItem(LS) || "null");
    if (hasContent(cached)) applyAll(merge(cached));
  } catch (e) {}

  // 2) refresh from the API; the promise that boot awaits before animations
  window.__sitedataReady = fetch(API, { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) {
      try { localStorage.setItem(LS, hasContent(j) ? JSON.stringify(j) : ""); } catch (e) {}
      if (hasContent(j)) applyAll(merge(j));
    })
    .catch(function () {});

  // debug hook: apply defaults manually (to verify the markup matches)
  window.__applySitedataDefaults = function () { applyAll(merge(DEFAULTS)); };
})();
