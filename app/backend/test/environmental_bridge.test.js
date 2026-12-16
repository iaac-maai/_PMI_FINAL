"use strict";
// Environmental bridge tests (Claude 11, R02). The engine is a TEST DOUBLE (test/fixtures/env_stub) that returns canned
// responses. It is not the E01 engine and performs no environmental calculation. CONTROLLED SYNTHETIC FIXTURE.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

const bridge = require(path.join(__dirname, "..", "src", "environmental_bridge.js"));
const { createBackend } = require(path.join(__dirname, "..", "server.js"));

const STUB_ROOT = path.join(__dirname, "fixtures", "env_stub");
const SYNTH_DATASET = path.join(__dirname, "fixtures", "env_dataset_synthetic.json");

function store() { return fs.mkdtempSync(path.join(os.tmpdir(), "env-r02-")); }

function opts(extra) {
  return Object.assign({
    packageRoot: STUB_ROOT,
    datasetPath: SYNTH_DATASET,
    datasetClass: "SYNTHETIC_TEST_ONLY",
    storeDir: store(),
  }, extra || {});
}

function request(projectId, overrides) {
  return Object.assign({
    schema_version: "1.0.0",
    project_id: projectId,
    baseline_revision_id: "REV-A",
    revised_revision_id: "REV-B",
    case_classification: "SYNTHETIC_ARITHMETIC_TEST",
    factor_dataset_id: "SYNTH-VALIDATION-R02",
    factor_dataset_version: "0.0.1",
  }, overrides || {});
}

function body(projectId, overrides) {
  return { evaluation_class: "CONTROLLED_SYNTHETIC_VALIDATION", request: request(projectId, overrides) };
}

test("package root without the engine is refused as incomplete, nothing substituted", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE"), opts({ packageRoot: fs.mkdtempSync(path.join(os.tmpdir(), "env-empty-root-")) })); // exists, but holds no engine
  assert.equal(out.httpStatus, 503);
  assert.equal(out.body.reason, "PACKAGE_INCOMPLETE");
  assert.equal(out.body.display_state, "NOT_AUTHORIZED");
});

test("no dataset configured is refused, client cannot supply one", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE"), opts({ datasetPath: null, datasetClass: null }));
  assert.equal(out.httpStatus, 503);
  assert.equal(out.body.reason, "DATASET_NOT_CONFIGURED");
});

test("undeclared dataset class is refused", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE"), opts({ datasetClass: "UNKNOWN" }));
  assert.equal(out.body.reason, "DATASET_CLASS_NOT_DECLARED");
});

test("synthetic file configured as sourced is refused", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE"), opts({ datasetClass: "SOURCE_BACKED" }));
  assert.equal(out.body.reason, "DATASET_CLASS_MISMATCH");
});

test("evaluation class must match the configured dataset class", async () => {
  const b = { evaluation_class: "PROJECT_DATA_UNQUALIFIED", request: request("STUB-COMPLETE") };
  const out = await bridge.runEnvironmentalAssessment(b, opts());
  assert.equal(out.httpStatus, 422);
  assert.match(out.body.errors[0], /requires a SOURCE_BACKED dataset/);
});

test("missing or unknown evaluation class is refused", async () => {
  const out = await bridge.runEnvironmentalAssessment({ request: request("STUB-COMPLETE") }, opts());
  assert.equal(out.httpStatus, 422);
  const out2 = await bridge.runEnvironmentalAssessment({ evaluation_class: "OTHER", request: request("STUB-COMPLETE") }, opts());
  assert.equal(out2.httpStatus, 422);
});

test("request must name the configured dataset id and version (explicit binding)", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE", { factor_dataset_version: "9.9.9" }), opts());
  assert.equal(out.httpStatus, 422);
  assert.match(out.body.errors[0], /must match the configured dataset/);
});

test("identical baseline and revised revision IDs are refused", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE", { revised_revision_id: "REV-A" }), opts());
  assert.equal(out.httpStatus, 422);
  assert.match(out.body.errors.join(" "), /must differ/);
});

