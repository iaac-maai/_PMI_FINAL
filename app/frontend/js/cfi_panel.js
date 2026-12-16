/* Construction Resource & Duration Intelligence (Predictive Intelligence page).
 * Resource-based SCENARIOS from reference effort. Not observed durations, not CPM or CP-SAT, not validated predictions.
 * Reads one API route; nothing here feeds a schedule, recovery, decision or actual cost. Four cost bases are shown separately and never summed. */
(function (global) {
  "use strict";
  var R = global.PMIRender, doc = global.document, esc = R.esc;
  var TITLE = "CONSTRUCTION RESOURCE & DURATION INTELLIGENCE";
  var DEF = { source: "bcca", fallback: false, footing: "", selection: "median", crew: "", hours: "", efficiency: "", mode: "pooled", labour: {}, crews: "1", equipment: {}, start: "", holidays: "", workdays: "12345", round: "ceil", labour_rate: "", equipment_rate: "", use_reference_rates: false, bedec_prices: false };
  var st = copy(DEF), state = null, seq = 0, timer = null, at = null, filter = "all";
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  var nf = function (v, d) { return Number.isFinite(v) ? (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)).toLocaleString("en-GB", { maximumFractionDigits: d }) : "—"; };
  var eur = function (v) { return Number.isFinite(v) ? nf(v, 0) + " EUR" : "—"; };
  var WHY = { NO_REFERENCE: "No reference record for this element category", AMBIGUOUS_NOT_SELECTED: "Pad or strip variant not selected", AMBIGUOUS_FOOTING_VARIANT_NOT_SELECTED: "Pad or strip variant not selected", FOOTING_VARIANT_NOT_DISTINGUISHABLE_IN_BEDEC_FAMILY: "BEDEC pad/strip variants cannot be told apart", QUANTITY_OUT_OF_DOMAIN: "Quantity not usable", REFERENCE_UNIT_UNRESOLVED: "Reference unit unresolved", CREW_NOT_DECLARED: "No crew declared", CREW_NOT_DECLARED_FOR_TRADES: "Crew not declared for every trade", PREDECESSOR_UNSCHEDULED: "Waits for an unscheduled predecessor", NO_DURATION_SCENARIO: "No duration scenario", PRICES_OFF: "BEDEC prices off", NO_REFERENCE_PRICE: "No reference price", UNAVAILABLE: "Not available" };
  var why = function (c) { return WHY[c] || (c ? String(c).replace(/_/g, " ").toLowerCase() : "not available"); };

  function query() {
    var q = [], add = function (k, v) { if (v !== "" && v !== null && v !== undefined && v !== false) q.push(k + "=" + encodeURIComponent(v)); };
    add("source", st.source); if (st.fallback) add("fallback", "declared"); add("footing", st.footing); if (st.source === "bedec") add("selection", st.selection);
    add("crew", st.crew); add("hours", st.hours); add("efficiency", st.efficiency);
    if (st.mode !== "pooled") { add("mode", st.mode); if (Object.keys(st.labour).length) add("labour", JSON.stringify(st.labour)); }
    add("crews", st.crews === "1" ? "" : st.crews); if (Object.keys(st.equipment).length) add("equipment", JSON.stringify(st.equipment));
    add("start", st.start); add("holidays", st.holidays.replace(/\s+/g, "")); if (st.workdays !== "12345") add("workdays", st.workdays); if (st.round !== "ceil") add("round", st.round);
    add("labour_rate", st.labour_rate); add("equipment_rate", st.equipment_rate); if (st.use_reference_rates) add("use_reference_rates", "1"); if (st.bedec_prices) add("bedec_prices", "1");
    return q.length ? "?" + q.join("&") : "";
  }
  function url() { return "/v1/ifc/projects/" + encodeURIComponent(at.project) + "/comparisons/" + encodeURIComponent(at.id) + "/predictive/construction" + query(); }
  async function fetchNow() {
    if (!at) return; var my = ++seq, out = doc.getElementById("cfi-results"); if (out) out.setAttribute("aria-busy", "true");
    var body = null, status = 0;
    try { var r = await global.fetch(url()); status = r.status; body = await r.json(); } catch (e) { body = null; }
    if (my !== seq) return;
    state = { key: at.key, status: status, body: body }; paint();
  }
  function later() { if (timer) global.clearTimeout(timer); timer = global.setTimeout(fetchNow, 250); }

  function shell() {
    var L = ["Resource effort is not elapsed activity duration.", "Calculated duration is a resource-based scenario, not an observed duration.", "The scenario scheduler is not CPM or CP-SAT and feeds neither them nor any project schedule, recovery strategy, Decision Intelligence or actual cost.", "Reference costs are not actual project expenditure.", "Inferred mappings are not direct source relationships and are not verified construction classifications.", "No real-world predictive accuracy has been established."];
    return '<section class="panel cfi" id="cfi-section" data-vw="resource scenario cost" aria-labelledby="cfi-title"><header class="panel-head"><h2 id="cfi-title">' + esc(TITLE) + '</h2></header>' +
      '<div class="cfi-disclosures" role="note" id="cfi-disclosures"><p class="cfi-dl-head"><b>Scientific status.</b> Reference-based resource scenarios. Not observed durations and not validated predictions.</p><ul>' + L.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + '</ul>' +
      '<p class="cfi-dl-lic"><b>Reference data.</b> BCCA: internal permitted research use only. BEDEC/ITeC: local in-memory processing only, prices off unless enabled. Neither is redistributed, used for training or sent to external AI.</p></div>' +
      '<div id="cfi-body" aria-live="polite"><p>Loading construction reference scenarios…</p></div></section>';
  }
  function chip(label, v, cls, id) { return '<div class="cfi-chip' + (cls ? " " + cls : "") + '"' + (id ? ' data-cfi="' + id + '"' : "") + '><b>' + esc(v) + "</b><span>" + esc(label) + "</span></div>"; }
  function h3(n, t, sub) { return '<h3 class="cfi-h"><i>' + n + "</i>" + esc(t) + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</h3>"; }
  function sel(id, val, opts) { return '<select id="' + id + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(val) === String(o[0]) ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select>"; }
  function field(label, inner, hint) { return '<label class="cfi-f"><span>' + esc(label) + "</span>" + inner + (hint ? "<small>" + esc(hint) + "</small>" : "") + "</label>"; }
  function inp(id, v, attrs) { return '<input id="' + id + '" value="' + esc(v) + '" ' + (attrs || "") + ">"; }
  var DAYS = [["1", "Mon"], ["2", "Tue"], ["3", "Wed"], ["4", "Thu"], ["5", "Fri"], ["6", "Sat"], ["0", "Sun"]];
  function controls(b) {
    var serverPrices = b && b.cost_intelligence && b.cost_intelligence.bedec_prices_server_enabled;
    return '<form id="cfi-controls" class="cfi-controls" onsubmit="return false" aria-label="Scenario Explorer controls">' +
      '<fieldset><legend>Reference choices</legend>' +
      field("Reference source", sel("cfi-source", st.source, [["bcca", "BCCA reference (primary rows)"], ["bedec", "BEDEC/ITeC reference (local, in memory)"], ["declared", "Register declared (hypothetical)"]])) +
      field("Footing variant", sel("cfi-footing", st.footing, [["", "— not selected —"], ["pad", "Pad footing"], ["strip", "Strip footing"]]), "pad or strip cannot be told from the IFC class; never selected silently") +
      field("BEDEC variants", sel("cfi-selection", st.selection, [["low", "Lowest labour effort"], ["median", "Median labour effort"], ["high", "Highest labour effort"]]), "applies when several BEDEC variants match") +
      '<label class="cfi-check"><input type="checkbox" id="cfi-fallback"' + (st.fallback ? " checked" : "") + "> Use the register’s declared HYPOTHETICAL values where no reference exists</label></fieldset>" +
      '<fieldset><legend>Crew and working time</legend>' +
      field("Crew size (workers)", inp("cfi-crew", st.crew, 'type="number" min="1" step="1" inputmode="numeric" placeholder="register declared"'), "empty = the register’s declared hypothetical crew per activity") +
      field("Working hours per day", inp("cfi-hours", st.hours, 'type="number" min="1" max="24" step="0.5" placeholder="8 (default)"')) +
      field("Efficiency factor", inp("cfi-efficiency", st.efficiency, 'type="number" min="0.1" max="1.5" step="0.05" placeholder="1 (default)"')) +
      field("Trade combination", sel("cfi-mode", st.mode, [["pooled", "Pooled crew"], ["per_trade_max", "Trades concurrent (longest governs)"], ["per_trade_sum", "Trades in sequence"]])) +
      '<div id="cfi-trades" class="cfi-sub"></div>' +
      field("Concurrent crews on site", inp("cfi-crews", st.crews, 'type="number" min="1" max="50" step="1"'), "limits how many activities run at once") + "</fieldset>" +
      '<details class="cfi-adv" id="cfi-adv"><summary>Advanced assumptions <small>equipment, working calendar, rounding, cost rates</small></summary>' +
      '<fieldset><legend>Equipment availability</legend><div id="cfi-equip" class="cfi-sub"><small>Equipment items appear after the first calculation. Each is checked separately from labour and is not evaluated until its units are declared.</small></div></fieldset>' +
      '<fieldset><legend>Working calendar</legend>' + field("Start date", inp("cfi-start", st.start, 'type="date"')) + field("Holidays (YYYY-MM-DD, comma separated)", inp("cfi-holidays", st.holidays, 'placeholder="2026-12-25,2027-01-01"')) +
      '<div class="cfi-days" role="group" aria-label="Working days">' + DAYS.map(function (d) { return '<label><input type="checkbox" class="cfi-day" value="' + d[0] + '"' + (st.workdays.indexOf(d[0]) >= 0 ? " checked" : "") + "> " + d[1] + "</label>"; }).join("") + "</div>" +
      field("Duration rounding in the sequence", sel("cfi-round", st.round, [["ceil", "Each activity rounded up to whole working days"], ["none", "Fractional working days"]])) + "</fieldset>" +
      '<fieldset><legend>Cost assumptions</legend>' + field("Labour rate (EUR/h, declared)", inp("cfi-labour-rate", st.labour_rate, 'type="number" min="0" step="0.5" placeholder="not declared"')) + field("Equipment rate (EUR/h, declared)", inp("cfi-equip-rate", st.equipment_rate, 'type="number" min="0" step="0.5" placeholder="not declared"')) +
      '<label class="cfi-check"><input type="checkbox" id="cfi-refrates"' + (st.use_reference_rates ? " checked" : "") + "> Use BCCA reference labour rates (labelled reference)</label>" +
      '<label class="cfi-check"><input type="checkbox" id="cfi-bedec-prices"' + (st.bedec_prices ? " checked" : "") + (serverPrices ? "" : " disabled") + "> Enable BEDEC reference prices (isolated, local only)" + (serverPrices ? "" : " — not enabled on this server") + "</label></fieldset>" +
      '</details>' +
      '<div class="cfi-actions"><button type="button" id="cfi-reset">Reset assumptions</button></div></form>';
  }
  function trades(b) {
    var host = doc.getElementById("cfi-trades"); if (!host || !b) return;
    if (st.mode === "pooled") { host.innerHTML = ""; return; }
    host.innerHTML = "<small>Workers per trade (required in this mode):</small>" + (b.trades || []).map(function (t) { return field(t, inp("cfi-trade-" + encodeURIComponent(t).replace(/%/g, "_"), st.labour[t] || "", 'type="number" min="1" step="1" data-trade="' + esc(t) + '"')); }).join("");
  }
  function equip(b) {
    var host = doc.getElementById("cfi-equip"); if (!host || !b || !(b.equipment_items || []).length) return;
    var key = b.equipment_items.join("|"); if (host.getAttribute("data-key") === key) return;
    host.setAttribute("data-key", key);
    host.innerHTML = b.equipment_items.map(function (t) { return field("Units of " + t, inp("cfi-eq-" + encodeURIComponent(t).replace(/%/g, "_"), st.equipment[t] || "", 'type="number" min="1" step="1" data-equip="' + esc(t) + '" placeholder="not declared"'), nf(b.resource_intelligence.machinery_hours_by_item[t], 1) + " h total reference effort"); }).join("");
  }
  function badge(t, cls) { return '<span class="cfi-badge ' + (cls || "") + '">' + esc(t) + "</span>"; }
  function needSelection(b) { var a = b.activity_intelligence; return a.footing_activities_pad_or_strip && ((st.source === "bedec") || (st.source === "bcca" && !st.footing)) ? a.footing_activities_pad_or_strip : 0; }
  function activityA(b) {
    var a = b.activity_intelligence, needSel = needSelection(b);
    var cls = Object.keys(a.classifications).sort().map(function (k) { return "<tr><td>" + esc(k.split(" -> ")[0]) + "</td><td>" + esc(k.split(" -> ")[1]) + "</td><td>" + a.classifications[k] + "</td></tr>"; }).join("");
    var flags = (a.unmatched ? '<span class="cfi-flag">' + a.unmatched + " unmatched activit" + (a.unmatched === 1 ? "y" : "ies") + "</span>" : "") + (needSel ? '<span class="cfi-flag">' + needSel + " footing activit" + (needSel === 1 ? "y needs" : "ies need") + " a pad or strip choice (Scenario Explorer)</span>" : "") + (a.fallback_to_declared ? '<span class="cfi-flag soft">' + a.fallback_to_declared + " using the declared hypothetical fallback</span>" : "");
    return h3("A", "Activity Intelligence", esc(a.total_activities) + " concrete activities, linked to reference records by proposed rules") + '<div class="cfi-chips cfi-strip">' + chip("Total activities", a.total_activities, "", "total") + chip("Mapped by rule (inferred)", a.mapped_by_rule, "", "mapped") + chip("Unmatched", a.unmatched, a.unmatched ? "warn" : "", "unmatched") + chip("Direct mappings", a.direct_mappings, "", "direct") + chip("Pad/strip selection needed", needSel, needSel ? "warn" : "", "ambiguous") + chip("Effort available", a.effort_available, "", "effort") + chip("Using declared fallback", a.fallback_to_declared, a.fallback_to_declared ? "warn" : "", "fallback") + "</div>" +
      (flags ? '<div class="cfi-attn" id="cfi-attn"><span>Needs attention</span>' + flags + "</div>" : "") +
      (a.unmatched ? '<details class="cfi-more" id="cfi-unmatched"><summary>Unmatched activity identifiers (' + a.unmatched + ")</summary><p>" + a.unmatched_activity_ids.map(esc).join(", ") + ". No BCCA activity key and no selected BEDEC concrete-placement item covers stairs. They stay visible and are never dropped.</p></details>" : "") +
      '<details class="cfi-more"><summary>Mapping provenance and status</summary><p class="note" id="cfi-provenance">' + esc(a.mapping_provenance) + ". Every mapping here is PROPOSED and unverified; none is a direct source relationship (direct mappings: " + a.direct_mappings + ").</p></details>" +
      '<div class="table-wrap"><table class="status" id="cfi-classes"><thead><tr><th>Element category</th><th>Mapping rule</th><th>Activities</th></tr></thead><tbody>' + cls + "</tbody></table></div>" +
      '<details class="fold" id="cfi-rules"><summary>Documented mapping rules (proposed, pending engineering approval)</summary><div class="table-wrap"><table class="status"><thead><tr><th>Rule</th><th>Element categories / IFC classes</th><th>BCCA activity keys</th><th>BEDEC family</th><th>Basis</th></tr></thead><tbody>' +
      a.mapping_rules.map(function (r) { return "<tr><td>" + esc(r.id) + "</td><td>" + esc(r.element_categories.join(", ") + " / " + r.ifc_classes.join(", ")) + "</td><td>" + esc(r.bcca_activity_keys.join(", ") || "none") + "</td><td>" + esc(r.bedec_family) + "</td><td>" + esc(r.basis) + "</td></tr>"; }).join("") + '</tbody></table></div><p class="note">Not mapped by any rule: ' + a.unavailable_activity_types.map(function (u) { return esc(u.type + " (" + u.reason + ")"); }).join("; ") + ".</p></details>";
  }
  function resourceB(b) {
    var r = b.resource_intelligence, C = global.PMICharts, tr = Object.keys(r.labour_hours_by_trade).sort(), eq = Object.keys(r.machinery_hours_by_item).sort();
    var chart = function (obj, keys, unit, axis, color, id) { return keys.length ? C.hbars(keys.map(function (k) { return { l: k, v: obj[k], c: color }; }).sort(function (x, y) { return y.v - x.v; }), { unit: unit, d: 1, axis: axis, aria: axis, labelW: 150, rowH: 30, W: 560, id: id }) : '<p class="note">Not available.</p>'; };
    return h3("B", "Resource Intelligence", "catalogue reference effort in hours, not elapsed time") + '<div class="cfi-chips cfi-strip">' + chip("Labour hours (reference effort)", nf(r.labour_hours_total, 1) + " h", "", "labour-h") + chip("Machinery hours (reference effort)", nf(r.machinery_hours_total, 1) + " h", "", "machinery-h") + chip("Activities with effort", r.activities_with_effort, "", "with-effort") + chip("Material requirement lines", r.material_requirement_lines_total, "", "material-lines") + "</div>" +
      '<p class="note">Effort is catalogue reference effort in hours, not elapsed time and not observed productivity. ' + esc(r.materials_note) + ". " + esc(r.declared_crew_note) + ".</p>" +
      '<div class="cfi-two"><div><h4>Labour effort by trade <small>hours, reference effort</small></h4>' + chart(r.labour_hours_by_trade, tr, "labour hours", "Labour hours (reference effort)", global.PMICharts.COBALT, "cfi-chart-labour") + "</div><div><h4>Machinery effort by item <small>hours, reference effort</small></h4>" + chart(r.machinery_hours_by_item, eq, "machinery hours", "Machinery hours (reference effort)", "#14204a", "cfi-chart-machinery") + "</div></div>" +
      '<details class="fold"><summary>Values as tables</summary><div class="cfi-two"><div class="table-wrap"><table class="status"><thead><tr><th>Trade</th><th>Labour hours</th></tr></thead><tbody>' + (tr.length ? tr.map(function (t) { return "<tr><td>" + esc(t) + "</td><td>" + nf(r.labour_hours_by_trade[t], 1) + "</td></tr>"; }).join("") : '<tr><td colspan="2">Not available</td></tr>') + '</tbody></table></div><div class="table-wrap"><table class="status"><thead><tr><th>Machinery / equipment item</th><th>Hours</th></tr></thead><tbody>' + (eq.length ? eq.map(function (t) { return "<tr><td>" + esc(t) + "</td><td>" + nf(r.machinery_hours_by_item[t], 1) + "</td></tr>"; }).join("") : '<tr><td colspan="2">Not available</td></tr>') + "</tbody></table></div></div></details>";
  }
  function unresolved(b) {
    var a = b.activity_intelligence, u = [], ns = needSelection(b);
    if (ns) u.push("Footing variant: " + ns + " footing activit" + (ns === 1 ? "y has" : "ies have") + " no pad or strip choice yet.");
    if (a.unmatched && !st.fallback) u.push(a.unmatched + " unmatched activit" + (a.unmatched === 1 ? "y has" : "ies have") + " no reference. Tick the declared hypothetical fallback to include " + (a.unmatched === 1 ? "it" : "them") + ", or leave " + (a.unmatched === 1 ? "it" : "them") + " out.");
    var tc = b.activities.filter(function (r) { return r.duration && r.duration.reason_code === "CREW_NOT_DECLARED_FOR_TRADES"; }).length; if (tc) u.push("Trade crews: " + tc + " activities need a worker count for every trade in this combination mode.");
    var ne = (b.equipment_items || []).filter(function (t) { return !st.equipment[t]; }); if (ne.length) u.push("Equipment units not declared for " + ne.join(", ") + ": the equipment constraint is not evaluated.");
    return u;
  }
  function scenarioC(b) {
    var s = b.scenario.schedule, C = global.PMICharts, u = unresolved(b), msg = "";
    if (s && s.unscheduled) msg = '<p class="cfi-blocked" role="status" id="cfi-blocked"><b>' + s.unscheduled + " of " + b.activity_intelligence.total_activities + " activities are not in the sequence.</b> An activity with no duration scenario (for example unselected pad/strip footings or the unmatched stairs) leaves its successors unscheduled instead of guessing. Resolve the selection, or explicitly choose the declared hypothetical fallback.</p>";
    var bc = {}; b.activities.forEach(function (r) { var d = r.duration; var k = d && d.status === "OK" ? "Bound by " + d.binding_constraint : "No duration scenario"; bc[k] = (bc[k] || 0) + 1; });
    var items = Object.keys(bc).sort().map(function (k) { return { l: k, v: bc[k], c: /^No/.test(k) ? "#9aa5b1" : C.COBALT }; });
    return h3("C", "Scenario results", "recalculated when a control changes") + '<div class="cfi-chips cfi-strip">' + chip("Scenario project duration", s && Number.isFinite(s.project_working_days) ? nf(s.project_working_days, 1) + " working days" : "not available", s && Number.isFinite(s.project_working_days) ? "" : "txt", "project-wd") + chip("Scenario finish date", s && s.project_finish_date || "set a start date", s && s.project_finish_date ? "" : "txt", "finish-date") + chip("Concurrent crews", s ? s.parallel_crews : "—", "") + chip("Not in sequence", s ? s.unscheduled : "—", s && s.unscheduled ? "warn" : "", "unscheduled") + "</div>" + msg +
      '<div class="cfi-unres" id="cfi-unresolved"><h4>' + (u.length ? "Unresolved inputs (" + u.length + ")" : "All required inputs are resolved") + "</h4>" + (u.length ? "<ul>" + u.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>" : "") + "</div>" +
      '<p class="note" id="cfi-sched-note">' + esc(s ? s.note + " Rounding: " + s.rounding + "." : "") + " Labour effort divided by the declared crew gives a working-day scenario; equipment is checked separately and the binding constraint is shown per activity.</p>" +
      "<h4>Activities by binding constraint <small>count</small></h4>" + C.hbars(items, { unit: "activities", d: 0, axis: "Number of activities", aria: "Activities by binding constraint", labelW: 170, rowH: 30, W: 560, id: "cfi-chart-binding" });
  }
  function costD(b) {
    var c = b.cost_intelligence, t = c.totals_by_basis, C = global.PMICharts;
    var defs = [["cost-bcca", "BCCA reference price", t.bcca_reference_price, c.bcca_label + ". " + c.bcca_attribution, C.COBALT], ["cost-bedec", "BEDEC reference cost", t.bedec_reference_cost, c.bedec_prices === "OFF" ? "Prices are off; nothing is read." : "Isolated; local research only; not a quotation.", "#14204a"], ["cost-register", "Register hypothetical cost", t.register_hypothetical, "Researcher-declared hypothetical rate; not BEDEC or BCCA.", "#9aa5b1"], ["cost-resource", "Resource-based (declared rates)", t.resource_based_declared_rates, "Labour hours x declared rate; materials excluded.", "#6f8cff"]];
    var rows = defs.map(function (d) { var o = d[2], pct = o.activities ? Math.round(o.activities_covered / o.activities * 100) : 0; return '<div class="cfi-cost" data-cfi="' + d[0] + '" style="--basis:' + d[4] + '"><h4>' + esc(d[1]) + "</h4><b>" + (Number.isFinite(o.total_eur) ? eur(o.total_eur) : "Not available") + '</b><div class="cfi-cov" role="img" aria-label="Coverage ' + pct + ' percent"><i style="width:' + pct + '%"></i></div><span>' + o.activities_covered + " of " + o.activities + " activities covered</span><small>" + esc(d[3]) + "</small></div>"; }).join("");
    var avail = defs.filter(function (d) { return Number.isFinite(d[2].total_eur); }).map(function (d) { return { l: d[1], v: d[2].total_eur, c: d[4] }; });
    var chart = avail.length ? C.hbars(avail, { unit: "EUR", d: 0, axis: "Total of the activities each basis covers (EUR)", aria: "Cost totals by basis, side by side, never summed", labelW: 230, rowH: 36, id: "cfi-chart-cost" }) : '<p class="note">No cost basis is available with the current inputs.</p>';
    var na = defs.filter(function (d) { return !Number.isFinite(d[2].total_eur); }).map(function (d) { return d[1]; });
    return h3("D", "Cost Intelligence", "four separate bases, never summed") + '<p class="note" id="cfi-cost-note">' + esc(c.note) + " BEDEC prices: " + esc(c.bedec_prices) + '.</p><div class="cfi-costs">' + rows + "</div>" +
      '<h4>Side by side <small>not like-for-like: each basis covers a different set of activities</small></h4>' + chart + (na.length ? '<p class="note">Not available with the current inputs: ' + esc(na.join("; ")) + ".</p>" : "");
  }
  function rowHtml(r) {
    var m = r.mapping_detail, ref = r.reference, res = r.resources, d = r.duration, sq = r.sequence, amb = m.ambiguity;
    var refTxt = ref && ref.code ? esc(ref.source + " " + ref.code) + (ref.fallback ? " " + badge("declared fallback", "warn") : "") + (ref.range ? "<br><small>range " + nf(ref.range.low_h_per_unit, 2) + "–" + nf(ref.range.high_h_per_unit, 2) + " h/unit</small>" : "") : esc(why(ref && ref.reason_code));
    var ok = res && res.labour_hours !== undefined, dur = d && d.status === "OK" ? nf(d.working_days, 2) + " wd (" + esc(d.binding_constraint) + ")" : esc(why(d ? d.reason_code : (res && res.reason_code)));
    var seqTxt = sq && sq.finish_wd !== undefined ? nf(sq.start_wd, 1) + " → " + nf(sq.finish_wd, 1) + (sq.finish_date ? "<br><small>" + esc(sq.finish_date) + "</small>" : "") : esc(why(sq && sq.reason_code));
    return '<tr data-id="' + esc(r.activity_id) + '"><td>' + esc(r.activity_id) + "<br><small>" + esc((r.floor || "") + " · " + (r.element_category || "") + " · " + (r.ifc_class || "") + " · " + (r.material_grade || "")) + "</small></td><td>" +
      badge(m.class === "unmatched" ? "unmatched" : "inferred by " + m.rule_id, m.class === "unmatched" ? "warn" : "") + (amb ? "<br>" + badge(amb.type.replace(/_/g, " ").toLowerCase(), amb.selection_required ? "warn" : "info") : "") + "</td><td>" + refTxt + "</td><td>" + nf(r.quantity.concrete_volume_m3, 2) + " m³</td><td>" + (ok ? nf(res.labour_hours, 1) : "—") + "</td><td>" + (ok ? nf(res.machinery_hours, 1) : "—") + "</td><td>" + dur + "</td><td>" + seqTxt + "</td><td>" + badge("reference scenario only", "info") + "<br><small>" + esc(r.eligibility.permission_status.replace(/_/g, " ").toLowerCase()) + "</small></td></tr>";
  }
  function costRow(r) {
    var c = r.cost_comparison, cell = function (o) { return o && o.status === "OK" ? eur(o.amount_eur) + (o.price_date ? "<br><small>" + esc(o.price_date) + "</small>" : "") : "<small>" + esc(why(o && (o.reason_code || (o.status === "PRICES_OFF" ? "PRICES_OFF" : o.status)))) + "</small>"; };
    return "<tr><td>" + esc(r.activity_id) + "</td><td>" + cell(c.bcca_reference_price) + "</td><td>" + cell(c.bedec_reference_cost) + "</td><td>" + cell(c.register_hypothetical) + "</td><td>" + cell(c.resource_based_declared_rates) + "</td></tr>";
  }
  function filtered(b) { return b.activities.filter(function (r) { var m = r.mapping_detail, ok = r.resources && r.resources.labour_hours !== undefined; return filter === "all" || (filter === "unmatched" && m.class === "unmatched") || (filter === "ambiguous" && m.ambiguity && m.ambiguity.selection_required) || (filter === "fallback" && r.fallback_used) || (filter === "unavailable" && !ok); }); }
  function actTable(b) {
    var rows = filtered(b);
    return '<details class="fold" id="cfi-act-details"' + (filter !== "all" ? " open" : "") + '><summary>Activity-level results (' + b.activities.length + " activities)</summary>" + '<label class="cfi-f cfi-filter"><span>Show</span>' + sel("cfi-filter", filter, [["all", "All " + b.activities.length + " activities"], ["unmatched", "Unmatched"], ["ambiguous", "Selection required"], ["fallback", "Declared fallback in use"], ["unavailable", "No effort available"]]) + "</label>" +
      '<div class="table-wrap cfi-scroll"><table class="status" id="cfi-activities"><thead><tr><th>Activity</th><th>Mapping (proposed)</th><th>Reference</th><th>Concrete</th><th>Labour h</th><th>Machinery h</th><th>Duration scenario</th><th>Sequence (working days)</th><th>Eligibility</th></tr></thead><tbody>' + rows.map(rowHtml).join("") + "</tbody></table></div></details>";
  }
  function costTable(b) {
    var rows = filtered(b);
    return '<details class="fold"><summary>Cost comparison by activity (four separate bases, never summed)</summary><div class="table-wrap cfi-scroll"><table class="status" id="cfi-cost-table"><thead><tr><th>Activity</th><th>BCCA reference price</th><th>BEDEC reference cost</th><th>Register hypothetical</th><th>Resource-based (declared)</th></tr></thead><tbody>' + rows.map(costRow).join("") + "</tbody></table></div></details>";
  }
  function provenance(b) {
    var p = b.reference_provenance, s = b.safeguards.permissions;
    return '<details class="fold" id="cfi-permissions"><summary>Provenance and permission controls</summary><div class="table-wrap"><table class="status"><thead><tr><th>Operation</th><th>BCCA 2023</th><th>BEDEC / ITeC 2026-05</th></tr></thead><tbody>' + Object.keys(s.BCCA2023).map(function (k) { return "<tr><td>" + esc(k.replace(/_/g, " ")) + "</td><td>" + esc(s.BCCA2023[k].replace(/_/g, " ").toLowerCase()) + "</td><td>" + esc(s.BEDEC2026_05[k].replace(/_/g, " ").toLowerCase()) + "</td></tr>"; }).join("") + "</tbody></table></div>" +
      '<p class="note">BCCA: internal permitted research use only (non-commercial IAAC research, local cost calculation, internal PMI integration, scenario comparison). BEDEC/ITeC: in-memory local processing only, prices off unless enabled, no catalogue text, no retention, no sharing, no database ingestion. No training and no external AI for either source. Duration V1 compatibility: ' + esc(b.compatibility.duration_v1) + ". Reference files: BCCA mapping SHA-256 " + esc((p.bcca.file_sha256 || "n/a").slice(0, 16)) + "…, " + p.bcca.rows + " rows; BEDEC library item table SHA-256 " + esc((p.bedec.item_sha256 || "n/a").slice(0, 16)) + "…, " + p.bedec.items + " items.</p></details>";
  }
  function flags(b) {
    var ns = needSelection(b), f = doc.getElementById("cfi-footing"), fb = doc.getElementById("cfi-fallback");
    [[f, ns > 0], [fb, b.activity_intelligence.unmatched > 0 && !st.fallback]].forEach(function (x) { var l = x[0] && x[0].closest("label"); if (l) l.classList.toggle("cfi-needs", !!x[1]); });
    var u = doc.querySelector("#cfi-controls"); if (u) u.querySelectorAll("[data-trade]").forEach(function (t) { t.closest("label").classList.toggle("cfi-needs", !t.value); });
  }
  function paint() {
    var body = doc.getElementById("cfi-body"); if (!body) return;
    if (!state || !state.body || state.status !== 200) {
      var c = state && state.body && state.body.reason_code;
      body.innerHTML = '<p class="cfi-blocked" role="status" id="cfi-error">' + (c ? "Not available: " + esc(why(c)) + " (" + esc(c) + (state.body.field ? ", field " + esc(state.body.field) : "") + ")." : "Not available.") + "</p>" + controls(null);
      return;
    }
    var b = state.body;
    if (!doc.getElementById("cfi-results")) body.innerHTML = '<div id="cfi-results"><div id="cfi-a" data-vw="resource"></div><div id="cfi-b" data-vw="resource"></div><div id="cfi-acts" data-vw="resource"></div>' +
      '<div id="cfi-workspace" class="cfi-workspace" data-vw="scenario"><div id="cfi-controls-host" class="cfi-left"><h3 class="cfi-h"><i>C</i>Scenario Explorer<small>configuration</small></h3>' + controls(b) + '</div><div id="cfi-scenario" class="cfi-right"></div></div>' +
      '<div id="cfi-cost" data-vw="cost"></div><div id="cfi-costtable" data-vw="cost"></div><div id="cfi-prov" data-vw="resource scenario cost"></div></div>';
    var out = doc.getElementById("cfi-results");
    doc.getElementById("cfi-a").innerHTML = activityA(b); doc.getElementById("cfi-b").innerHTML = resourceB(b); doc.getElementById("cfi-acts").innerHTML = actTable(b);
    doc.getElementById("cfi-scenario").innerHTML = scenarioC(b); doc.getElementById("cfi-cost").innerHTML = costD(b); doc.getElementById("cfi-costtable").innerHTML = costTable(b); doc.getElementById("cfi-prov").innerHTML = provenance(b);
    out.removeAttribute("aria-busy"); trades(b); equip(b); flags(b);
  }
  function mount(a) {
    var key = a && a.key; if (!key) return; at = a;
    if (state && state.key === key) { if (doc.getElementById("cfi-body") && !doc.getElementById("cfi-controls")) paint(); return; }
    st = copy(DEF); state = null; fetchNow();
  }
  function read(e) {
    var t = e.target, id = t.id || "";
    if (id === "cfi-source") st.source = t.value; else if (id === "cfi-footing") st.footing = t.value; else if (id === "cfi-selection") st.selection = t.value; else if (id === "cfi-fallback") st.fallback = t.checked;
    else if (id === "cfi-crew") st.crew = t.value; else if (id === "cfi-hours") st.hours = t.value; else if (id === "cfi-efficiency") st.efficiency = t.value; else if (id === "cfi-mode") { st.mode = t.value; trades(state && state.body); }
    else if (id === "cfi-crews") st.crews = t.value || "1"; else if (id === "cfi-start") st.start = t.value; else if (id === "cfi-holidays") st.holidays = t.value; else if (id === "cfi-round") st.round = t.value;
    else if (id === "cfi-labour-rate") st.labour_rate = t.value; else if (id === "cfi-equip-rate") st.equipment_rate = t.value; else if (id === "cfi-refrates") st.use_reference_rates = t.checked; else if (id === "cfi-bedec-prices") st.bedec_prices = t.checked;
    else if (t.classList && t.classList.contains("cfi-day")) st.workdays = Array.prototype.map.call(doc.querySelectorAll(".cfi-day:checked"), function (x) { return x.value; }).sort().join("");
    else if (t.getAttribute && t.getAttribute("data-trade")) { var tr = t.getAttribute("data-trade"); if (t.value) st.labour[tr] = Number(t.value); else delete st.labour[tr]; }
    else if (t.getAttribute && t.getAttribute("data-equip")) { var eq = t.getAttribute("data-equip"); if (t.value) st.equipment[eq] = Number(t.value); else delete st.equipment[eq]; }
    else return;
    later();
  }
  doc.addEventListener("input", function (e) { if (e.target && e.target.closest && e.target.closest("#cfi-controls")) read(e); });
  doc.addEventListener("change", function (e) {
    if (!e.target) return;
    if (e.target.id === "cfi-filter") { filter = e.target.value; if (state && state.body) { var o = doc.getElementById("cfi-results"); if (o) { paint(); var f = doc.getElementById("cfi-filter"); if (f) f.focus(); } } return; }
    if (e.target.closest && e.target.closest("#cfi-controls")) read(e);
  });
  doc.addEventListener("click", function (e) {
    if (e.target && e.target.id === "cfi-reset") { st = copy(DEF); var r = doc.getElementById("cfi-results"); if (r) r.remove(); filter = "all"; fetchNow(); }
  });
  global.PMICfi = { shell: shell, mount: mount, query: query, state: function () { return { st: st, state: state }; } };
})(window);
