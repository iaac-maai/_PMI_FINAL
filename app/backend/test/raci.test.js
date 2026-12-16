"use strict";
// RACI matrix: starts empty, keeps revised and proposed dates apart, appends history, never changes findings. Invented records only.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const raci = require(path.join(__dirname, "..", "src", "raci.js"));
const CMP = "CMP-" + "3".repeat(32), H = "a".repeat(64), NOW = "2026-12-14T15:00:00.000Z";
const rec = (id) => ({ project_id: "P-T", assessment_id: id || CMP, revised: { file_sha256: "b" } });
const finding = (n, type, gid) => ({ requirement_id: "Q" + n, requirement_type: type, global_id: gid, requirement_status: "RULE_DERIVED_POTENTIAL" });
const loaded = { response_sha256: H, iiView: { revision: { fingerprint: "f" }, activity_associations: { explicit: [{ activity_id: "A1", global_id: "g1" }, { activity_id: "A2", global_id: "g2" }] },
  result: { potential_requirements: [finding(1, "T1", "g1"), finding(2, "T1", "g2")], riba_impacts: [{ requirement_id: "Q1", riba_stage: 4 }, { requirement_id: "Q2", riba_stage: 5 }] } } };
const view = (prop) => ({ result: { revised: { gantt: { rows: [{ id: "A1", start: "2027-03-12T08:00+00:00" }, { id: "A2", start: "2027-03-15T08:00+00:00" }] } },
  proposed_updated_programme: prop ? { gantt: { rows: [{ id: "A1", start: prop }, { id: "A2", start: "2027-03-15T08:00+00:00" }] } } : null, selection: prop ? { selected_strategy: "X" } : null },
  finding_consequences: { requirements: [{ requirement_type: "T1", description: "Test", disciplines: ["structural"], count: 2, riba_stages: [4, 5], activities: ["A1", "A2"], unlinked: 0, approval_status: ["NOT APPROVED"] }],
    activities: ["A1", "A2"].map((id) => ({ activity_id: id, types: [{ requirement_type: "T1", count: 1 }], disciplines: ["structural"], open_requirements: 1, critical: true })) } });
const store = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-raci-")); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const put = (d, o, v, r) => raci.record(d, r || rec(), loaded, v || view(), Object.assign({ kind: "ASSIGNMENT", level: "requirement_type", item_key: "T1", role: "Architect", letter: "R", expected_letter: "", entered_by: "Test person", response_sha256: H }, o), NOW);
const row = (o, l, k) => o.body.rows.find((x) => x.level === l && x.item_key === k);