test("complete comparable output is stored with identities and not display-authorized", async () => {
  const o = opts();
  const out = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE"), o);
  assert.equal(out.httpStatus, 200);
  assert.equal(out.body.stored, "new");
  const env = out.body.record.envelope;
  assert.equal(env.display_state, "NOT_AUTHORIZED");
  assert.equal(env.qualification_status, "NOT_QUALIFIED");
  assert.equal(env.dataset_identity.dataset_class, "SYNTHETIC_TEST_ONLY");
  assert.match(env.dataset_identity.sha256, /^[0-9a-f]{64}$/);
  assert.match(env.label, /SYNTHETIC VALIDATION/);
  assert.equal(env.engine_identity.assessment_id, "EIA-STUB-COMPLETE-0001");
  assert.equal(out.body.record.response.comparison.delta_kgco2e, 100);
});

test("identical resubmission is idempotent; differing content under the same id is a conflict", async () => {
  const o = opts();
  const first = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE"), o);
  const again = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE"), o);
  assert.equal(first.body.stored, "new");
  assert.equal(again.body.stored, "unchanged");
  // Same assessment_id, different envelope content (different request) must not overwrite.
  const file = path.join(o.storeDir, "EIA-STUB-COMPLETE-0001.json");
  const stored = JSON.parse(fs.readFileSync(file, "utf8"));
  stored.envelope.request_identity_sha256 = "0".repeat(64);
  fs.writeFileSync(file, JSON.stringify(stored), "utf8");
  const third = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE"), o);
  assert.equal(third.httpStatus, 409);
  assert.equal(third.body.reason, "ASSESSMENT_ID_CONFLICT");
});

test("partial output is stored with no delta", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-PARTIAL"), opts());
  assert.equal(out.httpStatus, 200);
  assert.equal(out.body.record.response.comparison.delta_kgco2e, null);
});

test("delta with non-complete status is refused as contract violation and nothing is stored", async () => {
  const o = opts();
  const out = await bridge.runEnvironmentalAssessment(body("STUB-CONTRADICTORY"), o);
  assert.equal(out.httpStatus, 500);
  assert.equal(out.body.status, "contract_violation");
  assert.equal(fs.existsSync(path.join(o.storeDir, "EIA-STUB-CONTRADICTORY-0001.json")), false);
});

test("engine input error maps to 422 INVALID_INPUT", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-UNKNOWN"), opts());
  assert.equal(out.httpStatus, 422);
  assert.equal(out.body.status, "invalid_input");
});

test("engine fault maps to 500 engine_error, never a partial result", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-RAISE"), opts());
  assert.equal(out.httpStatus, 500);
  assert.equal(out.body.status, "engine_error");
});

test("stored record can be read back read-only; malformed and unknown ids are refused", () => {
  const o = opts();
  return bridge.runEnvironmentalAssessment(body("STUB-COMPLETE"), o).then(function () {
    const got = bridge.readEnvironmentalAssessment("EIA-STUB-COMPLETE-0001", o);
    assert.equal(got.httpStatus, 200);
    assert.equal(bridge.readEnvironmentalAssessment("missing-id", o).httpStatus, 404);
    assert.equal(bridge.readEnvironmentalAssessment("../escape", o).httpStatus, 400);
  });
});

test("route: POST /v1/environmental/assess and GET by id over HTTP (stub engine via environment)", async () => {
  const dir = store();
  const saved = {};
  const keys = ["PMI_ENV_PACKAGE_ROOT", "PMI_ENV_DATASET_PATH", "PMI_ENV_DATASET_CLASS", "PMI_ENV_STORE_DIR"];
  keys.forEach(function (k) { saved[k] = process.env[k]; });
  process.env.PMI_ENV_PACKAGE_ROOT = STUB_ROOT;
  process.env.PMI_ENV_DATASET_PATH = SYNTH_DATASET;
  process.env.PMI_ENV_DATASET_CLASS = "SYNTHETIC_TEST_ONLY";
  process.env.PMI_ENV_STORE_DIR = dir;
  const server = createBackend({});
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  const port = server.address().port;
  try {
    const post = await fetch("http://127.0.0.1:" + port + "/v1/environmental/assess", {
      method: "POST",
      headers: { "content-type": "application/json", host: "127.0.0.1:" + port },
      body: JSON.stringify(body("STUB-COMPLETE")),
    });
    assert.equal(post.status, 200);
    const got = await fetch("http://127.0.0.1:" + port + "/v1/environmental/assessments/EIA-STUB-COMPLETE-0001", {
      headers: { host: "127.0.0.1:" + port },
    });
    assert.equal(got.status, 200);
    const wrongType = await fetch("http://127.0.0.1:" + port + "/v1/environmental/assess", {
      method: "POST",
      headers: { "content-type": "text/plain", host: "127.0.0.1:" + port },
      body: "{}",
    });
    assert.equal(wrongType.status, 415);
  } finally {
    await new Promise(function (r) { server.close(r); });
    keys.forEach(function (k) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
  }
});

test("D1: COMPLETE with missing_information is refused as contract violation", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-MISSING-INFO"), opts());
  assert.equal(out.httpStatus, 500);
  assert.equal(out.body.status, "contract_violation");
  assert.match(out.body.errors.join(" "), /missing_information/);
});

