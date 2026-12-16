"use strict";
// Unit tests for the stored-pair comparison module (Claude 11). Developer-side evidence only.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const ifcCompare = require("../src/ifc_compare.js");
const ifcStore = require("../src/ifc_store.js");

const CATS = ["added", "removed", "metadata_only", "modified", "unresolved", "unchanged"];

function baseOutput(overrides) {
  const o = {
    scope: "hypothetical_fixture_only", real_project_eligible: false, identical_bytes: false,
    gate: "Architectural comparison available — engineering qualification required before construction scheduling.",
    original: { sha256: "a".repeat(64) }, revised: { sha256: "b".repeat(64) },
    counts: { modified: 1, unchanged: 1 },
    channel_counts: {},
    rows: [
      { global_id: "G1", category: "modified" },
      { global_id: "G2", category: "unchanged" },
    ],
  };
  return Object.assign(o, overrides || {});
}
const BASE = { file_sha256: "a".repeat(64) };
const REV = { file_sha256: "b".repeat(64) };

test("validateOutput accepts a well-formed native output", function () {
  assert.strictEqual(ifcCompare.validateOutput(baseOutput(), BASE, REV), null);
});

test("validateOutput keeps all six native classifications", function () {
  const rows = CATS.map(function (c, i) { return { global_id: "G" + i, category: c }; });
  const counts = {};
  CATS.forEach(function (c) { counts[c] = 1; });
  assert.strictEqual(ifcCompare.validateOutput(baseOutput({ rows: rows, counts: counts }), BASE, REV), null);
});

test("validateOutput refuses an unknown classification", function () {
  const out = baseOutput({ rows: [{ global_id: "G1", category: "bogus" }, { global_id: "G2", category: "unchanged" }] });
  assert.strictEqual(ifcCompare.validateOutput(out, BASE, REV).reason_code, "ENGINE_OUTPUT_INVALID");
});

test("validateOutput refuses per-category counts that sum correctly but disagree with rows (regression, found by Claude 5 review)", function () {
  const rows = [{ global_id: "A", category: "modified" }, { global_id: "B", category: "modified" }];
  const out = baseOutput({ rows: rows, counts: { modified: 1, unchanged: 1 } });
  assert.strictEqual(ifcCompare.validateOutput(out, BASE, REV).reason_code, "ENGINE_OUTPUT_INVALID");
});

test("validateOutput refuses fractional counts that sum to the row total (reaches the integer check)", function () {
  assert.strictEqual(ifcCompare.validateOutput(baseOutput({ counts: { modified: 1.5, unchanged: 0.5 } }), BASE, REV).reason_code, "ENGINE_OUTPUT_INVALID");
});

test("validateOutput refuses a negative count that compensates to the row total (reaches the non-negative check)", function () {
  assert.strictEqual(ifcCompare.validateOutput(baseOutput({ counts: { modified: 3, unchanged: -1 } }), BASE, REV).reason_code, "ENGINE_OUTPUT_INVALID");
});

test("validateOutput refuses channel_counts that disagree with rows' changes keys (regression, Claude 5 review)", function () {
  const rows = [
    { global_id: "G1", category: "modified", changes: { attributes: {}, geometry: {} } },
    { global_id: "G2", category: "unchanged", changes: { attributes: {} } },
  ];
  const good = baseOutput({ rows: rows, counts: { modified: 1, unchanged: 1 }, channel_counts: { attributes: 2, geometry: 1 } });
  assert.strictEqual(ifcCompare.validateOutput(good, BASE, REV), null);
  const bad = baseOutput({ rows: rows, counts: { modified: 1, unchanged: 1 }, channel_counts: { attributes: 2, geometry: 2 } });
  assert.strictEqual(ifcCompare.validateOutput(bad, BASE, REV).reason_code, "ENGINE_OUTPUT_INVALID");
});

test("validateOutput refuses eligibility overclaims", function () {
  assert.strictEqual(ifcCompare.validateOutput(baseOutput({ real_project_eligible: true }), BASE, REV).reason_code, "ENGINE_OUTPUT_INVALID");
  assert.strictEqual(ifcCompare.validateOutput(baseOutput({ scope: "real_project" }), BASE, REV).reason_code, "ENGINE_OUTPUT_INVALID");
});

