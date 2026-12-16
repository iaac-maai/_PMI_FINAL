"use strict";
// RC14 W03: the strength class is read from the material name the same way in the model check, the volume figures and the programme input.
// Known volume, schedulable volume and the reasons for leaving an element out are reported apart. Nothing is estimated. Synthetic data only.
const test = require("node:test"), assert = require("node:assert/strict");
const { gradeOf, side, concreteQuantities } = require("../src/concrete_quantities.js");
const { classify, summarize } = require("../src/ifc_readiness.js");
const gen = require("../src/concrete_generation.js");
const RATES = ["column", "beam", "slab"].map((category) => ({ category, grade: "C30/37" }));

test("the strength class is read from the material name, and never guessed", () => {
  for (const [name, cat, want] of [["C30/37", null, "C30/37"], ["Concrete C30/37", "concrete", "C30/37"], ["Concrete C30/37", null, "C30/37"], ["C30/37 concrete", null, "C30/37"], ["Beton C30/37", null, "C30/37"],
    ["c30/37", null, "C30/37"], ["Concrete C25/30", "concrete", "C25/30"], ["Concrete", "concrete", null], ["Concrete C30/37 or C35/45", "concrete", null], ["Steel S355", null, null], ["Glass C30/37", null, null], ["LC30/37", "concrete", null], ["Concrete C30/370", "concrete", null], ["Concrete C31/37", "concrete", null], ["Concrete C100/115", "concrete", "C100/115"]])
    assert.equal(gradeOf(name, cat), want, name);
});
test("the C30/37 contradiction: an element named 'Concrete C30/37' with a NetVolume is ready", () => {
  const e = { global_id: "B1", ifc_class: "IfcBeam", name: "B1", storey: "Level 1", net_volumes: [0.4875], materials: [{ name: "Concrete C30/37", category: "concrete" }] };
  assert.equal(classify(e, RATES), "READY");
  assert.equal(classify(Object.assign({}, e, { materials: [{ name: "Concrete C25/30", category: "concrete" }] }), RATES), "NO_RATE");
  assert.equal(classify(Object.assign({}, e, { materials: [{ name: "Concrete", category: "concrete" }] }), RATES), "NO_GRADE");
  assert.equal(classify(Object.assign({}, e, { net_volumes: [] }), RATES), "NO_VOLUME");
});
test("known volume stays visible when an element cannot be scheduled", () => {
  const m = (n, g, v) => ({ global_id: n, ifc_class: "IfcColumn", name: n, storey: "L1", net_volumes: v, materials: [{ name: "Concrete " + g, category: "concrete" }] });
  const s = summarize({ storeys: [{ name: "L1", elevation: 0 }], duplicate_global_ids: [], elements: [m("A", "C30/37", [1]), m("B", "C25/30", [2]), m("C", "C30/37", [])] }, RATES);
  assert.deepEqual([s.totals.known, s.totals.known_m3, s.totals.ready, s.totals.schedulable_m3, s.totals.not_ready], [2, 3, 1, 1, 2]);
  const rate = s.issues.find((i) => i.code === "NO_RATE").examples[0], vol = s.issues.find((i) => i.code === "NO_VOLUME").examples[0];
  assert.deepEqual([rate.grade, rate.volume_m3, vol.grade, vol.volume_m3], ["C25/30", 2, "C30/37", null]);
});
// A stored comparison row as the comparison worker writes it.
const row = (id, cls, cat, b, r) => ({ global_id: id, ifc_class: cls, category: cat, original_values: b, revised_values: r });
const val = (v, mesh, name) => ({ material: { constituent_materials: [{ name: name || "Concrete C30/37", category: "concrete" }] }, authored_quantities: v === null ? {} : { Qto: { NetVolume: v } }, geometry: { mesh_volume_m3: mesh } });
const REC = { project_id: "P", assessment_id: "CMP-x", baseline: { file_sha256: "a" }, revised: { file_sha256: "b" }, result: { rows: [
  row("C1", "IfcColumn", "unchanged", val(0.348, 0.348), val(0.348, 0.348)), row("C2", "IfcColumn", "modified", val(null, 0.348), val(null, 0.812)),
  row("C3", "IfcColumn", "removed", val(null, 0.348), null), row("B9", "IfcBeam", "added", null, val(null, 0.1875)), row("S1", "IfcSlab", "unchanged", val(3.44205, 3.44205), val(3.44205, 3.44205))] } };

