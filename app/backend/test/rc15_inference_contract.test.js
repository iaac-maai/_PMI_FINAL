"use strict";
// RC15: preservation of the inference locks, and a conformance check for a model package once its owner delivers it. Nothing here runs a model.
const test = require("node:test"), assert = require("node:assert/strict"), path = require("node:path");
const ri = require(path.join(__dirname, "..", "src", "research_inference.js"));
const call = function (url, method, body) {
  return new Promise(function (resolve) {
    const req = { method: method, resume() {}, on(e, cb) { if (e === "data" && body !== undefined) setImmediate(function () { cb(Buffer.from(body)); }); if (e === "end") setImmediate(function () { setImmediate(cb); }); } };
    const handled = ri.handle(req, { writeHead() {}, end() {} }, url, null, function (r, status, b) { resolve({ handled: true, out: { status: status, body: b } }); });
    if (!handled) resolve({ handled: false });
  });
};
test("without PMI_SYN03_DIR both models stay refused with OWNER_EXECUTION_NOT_CONFIGURED on evaluate and inspect", async function () {
  delete process.env.PMI_SYN03_DIR; delete process.env.PMI_DURATION_V1_DIR;
  for (const m of ["historical-duration-v1", "syn-03"]) for (const a of ["evaluate", "inspect"]) {
    const r = await call("/v1/research/predictive/models/" + m + "/" + a, "POST");
    assert.equal(r.handled, true); assert.equal(r.out.status, 503); assert.equal(r.out.body.reason_code, "OWNER_EXECUTION_NOT_CONFIGURED"); assert.equal(r.out.body.value, null);
  }
});
test("the protected data files are never served", async function () {
  for (const f of ["data/model.js", "data/ood_policy.js", "data/examples.js"]) {
    const r = await call("/pmi-observatory/" + f, "GET"); assert.equal(r.out.status, 503); assert.equal(r.out.body.reason_code, "PROTECTED_DATA_NOT_AVAILABLE");
  }
});
// Reply contract of coordination\PREDICTIVE_INFERENCE_CONTRACT.md (rows 7 and 8). Used on a package's reference replies; skipped until a package directory is named.
function checkReply(r) {
  assert.ok(["ok", "withheld"].includes(r.status), "status ok or withheld");
  for (const k of ["model_id", "input_sha256", "qualification", "limitations", "project_applicable"]) assert.ok(k in r, "reply carries " + k);
  assert.match(r.input_sha256, /^[0-9a-f]{64}$/);
  if (r.status === "ok") { assert.ok(Number.isFinite(r.value), "a numeric value"); assert.ok(r.unit && r.unit !== "UNVERIFIED", "a verified unit"); assert.ok("baseline_results" in r, "baseline results beside it"); }
  else { assert.equal(r.value, null); assert.ok(Array.isArray(r.failed_rules) && r.failed_rules.length > 0, "withheld names the failed rules"); }
}
test("a delivered package's reference replies meet the contract (skipped until PMI_INFERENCE_PACKAGE_DIR is set)", { skip: !process.env.PMI_INFERENCE_PACKAGE_DIR }, function () {
  const fs = require("node:fs"), dir = process.env.PMI_INFERENCE_PACKAGE_DIR, ref = JSON.parse(fs.readFileSync(path.join(dir, "reference_replies.json"), "utf8"));
  assert.ok(ref.accepted.length >= 3 && ref.withheld.length >= 3, "at least three accepted and three withheld cases");
  ref.accepted.concat(ref.withheld).forEach(checkReply);
});

