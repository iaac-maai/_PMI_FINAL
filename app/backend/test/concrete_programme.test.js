"use strict";
// Concrete-only import: traceability to the IFC volumes, separation from the declared-stage set, dates and selection.
// SYNTHETIC two-element case. Schedule rows are written by the test; no scheduler runs.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
const store = require("../src/scheduling_result_store.js");
const cp = require("../src/concrete_programme.js");
const H = "hypothetical_fixture", P = "P-C", C = "CMP-" + "4".repeat(32), B = "a".repeat(64), R = "b".repeat(64);
const val = (v) => ({ material: { entity: "IfcMaterial", Name: "C30/37" }, authored_quantities: { Q: { NetVolume: v } } });
const record = { project_id: P, assessment_id: C, baseline: { revision_id: "REV-0001", file_sha256: B }, revised: { revision_id: "REV-0002", file_sha256: R }, result: { rows: [
  { global_id: "S", ifc_class: "IfcSlab", category: "modified", original_values: val(40), revised_values: val(50) },
  { global_id: "F", ifc_class: "IfcFooting", category: "unchanged", original_values: val(2), revised_values: val(2) }] } };
const iiView = { status: "OK", revision: { fingerprint: "f".repeat(64), baseline_sha256: B, revised_sha256: R }, activity_associations: { explicit: [{ global_id: "S", activity_id: "STAGE" }] },
  result: { potential_requirements: [{ requirement_id: "Q", global_id: "S" }], riba_impacts: [{ riba_stage: 4, requirement_id: "Q", activity_id: "STAGE" }] } };

