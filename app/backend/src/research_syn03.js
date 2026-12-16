"use strict";
// SYN-03 (MLP, GraphSAGE, no-edge and shuffled-edge controls): Ahmed Belahcen's existing trained, verified C02-R2 implementation, run unchanged.
// The fitted parameters, the forward pass (inference.js) and the component (component.js) are used exactly as delivered, and only when every file matches
// the SHA-256 pinned here (identities of Appendix S, W10 to W13, and of PACKAGE_SHA256SUMS.txt). Synthetic research data only: the result never enters a
// project, schedule, cost, finding or recovery option. No weight is ever sent to the browser. Not configured (no PMI_SYN03_DIR) or any mismatch: refused.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const PINS = {
  "fitted-models.json": "179c2a1f2ba482acaa6ccec02a0b04160f92e2736e4b1508dfe1074df00c0529",
  "development-fixtures.json": "a9dd0ea757d96132e37838ef3511dfdab1cfb92a2009a27716f7a5c18c95f4d2",
  "inference.js": "fa368b4aca69fddf6acf33e05ca7563cd6d8d031d4647482c88e60116e6d90c1",
  "component.js": "eaae5908870104f28c90a7e3fa25c51c0c8a89a62f23c4f0dee7d347bf1ecf59",
  "schema.json": "75bec89a4550fc54a3b844539cb2afd1d8bd7793d020db803b5a16cccd7b5788",
  "aggregate-evidence.json": "bdc411716953b43ec5c6d31045a9f2de498bb7ef49f66d5c65923e1380732c91",
  "verification-report.json": "a1fb7a32842306727261952af786d8f86a1b1ff8e5cffee5a5d786ac8caef9f0"
};
const MODEL = "syn-03";
let cache = null;
function load() {
  const dir = process.env.PMI_SYN03_DIR;
  if (!dir) return { ok: false, reason_code: "OWNER_EXECUTION_NOT_CONFIGURED" };
  const bytes = {};
  for (const n of Object.keys(PINS)) {
    let b; try { b = fs.readFileSync(path.join(dir, n)); } catch (e) { return { ok: false, reason_code: "SYN03_FILE_MISSING" }; }
    if (crypto.createHash("sha256").update(b).digest("hex") !== PINS[n]) return { ok: false, reason_code: "SYN03_FILE_IDENTITY_MISMATCH" };
    bytes[n] = b;
  }
  const key = Object.values(PINS).join("");
  if (cache && cache.key === key && cache.dir === dir) return cache.value;
  let value;
  try {
    const fitted = JSON.parse(bytes["fitted-models.json"].toString("utf8")), fixtures = JSON.parse(bytes["development-fixtures.json"].toString("utf8")),
      evidence = JSON.parse(bytes["aggregate-evidence.json"].toString("utf8")), report = JSON.parse(bytes["verification-report.json"].toString("utf8"));
    const forward = require(path.resolve(dir, "inference.js")).neuralForward, component = require(path.resolve(dir, "component.js"));
    const syn = component.createSyn03(fitted, fixtures, forward, evidence.provenance);
    value = { ok: true, predict: syn.predict, fixtures: fixtures.map(function (f) { return f.fixture_id; }), evidence: evidence, report: report };
  } catch (e) { value = { ok: false, reason_code: "SYN03_COMPONENT_REFUSED" }; }
  cache = { key: key, dir: dir, value: value };
  return value;
}
// Jury display needs the rights holders' release for display on this device and audience: off unless the host sets PMI_SYN03_JURY_DISPLAY=1.
const juryDisplay = function () { return process.env.PMI_SYN03_JURY_DISPLAY === "1"; };
function status() {
  const l = load();
  if (!l.ok) return { model_id: MODEL, inference: "UNAVAILABLE", reason_code: l.reason_code };
  return { model_id: MODEL, inference: "RESEARCH_ONLY_AVAILABLE", reason_code: null, qualification: "synthetic_research_only", fixtures: l.fixtures, jury_display: juryDisplay(),
    variants: ["mlp", "sage", "sage_no_edges", "sage_shuffled"] };
}
function inspect() {
  const l = load();
  if (!l.ok) return { status: 503, body: { status: "unavailable", reason_code: l.reason_code, value: null } };
  const p = l.report.fixed_fixture_parity;
  return { status: 200, body: { status: "ok", model_id: MODEL, qualification: "synthetic_research_only", jury_display: juryDisplay(), project_applicable: false, files: PINS,
    fixtures: l.fixtures, variants: ["mlp", "sage", "sage_no_edges", "sage_shuffled"], seeds: [31, 47, 59],
    owner_recorded_verification: { comparisons: p.comparisons, failures: p.failures, absolute_tolerance_m3: p.absolute_tolerance_m3, relative_tolerance: p.relative_tolerance,
      note: "Recorded by the owner against saved PyTorch values. The reference arrays are not part of the transfer and were not reproduced here." },
    limitations: "Synthetic generator only. Bounds are marginal and do not establish joint or real-project applicability. No output is a qualified engineering, scheduling, costing or decision result." } };
}
// POST body: { fixture_id, node_index } or { fixture_id, node_index, edit: { span_m, depth_m, design_indicator, class } }.
function evaluate(raw) {
  const l = load();
  if (!l.ok) return { status: 503, body: { status: "unavailable", reason_code: l.reason_code, value: null } };
  let req; try { req = JSON.parse(raw); } catch (e) { req = null; }
  const r = l.predict(req);
  const sha = crypto.createHash("sha256").update(JSON.stringify(req)).digest("hex");
  const body = Object.assign({ model_id: MODEL, input_sha256: sha, project_applicable: false, jury_display: juryDisplay(), engine: "inference.js " + PINS["inference.js"].slice(0, 12) }, r);
  if (r.status === "withheld") { body.value = null; body.failed_rules = [r.reason]; }
  return { status: 200, body: body };
}
module.exports = { status, inspect, evaluate, PINS };