test("validateOutput refuses counts that do not reconcile with rows", function () {
  assert.strictEqual(ifcCompare.validateOutput(baseOutput({ counts: { modified: 2, unchanged: 1 } }), BASE, REV).reason_code, "ENGINE_OUTPUT_INVALID");
});

test("validateOutput refuses output bound to a different file hash", function () {
  const out = baseOutput({ original: { sha256: "c".repeat(64) } });
  assert.strictEqual(ifcCompare.validateOutput(out, BASE, REV).reason_code, "ENGINE_OUTPUT_INVALID");
});

test("validateOutput refuses duplicate GlobalIds", function () {
  const out = baseOutput({ rows: [{ global_id: "G1", category: "modified" }, { global_id: "G1", category: "unchanged" }] });
  assert.strictEqual(ifcCompare.validateOutput(out, BASE, REV).reason_code, "ENGINE_OUTPUT_INVALID");
});

test("compare refuses when the engine interpreter is not configured, and persists nothing", async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-cmp-test-"));
  const saved = process.env.PMI_COMPARE_PYTHON;
  delete process.env.PMI_COMPARE_PYTHON;
  try {
    const ifc = "ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC2X3'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('0a001b001ccc04d0ab0c11aaa1111222',$,'P',$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n";
    const bytes = Buffer.from(ifc, "latin1");
    const store = path.join(dir, "store");
    ifcStore.storeRevision(store, { project_id: "T1", role: "baseline", filename: "b.ifc", bytes: bytes }, "2026-12-13T00:00:00Z");
    ifcStore.storeRevision(store, { project_id: "T1", role: "revised", filename: "r.ifc", bytes: Buffer.concat([bytes, Buffer.from("\n")]) }, "2026-12-13T00:00:00Z");
    const out = await ifcCompare.compareRevisions(store, "T1", { baseline_revision_id: "REV-0001", revised_revision_id: "REV-0002" }, "2026-12-13T00:00:00Z");
    assert.strictEqual(out.ok, false);
    assert.strictEqual(out.status, 503);
    assert.strictEqual(out.reason_code, "COMPUTATIONAL_DEPENDENCY_MISSING");
    assert.strictEqual(fs.existsSync(path.join(store, "T1", "comparisons")), false);
  } finally {
    if (saved !== undefined) process.env.PMI_COMPARE_PYTHON = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compare refuses client-supplied extra fields before any work", async function () {
  const out = await ifcCompare.compareRevisions(os.tmpdir(), "T1", { baseline_revision_id: "REV-0001", revised_revision_id: "REV-0002", path: "x" }, null);
  assert.strictEqual(out.reason_code, "BODY_FIELDS_INVALID");
});

test("validateMeshes keeps only GlobalIds present in rows and checks face indices", function () {
  const rows = [{ global_id: "G1" }, { global_id: "G2" }];
  const good = { meshes: { original: { G1: { vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] } }, revised: {} } };
  const ok = ifcCompare.validateMeshes(good, rows);
  assert.strictEqual(ok.ok, true);
  assert.deepStrictEqual(Object.keys(ok.sides.original), ["G1"]);
  const stray = { meshes: { original: { X9: { vertices: [[0, 0, 0]], faces: [] } }, revised: {} } };
  assert.strictEqual(ifcCompare.validateMeshes(stray, rows).reason_code, "MESH_INVALID");
  const badFace = { meshes: { original: { G1: { vertices: [[0, 0, 0]], faces: [[0, 1, 2]] } }, revised: {} } };
  assert.strictEqual(ifcCompare.validateMeshes(badFace, rows).reason_code, "MESH_INVALID");
  const nonFinite = { meshes: { original: { G1: { vertices: [[NaN, 0, 0]], faces: [] } }, revised: {} } };
  assert.strictEqual(ifcCompare.validateMeshes(nonFinite, rows).reason_code, "MESH_INVALID");
});

test("readMesh refuses an invalid side before reading anything", function () {
  const r = ifcCompare.readMesh(os.tmpdir(), "T1", "CMP-00000000000000000000000000000000", "both");
  assert.strictEqual(r.reason_code, "SIDE_INVALID");
  assert.strictEqual(r.status, 400);
});

