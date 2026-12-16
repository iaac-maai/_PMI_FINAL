"use strict";
// Conditions and input preparation of the live generation. Synthetic data only; no builder and no engine runs here.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const src = (f) => require(path.join(__dirname, "..", "src", f));
const gen = src("concrete_generation.js"), { explain } = src("recovery_explanation.js");
const CMP = "CMP-" + "1".repeat(32), H = { baseline: "a".repeat(64), revised: "b".repeat(64) };
const AUTH = { schema: "pmi-generation-authorization/1", scope: "CONCRETE_ONLY", project_id: "P-T", comparisons: [CMP], grants: ["Chloe Hraibeh", "Ahmed Belahcen", "Nandini Sunil Rathod"].map((c) => ({ contributor: c })) };
const CREW = { beam: { labour: { CONCRETE_PLACER: 4 }, equipment: {} } };
const ASSUME = { schema: "pmi-concrete-assumptions/1", classification: "HYPOTHETICAL", assumption_set: "T", crew_declarations_HYPOTHETICAL: CREW, recovery_declarations: [{ strategy_id: "T-1", crew_changes: [{ category: "beam", kind: "labour", trade: "CONCRETE_PLACER", new_count: 6 }] }] };

function withInputs(auth, assume, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-gen-")), keys = ["PMI_GENERATION_INPUTS_DIR", "PMI_ENGINES_DIR", "PMI_ORCHESTRATION_DIR"], old = keys.map((k) => process.env[k]);
  fs.writeFileSync(path.join(dir, "authorization.json"), JSON.stringify(auth));
  fs.writeFileSync(path.join(dir, "assumptions.json"), JSON.stringify(assume));
  fs.mkdirSync(path.join(dir, "pmi_orchestration"));
  fs.writeFileSync(path.join(dir, "pmi_orchestration", "ENGINE_IDENTITIES.sha256"), "0".repeat(64) + "  other.py\n");
  keys.forEach((k) => { process.env[k] = dir; });
  try { return fn(dir); } finally { keys.forEach((k, i) => { if (old[i] === undefined) delete process.env[k]; else process.env[k] = old[i]; }); fs.rmSync(dir, { recursive: true, force: true }); }
}
const gate = (id, p, c) => gen.gates(p || "P-T", c || CMP).gates.find((g) => g.id === id);

test("the authorization names the project and the comparison, and needs all three contributors", () => {
  withInputs(AUTH, ASSUME, () => {
    assert.equal(gate("AUTHORIZATION").ok, true);
    assert.equal(gate("AUTHORIZATION", "OTHER").reason_code, "COMPARISON_NOT_AUTHORIZED");
    assert.equal(gate("AUTHORIZATION", "P-T", "CMP-" + "2".repeat(32)).ok, false);
  });
  for (const a of [{ ...AUTH, grants: AUTH.grants.slice(1) }, { ...AUTH, scope: "WHOLE_BUILDING" }, { ...AUTH, comparisons: CMP }, null]) withInputs(a, ASSUME, () => assert.equal(gate("AUTHORIZATION").ok, false));
});

test("a further comparison needs both statements on file, unchanged, and the owner's permission for both IFC files", () => withInputs(AUTH, ASSUME, (dir) => {
  const crypto = require("node:crypto"), sha = (t) => crypto.createHash("sha256").update(t).digest("hex"), OTHER = "CMP-" + "2".repeat(32), list = path.join(dir, "allow.json"), old = process.env.PMI_GEOMETRY_ALLOWLIST;
  const rec = { assessment_id: OTHER, baseline: { file_sha256: H.baseline, original_filename: "a.ifc" }, revised: { file_sha256: H.revised, original_filename: "b.ifc" } };
  const code = (r) => gen.gates("P-X", OTHER, r === undefined ? rec : r).gates.find((g) => g.id === "AUTHORIZATION").reason_code;
  const grant = (c) => ({ contributor: c, covers: "ADDITIONAL_IFC_COMPARISONS", message: c.slice(0, 5) + ".txt", message_sha256: sha("ok " + c) }), both = ["Chloe Hraibeh", "Ahmed Belahcen"];
  const standing = (grants) => fs.writeFileSync(path.join(dir, "standing_admission.json"), JSON.stringify({ schema: "pmi-standing-admission/1", scope: "CONCRETE_ONLY", grants }));
  const allow = (a, b) => fs.writeFileSync(list, JSON.stringify({ allowed: [{ name: "a.ifc", sha256: H.baseline, programmes: a }, { name: "b.ifc", sha256: H.revised, programmes: b }] }));
  try {
    process.env.PMI_GEOMETRY_ALLOWLIST = list; fs.mkdirSync(path.join(dir, "standing")); both.forEach((c) => fs.writeFileSync(path.join(dir, "standing", c.slice(0, 5) + ".txt"), "ok " + c));
    allow(true, true); assert.equal(code(), "COMPARISON_NOT_AUTHORIZED");
    standing([grant(both[0])]); assert.equal(code(), "OWNER_PERMISSION_NOT_ON_FILE");
    standing(both.map(grant)); assert.equal(code(), null); assert.equal(code(null), "COMPARISON_NOT_AUTHORIZED");
    assert.equal(code({ ...rec, revised: { ...rec.revised, original_filename: "MALAGA_x.ifc" } }), "IFC_OWNER_PERMISSION_MISSING");
    allow(true, false); assert.equal(code(), "IFC_OWNER_PERMISSION_MISSING"); allow(true, true);
    fs.writeFileSync(path.join(dir, "standing", "Ahmed.txt"), "changed"); assert.equal(code(), "OWNER_PERMISSION_NOT_ON_FILE");
  } finally { if (old === undefined) delete process.env.PMI_GEOMETRY_ALLOWLIST; else process.env.PMI_GEOMETRY_ALLOWLIST = old; }
}));