function delivery(dir) {
  const w = (n, o) => fs.writeFileSync(path.join(dir, n), typeof o === "string" ? o : JSON.stringify(o));
  fs.mkdirSync(dir, { recursive: true });
  w("activity_record.csv", "id,activity,predecessors,quantity_types\nA,Slab,,\n");
  w("explicit_map.json", [{ global_id: "S", activity_id: "A", provenance: "test" }]);
  w("recovery_strategies.json", [{ strategy_id: "X", modifications: [] }]);
  [["baseline", "REV-0001", 40, 300], ["revised", "REV-0002", 50, 375]].forEach(([s, rev, vol, min]) => {
    w(s + "_programme.json", { project_id: P, revision_id: rev, role: s, activities: [{ id: "A", duration_minutes: min, reference_cost_eur: vol * 145, input_state: H }] });
    w(s + "_concrete_activity_register.json", [{ activity_id: "A", global_ids: ["S"], floor: "L01", element_category: "slab", concrete_volume_m3: vol, productivity: { labour_h_per_unit: { T: 0.5 }, equipment_h_per_unit: {} },
      declared_crew_HYPOTHETICAL: { labour: { T: 4 } }, tick_minutes: 15, duration_minutes: min, direct_cost_eur: vol * 145, rate_record: { code: "HYP-SLAB", unit_cost: 145 } }]);
    w(s + "_unavailable_elements.json", [{ global_id: "F", reason: "no category" }]);
  });
  return w;
}
function withCase(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "conc-")), d = path.join(dir, "d");
  try { fn(path.join(dir, "s"), d, delivery(d)); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const change = (d, n, f) => { const p = path.join(d, n), o = JSON.parse(fs.readFileSync(p, "utf8")); f(o); fs.writeFileSync(p, JSON.stringify(o)); };

test("volumes, durations and costs follow from the IFC quantities and the declared rates", () => withCase((s, d) => {
  assert.equal(cp.importInputs(s, P, record, d).ok, true);
  const v = cp.view(s, P, record, iiView).body;
  assert.deepEqual(v.totals, { baseline: { concrete_m3: 40, minutes: 300, cost_eur: 5800 }, revised: { concrete_m3: 50, minutes: 375, cost_eur: 7250 } });
  assert.deepEqual(v.not_scheduled.revised, { elements: 1, concrete_m3: 2 });
  assert.deepEqual([v.findings_linked, v.activities[0].riba[1].findings, v.dates_available], [1, 1, false]);
}));

test("a figure that does not follow from its source is refused, and nothing is stored", () => {
  const reg = "revised_concrete_activity_register.json", prog = "revised_programme.json";
  const cases = [[reg, (o) => { o[0].concrete_volume_m3 = 49; }, /volume differs/], [reg, (o) => { o[0].duration_minutes = 360; }, /duration does not follow/], [prog, (o) => { o.activities[0].reference_cost_eur = 1; }, /cost does not follow/],
    [prog, (o) => { o.revision_id = "REV-0003"; }, /another project or revision/], ["revised_unavailable_elements.json", (o) => { o.pop(); }, /neither scheduled nor listed/], [prog, (o) => { o.activities[0].input_state = "measured"; }, /not marked hypothetical/]];
  cases.forEach(([file, f, why]) => withCase((s, d) => {
    change(d, file, f);
    const r = cp.importInputs(s, P, record, d);
    assert.equal(r.ok, false); assert.match(r.problems.join("; "), why);
    assert.equal(fs.existsSync(path.join(s, P)), false);
  }));
});

test("dates are accepted only for these programmes and stay apart from the declared stages", () => withCase((s, d) => {
  const hash = (n) => crypto.createHash("sha256").update(store.canonical(JSON.parse(fs.readFileSync(path.join(d, n), "utf8")))).digest("hex");
  const po = (f) => ({ approval_status: "NOT_APPROVED", gantt_rows: [{ id: "A", start: "2027-03-01T08:00+00:00", finish: f, segments: [["2027-03-01T08:00+00:00", f]], predecessors: [], resources: {}, cpm_critical: true }] });
  const resp = { status: "COMPUTED_DRAFT", approval_status: "NOT_APPROVED", project_id: P, assessment_id: "CONC-ASSESS-" + C, baseline_revision_id: "REV-0001", revised_revision_id: "REV-0002", information_intelligence: { status: "NOT_SUPPLIED" },
    input_fingerprints: { baseline: hash("baseline_programme.json"), revised: "0".repeat(64) }, programme_output: { baseline: po("2027-03-01T13:00+00:00"), revised_draft: po("2027-03-01T14:15+00:00") } };
  const prov = { source_class: "EXTERNAL_ORCHESTRATION_RUN", executed_by: "t", received_utc: "t" }, save = () => store.saveResponse(s, P, record, resp, iiView, prov, "concrete");
  assert.equal(save().reason_code, "SCHEDULING_INPUTS_MISSING");
  cp.importInputs(s, P, record, d);
  assert.equal(save().reason_code, "SCHEDULING_INPUTS_MISMATCH");
  resp.input_fingerprints.revised = hash("revised_programme.json");
  assert.equal(save().ok, true);
  const v = store.view(store.loadResponse(s, P, record, iiView, "concrete"), record, { state: "CURRENT" });
  assert.equal(v.scope, "CONCRETE_ONLY");
  assert.equal(v.result.information.by_activity.A.riba_impacts.length, 1);
  assert.equal(store.hasResponse(s, P, C), false);
  // Ahmed's final delivery names the same comparison with its own prefix. Another comparison is still refused.
  resp.assessment_id = "MS-QDF-" + C; assert.equal(save().ok, true);
  resp.assessment_id = "MS-QDF-CMP-" + "5".repeat(32); assert.equal(save().reason_code, "SCHEDULING_COMPARISON_MISMATCH");
}));

test("a recovery option that declares no cost has an unavailable cost effect, not zero", () => withCase((s, d) => {
  const hash = (n) => crypto.createHash("sha256").update(store.canonical(JSON.parse(fs.readFileSync(path.join(d, n), "utf8")))).digest("hex");
  change(d, "recovery_strategies.json", (o) => { o[0].modifications = [{ op: "set_activity_duration", activity_id: "A", duration_minutes: 180 }]; o.push({ strategy_id: "Y", modifications: [{ op: "set_cost", reference_cost_eur: 9 }] }); });
  const cost = { status: "COMPUTED_DIRECT_DECLARED_ONLY", baseline_total_eur: 7250, revised_total_eur: 7250, difference_eur: 0 }, f = "2027-03-01T13:00+00:00";
  const po = { gantt_rows: [{ id: "A", start: "2027-03-01T08:00+00:00", finish: f, segments: [["2027-03-01T08:00+00:00", f]], predecessors: [] }] };
  const resp = { status: "COMPUTED_DRAFT", approval_status: "NOT_APPROVED", project_id: P, assessment_id: "MS-QDF-" + C, baseline_revision_id: "REV-0001", revised_revision_id: "REV-0002",
    input_fingerprints: { baseline: hash("baseline_programme.json"), revised: hash("revised_programme.json") }, programme_output: { baseline: po, revised_draft: po },
    recovery: { status: "EVALUATED", alternatives: ["X", "Y"].map((id) => ({ strategy_id: id, status: "COMPUTED", cost_impact_vs_revised: cost, cost_impact_vs_baseline: cost })) } };
  cp.importInputs(s, P, record, d);
  assert.equal(store.saveResponse(s, P, record, resp, iiView, { source_class: "EXTERNAL_ORCHESTRATION_RUN", executed_by: "t", received_utc: "t", note: "limits" }, "concrete").ok, true);
  const v = store.view(store.loadResponse(s, P, record, iiView, "concrete"), record, { state: "CURRENT" }), [x, y] = v.result.recovery.alternatives;
  assert.deepEqual([x.cost_impact_vs_revised.status, x.cost_impact_vs_revised.difference_eur, x.cost_impact_vs_baseline.revised_total_eur], ["UNAVAILABLE", "NOT_AVAILABLE", "NOT_AVAILABLE"]);
  assert.equal(y.cost_impact_vs_revised.difference_eur, 0);
  assert.equal(v.provenance.note, "limits");
}));

test("a declared split keeps the element's volume and counts its findings once", () => withCase((s, d) => {
  const half = (id, sec) => (o) => Object.assign(o, { activity_id: id, concrete_volume_m3: 25, pour_sections: [sec], duration_minutes: 195, direct_cost_eur: 3625 });
  change(d, "revised_concrete_activity_register.json", (o) => { o.push(JSON.parse(JSON.stringify(o[0]))); half("A", "1/2")(o[0]); half("B", "2/2")(o[1]); });
  change(d, "revised_programme.json", (o) => { o.activities = ["A", "B"].map((id) => ({ id, duration_minutes: 195, reference_cost_eur: 3625, input_state: H })); });
  assert.match(cp.importInputs(s, P, record, d).problems.join("; "), /not linked to its activity/);
  change(d, "explicit_map.json", (o) => { o.push({ global_id: "S", activity_id: "B", provenance: "test" }); });
  assert.equal(cp.importInputs(s, P, record, d).ok, true);
  const v = cp.view(s, P, record, iiView).body;
  assert.equal(v.totals.revised.concrete_m3, 50);
  assert.deepEqual([v.comparable, v.findings_linked, v.activities.map((a) => a.riba[1].findings)], [true, 1, [1, 0]]);
  change(d, "revised_concrete_activity_register.json", (o) => { o.forEach((r) => { r.pour_sections = null; }); });
  assert.match(cp.importInputs(s, P, record, d).problems.join("; "), /more than once without a declared split/);
}));

test("an element left out of one programme only is reported, so the totals are not read as a saving", () => withCase((s, d) => {
  change(d, "revised_concrete_activity_register.json", (o) => { o.pop(); });
  change(d, "revised_programme.json", (o) => { o.activities.pop(); });
  change(d, "revised_unavailable_elements.json", (o) => { o.push({ global_id: "S", reason: "too long" }); });
  assert.equal(cp.importInputs(s, P, record, d).ok, true);
  const v = cp.view(s, P, record, iiView).body;
  assert.deepEqual([v.comparable, v.uneven_elements], [false, [{ global_id: "S", ifc_class: "IfcSlab", missing_from: "revised", concrete_m3: 50 }]]);
}));

test("a missing file is reported as incomplete data; only a comparison without any import counts as not imported", () => withCase((s, d) => {
  assert.deepEqual(cp.view(s, P, record, iiView), { ok: false, status: 404, reason_code: "CONCRETE_REGISTER_MISSING" });
  cp.importInputs(s, P, record, d);
  for (const n of ["explicit_map.json", "activity_record.csv"]) {
    const f = path.join(store.resultDir(s, P, C, "concrete"), n), text = fs.readFileSync(f);
    fs.rmSync(f);
    assert.deepEqual(cp.view(s, P, record, iiView), { ok: false, status: 409, reason_code: "CONCRETE_REGISTER_INCOMPLETE" });
    fs.writeFileSync(f, text);
  }
  assert.equal(cp.view(s, P, record, iiView).ok, true);
}));