test("volume figures: known per model, difference, uncounted elements with their geometry check volume", () => {
  const q = concreteQuantities(REC);
  assert.equal(q.status, "PARTIAL"); assert.deepEqual([q.totals.baseline_m3, q.totals.revised_m3, q.totals.delta_m3], [3.79005, 3.79005, 0]);
  assert.deepEqual(q.unresolved.map((u) => u.global_id).sort(), ["B9", "C2", "C3"]);
  assert.equal(side(REC.result.rows[1].original_values).grade, "C30/37");
});
test("the programme gate names the models without any schedulable element", () => {
  const rates = { records: RATES };
  const ok = gen.gates("P", "CMP-x", REC, require("node:os").tmpdir()).gates.find((g) => g.id === "SCHEDULABLE_ELEMENTS");
  assert.ok(ok, "gate present");
  const none = JSON.parse(JSON.stringify(REC)); none.result.rows = none.result.rows.filter((r) => r.global_id !== "C1" && r.global_id !== "S1");
  assert.ok(gen.CATEGORY.IfcBeam && rates.records.length === 3);
  const g = gen.gates("P", "CMP-x", none, require("node:os").tmpdir()).gates.find((x) => x.id === "SCHEDULABLE_ELEMENTS");
  assert.equal(g.ok, false); assert.equal(g.reason_code, "NO_SCHEDULABLE_ELEMENTS");
});

// ---------- RC14 W05: resolved volumes (authored, else measured from the geometry) flow into every figure ----------
const geo = (v, method) => ({ source: "GEOMETRY", volume_m3: v, boundary: "NET", unit: "m3", method: method || "extruded profile x depth; no openings, so net equals gross", validation: "GEOMETRY, agrees" });
const auth = (v) => ({ source: "AUTHORED", volume_m3: v, boundary: "NET", unit: "m3", method: "authored IFC NetVolume", validation: "AUTHORED, agrees with the geometry" });
const none = (g, text) => ({ source: null, volume_m3: null, reason: { authored: "MISSING", geometry: g, text: text } });
const RES = { baseline: { units: { length_to_m: 1, volume_to_m3: 1 }, elements: { C1: auth(0.348), C2: geo(0.348), C3: geo(0.348), S1: auth(3.44205) } },
  revised: { units: { length_to_m: 1, volume_to_m3: 1 }, elements: { C1: auth(0.348), C2: geo(0.812), B9: geo(0.1875), S1: auth(3.44205) } } };

