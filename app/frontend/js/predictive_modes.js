/* Predictive Intelligence, two modes. Active project: facts of the open comparison, rule-based findings and graph (the existing page).
 * Research inference: the original Observatory, loaded only from the verified delivery, or the GraphSAGE explorer, newly made for PMI. Nothing passes between the two. No model value is made here. */
(function (global) {
  "use strict";
  var A = global.PMIAdapters, R = global.PMIRender, doc = global.document, esc = R.esc, page = R.predictive;
  var mode = "project", project = null, research = null, mounted = null, view = "observatory";
  var WHY = {
    MODEL_INPUTS_NOT_DEFINED_FOR_IFC: "No agreed definition links the nine model inputs to IFC data.",
    LIKELY_OUTSIDE_MODEL_RANGE: "The building is probably outside the range that the model accepts.",
    TARGET_UNIT_UNVERIFIED: "The unit of the model result is not verified.",
    SYNTHETIC_EXAMPLES_ONLY: "This model accepts only its own synthetic examples, not project files.",
    OBSERVATORY_NOT_DELIVERED: "The original Observatory files are not installed here. They need the contributors' release first.",
    OBSERVATORY_FILES_NOT_VERIFIED: "An Observatory file is missing or differs from its delivery record, so none is shown.",
    DELIVERY_RECORD_INVALID: "The delivery record of the Observatory files cannot be read, so none is shown.",
    OWNER_EXECUTION_NOT_CONFIGURED: "The trained models run only with their owner's mechanism, which is not connected.",
    OBSERVATORY_LOAD_FAILED: "The Observatory files are installed but did not start." };
  var NAMES = { "historical-duration-v1": "Historical Duration V1 (Ridge and mean comparison)", "syn-03": "GraphSAGE research model SYN-03" };
  var why = function (code) { return WHY[code] || "Not available (" + code + ")."; };
  var num = function (v) { return Number.isFinite(v) ? String(Math.round(v * 1000) / 1000) : "Not available"; };

  // The comparison and result on the page now. A reply for any other one is never shown.
  function shown() {
    var c = A.compareLast(), s = A.schedulingLast && A.schedulingLast();
    if (!c || c.http !== 201 || !c.body || !c.body.assessment_id || c.project !== R.projectIdentifier()) return null;
    return { project: c.project, id: c.body.assessment_id, key: [c.project, c.body.assessment_id, s && s.http === 200 && s.body ? s.body.response_sha256 : ""].join("|") };
  }
  function projectHtml() {
    var at = shown();
    if (!at) return "";
    var r = project && project.key === at.key ? project : null, b = r && r.body;
    if (!r || r.pending) return '<p class="note" role="status">Loading model facts</p>';
    if (!b) return '<p class="note">Model facts are not available for this comparison.</p>';
    return '<p>Read from the stored comparison. These are observations, not model inputs.</p>' +
      '<div class="table-wrap"><table class="status"><thead><tr><th>IFC fact</th><th>Baseline</th><th>Revised</th><th>Unit</th><th>Source</th></tr></thead><tbody>' +
      b.ifc_features.map(function (f) { return "<tr><td>" + esc(f.label) + "</td><td>" + esc(num(f.baseline)) + "</td><td>" + esc(num(f.revised)) + "</td><td>" + esc(f.unit === "m3" ? "m³" : f.unit) + "</td><td>" + esc(f.source) + "</td></tr>"; }).join("") +
      "</tbody></table></div><h3>What the trained models can say about this project</h3>" +
      '<p class="note">Each trained model is checked input by input against what the IFC provides. A model is applied only when every input has a defined IFC source inside the range it was trained on. Nothing is estimated or substituted. Result for this project: <strong>' + (b.models.some(function (m) { return m.eligible; }) ? "a model is eligible" : "no trained model is eligible, so none is applied") + ".</strong></p>" +
      b.models.map(function (m) {
        return "<details open><summary>" + esc(NAMES[m.model_id] || m.model_id) + " · " + (m.eligible ? "eligible" : "not applicable to this project") + "</summary>" +
          (m.interpretation ? "<p>" + esc(m.interpretation) + "</p>" : "") + "<ul>" + m.reasons.map(function (x) { return "<li>" + esc(x.detail && !WHY[x.code] ? x.detail : why(x.code)) + (x.input ? " Input: " + esc(x.input) + "." : "") + "</li>"; }).join("") + "</ul>" +
          (m.inputs.length ? '<div class="table-wrap"><table class="status"><thead><tr><th>Model input</th><th>Accepted range</th><th>From this project</th><th>Status</th></tr></thead><tbody>' + m.inputs.map(function (i) {
            return "<tr><td>" + esc(i.name) + "</td><td>" + (i.accepted_range ? esc(i.accepted_range.min + " to " + i.accepted_range.max) : "Not stated") + "</td><td>" + esc(i.source || "Not available") + "</td><td>" + esc(String(i.status || "").replace(/_/g, " ").toLowerCase()) + "</td></tr>"; }).join("") + "</tbody></table></div>" : "") +
          (m.research_inference === "RESEARCH_ONLY_AVAILABLE" ? '<p class="note">The trained model itself runs on its own synthetic examples in <button type="button" class="btn" data-predictive-mode="research">Research inference</button>. That output is not about this project.</p>' : "") + "</details>";
      }).join("") +
      v2Html(b.v2) +
      (b.decision_support ? '<h3>Decision support</h3><p class="note">' + esc(b.decision_support.note) + "</p>" : "");
  }
  // Activity Duration Estimation: a demonstration model trained and evaluated on generated data. Display only; never read by the programme, cost, findings or recovery.
  var DISCLOSURE = "Demonstration model trained and evaluated using generated data. Not yet validated against observed real-world construction performance.";
  var scn = { crew: 8, vibrators: 2, method: "pump", volume: 1 }, scnKey = "", scnBody = null;
  var nf = function (v, d) { return Number.isFinite(v) ? v.toFixed(d === undefined ? 1 : d) : "n/a"; };
  function bars(items, unit) {
    var mx = Math.max.apply(null, items.map(function (i) { return i.v; }).concat([0.0001])), h = 22, w = 360, lab = 190, out = "";
    items.forEach(function (i, k) {
      var bw = Math.max(1, Math.round(i.v / mx * (w - lab - 70)));
      out += '<text x="0" y="' + (k * h + 15) + '" font-size="12" fill="currentColor">' + esc(i.l) + '</text><rect x="' + lab + '" y="' + (k * h + 3) + '" width="' + bw + '" height="14" fill="' + (i.c || "#4f7cac") + '"><title>' + esc(i.l + ": " + nf(i.v, 2) + " " + unit) + "</title></rect><text x=\"" + (lab + bw + 6) + '" y="' + (k * h + 15) + '" font-size="12" fill="currentColor">' + nf(i.v, 2) + "</text>";
    });
    return '<svg role="img" aria-label="' + esc(unit) + ' bar chart" viewBox="0 0 ' + w + " " + (items.length * h + 4) + '" width="100%" style="max-width:520px">' + out + "</svg>";
  }
  function demoShell() {
    return '<section class="panel" id="predictive-demo" data-vw="duration resource"><header class="panel-head"><h2>Activity Duration Estimation</h2></header><p class="warning" role="note" id="predictive-demo-disclosure">' + esc(DISCLOSURE) + '</p><div id="predictive-demo-body">' + demoBody() + "</div></section>";
  }
  function demoBody() {
    var at = shown(), r = at && project && project.key === at.key ? project : null, s = r && r.body ? r.body.synthetic_demo : null;
    if (!at) return "";
    if (!r || r.pending) return '<p class="note" role="status">Loading the model demonstration.</p>';
    if (!s) return '<p class="note">The demonstration is not available for this comparison.</p>';
    if (scnKey !== at.key) { scnKey = at.key; scn = { crew: 8, vibrators: 2, method: "pump", volume: 1 }; scnBody = null; }
    if (!s.available) return '<p class="note">Not available: ' + esc(s.reason_code === "PROGRAMME_NOT_GENERATED" ? "the programme has not been generated yet, so there are no activities to estimate." : s.reason_code) + "</p>";
    var opt = function (vals, cur, f) { return vals.map(function (x) { return '<option value="' + esc(x) + '"' + (String(x) === String(cur) ? " selected" : "") + ">" + esc(f ? f(x) : x) + "</option>"; }).join(""); };
    var range = function (a, b) { var o = []; for (var i = a; i <= b; i++) o.push(i); return o; };
    return '<p class="note" data-vw="duration">Estimates how long each concrete activity of the open project takes, from its IFC quantity and assumed resources. Nothing here changes the programme, critical path, costs, findings, recovery options or RACI.</p>' +
      '<div class="pv-controls" data-vw="duration resource"><h3>Model scenario</h3>' +
      '<p class="syn-controls"><label>Available labour <select id="syn-crew">' + opt(range(4, 14), scn.crew) + '</select></label> <label>Vibrators <select id="syn-vibrators">' + opt(range(1, 4), scn.vibrators) + '</select></label> <label>Construction method <select id="syn-method">' +
      opt(s.grid_axes.method, scn.method, function (m) { return m === "pump" ? "Concrete pump" : "Crane and skip"; }) + '</select></label> <label>Concrete quantity <select id="syn-vol">' + opt([0.5, 0.8, 1, 1.2, 1.5, 2], scn.volume, function (x) { return "×" + x; }) + '</select></label> <button type="button" id="syn-reset">Reset</button></p></div>' +
      '<div id="syn-results" aria-live="polite">' + resultsHtml(scnBody || s) + "</div>" +
      '<div data-vw="duration"><details class="fold"><summary>Input provenance</summary><div class="table-wrap"><table><thead><tr><th>Kind</th><th>Content</th></tr></thead><tbody>' +
      "<tr><td>Extracted from the IFC</td><td>" + esc(s.observed.fields.join("; ")) + "</td></tr>" +
      "<tr><td>Declared assumptions</td><td>" + esc("Labour, vibrators and placement method as set in the model scenario (starting at 8 labour, 2 vibrators, pump); element dimension " + s.synthetic_assumptions.element_dim_m.replace("synthetic range", "model range") + "; storey level " + s.synthetic_assumptions.level + ". The programme's own crews are hypothetical.") + "</td></tr>" +
      "<tr><td>Model-generated outputs</td><td>Estimated activity durations (days) and everything derived from them on this page</td></tr>" +
      "<tr><td>Real-world observations</td><td>Unavailable: " + esc(s.unavailable.join("; ")) + "</td></tr></tbody></table></div></details>" +
      "<h3>Model validation</h3>" + validationHtml(s) + "</div>";
  }
  var TYPE_NAME = function (k) { var t = k.replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
  function resultsHtml(s) {
    if (!s || s.available === false) return '<p class="note" role="alert">The model refused this scenario (' + esc(s && s.reason_code) + "). Values must stay inside the range the model was built for.</p>";
    var C = global.PMICharts, t = s.totals, tr = Object.keys(s.by_type).sort(), ax = s.grid_axes, cur = s.scenario;
    var gk = function (c, m) { return s.grid[c + "|" + m + "|" + cur.volume]; };
    var groups = tr.map(function (k) { return { label: TYPE_NAME(k), values: [{ v: s.by_type[k].illustrative_days }, { v: s.by_type[k].assumed_days }] }; });
    var sumLine = '<p class="pv-summary"><strong>' + nf(t.illustrative_activity_days, 2) + "</strong> estimated activity-days for " + esc(t.activities) + " activities <span>(starting scenario " + nf(t.default_scenario_activity_days, 2) + "; assumption rule " + nf(t.assumed_activity_days, 2) + "; programme planned days " + nf(t.cpm_activity_days, 2) + "). " + esc(t.note) + " Outside the model range: " + esc(t.outside_synthetic_range) + ".</span></p>";
    var table = '<details class="fold"><summary>Detailed tables: predicted activity durations and duration by activity type</summary><div class="table-wrap" style="max-height:28em;overflow:auto"><table id="syn-activities"><thead><tr><th>Activity</th><th>IFC elements</th><th style="white-space:nowrap">Storey</th><th style="white-space:nowrap">Material</th><th>Concrete (m³)</th><th>Model inputs</th><th>Estimated days</th><th>Change vs start</th><th>Assumption-rule days</th><th>Programme planned days</th><th>Model status</th></tr></thead><tbody>' +
      s.activities.map(function (a) { var d = a.illustrative_days === null ? null : a.illustrative_days - a.default_scenario_days; return "<tr><td>" + esc(a.name || a.activity_id) + "<br><small>" + esc(a.activity_id) + "</small></td><td>" + esc(a.elements) + "</td><td style=\"white-space:nowrap\">" + esc(a.storey) + "</td><td style=\"white-space:nowrap\">" + esc(a.material) + "</td><td>" + a.volume_m3 + "</td><td><small>" + esc(a.type.replace("_", " ") + ", labour " + a.crew + ", vibrators " + a.vibrators + ", " + a.method.replace("_", " ") + ", section " + a.element_dim_m + " m, level " + a.level) + "</small></td><td>" + (a.illustrative_days === null ? "withheld" : a.illustrative_days) + "</td><td>" + (d === null ? "" : (d >= 0 ? "+" : "") + nf(d, 2)) + "</td><td>" + a.assumed_days + "</td><td>" + esc(a.cpm_planned_working_days) + "</td><td>" + (a.status === "ESTIMATED" ? "Estimated, inside model range" : "Withheld, outside model range") + "</td></tr>"; }).join("") + "</tbody></table></div>" +
      '<div class="table-wrap"><table><thead><tr><th>Activity type</th><th>Activities</th><th>Concrete (m³)</th><th>Estimated days</th><th>Assumption-rule days</th><th>Days per 100 m³</th><th>Programme planned days</th></tr></thead><tbody>' +
      tr.map(function (k) { var x = s.by_type[k]; return "<tr><td>" + esc(k.replace("_", " ")) + "</td><td>" + x.activities + "</td><td>" + x.volume_m3 + "</td><td>" + x.illustrative_days + "</td><td>" + x.assumed_days + "</td><td>" + x.days_per_100_m3 + "</td><td>" + x.cpm_days + "</td></tr>"; }).join("") + "</tbody></table></div></details>";
    var duration = '<div data-vw="duration">' + sumLine + "<h3>Duration comparison by activity type</h3>" +
      C.grouped(groups, [["Model estimate", C.COBALT], ["Assumption-rule estimate", C.GREY]], { unit: "days", axis: "Estimated working days, sum over the activities of each type (days)", aria: "Estimated days per activity type: model estimate against assumption-rule estimate", id: "pv-duration-chart" }) + table + "</div>";
    var ptsA = ax.crew.map(function (c) { return { x: c, y: gk(c, cur.method).total_activity_days }; }), ptsB = ax.crew.map(function (c) { return { x: c, y: gk(c, cur.method).crew_days }; });
    var mp = ax.method.map(function (m) { return { l: m === "pump" ? "Concrete pump" : "Crane and skip", v: gk(cur.crew, m).total_activity_days, c: m === cur.method ? C.COBALT : C.GREY }; });
    var resource = '<div data-vw="resource"><h3>Resource sensitivity</h3><p class="note">Each point is a calculated value of the model at the current placement method and quantity. The red mark is the selected labour level (' + esc(cur.crew) + "). More labour shortens the activities with diminishing returns but raises labour-days. Points are joined by straight lines only; nothing between them is predicted.</p>" +
      '<div class="pc-pair">' + C.line(ptsA, { selX: cur.crew, title: "Labour versus total estimated activity-days", name: "Total estimated activity-days", xName: "labour", unit: "activity-days", xLabel: "Available labour (workers)", yLabel: "Activity-days", aria: "Total estimated activity-days for each labour level" }) +
      C.line(ptsB, { selX: cur.crew, title: "Labour versus labour-days", name: "Labour-days", xName: "labour", unit: "labour-days", xLabel: "Available labour (workers)", yLabel: "Labour-days", aria: "Labour-days for each labour level" }) + '<p class="pc-readout" aria-live="polite">Hover, focus or select a point for its exact value.</p></div>' +
      "<h3>Placement method</h3><p class=\"note\">Total estimated activity-days at the current labour (" + esc(cur.crew) + ") and quantity. Cobalt: current method.</p>" +
      C.hbars(mp, { unit: "activity-days", axis: "Total estimated activity-days", aria: "Total estimated activity-days by placement method", labelW: 150, rowH: 34, W: 600, id: "pv-method-chart" }) + "</div>";
    return duration + resource;
  }
  function validationHtml(s) {
    var C = global.PMICharts, v = s.validation.held_out_synthetic, imp = s.validation.permutation_importance_mae_increase_days, ks = Object.keys(imp).sort(function (a, b) { return imp[b] - imp[a]; });
    var rows = [["Activity duration model", v.ridge_log_linear, C.COBALT], ["Baseline: training mean", v.baseline_global_mean, C.GREY], ["Baseline: mean per activity type", v.baseline_type_mean, C.GREY], ["Baseline: assumption rule", v.baseline_assumed_duration_rule, C.GREY]];
    var tech = "<details><summary>Technical record: model, data and generation rules</summary><p>Model " + esc(s.model_id) + ": " + esc(s.model_kind) + ". " + esc(s.validation.scheme) + ". Trained on " + esc(s.validation.train_activities) + " generated activities, evaluated on " + esc(s.validation.test_activities) + " held-out generated activities. Data file " + esc(s.provenance.dataset) + ", seed " + esc(s.provenance.seed) + ", SHA-256 " + esc(s.provenance.dataset_sha256) + ".</p>" +
      '<p class="note">' + esc(s.validation.note) + " Generation rules: " + esc(s.generation_assumptions.productivity_law) + "; " + esc(s.generation_assumptions.duration_law) + "; noise " + esc(s.generation_assumptions.actual_noise) + ". No real construction measurement was used.</p></details>";
    var featName = function (k) { var t = k.replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
    return '<p class="note">Evaluated on held-out projects that were not used for training (generated data). These figures show how well the model reproduces its training relationships; they are not real-world accuracy.</p>' +
      '<div class="table-wrap"><table><thead><tr><th>Model</th><th>MAE (days)</th><th>RMSE (days)</th><th>R²</th></tr></thead><tbody>' + rows.map(function (r) { return "<tr><td>" + esc(r[0]) + "</td><td>" + r[1].mae.toFixed(2) + "</td><td>" + r[1].rmse.toFixed(2) + "</td><td>" + r[1].r2.toFixed(2) + "</td></tr>"; }).join("") + "</tbody></table></div>" +
      '<div class="pv-two"><div><h4>Error against baselines (MAE, days; lower is better)</h4>' + C.hbars(rows.map(function (r) { return { l: r[0], v: r[1].mae, c: r[2] }; }), { unit: "days MAE", axis: "Mean absolute error (days)", aria: "Mean absolute error of the model and its baselines", labelW: 230, rowH: 30, id: "pv-mae-chart" }) + "</div>" +
      "<div><h4>Feature importance (error increase when the feature is shuffled)</h4>" + C.hbars(ks.map(function (k) { return { l: featName(k), v: imp[k] }; }), { unit: "days MAE increase", axis: "Increase in mean absolute error when shuffled (days)", aria: "Feature importance by permutation", labelW: 200, rowH: 30, id: "pv-feature-chart" }) + "</div></div>" + tech;
  }
  var scnSeq = 0;
  async function recalc() {
    var at = shown(), out = doc.getElementById("syn-results"); if (!at || !out) return;
    scn = { crew: +doc.getElementById("syn-crew").value, vibrators: +doc.getElementById("syn-vibrators").value, method: doc.getElementById("syn-method").value, volume: +doc.getElementById("syn-vol").value };
    var my = ++scnSeq, q = "?crew=" + scn.crew + "&vibrators=" + scn.vibrators + "&method=" + encodeURIComponent(scn.method) + "&volume=" + scn.volume;
    out.setAttribute("aria-busy", "true");
    var b = await get("/v1/ifc/projects/" + encodeURIComponent(at.project) + "/comparisons/" + encodeURIComponent(at.id) + "/predictive/scenario" + q);
    if (my !== scnSeq) return;
    scnBody = b; out = doc.getElementById("syn-results"); if (out) { out.innerHTML = resultsHtml(b); out.removeAttribute("aria-busy"); }
  }
  doc.addEventListener("change", function (e) { if (e.target && /^syn-(crew|vibrators|method|vol)$/.test(e.target.id || "")) recalc(); });
  doc.addEventListener("click", function (e) {
    if (e.target && e.target.id === "syn-reset") { scn = { crew: 8, vibrators: 2, method: "pump", volume: 1 }; scnBody = null; var b = doc.getElementById("predictive-demo-body"); if (b) b.innerHTML = demoBody(); }
  });
  // Predictive V2: what can be learned from the data that exists, which features this project supplies, and what is only a historical reference.
  var CAP = { NOT_TRAINABLE: "Not trainable with the data that exists", TRAINED_NO_SKILL: "Trained and validated: no skill, not used", NOT_EVALUATED: "Not evaluated" };
  var KIND = { observed: "Observed in the IFC", derived: "Derived (calculation)", declared: "Declared assumption", unavailable: "Not available" };
  function v2Html(v) {
    if (!v) return "";
    var ex = v.extracted || {}, r = v.historical_reference, c = v.candidate_validation, d = v.domain_check, pct = function (x) { return Math.round(x * 1000) / 10 + " %"; };
    return "<h3>Predictive capabilities supported by the existing data</h3>" +
      '<div class="table-wrap"><table class="status"><thead><tr><th>Capability</th><th>Status</th><th>Why</th><th>What is needed</th></tr></thead><tbody>' +
      v.capabilities.map(function (k) { return "<tr><td>" + esc(k.label) + "</td><td>" + esc(CAP[k.status] || k.status) + "</td><td>" + esc(k.why) + "</td><td>" + esc(k.needs) + "</td></tr>"; }).join("") + "</tbody></table></div>" +
      "<h3>Features this project supplies</h3>" +
      (ex.available ? "<p>" + esc(ex.activities) + " activities of the generated programme. Planned duration (a calculation) ranges " + esc(ex.ranges.planned_working_days.min) + " to " + esc(ex.ranges.planned_working_days.max) + " working days, median " + esc(ex.ranges.planned_working_days.median) + "; concrete volume " + esc(ex.ranges.concrete_volume_m3.min.toFixed(1)) + " to " + esc(ex.ranges.concrete_volume_m3.max.toFixed(1)) + " m³; " + esc(Object.keys(ex.by_category).map(function (k) { return ex.by_category[k] + " " + k; }).join(", ")) + ".</p>" : '<p class="note">The programme is not generated yet, so no activity features are extracted.</p>') +
      '<div class="table-wrap"><table class="status"><thead><tr><th>Feature</th><th>Unit</th><th>Kind</th><th>Source and extraction</th><th>If missing</th></tr></thead><tbody>' +
      v.feature_spec.map(function (f) { return "<tr><td>" + esc(f.label) + "</td><td>" + esc(f.unit) + "</td><td>" + esc(KIND[f.kind] || f.kind) + "</td><td>" + esc(f.source + "; " + f.method) + "</td><td>" + esc(f.missing) + "</td></tr>"; }).join("") + "</tbody></table></div>" +
      (d ? '<p class="note">Domain check: this project\'s planned durations (median ' + esc(d.project_planned_working_days.median) + ", maximum " + esc(d.project_planned_working_days.max) + " working days) " + (d.outside ? "are all below" : "overlap") + " the recorded activities' 10th percentile (" + esc(d.recorded_planned_days_p10_median_p90[0]) + " day; median " + esc(d.recorded_planned_days_p10_median_p90[1]) + "). " + (d.outside ? "An overrun model trained on them would be out of domain here." : "") + "</p>" : "") +
      (c ? "<h3>Validated candidate: activity overrun risk</h3><p>" + esc(c.decision) + " Validation: " + esc(c.scheme) + ". AUC " + esc(c.best.auc_mean.toFixed(2)) + " (95% interval " + esc(c.auc_ci.map(function (x) { return x.toFixed(2); }).join(" to ")) + "), Brier skill " + esc(c.best.brier_skill.toFixed(3)) + " against the base rate.</p>" : "") +
      (r ? '<h3>Historical reference (not a prediction for this project)</h3><p>' + esc(r.note) + " In " + esc(r.values.activities) + " recorded activities of " + esc(r.values.projects) + " building projects: " + pct(r.values.share_equal_to_plan) + " ran exactly to plan, " + pct(r.values.share_longer_than_plan) + " ran longer (median ratio actual to planned " + esc(r.values.ratio_among_overruns_quantiles["50"]) + " among those), " + pct(r.values.share_shorter_than_plan) + " ran shorter. Source: " + esc(r.source) + ". Internal academic research use; no reuse licence is established.</p>" : "") +
      '<p class="note">' + esc(v.prediction_note) + " Deterministic calculations (programme, critical path, cost) are shown elsewhere and are not predictions.</p>";
  }
  function researchHtml() {
    if (!research || research.pending) return '<p role="status">Loading research mode</p>';
    if (!research.body) return '<p class="warning" role="alert">Research mode is not available.</p>';
    var o = research.body.observatory;
    return (o.status === "READY" && !research.failed ? '<p class="note">Original Observatory, ' + esc(o.build) + '. Internal integration only, not cleared for jury display. ' + (o.files.some(function (f) { return f.name === "data/research.js"; }) ? "Its recorded research results are shown. Its original controller needs protected files, so a PMI host script runs the panels. Model values and live inference are not available here." : "Its protected data files are not available here.") + '</p><details><summary>Source and release</summary><p class="note">Source: ' + esc(o.source) + ". Release: " + esc(o.clearance) + ".</p>" +
      (o.withheld && o.withheld.length ? '<p class="note">Protected and not available here: ' + esc(o.withheld.map(function (w) { return w.name; }).join(", ")) + ".</p>" : "") + "</details>"
      : '<p class="warning" role="status">' + esc(why(research.failed || o.reason_code)) + "</p>") +
      "<h3>Trained models</h3><ul>" + research.body.models.map(function (m) { return "<li>" + esc(NAMES[m.model_id] || m.model_id) + ": " + (m.inference === "RESEARCH_ONLY_AVAILABLE" ? (m.model_id === "syn-03" ? syn03Html(m) : durationHtml(m)) : esc(why(m.reason_code))) + "</li>"; }).join("") + "</ul>";
  }
  // SYN-03: Ahmed's trained neural networks (MLP, GraphSAGE and its two controls) on his synthetic research examples. Separate from the project: no value is used by any programme, cost, finding or recovery option.
  var VARIANTS = [["mlp", "MLP"], ["sage", "GraphSAGE (intact edges)"], ["sage_no_edges", "GraphSAGE control: no edges"], ["sage_shuffled", "GraphSAGE control: shuffled edges"]];
  function syn03Html(m) {
    var opts = (m.fixtures || []).map(function (f) { return '<option value="' + esc(f) + '">' + esc(f) + "</option>"; }).join("");
    return '<strong>Trained neural networks, synthetic research data only.</strong> ' + (m.jury_display ? "" : '<span class="warning-text">Research use only: not released for jury display.</span> ') +
      '<form id="syn03-form" class="stack" novalidate><label class="field"><span>Synthetic example</span><select name="fixture_id">' + opts + '</select></label>' +
      '<label class="field"><span>Node (0 to 63)</span><input name="node_index" type="number" min="0" max="63" step="1" value="0"></label>' +
      '<label class="in-auth-sure"><input type="checkbox" name="edit"><span>Change this node (the model refuses values outside its training range)</span></label>' +
      '<label class="field"><span>Span (m)</span><input name="span_m" type="number" step="any" value="5"></label><label class="field"><span>Depth (m)</span><input name="depth_m" type="number" step="any" value="0.55"></label>' +
      '<label class="field"><span>Design indicator</span><input name="design_indicator" type="number" step="any" value="0.2"></label>' +
      '<label class="field"><span>Class</span><select name="class"><option>beam</option><option>column</option><option>slab</option><option>wall</option></select></label>' +
      '<button class="btn primary" type="submit">Run the trained models</button></form><div id="syn03-result" role="status" aria-live="polite"></div>' +
      '<p class="note">Synthetic origin. Not a prediction for the open project, and not a qualified engineering, schedule, cost or decision result. Schedules and recovery options elsewhere in PMI are deterministic calculations and rule-based findings, not these models.</p>';
  }
  function syn03Result(b) {
    if (!b || b.status === "unavailable") return '<p class="warning" role="alert">' + esc(why((b && b.reason_code) || "OWNER_EXECUTION_NOT_CONFIGURED")) + "</p>";
    if (b.status !== "ok") return '<p class="warning" role="status"><strong>Withheld.</strong> ' + esc(b.message || b.reason || "No prediction.") + " No number is shown.</p>";
    return '<div class="table-wrap"><table class="status"><caption>Trained model output, synthetic research only (' + esc(b.fixture_id) + ", node " + esc(b.node_index) + ')</caption><thead><tr><th>Model</th><th>Volume, mean of 3 seeds (m³)</th><th>Seeds 31, 47, 59 (m³)</th></tr></thead><tbody>' +
      VARIANTS.map(function (v) { var p = b.predictions[v[0]]; return "<tr><td>" + esc(v[1]) + "</td><td>" + esc(p.ensemble_m3.toFixed(3)) + "</td><td>" + esc([31, 47, 59].map(function (k) { return p.by_seed_m3[k].toFixed(3); }).join(", ")) + "</td></tr>"; }).join("") +
      "</tbody></table></div><p class=\"fine\">" + esc(b.applicability) + "</p>";
  }
  doc.addEventListener("submit", async function (e) {
    var f = e.target; if (!f || f.id !== "syn03-form") return;
    e.preventDefault();
    var body = { fixture_id: f.elements.fixture_id.value, node_index: Number(f.elements.node_index.value) };
    if (f.elements.edit.checked) body.edit = { span_m: Number(f.elements.span_m.value), depth_m: Number(f.elements.depth_m.value), design_indicator: Number(f.elements.design_indicator.value), "class": f.elements["class"].value };
    var out = doc.getElementById("syn03-result"); if (out) out.innerHTML = '<p role="status">Running</p>';
    var r = null; try { r = await (await global.fetch("/v1/research/predictive/models/syn-03/evaluate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json(); } catch (x) { r = null; }
    out = doc.getElementById("syn03-result"); if (out) out.innerHTML = syn03Result(r);
  });
  // Historical Duration V1: the owner's trained whole-project MLP with its Ridge and Mean baselines on synthetic reference inputs. Unit unverified. Not a forecast, never used by the project.
  function durationHtml(m) {
    var opts = (m.fixtures || []).map(function (f) { return '<option value="' + esc(f) + '">' + esc(f) + "</option>"; }).join("");
    return "<strong>Historical Duration V1, trained whole-project research regression.</strong> " + (m.jury_display ? "" : '<span class="warning-text">Research use only: not released for jury display.</span> ') +
      '<ul class="plain">' + (m.labels || []).map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>" +
      '<form id="duration-form" class="stack" novalidate><label class="field"><span>Synthetic reference input</span><select name="fixture_id">' + opts + '</select></label>' +
      '<button class="btn primary" type="submit">Run the trained model</button></form><div id="duration-result" role="status" aria-live="polite"></div>' +
      '<p class="note">Not about the open project and withheld for MALAGA. The unit of the result (ProjDura) is unverified: it is not days or hours and not an activity duration. Nothing here feeds the schedule, cost or any decision.</p>';
  }
  function durationResult(b) {
    if (!b || b.status === "unavailable") return '<p class="warning" role="alert">' + esc(why((b && b.reason_code) || "OWNER_EXECUTION_NOT_CONFIGURED")) + "</p>";
    if (b.status !== "ok") return '<p class="warning" role="status"><strong>Withheld.</strong> The input fails the applicability rules (' + esc((b.failed_rules || []).join(", ")) + "). No number is shown.</p>";
    var P = b.predictions;
    return '<div class="table-wrap"><table class="status"><caption>Research output, not a forecast (' + esc(b.fixture_id || "custom input") + ')</caption><thead><tr><th>Model</th><th>ProjDura, source units (unit unverified)</th></tr></thead><tbody>' +
      "<tr><td>Trained MLP</td><td>" + esc(P.mlp.toFixed(2)) + "</td></tr><tr><td>Ridge baseline</td><td>" + esc(P.ridge.toFixed(2)) + "</td></tr><tr><td>Mean baseline</td><td>" + esc(P.mean.toFixed(2)) + "</td></tr></tbody></table></div>" +
      '<p class="fine">' + esc((b.labels || []).join(" ")) + " " + esc(b.applicability) + "</p>";
  }
  doc.addEventListener("submit", async function (e) {
    var f = e.target; if (!f || f.id !== "duration-form") return;
    e.preventDefault();
    var out = doc.getElementById("duration-result"); if (out) out.innerHTML = '<p role="status">Running</p>';
    var r = null; try { r = await (await global.fetch("/v1/research/predictive/models/historical-duration-v1/evaluate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fixture_id: f.elements.fixture_id.value }) })).json(); } catch (x) { r = null; }
    out = doc.getElementById("duration-result"); if (out) out.innerHTML = durationResult(r);
  });
  function button(id, text) { return '<button type="button" class="btn' + (mode === id ? " primary" : "") + '" aria-pressed="' + (mode === id) + '" data-predictive-mode="' + id + '">' + text + "</button>"; }

  function viewButton(id, text) { return '<button type="button" class="btn' + (view === id ? " primary" : "") + '" aria-pressed="' + (view === id) + '" data-research-view="' + id + '">' + text + "</button>"; }
  function researchBody() {
    var explorer = view === "graphsage" && R.graphsage;
    return (R.graphsage ? '<div class="basis-switch" role="group" aria-label="Research view">' + viewButton("observatory", "Observatory R2") + viewButton("graphsage", "GraphSAGE explorer") + "</div>" : "") +
      (explorer ? R.graphsage.html() : '<div id="research-state">' + (mode === "project" ? "" : researchHtml()) + '</div><div id="research-observatory"></div>');
  }

  // With an open comparison the decision page comes first. The earlier page stays complete below it, closed, as the evidence and method of every figure.
  var pview = "duration", VIEWS = [["duration", "01", "Duration Estimation"], ["resource", "02", "Resource Intelligence"], ["scenario", "03", "Scenario Explorer"], ["cost", "04", "Cost Intelligence"]];
  function projectPage() {
    var facts = shown() ? '<section class="panel"><header class="panel-head"><h2>Model facts and trained-model eligibility</h2></header><div id="predictive-facts">' + projectHtml() + "</div></section>" : "";
    var first = shown() && R.insight ? R.insight.html() : "";
    var demo = shown() ? demoShell() : "";
    var cfi = shown() && global.PMICfi ? global.PMICfi.shell() : "";
    var body;
    if (!first) body = demo + cfi + '<div data-vw="duration">' + page() + facts + "</div>";
    else body = demo + cfi + '<div data-vw="duration"><details class="fold" id="pi-info"><summary>Information intelligence and evidence</summary>' + first + '</details><details class="fold" id="pi-evidence"><summary>Method, evidence and technical records</summary>' + page().replace(/<h1>/g, "<h2>").replace(/<\/h1>/g, "</h2>") + facts + "</details></div>";
    if (!shown()) return body;
    var tabs = '<nav class="pv-tabs" role="tablist" aria-label="Predictive Intelligence views">' + VIEWS.map(function (v) { return '<button type="button" role="tab" class="pv-tab" data-pview="' + v[0] + '" aria-selected="' + (pview === v[0]) + '"><i>' + v[1] + "</i><span>" + v[2] + "</span></button>"; }).join("") + "</nav>";
    return tabs + '<div class="pmx-view" id="pmx-view" data-view="' + pview + '">' + body + "</div>";
  }
  doc.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("[data-pview]"); if (!b) return;
    pview = b.getAttribute("data-pview");
    doc.querySelectorAll("[data-pview]").forEach(function (x) { x.setAttribute("aria-selected", x.getAttribute("data-pview") === pview ? "true" : "false"); });
    var body = doc.getElementById("pmx-view"); if (body) body.setAttribute("data-view", pview);
    var t = doc.querySelector(".pv-tabs"); if (t && t.scrollIntoView) t.scrollIntoView({ block: "start" });
  });
  R.predictive = function () {
    var on = mode === "project";
    return '<div id="predictive-modes"><section class="basis-bar"><div><strong>Mode</strong><p>' + (on ? "Active project: computed schedule, cost and information rules. The trained research models are assessed below and none is applied to this project. The Activity Duration Estimation below is a separate demonstration." : "Research inference: historical research data, separate from the active project.") +
      '</p></div><div class="basis-switch" role="group" aria-label="Predictive Intelligence mode">' + button("project", "Active project") + button("research", "Research inference") + "</div></section>" +
      '<div id="predictive-research"' + (on ? " hidden" : "") + '><section class="panel"><header class="panel-head"><h2>Research inference</h2></header>' +
      '<p class="note">These results come from past research projects. They are not about the open project, and no programme, cost, finding or recovery option uses them.</p>' +
      '<div id="research-body">' + (on && view === "graphsage" ? "" : researchBody()) + "</div></section></div>" +
      '<div id="predictive-project"' + (on ? "" : " hidden") + ">" + projectPage() + "</div></div>";
  };
  function fill(id, html) { var n = doc.getElementById(id); if (n) n.innerHTML = html; }
  async function get(url) { try { var r = await global.fetch(url); return r.ok ? await r.json() : null; } catch (e) { return null; } }

  async function loadProject() {
    var at = shown();
    if (!at || (project && project.key === at.key)) return;
    var slot = project = { key: at.key, pending: true };
    var b = await get("/v1/ifc/projects/" + encodeURIComponent(at.project) + "/comparisons/" + encodeURIComponent(at.id) + "/predictive");
    if (project !== slot) return;
    project = { key: at.key, body: b && b.binding && b.binding.comparison_id === at.id && b.binding.project_id === at.project ? b : null };
    fill("predictive-facts", projectHtml()); fill("predictive-demo-body", demoBody());
  }
  function unmount() { var m = mounted; mounted = null; if (m) m.target.innerHTML = ""; }
  async function loadResearch() {
    if (!research) {
      var slot = research = { pending: true }, b = await get("/v1/research/predictive/status");
      if (research !== slot) return;
      research = { body: b };
      if (mode === "research") fill("research-state", researchHtml());
    }
    var target = doc.getElementById("research-observatory");
    if (mode !== "research" || !target || !research.body || research.failed || research.body.observatory.status !== "READY" || (mounted && mounted.target === target)) return;
    unmount();
    // The original page in its own frame: its styles and scripts cannot mix with the application. The host script is added to the page; the files stay as delivered.
    var mine = mounted = { target: target }, frame = doc.createElement("iframe");
    frame.id = "observatory-frame"; frame.title = "Original Intelligence Observatory"; frame.setAttribute("sandbox", "allow-scripts allow-same-origin"); frame.allow = "fullscreen";
    frame.onload = function () {
      if (mounted !== mine) return;
      var page = frame.contentDocument, s = page && page.getElementById("net-canvas") ? page.createElement("script") : null;
      var fail = function () { if (mounted !== mine) return; unmount(); research.failed = "OBSERVATORY_LOAD_FAILED"; fill("research-state", researchHtml()); };
      if (!s) return fail();
      s.src = "/js/observatory_host.js"; s.onerror = fail;
      s.onload = function () { var r = frame.contentWindow.PMI_R2; if (!r || !r.view) fail(); };
      page.body.appendChild(s);
    };
    frame.src = research.body.observatory.entry;
    target.appendChild(frame);
  }
  function refresh() {
    if (mounted && !doc.body.contains(mounted.target)) unmount();
    if (!doc.getElementById("predictive-modes")) return;
    if (mode === "project") { loadProject(); if (global.PMICfi && shown()) global.PMICfi.mount(shown()); } else loadResearch();
  }
  function choose(next) {
    mode = next;
    if (next === "project") unmount(); else if (research && !research.pending) research = null; // read the delivery state again each time
    var root = doc.getElementById("predictive-modes");
    if (root) root.outerHTML = R.predictive();
    refresh();
    var b = doc.querySelector('[data-predictive-mode="' + next + '"]');
    if (b) b.focus();
  }
  function chooseView(next) {
    if (next === view || mode !== "research") return;
    view = next; unmount();
    fill("research-body", researchBody());
    refresh();
    var b = doc.querySelector('[data-research-view="' + next + '"]');
    if (b) b.focus();
  }
  R.predictiveModes = { choose: choose, chooseView: chooseView, reset: function () { view = "observatory"; if (mode !== "project") { mode = "project"; unmount(); } }, refresh: refresh, mode: function () { return mode; } };
  doc.addEventListener("click", function (e) { var b = e.target && e.target.closest && e.target.closest("[data-predictive-mode]"); if (b) choose(b.getAttribute("data-predictive-mode")); var v = e.target && e.target.closest && e.target.closest("[data-research-view]"); if (v) chooseView(v.getAttribute("data-research-view")); });
  doc.addEventListener("DOMContentLoaded", function () {
    var w = doc.getElementById("workspace");
    if (w && global.MutationObserver) new global.MutationObserver(refresh).observe(w, { childList: true });
    refresh();
  });
})(window);