// SYN-03: Ahmed's package, run unchanged from its pinned files. These tests run the real forward pass; they do not compare with PyTorch (the reference arrays were not transferred).
const PKG = path.join(__dirname, "..", "..", "inference", "syn03"), SYN = "/v1/research/predictive/models/syn-03/";
const withPkg = async function (dir, fn) { const old = process.env.PMI_SYN03_DIR; process.env.PMI_SYN03_DIR = dir; try { await fn(); } finally { if (old === undefined) delete process.env.PMI_SYN03_DIR; else process.env.PMI_SYN03_DIR = old; } };
test("SYN-03: a configured, byte-identical package answers; the other model and unrelated files stay locked", { skip: !require("node:fs").existsSync(require("node:path").join(PKG, "fitted-models.json")) && "protected SYN-03 artifacts are not published" }, async function () {
  await withPkg(PKG, async function () {
    const r = await call(SYN + "evaluate", "POST", JSON.stringify({ fixture_id: "validation-000", node_index: 0 }));
    assert.equal(r.out.status, 200); assert.equal(r.out.body.status, "ok"); assert.equal(r.out.body.qualification, "synthetic_research_only"); assert.equal(r.out.body.unit, "m3");
    assert.equal(r.out.body.project_applicable, false); assert.equal(r.out.body.jury_display, false, "jury display is off unless the host sets it");
    for (const v of ["mlp", "sage", "sage_no_edges", "sage_shuffled"]) { assert.ok(Number.isFinite(r.out.body.predictions[v].ensemble_m3), v); assert.deepEqual(Object.keys(r.out.body.predictions[v].by_seed_m3), ["31", "47", "59"]); }
    const d = await call("/v1/research/predictive/models/historical-duration-v1/evaluate", "POST", "{}");
    assert.equal(d.out.status, 503); assert.equal(d.out.body.reason_code, "OWNER_EXECUTION_NOT_CONFIGURED");
  });
});
test("SYN-03: outside the training marginals, bad requests and unknown fixtures are withheld with no number", { skip: !require("node:fs").existsSync(require("node:path").join(PKG, "fitted-models.json")) && "protected SYN-03 artifacts are not published" }, async function () {
  await withPkg(PKG, async function () {
    const ok = { span_m: 5, depth_m: 0.55, design_indicator: 0.2, class: "beam" };
    const w = async function (b) { const r = await call(SYN + "evaluate", "POST", JSON.stringify(b)); assert.equal(r.out.body.status, "withheld"); assert.equal(r.out.body.value, null); assert.equal(r.out.body.predictions, undefined); return r.out.body.reason; };
    assert.equal(await w({ fixture_id: "validation-000", node_index: 0, edit: Object.assign({}, ok, { span_m: 500 }) }), "out_of_training_bounds");
    assert.equal(await w({ fixture_id: "nope", node_index: 0 }), "unknown_fixture");
    assert.equal(await w({ fixture_id: "validation-000", node_index: 99 }), "invalid_request");
    assert.equal(await w({ fixture_id: "validation-000", node_index: 0, edit: Object.assign({}, ok, { class: "roof" }) }), "invalid_input");
    const e = await call(SYN + "evaluate", "POST", JSON.stringify({ fixture_id: "validation-000", node_index: 0, edit: ok })); assert.equal(e.out.body.status, "ok");
  });
});
test("SYN-03: one changed byte in any pinned file refuses everything", { skip: !require("node:fs").existsSync(require("node:path").join(PKG, "fitted-models.json")) && "protected SYN-03 artifacts are not published" }, async function () {
  const fs = require("node:fs"), os = require("node:os"), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "syn3-"));
  try {
    for (const n of fs.readdirSync(PKG)) fs.copyFileSync(path.join(PKG, n), path.join(tmp, n));
    fs.appendFileSync(path.join(tmp, "aggregate-evidence.json"), " ");
    await withPkg(tmp, async function () { const r = await call(SYN + "evaluate", "POST", JSON.stringify({ fixture_id: "validation-000", node_index: 0 })); assert.equal(r.out.status, 503); assert.equal(r.out.body.reason_code, "SYN03_FILE_IDENTITY_MISMATCH"); assert.equal(r.out.body.value, null); });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test("SYN-03: inspect names the identities and carries no weights", { skip: !require("node:fs").existsSync(require("node:path").join(PKG, "fitted-models.json")) && "protected SYN-03 artifacts are not published" }, async function () {
  await withPkg(PKG, async function () {
    const r = await call(SYN + "inspect", "POST"); assert.equal(r.out.status, 200); const t = JSON.stringify(r.out.body);
    assert.ok(t.includes("179c2a1f2ba482acaa6ccec02a0b04160f92e2736e4b1508dfe1074df00c0529")); assert.ok(!/"weight"|"bias"|"layers"/.test(t)); assert.equal(r.out.body.owner_recorded_verification.failures, 0);
  });
});
// Duration V1 (owner's Delivery A exports, hash-pinned). Real forward pass; expected values come from the owner's original-model references.
const fs = require("node:fs"), os = require("node:os");
const DUR = path.join(__dirname, "..", "..", "inference", "duration_v1");
const durCall = async function (a, body) { process.env.PMI_DURATION_V1_DIR = DUR; try { return await call("/v1/research/predictive/models/historical-duration-v1/" + a, "POST", body); } finally { delete process.env.PMI_DURATION_V1_DIR; } };
test("Duration V1: 143 reference comparisons within the declared tolerances, gate decisions equal the owner's", { skip: !fs.existsSync(DUR) }, function () {
  process.env.PMI_DURATION_V1_DIR = DUR;
  try { const v = require("../src/research_duration.js").verifyReferences(); assert.equal(v.ok, true); assert.equal(v.comparisons, 143); assert.equal(v.outside_tolerance, 0); assert.deepEqual(v.gate_status_mismatch, []); } finally { delete process.env.PMI_DURATION_V1_DIR; }
});
test("Duration V1: labelled output only inside the gate; missing, out-of-range and unknown inputs are withheld with no number", { skip: !fs.existsSync(DUR) }, async function () {
  const ok = (await durCall("evaluate", JSON.stringify({ fixture_id: "SYN-01" }))).out.body;
  assert.equal(ok.status, "ok"); assert.equal(ok.project_applicable, false); assert.equal(ok.withheld_for_malaga, true); assert.equal(ok.jury_display, false);
  assert.deepEqual(Object.keys(ok.predictions), ["mlp", "ridge", "mean"]); assert.match(ok.unit, /UNVERIFIED/); assert.ok(ok.labels.includes("Ridge baseline was not beaten."));
  for (const b of [{ fixture_id: "SYN-OOD-01" }, { fixture_id: "SYN-OOD-02" }, { fixture_id: "SYN-MISSING-01" }, { fixture_id: "nope" }, { inputs: { AreaSite: 1 } }, {}]) {
    const w = (await durCall("evaluate", JSON.stringify(b))).out.body; assert.equal(w.status, "withheld"); assert.equal(w.value, null); assert.equal(w.predictions, undefined); assert.ok(w.failed_rules.length > 0);
  }
  const i = (await durCall("inspect")).out.body; assert.equal(i.status, "ok"); assert.ok(!JSON.stringify(i).match(/"weight"|"coef"|"intercept"/));
});
test("Duration V1: one changed byte or a missing file stops execution", { skip: !fs.existsSync(DUR) }, async function () {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "dur-")); for (const f of fs.readdirSync(DUR)) fs.copyFileSync(path.join(DUR, f), path.join(t, f));
  fs.appendFileSync(path.join(t, "baselines.json"), " "); process.env.PMI_DURATION_V1_DIR = t;
  try { const r = await call("/v1/research/predictive/models/historical-duration-v1/evaluate", "POST", "{}"); assert.equal(r.out.status, 503); assert.equal(r.out.body.reason_code, "DURATION_V1_FILE_IDENTITY_MISMATCH"); fs.unlinkSync(path.join(t, "model.json")); const m = await call("/v1/research/predictive/models/historical-duration-v1/inspect", "POST"); assert.equal(m.out.body.reason_code, "DURATION_V1_FILE_MISSING"); } finally { delete process.env.PMI_DURATION_V1_DIR; fs.rmSync(t, { recursive: true, force: true }); }
});
