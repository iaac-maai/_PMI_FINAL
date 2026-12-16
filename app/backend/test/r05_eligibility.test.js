"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const E = require(path.join(__dirname, "..", "src", "r05_eligibility.js"));
const A = E.ACCEPTED_PAIR;
const base = { role: "baseline", file_sha256: A.baseline_sha256, parent_file_sha256: null, ifc_project_global_id: A.ifc_project_global_id };
const rev = { role: "revised", file_sha256: A.revised_sha256, parent_file_sha256: A.baseline_sha256, ifc_project_global_id: A.ifc_project_global_id };

test("the exact accepted pair is eligible; computation is still WITHHELD by this gate (no execution)", function () {
  const r = E.evaluatePair(base, rev, "FIX-PRJ-1");
  assert.equal(r.eligible, true);
  assert.equal(r.computation, "WITHHELD");
  assert.equal(r.scope, "controlled_synthetic_invented_project");
});

test("a valid IFC that is not the accepted fixture is withheld, even if its project and schema match", function () {
  const other = Object.assign({}, rev, { file_sha256: "a".repeat(64) });
  assert.equal(E.evaluatePair(base, other, "FIX-PRJ-1").reason_code, "REVISED_NOT_ACCEPTED_FIXTURE");
  const otherBase = Object.assign({}, base, { file_sha256: "b".repeat(64) });
  assert.equal(E.evaluatePair(otherBase, rev, "FIX-PRJ-1").reason_code, "BASELINE_NOT_ACCEPTED_FIXTURE");
});

test("the accepted hashes in the wrong pairing or wrong parent are withheld (no pair by hash alone)", function () {
  const wrongParent = Object.assign({}, rev, { parent_file_sha256: "c".repeat(64) });
  assert.equal(E.evaluatePair(base, wrongParent, "FIX-PRJ-1").reason_code, "PAIR_NOT_AUTHORIZED_PARENT");
  assert.equal(E.evaluatePair(base, rev, "SOME-OTHER-PROJECT").reason_code, "PROJECT_NOT_AUTHORIZED");
  assert.equal(E.evaluatePair(rev, base, "FIX-PRJ-1").reason_code, "PAIR_ROLE_MISMATCH");
  assert.equal(E.evaluatePair(base, null, "FIX-PRJ-1").reason_code, "PAIR_INCOMPLETE");
});

test("a wrong IFC project GlobalId is withheld even with the accepted hashes", function () {
  const badProj = Object.assign({}, rev, { ifc_project_global_id: "OTHERPROJECTGUID00000" });
  assert.equal(E.evaluatePair(base, badProj, "FIX-PRJ-1").reason_code, "PROJECT_NOT_AUTHORIZED");
});