test("changed engine list, builder or rates stop generation, and nothing is written", () => withInputs(AUTH, ASSUME, (dir) => {
  for (const [id, code] of [["ENGINE_IDENTITY", "ENGINE_IDENTITY_MISMATCH"], ["BUILDER_IDENTITY", "BUILDER_IDENTITY_MISMATCH"], ["DECLARED_INPUTS", "DECLARED_INPUTS_INVALID"]]) assert.equal(gate(id).reason_code, code);
  const store = path.join(dir, "store"), s = gen.start(store, "P-T", { assessment_id: CMP }, "Test", { now: () => null });
  assert.deepEqual([s.ok, s.status, fs.existsSync(store)], [false, 403, false]);
}));

test("without configuration every condition fails closed", () => {
  const old = process.env.PMI_GENERATION_INPUTS_DIR;
  delete process.env.PMI_GENERATION_INPUTS_DIR;
  try { const g = gen.gates("P-T", CMP); assert.equal(g.ready, false); assert.equal(g.gates.find((x) => x.id === "AUTHORIZATION").ok, false); } finally { if (old !== undefined) process.env.PMI_GENERATION_INPUTS_DIR = old; }
});

const values = (v, grade) => ({ authored_quantities: { Q: { NetVolume: v } }, material: { constituent_materials: [{ name: grade || "C30/37", category: "Concrete" }] } });
const record = () => ({ project_id: "P-T", assessment_id: CMP, baseline: { revision_id: "R1", file_sha256: H.baseline, original_filename: "a.ifc" }, revised: { revision_id: "R2", file_sha256: H.revised, original_filename: "b.ifc" },
  result: { rows: [{ global_id: "g2", ifc_class: "IfcBeam", category: "modified", original_values: values(1), revised_values: values(2, "C40/50") }, { global_id: "g1", ifc_class: "IfcColumn", category: "added", original_values: null, revised_values: values(3) }] } });
const ifc = () => ({ baseline: { sha256: H.baseline, storeys: [{ name: "Up", elevation: 3 }, { name: "Down", elevation: 0 }], elements: { g2: { ifc_class: "IfcBeam", storey: "Up", net_volume_m3: 1 } } },
  revised: { sha256: H.revised, storeys: [{ name: "Up", elevation: 3 }, { name: "Down", elevation: 0 }], elements: { g2: { ifc_class: "IfcBeam", storey: "Up", net_volume_m3: 2 }, g1: { ifc_class: "IfcColumn", storey: null, net_volume_m3: 3 } } } });

test("builder input: volumes per side, storeys from the IFC file in order of height, nothing filled in", () => {
  const i = gen.buildIntake("P-T", record(), ASSUME, ifc());
  assert.deepEqual(i.floor_order, ["Down", "Up"]);
  assert.deepEqual(i.baseline_concrete_elements.map((e) => [e.global_id, e.floor, e.category, e.material_grade, e.volume_m3]), [["g2", "Up", "beam", "C30/37", 1]]);
  assert.deepEqual(i.revised_concrete_elements.map((e) => [e.global_id, e.floor, e.category, e.material_grade, e.volume_m3]), [["g1", null, "column", "C30/37", 3], ["g2", "Up", "beam", "C40/50", 2]]);
});

test("builder input is refused when the IFC file and the stored comparison disagree", () => {
  const bad = (code, f) => { const x = ifc(); f(x); assert.throws(() => gen.buildIntake("P-T", record(), ASSUME, x), { code: code }); };
  bad("IFC_FILE_CHANGED", (x) => { x.revised.sha256 = "c".repeat(64); });
  bad("IFC_QUANTITY_MISMATCH", (x) => { x.revised.elements.g2.net_volume_m3 = 2.1; });
  bad("IFC_QUANTITY_MISMATCH", (x) => { delete x.baseline.elements.g2; });
  bad("IFC_STOREYS_UNUSABLE", (x) => { x.revised.storeys[0].elevation = 4; });
  bad("IFC_STOREYS_UNUSABLE", (x) => { x.baseline.storeys[1].elevation = 3; x.revised.storeys[1].elevation = 3; });
});

