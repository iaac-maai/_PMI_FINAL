"use strict";
// Predictive V2: feature extraction from a stored programme, the capability judgement, the pinned validation record and isolation from the deterministic pipeline.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const f = require("../src/predictive_features.js");
const mk = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pv2-")), d = path.join(root, "P", "scheduling", "C", "concrete"); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "revised_concrete_activity_register.json"), JSON.stringify([
    { activity_id: "A1", global_ids: ["g1", "g2"], floor: "L1", element_category: "slab", material: "C30/37", concrete_volume_m3: 12.5, working_hours_per_day: 8 },
    { activity_id: "A2", global_ids: ["g3"], floor: "L1", element_category: "wall", material: "C30/37", concrete_volume_m3: 4, working_hours_per_day: 8 },
    { activity_id: "A3", global_ids: ["g4"], floor: "L1", element_category: "wall", material: "C30/37", concrete_volume_m3: 4, working_hours_per_day: 0 }]));
  fs.writeFileSync(path.join(d, "revised_programme.json"), JSON.stringify({ activities: [{ id: "A1", duration_minutes: 960 }, { id: "A2", duration_minutes: 240 }, { id: "A3", duration_minutes: 60 }], edges: [{ predecessor_id: "A1", successor_id: "A2" }] }));
  return root;
};
test("features come only from the stored programme; durations are calculations; unavailable features stay unavailable", () => {
  const e = f.extract(mk(), "P", "C");
  assert.equal(e.available, true); assert.equal(e.activities, 2); // A3 has no working hours per day: not guessed, not included
  const a = e.sample.find((x) => x.activity_id === "A1"), b = e.sample.find((x) => x.activity_id === "A2");
  assert.deepEqual([a.planned_working_days, a.predecessor_count, a.elements, b.planned_working_days, b.predecessor_count], [2, 0, 2, 0.5, 1]);
  assert.deepEqual(f.FEATURE_SPEC.filter((s) => s.kind === "unavailable").map((s) => s.id), ["element_dimensions", "actual_progress"]);
  assert.equal(f.extract(mk(), "P", "NOPE").reason_code, "PROGRAMME_NOT_GENERATED");
});
test("capabilities: nothing is trainable on the existing data, the one trained candidate has no skill, and no prediction is offered", { skip: !require("node:fs").existsSync(require("node:path").join(__dirname, "..", "..", "predictive_v2", "overrun_validation.json")) && "the V2 validation record is not published" }, () => {
  const v = f.validation(); assert.equal(v.available, true); assert.equal(v.record.status, "REJECTED_NO_SKILL");
  const c = f.capabilities(v), st = Object.fromEntries(c.map((x) => [x.id, x.status]));
  assert.deepEqual(st, { activity_duration: "NOT_TRAINABLE", productivity: "NOT_TRAINABLE", cost: "NOT_TRAINABLE", schedule_risk: "TRAINED_NO_SKILL", progress: "NOT_TRAINABLE" });
  assert.ok(v.record.validation.best_all_features.brier_skill <= 0.001 && v.record.validation.auc_cluster_bootstrap_95ci[0] < 0.5 && !("coef_standardised" in v.record));
  const ws = require("../src/predictive_workspace.js");
  assert.deepEqual(ws.compose({ project_id: "P", assessment_id: "C", baseline: { revision_id: "R1", file_sha256: "a" }, revised: { revision_id: "R2", file_sha256: "b" }, result: { rows: [] } }, null, "/x").v2.predictions, []);
});
test("the validation record is pinned: one changed byte makes it unavailable", { skip: !require("node:fs").existsSync(require("node:path").join(__dirname, "..", "..", "predictive_v2", "overrun_validation.json")) && "the V2 validation record is not published" }, () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "pv2v-")); const src = path.join(__dirname, "..", "..", "predictive_v2", "overrun_validation.json");
  fs.writeFileSync(path.join(t, "overrun_validation.json"), fs.readFileSync(src) + " "); process.env.PMI_PREDICTIVE_V2_DIR = t;
  try { assert.equal(f.validation().reason_code, "VALIDATION_RECORD_IDENTITY_MISMATCH"); } finally { delete process.env.PMI_PREDICTIVE_V2_DIR; }
});
test("isolation: no scheduling, cost, findings or recovery module loads the V2 feature layer", () => {
  const dir = path.join(__dirname, "..", "src");
  for (const x of fs.readdirSync(dir).filter((n) => n.endsWith(".js") && !/^(predictive_features|predictive_workspace)\.js$/.test(n))) assert.ok(!/require\([^)]*predictive_(features|workspace)/.test(fs.readFileSync(path.join(dir, x), "utf8")), x);
});
