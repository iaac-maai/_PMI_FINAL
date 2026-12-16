"use strict";
// Tests for the D2 scheduling response mapping and the assessment flow (Claude 11). Source-only; no solver is run.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const map = require("../src/scheduling_response_map.js");
const assessment = require("../src/scheduling_assessment.js");

const SYNTHETIC = process.env.PMI_SYNTHETIC_RESPONSE || "";

test("mapping keeps cost NOT_ASSESSED carbon and never ranks recovery", () => {
  const resp = {
    status: "COMPUTED_DRAFT",
    programme_output: { baseline: { gantt_rows: [{ id: "A1", start: "x", finish: "y" }] }, revised_draft: { gantt_rows: [] } },
    cost_impact: { status: "NOT_ASSESSED" },
    recovery: { status: "EVALUATED", alternatives: [{ strategy: "REC-A" }, { strategy: "REC-B" }, { strategy: "REC-C" }] },
  };
  const m = map.mapSchedulingResponse(resp);
  assert.equal(m.cost.status, "NOT_ASSESSED");
  assert.equal(m.cost.carbon_status, "NOT_ASSESSED");
  assert.equal(m.recovery.ranking, "NOT_PERFORMED");
  assert.equal(m.recovery.alternatives.length, 3);
  assert.equal(m.recovery.alternatives[0].render_policy.carbon_10_percent, "NOT_ASSESSED");
  assert.equal(m.recovery.alternatives[0].score, undefined);
  assert.equal(m.recovery.alternatives[0].ranking, undefined);
  assert.equal(m.environmental.comparability, "NOT_COMPARABLE");
});

test("missing values are NOT_AVAILABLE, never zero", () => {
  const m = map.mapSchedulingResponse({ status: "COMPUTED_DRAFT", cost_impact: { status: "NOT_ASSESSED" } });
  assert.equal(m.cost.baseline_total_eur, "NOT_AVAILABLE");
  assert.notEqual(m.cost.baseline_total_eur, 0);
  assert.equal(m.schedule_impact.status, "NOT_AVAILABLE");
});

test("unlabelled response receives the draft label", () => {
  const m = map.mapSchedulingResponse({});
  assert.equal(m.label, "Computed draft: not qualified, not approved");
});

test("non-current comparison is never displayed as current", () => {
  const m = map.applyStaleness(map.mapSchedulingResponse({}), { state: "STALE", reason: "REVISION_SUPERSEDED" });
  assert.equal(m.display_state, "STALE_OR_UNAVAILABLE");
  assert.equal(map.applyStaleness(map.mapSchedulingResponse({}), { state: "CURRENT" }).display_state, "CURRENT");
});

test("flow is DISABLED by default without the flag", async () => {
  const r = await assessment.runAssessment(os.tmpdir(), "P-test", {}, { state: "CURRENT" });
  assert.equal(r.body.status, "DISABLED");
  assert.equal(r.body.execution_authorization, "NONE");
});

test("flow refuses a non-current comparison when enabled", async () => {
  const prev = process.env.PMI_SCHEDULING_ENABLED;
  process.env.PMI_SCHEDULING_ENABLED = "1";
  delete require.cache[require.resolve("../src/scheduling_adapter.js")];
  delete require.cache[require.resolve("../src/scheduling_assessment.js")];
  const a2 = require("../src/scheduling_assessment.js");
  try {
    const r = await a2.runAssessment(os.tmpdir(), "P-test", {}, { state: "STALE" });
    assert.equal(r.httpStatus, 409);
    assert.equal(r.body.status, "STALE_REFUSED");
  } finally {
    if (prev === undefined) delete process.env.PMI_SCHEDULING_ENABLED; else process.env.PMI_SCHEDULING_ENABLED = prev;
  }
});

test("flow reports UNAVAILABLE when no programme inputs are established", async () => {
  const prev = process.env.PMI_SCHEDULING_ENABLED;
  process.env.PMI_SCHEDULING_ENABLED = "1";
  delete require.cache[require.resolve("../src/scheduling_adapter.js")];
  delete require.cache[require.resolve("../src/scheduling_assessment.js")];
  const a2 = require("../src/scheduling_assessment.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-"));
  try {
    const record = { baseline: { revision_id: "REV-0001", file_sha256: "a" }, revised: { revision_id: "REV-0002", file_sha256: "b" } };
    const r = await a2.runAssessment(dir, "Pmxm3j79n2j", record, { state: "CURRENT" });
    assert.equal(r.httpStatus, 200);
    assert.equal(r.body.status, "UNAVAILABLE");
    assert.equal(r.body.reason_code, "PROGRAMME_INPUTS_NOT_ESTABLISHED");
    assert.equal(r.body.binding.revised_revision_id, "REV-0002");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    if (prev === undefined) delete process.env.PMI_SCHEDULING_ENABLED; else process.env.PMI_SCHEDULING_ENABLED = prev;
  }
});
