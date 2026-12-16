// Construction sequence on the stored IFC geometry, for the concrete programmes of the open comparison.
// Order and dates are the computed programme; elements come from the activity record. Visualization only: nothing is calculated here.
(function (global) {
  "use strict";
  var A = global.PMIAdapters, R = global.PMIRender, doc = global.document, ui = null, turn = 0;
  var COLOR = { built: 0x8fa3c8, now: 0x173dc9, late: 0xe43b2c, open: 0xc9ced8 };
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function at(t) { return new Date(t).toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "") + " UTC"; }
  function record() { var s = A.opsState(); return s && s.body && s.body.status === "OK" ? s.body : null; }
  // The steps of one programme in the order of the computed starts.
  function steps(p) { return p.activities.slice().sort(function (a, b) { return Date.parse(a.start) - Date.parse(b.start) || Date.parse(a.finish) - Date.parse(b.finish) || (a.activity_id < b.activity_id ? -1 : 1); }); }
  // State of every element when step n is under way. Elements without an activity stay outside the sequence.
  function states(list, n) {
    var out = {};
    list.forEach(function (a, i) { a.element_ids.forEach(function (g) { out[g] = i < n ? "built" : i > n ? "open" : a.exceeds.length ? "late" : "now"; }); });
    return out;
  }
  function view() {
    if (!record()) return '<p class="note">The sequence needs a computed programme.</p>';
    return '<p class="note">Steps through the computed programme on the IFC model.</p><button type="button" class="btn primary" data-seq="open">Show construction sequence</button>';
  }
  function close() { turn++; if (ui) { clearInterval(ui.timer); if (ui.view) ui.view.dispose(); ui = null; } }
  function stop() { if (ui && ui.timer) { clearInterval(ui.timer); ui.timer = null; } var b = doc.getElementById("seq-play"); if (b) b.textContent = "Play"; }
  function show(n) {
    if (!ui || !ui.view) return;
    ui.n = Math.max(0, Math.min(ui.list.length - 1, n));
    var a = ui.list[ui.n], st = states(ui.list, ui.n), drawn = 0;
    ui.view.paint(function (g) { if (st[g] && st[g] !== "open") drawn++; var s = st[g] || "open"; return { color: COLOR[s], opacity: s === "open" ? 0.12 : 1 }; });
    var total = ui.list.slice(0, ui.n + 1).reduce(function (k, x) { return k + x.element_ids.length; }, 0);
    doc.getElementById("seq-step").value = ui.n;
    doc.getElementById("seq-text").innerHTML = "<strong>Step " + (ui.n + 1) + " of " + ui.list.length + ": " + esc(a.label.replace(/^Concrete placement /, "").replace(/ \(concrete-only package\)$/, "")) + "</strong><br>" + esc(at(a.start) + " to " + at(a.finish)) +
      (a.change ? " · " + (a.change === "ADDED" ? "Added in the revision" : "Changed in the revision") : "") + (a.exceeds.length ? ' · <strong class="seq-late">Past a deadline</strong>' : "") +
      "<br>" + total + " elements placed or under way" + (drawn < total ? ". " + (total - drawn) + " have no geometry and are not drawn" : "") + ".";
  }
  async function load(host, key) {
    var my = ++turn, b = record(), c = A.compareLast(), fail = function (t) { if (my === turn && host.isConnected) host.innerHTML = '<p class="warning" role="alert">' + esc(t) + " Nothing is drawn.</p>"; };
    var p = b && b.programmes.filter(function (x) { return x.key === key; })[0];
    if (!p || !c || !c.body || c.body.assessment_id !== b.binding.assessment_id) return fail("The programme does not match the open comparison.");
    if (!p.activities.every(function (a) { return Array.isArray(a.element_ids) && a.element_ids.length; })) return fail("The elements of the activities are not available.");
    var side = key === "baseline" ? "baseline" : "revised";
    if (ui) { clearInterval(ui.timer); if (ui.view) ui.view.dispose(); ui = null; }
    host.textContent = "Loading the model.";
    var all;
    try { all = await Promise.all([import("./cmp_viewer.js"), A.compareMesh(c.project, b.binding.assessment_id, side)]); } catch (e) { return fail("The viewer could not load."); }
    if (my !== turn || !host.isConnected) return;
    var M = all[0], r = all[1];
    if (r.http !== 200 || !r.body) return fail("The model geometry was not loaded (HTTP " + r.http + ").");
    var v = M.validateMeshPayload(r.body, { assessment_id: b.binding.assessment_id, project_id: c.project, side: side, revision_id: c.body[side] && c.body[side].revision_id });
    if (!v.ok) return fail("The model geometry was refused: " + v.reason + ".");
    host.textContent = "";
    var three = M.createView(host, {}), items = Object.keys(r.body.meshes).map(function (g) { return { globalId: g, side: side, category: "sequence", color: COLOR.open, mesh: r.body.meshes[g] }; });
    three.setScene({ baseline: side === "baseline" ? items : [], revised: side === "revised" ? items : [] }, side);
    ui = { view: three, host: host, list: steps(p), n: 0, timer: null, key: key };
    var range = doc.getElementById("seq-step"); range.max = ui.list.length - 1;
    doc.querySelectorAll(".seq-bar button, .seq-bar input").forEach(function (x) { x.disabled = false; });
    show(0);
  }
  function open(slot) {
    var b = record(); if (!b) return;
    slot.innerHTML = '<div class="seq-bar"><label>Programme <select id="seq-programme">' + b.programmes.map(function (p) { return '<option value="' + esc(p.key) + '"' + (p.key === "revised" ? " selected" : "") + ">" + esc(p.key === "proposed" ? "Selected proposal (not approved)" : p.key.indexOf("option:") === 0 ? "Option " + p.key.slice(7) : p.key === "baseline" ? "Baseline" : "Revised") + "</option>"; }).join("") + "</select></label>" +
      '<button type="button" class="btn" data-seq="back" disabled>Previous</button><button type="button" class="btn primary" id="seq-play" data-seq="play" disabled>Play</button><button type="button" class="btn" data-seq="next" disabled>Next</button>' +
      '<label class="seq-range">Step <input id="seq-step" type="range" min="0" max="0" value="0" disabled></label></div><p id="seq-text" aria-live="polite"></p><div id="seq-viewer"></div>' +
      '<p class="ops-key"><span class="ops-swatch seq-built"></span>Placed <span class="ops-swatch seq-now"></span>Under way <span class="ops-swatch seq-over"></span>Under way, past a deadline <span class="ops-swatch seq-open"></span>Not placed, or outside the concrete programme</p>' +
      '<p class="fine">Order and dates come from the computed programme, with hypothetical rates and crews. Structural works only. Not approved and not a site instruction.</p>';
    load(doc.getElementById("seq-viewer"), "revised");
  }
  doc.addEventListener("click", function (e) {
    var t = e.target && e.target.closest && e.target.closest("[data-seq]"); if (!t) return;
    var k = t.getAttribute("data-seq");
    if (k === "open") return open(t.closest("[data-ops-view]"));
    if (!ui) return;
    if (k === "play" && !ui.timer) {
      if (ui.n === ui.list.length - 1) show(0);
      t.textContent = "Pause";
      ui.timer = setInterval(function () { if (!ui.host.isConnected) return close(); if (ui.n >= ui.list.length - 1) return stop(); show(ui.n + 1); }, 1000);
      return;
    }
    stop();
    if (k === "next") show(ui.n + 1);
    if (k === "back") show(ui.n - 1);
  });
  doc.addEventListener("input", function (e) { if (e.target && e.target.id === "seq-step") { stop(); show(+e.target.value); } });
  doc.addEventListener("change", function (e) { if (e.target && e.target.id === "seq-programme") { stop(); load(doc.getElementById("seq-viewer"), e.target.value); } });
  // A page change removes the host; the 3D view and its timer end with it.
  var root = doc.getElementById("workspace");
  if (root && global.MutationObserver) new global.MutationObserver(function () { if (ui && !ui.host.isConnected) close(); }).observe(root, { childList: true, subtree: true });
  global.PMISequence = { view: view, steps: steps, states: states, close: close, current: function () { return ui; } };
})(window);
