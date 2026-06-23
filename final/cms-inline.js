/* ============================================================
   TSS Camp · inline text editor (mini-CMS, front-end part)
   ------------------------------------------------------------
   Backend: netlify/functions/content.mjs
     GET  /api/content              -> { key: override, ... }
     POST /api/content (+ password) -> save

   A block override = object { h?: "<sanitized html>", fs?: "32px" }:
     h  — content (text + allowed tags: <br>, <b>, <span class>…),
     fs — font-size override (inline font-size).
   A legacy string is treated as plain text (backward compatibility).

   How it works:
   1) The script is loaded with defer -> the synchronous part runs AFTER
      the DOM is parsed but BEFORE DOMContentLoaded. The site animations
      (SplitType -> .char/.line, gsap) hang on ready()=DOMContentLoaded +
      await document.fonts.ready, i.e. LATER. So in collect() we take a
      snapshot of the ORIGINAL heading innerHTML BEFORE it gets split into
      spans — with all the <br>, &nbsp;, <span class="accent">, etc.
   2) Public part: overrides are read first from localStorage (instantly,
      before the split), then GET /api refreshes the cache. We change a
      block ONLY if it actually differs — so correctly rendered and
      animated headings are left untouched (the split animation isn't broken).
   3) Admin part (?edit in the URL): floating panel -> password -> "Edit"
      RESTORES the original (or saved) rich HTML instead of the split-up
      version and turns on contenteditable. Sizes, subheadings and accents
      are preserved. Clicking a block -> you can change its size in the panel.
      "Save" = POST.

   Security: we save/apply only through an allowlist of tags
   (sanitizeHTML); the only allowed attribute is class. Scripts/handlers/styles
   and any other tags are stripped. Writing requires a password.
   ============================================================ */
