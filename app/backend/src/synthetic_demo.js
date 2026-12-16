"use strict";
/* Synthetic predictive demonstration. Its own identity: pmi-synthetic-activity-duration-demo-v1, trained only on generated data (rc15/predictive_v3).
 * Display only. Nothing here is read by the programme, cost, findings or recovery modules. */
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const LABEL = "SYNTHETIC RESEARCH DEMONSTRATION — NOT VALIDATED ON REAL CONSTRUCTION DATA";
const DIR = function () { return process.env.PMI_SYNTHETIC_DEMO_DIR || path.resolve(__dirname, "..", "..", "..", "..", "predictive_v3"); };
const MODEL_SHA256 = "01cfc0050dc275eada0dcc01162bb76d208afcb60c2083ad81ce757400189163";
let cache = null;
function load() {
  if (cache) return cache;
  try {
    const b = fs.readFileSync(path.join(DIR(), "synthetic_demo_model.json")), sha = crypto.createHash("sha256").update(b).digest("hex");
    if (sha !== MODEL_SHA256) return (cache = { ok: false, reason_code: "SYNTHETIC_MODEL_IDENTITY_MISMATCH" });
    return (cache = { ok: true, m: JSON.parse(b.toString("utf8")) });
  } catch (e) { return (cache = { ok: false, reason_code: "SYNTHETIC_MODEL_MISSING" }); }
}
function forward(M, r) {
  const f = M.model.features, x = {}; f.forEach(function (n) { x[n] = 0; });
  x.log_volume = Math.log(r.volume_m3); x.log_crew = Math.log(r.crew); x.log_vibrators = Math.log(r.vibrators); x.log_dim = Math.log(r.element_dim_m); x.level = r.level;
  x["type_" + r.type] = 1; x.method_crane_skip = r.method === "crane_skip" ? 1 : 0;
  let z = M.model.intercept; f.forEach(function (n, i) { z += ((x[n] - M.model.standardization.mean[i]) / M.model.standardization.sd[i]) * M.model.weights[i]; });
  return Math.exp(z);
}
function assumed(M, r) { const g = M.generation_assumptions, a = g.base_productivity_m3_per_crew_hour_at_8_labour_pump[r.type] * g.method_factor[r.method] * (r.crew / 8); return Math.max(r.volume_m3 / a / 8, 0.05); }
const r2 = function (v) { return Math.round(v * 100) / 100; };
const DEFAULTS = { crew: 8, vibrators: 2, method: "pump", volume: 1 };
function options(o) {
  const q = Object.assign({}, DEFAULTS), M0 = o || {}, _ = Object.keys(M0).forEach(function (k) { if (M0[k] !== undefined && M0[k] !== "") q[k] = M0[k]; }), M = load(), ap = M.ok ? M.m.applicability : null;
  q.crew = Number(q.crew); q.vibrators = Number(q.vibrators); q.volume = Number(q.volume);
  if (!ap || !Number.isInteger(q.crew) || q.crew < ap.crew[0] || q.crew > ap.crew[1] || !Number.isInteger(q.vibrators) || q.vibrators < ap.vibrators[0] || q.vibrators > ap.vibrators[1] ||
    ap.methods.indexOf(q.method) < 0 || !(q.volume >= 0.5 && q.volume <= 2)) return null;
  return q;
}
function build(rows, opts) {
  const L = load();
  if (!L.ok) return { available: false, label: LABEL, reason_code: L.reason_code };
  const M = L.m, ap = M.applicability, sc = options(opts);
  if (!sc) return { available: false, label: LABEL, reason_code: "SCENARIO_OUT_OF_RANGE" };
  if (!rows || !rows.length) return { available: false, label: LABEL, reason_code: "PROGRAMME_NOT_GENERATED" };
  const act = rows.filter(function (a) { return ap.types.indexOf(a.element_category) >= 0 && Number.isFinite(a.concrete_volume_m3) && a.concrete_volume_m3 > 0; }).map(function (a) {
    const m = /(\d+)/.exec(String(a.storey || "")); const d = ap.element_dim_m[a.element_category];
    return { activity_id: a.activity_id, name: a.activity_name, elements: a.elements, material: a.material, type: a.element_category, storey: a.storey, volume_m3: a.concrete_volume_m3, level: m ? Math.min(+m[1], ap.level[1]) : 0, element_dim_m: (d[0] + d[1]) / 2, cpm_planned_working_days: a.planned_working_days };
  });
  const asm = { method: sc.method, crew: sc.crew, vibrators: sc.vibrators };
  const eval1 = function (a, o) { const r = Object.assign({}, a, { volume_m3: a.volume_m3 * o.v, crew: o.crew, vibrators: o.vib !== undefined ? o.vib : asm.vibrators, method: o.method }); return { pred: forward(M, r), assumed: assumed(M, r), inside: r.volume_m3 >= ap.volume_m3[0] && r.volume_m3 <= ap.volume_m3[1] }; };
  const rowsOut = act.map(function (a) {
    const e = eval1(a, { v: sc.volume, crew: sc.crew, method: sc.method }), b = eval1(a, { v: 1, crew: DEFAULTS.crew, method: DEFAULTS.method, vib: DEFAULTS.vibrators });
    return { activity_id: a.activity_id, name: a.name, elements: a.elements, material: a.material, type: a.type, storey: a.storey, volume_m3: r2(a.volume_m3 * sc.volume), level: a.level, element_dim_m: r2(a.element_dim_m), crew: sc.crew, vibrators: sc.vibrators, method: sc.method,
      status: e.inside ? "ESTIMATED" : "OUTSIDE_MODEL_RANGE", illustrative_days: e.inside ? r2(e.pred) : null, default_scenario_days: r2(b.pred), assumed_days: r2(e.assumed), cpm_planned_working_days: a.cpm_planned_working_days, inside_synthetic_range: e.inside };
  });
  const grid = {}, CREW = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], VOL = [0.5, 0.8, 1, 1.2, 1.5, 2], METH = ["pump", "crane_skip"];
  CREW.forEach(function (cm) { METH.forEach(function (me) { VOL.forEach(function (vm) {
    const crew = cm, by = {}; let tot = 0, cd = 0;
    act.forEach(function (a) { const d = eval1(a, { v: vm, crew: crew, method: me }).pred; tot += d; cd += d * crew; by[a.type] = r2((by[a.type] || 0) + d); });
    grid[cm + "|" + me + "|" + vm] = { crew: crew, total_activity_days: r2(tot), crew_days: Math.round(cd), by_type: by };
  }); }); });
  const bt = {}; rowsOut.forEach(function (r) { const t = bt[r.type] || (bt[r.type] = { activities: 0, volume_m3: 0, illustrative_days: 0, assumed_days: 0, cpm_days: 0 }); t.activities++; t.volume_m3 += r.volume_m3; t.illustrative_days += r.illustrative_days || 0; t.assumed_days += r.assumed_days; t.cpm_days += r.cpm_planned_working_days || 0; });
  Object.keys(bt).forEach(function (k) { const t = bt[k]; ["volume_m3", "illustrative_days", "assumed_days", "cpm_days"].forEach(function (f) { t[f] = r2(t[f]); }); t.days_per_100_m3 = r2(t.illustrative_days / t.volume_m3 * 100); });
  const base = grid["8|pump|1"];
  return { available: true, label: LABEL, model_id: M.model_id, provenance: M.provenance, generation_assumptions: M.generation_assumptions, validation: M.validation, model_kind: M.model.kind,
    coefficient_per_unit_on_log_days: M.model.coefficient_per_unit_on_log_days,
    observed: { source: "MALAGA IFC and the generated programme", fields: ["activity id", "element category (IFC class)", "storey", "material", "concrete volume (IFC NetVolume)", "CPM planned working days (a deterministic calculation)"] },
    synthetic_assumptions: { crew_labour: asm.crew, vibrators: asm.vibrators, method: asm.method, element_dim_m: "mid-point of the synthetic range for each type", level: "parsed from the storey name", real_resources: "none observed; the programme's own crews are hypothetical" },
    unavailable: ["actual MALAGA durations", "observed productivity", "observed resources", "real construction measurements"],
    scenario: sc, defaults: DEFAULTS, activities: rowsOut, by_type: bt, grid: grid, grid_axes: { crew: CREW, method: METH, volume_multiplier: VOL },
    totals: { activities: act.length, illustrative_activity_days: r2(rowsOut.reduce(function (s, r) { return s + (r.illustrative_days || 0); }, 0)), default_scenario_activity_days: r2(rowsOut.reduce(function (s, r) { return s + r.default_scenario_days; }, 0)), assumed_activity_days: r2(rowsOut.reduce(function (s, r) { return s + r.assumed_days; }, 0)), cpm_activity_days: r2(rowsOut.reduce(function (s, r) { return s + (r.cpm_planned_working_days || 0); }, 0)), outside_synthetic_range: rowsOut.filter(function (r) { return !r.inside_synthetic_range; }).length,
      note: "Sums of activity durations, not a programme length." },
    isolation: { feeds_schedule: false, feeds_activity_durations: false, feeds_cost: false, feeds_critical_path: false, feeds_findings: false, feeds_recovery: false,
      note: "Illustrative decision-support only. The actual MALAGA programme, costs, critical path and recovery results come from deterministic calculation and are unchanged by this model." } };
}
module.exports = { build, options, load, forward, assumed, LABEL, MODEL_SHA256 };