test("resolved volumes: geometry fills the gaps, the source is kept per element and per total", () => {
  const q = concreteQuantities(REC, RES);
  assert.equal(q.status, "AVAILABLE"); assert.equal(q.unresolved.length, 0);
  assert.deepEqual([q.totals.baseline_m3, q.totals.revised_m3, q.totals.delta_m3], [0.348 + 0.348 + 0.348 + 3.44205, 0.348 + 0.812 + 0.1875 + 3.44205, 0.812 + 0.1875 - 0.348 - 0.348].map((v) => Math.round(v * 1e9) / 1e9));
  const c2 = q.elements.find((e) => e.global_id === "C2");
  assert.deepEqual([c2.baseline_source, c2.revised_source, c2.baseline_m3, c2.revised_m3], ["GEOMETRY", "GEOMETRY", 0.348, 0.812]);
  assert.equal(q.elements.find((e) => e.global_id === "C1").baseline_source, "AUTHORED");
  assert.deepEqual(q.by_source.baseline.GEOMETRY, { count: 2, m3: 0.696 }); assert.deepEqual(q.by_source.revised.AUTHORED, { count: 2, m3: 3.79005 });
  assert.equal(q.resolution.baseline, "RESOLVED"); assert.match(q.basis, /measured from the IFC geometry/);
});
test("an element the geometry cannot measure stays unresolved, with the reason, and is not counted", () => {
  const res = JSON.parse(JSON.stringify(RES)); res.revised.elements.C2 = none("NET_NOT_ESTABLISHED", "an opening cannot be measured");
  const q = concreteQuantities(REC, res), u = q.unresolved.find((x) => x.global_id === "C2");
  assert.equal(q.status, "PARTIAL"); assert.deepEqual(u.sides, ["revised"]); assert.equal(u.reason, "NO_RESOLVED_VOLUME"); assert.equal(u.geometry_status, "NET_NOT_ESTABLISHED");
  assert.match(u.reason_text, /an opening cannot be measured/);
  assert.ok(!q.elements.some((e) => e.global_id === "C2"));
});
test("no resolution for a file: authored volumes only, as before", () => {
  const q = concreteQuantities(REC, { baseline: null, revised: null });
  assert.equal(q.resolution.baseline, "NOT_RUN"); assert.deepEqual(q.unresolved.map((u) => u.global_id).sort(), ["B9", "C2", "C3"]);
});
test("the model check counts measured volumes apart from authored ones", () => {
  const m = (n, v) => ({ global_id: n, ifc_class: "IfcColumn", name: n, storey: "L1", net_volumes: v, materials: [{ name: "Concrete C30/37", category: "concrete" }] });
  const raw = { storeys: [{ name: "L1", elevation: 0 }], duplicate_global_ids: [], elements: [m("A", [1]), m("B", []), m("C", [])] };
  const s = summarize(raw, RATES, { elements: { A: auth(1), B: geo(0.5), C: none("GEOMETRY_UNSUPPORTED", "body of type IfcBooleanClippingResult") } });
  assert.deepEqual([s.totals.known, s.totals.known_m3, s.totals.authored_m3, s.totals.geometry_m3, s.totals.ready, s.totals.schedulable_m3], [2, 1.5, 1, 0.5, 2, 1.5]);
  const nv = s.issues.find((i) => i.code === "NO_VOLUME");
  assert.equal(nv.count, 1); assert.equal(nv.examples[0].geometry_status, "GEOMETRY_UNSUPPORTED"); assert.match(nv.examples[0].reason, /BooleanClipping/);
  assert.equal(s.resolution, "RESOLVED");
});
test("builder input: a measured volume carries its method; an authored one must equal the file read again", () => {
  const H2 = { baseline: "a".repeat(64), revised: "b".repeat(64) };
  const rec = { project_id: "P", assessment_id: "CMP-x", baseline: { revision_id: "R1", file_sha256: H2.baseline, original_filename: "small_frame_baseline.ifc" }, revised: { revision_id: "R2", file_sha256: H2.revised, original_filename: "small_frame_revised.ifc" }, result: REC.result };
  const st = (els) => ({ storeys: [{ name: "L1", elevation: 0 }], elements: els });
  const ifcRead = () => ({ baseline: Object.assign({ sha256: H2.baseline }, st({ C1: { ifc_class: "IfcColumn", storey: "L1", net_volume_m3: 0.348 }, C2: { ifc_class: "IfcColumn", storey: "L1", net_volume_m3: null }, C3: { ifc_class: "IfcColumn", storey: "L1", net_volume_m3: null }, S1: { ifc_class: "IfcSlab", storey: "L1", net_volume_m3: 3.44205 } })),
    revised: Object.assign({ sha256: H2.revised }, st({ C1: { ifc_class: "IfcColumn", storey: "L1", net_volume_m3: 0.348 }, C2: { ifc_class: "IfcColumn", storey: "L1", net_volume_m3: null }, B9: { ifc_class: "IfcBeam", storey: "L1", net_volume_m3: null }, S1: { ifc_class: "IfcSlab", storey: "L1", net_volume_m3: 3.44205 } })) });
  const ASSUME2 = { assumption_set: "T", schema: "pmi-concrete-assumptions/1" };
  const i = gen.buildIntake("P", rec, ASSUME2, ifcRead(), RES);
  const c2 = i.revised_concrete_elements.find((e) => e.global_id === "C2"), c1 = i.revised_concrete_elements.find((e) => e.global_id === "C1");
  assert.equal(c2.volume_m3, 0.812); assert.match(c2.extraction_method, /^measured from IFC geometry: extruded profile x depth.*checked against the geometry kernel/);
  assert.equal(c1.extraction_method, "authored IFC NetVolume");
  assert.equal(i.revised_concrete_elements.length, 4); assert.equal(i.baseline_concrete_elements.length, 4);
  const r2 = ifcRead(); r2.revised.elements.C1.net_volume_m3 = 0.35;
  assert.throws(() => gen.buildIntake("P", rec, ASSUME2, r2, RES), { code: "IFC_QUANTITY_MISMATCH" }); // authored must equal the file read again
});