(function () {
  "use strict";

  var API = "/api/content";
  var LS_DATA = "tss_cms_overrides";
  var LS_PW = "tss_cms_pw";

  var SELECTOR = "h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,button,.eyebrow";
  var SKIP = ".d-seats,.seats-bar,[data-cms-skip],#cms-panel,#cms-panel *";

  // Tags allowed to be stored/applied (text formatting).
  var ALLOW = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, SMALL: 1, SUP: 1, SUB: 1, SPAN: 1, BR: 1, MARK: 1 };
  var FS_RE = /^\d+(\.\d+)?(px|rem|em|%|vw|vh)$/;

  /* ---------- text handling (line-break aware) ---------- */

  // Serialize content to text: <br> and block wrappers -> "\n".
  // Survives the split animation: .char/.line spans yield their text.
  function textOf(el) {
    var out = "";
    (function walk(node) {
      for (var i = 0; i < node.childNodes.length; i++) {
        var c = node.childNodes[i];
        if (c.nodeType === 3) out += c.nodeValue;
        else if (c.nodeType === 1) {
          if (c.tagName === "BR") out += "\n";
          else {
            var block = /^(DIV|P|LI)$/.test(c.tagName);
            if (block) out += "\n";
            walk(c);
            if (block) out += "\n";
          }
        }
      }
    })(el);
    return norm(out);
  }

  // Normalize: collapse whitespace but KEEP line breaks.
  function norm(s) {
    return (s || "")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{2,}/g, "\n")
      .trim();
  }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function textToHTML(s) {
    return esc(s).replace(/\n/g, "<br>");
  }

  /* ---------- sanitizer (tag allowlist) ---------- */

  // Parse the string with DOMParser (inert document: imgs don't load,
  // scripts don't run), then move only the allowed nodes into a clean
  // container. Disallowed tags are "unwrapped" (their text is kept).
  function cleanInto(src, dst) {
    for (var i = 0; i < src.childNodes.length; i++) {
      var n = src.childNodes[i];
      if (n.nodeType === 3) {
        dst.appendChild(document.createTextNode(n.nodeValue));
      } else if (n.nodeType === 1) {
        var tag = n.tagName;
        if (tag === "BR") { dst.appendChild(document.createElement("br")); continue; }
        if (ALLOW[tag]) {
          var el = document.createElement(tag.toLowerCase());
          var cls = n.getAttribute("class");
          if (cls) el.setAttribute("class", cls);
          cleanInto(n, el);
          dst.appendChild(el);
        } else {
          cleanInto(n, dst); // unwrap
        }
      }
    }
  }
  function sanitizeHTML(html) {
    var doc;
    try { doc = new DOMParser().parseFromString(String(html), "text/html"); }
    catch (e) { return ""; }
    var out = document.createElement("div");
    cleanInto(doc.body, out);
    return out.innerHTML;
  }
  // text from an html string (for change comparison)
  function htmlText(html) {
    var doc;
    try { doc = new DOMParser().parseFromString(String(html), "text/html"); }
    catch (e) { return ""; }
    return textOf(doc.body);
  }

  function hash(str) {
    var h = 5381, i = str.length;
    while (i) h = ((h * 33) ^ str.charCodeAt(--i)) >>> 0;
    return h.toString(36);
  }

  function readLS() {
    try { return JSON.parse(localStorage.getItem(LS_DATA) || "{}") || {}; }
    catch (e) { return {}; }
  }
  function writeLS(obj) {
    try { localStorage.setItem(LS_DATA, JSON.stringify(obj)); } catch (e) {}
  }

  // Coerce an override value into an object { h?, fs? }.
  function asEntry(v) {
    if (v == null) return null;
    if (typeof v === "string") return { h: textToHTML(v) };
    if (typeof v === "object") {
      var e = {};
      if (typeof v.h === "string") e.h = v.h;
      if (typeof v.fs === "string" && FS_RE.test(v.fs)) e.fs = v.fs;
      return e;
    }
    return null;
  }

  /* ---------- index of editable blocks ---------- */
  // type:'text' { el, key, orig, origHTML, origClean }
  // type:'img'  { el, key, origSrc }            — <img>
  // type:'bg'   { el, key, origSrc }            — background (background-image)
  var INDEX = [];
  var CURRENT = {};   // last known map of overrides

  // selectors for background images we allow changing (CSS rule or inline)
  var BG_SELECTOR = '[style*="background-image"],.vc-photo,.ds-photo,[data-cms-img]';
  var IMG_SKIP = "[data-cms-skip],#cms-panel,#cms-panel *";

  // Extract the url() of a real file from a background-image string (skipping data:/gradient).
  function bgUrl(s) {
    var m = /url\(\s*(['"]?)([^'")]+)\1\s*\)/i.exec(s || "");
    if (!m) return "";
    var u = m[2].trim();
    if (/^data:/i.test(u)) return "";
    return u;
  }

  function collect() {
    var candidates = Array.prototype.slice
      .call(document.querySelectorAll(SELECTOR))
      .filter(function (el) {
        if (el.closest(SKIP)) return false;
        return textOf(el).length > 0;
      });

    var seen = Object.create(null);
    function uniqKey(base) {
      var n = (seen[base] = (seen[base] || 0) + 1);
      return n > 1 ? base + "#" + n : base;
    }

    candidates.forEach(function (el) {
      // only "leaves among the candidates" — no nesting (li > p)
      for (var i = 0; i < candidates.length; i++) {
        if (candidates[i] !== el && el.contains(candidates[i])) return;
      }
      var text = textOf(el);
      var key = uniqKey(el.tagName + ":" + hash(text));
      el.dataset.cmsKey = key;
      INDEX.push({
        type: "text",
        el: el,
        key: key,
        orig: text,
        origHTML: el.innerHTML,           // snapshot BEFORE split — with spans/<br>/&nbsp;
        origClean: sanitizeHTML(el.innerHTML)
      });
    });

    // <img> tags
    Array.prototype.slice.call(document.querySelectorAll("img")).forEach(function (el) {
      if (el.closest(IMG_SKIP)) return;
      var src = el.getAttribute("src") || "";
      if (!src || /^data:/i.test(src)) return;
      var key = uniqKey("IMG:" + hash(src));
      el.dataset.cmsKey = key;
      INDEX.push({ type: "img", el: el, key: key, origSrc: src });
    });

    // background images (background-image)
    Array.prototype.slice.call(document.querySelectorAll(BG_SELECTOR)).forEach(function (el) {
      if (el.closest(IMG_SKIP)) return;
      if (el.dataset.cmsKey) return; // in case it's already indexed
      var src = bgUrl(el.style.backgroundImage) ||
                bgUrl(getComputedStyle(el).backgroundImage);
      if (!src) return;
      var key = uniqKey("BG:" + hash(src));
      el.dataset.cmsKey = key;
      INDEX.push({ type: "bg", el: el, key: key, origSrc: src });
    });
  }

  // Apply overrides. We change only what actually differs —
  // so correctly rendered (including animated) blocks are left untouched.
  function apply(map) {
    if (!map) return;
    INDEX.forEach(function (it) {
      var raw = map[it.key];
      if (raw == null) return;
      var el = it.el;

      if (it.type === "img") {
        if (typeof raw === "object" && typeof raw.src === "string" && raw.src)
          el.setAttribute("src", raw.src);
        return;
      }
      if (it.type === "bg") {
        if (typeof raw === "object" && typeof raw.src === "string" && raw.src)
          el.style.backgroundImage = 'url("' + raw.src + '")';
        return;
      }

      var e = asEntry(raw);
      if (!e) return;
      if (e.fs) el.style.fontSize = e.fs;
      if (e.h != null) {
        var target = sanitizeHTML(e.h);
        var isSplit = !!el.querySelector(".char,.line");
        var curText = textOf(el);
        var tgtText = norm(htmlText(target));
        if (curText !== tgtText) {
          el.innerHTML = target;            // text changed — always apply
        } else if (!isSplit && el.innerHTML !== target) {
          el.innerHTML = target;            // same text, different formatting, not split yet
        }
      }
    });
  }

  /* ---------- public part (synchronous, before split) ---------- */
  collect();
  CURRENT = readLS();
  apply(CURRENT); // instantly from cache — headings are still intact

  fetch(API, { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) {
      if (!data) return;
      delete data.__savedAt;
      CURRENT = data;
      writeLS(data);
      apply(data);
      window.addEventListener("load", function () { apply(data); });
    })
    .catch(function () {});

  /* ---------- shared collection of edits (for ?edit and the bridge) ---------- */
  // Effective rich HTML of a text block, taking the saved override into account.
  function effHTML(it) {
    var e = asEntry(CURRENT[it.key]);
    if (e && e.h != null) return sanitizeHTML(e.h);
    return it.origHTML;
  }
  // Effective src of an image/background.
  function effSrc(it) {
    var raw = CURRENT[it.key];
    if (raw && typeof raw === "object" && typeof raw.src === "string" && raw.src) return raw.src;
    return it.origSrc;
  }
  // Current map of overrides from the live DOM (text + size + images).
  function collectOverrides() {
    var out = {};
    INDEX.forEach(function (it) {
      if (it.type === "img" || it.type === "bg") {
        var cur = it.type === "img"
          ? (it.el.getAttribute("src") || "")
          : bgUrl(it.el.style.backgroundImage) || bgUrl(getComputedStyle(it.el).backgroundImage);
        if (cur && cur !== it.origSrc) out[it.key] = { src: cur };
        return;
      }
      var entry = {};
      var h = sanitizeHTML(it.el.innerHTML);
      if (h !== it.origClean) entry.h = h;
      var fs = (it.el.style.fontSize || "").trim();
      if (fs && FS_RE.test(fs)) entry.fs = fs;
      if (Object.keys(entry).length) out[it.key] = entry;
    });
    return out;
  }

  // Human-readable label and section of a block — for the list in the editor.
  function labelOf(it) {
    var el = it.el;
    if (it.type === "img" || it.type === "bg")
      return "Photo" + (el.getAttribute && el.getAttribute("alt") ? " · " + el.getAttribute("alt") : "");
    if (el.classList && el.classList.contains("eyebrow")) return "Eyebrow";
    var t = el.tagName;
    if (/^H[1-3]$/.test(t)) return "Heading";
    if (/^H[4-6]$/.test(t)) return "Subheading";
    if (t === "BUTTON" || (el.classList && (el.classList.contains("btn") || el.classList.contains("button")))) return "Button";
    if (t === "LI") return "List item";
    if (t === "BLOCKQUOTE") return "Quote";
    if (t === "FIGCAPTION") return "Caption";
    return "Text";
  }
  function sectionOf(it) {
    var s = it.el.closest("[data-cms-section]");
    if (s) return s.getAttribute("data-cms-section");
    s = it.el.closest("section,header,footer");
    if (s) {
      var attr = s.getAttribute("aria-label") || s.getAttribute("data-section");
      if (attr) return attr.slice(0, 60);
      var h = s.querySelector("h1,h2,h3");
      if (h) { var ht = norm(textOf(h)); if (ht) return ht.slice(0, 60); }
      if (s.id) return s.id;
    }
    return "Other";
  }

  /* ---------- bridge for the editor (?feed) ---------- */
  if (/[?&#]feed\b/.test(location.search + location.hash)) {
    var FEED_READY = false;
    var HELLO_PENDING = false;
    var TOUCHED = Object.create(null); // keys actually changed in this session

    function flash(el) {
      if (!el) return;
      var prev = el.style.transition;
      el.style.transition = "outline-color .15s";
      el.style.outline = "3px solid #e0a060";
      el.style.outlineOffset = "3px";
      setTimeout(function () {
        el.style.outline = "";
        el.style.outlineOffset = "";
        el.style.transition = prev;
      }, 850);
    }
    function byKey(key) {
      for (var i = 0; i < INDEX.length; i++) if (INDEX[i].key === key) return INDEX[i];
      return null;
    }
    function sendIndex() {
      var blocks = INDEX.map(function (it) {
        var b = { key: it.key, type: it.type, label: labelOf(it), section: sectionOf(it) };
        if (it.type === "text") b.value = norm(htmlText(effHTML(it)));
        else b.src = effSrc(it);
        return b;
      });
      parent.postMessage({ type: "cms:index", blocks: blocks }, "*");
    }
    function setBlock(it, msg) {
      if (!it) return;
      if (it.type === "text") {
        it.el.innerHTML = sanitizeHTML(textToHTML(String(msg.value == null ? "" : msg.value)));
      } else if (it.type === "img") {
        if (msg.src) it.el.setAttribute("src", msg.src);
      } else if (it.type === "bg") {
        if (msg.src) it.el.style.backgroundImage = 'url("' + msg.src + '")';
      }
      TOUCHED[it.key] = true;
      flash(it.el);
    }

    // Collection for saving: untouched blocks are taken from the already
    // saved overrides AS-IS (otherwise the heading split animation would "eat"
    // accent/<br>); touched ones are rebuilt from the live DOM. Reverting to the
    // original removes the override.
    function feedCollect() {
      var out = {};
      Object.keys(CURRENT).forEach(function (k) {
        if (k !== "__savedAt" && !TOUCHED[k]) out[k] = CURRENT[k];
      });
      Object.keys(TOUCHED).forEach(function (k) {
        var it = byKey(k);
        if (!it) return;
        if (it.type === "img" || it.type === "bg") {
          var cur = it.type === "img"
            ? (it.el.getAttribute("src") || "")
            : bgUrl(it.el.style.backgroundImage) || bgUrl(getComputedStyle(it.el).backgroundImage);
          if (cur && cur !== it.origSrc) out[k] = { src: cur };
          else delete out[k];
          return;
        }
        var entry = {};
        // compare by normalized TEXT: if the text was reverted to the original,
        // we don't write the override (the live site keeps its original formatting).
        if (norm(textOf(it.el)) !== it.orig) entry.h = sanitizeHTML(it.el.innerHTML);
        var fs = (it.el.style.fontSize || "").trim();
        if (fs && FS_RE.test(fs)) entry.fs = fs;
        if (Object.keys(entry).length) out[k] = entry;
        else delete out[k];
      });
      return out;
    }

    window.addEventListener("message", function (ev) {
      var m = ev.data;
      if (!m || typeof m !== "object") return;
      if (m.type === "cms:hello") {
        if (FEED_READY) sendIndex(); else HELLO_PENDING = true;
      } else if (m.type === "cms:set") {
        setBlock(byKey(m.key), m);
      } else if (m.type === "cms:focus") {
        var it = byKey(m.key);
        if (it) { it.el.scrollIntoView({ behavior: "smooth", block: "center" }); flash(it.el); }
      } else if (m.type === "cms:collect") {
        parent.postMessage({ type: "cms:payload", data: feedCollect() }, "*");
      }
    });

    function feedReady() {
      FEED_READY = true;
      if (HELLO_PENDING) { HELLO_PENDING = false; sendIndex(); }
      sendIndex(); // and right away, in case the parent is already waiting
    }
    // fetch the saved overrides (update CURRENT), then hand over the index
    fetch(API, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (data) { delete data.__savedAt; CURRENT = data; apply(data); }
        feedReady();
      })
      .catch(feedReady);
    setTimeout(function () { if (!FEED_READY) feedReady(); }, 1500);
    return;
  }

  /* ---------- admin part ---------- */
  if (!/[?&#]edit\b/.test(location.search + location.hash)) return;

  function buildEditor() {
    var pw = "";
    try { pw = sessionStorage.getItem(LS_PW) || ""; } catch (e) {}
    var editing = false;
    var active = null; // last focused block

    var style = document.createElement("style");
    style.textContent =
      "#cms-panel{position:fixed;right:16px;bottom:16px;z-index:2147483000;" +
      "font:14px/1.4 system-ui,sans-serif;background:#11150f;color:#f3f1e9;" +
      "border:1px solid #3a4030;border-radius:14px;padding:14px;width:256px;" +
      "box-shadow:0 12px 40px rgba(0,0,0,.45)}" +
      "#cms-panel h4{margin:0 0 10px;font-size:13px;letter-spacing:.04em;" +
      "text-transform:uppercase;color:#a8b394}" +
      "#cms-panel input{width:100%;box-sizing:border-box;padding:8px 10px;" +
      "border-radius:9px;border:1px solid #3a4030;background:#1b2014;" +
      "color:#f3f1e9;margin-bottom:8px}" +
      "#cms-panel button{box-sizing:border-box;padding:9px 10px;border:0;" +
      "border-radius:9px;cursor:pointer;font-weight:600}" +
      "#cms-btn-edit,#cms-btn-save{width:100%;margin-top:6px}" +
      "#cms-btn-edit{background:#c7d3ad;color:#1b2014}" +
      "#cms-btn-save{background:#5b7d3a;color:#fff;display:none}" +
      "#cms-size{display:none;margin-top:10px;padding-top:10px;border-top:1px solid #2a3020}" +
      "#cms-size .row{display:flex;align-items:center;gap:6px}" +
      "#cms-size .lbl{font-size:12px;color:#a8b394;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      "#cms-size .step{width:34px;padding:7px 0;background:#1b2014;color:#f3f1e9;border:1px solid #3a4030}" +
      "#cms-size .val{min-width:46px;text-align:center;font-variant-numeric:tabular-nums}" +
      "#cms-size .reset{width:100%;margin-top:8px;background:#2a3020;color:#cdd6bb;font-weight:500;font-size:12px;padding:7px}" +
      "#cms-msg{font-size:12px;color:#a8b394;margin-top:10px;min-height:14px}" +
      ".cms-on{outline:2px dashed #c7813f !important;outline-offset:3px;" +
      "border-radius:4px;cursor:text;transition:outline-color .15s}" +
      ".cms-on:hover{outline-color:#e0a060 !important}" +
      ".cms-on:focus{outline:2px solid #e0a060 !important}";
    document.head.appendChild(style);

    var panel = document.createElement("div");
    panel.id = "cms-panel";
    panel.setAttribute("data-cms-skip", "");
    panel.innerHTML =
      '<h4>Text editor</h4>' +
      '<input id="cms-pw" type="password" placeholder="Password" />' +
      '<button id="cms-btn-edit">✏️ Edit</button>' +
      '<div id="cms-size">' +
        '<div class="row">' +
          '<span class="lbl" id="cms-size-lbl">Block size</span>' +
          '<button class="step" id="cms-size-minus" title="Smaller">−</button>' +
          '<span class="val" id="cms-size-val">—</span>' +
          '<button class="step" id="cms-size-plus" title="Larger">+</button>' +
        '</div>' +
        '<button class="reset" id="cms-size-reset">↺ reset to original size</button>' +
      '</div>' +
      '<button id="cms-btn-save">💾 Save</button>' +
      '<div id="cms-msg"></div>';
    document.body.appendChild(panel);

    var pwInput = panel.querySelector("#cms-pw");
    var btnEdit = panel.querySelector("#cms-btn-edit");
    var btnSave = panel.querySelector("#cms-btn-save");
    var sizeBox = panel.querySelector("#cms-size");
    var sizeVal = panel.querySelector("#cms-size-val");
    var sizeLbl = panel.querySelector("#cms-size-lbl");
    var msg = panel.querySelector("#cms-msg");
    if (pw) pwInput.value = pw;

    function setMsg(t, ok) { msg.textContent = t || ""; msg.style.color = ok ? "#9bd17a" : "#e0a060"; }

    function effectiveHTML(it) {
      var e = asEntry(CURRENT[it.key]);
      if (e && e.h != null) return sanitizeHTML(e.h);
      return it.origHTML; // the original (trusted, untouched by the split)
    }

    function curPx(el) {
      var inline = parseFloat(el.style.fontSize);
      if (!isNaN(inline)) return inline;
      return parseFloat(getComputedStyle(el).fontSize) || 16;
    }
    function refreshSize() {
      if (!active) { sizeBox.style.display = "none"; return; }
      sizeBox.style.display = "block";
      sizeVal.textContent = Math.round(curPx(active)) + "px";
      var name = (active.tagName || "").toLowerCase();
      sizeLbl.textContent = "Size · " + name;
    }
    function bumpSize(delta) {
      if (!active) return;
      var px = Math.max(8, Math.round(curPx(active)) + delta);
      active.style.fontSize = px + "px";
      refreshSize();
    }

    function toggleEdit() {
      editing = !editing;
      INDEX.forEach(function (it) {
        if (editing) {
          it.el.innerHTML = effectiveHTML(it);          // restore rich content (don't flatten!)
          var e = asEntry(CURRENT[it.key]);
          if (e && e.fs) it.el.style.fontSize = e.fs;
          it.el.setAttribute("contenteditable", "true");
          it.el.classList.add("cms-on");
        } else {
          it.el.removeAttribute("contenteditable");
          it.el.classList.remove("cms-on");
        }
      });
      active = null;
      refreshSize();
      btnEdit.textContent = editing ? "👁️ Preview" : "✏️ Edit";
      btnSave.style.display = editing ? "block" : "none";
      setMsg(editing ? "Click on the text and edit it. Use the buttons below for size." : "", true);
    }

    function save() {
      var pwv = pwInput.value || "";
      var out = collectOverrides();
      setMsg("Saving…", true);
      fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Edit-Password": pwv },
        body: JSON.stringify(out)
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (res.ok) {
            try { sessionStorage.setItem(LS_PW, pwv); } catch (e) {}
            CURRENT = out;
            writeLS(out);
            setMsg("Edits saved: " + (res.j.count || 0), true);
          } else {
            setMsg(res.j && res.j.error === "forbidden" ? "Wrong password" : "Save failed", false);
          }
        })
        .catch(function () { setMsg("Network unavailable", false); });
    }

    // focus on an editable block -> it becomes active for sizing
    document.addEventListener("focusin", function (ev) {
      if (!editing) return;
      var el = ev.target;
      if (el && el.classList && el.classList.contains("cms-on")) {
        active = el;
        refreshSize();
      }
    });

    btnEdit.addEventListener("click", toggleEdit);
    btnSave.addEventListener("click", save);
    // size buttons must not steal focus from the block (otherwise we lose active)
    ["cms-size-minus", "cms-size-plus", "cms-size-reset"].forEach(function (id) {
      var b = panel.querySelector("#" + id);
      b.addEventListener("mousedown", function (e) { e.preventDefault(); });
    });
    panel.querySelector("#cms-size-minus").addEventListener("click", function () { bumpSize(-1); });
    panel.querySelector("#cms-size-plus").addEventListener("click", function () { bumpSize(1); });
    panel.querySelector("#cms-size-reset").addEventListener("click", function () {
      if (!active) return;
      active.style.fontSize = "";
      refreshSize();
    });
  }

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", buildEditor, { once: true });
  else
    buildEditor();
})();
