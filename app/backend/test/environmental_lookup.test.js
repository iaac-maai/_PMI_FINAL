"use strict";
// Tests for the read-only environmental lookup (Claude 11). Synthetic records only. No HTTP, no engine.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { lookupAssessment } = require("../src/environmental_lookup.js");

const HB = "b".repeat(64), HR = "r".repeat(64);
const current = [
  { revision_id: "REV-0001", role: "baseline", file_sha256: HB },
  { revision_id: "REV-0002", role: "revised", file_sha256: HR },
];

function store(records) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "envlk-"));
  for (const [id, rec] of records) fs.writeFileSync(path.join(dir, id + ".json"), JSON.stringify(rec));
  return dir;
}
function imported(id, over) {
  return Object.assign({
    envelope: { provenance: "IMPORTED_PREVIOUSLY_COMPUTED", display_state: "NOT_AUTHORIZED" },
    research_identity: { project_id: "PMI-CONTROLLED-INTEGRATED-DEMO-01" },
    application_binding: { project_id: "P1", baseline_revision_id: "REV-0001", revised_revision_id: "REV-0002", baseline_file_sha256: HB, revised_file_sha256: HR },
    response: { assessment_id: id, assessment_status: "PARTIAL", comparison: { status: "NOT_COMPARABLE" } },
  }, over || {});
}
function q(storeDir, over) {
  return lookupAssessment(Object.assign({ projectId: "P1", baselineRevisionId: "REV-0001", revisedRevisionId: "REV-0002", storeRevisions: current, storeDir: storeDir }, over || {}));
}

test("FOUND returns the stored record with its provenance, PARTIAL and NOT_COMPARABLE kept", () => {
  const d = store([["EIA-A", imported("EIA-A")]]);
  const r = q(d);
  assert.equal(r.httpStatus, 200);
  assert.equal(r.body.lookup, "FOUND");
  assert.equal(r.body.assessment_id, "EIA-A");
  assert.equal(r.body.provenance, "IMPORTED_PREVIOUSLY_COMPUTED");
  assert.equal(r.body.record.response.assessment_status, "PARTIAL");
  assert.equal(r.body.record.response.comparison.status, "NOT_COMPARABLE");
});

test("NOT_STORED when nothing matches the pair", () => {
  const d = store([]);
  const r = q(d);
  assert.equal(r.httpStatus, 404);
  assert.equal(r.body.lookup, "NOT_STORED");
});

test("cross-project record never matches", () => {
  const d = store([["EIA-A", imported("EIA-A", { application_binding: { project_id: "OTHER", baseline_revision_id: "REV-0001", revised_revision_id: "REV-0002", baseline_file_sha256: HB, revised_file_sha256: HR } })]]);
  assert.equal(q(d).body.lookup, "NOT_STORED");
});

test("STALE when the bound file hash differs from the current revision", () => {
  const d = store([["EIA-A", imported("EIA-A", { application_binding: { project_id: "P1", baseline_revision_id: "REV-0001", revised_revision_id: "REV-0002", baseline_file_sha256: "x".repeat(64), revised_file_sha256: HR } })]]);
  const r = q(d);
  assert.equal(r.httpStatus, 409);
  assert.equal(r.body.lookup, "STALE");
});

test("AMBIGUOUS when two different assessments match; none is selected", () => {
  const d = store([["EIA-A", imported("EIA-A")], ["EIA-B", imported("EIA-B")]]);
  const r = q(d);
  assert.equal(r.httpStatus, 409);
  assert.equal(r.body.lookup, "AMBIGUOUS");
  assert.equal(r.body.assessment_id, undefined);
});

test("unknown revision in store is REVISION_NOT_IN_STORE", () => {
  const d = store([]);
  assert.equal(q(d, { baselineRevisionId: "REV-9999" }).body.lookup, "REVISION_NOT_IN_STORE");
});

test("malformed identifier is refused", () => {
  const d = store([]);
  assert.equal(q(d, { projectId: "../x" }).httpStatus, 400);
});
