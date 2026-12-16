"use strict";
// Reopening a stored comparison after a newer baseline. Invented files only; nothing stored is changed by the choice.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const store = require(path.join(__dirname, "..", "src", "ifc_store.js"));
const ENGINE = { IFC4: "e".repeat(64) };
const ifc = (n, project) => Buffer.from(`ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('${project || "0000000000000000000001"}',$,'${n}',$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n`);
function setup(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-reopen-")); t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const put = (role, n, project) => store.storeRevision(d, { project_id: "P-T", role, filename: n + ".ifc", bytes: ifc(n, project) }, "2026-12-14T10:00:00.000Z");
  const rec = (b, r) => ({ assessment_id: "CMP-" + "1".repeat(32), baseline: { revision_id: b.revision_id, file_sha256: b.file_sha256 }, revised: { revision_id: r.revision_id, file_sha256: r.file_sha256 }, engine: { script_sha256: ENGINE.IFC4 } });
  return { d, put, rec, pair: () => { const p = store.latestPair(d, "P-T"); return [p.baseline && p.baseline.revision_id, p.revised && p.revised.revision_id]; } };
}
test("a comparison with an earlier baseline can be reopened and is current again; history is unchanged", (t) => {
  const s = setup(t), b1 = s.put("baseline", "V1"), r2 = s.put("revised", "V2"); assert.ok(b1.ok && r2.ok, JSON.stringify([b1, r2]));
  const rec = s.rec(b1.revision, r2.revision);
  assert.ok(s.put("baseline", "N1", "0000000000000000000002").ok);
  assert.deepEqual(s.pair(), ["REV-0003", null]);
  assert.equal(store.comparisonCurrency(s.d, "P-T", rec, ENGINE).state, "STALE");
  const before = fs.readFileSync(path.join(s.d, "P-T", "revisions.json"));
  const a = store.activatePair(s.d, "P-T", rec, "t");
  assert.ok(a.ok); assert.equal(a.newest_baseline_revision_id, "REV-0003");
  assert.equal(store.comparisonCurrency(s.d, "P-T", rec, ENGINE).state, "CURRENT");
  assert.equal(store.comparisonCurrency(s.d, "P-T", rec, { IFC4: "f".repeat(64) }).state, "STALE");
  assert.deepEqual(fs.readFileSync(path.join(s.d, "P-T", "revisions.json")), before);
});
test("a revision uploaded while an earlier baseline is open belongs to that baseline, and not to the newest one", (t) => {
  const s = setup(t), b1 = s.put("baseline", "V1").revision, r2 = s.put("revised", "V2").revision;
  s.put("baseline", "N1", "0000000000000000000002"); store.activatePair(s.d, "P-T", s.rec(b1, r2), "t");
  const r4 = s.put("revised", "V4"); assert.ok(r4.ok); assert.equal(r4.revision.parent_file_sha256, b1.file_sha256);
  assert.deepEqual(s.pair(), ["REV-0001", "REV-0004"]);
  fs.rmSync(path.join(s.d, "P-T", "active_pair.json"));
  assert.deepEqual(s.pair(), ["REV-0003", null]);
  assert.equal(s.put("revised", "V5").reason_code, "PROJECT_MISMATCH" in store.REFUSAL ? store.REFUSAL.PROJECT_MISMATCH : undefined);
});
test("a record that does not match the stored files is refused, and an unreadable choice falls back to the newest baseline", (t) => {
  const s = setup(t), b1 = s.put("baseline", "V1").revision, r2 = s.put("revised", "V2").revision, b3 = s.put("baseline", "V3").revision;
  for (const bad of [s.rec(b3, r2), s.rec(r2, r2), s.rec({ ...b1, file_sha256: "0".repeat(64) }, r2), s.rec(b1, { ...r2, file_sha256: "0".repeat(64) }), s.rec(b1, { revision_id: "REV-0099", file_sha256: r2.file_sha256 })])
    assert.equal(store.activatePair(s.d, "P-T", bad, "t").reason_code, "COMPARISON_NOT_ACTIVATABLE");
  fs.writeFileSync(path.join(s.d, "P-T", "active_pair.json"), "{broken");
  assert.deepEqual(s.pair(), ["REV-0003", null]);
});
