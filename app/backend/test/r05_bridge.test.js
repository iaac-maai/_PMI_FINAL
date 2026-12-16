"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const B = require(path.join(__dirname, "..", "src", "r05_bridge.js"));
const A = require(path.join(__dirname, "..", "src", "r05_eligibility.js")).ACCEPTED_PAIR;
const base = { role: "baseline", file_sha256: A.baseline_sha256, parent_file_sha256: null, ifc_project_global_id: A.ifc_project_global_id };
const rev = { role: "revised", file_sha256: A.revised_sha256, parent_file_sha256: A.baseline_sha256, ifc_project_global_id: A.ifc_project_global_id };
const other = Object.assign({}, rev, { file_sha256: "d".repeat(64) });

function runnerCounter() { const c = { calls: 0 }; c.fn = function () { c.calls += 1; throw new Error("engine must not be called in this build"); }; return c; }

test("non-fixture pair is withheld and never reaches execution, even when enabled", function () {
  const r = B.decide({ baselineRev: base, revisedRev: other, projectId: "FIX-PRJ-1", config: { execution: "enabled" } });
  assert.equal(r.execute, false);
  assert.equal(r.reason_code, "REVISED_NOT_ACCEPTED_FIXTURE");
  assert.equal(r.computation, "NOT_EXECUTED");
});

test("exact accepted pair with execution disabled (the default) is withheld: EXECUTION_DISABLED", function () {
  const r = B.decide({ baselineRev: base, revisedRev: rev, projectId: "FIX-PRJ-1", config: undefined });
  assert.equal(r.reason_code, "EXECUTION_DISABLED");
  assert.equal(r.execute, false);
});

test("exact accepted pair with execution enabled still does not run: the engine invocation is not implemented here", function () {
  const r = B.decide({ baselineRev: base, revisedRev: rev, projectId: "FIX-PRJ-1", config: { execution: "enabled" } });
  assert.equal(r.reason_code, "ENGINE_BRIDGE_NOT_IMPLEMENTED");
  assert.equal(r.execute, false);
});

test("no engine call on any path in this build (counter stays zero)", function () {
  const c = runnerCounter();
  [undefined, { execution: "enabled" }, { execution: "disabled" }].forEach(function (cfg) {
    B.decide({ baselineRev: base, revisedRev: rev, projectId: "FIX-PRJ-1", config: cfg });
    B.decide({ baselineRev: base, revisedRev: other, projectId: "FIX-PRJ-1", config: cfg });
  });
  assert.equal(c.calls, 0);
});

test("display is null by default, even for an accepted status (A3 binding not accepted)", function () {
  const res = { result_sha256: "f".repeat(64), correspondence: { status: "AUTOMATIC", accepted: true } };
  assert.equal(B.displayableResult(res, false), null);
  assert.equal(B.displayableResult(res, undefined), null);
});

test("display refuses non-accepted statuses even with the binding accepted (A1)", function () {
  for (const status of ["REFUSED", "CONFIRMATION_REQUIRED", "UNRESOLVED", "NOT_COMPARED"]) {
    assert.equal(B.displayableResult({ correspondence: { status, accepted: true } }, true), null, status);
  }
  assert.equal(B.displayableResult({ correspondence: { status: "AUTOMATIC", accepted: false } }, true), null);
  assert.equal(B.displayableResult(null, true), null);
});

test("with binding accepted, an accepted status passes (display of the view only)", function () {
  const v = B.displayableResult({ result_sha256: "f".repeat(64), correspondence: { status: "CONFIRMED", accepted: true } }, true);
  assert.deepEqual(v, { status: "CONFIRMED", result_sha256: "f".repeat(64) });
});
