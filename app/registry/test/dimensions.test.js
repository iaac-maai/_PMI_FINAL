"use strict";
/* Run from folder 43:  node --test registry/test/ */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const D = require(path.join(__dirname, "..", "src", "dimensions.js"));
const R = require(path.join(__dirname, "..", "src", "registry.js"));

test("status dimensions use the four SEQ R05 §14 names exactly", () => {
  const s = D.implementerReported({ entry_id: "R05-IMPL-001" });
  assert.deepEqual(
    Object.keys(s.status_dimensions).sort(),
    ["computational_qualification", "display_and_release_permission", "evidence_maturity", "operational_availability"]
  );
});

test("implementer-reported entry is never qualified and never displayable", () => {
  const s = D.implementerReported({ entry_id: "R05-IMPL-001" });
  assert.match(s.status_dimensions.computational_qualification, /NOT independently qualified/);
  assert.match(s.status_dimensions.display_and_release_permission, /NOT authorized/);
  assert.match(s.implementer_execution, /implementer-reported/);
});

test("D-1: a hand-made {ok: true} object does not authorize display", () => {
  const s = D.registryVerified({ ok: true, reason_code: null, record_ids: ["A", "B", "C"] });
  assert.match(s.status_dimensions.display_and_release_permission, /NOT authorized \(not verify\(\) output\)/);
  assert.match(s.status_dimensions.computational_qualification, /NOT established/);
});

test("D-1: a real verify() refusal reports display as not authorized with its reason code", () => {
  // A test registry is refused by verify() (S-1), so the output is a genuine verify() refusal.
  const dir = require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "pmi-dim-"));
  const file = require("node:path").join(dir, "r.json");
  require("node:fs").writeFileSync(file, JSON.stringify({ accepted_revisions: [], qualifications: [], clearances: [] }));
  const reg = R.loadRegistry(file, { test: true });
  const out = R.verify({ mode: "qualified_hypothetical", result_ref: { result_id: "X" }, result: { result_id: "X", revision_pair: "P", fixture_id: "F", provenance: { fixture_sha256: "f".repeat(64) } } }, "A", "2026-12-14T10:00:00Z", reg);
  assert.equal(R.isVerifyOutput(out), true);
  const s = D.registryVerified(out);
  assert.match(s.status_dimensions.display_and_release_permission, /NOT authorized \(UNVERIFIED\)/);
});
