/* PMI global experience: navigation collapse, page kickers and ledes, per-page index. Presentation only; reads the DOM, never changes data or calls the API. */
(function (global, doc) {
  "use strict";
  var KEY = "pmi.sb.collapsed";
  var PAGES = {
    projects: ["01 / Explore", "Choose, create or continue a project baseline. Uploaded models stay on this computer."],
    model: ["03 / Explore", null],
    construction: ["04 / Analyze", null],
    predictive: ["05 / Simulate", null],
    decision: ["06 / Decide", null],
    pm: ["07 / Decide", null],
    raci: ["08 / Decide", null],
    about: ["About", null]
  };
  var LEDE = {
    model: "Import and authorize the baseline and revision, then compare them element by element.",
    construction: "The computed construction programme and what the revision changes in it.",
    predictive: "Research models, a duration-estimation demonstration and reference-based resource scenarios. None is a validated prediction.",
    decision: "Compare ways to recover time and cost. Strategies are computed from declared, hypothetical inputs.",
    pm: "Programme decisions, records and sign-off for the project team.",
    raci: "Who is responsible, accountable, consulted and informed for each decision."
  };
  function key() { return doc.body.getAttribute("data-workspace") || (global.location.hash || "").slice(1); }
  function collapsed() { try { return global.localStorage.getItem(KEY) === "1"; } catch (e) { return false; } }
  function applyCollapse(on) { doc.body.classList.toggle("sb-collapsed", !!on); var b = doc.getElementById("sb-burger"); if (b && global.innerWidth > 1100 && key() !== "spatial") b.setAttribute("aria-expanded", on ? "false" : "true"); }
  applyCollapse(collapsed());
  /* desktop: the menu button shows or hides the whole navigation (capture phase, before the drawer handler) */
  doc.addEventListener("click", function (e) {
    var t = e.target; if (!t || !t.closest || !t.closest("#sb-burger")) return;
    if (global.innerWidth <= 1100 || key() === "spatial") return;
    e.stopImmediatePropagation();
    var on = !doc.body.classList.contains("sb-collapsed"); try { global.localStorage.setItem(KEY, on ? "1" : "0"); } catch (x) { }
    applyCollapse(on);
  }, true);
  doc.addEventListener("keydown", function (e) { if ((e.ctrlKey || e.metaKey) && e.key === "\\") { e.preventDefault(); var b = doc.getElementById("sb-burger"); if (b) b.click(); } });

  var busy = false;
  function decorate() {
    if (busy) return; var ws = doc.getElementById("workspace"); if (!ws) return; busy = true;
    try {
      var k = key(), cfg = PAGES[k], head = ws.querySelector("header.page-head, header.model-intro, header.pi-head, .page > h1, article.tm > h1, .page-head");
      var h1 = [].slice.call(ws.querySelectorAll("h1")).filter(function (h) { return h.offsetParent !== null; })[0] || null; if (k === "predictive") h1 = ws.querySelector("header.g-head h1");
      if (cfg && h1 && !ws.querySelector(".g-kicker") && !(h1.parentNode.querySelector(".eyebrow, .kicker") || /^\d\d \//.test((h1.parentNode.firstElementChild || {}).textContent || ""))) {
        var box = h1.parentNode, kk = doc.createElement("p"); kk.className = "g-kicker"; kk.textContent = cfg[0]; box.insertBefore(kk, h1);
        var lede = cfg[1] || LEDE[k];
        if (lede && box.matches("header") && !box.querySelector("p:not(.g-kicker)")) { var p = doc.createElement("p"); p.className = "g-lede"; p.textContent = lede; box.appendChild(p); }
      }
      if (cfg && !h1 && !ws.querySelector("header.g-head") && ws.querySelector("#predictive-modes")) {
        var pm = ws.querySelector("#predictive-modes"), hd = doc.createElement("header"); hd.className = "page-head g-head";
        hd.innerHTML = '<p class="g-kicker"></p><h1>' + (k === "predictive" ? "Predictive Intelligence" : "") + '<span class="dot">.</span></h1><p class="g-lede"></p>';
        hd.querySelector(".g-kicker").textContent = cfg[0]; hd.querySelector(".g-lede").textContent = cfg[1] || LEDE[k] || "";
        pm.insertBefore(hd, pm.firstChild); h1 = hd.querySelector("h1");
      }
      var old = ws.querySelector(".g-index"); if (old) old.remove();
      var hs = [].slice.call(ws.querySelectorAll("h2")).filter(function (h) { return !h.closest("details") && !h.closest(".g-index") && h.textContent.trim().length > 2 && h.offsetParent !== null; });
      if (hs.length >= 2 && k !== "spatial") {
        var nav = doc.createElement("nav"); nav.className = "g-index"; nav.setAttribute("aria-label", "On this page"); nav.innerHTML = "<span>On this page</span>";
        hs.slice(0, 14).forEach(function (h, i) {
          if (!h.id) h.id = "g-sec-" + i;
          var a = doc.createElement("a"); a.href = "#" + h.id; a.textContent = h.textContent.replace(/\s+/g, " ").trim().slice(0, 38);
          a.addEventListener("click", function (ev) { ev.preventDefault(); h.scrollIntoView({ behavior: "smooth", block: "start" }); });
          nav.appendChild(a);
        });
        var anchor = (h1 && h1.closest("header")) || h1;
        if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(nav, anchor.nextSibling);
      }
    } finally { busy = false; }
  }
  var timer = null;
  function schedule() { global.clearTimeout(timer); timer = global.setTimeout(decorate, 350); }
  var ws = doc.getElementById("workspace");
  if (ws) new global.MutationObserver(function (m) { if (!busy && m.some(function (r) { return !(r.target.classList && r.target.classList.contains("g-index")) && [].every.call(r.addedNodes, function (n) { return !(n.classList && (n.classList.contains("g-index") || n.classList.contains("g-kicker") || n.classList.contains("g-lede"))); }); })) schedule(); }).observe(ws, { childList: true, subtree: true });
  global.addEventListener("hashchange", schedule);
})(window, document);
