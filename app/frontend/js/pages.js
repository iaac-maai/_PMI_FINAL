/* Page layouts for a server project: Overview, Construction, Decision and Project Management, in the style of Predictive Intelligence.
 * Each page shows its result first. Method, evidence and technical records stay complete in one closed section at the end of the page.
 * All figures come from insight.js (GET .../operations, the stored comparison and quantities). Here they are only arranged, subtracted and named.
 * The recommended strategy is the first one of the stored comparison "balanced cost and time". Equal strategies are named as equal. A person decides. */
(function (global) {
  "use strict";
  var A = global.PMIAdapters, R = global.PMIRender, I = R.insight, O = global.PMIOperations, doc = global.document, esc = R.esc, w = I.words, L = I.layouts;
  var old = { overview: R.overview, construction: R.construction, decision: R.decision, pm: R.pm }, openRecords = {};
  var SCOPE = "The programme covers the structural works that the IFC files describe: footings, columns, walls, beams, slabs and stairs. Other building trades need their own quantities and rates before they can be scheduled.";

  /* ---------- shared parts ---------- */
  function panel(section, title, html, id) { return '<section class="panel" data-section="' + section + '"' + (id ? ' id="' + id + '"' : "") + '><header class="panel-head"><h2>' + esc(title) + "</h2></header>" + html + "</section>"; }
  function next(key, text) { return '<p class="pg-next"><a class="btn primary" href="#' + key + '">' + esc(text) + " →</a></p>"; }
  // The records of a page stay open when the page is drawn again.
  function records(kind, html) { return '<details class="fold pg-records" data-pg-records="' + kind + '"' + (openRecords[kind] ? " open" : "") + "><summary>Method, evidence and technical records</summary>" + html + "</details>"; }
  function opsView(key, title, section) { return panel(section, title, '<div data-ops-view="' + key + '">' + (key === "sequence" ? (global.PMISequence ? global.PMISequence.view() : "") : O.views[key]()) + "</div>"); }
  function method() {
    return panel("summary", "How the figures are made", "<p>" + SCOPE + "</p><p>Quantities are read from the IFC files. Declared production rates turn them into working time and cost. Two scheduling engines, CPM and CP-SAT, then compute the programmes. No trained model is used.</p>" +
      "<p>The rates and crew sizes are declared project assumptions. They are hypothetical, not BEDEC prices, and nobody has approved them. The dates and costs are therefore a planning basis, not an approved programme or an offer.</p>");
  }
  // Declared deadlines and budgets. Without a declaration there is nothing to check, and nothing is shown as checked.
  function limits(b) { return b.programmes[1].checks.filter(function (c) { return c.status === "EXCEEDED" || c.status === "WITHIN"; }); }
  function declared(b) { return limits(b).length ? opsView("constraints", "Deadlines and budgets", "impacts") : panel("impacts", "Deadlines and budgets", '<p class="note">No deadline or budget is declared for this project, so none is checked. <a href="#pm">Declare them in Project Management</a>.</p>'); }
  function small(v) { return esc(v).replace(/ (days?|h|min)\b/g, "<small> $1</small>"); }
  function volume(v) { return Number(v).toLocaleString("en-GB", { maximumFractionDigits: 1 }); }

  /* ---------- recommendation ---------- */
  var GOAL = { economic: "Lowest cost", time: "Fastest", balanced: "Best balance" };
  function recommend(b, m) {
    var list = b.mitigation ? b.mitigation.objectives : [], goals = {}, get = function (k) { return list.filter(function (o) { return o.objective === k && o.status === "ASSESSED" && o.programme_keys.length; })[0]; };
    list.forEach(function (o) { if (o.status === "ASSESSED") o.programme_keys.forEach(function (k) { (goals[k] = goals[k] || []).push(o.objective); }); });
    var by = get("balanced") || get("time") || get("economic"), tied = by ? m.options.filter(function (o) { return by.programme_keys.indexOf(o.key) >= 0; }) : [];
    return { option: tied[0] || null, tied: tied, basis: by ? by.objective : null, goals: goals };
  }
  function improves(o) { return !!o && (o.recovered > 0 || o.cost_difference < 0); }
  function money(v) { return v === null || v === undefined ? "Not available" : v === 0 ? "No change" : w.signed(v); }
  function costPart(o) { return o.cost_difference === null ? "." : o.cost_difference < 0 ? " and costs " + R.money(-o.cost_difference) + " less." : o.cost_difference > 0 ? " and costs " + R.money(o.cost_difference) + " more." : " at the same cost."; }
  function titles(m, ids) { return ids.map(function (i) { var a = m.activities.filter(function (x) { return x.id === i; })[0]; return a ? a.title : i; }); }
  var UNIT = { CONCRETE_PLACER: "placer", CONCRETE_PUMP: "pump", CONCRETE_FINISHER: "finisher" };
  // Booked hours of a strategy against the revised programme, from the stored cost record.
  function hours(b, key) {
    var k = b.mitigation.costing, p = k && k.programmes, a = p && p.revised && p.revised.booked_hours, z = p && p[key] && p[key].booked_hours;
    if (!a || !z) return "Not available";
    return Object.keys(z).map(function (r) { var d = Math.round(((z[r] || 0) - (a[r] || 0)) * 100) / 100; return d ? (d > 0 ? "+" : "−") + Math.abs(d) + " " + (UNIT[r] || r.toLowerCase().replace(/_/g, " ")) + " hours" : ""; }).filter(Boolean).join(", ") || "Booked hours do not change";
  }
  function constraints(b, m, o) {
    var out = ["The larger crew must be available. Its mobilization cost is not included."], gaps = m.attention.filter(function (a) { return a.open.length; }).length;
    if (gaps) out.push(w.plural(gaps, "activity still needs", "activities still need") + " information" + (o.coordinate.length ? ". With this strategy, " + o.coordinate.length + " of them " + (o.coordinate.length === 1 ? "needs" : "need") + " it earlier" : "") + ".");
    if (b.requirements.without_responsible) out.push(w.plural(b.requirements.without_responsible, "information topic has", "information topics have") + " no responsible person.");
    o.checks.filter(function (c) { return c.status === "EXCEEDED"; }).forEach(function (c) { out.push(c.label + " is still exceeded."); });
    return out;
  }

  /* ---------- Decision Intelligence ---------- */
  function select(o) { return o.selected ? '<strong class="pi-done">Selected for review</strong>' : '<button type="button" class="btn primary" data-pi="choose" data-id="' + esc(o.id) + '">Select ' + esc(o.id) + "</button>"; }
  function inProgramme(o) { return '<button type="button" class="btn" data-pi="option" data-jump="1" data-key="' + esc(o.key) + '">Show in the programme</button>'; }
  function decisionTop(b, m, r) {
    var o = r.option, d = b.decision, touched = {};
    var lead = improves(o) ? o.id + " is recommended. " + (o.recovered > 0 ? "It finishes the structural works " + I.span(o.recovered) + " earlier than the revised programme" : "It does not finish the structural works earlier") + costPart(o) : "No strategy improves the revised programme. " + o.id + " comes first in the comparison, but it recovers no time and saves no cost.";
    o.changed.concat(o.coordinate).forEach(function (i) { touched[i] = true; });
    return '<section class="panel pi-overview" data-section="summary"><p class="pi-lead">' + esc(lead) + '</p><div class="pi-tiles">' +
      I.tile(improves(o) ? "good" : "info", improves(o) ? "Recommended strategy" : "First in the comparison", esc(o.id), esc(o.crew + ".")) +
      I.tile(o.recovered > 0 ? "good" : "info", "Time recovered", o.recovered > 0 ? small(I.span(o.recovered)) : "None", esc("Against the revised programme, calendar time. New finish " + w.day(o.completion) + ".")) +
      I.tile(o.cost_difference < 0 ? "good" : o.cost_difference > 0 ? "bad" : "info", "Cost difference", esc(o.cost_difference === null ? "Not available" : o.cost_difference === 0 ? "No change" : w.whole(o.cost_difference)), "Against the revised programme, booked crew time.") +
      I.tile("info", "Activities affected", Object.keys(touched).length + "<small> of " + m.rev.activities.length + "</small>", esc(o.changed.length + " with a different crew, " + o.coordinate.length + " that " + (o.coordinate.length === 1 ? "needs" : "need") + " information earlier.")) + "</div>" +
      (d && d.selected ? '<p class="pi-effect"><strong>' + esc(d.selected) + "</strong> is selected for review by " + esc(d.selected_by) + ", " + esc(w.day(d.recorded_utc)) + ". Reason: " + esc(d.basis) + "</p>" : "") + "</section>";
  }
  function recommended(b, m, r) {
    var o = r.option, others = r.tied.slice(1), goals = r.goals[o.key] || [], why = [], fact = function (k, v) { return "<div><dt>" + k + "</dt><dd>" + esc(v) + "</dd></div>"; }, items = function (l) { return '<ul class="pi-topics">' + l.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>"; };
    if (o.recovered > 0 && m.delay_minutes > 0) why.push(o.recovered >= m.delay_minutes ? "It recovers the whole delay of the revision (" + I.span(m.delay_minutes) + ")." : "It recovers " + I.span(o.recovered) + " of the " + I.span(m.delay_minutes) + " that the revision adds.");
    if (goals.indexOf("time") >= 0) why.push("No other strategy finishes earlier.");
    if (goals.indexOf("economic") >= 0) why.push("No other strategy costs less.");
    if (goals.indexOf("balanced") >= 0) why.push("It comes first when time and cost count equally.");
    return '<section class="panel dc-best" data-section="strategies" id="dc-best"><p class="dc-flag">' + (improves(o) ? "Recommended strategy" : "First in the comparison") + "</p><h2>" + esc(o.id + ": " + o.crew) + "</h2>" +
      (others.length ? '<p class="pi-tie">' + esc(others.map(function (x) { return x.id; }).join(" and ") + (others.length > 1 ? " are" : " is") + " equally good in this comparison.") + "</p>" : "") +
      '<div class="dc-best-grid"><div><h3>Why</h3>' + items(why) + "<h3>Remaining constraints</h3>" + items(constraints(b, m, o)) + "</div>" +
      '<dl class="pi-facts">' + fact("Time recovered", o.recovered > 0 ? I.span(o.recovered) : "None") + fact("New finish", w.day(o.completion)) + fact("Cost against revised", money(o.cost_difference)) + fact("Resources", hours(b, o.key)) + fact("Activities with a different crew", titles(m, o.changed).join(", ") || "None") + "</dl></div>" +
      '<div class="actions">' + select(o) + inProgramme(o) + "</div>" + I.chooser(m) +
      R.disclosure("How the recommendation is made", "<p>" + esc(w.plural(m.options.length, "crew change was", "crew changes were")) + " computed with the same scheduling engine. The strategies are then compared by finish date and by cost. “Best balance” gives both the same weight and scales each between the best and the worst strategy. These are three comparisons of the same crew changes, not three optimization methods.</p>" +
        "<p>Carbon is not part of the comparison. The recommendation changes nothing by itself. A person selects a strategy, and the selection is a proposal, not an approval.</p>") + "</section>";
  }
  function strategies(b, m, r) {
    var max = Math.max.apply(null, m.options.map(function (o) { return Math.max(0, o.recovered); })) || 1, fact = function (k, v) { return "<div><dt>" + k + "</dt><dd>" + v + "</dd></div>"; };
    return panel("strategies", "Compare the strategies", '<div class="pi-cards">' + m.options.map(function (o) {
      var best = r.option === o && improves(o), left = o.checks.filter(function (c) { return c.status === "EXCEEDED"; });
      return '<article class="pi-card dc-card' + (best ? " dc-top" : "") + '" data-strategy-card="' + esc(o.id) + '"><header><h3>' + esc(o.id) + "</h3>" + (best ? '<span class="dc-flag">Recommended</span>' : "") + "<p>" + esc(o.crew) + '</p></header><div class="dc-chips">' + (r.goals[o.key] || []).map(function (g) { return '<span class="dc-chip">' + GOAL[g] + "</span>"; }).join("") + '</div><dl class="pi-facts">' +
        fact("Time recovered", esc(o.recovered > 0 ? I.span(o.recovered) : "None") + '<span class="pi-meter"><span style="width:' + Math.round(Math.max(0, o.recovered) / max * 100) + '%"></span></span>') +
        fact("Completion", esc(w.day(o.completion))) + fact("Duration", esc(I.span((w.ms(o.completion) - w.ms(m.rev.start)) / 60000))) + fact("Cost", esc(o.cost.eur === null ? "Not available" : R.money(o.cost.eur))) + fact("Cost against revised", esc(money(o.cost_difference))) +
        fact("Activities affected", esc(o.changed.length + " crew, " + o.coordinate.length + " information")) + fact("Resources", esc(hours(b, o.key))) + "</dl>" +
        (left.length ? '<p class="pi-limit">Still exceeds: ' + esc(left.map(function (c) { return c.label; }).join(", ")) + "</p>" : "") + '<div class="actions">' + (r.option === o ? (o.selected ? select(o) : "") : select(o)) + inProgramme(o) + "</div></article>";
    }).join("") + "</div>", "dc-compare");
  }
  function outcome(b, m, r) {
    var o = r.option, k = b.mitigation.costing, p = k && k.programmes || {}, start = [m.base.start, m.rev.start, m.rev.start], end = [m.base.completion, m.rev.completion, o.completion];
    var cost = [m.cost && m.cost.before, m.cost && m.cost.after, o.cost.eur], time = end.map(function (e, i) { return (w.ms(e) - w.ms(start[i])) / 60000; }), CLS = ["dc-base", "dc-rev", "dc-opt"];
    var total = [p.baseline, p.revised, p[o.key]].map(function (x) { return x && x.booked_hours ? Math.round(Object.keys(x.booked_hours).reduce(function (n, h) { return n + x.booked_hours[h]; }, 0) * 100) / 100 : null; });
    var signed = function (f) { return function (v) { return v === 0 ? "No change" : (v > 0 ? "+" : "−") + f(Math.abs(v)); }; }, round = function (v) { return Math.round(v * 100) / 100; };
    var row = function (name, list, text, f, bars) {
      var top = Math.max.apply(null, list), d = function (i) { return Number.isFinite(list[i]) && Number.isFinite(list[i - 1]) ? f(round(list[i] - list[i - 1])) : ""; };
      return '<tr><th scope="row">' + name + "</th>" + list.map(function (v, i) { return "<td>" + esc(Number.isFinite(v) ? text(v, i) : "Not available") + (bars && Number.isFinite(v) && top > 0 ? '<span class="dc-bar"><span class="' + CLS[i] + '" style="width:' + Math.round(v / top * 100) + '%"></span></span>' : "") + "</td>"; }).join("") + "<td>" + esc(uneven ? "Not comparable" : d(1)) + "</td><td>" + esc(d(2)) + "</td></tr>";
    };
    var uneven = I.coverage().uneven;
    return panel("impacts", "Time and cost", '<div class="table-wrap" tabindex="0"><table class="status dc-table"><thead><tr><th></th><th scope="col">Baseline</th><th scope="col">Revised</th><th scope="col">' + (improves(o) ? "Recommended" : "First strategy") + "<br><small>" + esc(o.id) + '</small></th><th scope="col">Revised against baseline</th><th scope="col">' + esc(o.id) + " against revised</th></tr></thead><tbody>" +
      row("Finish of the structural works", end.map(function (e) { return w.ms(e) / 60000; }), function (v, i) { return w.day(end[i]); }, signed(I.span)) + row("Programme length", time, I.span, signed(I.span), true) + row("Cost, booked crew time", cost, R.money, money, true) + row("Booked crew and pump hours", total, function (v) { return v + " h"; }, signed(function (v) { return v + " h"; })) + "</tbody></table></div>");
  }
  L.decision = function (b, m, opt) {
    var r = recommend(b, m), rest = next("pm", "Record and export in Project Management") + records("decision", method() + (b.mitigation ? I.costNotes(b, m) + opsView("mitigation", "Comparison tables and own cost scenarios", "strategies") : "") + (R.records ? R.records.decision() : ""));
    if (!r.option) return panel("strategies", "Recommended strategy", "<p>No recovery strategy is computed for this comparison.</p>") + I.programme(b, m, opt) + rest;
    // RC14 (W04): a strategy is computed for the programme that exists. When changed elements have no volume, that programme does not contain the revision's full effect.
    var k = I.coverage(), partial = k.changed ? '<div class="warning" role="status"><p>' + esc(w.plural(k.changed, "changed element has", "changed elements have") + " no volume and " + (k.changed === 1 ? "is" : "are") + " not in the programmes. The strategies below act only on the elements with a known volume.") + '</p><p><a href="#construction">See the elements that are not counted</a></p></div>' : "";
    return partial + decisionTop(b, m, r) + recommended(b, m, r) + strategies(b, m, r) + I.programme(b, m, opt) + outcome(b, m, r) + declared(b) + rest;
  };

  /* ---------- Predictive Intelligence: the way on to the decision ---------- */
  I.recommend = recommend;
  I.teaser = function (b, m) {
    var o = recommend(b, m).option, good = improves(o);
    return panel("strategies", "What can be done", (good ? "<p><strong>" + esc(o.id + ": " + o.crew) + ".</strong> " + esc((o.recovered > 0 ? "It finishes " + I.span(o.recovered) + " earlier than the revised programme" : "It does not finish earlier") + costPart(o)) + "</p>" : "<p>No computed strategy improves time or cost.</p>") + next("decision", "Compare the strategies"), "pi-mitigation");
  };

  /* ---------- Construction Intelligence ---------- */
  var KINDS = { IfcFooting: "Footings", IfcColumn: "Columns", IfcWall: "Walls", IfcWallStandardCase: "Walls", IfcBeam: "Beams", IfcSlab: "Slabs", IfcStair: "Stairs", IfcStairFlight: "Stair flights", IfcMember: "Members" };
  // RC14 (W05): where the volumes come from. "authored" = NetVolume written in the IFC file; "measured" = computed from the element's
  // extruded solid and checked against the geometry kernel. Without a resolution only authored volumes exist.
  function sourceText(q, side) {
    var s = q.by_source && q.by_source[side] || {}, a = s.AUTHORED, g = s.GEOMETRY;
    if (!g) return "authored NetVolume";
    return (a ? volume(a.m3) + " m³ authored, " : "") + volume(g.m3) + " m³ measured from the geometry (" + w.plural(g.count, "element") + ")";
  }
  function quantityTable() {
    var q = I.quantities(), f = function (v) { return Number(v).toLocaleString("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); };
    if (!q || !q.by_class) return "";
    var row = function (name, o, sum) { var d = Math.round(o.delta_m3 * 10) / 10; return "<tr" + (sum ? ' class="dc-sum"' : "") + '><th scope="row">' + esc(name) + "</th><td>" + esc(o.baseline_count + " → " + o.revised_count) + "</td><td>" + f(o.baseline_m3) + "</td><td>" + f(o.revised_m3) + "</td><td>" + (d > 0 ? "+" + f(d) : d < 0 ? "−" + f(-d) : "No change") + "</td></tr>"; };
    var miss = q.unresolved || [], g = function (v) { return v === null || v === undefined ? "–" : Number(v).toLocaleString("en-GB", { maximumFractionDigits: 3 }); };
    var resolved = q.resolution && (q.resolution.baseline === "RESOLVED" || q.resolution.revised === "RESOLVED");
    // RC14 (W03, W05): elements without a volume are listed with the reason and their comparison mesh volume, which is not counted or scheduled.
    var gaps = miss.length ? '<h3>Not counted: no volume</h3><p>These elements are in the model but have ' + (resolved ? "no valid authored “NetVolume”, and their geometry cannot be measured reliably" : "no usable “NetVolume”") + '. They are in none of the figures above and are not scheduled. The mesh volume is a geometry check from the comparison, shown for information only.</p><div class="table-wrap" tabindex="0"><table class="status"><thead><tr><th>Element</th><th>GlobalId</th><th>Change</th><th>Missing in</th><th>Why</th><th>Mesh volume, baseline / revised, m³ (not used)</th></tr></thead><tbody>' +
      miss.map(function (u) { return "<tr><td>" + esc(KINDS[u.ifc_class] || u.ifc_class.replace("Ifc", "")) + "</td><td><code>" + esc(u.global_id) + "</code></td><td>" + esc(u.category || "") + "</td><td>" + esc(u.sides.join(", ")) + "</td><td>" + esc(u.reason_text || "") + "</td><td>" + g(u.baseline_mesh_m3) + " / " + g(u.revised_mesh_m3) + "</td></tr>"; }).join("") + "</tbody></table></div><p>To include them: export the models again with base quantities, so that each element has “NetVolume”" + (resolved ? ", or model each element as one extruded solid (a profile and a depth)" : "") + ", and add the corrected files.</p>" : "";
    // RC14 (W05): every element whose volume was measured from the geometry, with the method. Authored volumes are not repeated here.
    var measured = (q.elements || []).filter(function (e) { return e.baseline_source === "GEOMETRY" || e.revised_source === "GEOMETRY"; });
    var meas = measured.length ? '<h3>Measured from the geometry</h3><p>These elements have no valid authored “NetVolume”. Their volume is computed from the extruded solid in the IFC file (profile area × depth, openings deducted) and agrees with the solid volume from the geometry kernel within 1 %. It is a net volume in m³.</p><div class="table-wrap" tabindex="0"><table class="status"><thead><tr><th>Element</th><th>GlobalId</th><th>Change</th><th>Baseline, m³</th><th>Revised, m³</th><th>Method</th></tr></thead><tbody>' +
      measured.map(function (e) { var src = function (v, s) { return v === null ? "–" : g(v) + (s === "GEOMETRY" ? " (measured)" : " (authored)"); }; return "<tr><td>" + esc(KINDS[e.ifc_class] || e.ifc_class.replace("Ifc", "")) + "</td><td><code>" + esc(e.global_id) + "</code></td><td>" + esc(e.category || "") + "</td><td>" + esc(src(e.baseline_m3, e.baseline_source)) + "</td><td>" + esc(src(e.revised_m3, e.revised_source)) + "</td><td>" + esc(e.revised_method || e.baseline_method || "") + "</td></tr>"; }).join("") + "</tbody></table></div>" : "";
    return panel("construction", "Quantities from the IFC files", "<p>Known volume of concrete elements. Baseline: " + esc(sourceText(q, "baseline")) + ". Revision: " + esc(sourceText(q, "revised")) + ".</p>" + '<div class="table-wrap" tabindex="0"><table class="status dc-table"><thead><tr><th>Element</th><th>Number</th><th>Baseline, m³</th><th>Revised, m³</th><th>Change, m³</th></tr></thead><tbody>' + (q.by_class || []).map(function (c) { return row(KINDS[c.ifc_class] || c.ifc_class.replace("Ifc", ""), c); }).join("") + (q.totals.baseline_m3 === null ? "" : row("Total", q.totals, true)) + "</tbody></table></div>" + meas + gaps);
  }
  L.construction = function (b, m, opt) {
    var q = I.quantities(), late = m.delay_minutes, uneven = I.coverage().uneven, kinds = { impact: 0, information: 0 }, els = 0, long = function (p) { return I.span((w.ms(p.completion) - w.ms(p.start)) / 60000); };
    m.rev.activities.forEach(function (a) { els += a.element_ids.length; });
    m.activities.forEach(function (a) { kinds[a.state] = (kinds[a.state] || 0) + 1; });
    return '<section class="panel pi-overview" data-section="summary"><p class="pi-lead">' + esc(w.plural(m.rev.activities.length, "activity is", "activities are") + " built from " + w.plural(els, "element") + " of the revised model. The structural works run from " + w.day(m.rev.start) + " to " + w.day(m.rev.completion) + ".") + '</p><div class="pi-tiles">' +
      I.tile("info", "Activities", String(m.rev.activities.length), esc("Baseline " + m.base.activities.length + ". Each one is linked to its IFC elements.")) +
      I.tile(uneven || !late ? "info" : late > 0 ? "bad" : "good", "Programme length", small(long(m.rev)), esc("Baseline " + long(m.base) + ", calendar time.")) +
      (q ? I.tile(q.unresolved && q.unresolved.length ? "warn" : "info", "Known structural volume", q.totals.revised_m3 === null ? "Unknown" : esc(volume(q.totals.revised_m3)) + "<small> m³</small>", esc("Revision: " + sourceText(q, "revised") + ". Baseline " + (q.totals.baseline_m3 === null ? "unknown" : volume(q.totals.baseline_m3) + " m³") + "." + (q.unresolved && q.unresolved.length ? " " + w.plural(q.unresolved.length, "element has", "elements have") + " no volume and " + (q.unresolved.length === 1 ? "is" : "are") + " not included." : ""))) : "") +
      I.tile(kinds.impact ? "bad" : I.coverage().changed ? "warn" : "good", "Activities at schedule risk", String(kinds.impact), esc(I.coverage().changed ? w.plural(I.coverage().changed, "changed element is", "changed elements are") + " not in the programme (no volume), so the risk of the revision is not known." : kinds.information ? kinds.information + " more " + (kinds.information === 1 ? "needs" : "need") + " information." : kinds.impact ? "Marked red in the programme below." : "No later finish is identified.")) + "</div></section>" +
      I.programme(b, m, opt) + opsView("sequence", "Construction sequence in the model", "programme") + quantityTable() + next("predictive", "See the effect on time and cost") +
      records("construction", method() + opsView("gantt", "RIBA stages, deadlines and dependencies", "programme") + (R.records ? R.records.construction() : ""));
  };

  /* ---------- Overview ---------- */
  function journey(b, m, c) {
    var q = c && I.quantities(), n = c && c.body.result && c.body.result.counts || {}, r = m ? recommend(b, m) : null, d = b && b.decision;
    var steps = [["model", "Models", c ? "Baseline and revision are stored" : "Add a baseline and a revision, then authorize them", !!c], ["model", "Comparison", c ? ["added", "modified", "removed"].map(function (k) { return (n[k] || 0) + " " + k; }).join(", ") : "Runs by itself after the authorization", !!c],
      ["construction", "Quantities", q ? volume(q.totals.revised_m3) + " m³ in the revision" : "Read from the IFC files", !!q], ["construction", "Programme", m ? m.rev.activities.length + " activities, finish " + w.day(m.rev.completion) : "Built from the quantities", !!m],
      ["predictive", "Time and cost", m && I.coverage().changed ? "Incomplete: " + w.plural(I.coverage().changed, "changed element has", "changed elements have") + " no volume" : m && m.cost && !I.coverage().uneven ? (m.delay_minutes ? (m.delay_minutes > 0 ? "+" : "−") + I.span(m.delay_minutes) : "Same finish") + ", " + (m.cost.difference ? w.whole(m.cost.difference) : "same cost") : "Revision against baseline", !!m],
      ["decision", "Decision", d && d.selected ? d.selected + " selected for review" : r && r.option ? (improves(r.option) ? r.option.id + " recommended, not selected yet" : "No strategy selected yet") : "Compare the recovery strategies", !!(d && d.selected)]];
    var now = steps.findIndex(function (s) { return !s[3]; });
    return panel("summary", "From model to decision", '<ol class="pg-steps">' + steps.map(function (s, i) { return '<li class="' + (s[3] ? "pg-done" : i === now ? "pg-now" : "") + '"><a href="#' + s[0] + '"><span class="pg-n" aria-hidden="true">' + (s[3] ? "✓" : i + 1) + "</span><strong>" + s[1] + "</strong><small>" + esc(s[2]) + "</small>" + (s[3] ? '<span class="pg-sr">Done</span>' : "") + "</a></li>"; }).join("") + "</ol>");
  }
  function attention(m) {
    var list = m.attention.slice().sort(function (a, b) { return (a.state === "impact" ? 0 : 1) - (b.state === "impact" ? 0 : 1) || w.ms(a.now.start) - w.ms(b.now.start); });
    if (!list.length) return "";
    return panel("summary", "Needs attention", '<ul class="pg-list">' + list.slice(0, 4).map(function (a) { return '<li class="pg-' + a.state + '"><a href="#construction" data-pi-activity="' + esc(a.id) + '" data-stay="1">' + esc(a.title) + "</a><span>" + esc(a.why.map(function (x) { return x.text; }).join(" ")) + "</span></li>"; }).join("") + "</ul>" + (list.length > 4 ? '<p><a href="#predictive">See all ' + list.length + " activities</a></p>" : ""));
  }
  L.overview = function (b, m, opt, c) {
    var o = recommend(b, m).option, d = b.decision, good = improves(o);
    return I.overview(b, m, c) + journey(b, m, c) + attention(m) + panel("strategies", good ? "Recommended strategy" : "Decision", (good ? "<p><strong>" + esc(o.id + ": " + o.crew) + ".</strong> " + esc((o.recovered > 0 ? "It finishes " + I.span(o.recovered) + " earlier than the revised programme" : "It does not finish earlier") + costPart(o)) + "</p>" : "<p>No computed strategy improves time or cost.</p>") +
      (d && d.selected ? '<p class="note">' + esc(d.selected + " is selected for review by " + d.selected_by) + ".</p>" : "") + next("decision", d && d.selected ? "Review the decision" : "Compare and decide")) + records("overview", method());
  };

  /* ---------- Project Management ---------- */
  L.pm = function (b, m) {
    var r = recommend(b, m), d = b.decision, q = b.requirements, o = m.options.filter(function (x) { return x.selected; })[0];
    return '<section class="panel pi-overview" data-section="summary"><header class="panel-head"><h2>Decision</h2></header>' + (d && d.selected ? "<p><strong>" + esc(d.selected) + "</strong> is selected for review by " + esc(d.selected_by) + ", " + esc(w.at(d.recorded_utc)) + " UTC.<br>Reason: " + esc(d.basis) + "</p>" : "<p><strong>No strategy is selected yet.</strong>" + (improves(r.option) ? " " + esc(r.option.id) + " is recommended." : "") + "</p>") +
      (o ? '<div class="pi-tiles">' + I.tile("good", "Planned finish", esc(w.day(o.completion)), esc("Revised programme " + w.day(m.rev.completion) + ".")) + I.tile("info", "Planned cost", esc(o.cost.eur === null ? "Not available" : "EUR " + Math.round(o.cost.eur).toLocaleString("en-GB")), esc("Structural works. " + money(o.cost_difference) + " against the revised programme.")) + "</div>" : "") +
      '<div class="actions"><a class="btn primary" href="#decision">' + (o ? "Review or change the decision" : "Compare the strategies") + '</a><button type="button" class="btn" data-action="export-programme">Export programme</button><button type="button" class="btn" data-action="export-decision">Export decision record</button></div></section>' +
      opsView("setup", "Project objectives, deadlines and people", "pm") + (limits(b).length ? declared(b) : "") +
      panel("summary", "Information and responsibilities", "<p>" + esc(q.open ? w.plural(q.open, "information topic is", "information topics are") + " open, " + q.without_responsible + " without a responsible person." + (q.next_review ? " First needed by " + w.day(q.next_review) + "." : "") : "No information topic is open.") + "</p>" + next("raci", "Assign responsibilities")) +
      records("pm", method() + opsView("decision", "Decision history", "decision") + (R.records ? R.records.pm() : ""));
  };

  /* ---------- pages ---------- */
  var NAME = { overview: "Overview", construction: "Construction Intelligence", decision: "Decision Intelligence", pm: "Project Management" };
  var WAIT = { construction: "The activities, the Gantt and the quantities appear here after the models are compared.", decision: "The strategies and the recommendation appear here after the programme is created.", pm: "The decision and the exports appear here after the programme is created.", overview: "" };
  function server() { var p = A.activeProject(); return !!p && p.source === "backend" && A.mode() === "live"; }
  function name(kind) { var p = A.activeProject(); return kind === "overview" ? p.identity && p.identity.name || p.id : NAME[kind]; }
  // Declared activities of the whole building are a second, separate data set with its own page layout.
  function other() {
    return R.records && R.records.stages() ? '<section class="panel" data-section="summary"><header class="panel-head"><h2>Whole-building activities</h2></header><p>This project also has declared activities for the whole building. They use another basis and are shown separately.</p><button type="button" class="btn" data-action="schedule-basis" data-basis="stages">Open the whole-building view</button></section>' : "";
  }
  function page(kind) {
    var c = A.compareLast(), state = A.evidenceState(), filter = R.filterRole || function (h) { return h; }, role = R.roleNotice ? R.roleNotice() : "", head = '<header class="page-head pi-head"><h1>' + esc(name(kind)) + '<span class="dot">.</span></h1></header>';
    if (c && c.body && c.body.assessment_id) return role + I.html(kind, name(kind)) + (kind === "construction" ? filter(other()) : "");
    if (state === "LOADING") return role + head + '<p class="loading" role="status">Loading saved results</p>';
    if (state === "FAILED") return role + head + '<section class="panel" data-section="summary"><p class="warning" role="alert">The saved results could not be loaded. Reload the page to try again.</p></section>';
    return role + head + filter((kind === "overview" ? journey(null, null, null) : "") + panel("summary", "Start with the models", "<p>No comparison is open. " + esc(WAIT[kind]) + '</p><p><a class="btn primary" href="#model">Import the models</a></p>') + (kind === "pm" ? opsView("setup", "Project objectives, deadlines and people", "pm") + records("pm", R.records ? R.records.pm() : "") : ""));
  }
  Object.keys(NAME).forEach(function (k) { R[k] = function (sel) { return server() && A.scheduleBasis() === "concrete" ? page(k) : old[k](sel); }; });
  if (doc.addEventListener) doc.addEventListener("toggle", function (e) { var k = e.target && e.target.dataset && e.target.dataset.pgRecords; if (k && e.target.isConnected) openRecords[k] = e.target.open; }, true);
})(window);