test("recovery explanation: a wait for the next day disappears, and working time differs from completion time", () => {
  const row = (id, pre, s, f) => ({ id: id, predecessors: pre, start: s, finish: f, segments: [[s, f]] });
  const D = (d, h) => `2027-03-0${d}T${h}+00:00`, check = { validated: true, resource_conflicts: [], capacity_checks: [{ status: "PASS" }] };
  const inputs = { revised: { calendar: { working_windows: [1, 2].map((d) => ({ weekday: d, start: "08:00", end: "16:00" })) }, deadlines: [], activities: [{ id: "C", duration_minutes: 240 }, { id: "B", duration_minutes: 270 }] } };
  const alt = (id) => ({ strategy_id: id, status: "COMPUTED", proof: "PROVEN_OPTIMAL", modifications_applied: [{ op: "set_activity_duration", activity_id: "B", duration_minutes: 180 }], schedule: { cpsat: { result: check } },
    programme_output: { gantt_rows: [row("C", [], D(1, "08:00"), D(1, "12:00")), row("B", ["C"], D(1, "12:00"), D(1, "15:00"))] } });
  const resp = { programme_output: { revised_draft: { gantt_rows: [row("C", [], D(1, "08:00"), D(1, "12:00")), row("B", ["C"], D(2, "08:00"), D(2, "12:30"))] } }, recovery: { alternatives: [alt("T-1"), alt("T-2"), alt("HIDDEN")] } };
  const x = explain(resp, inputs, ASSUME, (id) => id === "HIDDEN"), o = x.options[0];
  assert.deepEqual(x.options.map((v) => [v.strategy_id, v.same_completion_as]), [["T-1", ["T-2"]], ["T-2", ["T-1"]]]);
  assert.deepEqual([o.working_minutes_saved, o.completion_earlier_minutes, o.working_days_before, o.working_days_after], [90, 1290, 2, 1]);
  assert.deepEqual(o.day_breaks_removed, [{ activity_id: "B", after: "C", minutes_left: 240, minutes_needed: 270, reason: "DOES_NOT_FIT_IN_DAY", minutes_left_after: 240, minutes_needed_after: 180 }]);
  assert.deepEqual(o.activities.map((a) => a.effect), ["UNCHANGED", "CREW_CHANGED"]);
  assert.deepEqual(o.crew_changes, [{ category: "beam", kind: "labour", trade: "CONCRETE_PLACER", before: 4, after: 6 }]);
  assert.equal(explain(resp, inputs, null, () => false).options[0].crew_changes, null); // imported result: crews are not guessed
});

test("stored programmes: latest, previous and imported, numbered by age, read without a change to any file", () => {
  const crypto = require("node:crypto"), sha = (t) => crypto.createHash("sha256").update(t).digest("hex"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-prog-"));
  const base = src("scheduling_result_store.js").resultDir(dir, "P-T", CMP), ids = ["GEN-" + "a".repeat(16), "GEN-" + "b".repeat(16)];
  // The archive folder carries the id of the run that replaced the programme; the programme's own id is in its provenance.
  const put = (folder, day, run, broken) => {
    const text = JSON.stringify({ revised: { cpsat: { result: { completion_local: `2027-03-${day}T15:45+00:00` } } } }), d = path.join(base, folder);
    fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "response.json"), broken ? text + " " : text);
    fs.writeFileSync(path.join(d, "provenance.json"), JSON.stringify({ response_sha256: sha(text), received_utc: `2026-12-${day}T10:00:00.000Z`, source_class: run ? "LOCAL_BRIDGE_RUN" : "EXTERNAL_ORCHESTRATION_RUN", ...(run ? { generation: { run_id: run } } : {}) }));
  };
  const read = () => fs.readdirSync(base, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => sha(fs.readFileSync(path.join(f.parentPath || f.path, f.name)))).sort().join();
  const list = () => gen.programmes(dir, "P-T", CMP).map((p) => [p.number, p.run_id, p.status, p.in_use, p.completion && p.completion.slice(0, 10)]);
  try {
    assert.deepEqual(list(), []);
    put("concrete", "10"); assert.deepEqual(list(), [[1, null, "IMPORTED", true, "2027-03-10"]]);
    put(path.join("concrete_archive", ids[0]), "10"); put("concrete", "11", ids[0]);
    assert.deepEqual(list(), [[2, ids[0], "LATEST", true, "2027-03-11"], [1, null, "IMPORTED", false, "2027-03-10"]]);
    put(path.join("concrete_archive", ids[1]), "11", ids[0]); put("concrete", "12", ids[1]); fs.mkdirSync(path.join(base, "concrete_archive", "other"));
    const before = read();
    assert.deepEqual(list().map((x) => x.slice(0, 3)), [[3, ids[1], "LATEST"], [2, ids[0], "PREVIOUS"], [1, null, "IMPORTED"]]);
    assert.equal(read(), before);
    put("concrete", "13", ids[1], true); assert.equal(list()[0][4], null); // a result that does not match its recorded SHA-256 gives no date
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
