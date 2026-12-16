"use strict";
// Historical Duration V1: the owner's original trained 9-16-8-1 MLP with its Ridge and Mean baselines, run as a plain forward pass from the
// owner's exact Delivery A numerical exports (hash-pinned, never refitted, never modified). Whole-project research regression only: ProjDura's
// unit is UNVERIFIED, no output is a forecast or an activity duration, nothing here is read by any project, schedule, cost or MALAGA path.
// Not configured (no PMI_DURATION_V1_DIR) or any identity mismatch: refused. No parameter is ever sent to the browser.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const PINS = {
  "model.json": "a2eabb56df383ba2aa992558268ca5b3b1753eb834bd7b279aad8f1de38ae33d",
  "preprocessing.json": "bbdf2044127b949a838a4c04690c551c9f610841b68393c9e2cf820ea692fcb0",
  "baselines.json": "c95e7dadd9c6338c204a4413ce77e8c37c07d09169aa57e6ccb4bb708fc34fb1",
  "fixtures.json": "c0ef9a73e6ef133462cc0de4d61fb8a029b8067cc3b0a8e6611ed8f37e9b0fc4"
};
const MODEL = "historical-duration-v1";
const LABELS = ["Research output, not a forecast.", "Unit unverified.", "Whole-project regression only.", "Ridge baseline was not beaten."];
const WHOLE = ["TowerNum", "TowerFlr", "BasementNum", "UnitNum"];
let cache = null;
function load() {
  const dir = process.env.PMI_DURATION_V1_DIR;
  if (!dir) return { ok: false, reason_code: "OWNER_EXECUTION_NOT_CONFIGURED" };
  const bytes = {};
  for (const n of Object.keys(PINS)) {
    let b; try { b = fs.readFileSync(path.join(dir, n)); } catch (e) { return { ok: false, reason_code: "DURATION_V1_FILE_MISSING" }; }
    if (crypto.createHash("sha256").update(b).digest("hex") !== PINS[n]) return { ok: false, reason_code: "DURATION_V1_FILE_IDENTITY_MISMATCH" };
    bytes[n] = b;
  }
  const key = Object.values(PINS).join("");
  if (cache && cache.key === key && cache.dir === dir) return cache.value;
  let value;
  try {
    const m = JSON.parse(bytes["model.json"].toString("utf8")), p = JSON.parse(bytes["preprocessing.json"].toString("utf8")),
      b = JSON.parse(bytes["baselines.json"].toString("utf8")), f = JSON.parse(bytes["fixtures.json"].toString("utf8"));
    const names = m.features_in_order;
    if (names.length !== 9 || JSON.stringify(names) !== JSON.stringify(p.features_in_order)) throw new Error("contract");
    const layers = m.architecture.layers.map(function (l) { return { W: l.weight, b: l.bias, relu: l.activation_after_layer !== "none" && l.activation_after_layer !== "identity" && l.activation_after_layer !== null }; });
    if (layers.length !== 3 || layers[0].W[0].length !== 9 || layers[2].W.length !== 1) throw new Error("architecture");
    layers[2].relu = false;
    value = { ok: true, names: names, imp: p.imputer.statistics, mean: p.feature_scaler.mean, scale: p.feature_scaler.scale, layers: layers,
      tmean: m.target_inverse_transform.mean, tscale: m.target_inverse_transform.scale, coef: b.ridge.coef, icpt: b.ridge.intercept, cst: b.mean.constant, fixtures: f.fixtures, tolerances: f.summary.tolerances_declared_before_evaluation };
  } catch (e) { value = { ok: false, reason_code: "DURATION_V1_COMPONENT_REFUSED" }; }
  cache = { key: key, dir: dir, value: value };
  return value;
}
const dot = function (r, x) { let s = 0; for (let i = 0; i < r.length; i++) s += r[i] * x[i]; return s; };
// Plain float64 forward pass. Inputs are the nine raw numbers in the contract order. Missing inputs are never imputed by the caller path.
function forward(l, raw) {
  const x = raw.map(function (v, i) { return (v - l.mean[i]) / l.scale[i]; });
  let a = x;
  for (const L of l.layers) { const z = L.W.map(function (r, j) { return dot(r, a) + L.b[j]; }); a = L.relu ? z.map(function (v) { return Math.max(v, 0); }) : z; }
  return { x: x, z3: a[0], mlp: a[0] * l.tscale + l.tmean, ridge: dot(l.coef, x) + l.icpt, mean: l.cst };
}
// Applicability gate R2-OOD-1 (a clean-room recreation by the owner, not the original safeguard). In-range is not validated and not physically feasible.
function gate(l, raw, x) {
  const f = [], I = function (n) { return l.names.indexOf(n); };
  if (!raw.every(function (v) { return typeof v === "number" && isFinite(v); })) return ["R1_missing_or_not_finite"];
  if (!raw.every(function (v) { return v >= 0; })) f.push("R2_negative");
  if (!WHOLE.every(function (n) { return Number.isInteger(raw[I(n)]); })) f.push("R3_not_whole_number");
  const rg = function (n, lo, hi, id) { const v = raw[I(n)]; if (v < lo || v > hi) f.push(id); };
  rg("TowerFlr", 11, 33, "R4_TowerFlr_out_of_range"); rg("TowerNum", 1, 5, "R5_TowerNum_out_of_range"); rg("UnitNum", 11, 555, "R6_UnitNum_out_of_range"); rg("BuiltArea", 3450, 127535, "R7_BuiltArea_out_of_range");
  if (!x.every(function (v) { return Math.abs(v) <= 3; })) f.push("R8_standardized_beyond_3");
  return f;
}
const juryDisplay = function () { return process.env.PMI_DURATION_V1_JURY_DISPLAY === "1"; };
function status() {
  const l = load();
  if (!l.ok) return { model_id: MODEL, inference: "UNAVAILABLE", reason_code: l.reason_code };
  return { model_id: MODEL, inference: "RESEARCH_ONLY_AVAILABLE", reason_code: null, qualification: "whole_project_research_regression", features: l.names, fixtures: l.fixtures.map(function (f) { return f.fixture_id; }),
    labels: LABELS, jury_display: juryDisplay(), withheld_for_malaga: true };
}
function inspect() {
  const l = load();
  if (!l.ok) return { status: 503, body: { status: "unavailable", reason_code: l.reason_code, value: null } };
  return { status: 200, body: { status: "ok", model_id: MODEL, qualification: "whole_project_research_regression", jury_display: juryDisplay(), project_applicable: false, withheld_for_malaga: true, files: PINS, features: l.names,
    labels: LABELS, fixtures: l.fixtures.map(function (f) { return f.fixture_id; }),
    limitations: "ProjDura physical unit unverified. Whole-project research regression, not an activity-duration estimator. Held-out (single split) and repeated cross-validation results differ and both apply. The Ridge baseline was not beaten in later cross-validation. Dataset: transcribed from a probable source (Mendeley Data DOI 10.17632/9g5ntn3n4f.1, reported CC BY 4.0); licence applicability to the transcription and to derived artifacts is not established. No output feeds schedule, cost or project-duration decisions." } };
}
// POST body: { fixture_id } for a synthetic reference input, or { inputs: { AreaSite: n, ... nine numbers } }.
function evaluate(rawBody) {
  const l = load();
  if (!l.ok) return { status: 503, body: { status: "unavailable", reason_code: l.reason_code, value: null } };
  let req; try { req = JSON.parse(rawBody); } catch (e) { req = null; }
  const sha = crypto.createHash("sha256").update(JSON.stringify(req)).digest("hex");
  const base = { model_id: MODEL, input_sha256: sha, project_applicable: false, withheld_for_malaga: true, jury_display: juryDisplay(), labels: LABELS, unit: "ProjDura source units (UNVERIFIED; not days or hours)" };
  const out = function (r) { return { status: 200, body: Object.assign(base, r, r.status === "withheld" ? { value: null } : {}) }; };
  if (!req || typeof req !== "object") return out({ status: "withheld", failed_rules: ["REQUEST_NOT_JSON_OBJECT"] });
  let raw;
  if (typeof req.fixture_id === "string") { const f = l.fixtures.find(function (q) { return q.fixture_id === req.fixture_id; }); if (!f) return out({ status: "withheld", failed_rules: ["UNKNOWN_FIXTURE"] }); raw = f.input_raw.slice(); base.fixture_id = f.fixture_id; }
  else if (req.inputs && typeof req.inputs === "object") raw = l.names.map(function (n) { return req.inputs[n]; });
  else return out({ status: "withheld", failed_rules: ["NO_INPUT"] });
  if (!raw.every(function (v) { return typeof v === "number" && isFinite(v); })) return out({ status: "withheld", failed_rules: ["R1_missing_or_not_finite"] });
  const r = forward(l, raw), fails = gate(l, raw, r.x);
  if (fails.length) return out({ status: "withheld", failed_rules: fails });
  return out({ status: "ok", predictions: { mlp: r.mlp, ridge: r.ridge, mean: r.mean }, applicability: "Inside the owner's demonstration ranges (R2-OOD-1). This gives no validity, no physical feasibility and no real-project applicability." });
}
// Reference verification against the owner's 11 synthetic fixtures (expected values produced by the original PyTorch/sklearn models). Aggregates only.
function verifyReferences() {
  const l = load(); if (!l.ok) return { ok: false, reason_code: l.reason_code };
  const t = l.tolerances; let n = 0, bad = 0; const mx = { mlp: 0, ridge: 0, mean: 0, z3: 0, x: 0 }, gateMismatch = [];
  for (const f of l.fixtures) {
    const r = forward(l, f.input_imputed), up = function (k, a, b, ta, tr) { const d = Math.abs(a - b); mx[k] = Math.max(mx[k], d); n++; if (d > ta + (tr || 0) * Math.abs(b)) bad++; };
    r.x.forEach(function (v, i) { up("x", v, f.input_standardized[i], t.preprocess_abs); });
    up("z3", r.z3, f.z3_raw_network_output, t.layer_abs, t.layer_rel);
    up("mlp", r.mlp, f.mlp_output_ProjDura_source_units_UNVERIFIED, t.output_abs, t.output_rel);
    up("ridge", r.ridge, f.ridge_output_ProjDura_source_units_UNVERIFIED, t.ridge_abs);
    up("mean", r.mean, f.mean_baseline_ProjDura_source_units_UNVERIFIED, t.mean_abs);
    const g = gate(l, f.input_raw.every(function (v) { return typeof v === "number"; }) ? f.input_raw : [NaN], r.x), ex = (f.applicability_failed_rules || []).length;
    if ((g.length === 0) !== (ex === 0)) gateMismatch.push(f.fixture_id);
  }
  return { ok: true, fixtures: l.fixtures.length, comparisons: n, outside_tolerance: bad, max_abs_diff: mx, gate_status_mismatch: gateMismatch };
}
module.exports = { status, inspect, evaluate, verifyReferences, forward, PINS };