test("starts unassigned for every item: a discipline named by a rule is not an assignment", (t) => {
  const m = raci.matrix(store(t), rec(), loaded, view());
  assert.ok(m.body.rows.every((r) => r.assignment_status === "UNASSIGNED" && !Object.keys(r.cells).length));
  assert.equal(m.body.rows.filter((r) => r.level === "stage").length, 8);
  assert.deepEqual([row(m, "requirement_type", "T1").elements, row(m, "activity", "A2").elements, row(m, "stage", "4").elements], [["g1", "g2"], ["g2"], ["g1"]]);
});
test("revised and proposed review dates stay separate; only an earlier proposed start moves the review", (t) => {
  const d = store(t), dates = (p) => row(raci.matrix(d, rec(), loaded, view(p)), "activity", "A1").review_dates, R = "2027-03-12T08:00+00:00";
  assert.deepEqual(dates(), { revised: R, proposed: null, review_before: R });
  assert.deepEqual(dates("2027-03-10T08:00+00:00"), { revised: R, proposed: "2027-03-10T08:00+00:00", review_before: "2027-03-10T08:00+00:00" });
  assert.deepEqual(dates("2027-03-14T08:00+00:00"), { revised: R, proposed: "2027-03-14T08:00+00:00", review_before: R });
});
test("complete needs one Accountable and a Responsible role; changes and clearing are kept in the history", (t) => {
  const d = store(t);
  assert.deepEqual(row(put(d, {}), "requirement_type", "T1").problems, ["no Accountable role"]);
  assert.equal(row(put(d, { role: "Client", letter: "A" }), "requirement_type", "T1").assignment_status, "COMPLETE");
  assert.equal(row(put(d, { role: "Contractor", letter: "A" }), "requirement_type", "T1").assignment_status, "INCOMPLETE");
  const m = put(d, { role: "Contractor", letter: "", expected_letter: "A" });
  assert.equal(row(m, "requirement_type", "T1").assignment_status, "COMPLETE");
  assert.deepEqual(m.body.history.map((h) => [h.role, h.old_letter, h.new_letter]), [["Contractor", "A", null], ["Contractor", null, "A"], ["Client", null, "A"], ["Architect", null, "R"]]);
});
test("refusals save nothing", (t) => {
  const d = store(t), code = (o) => put(d, o).reason_code;
  assert.equal(code({ response_sha256: "c".repeat(64) }), "RACI_RESULT_STALE");
  assert.equal(code({ expected_letter: "A" }), "RACI_CHANGED_ELSEWHERE");
  assert.equal(code({ item_key: "T9" }), "RACI_ITEM_NOT_FOUND");
  assert.equal(code({ role: "Owner" }), "RACI_ROLE_INVALID");
  assert.equal(code({ letter: "X" }), "RACI_LETTER_INVALID");
  assert.equal(code({ entered_by: "  " }), "ENTERED_BY_INVALID");
  assert.equal(code({ approved: "yes" }), "BODY_FIELDS_INVALID");
  assert.equal(raci.record(d, rec(), loaded, view(), { kind: "__proto__" }, NOW).reason_code, "BODY_FIELDS_INVALID");
  assert.equal(raci.readLog(d, "P-T").length, 0);
});
test("review status needs a complete assignment and leaves the approval as the findings state it", (t) => {
  const d = store(t), s = (o) => raci.record(d, rec(), loaded, view(), Object.assign({ kind: "REVIEW_STATUS", level: "requirement_type", item_key: "T1", review_status: "completed", expected_status: "proposed", entered_by: "Test person", basis: "Reviewed in this test", response_sha256: H }, o), NOW);
  assert.equal(s().reason_code, "RACI_ASSIGNMENT_INCOMPLETE");
  put(d, {}); put(d, { role: "Client", letter: "A" });
  const r = row(s(), "requirement_type", "T1");
  assert.deepEqual([r.review_status, r.approval_status], ["completed", ["NOT APPROVED"]]);
});
test("comparisons keep their own assignments, stages are shared, and an edited history is refused", (t) => {
  const d = store(t), other = rec("CMP-" + "4".repeat(32));
  put(d, {}); put(d, { level: "stage", item_key: "4" });
  const m = raci.matrix(d, other, loaded, view());
  assert.deepEqual([row(m, "requirement_type", "T1").cells, row(m, "stage", "4").cells, m.body.history.length], [{}, { Architect: "R" }, 1]);
  const p = path.join(d, "P-T", "raci", "assignments.jsonl");
  fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace("Architect", "Client"));
  assert.equal(raci.matrix(d, rec(), loaded, view()).reason_code, "RACI_HISTORY_INVALID");
});
test("a comparison without a programme shows its requirements, with no activity and no date", (t) => {
  const l = { programme: false, response_sha256: H, iiView: JSON.parse(JSON.stringify(loaded.iiView)) };
  l.iiView.result.potential_requirements.forEach((q) => { q.description = "Test"; q.approval_status = "NOT APPROVED"; });
  const m = raci.matrix(store(t), rec(), l, raci.findingsOnly(l.iiView)), r = row(m, "requirement_type", "T1");
  assert.equal(m.body.programme_status, "NOT_COMPUTED");
  assert.deepEqual([r.open_requirements, r.without_activity, r.activities, r.review_dates, r.riba_stages], [2, 2, [], { revised: null, proposed: null, review_before: null }, ["4", "5"]]);
});
