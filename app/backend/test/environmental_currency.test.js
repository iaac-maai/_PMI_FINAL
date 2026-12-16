"use strict";
// Assessment currency on FOUND: retrieval is separate from currency; CURRENT only for the latest verified pair.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { lookupAssessment } = require("../src/environmental_lookup.js");

const H_B1 = "a".repeat(64), H_R1 = "b".repeat(64), H_R2 = "c".repeat(64);

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "envcur-"));
  const rec = {
    envelope: { provenance: "IMPORTED_PREVIOUSLY_COMPUTED" },
    response: { assessment_id: "EIA-TEST-1", project_id: "P1", baseline_revision_id: "REV-1", revised_revision_id: "REV-2" },
    application_binding: { project_id: "P1", baseline_revision_id: "REV-1", revised_revision_id: "REV-2", baseline_file_sha256: H_B1, revised_file_sha256: H_R1 },
  };
  fs.writeFileSync(path.join(dir, "EIA-TEST-1.json"), JSON.stringify(rec));
  return dir;
}

test("pair that is the latest baseline and latest revised -> CURRENT", () => {
  const dir = setup();
  const revs = [
    { revision_id: "REV-1", role: "baseline", file_sha256: H_B1, seq: 1 },
    { revision_id: "REV-2", role: "revised", file_sha256: H_R1, seq: 2 },
  ];
  const out = lookupAssessment({ projectId: "P1", baselineRevisionId: "REV-1", revisedRevisionId: "REV-2", storeRevisions: revs, storeDir: dir });
  assert.strictEqual(out.httpStatus, 200);
  assert.strictEqual(out.body.retrieval_status, "FOUND");
  assert.strictEqual(out.body.assessment_currency, "CURRENT");
});

test("a later revised revision exists -> pair found but not CURRENT", () => {
  const dir = setup();
  const revs = [
    { revision_id: "REV-1", role: "baseline", file_sha256: H_B1, seq: 1 },
    { revision_id: "REV-2", role: "revised", file_sha256: H_R1, seq: 2 },
    { revision_id: "REV-3", role: "revised", file_sha256: H_R2, seq: 3 },
  ];
  const out = lookupAssessment({ projectId: "P1", baselineRevisionId: "REV-1", revisedRevisionId: "REV-2", storeRevisions: revs, storeDir: dir });
  assert.strictEqual(out.httpStatus, 200);
  assert.strictEqual(out.body.assessment_currency, "NOT_ESTABLISHED_PAIR_NOT_LATEST");
});

test("bound hash differs -> STALE refusal (no FOUND, no currency)", () => {
  const dir = setup();
  const revs = [
    { revision_id: "REV-1", role: "baseline", file_sha256: H_B1, seq: 1 },
    { revision_id: "REV-2", role: "revised", file_sha256: H_R2, seq: 2 },
  ];
  const out = lookupAssessment({ projectId: "P1", baselineRevisionId: "REV-1", revisedRevisionId: "REV-2", storeRevisions: revs, storeDir: dir });
  assert.strictEqual(out.httpStatus, 409);
  assert.strictEqual(out.body.lookup, "STALE");
  assert.strictEqual(out.body.assessment_currency, undefined);
});

test("computed record without binding stays UNVERIFIED_BINDING, never CURRENT", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "envcur-"));
  fs.writeFileSync(path.join(dir, "EIA-C.json"), JSON.stringify({ envelope: {}, response: { assessment_id: "EIA-C", project_id: "P1", baseline_revision_id: "REV-1", revised_revision_id: "REV-2" } }));
  const revs = [
    { revision_id: "REV-1", role: "baseline", file_sha256: H_B1, seq: 1 },
    { revision_id: "REV-2", role: "revised", file_sha256: H_R1, seq: 2 },
  ];
  const out = lookupAssessment({ projectId: "P1", baselineRevisionId: "REV-1", revisedRevisionId: "REV-2", storeRevisions: revs, storeDir: dir });
  assert.strictEqual(out.httpStatus, 409);
  assert.strictEqual(out.body.lookup, "UNVERIFIED_BINDING");
});

test("missing seq on a revision -> currency not established even for a bound pair", () => {
  const dir = setup();
  const revs = [
    { revision_id: "REV-1", role: "baseline", file_sha256: H_B1 },
    { revision_id: "REV-2", role: "revised", file_sha256: H_R1 },
  ];
  const out = lookupAssessment({ projectId: "P1", baselineRevisionId: "REV-1", revisedRevisionId: "REV-2", storeRevisions: revs, storeDir: dir });
  assert.strictEqual(out.httpStatus, 200);
  assert.strictEqual(out.body.assessment_currency, "NOT_ESTABLISHED_PAIR_NOT_LATEST");
});
