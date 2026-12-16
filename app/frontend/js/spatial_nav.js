/* Spatial Intelligence Workspace: permanent left sidebar. Presentation only: every item is a link to an existing page hash, and the original
 * (now visually hidden) workspace tabs stay in the page for the scripts that update them. Nothing is removed. */
(function (global, doc) {
  "use strict";
  var GROUPS = { explore: ["projects", "spatial", "model"], analyze: ["construction"], simulate: ["predictive"], decide: ["decision", "pm", "raci"] };
  function groupOf(key) { var g = null; Object.keys(GROUPS).forEach(function (k) { if (GROUPS[k].indexOf(key) >= 0) g = k; }); return g; }
  function setOpen(head, open) {
    head.setAttribute("aria-expanded", open ? "true" : "false");
    var box = head.parentNode; if (box) box.classList.toggle("closed", !open);
  }
  function sync(key) {
    var g = groupOf(key) || (key === "overview" ? "explore" : null);
    doc.querySelectorAll(".sidebar a[data-nav]").forEach(function (a) {
      var on = a.getAttribute("data-nav") === key;
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    doc.querySelectorAll(".sb-group").forEach(function (box) {
      var head = box.querySelector(".sb-head");
      if (g && box.getAttribute("data-sb-group") === g) setOpen(head, true);
    });
    doc.body.setAttribute("data-workspace", key);
    close();
  }
  function open() { doc.body.classList.add("sb-open"); var f = doc.querySelector(".sidebar a.active") || doc.querySelector(".sidebar a[data-nav]"); if (f) global.setTimeout(function () { f.focus({ preventScroll: true }); }, 60); var b = doc.getElementById("sb-burger"); if (b) b.setAttribute("aria-expanded", "true"); var s = doc.getElementById("sb-scrim"); if (s) s.hidden = false; }
  function close() { var was = doc.body.classList.contains("sb-open"); doc.body.classList.remove("sb-open"); var burger = doc.getElementById("sb-burger"); if (was && burger && doc.activeElement && doc.activeElement.closest && doc.activeElement.closest(".sidebar")) burger.focus({ preventScroll: true }); var b = doc.getElementById("sb-burger"); if (b) b.setAttribute("aria-expanded", "false"); var s = doc.getElementById("sb-scrim"); if (s) s.hidden = true; }
  doc.addEventListener("click", function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var head = t.closest(".sb-head");
    if (head) { setOpen(head, head.getAttribute("aria-expanded") !== "true"); return; }
    if (t.closest("#sb-burger")) { doc.body.classList.contains("sb-open") ? close() : open(); return; }
    if (t.closest("#sb-scrim")) { close(); return; }
    var a = t.closest(".sidebar a[data-nav]");
    if (a && global.location.hash === a.getAttribute("href")) { global.dispatchEvent(new global.HashChangeEvent("hashchange")); close(); }
  });
  doc.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  global.PMISpatial = { sync: sync, groups: GROUPS };
})(window, document);
