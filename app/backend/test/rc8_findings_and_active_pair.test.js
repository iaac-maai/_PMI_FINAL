"use strict";
// Findings placed in the computed programmes, and the choice of the active comparison. Synthetic data only.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const src = (f) => require(path.join(__dirname, "..", "src", f));
const { consequences } = src("finding_consequences.js"), ifcStore = src("ifc_store.js"), results = src("scheduling_result_store.js");

const D = (d) => `2027-03-0${d}T08:00+00:00`, row = (id, p, d) => ({ id: id, predecessors: p, start: D(d), finish: `2027-03-0${d}T12:00+00:00`, segments: [] });
const cpm = (o) => ({ cpm: { result: { activities: Object.entries(o).map(([id, f]) => ({ id: id, critical: f === 0, total_float_minutes: f })) } } });
const alt = (id, rows, m) => ({ strategy_id: id, status: "COMPUTED", modifications_applied: [{ activity_id: m }], programme_output: { gantt_rows: rows }, schedule: cpm({ A: 60, B: 0 }) });
const resp = { programme_output: { revised_draft: { gantt_rows: [row("A", [], 1), row("B", ["A"], 3)] } }, revised: cpm({ A: 60, B: 0 }),
  recovery: { alternatives: [alt("T-1", [row("A", [], 1), row("B", ["A"], 2)], "A"), alt("HIDDEN", [], "A")] } };
const q = (id, g, t) => ({ requirement_id: id, global_id: g, requirement_type: t, description: t, discipline: "structural", approval_status: "NOT APPROVED" });
const view = { status: "OK", revision: { fingerprint: "f" }, result: { potential_requirements: [q("R1", "g1", "X"), q("R2", "g2", "X"), q("R3", "gone", "Y")], riba_impacts: [{ requirement_id: "R1", riba_stage: 4 }, { requirement_id: "R1", riba_stage: 3 }],
  outstanding_approvals: [{ requirement_id: "R1", approval_authorities: [] }] } };
const links = [{ global_id: "g1", activity_id: "A" }, { global_id: "g2", activity_id: "B" }];

test("findings are placed on dated activities and recovery options, without any invented magnitude", () => {
  const c = consequences(view, links, resp, (id) => id === "HIDDEN");
  assert.deepEqual(c.totals, { requirements: 3, linked: 2, on_critical: 1 });
  assert.deepEqual([c.magnitude.delay, c.magnitude.cost, c.magnitude.probability, c.schedule_effect], ["NOT_ASSESSED", "NOT_ASSESSED", "NOT_ASSESSED", "NONE_APPLIED"]);
  assert.deepEqual(c.activities.map((a) => [a.activity_id, a.start, a.critical, a.float_minutes, a.open_requirements, a.following_activities]), [["A", D(1), false, 60, 1, 1], ["B", D(3), true, 0, 1, 0]]);
  const x = c.requirements.find((r) => r.requirement_type === "X"), y = c.requirements.find((r) => r.requirement_type === "Y");
  assert.deepEqual([x.count, x.riba_stages, x.first_linked_start, x.on_critical_activities, x.responsible_assigned], [2, [3, 4], D(1), 1, false]);
  assert.deepEqual([y.unlinked, y.activities, y.first_linked_start], [1, [], null]); // not placed: reported, not guessed
  assert.deepEqual(c.options.map((o) => [o.strategy_id, o.open_requirements_on_changed_crews, o.open_requirements_starting_earlier, o.activities_moved]),
    [["T-1", 1, 1, [{ activity_id: "B", open_requirements: 1, start_before: D(3), start_after: D(2), earlier_minutes: 1440 }]]]);
  assert.equal(consequences({ status: "STALE" }, links, resp, () => false), null);
});

test("each part of a divided element keeps its own findings; other findings go to the first part once", () => {
  const ex = [{ global_id: "g1", activity_id: "S-P01", provenance: "t" }, { global_id: "g1", activity_id: "S-P02", provenance: "t" }];
  const of = (ids) => { const i = results.concreteInformation({ result: { potential_requirements: [q("R1", "g1", "X")], riba_impacts: ids.map((a, n) => ({ impact_id: "I" + n, requirement_id: "R1", riba_stage: 4, activity_id: a })) } }, ex); return ["S-P01", "S-P02"].map((a) => i.by_activity[a] ? i.by_activity[a].riba_impacts.length : 0); };
  assert.deepEqual(of(["S-P01", "S-P02"]), [1, 1]);
  assert.deepEqual(of(["MS-030"]), [1, 0]);
});

test("one project, two comparisons: only the chosen one is current, and a broken choice falls back to the latest", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-pair-")), p = path.join(dir, "P-T");
  try {
    const rev = (seq, role) => ({ seq: seq, revision_id: "REV-000" + seq, role: role, file_sha256: String(seq).repeat(64), ifc_schema: "IFC4" }), side = (r) => ({ revision_id: r.revision_id, file_sha256: r.file_sha256 });
    const list = [rev(1, "baseline"), rev(2, "revised"), rev(3, "revised")], cmp = (n) => ({ baseline: side(list[0]), revised: side(list[n - 1]), engine: { script_sha256: "e" } });
    fs.mkdirSync(path.join(p, "objects"), { recursive: true });
    list.forEach((r) => fs.writeFileSync(path.join(p, "objects", r.file_sha256 + ".ifc"), "x"));
    fs.writeFileSync(path.join(p, "revisions.json"), JSON.stringify({ schema: "pmi-ifc-revisions/1", project_id: "P-T", revisions: list }));
    const state = () => [2, 3].map((n) => ifcStore.comparisonCurrency(dir, "P-T", cmp(n), { IFC4: "e" }).state);
    assert.deepEqual(state(), ["STALE", "CURRENT"]);
    assert.equal(ifcStore.activatePair(dir, "P-T", cmp(2), "t").revised.revision_id, "REV-0002");
    assert.deepEqual(state(), ["CURRENT", "STALE"]);
    const wrong = cmp(2); wrong.revised.file_sha256 = "9".repeat(64);
    assert.equal(ifcStore.activatePair(dir, "P-T", wrong, "t").reason_code, "COMPARISON_NOT_ACTIVATABLE");
    assert.equal(ifcStore.activatePair(dir, "P-T", { baseline: side(list[1]), revised: side(list[2]) }, "t").ok, false);
    assert.deepEqual(state(), ["CURRENT", "STALE"]);
    fs.writeFileSync(path.join(p, "active_pair.json"), "{broken");
    assert.deepEqual(state(), ["STALE", "CURRENT"]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