test("listAssessments ignores mesh sidecars and malformed files (regression: list crashed the server)", function () {
  const fsx = require("node:fs");
  const dir = fsx.mkdtempSync(path.join(os.tmpdir(), "pmi-list-test-"));
  try {
    const pdir = path.join(dir, "P1", "comparisons");
    fsx.mkdirSync(pdir, { recursive: true });
    const id = "CMP-" + "a".repeat(32);
    fsx.writeFileSync(path.join(pdir, id + ".json"), JSON.stringify({ schema: "pmi-ifc-comparison/1", assessment_id: id,
      computed_utc: "2026-12-13T00:00:00Z", baseline: { revision_id: "REV-0001" }, revised: { revision_id: "REV-0002" },
      result: { counts: { modified: 1 } } }));
    fsx.writeFileSync(path.join(pdir, id + ".mesh.json"), JSON.stringify({ schema: "pmi-ifc-mesh-store/1" }));
    fsx.writeFileSync(path.join(pdir, "CMP-bad.json"), "{not json");
    const out = ifcCompare.listAssessments(dir, "P1");
    assert.strictEqual(out.ok, true);
    assert.deepStrictEqual(out.assessments.map(function (a) { return a.assessment_id; }), [id]);
  } finally {
    fsx.rmSync(dir, { recursive: true, force: true });
  }
});

test("comparing a compared pair again opens the saved comparison, results first, and runs no engine", async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-cmp-same-")), saved = process.env.PMI_COMPARE_PYTHON;
  delete process.env.PMI_COMPARE_PYTHON; // an engine run would be refused
  try {
    const ifc = (x) => Buffer.from("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC2X3'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('0a001b001ccc04d0ab0c11',$,'" + x + "',$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n");
    const put = (role, x) => ifcStore.storeRevision(dir, { project_id: "T1", role: role, filename: x + ".ifc", bytes: ifc(x) }, "2026-12-13T00:00:00Z").revision;
    const base = put("baseline", "b"), rev = put("revised", "r"), out = path.join(dir, "T1", "comparisons");
    const body = { baseline_revision_id: "REV-0001", revised_revision_id: "REV-0002" }, again = () => ifcCompare.compareRevisions(dir, "T1", body, "2026-12-14T00:00:00Z");
    assert.strictEqual((await again()).reason_code, "COMPUTATIONAL_DEPENDENCY_MISSING"); // nothing saved yet
    fs.mkdirSync(out, { recursive: true });
    const write = (n, utc, over) => {
      const id = "CMP-" + n.repeat(32);
      fs.writeFileSync(path.join(out, id + ".json"), JSON.stringify(Object.assign({ schema: "pmi-ifc-comparison/1", assessment_id: id, project_id: "T1", computed_utc: utc, baseline: base, revised: rev,
        engine: { script_sha256: ifcCompare.ENGINE_SHA256 }, execution: { status: "COMPLETED" }, result: { counts: {} } }, over)));
      fs.writeFileSync(path.join(out, id + ".mesh.json"), "{}");
      return id;
    };
    write("1", "2026-12-12T00:00:00Z", { engine: { script_sha256: "0".repeat(64) } });
    assert.strictEqual((await again()).reason_code, "COMPUTATIONAL_DEPENDENCY_MISSING"); // another engine is another comparison
    const older = write("2", "2026-12-13T01:00:00Z"), newer = write("3", "2026-12-13T02:00:00Z");
    let r = await again();
    assert.deepStrictEqual([r.status, r.reused, r.record.assessment_id], [200, true, older]);
    fs.mkdirSync(path.join(dir, "T1", "scheduling", newer), { recursive: true });
    r = await again();
    assert.strictEqual(r.record.assessment_id, newer);
    assert.deepStrictEqual(ifcCompare.listAssessments(dir, "T1").assessments.filter((a) => a.has_results).map((a) => a.assessment_id), [newer]);
    assert.strictEqual(fs.readdirSync(out).length, 6);
  } finally {
    if (saved !== undefined) process.env.PMI_COMPARE_PYTHON = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
