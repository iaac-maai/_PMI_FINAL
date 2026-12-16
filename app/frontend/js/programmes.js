/* Programme versions of the open comparison: the list of every stored programme, and "Update programme".
 * An update computes the programmes again from the same two stored models and the declared inputs. The server keeps the earlier programme unchanged in its archive.
 * A saved strategy selection belongs to the programme it was made for. It is cleared by an update, so the user confirms that first. Nothing is computed here. */
(function (global) {
  "use strict";
  var A = global.PMIAdapters, R = global.PMIRender, I = R.insight, doc = global.document, esc = R.esc, w = I.words, L = I.layouts;
  var ui = { key: null, open: false, who: "", sure: false, note: "", mine: false };
  var TRADE = { CONCRETE_PLACER: "placers", CONCRETE_FINISHER: "finishers", CONCRETE_PUMP: "pump" }, KIND = { footing: "Footings", column: "Columns", wall: "Walls", beam: "Beams", slab: "Slabs", stair_flight: "Stair flights" };
  var WORD = { LATEST: "Latest", PREVIOUS: "Previous", IMPORTED: "Imported" };

  // The reply of the server for exactly the open comparison, or null.
  function state() {
    var c = A.compareLast(), g = A.generationLast && A.generationLast();
    if (!c || !c.body || !c.body.assessment_id || !g || g.project !== c.project || g.assessment !== c.body.assessment_id) return null;
    if (ui.key !== g.assessment) ui = { key: g.assessment, open: false, who: ui.who, sure: false, note: "", mine: false };
    return { c: c, g: g, b: g.body };
  }
  function short(name) { var m = /(?:^|[^a-z0-9])(v\d+(?:\.\d+)*)(?=\.ifc$)/i.exec(name || ""); return m ? m[1].toUpperCase() : String(name || "").replace(/\.ifc$/i, ""); }
  function pair(c) { return short(c.body.baseline.original_filename) + " to " + short(c.body.revised.original_filename); }
  function selected() { var s = A.opsState(), d = s && s.body && s.body.decision; return d && d.selected ? d : null; }
  function name(c, p) { return pair(c) + ", programme " + p.number; }
  function table(s) {
    var list = s.b && s.b.programmes || [];
    if (!list.length) return '<p class="note">No programme is stored yet.</p>';
    return '<div class="table-wrap" tabindex="0" role="region" aria-label="Stored programmes"><table class="status pv-table"><thead><tr><th scope="col">Programme</th><th scope="col">Run ID</th><th scope="col">Generated (UTC)</th><th scope="col">Completion</th><th scope="col">Status</th></tr></thead><tbody>' + list.map(function (p) {
      return "<tr" + (p.in_use ? ' class="pv-now" aria-current="true"' : "") + '><th scope="row">' + esc(name(s.c, p)) + "</th><td>" + (p.run_id ? "<code>" + esc(p.run_id) + "</code>" : "None, imported") + "</td><td>" + esc(p.generated_utc ? w.at(p.generated_utc) : "Not recorded") + (p.imported ? "<br><small>time of import</small>" : "") + "</td><td>" + esc(p.completion ? w.day(p.completion) : "Not readable") +
        '</td><td><span class="pv-tag pv-' + esc(p.status.toLowerCase()) + '">' + esc(WORD[p.status] || p.status) + "</span>" + (p.imported ? "<br><small>" + (p.in_use ? "in use" : "before the first run here") + "</small>" : p.in_use ? " <small>in use</small>" : "") + "</td></tr>";
    }).join("") + "</tbody></table></div><p class=\"note\">Completion is the computed finish of the structural works in the revised programme. Earlier programmes are kept unchanged as records and cannot be opened here.</p>";
  }
  function crewText(x) { return Object.keys(x.labour || {}).map(function (k) { return x.labour[k] + " " + (TRADE[k] || k); }).concat(Object.keys(x.equipment || {}).map(function (k) { return x.equipment[k] + " " + (TRADE[k] || k); })).join(", "); }
  function inputs(s) {
    var a = s.b.assumptions, file = function (f) { return esc(f.original_filename) + " <small>SHA-256 <code>" + esc(f.file_sha256.slice(0, 12)) + "…</code></small>"; };
    return '<dl class="kv"><dt>Baseline model</dt><dd>' + file(s.c.body.baseline) + "</dd><dt>Revised model</dt><dd>" + file(s.c.body.revised) + "</dd>" + (a ? "<dt>Crews</dt><dd>" + esc(Object.keys(a.crews).map(function (k) { return (KIND[k] || k) + ": " + crewText(a.crews[k]); }).join(". ")) + ".</dd><dt>Recovery options</dt><dd>" + esc(a.recovery.map(function (r) { return r.strategy_id + ": " + w.crew(r.label); }).join(". ")) +
      ".</dd><dt>Production rates and prices</dt><dd>Declared set " + esc(a.assumption_set) + ", hypothetical and not approved.</dd>" : "") + "<dt>Scheduling engines</dt><dd>CPM and CP-SAT, " + esc(s.b.engine_files.matched + " of " + s.b.engine_files.expected) + " files verified.</dd></dl>";
  }
  function form(s) {
    var d = selected();
    return '<form id="pv-form" class="form pi-select" novalidate><h3>Update the programme of ' + esc(pair(s.c)) + '</h3><p>The programmes are computed again from the stored models. No new IFC file is needed. These inputs are used:</p>' + inputs(s) +
      "<p>With the same models and inputs, the dates stay the same. The current programme stays in the list as an earlier programme.</p>" +
      (d ? '<div class="warning" role="status"><p><strong>' + esc(d.selected) + " is selected for review by " + esc(d.selected_by) + ".</strong> The selection belongs to the current programme. The update clears it. It stays in the decision history, and a strategy must be selected again.</p>" +
        '<label class="in-auth-sure"><input type="checkbox" id="pv-sure"' + (ui.sure ? " checked" : "") + "><span>I understand that the selection of " + esc(d.selected) + " is cleared.</span></label></div>" : "") +
      '<div class="sign-off"><label>Your name<input id="pv-who" name="who" maxlength="120" autocomplete="off" value="' + esc(ui.who) + '"></label><div class="actions"><button type="submit" class="btn primary">Update now</button> <button type="button" class="btn" data-pv="cancel">Cancel</button></div></div><p id="pv-note" role="alert">' + esc(ui.note) + "</p></form>";
  }
  function inner() {
    var s = state();
    if (!s) return '<p class="note">The programme list is loading.</p>';
    if (!s.b) return '<p class="' + (s.g.error ? "warning" : "note") + '" role="status">' + (s.g.error ? "The programme list could not be read: " + esc(s.g.error) + "." : "The programme list is loading.") + "</p>";
    var run = s.b.run, busy = s.g.running || s.b.busy, gate = s.b.ready ? null : (s.b.gates || []).filter(function (x) { return !x.ok; })[0], out = table(s);
    if (busy) return out + '<p class="pi-effect" role="status"><strong>Update running.</strong> ' + esc(run && run.state === "RUNNING" ? run.steps.filter(function (x) { return x.state === "DONE"; }).length + " of " + run.steps.length + " steps done. " : "") + "The current programme stays in use until the new one is complete.</p>";
    if (ui.mine && s.g.error) out += '<p class="warning" role="alert">' + (s.g.error === "STATUS_UNAVAILABLE" ? "" : "The update did not start. ") + esc(R.generationReason(s.g.error)) + (s.g.error === "STATUS_UNAVAILABLE" ? "" : " The current programme and its selection stay as they are.") + "</p>";
    else if (ui.mine && run && run.state === "FAILED") out += '<p class="warning" role="alert">The programme was not updated. ' + esc(R.generationReason(run.reason_code)) + " The current programme and its selection stay as they were. The attempt is in the run history under “Method, evidence and technical records”.</p>";
    else if (ui.mine && run && run.state === "COMPLETED") out += '<p class="pi-effect" role="status"><strong>The programme is updated.</strong> ' + (run.replaced ? "The earlier programme is kept in the list. " : "") + "Select a strategy in Decision Intelligence.</p>";
    if (gate) return out + '<p class="note">An update is not possible now. ' + esc(R.generationReason(gate.reason_code, gate.id)) + "</p>";
    return out + (ui.open ? form(s) : '<p><button type="button" class="btn" id="pv-open" data-pv="open">Update programme</button></p>');
  }
  function panel() { return '<section class="panel" data-section="programme" id="pv"><header class="panel-head"><h2>Programme versions</h2></header><div id="pv-body">' + inner() + "</div></section>"; }
  // Drawn again only after a change, so that a typed name and the focus stay.
  function draw() {
    var box = doc.getElementById("pv-body"), f = doc.activeElement, id = f && box && box.contains(f) ? f.id : "";
    if (!box) return;
    box.innerHTML = inner();
    if (id && doc.getElementById(id)) doc.getElementById(id).focus({ preventScroll: true });
  }
  function start() {
    var s = state(), d = selected(), say = function (t) { ui.note = t; var n = doc.getElementById("pv-note"); if (n) n.textContent = t; };
    if (!s || !s.b || s.g.running || s.b.busy) return null;
    if (!/\p{L}{2}/u.test(ui.who)) return say("Enter your name.");
    if (d && !ui.sure) return say("Confirm that the selection of " + d.selected + " is cleared.");
    ui.open = false; ui.sure = false; ui.note = ""; ui.mine = true;
    var job = A.generationStart(ui.who.trim(), function (finished) { (R.generationChanged || draw)(finished); });
    draw();
    return job;
  }
  ["construction", "pm"].forEach(function (k) {
    var old = L[k];
    // Construction: directly after the programme. Project Management: before the records.
    L[k] = function (b, m, opt, c) {
      var html = old(b, m, opt, c), at = k === "construction" ? html.indexOf('<section class="panel" data-section="programme"><header class="panel-head"><h2>Construction sequence') : html.indexOf('<details class="fold pg-records"');
      return at < 0 ? html + panel() : html.slice(0, at) + panel() + html.slice(at);
    };
  });
  if (doc.addEventListener) {
    doc.addEventListener("click", function (e) {
      var t = e.target && e.target.closest && e.target.closest("[data-pv]");
      if (!t) return;
      ui.open = t.dataset.pv === "open"; ui.sure = false; ui.note = ""; ui.mine = false;
      draw();
      var f = doc.getElementById(ui.open ? "pv-who" : "pv-open");
      if (f) f.focus();
    });
    doc.addEventListener("input", function (e) { var t = e.target; if (t && t.id === "pv-who") ui.who = t.value; if (t && t.id === "pv-sure") ui.sure = t.checked; });
    doc.addEventListener("submit", function (e) { if (e.target && e.target.id === "pv-form") { e.preventDefault(); start(); } });
  }
  R.programmeVersions = { panel: panel, draw: draw, start: start, short: short, state: function () { return ui; } };
})(window);
