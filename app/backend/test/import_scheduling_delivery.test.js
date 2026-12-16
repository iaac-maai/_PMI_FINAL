"use strict";
// Delivery import on a SYNTHETIC IFC2X3 pair with a hand-written comparison record. No geometry worker and no scheduler runs.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const ifcStore = require("../src/ifc_store.js");
const cmp = require("../src/ifc_compare.js");
const ii = require("../src/ii_integration.js");
const store = require("../src/scheduling_result_store.js");
const { importDelivery } = require("../src/import_scheduling_delivery.js");
const FX = path.join(__dirname, "fixtures", "scheduling_interface");
const R1 = path.join(__dirname, "..", "vendor", "ii_r1"), STUB = path.join(__dirname, "fixtures", "ii_stub");
const rebind = require("./fixtures/scheduling_interface/rebind.js");
const P = "P-IMPORT", C = "CMP-" + "3".repeat(32), COL = "1ofFPaMS1HUgY$y0Ke6JSW";
// The stand-in needs any Python. The run with the real package needs the rights to Information Intelligence R1 (PMI_II_PYTHON set).
const PY = process.env.PMI_II_PYTHON || process.env.PMI_COMPARE_PYTHON || process.env.PMI_ENV_PYTHON;

function setup(ROOT) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "imp-")), s = path.join(dir, "store"), d = path.join(dir, "delivery");
  const put = (role, f) => ifcStore.storeRevision(s, { project_id: P, role, filename: f, bytes: fs.readFileSync(path.join(FX, f)) }, "2026-12-13T00:00:00Z").revision;
  const b = put("baseline", "step4_baseline_ifc2x3.ifc"), r = put("revised", "step4_revised_ifc2x3.ifc");
  const rec = { schema: "pmi-ifc-comparison/1", assessment_id: C, project_id: P, computed_utc: "2026-12-13T00:00:00Z", baseline: b, revised: r,
    engine: { identity: cmp.ENGINE_ID, script_sha256: cmp.ENGINE_SHA256 }, result: { rows: [{ global_id: COL, ifc_class: "IfcColumn", category: "modified", changes: { geometry: [] } }], counts: { modified: 1 } } };
  fs.mkdirSync(path.join(s, P, "comparisons"), { recursive: true });
  fs.writeFileSync(path.join(s, P, "comparisons", C + ".json"), JSON.stringify(rec));
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, "activity_record.csv"), "id,activity,predecessors,quantity_types\nA1,\"Columns, level 1\",,IfcColumn\nA2,Slab,A1,IfcSlab\n");
  fs.writeFileSync(path.join(d, "explicit_map.json"), JSON.stringify([{ global_id: COL, activity_id: "A1", provenance: "synthetic test" }]));
  const H = "hypothetical_fixture", pr = (role, rev) => ({ project_id: P, role, revision_id: rev, calendar: { input_state: H }, resources: { CREW: { input_state: H } }, activities: [{ id: "A1", input_state: H }, { id: "A2", input_state: H }] });
  const w = (n, o) => fs.writeFileSync(path.join(d, n), JSON.stringify(o));
  w("baseline_programme.json", pr("baseline", "REV-0001")); w("revised_programme.json", pr("revised", "REV-0002"));
  return { dir, s, d, w, pr, rec, run: () => importDelivery(s, ROOT, P, C, d, "test", "2026-12-13T00:00:00Z", store.FIXTURE) };
}