test("D1: COMPLETE with an unresolved applicability status is refused", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-APPLICABILITY-UNRESOLVED"), opts());
  assert.equal(out.httpStatus, 500);
  assert.match(out.body.errors.join(" "), /applicability_status MISSING_INFORMATION/);
});

test("D1: COMPLETE with established applicability is stored", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-APPLICABILITY-ESTABLISHED"), opts());
  assert.equal(out.httpStatus, 200);
});

test("D1 states: KNOWN_INCOMPATIBLE and CONFLICTING block COMPLETE", async () => {
  for (const id of ["STUB-APPL-INCOMPATIBLE", "STUB-APPL-CONFLICTING"]) {
    const out = await bridge.runEnvironmentalAssessment(body(id), opts());
    assert.equal(out.httpStatus, 500, id);
    assert.equal(out.body.status, "contract_violation", id);
  }
});

test("D1 states: NOT_REQUIRED is accepted for COMPLETE", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-APPL-NOT-REQUIRED"), opts());
  assert.equal(out.httpStatus, 200);
});

test("D1 absent: COMPLETE with a contribution lacking applicability is refused while required", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-APPL-ABSENT"), opts());
  assert.equal(out.httpStatus, 500);
  assert.match(out.body.errors.join(" "), /applicability is required/);
});

test("D1 absent: same result is accepted only when applicability is explicitly not required", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-APPL-ABSENT"), opts({ applicabilityRequired: false }));
  assert.equal(out.httpStatus, 200);
});

test("D1 invalid: a state outside the five is an invalid engine response even when PARTIAL", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-APPL-INVALID-VALUE"), opts());
  assert.equal(out.httpStatus, 500);
  assert.match(out.body.errors.join(" "), /is not one of the five states/);
});

test("D1 scientific incompleteness is retained, not converted to complete", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-PARTIAL-APPL-MISSING"), opts());
  assert.equal(out.httpStatus, 200);
  assert.equal(out.body.record.response.assessment_status, "PARTIAL");
  assert.equal(out.body.record.response.material_contributions[0].applicability_status, "MISSING_INFORMATION");
  assert.equal(out.body.record.response.comparison.delta_kgco2e, null);
});

test("D1 COMPLETE with no material_contributions is refused while applicability is required", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE-NO-LIST"), opts({ applicabilityRequired: true }));
  assert.equal(out.httpStatus, 500);
  assert.match(out.body.errors.join(" "), /applicability cannot be established/);
});

test("schema versioning: a request without the supported E01 schema_version is refused", async () => {
  const b = { evaluation_class: "CONTROLLED_SYNTHETIC_VALIDATION", request: request("STUB-COMPLETE") };
  delete b.request.schema_version;
  const out = await bridge.runEnvironmentalAssessment(b, opts());
  assert.equal(out.httpStatus, 422);
  assert.match(out.body.errors.join(" "), /schema_version must be 1.0.0/);
  const out2 = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE", { schema_version: "2.0.0" }), opts());
  assert.equal(out2.httpStatus, 422);
});

test("case classification must agree with the evaluation class", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-COMPLETE", { case_classification: "PROJECT_DATA_UNQUALIFIED" }), opts());
  assert.equal(out.httpStatus, 422);
  assert.match(out.body.errors.join(" "), /case_classification must be SYNTHETIC_ARITHMETIC_TEST/);
});

test("dataset refused by the engine (DatasetError) maps to 503 DATASET_UNUSABLE, not 422", async () => {
  const out = await bridge.runEnvironmentalAssessment(body("STUB-DATASET-ERROR"), opts());
  assert.equal(out.httpStatus, 503);
  assert.equal(out.body.reason, "DATASET_UNUSABLE");
});