const cases = [["stand-in", STUB, !PY && "no Python configured"], ["Information Intelligence R1", R1, !process.env.PMI_II_PYTHON && "BLOCKED: not enabled for this session (rights to Information Intelligence R1 are unresolved)"]];
for (const [label, ROOT, skip] of cases) test("registers refresh the assessment and link its findings to the mapped activity: " + label, { skip }, async () => {
  const x = setup(ROOT), before0 = process.env.PMI_II_PYTHON;
  process.env.PMI_II_PYTHON = PY;
  try {
    const before = (await ii.readInformationIntelligence(x.s, P, C, { packageRoot: ROOT })).body.view;
    assert.equal(before.activity_associations.explicit.length, 0);
    // The saved assessment is read back without R1: same view as R1 returned, and refused once any input differs.
    const py = PY;
    delete process.env.PMI_II_PYTHON;
    try {
      const again = () => ii.readInformationIntelligence(x.s, P, C, { packageRoot: ROOT, persistedOnly: true });
      assert.deepEqual((await again()).body.view, before);
      const cur = path.join(x.s, P, "information_intelligence", C, "current.json"), text = fs.readFileSync(cur, "utf8");
      const env = JSON.parse(text); env.identity.project_label = "other"; fs.writeFileSync(cur, JSON.stringify(env));
      assert.equal((await again()).body.reason_code, "II_ASSESSMENT_ALTERED");
      // Findings removed while every recorded input stays the same (independent recheck, criterion 5): refused on both paths, file untouched,
      // and the assessment is not run over the altered file, even with Python available.
      const cut = JSON.parse(text); cut.assessment.riba_impacts = []; fs.writeFileSync(cur, JSON.stringify(cut));
      const full = () => ii.readInformationIntelligence(x.s, P, C, { packageRoot: ROOT });
      process.env.PMI_II_PYTHON = py;
      for (const read of [again, full]) { const q = await read(); assert.deepEqual([q.httpStatus, q.body.reason_code, q.body.view], [409, "II_ASSESSMENT_ALTERED", undefined]); }
      assert.equal(fs.readFileSync(cur, "utf8"), JSON.stringify(cut));
      fs.writeFileSync(cur, text);
      const seal = path.join(path.dirname(cur), "seal.json"), sealed = fs.readFileSync(seal, "utf8");
      for (const other of [null, "{}", "not json"]) {
        if (other === null) fs.rmSync(seal); else fs.writeFileSync(seal, other);
        for (const read of [again, full]) assert.equal((await read()).body.reason_code, "II_ASSESSMENT_UNSEALED");
      }
      fs.writeFileSync(seal, sealed);
      delete process.env.PMI_II_PYTHON;
      assert.equal((await again()).httpStatus, 200);
      const reg = path.join(store.resultDir(x.s, P, C), "activity_record.csv");
      fs.mkdirSync(path.dirname(reg), { recursive: true }); fs.writeFileSync(reg, "id,activity\nZ,z\n");
      assert.equal((await again()).body.reason_code, "II_ASSESSMENT_STALE");
      fs.rmSync(reg);
    } finally { process.env.PMI_II_PYTHON = py; }
    const r = await x.run();
    assert.deepEqual([r.ok, r.explicit, r.programme_inputs, r.response], [true, 1, "STORED", "NOT_SUPPLIED"]);
    assert.notEqual(r.ii_fingerprint, before.revision.fingerprint);
    const now = (await ii.readInformationIntelligence(x.s, P, C, { packageRoot: ROOT, persistedOnly: true })).body.view;
    assert.equal(now.status, "OK");
    assert.ok(now.result.riba_impacts.some((q) => q.activity_id === "A1"));
    assert.equal(store.activityNames(store.resultDir(x.s, P, C)).A1, "Columns, level 1");
    const reg = require("../src/activity_register.js").activityRegister(x.s, P, x.rec, now).body;
    const a1 = reg.activities.find((q) => q.activity_id === "A1");
    assert.deepEqual([a1.elements, a1.changed_elements, a1.baseline_concrete_m3], [1, 1, null]);
    assert.equal(reg.riba_findings_linked, reg.riba_findings);
    // A response computed against the earlier assessment is refused; one bound to the refreshed assessment is kept.
    const ids = { project_id: P, assessment_id: C, baseline: "REV-0001", revised: "REV-0002" };
    x.w("response.json", rebind(Object.assign({ ii_fingerprint: before.revision.fingerprint }, ids)).response);
    assert.equal((await x.run()).reason_code, "SCHEDULING_INPUTS_MISMATCH"); // computed from other programmes
    ["baseline_programme.json", "revised_programme.json"].forEach((n) => fs.rmSync(path.join(x.d, n))); // from here: binding through II only
    assert.equal((await x.run()).reason_code, "SCHEDULING_II_STALE");
    const fx = rebind(Object.assign({ ii_fingerprint: r.ii_fingerprint }, ids));
    x.w("response.json", fx.response);
    fs.mkdirSync(path.join(x.d, "selection_outputs")); x.w("selection_outputs/MS-REC-A.json", fx.selection); x.w("selection_outputs/MS-REC-B.json", fx.selection);
    const done = await x.run();
    assert.equal(done.ok, true);
    assert.deepEqual(done.selection_outputs, ["MS-REC-A: stored", "MS-REC-B: SELECTION_OUTPUT_INVALID"]);
  } finally {
    if (before0 === undefined) delete process.env.PMI_II_PYTHON; else process.env.PMI_II_PYTHON = before0;
    fs.rmSync(x.dir, { recursive: true, force: true });
  }
});

test("a delivery for other elements, activities, projects or revisions is refused and stores nothing", async () => {
  const x = setup(STUB);
  try {
    const map = (g, a, p) => x.w("explicit_map.json", [{ global_id: g, activity_id: a, provenance: p }]);
    const why = async () => { const r = await x.run(); assert.equal(r.reason_code, "REGISTER_REFUSED"); return r.problems.join("; "); };
    map("OTHER", "A1", "t"); assert.match(await why(), /not in this comparison/);
    map(COL, "A9", "t"); assert.match(await why(), /unknown activity/);
    map(COL, "A1", ""); assert.match(await why(), /no provenance/);
    map(COL, "A1", "t");
    x.w("revised_programme.json", Object.assign(x.pr("revised", "REV-0003"), { project_id: "P-OTHER" })); assert.match(await why(), /project_id.*revision_id/);
    const p = x.pr("revised", "REV-0002"); p.activities[0].input_state = "measured"; x.w("revised_programme.json", p); assert.match(await why(), /hypothetical_fixture/);
    fs.writeFileSync(path.join(x.d, "activity_record.csv"), "id,activity\nA1,a\nA1,b\n"); assert.match(await why(), /one row per activity/);
    assert.equal(fs.existsSync(store.resultDir(x.s, P, C)), false);
    assert.equal(fs.existsSync(path.join(x.s, P, "scheduling_inputs.json")), false);
  } finally { fs.rmSync(x.dir, { recursive: true, force: true }); }
});
